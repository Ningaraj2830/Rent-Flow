const { eq, and, asc } = require("drizzle-orm");
const { rooms, occupancies, rentHistories, settings } = require("../db/schema");
const {
  toMinorUnits,
  fromMinorUnits,
  prorateMinor,
} = require("../utils/money");
const {
  assertValidDateString,
  getPeriodBounds,
  daysBetweenInclusive,
} = require("../utils/dates");
const { ValidationError, NotFoundError } = require("../utils/errors");
const { recordAudit } = require("./auditService");

const VALID_POLICIES = [
  "NEXT_FULL_CYCLE",
  "PRORATE_BY_DAYS",
  "IMMEDIATE_CURRENT_PERIOD",
];

async function changeRoomRent(
  db,
  roomId,
  { newRent, effectiveDate, policy, reason = "" },
  actor,
  ipAddress
) {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw new NotFoundError("Room not found.");

  const newRentMinor = toMinorUnits(newRent, { fieldName: "New monthly rent" });
  const effDate = assertValidDateString(
    effectiveDate || new Date().toISOString().slice(0, 10),
    "Effective date"
  );

  const [cfg] = await db.select().from(settings).where(eq(settings.id, "default"));
  const chosenPolicy = policy || cfg?.rentChangePolicy || "NEXT_FULL_CYCLE";
  if (!VALID_POLICIES.includes(chosenPolicy)) {
    throw new ValidationError(
      `Rent change policy must be one of: ${VALID_POLICIES.join(", ")}.`
    );
  }

  return db.transaction(async (tx) => {
    const [activeOcc] = await tx
      .select()
      .from(occupancies)
      .where(and(eq(occupancies.roomId, roomId), eq(occupancies.status, "ACTIVE")));

    const [history] = await tx
      .insert(rentHistories)
      .values({
        roomId,
        occupancyId: activeOcc?.id || null,
        previousRentMinor: room.monthlyRentMinor,
        newRentMinor,
        effectiveDate: effDate,
        policy: chosenPolicy,
        reason: String(reason || "").trim(),
        changedByUserId: actor?.id || null,
      })
      .returning();

    await tx
      .update(rooms)
      .set({ monthlyRentMinor: newRentMinor, updatedAt: new Date() })
      .where(eq(rooms.id, roomId));

    if (activeOcc) {
      await tx
        .update(occupancies)
        .set({ agreedRentMinor: newRentMinor, updatedAt: new Date() })
        .where(eq(occupancies.id, activeOcc.id));
    }

    await recordAudit(tx, {
      actor,
      action: "RENT_CHANGE",
      entity: "room",
      entityId: roomId,
      summary: `Changed rent for room ${room.roomNumber} from ${fromMinorUnits(
        room.monthlyRentMinor
      )} to ${fromMinorUnits(newRentMinor)} effective ${effDate} (${chosenPolicy})`,
      beforeState: { monthlyRentMinor: room.monthlyRentMinor },
      afterState: { monthlyRentMinor: newRentMinor, effectiveDate: effDate, policy: chosenPolicy },
      ipAddress,
    });

    return {
      id: history.id,
      roomId,
      previousRent: fromMinorUnits(history.previousRentMinor),
      newRent: fromMinorUnits(history.newRentMinor),
      effectiveDate: history.effectiveDate,
      policy: history.policy,
      reason: history.reason,
      createdAt: history.createdAt,
    };
  });
}

/**
 * Pure deterministic calculation of applicable rent in minor units for a room & occupancy
 * during a billing period (`YYYY-MM`), honoring effective-dated rent_histories and policy.
 */
function resolveApplicableRentMinor({
  baseRentMinor,
  rentHistoryEntries = [],
  billingPeriod,
  defaultPolicy = "NEXT_FULL_CYCLE",
}) {
  const { startDate, endDate, daysInMonth } = getPeriodBounds(billingPeriod);

  // Sort chronologically by effectiveDate ascending, then createdAt ascending
  const sorted = [...rentHistoryEntries].sort((a, b) => {
    const cmp = String(a.effectiveDate).localeCompare(String(b.effectiveDate));
    if (cmp !== 0) return cmp;
    return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
  });

  if (sorted.length === 0) {
    return { rentMinor: baseRentMinor, policyApplied: "BASE_RENT" };
  }

  // Rent active on the first day of the period (effectiveDate <= startDate)
  let rentAtStart = sorted[0].previousRentMinor ?? baseRentMinor;
  for (const entry of sorted) {
    if (entry.effectiveDate <= startDate) {
      rentAtStart = entry.newRentMinor;
    }
  }

  // Changes strictly inside the period: startDate < effectiveDate <= endDate
  const midPeriodChanges = sorted.filter(
    (e) => e.effectiveDate > startDate && e.effectiveDate <= endDate
  );

  if (midPeriodChanges.length === 0) {
    return { rentMinor: rentAtStart, policyApplied: "EFFECTIVE_PERIOD_RATE" };
  }

  const lastMidChange = midPeriodChanges[midPeriodChanges.length - 1];
  const policy = lastMidChange.policy || defaultPolicy;

  if (policy === "NEXT_FULL_CYCLE") {
    // Mid-month rent changes take effect starting the next billing period
    return { rentMinor: rentAtStart, policyApplied: "NEXT_FULL_CYCLE" };
  }

  if (policy === "IMMEDIATE_CURRENT_PERIOD") {
    return {
      rentMinor: lastMidChange.newRentMinor,
      policyApplied: "IMMEDIATE_CURRENT_PERIOD",
    };
  }

  if (policy === "PRORATE_BY_DAYS") {
    // Build day segments across [startDate, endDate]
    let totalMinor = 0;
    let cursorDate = startDate;
    let cursorRent = rentAtStart;

    for (const ch of midPeriodChanges) {
      // Days before ch.effectiveDate
      const chDate = ch.effectiveDate;
      const beforeEnd = new Date(Date.parse(`${chDate}T00:00:00Z`) - 86400000)
        .toISOString()
        .slice(0, 10);
      if (beforeEnd >= cursorDate) {
        const segDays = daysBetweenInclusive(cursorDate, beforeEnd);
        totalMinor += prorateMinor(cursorRent, segDays, daysInMonth);
      }
      cursorDate = chDate;
      cursorRent = ch.newRentMinor;
    }
    const remainingDays = daysBetweenInclusive(cursorDate, endDate);
    totalMinor += prorateMinor(cursorRent, remainingDays, daysInMonth);

    return { rentMinor: totalMinor, policyApplied: "PRORATE_BY_DAYS" };
  }

  return { rentMinor: rentAtStart, policyApplied: "NEXT_FULL_CYCLE" };
}

async function getRentHistoryForRoom(db, roomId) {
  const rows = await db
    .select()
    .from(rentHistories)
    .where(eq(rentHistories.roomId, roomId))
    .orderBy(asc(rentHistories.effectiveDate), asc(rentHistories.createdAt));

  return rows.map((r) => ({
    id: r.id,
    roomId: r.roomId,
    occupancyId: r.occupancyId,
    previousRent: fromMinorUnits(r.previousRentMinor),
    previousRentMinor: r.previousRentMinor,
    newRent: fromMinorUnits(r.newRentMinor),
    newRentMinor: r.newRentMinor,
    effectiveDate: r.effectiveDate,
    policy: r.policy,
    reason: r.reason,
    createdAt: r.createdAt,
  }));
}

module.exports = {
  VALID_POLICIES,
  changeRoomRent,
  resolveApplicableRentMinor,
  getRentHistoryForRoom,
};
