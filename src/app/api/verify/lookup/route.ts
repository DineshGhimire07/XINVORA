import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import { getEffectiveDocumentStatus } from "@/lib/documents/constants"

export const dynamic = "force-dynamic"

const HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
}

/**
 * POST /api/verify/lookup
 * Manual reference-number verification returns limited issuance status only.
 * Never exposes the original PDF, private metadata, or recipient name via a predictable reference number.
 */
export async function POST(req: NextRequest) {
  let ref = ""
  try {
    const body = await req.json()
    ref = String(body.referenceNumber || "").trim()
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request." },
      { status: 400, headers: HEADERS }
    )
  }

  if (!ref || ref.length < 3 || ref.length > 80) {
    return NextResponse.json(
      { success: false, error: "Please enter a valid reference number." },
      { status: 400, headers: HEADERS }
    )
  }

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [doc] = await sql`
      SELECT
        reference_number,
        document_type,
        issuing_organization,
        issue_date,
        expiry_date,
        status
      FROM documents
      WHERE LOWER(reference_number) = LOWER(${ref})
      LIMIT 1
    `

    if (!doc) {
      return NextResponse.json(
        {
          success: true,
          found: false,
          message: "No issuance record matches this reference number.",
        },
        { headers: HEADERS }
      )
    }

    const effectiveStatus = getEffectiveDocumentStatus(doc.status, doc.expiry_date)
    return NextResponse.json(
      {
        success: true,
        found: true,
        data: {
          referenceNumber: String(doc.reference_number),
          documentType: String(doc.document_type),
          issuingOrganization: String(doc.issuing_organization),
          issueDate: doc.issue_date ? String(doc.issue_date).slice(0, 10) : null,
          expiryDate: doc.expiry_date ? String(doc.expiry_date).slice(0, 10) : null,
          status: effectiveStatus,
          note: "To view the original signed PDF, scan the secure QR code printed on the official document.",
        },
      },
      { headers: HEADERS }
    )
  } catch {
    return NextResponse.json(
      { success: false, error: "Verification lookup is temporarily unavailable." },
      { status: 500, headers: HEADERS }
    )
  } finally {
    await sql.end()
  }
}
