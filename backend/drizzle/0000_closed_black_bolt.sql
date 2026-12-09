CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'ADMIN' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"csrf_token" text NOT NULL,
	"user_agent" text DEFAULT '',
	"ip_address" text DEFAULT '',
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" text,
	"name" text NOT NULL,
	"code" text DEFAULT '',
	"address" text DEFAULT '',
	"city" text DEFAULT '',
	"description" text DEFAULT '',
	"default_electricity_rate_minor" bigint DEFAULT 800 NOT NULL,
	"billing_cycle_day" integer DEFAULT 1 NOT NULL,
	"due_days_after_issue" integer DEFAULT 7 NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" text,
	"property_id" uuid NOT NULL,
	"room_number" text NOT NULL,
	"floor" text DEFAULT '',
	"room_type" text DEFAULT 'Standard',
	"monthly_rent_minor" bigint NOT NULL,
	"electricity_rate_minor" bigint NOT NULL,
	"last_meter_reading" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"status" text DEFAULT 'AVAILABLE' NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_rent_non_negative" CHECK ("rooms"."monthly_rent_minor" >= 0),
	CONSTRAINT "rooms_rate_non_negative" CHECK ("rooms"."electricity_rate_minor" >= 0),
	CONSTRAINT "rooms_meter_non_negative" CHECK ("rooms"."last_meter_reading" >= 0)
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" text,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text DEFAULT '',
	"permanent_address" text DEFAULT '',
	"emergency_contact_name" text DEFAULT '',
	"emergency_contact_phone" text DEFAULT '',
	"id_document_ref" text DEFAULT '',
	"whatsapp_opt_in" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "occupancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"move_in_date" date NOT NULL,
	"move_out_date" date,
	"agreed_rent_minor" bigint NOT NULL,
	"security_deposit_minor" bigint DEFAULT 0 NOT NULL,
	"agreement_notes" text DEFAULT '',
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"transferred_from_occupancy_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "occupancies_rent_non_negative" CHECK ("occupancies"."agreed_rent_minor" >= 0),
	CONSTRAINT "occupancies_dates_valid" CHECK ("occupancies"."move_out_date" IS NULL OR "occupancies"."move_out_date" >= "occupancies"."move_in_date")
);
--> statement-breakpoint
CREATE TABLE "rent_histories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"occupancy_id" uuid,
	"previous_rent_minor" bigint NOT NULL,
	"new_rent_minor" bigint NOT NULL,
	"effective_date" date NOT NULL,
	"policy" text DEFAULT 'NEXT_FULL_CYCLE' NOT NULL,
	"reason" text DEFAULT '',
	"changed_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rent_histories_new_non_negative" CHECK ("rent_histories"."new_rent_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "meter_readings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"occupancy_id" uuid,
	"billing_period" text NOT NULL,
	"previous_reading" numeric(12, 2) NOT NULL,
	"current_reading" numeric(12, 2) NOT NULL,
	"units_consumed" numeric(12, 2) NOT NULL,
	"rate_minor" bigint NOT NULL,
	"charge_minor" bigint NOT NULL,
	"reading_date" date NOT NULL,
	"status" text DEFAULT 'RECORDED' NOT NULL,
	"notes" text DEFAULT '',
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meter_readings_current_gte_prev" CHECK ("meter_readings"."current_reading" >= "meter_readings"."previous_reading"),
	CONSTRAINT "meter_readings_rate_non_negative" CHECK ("meter_readings"."rate_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"room_id" uuid,
	"occupancy_id" uuid,
	"tenant_id" uuid,
	"kind" text DEFAULT 'CHARGE' NOT NULL,
	"category" text DEFAULT 'OTHER' NOT NULL,
	"description" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"frequency" text DEFAULT 'ONE_TIME' NOT NULL,
	"billing_period" text,
	"charge_date" date NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"included_in_bill_id" uuid,
	"notes" text DEFAULT '',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" text,
	"bill_number" text NOT NULL,
	"property_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"occupancy_id" uuid NOT NULL,
	"meter_reading_id" uuid,
	"billing_period" text NOT NULL,
	"rent_minor" bigint NOT NULL,
	"previous_reading" numeric(12, 2) NOT NULL,
	"current_reading" numeric(12, 2) NOT NULL,
	"units_consumed" numeric(12, 2) NOT NULL,
	"electricity_rate_minor" bigint NOT NULL,
	"electricity_amount_minor" bigint NOT NULL,
	"extra_charges_minor" bigint DEFAULT 0 NOT NULL,
	"adjustments_minor" bigint DEFAULT 0 NOT NULL,
	"discount_minor" bigint DEFAULT 0 NOT NULL,
	"total_minor" bigint NOT NULL,
	"amount_paid_minor" bigint DEFAULT 0 NOT NULL,
	"balance_minor" bigint NOT NULL,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"rent_policy_applied" text DEFAULT 'STANDARD',
	"notes" text DEFAULT '',
	"reviewed_at" timestamp with time zone,
	"reviewed_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"issued_at" timestamp with time zone,
	"issued_by_user_id" uuid,
	"voided_at" timestamp with time zone,
	"void_reason" text DEFAULT '',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bills_total_non_negative" CHECK ("bills"."total_minor" >= 0),
	CONSTRAINT "bills_paid_non_negative" CHECK ("bills"."amount_paid_minor" >= 0),
	CONSTRAINT "bills_balance_non_negative" CHECK ("bills"."balance_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bill_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bill_id" uuid NOT NULL,
	"source_charge_id" uuid,
	"billing_period" text NOT NULL,
	"item_type" text NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(12, 2) DEFAULT '1.00' NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"amount_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" text,
	"receipt_number" text NOT NULL,
	"bill_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"occupancy_id" uuid,
	"amount_minor" bigint NOT NULL,
	"payment_date" timestamp with time zone NOT NULL,
	"method" text DEFAULT 'CASH' NOT NULL,
	"reference" text DEFAULT '',
	"idempotency_key" text,
	"status" text DEFAULT 'COMPLETED' NOT NULL,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text DEFAULT '',
	"notes" text DEFAULT '',
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_positive" CHECK ("payments"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_amount_positive" CHECK ("payment_allocations"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" text,
	"property_id" uuid,
	"category" text DEFAULT 'Maintenance' NOT NULL,
	"description" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"expense_date" date NOT NULL,
	"payment_method" text DEFAULT 'CASH' NOT NULL,
	"receipt_reference" text DEFAULT '',
	"attachment_name" text DEFAULT '',
	"notes" text DEFAULT '',
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_amount_positive" CHECK ("expenses"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bill_id" uuid,
	"tenant_id" uuid NOT NULL,
	"channel" text DEFAULT 'WHATSAPP' NOT NULL,
	"type" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"template_name" text DEFAULT '',
	"message_body" text NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"provider" text DEFAULT 'meta_cloud' NOT NULL,
	"provider_message_id" text DEFAULT '',
	"idempotency_key" text,
	"error_message" text DEFAULT '',
	"retry_count" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"status" text NOT NULL,
	"provider_payload" jsonb DEFAULT '{}'::jsonb,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_email" text DEFAULT 'system',
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text NOT NULL,
	"summary" text DEFAULT '',
	"before_state" jsonb,
	"after_state" jsonb,
	"ip_address" text DEFAULT '',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"default_electricity_rate_minor" bigint DEFAULT 800 NOT NULL,
	"landlord_name" text DEFAULT '',
	"landlord_phone" text DEFAULT '',
	"landlord_address" text DEFAULT '',
	"bill_notes" text DEFAULT '',
	"rent_change_policy" text DEFAULT 'NEXT_FULL_CYCLE' NOT NULL,
	"default_due_days" integer DEFAULT 7 NOT NULL,
	"auto_generate_drafts" boolean DEFAULT false NOT NULL,
	"billing_day_of_month" integer DEFAULT 1 NOT NULL,
	"whatsapp_enabled" boolean DEFAULT false NOT NULL,
	"whatsapp_template_name" text DEFAULT 'rentflow_monthly_bill',
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduled_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_key" text NOT NULL,
	"job_type" text NOT NULL,
	"cron_schedule" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_status" text DEFAULT 'IDLE',
	"last_summary" jsonb DEFAULT '{}'::jsonb,
	"next_run_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scheduled_jobs_job_key_unique" UNIQUE("job_key")
);
--> statement-breakpoint
CREATE TABLE "backup_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"filename" text NOT NULL,
	"format" text DEFAULT 'json-v2' NOT NULL,
	"size_bytes" integer NOT NULL,
	"checksum_sha256" text NOT NULL,
	"record_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"verified" boolean DEFAULT true NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupancies" ADD CONSTRAINT "occupancies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupancies" ADD CONSTRAINT "occupancies_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupancies" ADD CONSTRAINT "occupancies_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_histories" ADD CONSTRAINT "rent_histories_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_histories" ADD CONSTRAINT "rent_histories_occupancy_id_occupancies_id_fk" FOREIGN KEY ("occupancy_id") REFERENCES "public"."occupancies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_histories" ADD CONSTRAINT "rent_histories_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meter_readings" ADD CONSTRAINT "meter_readings_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meter_readings" ADD CONSTRAINT "meter_readings_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meter_readings" ADD CONSTRAINT "meter_readings_occupancy_id_occupancies_id_fk" FOREIGN KEY ("occupancy_id") REFERENCES "public"."occupancies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meter_readings" ADD CONSTRAINT "meter_readings_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charges" ADD CONSTRAINT "charges_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charges" ADD CONSTRAINT "charges_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charges" ADD CONSTRAINT "charges_occupancy_id_occupancies_id_fk" FOREIGN KEY ("occupancy_id") REFERENCES "public"."occupancies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charges" ADD CONSTRAINT "charges_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_occupancy_id_occupancies_id_fk" FOREIGN KEY ("occupancy_id") REFERENCES "public"."occupancies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_meter_reading_id_meter_readings_id_fk" FOREIGN KEY ("meter_reading_id") REFERENCES "public"."meter_readings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_issued_by_user_id_users_id_fk" FOREIGN KEY ("issued_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_source_charge_id_charges_id_fk" FOREIGN KEY ("source_charge_id") REFERENCES "public"."charges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_occupancy_id_occupancies_id_fk" FOREIGN KEY ("occupancy_id") REFERENCES "public"."occupancies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_events" ADD CONSTRAINT "message_events_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup_records" ADD CONSTRAINT "backup_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_unique" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "properties_status_idx" ON "properties" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "properties_legacy_id_unique" ON "properties" USING btree ("legacy_id") WHERE "properties"."legacy_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_property_number_unique" ON "rooms" USING btree ("property_id",lower("room_number"));--> statement-breakpoint
CREATE INDEX "rooms_property_status_idx" ON "rooms" USING btree ("property_id","status");--> statement-breakpoint
CREATE INDEX "tenants_status_idx" ON "tenants" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tenants_phone_idx" ON "tenants" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "occupancies_one_active_per_room" ON "occupancies" USING btree ("room_id") WHERE "occupancies"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "occupancies_tenant_idx" ON "occupancies" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "occupancies_property_idx" ON "occupancies" USING btree ("property_id","status");--> statement-breakpoint
CREATE INDEX "rent_histories_room_effective_idx" ON "rent_histories" USING btree ("room_id","effective_date");--> statement-breakpoint
CREATE UNIQUE INDEX "meter_readings_room_period_active_unique" ON "meter_readings" USING btree ("room_id","billing_period") WHERE "meter_readings"."status" <> 'VOID';--> statement-breakpoint
CREATE INDEX "meter_readings_period_idx" ON "meter_readings" USING btree ("billing_period");--> statement-breakpoint
CREATE INDEX "charges_scope_idx" ON "charges" USING btree ("property_id","room_id","occupancy_id");--> statement-breakpoint
CREATE INDEX "charges_period_idx" ON "charges" USING btree ("billing_period","frequency","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_number_unique" ON "bills" USING btree ("bill_number");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_occupancy_period_active_unique" ON "bills" USING btree ("occupancy_id","billing_period") WHERE "bills"."status" NOT IN ('VOID', 'CANCELLED');--> statement-breakpoint
CREATE INDEX "bills_period_status_idx" ON "bills" USING btree ("billing_period","status");--> statement-breakpoint
CREATE INDEX "bills_tenant_idx" ON "bills" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "bills_property_idx" ON "bills" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "bill_items_bill_idx" ON "bill_items" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bill_items_charge_bill_unique" ON "bill_items" USING btree ("bill_id","source_charge_id") WHERE "bill_items"."source_charge_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_receipt_unique" ON "payments" USING btree ("receipt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_idempotency_unique" ON "payments" USING btree ("idempotency_key") WHERE "payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payments_bill_idx" ON "payments" USING btree ("bill_id","status");--> statement-breakpoint
CREATE INDEX "payments_date_idx" ON "payments" USING btree ("payment_date");--> statement-breakpoint
CREATE INDEX "payment_allocations_bill_idx" ON "payment_allocations" USING btree ("bill_id","status");--> statement-breakpoint
CREATE INDEX "payment_allocations_payment_idx" ON "payment_allocations" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "expenses_date_idx" ON "expenses" USING btree ("expense_date");--> statement-breakpoint
CREATE INDEX "expenses_property_idx" ON "expenses" USING btree ("property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_idempotency_unique" ON "notifications" USING btree ("idempotency_key") WHERE "notifications"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notifications_bill_idx" ON "notifications" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "notifications_tenant_idx" ON "notifications" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "notifications_status_idx" ON "notifications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "message_events_notification_idx" ON "message_events" USING btree ("notification_id");--> statement-breakpoint
CREATE INDEX "audit_events_created_idx" ON "audit_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_events_entity_idx" ON "audit_events" USING btree ("entity","entity_id");