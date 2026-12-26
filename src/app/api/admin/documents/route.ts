import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import { z } from "zod"
import { SessionService } from "@/services/session.service"
import {
  ACCESS_MODES,
  DOCUMENT_TYPES,
  buildVerificationUrl,
  getEffectiveDocumentStatus,
} from "@/lib/documents/constants"
import {
  decryptVerificationToken,
  encryptVerificationToken,
  generateVerificationToken,
  hashVerificationToken,
} from "@/lib/documents/crypto"

export const dynamic = "force-dynamic"

const createDocSchema = z.object({
  recipientName: z.string().trim().min(1, "Recipient name is required").max(200),
  documentTitle: z.string().trim().min(1, "Document title is required").max(250),
  documentType: z.enum(DOCUMENT_TYPES),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
  issuingOrganization: z.string().trim().min(1).max(200).default("XINVORA"),
  customReferenceNumber: z.string().trim().max(80).optional().nullable(),
  expiryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal("")),
  issuedBy: z.string().trim().max(150).optional().nullable(),
  internalNotes: z.string().trim().max(2000).optional().nullable(),
  publicRemarks: z.string().trim().max(1000).optional().nullable(),
  accessMode: z.enum(ACCESS_MODES).default("qr_link"),
  recipientNameVisible: z.boolean().default(true),
  allowDownload: z.boolean().default(true),
})

