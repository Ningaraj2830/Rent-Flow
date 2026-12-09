const { startServer } = require("./src/server");
const { closeDb } = require("./src/db");

startServer().catch(async (err) => {
  console.error("Failed to start RentFlow backend:", err);
  await closeDb();
  process.exit(1);
});
