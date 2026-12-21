"use client"

import React, { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  RefreshCw,
  Download,
  Users,
  Search,
  Award,
  X,
  AlertCircle,
  Loader2,
  MapPin,
  TrendingUp,
  RotateCcw,
  Crown,
  Copy,
  Check,
  Package,
  Lightbulb,
  LayoutDashboard,
  ShoppingBag,
  ShieldAlert,
  Calendar,
  Eye,
  EyeOff,
  CreditCard,
  XCircle,
} from "lucide-react"
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts"
import { BROAD_CATEGORY_GROUPS } from "@/lib/daraz/category-groups"
import type {
  DarazCustomersSnapshot,
  DarazCustomerRecord,
  DarazOrderRecord,
  DarazOrderItemRecord,
  LoyaltyTier,
} from "@/services/daraz-customers.service"
import NepalGeographyMap from "./NepalGeographyMap"

type RankMode =
  | "rfm"
  | "spend"
  | "orders"
  | "repeat"
  | "cancelled"
  | "returned"
  | "newest"
  | "inactive"

type TabMode = "overview" | "customers" | "products" | "cancellations" | "geo"
type DatePreset = "all" | "today" | "7d" | "30d" | "90d"
type TrendGrain = "daily" | "weekly" | "monthly"
type GeoMetric = "netPurchaseValue" | "customerCount" | "successfulOrders" | "repeatCustomers"

