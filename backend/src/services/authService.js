const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { eq, and, isNull, gt } = require("drizzle-orm");
const { users, sessions } = require("../db/schema");
const { config } = require("../config/env");
const { UnauthorizedError, ValidationError } = require("../utils/errors");
const { recordAudit } = require("./auditService");

function hashToken(rawToken) {
  return crypto
    .createHmac("sha256", config.SESSION_SECRET)
    .update(String(rawToken))
    .digest("hex");
}

function generateTokens() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const csrfToken = crypto.randomBytes(24).toString("hex");
  return { rawToken, tokenHash: hashToken(rawToken), csrfToken };
}

function safeUserView(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
  };
}

async function loginWithPassword(
  db,
  { email, password, userAgent = "", ipAddress = "" }
) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new ValidationError("Email and password are required.");
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail));

  if (!user || !user.isActive) {
    throw new UnauthorizedError("Invalid email or password.");
  }

  const valid = await bcrypt.compare(String(password), user.passwordHash);
  if (!valid) {
    await recordAudit(db, {
      actor: { id: user.id, email: user.email },
      action: "LOGIN_FAILED",
      entity: "auth",
      entityId: user.id,
      summary: "Failed login attempt",
      ipAddress,
    });
    throw new UnauthorizedError("Invalid email or password.");
  }

  const { rawToken, tokenHash, csrfToken } = generateTokens();
  const expiresAt = new Date(
    Date.now() + config.SESSION_TTL_HOURS * 3600 * 1000
  );

  await db.transaction(async (tx) => {
    await tx.insert(sessions).values({
      userId: user.id,
      tokenHash,
      csrfToken,
      userAgent: String(userAgent).slice(0, 300),
      ipAddress: String(ipAddress).slice(0, 64),
      expiresAt,
    });
    await tx
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));
    await recordAudit(tx, {
      actor: { id: user.id, email: user.email },
      action: "LOGIN",
      entity: "auth",
      entityId: user.id,
      summary: "Administrator signed in",
      ipAddress,
    });
  });

  return {
    user: safeUserView(user),
    rawToken,
    csrfToken,
    expiresAt,
  };
}

async function resolveSession(db, rawToken) {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const rows = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now)
      )
    );

  if (rows.length === 0) return null;
  const { session, user } = rows[0];
  if (!user.isActive) return null;

  return {
    sessionId: session.id,
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    user: safeUserView(user),
  };
}

async function logoutSession(db, rawToken, ipAddress = "") {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  const [revoked] = await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
    .returning();

  if (revoked) {
    await recordAudit(db, {
      actor: { id: revoked.userId, email: "session" },
      action: "LOGOUT",
      entity: "auth",
      entityId: revoked.userId,
      summary: "Administrator signed out",
      ipAddress,
    });
  }
}

async function changePassword(
  db,
  { userId, currentPassword, newPassword, ipAddress = "" }
) {
  if (!currentPassword || !newPassword) {
    throw new ValidationError("Current password and new password are required.");
  }
  if (String(newPassword).length < 8) {
    throw new ValidationError("New password must be at least 8 characters.");
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new UnauthorizedError();

  const ok = await bcrypt.compare(String(currentPassword), user.passwordHash);
  if (!ok) {
    throw new UnauthorizedError("Current password is incorrect.");
  }

  const newHash = await bcrypt.hash(String(newPassword), 12);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, userId));
    await recordAudit(tx, {
      actor: { id: user.id, email: user.email },
      action: "PASSWORD_CHANGE",
      entity: "user",
      entityId: user.id,
      summary: "Password updated",
      ipAddress,
    });
  });
}

module.exports = {
  hashToken,
  loginWithPassword,
  resolveSession,
  logoutSession,
  changePassword,
  safeUserView,
};
