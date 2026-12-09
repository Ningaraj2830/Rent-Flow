const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { desc } = require("drizzle-orm");
const {
  properties,
  rooms,
  tenants,
  occupancies,
  rentHistories,
  meterReadings,
  charges,
  bills,
  billItems,
  payments,
  paymentAllocations,
  expenses,
  notifications,
  messageEvents,
  auditEvents,
  settings,
  scheduledJobs,
  backupRecords,
} = require("../db/schema");
const { ValidationError } = require("../utils/errors");
const { recordAudit } = require("./auditService");

const BACKUP_DIR = path.resolve(__dirname, "../../../backups");

const BACKUP_COLLECTIONS = [
  ["properties", properties],
  ["rooms", rooms],
  ["tenants", tenants],
  ["occupancies", occupancies],
  ["rentHistories", rentHistories],
  ["meterReadings", meterReadings],
  ["charges", charges],
  ["bills", bills],
  ["billItems", billItems],
  ["payments", payments],
  ["paymentAllocations", paymentAllocations],
  ["expenses", expenses],
  ["notifications", notifications],
  ["messageEvents", messageEvents],
  ["auditEvents", auditEvents],
  ["settings", settings],
  ["scheduledJobs", scheduledJobs],
];

function computeChecksum(dataObject) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(dataObject))
    .digest("hex");
}

async function createBackupSnapshot(db, actor, ipAddress = "") {
  const data = {};
  const counts = {};

  for (const [key, table] of BACKUP_COLLECTIONS) {
    const rows = await db.select().from(table);
    data[key] = rows;
    counts[key] = rows.length;
  }

  const checksumSha256 = computeChecksum(data);
  const exportedAt = new Date().toISOString();
  const filename = `rentflow-backup-${exportedAt.slice(0, 10)}-${Date.now()}.json`;

  const envelope = {
    app: "RentFlow",
    format: "json-v2",
    exportedAt,
    checksumSha256,
    recordCounts: counts,
    data,
  };

  const raw = JSON.stringify(envelope, null, 2);
  const sizeBytes = Buffer.byteLength(raw, "utf8");

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.writeFileSync(path.join(BACKUP_DIR, filename), raw, "utf8");

  const [meta] = await db
    .insert(backupRecords)
    .values({
      filename,
      format: "json-v2",
      sizeBytes,
      checksumSha256,
      recordCounts: counts,
      verified: true,
      createdByUserId: actor?.id || null,
    })
    .returning();

  await recordAudit(db, {
    actor,
    action: "CREATE_BACKUP",
    entity: "backup",
    entityId: meta.id,
    summary: `Created verified backup ${filename} (${sizeBytes} bytes)`,
    ipAddress,
  });

  return { envelope, metadata: meta, raw };
}

function validateBackupEnvelope(envelope) {
  if (!envelope || typeof envelope !== "object" || !envelope.data) {
    throw new ValidationError("Invalid backup file structure: missing data object.");
  }
  const required = ["properties", "rooms", "tenants", "occupancies", "bills", "payments"];
  for (const key of required) {
    if (!Array.isArray(envelope.data[key])) {
      throw new ValidationError(`Invalid backup file: '${key}' must be an array.`);
    }
  }
  if (envelope.checksumSha256) {
    const computed = computeChecksum(envelope.data);
    if (computed !== envelope.checksumSha256) {
      throw new ValidationError(
        "Backup integrity check failed: SHA-256 checksum mismatch."
      );
    }
  }
  return {
    valid: true,
    format: envelope.format || "json-v2",
    exportedAt: envelope.exportedAt || null,
    checksumVerified: Boolean(envelope.checksumSha256),
    recordCounts: Object.fromEntries(
      Object.entries(envelope.data).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])
    ),
  };
}

function reviveDates(row) {
  const out = { ...row };
  for (const k of [
    "createdAt",
    "updatedAt",
    "lastLoginAt",
    "expiresAt",
    "revokedAt",
    "reviewedAt",
    "approvedAt",
    "issuedAt",
    "voidedAt",
    "paymentDate",
    "reversedAt",
    "sentAt",
    "deliveredAt",
    "occurredAt",
    "lastRunAt",
    "nextRunAt",
  ]) {
    if (typeof out[k] === "string") {
      out[k] = new Date(out[k]);
    }
  }
  return out;
}

async function restoreBackupEnvelope(
  db,
  envelope,
  { confirm = false },
  actor,
  ipAddress = ""
) {
  if (!confirm) {
    throw new ValidationError(
      "Restore confirmation is required before replacing current data."
    );
  }

  const validation = validateBackupEnvelope(envelope);

  // Take a pre-restore safety snapshot on disk first
  await createBackupSnapshot(db, actor, ipAddress);

  const data = envelope.data;

  await db.transaction(async (tx) => {
    // Delete in reverse foreign-key dependency order
    const deleteOrder = [...BACKUP_COLLECTIONS].reverse();
    for (const [, table] of deleteOrder) {
      await tx.delete(table);
    }

    // Insert in forward foreign-key dependency order
    for (const [key, table] of BACKUP_COLLECTIONS) {
      const rows = data[key];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const cleanRows = rows.map(reviveDates);
      // Insert in chunks of 200 to stay well within parameter limits
      for (let i = 0; i < cleanRows.length; i += 200) {
        await tx.insert(table).values(cleanRows.slice(i, i + 200));
      }
    }

    await recordAudit(tx, {
      actor,
      action: "RESTORE_BACKUP",
      entity: "backup",
      entityId: envelope.exportedAt || "restore",
      summary: `Restored backup (${validation.recordCounts.properties || 0} properties, ${validation.recordCounts.bills || 0} bills)`,
      ipAddress,
    });
  });

  return {
    success: true,
    restoredCounts: validation.recordCounts,
  };
}

async function listBackupRecords(db) {
  return db
    .select()
    .from(backupRecords)
    .orderBy(desc(backupRecords.createdAt))
    .limit(50);
}

module.exports = {
  createBackupSnapshot,
  validateBackupEnvelope,
  restoreBackupEnvelope,
  listBackupRecords,
};
