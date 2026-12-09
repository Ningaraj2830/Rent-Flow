const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { resolveApplicableRentMinor } = require("../src/services/rentService");

describe("Effective-Dated Rent History Policy", () => {
  const history = [
    {
      previousRentMinor: 800000,
      newRentMinor: 800000,
      effectiveDate: "2026-01-01",
      policy: "NEXT_FULL_CYCLE",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      previousRentMinor: 800000,
      newRentMinor: 1000000,
      effectiveDate: "2026-04-16",
      policy: "NEXT_FULL_CYCLE",
      createdAt: "2026-04-10T00:00:00Z",
    },
  ];

  it("keeps previous rent for historical months before change", () => {
    const mar = resolveApplicableRentMinor({
      baseRentMinor: 1000000,
      rentHistoryEntries: history,
      billingPeriod: "2026-03",
    });
    assert.equal(mar.rentMinor, 800000);
  });

  it("applies NEXT_FULL_CYCLE so mid-April change takes effect in May", () => {
    const apr = resolveApplicableRentMinor({
      baseRentMinor: 1000000,
      rentHistoryEntries: history,
      billingPeriod: "2026-04",
    });
    assert.equal(apr.rentMinor, 800000);
    assert.equal(apr.policyApplied, "NEXT_FULL_CYCLE");

    const may = resolveApplicableRentMinor({
      baseRentMinor: 1000000,
      rentHistoryEntries: history,
      billingPeriod: "2026-05",
    });
    assert.equal(may.rentMinor, 1000000);
  });

  it("pro-rates mid-month rent changes when policy is PRORATE_BY_DAYS", () => {
    const prorateHist = [
      {
        previousRentMinor: 900000,
        newRentMinor: 1200000,
        effectiveDate: "2026-04-16", // 15 days @ 9000 + 15 days @ 12000 in 30-day April = 4500 + 6000 = 10500
        policy: "PRORATE_BY_DAYS",
        createdAt: "2026-04-01T00:00:00Z",
      },
    ];
    const apr = resolveApplicableRentMinor({
      baseRentMinor: 1200000,
      rentHistoryEntries: prorateHist,
      billingPeriod: "2026-04",
    });
    assert.equal(apr.rentMinor, 1050000);
    assert.equal(apr.policyApplied, "PRORATE_BY_DAYS");
  });

  it("applies IMMEDIATE_CURRENT_PERIOD when configured", () => {
    const immHist = [
      {
        previousRentMinor: 900000,
        newRentMinor: 1100000,
        effectiveDate: "2026-04-10",
        policy: "IMMEDIATE_CURRENT_PERIOD",
        createdAt: "2026-04-10T00:00:00Z",
      },
    ];
    const apr = resolveApplicableRentMinor({
      baseRentMinor: 1100000,
      rentHistoryEntries: immHist,
      billingPeriod: "2026-04",
    });
    assert.equal(apr.rentMinor, 1100000);
    assert.equal(apr.policyApplied, "IMMEDIATE_CURRENT_PERIOD");
  });
});
