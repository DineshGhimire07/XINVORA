import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"
import { sha256Buffer } from "@/lib/documents/crypto"
import { downloadPdfFromStorage } from "@/lib/documents/storage"

export const dynamic = "force-dynamic"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await context.params
  const verifyOnly = req.nextUrl.searchParams.get("verify") === "1"
  const download = req.nextUrl.searchParams.get("download") === "1"

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [doc] = await sql`
      SELECT file_path, original_file_name, file_sha256
      FROM documents
      WHERE id = ${id}
      LIMIT 1
    `
    if (!doc || !doc.file_path) {
      return NextResponse.json({ success: false, error: "No PDF uploaded." }, { status: 404 })
    }

    const pdfBuffer = await downloadPdfFromStorage(String(doc.file_path))
    const actualHash = sha256Buffer(pdfBuffer)
    const intact = Boolean(doc.file_sha256) && actualHash === String(doc.file_sha256)

    if (verifyOnly) {
      return NextResponse.json({
        success: true,
        data: {
          intact,
          expectedSha256: doc.file_sha256 ? String(doc.file_sha256) : null,
          actualSha256: actualHash,
          note: "SHA-256 confirms file integrity against the originally uploaded PDF, not the independent truth of its contents.",
        },
      })
    }

    if (!intact) {
      return NextResponse.json(
        { success: false, error: "File integrity mismatch detected (SHA-256)." },
        { status: 409 }
      )
    }

    const safeName = String(doc.original_file_name || "document.pdf").replace(/[^\w.\- ]+/g, "_")
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
        "Referrer-Policy": "no-referrer",
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to fetch PDF." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}
