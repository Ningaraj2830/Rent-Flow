const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createDb, setDb, closeDb } = require("../src/db");
const { runMigrations } = require("../src/db/migrate");
const { createApp } = require("../src/app");
const { config } = require("../src/config/env");

async function checkPostgresReachable(connUrl) {
  const { pool, db } = createDb(connUrl);
  try {
    await pool.query("SELECT 1");
    setDb(pool, db);
    return true;
  } catch {
    await pool.end().catch(() => {});
    return false;
  }
}

describe("PostgreSQL End-to-End Integration", async () => {
  const connUrl = process.env.TEST_DATABASE_URL || config.DATABASE_URL;
  let reachable = false;
  let server = null;
  let baseUrl = "";

  before(async () => {
    reachable = await checkPostgresReachable(connUrl);
    if (!reachable) return;
    await runMigrations(connUrl);
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeDb();
  });

  it("enforces auth, CSRF, occupancy invariants, billing, payments, expenses, reports, messaging, and backups", async (t) => {
    if (!reachable) {
      t.skip("PostgreSQL is not running at " + connUrl);
      return;
    }

    // 1. Unauthenticated access rejected
    const unauth = await fetch(`${baseUrl}/properties`);
    assert.equal(unauth.status, 401);

    // 2. Sign in and capture HTTP-only session cookie + CSRF token
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: config.ADMIN_EMAIL,
        password: config.ADMIN_PASSWORD,
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    const cookies = loginRes.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const csrf = loginJson.csrfToken;

    // 3. CSRF protection rejects mutating request without X-CSRF-Token
    const noCsrf = await fetch(`${baseUrl}/properties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookies },
      body: JSON.stringify({ name: "Blocked" }),
    });
    assert.equal(noCsrf.status, 403);

    const api = async (path, method = "GET", body) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          Cookie: cookies,
          "X-CSRF-Token": csrf,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let json = {};
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text };
      }
      return { status: res.status, json };
    };

    // 4. Create Property & Rooms
    const prop = await api("/properties", "POST", {
      name: `Integration Tower ${Date.now()}`,
      address: "100 Test Ave",
    });
    assert.equal(prop.status, 201);

    const roomA = await api("/rooms", "POST", {
      propertyId: prop.json.id,
      roomNumber: "A-101",
      monthlyRent: 10000,
      electricityRate: 8,
      lastMeterReading: 100,
    });
    assert.equal(roomA.status, 201);

    const roomB = await api("/rooms", "POST", {
      propertyId: prop.json.id,
      roomNumber: "A-102",
      monthlyRent: 12000,
      electricityRate: 8,
      lastMeterReading: 50,
    });
    assert.equal(roomB.status, 201);

    // 5. Register Tenants & Enforce No Overlapping Occupancy
    const t1 = await api("/tenants", "POST", {
      fullName: "Rohan Mehta",
      phone: "+91 9876543210",
      roomId: roomA.json.id,
      moveInDate: "2026-12-01",
    });
    assert.equal(t1.status, 201);

    const t2 = await api("/tenants", "POST", {
      fullName: "Priya Nair",
      phone: "+91 9876500001",
    });
    assert.equal(t2.status, 201);

    const overlapAttempt = await api("/occupancies", "POST", {
      tenantId: t2.json.id,
      roomId: roomA.json.id,
      moveInDate: "2026-12-02",
    });
    assert.equal(overlapAttempt.status, 409);

    // 6. Meter Reading + Additional Charge + Discount
    const reading = await api("/meter-readings", "POST", {
      roomId: roomA.json.id,
      billingPeriod: "2026-12",
      currentReading: 150,
    });
    assert.equal(reading.status, 201);
    assert.equal(reading.json.charge, 400);

    // Reject duplicate meter reading in same period
    const dupReading = await api("/meter-readings", "POST", {
      roomId: roomA.json.id,
      billingPeriod: "2026-12",
      currentReading: 160,
    });
    assert.equal(dupReading.status, 409);

    const waterCharge = await api("/charges", "POST", {
      propertyId: prop.json.id,
      roomId: roomA.json.id,
      kind: "CHARGE",
      category: "WATER",
      description: "Monthly Water",
      amount: 300,
      frequency: "ONE_TIME",
      billingPeriod: "2026-12",
    });
    assert.equal(waterCharge.status, 201);

    // 7. Batch Billing Idempotency (10000 rent + 400 elec + 300 water = 10700)
    const batch1 = await api("/bills/batch/generate", "POST", {
      billingPeriod: "2026-12",
      propertyId: prop.json.id,
    });
    assert.equal(batch1.status, 201);
    assert.equal(batch1.json.createdCount, 1);

    const batch2 = await api("/bills/batch/generate", "POST", {
      billingPeriod: "2026-12",
      propertyId: prop.json.id,
    });
    assert.equal(batch2.status, 201);
    assert.equal(batch2.json.createdCount, 0);
    assert.equal(batch2.json.skippedCount, 1);

    const billId = batch1.json.created[0].id;
    assert.equal(batch1.json.created[0].total, 10700);

    // 8. Review -> Approve -> Issue -> Silent Edit Blocked
    assert.equal((await api(`/bills/${billId}/review`, "POST")).status, 200);
    assert.equal((await api(`/bills/${billId}/approve`, "POST")).status, 200);
    assert.equal((await api(`/bills/${billId}/issue`, "POST")).status, 200);
    assert.equal(
      (await api(`/bills/${billId}`, "PATCH", { extraCharges: 999 })).status,
      409
    );

    // 9. Rent revision leaves historical issued bill untouched
    const rentChange = await api(`/rooms/${roomA.json.id}/rent`, "POST", {
      newRent: 11500,
      effectiveDate: "2027-01-01",
      policy: "NEXT_FULL_CYCLE",
      reason: "Annual increase",
    });
    assert.equal(rentChange.status, 201);
    const billAfterRentChange = await api(`/bills/${billId}`);
    assert.equal(billAfterRentChange.json.monthlyRent, 10000);

    // 10. Partial Payment + Overpayment Rejection + Reversal + Full Payment
    const overpay = await api(`/bills/${billId}/payments`, "POST", {
      amount: 20000,
      method: "UPI",
    });
    assert.equal(overpay.status, 400);

    const pay1 = await api(`/bills/${billId}/payments`, "POST", {
      amount: 5000,
      method: "UPI",
      reference: "UTR123",
    });
    assert.equal(pay1.status, 201);
    assert.equal(pay1.json.bill.status, "PARTIALLY_PAID");
    assert.equal(pay1.json.bill.balance, 5700);

    const rev = await api(`/payments/${pay1.json.payment.id}/reverse`, "POST", {
      reason: "Test reversal",
    });
    assert.equal(rev.status, 200);
    assert.equal(rev.json.bill.balance, 10700);
    assert.equal(rev.json.bill.status, "ISSUED");

    const pay2 = await api(`/bills/${billId}/payments`, "POST", {
      amount: 10700,
      method: "CASH",
    });
    assert.equal(pay2.status, 201);
    assert.equal(pay2.json.bill.status, "PAID");
    assert.equal(pay2.json.bill.balance, 0);

    // 11. Notification preview & Manual dispatch
    const preview = await api(`/bills/${billId}/message-preview`);
    assert.equal(preview.status, 200);
    assert.match(preview.json.messageBody, /Rohan Mehta/);
    const manualNotify = await api(`/bills/${billId}/notify`, "POST", {
      type: "BILL_ISSUED",
      channel: "MANUAL",
    });
    assert.equal(manualNotify.status, 201);

    // 12. Expense, Report & CSV Export
    const exp = await api("/expenses", "POST", {
      propertyId: prop.json.id,
      category: "Repairs",
      description: "Plumbing fix",
      amount: 1500,
      expenseDate: "2026-12-10",
    });
    assert.equal(exp.status, 201);

    const report = await api(
      `/reports/monthly?month=2026-12&propertyId=${prop.json.id}`
    );
    assert.equal(report.status, 200);
    assert.equal(report.json.summary.billedTotal, 10700);
    assert.equal(report.json.summary.expensesTotal, 1500);

    const csv = await api(
      `/reports/export.csv?month=2026-12&propertyId=${prop.json.id}`
    );
    assert.equal(csv.status, 200);
    assert.match(csv.json.raw, /Bill Number/);

    // 13. Transfer Tenant to Room B & Move Out
    const occId = t1.json.activeOccupancy.id;
    const transfer = await api(`/occupancies/${occId}/transfer`, "POST", {
      targetRoomId: roomB.json.id,
      transferDate: "2026-12-15",
    });
    assert.equal(transfer.status, 200);
    assert.equal(transfer.json.previousOccupancy.status, "TRANSFERRED");
    assert.equal(transfer.json.newOccupancy.status, "ACTIVE");

    const moveOut = await api(
      `/occupancies/${transfer.json.newOccupancy.id}/move-out`,
      "POST",
      { moveOutDate: "2026-12-20" }
    );
    assert.equal(moveOut.status, 200);
    assert.equal(moveOut.json.status, "ENDED");

    // 14. Backup snapshot & validation
    const snap = await api("/backups/snapshot", "POST");
    assert.equal(snap.status, 200);
    assert.equal(snap.json.format, "json-v2");
    const val = await api("/backups/validate", "POST", snap.json);
    assert.equal(val.status, 200);
    assert.equal(val.json.valid, true);
    assert.equal(val.json.checksumVerified, true);
  });
});
