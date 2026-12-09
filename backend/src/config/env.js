const path = require("path");
const dotenv = require("dotenv");
const { z } = require("zod");

// Load root .env first, then backend/.env if present
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://rentflow:rentflow_dev_password@localhost:5432/rentflow"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("dev-only-rentflow-session-secret-change-in-prod"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(168),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  ADMIN_EMAIL: z.string().email().default("admin@rentflow.local"),
  ADMIN_PASSWORD: z.string().min(8).default("ChangeMe123!"),
  ADMIN_NAME: z.string().min(1).default("RentFlow Administrator"),
  WHATSAPP_PROVIDER: z.string().default("meta_cloud"),
  WHATSAPP_API_VERSION: z.string().default("v21.0"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
  WHATSAPP_ACCESS_TOKEN: z.string().default(""),
  WHATSAPP_VERIFY_TOKEN: z.string().default(""),
  WHATSAPP_APP_SECRET: z.string().default(""),
  WHATSAPP_DEFAULT_COUNTRY_CODE: z.string().default("91"),
  SCHEDULER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== "false" && v !== "0"),
  SCHEDULER_POLL_MS: z.coerce.number().int().min(5000).default(60000),
});

function loadConfig(overrides = {}) {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(merged);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const cfg = parsed.data;
  if (
    cfg.NODE_ENV === "production" &&
    cfg.SESSION_SECRET.includes("dev-only")
  ) {
    throw new Error(
      "SESSION_SECRET must be explicitly configured in production."
    );
  }
  return Object.freeze({
    ...cfg,
    corsOrigins: cfg.CORS_ORIGIN.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    whatsappConfigured: Boolean(
      cfg.WHATSAPP_PHONE_NUMBER_ID.trim() && cfg.WHATSAPP_ACCESS_TOKEN.trim()
    ),
  });
}

const config = loadConfig();

module.exports = { config, loadConfig };
