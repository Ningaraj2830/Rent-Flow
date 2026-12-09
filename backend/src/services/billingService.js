const { eq, and, ne, desc, asc, inArray } = require("drizzle-orm");
const {
  bills,
  billItems,
  occupancies,
  rooms,
  properties,
  tenants,
  rentHistories,
  meterReadings,
  charges,
  payments,
  settings,
} = require("../db/schema");
const {
  toMinorUnits,
  fromMinorUnits,
  calculateElectricityMinor,
  calculateBillTotals,
} = require("../utils/money");
const {
  assertValidBillingPeriod,
  assertValidDateString,
  addDaysToDate,
  todayString,
} = require("../utils/dates");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
  UnprocessableError,
} = require("../utils/errors");
const { resolveApplicableRentMinor } = require("./rentService");
const { recordAudit } = require("./auditService");

function formatBill(b, extra = {}) {
  return {
    id: b.id,
    billNumber: b.billNumber,
    propertyId: b.propertyId,
    roomId: b.roomId,
    tenantId: b.tenantId,
    occupancyId: b.occupancyId,
    meterReadingId: b.meterReadingId,
    billingPeriod: b.billingPeriod,
    billingMonth: b.billingPeriod,
    monthlyRent: fromMinorUnits(b.rentMinor),
    rentMinor: b.rentMinor,
    previousReading: Number(b.previousReading),
    currentReading: Number(b.currentReading),
    unitsConsumed: Number(b.unitsConsumed),
    electricityRate: fromMinorUnits(b.electricityRateMinor),
    electricityRateMinor: b.electricityRateMinor,
    electricityCharge: fromMinorUnits(b.electricityAmountMinor),
    electricityAmountMinor: b.electricityAmountMinor,
    extraCharges: fromMinorUnits(b.extraChargesMinor),
    extraChargesMinor: b.extraChargesMinor,
    adjustments: fromMinorUnits(b.adjustmentsMinor),
    adjustmentsMinor: b.adjustmentsMinor,
    discount: fromMinorUnits(b.discountMinor),
    discountMinor: b.discountMinor,
    total: fromMinorUnits(b.totalMinor),
    totalMinor: b.totalMinor,
    amountPaid: fromMinorUnits(b.amountPaidMinor),
    amountPaidMinor: b.amountPaidMinor,
    balance: fromMinorUnits(b.balanceMinor),
    balanceMinor: b.balanceMinor,
    dueDate: b.dueDate,
    status: b.status,
    rentPolicyApplied: b.rentPolicyApplied,
    notes: b.notes || "",
    reviewedAt: b.reviewedAt,
    approvedAt: b.approvedAt,
    issuedAt: b.issuedAt,
    voidedAt: b.voidedAt,
    voidReason: b.voidReason || "",
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    ...extra,
  };
}

