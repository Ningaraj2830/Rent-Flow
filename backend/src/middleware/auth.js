const crypto = require("crypto");
const { getDb } = require("../db");
const { config } = require("../config/env");
const { resolveSession } = require("../services/authService");
const { UnauthorizedError, ForbiddenError } = require("../utils/errors");

const SESSION_COOKIE = "rf_session";
const CSRF_COOKIE = "rf_csrf";

function getCookieOptions(expiresAt) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: config.COOKIE_SECURE,
    path: "/",
    expires: expiresAt,
  };
}

function getCsrfCookieOptions(expiresAt) {
  return {
    httpOnly: false,
    sameSite: "lax",
    secure: config.COOKIE_SECURE,
    path: "/",
    expires: expiresAt,
  };
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

const requireAuth = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) {
    throw new UnauthorizedError("Please sign in to access RentFlow.");
  }

  const { db } = getDb();
  const resolved = await resolveSession(db, token);
  if (!resolved) {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.clearCookie(CSRF_COOKIE, { path: "/" });
    throw new UnauthorizedError("Session expired or invalid. Please sign in again.");
  }

  req.auth = resolved;
  req.user = resolved.user;
  req.clientIp =
    req.ip || req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "";
  next();
});

const verifyCsrf = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!req.auth) return next();

  const headerToken = String(req.headers["x-csrf-token"] || "");
  const expected = String(req.auth.csrfToken || "");
  if (!headerToken || headerToken.length !== expected.length) {
    return next(new ForbiddenError("Invalid or missing CSRF token."));
  }
  const match = crypto.timingSafeEqual(
    Buffer.from(headerToken, "utf8"),
    Buffer.from(expected, "utf8")
  );
  if (!match) {
    return next(new ForbiddenError("Invalid or missing CSRF token."));
  }
  return next();
};

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new ForbiddenError("Insufficient permissions."));
    }
    return next();
  };
}

function errorHandler(err, req, res, _next) {
  const status = err.status || 500;
  if (status >= 500) {
    console.error(`[RentFlow] ${req.method} ${req.originalUrl}:`, err);
  }

  // Handle Postgres unique/check constraint errors cleanly
  if (err.code === "23505") {
    return res.status(409).json({
      success: false,
      error: "A conflicting record already exists.",
      code: "UNIQUE_VIOLATION",
    });
  }
  if (err.code === "23503") {
    return res.status(409).json({
      success: false,
      error: "Operation blocked because dependent records exist.",
      code: "FOREIGN_KEY_VIOLATION",
    });
  }
  if (err.code === "23514") {
    return res.status(400).json({
      success: false,
      error: "Input violated a database integrity constraint.",
      code: "CHECK_VIOLATION",
    });
  }

  res.status(status).json({
    success: false,
    error: status >= 500 && config.NODE_ENV === "production"
      ? "Internal server error."
      : err.message || "Request failed.",
    code: err.code || "ERROR",
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  getCookieOptions,
  getCsrfCookieOptions,
  asyncHandler,
  requireAuth,
  verifyCsrf,
  requireRole,
  errorHandler,
};