export async function GET(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const sp = req.nextUrl.searchParams
  const search = (sp.get("search") || "").trim().toLowerCase()
  const statusFilter = (sp.get("status") || "all").toLowerCase()
  const typeFilter = sp.get("type") || "all"

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [docRows, logCounts] = await Promise.all([
      sql`SELECT * FROM documents ORDER BY created_at DESC`,
      sql`
        SELECT
          document_id,
          event_type,
          COUNT(*)::int AS cnt,
          MAX(created_at) AS last_at
        FROM document_verification_logs
        GROUP BY document_id, event_type
      `,
    ])

    const statsByDoc = new Map<
      string,
      { scans: number; pdfViews: number; pdfDownloads: number; lastVerifiedAt: string | null }
    >()
    let totalScans = 0
    let totalPdfViews = 0
    let totalPdfDownloads = 0

    for (const r of logCounts) {
      const id = String(r.document_id)
      const cnt = Number(r.cnt || 0)
      const cur = statsByDoc.get(id) || {
        scans: 0,
        pdfViews: 0,
        pdfDownloads: 0,
        lastVerifiedAt: null,
      }
      if (r.event_type === "verification_view") {
        cur.scans += cnt
        totalScans += cnt
      } else if (r.event_type === "pdf_view") {
        cur.pdfViews += cnt
        totalPdfViews += cnt
      } else if (r.event_type === "pdf_download") {
        cur.pdfDownloads += cnt
        totalPdfDownloads += cnt
      }
      const lastAt = r.last_at ? new Date(r.last_at).toISOString() : null
      if (lastAt && (!cur.lastVerifiedAt || lastAt > cur.lastVerifiedAt)) {
        cur.lastVerifiedAt = lastAt
      }
      statsByDoc.set(id, cur)
    }

    const summary = {
      total: 0,
      active: 0,
      draft: 0,
      revoked: 0,
      expired: 0,
      superseded: 0,
      totalScans,
      totalPdfViews,
      totalPdfDownloads,
    }

    const allDocs = docRows.map((d: any) => {
      const effectiveStatus = getEffectiveDocumentStatus(d.status, d.expiry_date)
      summary.total++
      if (effectiveStatus === "active") summary.active++
      else if (effectiveStatus === "draft") summary.draft++
      else if (effectiveStatus === "revoked") summary.revoked++
      else if (effectiveStatus === "expired") summary.expired++
      else if (effectiveStatus === "superseded") summary.superseded++

      let verificationUrl = ""
      try {
        verificationUrl = buildVerificationUrl(
          decryptVerificationToken(String(d.verification_token_encrypted))
        )
      } catch {
        verificationUrl = ""
      }

      const st = statsByDoc.get(String(d.id)) || {
        scans: 0,
        pdfViews: 0,
        pdfDownloads: 0,
        lastVerifiedAt: null,
      }

      return {
        id: String(d.id),
        referenceNumber: String(d.reference_number),
        documentTitle: String(d.document_title),
        documentType: String(d.document_type),
        recipientName: String(d.recipient_name),
        issuingOrganization: String(d.issuing_organization),
        issuedBy: d.issued_by ? String(d.issued_by) : null,
        issueDate: d.issue_date ? String(d.issue_date).slice(0, 10) : "",
        expiryDate: d.expiry_date ? String(d.expiry_date).slice(0, 10) : null,
        status: String(d.status),
        effectiveStatus,
        accessMode: String(d.access_mode),
        recipientNameVisible: Boolean(d.recipient_name_visible),
        allowDownload: Boolean(d.allow_download),
        hasPdf: Boolean(d.file_path),
        originalFileName: d.original_file_name ? String(d.original_file_name) : null,
        fileSize: d.file_size ? Number(d.file_size) : null,
        fileSha256: d.file_sha256 ? String(d.file_sha256) : null,
        fileUploadedAt: d.file_uploaded_at ? new Date(d.file_uploaded_at).toISOString() : null,
        internalNotes: d.internal_notes ? String(d.internal_notes) : null,
        publicRemarks: d.public_remarks ? String(d.public_remarks) : null,
        verificationUrl,
        scans: st.scans,
        pdfViews: st.pdfViews,
        pdfDownloads: st.pdfDownloads,
        lastVerifiedAt: st.lastVerifiedAt,
        createdAt: d.created_at ? new Date(d.created_at).toISOString() : "",
        activatedAt: d.activated_at ? new Date(d.activated_at).toISOString() : null,
        revokedAt: d.revoked_at ? new Date(d.revoked_at).toISOString() : null,
        revocationReason: d.revocation_reason ? String(d.revocation_reason) : null,
        supersededBy: d.superseded_by ? String(d.superseded_by) : null,
      }
    })

    const filtered = allDocs.filter((d) => {
      if (statusFilter !== "all" && d.effectiveStatus !== statusFilter) return false
      if (typeFilter !== "all" && d.documentType !== typeFilter) return false
      if (search) {
        const hay = `${d.referenceNumber} ${d.recipientName} ${d.documentTitle} ${d.documentType}`.toLowerCase()
        if (!hay.includes(search)) return false
      }
      return true
    })

    return NextResponse.json({
      success: true,
      data: { summary, documents: filtered },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load documents." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}

export async function POST(req: NextRequest) {
  let adminEmail = "admin"
  try {
    const session = await SessionService.requireAdmin()
    adminEmail = session?.email || session?.id || "admin"
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  let parsed
  try {
    const body = await req.json()
    parsed = createDocSchema.parse(body)
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.issues?.[0]?.message || "Invalid input." },
      { status: 400 }
    )
  }

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const result = await sql.begin(async (tx) => {
      let referenceNumber = (parsed.customReferenceNumber || "").trim()
      if (!referenceNumber) {
        const year2 = parsed.issueDate.slice(2, 4)
        const [seqRow] = await tx`
          INSERT INTO document_sequences (year_2digit, last_seq, updated_at)
          VALUES (${year2}, 1, now())
          ON CONFLICT (year_2digit) DO UPDATE
            SET last_seq = document_sequences.last_seq + 1,
                updated_at = now()
          RETURNING last_seq
        `
        const seqNum = String(seqRow.last_seq).padStart(3, "0")
        referenceNumber = `XIN/${year2}/${seqNum}`
      }

      const rawToken = generateVerificationToken()
      const tokenHash = hashVerificationToken(rawToken)
      const tokenEncrypted = encryptVerificationToken(rawToken)

      const [doc] = await tx`
        INSERT INTO documents (
          reference_number,
          verification_token_hash,
          verification_token_encrypted,
          document_title,
          document_type,
          recipient_name,
          issuing_organization,
          issued_by,
          issue_date,
          expiry_date,
          status,
          access_mode,
          recipient_name_visible,
          allow_download,
          internal_notes,
          public_remarks,
          created_by
        ) VALUES (
          ${referenceNumber},
          ${tokenHash},
          ${tokenEncrypted},
          ${parsed.documentTitle},
          ${parsed.documentType},
          ${parsed.recipientName},
          ${parsed.issuingOrganization},
          ${parsed.issuedBy || null},
          ${parsed.issueDate},
          ${parsed.expiryDate || null},
          'draft',
          ${parsed.accessMode},
          ${parsed.recipientNameVisible},
          ${parsed.allowDownload},
          ${parsed.internalNotes || null},
          ${parsed.publicRemarks || null},
          ${adminEmail}
        )
        RETURNING *
      `

      await tx`
        INSERT INTO document_audit_logs (
          document_id, action, performed_by, previous_status, new_status, metadata
        ) VALUES (
          ${doc.id}, 'created', ${adminEmail}, NULL, 'draft',
          ${tx.json({ referenceNumber, documentType: parsed.documentType })}
        )
      `

      return { doc, verificationUrl: buildVerificationUrl(rawToken) }
    })

    return NextResponse.json({
      success: true,
      data: {
        id: String(result.doc.id),
        referenceNumber: String(result.doc.reference_number),
        status: String(result.doc.status),
        verificationUrl: result.verificationUrl,
      },
    })
  } catch (err: any) {
    if (err?.code === "23505") {
      return NextResponse.json(
        { success: false, error: "A document with this reference number already exists." },
        { status: 409 }
      )
    }
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to create document." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}
