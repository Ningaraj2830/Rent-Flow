const { eq, and, desc, asc } = require("drizzle-orm");
const {
  tenants,
  occupancies,
  rooms,
  properties,
  bills,
  payments,
  notifications,
} = require("../db/schema");
const { toMinorUnits, fromMinorUnits } = require("../utils/money");
const { assertValidDateString, todayString } = require("../utils/dates");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
} = require("../utils/errors");
const { recordAudit } = require("./auditService");

function validatePhone(phone) {
  const cleaned = String(phone || "").trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) {
    throw new ValidationError(
      "Mobile number must contain between 7 and 15 digits."
    );
  }
  return cleaned;
}

function formatTenant(t, extra = {}) {
  return {
    id: t.id,
    fullName: t.fullName,
    name: t.fullName,
    phone: t.phone,
    email: t.email || "",
    permanentAddress: t.permanentAddress || "",
    emergencyContactName: t.emergencyContactName || "",
    emergencyContactPhone: t.emergencyContactPhone || "",
    idDocumentRef: t.idDocumentRef || "",
    whatsappOptIn: t.whatsappOptIn,
    status: t.status,
    notes: t.notes || "",
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    ...extra,
  };
}

function formatOccupancy(o, extra = {}) {
  return {
    id: o.id,
    tenantId: o.tenantId,
    roomId: o.roomId,
    propertyId: o.propertyId,
    moveInDate: o.moveInDate,
    moveOutDate: o.moveOutDate,
    agreedRent: fromMinorUnits(o.agreedRentMinor),
    agreedRentMinor: o.agreedRentMinor,
    securityDeposit: fromMinorUnits(o.securityDepositMinor),
    securityDepositMinor: o.securityDepositMinor,
    agreementNotes: o.agreementNotes || "",
    status: o.status,
    transferredFromOccupancyId: o.transferredFromOccupancyId,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    ...extra,
  };
}

async function listTenants(db, { search = "", status = "", includeArchived = false } = {}) {
  const tenantRows = await db.select().from(tenants).orderBy(asc(tenants.fullName));
  const occRows = await db.select().from(occupancies);
  const roomRows = await db.select().from(rooms);
  const propRows = await db.select().from(properties);
  const billRows = await db.select().from(bills);

  const roomMap = new Map(roomRows.map((r) => [r.id, r]));
  const propMap = new Map(propRows.map((p) => [p.id, p]));

  const q = search.trim().toLowerCase();

  return tenantRows
    .filter((t) => (includeArchived ? true : t.status !== "ARCHIVED"))
    .filter((t) => (status ? t.status === status : true))
    .map((t) => {
      const activeOcc = occRows.find(
        (o) => o.tenantId === t.id && o.status === "ACTIVE"
      );
      const room = activeOcc ? roomMap.get(activeOcc.roomId) : null;
      const property = activeOcc ? propMap.get(activeOcc.propertyId) : null;
      const tenantBills = billRows.filter(
        (b) => b.tenantId === t.id && !["VOID", "CANCELLED", "DRAFT"].includes(b.status)
      );
      const outstandingMinor = tenantBills.reduce((s, b) => s + b.balanceMinor, 0);

      return formatTenant(t, {
        activeOccupancy: activeOcc ? formatOccupancy(activeOcc) : null,
        room: room
          ? {
              id: room.id,
              roomNumber: room.roomNumber,
              monthlyRent: fromMinorUnits(room.monthlyRentMinor),
            }
          : null,
        property: property
          ? { id: property.id, name: property.name }
          : null,
        outstandingBalance: fromMinorUnits(outstandingMinor),
        outstandingBalanceMinor: outstandingMinor,
      });
    })
    .filter((t) => {
      if (!q) return true;
      return `${t.fullName} ${t.phone} ${t.email} ${t.room?.roomNumber || ""} ${t.property?.name || ""}`
        .toLowerCase()
        .includes(q);
    });
}

