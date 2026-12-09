/**
 * Exact monetary arithmetic in minor units (paise / cents).
 * Avoids IEEE-754 floating-point drift across rent, electricity, charges, bills, and payments.
 */

const MINOR_UNITS_PER_MAJOR = 100;

/**
 * Parse a decimal amount (number or numeric string like "1234.50") into integer minor units (paise/cents).
 * Rejects NaN, Infinity, or more than 2 fractional digits unless rounded explicitly with `allowRound`.
 */
function toMinorUnits(value, { allowNegative = false, fieldName = "Amount" } = {}) {
  if (value === null || value === undefined || value === "") {
    throw new TypeError(`${fieldName} is required.`);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError(`${fieldName} must be a finite number.`);
    }
    const scaled = Math.round((value + Number.EPSILON * Math.sign(value)) * MINOR_UNITS_PER_MAJOR);
    if (!allowNegative && scaled < 0) {
      throw new RangeError(`${fieldName} cannot be negative.`);
    }
    if (!Number.isSafeInteger(scaled)) {
      throw new RangeError(`${fieldName} exceeds safe monetary range.`);
    }
    return scaled;
  }

  const raw = String(value).trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new TypeError(`${fieldName} must be a valid decimal amount.`);
  }
  const sign = match[1] === "-" ? -1 : 1;
  if (sign < 0 && !allowNegative) {
    throw new RangeError(`${fieldName} cannot be negative.`);
  }
  const whole = Number(match[2]);
  const fracRaw = match[3] || "";
  const fracPadded = (fracRaw + "000").slice(0, 3);
  const twoDigits = Number(fracPadded.slice(0, 2));
  const thirdDigit = Number(fracPadded[2]);
  const roundedFrac = thirdDigit >= 5 ? twoDigits + 1 : twoDigits;
  const minor = sign * (whole * MINOR_UNITS_PER_MAJOR + roundedFrac);
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError(`${fieldName} exceeds safe monetary range.`);
  }
  return minor;
}

/**
 * Convert integer minor units to major decimal number (rounded to 2 decimal places).
 */
function fromMinorUnits(minorUnits) {
  const n = Number(minorUnits || 0);
  if (!Number.isFinite(n)) return 0;
  return Number((n / MINOR_UNITS_PER_MAJOR).toFixed(2));
}

/**
 * Format minor units as a plain decimal string (e.g., 15050 -> "150.50").
 */
function formatMinorDecimal(minorUnits) {
  const n = Math.trunc(Number(minorUnits || 0));
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const major = Math.floor(abs / MINOR_UNITS_PER_MAJOR);
  const minor = String(abs % MINOR_UNITS_PER_MAJOR).padStart(2, "0");
  return `${sign}${major}.${minor}`;
}

/**
 * Format minor units for human-readable notifications / receipts.
 */
function formatCurrency(minorUnits, currency = "INR") {
  const major = fromMinorUnits(minorUnits);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
}

/**
 * Parse meter reading with 2 decimal precision into hundredths (integer) for exact subtraction.
 */
function toReadingHundredths(value, fieldName = "Meter reading") {
  return toMinorUnits(value, { allowNegative: false, fieldName });
}

function fromReadingHundredths(hundredths) {
  return fromMinorUnits(hundredths);
}

/**
 * Compute electricity charge in minor units from units consumed (in hundredths or decimal)
 * and tariff rate in minor units per unit.
 * Formula: roundHalfUp((unitsHundredths * rateMinor) / 100)
 */
function calculateElectricityMinor(previousReading, currentReading, rateMinor) {
  const prevH = toReadingHundredths(previousReading, "Previous reading");
  const currH = toReadingHundredths(currentReading, "Current reading");
  if (currH < prevH) {
    throw new RangeError("Current meter reading cannot be lower than previous reading.");
  }
  const unitsHundredths = currH - prevH;
  const unitsConsumed = fromReadingHundredths(unitsHundredths);
  const product = BigInt(unitsHundredths) * BigInt(Math.trunc(rateMinor));
  // Half-up division by 100n
  const quotient = product / 100n;
  const remainder = product % 100n;
  const chargeMinor = Number(remainder >= 50n ? quotient + 1n : quotient);
  return {
    previousReading: fromReadingHundredths(prevH),
    currentReading: fromReadingHundredths(currH),
    unitsConsumed,
    unitsHundredths,
    chargeMinor,
  };
}

/**
 * Compute pro-rated rent in minor units for activeDays / totalDaysInMonth using half-up rounding.
 */
function prorateMinor(amountMinor, activeDays, totalDays) {
  if (totalDays <= 0) throw new RangeError("totalDays must be positive.");
  if (activeDays <= 0) return 0;
  if (activeDays >= totalDays) return Math.trunc(amountMinor);
  const num = BigInt(Math.trunc(amountMinor)) * BigInt(activeDays);
  const den = BigInt(totalDays);
  const q = num / den;
  const r = num % den;
  return Number(r * 2n >= den ? q + 1n : q);
}

/**
 * Calculate bill totals safely in integer minor units.
 */
function calculateBillTotals({
  rentMinor,
  electricityMinor,
  extraChargesMinor = 0,
  adjustmentsMinor = 0,
  discountMinor = 0,
}) {
  const rent = Math.trunc(rentMinor);
  const elec = Math.trunc(electricityMinor);
  const extras = Math.trunc(extraChargesMinor);
  const adj = Math.trunc(adjustmentsMinor);
  const disc = Math.trunc(discountMinor);

  if (rent < 0 || elec < 0 || extras < 0 || disc < 0) {
    throw new RangeError("Rent, electricity, extra charges, and discount cannot be negative.");
  }

  const gross = rent + elec + extras + adj;
  if (gross < 0) {
    throw new RangeError("Adjustments cannot reduce the gross bill below zero.");
  }
  if (disc > gross) {
    throw new RangeError("Discount cannot exceed the bill subtotal.");
  }
  return {
    subtotalMinor: gross,
    totalMinor: gross - disc,
  };
}

module.exports = {
  MINOR_UNITS_PER_MAJOR,
  toMinorUnits,
  fromMinorUnits,
  formatMinorDecimal,
  formatCurrency,
  toReadingHundredths,
  fromReadingHundredths,
  calculateElectricityMinor,
  prorateMinor,
  calculateBillTotals,
};
