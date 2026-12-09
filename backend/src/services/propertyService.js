const { eq, desc, and, asc } = require("drizzle-orm");
const {
  properties,
  rooms,
  occupancies,
  tenants,
  rentHistories,
  bills,
  charges,
  meterReadings,
  expenses,
} = require("../db/schema");
const { toMinorUnits, fromMinorUnits } = require("../utils/money");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
} = require("../utils/errors");
const { recordAudit } = require("./auditService");

function formatProperty(p, extra = {}) {
  return {
    id: p.id,
    name: p.name,
    code: p.code || "",
    address: p.address || "",
    city: p.city || "",
    description: p.description || "",
    defaultElectricityRate: fromMinorUnits(p.defaultElectricityRateMinor),
    defaultElectricityRateMinor: p.defaultElectricityRateMinor,
    billingCycleDay: p.billingCycleDay,
    dueDaysAfterIssue: p.dueDaysAfterIssue,
    status: p.status,
    notes: p.notes || "",
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    ...extra,
  };
}

function formatRoom(r, extra = {}) {
  return {
    id: r.id,
    propertyId: r.propertyId,
    roomNumber: r.roomNumber,
    floor: r.floor || "",
    roomType: r.roomType || "Standard",
    monthlyRent: fromMinorUnits(r.monthlyRentMinor),
    monthlyRentMinor: r.monthlyRentMinor,
    electricityRate: fromMinorUnits(r.electricityRateMinor),
    electricityRateMinor: r.electricityRateMinor,
    lastMeterReading: Number(r.lastMeterReading),
    status: r.status,
    occupied: r.status === "OCCUPIED",
    notes: r.notes || "",
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    ...extra,
  };
}

async function listProperties(db, { includeArchived = false } = {}) {
  const propRows = includeArchived
    ? await db.select().from(properties).orderBy(asc(properties.name))
    : await db
        .select()
        .from(properties)
        .where(eq(properties.status, "ACTIVE"))
        .orderBy(asc(properties.name));

  const allRooms = await db.select().from(rooms);
  const activeOccs = await db
    .select()
    .from(occupancies)
    .where(eq(occupancies.status, "ACTIVE"));
  const allBills = await db.select().from(bills);
  const allExpenses = await db.select().from(expenses);

  return propRows.map((p) => {
    const pRooms = allRooms.filter((r) => r.propertyId === p.id && r.status !== "ARCHIVED");
    const pOccs = activeOccs.filter((o) => o.propertyId === p.id);
    const pBills = allBills.filter(
      (b) => b.propertyId === p.id && !["VOID", "CANCELLED", "DRAFT"].includes(b.status)
    );
    const pExpenses = allExpenses.filter((e) => e.propertyId === p.id);
    const billedTotalMinor = pBills.reduce((s, b) => s + b.totalMinor, 0);
    const collectedMinor = pBills.reduce((s, b) => s + b.amountPaidMinor, 0);
    const expenseMinor = pExpenses.reduce((s, e) => s + e.amountMinor, 0);

    return formatProperty(p, {
      roomCount: pRooms.length,
      occupiedCount: pOccs.length,
      vacantCount: pRooms.filter((r) => r.status === "AVAILABLE").length,
      expectedMonthlyRent: fromMinorUnits(
        pRooms.reduce((s, r) => s + r.monthlyRentMinor, 0)
      ),
      billedTotal: fromMinorUnits(billedTotalMinor),
      collectedTotal: fromMinorUnits(collectedMinor),
      expenseTotal: fromMinorUnits(expenseMinor),
    });
  });
}

