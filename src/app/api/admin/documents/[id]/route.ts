import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"
import { buildVerificationUrl, getEffectiveDocumentStatus } from "@/lib/documents/constants"
import { decryptVerificationToken } from "@/lib/documents/crypto"
import { deletePdfFromStorage } from "@/lib/documents/storage"

export const dynamic = "force-dynamic"

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [docs, verificationLogs, auditLogs] = await Promise.all([
      sql`SELECT * FROM documents WHERE id = ${id} LIMIT 1`,
      sql`
        SELECT id, event_type, created_at, anonymized_session_id
        FROM document_verification_logs
        WHERE document_id = ${id}
        ORDER BY created_at DESC
        LIMIT 100
      `,
      sql`
        SELECT id, action, performed_by, previous_status, new_status, metadata, created_at
        FROM document_audit_logs
        WHERE document_id = ${id}
        ORDER BY created_at DESC
        LIMIT 100
      `,
    ])

    const d = docs[0]
    if (!d) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 })
    }

    let verificationUrl = ""
    try {
      verificationUrl = buildVerificationUrl(
        decryptVerificationToken(String(d.verification_token_encrypted))
      )
    } catch {
      verificationUrl = ""
    }

    return NextResponse.json({
      success: true,
      data: {
        document: {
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
          effectiveStatus: getEffectiveDocumentStatus(d.status, d.expiry_date),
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
          createdAt: new Date(d.created_at).toISOString(),
          activatedBy: d.activated_by ? String(d.activated_by) : null,
          activatedAt: d.activated_at ? new Date(d.activated_at).toISOString() : null,
          revokedBy: d.revoked_by ? String(d.revoked_by) : null,
          revokedAt: d.revoked_at ? new Date(d.revoked_at).toISOString() : null,
          revocationReason: d.revocation_reason ? String(d.revocation_reason) : null,
          supersededBy: d.superseded_by ? String(d.superseded_by) : null,
        },
        verificationLogs: verificationLogs.map((l: any) => ({
          id: String(l.id),
          eventType: String(l.event_type),
          createdAt: new Date(l.created_at).toISOString(),
          sessionId: l.anonymized_session_id ? String(l.anonymized_session_id) : null,
        })),
        auditLogs: auditLogs.map((a: any) => ({
          id: String(a.id),
          action: String(a.action),
          performedBy: a.performed_by ? String(a.performed_by) : null,
          previousStatus: a.previous_status ? String(a.previous_status) : null,
          newStatus: a.new_status ? String(a.new_status) : null,
          createdAt: new Date(a.created_at).toISOString(),
        })),
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load document." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  let adminEmail = "admin"
  try {
    const session = await SessionService.requireAdmin()
    adminEmail = session?.email || session?.id || "admin"
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const body = await req.json()
  const action = String(body.action || "update_metadata")

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [existing] = await sql`SELECT * FROM documents WHERE id = ${id} LIMIT 1`
    if (!existing) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 })
    }

    if (action === "activate") {
      if (existing.status !== "draft") {
        return NextResponse.json(
          { success: false, error: "Only Draft documents can be activated." },
          { status: 400 }
        )
      }
      if (!existing.file_path || !existing.file_sha256) {
        return NextResponse.json(
          { success: false, error: "Upload the original signed PDF before activating." },
          { status: 400 }
        )
      }
      if (!body.confirmed) {
        return NextResponse.json(
          { success: false, error: "Explicit administrator confirmation is required." },
          { status: 400 }
        )
      }

      await sql.begin(async (tx) => {
        await tx`
          UPDATE documents
          SET status = 'active',
              activated_by = ${adminEmail},
              activated_at = now()
          WHERE id = ${id}
        `
        await tx`
          INSERT INTO document_audit_logs (
            document_id, action, performed_by, previous_status, new_status
          ) VALUES (${id}, 'activated', ${adminEmail}, 'draft', 'active')
        `
      })
      return NextResponse.json({ success: true, status: "active" })
    }

    if (action === "revoke") {
      if (existing.status === "revoked") {
        return NextResponse.json({ success: true, status: "revoked" })
      }
      const reason = String(body.reason || "").trim() || "Revoked by administrator"
      await sql.begin(async (tx) => {
        await tx`
          UPDATE documents
          SET status = 'revoked',
              revoked_by = ${adminEmail},
              revoked_at = now(),
              revocation_reason = ${reason}
          WHERE id = ${id}
        `
        await tx`
          INSERT INTO document_audit_logs (
            document_id, action, performed_by, previous_status, new_status, metadata
          ) VALUES (${id}, 'revoked', ${adminEmail}, ${existing.status}, 'revoked', ${tx.json({ reason })})
        `
      })
      return NextResponse.json({ success: true, status: "revoked" })
    }

    if (action === "supersede") {
      const supersededBy = body.supersededBy ? String(body.supersededBy).trim() : null
      await sql.begin(async (tx) => {
        await tx`
          UPDATE documents
          SET status = 'superseded',
              superseded_by = ${supersededBy}
          WHERE id = ${id}
        `
        await tx`
          INSERT INTO document_audit_logs (
            document_id, action, performed_by, previous_status, new_status, metadata
          ) VALUES (${id}, 'superseded', ${adminEmail}, ${existing.status}, 'superseded', ${tx.json({ supersededBy })})
        `
      })
      return NextResponse.json({ success: true, status: "superseded" })
    }

    // Default: update permitted metadata
    await sql.begin(async (tx) => {
      await tx`
        UPDATE documents
        SET
          document_title = COALESCE(${body.documentTitle ?? null}, document_title),
          recipient_name = COALESCE(${body.recipientName ?? null}, recipient_name),
          issuing_organization = COALESCE(${body.issuingOrganization ?? null}, issuing_organization),
          issued_by = ${body.issuedBy === undefined ? tx`issued_by` : body.issuedBy || null},
          expiry_date = ${body.expiryDate === undefined ? tx`expiry_date` : body.expiryDate || null},
          access_mode = COALESCE(${body.accessMode ?? null}, access_mode),
          recipient_name_visible = COALESCE(${body.recipientNameVisible ?? null}, recipient_name_visible),
          allow_download = COALESCE(${body.allowDownload ?? null}, allow_download),
          internal_notes = ${body.internalNotes === undefined ? tx`internal_notes` : body.internalNotes || null},
          public_remarks = ${body.publicRemarks === undefined ? tx`public_remarks` : body.publicRemarks || null}
        WHERE id = ${id}
      `
      await tx`
        INSERT INTO document_audit_logs (
          document_id, action, performed_by, previous_status, new_status
        ) VALUES (${id}, 'metadata_updated', ${adminEmail}, ${existing.status}, ${existing.status})
      `
    })

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to update document." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [existing] = await sql`SELECT status, file_path FROM documents WHERE id = ${id} LIMIT 1`
    if (!existing) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 })
    }
    if (existing.status !== "draft") {
      return NextResponse.json(
        {
          success: false,
          error: "Only unissued Draft documents can be deleted. Revoke or supersede issued documents instead.",
        },
        { status: 400 }
      )
    }
    if (existing.file_path) {
      await deletePdfFromStorage(String(existing.file_path))
    }
    await sql`DELETE FROM documents WHERE id = ${id}`
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to delete document." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}
