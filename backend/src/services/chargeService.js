const { eq, desc } = require("drizzle-orm");
const { charges, properties, rooms, occupancies } = require("../db/schema");
const { toMinorUnits, fromMinorUnits } = require("../utils/money");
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

const VALID_KINDS = ["CHARGE", "DISCOUNT", "ADJUSTMENT"];
const VALID_CATEGORIES = [
  "WATER",
  "MAINTENANCE",
  "CLEANING",
  "PARKING",
  "REPAIRS",
  "LATE_FEE",
  "OTHER",
];
const VALID_FREQUENCIES = ["ONE_TIME", "RECURRING"];

function formatCharge(c, extra = {}) {
  return {
    id: c.id,
    propertyId: c.propertyId,
    roomId: c.roomId,
    occupancyId: c.occupancyId,
    tenantId: c.tenantId,
    kind: c.kind,
    category: c.category,
    description: c.description,
    amount: fromMinorUnits(c.amountMinor),
    amountMinor: c.amountMinor,
    frequency: c.frequency,
    billingPeriod: c.billingPeriod,
    chargeDate: c.chargeDate,
    isActive: c.isActive,
    includedInBillId: c.includedInBillId,
    notes: c.notes || "",
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    ...extra,
  };
}

async function listCharges(db, { propertyId, roomId, billingPeriod, kind } = {}) {
  const rows = await db
    .select()
    .from(charges)
    .orderBy(desc(charges.chargeDate), desc(charges.createdAt));
  const propRows = await db.select().from(properties);
  const roomRows = await db.select().from(rooms);
  const pMap = new Map(propRows.map((p) => [p.id, p]));
  const rMap = new Map(roomRows.map((r) => [r.id, r]));

  return rows
    .filter((c) => (propertyId ? c.propertyId === propertyId : true))
    .filter((c) => (roomId ? c.roomId === roomId : true))
    .filter((c) => (billingPeriod ? c.billingPeriod === billingPeriod || c.frequency === "RECURRING" : true))
    .filter((c) => (kind ? c.kind === kind : true))
    .map((c) =>
      formatCharge(c, {
        propertyName: pMap.get(c.propertyId)?.name || "",
        roomNumber: c.roomId ? rMap.get(c.roomId)?.roomNumber || "" : "All Rooms",
      })
    );
}

async function createCharge(db, payload, actor, ipAddress) {
  const kind = String(payload.kind || "CHARGE").toUpperCase();
  if (!VALID_KINDS.includes(kind)) {
    throw new ValidationError(`Kind must be one of: ${VALID_KINDS.join(", ")}.`);
  }

  const category = String(payload.category || "OTHER").toUpperCase();
  if (!VALID_CATEGORIES.includes(category)) {
    throw new ValidationError(
      `Category must be one of: ${VALID_CATEGORIES.join(", ")}.`
    );
  }

  const frequency = String(payload.frequency || "ONE_TIME").toUpperCase();
  if (!VALID_FREQUENCIES.includes(frequency)) {
    throw new ValidationError("Frequency must be ONE_TIME or RECURRING.");
  }

  const description = String(payload.description || "").trim();
  if (!description) throw new ValidationError("Charge description is required.");

  const amountMinor = toMinorUnits(payload.amount, {
    allowNegative: kind === "ADJUSTMENT",
    fieldName: "Amount",
  });
  if (kind !== "ADJUSTMENT" && amountMinor <= 0) {
    throw new ValidationError("Amount must be greater than zero.");
  }

  let propertyId = payload.propertyId ? String(payload.propertyId) : "";
  const roomId = payload.roomId ? String(payload.roomId) : null;
  const occupancyId = payload.occupancyId ? String(payload.occupancyId) : null;
  let tenantId = payload.tenantId ? String(payload.tenantId) : null;

  if (occupancyId) {
    const [occ] = await db
      .select()
      .from(occupancies)
      .where(eq(occupancies.id, occupancyId));
    if (!occ) throw new NotFoundError("Occupancy not found.");
    propertyId = occ.propertyId;
    tenantId = occ.tenantId;
  } else if (roomId) {
    const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
    if (!room) throw new NotFoundError("Room not found.");
    propertyId = room.propertyId;
  }

  if (!propertyId) throw new ValidationError("Property, room, or occupancy is required.");
  const [prop] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId));
  if (!prop) throw new NotFoundError("Property not found.");

  const billingPeriod =
    frequency === "ONE_TIME"
      ? assertValidBillingPeriod(
          payload.billingPeriod || todayString().slice(0, 7)
        )
      : payload.billingPeriod
      ? assertValidBillingPeriod(payload.billingPeriod)
      : null;

  const chargeDate = assertValidDateString(
    payload.chargeDate || todayString(),
    "Charge date"
  );

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(charges)
      .values({
        propertyId,
        roomId,
        occupancyId,
        tenantId,
        kind,
        category,
        description,
        amountMinor,
        frequency,
        billingPeriod,
        chargeDate,
        isActive: true,
        notes: String(payload.notes || "").trim(),
      })
      .returning();

    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "charge",
      entityId: created.id,
      summary: `Created ${frequency} ${kind} "${description}" (${fromMinorUnits(amountMinor)})`,
      afterState: created,
      ipAddress,
    });

    return formatCharge(created);
  });
}

async function updateCharge(db, id, payload, actor, ipAddress) {
  const [existing] = await db.select().from(charges).where(eq(charges.id, id));
  if (!existing) throw new NotFoundError("Charge not found.");
  if (existing.includedInBillId) {
    throw new ConflictError("This charge has already been included in a bill and cannot be modified.");
  }

  const updates = { updatedAt: new Date() };
  if (payload.description !== undefined) {
    const d = String(payload.description || "").trim();
    if (!d) throw new ValidationError("Description cannot be empty.");
    updates.description = d;
  }
  if (payload.amount !== undefined) {
    updates.amountMinor = toMinorUnits(payload.amount, {
      allowNegative: existing.kind === "ADJUSTMENT",
      fieldName: "Amount",
    });
  }
  if (payload.isActive !== undefined) {
    updates.isActive = Boolean(payload.isActive);
  }
  if (payload.notes !== undefined) {
    updates.notes = String(payload.notes || "").trim();
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(charges)
      .set(updates)
      .where(eq(charges.id, id))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "charge",
      entityId: id,
      summary: `Updated charge ${updated.description}`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return formatCharge(updated);
  });
}

module.exports = {
  VALID_KINDS,
  VALID_CATEGORIES,
  VALID_FREQUENCIES,
  formatCharge,
  listCharges,
  createCharge,
  updateCharge,
};