async function getPropertyDetail(db, propertyId) {
  const [prop] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId));
  if (!prop) throw new NotFoundError("Property not found.");

  const pRooms = await db
    .select()
    .from(rooms)
    .where(eq(rooms.propertyId, propertyId))
    .orderBy(asc(rooms.roomNumber));

  const activeOccs = await db
    .select({ occ: occupancies, tenant: tenants })
    .from(occupancies)
    .innerJoin(tenants, eq(occupancies.tenantId, tenants.id))
    .where(
      and(eq(occupancies.propertyId, propertyId), eq(occupancies.status, "ACTIVE"))
    );

  const pBills = await db
    .select()
    .from(bills)
    .where(eq(bills.propertyId, propertyId))
    .orderBy(desc(bills.createdAt))
    .limit(50);

  const pExpenses = await db
    .select()
    .from(expenses)
    .where(eq(expenses.propertyId, propertyId))
    .orderBy(desc(expenses.expenseDate))
    .limit(50);

  const occByRoom = new Map(activeOccs.map((x) => [x.occ.roomId, x]));
  const roomViews = pRooms.map((r) => {
    const match = occByRoom.get(r.id);
    return formatRoom(r, {
      currentOccupancy: match
        ? {
            id: match.occ.id,
            moveInDate: match.occ.moveInDate,
            agreedRent: fromMinorUnits(match.occ.agreedRentMinor),
          }
        : null,
      tenant: match
        ? {
            id: match.tenant.id,
            fullName: match.tenant.fullName,
            phone: match.tenant.phone,
          }
        : null,
    });
  });

  const validBills = pBills.filter((b) => !["VOID", "CANCELLED"].includes(b.status));
  return {
    ...formatProperty(prop),
    rooms: roomViews,
    recentBills: pBills.map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      billingPeriod: b.billingPeriod,
      total: fromMinorUnits(b.totalMinor),
      amountPaid: fromMinorUnits(b.amountPaidMinor),
      balance: fromMinorUnits(b.balanceMinor),
      status: b.status,
    })),
    recentExpenses: pExpenses.map((e) => ({
      id: e.id,
      category: e.category,
      description: e.description,
      amount: fromMinorUnits(e.amountMinor),
      expenseDate: e.expenseDate,
    })),
    summary: {
      totalRooms: pRooms.filter((r) => r.status !== "ARCHIVED").length,
      occupiedRooms: activeOccs.length,
      billedTotal: fromMinorUnits(validBills.reduce((s, b) => s + b.totalMinor, 0)),
      collectedTotal: fromMinorUnits(
        validBills.reduce((s, b) => s + b.amountPaidMinor, 0)
      ),
      outstandingTotal: fromMinorUnits(
        validBills.reduce((s, b) => s + b.balanceMinor, 0)
      ),
      expensesTotal: fromMinorUnits(
        pExpenses.reduce((s, e) => s + e.amountMinor, 0)
      ),
    },
  };
}

async function createProperty(db, payload, actor, ipAddress) {
  const name = String(payload.name || "").trim();
  if (!name) throw new ValidationError("Property name is required.");

  const rateMinor =
    payload.defaultElectricityRate !== undefined &&
    payload.defaultElectricityRate !== ""
      ? toMinorUnits(payload.defaultElectricityRate, {
          fieldName: "Default electricity rate",
        })
      : 800;

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(properties)
      .values({
        name,
        code: String(payload.code || "").trim(),
        address: String(payload.address || "").trim(),
        city: String(payload.city || "").trim(),
        description: String(payload.description || "").trim(),
        defaultElectricityRateMinor: rateMinor,
        billingCycleDay: Math.min(28, Math.max(1, Number(payload.billingCycleDay || 1))),
        dueDaysAfterIssue: Math.min(60, Math.max(1, Number(payload.dueDaysAfterIssue || 7))),
        notes: String(payload.notes || "").trim(),
        status: "ACTIVE",
      })
      .returning();

    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "property",
      entityId: created.id,
      summary: `Created property ${created.name}`,
      afterState: created,
      ipAddress,
    });

    return formatProperty(created);
  });
}

