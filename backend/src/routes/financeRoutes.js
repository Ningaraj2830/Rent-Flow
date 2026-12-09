const express = require("express");
const { getDb } = require("../db");
const { asyncHandler } = require("../middleware/auth");
const { listPayments, reversePayment } = require("../services/paymentService");
const {
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
} = require("../services/expenseService");
const {
  getDashboardSummary,
  getFinancialReport,
  toCsv,
} = require("../services/reportService");
const { currentMonthString } = require("../utils/dates");

const router = express.Router();

router.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await getDashboardSummary(db, {
        month: req.query.month || currentMonthString(),
        propertyId: req.query.propertyId || "",
      })
    );
  })
);

// Payments
router.get(
  "/payments",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listPayments(db, {
        month: req.query.month || "",
        billId: req.query.billId || "",
        tenantId: req.query.tenantId || "",
      })
    );
  })
);

router.post(
  "/payments/:id/reverse",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await reversePayment(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

// Expenses
router.get(
  "/expenses",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listExpenses(db, {
        month: req.query.month || "",
        propertyId: req.query.propertyId || "",
        category: req.query.category || "",
        startDate: req.query.startDate || "",
        endDate: req.query.endDate || "",
      })
    );
  })
);

router.post(
  "/expenses",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await createExpense(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(created);
  })
);

router.patch(
  "/expenses/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await updateExpense(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

router.delete(
  "/expenses/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await deleteExpense(db, req.params.id, req.user, req.clientIp));
  })
);

// Reports
router.get(
  "/reports/monthly",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await getFinancialReport(db, {
        month: req.query.month || currentMonthString(),
        propertyId: req.query.propertyId || "",
        startDate: req.query.startDate || "",
        endDate: req.query.endDate || "",
      })
    );
  })
);

router.get(
  "/reports/export.csv",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const report = await getFinancialReport(db, {
      month: req.query.month || currentMonthString(),
      propertyId: req.query.propertyId || "",
      startDate: req.query.startDate || "",
      endDate: req.query.endDate || "",
    });

    const csv = toCsv([
      [
        "Bill Number",
        "Billing Period",
        "Property",
        "Room",
        "Tenant",
        "Rent",
        "Electricity",
        "Extra Charges",
        "Discount",
        "Total",
        "Paid",
        "Balance",
        "Status",
      ],
      ...report.bills.map((b) => [
        b.billNumber,
        b.billingPeriod,
        b.propertyName,
        b.roomNumber,
        b.tenantName,
        b.rent,
        b.electricity,
        b.extraCharges,
        b.discount,
        b.total,
        b.amountPaid,
        b.balance,
        b.status,
      ]),
    ]);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="rentflow-report-${report.month}.csv"`
    );
    res.send(csv);
  })
);

module.exports = router;