async function getTenantDetail(db, tenantId) {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant) throw new NotFoundError("Tenant not found.");

  const occRows = await db
    .select()
    .from(occupancies)
    .where(eq(occupancies.tenantId, tenantId))
    .orderBy(desc(occupancies.moveInDate));
  const roomRows = await db.select().from(rooms);
  const propRows = await db.select().from(properties);
  const roomMap = new Map(roomRows.map((r) => [r.id, r]));
  const propMap = new Map(propRows.map((p) => [p.id, p]));

  const billRows = await db
    .select()
    .from(bills)
    .where(eq(bills.tenantId, tenantId))
    .orderBy(desc(bills.billingPeriod), desc(bills.createdAt));

  const payRows = await db
    .select()
    .from(payments)
    .where(eq(payments.tenantId, tenantId))
    .orderBy(desc(payments.paymentDate));

  const msgRows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.tenantId, tenantId))
    .orderBy(desc(notifications.createdAt));

  const activeOcc = occRows.find((o) => o.status === "ACTIVE");
  const validBills = billRows.filter(
    (b) => !["VOID", "CANCELLED", "DRAFT"].includes(b.status)
  );
  const outstandingMinor = validBills.reduce((s, b) => s + b.balanceMinor, 0);

  return {
    ...formatTenant(tenant),
    activeOccupancy: activeOcc
      ? formatOccupancy(activeOcc, {
          roomNumber: roomMap.get(activeOcc.roomId)?.roomNumber || "",
          propertyName: propMap.get(activeOcc.propertyId)?.name || "",
        })
      : null,
    outstandingBalance: fromMinorUnits(outstandingMinor),
    occupancies: occRows.map((o) =>
      formatOccupancy(o, {
        roomNumber: roomMap.get(o.roomId)?.roomNumber || "",
        propertyName: propMap.get(o.propertyId)?.name || "",
      })
    ),
    bills: billRows.map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      billingPeriod: b.billingPeriod,
      total: fromMinorUnits(b.totalMinor),
      amountPaid: fromMinorUnits(b.amountPaidMinor),
      balance: fromMinorUnits(b.balanceMinor),
      dueDate: b.dueDate,
      status: b.status,
    })),
    payments: payRows.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      amount: fromMinorUnits(p.amountMinor),
      method: p.method,
      reference: p.reference,
      paymentDate: p.paymentDate,
      status: p.status,
    })),
    communications: msgRows.map((m) => ({
      id: m.id,
      type: m.type,
      channel: m.channel,
      status: m.status,
      messageBody: m.messageBody,
      sentAt: m.sentAt,
      createdAt: m.createdAt,
    })),
  };
}

async function createTenant(db, payload, actor, ipAddress) {
  const fullName = String(payload.fullName || payload.name || "").trim();
  if (!fullName) throw new ValidationError("Tenant full name is required.");
  const phone = validatePhone(payload.phone);

  const email = String(payload.email || "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError("Invalid email address format.");
  }

  return db.transaction(async (tx) => {
    const [tenant] = await tx
      .insert(tenants)
      .values({
        fullName,
        phone,
        email,
        permanentAddress: String(payload.permanentAddress || "").trim(),
        emergencyContactName: String(payload.emergencyContactName || "").trim(),
        emergencyContactPhone: String(payload.emergencyContactPhone || "").trim(),
        idDocumentRef: String(payload.idDocumentRef || "").trim(),
        whatsappOptIn:
          payload.whatsappOptIn !== undefined ? Boolean(payload.whatsappOptIn) : true,
        status: payload.roomId ? "ACTIVE" : "INACTIVE",
        notes: String(payload.notes || "").trim(),
      })
      .returning();

    let occupancy = null;
    if (payload.roomId) {
      occupancy = await createOccupancyTx(
        tx,
        {
          tenantId: tenant.id,
          roomId: payload.roomId,
          moveInDate: payload.moveInDate || todayString(),
          agreedRent: payload.agreedRent,
          securityDeposit: payload.securityDeposit ?? 0,
          agreementNotes: payload.agreementNotes || "",
        },
        actor,
        ipAddress
      );
    }

    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "tenant",
      entityId: tenant.id,
      summary: `Registered tenant ${tenant.fullName}`,
      afterState: tenant,
      ipAddress,
    });

    return formatTenant(tenant, { activeOccupancy: occupancy });
  });
}

