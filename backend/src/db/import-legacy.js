const fs = require("fs");
const path = require("path");
const { eq } = require("drizzle-orm");
const {
  properties,
  rooms,
  tenants,
  occupancies,
  rentHistories,
  meterReadings,
  bills,
  billItems,
  payments,
  paymentAllocations,
  expenses,
  auditEvents,
  settings,
} = require("./schema");
const { getDb, closeDb } = require("./index");
const { runMigrations } = require("./migrate");
const { toMinorUnits } = require("../utils/money");
const { addDaysToDate } = require("../utils/dates");

const DEFAULT_JSON_PATH = path.resolve(__dirname, "../../data/rentflow.json");
const BACKUP_DIR = path.resolve(__dirname, "../../../backups");

async function importLegacyJson(jsonPath = DEFAULT_JSON_PATH, { dryRun = false } = {}) {
  if (!fs.existsSync(jsonPath)) {
    return { skipped: true, reason: `No legacy file found at ${jsonPath}` };
  }

  const raw = fs.readFileSync(jsonPath, "utf8");
  const legacy = JSON.parse(raw);

  // Create a timestamped pre-import backup before touching PostgreSQL
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(BACKUP_DIR, `rentflow.pre-import.${stamp}.json`);
  fs.writeFileSync(backupPath, raw, "utf8");

  const summary = {
    backupPath,
    properties: 0,
    rooms: 0,
    tenants: 0,
    occupancies: 0,
    bills: 0,
    payments: 0,
    expenses: 0,
    auditEvents: 0,
    dryRun,
  };

  if (dryRun) {
    return {
      ...summary,
      properties: (legacy.properties || []).length,
      rooms: (legacy.rooms || []).length,
      tenants: (legacy.tenants || []).length,
      bills: (legacy.bills || []).length,
      payments: (legacy.payments || []).length,
      expenses: (legacy.expenses || []).length,
      auditEvents: (legacy.audit || []).length,
    };
  }

  await runMigrations();
  const { db } = getDb();

  await db.transaction(async (tx) => {
    // Settings
    if (legacy.settings) {
      await tx
        .update(settings)
        .set({
          currency: legacy.settings.currency || "INR",
          defaultElectricityRateMinor: toMinorUnits(
            legacy.settings.defaultElectricityRate ?? 8
          ),
          landlordName: legacy.settings.landlordName || "",
          landlordPhone: legacy.settings.landlordPhone || "",
          landlordAddress: legacy.settings.landlordAddress || "",
          billNotes: legacy.settings.billNotes || "",
          updatedAt: new Date(),
        })
        .where(eq(settings.id, "default"));
    }

    const propMap = new Map();
    for (const p of legacy.properties || []) {
      const [existing] = await tx
        .select()
        .from(properties)
        .where(eq(properties.legacyId, String(p.id)));
      if (existing) {
        propMap.set(String(p.id), existing.id);
        continue;
      }
      const [inserted] = await tx
        .insert(properties)
        .values({
          legacyId: String(p.id),
          name: p.name || "Imported Property",
          address: p.address || "",
          notes: p.notes || "",
          status: "ACTIVE",
        })
        .returning();
      propMap.set(String(p.id), inserted.id);
      summary.properties++;
    }

    const roomMap = new Map();
    for (const r of legacy.rooms || []) {
      const mappedPropId = propMap.get(String(r.propertyId));
      if (!mappedPropId) continue;
      const [existing] = await tx
        .select()
        .from(rooms)
        .where(eq(rooms.legacyId, String(r.id)));
      if (existing) {
        roomMap.set(String(r.id), existing);
        continue;
      }
      const rentMinor = toMinorUnits(r.monthlyRent ?? 0);
      const rateMinor = toMinorUnits(r.electricityRate ?? 8);
      const [inserted] = await tx
        .insert(rooms)
        .values({
          legacyId: String(r.id),
          propertyId: mappedPropId,
          roomNumber: String(r.roomNumber || "Room"),
          monthlyRentMinor: rentMinor,
          electricityRateMinor: rateMinor,
          lastMeterReading: Number(r.lastMeterReading ?? 0).toFixed(2),
          status: "AVAILABLE",
          notes: r.notes || "",
        })
        .returning();
      await tx.insert(rentHistories).values({
        roomId: inserted.id,
        previousRentMinor: rentMinor,
        newRentMinor: rentMinor,
        effectiveDate: (r.createdAt || new Date().toISOString()).slice(0, 10),
        policy: "NEXT_FULL_CYCLE",
        reason: "Imported initial rent",
      });
      roomMap.set(String(r.id), inserted);
      summary.rooms++;
    }

    const tenantMap = new Map();
    const occupancyMap = new Map();
    for (const t of legacy.tenants || []) {
      const [existing] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.legacyId, String(t.id)));
      let tenantRow = existing;
      if (!tenantRow) {
        const [inserted] = await tx
          .insert(tenants)
          .values({
            legacyId: String(t.id),
            fullName: t.name || "Imported Tenant",
            phone: t.phone || "0000000000",
            email: t.email || "",
            status: t.status === "VACATED" ? "VACATED" : "ACTIVE",
            notes: t.notes || "",
          })
          .returning();
        tenantRow = inserted;
        summary.tenants++;
      }
      tenantMap.set(String(t.id), tenantRow);

      const roomRow = roomMap.get(String(t.roomId));
      if (roomRow) {
        const isActive = t.status === "ACTIVE";
        const [occ] = await tx
          .insert(occupancies)
          .values({
            tenantId: tenantRow.id,
            roomId: roomRow.id,
            propertyId: roomRow.propertyId,
            moveInDate: (t.moveInDate || new Date().toISOString()).slice(0, 10),
            moveOutDate:
              !isActive && t.vacatedAt ? String(t.vacatedAt).slice(0, 10) : null,
            agreedRentMinor: roomRow.monthlyRentMinor,
            status: isActive ? "ACTIVE" : "ENDED",
          })
          .returning();
        occupancyMap.set(String(t.id), occ);
        if (isActive) {
          await tx
            .update(rooms)
            .set({ status: "OCCUPIED" })
            .where(eq(rooms.id, roomRow.id));
        }
        summary.occupancies++;
      }
    }

    const billMap = new Map();
    for (const b of legacy.bills || []) {
      const [existing] = await tx
        .select()
        .from(bills)
        .where(eq(bills.legacyId, String(b.id)));
      if (existing) {
        billMap.set(String(b.id), existing);
        continue;
      }
      const tenantRow = tenantMap.get(String(b.tenantId));
      const roomRow = roomMap.get(String(b.roomId));
      const occRow = occupancyMap.get(String(b.tenantId));
      if (!tenantRow || !roomRow || !occRow) continue;

      const statusMap = {
        DRAFT: "DRAFT",
        VERIFIED: "APPROVED",
        SENT: "ISSUED",
        PARTIALLY_PAID: "PARTIALLY_PAID",
        PAID: "PAID",
      };
      const mappedStatus = statusMap[b.status] || "DRAFT";
      const rentMinor = toMinorUnits(b.monthlyRent ?? 0);
      const elecRateMinor = toMinorUnits(b.electricityRate ?? 0);
      const elecAmtMinor = toMinorUnits(b.electricityCharge ?? 0);
      const extrasMinor = toMinorUnits(b.extraCharges ?? 0);
      const discountMinor = toMinorUnits(b.discount ?? 0);
      const totalMinor = toMinorUnits(b.total ?? 0);
      const paidMinor = toMinorUnits(b.amountPaid ?? 0);
      const balanceMinor = toMinorUnits(b.balance ?? 0);

      const [reading] = await tx
        .insert(meterReadings)
        .values({
          propertyId: roomRow.propertyId,
          roomId: roomRow.id,
          occupancyId: occRow.id,
          billingPeriod: b.billingMonth,
          previousReading: Number(b.previousReading ?? 0).toFixed(2),
          currentReading: Number(b.currentReading ?? 0).toFixed(2),
          unitsConsumed: Number(b.unitsConsumed ?? 0).toFixed(2),
          rateMinor: elecRateMinor,
          chargeMinor: elecAmtMinor,
          readingDate: `${b.billingMonth}-01`,
          status: mappedStatus === "DRAFT" ? "RECORDED" : "LOCKED_IN_BILL",
        })
        .onConflictDoNothing()
        .returning();

      const [insertedBill] = await tx
        .insert(bills)
        .values({
          legacyId: String(b.id),
          billNumber: b.billNumber,
          propertyId: roomRow.propertyId,
          roomId: roomRow.id,
          tenantId: tenantRow.id,
          occupancyId: occRow.id,
          meterReadingId: reading?.id || null,
          billingPeriod: b.billingMonth,
          rentMinor,
          previousReading: Number(b.previousReading ?? 0).toFixed(2),
          currentReading: Number(b.currentReading ?? 0).toFixed(2),
          unitsConsumed: Number(b.unitsConsumed ?? 0).toFixed(2),
          electricityRateMinor: elecRateMinor,
          electricityAmountMinor: elecAmtMinor,
          extraChargesMinor: extrasMinor,
          adjustmentsMinor: 0,
          discountMinor,
          totalMinor,
          amountPaidMinor: paidMinor,
          balanceMinor,
          dueDate: addDaysToDate(`${b.billingMonth}-01`, 7),
          status: mappedStatus,
          notes: b.notes || "",
          reviewedAt: b.verifiedAt ? new Date(b.verifiedAt) : null,
          approvedAt: b.verifiedAt ? new Date(b.verifiedAt) : null,
          issuedAt: b.sentAt ? new Date(b.sentAt) : null,
        })
        .returning();

      await tx.insert(billItems).values([
        {
          billId: insertedBill.id,
          billingPeriod: b.billingMonth,
          itemType: "RENT",
          description: "Monthly Room Rent",
          quantity: "1.00",
          unitPriceMinor: rentMinor,
          amountMinor: rentMinor,
        },
        {
          billId: insertedBill.id,
          billingPeriod: b.billingMonth,
          itemType: "ELECTRICITY",
          description: `Electricity (${b.unitsConsumed} units)`,
          quantity: Number(b.unitsConsumed ?? 0).toFixed(2),
          unitPriceMinor: elecRateMinor,
          amountMinor: elecAmtMinor,
        },
      ]);

      billMap.set(String(b.id), insertedBill);
      summary.bills++;
    }

    for (const p of legacy.payments || []) {
      const [existing] = await tx
        .select()
        .from(payments)
        .where(eq(payments.legacyId, String(p.id)));
      if (existing) continue;
      const billRow = billMap.get(String(p.billId));
      if (!billRow) continue;
      const amtMinor = toMinorUnits(p.amount ?? 0);
      const [insertedPay] = await tx
        .insert(payments)
        .values({
          legacyId: String(p.id),
          receiptNumber: `RCP-LEG-${String(p.id).toUpperCase()}`,
          billId: billRow.id,
          tenantId: billRow.tenantId,
          occupancyId: billRow.occupancyId,
          amountMinor: amtMinor,
          paymentDate: new Date(p.date || p.createdAt || Date.now()),
          method: p.method || "CASH",
          reference: p.reference || "",
          notes: p.notes || "",
          status: "COMPLETED",
        })
        .returning();
      await tx.insert(paymentAllocations).values({
        paymentId: insertedPay.id,
        billId: billRow.id,
        amountMinor: amtMinor,
        status: "ACTIVE",
      });
      summary.payments++;
    }

    for (const e of legacy.expenses || []) {
      const [existing] = await tx
        .select()
        .from(expenses)
        .where(eq(expenses.legacyId, String(e.id)));
      if (existing) continue;
      await tx.insert(expenses).values({
        legacyId: String(e.id),
        propertyId: e.propertyId ? propMap.get(String(e.propertyId)) || null : null,
        category: e.category || "Other",
        description: e.description || "Imported Expense",
        amountMinor: toMinorUnits(e.amount ?? 0),
        expenseDate: String(e.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        paymentMethod: e.paymentMethod || "CASH",
        receiptReference: e.receiptReference || "",
        notes: e.notes || "",
      });
      summary.expenses++;
    }

    for (const a of legacy.audit || []) {
      await tx.insert(auditEvents).values({
        actorEmail: "legacy-import",
        action: a.action || "IMPORT",
        entity: a.entity || "legacy",
        entityId: String(a.entityId || ""),
        summary: String(a.details || ""),
        createdAt: a.timestamp ? new Date(a.timestamp) : new Date(),
      });
      summary.auditEvents++;
    }
  });

  return summary;
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run");
  importLegacyJson(DEFAULT_JSON_PATH, { dryRun })
    .then(async (res) => {
      console.log("Legacy JSON import result:", JSON.stringify(res, null, 2));
      await closeDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Legacy import failed:", err);
      await closeDb();
      process.exit(1);
    });
}

module.exports = { importLegacyJson };
