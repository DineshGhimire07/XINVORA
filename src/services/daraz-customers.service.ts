import { DarazClient } from "@/lib/daraz/client"
import { DarazService } from "@/services/daraz.service"
import { mapToBroadCategory, type BroadCategoryGroup } from "@/lib/daraz/category-groups"

export type LoyaltyTier =
  | "Platinum"
  | "Gold"
  | "Silver"
  | "Bronze"
  | "New Customer"
  | "No Completed Purchase"

export interface RfmWeights {
  monetary: number
  frequency: number
  recency: number
}

export interface DarazOrderItemRecord {
  orderId: string
  orderItemId: string
  sku: string
  name: string
  status: string
  paidPrice: number
  itemPrice: number
  broadCategory: BroadCategoryGroup
  productId?: string
  thumbnailUrl?: string
  reason?: string
}

export interface DarazOrderRecord {
  orderId: string
  orderNumber: string
  customerId: string
  createdAt: string
  updatedAt: string
  status: string
  isSuccessful: boolean
  isCancelled: boolean
  isReturned: boolean
  paymentMethod: string
  itemsCount: number
  grossAmount: number
  netAmount: number
  shippingFee: number
  voucher: number
  city: string
  district: string
  province: string
  items: DarazOrderItemRecord[]
}

export interface DarazCustomerRecord {
  customerId: string
  overallRank: number
  name: string
  phone?: string
  maskedPhone: string
  hasSharedPhoneWarning: boolean
  matchingConfidence: "HIGH" | "MEDIUM" | "REVIEW"
  city: string
  district: string
  province: string
  firstOrderDate: string | null
  lastOrderDate: string | null
  lastSuccessfulOrderDate: string | null
  daysSinceLastPurchase: number | null
  totalOrders: number
  successfulOrders: number
  cancelledOrders: number
  returnedOrders: number
  totalUnitsPurchased: number
  grossPurchaseValue: number
  netPurchaseValue: number
  avgOrderValue: number
  preferredCategory: BroadCategoryGroup
  categoryBreakdown: Record<string, number>
  loyaltyTier: LoyaltyTier
  rfmScore: number
  monetaryScore: number
  frequencyScore: number
  recencyScore: number
  segments: string[]
  orderIds: string[]
}

export interface DarazCustomersSnapshot {
  syncedAt: string
  durationMs: number
  earliestOrderDate: string | null
  latestOrderDate: string | null
  weights: RfmWeights
  summary: {
    totalOrders: number
    totalOrderItems: number
    totalUniqueCustomers: number
    uniquePhones: number
    customersWithSuccessfulPurchases: number
    repeatCustomersSuccessful: number
    repeatCustomersAllStatuses: number
    repeatCustomerRate: number
    successfulOrders: number
    cancelledOrders: number
    returnedOrders: number
    shippedBackOrders: number
    pendingOrShippedOrders: number
    grossPurchaseValue: number
    netPurchaseValue: number
    cancelledOrderValue: number
    returnedOrderValue: number
    avgOrderValue: number
    avgCustomerLifetimeValue: number
    highestOrderCount: number
    highestCustomerSpend: number
  }
  loyaltyTierDistribution: Array<{
    tier: LoyaltyTier
    customerCount: number
    netPurchaseValue: number
  }>
  monthlySales: Array<{
    month: string
    totalOrders: number
    successfulOrders: number
    cancelledOrders: number
    returnedOrders: number
    netPurchaseValue: number
  }>
  geographicBreakdown: Array<{
    location: string
    customerCount: number
    successfulOrders: number
    netPurchaseValue: number
    repeatCustomers: number
  }>
  categoryBreakdown: Array<{
    category: string
    unitsSold: number
    netRevenue: number
    cancelledCount: number
    returnedCount: number
  }>
  customers: DarazCustomerRecord[]
  orders: DarazOrderRecord[]
  dataQuality: {
    sharedPhoneCount: number
    missingPhoneCount: number
    maskedFromSourceCount: number
    orderItemsErrors: number
  }
}

