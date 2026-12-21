-- Slice A: API key lifecycle policy, applications, billing, analytics.
-- Additive only: IF NOT EXISTS everywhere, no drops/renames/type changes.
-- Safe to run repeatedly; scripts/migrate.ts also tracks it by name.

-- ---------------------------------------------------------------------------
-- Applications: external products (e.g. Schemes) that consume this platform.
-- Keys can be assigned to an application for attribution and per-app billing.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS applications (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  homepage_url VARCHAR(500) NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  owner_user_id VARCHAR(191) NULL,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_application_owner FOREIGN KEY (owner_user_id) REFERENCES app_users(user_id) ON DELETE SET NULL,
  CONSTRAINT fk_application_creator FOREIGN KEY (created_by) REFERENCES app_users(user_id)
);

-- ---------------------------------------------------------------------------
-- API key policy columns.
--   is_active          activate/deactivate without revoking (revoke stays final)
--   requests_per_minute NULL = no per-minute limit
--   ip_allowlist       JSONB array of IPs / CIDRs; empty = any IP
--   allowed_models     JSONB array of model ids or prefixes ending in '*';
--                      empty = any model
--   allowed_providers  JSONB array of provider ids; empty = any provider
-- ---------------------------------------------------------------------------
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS application_id CHAR(36) NULL;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS is_active SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS requests_per_minute INTEGER NULL;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS ip_allowlist JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS allowed_models JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS allowed_providers JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ NULL;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_api_key_application') THEN
    ALTER TABLE api_keys
      ADD CONSTRAINT fk_api_key_application
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_api_keys_application ON api_keys (application_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_created_by ON api_keys (created_by);

-- ---------------------------------------------------------------------------
-- Usage analytics: latency capture + application attribution + indexes.
-- duration_ms is NULL for events recorded before this migration (or when the
-- caller did not go through authenticateApiKey), never fabricated as 0.
-- ---------------------------------------------------------------------------
ALTER TABLE usage_events ADD COLUMN IF NOT EXISTS duration_ms INTEGER NULL;
ALTER TABLE usage_events ADD COLUMN IF NOT EXISTS application_id CHAR(36) NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_usage_application') THEN
    ALTER TABLE usage_events
      ADD CONSTRAINT fk_usage_application
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_usage_events_key_created ON usage_events (api_key_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_created ON usage_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_user_created ON usage_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_application ON usage_events (application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_endpoint ON usage_events (endpoint, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_provider_model ON usage_events (provider, model, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quota_reservations_key_created ON api_key_quota_reservations (api_key_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Billing: plans (admin-configurable), subscriptions, invoices, payments,
-- credit ledger. Money is stored in minor units (cents) per currency.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS billing_plans (
  slug VARCHAR(40) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  monthly_price_usd_cents INTEGER NOT NULL DEFAULT 0,
  monthly_price_kes_cents INTEGER NOT NULL DEFAULT 0,
  requests_per_day INTEGER NOT NULL DEFAULT 1000,
  tokens_per_month BIGINT NOT NULL DEFAULT 1000000,
  requests_per_minute INTEGER NULL,
  overage_usd_cents_per_1k_tokens INTEGER NOT NULL DEFAULT 0,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active SMALLINT NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO billing_plans
  (slug, name, description, monthly_price_usd_cents, monthly_price_kes_cents,
   requests_per_day, tokens_per_month, requests_per_minute,
   overage_usd_cents_per_1k_tokens, features, sort_order)
VALUES
  ('free', 'Free', 'For evaluation and small integrations.',
   0, 0, 200, 200000, 10, 0,
   '["200 requests/day","200k tokens/month","10 requests/minute","Community support"]'::jsonb, 1),
  ('pro', 'Pro', 'For production applications such as Schemes.',
   1900, 250000, 5000, 10000000, 120, 1,
   '["5,000 requests/day","10M tokens/month","120 requests/minute","Usage-based overage billing","Priority support"]'::jsonb, 2),
  ('scale', 'Scale', 'For high-volume platforms.',
   9900, 1290000, 50000, 100000000, 600, 1,
   '["50,000 requests/day","100M tokens/month","600 requests/minute","Usage-based overage billing","Priority support"]'::jsonb, 3)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS subscriptions (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  application_id CHAR(36) NULL,
  plan_slug VARCHAR(40) NOT NULL,
  status TEXT NOT NULL DEFAULT 'incomplete',
  provider TEXT NOT NULL DEFAULT 'manual',
  provider_subscription_id VARCHAR(191) NULL,
  provider_customer_id VARCHAR(191) NULL,
  current_period_start TIMESTAMPTZ NULL,
  current_period_end TIMESTAMPTZ NULL,
  cancel_at_period_end SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_subscription_user FOREIGN KEY (user_id) REFERENCES app_users(user_id),
  CONSTRAINT fk_subscription_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
  CONSTRAINT fk_subscription_plan FOREIGN KEY (plan_slug) REFERENCES billing_plans(slug)
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status ON subscriptions (user_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_application_status ON subscriptions (application_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_provider_ref ON subscriptions (provider, provider_subscription_id);

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) PRIMARY KEY,
  number VARCHAR(40) NOT NULL UNIQUE,
  user_id VARCHAR(191) NOT NULL,
  application_id CHAR(36) NULL,
  subscription_id CHAR(36) NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  amount_paid_cents INTEGER NOT NULL DEFAULT 0,
  period_start TIMESTAMPTZ NULL,
  period_end TIMESTAMPTZ NULL,
  due_at TIMESTAMPTZ NULL,
  paid_at TIMESTAMPTZ NULL,
  line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider TEXT NOT NULL DEFAULT 'manual',
  provider_invoice_id VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_invoice_user FOREIGN KEY (user_id) REFERENCES app_users(user_id),
  CONSTRAINT fk_invoice_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
  CONSTRAINT fk_invoice_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_invoices_user_created ON invoices (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices (status, created_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  invoice_id CHAR(36) NULL,
  subscription_id CHAR(36) NULL,
  provider TEXT NOT NULL,
  provider_ref VARCHAR(191) NULL,
  checkout_request_id VARCHAR(191) NULL,
  merchant_request_id VARCHAR(191) NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending',
  phone_masked VARCHAR(32) NOT NULL DEFAULT '',
  failure_reason VARCHAR(300) NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_user FOREIGN KEY (user_id) REFERENCES app_users(user_id),
  CONSTRAINT fk_payment_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
  CONSTRAINT fk_payment_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_provider_ref
  ON payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_checkout_request ON payments (checkout_request_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_created ON payments (user_id, created_at DESC);

-- Credits are denominated in tokens. Balance = SUM(delta_tokens); rows are
-- append-only (grants positive, consumption/adjustments negative).
CREATE TABLE IF NOT EXISTS credit_ledger (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  application_id CHAR(36) NULL,
  delta_tokens BIGINT NOT NULL,
  reason VARCHAR(120) NOT NULL DEFAULT '',
  reference VARCHAR(191) NOT NULL DEFAULT '',
  created_by VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_credit_user FOREIGN KEY (user_id) REFERENCES app_users(user_id),
  CONSTRAINT fk_credit_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created ON credit_ledger (user_id, created_at DESC);
