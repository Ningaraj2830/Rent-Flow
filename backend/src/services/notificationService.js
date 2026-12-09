const crypto = require("crypto");
const { eq, desc, and } = require("drizzle-orm");
const {
  notifications,
  messageEvents,
  bills,
  tenants,
  rooms,
  properties,
  settings,
} = require("../db/schema");
const { config } = require("../config/env");
const { fromMinorUnits } = require("../utils/money");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
  AppError,
} = require("../utils/errors");
const { recordAudit } = require("./auditService");

function normalizeWhatsAppPhone(phone, defaultCountryCode = config.WHATSAPP_DEFAULT_COUNTRY_CODE) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) throw new ValidationError("Tenant phone number is missing.");
  if (digits.length === 10 && defaultCountryCode) {
    return `${defaultCountryCode}${digits}`;
  }
  return digits;
}

function formatMoneySimple(minorUnits) {
  return fromMinorUnits(minorUnits).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function renderBillNotificationMessage({ bill, tenant, room, property, type = "BILL_ISSUED" }) {
  const header =
    type === "OVERDUE_REMINDER"
      ? "RentFlow - Overdue Payment Reminder"
      : type === "DUE_DATE_REMINDER"
      ? "RentFlow - Due Date Reminder"
      : "RentFlow - Monthly Bill";

  return [
    header,
    "",
    `Tenant: ${tenant.fullName}`,
    `Property: ${property.name}`,
    `Room: ${room.roomNumber}`,
    `Billing Period: ${bill.billingPeriod}`,
    "",
    `Room Rent: ₹${formatMoneySimple(bill.rentMinor)}`,
    `Electricity: ${Number(bill.unitsConsumed)} × ₹${formatMoneySimple(
      bill.electricityRateMinor
    )} = ₹${formatMoneySimple(bill.electricityAmountMinor)}`,
    `Additional Charges: ₹${formatMoneySimple(bill.extraChargesMinor)}`,
    `Discounts: ₹${formatMoneySimple(bill.discountMinor)}`,
    "",
    `Total: ₹${formatMoneySimple(bill.totalMinor)}`,
    `Paid: ₹${formatMoneySimple(bill.amountPaidMinor)}`,
    `Balance Due: ₹${formatMoneySimple(bill.balanceMinor)}`,
    "",
    `Due Date: ${bill.dueDate}`,
    "",
    "Thank you.",
  ].join("\n");
}

/**
 * Provider abstraction for WhatsApp Business Cloud API (Meta Graph API).
 * Another provider (e.g., Twilio / Gupshup) can implement the same { sendText } interface.
 */
function createMetaCloudProvider(fetchImpl = globalThis.fetch) {
  return {
    name: "meta_cloud",
    isConfigured() {
      return Boolean(
        config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN
      );
    },
    async sendMessage({ to, messageBody, templateName = "" }) {
      if (!this.isConfigured()) {
        throw new AppError(
          "WhatsApp Business Cloud API is not configured. Set WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN on the server.",
          503,
          "PROVIDER_NOT_CONFIGURED"
        );
      }

      const url = `https://graph.facebook.com/${config.WHATSAPP_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`;
      const payload = templateName
        ? {
            messaging_product: "whatsapp",
            to,
            type: "template",
            template: {
              name: templateName,
              language: { code: "en" },
            },
          }
        : {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to,
            type: "text",
            text: { preview_url: false, body: messageBody },
          };

      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          data?.error?.message || `WhatsApp Cloud API returned HTTP ${res.status}`;
        throw new AppError(msg, 502, "PROVIDER_SEND_FAILED", data);
      }

      return {
        providerMessageId: data?.messages?.[0]?.id || "",
        raw: data,
      };
    },
  };
}

async function previewBillMessage(db, billId, type = "BILL_ISSUED") {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, bill.tenantId));
  const [room] = await db.select().from(rooms).where(eq(rooms.id, bill.roomId));
  const [property] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, bill.propertyId));

  const messageBody = renderBillNotificationMessage({
    bill,
    tenant,
    room,
    property,
    type,
  });

  return {
    billId: bill.id,
    billNumber: bill.billNumber,
    tenantId: tenant.id,
    tenantName: tenant.fullName,
    recipientPhone: tenant.phone,
    whatsappOptIn: tenant.whatsappOptIn,
    providerConfigured: config.whatsappConfigured,
    messageBody,
  };
}

