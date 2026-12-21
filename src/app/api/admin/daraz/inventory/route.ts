import { NextResponse } from "next/server"
import { SessionService } from "@/services/session.service"
import { DarazInventoryAuditService } from "@/services/daraz-inventory-audit.service"

export const dynamic = "force-dynamic"

/**
 * GET /api/admin/daraz/inventory
 * Returns complete read-only Daraz inventory snapshot (filter=all) with sales mapping & summary stats.
 */
export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  try {
    const snapshot = await DarazInventoryAuditService.fetchFullSnapshot(90)
    return NextResponse.json(
      { success: true, data: snapshot },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to fetch Daraz inventory." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
