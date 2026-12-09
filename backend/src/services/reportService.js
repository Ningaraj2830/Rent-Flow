const { desc } = require("drizzle-orm");
const {
  properties,
  rooms,
  tenants,
  occupancies,
  bills,
  payments,
  expenses,
  meterReadings,
  auditEvents,
} = require("../db/schema");
const { fromMinorUnits } = require("../utils/money");
const { assertValidBillingPeriod, currentMonthString, todayString } = require("../utils/dates");

function getLastNMonths(baseMonth, n = 6) {
  const [y, m] = baseMonth.split("-").map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(dt.toISOString().slice(0, 7));
  }
  return out;
}

async function getDashboardSummary(db, { month = currentMonthString(), propertyId = "" } = {}) {
  const targetMonth = assertValidBillingPeriod(month);
  const today = todayString();

  const [
    propRows,
    roomRows,
    tenantRows,
    occRows,
    billRows,
    paymentRows,
    expenseRows,
    readingRows,
    auditRows,
  ] = await Promise.all([
    db.select().from(properties),
    db.select().from(rooms),
    db.select().from(tenants),
    db.select().from(occupancies),
    db.select().from(bills).orderBy(desc(bills.createdAt)),
    db.select().from(payments).orderBy(desc(payments.paymentDate)),
    db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
    db.select().from(meterReadings),
    db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt)).limit(12),
  ]);

  const activeProps = propRows.filter((p) => p.status === "ACTIVE");
  const filteredProps = propertyId
    ? activeProps.filter((p) => p.id === propertyId)
    : activeProps;

  const activeRooms = roomRows
    .filter((r) => r.status !== "ARCHIVED")
    .filter((r) => (propertyId ? r.propertyId === propertyId : true));

  const activeOccs = occRows
    .filter((o) => o.status === "ACTIVE")
    .filter((o) => (propertyId ? o.propertyId === propertyId : true));

  const occupiedRooms = activeRooms.filter((r) => r.status === "OCCUPIED").length;
  const vacantRoomsList = activeRooms.filter((r) => r.status === "AVAILABLE");
  const occupancyRate =
    activeRooms.length > 0
      ? Math.round((occupiedRooms / activeRooms.length) * 1000) / 10
      : 0;

  const propMap = new Map(propRows.map((p) => [p.id, p]));
  const roomMap = new Map(roomRows.map((r) => [r.id, r]));
  const tenantMap = new Map(tenantRows.map((t) => [t.id, t]));

  const scopedBills = propertyId
    ? billRows.filter((b) => b.propertyId === propertyId)
    : billRows;

  const monthBills = scopedBills.filter(
    (b) => b.billingPeriod === targetMonth && !["VOID", "CANCELLED"].includes(b.status)
  );
  const billsPendingApproval = scopedBills.filter((b) =>
    ["DRAFT", "REVIEWED"].includes(b.status)
  );
  const billsPendingPayment = scopedBills.filter(
    (b) =>
      ["APPROVED", "ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(b.status) &&
      b.balanceMinor > 0
  );
  const overdueBills = billsPendingPayment.filter((b) => b.dueDate < today);

  const outstandingMinor = billsPendingPayment.reduce(
    (s, b) => s + b.balanceMinor,
    0
  );

  const validPayments = paymentRows.filter((p) => p.status === "COMPLETED");
  const monthPayments = validPayments.filter((p) => {
    const bill = billRows.find((b) => b.id === p.billId);
    const propMatch = propertyId ? bill?.propertyId === propertyId : true;
    return propMatch && p.paymentDate.toISOString().slice(0, 7) === targetMonth;
  });
  const collectedMonthMinor = monthPayments.reduce((s, p) => s + p.amountMinor, 0);

  const scopedExpenses = propertyId
    ? expenseRows.filter((e) => e.propertyId === propertyId)
    : expenseRows;
  const monthExpenses = scopedExpenses.filter(
    (e) => String(e.expenseDate).slice(0, 7) === targetMonth
  );
  const expenseMonthMinor = monthExpenses.reduce((s, e) => s + e.amountMinor, 0);

  const expectedMonthlyRentMinor = activeOccs.reduce(
    (s, o) => s + o.agreedRentMinor,
    0
  );

  // Missing meter readings for active occupancies in targetMonth
  const periodReadingRoomIds = new Set(
    readingRows
      .filter((m) => m.billingPeriod === targetMonth && m.status !== "VOID")
      .map((m) => m.roomId)
  );
  const missingReadingsCount = activeOccs.filter(
    (o) => !periodReadingRoomIds.has(o.roomId)
  ).length;

  // 6-month trend series
  const months = getLastNMonths(targetMonth, 6);
  const trends = months.map((m) => {
    const mBills = scopedBills.filter(
      (b) => b.billingPeriod === m && !["VOID", "CANCELLED", "DRAFT"].includes(b.status)
    );
    const mPays = validPayments.filter((p) => {
      const bill = billRows.find((b) => b.id === p.billId);
      const propMatch = propertyId ? bill?.propertyId === propertyId : true;
      return propMatch && p.paymentDate.toISOString().slice(0, 7) === m;
    });
    const mExps = scopedExpenses.filter(
      (e) => String(e.expenseDate).slice(0, 7) === m
    );
    const billedMinor = mBills.reduce((s, b) => s + b.totalMinor, 0);
    const paidMinor = mPays.reduce((s, p) => s + p.amountMinor, 0);
    const expMinor = mExps.reduce((s, e) => s + e.amountMinor, 0);
    return {
      month: m,
      billed: fromMinorUnits(billedMinor),
      collected: fromMinorUnits(paidMinor),
      expenses: fromMinorUnits(expMinor),
      netIncome: fromMinorUnits(paidMinor - expMinor),
    };
  });

  const alerts = [];
  if (missingReadingsCount > 0) {
    alerts.push({
      severity: "warning",
      code: "MISSING_METER_READINGS",
      message: `${missingReadingsCount} occupied room(s) missing meter readings for ${targetMonth}.`,
      targetPage: "Billing",
    });
  }
  if (billsPendingApproval.length > 0) {
    alerts.push({
      severity: "info",
      code: "PENDING_APPROVAL",
      message: `${billsPendingApproval.length} draft/reviewed bill(s) awaiting verification & approval.`,
      targetPage: "Billing",
    });
  }
  if (overdueBills.length > 0) {
    alerts.push({
      severity: "danger",
      code: "OVERDUE_BILLS",
      message: `${overdueBills.length} bill(s) are past due date.`,
      targetPage: "Billing",
    });
  }

  return {
    month: targetMonth,
    metrics: {
      totalProperties: filteredProps.length,
      totalRooms: activeRooms.length,
      occupiedRooms,
      vacantRooms: vacantRoomsList.length,
      occupancyPercentage: occupancyRate,
      activeTenants: tenantRows.filter((t) => t.status === "ACTIVE").length,
      expectedMonthlyRent: fromMinorUnits(expectedMonthlyRentMinor),
      billsGenerated: monthBills.length,
      billedTotalMonth: fromMinorUnits(
        monthBills.reduce((s, b) => s + b.totalMinor, 0)
      ),
      paymentsCollectedMonth: fromMinorUnits(collectedMonthMinor),
      expensesMonth: fromMinorUnits(expenseMonthMinor),
      netIncomeMonth: fromMinorUnits(collectedMonthMinor - expenseMonthMinor),
      outstandingBalance: fromMinorUnits(outstandingMinor),
      billsPendingApprovalCount: billsPendingApproval.length,
      billsPendingPaymentCount: billsPendingPayment.length,
      overdueBillsCount: overdueBills.length,
    },
    trends,
    alerts,
    vacantRooms: vacantRoomsList.slice(0, 10).map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber,
      propertyId: r.propertyId,
      propertyName: propMap.get(r.propertyId)?.name || "",
      monthlyRent: fromMinorUnits(r.monthlyRentMinor),
    })),
    recentBills: scopedBills.slice(0, 8).map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      billingPeriod: b.billingPeriod,
      tenantName: tenantMap.get(b.tenantId)?.fullName || "",
      roomNumber: roomMap.get(b.roomId)?.roomNumber || "",
      total: fromMinorUnits(b.totalMinor),
      balance: fromMinorUnits(b.balanceMinor),
      status: b.status,
    })),
    recentPayments: validPayments.slice(0, 8).map((p) => {
      const bill = billRows.find((b) => b.id === p.billId);
      return {
        id: p.id,
        receiptNumber: p.receiptNumber,
        billNumber: bill?.billNumber || "",
        tenantName: tenantMap.get(p.tenantId)?.fullName || "",
        amount: fromMinorUnits(p.amountMinor),
        method: p.method,
        paymentDate: p.paymentDate,
      };
    }),
    recentActivity: auditRows.map((a) => ({
      id: a.id,
      action: a.action,
      entity: a.entity,
      summary: a.summary,
      actorEmail: a.actorEmail,
      createdAt: a.createdAt,
    })),
  };
}

