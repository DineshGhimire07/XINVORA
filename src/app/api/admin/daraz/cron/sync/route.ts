import { NextRequest, NextResponse } from "next/server"
import {
  acquireStage2SyncLock,
  releaseStage2SyncLock,
  runStage2SyncToDb,
} from "@/lib/daraz/stage2-sync"

export const dynamic = "force-dynamic"

/**
 * GET /api/admin/daraz/cron/sync
 * Triggered hourly by GitHub Actions (.github/workflows/daraz-hourly-sync.yml).
 * Protected by CRON_SECRET Bearer token and shared DB-backed concurrency lock.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return NextResponse.json(
      { success: false, error: "CRON_SECRET is not configured." },
      { status: 503 }
    )
  }

  const authHeader = req.headers.get("authorization") || ""
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const locked = await acquireStage2SyncLock()
  if (!locked) {
    return NextResponse.json(
      { success: false, error: "A Stage 2 sync is already running." },
      { status: 409 }
    )
  }

  try {
    const result = await runStage2SyncToDb()
    await releaseStage2SyncLock("SUCCESS")
    return NextResponse.json({ success: true, ...result })
  } catch (err: any) {
    await releaseStage2SyncLock("FAILED", err?.message)
    return NextResponse.json(
      { success: false, error: err?.message || "Scheduled sync failed." },
      { status: 500 }
    )
  }
}
