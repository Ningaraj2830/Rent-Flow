const express = require("express");
const { getDb } = require("../db");
const { asyncHandler } = require("../middleware/auth");
const {
  listProperties,
  getPropertyDetail,
  createProperty,
  updateProperty,
  listRooms,
  getRoomDetail,
  createRoom,
  updateRoom,
} = require("../services/propertyService");
const {
  changeRoomRent,
  getRentHistoryForRoom,
} = require("../services/rentService");

const router = express.Router();

// Properties
router.get(
  "/properties",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const includeArchived = req.query.includeArchived === "true";
    res.json(await listProperties(db, { includeArchived }));
  })
);

router.get(
  "/properties/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await getPropertyDetail(db, req.params.id));
  })
);

router.post(
  "/properties",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await createProperty(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(created);
  })
);

router.patch(
  "/properties/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await updateProperty(db, req.params.id, req.body || {}, req.user, req.clientIp));
  })
);

// Rooms
router.get(
  "/rooms",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listRooms(db, {
        propertyId: req.query.propertyId || "",
        status: req.query.status || "",
        includeArchived: req.query.includeArchived === "true",
      })
    );
  })
);

router.get(
  "/rooms/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await getRoomDetail(db, req.params.id));
  })
);

router.post(
  "/rooms",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await createRoom(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(created);
  })
);

router.patch(
  "/rooms/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await updateRoom(db, req.params.id, req.body || {}, req.user, req.clientIp));
  })
);

router.get(
  "/rooms/:id/rent-history",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await getRentHistoryForRoom(db, req.params.id));
  })
);

router.post(
  "/rooms/:id/rent",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const entry = await changeRoomRent(
      db,
      req.params.id,
      req.body || {},
      req.user,
      req.clientIp
    );
    res.status(201).json(entry);
  })
);

module.exports = router;
