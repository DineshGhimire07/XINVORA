import { db } from "@/db"
import { darazQueueJobs, type darazJobStatusEnum } from "@/db/schema"
import { eq, desc, and } from "drizzle-orm"
import { parseListingMarkdown } from "@/lib/daraz/markdown-parser"
import { DarazService } from "./daraz.service"
import { mapParsedListingToDarazInput } from "@/lib/daraz/payload-builder"

export interface QueueJobInput {
  localProductId: string
  folderPath: string
  metadata?: any
}

export class DarazQueueService {
  /**
   * Initializes a batch of product folders in the durable queue
   */
  public static async createBatch(batchId: string, items: QueueJobInput[]) {
    if (items.length === 0) return []

    const inserted = await db
      .insert(darazQueueJobs)
      .values(
        items.map((item) => ({
          batchId,
          localProductId: item.localProductId,
          folderPath: item.folderPath,
          status: "PENDING" as const,
          currentStep: "QUEUED",
          progressPercent: 0,
          metadata: item.metadata || {},
        }))
      )
      .returning()

    return inserted
  }

  /**
   * Retrieves summary and job list for a batch
   */
  public static async getBatchStatus(batchId: string) {
    const jobs = await db
      .select()
      .from(darazQueueJobs)
      .where(eq(darazQueueJobs.batchId, batchId))
      .orderBy(desc(darazQueueJobs.createdAt))

    const total = jobs.length
    const completed = jobs.filter((j) => j.status === "COMPLETED").length
    const failed = jobs.filter((j) => j.status === "FAILED").length
    const pending = total - completed - failed

    return {
      batchId,
      total,
      completed,
      failed,
      pending,
      jobs,
    }
  }

  /**
   * Updates state of a queue job
   */
  public static async updateJobState(
    jobId: string,
    status: (typeof darazJobStatusEnum.enumValues)[number],
    currentStep: string,
    progressPercent: number,
    errorMessage?: string
  ) {
    await db
      .update(darazQueueJobs)
      .set({
        status,
        currentStep,
        progressPercent,
        errorMessage: errorMessage || null,
        updatedAt: new Date(),
      })
      .where(eq(darazQueueJobs.id, jobId))
  }

