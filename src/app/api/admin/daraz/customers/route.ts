import { NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"
import { DEFAULT_RFM_WEIGHTS, type LoyaltyTier } from "@/services/daraz-customers.service"

export const dynamic = "force-dynamic"

/**
 * GET /api/admin/daraz/customers
 * Reads the complete Stage 2 Customer CRM & Sales Analytics snapshot directly from Supabase.
 */
export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const start = Date.now()
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [custRows, orderRows, itemRows, checkpointRows] = await Promise.all([
      sql`SELECT * FROM daraz_customers ORDER BY overall_rank ASC NULLS LAST, net_purchase_value DESC`,
      sql`SELECT * FROM daraz_orders ORDER BY daraz_created_at DESC NULLS LAST`,
      sql`SELECT * FROM daraz_order_items`,
      sql`SELECT * FROM daraz_sync_checkpoints WHERE id = 'orders_historical' LIMIT 1`,
    ])

    const itemsByOrderId = new Map<string, any[]>()
    for (const it of itemRows) {
      const oid = String(it.daraz_order_id)
      if (!itemsByOrderId.has(oid)) itemsByOrderId.set(oid, [])
      itemsByOrderId.get(oid)!.push({
        orderId: oid,
        orderItemId: String(it.daraz_order_item_id),
        sku: String(it.sku || ""),
        name: String(it.title || ""),
        status: String(it.status || ""),
        paidPrice: Number(it.paid_price || 0),
        itemPrice: Number(it.item_price || 0),
        broadCategory: it.broad_category || "Other",
        productId: it.product_id || undefined,
        thumbnailUrl: it.thumbnail_url || undefined,
        reason: it.reason || undefined,
      })
    }

    const orderIdsByCustKey = new Map<string, string[]>()
    const orders = orderRows.map((o: any) => {
      const oid = String(o.daraz_order_id)
      const cKey = String(o.customer_key || "")
      if (cKey) {
        if (!orderIdsByCustKey.has(cKey)) orderIdsByCustKey.set(cKey, [])
        orderIdsByCustKey.get(cKey)!.push(oid)
      }
      return {
        orderId: oid,
        orderNumber: String(o.order_number || oid),
        customerId: cKey,
        createdAt: o.daraz_created_at ? new Date(o.daraz_created_at).toISOString() : "",
        updatedAt: o.daraz_updated_at ? new Date(o.daraz_updated_at).toISOString() : "",
        status: String(o.status || ""),
        isSuccessful: Boolean(o.is_successful),
        isCancelled: Boolean(o.is_cancelled),
        isReturned: Boolean(o.is_returned),
        paymentMethod: String(o.payment_method || "Unknown"),
        itemsCount: Number(o.items_count || 0),
        grossAmount: Number(o.gross_amount || 0),
        netAmount: Number(o.net_amount || 0),
        shippingFee: Number(o.shipping_fee || 0),
        voucher: Number(o.voucher_amount || 0),
        city: String(o.city || "Unknown"),
        district: String(o.district || "Unknown"),
        province: String(o.province || "Unknown"),
        items: itemsByOrderId.get(oid) || [],
      }
    })

    const nowMs = Date.now()
    const customers = custRows.map((c: any) => {
      const lastSucc = c.last_successful_order_at ? new Date(c.last_successful_order_at).toISOString() : null
      const daysSince = lastSucc ? Math.max(0, Math.floor((nowMs - new Date(lastSucc).getTime()) / 86400000)) : null
      return {
        customerId: String(c.customer_key),
        overallRank: Number(c.overall_rank || 0),
        name: String(c.full_name || "Unknown"),
        phone: c.phone_primary || c.phone_normalized || undefined,
        maskedPhone: String(c.phone_masked || "Unavailable"),
        hasSharedPhoneWarning: Boolean(c.has_shared_phone_warning),
        matchingConfidence: (c.matching_confidence || "HIGH") as "HIGH" | "MEDIUM" | "REVIEW",
        city: String(c.city || "Unknown"),
        district: String(c.district || "Unknown"),
        province: String(c.province || "Unknown"),
        firstOrderDate: c.first_order_at ? new Date(c.first_order_at).toISOString() : null,
        lastOrderDate: c.last_order_at ? new Date(c.last_order_at).toISOString() : null,
        lastSuccessfulOrderDate: lastSucc,
        daysSinceLastPurchase: daysSince,
        totalOrders: Number(c.total_orders || 0),
        successfulOrders: Number(c.successful_orders || 0),
        cancelledOrders: Number(c.cancelled_orders || 0),
        returnedOrders: Number(c.returned_orders || 0),
        totalUnitsPurchased: Number(c.total_units_purchased || 0),
        grossPurchaseValue: Number(c.gross_purchase_value || 0),
        netPurchaseValue: Number(c.net_purchase_value || 0),
        avgOrderValue: Number(c.avg_order_value || 0),
        preferredCategory: c.preferred_category || "Other",
        categoryBreakdown: {},
        loyaltyTier: (c.loyalty_tier || "No Completed Purchase") as LoyaltyTier,
        rfmScore: Number(c.rfm_score || 0),
        monetaryScore: Number(c.monetary_score || 0),
        frequencyScore: Number(c.frequency_score || 0),
        recencyScore: Number(c.recency_score || 0),
        segments: [],
        orderIds: orderIdsByCustKey.get(String(c.customer_key)) || [],
      }
    })

    const successfulOrders = orders.filter((o: any) => o.isSuccessful).length
    const cancelledOrders = orders.filter((o: any) => o.isCancelled).length
    const returnedOrders = orders.filter((o: any) => o.isReturned).length
    const grossPurchaseValue = Math.round(orders.reduce((s: number, o: any) => s + o.grossAmount, 0))
    const netPurchaseValue = Math.round(orders.filter((o: any) => o.isSuccessful).reduce((s: number, o: any) => s + o.netAmount, 0))
    const cancelledOrderValue = Math.round(orders.filter((o: any) => o.isCancelled).reduce((s: number, o: any) => s + o.grossAmount, 0))
    const returnedOrderValue = Math.round(orders.filter((o: any) => o.isReturned).reduce((s: number, o: any) => s + o.grossAmount, 0))
    const customersWithSucc = customers.filter((c: any) => c.successfulOrders > 0).length
    const repeatSucc = customers.filter((c: any) => c.successfulOrders >= 2).length
    const repeatAll = customers.filter((c: any) => c.totalOrders >= 2).length

    const tierOrder: LoyaltyTier[] = ["Platinum", "Gold", "Silver", "Bronze", "New Customer", "No Completed Purchase"]
    const loyaltyTierDistribution = tierOrder.map((tier) => {
      const list = customers.filter((c: any) => c.loyaltyTier === tier)
      return { tier, customerCount: list.length, netPurchaseValue: list.reduce((s: number, c: any) => s + c.netPurchaseValue, 0) }
    })

    const monthlyMap = new Map<string, { total: number; succ: number; canc: number; ret: number; net: number }>()
    for (const o of orders) {
      const m = o.createdAt ? o.createdAt.slice(0, 7) : "Unknown"
      if (!monthlyMap.has(m)) monthlyMap.set(m, { total: 0, succ: 0, canc: 0, ret: 0, net: 0 })
      const rec = monthlyMap.get(m)!
      rec.total++
      if (o.isSuccessful) { rec.succ++; rec.net += o.netAmount }
      else if (o.isCancelled) rec.canc++
      else if (o.isReturned) rec.ret++
    }
    const monthlySales = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => ({ month, totalOrders: m.total, successfulOrders: m.succ, cancelledOrders: m.canc, returnedOrders: m.ret, netPurchaseValue: Math.round(m.net) }))

    const geoMap = new Map<string, { cust: number; succ: number; net: number; rep: number }>()
    for (const c of customers) {
      const loc = c.city || "Unknown"
      if (!geoMap.has(loc)) geoMap.set(loc, { cust: 0, succ: 0, net: 0, rep: 0 })
      const g = geoMap.get(loc)!
      g.cust++
      g.succ += c.successfulOrders
      g.net += c.netPurchaseValue
      if (c.successfulOrders >= 2) g.rep++
    }
    const geographicBreakdown = Array.from(geoMap.entries())
      .map(([location, g]) => ({ location, customerCount: g.cust, successfulOrders: g.succ, netPurchaseValue: g.net, repeatCustomers: g.rep }))
      .sort((a, b) => b.netPurchaseValue - a.netPurchaseValue)

    const catMap = new Map<string, { units: number; rev: number; canc: number; ret: number }>()
    for (const o of orders) {
      for (const it of o.items) {
        if (!catMap.has(it.broadCategory)) catMap.set(it.broadCategory, { units: 0, rev: 0, canc: 0, ret: 0 })
        const cb = catMap.get(it.broadCategory)!
        if (o.isSuccessful) { cb.units++; cb.rev += it.paidPrice }
        else if (o.isCancelled) cb.canc++
        else if (o.isReturned) cb.ret++
      }
    }
    const categoryBreakdown = Array.from(catMap.entries())
      .map(([category, cb]) => ({ category, unitsSold: cb.units, netRevenue: Math.round(cb.rev), cancelledCount: cb.canc, returnedCount: cb.ret }))
      .sort((a, b) => b.netRevenue - a.netRevenue)

    const cp = checkpointRows[0]
    return NextResponse.json(
      {
        success: true,
        source: "supabase",
        data: {
          syncedAt: cp?.last_successful_at ? new Date(cp.last_successful_at).toISOString() : new Date().toISOString(),
          durationMs: Date.now() - start,
          earliestOrderDate: orders.length ? orders[orders.length - 1].createdAt : null,
          latestOrderDate: orders.length ? orders[0].createdAt : null,
          weights: DEFAULT_RFM_WEIGHTS,
          summary: {
            totalOrders: orders.length,
            totalOrderItems: itemRows.length,
            totalUniqueCustomers: customers.length,
            uniquePhones: customers.length,
            customersWithSuccessfulPurchases: customersWithSucc,
            repeatCustomersSuccessful: repeatSucc,
            repeatCustomersAllStatuses: repeatAll,
            repeatCustomerRate: customersWithSucc > 0 ? Math.round((repeatSucc / customersWithSucc) * 1000) / 10 : 0,
            successfulOrders,
            cancelledOrders,
            returnedOrders,
            shippedBackOrders: orders.filter((o: any) => o.status === "shipped_back_success").length,
            pendingOrShippedOrders: orders.filter((o: any) => !o.isSuccessful && !o.isCancelled && !o.isReturned).length,
            grossPurchaseValue,
            netPurchaseValue,
            cancelledOrderValue,
            returnedOrderValue,
            avgOrderValue: successfulOrders > 0 ? Math.round(netPurchaseValue / successfulOrders) : 0,
            avgCustomerLifetimeValue: customersWithSucc > 0 ? Math.round(netPurchaseValue / customersWithSucc) : 0,
            highestOrderCount: customers.reduce((m: number, c: any) => Math.max(m, c.successfulOrders), 0),
            highestCustomerSpend: customers.reduce((m: number, c: any) => Math.max(m, c.netPurchaseValue), 0),
          },
          loyaltyTierDistribution,
          monthlySales,
          geographicBreakdown,
          categoryBreakdown,
          customers,
          orders,
          dataQuality: {
            sharedPhoneCount: customers.filter((c: any) => c.hasSharedPhoneWarning).length,
            missingPhoneCount: 0,
            maskedFromSourceCount: 0,
            orderItemsErrors: 0,
          },
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to read CRM data from Supabase." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  } finally {
    await sql.end()
  }
}