async function nextBillNumber(tx, billingPeriod) {
  const compact = billingPeriod.replace("-", "");
  const prefix = `RF-${compact}-`;
  const existing = await tx
    .select({ billNumber: bills.billNumber })
    .from(bills)
    .where(eq(bills.billingPeriod, billingPeriod));

  let maxSeq = 0;
  for (const row of existing) {
    if (row.billNumber.startsWith(prefix)) {
      const seq = Number(row.billNumber.slice(prefix.length));
      if (Number.isInteger(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(5, "0")}`;
}

async function findApplicableCharges(tx, { propertyId, roomId, occupancyId, billingPeriod }) {
  const all = await tx
    .select()
    .from(charges)
    .where(and(eq(charges.propertyId, propertyId), eq(charges.isActive, true)));

  return all.filter((c) => {
    const scopeMatch =
      (c.occupancyId && c.occupancyId === occupancyId) ||
      (!c.occupancyId && c.roomId && c.roomId === roomId) ||
      (!c.occupancyId && !c.roomId);
    if (!scopeMatch) return false;

    if (c.frequency === "ONE_TIME") {
      return c.billingPeriod === billingPeriod && !c.includedInBillId;
    }
    // RECURRING: starts on or before billingPeriod (if start period specified)
    if (c.billingPeriod && c.billingPeriod > billingPeriod) return false;
    return true;
  });
}

async function listBills(
  db,
  { billingPeriod, propertyId, tenantId, status, search = "" } = {}
) {
  const billRows = await db
    .select()
    .from(bills)
    .orderBy(desc(bills.billingPeriod), desc(bills.createdAt));

  const propRows = await db.select().from(properties);
  const roomRows = await db.select().from(rooms);
  const tenantRows = await db.select().from(tenants);
  const pMap = new Map(propRows.map((p) => [p.id, p]));
  const rMap = new Map(roomRows.map((r) => [r.id, r]));
  const tMap = new Map(tenantRows.map((t) => [t.id, t]));

  const q = search.trim().toLowerCase();
  const today = todayString();

  return billRows
    .filter((b) => (billingPeriod ? b.billingPeriod === billingPeriod : true))
    .filter((b) => (propertyId ? b.propertyId === propertyId : true))
    .filter((b) => (tenantId ? b.tenantId === tenantId : true))
    .filter((b) => (status ? b.status === status : true))
    .map((b) => {
      const prop = pMap.get(b.propertyId);
      const room = rMap.get(b.roomId);
      const tenant = tMap.get(b.tenantId);
      const isOverdue =
        b.balanceMinor > 0 &&
        ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(b.status) &&
        b.dueDate < today;
      return formatBill(b, {
        propertyName: prop?.name || "",
        roomNumber: room?.roomNumber || "",
        tenantName: tenant?.fullName || "",
        tenantPhone: tenant?.phone || "",
        whatsappOptIn: Boolean(tenant?.whatsappOptIn),
        isOverdue,
      });
    })
    .filter((b) => {
      if (!q) return true;
      return `${b.billNumber} ${b.tenantName} ${b.roomNumber} ${b.propertyName} ${b.status} ${b.billingPeriod}`
        .toLowerCase()
        .includes(q);
    });
}

async function getBillDetail(db, billId) {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");

  const [prop] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, bill.propertyId));
  const [room] = await db.select().from(rooms).where(eq(rooms.id, bill.roomId));
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, bill.tenantId));
  const items = await db
    .select()
    .from(billItems)
    .where(eq(billItems.billId, billId))
    .orderBy(asc(billItems.createdAt));
  const payRows = await db
    .select()
    .from(payments)
    .where(eq(payments.billId, billId))
    .orderBy(desc(payments.paymentDate));

  return {
    ...formatBill(bill, {
      propertyName: prop?.name || "",
      propertyAddress: prop?.address || "",
      roomNumber: room?.roomNumber || "",
      tenantName: tenant?.fullName || "",
      tenantPhone: tenant?.phone || "",
      tenantEmail: tenant?.email || "",
      whatsappOptIn: Boolean(tenant?.whatsappOptIn),
    }),
    items: items.map((i) => ({
      id: i.id,
      itemType: i.itemType,
      description: i.description,
      quantity: Number(i.quantity),
      unitPrice: fromMinorUnits(i.unitPriceMinor),
      amount: fromMinorUnits(i.amountMinor),
      sourceChargeId: i.sourceChargeId,
    })),
    payments: payRows.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      amount: fromMinorUnits(p.amountMinor),
      method: p.method,
      reference: p.reference,
      paymentDate: p.paymentDate,
      status: p.status,
      notes: p.notes,
    })),
  };
}

async function createDraftBillTx(tx, payload, actor, ipAddress) {
  const period = assertValidBillingPeriod(payload.billingPeriod);
  const [cfg] = await tx.select().from(settings).where(eq(settings.id, "default"));

  let occ = null;
  if (payload.occupancyId) {
    const [found] = await tx
      .select()
      .from(occupancies)
      .where(eq(occupancies.id, payload.occupancyId));
    occ = found;
  } else if (payload.tenantId) {
    const [found] = await tx
      .select()
      .from(occupancies)
      .where(
        and(
          eq(occupancies.tenantId, payload.tenantId),
          eq(occupancies.status, "ACTIVE")
        )
      );
    occ = found;
  }
  if (!occ) throw new NotFoundError("Active occupancy not found.");

  const [room] = await tx.select().from(rooms).where(eq(rooms.id, occ.roomId));
  const [prop] = await tx
    .select()
    .from(properties)
    .where(eq(properties.id, occ.propertyId));
  const [tenant] = await tx
    .select()
    .from(tenants)
    .where(eq(tenants.id, occ.tenantId));

  // Prevent duplicate active bill for occupancy + period
  const dup = await tx
    .select()
    .from(bills)
    .where(
      and(
        eq(bills.occupancyId, occ.id),
        eq(bills.billingPeriod, period),
        ne(bills.status, "VOID"),
        ne(bills.status, "CANCELLED")
      )
    );
  if (dup.length > 0) {
    throw new ConflictError(
      `A bill already exists for ${tenant.fullName} (Room ${room.roomNumber}) for ${period}.`
    );
  }

  // Rent calculation honoring effective-dated rent_histories
  const rhRows = await tx
    .select()
    .from(rentHistories)
    .where(eq(rentHistories.roomId, room.id));

  let rentMinor;
  let rentPolicyApplied = "OVERRIDE";
  if (payload.monthlyRent !== undefined && payload.monthlyRent !== "") {
    rentMinor = toMinorUnits(payload.monthlyRent, { fieldName: "Monthly rent" });
  } else {
    const resolved = resolveApplicableRentMinor({
      baseRentMinor: occ.agreedRentMinor ?? room.monthlyRentMinor,
      rentHistoryEntries: rhRows,
      billingPeriod: period,
      defaultPolicy: cfg?.rentChangePolicy || "NEXT_FULL_CYCLE",
    });
    rentMinor = resolved.rentMinor;
    rentPolicyApplied = resolved.policyApplied;
  }

  // Meter reading resolution
  let [reading] = await tx
    .select()
    .from(meterReadings)
    .where(
      and(
        eq(meterReadings.roomId, room.id),
        eq(meterReadings.billingPeriod, period),
        ne(meterReadings.status, "VOID")
      )
    );

  const rateMinor =
    payload.electricityRate !== undefined && payload.electricityRate !== ""
      ? toMinorUnits(payload.electricityRate, { fieldName: "Electricity rate" })
      : reading?.rateMinor ?? room.electricityRateMinor;

  let elecCalc;
  if (reading && payload.currentReading === undefined) {
    elecCalc = {
      previousReading: Number(reading.previousReading),
      currentReading: Number(reading.currentReading),
      unitsConsumed: Number(reading.unitsConsumed),
      chargeMinor: reading.chargeMinor,
    };
  } else if (payload.currentReading !== undefined && payload.currentReading !== "") {
    const prev =
      payload.previousReading !== undefined && payload.previousReading !== ""
        ? Number(payload.previousReading)
        : Number(room.lastMeterReading);
    if (prev !== Number(room.lastMeterReading)) {
      throw new ValidationError(
        `Previous reading (${prev}) must match room ${room.roomNumber}'s latest reading (${room.lastMeterReading}).`
      );
    }
    try {
      elecCalc = calculateElectricityMinor(prev, payload.currentReading, rateMinor);
    } catch (err) {
      throw new ValidationError(err.message);
    }

    if (!reading) {
      const [createdReading] = await tx
        .insert(meterReadings)
        .values({
          propertyId: prop.id,
          roomId: room.id,
          occupancyId: occ.id,
          billingPeriod: period,
          previousReading: elecCalc.previousReading.toFixed(2),
          currentReading: elecCalc.currentReading.toFixed(2),
          unitsConsumed: elecCalc.unitsConsumed.toFixed(2),
          rateMinor,
          chargeMinor: elecCalc.chargeMinor,
          readingDate: todayString(),
          status: "RECORDED",
          recordedByUserId: actor?.id || null,
        })
        .returning();
      reading = createdReading;
    }
  } else {
    throw new UnprocessableError(
      `Missing meter reading for room ${room.roomNumber} in ${period}. Record meter reading first.`
    );
  }

  // Charges & Discounts
  const applicableCharges = await findApplicableCharges(tx, {
    propertyId: prop.id,
    roomId: room.id,
    occupancyId: occ.id,
    billingPeriod: period,
  });

  let extraChargesMinor = payload.extraCharges
    ? toMinorUnits(payload.extraCharges, { fieldName: "Extra charges" })
    : 0;
  let adjustmentsMinor = payload.adjustments
    ? toMinorUnits(payload.adjustments, {
        allowNegative: true,
        fieldName: "Adjustments",
      })
    : 0;
  let discountMinor = payload.discount
    ? toMinorUnits(payload.discount, { fieldName: "Discount" })
    : 0;

  for (const ch of applicableCharges) {
    if (ch.kind === "CHARGE") extraChargesMinor += ch.amountMinor;
    else if (ch.kind === "ADJUSTMENT") adjustmentsMinor += ch.amountMinor;
    else if (ch.kind === "DISCOUNT") discountMinor += ch.amountMinor;
  }

  let totals;
  try {
    totals = calculateBillTotals({
      rentMinor,
      electricityMinor: elecCalc.chargeMinor,
      extraChargesMinor,
      adjustmentsMinor,
      discountMinor,
    });
  } catch (err) {
    throw new ValidationError(err.message);
  }

  const dueDays = prop.dueDaysAfterIssue || cfg?.defaultDueDays || 7;
  const dueDate = payload.dueDate
    ? assertValidDateString(payload.dueDate, "Due date")
    : addDaysToDate(todayString(), dueDays);

  const billNumber = await nextBillNumber(tx, period);

  const [createdBill] = await tx
    .insert(bills)
    .values({
      billNumber,
      propertyId: prop.id,
      roomId: room.id,
      tenantId: tenant.id,
      occupancyId: occ.id,
      meterReadingId: reading?.id || null,
      billingPeriod: period,
      rentMinor,
      previousReading: elecCalc.previousReading.toFixed(2),
      currentReading: elecCalc.currentReading.toFixed(2),
      unitsConsumed: elecCalc.unitsConsumed.toFixed(2),
      electricityRateMinor: rateMinor,
      electricityAmountMinor: elecCalc.chargeMinor,
      extraChargesMinor,
      adjustmentsMinor,
      discountMinor,
      totalMinor: totals.totalMinor,
      amountPaidMinor: 0,
      balanceMinor: totals.totalMinor,
      dueDate,
      status: "DRAFT",
      rentPolicyApplied,
      notes: String(payload.notes || "").trim(),
    })
    .returning();

  const itemsToInsert = [
    {
      billId: createdBill.id,
      billingPeriod: period,
      itemType: "RENT",
      description: `Monthly Rent (${rentPolicyApplied})`,
      quantity: "1.00",
      unitPriceMinor: rentMinor,
      amountMinor: rentMinor,
    },
    {
      billId: createdBill.id,
      billingPeriod: period,
      itemType: "ELECTRICITY",
      description: `Electricity (${elecCalc.previousReading} → ${elecCalc.currentReading})`,
      quantity: elecCalc.unitsConsumed.toFixed(2),
      unitPriceMinor: rateMinor,
      amountMinor: elecCalc.chargeMinor,
    },
  ];

  if (payload.extraCharges && toMinorUnits(payload.extraCharges) > 0) {
    const val = toMinorUnits(payload.extraCharges);
    itemsToInsert.push({
      billId: createdBill.id,
      billingPeriod: period,
      itemType: "CHARGE",
      description: "Additional Charges (Manual)",
      quantity: "1.00",
      unitPriceMinor: val,
      amountMinor: val,
    });
  }
  if (payload.discount && toMinorUnits(payload.discount) > 0) {
    const val = toMinorUnits(payload.discount);
    itemsToInsert.push({
      billId: createdBill.id,
      billingPeriod: period,
      itemType: "DISCOUNT",
      description: "Discount (Manual)",
      quantity: "1.00",
      unitPriceMinor: val,
      amountMinor: val,
    });
  }

  for (const ch of applicableCharges) {
    itemsToInsert.push({
      billId: createdBill.id,
      sourceChargeId: ch.id,
      billingPeriod: period,
      itemType: ch.kind,
      description: `${ch.category}: ${ch.description}`,
      quantity: "1.00",
      unitPriceMinor: ch.amountMinor,
      amountMinor: ch.amountMinor,
    });
    if (ch.frequency === "ONE_TIME") {
      await tx
        .update(charges)
        .set({ includedInBillId: createdBill.id, updatedAt: new Date() })
        .where(eq(charges.id, ch.id));
    }
  }

  await tx.insert(billItems).values(itemsToInsert);

  await recordAudit(tx, {
    actor,
    action: "CREATE_DRAFT",
    entity: "bill",
    entityId: createdBill.id,
    summary: `Created draft bill ${createdBill.billNumber} for ${tenant.fullName} (${period})`,
    afterState: createdBill,
    ipAddress,
  });

  return formatBill(createdBill, {
    propertyName: prop.name,
    roomNumber: room.roomNumber,
    tenantName: tenant.fullName,
    tenantPhone: tenant.phone,
  });
}

