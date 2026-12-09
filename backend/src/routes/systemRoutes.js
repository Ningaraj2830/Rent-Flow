const express = require("express");
const { getDb } = require("../db");
const { asyncHandler, requireRole } = require("../middleware/auth");
const {
  listNotifications,
  retryNotification,
} = require("../services/notificationService");
const { listAuditEvents } = require("../services/auditService");
const { getSettings, updateSettings } = require("../services/settingsService");
const {
  listScheduledJobs,
  runScheduledJob,
  toggleScheduledJob,
} = require("../services/schedulerService");
const {
  createBackupSnapshot,
  validateBackupEnvelope,
  restoreBackupEnvelope,
  listBackupRecords,
} = require("../services/backupService");

const router = express.Router();

// Notifications
router.get(
  "/notifications",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listNotifications(db, {
        tenantId: req.query.tenantId || "",
        status: req.query.status || "",
        limit: req.query.limit || 200,
      })
    );
  })
);

router.post(
  "/notifications/:id/retry",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await retryNotification(db, req.params.id, req.user, req.clientIp)
    );
  })
);

// Audit log
router.get(
  "/audit",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listAuditEvents(db, {
        entity: req.query.entity || "",
        action: req.query.action || "",
        limit: req.query.limit || 200,
      })
    );
  })
);

// Settings
router.get(
  "/settings",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await getSettings(db));
  })
);

router.patch(
  "/settings",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await updateSettings(db, req.body || {}, req.user, req.clientIp));
  })
);

// Scheduled jobs
router.get(
  "/jobs",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await listScheduledJobs(db));
  })
);

router.post(
  "/jobs/:jobKey/run",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await runScheduledJob(db, req.params.jobKey, req.user));
  })
);

router.patch(
  "/jobs/:jobKey",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await toggleScheduledJob(
        db,
        req.params.jobKey,
        req.body?.enabled,
        req.user
      )
    );
  })
);

// Backups & Restore
router.get(
  "/backups",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await listBackupRecords(db));
  })
);

router.post(
  "/backups/snapshot",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const result = await createBackupSnapshot(db, req.user, req.clientIp);
    res.setHeader("Content-Type", "application/json");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.metadata.filename}"`
    );
    res.send(result.raw);
  })
);

router.post(
  "/backups/validate",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const result = validateBackupEnvelope(req.body);
    res.json(result);
  })
);

router.post(
  "/backups/restore",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const confirm = req.body?.confirm === true;
    const envelope = req.body?.envelope || req.body;
    const result = await restoreBackupEnvelope(
      db,
      envelope,
      { confirm },
      req.user,
      req.clientIp
    );
    res.json(result);
  })
);

module.exports = router;