export const DEFAULT_RFM_WEIGHTS: RfmWeights = {
  monetary: 0.4,
  frequency: 0.35,
  recency: 0.25,
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "")
  if (digits.startsWith("977") && digits.length > 10) return digits.slice(3)
  return digits
}

function maskPhone(raw: string): string {
  const norm = normalizePhone(raw)
  if (!norm) return "Unavailable"
  if (norm.length <= 4) return "****"
  return `${norm.slice(0, 2)}****${norm.slice(-2)}`
}

function normalizeLocation(raw: string): string {
  const s = raw.trim()
  if (!s) return "Unknown"
  if (/kathmandu|ktm/i.test(s)) return "Kathmandu"
  if (/lalitpur|patan/i.test(s)) return "Lalitpur"
  if (/bhaktapur/i.test(s)) return "Bhaktapur"
  if (/pokhara|kaski/i.test(s)) return "Pokhara"
  if (/chitwan|bharatpur/i.test(s)) return "Chitwan"
  if (/biratnagar|morang/i.test(s)) return "Biratnagar"
  if (/butwal|rupandehi/i.test(s)) return "Butwal"
  return s
}

function assignLoyaltyTier(successfulOrders: number): LoyaltyTier {
  if (successfulOrders >= 10) return "Platinum"
  if (successfulOrders >= 5) return "Gold"
  if (successfulOrders >= 3) return "Silver"
  if (successfulOrders >= 2) return "Bronze"
  if (successfulOrders === 1) return "New Customer"
  return "No Completed Purchase"
}

function percentileScore(value: number, sortedAsc: number[]): number {
  if (sortedAsc.length === 0 || value <= 0) return 0
  let count = 0
  for (const v of sortedAsc) {
    if (v <= value) count++
  }
  return Math.round((count / sortedAsc.length) * 100)
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err: any) {
      attempt++
      const msg = String(err?.message || "")
      const retryable =
        attempt <= maxRetries && /E0901|rate|limit|timeout|ECONNRESET|503|502|429|temporar/i.test(msg)
      if (!retryable) throw err
      await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt - 1)))
    }
  }
}

