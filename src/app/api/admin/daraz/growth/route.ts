import { NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"
import { mapToBroadCategory } from "@/lib/daraz/category-groups"

export const dynamic = "force-dynamic"

export type GrowthSegment =
  | "Winning"
  | "Restock"
  | "High Cancel/Return"
  | "Dead Stock"
  | "Low Visibility"
  | "Steady"

export interface GrowthProductItem {
  itemId: string
  sellerSku: string
  title: string
  categoryId: string
  broadCategory: string
  status: string
  uploadMethod: "API" | "MANUAL"
  stock: number
  price: number
  specialPrice: number | null
  thumbnailUrl: string | null
  deliveredUnits: number
  cancelledUnits: number
  returnedUnits: number
  revenue: number
  cancelRate: number
  returnRate: number
  segment: GrowthSegment
  recommendation: string
}

/**
 * GET /api/admin/daraz/growth
 * Supabase-only Product Growth Studio data endpoint.
 * Zero live Daraz API calls on page load. Traffic/views are null (unavailable via OpenAPI) until imported via Business Advisor CSV.
 */
export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [prodRows, orderItemRows, subRows] = await Promise.all([
      sql`
        SELECT
          daraz_item_id,
          MIN(seller_sku) AS seller_sku,
          MIN(title) AS title,
          MIN(primary_category_id) AS category_id,
          MIN(product_status) AS status,
          SUM(COALESCE(daraz_stock, 0))::int AS stock,
          MIN(COALESCE(daraz_original_price, 0))::float AS price,
          MIN(daraz_special_price)::float AS special_price,
          MIN(daraz_raw_images::text) AS images_json
        FROM daraz_synced_products
        GROUP BY daraz_item_id
      `,
      sql`
        SELECT
          oi.product_id,
          oi.sku,
          oi.title,
          oi.broad_category,
          oi.paid_price::float AS paid_price,
          o.is_successful,
          o.is_cancelled,
          o.is_returned
        FROM daraz_order_items oi
        JOIN daraz_orders o ON o.id = oi.order_id
      `,
      sql`
        SELECT DISTINCT daraz_item_id FROM daraz_product_submissions WHERE daraz_item_id IS NOT NULL
      `,
    ])

    const apiItemIds = new Set<string>(subRows.map((r: any) => String(r.daraz_item_id)))

    // Aggregate order items by SKU and product_id
    const statsByKey = new Map<string, { delivered: number; cancelled: number; returned: number; revenue: number }>()
    const addStat = (key: string, row: any) => {
      if (!key) return
      if (!statsByKey.has(key)) statsByKey.set(key, { delivered: 0, cancelled: 0, returned: 0, revenue: 0 })
      const s = statsByKey.get(key)!
      if (row.is_successful) {
        s.delivered++
        s.revenue += Number(row.paid_price || 0)
      } else if (row.is_cancelled) {
        s.cancelled++
      } else if (row.is_returned) {
        s.returned++
      }
    }

    for (const r of orderItemRows) {
      if (r.product_id) addStat(`id:${r.product_id}`, r)
      else if (r.sku) addStat(`sku:${String(r.sku).trim()}`, r)
    }

    const products: GrowthProductItem[] = prodRows.map((p: any) => {
      const itemId = String(p.daraz_item_id)
      const sellerSku = String(p.seller_sku || "")
      const title = String(p.title || `Item ${itemId}`)
      const categoryId = String(p.category_id || "")
      const broadCategory = mapToBroadCategory(categoryId, null, title)
      const stock = Number(p.stock || 0)
      const price = Number(p.price || 0)
      const specialPrice = p.special_price !== null && Number(p.special_price) > 0 ? Number(p.special_price) : null
      const status = String(p.status || "Unknown")
      const uploadMethod: "API" | "MANUAL" = apiItemIds.has(itemId) ? "API" : "MANUAL"

      let thumbnailUrl: string | null = null
      try {
        const imgs = JSON.parse(p.images_json || "[]")
        if (Array.isArray(imgs) && imgs[0]) thumbnailUrl = String(imgs[0])
      } catch {
        thumbnailUrl = null
      }

      const st = statsByKey.get(`id:${itemId}`) || statsByKey.get(`sku:${sellerSku.trim()}`) || {
        delivered: 0,
        cancelled: 0,
        returned: 0,
        revenue: 0,
      }

      const totalAttempts = st.delivered + st.cancelled + st.returned
      const cancelRate = totalAttempts > 0 ? Math.round((st.cancelled / totalAttempts) * 100) : 0
      const returnRate = totalAttempts > 0 ? Math.round((st.returned / totalAttempts) * 100) : 0

      let segment: GrowthSegment = "Steady"
      let recommendation = "Monitor performance; import Business Advisor CSV for view/conversion insights."

      if (st.delivered >= 2 && stock <= 0) {
        segment = "Restock"
        recommendation = `Proven seller (${st.delivered} delivered, NPR ${Math.round(st.revenue).toLocaleString()}) is out of stock. Restock promptly.`
      } else if (totalAttempts >= 2 && (cancelRate >= 50 || returnRate >= 35)) {
        segment = "High Cancel/Return"
        recommendation = `High friction (${cancelRate}% cancel, ${returnRate}% return). Review sizing, photos, or expectations.`
      } else if (st.delivered >= 2) {
        segment = "Winning"
        recommendation = `Strong performer (${st.delivered} delivered, NPR ${Math.round(st.revenue).toLocaleString()}). Consider featuring in promotions.`
      } else if (status === "Active" && stock > 0 && totalAttempts === 0) {
        segment = "Dead Stock"
        recommendation = "Active & in stock with 0 orders in DB. Test pricing, cover photo, or promotional boost."
      } else if (totalAttempts === 0) {
        segment = "Low Visibility"
        recommendation = "No recorded orders yet. Import traffic data to diagnose views vs. conversion."
      }

      return {
        itemId,
        sellerSku,
        title,
        categoryId,
        broadCategory,
        status,
        uploadMethod,
        stock,
        price,
        specialPrice,
        thumbnailUrl,
        deliveredUnits: st.delivered,
        cancelledUnits: st.cancelled,
        returnedUnits: st.returned,
        revenue: Math.round(st.revenue),
        cancelRate,
        returnRate,
        segment,
        recommendation,
      }
    })

    // Manual vs API comparison summary
    const calcGroup = (method: "API" | "MANUAL") => {
      const list = products.filter((p) => p.uploadMethod === method)
      const withSales = list.filter((p) => p.deliveredUnits > 0).length
      const revenue = list.reduce((s, p) => s + p.revenue, 0)
      const deliveredUnits = list.reduce((s, p) => s + p.deliveredUnits, 0)
      return {
        method,
        totalProducts: list.length,
        withSales,
        deliveredUnits,
        revenue,
        avgRevenuePerProduct: list.length > 0 ? Math.round(revenue / list.length) : 0,
      }
    }

    const segmentCounts: Record<GrowthSegment, number> = {
      Winning: 0,
      Restock: 0,
      "High Cancel/Return": 0,
      "Dead Stock": 0,
      "Low Visibility": 0,
      Steady: 0,
    }
    for (const p of products) segmentCounts[p.segment]++

    return NextResponse.json(
      {
        success: true,
        source: "supabase",
        trafficApiAvailable: false,
        trafficNote: "Daraz Nepal OpenAPI does not expose product views/ATC (/product/traffic/get invalid, /seller/metrics/get permission denied). Upload a Business Advisor CSV to add traffic metrics.",
        generatedAt: new Date().toISOString(),
        totalProducts: products.length,
        segmentCounts,
        methodComparison: [calcGroup("MANUAL"), calcGroup("API")],
        products,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load growth studio data." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  } finally {
    await sql.end()
  }
}
