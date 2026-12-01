
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json({ limit: "2mb" }));

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "rentflow.json");

const DEFAULT_SETTINGS = {
  currency: "INR",
  defaultElectricityRate: 8,
  landlordName: "",
  landlordPhone: "",
  landlordAddress: "",
  billNotes: "",
};

function emptyDatabase() {
  return {
    properties: [],
    rooms: [],
    tenants: [],
    bills: [],
    payments: [],
    expenses: [],
    audit: [],
    settings: { ...DEFAULT_SETTINGS },
    counters: {
      property: 0,
      room: 0,
      tenant: 0,
      bill: 0,
      payment: 0,
      expense: 0,
      audit: 0,
    },
  };
}

fs.mkdirSync(DATA_DIR, { recursive: true });

let db = emptyDatabase();
let saveQueue = Promise.resolve();

function saveDatabase() {
  const snapshot = JSON.stringify(db, null, 2);
  saveQueue = saveQueue.then(async () => {
    const tempFile = `${DATA_FILE}.tmp`;
    await fs.promises.writeFile(tempFile, snapshot, "utf8");
    await fs.promises.rename(tempFile, DATA_FILE);
  });
  return saveQueue;
}

async function loadDatabase() {
  try {
    const raw = await fs.promises.readFile(DATA_FILE, "utf8");
    const saved = JSON.parse(raw);
    const defaults = emptyDatabase();

    db = {
      ...defaults,
      ...saved,
      settings: { ...DEFAULT_SETTINGS, ...(saved.settings || {}) },
      counters: { ...defaults.counters, ...(saved.counters || {}) },
    };

    for (const key of Object.keys(defaults)) {
      if (Array.isArray(defaults[key]) && !Array.isArray(db[key])) {
        db[key] = [];
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Could not read saved data:", error.message);
      throw error;
    }
    await saveDatabase();
  }
}

function nextId(type) {
  db.counters[type] = (db.counters[type] || 0) + 1;
  return `${type}-${db.counters[type]}`;
}

function now() {
  return new Date().toISOString();
}

function makeError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function requiredString(value, label, max = 200) {
  if (typeof value !== "string" || !value.trim()) {
    throw makeError(`${label} is required.`);
  }
  if (value.trim().length > max) {
    throw makeError(`${label} must be ${max} characters or fewer.`);
  }
  return value.trim();
}

function numberValue(value, label, min = 0) {
  if (value === "" || value === null || value === undefined) {
    throw makeError(`${label} is required.`);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < min) {
    throw makeError(`${label} must be a valid number of at least ${min}.`);
  }
  return number;
}

function optionalNumber(value, label, min = 0) {
  if (value === "" || value === null || value === undefined) return 0;
  return numberValue(value, label, min);
}

function findById(collection, id, label) {
  const item = db[collection].find((entry) => entry.id === String(id));
  if (!item) throw makeError(`${label} not found.`, 404);
  return item;
}

function addAudit(action, entity, entityId, details = "") {
  db.audit.unshift({
    id: nextId("audit"),
    action,
    entity,
    entityId: String(entityId || ""),
    details: String(details || ""),
    timestamp: now(),
  });
  if (db.audit.length > 5000) db.audit.length = 5000;
}

function propertyView(property) {
  return { ...property };
}

function roomView(room) {
  const property = db.properties.find((p) => p.id === room.propertyId) || null;
  const tenant =
    db.tenants.find(
      (t) => t.roomId === room.id && t.status === "ACTIVE"
    ) || null;

  return {
    ...room,
    property: property ? propertyView(property) : null,
    tenant: tenant ? { ...tenant } : null,
    occupied: Boolean(tenant),
  };
}

function tenantView(tenant) {
  const room = db.rooms.find((r) => r.id === tenant.roomId) || null;
  const property = room
    ? db.properties.find((p) => p.id === room.propertyId) || null
    : null;

  return {
    ...tenant,
    room: room ? { ...room } : null,
    property: property ? propertyView(property) : null,
  };
}

function billView(bill) {
  const tenant = db.tenants.find((t) => t.id === bill.tenantId) || null;
  const room = db.rooms.find((r) => r.id === bill.roomId) || null;
  const property = db.properties.find((p) => p.id === bill.propertyId) || null;

  return {
    ...bill,
    tenantName: bill.tenantName || tenant?.name || "Unknown tenant",
    tenantPhone: bill.tenantPhone || tenant?.phone || "",
    roomNumber: bill.roomNumber || room?.roomNumber || "",
    propertyName: bill.propertyName || property?.name || "",
    payments: db.payments.filter((p) => p.billId === bill.id),
  };
}

function paymentView(payment) {
  const bill = db.bills.find((b) => b.id === payment.billId) || null;
  const tenant = bill
    ? db.tenants.find((t) => t.id === bill.tenantId) || null
    : null;

  return {
    ...payment,
    billNumber: bill?.billNumber || "",
    tenantName: tenant?.name || bill?.tenantName || "Unknown tenant",
  };
}

function validMonth(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""))) {
    throw makeError("Billing month must use YYYY-MM format.");
  }
  return String(month);
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function updateBillBalance(bill) {
  bill.amountPaid = roundMoney(
    db.payments
      .filter((p) => p.billId === bill.id)
      .reduce((sum, payment) => sum + Number(payment.amount), 0)
  );
  bill.balance = roundMoney(Math.max(0, bill.total - bill.amountPaid));

  if (bill.balance <= 0) bill.status = "PAID";
  else if (bill.amountPaid > 0) bill.status = "PARTIALLY_PAID";
  else if (bill.sentAt) bill.status = "SENT";
  else if (bill.verifiedAt) bill.status = "VERIFIED";

  bill.updatedAt = now();
}

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

