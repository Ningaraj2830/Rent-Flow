
const fs = require("fs");
const path = require("path");

const dataDirectory = path.join(__dirname, "data");
const dataFile = path.join(dataDirectory, "rentflow.json");

const defaults = {
  properties: [],
  rooms: [],
  tenants: [],
  bills: [],
  expenses: [],
  settings: {
    currency: "INR",
    defaultElectricityRate: 8,
    landlordName: "",
    landlordPhone: "",
    landlordAddress: ""
  },
  auditLog: []
};

fs.mkdirSync(dataDirectory, { recursive: true });

let state = { ...defaults };

if (fs.existsSync(dataFile)) {
  try {
    const saved = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    state = {
      ...defaults,
      ...saved,
      settings: { ...defaults.settings, ...(saved.settings || {}) }
    };
  } catch (error) {
    throw new Error(
      `RentFlow data file could not be read. Stop the server and back up ${dataFile} before repairing it. ${error.message}`
    );
  }
}

let savePending = false;

function save() {
  // Synchronous writes ensure each completed mutation is saved before
  // the current operation continues.
  const temporaryFile = `${dataFile}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(temporaryFile, dataFile);
}

const proxyCache = new WeakMap();

function makePersistent(value) {
  if (value === null || typeof value !== "object") return value;
  if (proxyCache.has(value)) return proxyCache.get(value);

  const proxy = new Proxy(value, {
    get(target, property, receiver) {
      return makePersistent(Reflect.get(target, property, receiver));
    },
    set(target, property, newValue, receiver) {
      const result = Reflect.set(target, property, newValue, receiver);
      if (result) save();
      return result;
    },
    deleteProperty(target, property) {
      const result = Reflect.deleteProperty(target, property);
      if (result) save();
      return result;
    }
  });

  proxyCache.set(value, proxy);
  return proxy;
}

// Create the initial file if it doesn't exist.
save();

const db = makePersistent(state);

module.exports = { db, dataFile };
