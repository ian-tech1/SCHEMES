-- Slice D: knowledge RAG (embeddings/sharing/dedupe/stats) + users/admin
-- (status, email verification, password reset, login throttling, audit viewer).
-- Additive only: no drops, renames or type changes. Safe to re-run.
-- NOTE: run `npm run db:migrate` BEFORE deploying code that reads these
-- columns (the build does not run migrations). Code paths that can degrade
-- gracefully (knowledge search, session sync) fall back to the 0001/0002
-- schema if this migration has not been applied yet.

-- ---------------------------------------------------------------- users ---
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ NULL;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ NULL;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS suspended_reason TEXT NOT NULL DEFAULT '';
-- Bumped on password change/reset, suspension and admin session revocation;
-- app-session JWTs carry the version they were issued with (claim `sv`).
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ NULL;

ALTER TABLE local_credentials ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;

-- Existing accounts predate email verification; treat them as verified so
-- enabling verification never locks out the current admin/users.
UPDATE app_users SET email_verified_at = CURRENT_TIMESTAMP
 WHERE email_verified_at IS NULL AND email <> '';

CREATE INDEX IF NOT EXISTS idx_app_users_email_lower ON app_users (lower(email));
CREATE INDEX IF NOT EXISTS idx_app_users_role_status ON app_users (role, status);
CREATE INDEX IF NOT EXISTS idx_app_users_created_at ON app_users (created_at DESC);

-- Single-use, hashed, expiring tokens for email verification / password
-- reset. Only the SHA-256 hash of the token is stored.
CREATE TABLE IF NOT EXISTS auth_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(191) NOT NULL,
  purpose TEXT NOT NULL, -- 'verify_email' | 'password_reset'
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  requested_ip VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_auth_token_user FOREIGN KEY (user_id) REFERENCES app_users(user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose ON auth_tokens (user_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens (expires_at);

-- DB-backed throttling for login / registration / reset / verification.
-- Replaces the per-instance in-memory limiter (which reset on every deploy
-- and did not share state between serverless instances).
CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGSERIAL PRIMARY KEY,
  purpose TEXT NOT NULL DEFAULT 'login', -- login|register|password_reset|verify_email
  email_lower VARCHAR(254) NOT NULL DEFAULT '',
  ip VARCHAR(64) NOT NULL DEFAULT '',
  success SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_email ON auth_attempts (purpose, email_lower, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_ip ON auth_attempts (purpose, ip, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_created ON auth_attempts (created_at);

-- Audit-log viewer support (audit_logs was write-only before slice D).
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_id, created_at DESC);

-- ------------------------------------------------------------ knowledge ---
-- visibility: 'private' (owner only) | 'shared' (every signed-in user / API
-- key owner may read; only the owner or an admin may modify). Per-user
-- grants live in knowledge_collection_shares regardless of visibility.
ALTER TABLE knowledge_collections ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'private';

CREATE TABLE IF NOT EXISTS knowledge_collection_shares (
  collection_id CHAR(36) NOT NULL,
  user_id VARCHAR(191) NOT NULL,
  permission TEXT NOT NULL DEFAULT 'read', -- 'read' (only level for now)
  created_by VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (collection_id, user_id),
  CONSTRAINT fk_collection_share_collection FOREIGN KEY (collection_id) REFERENCES knowledge_collections(id) ON DELETE CASCADE,
  CONSTRAINT fk_collection_share_user FOREIGN KEY (user_id) REFERENCES app_users(user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_collection_shares_user ON knowledge_collection_shares (user_id);

ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS chunk_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS embedding_model TEXT NOT NULL DEFAULT '';
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS embedded_chunks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS indexed_at TIMESTAMPTZ NULL;

-- Embeddings are stored as JSONB number arrays and compared with cosine
-- similarity in application code: no pgvector extension dependency. A chunk
-- without an embedding (no embedding-capable provider configured at upload
-- time) still participates through lexical ranking, and can be embedded
-- later via reindex.
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding JSONB NULL;
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding_model TEXT NOT NULL DEFAULT '';
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding_dimensions INTEGER NOT NULL DEFAULT 0;

-- Dedupe lookups by content hash within a collection (non-unique on purpose:
-- pre-existing duplicates must not make this migration fail).
CREATE INDEX IF NOT EXISTS idx_knowledge_documents_collection_sha ON knowledge_documents (collection_id, sha256);
CREATE INDEX IF NOT EXISTS idx_knowledge_documents_sha ON knowledge_documents (sha256);
CREATE INDEX IF NOT EXISTS idx_knowledge_documents_status ON knowledge_documents (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_collections_owner ON knowledge_collections (created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_document ON knowledge_chunks (document_id, chunk_index);