async function updateTenant(db, tenantId, payload, actor, ipAddress) {
  const [existing] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!existing) throw new NotFoundError("Tenant not found.");

  const updates = { updatedAt: new Date() };
  if (payload.fullName !== undefined || payload.name !== undefined) {
    const fn = String(payload.fullName ?? payload.name ?? "").trim();
    if (!fn) throw new ValidationError("Tenant full name cannot be empty.");
    updates.fullName = fn;
  }
  if (payload.phone !== undefined) {
    updates.phone = validatePhone(payload.phone);
  }
  if (payload.email !== undefined) {
    const email = String(payload.email || "").trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ValidationError("Invalid email address format.");
    }
    updates.email = email;
  }
  for (const field of [
    "permanentAddress",
    "emergencyContactName",
    "emergencyContactPhone",
    "idDocumentRef",
    "notes",
  ]) {
    if (payload[field] !== undefined) {
      updates[field] = String(payload[field] || "").trim();
    }
  }
  if (payload.whatsappOptIn !== undefined) {
    updates.whatsappOptIn = Boolean(payload.whatsappOptIn);
  }
  if (payload.status !== undefined) {
    if (!["ACTIVE", "INACTIVE", "VACATED", "ARCHIVED"].includes(payload.status)) {
      throw new ValidationError("Invalid tenant status.");
    }
    if (payload.status === "ARCHIVED") {
      const activeOccs = await db
        .select()
        .from(occupancies)
        .where(
          and(eq(occupancies.tenantId, tenantId), eq(occupancies.status, "ACTIVE"))
        );
      if (activeOccs.length > 0) {
        throw new ConflictError("Move out active occupancy before archiving tenant.");
      }
    }
    updates.status = payload.status;
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(tenants)
      .set(updates)
      .where(eq(tenants.id, tenantId))
      .returning();

    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "tenant",
      entityId: tenantId,
      summary: `Updated tenant ${updated.fullName}`,
      beforeState: existing,
      afterState: updated,
      ipAddress,
    });

    return formatTenant(updated);
  });
}

async function createOccupancyTx(tx, payload, actor, ipAddress) {
  const tenantId = String(payload.tenantId || "").trim();
  const roomId = String(payload.roomId || "").trim();
  if (!tenantId || !roomId) {
    throw new ValidationError("Tenant and room are required for move-in.");
  }

  const moveInDate = assertValidDateString(
    payload.moveInDate || todayString(),
    "Move-in date"
  );

  const [tenant] = await tx
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant) throw new NotFoundError("Tenant not found.");
  if (tenant.status === "ARCHIVED") {
    throw new ConflictError("Cannot assign an archived tenant to a room.");
  }

  const [room] = await tx.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw new NotFoundError("Room not found.");
  if (room.status === "UNAVAILABLE" || room.status === "ARCHIVED") {
    throw new ConflictError(`Room ${room.roomNumber} is ${room.status.toLowerCase()}.`);
  }

  const existingActive = await tx
    .select()
    .from(occupancies)
    .where(and(eq(occupancies.roomId, roomId), eq(occupancies.status, "ACTIVE")));
  if (existingActive.length > 0) {
    throw new ConflictError(
      `Room ${room.roomNumber} already has an active occupancy.`
    );
  }

  const agreedRentMinor =
    payload.agreedRent !== undefined && payload.agreedRent !== ""
      ? toMinorUnits(payload.agreedRent, { fieldName: "Agreed monthly rent" })
      : room.monthlyRentMinor;

  const securityDepositMinor =
    payload.securityDeposit !== undefined && payload.securityDeposit !== ""
      ? toMinorUnits(payload.securityDeposit, { fieldName: "Security deposit" })
      : 0;

  const [occ] = await tx
    .insert(occupancies)
    .values({
      tenantId,
      roomId,
      propertyId: room.propertyId,
      moveInDate,
      agreedRentMinor,
      securityDepositMinor,
      agreementNotes: String(payload.agreementNotes || "").trim(),
      status: "ACTIVE",
      transferredFromOccupancyId: payload.transferredFromOccupancyId || null,
    })
    .returning();

  await tx
    .update(rooms)
    .set({ status: "OCCUPIED", updatedAt: new Date() })
    .where(eq(rooms.id, roomId));

  await tx
    .update(tenants)
    .set({ status: "ACTIVE", updatedAt: new Date() })
    .where(eq(tenants.id, tenantId));

  await recordAudit(tx, {
    actor,
    action: "MOVE_IN",
    entity: "occupancy",
    entityId: occ.id,
    summary: `Moved ${tenant.fullName} into room ${room.roomNumber} on ${moveInDate}`,
    afterState: occ,
    ipAddress,
  });

  return formatOccupancy(occ);
}