async function createDraftBill(db, payload, actor, ipAddress) {
  return db.transaction((tx) => createDraftBillTx(tx, payload, actor, ipAddress));
}

async function previewBillingBatch(db, { billingPeriod, propertyId = "" }) {
  const period = assertValidBillingPeriod(billingPeriod);
  const [cfg] = await db.select().from(settings).where(eq(settings.id, "default"));

  const occRows = await db
    .select({ occ: occupancies, room: rooms, prop: properties, tenant: tenants })
    .from(occupancies)
    .innerJoin(rooms, eq(occupancies.roomId, rooms.id))
    .innerJoin(properties, eq(occupancies.propertyId, properties.id))
    .innerJoin(tenants, eq(occupancies.tenantId, tenants.id))
    .where(eq(occupancies.status, "ACTIVE"));

  const filtered = propertyId
    ? occRows.filter((x) => x.prop.id === propertyId)
    : occRows;

  const existingBills = await db
    .select()
    .from(bills)
    .where(
      and(
        eq(bills.billingPeriod, period),
        ne(bills.status, "VOID"),
        ne(bills.status, "CANCELLED")
      )
    );
  const billedOccIds = new Set(existingBills.map((b) => b.occupancyId));

  const readings = await db
    .select()
    .from(meterReadings)
    .where(
      and(
        eq(meterReadings.billingPeriod, period),
        ne(meterReadings.status, "VOID")
      )
    );
  const readingByRoom = new Map(readings.map((r) => [r.roomId, r]));

  const allRentHist = await db.select().from(rentHistories);
  const allCharges = await db
    .select()
    .from(charges)
    .where(eq(charges.isActive, true));

  const items = [];
  for (const { occ, room, prop, tenant } of filtered) {
    const alreadyBilled = billedOccIds.has(occ.id);
    const reading = readingByRoom.get(room.id);
    const missingTenantPhone = !String(tenant.phone || "").trim();

    const rhRows = allRentHist.filter((r) => r.roomId === room.id);
    const { rentMinor, policyApplied } = resolveApplicableRentMinor({
      baseRentMinor: occ.agreedRentMinor ?? room.monthlyRentMinor,
      rentHistoryEntries: rhRows,
      billingPeriod: period,
      defaultPolicy: cfg?.rentChangePolicy || "NEXT_FULL_CYCLE",
    });

    const appCharges = allCharges.filter((c) => {
      if (c.propertyId !== prop.id) return false;
      const scopeMatch =
        (c.occupancyId && c.occupancyId === occ.id) ||
        (!c.occupancyId && c.roomId && c.roomId === room.id) ||
        (!c.occupancyId && !c.roomId);
      if (!scopeMatch) return false;
      if (c.frequency === "ONE_TIME") {
        return c.billingPeriod === period && !c.includedInBillId;
      }
      if (c.billingPeriod && c.billingPeriod > period) return false;
      return true;
    });

    const extraMinor = appCharges
      .filter((c) => c.kind === "CHARGE")
      .reduce((s, c) => s + c.amountMinor, 0);
    const adjMinor = appCharges
      .filter((c) => c.kind === "ADJUSTMENT")
      .reduce((s, c) => s + c.amountMinor, 0);
    const discMinor = appCharges
      .filter((c) => c.kind === "DISCOUNT")
      .reduce((s, c) => s + c.amountMinor, 0);

    const elecMinor = reading ? reading.chargeMinor : 0;
    let totalMinor = 0;
    let calcError = null;
    try {
      totalMinor = calculateBillTotals({
        rentMinor,
        electricityMinor: elecMinor,
        extraChargesMinor: extraMinor,
        adjustmentsMinor: adjMinor,
        discountMinor: discMinor,
      }).totalMinor;
    } catch (err) {
      calcError = err.message;
    }

    let readiness = "READY";
    if (alreadyBilled) readiness = "ALREADY_BILLED";
    else if (!reading) readiness = "MISSING_READING";
    else if (missingTenantPhone) readiness = "MISSING_TENANT_INFO";
    else if (calcError) readiness = "ERROR";

    items.push({
      occupancyId: occ.id,
      propertyId: prop.id,
      propertyName: prop.name,
      roomId: room.id,
      roomNumber: room.roomNumber,
      tenantId: tenant.id,
      tenantName: tenant.fullName,
      tenantPhone: tenant.phone,
      readiness,
      error: calcError,
      rent: fromMinorUnits(rentMinor),
      rentPolicyApplied: policyApplied,
      unitsConsumed: reading ? Number(reading.unitsConsumed) : 0,
      electricityAmount: fromMinorUnits(elecMinor),
      extraCharges: fromMinorUnits(extraMinor),
      adjustments: fromMinorUnits(adjMinor),
      discount: fromMinorUnits(discMinor),
      estimatedTotal: fromMinorUnits(totalMinor),
    });
  }

  return {
    billingPeriod: period,
    totalActiveOccupancies: items.length,
    readyCount: items.filter((i) => i.readiness === "READY").length,
    alreadyBilledCount: items.filter((i) => i.readiness === "ALREADY_BILLED").length,
    missingReadingCount: items.filter((i) => i.readiness === "MISSING_READING").length,
    errorCount: items.filter((i) => ["ERROR", "MISSING_TENANT_INFO"].includes(i.readiness)).length,
    items,
  };
}