async function sendBillNotification(
  db,
  billId,
  {
    type = "BILL_ISSUED",
    channel = "WHATSAPP",
    useTemplate = false,
    idempotencyKey,
  } = {},
  actor,
  ipAddress,
  provider = createMetaCloudProvider()
) {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw new NotFoundError("Bill not found.");
  if (!["APPROVED", "ISSUED", "PARTIALLY_PAID", "OVERDUE", "PAID"].includes(bill.status)) {
    throw new ConflictError(
      `Bill ${bill.billNumber} must be APPROVED or ISSUED before sending notifications (status: ${bill.status}).`
    );
  }

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, bill.tenantId));
  const [room] = await db.select().from(rooms).where(eq(rooms.id, bill.roomId));
  const [property] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, bill.propertyId));
  const [cfg] = await db.select().from(settings).where(eq(settings.id, "default"));

  if (channel === "WHATSAPP" && !tenant.whatsappOptIn) {
    throw new ConflictError(
      `Tenant ${tenant.fullName} has opted out of WhatsApp notifications.`
    );
  }

  const idemKey =
    idempotencyKey || `${bill.id}:${type}:${channel}:${bill.billingPeriod}`;
  const [existing] = await db
    .select()
    .from(notifications)
    .where(eq(notifications.idempotencyKey, idemKey));

  if (existing && ["SENT", "DELIVERED", "READ"].includes(existing.status)) {
    return { notification: existing, deduplicated: true };
  }

  const messageBody = renderBillNotificationMessage({
    bill,
    tenant,
    room,
    property,
    type,
  });

  const normalizedPhone = normalizeWhatsAppPhone(tenant.phone);

  if (channel === "WHATSAPP" && !provider.isConfigured()) {
    throw new AppError(
      "WhatsApp Business Cloud API credentials are not configured. Configure WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN on the server, or use Manual Record.",
      503,
      "PROVIDER_NOT_CONFIGURED"
    );
  }

  let notif = existing;
  if (!notif) {
    const [created] = await db
      .insert(notifications)
      .values({
        billId: bill.id,
        tenantId: tenant.id,
        channel,
        type,
        recipientPhone: normalizedPhone,
        templateName: useTemplate ? cfg?.whatsappTemplateName || "" : "",
        messageBody,
        status: "QUEUED",
        provider: channel === "WHATSAPP" ? provider.name : "manual",
        idempotencyKey: idemKey,
      })
      .returning();
    notif = created;
  }

  if (channel === "MANUAL") {
    const now = new Date();
    const [updated] = await db
      .update(notifications)
      .set({
        status: "SENT",
        sentAt: now,
        updatedAt: now,
      })
      .where(eq(notifications.id, notif.id))
      .returning();
    await db.insert(messageEvents).values({
      notificationId: notif.id,
      eventType: "MANUAL_RECORDED",
      status: "SENT",
      providerPayload: { note: "Manually dispatched by administrator" },
    });
    if (bill.status === "APPROVED") {
      await db
        .update(bills)
        .set({ status: "ISSUED", issuedAt: now, updatedAt: now })
        .where(eq(bills.id, bill.id));
    }
    await recordAudit(db, {
      actor,
      action: "NOTIFICATION_MANUAL",
      entity: "notification",
      entityId: notif.id,
      summary: `Logged manual ${type} notification for ${bill.billNumber}`,
      ipAddress,
    });
    return { notification: updated };
  }

  try {
    const result = await provider.sendMessage({
      to: normalizedPhone,
      messageBody,
      templateName: useTemplate ? cfg?.whatsappTemplateName || "" : "",
    });
    const now = new Date();
    const [updated] = await db
      .update(notifications)
      .set({
        status: "SENT",
        providerMessageId: result.providerMessageId,
        sentAt: now,
        errorMessage: "",
        updatedAt: now,
      })
      .where(eq(notifications.id, notif.id))
      .returning();

    await db.insert(messageEvents).values({
      notificationId: notif.id,
      eventType: "API_ACCEPTED",
      status: "SENT",
      providerPayload: result.raw || {},
    });

    if (bill.status === "APPROVED") {
      await db
        .update(bills)
        .set({ status: "ISSUED", issuedAt: now, updatedAt: now })
        .where(eq(bills.id, bill.id));
    }

    await recordAudit(db, {
      actor,
      action: "NOTIFICATION_SENT",
      entity: "notification",
      entityId: notif.id,
      summary: `Sent WhatsApp ${type} for ${bill.billNumber} (providerId: ${result.providerMessageId})`,
      ipAddress,
    });

    return { notification: updated };
  } catch (err) {
    const [failed] = await db
      .update(notifications)
      .set({
        status: "FAILED",
        errorMessage: err.message,
        retryCount: notif.retryCount + 1,
        updatedAt: new Date(),
      })
      .where(eq(notifications.id, notif.id))
      .returning();

    await db.insert(messageEvents).values({
      notificationId: notif.id,
      eventType: "API_ERROR",
      status: "FAILED",
      providerPayload: { error: err.message },
    });

    throw err;
  }
}