async function createOccupancy(db, payload, actor, ipAddress) {
  return db.transaction((tx) => createOccupancyTx(tx, payload, actor, ipAddress));
}

async function listOccupancies(db, { status = "", propertyId = "" } = {}) {
  const occRows = await db
    .select()
    .from(occupancies)
    .orderBy(desc(occupancies.moveInDate), desc(occupancies.createdAt));
  const tenantRows = await db.select().from(tenants);
  const roomRows = await db.select().from(rooms);
  const propRows = await db.select().from(properties);

  const tMap = new Map(tenantRows.map((t) => [t.id, t]));
  const rMap = new Map(roomRows.map((r) => [r.id, r]));
  const pMap = new Map(propRows.map((p) => [p.id, p]));

  return occRows
    .filter((o) => (status ? o.status === status : true))
    .filter((o) => (propertyId ? o.propertyId === propertyId : true))
    .map((o) => {
      const tenant = tMap.get(o.tenantId);
      const room = rMap.get(o.roomId);
      const prop = pMap.get(o.propertyId);
      return formatOccupancy(o, {
        tenantName: tenant?.fullName || "",
        tenantPhone: tenant?.phone || "",
        roomNumber: room?.roomNumber || "",
        propertyName: prop?.name || "",
      });
    });
}

async function moveOutOccupancy(
  db,
  occupancyId,
  { moveOutDate, allowWithBalance = false, notes = "" },
  actor,
  ipAddress
) {
  const [occ] = await db
    .select()
    .from(occupancies)
    .where(eq(occupancies.id, occupancyId));
  if (!occ) throw new NotFoundError("Occupancy not found.");
  if (occ.status !== "ACTIVE") {
    throw new ConflictError("Only active occupancies can be moved out.");
  }

  const endDate = assertValidDateString(
    moveOutDate || todayString(),
    "Move-out date"
  );
  if (endDate < occ.moveInDate) {
    throw new ValidationError("Move-out date cannot be before move-in date.");
  }

  const unpaidBills = await db
    .select()
    .from(bills)
    .where(and(eq(bills.occupancyId, occupancyId)));
  const openBalanceMinor = unpaidBills
    .filter((b) => !["VOID", "CANCELLED", "DRAFT"].includes(b.status))
    .reduce((s, b) => s + b.balanceMinor, 0);

  if (openBalanceMinor > 0 && !allowWithBalance) {
    throw new ConflictError(
      `Tenant has an outstanding balance of ${fromMinorUnits(
        openBalanceMinor
      )} on this occupancy. Resolve payments or confirm move-out with balance.`
    );
  }

  return db.transaction(async (tx) => {
    const [updatedOcc] = await tx
      .update(occupancies)
      .set({
        status: "ENDED",
        moveOutDate: endDate,
        agreementNotes: notes
          ? `${occ.agreementNotes ? occ.agreementNotes + "\n" : ""}Move-out: ${notes}`
          : occ.agreementNotes,
        updatedAt: new Date(),
      })
      .where(eq(occupancies.id, occupancyId))
      .returning();

    await tx
      .update(rooms)
      .set({ status: "AVAILABLE", updatedAt: new Date() })
      .where(eq(rooms.id, occ.roomId));

    // Check if tenant has any other active occupancies
    const otherActive = await tx
      .select()
      .from(occupancies)
      .where(
        and(eq(occupancies.tenantId, occ.tenantId), eq(occupancies.status, "ACTIVE"))
      );
    if (otherActive.length === 0) {
      await tx
        .update(tenants)
        .set({ status: "VACATED", updatedAt: new Date() })
        .where(eq(tenants.id, occ.tenantId));
    }

    await recordAudit(tx, {
      actor,
      action: "MOVE_OUT",
      entity: "occupancy",
      entityId: occupancyId,
      summary: `Moved out occupancy on ${endDate}${
        openBalanceMinor > 0 ? ` (outstanding: ${fromMinorUnits(openBalanceMinor)})` : ""
      }`,
      beforeState: occ,
      afterState: updatedOcc,
      ipAddress,
    });

    return formatOccupancy(updatedOcc);
  });
}