async function generateBillingBatch(db, { billingPeriod, propertyId = "" }, actor, ipAddress) {
  const preview = await previewBillingBatch(db, { billingPeriod, propertyId });
  const created = [];
  const skipped = [];
  const errors = [];

  for (const item of preview.items) {
    if (item.readiness === "ALREADY_BILLED") {
      skipped.push({ occupancyId: item.occupancyId, roomNumber: item.roomNumber, reason: "Already billed" });
      continue;
    }
    if (item.readiness !== "READY") {
      errors.push({
        occupancyId: item.occupancyId,
        roomNumber: item.roomNumber,
        tenantName: item.tenantName,
        reason: item.error || item.readiness,
      });
      continue;
    }

    try {
      const bill = await createDraftBill(
        db,
        { occupancyId: item.occupancyId, billingPeriod: preview.billingPeriod },
        actor,
        ipAddress
      );
      created.push(bill);
    } catch (err) {
      if (err instanceof ConflictError) {
        skipped.push({ occupancyId: item.occupancyId, roomNumber: item.roomNumber, reason: err.message });
      } else {
        errors.push({ occupancyId: item.occupancyId, roomNumber: item.roomNumber, reason: err.message });
      }
    }
  }

  return {
    billingPeriod: preview.billingPeriod,
    createdCount: created.length,
    skippedCount: skipped.length,
    errorCount: errors.length,
    created,
    skipped,
    errors,
  };
}