export class DarazCustomersService {
  /**
   * Builds a complete Stage 2 Customer CRM & Sales Analytics snapshot from Daraz OpenAPI.
   * Strictly read-only against Daraz.
   */
  public static async buildSnapshot(
    weights: RfmWeights = DEFAULT_RFM_WEIGHTS
  ): Promise<DarazCustomersSnapshot> {
    const startTime = Date.now()
    const client = new DarazClient()
    const token = await DarazService.getValidAccessToken()

    // 1. Fetch ALL historical orders from 2020-01-01
    const rawOrders: any[] = []
    const seenOrderIds = new Set<string>()
    const createdAfter = "2020-01-01T00:00:00.000Z"

    for (let offset = 0; offset < 5000; offset += 100) {
      const res = await withRetry(() => client.getOrders({ createdAfter, limit: 100, offset }, token))
      const batch: any[] = res?.data?.orders || []
      for (const o of batch) {
        const oid = String(o.order_id || "")
        if (!oid || seenOrderIds.has(oid)) continue
        seenOrderIds.add(oid)
        rawOrders.push(o)
      }
      if (batch.length < 100) break
    }

    // 2. Fetch order items for each order (controlled concurrency)
    let orderItemsErrors = 0
    const itemsMap = new Map<string, any[]>()
    const CONCURRENCY = 6
    for (let i = 0; i < rawOrders.length; i += CONCURRENCY) {
      const slice = rawOrders.slice(i, i + CONCURRENCY)
      await Promise.all(
        slice.map(async (o) => {
          const oid = String(o.order_id)
          try {
            const itRes = await withRetry(() => client.getOrderItems(oid, token))
            itemsMap.set(oid, Array.isArray(itRes?.data) ? itRes.data : [])
          } catch {
            orderItemsErrors++
            itemsMap.set(oid, [])
          }
        })
      )
    }

    // 3. Detect shared phone numbers across distinct names
    const namesByPhone = new Map<string, Set<string>>()
    let missingPhoneCount = 0
    let maskedFromSourceCount = 0

    for (const o of rawOrders) {
      const a = o.address_shipping || {}
      const rawPhone = String(a.phone || a.phone2 || "").trim()
      const name = `${a.first_name || ""} ${a.last_name || ""}`.trim().toLowerCase()
      if (!rawPhone) {
        missingPhoneCount++
        continue
      }
      if (rawPhone.includes("*")) maskedFromSourceCount++
      const norm = normalizePhone(rawPhone)
      if (!norm) continue
      if (!namesByPhone.has(norm)) namesByPhone.set(norm, new Set())
      if (name) namesByPhone.get(norm)!.add(name)
    }

    let sharedPhoneCount = 0
    for (const nameSet of namesByPhone.values()) {
      if (nameSet.size > 1) sharedPhoneCount++
    }

    // 4. Normalize orders & group into unique customers
    const nowMs = Date.now()
    const orders: DarazOrderRecord[] = []
    const customerMap = new Map<
      string,
      {
        customerId: string
        name: string
        rawPhone: string
        hasSharedPhoneWarning: boolean
        matchingConfidence: "HIGH" | "MEDIUM" | "REVIEW"
        city: string
        district: string
        province: string
        orders: DarazOrderRecord[]
      }
    >()

    const dates: string[] = []
    let totalOrderItems = 0
    let successfulOrders = 0
    let cancelledOrders = 0
    let returnedOrders = 0
    let shippedBackOrders = 0
    let pendingOrShippedOrders = 0
    let grossPurchaseValue = 0
    let netPurchaseValue = 0
    let cancelledOrderValue = 0
    let returnedOrderValue = 0

    for (const o of rawOrders) {
      const oid = String(o.order_id)
      const status = String(o.statuses?.[0] || o.status || "unknown").toLowerCase()
      const isCancelled = status === "canceled" || status === "cancelled"
      const isReturned = status === "returned" || status === "shipped_back_success"
      const isSuccessful = status === "delivered"
      if (status === "shipped_back_success") shippedBackOrders++
      if (status === "pending" || status === "shipped" || status === "ready_to_ship") pendingOrShippedOrders++

      const createdAt = String(o.created_at || "")
      if (createdAt) dates.push(createdAt)

      const a = o.address_shipping || {}
      const rawPhone = String(a.phone || a.phone2 || "").trim()
      const normPhone = normalizePhone(rawPhone)
      const fullName = `${a.first_name || ""} ${a.last_name || ""}`.trim() || "Unknown Customer"
      const city = normalizeLocation(String(a.city || a.address3 || ""))
      const district = normalizeLocation(String(a.address2 || a.city || ""))
      const province = normalizeLocation(String(a.address1 || ""))

      // Conservative customer key
      const customerId = normPhone ? `C-${normPhone.slice(-8)}` : `C-ORD-${oid}`
      const isShared = normPhone ? (namesByPhone.get(normPhone)?.size || 0) > 1 : false
      const confidence: "HIGH" | "MEDIUM" | "REVIEW" = !normPhone
        ? "REVIEW"
        : isShared
          ? "MEDIUM"
          : "HIGH"

      const rawItems = itemsMap.get(oid) || []
      const orderItems: DarazOrderItemRecord[] = rawItems.map((it: any) => {
        totalOrderItems++
        const title = String(it.name || "")
        return {
          orderId: oid,
          orderItemId: String(it.order_item_id || ""),
          sku: String(it.sku || ""),
          name: title,
          status: String(it.status || status),
          paidPrice: Number(it.paid_price || it.item_price || 0),
          itemPrice: Number(it.item_price || 0),
          broadCategory: mapToBroadCategory(null, null, title),
          productId: it.product_id ? String(it.product_id) : undefined,
          thumbnailUrl: it.product_main_image || undefined,
          reason: it.reason || undefined,
        }
      })

      const orderGross = Number(o.price || 0)
      const shippingFee = Number(o.shipping_fee || 0)
      const voucher = Number(o.voucher || 0)
      const orderNet = Math.max(0, orderGross - voucher)

      grossPurchaseValue += orderGross
      if (isSuccessful) {
        successfulOrders++
        netPurchaseValue += orderNet
      } else if (isCancelled) {
        cancelledOrders++
        cancelledOrderValue += orderGross
      } else if (isReturned) {
        returnedOrders++
        returnedOrderValue += orderGross
      }

      const orderRec: DarazOrderRecord = {
        orderId: oid,
        orderNumber: String(o.order_number || oid),
        customerId,
        createdAt,
        updatedAt: String(o.updated_at || ""),
        status,
        isSuccessful,
        isCancelled,
        isReturned,
        paymentMethod: String(o.payment_method || "Unknown"),
        itemsCount: Number(o.items_count || orderItems.length),
        grossAmount: orderGross,
        netAmount: orderNet,
        shippingFee,
        voucher,
        city,
        district,
        province,
        items: orderItems,
      }
      orders.push(orderRec)

      if (!customerMap.has(customerId)) {
        customerMap.set(customerId, {
          customerId,
          name: fullName,
          rawPhone,
          hasSharedPhoneWarning: isShared,
          matchingConfidence: confidence,
          city,
          district,
          province,
          orders: [],
        })
      }
      customerMap.get(customerId)!.orders.push(orderRec)
    }

    dates.sort()

    // 5. Build customer metrics (before RFM scoring)
    const rawCustomers = Array.from(customerMap.values()).map((c) => {
      const sortedOrders = [...c.orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      const succOrders = sortedOrders.filter((o) => o.isSuccessful)
      const cancOrders = sortedOrders.filter((o) => o.isCancelled)
      const retOrders = sortedOrders.filter((o) => o.isReturned)

      const grossVal = sortedOrders.reduce((s, o) => s + o.grossAmount, 0)
      const netVal = succOrders.reduce((s, o) => s + o.netAmount, 0)
      const totalUnits = succOrders.reduce((s, o) => s + Math.max(o.items.length, o.itemsCount), 0)
      const avgVal = succOrders.length > 0 ? netVal / succOrders.length : 0

      const categoryBreakdown: Record<string, number> = {}
      for (const o of succOrders) {
        for (const it of o.items) {
          categoryBreakdown[it.broadCategory] = (categoryBreakdown[it.broadCategory] || 0) + 1
        }
      }
      let preferredCategory: BroadCategoryGroup = "Other"
      let maxCatCount = 0
      for (const [cat, cnt] of Object.entries(categoryBreakdown)) {
        if (cnt > maxCatCount) {
          maxCatCount = cnt
          preferredCategory = cat as BroadCategoryGroup
        }
      }

      const lastSuccess = succOrders.length > 0 ? succOrders[succOrders.length - 1].createdAt : null
      const daysSince = lastSuccess
        ? Math.max(0, Math.floor((nowMs - new Date(lastSuccess).getTime()) / 86400000))
        : null

      return {
        customerId: c.customerId,
        name: c.name,
        phone: normalizePhone(c.rawPhone) || c.rawPhone || undefined,
        maskedPhone: maskPhone(c.rawPhone),
        hasSharedPhoneWarning: c.hasSharedPhoneWarning,
        matchingConfidence: c.matchingConfidence,
        city: c.city,
        district: c.district,
        province: c.province,
        firstOrderDate: sortedOrders[0]?.createdAt || null,
        lastOrderDate: sortedOrders[sortedOrders.length - 1]?.createdAt || null,
        lastSuccessfulOrderDate: lastSuccess,
        daysSinceLastPurchase: daysSince,
        totalOrders: sortedOrders.length,
        successfulOrders: succOrders.length,
        cancelledOrders: cancOrders.length,
        returnedOrders: retOrders.length,
        totalUnitsPurchased: totalUnits,
        grossPurchaseValue: Math.round(grossVal),
        netPurchaseValue: Math.round(netVal),
        avgOrderValue: Math.round(avgVal),
        preferredCategory,
        categoryBreakdown,
        loyaltyTier: assignLoyaltyTier(succOrders.length),
        orderIds: sortedOrders.map((o) => o.orderId),
      }
    })

    // 6. Compute RFM-inspired Customer Value Scores (0–100)
    const monetaries = rawCustomers.filter((c) => c.successfulOrders > 0).map((c) => c.netPurchaseValue).sort((a, b) => a - b)
    const frequencies = rawCustomers.filter((c) => c.successfulOrders > 0).map((c) => c.successfulOrders).sort((a, b) => a - b)
    const recencies = rawCustomers.filter((c) => c.daysSinceLastPurchase !== null).map((c) => c.daysSinceLastPurchase!).sort((a, b) => a - b)

    const customers: DarazCustomerRecord[] = rawCustomers.map((c) => {
      const mScore = c.successfulOrders > 0 ? percentileScore(c.netPurchaseValue, monetaries) : 0
      const fScore = c.successfulOrders > 0 ? percentileScore(c.successfulOrders, frequencies) : 0
      const rScore =
        c.daysSinceLastPurchase !== null && recencies.length > 0
          ? 100 - percentileScore(c.daysSinceLastPurchase, recencies) + Math.round(100 / recencies.length)
          : 0
      const clampedR = Math.max(0, Math.min(100, rScore))
      const rfm = Math.round(mScore * weights.monetary + fScore * weights.frequency + clampedR * weights.recency)

      const segments: string[] = []
      if (c.successfulOrders === 0) segments.push("No Completed Purchase")
      else if (c.successfulOrders === 1) segments.push("One-Time Customer")
      else segments.push("Repeat Customer")
      if (c.daysSinceLastPurchase !== null && c.daysSinceLastPurchase <= 30) segments.push("Recently Active")
      if (c.daysSinceLastPurchase !== null && c.daysSinceLastPurchase > 60) segments.push("Inactive (60d+)")
      if (rfm >= 80) segments.push("High Value")
      if (c.preferredCategory !== "Other") segments.push(`Category: ${c.preferredCategory}`)
      if (c.hasSharedPhoneWarning || c.matchingConfidence === "REVIEW") segments.push("Needs Review")

      return {
        ...c,
        overallRank: 0,
        rfmScore: rfm,
        monetaryScore: mScore,
        frequencyScore: fScore,
        recencyScore: clampedR,
        segments,
      }
    })

    // Sort by RFM desc, netPurchaseValue desc, successfulOrders desc to assign overallRank
    customers.sort(
      (a, b) =>
        b.rfmScore - a.rfmScore ||
        b.netPurchaseValue - a.netPurchaseValue ||
        b.successfulOrders - a.successfulOrders
    )
    customers.forEach((c, idx) => {
      c.overallRank = idx + 1
    })

    // 7. Loyalty tier distribution
    const tierOrder: LoyaltyTier[] = [
      "Platinum",
      "Gold",
      "Silver",
      "Bronze",
      "New Customer",
      "No Completed Purchase",
    ]
    const loyaltyTierDistribution = tierOrder.map((tier) => {
      const list = customers.filter((c) => c.loyaltyTier === tier)
      return {
        tier,
        customerCount: list.length,
        netPurchaseValue: list.reduce((s, c) => s + c.netPurchaseValue, 0),
      }
    })

    // 8. Monthly sales aggregation
    const monthlyMap = new Map<string, { total: number; succ: number; canc: number; ret: number; net: number }>()
    for (const o of orders) {
      const month = o.createdAt ? o.createdAt.slice(0, 7) : "Unknown"
      if (!monthlyMap.has(month)) monthlyMap.set(month, { total: 0, succ: 0, canc: 0, ret: 0, net: 0 })
      const m = monthlyMap.get(month)!
      m.total++
      if (o.isSuccessful) {
        m.succ++
        m.net += o.netAmount
      } else if (o.isCancelled) {
        m.canc++
      } else if (o.isReturned) {
        m.ret++
      }
    }
    const monthlySales = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => ({
        month,
        totalOrders: m.total,
        successfulOrders: m.succ,
        cancelledOrders: m.canc,
        returnedOrders: m.ret,
        netPurchaseValue: Math.round(m.net),
      }))

    // 9. Geographic breakdown (by city)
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
      .map(([location, g]) => ({
        location,
        customerCount: g.cust,
        successfulOrders: g.succ,
        netPurchaseValue: g.net,
        repeatCustomers: g.rep,
      }))
      .sort((a, b) => b.netPurchaseValue - a.netPurchaseValue)

    // 10. Category breakdown
    const catMap = new Map<string, { units: number; rev: number; canc: number; ret: number }>()
    for (const o of orders) {
      for (const it of o.items) {
        if (!catMap.has(it.broadCategory)) catMap.set(it.broadCategory, { units: 0, rev: 0, canc: 0, ret: 0 })
        const cb = catMap.get(it.broadCategory)!
        if (o.isSuccessful) {
          cb.units++
          cb.rev += it.paidPrice
        } else if (o.isCancelled) {
          cb.canc++
        } else if (o.isReturned) {
          cb.ret++
        }
      }
    }
    const categoryBreakdown = Array.from(catMap.entries())
      .map(([category, cb]) => ({
        category,
        unitsSold: cb.units,
        netRevenue: Math.round(cb.rev),
        cancelledCount: cb.canc,
        returnedCount: cb.ret,
      }))
      .sort((a, b) => b.netRevenue - a.netRevenue)

    const customersWithSuccessful = customers.filter((c) => c.successfulOrders > 0).length
    const repeatSuccessful = customers.filter((c) => c.successfulOrders >= 2).length
    const repeatAllStatuses = customers.filter((c) => c.totalOrders >= 2).length
    const repeatRate = customersWithSuccessful > 0 ? Math.round((repeatSuccessful / customersWithSuccessful) * 1000) / 10 : 0

    return {
      syncedAt: new Date().toISOString(),
      durationMs: Date.now() - startTime,
      earliestOrderDate: dates[0] || null,
      latestOrderDate: dates[dates.length - 1] || null,
      weights,
      summary: {
        totalOrders: orders.length,
        totalOrderItems,
        totalUniqueCustomers: customers.length,
        uniquePhones: namesByPhone.size,
        customersWithSuccessfulPurchases: customersWithSuccessful,
        repeatCustomersSuccessful: repeatSuccessful,
        repeatCustomersAllStatuses: repeatAllStatuses,
        repeatCustomerRate: repeatRate,
        successfulOrders,
        cancelledOrders,
        returnedOrders,
        shippedBackOrders,
        pendingOrShippedOrders,
        grossPurchaseValue: Math.round(grossPurchaseValue),
        netPurchaseValue: Math.round(netPurchaseValue),
        cancelledOrderValue: Math.round(cancelledOrderValue),
        returnedOrderValue: Math.round(returnedOrderValue),
        avgOrderValue: successfulOrders > 0 ? Math.round(netPurchaseValue / successfulOrders) : 0,
        avgCustomerLifetimeValue:
          customersWithSuccessful > 0 ? Math.round(netPurchaseValue / customersWithSuccessful) : 0,
        highestOrderCount: customers.reduce((m, c) => Math.max(m, c.successfulOrders), 0),
        highestCustomerSpend: customers.reduce((m, c) => Math.max(m, c.netPurchaseValue), 0),
      },
      loyaltyTierDistribution,
      monthlySales,
      geographicBreakdown,
      categoryBreakdown,
      customers,
      orders,
      dataQuality: {
        sharedPhoneCount,
        missingPhoneCount,
        maskedFromSourceCount,
        orderItemsErrors,
      },
    }
  }
}