const TIER_STYLES: Record<LoyaltyTier, { card: string; badge: string; accent: string }> = {
  Platinum: { card: "border-indigo-200 bg-indigo-50/60", badge: "bg-indigo-100 text-indigo-800", accent: "text-indigo-700" },
  Gold: { card: "border-amber-200 bg-amber-50/60", badge: "bg-amber-100 text-amber-800", accent: "text-amber-700" },
  Silver: { card: "border-slate-300 bg-slate-50", badge: "bg-slate-200 text-slate-800", accent: "text-slate-700" },
  Bronze: { card: "border-orange-200 bg-orange-50/60", badge: "bg-orange-100 text-orange-800", accent: "text-orange-700" },
  "New Customer": { card: "border-emerald-200 bg-emerald-50/60", badge: "bg-emerald-100 text-emerald-800", accent: "text-emerald-700" },
  "No Completed Purchase": { card: "border-stone-200 bg-stone-50", badge: "bg-stone-200 text-stone-700", accent: "text-stone-600" },
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function getDateCutoff(preset: DatePreset): number | null {
  const now = Date.now()
  if (preset === "today") {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }
  if (preset === "7d") return now - 7 * 86400000
  if (preset === "30d") return now - 30 * 86400000
  if (preset === "90d") return now - 90 * 86400000
  return null
}

function getRankMetricDisplay(c: DarazCustomerRecord, mode: RankMode): { label: string; value: string } {
  switch (mode) {
    case "spend":
      return { label: "Net Spend", value: `NPR ${c.netPurchaseValue.toLocaleString()}` }
    case "orders":
    case "repeat":
      return { label: "Delivered", value: `${c.successfulOrders} orders` }
    case "cancelled":
      return { label: "Cancelled", value: `${c.cancelledOrders} orders` }
    case "returned":
      return { label: "Returned", value: `${c.returnedOrders} orders` }
    case "newest":
      return { label: "First Order", value: c.firstOrderDate ? c.firstOrderDate.slice(0, 10) : "—" }
    case "inactive":
      return { label: "Last Active", value: c.daysSinceLastPurchase !== null ? `${c.daysSinceLastPurchase}d ago` : "Never" }
    default:
      return { label: "RFM Score", value: `${c.rfmScore} / 100` }
  }
}

export default function DarazCustomersClient() {
  const [snapshot, setSnapshot] = useState<DarazCustomersSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [revealedPhones, setRevealedPhones] = useState<Set<string>>(new Set())

  const [tab, setTab] = useState<TabMode>("overview")
  const [datePreset, setDatePreset] = useState<DatePreset>("all")
  const [trendGrain, setTrendGrain] = useState<TrendGrain>("monthly")
  const [geoMetric, setGeoMetric] = useState<GeoMetric>("netPurchaseValue")

  const [rankMode, setRankMode] = useState<RankMode>("rfm")
  const [topN, setTopN] = useState<number>(25)
  const [search, setSearch] = useState("")
  const [tierFilter, setTierFilter] = useState<"all" | LoyaltyTier>("all")
  const [catFilter, setCatFilter] = useState("all")

  const [selectedCustomer, setSelectedCustomer] = useState<DarazCustomerRecord | null>(null)
  const [selectedItemDetail, setSelectedItemDetail] = useState<{ item: DarazOrderItemRecord; order: DarazOrderRecord } | null>(null)

  const handleLoad = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/daraz/customers", { cache: "no-store" })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`)
      }
      setSnapshot(json.data)
    } catch (e: any) {
      setError(e?.message || "Failed to load analytics from Supabase.")
    } finally {
      setLoading(false)
    }
  }

  const handleLiveSync = async () => {
    setSyncing(true)
    setError(null)
    try {
      const syncRes = await fetch("/api/admin/daraz/customers/sync", { method: "POST" })
      const syncJson = await syncRes.json()
      if (!syncRes.ok || !syncJson.success) {
        throw new Error(syncJson.error || `Live sync failed (HTTP ${syncRes.status})`)
      }
      await handleLoad()
    } catch (e: any) {
      setError(e?.message || "Live sync failed.")
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => {
    void handleLoad()
  }, [])

  const toggleRevealPhone = (id: string) => {
    setRevealedPhones((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleCopy = (id: string, value: string) => {
    navigator.clipboard?.writeText(value)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1600)
  }

  const handleExportExcel = async () => {
    setExporting(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/daraz/customers/export", { cache: "no-store" })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || `Export failed (HTTP ${res.status})`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `XINVORA_Customer_Analytics_${new Date().toISOString().slice(0, 10)}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      setError(e?.message || "Failed to export Excel workbook.")
    } finally {
      setExporting(false)
    }
  }

  // Filter orders by global date preset
  const scopedOrders = useMemo(() => {
    if (!snapshot) return []
    const cutoff = getDateCutoff(datePreset)
    if (!cutoff) return snapshot.orders
    return snapshot.orders.filter((o) => o.createdAt && new Date(o.createdAt).getTime() >= cutoff)
  }, [snapshot, datePreset])

  // Orders indexed by customer ID
  const ordersByCust = useMemo(() => {
    const map = new Map<string, DarazOrderRecord[]>()
    for (const o of scopedOrders) {
      if (!map.has(o.customerId)) map.set(o.customerId, [])
      map.get(o.customerId)!.push(o)
    }
    return map
  }, [scopedOrders])

  // Scoped KPIs
  const kpis = useMemo(() => {
    const total = scopedOrders.length
    const succ = scopedOrders.filter((o) => o.isSuccessful)
    const canc = scopedOrders.filter((o) => o.isCancelled)
    const ret = scopedOrders.filter((o) => o.isReturned)
    const netRev = Math.round(succ.reduce((s, o) => s + o.netAmount, 0))
    const cancVal = Math.round(canc.reduce((s, o) => s + o.grossAmount, 0))
    const retVal = Math.round(ret.reduce((s, o) => s + o.grossAmount, 0))
    const uniqueCusts = new Set(scopedOrders.map((o) => o.customerId)).size
    const aov = succ.length > 0 ? Math.round(netRev / succ.length) : 0
    return {
      total,
      delivered: succ.length,
      cancelled: canc.length,
      returned: ret.length,
      pending: total - succ.length - canc.length - ret.length,
      netRev,
      cancVal,
      retVal,
      uniqueCusts,
      aov,
      cancelRate: total > 0 ? Math.round((canc.length / total) * 100) : 0,
      returnRate: total > 0 ? Math.round((ret.length / total) * 100) : 0,
    }
  }, [scopedOrders])

  // Trend chart data (daily / weekly / monthly)
  const trendData = useMemo(() => {
    const map = new Map<string, { label: string; revenue: number; orders: number; cancelled: number }>()
    for (const o of scopedOrders) {
      if (!o.createdAt) continue
      let key = o.createdAt.slice(0, 7)
      if (trendGrain === "daily") {
        key = o.createdAt.slice(0, 10)
      } else if (trendGrain === "weekly") {
        const d = new Date(o.createdAt)
        const day = d.getDay()
        const diff = d.getDate() - day + (day === 0 ? -6 : 1)
        const mon = new Date(d.setDate(diff))
        key = mon.toISOString().slice(0, 10)
      }
      if (!map.has(key)) map.set(key, { label: key, revenue: 0, orders: 0, cancelled: 0 })
      const rec = map.get(key)!
      rec.orders++
      if (o.isSuccessful) rec.revenue += Math.round(o.netAmount)
      if (o.isCancelled) rec.cancelled++
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label))
  }, [scopedOrders, trendGrain])

  // Payment method distribution
  const paymentData = useMemo(() => {
    const map = new Map<string, number>()
    for (const o of scopedOrders) {
      const m = o.paymentMethod || "Unknown"
      map.set(m, (map.get(m) || 0) + 1)
    }
    return Array.from(map.entries())
      .map(([method, count]) => ({ method, count }))
      .sort((a, b) => b.count - a.count)
  }, [scopedOrders])

  // Filtered customers for Leaderboard
  const filteredCustomers = useMemo(() => {
    if (!snapshot) return []
    const q = search.trim().toLowerCase()
    const list = snapshot.customers.filter((c) => {
      if (tierFilter !== "all" && c.loyaltyTier !== tierFilter) return false
      if (catFilter !== "all" && c.preferredCategory !== catFilter) return false
      if (rankMode === "repeat" && c.successfulOrders < 2) return false
      if (rankMode === "cancelled" && c.cancelledOrders === 0) return false
      if (rankMode === "returned" && c.returnedOrders === 0) return false
      if (q) {
        const hay = `${c.name} ${c.customerId} ${c.city} ${c.district} ${c.phone || ""} ${c.maskedPhone}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    list.sort((a, b) => {
      if (rankMode === "spend") return b.netPurchaseValue - a.netPurchaseValue
      if (rankMode === "orders" || rankMode === "repeat") return b.successfulOrders - a.successfulOrders || b.netPurchaseValue - a.netPurchaseValue
      if (rankMode === "cancelled") return b.cancelledOrders - a.cancelledOrders
      if (rankMode === "returned") return b.returnedOrders - a.returnedOrders
      if (rankMode === "newest") return (b.firstOrderDate || "").localeCompare(a.firstOrderDate || "")
      if (rankMode === "inactive") return (b.daysSinceLastPurchase ?? -1) - (a.daysSinceLastPurchase ?? -1)
      return b.rfmScore - a.rfmScore || b.netPurchaseValue - a.netPurchaseValue
    })
    return topN > 0 ? list.slice(0, topN) : list
  }, [snapshot, search, tierFilter, catFilter, rankMode, topN])

  // Product Intelligence
  const productIntel = useMemo(() => {
    const map = new Map<string, { sku: string; title: string; category: string; sold: number; revenue: number; cancelled: number; returned: number; total: number; thumb?: string }>()
    for (const o of scopedOrders) {
      for (const it of o.items) {
        const key = it.sku || it.name
        if (!map.has(key)) {
          map.set(key, { sku: it.sku, title: it.name, category: it.broadCategory, sold: 0, revenue: 0, cancelled: 0, returned: 0, total: 0, thumb: it.thumbnailUrl })
        }
        const rec = map.get(key)!
        rec.total++
        if (o.isSuccessful) { rec.sold++; rec.revenue += it.paidPrice }
        else if (o.isCancelled) rec.cancelled++
        else if (o.isReturned) rec.returned++
      }
    }
    const all = Array.from(map.values())
    return {
      topRevenue: [...all].filter((p) => p.sold > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 12),
      topCancelled: [...all].filter((p) => p.cancelled > 0).sort((a, b) => b.cancelled - a.cancelled).slice(0, 10),
      topReturned: [...all].filter((p) => p.returned > 0).sort((a, b) => b.returned - a.returned).slice(0, 10),
    }
  }, [scopedOrders])

  // Rule-based insights
  const insights = useMemo(() => {
    const list: Array<{ title: string; detail: string; tone: "emerald" | "amber" | "indigo" }> = []
    if (kpis.cancelRate >= 20) {
      list.push({
        title: `${kpis.cancelRate}% cancellation rate (${kpis.cancelled} orders)`,
        detail: `NPR ${kpis.cancVal.toLocaleString()} gross order value affected. Daraz denies /order/failure_reason/get so responsibility cannot be auto-attributed.`,
        tone: "amber",
      })
    }
    if (snapshot && snapshot.summary.repeatCustomersSuccessful > 0) {
      list.push({
        title: `${snapshot.summary.repeatCustomersSuccessful} verified repeat buyers (${snapshot.summary.repeatCustomerRate}%)`,
        detail: `${snapshot.summary.customersWithSuccessfulPurchases - snapshot.summary.repeatCustomersSuccessful} one-time delivered buyers offer the largest retention opportunity.`,
        tone: "emerald",
      })
    }
    if (snapshot?.categoryBreakdown[0]) {
      const top = snapshot.categoryBreakdown[0]
      list.push({
        title: `Top category: ${top.category}`,
        detail: `${top.unitsSold} delivered units · NPR ${top.netRevenue.toLocaleString()} item revenue.`,
        tone: "indigo",
      })
    }
    return list
  }, [kpis, snapshot])

  const isNegativeRanking = rankMode === "cancelled" || rankMode === "returned"
  const selectedOrders = useMemo(() => {
    if (!snapshot || !selectedCustomer) return []
    const set = new Set(selectedCustomer.orderIds)
    return snapshot.orders.filter((o) => set.has(o.orderId))
  }, [snapshot, selectedCustomer])

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Clean, high-contrast header (Shopify / Stripe style) */}
      <div className="flex flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-stone-900">Daraz Analytics</h1>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              Supabase Live
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {snapshot
              ? `Last synced ${new Date(snapshot.syncedAt).toLocaleString()} · Hourly background sync configured`
              : "Loading analytics snapshot from Supabase..."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-[11px] font-medium">
            {([["all", "All Time"], ["today", "Today"], ["7d", "7D"], ["30d", "30D"], ["90d", "90D"]] as Array<[DatePreset, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setDatePreset(id)}
                className={`rounded-md px-2.5 py-1 transition ${
                  datePreset === id ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Link
            href="/admin/daraz/orders"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <ShoppingBag className="h-3.5 w-3.5" /> Orders
          </Link>

          <button
            type="button"
            onClick={handleLiveSync}
            disabled={syncing || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Live Sync"}
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!snapshot || exporting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-40"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Export Excel
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-stone-200 pb-2">
        {([
          ["overview", "Overview", LayoutDashboard],
          ["customers", "Customers", Award],
          ["products", "Products", Package],
          ["cancellations", "Cancellations & Returns", RotateCcw],
          ["geo", "Geography", MapPin],
        ] as Array<[TabMode, string, any]>).map(([id, label, Icon]) => {
          const active = tab === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                active ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          )
        })}
      </div>

      {loading && !snapshot && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-stone-200 bg-stone-100" />
          ))}
        </div>
      )}

      {snapshot && tab === "overview" && (
        <div className="space-y-5">
          {/* Compact KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Net Delivered Sales", value: `NPR ${kpis.netRev.toLocaleString()}`, sub: `${kpis.delivered} delivered orders`, icon: TrendingUp, tone: "bg-emerald-50 text-emerald-700" },
              { label: "Active Customers", value: kpis.uniqueCusts, sub: `${snapshot.summary.repeatCustomersSuccessful} repeat buyers`, icon: Users, tone: "bg-indigo-50 text-indigo-700" },
              { label: "Average Order Value", value: `NPR ${kpis.aov.toLocaleString()}`, sub: `${kpis.total} total orders`, icon: ShoppingBag, tone: "bg-amber-50 text-amber-700" },
              { label: "Cancelled / Returned", value: `${kpis.cancelRate}% / ${kpis.returnRate}%`, sub: `${kpis.cancelled} cancelled · ${kpis.returned} returned`, icon: ShieldAlert, tone: "bg-red-50 text-red-700" },
            ].map((k) => {
              const Icon = k.icon
              return (
                <div key={k.label} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-stone-500">{k.label}</span>
                    <span className={`rounded-md p-1.5 ${k.tone}`}><Icon className="h-3.5 w-3.5" /></span>
                  </div>
                  <div className="mt-2 text-xl font-semibold tracking-tight text-stone-900">{k.value}</div>
                  <div className="mt-0.5 text-[11px] text-stone-500">{k.sub}</div>
                </div>
              )
            })}
          </div>

          {/* Trend Chart + Completion Funnel */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-stone-900">Revenue Trend</h3>
                <div className="flex rounded-md border border-stone-200 bg-stone-50 p-0.5 text-[11px]">
                  {(["daily", "weekly", "monthly"] as TrendGrain[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setTrendGrain(g)}
                      className={`rounded px-2 py-0.5 capitalize ${trendGrain === g ? "bg-white font-medium text-stone-900 shadow-sm" : "text-stone-500"}`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="revenue" name="Net Sales (NPR)" stroke="#18181b" fill="#e4e4e7" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-stone-900">Order Completion</h3>
                <div className="mt-3 space-y-3">
                  {[
                    { label: "Delivered", count: kpis.delivered, color: "bg-emerald-500" },
                    { label: "Cancelled", count: kpis.cancelled, color: "bg-red-500" },
                    { label: "Returned", count: kpis.returned, color: "bg-amber-500" },
                    { label: "Active / Pending", count: kpis.pending, color: "bg-indigo-500" },
                  ].map((r) => {
                    const pct = kpis.total > 0 ? Math.round((r.count / kpis.total) * 100) : 0
                    return (
                      <div key={r.label}>
                        <div className="flex justify-between text-xs">
                          <span className="text-stone-700">{r.label}</span>
                          <span className="font-medium text-stone-900">{r.count} ({pct}%)</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-stone-100">
                          <div className={`h-full rounded-full ${r.color}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                  <CreditCard className="h-4 w-4 text-stone-500" /> Payment Methods
                </h3>
                <div className="mt-3 space-y-2 text-xs">
                  {paymentData.slice(0, 4).map((p) => (
                    <div key={p.method} className="flex justify-between">
                      <span className="text-stone-600">{p.method}</span>
                      <span className="font-medium text-stone-900">{p.count} orders</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Insights */}
          {insights.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {insights.map((ins) => (
                <div key={ins.title} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-semibold text-stone-900">
                    <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                    {ins.title}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-stone-600">{ins.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {snapshot && tab === "customers" && (
        <div className="space-y-4">
          {/* Loyalty Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {snapshot.loyaltyTierDistribution.map((t) => {
              const st = TIER_STYLES[t.tier]
              const active = tierFilter === t.tier
              return (
                <button
                  key={t.tier}
                  type="button"
                  onClick={() => setTierFilter(active ? "all" : t.tier)}
                  className={`rounded-xl border p-3.5 text-left transition ${st.card} ${active ? "ring-2 ring-stone-900" : "hover:shadow-sm"}`}
                >
                  <div className={`text-[11px] font-semibold ${st.accent}`}>{t.tier}</div>
                  <div className="mt-1 text-xl font-semibold text-stone-900">{t.customerCount}</div>
                  <div className="text-[10px] text-stone-500">NPR {t.netPurchaseValue.toLocaleString()}</div>
                </button>
              )
            })}
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer name, phone, city..."
                className="w-full rounded-lg border border-stone-200 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <select value={rankMode} onChange={(e) => setRankMode(e.target.value as RankMode)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value="rfm">Rank: Overall RFM</option>
              <option value="spend">Rank: Highest Spend</option>
              <option value="orders">Rank: Most Delivered</option>
              <option value="repeat">Rank: Repeat Buyers</option>
              <option value="cancelled">Rank: Most Cancelled</option>
              <option value="returned">Rank: Most Returned</option>
              <option value="newest">Rank: Newest Buyers</option>
              <option value="inactive">Rank: Most Inactive</option>
            </select>
            <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value="all">All Categories</option>
              {BROAD_CATEGORY_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select value={topN} onChange={(e) => setTopN(Number(e.target.value))} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value={10}>Top 10</option>
              <option value={25}>Top 25</option>
              <option value={50}>Top 50</option>
              <option value={0}>All</option>
            </select>
          </div>

          {/* Customer Cards with Thumbnail Strips */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredCustomers.map((c, idx) => {
              const metric = getRankMetricDisplay(c, rankMode)
              const cOrders = ordersByCust.get(c.customerId) || []
              const thumbs = cOrders.flatMap((o) => o.items.map((it) => ({ it, o }))).slice(0, 4)
              const isRevealed = revealedPhones.has(c.customerId)
              const phoneDisplay = isRevealed && c.phone ? c.phone : c.maskedPhone

              return (
                <div
                  key={c.customerId}
                  onClick={() => setSelectedCustomer(c)}
                  className="cursor-pointer rounded-xl border border-stone-200 bg-white p-4 shadow-sm transition hover:border-stone-400 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-stone-900 text-xs font-semibold text-white">
                        {getInitials(c.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-stone-900">{c.name}</span>
                          {idx < 3 && !isNegativeRanking && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                        </div>
                        <div className="text-[11px] text-stone-500">#{idx + 1} · {c.city}</div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[10px] text-stone-500">{metric.label}</div>
                      <div className={`text-xs font-bold ${isNegativeRanking ? "text-red-700" : "text-stone-900"}`}>{metric.value}</div>
                    </div>
                  </div>

                  {/* Masked Phone Reveal + Copy */}
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px]" onClick={(e) => e.stopPropagation()}>
                    <span className="font-mono text-stone-700">{phoneDisplay}</span>
                    <div className="flex items-center gap-1">
                      {c.phone && (
                        <button type="button" onClick={() => toggleRevealPhone(c.customerId)} className="rounded p-1 text-stone-500 hover:bg-stone-200" title={isRevealed ? "Hide" : "Reveal"}>
                          {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </button>
                      )}
                      <button type="button" onClick={() => handleCopy(c.customerId, c.phone || c.maskedPhone)} className="rounded p-1 text-stone-500 hover:bg-stone-200" title="Copy phone">
                        {copiedId === c.customerId ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      </button>
                    </div>
                  </div>

                  {/* Order counts & Tier */}
                  <div className="mt-2.5 flex items-center justify-between text-[11px]">
                    <span className={`rounded-full px-2 py-0.5 font-medium ${TIER_STYLES[c.loyaltyTier].badge}`}>{c.loyaltyTier}</span>
                    <span className="text-stone-500">
                      <span className="text-emerald-700 font-medium">{c.successfulOrders}D</span> ·{" "}
                      <span className="text-red-600">{c.cancelledOrders}C</span> ·{" "}
                      <span className="text-amber-600">{c.returnedOrders}R</span>
                    </span>
                  </div>

                  {/* Thumbnail Strip */}
                  {thumbs.length > 0 && (
                    <div className="mt-3 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {thumbs.map(({ it, o }, i) => (
                        <button
                          key={`${it.orderItemId}-${i}`}
                          type="button"
                          onClick={() => setSelectedItemDetail({ item: it, order: o })}
                          className="h-10 w-10 overflow-hidden rounded-md border border-stone-200 bg-stone-100 hover:ring-2 hover:ring-stone-900"
                          title={it.name}
                        >
                          {it.thumbnailUrl ? (
                            <img src={it.thumbnailUrl} alt={it.name} className="h-full w-full object-cover" />
                          ) : (
                            <Package className="m-auto h-4 w-4 text-stone-400" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {snapshot && tab === "products" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-stone-900">Top Revenue Products</h3>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {productIntel.topRevenue.map((p, i) => (
                <div key={p.sku || p.title} className="flex items-center gap-3 rounded-xl border border-stone-200 p-3">
                  {p.thumb ? <img src={p.thumb} alt={p.title} className="h-14 w-14 rounded-lg object-cover" /> : <div className="h-14 w-14 rounded-lg bg-stone-100" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-stone-900">#{i + 1} {p.title}</div>
                    <div className="text-[11px] text-stone-500">{p.category} · {p.sold} sold</div>
                    <div className="mt-1 text-xs font-bold text-stone-900">NPR {Math.round(p.revenue).toLocaleString()}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {snapshot && tab === "cancellations" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            Daraz API permission is currently denied for <code>/order/failure_reason/get</code> and <code>/order/reverse/return/detail/list</code>. Responsibility (customer/seller/logistics) is marked <strong>Unknown</strong> and never fabricated.
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-red-700"><XCircle className="h-4 w-4" /> Top Cancelled Products ({kpis.cancelled} orders)</h3>
              <div className="mt-3 space-y-2">
                {productIntel.topCancelled.map((p) => (
                  <div key={p.sku || p.title} className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 p-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {p.thumb && <img src={p.thumb} alt={p.title} className="h-8 w-8 rounded object-cover" />}
                      <span className="truncate font-medium text-stone-800">{p.title}</span>
                    </div>
                    <span className="shrink-0 font-semibold text-red-700">{p.cancelled} can ({Math.round((p.cancelled / Math.max(p.total, 1)) * 100)}%)</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700"><RotateCcw className="h-4 w-4" /> Top Returned Products ({kpis.returned} orders)</h3>
              <div className="mt-3 space-y-2">
                {productIntel.topReturned.map((p) => (
                  <div key={p.sku || p.title} className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 p-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {p.thumb && <img src={p.thumb} alt={p.title} className="h-8 w-8 rounded object-cover" />}
                      <span className="truncate font-medium text-stone-800">{p.title}</span>
                    </div>
                    <span className="shrink-0 font-semibold text-amber-700">{p.returned} ret ({Math.round((p.returned / Math.max(p.total, 1)) * 100)}%)</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {snapshot && tab === "geo" && (
        <NepalGeographyMap
          customers={snapshot.customers}
          orders={scopedOrders}
          onSelectCustomer={(c) => setSelectedCustomer(c)}
        />
      )}

      {/* Thumbnail Product/Order Detail Modal */}
      {selectedItemDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setSelectedItemDetail(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="text-sm font-semibold text-stone-900">Order Item Detail</h3>
              <button type="button" onClick={() => setSelectedItemDetail(null)} className="rounded p-1 hover:bg-stone-100"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 flex gap-3">
              {selectedItemDetail.item.thumbnailUrl && (
                <img src={selectedItemDetail.item.thumbnailUrl} alt={selectedItemDetail.item.name} className="h-20 w-20 rounded-lg object-cover" />
              )}
              <div className="text-xs">
                <div className="font-semibold text-stone-900">{selectedItemDetail.item.name}</div>
                <div className="mt-1 text-stone-500">SKU: {selectedItemDetail.item.sku}</div>
                <div className="mt-1 font-medium text-stone-900">NPR {selectedItemDetail.item.paidPrice.toLocaleString()}</div>
                <div className="mt-1 text-stone-500">Order #{selectedItemDetail.order.orderNumber} · {selectedItemDetail.order.createdAt.slice(0, 10)} · {selectedItemDetail.order.status.toUpperCase()}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Customer 360 Profile Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setSelectedCustomer(null)}>
          <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-stone-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-stone-900 text-sm font-bold text-white">
                  {getInitials(selectedCustomer.name)}
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-stone-900">{selectedCustomer.name}</h2>
                  <p className="text-xs text-stone-500">{selectedCustomer.customerId} · {selectedCustomer.city}, {selectedCustomer.province}</p>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedCustomer(null)} className="rounded p-1 hover:bg-stone-100"><X className="h-4 w-4" /></button>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
              <span className="font-mono font-medium text-stone-800">
                {revealedPhones.has(selectedCustomer.customerId) && selectedCustomer.phone ? selectedCustomer.phone : selectedCustomer.maskedPhone}
              </span>
              <div className="flex items-center gap-1.5">
                {selectedCustomer.phone && (
                  <button type="button" onClick={() => toggleRevealPhone(selectedCustomer.customerId)} className="rounded bg-white px-2 py-1 text-[11px] font-medium shadow-sm hover:bg-stone-100">
                    {revealedPhones.has(selectedCustomer.customerId) ? "Hide" : "Reveal"}
                  </button>
                )}
                <button type="button" onClick={() => handleCopy("drawer", selectedCustomer.phone || selectedCustomer.maskedPhone)} className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[11px] font-medium shadow-sm hover:bg-stone-100">
                  {copiedId === "drawer" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copiedId === "drawer" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-stone-50 p-3"><div className="text-[10px] text-stone-500">RFM</div><div className="text-base font-bold">{selectedCustomer.rfmScore} / 100</div></div>
              <div className="rounded-xl bg-stone-50 p-3"><div className="text-[10px] text-stone-500">Tier</div><div className="text-sm font-bold">{selectedCustomer.loyaltyTier}</div></div>
              <div className="rounded-xl bg-stone-50 p-3"><div className="text-[10px] text-stone-500">Net Spend</div><div className="text-base font-bold">NPR {selectedCustomer.netPurchaseValue.toLocaleString()}</div></div>
            </div>

            <h3 className="mt-5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
              <Calendar className="h-3.5 w-3.5" /> Purchase Timeline ({selectedOrders.length})
            </h3>
            <div className="mt-3 space-y-3 border-l-2 border-stone-200 pl-4">
              {selectedOrders.map((o) => (
                <div key={o.orderId} className="relative rounded-xl border border-stone-200 bg-white p-3 text-xs">
                  <span className={`absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full ${o.isSuccessful ? "bg-emerald-500" : o.isCancelled ? "bg-red-500" : "bg-amber-500"}`} />
                  <div className="flex justify-between font-medium">
                    <span>#{o.orderNumber}</span>
                    <span className="uppercase text-[10px]">{o.status}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-stone-500">{o.createdAt.slice(0, 10)} · NPR {o.netAmount.toLocaleString()} · {o.paymentMethod}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {o.items.map((it) => (
                      <button
                        key={it.orderItemId}
                        type="button"
                        onClick={() => setSelectedItemDetail({ item: it, order: o })}
                        className="h-10 w-10 overflow-hidden rounded border border-stone-200 hover:ring-2 hover:ring-stone-900"
                        title={it.name}
                      >
                        {it.thumbnailUrl ? <img src={it.thumbnailUrl} alt={it.name} className="h-full w-full object-cover" /> : <Package className="m-auto h-4 w-4 text-stone-400" />}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
