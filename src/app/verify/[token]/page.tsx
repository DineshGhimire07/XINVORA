import type { Metadata } from "next"
import postgres from "postgres"
import { headers } from "next/headers"
import Link from "next/link"
import {
  getEffectiveDocumentStatus,
  isLikelyBotUserAgent,
} from "@/lib/documents/constants"
import {
  buildAnonymizedSessionId,
  hashVerificationToken,
} from "@/lib/documents/crypto"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "XINVORA — Official Document Verification",
  description: "Official document verification portal maintained by XINVORA.",
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
  referrer: "no-referrer",
}

interface VerifiedDocRow {
  id: string
  reference_number: string
  document_title: string
  document_type: string
  recipient_name: string
  issuing_organization: string
  issue_date: string | Date
  expiry_date: string | Date | null
  status: string
  access_mode: string
  recipient_name_visible: boolean
  allow_download: boolean
  file_path: string | null
  public_remarks: string | null
}

export default async function VerifyTokenPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  if (!token || token.length < 16) {
    return (
      <VerificationShell>
        <StatusCard
          tone="neutral"
          title="Document Not Found"
          subtitle="The verification link is invalid or incomplete."
        />
      </VerificationShell>
    )
  }

  const tokenHash = hashVerificationToken(token)
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  let doc: VerifiedDocRow | null = null
  try {
    const rows = await sql`
      SELECT
        id,
        reference_number,
        document_title,
        document_type,
        recipient_name,
        issuing_organization,
        issue_date,
        expiry_date,
        status,
        access_mode,
        recipient_name_visible,
        allow_download,
        file_path,
        public_remarks
      FROM documents
      WHERE verification_token_hash = ${tokenHash}
      LIMIT 1
    `
    doc = (rows[0] as unknown as VerifiedDocRow) || null

    if (doc) {
      const hdrs = await headers()
      const ua = hdrs.get("user-agent")
      if (!isLikelyBotUserAgent(ua)) {
        const ip = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || null
        const sessionId = buildAnonymizedSessionId(ip, ua)
        await sql`
          INSERT INTO document_verification_logs (document_id, event_type, anonymized_session_id)
          VALUES (${doc.id}, 'verification_view', ${sessionId})
        `.catch(() => {})
      }
    }
  } catch {
    return (
      <VerificationShell>
        <StatusCard
          tone="neutral"
          title="Verification Unavailable"
          subtitle="Unable to verify this document right now. Please try again shortly."
        />
      </VerificationShell>
    )
  } finally {
    await sql.end()
  }

  if (!doc) {
    return (
      <VerificationShell>
        <StatusCard
          tone="neutral"
          title="Document Not Found"
          subtitle="No official XINVORA issuance record matches this verification link."
        />
      </VerificationShell>
    )
  }

  const effectiveStatus = getEffectiveDocumentStatus(doc.status, doc.expiry_date)

  if (effectiveStatus === "draft") {
    return (
      <VerificationShell>
        <StatusCard
          tone="neutral"
          title="Document Not Yet Issued"
          subtitle="This document record is currently a draft and has not been activated for public verification."
        />
      </VerificationShell>
    )
  }

  if (effectiveStatus === "revoked") {
    return (
      <VerificationShell>
        <StatusCard
          tone="danger"
          title="Document Revoked"
          subtitle="This document has been revoked by XINVORA and is no longer valid. Access to the original PDF has been disabled."
          referenceNumber={doc.reference_number}
        />
      </VerificationShell>
    )
  }

  if (effectiveStatus === "expired") {
    return (
      <VerificationShell>
        <StatusCard
          tone="warning"
          title="Document Expired"
          subtitle="This document has passed its expiry date. Access to the original PDF has been disabled."
          referenceNumber={doc.reference_number}
        />
      </VerificationShell>
    )
  }

  if (effectiveStatus === "superseded") {
    return (
      <VerificationShell>
        <StatusCard
          tone="warning"
          title="Document Superseded"
          subtitle="This document has been replaced by a newer version. Access to the original PDF has been disabled."
          referenceNumber={doc.reference_number}
        />
      </VerificationShell>
    )
  }

  const issueDate = doc.issue_date
    ? doc.issue_date instanceof Date
      ? doc.issue_date.toISOString().slice(0, 10)
      : String(doc.issue_date).slice(0, 10)
    : "—"
  const expiryDate = doc.expiry_date
    ? doc.expiry_date instanceof Date
      ? doc.expiry_date.toISOString().slice(0, 10)
      : String(doc.expiry_date).slice(0, 10)
    : null

  const canViewPdf = doc.access_mode === "qr_link" && Boolean(doc.file_path)
  const pdfInlineUrl = `/api/verify/${encodeURIComponent(token)}/pdf`
  const pdfDownloadUrl = `/api/verify/${encodeURIComponent(token)}/pdf?download=1`

  return (
    <VerificationShell>
      {/* Verified Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-emerald-950">Document Verified</h2>
        <p className="mt-1 text-sm text-emerald-800">
          This document matches the issuance records maintained by XINVORA.
        </p>
      </div>

      {/* Issuance Details */}
      <section className="rounded-2xl border border-[#e7e2d9] bg-white p-6">
        <h3 className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">
          Issuance Record
        </h3>
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <DetailItem label="Reference Number" value={doc.reference_number} mono />
          <DetailItem label="Document Status" value="Active (Verified)" highlight />
          <DetailItem label="Document Title" value={doc.document_title} />
          <DetailItem label="Document Type" value={doc.document_type} />
          {doc.recipient_name_visible && (
            <DetailItem label="Recipient Name" value={doc.recipient_name} />
          )}
          <DetailItem label="Issuing Organization" value={doc.issuing_organization} />
          <DetailItem label="Issue Date" value={issueDate} />
          {expiryDate && <DetailItem label="Expiry Date" value={expiryDate} />}
          <DetailItem label="Signing Method" value="Physically Signed & Stamped" />
        </dl>
        {doc.public_remarks && (
          <div className="mt-5 rounded-xl bg-[#faf8f4] p-4 text-xs leading-relaxed text-stone-700">
            <span className="font-semibold text-stone-900">Remarks: </span>
            {doc.public_remarks}
          </div>
        )}
      </section>

      {/* Original Signed PDF Viewer */}
      {canViewPdf ? (
        <section className="space-y-3 rounded-2xl border border-[#e7e2d9] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">Original Signed Document</h3>
              <p className="text-xs text-stone-500">
                Exact PDF uploaded by XINVORA, including physical signature and stamp.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={pdfInlineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50"
              >
                Open Original PDF
              </a>
              {doc.allow_download && (
                <a
                  href={pdfDownloadUrl}
                  className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800"
                >
                  Download Original PDF
                </a>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
            <iframe
              src={pdfInlineUrl}
              title="Original Signed Document PDF"
              className="h-[72vh] w-full min-h-[480px]"
            />
          </div>
          <p className="text-center text-[11px] text-stone-500">
            On mobile browsers where inline PDF scrolling is limited, tap{" "}
            <a href={pdfInlineUrl} target="_blank" rel="noopener noreferrer" className="underline">
              Open Original PDF
            </a>{" "}
            to view full screen with zoom and page navigation.
          </p>
        </section>
      ) : (
        <section className="rounded-2xl border border-[#e7e2d9] bg-white p-6 text-center text-xs text-stone-600">
          This document is configured in <strong>Verification Only</strong> mode. The original PDF is not shared via public link.
        </section>
      )}
    </VerificationShell>
  )
}

function VerificationShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#faf8f4] text-stone-900">
      <header className="border-b border-[#e7e2d9] bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <div>
            <div className="text-sm font-semibold tracking-[0.26em] text-stone-900">XINVORA</div>
            <div className="text-[11px] text-stone-500">Official Document Verification</div>
          </div>
          <Link
            href="/verify"
            className="text-xs font-medium text-stone-600 hover:text-stone-900"
          >
            Manual Lookup
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-8">{children}</main>
      <footer className="border-t border-[#e7e2d9] py-6 text-center text-[11px] text-stone-400">
        XINVORA Official Verification Portal · Private issuance record
      </footer>
    </div>
  )
}

function StatusCard({
  tone,
  title,
  subtitle,
  referenceNumber,
}: {
  tone: "neutral" | "danger" | "warning"
  title: string
  subtitle: string
  referenceNumber?: string
}) {
  const styles =
    tone === "danger"
      ? "border-red-200 bg-red-50 text-red-900"
      : tone === "warning"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-[#e7e2d9] bg-white text-stone-900"
  return (
    <div className={`rounded-2xl border p-8 text-center ${styles}`}>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm opacity-80">{subtitle}</p>
      {referenceNumber && (
        <div className="mt-4 inline-block rounded-lg border border-current/20 px-3 py-1 font-mono text-xs">
          Reference: {referenceNumber}
        </div>
      )}
    </div>
  )
}

function DetailItem({
  label,
  value,
  mono,
  highlight,
}: {
  label: string
  value: string
  mono?: boolean
  highlight?: boolean
}) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</dt>
      <dd
        className={`mt-0.5 ${mono ? "font-mono" : ""} ${
          highlight ? "font-semibold text-emerald-700" : "font-medium text-stone-900"
        }`}
      >
        {value}
      </dd>
    </div>
  )
}