async function updateProperty(db, id, payload, actor, ipAddress) {
  const [existing] = await db.select().from(properties).where(eq(properties.id, id));
  if (!existing) throw new NotFoundError("Property not found.");

  const updates = { updatedAt: new Date() };
  if (payload.name !== undefined) {
    const name = String(payload.name || "").trim();
    if (!name) throw new ValidationError("Property name cannot be empty.");
    updates.name = name;
  }
  for (const field of ["code", "address", "city", "description", "notes"]) {
    if (payload[field] !== undefined) {
      updates[field] = String(payload[field] || "").trim();
    }
  }
  if (payload.defaultElectricityRate !== undefined) {
    updates.defaultElectricityRateMinor = toMinorUnits(
      payload.defaultElectricityRate,
      { fieldName: "Default electricity rate" }
    );
  }
  if (payload.billingCycleDay !== undefined) {
    updates.billingCycleDay = Math.min(
      28,
      Math.max(1, Number(payload.billingCycleDay))
    );
  }
  if (payload.dueDaysAfterIssue !== undefined) {
    updates.dueDaysAfterIssue = Math.min(
      60,
      Math.max(1, Number(payload.dueDaysAfterIssue))
    );
  }
  if (payload.status !== undefined) {
    if (!["ACTIVE", "ARCHIVED"].includes(payload.status)) {
      throw new ValidationError("Property status must be ACTIVE or ARCHIVED.");
    }
    if (payload.status === "ARCHIVED") {
      const activeOccs = await db
        .select()
        .from(occupancies)
        .where(
          and(eq(occupancies.propertyId, id), eq(occupancies.status, "ACTIVE"))
        );
      if (activeOccs.length > 0) {
        throw new ConflictError(
          "Vacate or transfer active occupancies before archiving this property."
        );
      }
    }
    updates.status = payload.status;
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(properties)
      .set(updates)
      .where(eq(properties.id, id))
      .returning();

    await recordAudit(tx, {
      actor,
      action: updates.status === "ARCHIVED" ? "ARCHIVE" : "UPDATE",
      entity: "property",
      entityId: id,
      summary: `Updated property ${updated.name}`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return formatProperty(updated);
  });
}

async function listRooms(db, { propertyId, status, includeArchived = false } = {}) {
  const allProps = await db.select().from(properties);
  const propMap = new Map(allProps.map((p) => [p.id, p]));

  const roomRows = await db.select().from(rooms).orderBy(asc(rooms.roomNumber));
  const activeOccs = await db
    .select({ occ: occupancies, tenant: tenants })
    .from(occupancies)
    .innerJoin(tenants, eq(occupancies.tenantId, tenants.id))
    .where(eq(occupancies.status, "ACTIVE"));

  const occByRoom = new Map(activeOccs.map((x) => [x.occ.roomId, x]));

  return roomRows
    .filter((r) => (includeArchived ? true : r.status !== "ARCHIVED"))
    .filter((r) => (propertyId ? r.propertyId === propertyId : true))
    .filter((r) => (status ? r.status === status : true))
    .map((r) => {
      const prop = propMap.get(r.propertyId);
      const match = occByRoom.get(r.id);
      return formatRoom(r, {
        property: prop ? formatProperty(prop) : null,
        tenant: match
          ? {
              id: match.tenant.id,
              fullName: match.tenant.fullName,
              phone: match.tenant.phone,
              status: match.tenant.status,
            }
          : null,
        currentOccupancy: match
          ? {
              id: match.occ.id,
              tenantId: match.occ.tenantId,
              moveInDate: match.occ.moveInDate,
              agreedRent: fromMinorUnits(match.occ.agreedRentMinor),
              agreedRentMinor: match.occ.agreedRentMinor,
            }
          : null,
      });
    });
}

async function getRoomDetail(db, roomId) {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw new NotFoundError("Room not found.");

  const [prop] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, room.propertyId));

  const occRows = await db
    .select({ occ: occupancies, tenant: tenants })
    .from(occupancies)
    .innerJoin(tenants, eq(occupancies.tenantId, tenants.id))
    .where(eq(occupancies.roomId, roomId))
    .orderBy(desc(occupancies.moveInDate));

  const rentRows = await db
    .select()
    .from(rentHistories)
    .where(eq(rentHistories.roomId, roomId))
    .orderBy(desc(rentHistories.effectiveDate), desc(rentHistories.createdAt));

  const meterRows = await db
    .select()
    .from(meterReadings)
    .where(eq(meterReadings.roomId, roomId))
    .orderBy(desc(meterReadings.billingPeriod));

  const billRows = await db
    .select()
    .from(bills)
    .where(eq(bills.roomId, roomId))
    .orderBy(desc(bills.billingPeriod), desc(bills.createdAt));

  const chargeRows = await db
    .select()
    .from(charges)
    .where(eq(charges.roomId, roomId))
    .orderBy(desc(charges.chargeDate));

  const activeOcc = occRows.find((x) => x.occ.status === "ACTIVE");

  return {
    ...formatRoom(room, {
      property: prop ? formatProperty(prop) : null,
      tenant: activeOcc
        ? {
            id: activeOcc.tenant.id,
            fullName: activeOcc.tenant.fullName,
            phone: activeOcc.tenant.phone,
          }
        : null,
      currentOccupancy: activeOcc
        ? {
            id: activeOcc.occ.id,
            moveInDate: activeOcc.occ.moveInDate,
            agreedRent: fromMinorUnits(activeOcc.occ.agreedRentMinor),
          }
        : null,
    }),
    rentHistory: rentRows.map((rh) => ({
      id: rh.id,
      previousRent: fromMinorUnits(rh.previousRentMinor),
      newRent: fromMinorUnits(rh.newRentMinor),
      effectiveDate: rh.effectiveDate,
      policy: rh.policy,
      reason: rh.reason,
      createdAt: rh.createdAt,
    })),
    occupancyHistory: occRows.map(({ occ, tenant }) => ({
      id: occ.id,
      tenantId: tenant.id,
      tenantName: tenant.fullName,
      tenantPhone: tenant.phone,
      moveInDate: occ.moveInDate,
      moveOutDate: occ.moveOutDate,
      agreedRent: fromMinorUnits(occ.agreedRentMinor),
      status: occ.status,
    })),
    meterHistory: meterRows.map((m) => ({
      id: m.id,
      billingPeriod: m.billingPeriod,
      previousReading: Number(m.previousReading),
      currentReading: Number(m.currentReading),
      unitsConsumed: Number(m.unitsConsumed),
      rate: fromMinorUnits(m.rateMinor),
      charge: fromMinorUnits(m.chargeMinor),
      readingDate: m.readingDate,
      status: m.status,
    })),
    billingHistory: billRows.map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      billingPeriod: b.billingPeriod,
      total: fromMinorUnits(b.totalMinor),
      amountPaid: fromMinorUnits(b.amountPaidMinor),
      balance: fromMinorUnits(b.balanceMinor),
      status: b.status,
    })),
    charges: chargeRows.map((c) => ({
      id: c.id,
      kind: c.kind,
      category: c.category,
      description: c.description,
      amount: fromMinorUnits(c.amountMinor),
      frequency: c.frequency,
      billingPeriod: c.billingPeriod,
      isActive: c.isActive,
      includedInBillId: c.includedInBillId,
    })),
  };
}