async function retryNotification(db, notificationId, actor, ipAddress, provider = createMetaCloudProvider()) {
  const [notif] = await db
    .select()
    .from(notifications)
    .where(eq(notifications.id, notificationId));
  if (!notif) throw new NotFoundError("Notification not found.");
  if (notif.status !== "FAILED") {
    throw new ConflictError("Only FAILED notifications can be retried.");
  }
  return sendBillNotification(
    db,
    notif.billId,
    {
      type: notif.type,
      channel: notif.channel,
      useTemplate: Boolean(notif.templateName),
      idempotencyKey: notif.idempotencyKey,
    },
    actor,
    ipAddress,
    provider
  );
}

function verifyWebhookSignature(rawBody, signatureHeader) {
  if (!config.WHATSAPP_APP_SECRET) return true;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", config.WHATSAPP_APP_SECRET)
      .update(rawBody)
      .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signatureHeader, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function processWhatsAppWebhook(db, payload) {
  const entries = payload?.entry || [];
  let processed = 0;

  for (const entry of entries) {
    for (const change of entry?.changes || []) {
      const statuses = change?.value?.statuses || [];
      for (const st of statuses) {
        const providerId = st.id;
        if (!providerId) continue;

        const [notif] = await db
          .select()
          .from(notifications)
          .where(eq(notifications.providerMessageId, providerId));
        if (!notif) continue;

        const mapped =
          st.status === "delivered"
            ? "DELIVERED"
            : st.status === "read"
            ? "READ"
            : st.status === "failed"
            ? "FAILED"
            : "SENT";

        await db
          .update(notifications)
          .set({
            status: mapped,
            deliveredAt:
              mapped === "DELIVERED" || mapped === "READ"
                ? notif.deliveredAt || new Date()
                : notif.deliveredAt,
            errorMessage:
              mapped === "FAILED"
                ? st.errors?.[0]?.title || "Delivery failed"
                : notif.errorMessage,
            updatedAt: new Date(),
          })
          .where(eq(notifications.id, notif.id));

        await db.insert(messageEvents).values({
          notificationId: notif.id,
          eventType: `WEBHOOK_${mapped}`,
          status: mapped,
          providerPayload: st,
        });
        processed++;
      }
    }
  }
  return { processed };
}

async function listNotifications(db, { tenantId = "", status = "", limit = 200 } = {}) {
  const rows = await db
    .select()
    .from(notifications)
    .orderBy(desc(notifications.createdAt))
    .limit(Math.min(500, Math.max(1, Number(limit) || 200)));

  const tenantRows = await db.select().from(tenants);
  const billRows = await db.select().from(bills);
  const tMap = new Map(tenantRows.map((t) => [t.id, t]));
  const bMap = new Map(billRows.map((b) => [b.id, b]));

  return rows
    .filter((n) => (tenantId ? n.tenantId === tenantId : true))
    .filter((n) => (status ? n.status === status : true))
    .map((n) => ({
      ...n,
      tenantName: tMap.get(n.tenantId)?.fullName || "",
      billNumber: n.billId ? bMap.get(n.billId)?.billNumber || "" : "",
      billingPeriod: n.billId ? bMap.get(n.billId)?.billingPeriod || "" : "",
    }));
}

module.exports = {
  normalizeWhatsAppPhone,
  renderBillNotificationMessage,
  createMetaCloudProvider,
  previewBillMessage,
  sendBillNotification,
  retryNotification,
  verifyWebhookSignature,
  processWhatsAppWebhook,
  listNotifications,
};
