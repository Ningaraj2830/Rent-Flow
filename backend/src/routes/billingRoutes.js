const express = require("express");
const { getDb } = require("../db");
const { asyncHandler } = require("../middleware/auth");
const {
  listMeterReadings,
  getMissingReadingsForPeriod,
  recordMeterReading,
  recordBulkMeterReadings,
  updateMeterReading,
} = require("../services/meterService");
const {
  listCharges,
  createCharge,
  updateCharge,
} = require("../services/chargeService");
const {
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
} = require("../services/billingService");
const { recordPayment } = require("../services/paymentService");
const {
  previewBillMessage,
  sendBillNotification,
} = require("../services/notificationService");
const { currentMonthString } = require("../utils/dates");

const router = express.Router();

// Meter readings
router.get(
  "/meter-readings",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listMeterReadings(db, {
        billingPeriod: req.query.billingPeriod || "",
        propertyId: req.query.propertyId || "",
        roomId: req.query.roomId || "",
      })
    );
  })
);

router.get(
  "/meter-readings/missing",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const period = req.query.billingPeriod || currentMonthString();
    res.json(await getMissingReadingsForPeriod(db, period));
  })
);

router.post(
  "/meter-readings",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await recordMeterReading(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(created);
  })
);

router.post(
  "/meter-readings/bulk",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await recordBulkMeterReadings(
      db,
      req.body || {},
      req.user,
      req.clientIp
    );
    res.status(201).json({ count: created.length, readings: created });
  })
);

router.patch(
  "/meter-readings/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await updateMeterReading(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

// Charges & Discounts
router.get(
  "/charges",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listCharges(db, {
        propertyId: req.query.propertyId || "",
        roomId: req.query.roomId || "",
        billingPeriod: req.query.billingPeriod || "",
        kind: req.query.kind || "",
      })
    );
  })
);

router.post(
  "/charges",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await createCharge(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(created);
  })
);

router.patch(
  "/charges/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await updateCharge(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

// Bills & Batch Billing
router.get(
  "/bills",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listBills(db, {
        billingPeriod: req.query.month || req.query.billingPeriod || "",
        propertyId: req.query.propertyId || "",
        tenantId: req.query.tenantId || "",
        status: req.query.status || "",
        search: req.query.search || "",
      })
    );
  })
);

router.get(
  "/bills/batch/preview",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const billingPeriod = req.query.billingPeriod || currentMonthString();
    res.json(
      await previewBillingBatch(db, {
        billingPeriod,
        propertyId: req.query.propertyId || "",
      })
    );
  })
);

router.post(
  "/bills/batch/generate",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const billingPeriod = req.body?.billingPeriod || currentMonthString();
    const result = await generateBillingBatch(
      db,
      { billingPeriod, propertyId: req.body?.propertyId || "" },
      req.user,
      req.clientIp
    );
    res.status(201).json(result);
  })
);

router.post(
  "/bills/batch/approve",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const approved = await batchApproveBills(
      db,
      req.body?.billIds || [],
      req.user,
      req.clientIp
    );
    res.json({ count: approved.length, bills: approved });
  })
);

router.get(
  "/bills/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await getBillDetail(db, req.params.id));
  })
);

router.post(
  "/bills",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const payload = {
      ...req.body,
      billingPeriod: req.body?.billingPeriod || req.body?.billingMonth,
    };
    const bill = await createDraftBill(db, payload, req.user, req.clientIp);
    res.status(201).json(bill);
  })
);

router.patch(
  "/bills/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await updateDraftBill(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

router.post(
  "/bills/:id/review",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await reviewBill(db, req.params.id, req.user, req.clientIp));
  })
);

router.post(
  "/bills/:id/approve",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await approveBill(db, req.params.id, req.user, req.clientIp));
  })
);

router.post(
  "/bills/:id/issue",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await issueBill(db, req.params.id, req.user, req.clientIp));
  })
);

router.post(
  "/bills/:id/void",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await voidBill(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

router.get(
  "/bills/:id/message-preview",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await previewBillMessage(
        db,
        req.params.id,
        req.query.type || "BILL_ISSUED"
      )
    );
  })
);

router.post(
  "/bills/:id/notify",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const resData = await sendBillNotification(
      db,
      req.params.id,
      req.body || {},
      req.user,
      req.clientIp
    );
    res.status(201).json(resData);
  })
);

router.post(
  "/bills/:id/payments",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const result = await recordPayment(
      db,
      req.params.id,
      req.body || {},
      req.user,
      req.clientIp
    );
    res.status(201).json(result);
  })
);

module.exports = router;