async function updateDraftBill(db, billId, payload, actor, ipAddress) {
  const [existing] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!existing) throw new NotFoundError("Bill not found.");
  if (existing.status !== "DRAFT") {
    throw new ConflictError(
      `Bill ${existing.billNumber} is ${existing.status}. Verified/issued bills cannot be silently edited.`
    );
  }

  const rentMinor =
    payload.monthlyRent !== undefined
      ? toMinorUnits(payload.monthlyRent, { fieldName: "Monthly rent" })
      : existing.rentMinor;
  const rateMinor =
    payload.electricityRate !== undefined
      ? toMinorUnits(payload.electricityRate, { fieldName: "Electricity rate" })
      : existing.electricityRateMinor;

  let elecCalc;
  try {
    elecCalc = calculateElectricityMinor(
      Number(existing.previousReading),
      payload.currentReading !== undefined
        ? payload.currentReading
        : Number(existing.currentReading),
      rateMinor
    );
  } catch (err) {
    throw new ValidationError(err.message);
  }

  const extraChargesMinor =
    payload.extraCharges !== undefined
      ? toMinorUnits(payload.extraCharges, { fieldName: "Extra charges" })
      : existing.extraChargesMinor;
  const adjustmentsMinor =
    payload.adjustments !== undefined
      ? toMinorUnits(payload.adjustments, {
          allowNegative: true,
          fieldName: "Adjustments",
        })
      : existing.adjustmentsMinor;
  const discountMinor =
    payload.discount !== undefined
      ? toMinorUnits(payload.discount, { fieldName: "Discount" })
      : existing.discountMinor;

  let totals;
  try {
    totals = calculateBillTotals({
      rentMinor,
      electricityMinor: elecCalc.chargeMinor,
      extraChargesMinor,
      adjustmentsMinor,
      discountMinor,
    });
  } catch (err) {
    throw new ValidationError(err.message);
  }

  const dueDate = payload.dueDate
    ? assertValidDateString(payload.dueDate, "Due date")
    : existing.dueDate;

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(bills)
      .set({
        rentMinor,
        currentReading: elecCalc.currentReading.toFixed(2),
        unitsConsumed: elecCalc.unitsConsumed.toFixed(2),
        electricityRateMinor: rateMinor,
        electricityAmountMinor: elecCalc.chargeMinor,
        extraChargesMinor,
        adjustmentsMinor,
        discountMinor,
        totalMinor: totals.totalMinor,
        balanceMinor: totals.totalMinor,
        dueDate,
        notes:
          payload.notes !== undefined
            ? String(payload.notes || "").trim()
            : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(bills.id, billId))
      .returning();

    if (existing.meterReadingId) {
      await tx
        .update(meterReadings)
        .set({
          currentReading: elecCalc.currentReading.toFixed(2),
          unitsConsumed: elecCalc.unitsConsumed.toFixed(2),
          rateMinor,
          chargeMinor: elecCalc.chargeMinor,
          updatedAt: new Date(),
        })
        .where(eq(meterReadings.id, existing.meterReadingId));
    }

    await recordAudit(tx, {
      actor,
      action: "UPDATE_DRAFT",
      entity: "bill",
      entityId: billId,
      summary: `Updated draft bill ${updated.billNumber}`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return formatBill(updated);
  });
}

