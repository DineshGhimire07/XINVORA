import crypto from "crypto"
import fs from "fs"
import path from "path"
import os from "os"
import { execFile } from "child_process"
import { promisify } from "util"
import { NextRequest, NextResponse } from "next/server"
import { SessionService } from "@/services/session.service"
import { DarazClient } from "@/lib/daraz/client"
import { DarazService } from "@/services/daraz.service"
import {
  buildListingMarkdown,
  sanitizeFolderName,
  type DarazExportProduct,
} from "@/lib/daraz/markdown-generator"

export const dynamic = "force-dynamic"

const execFileAsync = promisify(execFile)
const EXPORT_BASE_DIR = path.join(os.tmpdir(), "xinvora-daraz-exports")
const ALLOWED_IMAGE_HOST_SUFFIXES = [
  "daraz.com.np",
  "daraz.pk",
  "daraz.com.bd",
  "daraz.lk",
  "slatic.net",
  "alicdn.com",
]

interface ExportJobState {
  jobId: string
  status: "RUNNING" | "ZIPPING" | "READY" | "FAILED"
  total: number
  processed: number
  currentProduct: string
  succeeded: number
  incomplete: number
  failed: number
  imagesDownloaded: number
  zipPath?: string
  zipSize?: number
  error?: string
  createdAt: string
  finishedAt?: string
}

const globalJobs = globalThis as unknown as {
  __xinvoraExportJobs?: Map<string, ExportJobState>
  __xinvoraActiveExportJobId?: string | null
}
if (!globalJobs.__xinvoraExportJobs) {
  globalJobs.__xinvoraExportJobs = new Map()
}
const jobs = globalJobs.__xinvoraExportJobs

function isAllowedImageUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== "https:" && u.protocol !== "http:") return false
    const host = u.hostname.toLowerCase()
    return ALLOWED_IMAGE_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))
  } catch {
    return false
  }
}

function getExtensionFromUrlOrType(url: string, contentType: string | null): string {
  const ct = (contentType || "").toLowerCase()
  if (ct.includes("png")) return "png"
  if (ct.includes("webp")) return "webp"
  if (ct.includes("gif")) return "gif"
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg"
  const pathExt = url.split("?")[0].split(".").pop()?.toLowerCase()
  if (pathExt && ["jpg", "jpeg", "png", "webp", "gif"].includes(pathExt)) {
    return pathExt === "jpeg" ? "jpg" : pathExt
  }
  return "jpg"
}

async function fetchImageWithRetry(url: string, maxRetries = 2): Promise<{ buffer: Buffer; ext: string }> {
  let attempt = 0
  while (true) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const arrayBuf = await res.arrayBuffer()
      if (arrayBuf.byteLength === 0) throw new Error("Empty image response")
      const ext = getExtensionFromUrlOrType(url, res.headers.get("content-type"))
      return { buffer: Buffer.from(arrayBuf), ext }
    } catch (err: any) {
      attempt++
      if (attempt > maxRetries) throw err
      await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt - 1)))
    }
  }
}

