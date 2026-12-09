const express = require("express");
const rateLimit = require("express-rate-limit");
const { getDb } = require("../db");
const {
  loginWithPassword,
  logoutSession,
  changePassword,
} = require("../services/authService");
const {
  SESSION_COOKIE,
  CSRF_COOKIE,
  getCookieOptions,
  getCsrfCookieOptions,
  asyncHandler,
  requireAuth,
  verifyCsrf,
} = require("../middleware/auth");

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: "Too many login attempts. Please wait 15 minutes and try again.",
    code: "RATE_LIMITED",
  },
});

router.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const { email, password } = req.body || {};
    const result = await loginWithPassword(db, {
      email,
      password,
      userAgent: req.headers["user-agent"] || "",
      ipAddress: req.ip || "",
    });

    res.cookie(SESSION_COOKIE, result.rawToken, getCookieOptions(result.expiresAt));
    res.cookie(CSRF_COOKIE, result.csrfToken, getCsrfCookieOptions(result.expiresAt));

    res.json({
      success: true,
      user: result.user,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt,
    });
  })
);

router.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) {
      await logoutSession(db, token, req.ip || "");
    }
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.clearCookie(CSRF_COOKIE, { path: "/" });
    res.json({ success: true });
  })
);

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({
      success: true,
      user: req.user,
      csrfToken: req.auth.csrfToken,
      expiresAt: req.auth.expiresAt,
    });
  })
);

router.post(
  "/change-password",
  requireAuth,
  verifyCsrf,
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    await changePassword(db, {
      userId: req.user.id,
      currentPassword: req.body?.currentPassword,
      newPassword: req.body?.newPassword,
      ipAddress: req.clientIp,
    });
    res.json({ success: true, message: "Password updated successfully." });
  })
);

module.exports = router;
