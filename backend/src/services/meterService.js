const { eq, and, desc, ne } = require("drizzle-orm");
const {
  meterReadings,
  rooms,
  properties,
  occupancies,
  tenants,
} = require("../db/schema");
const {
  calculateElectricityMinor,
  toMinorUnits,
  fromMinorUnits,
} = require("../utils/money");
const {
  assertValidBillingPeriod,
  assertValidDateString,
  todayString,
} = require("../utils/dates");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
} = require("../utils/errors");
const { recordAudit } = require("./auditService");

function formatReading(m, extra = {}) {
  return {
    id: m.id,
    propertyId: m.propertyId,
    roomId: m.roomId,
    occupancyId: m.occupancyId,
    billingPeriod: m.billingPeriod,
    previousReading: Number(m.previousReading),
    currentReading: Number(m.currentReading),
    unitsConsumed: Number(m.unitsConsumed),
    rate: fromMinorUnits(m.rateMinor),
    rateMinor: m.rateMinor,
    charge: fromMinorUnits(m.chargeMinor),
    chargeMinor: m.chargeMinor,
    readingDate: m.readingDate,
    status: m.status,
    notes: m.notes || "",
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    ...extra,
  };
}

async function listMeterReadings(db, { billingPeriod, propertyId, roomId } = {}) {
  const rows = await db
    .select()
    .from(meterReadings)
    .where(ne(meterReadings.status, "VOID"))
    .orderBy(desc(meterReadings.billingPeriod), desc(meterReadings.readingDate));

  const roomRows = await db.select().from(rooms);
  const propRows = await db.select().from(properties);
  const rMap = new Map(roomRows.map((r) => [r.id, r]));
  const pMap = new Map(propRows.map((p) => [p.id, p]));

  return rows
    .filter((m) => (billingPeriod ? m.billingPeriod === billingPeriod : true))
    .filter((m) => (propertyId ? m.propertyId === propertyId : true))
    .filter((m) => (roomId ? m.roomId === roomId : true))
    .map((m) =>
      formatReading(m, {
        roomNumber: rMap.get(m.roomId)?.roomNumber || "",
        propertyName: pMap.get(m.propertyId)?.name || "",
      })
    );
}

async function getMissingReadingsForPeriod(db, billingPeriod) {
  const period = assertValidBillingPeriod(billingPeriod);
  const activeOccs = await db
    .select({ occ: occupancies, room: rooms, prop: properties, tenant: tenants })
    .from(occupancies)
    .innerJoin(rooms, eq(occupancies.roomId, rooms.id))
    .innerJoin(properties, eq(occupancies.propertyId, properties.id))
    .innerJoin(tenants, eq(occupancies.tenantId, tenants.id))
    .where(eq(occupancies.status, "ACTIVE"));

  const readings = await db
    .select()
    .from(meterReadings)
    .where(
      and(
        eq(meterReadings.billingPeriod, period),
        ne(meterReadings.status, "VOID")
      )
    );
  const recordedRoomIds = new Set(readings.map((r) => r.roomId));

  return activeOccs
    .filter((x) => !recordedRoomIds.has(x.room.id))
    .map(({ occ, room, prop, tenant }) => ({
      occupancyId: occ.id,
      roomId: room.id,
      roomNumber: room.roomNumber,
      propertyId: prop.id,
      propertyName: prop.name,
      tenantId: tenant.id,
      tenantName: tenant.fullName,
      previousReading: Number(room.lastMeterReading),
      electricityRate: fromMinorUnits(room.electricityRateMinor),
    }));
}