async function getFinancialReport(
  db,
  { month = currentMonthString(), propertyId = "", startDate = "", endDate = "" } = {}
) {
  const targetMonth = assertValidBillingPeriod(month);

  const [propRows, roomRows, tenantRows, billRows, paymentRows, expenseRows] =
    await Promise.all([
      db.select().from(properties),
      db.select().from(rooms),
      db.select().from(tenants),
      db.select().from(bills),
      db.select().from(payments),
      db.select().from(expenses),
    ]);

  const propMap = new Map(propRows.map((p) => [p.id, p]));
  const roomMap = new Map(roomRows.map((r) => [r.id, r]));
  const tenantMap = new Map(tenantRows.map((t) => [t.id, t]));

  const validBills = billRows.filter((b) => {
    if (["VOID", "CANCELLED", "DRAFT"].includes(b.status)) return false;
    if (propertyId && b.propertyId !== propertyId) return false;
    if (startDate && endDate) {
      return `${b.billingPeriod}-01` >= startDate && `${b.billingPeriod}-01` <= endDate;
    }
    return b.billingPeriod === targetMonth;
  });

  const validPayments = paymentRows.filter((p) => {
    if (p.status !== "COMPLETED") return false;
    const bill = billRows.find((b) => b.id === p.billId);
    if (propertyId && bill?.propertyId !== propertyId) return false;
    const pDate = p.paymentDate.toISOString().slice(0, 10);
    if (startDate && endDate) return pDate >= startDate && pDate <= endDate;
    return pDate.slice(0, 7) === targetMonth;
  });

  const scopedExpenses = expenseRows.filter((e) => {
    if (propertyId && e.propertyId !== propertyId) return false;
    if (startDate && endDate) {
      return e.expenseDate >= startDate && e.expenseDate <= endDate;
    }
    return String(e.expenseDate).slice(0, 7) === targetMonth;
  });

  const rentIncomeMinor = validBills.reduce((s, b) => s + b.rentMinor, 0);
  const electricityMinor = validBills.reduce(
    (s, b) => s + b.electricityAmountMinor,
    0
  );
  const extraChargesMinor = validBills.reduce(
    (s, b) => s + b.extraChargesMinor,
    0
  );
  const discountsMinor = validBills.reduce((s, b) => s + b.discountMinor, 0);
  const billedTotalMinor = validBills.reduce((s, b) => s + b.totalMinor, 0);
  const collectedMinor = validPayments.reduce((s, p) => s + p.amountMinor, 0);
  const expensesMinor = scopedExpenses.reduce((s, e) => s + e.amountMinor, 0);

  const allOutstandingMinor = billRows
    .filter((b) => !["VOID", "CANCELLED", "DRAFT"].includes(b.status))
    .filter((b) => (propertyId ? b.propertyId === propertyId : true))
    .reduce((s, b) => s + b.balanceMinor, 0);

  // Property breakdown
  const byProperty = propRows
    .filter((p) => (propertyId ? p.id === propertyId : p.status === "ACTIVE"))
    .map((p) => {
      const pBills = validBills.filter((b) => b.propertyId === p.id);
      const pExps = scopedExpenses.filter((e) => e.propertyId === p.id);
      const pPays = validPayments.filter((pay) => {
        const bill = billRows.find((b) => b.id === pay.billId);
        return bill?.propertyId === p.id;
      });
      const pRooms = roomRows.filter(
        (r) => r.propertyId === p.id && r.status !== "ARCHIVED"
      );
      return {
        propertyId: p.id,
        propertyName: p.name,
        totalRooms: pRooms.length,
        occupiedRooms: pRooms.filter((r) => r.status === "OCCUPIED").length,
        billedTotal: fromMinorUnits(pBills.reduce((s, b) => s + b.totalMinor, 0)),
        collectedTotal: fromMinorUnits(
          pPays.reduce((s, pay) => s + pay.amountMinor, 0)
        ),
        expensesTotal: fromMinorUnits(
          pExps.reduce((s, e) => s + e.amountMinor, 0)
        ),
        outstandingTotal: fromMinorUnits(
          billRows
            .filter(
              (b) =>
                b.propertyId === p.id &&
                !["VOID", "CANCELLED", "DRAFT"].includes(b.status)
            )
            .reduce((s, b) => s + b.balanceMinor, 0)
        ),
      };
    });

  // Expense category breakdown
  const expByCatMap = new Map();
  for (const e of scopedExpenses) {
    expByCatMap.set(e.category, (expByCatMap.get(e.category) || 0) + e.amountMinor);
  }
  const expensesByCategory = [...expByCatMap.entries()].map(([cat, amt]) => ({
    category: cat,
    amount: fromMinorUnits(amt),
  }));

  // Tenant balances
  const tenantBalances = tenantRows
    .filter((t) => t.status !== "ARCHIVED")
    .map((t) => {
      const tBills = billRows.filter(
        (b) =>
          b.tenantId === t.id &&
          !["VOID", "CANCELLED", "DRAFT"].includes(b.status) &&
          (!propertyId || b.propertyId === propertyId)
      );
      const billed = tBills.reduce((s, b) => s + b.totalMinor, 0);
      const paid = tBills.reduce((s, b) => s + b.amountPaidMinor, 0);
      const balance = tBills.reduce((s, b) => s + b.balanceMinor, 0);
      return {
        tenantId: t.id,
        tenantName: t.fullName,
        phone: t.phone,
        status: t.status,
        billedTotal: fromMinorUnits(billed),
        paidTotal: fromMinorUnits(paid),
        outstandingBalance: fromMinorUnits(balance),
      };
    })
    .filter((x) => x.billedTotal > 0 || x.outstandingBalance > 0);

  return {
    month: targetMonth,
    summary: {
      billsIssued: validBills.length,
      rentIncome: fromMinorUnits(rentIncomeMinor),
      electricityIncome: fromMinorUnits(electricityMinor),
      additionalCharges: fromMinorUnits(extraChargesMinor),
      discounts: fromMinorUnits(discountsMinor),
      billedTotal: fromMinorUnits(billedTotalMinor),
      collected: fromMinorUnits(collectedMinor),
      expensesTotal: fromMinorUnits(expensesMinor),
      netIncome: fromMinorUnits(collectedMinor - expensesMinor),
      outstandingTotal: fromMinorUnits(allOutstandingMinor),
    },
    byProperty,
    expensesByCategory,
    tenantBalances,
    bills: validBills.map((b) => ({
      billNumber: b.billNumber,
      billingPeriod: b.billingPeriod,
      propertyName: propMap.get(b.propertyId)?.name || "",
      roomNumber: roomMap.get(b.roomId)?.roomNumber || "",
      tenantName: tenantMap.get(b.tenantId)?.fullName || "",
      rent: fromMinorUnits(b.rentMinor),
      electricity: fromMinorUnits(b.electricityAmountMinor),
      extraCharges: fromMinorUnits(b.extraChargesMinor),
      discount: fromMinorUnits(b.discountMinor),
      total: fromMinorUnits(b.totalMinor),
      amountPaid: fromMinorUnits(b.amountPaidMinor),
      balance: fromMinorUnits(b.balanceMinor),
      status: b.status,
    })),
  };
}

function toCsv(rows) {
  return rows
    .map((r) =>
      r.map((val) => `"${String(val ?? "").replaceAll('"', '""')}"`).join(",")
    )
    .join("\r\n");
}

module.exports = {
  getLastNMonths,
  getDashboardSummary,
  getFinancialReport,
  toCsv,
};