app.get("/", (req, res) => {
  res.json({
    app: "RentFlow",
    status: "running",
    health: "/api/health",
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    app: "RentFlow",
    timestamp: now(),
    persistence: "JSON file",
  });
});

// PROPERTIES

app.get("/api/properties", (req, res) => {
  res.json(db.properties.map(propertyView));
});

app.post("/api/properties", asyncRoute(async (req, res) => {
  const name = requiredString(req.body.name, "Property name");
  const address = String(req.body.address || "").trim();
  const notes = String(req.body.notes || "").trim();

  const property = {
    id: nextId("property"),
    name,
    address,
    notes,
    createdAt: now(),
    updatedAt: now(),
  };

  db.properties.push(property);
  addAudit("CREATE", "property", property.id, name);
  await saveDatabase();
  res.status(201).json(property);
}));

app.patch("/api/properties/:id", asyncRoute(async (req, res) => {
  const property = findById("properties", req.params.id, "Property");
  if (req.body.name !== undefined) {
    property.name = requiredString(req.body.name, "Property name");
  }
  if (req.body.address !== undefined) property.address = String(req.body.address);
  if (req.body.notes !== undefined) property.notes = String(req.body.notes);
  property.updatedAt = now();

  addAudit("UPDATE", "property", property.id, property.name);
  await saveDatabase();
  res.json(property);
}));

app.delete("/api/properties/:id", asyncRoute(async (req, res) => {
  const property = findById("properties", req.params.id, "Property");
  if (db.rooms.some((r) => r.propertyId === property.id)) {
    throw makeError("Remove this property's rooms before deleting it.");
  }
  db.properties = db.properties.filter((p) => p.id !== property.id);
  addAudit("DELETE", "property", property.id, property.name);
  await saveDatabase();
  res.json({ success: true });
}));

// ROOMS

app.get("/api/rooms", (req, res) => {
  res.json(db.rooms.map(roomView));
});

app.post("/api/rooms", asyncRoute(async (req, res) => {
  const propertyId = requiredString(String(req.body.propertyId || ""), "Property");
  findById("properties", propertyId, "Property");

  const roomNumber = requiredString(req.body.roomNumber, "Room number");
  if (
    db.rooms.some(
      (r) => r.propertyId === propertyId && r.roomNumber.toLowerCase() === roomNumber.toLowerCase()
    )
  ) {
    throw makeError("This room number already exists in this property.");
  }

  const monthlyRent = numberValue(req.body.monthlyRent, "Monthly rent");
  const electricityRate = optionalNumber(
    req.body.electricityRate,
    "Electricity rate"
  );
  const lastMeterReading = optionalNumber(
    req.body.lastMeterReading,
    "Last meter reading"
  );

  const room = {
    id: nextId("room"),
    propertyId,
    roomNumber,
    monthlyRent,
    electricityRate,
    lastMeterReading,
    notes: String(req.body.notes || "").trim(),
    createdAt: now(),
    updatedAt: now(),
  };

  db.rooms.push(room);
  addAudit("CREATE", "room", room.id, roomNumber);
  await saveDatabase();
  res.status(201).json(roomView(room));
}));