async function transferOccupancy(
  db,
  occupancyId,
  { targetRoomId, transferDate, agreedRent, notes = "" },
  actor,
  ipAddress
) {
  const [oldOcc] = await db
    .select()
    .from(occupancies)
    .where(eq(occupancies.id, occupancyId));
  if (!oldOcc) throw new NotFoundError("Occupancy not found.");
  if (oldOcc.status !== "ACTIVE") {
    throw new ConflictError("Only active occupancies can be transferred.");
  }
  if (oldOcc.roomId === targetRoomId) {
    throw new ValidationError("Target room must be different from current room.");
  }

  const effDate = assertValidDateString(
    transferDate || todayString(),
    "Transfer date"
  );
  if (effDate < oldOcc.moveInDate) {
    throw new ValidationError("Transfer date cannot be before move-in date.");
  }

  return db.transaction(async (tx) => {
    const [endedOld] = await tx
      .update(occupancies)
      .set({
        status: "TRANSFERRED",
        moveOutDate: effDate,
        agreementNotes: notes
          ? `${oldOcc.agreementNotes ? oldOcc.agreementNotes + "\n" : ""}Transferred: ${notes}`
          : oldOcc.agreementNotes,
        updatedAt: new Date(),
      })
      .where(eq(occupancies.id, occupancyId))
      .returning();

    await tx
      .update(rooms)
      .set({ status: "AVAILABLE", updatedAt: new Date() })
      .where(eq(rooms.id, oldOcc.roomId));

    const newOcc = await createOccupancyTx(
      tx,
      {
        tenantId: oldOcc.tenantId,
        roomId: targetRoomId,
        moveInDate: effDate,
        agreedRent,
        securityDeposit: fromMinorUnits(oldOcc.securityDepositMinor),
        agreementNotes: notes || `Transferred from previous occupancy`,
        transferredFromOccupancyId: oldOcc.id,
      },
      actor,
      ipAddress
    );

    await recordAudit(tx, {
      actor,
      action: "TRANSFER_ROOM",
      entity: "occupancy",
      entityId: newOcc.id,
      summary: `Transferred tenant from occupancy ${oldOcc.id} to room ${targetRoomId} on ${effDate}`,
      beforeState: endedOld,
      afterState: newOcc,
      ipAddress,
    });

    return { previousOccupancy: formatOccupancy(endedOld), newOccupancy: newOcc };
  });
}

module.exports = {
  validatePhone,
  formatTenant,
  formatOccupancy,
  listTenants,
  getTenantDetail,
  createTenant,
  updateTenant,
  createOccupancy,
  listOccupancies,
  moveOutOccupancy,
  transferOccupancy,
};
