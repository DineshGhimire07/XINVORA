-- Stage 2: XINVORA Daraz Customer CRM, Orders, Payout Statements & Sync Checkpoints
-- Strictly non-destructive: CREATE TABLE IF NOT EXISTS only. Does NOT modify, drop, or reset any existing table.
-- Reuses existing `daraz_sync_logs` table for sync history.

CREATE TABLE IF NOT EXISTS "daraz_customers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "customer_key" varchar(64) NOT NULL UNIQUE,
  "full_name" varchar(255) NOT NULL,
  "first_name" varchar(120),
  "last_name" varchar(120),
  "phone_primary" varchar(32),
  "phone_normalized" varchar(32),
  "phone_masked" varchar(32),
  "secondary_phone" varchar(32),
  "address_line_1" text,
  "address_line_2" text,
  "address_line_3" text,
  "address_line_4" text,
  "address_line_5" text,
  "detailed_address" text,
  "city" varchar(120),
  "district" varchar(120),
  "province" varchar(120),
  "municipality" varchar(120),
  "ward" varchar(64),
  "locality" varchar(120),
  "postal_code" varchar(32),
  "country" varchar(64) DEFAULT 'Nepal',
  "delivery_addresses" jsonb DEFAULT '[]'::jsonb,
  "shipping_address_raw" jsonb,
  "matching_confidence" varchar(16) DEFAULT 'HIGH' NOT NULL,
  "has_shared_phone_warning" boolean DEFAULT false NOT NULL,
  "first_order_at" timestamp with time zone,
  "last_order_at" timestamp with time zone,
  "last_successful_order_at" timestamp with time zone,
  "total_orders" integer DEFAULT 0 NOT NULL,
  "successful_orders" integer DEFAULT 0 NOT NULL,
  "cancelled_orders" integer DEFAULT 0 NOT NULL,
  "returned_orders" integer DEFAULT 0 NOT NULL,
  "total_units_purchased" integer DEFAULT 0 NOT NULL,
  "gross_purchase_value" numeric(12, 2) DEFAULT '0' NOT NULL,
  "net_purchase_value" numeric(12, 2) DEFAULT '0' NOT NULL,
  "avg_order_value" numeric(12, 2) DEFAULT '0' NOT NULL,
  "preferred_category" varchar(64) DEFAULT 'Other' NOT NULL,
  "loyalty_tier" varchar(32) DEFAULT 'No Completed Purchase' NOT NULL,
  "rfm_score" integer DEFAULT 0 NOT NULL,
  "monetary_score" integer DEFAULT 0 NOT NULL,
  "frequency_score" integer DEFAULT 0 NOT NULL,
  "recency_score" integer DEFAULT 0 NOT NULL,
  "overall_rank" integer,
  "notes" text,
  "tags" jsonb DEFAULT '[]'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "daraz_cust_phone_idx" ON "daraz_customers" ("phone_normalized");
CREATE INDEX IF NOT EXISTS "daraz_cust_tier_idx" ON "daraz_customers" ("loyalty_tier");
CREATE INDEX IF NOT EXISTS "daraz_cust_rfm_idx" ON "daraz_customers" ("rfm_score" DESC);
CREATE INDEX IF NOT EXISTS "daraz_cust_city_idx" ON "daraz_customers" ("city");

CREATE TABLE IF NOT EXISTS "daraz_customer_identifiers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "customer_id" uuid NOT NULL REFERENCES "daraz_customers"("id") ON DELETE CASCADE,
  "identifier_type" varchar(32) NOT NULL, -- 'phone', 'name_address_hash'
  "identifier_value" varchar(255) NOT NULL,
  "source_order_id" varchar(64),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "daraz_cust_ident_unique" UNIQUE ("customer_id", "identifier_type", "identifier_value")
);

CREATE INDEX IF NOT EXISTS "daraz_cust_ident_lookup_idx" ON "daraz_customer_identifiers" ("identifier_type", "identifier_value");

CREATE TABLE IF NOT EXISTS "daraz_customer_conflicts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "phone_normalized" varchar(32) NOT NULL,
  "candidate_names" jsonb NOT NULL,
  "related_order_ids" jsonb NOT NULL,
  "status" varchar(24) DEFAULT 'OPEN' NOT NULL, -- 'OPEN', 'RESOLVED', 'IGNORED'
  "resolution_notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "daraz_conflict_phone_idx" ON "daraz_customer_conflicts" ("phone_normalized");
CREATE INDEX IF NOT EXISTS "daraz_conflict_status_idx" ON "daraz_customer_conflicts" ("status");

