const { config } = require("./config/env");
const { createApp } = require("./app");
const { getDb, closeDb } = require("./db");
const { runMigrations } = require("./db/migrate");
const { runScheduledJob } = require("./services/schedulerService");

let server = null;
let schedulerTimer = null;

async function startServer() {
  await runMigrations();

  const app = createApp();
  server = app.listen(config.PORT, () => {
    console.log(`RentFlow API v2 running at http://localhost:${config.PORT}`);
    console.log(`Health check: http://localhost:${config.PORT}/api/v1/health`);
  });

  if (config.SCHEDULER_ENABLED) {
    schedulerTimer = setInterval(async () => {
      try {
        const { db } = getDb();
        await runScheduledJob(db, "overdue-reminders");
      } catch (err) {
        console.error("[RentFlow Scheduler] Error:", err.message);
      }
    }, config.SCHEDULER_POLL_MS);
    schedulerTimer.unref();
  }

  return server;
}

async function shutdown() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDb();
}

if (require.main === module) {
  startServer().catch(async (err) => {
    console.error("Failed to start RentFlow backend:", err);
    await closeDb();
    process.exit(1);
  });

  process.on("SIGINT", async () => {
    await shutdown();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await shutdown();
    process.exit(0);
  });
}

module.exports = { startServer, shutdown };