function csvEscape(v: any): string {
  if (v === null || v === undefined) return ""
  const s = String(v)
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

function cleanupOldExports() {
  try {
    if (!fs.existsSync(EXPORT_BASE_DIR)) return
    const cutoff = Date.now() - 2 * 60 * 60 * 1000 // 2 hours
    for (const entry of fs.readdirSync(EXPORT_BASE_DIR)) {
      const full = path.join(EXPORT_BASE_DIR, entry)
      const stat = fs.statSync(full)
      if (stat.mtimeMs < cutoff) {
        fs.rmSync(full, { recursive: true, force: true })
        jobs.delete(entry)
      }
    }
  } catch {
    // non-fatal
  }
}

async function runDiskExportJob(job: ExportJobState, itemIds: string[]) {
  const workDir = path.join(EXPORT_BASE_DIR, job.jobId)
  const rootDir = path.join(workDir, "XINVORA_Products")
  const zipPath = path.join(workDir, `XINVORA_Products_${new Date().toISOString().slice(0, 10)}.zip`)

  try {
    fs.mkdirSync(rootDir, { recursive: true })
    const client = new DarazClient()
    const token = await DarazService.getValidAccessToken()

    const usedFolderPaths = new Set<string>()
    const manifestProducts: any[] = []
    const categoryCounts: Record<string, number> = {}
    const summaryRows: string[] = [
      "item_id,title,seller_sku,category_id,broad_category,status,available_stock,price,special_price,images_downloaded,export_status",
    ]

    for (const itemId of itemIds) {
      job.currentProduct = itemId
      try {
        const detailRes = await client.getItem(itemId, token)
        const product: DarazExportProduct | undefined = detailRes?.data
        if (!product) {
          job.failed++
          manifestProducts.push({ itemId, status: "FAILED", error: "Empty product response from Daraz." })
          job.processed++
          continue
        }

        const { markdown, broadCategory, isMultiVariant } = buildListingMarkdown(product)
        const title = String(product.attributes?.name || `Product_${itemId}`)
        job.currentProduct = `${title.slice(0, 45)} (${itemId})`

        const baseFolderName = sanitizeFolderName(title, 55)
        let folderPath = `${broadCategory}/${baseFolderName}`
        if (usedFolderPaths.has(folderPath.toLowerCase())) {
          folderPath = `${broadCategory}/${baseFolderName}_${itemId}`
        }
        usedFolderPaths.add(folderPath.toLowerCase())

        const productDir = path.join(rootDir, folderPath)
        fs.mkdirSync(productDir, { recursive: true })
        fs.writeFileSync(path.join(productDir, "listing.md"), markdown, "utf8")

        if (isMultiVariant) {
          fs.writeFileSync(
            path.join(productDir, "variants.json"),
            JSON.stringify(product.skus || [], null, 2),
            "utf8"
          )
        }

        const imageUrls: string[] = []
        const seenUrls = new Set<string>()
        for (const u of product.images || []) {
          if (u && !seenUrls.has(u)) {
            seenUrls.add(u)
            imageUrls.push(u)
          }
        }
        for (const s of product.skus || []) {
          for (const u of s.Images || []) {
            if (u && !seenUrls.has(u)) {
              seenUrls.add(u)
              imageUrls.push(u)
            }
          }
        }

        let downloadedForProduct = 0
        const failedImages: Array<{ url: string; error: string }> = []

        for (let idx = 0; idx < imageUrls.length; idx++) {
          const imgUrl = imageUrls[idx]
          if (!isAllowedImageUrl(imgUrl)) {
            failedImages.push({ url: imgUrl, error: "Blocked disallowed image host." })
            continue
          }
          try {
            const { buffer, ext } = await fetchImageWithRetry(imgUrl)
            const seq = String(idx + 1).padStart(2, "0")
            fs.writeFileSync(path.join(productDir, `${seq}_image.${ext}`), buffer)
            downloadedForProduct++
            job.imagesDownloaded++
          } catch (imgErr: any) {
            failedImages.push({ url: imgUrl, error: imgErr?.message || "Download failed" })
          }
        }

        const exportStatus = failedImages.length === 0 ? "COMPLETED" : "INCOMPLETE"
        if (exportStatus === "COMPLETED") job.succeeded++
        else job.incomplete++

        categoryCounts[broadCategory] = (categoryCounts[broadCategory] || 0) + 1
        manifestProducts.push({
          itemId,
          folderPath: `XINVORA_Products/${folderPath}`,
          broadCategory,
          status: exportStatus,
          isMultiVariant,
          variantCount: (product.skus || []).length,
          imagesTotal: imageUrls.length,
          imagesDownloaded: downloadedForProduct,
          failedImages,
        })

        const sku0 = (product.skus || [])[0] || {}
        const avail =
          sku0.Available !== undefined && sku0.Available !== null
            ? sku0.Available
            : sku0.quantity ?? ""
        summaryRows.push(
          [
            itemId,
            csvEscape(title),
            csvEscape(sku0.SellerSku || ""),
            product.primary_category ?? "",
            broadCategory,
            product.status || "",
            avail,
            sku0.price ?? "",
            sku0.special_price ?? "",
            downloadedForProduct,
            exportStatus,
          ].join(",")
        )
      } catch (err: any) {
        job.failed++
        manifestProducts.push({
          itemId,
          status: "FAILED",
          error: err?.message || "Failed to fetch product detail.",
        })
      }
      job.processed++
    }

    fs.writeFileSync(
      path.join(workDir, "export_manifest.json"),
      JSON.stringify(
        {
          exportTimestamp: new Date().toISOString(),
          selectedCount: itemIds.length,
          succeededCount: job.succeeded,
          incompleteCount: job.incomplete,
          failedCount: job.failed,
          totalImagesDownloaded: job.imagesDownloaded,
          categoryCounts,
          products: manifestProducts,
        },
        null,
        2
      ),
      "utf8"
    )
    fs.writeFileSync(path.join(workDir, "inventory_summary.csv"), summaryRows.join("\n"), "utf8")

    job.status = "ZIPPING"
    job.currentProduct = "Finalizing ZIP archive on disk..."
    await execFileAsync("zip", ["-r", "-0", "-q", zipPath, "XINVORA_Products", "export_manifest.json", "inventory_summary.csv"], {
      cwd: workDir,
    })

    const stat = fs.statSync(zipPath)
    job.zipPath = zipPath
    job.zipSize = stat.size
    job.status = "READY"
    job.finishedAt = new Date().toISOString()
    job.currentProduct = "Ready to download"
  } catch (err: any) {
    job.status = "FAILED"
    job.error = err?.message || "Export job failed."
    job.finishedAt = new Date().toISOString()
  } finally {
    if (globalJobs.__xinvoraActiveExportJobId === job.jobId) {
      globalJobs.__xinvoraActiveExportJobId = null
    }
  }
}

/**
 * POST /api/admin/daraz/inventory/export
 * Starts a disk-based background ZIP export job and returns { jobId } immediately.
 */
export async function POST(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  cleanupOldExports()

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 })
  }

  const rawIds: unknown = body?.itemIds
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return NextResponse.json({ success: false, error: "No product IDs selected." }, { status: 400 })
  }

  const itemIds = [...new Set(rawIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))]
  if (itemIds.length === 0) {
    return NextResponse.json({ success: false, error: "No valid numeric Daraz item IDs provided." }, { status: 400 })
  }

  // Prevent duplicate concurrent export jobs
  if (globalJobs.__xinvoraActiveExportJobId) {
    const active = jobs.get(globalJobs.__xinvoraActiveExportJobId)
    if (active && (active.status === "RUNNING" || active.status === "ZIPPING")) {
      return NextResponse.json(
        { success: false, error: "An export job is already running. Please wait for it to finish." },
        { status: 409 }
      )
    }
  }

  const jobId = crypto.randomUUID()
  const job: ExportJobState = {
    jobId,
    status: "RUNNING",
    total: itemIds.length,
    processed: 0,
    currentProduct: "Starting export...",
    succeeded: 0,
    incomplete: 0,
    failed: 0,
    imagesDownloaded: 0,
    createdAt: new Date().toISOString(),
  }
  jobs.set(jobId, job)
  globalJobs.__xinvoraActiveExportJobId = jobId

  // Fire-and-forget background job writing directly to disk
  void runDiskExportJob(job, itemIds)

  return NextResponse.json({ success: true, jobId, total: itemIds.length }, { status: 202 })
}

