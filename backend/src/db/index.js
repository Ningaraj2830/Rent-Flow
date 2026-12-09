const { Pool } = require("pg");
const { drizzle } = require("drizzle-orm/node-postgres");
const schema = require("./schema");
const { config } = require("../config/env");

let pool = null;
let db = null;

function createDb(connectionString = config.DATABASE_URL) {
  const newPool = new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
  const instance = drizzle(newPool, { schema });
  return { pool: newPool, db: instance };
}

function getDb() {
  if (!db) {
    const created = createDb();
    pool = created.pool;
    db = created.db;
  }
  return { pool, db };
}

function setDb(customPool, customDb) {
  pool = customPool;
  db = customDb;
}

async function closeDb() {
  if (pool) {
    await pool.end();
    pool = null;
    db = null;
  }
}

module.exports = {
  schema,
  createDb,
  getDb,
  setDb,
  closeDb,
};
