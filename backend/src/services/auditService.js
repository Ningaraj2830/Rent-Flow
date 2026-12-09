const { desc, eq, and } = require("drizzle-orm");
const { auditEvents } = require("../db/schema");

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordHash",
  "token",
  "tokenHash",
  "accessToken",
  "secret",
  "csrfToken",
  "whatsappAccessToken",
]);

function sanitizeAuditPayload(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(sanitizeAuditPayload);
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeAuditPayload(v);
      }
    }
    return out;
  }
  return value;
}

async function recordAudit(
  dbOrTx,
  {
    actor = null,
    action,
    entity,
    entityId,
    summary = "",
    beforeState = null,
    afterState = null,
    ipAddress = "",
  }
) {
  await dbOrTx.insert(auditEvents).values({
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || "system",
    action: String(action),
    entity: String(entity),
    entityId: String(entityId || ""),
    summary: String(summary || ""),
    beforeState: sanitizeAuditPayload(beforeState),
    afterState: sanitizeAuditPayload(afterState),
    ipAddress: String(ipAddress || ""),
  });
}

async function listAuditEvents(db, { entity, action, limit = 200 } = {}) {
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
  const conditions = [];
  if (entity) conditions.push(eq(auditEvents.entity, String(entity)));
  if (action) conditions.push(eq(auditEvents.action, String(action)));

  const query = db
    .select()
    .from(auditEvents)
    .orderBy(desc(auditEvents.createdAt))
    .limit(safeLimit);

  if (conditions.length > 0) {
    return db
      .select()
      .from(auditEvents)
      .where(and(...conditions))
      .orderBy(desc(auditEvents.createdAt))
      .limit(safeLimit);
  }
  return query;
}

module.exports = {
  sanitizeAuditPayload,
  recordAudit,
  listAuditEvents,
};
