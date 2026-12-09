const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const { sql } = require("drizzle-orm");
const { config } = require("./config/env");
const { getDb } = require("./db");
const {
  requireAuth,
  verifyCsrf,
  errorHandler,
} = require("./middleware/auth");

const authRoutes = require("./routes/authRoutes");
const propertyRoutes = require("./routes/propertyRoutes");
const tenantRoutes = require("./routes/tenantRoutes");
const billingRoutes = require("./routes/billingRoutes");
const financeRoutes = require("./routes/financeRoutes");
const systemRoutes = require("./routes/systemRoutes");
const webhookRoutes = require("./routes/webhookRoutes");

function createApp() {
  const app = express();

  if (config.TRUST_PROXY) {
    app.set("trust proxy", 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes(origin)) return callback(null, true);
        return callback(new Error("CORS origin not allowed."));
      },
      credentials: true,
    })
  );

  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.use(cookieParser());
  app.use(
    express.json({
      limit: "10mb",
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  app.get("/", (_req, res) => {
    res.json({
      app: "RentFlow",
      version: "2.0.0",
      apiBase: "/api/v1",
      health: "/api/v1/health",
    });
  });

  app.get("/api/v1/health", async (_req, res) => {
    try {
      const { db } = getDb();
      await db.execute(sql`SELECT 1`);
      res.json({
        status: "ok",
        app: "RentFlow",
        persistence: "PostgreSQL",
        whatsappConfigured: config.whatsappConfigured,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: "degraded",
        app: "RentFlow",
        persistence: "PostgreSQL",
        error: err.message,
        timestamp: new Date().toISOString(),
      });
    }
  });

  // Public auth & webhook endpoints
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/webhooks", webhookRoutes);

  // Authenticated + CSRF-protected API routes
  const api = express.Router();
  api.use(requireAuth);
  api.use(verifyCsrf);
  api.use(propertyRoutes);
  api.use(tenantRoutes);
  api.use(billingRoutes);
  api.use(financeRoutes);
  api.use(systemRoutes);

  app.use("/api/v1", api);

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: `Endpoint not found: ${req.method} ${req.path}`,
      code: "NOT_FOUND",
    });
  });

  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
