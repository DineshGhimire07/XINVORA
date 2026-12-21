import { DarazClient } from "@/lib/daraz/client"
import { DarazService } from "@/services/daraz.service"
import { mapToBroadCategory, type BroadCategoryGroup } from "@/lib/daraz/category-groups"

export interface InventoryVariant {
  skuId: string
  sellerSku: string
  shopSku?: string
  status: string
  availableStock: number | null
  quantity: number | null
  stockSource: "Available" | "quantity" | "unknown"
  price: number
  specialPrice: number | null
  specialFromDate: string | null
  specialToDate: string | null
  colorFamily?: string
  size?: string
  images: string[]
}

export interface InventoryProductRecord {
  itemId: string
  primarySku: string
  variantCount: number
  title: string
  categoryId: string
  broadCategory: BroadCategoryGroup
  status: string
  createdAt: string | null // ISO from Daraz created_time; null if missing
  updatedAt: string | null // ISO from Daraz updated_time
  listingAgeDays: number | null
  totalAvailableStock: number | null
  inStock: boolean
  price: number
  specialPrice: number | null
  thumbnailUrl: string | null
  images: string[]
  validOrderCount90d: number | null
  unitsSold7d: number | null
  unitsSold30d: number | null
  unitsSold60d: number | null
  unitsSold90d: number | null
  lastValidSaleDate: string | null
  salesHistoryAvailable: boolean
  variants: InventoryVariant[]
}

export interface InventoryAuditSnapshot {
  syncedAt: string
  durationMs: number
  orderHistoryDays: number
  orderHistoryComplete: boolean
  orderHistoryError?: string
  duplicateItemsSkipped: number
  duplicateSkusSkipped: number
  summary: {
    totalProducts: number
    activeProducts: number
    inactiveProducts: number
    inStockProducts: number
    outOfStockProducts: number
    multiVariantProducts: number
    olderThan30Days: number
    olderThan60Days: number
    olderThan90Days: number
    noSales90d: number
    relistingCandidates: number
    relistingByCategory: Record<string, number>
  }
  products: InventoryProductRecord[]
}

const EXCLUDED_ORDER_STATUSES = new Set([
  "canceled",
  "cancelled",
  "returned",
  "refunded",
  "failed",
  "lost",
  "damaged",
])

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err: any) {
      attempt++
      const msg = String(err?.message || "")
      const isRetryable =
        attempt <= maxRetries &&
        /E0901|rate|limit|timeout|ECONNRESET|503|502|429|temporar/i.test(msg)
      if (!isRetryable) throw err
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt - 1)))
    }
  }
}

