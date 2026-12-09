const path = require("path");
const { migrate } = require("drizzle-orm/node-postgres/migrator");
const { getDb, createDb, closeDb } = require("./index");
const { ensureBootstrapData } = require("./seed");

async function runMigrations(connectionString) {
  let localPool = null;
  let dbInstance = null;
  if (connectionString) {
    const created = createDb(connectionString);
    localPool = created.pool;
    dbInstance = created.db;
  } else {
    dbInstance = getDb().db;
  }

  try {
    const migrationsFolder = path.resolve(__dirname, "../../drizzle");
    await migrate(dbInstance, { migrationsFolder });
    await ensureBootstrapData(dbInstance);
  } finally {
    if (localPool) {
      await localPool.end();
    }
  }
}

if (require.main === module) {
  runMigrations()
    .then(async () => {
      console.log("RentFlow database migrations and bootstrap completed.");
      await closeDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Migration failed:", err.message);
      await closeDb();
      process.exit(1);
    });
}

module.exports = { runMigrations };