app.patch("/api/rooms/:id", asyncRoute(async (req, res) => {
  const room = findById("rooms", req.params.id, "Room");

  if (req.body.propertyId !== undefined) {
    findById("properties", req.body.propertyId, "Property");
    if (db.tenants.some((t) => t.roomId === room.id && t.status === "ACTIVE")) {
      throw makeError("Vacate this room before moving it to another property.");
    }
    room.propertyId = String(req.body.propertyId);
  }

  if (req.body.roomNumber !== undefined) {
    room.roomNumber = requiredString(req.body.roomNumber, "Room number");
  }
  if (req.body.monthlyRent !== undefined) {
    room.monthlyRent = numberValue(req.body.monthlyRent, "Monthly rent");
  }
  if (req.body.electricityRate !== undefined) {
    room.electricityRate = numberValue(req.body.electricityRate, "Electricity rate");
  }
  if (req.body.lastMeterReading !== undefined) {
    room.lastMeterReading = numberValue(req.body.lastMeterReading, "Meter reading");
  }
  if (req.body.notes !== undefined) room.notes = String(req.body.notes);
  room.updatedAt = now();

  addAudit("UPDATE", "room", room.id, room.roomNumber);
  await saveDatabase();
  res.json(roomView(room));
}));

app.delete("/api/rooms/:id", asyncRoute(async (req, res) => {
  const room = findById("rooms", req.params.id, "Room");
  if (db.tenants.some((t) => t.roomId === room.id && t.status === "ACTIVE")) {
    throw makeError("Vacate this room before deleting it.");
  }
  if (db.bills.some((b) => b.roomId === room.id)) {
    throw makeError("This room has billing history and cannot be deleted.");
  }

  db.rooms = db.rooms.filter((r) => r.id !== room.id);
  addAudit("DELETE", "room", room.id, room.roomNumber);
  await saveDatabase();
  res.json({ success: true });
}));

// TENANTS

app.get("/api/tenants", (req, res) => {
  res.json(db.tenants.map(tenantView));
});

app.post("/api/tenants", asyncRoute(async (req, res) => {
  const name = requiredString(req.body.name, "Tenant name");
  const phone = requiredString(req.body.phone, "Tenant mobile number", 30);
  const roomId = requiredString(String(req.body.roomId || ""), "Room");
  const room = findById("rooms", roomId, "Room");

  if (db.tenants.some((t) => t.roomId === roomId && t.status === "ACTIVE")) {
    throw makeError("This room already has an active tenant.");
  }

  const tenant = {
    id: nextId("tenant"),
    name,
    phone,
    email: String(req.body.email || "").trim(),
    roomId,
    propertyId: room.propertyId,
    moveInDate: String(req.body.moveInDate || new Date().toISOString().slice(0, 10)),
    notes: String(req.body.notes || "").trim(),
    status: "ACTIVE",
    createdAt: now(),
    updatedAt: now(),
  };

  db.tenants.push(tenant);
  addAudit("CREATE", "tenant", tenant.id, name);
  await saveDatabase();
  res.status(201).json(tenantView(tenant));
}));

