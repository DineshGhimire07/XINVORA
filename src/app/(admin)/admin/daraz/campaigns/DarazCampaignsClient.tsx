"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  AlertCircle,
  Plus,
  Trash2,
  RotateCcw,
  Image as ImageIcon,
  Upload,
  ChevronRight,
  SkipForward,
  CheckCircle2,
  Ban,
  ExternalLink,
  Star,
  CopyPlus,
  Edit3,
} from "lucide-react"
import { BROAD_CATEGORY_GROUPS } from "@/lib/daraz/category-groups"
import { uploadImage } from "@/lib/upload"
import {
  OUTREACH_STATUSES,
  XIN_CONNECT_VARIABLES,
  normalizeWaPhone,
  resolveXinConnectMessage,
  type OutreachStatus,
} from "@/lib/xin-connect/templates"
import type {
  DarazCustomersSnapshot,
  DarazCustomerRecord,
  DarazOrderRecord,
  LoyaltyTier,
} from "@/services/daraz-customers.service"

interface CampaignItem {
  id: string
  slug: string
  name: string
  category: string
  isDefaultTemplate: boolean
  isPromotional: boolean
  messageTemplate: string
  defaultMessageTemplate: string | null
  destinationUrl: string
  couponCode: string
  offerDetails: string
  previewTitle: string
  previewDescription: string
  bannerId: string | null
  useNoBanner: boolean
  updatedAt: string | null
}

interface BannerItem {
  id: string
  name: string
  imageUrl: string
  publicVersion: number
  isDefault: boolean
  width: number | null
  height: number | null
  updatedAt: string | null
}

interface OutreachItem {
  id: string
  campaignId: string
  customerId: string
  status: OutreachStatus
  customMessage: string | null
  notes: string | null
  contactedAt: string | null
  updatedAt: string | null
}

interface ConsentItem {
  customerId: string
  optedOut: boolean
  reason: string | null
}

type AudienceMode =
  | "all"
  | "oneTime"
  | "repeat"
  | "cancelled"
  | "returned"
  | "inactive"
  | "noCompleted"

function csvEscape(v: string): string {
  if (v.includes(",") || v.includes('"') || v.includes("\n")) {
    return `"${v.replace(/"/g, '""')}"`
  }
  return v
}

