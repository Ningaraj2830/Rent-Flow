const express = require("express");
const { getDb } = require("../db");
const { config } = require("../config/env");
const { asyncHandler } = require("../middleware/auth");
const { ForbiddenError } = require("../utils/errors");
const {
  verifyWebhookSignature,
  processWhatsAppWebhook,
} = require("../services/notificationService");

const router = express.Router();

// Meta WhatsApp Cloud API verification challenge
router.get("/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    config.WHATSAPP_VERIFY_TOKEN &&
    token === config.WHATSAPP_VERIFY_TOKEN
  ) {
    return res.status(200).send(String(challenge || ""));
  }
  return res.status(403).json({ error: "Webhook verification failed." });
});

// Meta WhatsApp Cloud API delivery status webhook
router.post(
  "/whatsapp",
  asyncHandler(async (req, res) => {
    const sig = req.headers["x-hub-signature-256"];
    if (!verifyWebhookSignature(req.rawBody || Buffer.from(""), sig)) {
      throw new ForbiddenError("Invalid webhook signature.");
    }
    const { db } = getDb();
    const result = await processWhatsAppWebhook(db, req.body || {});
    res.json({ success: true, ...result });
  })
);

module.exports = router;
