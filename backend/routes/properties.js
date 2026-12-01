
const express = require("express");
const router = express.Router();

// Temporary storage until we connect a database.
const properties = [];
let nextId = 1;

// Create a property
router.post("/", (req, res) => {
  const { name, address } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({
      message: "Property name is required.",
    });
  }

  const property = {
    id: nextId++,
    name: name.trim(),
    address: address?.trim() || "",
    createdAt: new Date().toISOString(),
  };

  properties.push(property);

  res.status(201).json({
    message: "Property created successfully.",
    property,
  });
});

// List properties
router.get("/", (req, res) => {
  res.json({
    count: properties.length,
    properties,
  });
});

module.exports = router;