app.patch("/api/tenants/:id/status", asyncRoute(async (req, res) => {
  const tenant = findById("tenants", req.params.id, "Tenant");
  const status = String(req.body.status || "").toUpperCase();

  if (!["ACTIVE", "VACATED"].includes(status)) {
    throw makeError("Status must be ACTIVE or VACATED.");
  }
  if (tenant.status === status) return res.json(tenantView(tenant));

  if (status === "VACATED") {
    const unpaid = db.bills.some(
      (b) => b.tenantId === tenant.id && b.balance > 0 && b.status !== "DRAFT"
    );
    if (unpaid) {
      throw makeError("Record or resolve this tenant's outstanding bills before vacating.");
    }
    tenant.status = "VACATED";
    tenant.vacatedAt = now();
  } else {
    const occupied = db.tenants.some(
      (t) => t.roomId === tenant.roomId && t.status === "ACTIVE" && t.id !== tenant.id
    );
    if (occupied) throw makeError("This room already has an active tenant.");
    tenant.status = "ACTIVE";
    tenant.vacatedAt = null;
  }

  tenant.updatedAt = now();
  addAudit("STATUS_CHANGE", "tenant", tenant.id, status);
  await saveDatabase();
  res.json(tenantView(tenant));
}));

app.patch("/api/tenants/:id", asyncRoute(async (req, res) => {
  const tenant = findById("tenants", req.params.id, "Tenant");

  for (const field of ["name", "phone", "email", "moveInDate", "notes"]) {
    if (req.body[field] !== undefined) {
      tenant[field] = field === "name" || field === "phone"
        ? requiredString(req.body[field], field)
        : String(req.body[field] || "").trim();
    }
  }

  if (req.body.roomId !== undefined) {
    const room = findById("rooms", req.body.roomId, "Room");
    if (tenant.status === "ACTIVE" && db.tenants.some(
      (t) => t.id !== tenant.id && t.roomId === room.id && t.status === "ACTIVE"
    )) {
      throw makeError("This room already has an active tenant.");
    }
    tenant.roomId = room.id;
    tenant.propertyId = room.propertyId;
  }

  tenant.updatedAt = now();
  addAudit("UPDATE", "tenant", tenant.id, tenant.name);
  await saveDatabase();
  res.json(tenantView(tenant));
}));

// BILLS

app.get("/api/bills", (req, res) => {
  let bills = [...db.bills];
  if (req.query.month) bills = bills.filter((b) => b.billingMonth === req.query.month);
  if (req.query.tenantId) bills = bills.filter((b) => b.tenantId === req.query.tenantId);
  res.json(bills.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(billView));
});

app.get("/api/bills/:id", (req, res) => {
  res.json(billView(findById("bills", req.params.id, "Bill")));
});

app.post("/api/bills", asyncRoute(async (req, res) => {
  const tenant = findById("tenants", req.body.tenantId, "Tenant");
  if (tenant.status !== "ACTIVE") throw makeError("Only active tenants can be billed.");

  const room = findById("rooms", tenant.roomId, "Room");
  const property = findById("properties", room.propertyId, "Property");
  const billingMonth = validMonth(req.body.billingMonth);

  if (db.bills.some((b) => b.tenantId === tenant.id && b.billingMonth === billingMonth)) {
    throw makeError("A bill already exists for this tenant and month.");
  }

  const previousReading = numberValue(
    req.body.previousReading ?? room.lastMeterReading,
    "Previous meter reading"
  );
  const currentReading = numberValue(req.body.currentReading, "Current meter reading");

  if (currentReading < previousReading) {
    throw makeError("Current meter reading cannot be less than previous reading.");
  }
  if (previousReading !== Number(room.lastMeterReading)) {
    throw makeError(
      `Previous reading must match the room's latest saved reading (${room.lastMeterReading}).`
    );
  }

  const unitsConsumed = currentReading - previousReading;
  const monthlyRent = numberValue(
    req.body.monthlyRent ?? room.monthlyRent,
    "Monthly rent"
  );
  const electricityRate = numberValue(
    req.body.electricityRate ?? room.electricityRate ?? db.settings.defaultElectricityRate,
    "Electricity rate"
  );
  const electricityCharge = roundMoney(unitsConsumed * electricityRate);
  const extraCharges = optionalNumber(req.body.extraCharges, "Extra charges");
  const discount = optionalNumber(req.body.discount, "Discount");
  const subtotal = roundMoney(monthlyRent + electricityCharge + extraCharges);

  if (discount > subtotal) throw makeError("Discount cannot exceed the bill subtotal.");

  const total = roundMoney(subtotal - discount);
  const year = billingMonth.slice(0, 4);

  const bill = {
    id: nextId("bill"),
    billNumber: `RF-${year}-${String(db.counters.bill).padStart(5, "0")}`,
    tenantId: tenant.id,
    roomId: room.id,
    propertyId: property.id,
    tenantName: tenant.name,
    tenantPhone: tenant.phone,
    roomNumber: room.roomNumber,
    propertyName: property.name,
    billingMonth,
    previousReading,
    currentReading,
    unitsConsumed,
    monthlyRent,
    electricityRate,
    electricityCharge,
    extraCharges,
    discount,
    total,
    amountPaid: 0,
    balance: total,
    notes: String(req.body.notes || "").trim(),
    status: "DRAFT",
    createdAt: now(),
    updatedAt: now(),
    verifiedAt: null,
    sentAt: null,
  };

  db.bills.push(bill);
  addAudit("CREATE", "bill", bill.id, `${bill.billNumber}: ${tenant.name}`);
  await saveDatabase();
  res.status(201).json(billView(bill));
}));

