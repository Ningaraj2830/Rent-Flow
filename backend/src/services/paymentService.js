const { eq, and, desc, sql } = require("drizzle-orm");
const {
  payments,
  paymentAllocations,
  bills,
  tenants,
  rooms,
  properties,
} = require("../db/schema");
const { toMinorUnits, fromMinorUnits } = require("../utils/money");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
} = require("../utils/errors");
const { recordAudit } = require("./auditService");

const VALID_METHODS = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
  "CARD",
  "OTHER",
];

function formatPayment(p, extra = {}) {
  return {
    id: p.id,
    receiptNumber: p.receiptNumber,
    billId: p.billId,
    tenantId: p.tenantId,
    occupancyId: p.occupancyId,
    amount: fromMinorUnits(p.amountMinor),
    amountMinor: p.amountMinor,
    paymentDate: p.paymentDate,
    method: p.method,
    reference: p.reference || "",
    status: p.status,
    reversedAt: p.reversedAt,
    reversalReason: p.reversalReason || "",
    notes: p.notes || "",
    createdAt: p.createdAt,
    ...extra,
  };
}

async function nextReceiptNumber(tx, dateObj) {
  const ym = dateObj.toISOString().slice(0, 7).replace("-", "");
  const prefix = `RCP-${ym}-`;
  const all = await tx.select({ receiptNumber: payments.receiptNumber }).from(payments);
  let maxSeq = 0;
  for (const row of all) {
    if (row.receiptNumber.startsWith(prefix)) {
      const seq = Number(row.receiptNumber.slice(prefix.length));
      if (Number.isInteger(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(5, "0")}`;
}

async function recalculateBillBalanceTx(tx, billId) {
  const [bill] = await tx.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");

  const allocs = await tx
    .select()
    .from(paymentAllocations)
    .where(
      and(
        eq(paymentAllocations.billId, billId),
        eq(paymentAllocations.status, "ACTIVE")
      )
    );

  const amountPaidMinor = allocs.reduce((s, a) => s + a.amountMinor, 0);
  const balanceMinor = Math.max(0, bill.totalMinor - amountPaidMinor);

  let nextStatus = bill.status;
  if (!["VOID", "CANCELLED"].includes(bill.status)) {
    if (balanceMinor === 0 && bill.totalMinor >= 0) {
      nextStatus = "PAID";
    } else if (amountPaidMinor > 0) {
      nextStatus = "PARTIALLY_PAID";
    } else if (bill.issuedAt) {
      nextStatus = "ISSUED";
    } else if (bill.approvedAt) {
      nextStatus = "APPROVED";
    }
  }

  const [updated] = await tx
    .update(bills)
    .set({
      amountPaidMinor,
      balanceMinor,
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(eq(bills.id, billId))
    .returning();

  return updated;
}

async function listPayments(db, { month = "", billId = "", tenantId = "" } = {}) {
  const rows = await db
    .select()
    .from(payments)
    .orderBy(desc(payments.paymentDate), desc(payments.createdAt));

  const billRows = await db.select().from(bills);
  const tenantRows = await db.select().from(tenants);
  const roomRows = await db.select().from(rooms);
  const propRows = await db.select().from(properties);

  const bMap = new Map(billRows.map((b) => [b.id, b]));
  const tMap = new Map(tenantRows.map((t) => [t.id, t]));
  const rMap = new Map(roomRows.map((r) => [r.id, r]));
  const pMap = new Map(propRows.map((p) => [p.id, p]));

  return rows
    .filter((p) =>
      month ? p.paymentDate.toISOString().slice(0, 7) === month : true
    )
    .filter((p) => (billId ? p.billId === billId : true))
    .filter((p) => (tenantId ? p.tenantId === tenantId : true))
    .map((p) => {
      const bill = bMap.get(p.billId);
      const tenant = tMap.get(p.tenantId);
      const room = bill ? rMap.get(bill.roomId) : null;
      const prop = bill ? pMap.get(bill.propertyId) : null;
      return formatPayment(p, {
        billNumber: bill?.billNumber || "",
        billingPeriod: bill?.billingPeriod || "",
        tenantName: tenant?.fullName || "",
        roomNumber: room?.roomNumber || "",
        propertyName: prop?.name || "",
      });
    });
}

async function recordPayment(
  db,
  billId,
  { amount, method = "CASH", reference = "", paymentDate, notes = "", idempotencyKey },
  actor,
  ipAddress
) {
  const cleanMethod = String(method || "CASH").toUpperCase();
  if (!VALID_METHODS.includes(cleanMethod)) {
    throw new ValidationError(
      `Payment method must be one of: ${VALID_METHODS.join(", ")}.`
    );
  }

  const amountMinor = toMinorUnits(amount, { fieldName: "Payment amount" });
  if (amountMinor <= 0) {
    throw new ValidationError("Payment amount must be greater than zero.");
  }

  const payDate = paymentDate ? new Date(paymentDate) : new Date();
  if (Number.isNaN(payDate.getTime())) {
    throw new ValidationError("Invalid payment date.");
  }

  return db.transaction(async (tx) => {
    if (idempotencyKey) {
      const [existingIdem] = await tx
        .select()
        .from(payments)
        .where(eq(payments.idempotencyKey, String(idempotencyKey)));
      if (existingIdem) {
        const [bill] = await tx
          .select()
          .from(bills)
          .where(eq(bills.id, existingIdem.billId));
        return {
          payment: formatPayment(existingIdem, { billNumber: bill?.billNumber || "" }),
          bill: {
            id: bill.id,
            billNumber: bill.billNumber,
            amountPaid: fromMinorUnits(bill.amountPaidMinor),
            balance: fromMinorUnits(bill.balanceMinor),
            status: bill.status,
          },
          deduplicated: true,
        };
      }
    }

    // Lock the bill row inside the transaction to prevent concurrent overpayment races
    await tx.execute(sql`SELECT id FROM bills WHERE id = ${billId} FOR UPDATE`);
    const [bill] = await tx.select().from(bills).where(eq(bills.id, billId));
    if (!bill) throw new NotFoundError("Bill not found.");

    if (["DRAFT", "REVIEWED", "VOID", "CANCELLED"].includes(bill.status)) {
      throw new ConflictError(
        `Bill ${bill.billNumber} must be APPROVED or ISSUED before recording payments (current: ${bill.status}).`
      );
    }
    if (bill.balanceMinor <= 0) {
      throw new ConflictError("This bill is already fully paid.");
    }
    if (amountMinor > bill.balanceMinor) {
      throw new ValidationError(
        `Payment amount (${fromMinorUnits(amountMinor)}) exceeds outstanding balance (${fromMinorUnits(bill.balanceMinor)}).`
      );
    }

    const receiptNumber = await nextReceiptNumber(tx, payDate);

    const [createdPay] = await tx
      .insert(payments)
      .values({
        receiptNumber,
        billId: bill.id,
        tenantId: bill.tenantId,
        occupancyId: bill.occupancyId,
        amountMinor,
        paymentDate: payDate,
        method: cleanMethod,
        reference: String(reference || "").trim(),
        idempotencyKey: idempotencyKey ? String(idempotencyKey).trim() : null,
        status: "COMPLETED",
        notes: String(notes || "").trim(),
        recordedByUserId: actor?.id || null,
      })
      .returning();

    await tx.insert(paymentAllocations).values({
      paymentId: createdPay.id,
      billId: bill.id,
      amountMinor,
      status: "ACTIVE",
    });

    const updatedBill = await recalculateBillBalanceTx(tx, bill.id);

    await recordAudit(tx, {
      actor,
      action: "RECORD_PAYMENT",
      entity: "payment",
      entityId: createdPay.id,
      summary: `Recorded ${cleanMethod} payment ${receiptNumber} of ${fromMinorUnits(
        amountMinor
      )} on ${bill.billNumber}`,
      afterState: createdPay,
      ipAddress,
    });

    return {
      payment: formatPayment(createdPay, { billNumber: bill.billNumber }),
      bill: {
        id: updatedBill.id,
        billNumber: updatedBill.billNumber,
        total: fromMinorUnits(updatedBill.totalMinor),
        amountPaid: fromMinorUnits(updatedBill.amountPaidMinor),
        balance: fromMinorUnits(updatedBill.balanceMinor),
        status: updatedBill.status,
      },
    };
  });
}

async function reversePayment(db, paymentId, { reason }, actor, ipAddress) {
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) {
    throw new ValidationError("A reversal reason is required.");
  }

  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId));
    if (!payment) throw new NotFoundError("Payment not found.");
    if (payment.status === "REVERSED") {
      throw new ConflictError("Payment has already been reversed.");
    }

    await tx.execute(
      sql`SELECT id FROM bills WHERE id = ${payment.billId} FOR UPDATE`
    );

    const [reversed] = await tx
      .update(payments)
      .set({
        status: "REVERSED",
        reversedAt: new Date(),
        reversalReason: cleanReason,
      })
      .where(eq(payments.id, paymentId))
      .returning();

    await tx
      .update(paymentAllocations)
      .set({ status: "REVERSED" })
      .where(eq(paymentAllocations.paymentId, paymentId));

    const updatedBill = await recalculateBillBalanceTx(tx, payment.billId);

    await recordAudit(tx, {
      actor,
      action: "REVERSE_PAYMENT",
      entity: "payment",
      entityId: paymentId,
      summary: `Reversed payment ${payment.receiptNumber}: ${cleanReason}`,
      beforeState: payment,
      afterState: reversed,
      ipAddress,
    });

    return {
      payment: formatPayment(reversed),
      bill: {
        id: updatedBill.id,
        billNumber: updatedBill.billNumber,
        amountPaid: fromMinorUnits(updatedBill.amountPaidMinor),
        balance: fromMinorUnits(updatedBill.balanceMinor),
        status: updatedBill.status,
      },
    };
  });
}

module.exports = {
  VALID_METHODS,
  formatPayment,
  recalculateBillBalanceTx,
  listPayments,
  recordPayment,
  reversePayment,
};