async function recordMeterReadingTx(
  tx,
  { roomId, billingPeriod, previousReading, currentReading, readingDate, rate, notes = "" },
  actor,
  ipAddress
) {
  const period = assertValidBillingPeriod(billingPeriod);
  const rDate = assertValidDateString(readingDate || todayString(), "Reading date");

  const [room] = await tx.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw new NotFoundError("Room not found.");

  const existing = await tx
    .select()
    .from(meterReadings)
    .where(
      and(
        eq(meterReadings.roomId, roomId),
        eq(meterReadings.billingPeriod, period),
        ne(meterReadings.status, "VOID")
      )
    );
  if (existing.length > 0) {
    throw new ConflictError(
      `A meter reading already exists for room ${room.roomNumber} in ${period}.`
    );
  }

  const prev =
    previousReading !== undefined && previousReading !== ""
      ? Number(previousReading)
      : Number(room.lastMeterReading);

  const roomLatest = Number(room.lastMeterReading);
  if (prev !== roomLatest) {
    throw new ValidationError(
      `Previous reading (${prev}) must match room ${room.roomNumber}'s latest reading (${roomLatest}).`
    );
  }

  const rateMinor =
    rate !== undefined && rate !== ""
      ? toMinorUnits(rate, { fieldName: "Electricity rate" })
      : room.electricityRateMinor;

  let calc;
  try {
    calc = calculateElectricityMinor(prev, currentReading, rateMinor);
  } catch (err) {
    throw new ValidationError(err.message);
  }

  const [activeOcc] = await tx
    .select()
    .from(occupancies)
    .where(and(eq(occupancies.roomId, roomId), eq(occupancies.status, "ACTIVE")));

  const [created] = await tx
    .insert(meterReadings)
    .values({
      propertyId: room.propertyId,
      roomId,
      occupancyId: activeOcc?.id || null,
      billingPeriod: period,
      previousReading: calc.previousReading.toFixed(2),
      currentReading: calc.currentReading.toFixed(2),
      unitsConsumed: calc.unitsConsumed.toFixed(2),
      rateMinor,
      chargeMinor: calc.chargeMinor,
      readingDate: rDate,
      status: "RECORDED",
      notes: String(notes || "").trim(),
      recordedByUserId: actor?.id || null,
    })
    .returning();

  await recordAudit(tx, {
    actor,
    action: "CREATE",
    entity: "meter_reading",
    entityId: created.id,
    summary: `Recorded meter reading for room ${room.roomNumber} (${period}): ${calc.previousReading} -> ${calc.currentReading} (${calc.unitsConsumed} units)`,
    afterState: created,
    ipAddress,
  });

  return formatReading(created, { roomNumber: room.roomNumber });
}

async function recordMeterReading(db, payload, actor, ipAddress) {
  return db.transaction((tx) =>
    recordMeterReadingTx(tx, payload, actor, ipAddress)
  );
}

async function recordBulkMeterReadings(db, { billingPeriod, readings }, actor, ipAddress) {
  if (!Array.isArray(readings) || readings.length === 0) {
    throw new ValidationError("Provide at least one meter reading.");
  }
  const period = assertValidBillingPeriod(billingPeriod);

  return db.transaction(async (tx) => {
    const results = [];
    for (const item of readings) {
      const saved = await recordMeterReadingTx(
        tx,
        {
          roomId: item.roomId,
          billingPeriod: period,
          previousReading: item.previousReading,
          currentReading: item.currentReading,
          readingDate: item.readingDate,
          rate: item.rate,
          notes: item.notes,
        },
        actor,
        ipAddress
      );
      results.push(saved);
    }
    return results;
  });
}

async function updateMeterReading(db, readingId, payload, actor, ipAddress) {
  const [existing] = await db
    .select()
    .from(meterReadings)
    .where(eq(meterReadings.id, readingId));
  if (!existing) throw new NotFoundError("Meter reading not found.");
  if (existing.status !== "RECORDED") {
    throw new ConflictError(
      "Cannot edit a meter reading that is locked in an approved/issued bill or voided."
    );
  }

  const rateMinor =
    payload.rate !== undefined
      ? toMinorUnits(payload.rate, { fieldName: "Electricity rate" })
      : existing.rateMinor;
  const curr =
    payload.currentReading !== undefined
      ? payload.currentReading
      : Number(existing.currentReading);

  let calc;
  try {
    calc = calculateElectricityMinor(
      Number(existing.previousReading),
      curr,
      rateMinor
    );
  } catch (err) {
    throw new ValidationError(err.message);
  }

  const rDate = payload.readingDate
    ? assertValidDateString(payload.readingDate, "Reading date")
    : existing.readingDate;

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(meterReadings)
      .set({
        currentReading: calc.currentReading.toFixed(2),
        unitsConsumed: calc.unitsConsumed.toFixed(2),
        rateMinor,
        chargeMinor: calc.chargeMinor,
        readingDate: rDate,
        notes:
          payload.notes !== undefined
            ? String(payload.notes || "").trim()
            : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(meterReadings.id, readingId))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "meter_reading",
      entityId: readingId,
      summary: `Updated meter reading (${existing.billingPeriod}) to ${calc.currentReading}`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return formatReading(updated);
  });
}

module.exports = {
  formatReading,
  listMeterReadings,
  getMissingReadingsForPeriod,
  recordMeterReading,
  recordBulkMeterReadings,
  updateMeterReading,
};