async function createRoom(db, payload, actor, ipAddress) {
  const propertyId = String(payload.propertyId || "").trim();
  if (!propertyId) throw new ValidationError("Property is required.");

  const [prop] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId));
  if (!prop) throw new NotFoundError("Property not found.");
  if (prop.status === "ARCHIVED") {
    throw new ConflictError("Cannot add rooms to an archived property.");
  }

  const roomNumber = String(payload.roomNumber || "").trim();
  if (!roomNumber) throw new ValidationError("Room number is required.");

  const rentMinor = toMinorUnits(payload.monthlyRent, {
    fieldName: "Monthly rent",
  });
  const rateMinor =
    payload.electricityRate !== undefined && payload.electricityRate !== ""
      ? toMinorUnits(payload.electricityRate, { fieldName: "Electricity rate" })
      : prop.defaultElectricityRateMinor;
  const initialMeter = Number(payload.lastMeterReading ?? 0);
  if (!Number.isFinite(initialMeter) || initialMeter < 0) {
    throw new ValidationError("Initial meter reading must be 0 or greater.");
  }

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(rooms)
      .values({
        propertyId,
        roomNumber,
        floor: String(payload.floor || "").trim(),
        roomType: String(payload.roomType || "Standard").trim(),
        monthlyRentMinor: rentMinor,
        electricityRateMinor: rateMinor,
        lastMeterReading: initialMeter.toFixed(2),
        status: payload.status === "UNAVAILABLE" ? "UNAVAILABLE" : "AVAILABLE",
        notes: String(payload.notes || "").trim(),
      })
      .returning();

    await tx.insert(rentHistories).values({
      roomId: created.id,
      previousRentMinor: rentMinor,
      newRentMinor: rentMinor,
      effectiveDate: new Date().toISOString().slice(0, 10),
      policy: "NEXT_FULL_CYCLE",
      reason: "Initial room rent",
      changedByUserId: actor?.id || null,
    });

    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "room",
      entityId: created.id,
      summary: `Created room ${created.roomNumber} in ${prop.name}`,
      afterState: created,
      ipAddress,
    });

    return formatRoom(created, { property: formatProperty(prop) });
  });
}

async function updateRoom(db, roomId, payload, actor, ipAddress) {
  const [existing] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!existing) throw new NotFoundError("Room not found.");

  const updates = { updatedAt: new Date() };
  if (payload.roomNumber !== undefined) {
    const rn = String(payload.roomNumber || "").trim();
    if (!rn) throw new ValidationError("Room number cannot be empty.");
    updates.roomNumber = rn;
  }
  for (const f of ["floor", "roomType", "notes"]) {
    if (payload[f] !== undefined) updates[f] = String(payload[f] || "").trim();
  }
  if (payload.electricityRate !== undefined) {
    updates.electricityRateMinor = toMinorUnits(payload.electricityRate, {
      fieldName: "Electricity rate",
    });
  }
  if (payload.lastMeterReading !== undefined) {
    const val = Number(payload.lastMeterReading);
    if (!Number.isFinite(val) || val < 0) {
      throw new ValidationError("Meter reading must be 0 or greater.");
    }
    updates.lastMeterReading = val.toFixed(2);
  }
  if (payload.status !== undefined) {
    if (!["AVAILABLE", "UNAVAILABLE", "ARCHIVED"].includes(payload.status)) {
      throw new ValidationError(
        "Room status can only be set to AVAILABLE, UNAVAILABLE, or ARCHIVED."
      );
    }
    if (existing.status === "OCCUPIED") {
      throw new ConflictError(
        "Cannot mark an occupied room unavailable or archived. Move out or transfer the tenant first."
      );
    }
    updates.status = payload.status;
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(rooms)
      .set(updates)
      .where(eq(rooms.id, roomId))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "room",
      entityId: roomId,
      summary: `Updated room ${updated.roomNumber}`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return formatRoom(updated);
  });
}

module.exports = {
  formatProperty,
  formatRoom,
  listProperties,
  getPropertyDetail,
  createProperty,
  updateProperty,
  listRooms,
  getRoomDetail,
  createRoom,
  updateRoom,
};