async function reviewBill(db, billId, actor, ipAddress) {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");
  if (bill.status !== "DRAFT") {
    throw new ConflictError("Only DRAFT bills can be marked as REVIEWED.");
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(bills)
      .set({
        status: "REVIEWED",
        reviewedAt: new Date(),
        reviewedByUserId: actor?.id || null,
        updatedAt: new Date(),
      })
      .where(eq(bills.id, billId))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "REVIEW",
      entity: "bill",
      entityId: billId,
      summary: `Reviewed bill ${bill.billNumber}`,
      ipAddress,
    });
    return formatBill(updated);
  });
}

async function approveBillTx(tx, billId, actor, ipAddress) {
  const [bill] = await tx.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");
  if (!["DRAFT", "REVIEWED"].includes(bill.status)) {
    throw new ConflictError("Only DRAFT or REVIEWED bills can be approved.");
  }

  const [room] = await tx.select().from(rooms).where(eq(rooms.id, bill.roomId));
  if (Number(room.lastMeterReading) !== Number(bill.previousReading)) {
    throw new ConflictError(
      `Room ${room.roomNumber}'s latest meter reading (${room.lastMeterReading}) no longer matches bill previous reading (${bill.previousReading}).`
    );
  }

  await tx
    .update(rooms)
    .set({
      lastMeterReading: Number(bill.currentReading).toFixed(2),
      updatedAt: new Date(),
    })
    .where(eq(rooms.id, room.id));

  if (bill.meterReadingId) {
    await tx
      .update(meterReadings)
      .set({ status: "LOCKED_IN_BILL", updatedAt: new Date() })
      .where(eq(meterReadings.id, bill.meterReadingId));
  }

  const now = new Date();
  const [updated] = await tx
    .update(bills)
    .set({
      status: "APPROVED",
      reviewedAt: bill.reviewedAt || now,
      reviewedByUserId: bill.reviewedByUserId || actor?.id || null,
      approvedAt: now,
      approvedByUserId: actor?.id || null,
      updatedAt: now,
    })
    .where(eq(bills.id, billId))
    .returning();

  await recordAudit(tx, {
    actor,
    action: "APPROVE",
    entity: "bill",
    entityId: billId,
    summary: `Approved bill ${bill.billNumber} and locked meter reading ${bill.currentReading}`,
    ipAddress,
  });

  return formatBill(updated);
}

