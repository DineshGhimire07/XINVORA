"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import {
  TrendingUp,
  Search,
  Upload,
  Sparkles,
  Package,
  AlertCircle,
  X,
  CheckSquare,
  Square,
  BarChart3,
  Info,
} from "lucide-react"
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts"
import { BROAD_CATEGORY_GROUPS } from "@/lib/daraz/category-groups"
import type { GrowthProductItem, GrowthSegment } from "@/app/api/admin/daraz/growth/route"

interface GrowthPayload {
  trafficApiAvailable: boolean
  trafficNote: string
  generatedAt: string
  totalProducts: number
  segmentCounts: Record<GrowthSegment, number>
  methodComparison: Array<{
    method: "API" | "MANUAL"
    totalProducts: number
    withSales: number
    deliveredUnits: number
    revenue: number
    avgRevenuePerProduct: number
  }>
  products: GrowthProductItem[]
}

const SEGMENTS: GrowthSegment[] = [
  "Winning",
  "Restock",
  "High Cancel/Return",
  "Dead Stock",
  "Low Visibility",
  "Steady",
]

const SEGMENT_BADGE: Record<GrowthSegment, string> = {
  Winning: "bg-emerald-100 text-emerald-800",
  Restock: "bg-indigo-100 text-indigo-800",
  "High Cancel/Return": "bg-red-100 text-red-800",
  "Dead Stock": "bg-amber-100 text-amber-800",
  "Low Visibility": "bg-slate-200 text-slate-700",
  Steady: "bg-stone-100 text-stone-700",
}

