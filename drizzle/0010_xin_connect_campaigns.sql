-- XIN CONNECT: Campaign Manager, Reusable Banner Library, Preferences & Outreach Tracking
-- Safe, non-destructive, idempotent migration. All tables locked down with RLS.

CREATE TABLE IF NOT EXISTS xin_connect_banners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  image_url TEXT NOT NULL,
  public_version INTEGER NOT NULL DEFAULT 1,
  is_default BOOLEAN NOT NULL DEFAULT false,
  width INTEGER,
  height INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xin_connect_campaigns (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'custom',
  is_default_template BOOLEAN NOT NULL DEFAULT false,
  is_promotional BOOLEAN NOT NULL DEFAULT true,
  message_template TEXT NOT NULL,
  default_message_template TEXT,
  destination_url TEXT NOT NULL DEFAULT 'https://www.xinvora.com.np',
  coupon_code TEXT NOT NULL DEFAULT '',
  offer_details TEXT NOT NULL DEFAULT '',
  preview_title TEXT NOT NULL DEFAULT 'XINVORA',
  preview_description TEXT NOT NULL DEFAULT '',
  banner_id TEXT REFERENCES xin_connect_banners(id) ON DELETE SET NULL,
  use_no_banner BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xin_connect_preferences (
  id TEXT PRIMARY KEY DEFAULT 'default',
  last_campaign_id TEXT REFERENCES xin_connect_campaigns(id) ON DELETE SET NULL,
  default_banner_id TEXT REFERENCES xin_connect_banners(id) ON DELETE SET NULL,
  auto_advance BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xin_connect_outreach (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES xin_connect_campaigns(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Not Contacted',
  custom_message TEXT,
  notes TEXT,
  contacted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_xin_connect_outreach_campaign ON xin_connect_outreach (campaign_id);
CREATE INDEX IF NOT EXISTS idx_xin_connect_outreach_customer ON xin_connect_outreach (customer_id);

CREATE TABLE IF NOT EXISTS xin_connect_consent (
  customer_id TEXT PRIMARY KEY,
  opted_out BOOLEAN NOT NULL DEFAULT false,
  reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE xin_connect_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE xin_connect_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE xin_connect_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE xin_connect_outreach ENABLE ROW LEVEL SECURITY;
ALTER TABLE xin_connect_consent ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE xin_connect_banners FROM anon, authenticated;
REVOKE ALL ON TABLE xin_connect_campaigns FROM anon, authenticated;
REVOKE ALL ON TABLE xin_connect_preferences FROM anon, authenticated;
REVOKE ALL ON TABLE xin_connect_outreach FROM anon, authenticated;
REVOKE ALL ON TABLE xin_connect_consent FROM anon, authenticated;