async function approveBill(db, billId, actor, ipAddress) {
  return db.transaction((tx) => approveBillTx(tx, billId, actor, ipAddress));
}

async function batchApproveBills(db, billIds, actor, ipAddress) {
  if (!Array.isArray(billIds) || billIds.length === 0) {
    throw new ValidationError("Select at least one bill to approve.");
  }
  return db.transaction(async (tx) => {
    const approved = [];
    for (const id of billIds) {
      approved.push(await approveBillTx(tx, id, actor, ipAddress));
    }
    return approved;
  });
}

async function issueBill(db, billId, actor, ipAddress) {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");
  if (bill.status !== "APPROVED") {
    throw new ConflictError("Bill must be APPROVED before issuance.");
  }

  return db.transaction(async (tx) => {
    const now = new Date();
    const [updated] = await tx
      .update(bills)
      .set({
        status: bill.balanceMinor === 0 ? "PAID" : "ISSUED",
        issuedAt: now,
        issuedByUserId: actor?.id || null,
        updatedAt: now,
      })
      .where(eq(bills.id, billId))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "ISSUE",
      entity: "bill",
      entityId: billId,
      summary: `Issued bill ${bill.billNumber}`,
      ipAddress,
    });
    return formatBill(updated);
  });
}

async function voidBill(db, billId, { reason = "" }, actor, ipAddress) {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");
  if (bill.amountPaidMinor > 0) {
    throw new ConflictError(
      "Cannot void a bill with active payments. Reverse payments first."
    );
  }
  if (["VOID", "CANCELLED"].includes(bill.status)) {
    throw new ConflictError("Bill is already voided or cancelled.");
  }

  const cleanReason = String(reason || "").trim();
  if (!cleanReason) {
    throw new ValidationError("A reason is required to void a bill.");
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(bills)
      .set({
        status: "VOID",
        voidedAt: new Date(),
        voidReason: cleanReason,
        updatedAt: new Date(),
      })
      .where(eq(bills.id, billId))
      .returning();

    // Release one-time charges linked to this voided bill so they can be re-billed cleanly
    await tx
      .update(charges)
      .set({ includedInBillId: null, updatedAt: new Date() })
      .where(eq(charges.includedInBillId, billId));

    await recordAudit(tx, {
      actor,
      action: "VOID",
      entity: "bill",
      entityId: billId,
      summary: `Voided bill ${bill.billNumber}: ${cleanReason}`,
      beforeState: bill,
      afterState: updated,
      ipAddress,
    });

    return formatBill(updated);
  });
}

module.exports = {
  formatBill,
  listBills,
  getBillDetail,
  createDraftBill,
  previewBillingBatch,
  generateBillingBatch,
  updateDraftBill,
  reviewBill,
  approveBill,
  batchApproveBills,
  issueBill,
  voidBill,
};
