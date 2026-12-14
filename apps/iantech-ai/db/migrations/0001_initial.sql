CREATE TABLE IF NOT EXISTS app_users (
  user_id VARCHAR(191) PRIMARY KEY,
  email VARCHAR(254) NOT NULL DEFAULT '',
  display_name VARCHAR(160) NOT NULL DEFAULT '',
  role ENUM('user','admin') NOT NULL DEFAULT 'user',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_email (email),
  INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(96) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS provider_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(40) NOT NULL,
  label VARCHAR(120) NOT NULL DEFAULT '',
  base_url VARCHAR(500) NOT NULL DEFAULT 'https://api.openai.com/v1',
  encrypted_api_key MEDIUMTEXT NOT NULL,
  models JSON NOT NULL,
  default_model VARCHAR(160) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  failover_priority SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_provider_label (provider, label),
  CONSTRAINT fk_provider_user FOREIGN KEY (created_by) REFERENCES app_users(user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS instruction_profiles (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  task_type VARCHAR(64) NOT NULL DEFAULT 'general',
  identity_text TEXT NOT NULL,
  system_instructions MEDIUMTEXT NOT NULL,
  style_text TEXT NOT NULL,
  response_format VARCHAR(32) NOT NULL DEFAULT 'markdown',
  language VARCHAR(80) NOT NULL DEFAULT 'English',
  subject_rules MEDIUMTEXT NOT NULL,
  curriculum_rules MEDIUMTEXT NOT NULL,
  document_rules MEDIUMTEXT NOT NULL,
  collection_ids JSON NOT NULL,
  provider_id BIGINT UNSIGNED NULL,
  model VARCHAR(160) NOT NULL DEFAULT '',
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_profiles_task (task_type, is_default),
  CONSTRAINT fk_profile_user FOREIGN KEY (created_by) REFERENCES app_users(user_id),
  CONSTRAINT fk_profile_provider FOREIGN KEY (provider_id) REFERENCES provider_settings(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_keys (
  id CHAR(36) PRIMARY KEY,
  key_prefix VARCHAR(32) NOT NULL UNIQUE,
  key_hash CHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  permissions JSON NOT NULL,
  requests_per_day INT UNSIGNED NOT NULL DEFAULT 1000,
  tokens_per_month BIGINT UNSIGNED NOT NULL DEFAULT 1000000,
  quota_day DATE NULL,
  quota_daily_requests INT UNSIGNED NOT NULL DEFAULT 0,
  quota_month CHAR(7) NULL,
  quota_month_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NULL,
  revoked_at DATETIME NULL,
  last_used_at DATETIME NULL,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_keys_active (revoked_at, expires_at),
  CONSTRAINT fk_api_key_user FOREIGN KEY (created_by) REFERENCES app_users(user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS usage_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id CHAR(36) NOT NULL,
  api_key_id CHAR(36) NULL,
  user_id VARCHAR(191) NULL,
  provider VARCHAR(40) NOT NULL DEFAULT '',
  model VARCHAR(160) NOT NULL DEFAULT '',
  endpoint VARCHAR(100) NOT NULL,
  prompt_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  completion_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  estimated_cost_usd DECIMAL(12,8) NOT NULL DEFAULT 0,
  success TINYINT(1) NOT NULL DEFAULT 1,
  error_code VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_usage_request (request_id),
  INDEX idx_usage_key_created (api_key_id, created_at),
  INDEX idx_usage_created (created_at),
  INDEX idx_usage_success_created (success, created_at),
  CONSTRAINT fk_usage_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE SET NULL,
  CONSTRAINT fk_usage_user FOREIGN KEY (user_id) REFERENCES app_users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id VARCHAR(191) NULL,
  action VARCHAR(96) NOT NULL,
  target_type VARCHAR(64) NOT NULL DEFAULT '',
  target_id VARCHAR(191) NOT NULL DEFAULT '',
  metadata JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (created_at),
  INDEX idx_audit_actor (actor_id, created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (actor_id) REFERENCES app_users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS knowledge_collections (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  allowed_tasks JSON NOT NULL,
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_collections_owner (created_by, created_at),
  CONSTRAINT fk_collection_user FOREIGN KEY (created_by) REFERENCES app_users(user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id CHAR(36) PRIMARY KEY,
  collection_id CHAR(36) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size BIGINT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  file_bytes LONGBLOB NOT NULL,
  extracted_text LONGTEXT NOT NULL,
  status ENUM('processing','ready','failed') NOT NULL DEFAULT 'processing',
  error_message VARCHAR(300) NOT NULL DEFAULT '',
  uploaded_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_documents_collection (collection_id, created_at),
  CONSTRAINT fk_document_collection FOREIGN KEY (collection_id) REFERENCES knowledge_collections(id) ON DELETE CASCADE,
  CONSTRAINT fk_document_user FOREIGN KEY (uploaded_by) REFERENCES app_users(user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  chunk_index INT UNSIGNED NOT NULL,
  chunk_text MEDIUMTEXT NOT NULL,
  token_estimate INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_chunk_order (document_id, chunk_index),
  INDEX idx_chunk_document (document_id),
  CONSTRAINT fk_chunk_document FOREIGN KEY (document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversations (
  id CHAR(36) PRIMARY KEY,
  api_key_id CHAR(36) NULL,
  user_id VARCHAR(191) NULL,
  title VARCHAR(220) NOT NULL DEFAULT 'New conversation',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_conversation_key (api_key_id, updated_at),
  CONSTRAINT fk_conversation_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE SET NULL,
  CONSTRAINT fk_conversation_user FOREIGN KEY (user_id) REFERENCES app_users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversation_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  role ENUM('system','user','assistant','tool') NOT NULL,
  content LONGTEXT NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT '',
  model VARCHAR(160) NOT NULL DEFAULT '',
  prompt_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  completion_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_messages_conversation (conversation_id, created_at),
  CONSTRAINT fk_message_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS generated_documents (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  document_type VARCHAR(64) NOT NULL,
  document_json JSON NOT NULL,
  provider VARCHAR(40) NOT NULL,
  model VARCHAR(160) NOT NULL,
  api_key_id CHAR(36) NULL,
  created_by VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_generated_type (document_type, created_at),
  CONSTRAINT fk_generated_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE SET NULL,
  CONSTRAINT fk_generated_user FOREIGN KEY (created_by) REFERENCES app_users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_key_quota_reservations (
  request_id CHAR(36) PRIMARY KEY,
  api_key_id CHAR(36) NOT NULL,
  reserved_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_quota_reservation_key_created (api_key_id, created_at),
  CONSTRAINT fk_quota_reservation_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS schema_migrations (
  name VARCHAR(190) PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
