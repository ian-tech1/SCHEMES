-- Slice B: multi-provider engine.
-- Additive only: new columns/tables/indexes, no drops, renames or type changes.
-- Application code tolerates this migration not having run yet (it falls back
-- to the legacy provider_settings shape), but it should be applied before or
-- with the deploy that ships the provider engine so pricing, capabilities,
-- health and cooldown state persist.

-- Per-provider options (non-secret: API version, organization/project,
-- extra headers) plus recorded health / circuit-breaker state.
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS health_status VARCHAR(20) NOT NULL DEFAULT 'unknown';
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ NULL;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS last_error TEXT NOT NULL DEFAULT '';
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS last_latency_ms INTEGER NULL;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS consecutive_failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS cooldown_until TIMESTAMPTZ NULL;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS total_requests BIGINT NOT NULL DEFAULT 0;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS total_errors BIGINT NOT NULL DEFAULT 0;
ALTER TABLE provider_settings ADD COLUMN IF NOT EXISTS total_latency_ms BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_provider_settings_enabled_priority
  ON provider_settings (enabled, failover_priority, id);

-- Per-model metadata: task routing, capabilities, pricing, priority/default.
-- provider_settings.models (JSONB list) remains the enabled-model allowlist;
-- rows here enrich it. Models without a row get inferred metadata in code.
CREATE TABLE IF NOT EXISTS provider_models (
  id BIGSERIAL PRIMARY KEY,
  provider_id BIGINT NOT NULL,
  model_id VARCHAR(200) NOT NULL,
  display_name VARCHAR(200) NOT NULL DEFAULT '',
  tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  input_price_per_million NUMERIC(14,6) NULL,
  output_price_per_million NUMERIC(14,6) NULL,
  embedding_price_per_million NUMERIC(14,6) NULL,
  image_price_per_unit NUMERIC(14,6) NULL,
  context_window INTEGER NULL,
  max_output_tokens INTEGER NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  is_default SMALLINT NOT NULL DEFAULT 0,
  enabled SMALLINT NOT NULL DEFAULT 1,
  source VARCHAR(20) NOT NULL DEFAULT 'manual',
  discovered_at TIMESTAMPTZ NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_provider_model UNIQUE (provider_id, model_id),
  CONSTRAINT fk_provider_model_provider FOREIGN KEY (provider_id) REFERENCES provider_settings(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_provider_models_provider
  ON provider_models (provider_id, enabled, priority);

-- Per-attempt provider statistics (latency / errors / tokens / cost) used for
-- health, error-rate and latency-aware routing. Best-effort writes in code.
CREATE TABLE IF NOT EXISTS provider_request_stats (
  id BIGSERIAL PRIMARY KEY,
  request_id VARCHAR(64) NOT NULL DEFAULT '',
  provider_id BIGINT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT '',
  model VARCHAR(200) NOT NULL DEFAULT '',
  task VARCHAR(20) NOT NULL DEFAULT 'chat',
  success SMALLINT NOT NULL DEFAULT 1,
  status_code INTEGER NULL,
  latency_ms INTEGER NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(14,8) NOT NULL DEFAULT 0,
  error_code VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_provider_stats_provider FOREIGN KEY (provider_id) REFERENCES provider_settings(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_provider_stats_provider_created
  ON provider_request_stats (provider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_provider_stats_created
  ON provider_request_stats (created_at DESC);