  /**
   * Processes a single product folder end-to-end:
   * 1. Parse listing.md
   * 2. Upload and cache images to Daraz CDN
   * 3. Submit listing to Daraz OpenAPI
   * 4. Update queue job status to COMPLETED (or FAILED)
   */
  public static async processProductFolder(
    jobId: string,
    files: {
      markdownContent: string
      images: Array<{ filename: string; buffer: Buffer }>
      sizeChartImage?: { filename: string; buffer: Buffer }
      whiteBgImage?: { filename: string; buffer: Buffer }
    }
  ): Promise<{ success: boolean; itemId?: string | number; error?: string }> {
    try {
      // 1. Parse listing.md
      await this.updateJobState(jobId, "READING_FOLDER", "Parsing listing.md", 15)
      const parsed = parseListingMarkdown(files.markdownContent)

      // 2. Validate essential fields
      await this.updateJobState(jobId, "VALIDATING", "Validating category schema", 30)
      if (!files.images || files.images.length === 0) {
        throw new Error(`Product folder has no image files (.jpg, .jpeg, .png). At least 1 image is required.`)
      }

      // 3. Upload & Deduplicate Images to Daraz CDN
      await this.updateJobState(jobId, "UPLOADING_IMAGES", "Uploading images to Daraz CDN", 50)
      const uploadedImageUrls: string[] = []

      for (let i = 0; i < files.images.length; i++) {
        const img = files.images[i]
        const uploaded = await DarazService.uploadAndCacheImage(img.buffer, img.filename)
        uploadedImageUrls.push(uploaded.url)
        const uploadProgress = 50 + Math.round(((i + 1) / files.images.length) * 20)
        await this.updateJobState(
          jobId,
          "UPLOADING_IMAGES",
          `Uploaded ${i + 1}/${files.images.length} images`,
          uploadProgress
        )
      }

      // Upload White Background Image (Photo 1 formatted 1:1 square on pure white background)
      let whiteBackgroundUrl: string | undefined
      if (files.whiteBgImage) {
        try {
          const uploadedWhiteBg = await DarazService.uploadAndCacheImage(
            files.whiteBgImage.buffer,
            files.whiteBgImage.filename
          )
          whiteBackgroundUrl = uploadedWhiteBg.url
        } catch (wbErr) {
          console.warn("Failed to upload client white background image:", wbErr)
        }
      } else if (files.images.length > 0) {
        // Fallback: dynamic import of sharp only if client did not supply whiteBgImage
        try {
          const sharpMod = await import("sharp").catch(() => null)
          if (sharpMod) {
            const sharp = sharpMod.default || sharpMod
            const squareBuf = await sharp(files.images[0].buffer)
              .resize(1000, 1000, {
                fit: "contain",
                background: { r: 255, g: 255, b: 255, alpha: 1 },
              })
              .jpeg({ quality: 90 })
              .toBuffer()
            const cleanName = files.images[0].filename.replace(/\.[^/.]+$/, "")
            const uploadedWhiteBg = await DarazService.uploadAndCacheImage(
              squareBuf,
              `white_bg_${cleanName}.jpg`
            )
            whiteBackgroundUrl = uploadedWhiteBg.url
          }
        } catch (sharpErr) {
          console.warn("Failed to generate square white background image:", sharpErr)
        }
      }

      // Upload Size Chart image if provided (Area 1, 2, and 3)
      let sizeChartCdnUrl: string | undefined
      if (files.sizeChartImage) {
        try {
          const cleanName = files.sizeChartImage.filename.replace(/\.[^/.]+$/, "")
          const uploadedChart = await DarazService.uploadAndCacheImage(
            files.sizeChartImage.buffer,
            `size_chart_${cleanName}.jpg`
          )
          sizeChartCdnUrl = uploadedChart.url

          // Area 3: Placed at the very end of PDP gallery photos (after common guide images)
          if (uploadedImageUrls.length >= 8) {
            uploadedImageUrls[7] = sizeChartCdnUrl
          } else {
            uploadedImageUrls.push(sizeChartCdnUrl)
          }
        } catch (chartErr) {
          console.warn("Failed to upload size chart image:", chartErr)
        }
      }

      // 4. Submit listing to Daraz OpenAPI using live schema-driven routing
      await this.updateJobState(jobId, "SUBMITTING_LISTING", "Submitting to Daraz OpenAPI", 85)

      const attrResult = await DarazService.getCategoryAttributes(parsed.categoryId)
      const rawAttrs = (attrResult.attributes as any[]) || []

      const listingInput = mapParsedListingToDarazInput(parsed, rawAttrs, {
        images: uploadedImageUrls,
        whiteBackgroundImage: whiteBackgroundUrl,
        sizeChartCdnUrl,
      })

      const submitRes = await DarazService.submitProduct(listingInput, parsed.productId)

      // 5. Success
      await this.updateJobState(jobId, "COMPLETED", `Listed (Item ID: ${submitRes.itemId})`, 100)
      return { success: true, itemId: submitRes.itemId }
    } catch (err: any) {
      const errMsg = err.message || "Failed to process product folder."
      await this.updateJobState(jobId, "FAILED", "Error", 100, errMsg)
      return { success: false, error: errMsg }
    }
  }

  /**
   * Shared web folder ingestion entrypoint used by both Route Handlers and Server Actions.
   */
  public static async ingestWebFolder(item: {
    folderName: string
    markdownContent: string
    images: Array<{ filename: string; base64: string }>
    commonImages?: Array<{ filename: string; base64: string }>
    sizeChartImage?: { filename: string; base64: string }
    whiteBgImage?: { filename: string; base64: string }
  }): Promise<{
    success: boolean
    folderName: string
    itemId?: string | number
    error?: string
  }> {
    const batchId = `WEB_${new Date().toISOString().slice(0, 10)}_${Date.now().toString().slice(-4)}`
    const parsed = parseListingMarkdown(item.markdownContent)

    const [job] = await this.createBatch(batchId, [
      {
        localProductId: parsed.productId || item.folderName,
        folderPath: item.folderName,
        metadata: { title: parsed.title, sellerSku: parsed.sellerSku },
      },
    ])

    const combinedImages = [
      ...item.images,
      ...(item.commonImages || []),
    ]

    const maxPrimaryImages = item.sizeChartImage ? 7 : 8
    const imagePayloads = combinedImages.slice(0, maxPrimaryImages).map((img) => ({
      filename: img.filename,
      buffer: Buffer.from(img.base64, "base64"),
    }))

    const sizeChartPayload = item.sizeChartImage
      ? {
          filename: item.sizeChartImage.filename,
          buffer: Buffer.from(item.sizeChartImage.base64, "base64"),
        }
      : undefined

    const whiteBgPayload = item.whiteBgImage
      ? {
          filename: item.whiteBgImage.filename,
          buffer: Buffer.from(item.whiteBgImage.base64, "base64"),
        }
      : undefined

    const processRes = await this.processProductFolder(job.id, {
      markdownContent: item.markdownContent,
      images: imagePayloads,
      sizeChartImage: sizeChartPayload,
      whiteBgImage: whiteBgPayload,
    })

    return {
      success: processRes.success,
      folderName: item.folderName,
      itemId: processRes.itemId,
      error: processRes.error,
    }
  }
}
