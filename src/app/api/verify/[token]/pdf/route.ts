import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import { getEffectiveDocumentStatus, isLikelyBotUserAgent } from "@/lib/documents/constants"
import {
  buildAnonymizedSessionId,
  hashVerificationToken,
  sha256Buffer,
} from "@/lib/documents/crypto"
import { downloadPdfFromStorage } from "@/lib/documents/storage"

export const dynamic = "force-dynamic"

const COMMON_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy": "frame-ancestors 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params
  if (!token || token.length < 16) {
    return NextResponse.json(
      { error: "Document not found." },
      { status: 404, headers: COMMON_HEADERS }
    )
  }

  const download = req.nextUrl.searchParams.get("download") === "1"
  const tokenHash = hashVerificationToken(token)
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })

  try {
    const [doc] = await sql`
      SELECT
        id,
        reference_number,
        status,
        expiry_date,
        access_mode,
        allow_download,
        file_path,
        original_file_name,
        file_sha256
      FROM documents
      WHERE verification_token_hash = ${tokenHash}
      LIMIT 1
    `

    if (!doc) {
      return NextResponse.json(
        { error: "Document not found." },
        { status: 404, headers: COMMON_HEADERS }
      )
    }

    const effectiveStatus = getEffectiveDocumentStatus(doc.status, doc.expiry_date)
    if (effectiveStatus !== "active") {
      return NextResponse.json(
        { error: "This document is not currently active for PDF access." },
        { status: 403, headers: COMMON_HEADERS }
      )
    }

    if (doc.access_mode !== "qr_link") {
      return NextResponse.json(
        { error: "PDF viewing is disabled for this verification-only document." },
        { status: 403, headers: COMMON_HEADERS }
      )
    }

    if (download && !doc.allow_download) {
      return NextResponse.json(
        { error: "Downloading is disabled for this document." },
        { status: 403, headers: COMMON_HEADERS }
      )
    }

    if (!doc.file_path || !doc.file_sha256) {
      return NextResponse.json(
        { error: "Document file unavailable." },
        { status: 404, headers: COMMON_HEADERS }
      )
    }

    const pdfBuffer = await downloadPdfFromStorage(String(doc.file_path))
    const actualSha = sha256Buffer(pdfBuffer)
    if (actualSha !== String(doc.file_sha256)) {
      return NextResponse.json(
        { error: "Document integrity check failed. Access blocked." },
        { status: 409, headers: COMMON_HEADERS }
      )
    }

    // Log anonymized view/download (skip obvious bots and subsequent range chunks)
    const rangeHeader = req.headers.get("range")
    const ua = req.headers.get("user-agent")
    if (!isLikelyBotUserAgent(ua) && (!rangeHeader || rangeHeader.startsWith("bytes=0-"))) {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null
      const sessionId = buildAnonymizedSessionId(ip, ua)
      await sql`
        INSERT INTO document_verification_logs (document_id, event_type, anonymized_session_id)
        VALUES (${doc.id}, ${download ? "pdf_download" : "pdf_view"}, ${sessionId})
      `.catch(() => {})
    }

    const safeRef = String(doc.reference_number).replace(/[^\w\-]+/g, "_")
    const fileName = `${safeRef}.pdf`
    const total = pdfBuffer.length

    if (rangeHeader && rangeHeader.startsWith("bytes=")) {
      const [startStr, endStr] = rangeHeader.replace("bytes=", "").split("-")
      const start = Math.max(0, Number.parseInt(startStr, 10) || 0)
      const end = endStr ? Math.min(total - 1, Number.parseInt(endStr, 10)) : total - 1
      if (start < total && end >= start) {
        const chunk = pdfBuffer.subarray(start, end + 1)
        return new NextResponse(new Uint8Array(chunk), {
          status: 206,
          headers: {
            ...COMMON_HEADERS,
            "Content-Type": "application/pdf",
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Content-Length": String(chunk.length),
            "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
          },
        })
      }
    }

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        ...COMMON_HEADERS,
        "Content-Type": "application/pdf",
        "Accept-Ranges": "bytes",
        "Content-Length": String(total),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      },
    })
  } catch {
    return NextResponse.json(
      { error: "Unable to load document." },
      { status: 500, headers: COMMON_HEADERS }
    )
  } finally {
    await sql.end()
  }
}
