import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { SessionService } from "@/services/session.service"
import { DarazStockSyncService } from "@/services/daraz-stock-sync.service"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * POST /api/admin/daraz/sync
 * Stable, deployment-invariant Route Handler for syncing Daraz inventory and newly added products.
 */
export async function POST() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  try {
    const data = await DarazStockSyncService.syncBatchStockFromDaraz()
    try {
      revalidatePath("/admin/products")
      revalidatePath("/admin/inventory")
      revalidatePath("/admin/daraz")
      revalidatePath("/admin/daraz/inventory")
    } catch {
      // Ignore revalidation errors outside render cycle
    }
    return NextResponse.json(
      { success: true, data },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to synchronize stock from Daraz" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
