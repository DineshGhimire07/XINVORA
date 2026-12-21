"use client"

import React, { useEffect, useMemo, useState } from "react"
import {
  MessageCircle,
  Search,
  Copy,
  Check,
  Download,
  Eye,
  EyeOff,
  Users,
  Sparkles,
  Package,
  Save,
  AlertCircle,
} from "lucide-react"
import { BROAD_CATEGORY_GROUPS } from "@/lib/daraz/category-groups"
import type {
  DarazCustomersSnapshot,
  DarazCustomerRecord,
  DarazOrderRecord,
  LoyaltyTier,
} from "@/services/daraz-customers.service"

type AudienceMode =
  | "all"
  | "oneTime"
  | "repeat"
  | "cancelled"
  | "returned"
  | "inactive"
  | "noCompleted"

type TemplateKey = "repurchase" | "newCollection" | "recovery" | "loyalty" | "clearance"

const TEMPLATES: Record<TemplateKey, { label: string; body: string }> = {
  repurchase: {
    label: "Repurchase Offer",
    body: "Hi {{name}}! Thank you for shopping with XINVORA. Since you loved {{product}}, use code {{coupon}} for a special discount on your next order: {{link}}",
  },
  newCollection: {
    label: "New Collection",
    body: "Hi {{name}}! Our newest collection just dropped at XINVORA. Check out the latest styles starting from NPR {{price}}: {{link}}",
  },
  recovery: {
    label: "Cancelled Order Recovery",
    body: "Hi {{name}}, we noticed your recent order for {{product}} didn't go through. If you still need it, we can help you reorder with code {{coupon}}: {{link}}",
  },
  loyalty: {
    label: "Loyalty Appreciation",
    body: "Hi {{name}}! As a valued XINVORA customer, here is an exclusive thank-you code {{coupon}} for your next order: {{link}}",
  },
  clearance: {
    label: "Clearance Sale",
    body: "Hi {{name}}! Limited stock clearance at XINVORA — grab favorites like {{product}} starting at NPR {{price}} before they're gone: {{link}}",
  },
}

function normalizeWaPhone(raw?: string): string | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, "")
  if (digits.length === 10 && digits.startsWith("9")) return `977${digits}`
  if (digits.startsWith("977") && digits.length >= 12) return digits
  return digits.length >= 10 ? digits : null
}

function csvEscape(v: string): string {
  if (v.includes(",") || v.includes('"') || v.includes("\n")) {
    return `"${v.replace(/"/g, '""')}"`
  }
  return v
}

