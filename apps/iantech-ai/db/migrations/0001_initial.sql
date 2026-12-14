CREATE TABLE IF NOT EXISTS app_users (
  user_id VARCHAR(191) PRIMARY KEY,
  email VARCHAR(254) NOT NULL DEFAULT '',
  display_name VARCHAR(160) NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(96) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS provider_settings (
  id BIGSERIAL PRIMARY KEY,
  provider VARCHAR(40) NOT NULL,
  label VARCHAR(120) NOT NULL DEFAULT '',
  base_url VARCHAR(500) NOT NULL DEFAULT 'https://api.openai.com/v1',
  encrypted_api_key TEXT NOT NULL,
  models JSONB NOT NULL,
  default_model VARCHAR(160) NOT NULL,
  enabled SMALLINT NOT NULL DEFAULT 1,
  failover_priority SMALLINT NOT NULL DEFAULT 100,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_provider_label UNIQUE (provider, label),
  CONSTRAINT fk_provider_user FOREIGN KEY (created_by) REFERENCES app_users(user_id)
);

CREATE TABLE IF NOT EXISTS instruction_profiles (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  task_type VARCHAR(64) NOT NULL DEFAULT 'general',
  identity_text TEXT NOT NULL,
  system_instructions TEXT NOT NULL,
  style_text TEXT NOT NULL,
  response_format VARCHAR(32) NOT NULL DEFAULT 'markdown',
  language VARCHAR(80) NOT NULL DEFAULT 'English',
  subject_rules TEXT NOT NULL,
  curriculum_rules TEXT NOT NULL,
  document_rules TEXT NOT NULL,
  collection_ids JSONB NOT NULL,
  provider_id BIGINT NULL,
  model VARCHAR(160) NOT NULL DEFAULT '',
  is_default SMALLINT NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_profile_user FOREIGN KEY (created_by) REFERENCES app_users(user_id),
  CONSTRAINT fk_profile_provider FOREIGN KEY (provider_id) REFERENCES provider_settings(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id CHAR(36) PRIMARY KEY,
  key_prefix VARCHAR(32) NOT NULL UNIQUE,
  key_hash CHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  permissions JSONB NOT NULL,
  requests_per_day INTEGER NOT NULL DEFAULT 1000,
  tokens_per_month BIGINT NOT NULL DEFAULT 1000000,
  quota_day DATE NULL,
  quota_daily_requests INTEGER NOT NULL DEFAULT 0,
  quota_month CHAR(7) NULL,
  quota_month_tokens BIGINT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  last_used_at TIMESTAMPTZ NULL,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_api_key_user FOREIGN KEY (created_by) REFERENCES app_users(user_id)
);

CREATE TABLE IF NOT EXISTS usage_events (
  id BIGSERIAL PRIMARY KEY,
  request_id CHAR(36) NOT NULL,
  api_key_id CHAR(36) NULL,
  user_id VARCHAR(191) NULL,
  provider VARCHAR(40) NOT NULL DEFAULT '',
  model VARCHAR(160) NOT NULL DEFAULT '',
  endpoint VARCHAR(100) NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd DECIMAL(12,8) NOT NULL DEFAULT 0,
  success SMALLINT NOT NULL DEFAULT 1,
  error_code VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_usage_request UNIQUE (request_id),
  CONSTRAINT fk_usage_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE SET NULL,
  CONSTRAINT fk_usage_user FOREIGN KEY (user_id) REFERENCES app_users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id VARCHAR(191) NULL,
  action VARCHAR(96) NOT NULL,
  target_type VARCHAR(64) NOT NULL DEFAULT '',
  target_id VARCHAR(191) NOT NULL DEFAULT '',
  metadata JSONB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,


  CONSTRAINT fk_audit_user FOREIGN KEY (actor_id) REFERENCES app_users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS knowledge_collections (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  allowed_tasks JSONB NOT NULL,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_collection_user FOREIGN KEY (created_by) REFERENCES app_users(user_id)
);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id CHAR(36) PRIMARY KEY,
  collection_id CHAR(36) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size BIGINT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  file_bytes BYTEA NOT NULL,
  extracted_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing',
  error_message VARCHAR(300) NOT NULL DEFAULT '',
  uploaded_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_document_collection FOREIGN KEY (collection_id) REFERENCES knowledge_collections(id) ON DELETE CASCADE,
  CONSTRAINT fk_document_user FOREIGN KEY (uploaded_by) REFERENCES app_users(user_id)
);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id BIGSERIAL PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_text TEXT NOT NULL,
  token_estimate INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_chunk_order UNIQUE (document_id, chunk_index),
  CONSTRAINT fk_chunk_document FOREIGN KEY (document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS conversations (
  id CHAR(36) PRIMARY KEY,
  api_key_id CHAR(36) NULL,
  user_id VARCHAR(191) NULL,
  title VARCHAR(220) NOT NULL DEFAULT 'New conversation',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_conversation_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE SET NULL,
  CONSTRAINT fk_conversation_user FOREIGN KEY (user_id) REFERENCES app_users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT '',
  model VARCHAR(160) NOT NULL DEFAULT '',
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_message_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS generated_documents (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  document_type VARCHAR(64) NOT NULL,
  document_json JSONB NOT NULL,
  provider VARCHAR(40) NOT NULL,
  model VARCHAR(160) NOT NULL,
  api_key_id CHAR(36) NULL,
  created_by VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_generated_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE SET NULL,
  CONSTRAINT fk_generated_user FOREIGN KEY (created_by) REFERENCES app_users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS api_key_quota_reservations (
  request_id CHAR(36) PRIMARY KEY,
  api_key_id CHAR(36) NOT NULL,
  reserved_tokens BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_quota_reservation_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name VARCHAR(190) PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