CREATE TABLE IF NOT EXISTS "daraz_orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "daraz_order_id" varchar(64) NOT NULL UNIQUE,
  "order_number" varchar(64) NOT NULL,
  "customer_id" uuid REFERENCES "daraz_customers"("id") ON DELETE SET NULL,
  "customer_key" varchar(64),
  "status" varchar(48) NOT NULL,
  "is_successful" boolean DEFAULT false NOT NULL,
  "is_cancelled" boolean DEFAULT false NOT NULL,
  "is_returned" boolean DEFAULT false NOT NULL,
  "payment_method" varchar(64),
  "items_count" integer DEFAULT 0 NOT NULL,
  "gross_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
  "voucher_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
  "shipping_fee" numeric(12, 2) DEFAULT '0' NOT NULL,
  "net_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
  "city" varchar(120),
  "district" varchar(120),
  "province" varchar(120),
  "raw_payload" jsonb,
  "daraz_created_at" timestamp with time zone,
  "daraz_updated_at" timestamp with time zone,
  "synced_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "daraz_orders_customer_idx" ON "daraz_orders" ("customer_id");
CREATE INDEX IF NOT EXISTS "daraz_orders_status_idx" ON "daraz_orders" ("status");
CREATE INDEX IF NOT EXISTS "daraz_orders_created_idx" ON "daraz_orders" ("daraz_created_at" DESC);
CREATE INDEX IF NOT EXISTS "daraz_orders_updated_idx" ON "daraz_orders" ("daraz_updated_at" DESC);

CREATE TABLE IF NOT EXISTS "daraz_order_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "daraz_order_item_id" varchar(64) NOT NULL UNIQUE,
  "order_id" uuid NOT NULL REFERENCES "daraz_orders"("id") ON DELETE CASCADE,
  "daraz_order_id" varchar(64) NOT NULL,
  "product_id" varchar(64),
  "sku" varchar(255),
  "title" varchar(500) NOT NULL,
  "broad_category" varchar(64) DEFAULT 'Other' NOT NULL,
  "status" varchar(48) NOT NULL,
  "item_price" numeric(12, 2) DEFAULT '0' NOT NULL,
  "paid_price" numeric(12, 2) DEFAULT '0' NOT NULL,
  "reason" text,
  "thumbnail_url" text,
  "raw_payload" jsonb,
  "synced_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "daraz_order_items_order_idx" ON "daraz_order_items" ("order_id");
CREATE INDEX IF NOT EXISTS "daraz_order_items_sku_idx" ON "daraz_order_items" ("sku");

CREATE TABLE IF NOT EXISTS "daraz_payout_statements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "statement_number" varchar(64) NOT NULL UNIQUE,
  "paid" boolean DEFAULT false NOT NULL,
  "currency" varchar(12) DEFAULT 'NPR' NOT NULL,
  "item_revenue" numeric(12, 2) DEFAULT '0' NOT NULL,
  "fees_total" numeric(12, 2) DEFAULT '0' NOT NULL,
  "refunds" numeric(12, 2) DEFAULT '0' NOT NULL,
  "fees_on_refunds_total" numeric(12, 2) DEFAULT '0' NOT NULL,
  "shipment_fee" numeric(12, 2) DEFAULT '0' NOT NULL,
  "shipment_fee_credit" numeric(12, 2) DEFAULT '0' NOT NULL,
  "other_revenue_total" numeric(12, 2) DEFAULT '0' NOT NULL,
  "payout" numeric(12, 2) DEFAULT '0' NOT NULL,
  "opening_balance" numeric(12, 2) DEFAULT '0' NOT NULL,
  "closing_balance" numeric(12, 2) DEFAULT '0' NOT NULL,
  "raw_payload" jsonb,
  "daraz_created_at" timestamp with time zone,
  "daraz_updated_at" timestamp with time zone,
  "synced_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "daraz_payout_paid_idx" ON "daraz_payout_statements" ("paid");
CREATE INDEX IF NOT EXISTS "daraz_payout_created_idx" ON "daraz_payout_statements" ("daraz_created_at" DESC);

CREATE TABLE IF NOT EXISTS "daraz_sync_checkpoints" (
  "id" varchar(64) PRIMARY KEY NOT NULL, -- e.g. 'orders_incremental', 'payouts_incremental'
  "last_successful_at" timestamp with time zone,
  "last_cursor_value" varchar(255),
  "last_status" varchar(24) DEFAULT 'IDLE' NOT NULL, -- 'IDLE', 'RUNNING', 'SUCCESS', 'FAILED'
  "last_error" text,
  "records_processed" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- Security: Enable Row Level Security with no public/anon policies AND revoke public grants.
ALTER TABLE "daraz_customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daraz_customer_identifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daraz_customer_conflicts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daraz_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daraz_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daraz_payout_statements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daraz_sync_checkpoints" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "daraz_customers" FROM anon, authenticated;
REVOKE ALL ON TABLE "daraz_customer_identifiers" FROM anon, authenticated;
REVOKE ALL ON TABLE "daraz_customer_conflicts" FROM anon, authenticated;
REVOKE ALL ON TABLE "daraz_orders" FROM anon, authenticated;
REVOKE ALL ON TABLE "daraz_order_items" FROM anon, authenticated;
REVOKE ALL ON TABLE "daraz_payout_statements" FROM anon, authenticated;
REVOKE ALL ON TABLE "daraz_sync_checkpoints" FROM anon, authenticated;