app.patch("/api/bills/:id", asyncRoute(async (req, res) => {
  const bill = findById("bills", req.params.id, "Bill");
  if (bill.status !== "DRAFT") {
    throw makeError("Only draft bills can be edited.");
  }

  const room = findById("rooms", bill.roomId, "Room");

  if (req.body.currentReading !== undefined) {
    const current = numberValue(req.body.currentReading, "Current reading");
    if (current < bill.previousReading) throw makeError("Current reading is too low.");
    bill.currentReading = current;
    bill.unitsConsumed = current - bill.previousReading;
  }
  if (req.body.monthlyRent !== undefined) {
    bill.monthlyRent = numberValue(req.body.monthlyRent, "Monthly rent");
  }
  if (req.body.electricityRate !== undefined) {
    bill.electricityRate = numberValue(req.body.electricityRate, "Electricity rate");
  }
  if (req.body.extraCharges !== undefined) {
    bill.extraCharges = optionalNumber(req.body.extraCharges, "Extra charges");
  }
  if (req.body.discount !== undefined) {
    bill.discount = optionalNumber(req.body.discount, "Discount");
  }
  if (req.body.notes !== undefined) bill.notes = String(req.body.notes);

  bill.electricityCharge = roundMoney(bill.unitsConsumed * bill.electricityRate);
  const subtotal = roundMoney(bill.monthlyRent + bill.electricityCharge + bill.extraCharges);
  if (bill.discount > subtotal) throw makeError("Discount exceeds subtotal.");

  bill.total = roundMoney(subtotal - bill.discount);
  bill.balance = bill.total;
  bill.updatedAt = now();

  addAudit("UPDATE", "bill", bill.id, bill.billNumber);
  await saveDatabase();
  res.json(billView(bill));
}));

app.patch("/api/bills/:id/verify", asyncRoute(async (req, res) => {
  const bill = findById("bills", req.params.id, "Bill");
  if (bill.status !== "DRAFT") throw makeError("Only draft bills can be verified.");

  const room = findById("rooms", bill.roomId, "Room");
  if (Number(room.lastMeterReading) !== Number(bill.previousReading)) {
    throw makeError("The room's meter reading changed. Review the bill before verifying.");
  }

  room.lastMeterReading = bill.currentReading;
  room.updatedAt = now();
  bill.status = "VERIFIED";
  bill.verifiedAt = now();
  bill.verifiedBy = String(req.body.verifiedBy || "Admin");
  bill.updatedAt = now();

  addAudit("VERIFY", "bill", bill.id, bill.billNumber);
  await saveDatabase();
  res.json(billView(bill));
}));

app.patch("/api/bills/:id/sent", asyncRoute(async (req, res) => {
  const bill = findById("bills", req.params.id, "Bill");
  if (!bill.verifiedAt) throw makeError("Verify the bill before marking it as sent.");
  if (bill.status === "DRAFT") throw makeError("Verify the bill first.");

  bill.sentAt = now();
  bill.sentChannel = String(req.body.channel || "MANUAL");
  bill.sentTo = bill.tenantPhone;
  if (bill.balance > 0) bill.status = bill.amountPaid > 0 ? "PARTIALLY_PAID" : "SENT";
  bill.updatedAt = now();

  addAudit("MARK_SENT", "bill", bill.id, `${bill.billNumber} via ${bill.sentChannel}`);
  await saveDatabase();
  res.json({
    ...billView(bill),
    message: "Marked as sent. No SMS or WhatsApp message was sent automatically.",
  });
}));

