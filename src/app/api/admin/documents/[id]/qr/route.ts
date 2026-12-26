import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"
import { buildVerificationUrl } from "@/lib/documents/constants"
import { decryptVerificationToken } from "@/lib/documents/crypto"
import { generateQrLabelSvg, generateQrPngBuffer, generateQrSvg } from "@/lib/documents/qr"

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
  const format = (req.nextUrl.searchParams.get("format") || "png").toLowerCase()
  const download = req.nextUrl.searchParams.get("download") !== "0"

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [doc] = await sql`
      SELECT reference_number, verification_token_encrypted
      FROM documents
      WHERE id = ${id}
      LIMIT 1
    `
    if (!doc) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 })
    }

    const token = decryptVerificationToken(String(doc.verification_token_encrypted))
    const verifyUrl = buildVerificationUrl(token)
    const safeRef = String(doc.reference_number).replace(/[^\w\-]+/g, "_")

    if (format === "svg") {
      const svg = await generateQrSvg(verifyUrl)
      return new NextResponse(svg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "private, no-store",
          ...(download
            ? { "Content-Disposition": `attachment; filename="QR_${safeRef}.svg"` }
            : {}),
        },
      })
    }

    if (format === "label") {
      const labelSvg = await generateQrLabelSvg(verifyUrl, String(doc.reference_number))
      return new NextResponse(labelSvg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "private, no-store",
          "Content-Disposition": `attachment; filename="QR_Label_${safeRef}.svg"`,
        },
      })
    }

    const png = await generateQrPngBuffer(verifyUrl, 1024)
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        ...(download
          ? { "Content-Disposition": `attachment; filename="QR_${safeRef}_1024px.png"` }
          : {}),
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to generate QR code." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}
