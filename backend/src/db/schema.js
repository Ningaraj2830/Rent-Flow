const {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  date,
  numeric,
  jsonb,
  uniqueIndex,
  index,
  check,
} = require("drizzle-orm/pg-core");
const { sql } = require("drizzle-orm");

const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("ADMIN"), // ADMIN | MANAGER
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`)]
);

const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    csrfToken: text("csrf_token").notNull(),
    userAgent: text("user_agent").default(""),
    ipAddress: text("ip_address").default(""),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
    index("sessions_user_id_idx").on(t.userId),
  ]
);

const properties = pgTable(
  "properties",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyId: text("legacy_id"),
    name: text("name").notNull(),
    code: text("code").default(""),
    address: text("address").default(""),
    city: text("city").default(""),
    description: text("description").default(""),
    defaultElectricityRateMinor: bigint("default_electricity_rate_minor", {
      mode: "number",
    })
      .notNull()
      .default(800),
    billingCycleDay: integer("billing_cycle_day").notNull().default(1),
    dueDaysAfterIssue: integer("due_days_after_issue").notNull().default(7),
    status: text("status").notNull().default("ACTIVE"), // ACTIVE | ARCHIVED
    notes: text("notes").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("properties_status_idx").on(t.status),
    uniqueIndex("properties_legacy_id_unique")
      .on(t.legacyId)
      .where(sql`${t.legacyId} IS NOT NULL`),
  ]
);

const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyId: text("legacy_id"),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    roomNumber: text("room_number").notNull(),
    floor: text("floor").default(""),
    roomType: text("room_type").default("Standard"),
    monthlyRentMinor: bigint("monthly_rent_minor", { mode: "number" }).notNull(),
    electricityRateMinor: bigint("electricity_rate_minor", { mode: "number" }).notNull(),
    lastMeterReading: numeric("last_meter_reading", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    status: text("status").notNull().default("AVAILABLE"), // AVAILABLE | OCCUPIED | UNAVAILABLE | ARCHIVED
    notes: text("notes").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("rooms_property_number_unique").on(
      t.propertyId,
      sql`lower(${t.roomNumber})`
    ),
    index("rooms_property_status_idx").on(t.propertyId, t.status),
    check("rooms_rent_non_negative", sql`${t.monthlyRentMinor} >= 0`),
    check("rooms_rate_non_negative", sql`${t.electricityRateMinor} >= 0`),
    check("rooms_meter_non_negative", sql`${t.lastMeterReading} >= 0`),
  ]
);

const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyId: text("legacy_id"),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    email: text("email").default(""),
    permanentAddress: text("permanent_address").default(""),
    emergencyContactName: text("emergency_contact_name").default(""),
    emergencyContactPhone: text("emergency_contact_phone").default(""),
    idDocumentRef: text("id_document_ref").default(""),
    whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(true),
    status: text("status").notNull().default("ACTIVE"), // ACTIVE | INACTIVE | VACATED | ARCHIVED
    notes: text("notes").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("tenants_status_idx").on(t.status),
    index("tenants_phone_idx").on(t.phone),
  ]
);

const occupancies = pgTable(
  "occupancies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    moveInDate: date("move_in_date").notNull(),
    moveOutDate: date("move_out_date"),
    agreedRentMinor: bigint("agreed_rent_minor", { mode: "number" }).notNull(),
    securityDepositMinor: bigint("security_deposit_minor", { mode: "number" })
      .notNull()
      .default(0),
    agreementNotes: text("agreement_notes").default(""),
    status: text("status").notNull().default("ACTIVE"), // ACTIVE | ENDED | TRANSFERRED
    transferredFromOccupancyId: uuid("transferred_from_occupancy_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("occupancies_one_active_per_room")
      .on(t.roomId)
      .where(sql`${t.status} = 'ACTIVE'`),
    index("occupancies_tenant_idx").on(t.tenantId, t.status),
    index("occupancies_property_idx").on(t.propertyId, t.status),
    check("occupancies_rent_non_negative", sql`${t.agreedRentMinor} >= 0`),
    check(
      "occupancies_dates_valid",
      sql`${t.moveOutDate} IS NULL OR ${t.moveOutDate} >= ${t.moveInDate}`
    ),
  ]
);

const rentHistories = pgTable(
  "rent_histories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    occupancyId: uuid("occupancy_id").references(() => occupancies.id, {
      onDelete: "set null",
    }),
    previousRentMinor: bigint("previous_rent_minor", { mode: "number" }).notNull(),
    newRentMinor: bigint("new_rent_minor", { mode: "number" }).notNull(),
    effectiveDate: date("effective_date").notNull(),
    policy: text("policy").notNull().default("NEXT_FULL_CYCLE"), // NEXT_FULL_CYCLE | PRORATE_BY_DAYS | IMMEDIATE_CURRENT_PERIOD
    reason: text("reason").default(""),
    changedByUserId: uuid("changed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("rent_histories_room_effective_idx").on(t.roomId, t.effectiveDate),
    check("rent_histories_new_non_negative", sql`${t.newRentMinor} >= 0`),
  ]
);

const meterReadings = pgTable(
  "meter_readings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    occupancyId: uuid("occupancy_id").references(() => occupancies.id, {
      onDelete: "set null",
    }),
    billingPeriod: text("billing_period").notNull(), // YYYY-MM
    previousReading: numeric("previous_reading", { precision: 12, scale: 2 }).notNull(),
    currentReading: numeric("current_reading", { precision: 12, scale: 2 }).notNull(),
    unitsConsumed: numeric("units_consumed", { precision: 12, scale: 2 }).notNull(),
    rateMinor: bigint("rate_minor", { mode: "number" }).notNull(),
    chargeMinor: bigint("charge_minor", { mode: "number" }).notNull(),
    readingDate: date("reading_date").notNull(),
    status: text("status").notNull().default("RECORDED"), // RECORDED | LOCKED_IN_BILL | VOID
    notes: text("notes").default(""),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("meter_readings_room_period_active_unique")
      .on(t.roomId, t.billingPeriod)
      .where(sql`${t.status} <> 'VOID'`),
    index("meter_readings_period_idx").on(t.billingPeriod),
    check(
      "meter_readings_current_gte_prev",
      sql`${t.currentReading} >= ${t.previousReading}`
    ),
    check("meter_readings_rate_non_negative", sql`${t.rateMinor} >= 0`),
  ]
);

const charges = pgTable(
  "charges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "restrict" }),
    occupancyId: uuid("occupancy_id").references(() => occupancies.id, {
      onDelete: "restrict",
    }),
    tenantId: uuid("tenant_id").references(() => tenants.id, {
      onDelete: "restrict",
    }),
    kind: text("kind").notNull().default("CHARGE"), // CHARGE | DISCOUNT | ADJUSTMENT
    category: text("category").notNull().default("OTHER"), // WATER | MAINTENANCE | CLEANING | PARKING | REPAIRS | LATE_FEE | OTHER
    description: text("description").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    frequency: text("frequency").notNull().default("ONE_TIME"), // ONE_TIME | RECURRING
    billingPeriod: text("billing_period"), // YYYY-MM for ONE_TIME; optional start period for RECURRING
    chargeDate: date("charge_date").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    includedInBillId: uuid("included_in_bill_id"),
    notes: text("notes").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("charges_scope_idx").on(t.propertyId, t.roomId, t.occupancyId),
    index("charges_period_idx").on(t.billingPeriod, t.frequency, t.isActive),
  ]
);

const bills = pgTable(
  "bills",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyId: text("legacy_id"),
    billNumber: text("bill_number").notNull(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    occupancyId: uuid("occupancy_id")
      .notNull()
      .references(() => occupancies.id, { onDelete: "restrict" }),
    meterReadingId: uuid("meter_reading_id").references(() => meterReadings.id, {
      onDelete: "set null",
    }),
    billingPeriod: text("billing_period").notNull(), // YYYY-MM
    rentMinor: bigint("rent_minor", { mode: "number" }).notNull(),
    previousReading: numeric("previous_reading", { precision: 12, scale: 2 }).notNull(),
    currentReading: numeric("current_reading", { precision: 12, scale: 2 }).notNull(),
    unitsConsumed: numeric("units_consumed", { precision: 12, scale: 2 }).notNull(),
    electricityRateMinor: bigint("electricity_rate_minor", { mode: "number" }).notNull(),
    electricityAmountMinor: bigint("electricity_amount_minor", {
      mode: "number",
    }).notNull(),
    extraChargesMinor: bigint("extra_charges_minor", { mode: "number" })
      .notNull()
      .default(0),
    adjustmentsMinor: bigint("adjustments_minor", { mode: "number" })
      .notNull()
      .default(0),
    discountMinor: bigint("discount_minor", { mode: "number" })
      .notNull()
      .default(0),
    totalMinor: bigint("total_minor", { mode: "number" }).notNull(),
    amountPaidMinor: bigint("amount_paid_minor", { mode: "number" })
      .notNull()
      .default(0),
    balanceMinor: bigint("balance_minor", { mode: "number" }).notNull(),
    dueDate: date("due_date").notNull(),
    status: text("status").notNull().default("DRAFT"),
    // DRAFT | REVIEWED | APPROVED | ISSUED | PARTIALLY_PAID | PAID | OVERDUE | VOID | CANCELLED | DISPUTED
    rentPolicyApplied: text("rent_policy_applied").default("STANDARD"),
    notes: text("notes").default(""),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    issuedByUserId: uuid("issued_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("bills_number_unique").on(t.billNumber),
    uniqueIndex("bills_occupancy_period_active_unique")
      .on(t.occupancyId, t.billingPeriod)
      .where(sql`${t.status} NOT IN ('VOID', 'CANCELLED')`),
    index("bills_period_status_idx").on(t.billingPeriod, t.status),
    index("bills_tenant_idx").on(t.tenantId),
    index("bills_property_idx").on(t.propertyId),
    check("bills_total_non_negative", sql`${t.totalMinor} >= 0`),
    check("bills_paid_non_negative", sql`${t.amountPaidMinor} >= 0`),
    check("bills_balance_non_negative", sql`${t.balanceMinor} >= 0`),
  ]
);

const billItems = pgTable(
  "bill_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    sourceChargeId: uuid("source_charge_id").references(() => charges.id, {
      onDelete: "set null",
    }),
    billingPeriod: text("billing_period").notNull(),
    itemType: text("item_type").notNull(), // RENT | ELECTRICITY | CHARGE | ADJUSTMENT | DISCOUNT
    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull().default("1.00"),
    unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("bill_items_bill_idx").on(t.billId),
    uniqueIndex("bill_items_charge_bill_unique")
      .on(t.billId, t.sourceChargeId)
      .where(sql`${t.sourceChargeId} IS NOT NULL`),
  ]
);

const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyId: text("legacy_id"),
    receiptNumber: text("receipt_number").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "restrict" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    occupancyId: uuid("occupancy_id").references(() => occupancies.id, {
      onDelete: "set null",
    }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    paymentDate: timestamp("payment_date", { withTimezone: true }).notNull(),
    method: text("method").notNull().default("CASH"), // CASH | UPI | BANK_TRANSFER | CHEQUE | CARD | OTHER
    reference: text("reference").default(""),
    idempotencyKey: text("idempotency_key"),
    status: text("status").notNull().default("COMPLETED"), // COMPLETED | REVERSED
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalReason: text("reversal_reason").default(""),
    notes: text("notes").default(""),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("payments_receipt_unique").on(t.receiptNumber),
    uniqueIndex("payments_idempotency_unique")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("payments_bill_idx").on(t.billId, t.status),
    index("payments_date_idx").on(t.paymentDate),
    check("payments_amount_positive", sql`${t.amountMinor} > 0`),
  ]
);

const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "restrict" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    status: text("status").notNull().default("ACTIVE"), // ACTIVE | REVERSED
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("payment_allocations_bill_idx").on(t.billId, t.status),
    index("payment_allocations_payment_idx").on(t.paymentId),
    check("payment_allocations_amount_positive", sql`${t.amountMinor} > 0`),
  ]
);

const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyId: text("legacy_id"),
    propertyId: uuid("property_id").references(() => properties.id, {
      onDelete: "set null",
    }),
    category: text("category").notNull().default("Maintenance"),
    description: text("description").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    expenseDate: date("expense_date").notNull(),
    paymentMethod: text("payment_method").notNull().default("CASH"),
    receiptReference: text("receipt_reference").default(""),
    attachmentName: text("attachment_name").default(""),
    notes: text("notes").default(""),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("expenses_date_idx").on(t.expenseDate),
    index("expenses_property_idx").on(t.propertyId),
    check("expenses_amount_positive", sql`${t.amountMinor} > 0`),
  ]
);

const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    billId: uuid("bill_id").references(() => bills.id, { onDelete: "set null" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    channel: text("channel").notNull().default("WHATSAPP"), // WHATSAPP | MANUAL | EMAIL | SMS
    type: text("type").notNull(), // BILL_ISSUED | PAYMENT_REMINDER | DUE_DATE_REMINDER | OVERDUE_REMINDER | PAYMENT_RECEIPT | CUSTOM
    recipientPhone: text("recipient_phone").notNull(),
    templateName: text("template_name").default(""),
    messageBody: text("message_body").notNull(),
    status: text("status").notNull().default("QUEUED"), // QUEUED | SENT | DELIVERED | READ | FAILED | SKIPPED
    provider: text("provider").notNull().default("meta_cloud"),
    providerMessageId: text("provider_message_id").default(""),
    idempotencyKey: text("idempotency_key"),
    errorMessage: text("error_message").default(""),
    retryCount: integer("retry_count").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("notifications_idempotency_unique")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("notifications_bill_idx").on(t.billId),
    index("notifications_tenant_idx").on(t.tenantId),
    index("notifications_status_idx").on(t.status, t.createdAt),
  ]
);

const messageEvents = pgTable(
  "message_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    status: text("status").notNull(),
    providerPayload: jsonb("provider_payload").default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("message_events_notification_idx").on(t.notificationId)]
);

const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorEmail: text("actor_email").default("system"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    summary: text("summary").default(""),
    beforeState: jsonb("before_state"),
    afterState: jsonb("after_state"),
    ipAddress: text("ip_address").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("audit_events_created_idx").on(t.createdAt),
    index("audit_events_entity_idx").on(t.entity, t.entityId),
  ]
);

const settings = pgTable("settings", {
  id: text("id").primaryKey().default("default"),
  currency: text("currency").notNull().default("INR"),
  defaultElectricityRateMinor: bigint("default_electricity_rate_minor", {
    mode: "number",
  })
    .notNull()
    .default(800),
  landlordName: text("landlord_name").default(""),
  landlordPhone: text("landlord_phone").default(""),
  landlordAddress: text("landlord_address").default(""),
  billNotes: text("bill_notes").default(""),
  rentChangePolicy: text("rent_change_policy").notNull().default("NEXT_FULL_CYCLE"), // NEXT_FULL_CYCLE | PRORATE_BY_DAYS | IMMEDIATE_CURRENT_PERIOD
  defaultDueDays: integer("default_due_days").notNull().default(7),
  autoGenerateDrafts: boolean("auto_generate_drafts").notNull().default(false),
  billingDayOfMonth: integer("billing_day_of_month").notNull().default(1),
  whatsappEnabled: boolean("whatsapp_enabled").notNull().default(false),
  whatsappTemplateName: text("whatsapp_template_name").default("rentflow_monthly_bill"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

const scheduledJobs = pgTable("scheduled_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  jobKey: text("job_key").notNull().unique(),
  jobType: text("job_type").notNull(),
  cronSchedule: text("cron_schedule").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastStatus: text("last_status").default("IDLE"),
  lastSummary: jsonb("last_summary").default({}),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

const backupRecords = pgTable("backup_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  filename: text("filename").notNull(),
  format: text("format").notNull().default("json-v2"),
  sizeBytes: integer("size_bytes").notNull(),
  checksumSha256: text("checksum_sha256").notNull(),
  recordCounts: jsonb("record_counts").notNull().default({}),
  verified: boolean("verified").notNull().default(true),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

module.exports = {
  users,
  sessions,
  properties,
  rooms,
  tenants,
  occupancies,
  rentHistories,
  meterReadings,
  charges,
  bills,
  billItems,
  payments,
  paymentAllocations,
  expenses,
  notifications,
  messageEvents,
  auditEvents,
  settings,
  scheduledJobs,
  backupRecords,
};
