import { NextRequest, NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { SessionService } from "@/services/session.service"
import { DarazQueueService } from "@/services/daraz-queue.service"

export const dynamic = "force-dynamic"

/**
 * POST /api/admin/daraz/ingest
 * Stable, deployment-invariant Route Handler for Web Folder product ingestion.
 * Prevents Next.js Server Action ID skew errors when an admin tab remains open across deploys.
 */
export async function POST(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 })
  }

  if (!body?.folderName || !body?.markdownContent || !Array.isArray(body?.images)) {
    return NextResponse.json(
      { success: false, error: "Missing required folderName, markdownContent, or images array." },
      { status: 400 }
    )
  }

  try {
    const result = await DarazQueueService.ingestWebFolder(body)
    try {
      revalidatePath("/admin/daraz")
    } catch {
      // Ignore revalidation errors outside render cycle
    }
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        folderName: body.folderName,
        error: err.message || "Failed to process folder.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