/**
 * GET /api/admin/daraz/inventory/export?jobId=...(&download=1)
 * Returns live progress JSON, or streams the finalized ZIP directly from disk when download=1.
 */
export async function GET(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const jobId = req.nextUrl.searchParams.get("jobId") || ""
  const job = jobs.get(jobId)
  if (!job) {
    return NextResponse.json({ success: false, error: "Export job not found." }, { status: 404 })
  }

  if (req.nextUrl.searchParams.get("download") === "1") {
    if (job.status !== "READY" || !job.zipPath || !fs.existsSync(job.zipPath)) {
      return NextResponse.json({ success: false, error: "Export ZIP is not ready." }, { status: 409 })
    }
    const zipPath = job.zipPath
    const size = fs.statSync(zipPath).size
    const fileStream = fs.createReadStream(zipPath)
    const webStream = new ReadableStream({
      start(controller) {
        fileStream.on("data", (chunk) => controller.enqueue(chunk))
        fileStream.on("end", () => controller.close())
        fileStream.on("error", (err) => controller.error(err))
      },
      cancel() {
        fileStream.destroy()
      },
    })

    const fileName = path.basename(zipPath)
    return new NextResponse(webStream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(size),
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    })
  }

  return NextResponse.json(
    {
      success: true,
      job: {
        jobId: job.jobId,
        status: job.status,
        total: job.total,
        processed: job.processed,
        currentProduct: job.currentProduct,
        succeeded: job.succeeded,
        incomplete: job.incomplete,
        failed: job.failed,
        imagesDownloaded: job.imagesDownloaded,
        zipSize: job.zipSize,
        error: job.error,
        createdAt: job.createdAt,
        finishedAt: job.finishedAt,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}