function toIsoOrNull(raw: any): string | null {
  if (raw === undefined || raw === null || raw === "") return null
  const num = Number(raw)
  if (!Number.isFinite(num) || num <= 0) return null
  // Daraz returns epoch milliseconds; guard against seconds if ever encountered
  const ms = num < 1e12 ? num * 1000 : num
  const d = new Date(ms)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

export class DarazInventoryAuditService {
  /**
   * Fetches complete Daraz inventory (filter=all) and available order history (last 90 days).
   * Strictly read-only: never modifies Daraz listings or resets DB tables.
   */
  public static async fetchFullSnapshot(orderHistoryDays = 90): Promise<InventoryAuditSnapshot> {
    const startTime = Date.now()
    const client = new DarazClient()
    const token = await DarazService.getValidAccessToken()

    // 1. Fetch ALL products across every pagination page
    const rawProducts: any[] = []
    const seenItemIds = new Set<string>()
    let duplicateItemsSkipped = 0
    let duplicateSkusSkipped = 0
    const seenSkuIds = new Set<string>()

    let reportedTotal = 0
    const limit = 50
    for (let offset = 0; offset < 2000; offset += limit) {
      const res = await withRetry(() =>
        (client as any).execute(
          "/products/get",
          { filter: "all", limit: String(limit), offset: String(offset) },
          { accessToken: token, method: "GET" }
        )
      )
      const data = (res as any)?.data
      if (reportedTotal === 0 && Number(data?.total_products) > 0) {
        reportedTotal = Number(data.total_products)
      }
      const batch: any[] = data?.products || []
      for (const p of batch) {
        const id = String(p.item_id)
        if (seenItemIds.has(id)) {
          duplicateItemsSkipped++
          continue
        }
        seenItemIds.add(id)
        rawProducts.push(p)
      }
      if (batch.length < limit) break
    }

    // 2. Fetch available order history (last `orderHistoryDays` days)
    const now = Date.now()
    const d7 = now - 7 * 86400000
    const d30 = now - 30 * 86400000
    const d60 = now - 60 * 86400000
    const dWindow = now - orderHistoryDays * 86400000
    const createdAfter = new Date(dWindow).toISOString()

    const salesBySku = new Map<
      string,
      {
        orders: Set<string>
        u7: number
        u30: number
        u60: number
        u90: number
        lastSaleMs: number
      }
    >()

    let orderHistoryComplete = true
    let orderHistoryError: string | undefined

    try {
      for (let offset = 0; offset < 1000; offset += 100) {
        const oRes = await withRetry(() =>
          client.getOrders({ createdAfter, limit: 100, offset }, token)
        )
        const orders: any[] = oRes?.data?.orders || []
        for (const o of orders) {
          const orderId = String(o.order_id || "")
          const orderStatus = String(o.statuses?.[0] || o.status || "").toLowerCase()
          if (EXCLUDED_ORDER_STATUSES.has(orderStatus)) continue
          const orderMs = o.created_at ? new Date(o.created_at).getTime() : 0
          try {
            const itemsRes = await withRetry(() => client.getOrderItems(orderId, token))
            const items: any[] = itemsRes?.data || []
            for (const it of items) {
              const itemStatus = String(it.status || "").toLowerCase()
              if (EXCLUDED_ORDER_STATUSES.has(itemStatus)) continue
              const sku = String(it.sku || "").trim()
              if (!sku) continue
              let rec = salesBySku.get(sku)
              if (!rec) {
                rec = { orders: new Set(), u7: 0, u30: 0, u60: 0, u90: 0, lastSaleMs: 0 }
                salesBySku.set(sku, rec)
              }
              rec.orders.add(orderId)
              if (orderMs >= dWindow) rec.u90 += 1
              if (orderMs >= d60) rec.u60 += 1
              if (orderMs >= d30) rec.u30 += 1
              if (orderMs >= d7) rec.u7 += 1
              if (orderMs > rec.lastSaleMs) rec.lastSaleMs = orderMs
            }
          } catch {
            orderHistoryComplete = false
          }
        }
        if (orders.length < 100) break
      }
    } catch (err: any) {
      orderHistoryComplete = false
      orderHistoryError = err?.message || "Order history fetch failed."
    }

    // 3. Normalize products & compute summary statistics
    const products: InventoryProductRecord[] = rawProducts.map((p) => {
      const itemId = String(p.item_id)
      const attrs = p.attributes || {}
      const categoryId = String(p.primary_category || "")
      const title = String(attrs.name || "")
      const broadCategory = mapToBroadCategory(categoryId, attrs.category_name, title)
      const createdAt = toIsoOrNull(p.created_time)
      const updatedAt = toIsoOrNull(p.updated_time)
      const listingAgeDays = createdAt
        ? Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 86400000))
        : null

      const variants: InventoryVariant[] = []
      let totalAvail: number | null = 0
      let hasAnyKnownStock = false

      for (const s of p.skus || []) {
        const skuId = String(s.SkuId || "")
        if (skuId && seenSkuIds.has(skuId)) {
          duplicateSkusSkipped++
          continue
        }
        if (skuId) seenSkuIds.add(skuId)

        let availableStock: number | null = null
        let stockSource: "Available" | "quantity" | "unknown" = "unknown"
        if (s.Available !== undefined && s.Available !== null && s.Available !== "") {
          availableStock = Number(s.Available)
          stockSource = "Available"
        } else if (s.quantity !== undefined && s.quantity !== null && s.quantity !== "") {
          availableStock = Number(s.quantity)
          stockSource = "quantity"
        }

        if (availableStock !== null && Number.isFinite(availableStock)) {
          hasAnyKnownStock = true
          totalAvail = (totalAvail ?? 0) + availableStock
        }

        variants.push({
          skuId,
          sellerSku: String(s.SellerSku || "").trim(),
          shopSku: s.ShopSku,
          status: String(s.Status || "unknown"),
          availableStock,
          quantity: s.quantity !== undefined ? Number(s.quantity) : null,
          stockSource,
          price: Number(s.price || 0),
          specialPrice:
            s.special_price !== undefined && s.special_price !== null && Number(s.special_price) > 0
              ? Number(s.special_price)
              : null,
          specialFromDate: s.special_from_date || null,
          specialToDate: s.special_to_date || null,
          colorFamily: s.color_family || s.saleProp?.color_family,
          size: s.size || s.saleProp?.size,
          images: Array.isArray(s.Images) ? s.Images : [],
        })
      }

      const finalStock = hasAnyKnownStock ? totalAvail : null
      const inStock = variants.some((v) => (v.availableStock ?? 0) > 0)

      // Aggregate valid sales across all variants of this product
      const validOrders = new Set<string>()
      let u7 = 0
      let u30 = 0
      let u60 = 0
      let u90 = 0
      let lastSaleMs = 0

      if (!orderHistoryError) {
        for (const v of variants) {
          const rec = salesBySku.get(v.sellerSku)
          if (!rec) continue
          for (const oid of rec.orders) validOrders.add(oid)
          u7 += rec.u7
          u30 += rec.u30
          u60 += rec.u60
          u90 += rec.u90
          if (rec.lastSaleMs > lastSaleMs) lastSaleMs = rec.lastSaleMs
        }
      }

      const primaryImages = Array.isArray(p.images) ? p.images : []
      const thumb = primaryImages[0] || variants[0]?.images?.[0] || null

      return {
        itemId,
        primarySku: variants[0]?.sellerSku || "",
        variantCount: variants.length,
        title,
        categoryId,
        broadCategory,
        status: String(p.status || "Unknown"),
        createdAt,
        updatedAt,
        listingAgeDays,
        totalAvailableStock: finalStock,
        inStock,
        price: variants[0]?.price || 0,
        specialPrice: variants[0]?.specialPrice ?? null,
        thumbnailUrl: thumb,
        images: primaryImages,
        validOrderCount90d: orderHistoryError ? null : validOrders.size,
        unitsSold7d: orderHistoryError ? null : u7,
        unitsSold30d: orderHistoryError ? null : u30,
        unitsSold60d: orderHistoryError ? null : u60,
        unitsSold90d: orderHistoryError ? null : u90,
        lastValidSaleDate: !orderHistoryError && lastSaleMs > 0 ? new Date(lastSaleMs).toISOString() : null,
        salesHistoryAvailable: !orderHistoryError,
        variants,
      }
    })

    const relistingByCategory: Record<string, number> = {}
    let activeProducts = 0
    let inactiveProducts = 0
    let inStockProducts = 0
    let outOfStockProducts = 0
    let multiVariantProducts = 0
    let olderThan30Days = 0
    let olderThan60Days = 0
    let olderThan90Days = 0
    let noSales90d = 0
    let relistingCandidates = 0

    for (const p of products) {
      const isActive = p.status === "Active"
      if (isActive) activeProducts++
      else inactiveProducts++
      if (p.inStock) inStockProducts++
      else outOfStockProducts++
      if (p.variantCount > 1) multiVariantProducts++
      if ((p.listingAgeDays ?? -1) >= 30) olderThan30Days++
      if ((p.listingAgeDays ?? -1) >= 60) olderThan60Days++
      if ((p.listingAgeDays ?? -1) >= 90) olderThan90Days++
      if (p.salesHistoryAvailable && p.unitsSold90d === 0) noSales90d++

      const isRelistCandidate =
        isActive &&
        p.inStock &&
        (p.listingAgeDays ?? -1) >= 30 &&
        p.salesHistoryAvailable &&
        p.unitsSold90d === 0
      if (isRelistCandidate) {
        relistingCandidates++
        relistingByCategory[p.broadCategory] = (relistingByCategory[p.broadCategory] || 0) + 1
      }
    }

    return {
      syncedAt: new Date().toISOString(),
      durationMs: Date.now() - startTime,
      orderHistoryDays,
      orderHistoryComplete,
      orderHistoryError,
      duplicateItemsSkipped,
      duplicateSkusSkipped,
      summary: {
        totalProducts: products.length,
        activeProducts,
        inactiveProducts,
        inStockProducts,
        outOfStockProducts,
        multiVariantProducts,
        olderThan30Days,
        olderThan60Days,
        olderThan90Days,
        noSales90d,
        relistingCandidates,
        relistingByCategory,
      },
      products,
    }
  }
}
