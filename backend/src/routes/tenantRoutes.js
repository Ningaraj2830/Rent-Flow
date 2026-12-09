const express = require("express");
const { getDb } = require("../db");
const { asyncHandler } = require("../middleware/auth");
const {
  listTenants,
  getTenantDetail,
  createTenant,
  updateTenant,
  listOccupancies,
  createOccupancy,
  moveOutOccupancy,
  transferOccupancy,
} = require("../services/tenantService");

const router = express.Router();

router.get(
  "/tenants",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listTenants(db, {
        search: req.query.search || "",
        status: req.query.status || "",
        includeArchived: req.query.includeArchived === "true",
      })
    );
  })
);

router.get(
  "/tenants/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await getTenantDetail(db, req.params.id));
  })
);

router.post(
  "/tenants",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const created = await createTenant(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(created);
  })
);

router.patch(
  "/tenants/:id",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(await updateTenant(db, req.params.id, req.body || {}, req.user, req.clientIp));
  })
);

// Occupancies
router.get(
  "/occupancies",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await listOccupancies(db, {
        status: req.query.status || "",
        propertyId: req.query.propertyId || "",
      })
    );
  })
);

router.post(
  "/occupancies",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    const occ = await createOccupancy(db, req.body || {}, req.user, req.clientIp);
    res.status(201).json(occ);
  })
);

router.post(
  "/occupancies/:id/move-out",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await moveOutOccupancy(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

router.post(
  "/occupancies/:id/transfer",
  asyncHandler(async (req, res) => {
    const { db } = getDb();
    res.json(
      await transferOccupancy(db, req.params.id, req.body || {}, req.user, req.clientIp)
    );
  })
);

module.exports = router;
