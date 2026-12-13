import { NextResponse } from "next/server"
import { SessionService } from "@/services/session.service"
import { DarazService } from "@/services/daraz.service"

export const dynamic = "force-dynamic"

/**
 * GET /api/admin/daraz/submissions
 * Stable, deployment-invariant endpoint to fetch latest Daraz product submissions.
 */
export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  try {
    const data = await DarazService.getRecentSubmissions(50)
    return NextResponse.json(
      { success: true, data },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to load product submissions." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