export default function DarazCampaignsClient() {
  const [snapshot, setSnapshot] = useState<DarazCustomersSnapshot | null>(null)
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([])
  const [banners, setBanners] = useState<BannerItem[]>([])
  const [outreachMap, setOutreachMap] = useState<Map<string, OutreachItem>>(new Map())
  const [consentMap, setConsentMap] = useState<Map<string, ConsentItem>>(new Map())

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("")
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null)
  const [customMessageOverride, setCustomMessageOverride] = useState<string>("")
  const [isCustomizingMessage, setIsCustomizingMessage] = useState(false)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const [showCampaignEditor, setShowCampaignEditor] = useState(false)
  const [newCampaignName, setNewCampaignName] = useState("")

  const [audience, setAudience] = useState<AudienceMode>("all")
  const [tierFilter, setTierFilter] = useState<"all" | LoyaltyTier>("all")
  const [catFilter, setCatFilter] = useState("all")
  const [cityFilter, setCityFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [hideOptedOut, setHideOptedOut] = useState(true)

  const [revealedPhones, setRevealedPhones] = useState<Set<string>>(new Set())
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2600)
  }, [])

  // Load CRM audience + XIN CONNECT state from Supabase
  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch("/api/admin/daraz/customers", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/admin/daraz/campaigns/state", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([custJson, stateJson]) => {
        if (cancelled) return
        if (!custJson.success) throw new Error(custJson.error || "Failed to load customers")
        if (!stateJson.success) throw new Error(stateJson.error || "Failed to load campaigns")
        setSnapshot(custJson.data)
        const loadedCampaigns: CampaignItem[] = stateJson.data.campaigns || []
        setCampaigns(loadedCampaigns)
        setBanners(stateJson.data.banners || [])

        const oMap = new Map<string, OutreachItem>()
        for (const o of stateJson.data.outreach || []) {
          oMap.set(`${o.campaignId}::${o.customerId}`, o)
        }
        setOutreachMap(oMap)

        const cMap = new Map<string, ConsentItem>()
        for (const c of stateJson.data.consent || []) {
          cMap.set(c.customerId, c)
        }
        setConsentMap(cMap)

        const prefId = stateJson.data.preferences?.lastCampaignId
        const initialId =
          loadedCampaigns.find((c) => c.id === prefId)?.id || loadedCampaigns[0]?.id || ""
        setSelectedCampaignId(initialId)
      })
      .catch((e) => setError(e?.message || "Failed to load XIN CONNECT."))
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) || campaigns[0] || null,
    [campaigns, selectedCampaignId]
  )

  const activeBanner = useMemo(() => {
    if (!activeCampaign || activeCampaign.useNoBanner) return null
    return (
      banners.find((b) => b.id === activeCampaign.bannerId) ||
      banners.find((b) => b.isDefault) ||
      null
    )
  }, [activeCampaign, banners])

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
      if (hideOptedOut && activeCampaign?.isPromotional && consentMap.get(c.customerId)?.optedOut) {
        return false
      }
      if (audience === "oneTime" && c.successfulOrders !== 1) return false
      if (audience === "repeat" && c.successfulOrders < 2) return false
      if (audience === "cancelled" && c.cancelledOrders === 0) return false
      if (audience === "returned" && c.returnedOrders === 0) return false
      if (audience === "inactive" && (c.daysSinceLastPurchase === null || c.daysSinceLastPurchase < 60)) {
        return false
      }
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
  }, [snapshot, audience, tierFilter, catFilter, cityFilter, search, hideOptedOut, activeCampaign, consentMap])

  const activeCustomer = useMemo(() => {
    if (!filtered.length) return null
    return filtered.find((c) => c.customerId === activeCustomerId) || filtered[0]
  }, [filtered, activeCustomerId])

  const buildMessageForCustomer = useCallback(
    (c: DarazCustomerRecord | null, camp: CampaignItem | null): string => {
      if (!camp) return ""
      const cOrders = c ? ordersByCust.get(c.customerId) || [] : []
      const latestOrder = cOrders[0]
      const firstItem = latestOrder?.items[0] || cOrders.flatMap((o) => o.items)[0]
      return resolveXinConnectMessage(camp.messageTemplate, {
        customerName: c?.name,
        productName: firstItem?.name ? firstItem.name.slice(0, 50) : undefined,
        orderId: latestOrder?.orderNumber || latestOrder?.orderId,
        orderDate: latestOrder?.createdAt ? latestOrder.createdAt.slice(0, 10) : undefined,
        orderStatus: latestOrder?.status,
        price: firstItem?.paidPrice || c?.avgOrderValue,
        couponCode: camp.couponCode,
        offerDetails: camp.offerDetails,
        websiteUrl: camp.destinationUrl,
      })
    },
    [ordersByCust]
  )

  const resolvedMessage = useMemo(
    () =>
      isCustomizingMessage
        ? customMessageOverride
        : buildMessageForCustomer(activeCustomer, activeCampaign),
    [isCustomizingMessage, customMessageOverride, buildMessageForCustomer, activeCustomer, activeCampaign]
  )

  // Persist last selected campaign
  const handleSelectCampaign = (id: string) => {
    setSelectedCampaignId(id)
    setIsCustomizingMessage(false)
    fetch("/api/admin/daraz/campaigns/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "preferences", lastCampaignId: id }),
    }).catch(() => {})
  }

  // Update campaign locally + debounced auto-save to Supabase
  const patchActiveCampaign = useCallback(
    (updates: Partial<CampaignItem>, immediate = false) => {
      if (!activeCampaign) return
      const id = activeCampaign.id
      setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)))

      const saveFn = async () => {
        setSaving(true)
        try {
          const res = await fetch("/api/admin/daraz/campaigns/items", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, ...updates }),
          })
          const j = await res.json()
          if (!j.success) throw new Error(j.error || "Save failed")
        } catch (err: any) {
          showToast(err?.message || "Failed to save campaign")
        } finally {
          setSaving(false)
        }
      }

      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
      if (immediate) {
        saveFn()
      } else {
        autoSaveTimer.current = setTimeout(saveFn, 600)
      }
    },
    [activeCampaign, showToast]
  )

  const handleInsertVariable = (token: string) => {
    if (!activeCampaign) return
    const el = messageRef.current
    const current = activeCampaign.messageTemplate
    if (el && typeof el.selectionStart === "number") {
      const start = el.selectionStart
      const end = el.selectionEnd
      const next = current.slice(0, start) + token + current.slice(end)
      patchActiveCampaign({ messageTemplate: next })
      setTimeout(() => {
        el.focus()
        el.setSelectionRange(start + token.length, start + token.length)
      }, 10)
    } else {
      patchActiveCampaign({ messageTemplate: `${current} ${token}` })
    }
  }

  const handleCreateCampaign = async () => {
    const name = newCampaignName.trim() || "Custom Campaign"
    const res = await fetch("/api/admin/daraz/campaigns/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        messageTemplate: activeCampaign?.messageTemplate || "Hi {{first_name}}! ♡",
        destinationUrl: activeCampaign?.destinationUrl || "https://www.xinvora.com.np",
        bannerId: activeCampaign?.bannerId || null,
        useNoBanner: activeCampaign?.useNoBanner || false,
        previewTitle: "XINVORA",
        previewDescription: "",
      }),
    })
    const j = await res.json()
    if (j.success && j.data) {
      setCampaigns((prev) => [...prev, j.data])
      setSelectedCampaignId(j.data.id)
      setNewCampaignName("")
      showToast("Campaign created")
    }
  }

  const handleDuplicateCampaign = async () => {
    if (!activeCampaign) return
    const res = await fetch("/api/admin/daraz/campaigns/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${activeCampaign.name} (Copy)`,
        category: activeCampaign.category,
        isPromotional: activeCampaign.isPromotional,
        messageTemplate: activeCampaign.messageTemplate,
        destinationUrl: activeCampaign.destinationUrl,
        couponCode: activeCampaign.couponCode,
        offerDetails: activeCampaign.offerDetails,
        previewTitle: activeCampaign.previewTitle,
        previewDescription: activeCampaign.previewDescription,
        bannerId: activeCampaign.bannerId,
        useNoBanner: activeCampaign.useNoBanner,
      }),
    })
    const j = await res.json()
    if (j.success && j.data) {
      setCampaigns((prev) => [...prev, j.data])
      setSelectedCampaignId(j.data.id)
      showToast("Campaign duplicated")
    }
  }

  const handleDeleteCampaign = async () => {
    if (!activeCampaign) return
    if (activeCampaign.isDefaultTemplate) {
      showToast("Default templates can be restored or edited, not deleted.")
      return
    }
    const res = await fetch(`/api/admin/daraz/campaigns/items?id=${encodeURIComponent(activeCampaign.id)}`, {
      method: "DELETE",
    })
    const j = await res.json()
    if (j.success) {
      const remaining = campaigns.filter((c) => c.id !== activeCampaign.id)
      setCampaigns(remaining)
      setSelectedCampaignId(remaining[0]?.id || "")
      showToast("Campaign deleted")
    }
  }

  const handleRestoreDefault = async () => {
    if (!activeCampaign?.defaultMessageTemplate) return
    const res = await fetch("/api/admin/daraz/campaigns/items", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: activeCampaign.id, restoreDefault: true }),
    })
    const j = await res.json()
    if (j.success) {
      setCampaigns((prev) =>
        prev.map((c) =>
          c.id === activeCampaign.id ? { ...c, messageTemplate: j.data.messageTemplate } : c
        )
      )
      showToast("Default template restored")
    }
  }

  const handleUploadBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingBanner(true)
    try {
      const url = await uploadImage(file, { purpose: "banner" })
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 40) || "XINVORA Banner"
      const res = await fetch("/api/admin/daraz/campaigns/banners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, imageUrl: url, width: 1200, height: 630 }),
      })
      const j = await res.json()
      if (!j.success) throw new Error(j.error || "Failed to save banner")
      setBanners((prev) => [j.data, ...prev])
      patchActiveCampaign({ bannerId: j.data.id, useNoBanner: false }, true)
      showToast("Banner uploaded & selected")
    } catch (err: any) {
      showToast(err?.message || "Banner upload failed")
    } finally {
      setUploadingBanner(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const handleDeleteBanner = async (bannerId: string) => {
    const res = await fetch(`/api/admin/daraz/campaigns/banners?id=${encodeURIComponent(bannerId)}`, {
      method: "DELETE",
    })
    const j = await res.json()
    if (j.success) {
      setBanners((prev) => prev.filter((b) => b.id !== bannerId))
      if (activeCampaign?.bannerId === bannerId) {
        patchActiveCampaign({ bannerId: null }, true)
      }
      showToast("Banner deleted")
    }
  }

  const handleSetDefaultBanner = async (bannerId: string) => {
    const res = await fetch("/api/admin/daraz/campaigns/banners", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: bannerId, setDefault: true }),
    })
    const j = await res.json()
    if (j.success) {
      setBanners((prev) => prev.map((b) => ({ ...b, isDefault: b.id === bannerId })))
      showToast("Default banner updated")
    }
  }

  const updateOutreachStatus = async (customerId: string, status: OutreachStatus) => {
    if (!activeCampaign) return
    const key = `${activeCampaign.id}::${customerId}`
    const optimistic: OutreachItem = {
      id: outreachMap.get(key)?.id || "temp",
      campaignId: activeCampaign.id,
      customerId,
      status,
      customMessage: isCustomizingMessage ? customMessageOverride : null,
      notes: outreachMap.get(key)?.notes || null,
      contactedAt:
        status === "Manually Confirmed Sent" || status === "Replied"
          ? new Date().toISOString()
          : outreachMap.get(key)?.contactedAt || null,
      updatedAt: new Date().toISOString(),
    }
    setOutreachMap((prev) => {
      const next = new Map(prev)
      next.set(key, optimistic)
      return next
    })
    await fetch("/api/admin/daraz/campaigns/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId: activeCampaign.id,
        customerId,
        status,
        customMessage: isCustomizingMessage ? customMessageOverride : null,
      }),
    }).catch(() => {})
  }

  const toggleOptOut = async (customerId: string, nextOptedOut: boolean) => {
    setConsentMap((prev) => {
      const next = new Map(prev)
      next.set(customerId, { customerId, optedOut: nextOptedOut, reason: null })
      return next
    })
    await fetch("/api/admin/daraz/campaigns/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "consent", customerId, optedOut: nextOptedOut }),
    }).catch(() => {})
    showToast(nextOptedOut ? "Customer opted out of promotions" : "Opt-out removed")
  }

  const goNextCustomer = () => {
    if (!filtered.length || !activeCustomer) return
    const idx = filtered.findIndex((c) => c.customerId === activeCustomer.customerId)
    const next = filtered[(idx + 1) % filtered.length]
    setActiveCustomerId(next.customerId)
    setIsCustomizingMessage(false)
  }

  const handleCopyActiveMessage = () => {
    if (!activeCustomer) return
    navigator.clipboard?.writeText(resolvedMessage)
    setCopiedId("active-msg")
    setTimeout(() => setCopiedId(null), 1600)
    // Copying does NOT auto-mark as sent — records 'Copied' only
    const key = `${activeCampaign?.id}::${activeCustomer.customerId}`
    const existing = outreachMap.get(key)?.status
    if (!existing || existing === "Not Contacted") {
      updateOutreachStatus(activeCustomer.customerId, "Copied")
    }
    showToast("Message copied (not marked as sent)")
  }

  const handleOpenWhatsApp = () => {
    if (!activeCustomer) return
    const normWa = normalizeWaPhone(activeCustomer.phone)
    if (!normWa) {
      showToast("No valid WhatsApp number")
      return
    }
    const url = `https://web.whatsapp.com/send?phone=${normWa}&text=${encodeURIComponent(resolvedMessage)}`
    window.open(url, "_blank", "noopener,noreferrer")
    // Opening WhatsApp does NOT auto-mark as sent — records 'Opened' only
    const key = `${activeCampaign?.id}::${activeCustomer.customerId}`
    const existing = outreachMap.get(key)?.status
    if (!existing || existing === "Not Contacted" || existing === "Copied") {
      updateOutreachStatus(activeCustomer.customerId, "Opened")
    }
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
    const rows = ["name,phone,normalized_phone,city,loyalty_tier,status,message"]
    for (const c of filtered) {
      const norm = normalizeWaPhone(c.phone) || ""
      if (norm && seen.has(norm)) continue
      if (norm) seen.add(norm)
      const status = outreachMap.get(`${activeCampaign?.id}::${c.customerId}`)?.status || "Not Contacted"
      rows.push(
        [
          csvEscape(c.name),
          csvEscape(c.phone || ""),
          csvEscape(norm),
          csvEscape(c.city),
          csvEscape(c.loyaltyTier),
          csvEscape(status),
          csvEscape(buildMessageForCustomer(c, activeCampaign)),
        ].join(",")
      )
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `XIN_CONNECT_${activeCampaign?.slug || audience}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const activeOutreach = activeCustomer && activeCampaign
    ? outreachMap.get(`${activeCampaign.id}::${activeCustomer.customerId}`)
    : null
  const isDuplicateWarning =
    activeOutreach &&
    (activeOutreach.status === "Manually Confirmed Sent" || activeOutreach.status === "Replied")
  const publicShareUrl = activeCampaign
    ? `https://www.xinvora.com.np/share/${encodeURIComponent(activeCampaign.slug)}`
    : ""

  const sentCount = useMemo(() => {
    if (!activeCampaign) return 0
    let n = 0
    outreachMap.forEach((o) => {
      if (o.campaignId === activeCampaign.id && (o.status === "Manually Confirmed Sent" || o.status === "Replied")) {
        n++
      }
    })
    return n
  }, [outreachMap, activeCampaign])

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <MessageCircle className="h-5 w-5 text-emerald-600" />
            XIN CONNECT
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600">
              {saving ? "Saving..." : "Synced"}
            </span>
          </h1>
          <p className="mt-0.5 text-xs text-stone-500">
            Reusable WhatsApp campaigns, persistent banner library, Open Graph previews, and manual outreach tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4" /> {error}
        </div>
      )}

      {/* Campaign Composer + Live Preview */}
      {activeCampaign && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Left 2 cols: Campaign Selector, Message, Variables, Banner Library */}
          <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm lg:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activeCampaign.id}
                onChange={(e) => handleSelectCampaign(e.target.value)}
                className="min-w-[200px] flex-1 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-900"
              >
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.isDefaultTemplate ? "(Template)" : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowCampaignEditor((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </button>
              <button
                type="button"
                onClick={handleDuplicateCampaign}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                title="Duplicate campaign"
              >
                <CopyPlus className="h-3.5 w-3.5" />
              </button>
              {activeCampaign.defaultMessageTemplate && (
                <button
                  type="button"
                  onClick={handleRestoreDefault}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  title="Restore default template"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              {!activeCampaign.isDefaultTemplate && (
                <button
                  type="button"
                  onClick={handleDeleteCampaign}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                  title="Delete campaign"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {showCampaignEditor && (
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={activeCampaign.name}
                    onChange={(e) => patchActiveCampaign({ name: e.target.value })}
                    placeholder="Campaign name"
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={activeCampaign.couponCode}
                    onChange={(e) => patchActiveCampaign({ couponCode: e.target.value })}
                    placeholder="Coupon code (optional)"
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={activeCampaign.offerDetails}
                    onChange={(e) => patchActiveCampaign({ offerDetails: e.target.value })}
                    placeholder="Offer details (optional)"
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newCampaignName}
                    onChange={(e) => setNewCampaignName(e.target.value)}
                    placeholder="New campaign name..."
                    className="flex-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleCreateCampaign}
                    className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800"
                  >
                    <Plus className="h-3.5 w-3.5" /> New
                  </button>
                </div>
              </div>
            )}

            {/* Variable Insertion Buttons */}
            <div className="flex flex-wrap gap-1">
              {XIN_CONNECT_VARIABLES.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => handleInsertVariable(v.token)}
                  className="rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10px] font-medium text-stone-700 hover:bg-stone-100"
                >
                  {v.token}
                </button>
              ))}
            </div>

            <textarea
              ref={messageRef}
              value={activeCampaign.messageTemplate}
              onChange={(e) => patchActiveCampaign({ messageTemplate: e.target.value })}
              rows={6}
              className="w-full rounded-xl border border-stone-200 p-3 text-xs leading-relaxed focus:border-stone-400 focus:outline-none"
              placeholder="Write your message template..."
            />

            {/* Preview Title, Description & Destination URL */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={activeCampaign.previewTitle}
                onChange={(e) => patchActiveCampaign({ previewTitle: e.target.value })}
                placeholder="Preview title"
                className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={activeCampaign.previewDescription}
                onChange={(e) => patchActiveCampaign({ previewDescription: e.target.value })}
                placeholder="Preview description"
                className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
              <input
                type="url"
                value={activeCampaign.destinationUrl}
                onChange={(e) => patchActiveCampaign({ destinationUrl: e.target.value })}
                placeholder="Destination URL"
                className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
            </div>

            {/* Banner Library */}
            <div className="space-y-2 border-t border-stone-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <ImageIcon className="h-3.5 w-3.5 text-stone-500" />
                  Banner Library
                  <span className="text-[10px] font-normal text-stone-400">(1200×630 recommended)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadBanner}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingBanner}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                  >
                    <Upload className="h-3 w-3" /> {uploadingBanner ? "Uploading..." : "Upload Banner"}
                  </button>
                  <button
                    type="button"
                    onClick={() => patchActiveCampaign({ useNoBanner: true, bannerId: null }, true)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                      activeCampaign.useNoBanner
                        ? "bg-stone-900 text-white"
                        : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    No Banner
                  </button>
                </div>
              </div>

              {banners.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {banners.map((b) => {
                    const selected = !activeCampaign.useNoBanner && activeBanner?.id === b.id
                    return (
                      <div
                        key={b.id}
                        className={`group relative overflow-hidden rounded-lg border-2 ${
                          selected ? "border-emerald-600" : "border-stone-200"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => patchActiveCampaign({ bannerId: b.id, useNoBanner: false }, true)}
                          className="block"
                          title={b.name}
                        >
                          <img src={b.imageUrl} alt={b.name} className="h-12 w-24 object-cover" />
                        </button>
                        <div className="absolute right-0.5 top-0.5 hidden gap-0.5 group-hover:flex">
                          <button
                            type="button"
                            onClick={() => handleSetDefaultBanner(b.id)}
                            title="Set as default"
                            className="rounded bg-white/90 p-0.5 text-amber-500 shadow"
                          >
                            <Star className={`h-2.5 w-2.5 ${b.isDefault ? "fill-amber-400" : ""}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBanner(b.id)}
                            title="Delete banner"
                            className="rounded bg-white/90 p-0.5 text-red-600 shadow"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right col: Live Preview & Active Customer Action Panel */}
          <div className="flex flex-col justify-between space-y-3 rounded-2xl border border-emerald-200 bg-[#efeae2] p-4 shadow-sm">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-emerald-900">
                <span>Live WhatsApp Preview</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(publicShareUrl)
                    setCopiedId("share-url")
                    setTimeout(() => setCopiedId(null), 1500)
                    showToast("Public OG share link copied")
                  }}
                  className="inline-flex items-center gap-1 rounded bg-white/80 px-2 py-0.5 text-[10px] font-medium normal-case text-stone-700 hover:bg-white"
                >
                  <ExternalLink className="h-2.5 w-2.5" />
                  {copiedId === "share-url" ? "Copied!" : "Copy Share URL"}
                </button>
              </div>

              <div className="overflow-hidden rounded-xl rounded-tl-none bg-white shadow-sm">
                {activeBanner && (
                  <img
                    src={`${activeBanner.imageUrl}${activeBanner.imageUrl.includes("?") ? "&" : "?"}v=${activeBanner.publicVersion}`}
                    alt={activeCampaign.previewTitle}
                    className="aspect-[1200/630] w-full object-cover"
                  />
                )}
                <div className="space-y-1 p-3">
                  <div className="text-[11px] font-semibold text-stone-900">
                    {activeCampaign.previewTitle || "XINVORA"}
                  </div>
                  {activeCampaign.previewDescription && (
                    <div className="text-[10px] text-stone-500">{activeCampaign.previewDescription}</div>
                  )}
                  <div className="whitespace-pre-wrap pt-1 text-xs leading-relaxed text-stone-800">
                    {resolvedMessage}
                  </div>
                </div>
              </div>

              {activeCustomer && (
                <div className="space-y-1.5 rounded-xl bg-white/90 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-stone-900">{activeCustomer.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isCustomizingMessage) setCustomMessageOverride(resolvedMessage)
                        setIsCustomizingMessage((v) => !v)
                      }}
                      className="text-[10px] font-medium text-emerald-700 hover:underline"
                    >
                      {isCustomizingMessage ? "Use Template" : "Edit for Customer"}
                    </button>
                  </div>
                  {isCustomizingMessage && (
                    <textarea
                      value={customMessageOverride}
                      onChange={(e) => setCustomMessageOverride(e.target.value)}
                      rows={3}
                      className="w-full rounded-lg border border-stone-200 p-2 text-[11px]"
                    />
                  )}
                  {isDuplicateWarning && (
                    <div className="rounded-md bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
                      Already marked <strong>{activeOutreach?.status}</strong> for this campaign.
                    </div>
                  )}
                </div>
              )}
            </div>

            {activeCustomer && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyActiveMessage}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-white px-2.5 py-2 text-xs font-medium text-stone-800 shadow-sm hover:bg-stone-50"
                  >
                    {copiedId === "active-msg" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenWhatsApp}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-2 text-xs font-medium text-white shadow-sm hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    WhatsApp
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateOutreachStatus(activeCustomer.customerId, "Manually Confirmed Sent")}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-stone-900 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-stone-800"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Sent
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateOutreachStatus(activeCustomer.customerId, "Skipped")
                      goNextCustomer()
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                  >
                    <SkipForward className="h-3 w-3" /> Skip
                  </button>
                  <button
                    type="button"
                    onClick={goNextCustomer}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Next <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Audience Filters */}
      <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {([
              ["all", "All Customers"],
              ["oneTime", "One-Time"],
              ["repeat", "Repeat"],
              ["cancelled", "Cancelled"],
              ["returned", "Returned"],
              ["inactive", "Inactive (60d+)"],
              ["noCompleted", "No Completed"],
            ] as Array<[AudienceMode, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setAudience(id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                  audience === id ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-600">
            <input
              type="checkbox"
              checked={hideOptedOut}
              onChange={(e) => setHideOptedOut(e.target.checked)}
              className="rounded border-stone-300"
            />
            Hide opted-out (promotional)
          </label>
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
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> {filtered.length} matching customer(s)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" /> {sentCount} manually confirmed sent
          </span>
        </div>
      </div>

      {/* Customer Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-36 animate-pulse rounded-xl bg-stone-100" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.slice(0, 60).map((c) => {
            const isActive = activeCustomer?.customerId === c.customerId
            const isRevealed = revealedPhones.has(c.customerId)
            const outKey = activeCampaign ? `${activeCampaign.id}::${c.customerId}` : ""
            const outItem = outKey ? outreachMap.get(outKey) : undefined
            const status = outItem?.status || "Not Contacted"
            const isOptedOut = Boolean(consentMap.get(c.customerId)?.optedOut)
            const thumbs = (ordersByCust.get(c.customerId) || []).flatMap((o) => o.items).slice(0, 3)

            return (
              <div
                key={c.customerId}
                onClick={() => {
                  setActiveCustomerId(c.customerId)
                  setIsCustomizingMessage(false)
                }}
                className={`cursor-pointer rounded-xl border p-3.5 shadow-sm transition ${
                  isActive
                    ? "border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-200"
                    : "border-stone-200 bg-white hover:border-stone-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-stone-900">{c.name}</div>
                    <div className="text-[11px] text-stone-500">
                      {c.loyaltyTier} · {c.city} · NPR {c.netPurchaseValue.toLocaleString()}
                    </div>
                  </div>
                  <select
                    value={status}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => updateOutreachStatus(c.customerId, e.target.value as OutreachStatus)}
                    className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-stone-700"
                  >
                    {OUTREACH_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="mt-2 flex items-center justify-between rounded-lg bg-stone-50 px-2.5 py-1 text-[11px]">
                  <span className="font-mono text-stone-700">
                    {isRevealed && c.phone ? c.phone : c.maskedPhone}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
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
                    <button
                      type="button"
                      title={isOptedOut ? "Remove opt-out" : "Mark opted out"}
                      onClick={() => toggleOptOut(c.customerId, !isOptedOut)}
                      className={`rounded p-1 ${isOptedOut ? "text-red-600" : "text-stone-400 hover:bg-stone-200"}`}
                    >
                      <Ban className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {thumbs.length > 0 && (
                  <div className="mt-2 flex gap-1.5">
                    {thumbs.map((it, i) => (
                      <div key={`${it.orderItemId}-${i}`} className="h-8 w-8 overflow-hidden rounded border border-stone-200 bg-stone-100">
                        {it.thumbnailUrl ? (
                          <img src={it.thumbnailUrl} alt={it.name} className="h-full w-full object-cover" />
                        ) : (
                          <Package className="m-auto h-4 w-4 text-stone-400" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
