const { eq, desc } = require("drizzle-orm");
const { expenses, properties } = require("../db/schema");
const { toMinorUnits, fromMinorUnits } = require("../utils/money");
const { assertValidDateString, todayString } = require("../utils/dates");
const { ValidationError, NotFoundError } = require("../utils/errors");
const { recordAudit } = require("./auditService");

const EXPENSE_CATEGORIES = [
  "Maintenance",
  "Repairs",
  "Water",
  "Electricity",
  "Cleaning",
  "Tax",
  "Insurance",
  "Supplies",
  "Other",
];

function formatExpense(e, propertyName = "") {
  return {
    id: e.id,
    propertyId: e.propertyId,
    propertyName: propertyName || "General",
    category: e.category,
    description: e.description,
    amount: fromMinorUnits(e.amountMinor),
    amountMinor: e.amountMinor,
    expenseDate: e.expenseDate,
    date: e.expenseDate,
    paymentMethod: e.paymentMethod,
    receiptReference: e.receiptReference || "",
    attachmentName: e.attachmentName || "",
    notes: e.notes || "",
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

async function listExpenses(
  db,
  { month = "", propertyId = "", category = "", startDate = "", endDate = "" } = {}
) {
  const rows = await db
    .select()
    .from(expenses)
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
  const propRows = await db.select().from(properties);
  const pMap = new Map(propRows.map((p) => [p.id, p]));

  return rows
    .filter((e) => (month ? String(e.expenseDate).slice(0, 7) === month : true))
    .filter((e) => (propertyId ? e.propertyId === propertyId : true))
    .filter((e) => (category ? e.category === category : true))
    .filter((e) => (startDate ? e.expenseDate >= startDate : true))
    .filter((e) => (endDate ? e.expenseDate <= endDate : true))
    .map((e) =>
      formatExpense(e, e.propertyId ? pMap.get(e.propertyId)?.name || "" : "General")
    );
}

async function createExpense(db, payload, actor, ipAddress) {
  const description = String(payload.description || "").trim();
  if (!description) throw new ValidationError("Expense description is required.");

  const amountMinor = toMinorUnits(payload.amount, { fieldName: "Expense amount" });
  if (amountMinor <= 0) {
    throw new ValidationError("Expense amount must be greater than zero.");
  }

  const expenseDate = assertValidDateString(
    payload.expenseDate || payload.date || todayString(),
    "Expense date"
  );

  let propertyId = payload.propertyId ? String(payload.propertyId).trim() : null;
  let propName = "General";
  if (propertyId) {
    const [prop] = await db
      .select()
      .from(properties)
      .where(eq(properties.id, propertyId));
    if (!prop) throw new NotFoundError("Property not found.");
    propName = prop.name;
  }

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(expenses)
      .values({
        propertyId,
        category: String(payload.category || "Maintenance").trim(),
        description,
        amountMinor,
        expenseDate,
        paymentMethod: String(payload.paymentMethod || "CASH").toUpperCase(),
        receiptReference: String(payload.receiptReference || "").trim(),
        attachmentName: String(payload.attachmentName || "").trim(),
        notes: String(payload.notes || "").trim(),
        recordedByUserId: actor?.id || null,
      })
      .returning();

    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "expense",
      entityId: created.id,
      summary: `Recorded expense "${description}" (${fromMinorUnits(amountMinor)})`,
      afterState: created,
      ipAddress,
    });

    return formatExpense(created, propName);
  });
}

async function updateExpense(db, id, payload, actor, ipAddress) {
  const [existing] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!existing) throw new NotFoundError("Expense not found.");

  const updates = { updatedAt: new Date() };
  if (payload.description !== undefined) {
    const d = String(payload.description || "").trim();
    if (!d) throw new ValidationError("Description cannot be empty.");
    updates.description = d;
  }
  if (payload.amount !== undefined) {
    const amt = toMinorUnits(payload.amount, { fieldName: "Expense amount" });
    if (amt <= 0) throw new ValidationError("Amount must be greater than zero.");
    updates.amountMinor = amt;
  }
  if (payload.expenseDate !== undefined || payload.date !== undefined) {
    updates.expenseDate = assertValidDateString(
      payload.expenseDate || payload.date,
      "Expense date"
    );
  }
  if (payload.propertyId !== undefined) {
    if (payload.propertyId) {
      const [prop] = await db
        .select()
        .from(properties)
        .where(eq(properties.id, payload.propertyId));
      if (!prop) throw new NotFoundError("Property not found.");
      updates.propertyId = prop.id;
    } else {
      updates.propertyId = null;
    }
  }
  for (const field of ["category", "paymentMethod", "receiptReference", "attachmentName", "notes"]) {
    if (payload[field] !== undefined) {
      updates[field] = String(payload[field] || "").trim();
    }
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(expenses)
      .set(updates)
      .where(eq(expenses.id, id))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "expense",
      entityId: id,
      summary: `Updated expense "${updated.description}"`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });
    return formatExpense(updated);
  });
}

async function deleteExpense(db, id, actor, ipAddress) {
  const [existing] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!existing) throw new NotFoundError("Expense not found.");

  return db.transaction(async (tx) => {
    await tx.delete(expenses).where(eq(expenses.id, id));
    await recordAudit(tx, {
      actor,
      action: "DELETE",
      entity: "expense",
      entityId: id,
      summary: `Deleted expense "${existing.description}"`,
      beforeState: existing,
      ipAddress,
    });
    return { success: true };
  });
}

module.exports = {
  EXPENSE_CATEGORIES,
  formatExpense,
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
};
