import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import crypto from "crypto"
import { SessionService } from "@/services/session.service"
import { MAX_PDF_FILE_SIZE_BYTES } from "@/lib/documents/constants"
import { isValidPdfSignature, sha256Buffer } from "@/lib/documents/crypto"
import { deletePdfFromStorage, uploadPdfToStorage } from "@/lib/documents/storage"

export const dynamic = "force-dynamic"

export async function POST(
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
          error:
            "Active or issued documents cannot have their PDF replaced. Revoke or supersede this document and issue a new one.",
        },
        { status: 400 }
      )
    }

    const formData = await req.formData()
    const file = formData.get("file")
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ success: false, error: "No PDF file provided." }, { status: 400 })
    }

    if (file.type && file.type !== "application/pdf") {
      return NextResponse.json(
        { success: false, error: "Only PDF files (application/pdf) are accepted." },
        { status: 400 }
      )
    }

    if (file.size === 0 || file.size > MAX_PDF_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: `File size must be between 1 byte and ${Math.round(
            MAX_PDF_FILE_SIZE_BYTES / (1024 * 1024)
          )} MB.`,
        },
        { status: 400 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    if (!isValidPdfSignature(buffer)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid PDF file signature. The uploaded file is not a valid PDF document.",
        },
        { status: 400 }
      )
    }

    const sha256 = sha256Buffer(buffer)
    const storagePath = `${id}/${crypto.randomUUID()}.pdf`
    const originalFileName = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 180) || "document.pdf"

    await uploadPdfToStorage(storagePath, buffer)

    if (existing.file_path) {
      await deletePdfFromStorage(String(existing.file_path))
    }

    await sql.begin(async (tx) => {
      await tx`
        UPDATE documents
        SET file_path = ${storagePath},
            original_file_name = ${originalFileName},
            file_size = ${buffer.length},
            file_sha256 = ${sha256},
            file_uploaded_at = now()
        WHERE id = ${id}
      `
      await tx`
        INSERT INTO document_audit_logs (
          document_id, action, performed_by, previous_status, new_status, metadata
        ) VALUES (
          ${id},
          ${existing.file_path ? "pdf_replaced" : "pdf_uploaded"},
          ${adminEmail},
          'draft',
          'draft',
          ${tx.json({ originalFileName, fileSize: buffer.length, sha256 })}
        )
      `
    })

    return NextResponse.json({
      success: true,
      data: {
        originalFileName,
        fileSize: buffer.length,
        fileSha256: sha256,
        fileUploadedAt: new Date().toISOString(),
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to upload PDF." },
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
  let adminEmail = "admin"
  try {
    const session = await SessionService.requireAdmin()
    adminEmail = session?.email || session?.id || "admin"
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
        { success: false, error: "Cannot remove PDF from an issued document." },
        { status: 400 }
      )
    }
    if (existing.file_path) {
      await deletePdfFromStorage(String(existing.file_path))
    }
    await sql.begin(async (tx) => {
      await tx`
        UPDATE documents
        SET file_path = NULL,
            original_file_name = NULL,
            file_size = NULL,
            file_sha256 = NULL,
            file_uploaded_at = NULL
        WHERE id = ${id}
      `
      await tx`
        INSERT INTO document_audit_logs (
          document_id, action, performed_by, previous_status, new_status
        ) VALUES (${id}, 'pdf_removed', ${adminEmail}, 'draft', 'draft')
      `
    })
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to remove PDF." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}
