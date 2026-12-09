const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  toMinorUnits,
  fromMinorUnits,
  formatMinorDecimal,
  calculateElectricityMinor,
  prorateMinor,
  calculateBillTotals,
} = require("../src/utils/money");

describe("Monetary Precision (Minor Units)", () => {
  it("avoids IEEE-754 floating-point drift on decimal addition", () => {
    const a = toMinorUnits("0.10");
    const b = toMinorUnits("0.20");
    assert.equal(a + b, 30);
    assert.equal(fromMinorUnits(a + b), 0.3);
    assert.equal(formatMinorDecimal(a + b), "0.30");
  });

  it("parses high-precision strings with half-up rounding", () => {
    assert.equal(toMinorUnits("19.995"), 2000);
    assert.equal(toMinorUnits("19.994"), 1999);
    assert.equal(toMinorUnits("12500"), 1250000);
  });

  it("rejects negative amounts unless explicitly allowed", () => {
    assert.throws(() => toMinorUnits(-5), /cannot be negative/);
    assert.equal(toMinorUnits("-150.25", { allowNegative: true }), -15025);
  });

  it("calculates electricity charges accurately and rejects lower readings", () => {
    const res = calculateElectricityMinor(1200.5, 1345.75, 850); // 145.25 * 8.50 = 1234.625 -> 1234.63
    assert.equal(res.unitsConsumed, 145.25);
    assert.equal(res.chargeMinor, 123463);

    assert.throws(
      () => calculateElectricityMinor(500, 499, 800),
      /cannot be lower than previous reading/
    );
  });

  it("computes pro-rated rent with half-up integer rounding", () => {
    // 10000 INR for 15 of 30 days = 5000 INR (500000 paise)
    assert.equal(prorateMinor(1000000, 15, 30), 500000);
    // 10000 INR for 10 of 31 days = 3225.81 INR (322581 paise)
    assert.equal(prorateMinor(1000000, 10, 31), 322581);
  });

  it("computes bill totals and rejects discount exceeding gross", () => {
    const totals = calculateBillTotals({
      rentMinor: 1000000,
      electricityMinor: 123463,
      extraChargesMinor: 50000,
      adjustmentsMinor: -10000,
      discountMinor: 25000,
    });
    assert.equal(totals.subtotalMinor, 1163463);
    assert.equal(totals.totalMinor, 1138463);

    assert.throws(
      () =>
        calculateBillTotals({
          rentMinor: 50000,
          electricityMinor: 0,
          discountMinor: 60000,
        }),
      /exceed the bill subtotal/
    );
  });
});
