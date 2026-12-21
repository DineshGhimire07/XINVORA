"use client"

import React, { useMemo, useState } from "react"
import {
  RefreshCw,
  Download,
  Sparkles,
  Search,
  RotateCcw,
  CheckSquare,
  Square,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react"
import { BROAD_CATEGORY_GROUPS, type BroadCategoryGroup } from "@/lib/daraz/category-groups"
import type { InventoryAuditSnapshot, InventoryProductRecord } from "@/services/daraz-inventory-audit.service"

const PAGE_SIZE = 20

export default function DarazRelistingAuditPanel() {
  const [snapshot, setSnapshot] = useState<InventoryAuditSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "Active" | "Inactive">("all")
  const [stockFilter, setStockFilter] = useState<"all" | "in" | "out">("all")
  const [ageFilter, setAgeFilter] = useState<number>(0)
  const [salesFilter, setSalesFilter] = useState<"all" | "no90" | "no30" | "withSales">("all")
  const [broadCatFilter, setBroadCatFilter] = useState<"all" | BroadCategoryGroup>("all")
  const [sortBy, setSortBy] = useState<"oldest" | "newest" | "stock" | "sales" | "price">("oldest")
  const [page, setPage] = useState(1)

  // Selection (stable Daraz item IDs)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Export state
  const [exporting, setExporting] = useState(false)
  const [exportStatus, setExportStatus] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const handleRefresh = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/daraz/inventory", { cache: "no-store" })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`)
      }
      setSnapshot(json.data)
      setPage(1)
    } catch (e: any) {
      setError(e?.message || "Failed to fetch live Daraz inventory.")
    } finally {
      setLoading(false)
    }
  }

  const applyRelistingPreset = () => {
    setStatusFilter("Active")
    setStockFilter("in")
    setAgeFilter(30)
    setSalesFilter("no90")
    setBroadCatFilter("all")
    setSortBy("oldest")
    setPage(1)
  }

  const resetFilters = () => {
    setSearch("")
    setStatusFilter("all")
    setStockFilter("all")
    setAgeFilter(0)
    setSalesFilter("all")
    setBroadCatFilter("all")
    setSortBy("oldest")
    setPage(1)
  }

  const filtered = useMemo<InventoryProductRecord[]>(() => {
    if (!snapshot) return []
    const q = search.trim().toLowerCase()
    const list = snapshot.products.filter((p) => {
      if (statusFilter === "Active" && p.status !== "Active") return false
      if (statusFilter === "Inactive" && p.status === "Active") return false
      if (stockFilter === "in" && !p.inStock) return false
      if (stockFilter === "out" && p.inStock) return false
      if (ageFilter > 0 && (p.listingAgeDays === null || p.listingAgeDays < ageFilter)) return false
      if (salesFilter === "no90" && (!p.salesHistoryAvailable || p.unitsSold90d !== 0)) return false
      if (salesFilter === "no30" && (!p.salesHistoryAvailable || p.unitsSold30d !== 0)) return false
      if (salesFilter === "withSales" && (!p.salesHistoryAvailable || (p.unitsSold90d ?? 0) === 0)) return false
      if (broadCatFilter !== "all" && p.broadCategory !== broadCatFilter) return false
      if (q) {
        const hay = `${p.title} ${p.itemId} ${p.primarySku}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return list.sort((a, b) => {
      if (sortBy === "oldest") return (b.listingAgeDays ?? -1) - (a.listingAgeDays ?? -1)
      if (sortBy === "newest") return (a.listingAgeDays ?? 99999) - (b.listingAgeDays ?? 99999)
      if (sortBy === "stock") return (b.totalAvailableStock ?? -1) - (a.totalAvailableStock ?? -1)
      if (sortBy === "sales") return (b.unitsSold90d ?? -1) - (a.unitsSold90d ?? -1)
      return b.price - a.price
    })
  }, [snapshot, search, statusFilter, stockFilter, ageFilter, salesFilter, broadCatFilter, sortBy])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const p of pageItems) next.add(p.itemId)
      return next
    })
  }

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filtered.map((p) => p.itemId)))
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
  }

  const handleDownloadZip = async () => {
    if (selectedIds.size === 0 || exporting) return
    setExporting(true)
    setExportError(null)
    setExportStatus(`Starting disk-based ZIP export for ${selectedIds.size} selected product(s)...`)
    try {
      const startRes = await fetch("/api/admin/daraz/inventory/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemIds: Array.from(selectedIds) }),
      })
      const startJson = await startRes.json()
      if (!startRes.ok || !startJson.success || !startJson.jobId) {
        throw new Error(startJson.error || `Export failed to start (HTTP ${startRes.status})`)
      }

      const jobId: string = startJson.jobId
      while (true) {
        await new Promise((r) => setTimeout(r, 1500))
        const pollRes = await fetch(`/api/admin/daraz/inventory/export?jobId=${encodeURIComponent(jobId)}`, {
          cache: "no-store",
        })
        const pollJson = await pollRes.json()
        if (!pollRes.ok || !pollJson.success) {
          throw new Error(pollJson.error || "Lost track of export job.")
        }
        const job = pollJson.job
        if (job.status === "RUNNING") {
          setExportStatus(
            `Processed ${job.processed}/${job.total} · ${job.imagesDownloaded} images downloaded · ${job.succeeded} ok, ${job.incomplete} incomplete, ${job.failed} failed — ${job.currentProduct}`
          )
        } else if (job.status === "ZIPPING") {
          setExportStatus(`Finalizing ZIP archive on disk (${job.processed}/${job.total} products, ${job.imagesDownloaded} images)...`)
        } else if (job.status === "FAILED") {
          throw new Error(job.error || "Export job failed.")
        } else if (job.status === "READY") {
          const mb = job.zipSize ? `${(job.zipSize / (1024 * 1024)).toFixed(1)} MB` : "ready"
          setExportStatus(
            `Export ready (${mb}): ${job.succeeded} ok, ${job.incomplete} incomplete, ${job.failed} failed, ${job.imagesDownloaded} images. Starting download...`
          )
          const a = document.createElement("a")
          a.href = `/api/admin/daraz/inventory/export?jobId=${encodeURIComponent(jobId)}&download=1`
          a.download = `XINVORA_Products_${new Date().toISOString().slice(0, 10)}.zip`
          document.body.appendChild(a)
          a.click()
          a.remove()
          break
        }
      }
    } catch (e: any) {
      setExportError(e?.message || "Failed to export ZIP.")
      setExportStatus(null)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div id="bulk-zip-export-panel" className="mb-8 scroll-mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">
            Live Daraz Inventory Audit & Bulk ZIP Export
          </h2>
          <p className="text-xs text-stone-500">
            {snapshot
              ? `Last synced: ${new Date(snapshot.syncedAt).toLocaleString()} · Order coverage: last ${snapshot.orderHistoryDays} days${snapshot.orderHistoryComplete ? "" : " (partial)"}`
              : "Click Refresh Inventory to fetch live Daraz products (filter=all) with 90-day sales mapping."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Refreshing..." : "Refresh Inventory"}
          </button>

          <button
            type="button"
            onClick={applyRelistingPreset}
            disabled={!snapshot}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Relisting Candidates
            {snapshot ? ` (${snapshot.summary.relistingCandidates})` : ""}
          </button>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={selectedIds.size === 0 || exporting}
            className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-40"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Download Selected Products (ZIP){selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {exportError && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{exportError}</span>
        </div>
      )}
      {exportStatus && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {exportStatus}
        </div>
      )}

      {snapshot && (
        <>
          {/* Summary cards */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {[
              { label: "Total", value: snapshot.summary.totalProducts },
              { label: "Active", value: snapshot.summary.activeProducts },
              { label: "In Stock", value: snapshot.summary.inStockProducts },
              { label: "Out of Stock", value: snapshot.summary.outOfStockProducts },
              { label: "30+ Days", value: snapshot.summary.olderThan30Days },
              { label: "60+ Days", value: snapshot.summary.olderThan60Days },
              { label: "No Sales 90d", value: snapshot.summary.noSales90d },
              { label: "Relisting", value: snapshot.summary.relistingCandidates },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <div className="text-[11px] font-medium text-stone-500">{stat.label}</div>
                <div className="mt-1 text-lg font-semibold text-stone-900">{stat.value}</div>
              </div>
            ))}
          </div>

          {/* Filters */}
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                placeholder="Search title, SKU, item ID..."
                className="w-full rounded-lg border border-stone-300 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as any); setPage(1) }} className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs">
              <option value="all">All Status</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive / Other</option>
            </select>
            <select value={stockFilter} onChange={(e) => { setStockFilter(e.target.value as any); setPage(1) }} className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs">
              <option value="all">All Stock</option>
              <option value="in">In Stock</option>
              <option value="out">Out of Stock</option>
            </select>
            <select value={ageFilter} onChange={(e) => { setAgeFilter(Number(e.target.value)); setPage(1) }} className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs">
              <option value={0}>All Ages</option>
              <option value={7}>7+ days</option>
              <option value={15}>15+ days</option>
              <option value={30}>30+ days</option>
              <option value={60}>60+ days</option>
              <option value={90}>90+ days</option>
            </select>
            <select value={salesFilter} onChange={(e) => { setSalesFilter(e.target.value as any); setPage(1) }} className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs">
              <option value="all">All Sales</option>
              <option value="no90">No sales 90d</option>
              <option value="no30">No sales 30d</option>
              <option value="withSales">With sales 90d</option>
            </select>
            <select value={broadCatFilter} onChange={(e) => { setBroadCatFilter(e.target.value as any); setPage(1) }} className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs">
              <option value="all">All Categories</option>
              {BROAD_CATEGORY_GROUPS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>

          {/* Selection & Sort bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-stone-900">
                Showing {filtered.length} filtered · {selectedIds.size} selected
              </span>
              <button type="button" onClick={selectPage} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-50">
                Select Page
              </button>
              <button type="button" onClick={selectAllFiltered} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-50">
                Select All Filtered ({filtered.length})
              </button>
              {selectedIds.size > 0 && (
                <button type="button" onClick={clearSelection} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-50">
                  Clear Selection
                </button>
              )}
              <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 rounded border border-stone-300 px-2 py-1 hover:bg-stone-50">
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="rounded-lg border border-stone-300 px-2 py-1 text-xs">
              <option value="oldest">Sort: Oldest first</option>
              <option value="newest">Sort: Newest first</option>
              <option value="stock">Sort: Stock (high→low)</option>
              <option value="sales">Sort: Sales 90d (high→low)</option>
              <option value="price">Sort: Price (high→low)</option>
            </select>
          </div>

          {/* Table */}
          <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 text-[11px] font-medium text-stone-600">
                <tr>
                  <th className="w-8 px-3 py-2">Sel</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Age</th>
                  <th className="px-3 py-2">Stock</th>
                  <th className="px-3 py-2">Price</th>
                  <th className="px-3 py-2">Sales (90d)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {pageItems.map((p) => {
                  const checked = selectedIds.has(p.itemId)
                  return (
                    <tr key={p.itemId} className={checked ? "bg-amber-50/40" : "hover:bg-stone-50"}>
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => toggleItem(p.itemId)} className="text-stone-700">
                          {checked ? <CheckSquare className="h-4 w-4 text-stone-900" /> : <Square className="h-4 w-4 text-stone-400" />}
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          {p.thumbnailUrl ? (
                            <img src={p.thumbnailUrl} alt={p.title} className="h-9 w-9 rounded object-cover" />
                          ) : (
                            <div className="h-9 w-9 rounded bg-stone-100" />
                          )}
                          <div className="min-w-0">
                            <div className="max-w-[260px] truncate font-medium text-stone-900">{p.title}</div>
                            <div className="text-[11px] text-stone-500">
                              ID: {p.itemId} · {p.variantCount > 1 ? `${p.variantCount} variants` : p.primarySku}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2">{p.broadCategory}</td>
                      <td className="px-3 py-2">{p.status}</td>
                      <td className="px-3 py-2">{p.listingAgeDays !== null ? `${p.listingAgeDays}d` : "Unknown"}</td>
                      <td className="px-3 py-2">{p.totalAvailableStock ?? "Unknown"}</td>
                      <td className="px-3 py-2">
                        {p.specialPrice ? `NPR ${p.specialPrice} (${p.price})` : `NPR ${p.price}`}
                      </td>
                      <td className="px-3 py-2">
                        {p.salesHistoryAvailable ? p.unitsSold90d : "Unknown"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-3 flex items-center justify-end gap-2 text-xs">
              <button type="button" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="inline-flex items-center gap-1 rounded border border-stone-300 px-2 py-1 disabled:opacity-40">
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <span>Page {safePage} / {totalPages}</span>
              <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} className="inline-flex items-center gap-1 rounded border border-stone-300 px-2 py-1 disabled:opacity-40">
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
