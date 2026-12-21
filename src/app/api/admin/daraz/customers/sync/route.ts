import { NextResponse } from "next/server"
import { SessionService } from "@/services/session.service"
import {
  acquireStage2SyncLock,
  releaseStage2SyncLock,
  runStage2SyncToDb,
} from "@/lib/daraz/stage2-sync"

export const dynamic = "force-dynamic"

/**
 * POST /api/admin/daraz/customers/sync
 * Manual Live Sync endpoint protected by admin auth and shared DB-backed concurrency lock.
 */
export async function POST() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const locked = await acquireStage2SyncLock()
  if (!locked) {
    return NextResponse.json(
      { success: false, error: "A Stage 2 sync is already running. Please wait." },
      { status: 409 }
    )
  }

  try {
    const result = await runStage2SyncToDb()
    await releaseStage2SyncLock("SUCCESS")
    return NextResponse.json({ success: true, ...result }, { headers: { "Cache-Control": "no-store" } })
  } catch (err: any) {
    await releaseStage2SyncLock("FAILED", err?.message)
    return NextResponse.json(
      { success: false, error: err?.message || "Live sync failed." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
