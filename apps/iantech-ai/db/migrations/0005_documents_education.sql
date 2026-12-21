-- Slice C: CBC education document engine + editor/library.
-- Additive only: new columns with defaults, new tables, new indexes.
-- No drops, renames or type changes. Safe to run before or after deploy;
-- application code falls back to the 0001 schema until this is applied.

ALTER TABLE generated_documents
  ADD COLUMN IF NOT EXISTS folder VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS validation_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS parent_document_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS source VARCHAR(40) NOT NULL DEFAULT 'generated',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_generated_documents_owner_created
  ON generated_documents (created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generated_documents_type
  ON generated_documents (document_type);
CREATE INDEX IF NOT EXISTS idx_generated_documents_folder
  ON generated_documents (created_by, folder);
CREATE INDEX IF NOT EXISTS idx_generated_documents_parent
  ON generated_documents (parent_document_id);

-- Immutable snapshot of every saved version (edit / regenerate / restore).
CREATE TABLE IF NOT EXISTS generated_document_versions (
  id CHAR(36) PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  version INTEGER NOT NULL,
  title VARCHAR(240) NOT NULL,
  document_json JSONB NOT NULL,
  change_note VARCHAR(500) NOT NULL DEFAULT '',
  created_by VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_doc_version_document FOREIGN KEY (document_id)
    REFERENCES generated_documents(id) ON DELETE CASCADE,
  CONSTRAINT uq_doc_version UNIQUE (document_id, version)
);
CREATE INDEX IF NOT EXISTS idx_doc_versions_document
  ON generated_document_versions (document_id, version DESC);

-- Download history for the library UI (API-key and session downloads).
CREATE TABLE IF NOT EXISTS document_downloads (
  id CHAR(36) PRIMARY KEY,
  document_id CHAR(36) NULL,
  title_snapshot VARCHAR(240) NOT NULL DEFAULT '',
  format VARCHAR(16) NOT NULL,
  downloaded_by VARCHAR(191) NULL,
  api_key_id CHAR(36) NULL,
  source VARCHAR(16) NOT NULL DEFAULT 'api',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_download_document FOREIGN KEY (document_id)
    REFERENCES generated_documents(id) ON DELETE SET NULL,
  CONSTRAINT fk_download_key FOREIGN KEY (api_key_id)
    REFERENCES api_keys(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_document_downloads_owner
  ON document_downloads (downloaded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_downloads_document
  ON document_downloads (document_id, created_at DESC);

-- Verified curriculum reference data, populated ONLY from teacher/admin-
-- supplied sources (never seeded with invented curriculum content).
-- Generation marks outcomes teacher-to-confirm until rows exist here or the
-- caller supplies curriculumReference text.
CREATE TABLE IF NOT EXISTS cbc_curriculum_references (
  id CHAR(36) PRIMARY KEY,
  country VARCHAR(80) NOT NULL DEFAULT 'Kenya',
  curriculum VARCHAR(80) NOT NULL DEFAULT 'CBC',
  grade VARCHAR(64) NOT NULL,
  learning_area VARCHAR(120) NOT NULL,
  strand VARCHAR(200) NOT NULL DEFAULT '',
  substrand VARCHAR(240) NOT NULL DEFAULT '',
  outcomes JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_note VARCHAR(500) NOT NULL DEFAULT '',
  verified_by VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cbc_ref_lookup
  ON cbc_curriculum_references (country, curriculum, grade, learning_area);
