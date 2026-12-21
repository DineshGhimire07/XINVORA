"use client"

import React, { useMemo, useState } from "react"
import Link from "next/link"
import { RefreshCw, Search, ShoppingBag, ArrowLeft, AlertCircle, X } from "lucide-react"
import type { DarazCustomersSnapshot, DarazOrderRecord } from "@/services/daraz-customers.service"

type Preset = "all" | "successful" | "cancelled" | "returned" | "active"

export default function DarazOrdersClient() {
  const [snapshot, setSnapshot] = useState<DarazCustomersSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [preset, setPreset] = useState<Preset>("all")
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "highValue" | "lowValue">("newest")
  const [selectedOrder, setSelectedOrder] = useState<DarazOrderRecord | null>(null)

  const handleLoad = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/admin/daraz/customers", { cache: "no-store" })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      setSnapshot(json.data)
    } catch (e: any) {
      setError(e?.message || "Failed to load orders.")
    } finally {
      setLoading(false)
    }
  }

  const filtered = useMemo(() => {
    if (!snapshot) return []
    const q = search.trim().toLowerCase()
    const list = snapshot.orders.filter((o) => {
      if (preset === "successful" && !o.isSuccessful) return false
      if (preset === "cancelled" && !o.isCancelled) return false
      if (preset === "returned" && !o.isReturned) return false
      if (preset === "active" && (o.isSuccessful || o.isCancelled || o.isReturned)) return false
      if (q) {
        const hay = `${o.orderId} ${o.orderNumber} ${o.customerId} ${o.city} ${o.items.map((i) => `${i.name} ${i.sku}`).join(" ")}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    return list.sort((a, b) => {
      if (sortBy === "newest") return b.createdAt.localeCompare(a.createdAt)
      if (sortBy === "oldest") return a.createdAt.localeCompare(b.createdAt)
      if (sortBy === "highValue") return b.netAmount - a.netAmount
      return a.netAmount - b.netAmount
    })
  }, [snapshot, preset, search, sortBy])

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div>
          <Link href="/admin/daraz/customers" className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Customer CRM
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-xl font-semibold text-stone-900">
            <ShoppingBag className="h-5 w-5" />
            All Daraz Orders (Read-Only)
          </h1>
          <p className="text-xs text-stone-500">
            {snapshot ? `Synced: ${new Date(snapshot.syncedAt).toLocaleString()} · ${snapshot.orders.length} total orders` : "Click Live Sync to fetch all historical orders."}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoad}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Syncing..." : "Live Sync Orders"}
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {snapshot && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["all", "All Orders"],
                ["successful", "Actual Successful Sales"],
                ["cancelled", "Cancelled Only"],
                ["returned", "Returned / Shipped-Back"],
                ["active", "Active / Pending / Shipped"],
              ] as Array<[Preset, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPreset(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  preset === id ? "bg-stone-900 text-white" : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order ID, customer ID, product, SKU, city..."
                className="w-full rounded-lg border border-stone-300 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs">
              <option value="newest">Sort: Newest → Oldest</option>
              <option value="oldest">Sort: Oldest → Newest</option>
              <option value="highValue">Sort: Highest Net Value</option>
              <option value="lowValue">Sort: Lowest Net Value</option>
            </select>
          </div>

          <div className="mt-2 text-xs text-stone-500">Showing {filtered.length} order(s)</div>

          <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 text-[11px] font-medium text-stone-600">
                <tr>
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2">Customer ID</th>
                  <th className="px-3 py-2">City</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Items</th>
                  <th className="px-3 py-2">Net Value</th>
                  <th className="px-3 py-2">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filtered.slice(0, 100).map((o) => (
                  <tr key={o.orderId} onClick={() => setSelectedOrder(o)} className="cursor-pointer hover:bg-stone-50">
                    <td className="px-3 py-2 font-medium text-stone-900">#{o.orderNumber}</td>
                    <td className="px-3 py-2 text-stone-600">{o.createdAt.slice(0, 10)}</td>
                    <td className="px-3 py-2 text-stone-600">{o.customerId}</td>
                    <td className="px-3 py-2 text-stone-600">{o.city}</td>
                    <td className="px-3 py-2 uppercase text-[11px] font-medium">{o.status}</td>
                    <td className="px-3 py-2">{o.itemsCount}</td>
                    <td className="px-3 py-2 font-medium">NPR {o.netAmount.toLocaleString()}</td>
                    <td className="px-3 py-2 text-stone-600">{o.paymentMethod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setSelectedOrder(null)}>
          <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-stone-100 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-stone-900">Order #{selectedOrder.orderNumber}</h2>
                <p className="text-xs text-stone-500">{selectedOrder.createdAt} · {selectedOrder.status.toUpperCase()}</p>
              </div>
              <button type="button" onClick={() => setSelectedOrder(null)} className="rounded p-1 hover:bg-stone-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-stone-50 p-2.5">Gross: <strong>NPR {selectedOrder.grossAmount.toLocaleString()}</strong></div>
              <div className="rounded-lg bg-stone-50 p-2.5">Net: <strong>NPR {selectedOrder.netAmount.toLocaleString()}</strong></div>
              <div className="rounded-lg bg-stone-50 p-2.5">Voucher: <strong>NPR {selectedOrder.voucher.toLocaleString()}</strong></div>
              <div className="rounded-lg bg-stone-50 p-2.5">Shipping: <strong>NPR {selectedOrder.shippingFee.toLocaleString()}</strong></div>
            </div>
            <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">Order Items ({selectedOrder.items.length})</h3>
            <div className="mt-2 space-y-2">
              {selectedOrder.items.map((it) => (
                <div key={it.orderItemId} className="rounded-lg border border-stone-200 p-3 text-xs">
                  <div className="font-medium text-stone-900">{it.name}</div>
                  <div className="mt-1 text-[11px] text-stone-500">
                    SKU: {it.sku} · Status: {it.status} · Paid: NPR {it.paidPrice}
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