export default function DarazCampaignsClient() {
  const [snapshot, setSnapshot] = useState<DarazCustomersSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [audience, setAudience] = useState<AudienceMode>("all")
  const [tierFilter, setTierFilter] = useState<"all" | LoyaltyTier>("all")
  const [catFilter, setCatFilter] = useState("all")
  const [cityFilter, setCityFilter] = useState("all")
  const [search, setSearch] = useState("")

  const [revealedPhones, setRevealedPhones] = useState<Set<string>>(new Set())
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [contactedIds, setContactedIds] = useState<Set<string>>(new Set())

  const [templateKey, setTemplateKey] = useState<TemplateKey>("repurchase")
  const [messageTemplate, setMessageTemplate] = useState(TEMPLATES.repurchase.body)
  const [couponCode, setCouponCode] = useState("XINVORA10")
  const [promoLink, setPromoLink] = useState("https://www.xinvora.com.np")
  const [draftSavedMsg, setDraftSavedMsg] = useState<string | null>(null)

  useEffect(() => {
    try {
      const saved = localStorage.getItem("xinvora_campaign_draft")
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed.messageTemplate) setMessageTemplate(parsed.messageTemplate)
        if (parsed.couponCode) setCouponCode(parsed.couponCode)
        if (parsed.promoLink) setPromoLink(parsed.promoLink)
        if (Array.isArray(parsed.contactedIds)) setContactedIds(new Set(parsed.contactedIds))
      }
    } catch {
      // ignore
    }

    fetch("/api/admin/daraz/customers", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j.success) throw new Error(j.error || "Failed to load")
        setSnapshot(j.data)
      })
      .catch((e) => setError(e?.message || "Failed to load CRM audience from Supabase."))
      .finally(() => setLoading(false))
  }, [])

  const ordersByCust = useMemo(() => {
    const map = new Map<string, DarazOrderRecord[]>()
    if (!snapshot) return map
    for (const o of snapshot.orders) {
      if (!map.has(o.customerId)) map.set(o.customerId, [])
      map.get(o.customerId)!.push(o)
    }
    return map
  }, [snapshot])

  const cities = useMemo(() => {
    if (!snapshot) return []
    return Array.from(new Set(snapshot.customers.map((c) => c.city).filter(Boolean))).sort()
  }, [snapshot])

  const filtered = useMemo(() => {
    if (!snapshot) return []
    const q = search.trim().toLowerCase()
    return snapshot.customers.filter((c) => {
      if (audience === "oneTime" && c.successfulOrders !== 1) return false
      if (audience === "repeat" && c.successfulOrders < 2) return false
      if (audience === "cancelled" && c.cancelledOrders === 0) return false
      if (audience === "returned" && c.returnedOrders === 0) return false
      if (audience === "inactive" && (c.daysSinceLastPurchase === null || c.daysSinceLastPurchase < 60)) return false
      if (audience === "noCompleted" && c.successfulOrders > 0) return false
      if (tierFilter !== "all" && c.loyaltyTier !== tierFilter) return false
      if (catFilter !== "all" && c.preferredCategory !== catFilter) return false
      if (cityFilter !== "all" && c.city !== cityFilter) return false
      if (q) {
        const hay = `${c.name} ${c.city} ${c.phone || ""} ${c.customerId}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [snapshot, audience, tierFilter, catFilter, cityFilter, search])

  const renderMessage = (c: DarazCustomerRecord) => {
    const cOrders = ordersByCust.get(c.customerId) || []
    const firstItem = cOrders.flatMap((o) => o.items)[0]
    const prodName = firstItem?.name ? firstItem.name.slice(0, 45) : "your favorite XINVORA pick"
    const prodPrice = firstItem?.paidPrice ? String(Math.round(firstItem.paidPrice)) : String(c.avgOrderValue || 999)
    return messageTemplate
      .replace(/\{\{name\}\}/g, c.name.split(" ")[0] || c.name)
      .replace(/\{\{product\}\}/g, prodName)
      .replace(/\{\{price\}\}/g, prodPrice)
      .replace(/\{\{coupon\}\}/g, couponCode)
      .replace(/\{\{link\}\}/g, promoLink)
  }

  const handleSaveDraft = () => {
    localStorage.setItem(
      "xinvora_campaign_draft",
      JSON.stringify({
        messageTemplate,
        couponCode,
        promoLink,
        contactedIds: Array.from(contactedIds),
      })
    )
    setDraftSavedMsg("Campaign draft saved locally.")
    setTimeout(() => setDraftSavedMsg(null), 2000)
  }

  const handleCopyNumbersOnly = () => {
    const nums = Array.from(
      new Set(filtered.map((c) => normalizeWaPhone(c.phone)).filter(Boolean) as string[])
    )
    navigator.clipboard?.writeText(nums.join("\n"))
    setCopiedId("numbers")
    setTimeout(() => setCopiedId(null), 1800)
  }

  const handleExportCsv = () => {
    const seen = new Set<string>()
    const rows = ["name,phone,normalized_phone,city,loyalty_tier,message"]
    for (const c of filtered) {
      const norm = normalizeWaPhone(c.phone) || ""
      if (norm && seen.has(norm)) continue
      if (norm) seen.add(norm)
      rows.push(
        [
          csvEscape(c.name),
          csvEscape(c.phone || ""),
          csvEscape(norm),
          csvEscape(c.city),
          csvEscape(c.loyaltyTier),
          csvEscape(renderMessage(c)),
        ].join(",")
      )
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `XINVORA_Campaign_${audience}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const toggleContacted = (id: string) => {
    setContactedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const sampleCustomer = filtered[0]

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-stone-900">
            <MessageCircle className="h-5 w-5 text-emerald-600" />
            Campaign Studio
          </h1>
          <p className="mt-1 text-xs text-stone-500">
            Zero-cost manual WhatsApp click-to-chat campaigns, personalized templates, and deduplicated exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50"
          >
            <Save className="h-3.5 w-3.5" /> Save Draft
          </button>
          <button
            type="button"
            onClick={handleCopyNumbersOnly}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50"
          >
            {copiedId === "numbers" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            Copy Numbers ({filtered.filter((c) => c.phone).length})
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-stone-800"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* Compliance Notice */}
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        <strong>Consent & Privacy:</strong> Only contact customers where communication is permitted. No automated bulk sending or unofficial WhatsApp automation is used.
      </div>

      {draftSavedMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">{draftSavedMsg}</div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4" /> {error}
        </div>
      )}

      {/* Campaign Builder + WhatsApp Live Preview */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
              <Sparkles className="h-4 w-4 text-amber-500" /> Message Builder
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setTemplateKey(k)
                    setMessageTemplate(TEMPLATES[k].body)
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                    templateKey === k ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                  }`}
                >
                  {TEMPLATES[k].label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            value={messageTemplate}
            onChange={(e) => setMessageTemplate(e.target.value)}
            rows={4}
            className="w-full rounded-xl border border-stone-200 p-3 text-xs leading-relaxed"
          />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Coupon code"
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={promoLink}
              onChange={(e) => setPromoLink(e.target.value)}
              placeholder="Store / product link"
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs"
            />
          </div>
          <p className="text-[11px] text-stone-500">
            Variables: <code>{"{{name}}"}</code>, <code>{"{{product}}"}</code>, <code>{"{{price}}"}</code>, <code>{"{{coupon}}"}</code>, <code>{"{{link}}"}</code>
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-[#efeae2] p-5 shadow-sm">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-emerald-900">
            WhatsApp Preview
          </div>
          <div className="rounded-xl rounded-tl-none bg-white p-3.5 text-xs leading-relaxed text-stone-800 shadow-sm">
            {sampleCustomer ? renderMessage(sampleCustomer) : messageTemplate}
          </div>
          <div className="mt-2 text-[10px] text-stone-600">
            Previewing for: {sampleCustomer ? sampleCustomer.name : "Sample Customer"}
          </div>
        </div>
      </div>

      {/* Audience Filters */}
      <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {([
            ["all", "All Customers"],
            ["oneTime", "One-Time Buyers"],
            ["repeat", "Repeat Buyers"],
            ["cancelled", "Cancelled Orders"],
            ["returned", "Returned Orders"],
            ["inactive", "Inactive (60d+)"],
            ["noCompleted", "No Completed"],
          ] as Array<[AudienceMode, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAudience(id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                audience === id ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, city..."
              className="w-full rounded-lg border border-stone-200 py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value as any)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
            <option value="all">All Tiers</option>
            <option value="Silver">Silver</option>
            <option value="Bronze">Bronze</option>
            <option value="New Customer">New Customer</option>
            <option value="No Completed Purchase">No Completed Purchase</option>
          </select>
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
            <option value="all">All Categories</option>
            {BROAD_CATEGORY_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
            <option value="all">All Cities</option>
            {cities.map((ct) => <option key={ct} value={ct}>{ct}</option>)}
          </select>
        </div>

        <div className="flex items-center justify-between text-xs text-stone-500">
          <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> {filtered.length} matching customer(s)</span>
          <span>{contactedIds.size} marked contacted</span>
        </div>
      </div>

      {/* Customer Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl bg-stone-100" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.slice(0, 60).map((c) => {
            const normWa = normalizeWaPhone(c.phone)
            const waUrl = normWa
              ? `https://web.whatsapp.com/send?phone=${normWa}&text=${encodeURIComponent(renderMessage(c))}`
              : null
            const isRevealed = revealedPhones.has(c.customerId)
            const isContacted = contactedIds.has(c.customerId)
            const thumbs = (ordersByCust.get(c.customerId) || []).flatMap((o) => o.items).slice(0, 3)

            return (
              <div
                key={c.customerId}
                className={`rounded-xl border p-4 shadow-sm ${
                  isContacted ? "border-emerald-300 bg-emerald-50/40" : "border-stone-200 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-stone-900">{c.name}</div>
                    <div className="text-[11px] text-stone-500">
                      {c.loyaltyTier} · {c.city} · NPR {c.netPurchaseValue.toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleContacted(c.customerId)}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      isContacted ? "bg-emerald-600 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                    }`}
                  >
                    {isContacted ? "Contacted" : "Mark"}
                  </button>
                </div>

                <div className="mt-2.5 flex items-center justify-between rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px]">
                  <span className="font-mono text-stone-700">
                    {isRevealed && c.phone ? c.phone : c.maskedPhone}
                  </span>
                  <div className="flex items-center gap-1">
                    {c.phone && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedPhones((prev) => {
                            const next = new Set(prev)
                            if (next.has(c.customerId)) next.delete(c.customerId)
                            else next.add(c.customerId)
                            return next
                          })
                        }
                        className="rounded p-1 text-stone-500 hover:bg-stone-200"
                      >
                        {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(c.phone || c.maskedPhone)
                        setCopiedId(c.customerId)
                        setTimeout(() => setCopiedId(null), 1500)
                      }}
                      className="rounded p-1 text-stone-500 hover:bg-stone-200"
                    >
                      {copiedId === c.customerId ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    </button>
                  </div>
                </div>

                {thumbs.length > 0 && (
                  <div className="mt-2.5 flex gap-1.5">
                    {thumbs.map((it, i) => (
                      <div key={`${it.orderItemId}-${i}`} className="h-9 w-9 overflow-hidden rounded border border-stone-200 bg-stone-100">
                        {it.thumbnailUrl ? (
                          <img src={it.thumbnailUrl} alt={it.name} className="h-full w-full object-cover" />
                        ) : (
                          <Package className="m-auto h-4 w-4 text-stone-400" />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3">
                  {waUrl ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setContactedIds((prev) => new Set(prev).add(c.customerId))}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Open WhatsApp Chat
                    </a>
                  ) : (
                    <div className="rounded-lg bg-stone-100 py-1.5 text-center text-[11px] text-stone-500">
                      No valid WhatsApp number
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