// PAYMENTS

app.get("/api/payments", (req, res) => {
  let payments = [...db.payments];
  if (req.query.month) {
    payments = payments.filter((p) => String(p.date).slice(0, 7) === req.query.month);
  }
  res.json(payments.sort((a, b) => b.date.localeCompare(a.date)).map(paymentView));
});

app.post("/api/bills/:id/payments", asyncRoute(async (req, res) => {
  const bill = findById("bills", req.params.id, "Bill");
  if (!bill.verifiedAt) throw makeError("Verify the bill before recording a payment.");
  if (bill.balance <= 0) throw makeError("This bill has no outstanding balance.");

  const amount = numberValue(req.body.amount, "Payment amount", 0.01);
  if (amount > bill.balance) {
    throw makeError(`Payment exceeds the outstanding balance of ${bill.balance}.`);
  }

  const payment = {
    id: nextId("payment"),
    billId: bill.id,
    amount: roundMoney(amount),
    method: String(req.body.method || "CASH").trim(),
    reference: String(req.body.reference || "").trim(),
    notes: String(req.body.notes || "").trim(),
    date: req.body.date ? String(req.body.date) : now(),
    createdAt: now(),
  };

  db.payments.push(payment);
  updateBillBalance(bill);
  addAudit("PAYMENT", "bill", bill.id, `${bill.billNumber}: ${payment.amount}`);
  await saveDatabase();
  res.status(201).json({ payment: paymentView(payment), bill: billView(bill) });
}));

// EXPENSES

app.get("/api/expenses", (req, res) => {
  let expenses = [...db.expenses];
  if (req.query.month) {
    expenses = expenses.filter((e) => String(e.date).slice(0, 7) === req.query.month);
  }
  res.json(expenses.sort((a, b) => b.date.localeCompare(a.date)));
});

app.post("/api/expenses", asyncRoute(async (req, res) => {
  const description = requiredString(req.body.description, "Expense description");
  const amount = numberValue(req.body.amount, "Expense amount", 0.01);
  const date = String(req.body.date || new Date().toISOString().slice(0, 10));

  if (req.body.propertyId) findById("properties", req.body.propertyId, "Property");

  const expense = {
    id: nextId("expense"),
    description,
    category: String(req.body.category || "Other"),
    amount: roundMoney(amount),
    date,
    propertyId: req.body.propertyId ? String(req.body.propertyId) : "",
    paymentMethod: String(req.body.paymentMethod || "CASH"),
    receiptReference: String(req.body.receiptReference || ""),
    notes: String(req.body.notes || ""),
    createdAt: now(),
  };

  db.expenses.push(expense);
  addAudit("CREATE", "expense", expense.id, `${description}: ${amount}`);
  await saveDatabase();
  res.status(201).json(expense);
}));

app.delete("/api/expenses/:id", asyncRoute(async (req, res) => {
  const expense = findById("expenses", req.params.id, "Expense");
  db.expenses = db.expenses.filter((e) => e.id !== expense.id);
  addAudit("DELETE", "expense", expense.id, expense.description);
  await saveDatabase();
  res.json({ success: true });
}));

// SETTINGS

app.get("/api/settings", (req, res) => {
  res.json(db.settings);
});

app.patch("/api/settings", asyncRoute(async (req, res) => {
  const allowed = [
    "currency",
    "defaultElectricityRate",
    "landlordName",
    "landlordPhone",
    "landlordAddress",
    "billNotes",
  ];

  for (const key of allowed) {
    if (req.body[key] === undefined) continue;

    if (key === "defaultElectricityRate") {
      db.settings[key] = numberValue(req.body[key], "Default electricity rate");
    } else if (key === "currency") {
      db.settings[key] = requiredString(req.body[key], "Currency", 10);
    } else {
      db.settings[key] = String(req.body[key] ?? "").trim();
    }
  }

  addAudit("UPDATE", "settings", "settings", "Settings updated");
  await saveDatabase();
  res.json(db.settings);
}));

