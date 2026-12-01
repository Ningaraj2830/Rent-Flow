
const express = require("express");
const router = express.Router();

// Temporary storage; database persistence comes later.
const rooms = [];
let nextId = 1;

// Create a room
router.post("/", (req, res) => {
  const {
    propertyId,
    roomNumber,
    monthlyRent,
    electricityRate,
  } = req.body;

  const propertyIdNumber = Number(propertyId);
  const rent = Number(monthlyRent);
  const rate = Number(electricityRate);

  if (!Number.isInteger(propertyIdNumber) || propertyIdNumber < 1) {
    return res.status(400).json({
      success: false,
      message: "A valid property ID is required.",
    });
  }

  if (
    typeof roomNumber !== "string" ||
    !roomNumber.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Room number is required.",
    });
  }

  if (!Number.isFinite(rent) || rent < 0) {
    return res.status(400).json({
      success: false,
      message: "Monthly rent must be a valid non-negative amount.",
    });
  }

  if (!Number.isFinite(rate) || rate < 0) {
    return res.status(400).json({
      success: false,
      message: "Electricity rate must be a valid non-negative amount.",
    });
  }

  // Check that the property exists.
  const property = properties.find(
    (item) => item.id === propertyIdNumber
  );

  if (!property) {
    return res.status(404).json({
      success: false,
      message: "Property not found. Create the property first.",
    });
  }

  const duplicate = rooms.some(
    (room) =>
      room.propertyId === propertyIdNumber &&
      room.roomNumber.toLowerCase() === roomNumber.trim().toLowerCase()
  );

  if (duplicate) {
    return res.status(409).json({
      success: false,
      message: "This room number already exists in the property.",
    });
  }

  const room = {
    id: nextId++,
    propertyId: propertyIdNumber,
    propertyName: property.name,
    roomNumber: roomNumber.trim(),
    monthlyRent: rent,
    electricityRate: rate,
    createdAt: new Date().toISOString(),
  };

  rooms.push(room);

  return res.status(201).json({
    success: true,
    message: "Room created successfully.",
    room,
  });
});

// List rooms; optionally filter by property ID.
router.get("/", (req, res) => {
  const { propertyId } = req.query;

  let result = rooms;

  if (propertyId !== undefined) {
    const id = Number(propertyId);

    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid property ID.",
      });
    }

    result = rooms.filter((room) => room.propertyId === id);
  }

  return res.json({
    success: true,
    count: result.length,
    rooms: result,
  });
});

// Make a room available to other route files.
module.exports = { router, rooms };
