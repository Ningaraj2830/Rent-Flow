const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  assertValidBillingPeriod,
  assertValidDateString,
  getPeriodBounds,
  addDaysToDate,
} = require("../src/utils/dates");
const { validatePhone } = require("../src/services/tenantService");
const {
  normalizeWhatsAppPhone,
  renderBillNotificationMessage,
} = require("../src/services/notificationService");
const { validateBackupEnvelope } = require("../src/services/backupService");
const { sanitizeAuditPayload } = require("../src/services/auditService");

describe("Validation, Dates, Messaging & Backup Integrity", () => {
  it("validates billing periods and calendar dates strictly", () => {
    assert.equal(assertValidBillingPeriod("2026-12"), "2026-12");
    assert.throws(() => assertValidBillingPeriod("2026-13"));
    assert.throws(() => assertValidBillingPeriod("12-2026"));

    assert.equal(assertValidDateString("2024-02-29"), "2024-02-29");
    assert.throws(() => assertValidDateString("2026-02-30"));
    assert.equal(getPeriodBounds("2024-02").daysInMonth, 29);
    assert.equal(addDaysToDate("2026-12-28", 7), "2027-01-04");
  });

  it("validates tenant phone numbers and normalizes WhatsApp E.164 digits", () => {
    assert.equal(validatePhone("+91 98765 43210"), "+91 98765 43210");
    assert.throws(() => validatePhone("12345"));
    assert.equal(normalizeWhatsAppPhone("9876543210", "91"), "919876543210");
    assert.equal(normalizeWhatsAppPhone("+91 98765-43210", "91"), "919876543210");
  });

  it("renders dynamic WhatsApp bill notifications from verified bill data", () => {
    const text = renderBillNotificationMessage({
      bill: {
        billingPeriod: "2026-12",
        rentMinor: 1200000,
        unitsConsumed: 50,
        electricityRateMinor: 800,
        electricityAmountMinor: 40000,
        extraChargesMinor: 50000,
        discountMinor: 10000,
        totalMinor: 1280000,
        amountPaidMinor: 500000,
        balanceMinor: 780000,
        dueDate: "2026-12-08",
      },
      tenant: { fullName: "Aarav Sharma" },
      property: { name: "Sunrise Residency" },
      room: { roomNumber: "101" },
    });

    assert.match(text, /Tenant: Aarav Sharma/);
    assert.match(text, /Property: Sunrise Residency/);
    assert.match(text, /Room: 101/);
    assert.match(text, /Balance Due: ₹7,800\.00/);
  });

  it("verifies backup SHA-256 checksums and detects tampering", () => {
    const data = {
      properties: [],
      rooms: [],
      tenants: [],
      occupancies: [],
      bills: [],
      payments: [],
    };
    const checksumSha256 = crypto
      .createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");

    const ok = validateBackupEnvelope({
      format: "json-v2",
      checksumSha256,
      data,
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.checksumVerified, true);

    assert.throws(
      () =>
        validateBackupEnvelope({
          format: "json-v2",
          checksumSha256,
          data: { ...data, properties: [{ id: "tampered" }] },
        }),
      /checksum mismatch/
    );
  });

  it("redacts sensitive fields from audit log payloads", () => {
    const clean = sanitizeAuditPayload({
      email: "admin@rentflow.local",
      passwordHash: "secret",
      nested: { accessToken: "tok", token: "abc" },
    });
    assert.equal(clean.email, "admin@rentflow.local");
    assert.equal(clean.passwordHash, "[REDACTED]");
    assert.equal(clean.nested.accessToken, "[REDACTED]");
    assert.equal(clean.nested.token, "[REDACTED]");
  });
});
