-- XINVORA — Hybrid Document Verification System V1.0
-- Non-destructive, idempotent migration.
-- All tables are locked down with Row Level Security (RLS) and revoked from anon/authenticated.
-- Public access happens strictly through controlled Next.js server routes validating the token hash.

CREATE TABLE IF NOT EXISTS document_sequences (
  year_2digit TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number TEXT NOT NULL UNIQUE,
  verification_token_hash TEXT NOT NULL UNIQUE,
  verification_token_encrypted TEXT NOT NULL,
  document_title TEXT NOT NULL,
  document_type TEXT NOT NULL CHECK (
    document_type IN (
      'Employment Certificate',
      'Salary Certificate',
      'Employment & Salary Certificate',
      'Experience Letter',
      'Appointment Letter',
      'Recommendation Letter',
      'Invoice',
      'Other'
    )
  ),
  recipient_name TEXT NOT NULL,
  issuing_organization TEXT NOT NULL DEFAULT 'XINVORA',
  issued_by TEXT,
  issue_date DATE NOT NULL,
  expiry_date DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'active', 'revoked', 'expired', 'superseded')
  ),
  access_mode TEXT NOT NULL DEFAULT 'qr_link' CHECK (
    access_mode IN ('qr_link', 'verification_only')
  ),
  recipient_name_visible BOOLEAN NOT NULL DEFAULT true,
  allow_download BOOLEAN NOT NULL DEFAULT true,
  file_path TEXT,
  original_file_name TEXT,
  file_size BIGINT,
  file_sha256 TEXT,
  file_uploaded_at TIMESTAMPTZ,
  internal_notes TEXT,
  public_remarks TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_by TEXT,
  activated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  revocation_reason TEXT,
  superseded_by UUID REFERENCES documents(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_status ON documents (status);
CREATE INDEX IF NOT EXISTS idx_documents_issue_date ON documents (issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_type ON documents (document_type);

CREATE TABLE IF NOT EXISTS document_verification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('verification_view', 'pdf_view', 'pdf_download')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  anonymized_session_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_doc_verif_logs_doc_id ON document_verification_logs (document_id);
CREATE INDEX IF NOT EXISTS idx_doc_verif_logs_event_type ON document_verification_logs (event_type);
CREATE INDEX IF NOT EXISTS idx_doc_verif_logs_created_at ON document_verification_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS document_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  performed_by TEXT,
  previous_status TEXT,
  new_status TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_doc_audit_logs_doc_id ON document_audit_logs (document_id);
CREATE INDEX IF NOT EXISTS idx_doc_audit_logs_created_at ON document_audit_logs (created_at DESC);

-- Auto-update updated_at on documents
CREATE OR REPLACE FUNCTION update_documents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_documents_updated_at ON documents;
CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON documents
  FOR EACH ROW
  EXECUTE FUNCTION update_documents_updated_at();

-- Strict Row Level Security: no direct access from anon or authenticated clients
ALTER TABLE document_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_verification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE document_sequences FROM anon, authenticated;
REVOKE ALL ON TABLE documents FROM anon, authenticated;
REVOKE ALL ON TABLE document_verification_logs FROM anon, authenticated;
REVOKE ALL ON TABLE document_audit_logs FROM anon, authenticated;