export default function DarazGrowthClient() {
  const [data, setData] = useState<GrowthPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [segmentFilter, setSegmentFilter] = useState<"all" | GrowthSegment>("all")
  const [catFilter, setCatFilter] = useState("all")
  const [methodFilter, setMethodFilter] = useState<"all" | "API" | "MANUAL">("all")
  const [stockFilter, setStockFilter] = useState<"all" | "in" | "out">("all")
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState<"revenue" | "delivered" | "cancelRate" | "stock">("revenue")
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<Set<string>>(new Set())
  const [activeProduct, setActiveProduct] = useState<GrowthProductItem | null>(null)

  // Optional imported Business Advisor CSV traffic map (itemId -> { views, visitors })
  const [trafficMap, setTrafficMap] = useState<Record<string, { views: number; visitors: number }>>({})
  const [importMsg, setImportMsg] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch("/api/admin/daraz/growth", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j.success) throw new Error(j.error || "Failed to load")
        setData(j)
      })
      .catch((e) => setError(e?.message || "Failed to load growth studio."))
      .finally(() => setLoading(false))
  }, [])

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    const lines = text.split(/\r?\n/).filter(Boolean)
    if (lines.length < 2) {
      setImportMsg("CSV appears empty.")
      return
    }
    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/"/g, ""))
    const idIdx = headers.findIndex((h) => /product\s*id|item\s*id/.test(h))
    const viewIdx = headers.findIndex((h) => /page\s*view|views/.test(h))
    const visIdx = headers.findIndex((h) => /visitor/.test(h))
    if (idIdx === -1 || viewIdx === -1) {
      setImportMsg("CSV must include Product ID / Item ID and Page Views / Views columns.")
      return
    }
    const next: Record<string, { views: number; visitors: number }> = { ...trafficMap }
    let matched = 0
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",").map((c) => c.trim().replace(/"/g, ""))
      const id = cols[idIdx]
      if (!id) continue
      next[id] = {
        views: Number(cols[viewIdx] || 0) || 0,
        visitors: visIdx !== -1 ? Number(cols[visIdx] || 0) || 0 : 0,
      }
      matched++
    }
    setTrafficMap(next)
    setImportMsg(`Imported traffic metrics for ${matched} product row(s) from ${file.name}.`)
    if (fileRef.current) fileRef.current.value = ""
  }

  const filtered = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    const list = data.products.filter((p) => {
      if (segmentFilter !== "all" && p.segment !== segmentFilter) return false
      if (catFilter !== "all" && p.broadCategory !== catFilter) return false
      if (methodFilter !== "all" && p.uploadMethod !== methodFilter) return false
      if (stockFilter === "in" && p.stock <= 0) return false
      if (stockFilter === "out" && p.stock > 0) return false
      if (q) {
        const hay = `${p.title} ${p.sellerSku} ${p.itemId}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    return list.sort((a, b) => {
      if (sortBy === "delivered") return b.deliveredUnits - a.deliveredUnits
      if (sortBy === "cancelRate") return b.cancelRate - a.cancelRate
      if (sortBy === "stock") return b.stock - a.stock
      return b.revenue - a.revenue
    })
  }, [data, segmentFilter, catFilter, methodFilter, stockFilter, search, sortBy])

  const toggleCampaign = (id: string) => {
    setSelectedCampaignIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="flex items-center gap-2 text-xl font-semibold text-stone-900">
              <Sparkles className="h-5 w-5 text-amber-500" />
              Product Growth Studio
            </h1>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              Supabase Powered
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Rule-based growth segments, Manual vs. API performance comparison, and Business Advisor CSV traffic import.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".csv" onChange={handleCsvImport} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-800 hover:bg-stone-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Business Advisor CSV
          </button>
          {selectedCampaignIds.size > 0 && (
            <span className="rounded-lg bg-stone-900 px-3 py-2 text-xs font-medium text-white">
              {selectedCampaignIds.size} selected for campaign
            </span>
          )}
        </div>
      </div>

      {/* Traffic API Availability Notice */}
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <strong>Traffic API Status:</strong> Daraz Nepal OpenAPI does not expose product views, unique visitors, or add-to-cart counts (<code>/product/traffic/get</code> invalid, <code>/seller/metrics/get</code> permission denied). Traffic metrics remain marked <em>Unavailable</em> until you import a Business Advisor CSV.
        </div>
      </div>

      {importMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {importMsg}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4" />
          {error}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-stone-100" />
          ))}
        </div>
      )}

      {data && (
        <>
          {/* Clickable Growth Segment Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {SEGMENTS.map((seg) => {
              const active = segmentFilter === seg
              return (
                <button
                  key={seg}
                  type="button"
                  onClick={() => setSegmentFilter(active ? "all" : seg)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    active ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white hover:border-stone-400"
                  }`}
                >
                  <div className={`text-[11px] font-medium ${active ? "text-stone-300" : "text-stone-500"}`}>{seg}</div>
                  <div className="mt-1 text-xl font-bold">{data.segmentCounts[seg] || 0}</div>
                </button>
              )
            })}
          </div>

          {/* Manual vs API Comparison */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                <BarChart3 className="h-4 w-4 text-stone-500" />
                Manual vs. API Uploaded Performance
              </h3>
              <p className="text-[11px] text-stone-500">
                Note: Manual listings are older on average; listing age affects cumulative orders and revenue.
              </p>
              <div className="mt-3 h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.methodComparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis dataKey="method" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="revenue" name="Delivered Revenue (NPR)" fill="#18181b" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              {data.methodComparison.map((m) => (
                <div key={m.method} className="rounded-xl border border-stone-100 bg-stone-50 p-3.5 text-xs">
                  <div className="font-semibold text-stone-900">{m.method} Listings ({m.totalProducts})</div>
                  <div className="mt-1 text-stone-600">{m.withSales} with sales · {m.deliveredUnits} delivered units</div>
                  <div className="mt-1 font-bold text-stone-900">NPR {m.revenue.toLocaleString()} (avg NPR {m.avgRevenuePerProduct})</div>
                </div>
              ))}
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, SKU, item ID..."
                className="w-full rounded-lg border border-stone-200 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value="all">All Categories</option>
              {BROAD_CATEGORY_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value as any)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value="all">All Methods</option>
              <option value="MANUAL">Manual Only</option>
              <option value="API">API Only</option>
            </select>
            <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as any)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value="all">All Stock</option>
              <option value="in">In Stock</option>
              <option value="out">Out of Stock</option>
            </select>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
              <option value="revenue">Sort: Revenue</option>
              <option value="delivered">Sort: Delivered Units</option>
              <option value="cancelRate">Sort: Cancel Rate</option>
              <option value="stock">Sort: Stock</option>
            </select>
          </div>

          <div className="text-xs text-stone-500">Showing {filtered.length} product(s)</div>

          {/* Visual Product Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.slice(0, 60).map((p) => {
              const checked = selectedCampaignIds.has(p.itemId)
              const t = trafficMap[p.itemId]
              return (
                <div
                  key={p.itemId}
                  onClick={() => setActiveProduct(p)}
                  className="cursor-pointer rounded-xl border border-stone-200 bg-white p-4 shadow-sm transition hover:border-stone-400 hover:shadow-md"
                >
                  <div className="flex items-start gap-3">
                    {p.thumbnailUrl ? (
                      <img src={p.thumbnailUrl} alt={p.title} className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-stone-100">
                        <Package className="h-5 w-5 text-stone-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${SEGMENT_BADGE[p.segment]}`}>
                          {p.segment}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleCampaign(p.itemId) }}
                          className="text-stone-500 hover:text-stone-900"
                          title="Select for campaign"
                        >
                          {checked ? <CheckSquare className="h-4 w-4 text-stone-900" /> : <Square className="h-4 w-4" />}
                        </button>
                      </div>
                      <div className="mt-1 truncate text-xs font-semibold text-stone-900">{p.title}</div>
                      <div className="text-[10px] text-stone-500">{p.broadCategory} · {p.uploadMethod} · Stock: {p.stock}</div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-2 text-center text-[11px]">
                    <div><div className="text-[10px] text-stone-500">Revenue</div><div className="font-semibold">NPR {p.revenue.toLocaleString()}</div></div>
                    <div><div className="text-[10px] text-stone-500">Delivered</div><div className="font-semibold">{p.deliveredUnits}</div></div>
                    <div><div className="text-[10px] text-stone-500">Views</div><div className="font-semibold">{t ? t.views : "N/A"}</div></div>
                  </div>

                  <p className="mt-2 line-clamp-2 text-[11px] text-stone-600">{p.recommendation}</p>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Detail Drawer */}
      {activeProduct && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setActiveProduct(null)}>
          <div className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-stone-100 pb-4">
              <div className="flex items-center gap-3">
                {activeProduct.thumbnailUrl && (
                  <img src={activeProduct.thumbnailUrl} alt={activeProduct.title} className="h-14 w-14 rounded-lg object-cover" />
                )}
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">{activeProduct.title}</h2>
                  <p className="text-xs text-stone-500">ID: {activeProduct.itemId} · {activeProduct.sellerSku}</p>
                </div>
              </div>
              <button type="button" onClick={() => setActiveProduct(null)} className="rounded p-1 hover:bg-stone-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-stone-50 p-3">Segment: <strong>{activeProduct.segment}</strong></div>
              <div className="rounded-xl bg-stone-50 p-3">Method: <strong>{activeProduct.uploadMethod}</strong></div>
              <div className="rounded-xl bg-stone-50 p-3">Delivered: <strong>{activeProduct.deliveredUnits}</strong></div>
              <div className="rounded-xl bg-stone-50 p-3">Revenue: <strong>NPR {activeProduct.revenue.toLocaleString()}</strong></div>
              <div className="rounded-xl bg-stone-50 p-3">Cancel Rate: <strong>{activeProduct.cancelRate}%</strong></div>
              <div className="rounded-xl bg-stone-50 p-3">Return Rate: <strong>{activeProduct.returnRate}%</strong></div>
            </div>

            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs text-stone-700">
              <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600" /> Recommendation
              </div>
              <p className="mt-1">{activeProduct.recommendation}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