// MONTHLY REPORT

app.get("/api/reports/monthly", (req, res) => {
  const month = validMonth(req.query.month || new Date().toISOString().slice(0, 7));

  const monthBills = db.bills.filter((b) => b.billingMonth === month);
  const issuedBills = monthBills.filter((b) => b.status !== "DRAFT");
  const collected = db.payments
    .filter((p) => String(p.date).slice(0, 7) === month)
    .reduce((sum, p) => sum + Number(p.amount), 0);

  const expensesTotal = db.expenses
    .filter((e) => String(e.date).slice(0, 7) === month)
    .reduce((sum, e) => sum + Number(e.amount), 0);

  const outstanding = db.bills
    .filter((b) => b.status !== "DRAFT")
    .reduce((sum, b) => sum + Math.max(0, Number(b.balance || 0)), 0);

  const occupiedRooms = db.rooms.filter((room) =>
    db.tenants.some((t) => t.roomId === room.id && t.status === "ACTIVE")
  ).length;

  const totalRent = db.rooms.reduce((sum, room) => sum + Number(room.monthlyRent || 0), 0);

  res.json({
    month,
    billsIssued: issuedBills.length,
    billedTotal: roundMoney(issuedBills.reduce((sum, b) => sum + Number(b.total), 0)),
    collected: roundMoney(collected),
    expensesTotal: roundMoney(expensesTotal),
    outstanding: roundMoney(outstanding),
    netCashFlow: roundMoney(collected - expensesTotal),
    occupiedRooms,
    vacantRooms: Math.max(0, db.rooms.length - occupiedRooms),
    properties: db.properties.length,
    totalRooms: db.rooms.length,
    activeTenants: db.tenants.filter((t) => t.status === "ACTIVE").length,
    monthlyRentPotential: roundMoney(totalRent),
  });
});

// AUDIT LOG

app.get("/api/audit", (req, res) => {
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 200));
  res.json(db.audit.slice(0, limit));
});

// BACKUP / RESTORE

app.get("/api/backup", (req, res) => {
  const filename = `rentflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(JSON.stringify({
    app: "RentFlow",
    backupVersion: 1,
    exportedAt: now(),
    data: db,
  }, null, 2));
});

app.post("/api/backup/restore", asyncRoute(async (req, res) => {
  const imported = req.body?.data || req.body;

  const requiredArrays = [
    "properties",
    "rooms",
    "tenants",
    "bills",
    "payments",
    "expenses",
    "audit",
  ];

  if (!imported || !requiredArrays.every((key) => Array.isArray(imported[key]))) {
    throw makeError("Invalid backup. Required data collections are missing.");
  }

  const previous = db;
  try {
    const defaults = emptyDatabase();
    db = {
      ...defaults,
      ...imported,
      settings: { ...DEFAULT_SETTINGS, ...(imported.settings || {}) },
      counters: { ...defaults.counters, ...(imported.counters || {}) },
    };

    for (const collection of requiredArrays) {
      if (!Array.isArray(db[collection])) {
        throw makeError(`Invalid backup collection: ${collection}.`);
      }
    }

    await saveDatabase();
  } catch (error) {
    db = previous;
    throw error;
  }

  addAudit("RESTORE", "backup", "backup", "Backup restored");
  await saveDatabase();
  res.json({ success: true, message: "Backup restored successfully." });
}));

// 404 AND ERROR HANDLING

app.use((req, res) => {
  res.status(404).json({
    error: `Endpoint not found: ${req.method} ${req.path}`,
  });
});

app.use((error, req, res, next) => {
  console.error(`[RentFlow] ${req.method} ${req.path}:`, error.message);
  res.status(error.status || 500).json({
    error: error.message || "Internal server error.",
  });
});

// START SERVER

loadDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`RentFlow API running at http://localhost:${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/api/health`);
      console.log(`Persistent data file: ${DATA_FILE}`);
    });
  })
  .catch((error) => {
    console.error("RentFlow could not load its data:", error);
    process.exit(1);
  });
