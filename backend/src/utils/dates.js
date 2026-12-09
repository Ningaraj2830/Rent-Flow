const { ValidationError } = require("./errors");

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function assertValidBillingPeriod(period) {
  const str = String(period || "").trim();
  if (!MONTH_RE.test(str)) {
    throw new ValidationError("Billing period must use YYYY-MM format.");
  }
  return str;
}

function assertValidDateString(dateStr, label = "Date") {
  const str = String(dateStr || "").trim();
  if (!DATE_RE.test(str)) {
    throw new ValidationError(`${label} must use YYYY-MM-DD format.`);
  }
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new ValidationError(`${label} is not a valid calendar date.`);
  }
  return str;
}

function getPeriodBounds(billingPeriod) {
  const period = assertValidBillingPeriod(billingPeriod);
  const [year, month] = period.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = `${period}-01`;
  const endDate = `${period}-${String(daysInMonth).padStart(2, "0")}`;
  return { period, year, month, daysInMonth, startDate, endDate };
}

function addDaysToDate(dateStr, days) {
  const valid = assertValidDateString(dateStr);
  const [y, m, d] = valid.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenInclusive(startDate, endDate) {
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const e = Date.parse(`${endDate}T00:00:00Z`);
  if (e < s) return 0;
  return Math.floor((e - s) / 86400000) + 1;
}

function currentMonthString(now = new Date()) {
  return now.toISOString().slice(0, 7);
}

function todayString(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

module.exports = {
  assertValidBillingPeriod,
  assertValidDateString,
  getPeriodBounds,
  addDaysToDate,
  daysBetweenInclusive,
  currentMonthString,
  todayString,
};
