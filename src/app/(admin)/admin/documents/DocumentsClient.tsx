"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  ShieldCheck,
  Plus,
  Search,
  QrCode,
  Upload,
  Download,
  Copy,
  Check,
  ExternalLink,
  FileText,
  Trash2,
  X,
  CheckCircle2,
  Ban,
  AlertCircle,
  Eye,
  RefreshCw,
  ShieldAlert,
  History,
} from "lucide-react"
import { DOCUMENT_TYPES, formatFileSize } from "@/lib/documents/constants"

interface DocSummary {
  total: number
  active: number
  draft: number
  revoked: number
  expired: number
  superseded: number
  totalScans: number
  totalPdfViews: number
  totalPdfDownloads: number
}

interface DocRecord {
  id: string
  referenceNumber: string
  documentTitle: string
  documentType: string
  recipientName: string
  issuingOrganization: string
  issuedBy: string | null
  issueDate: string
  expiryDate: string | null
  status: string
  effectiveStatus: string
  accessMode: string
  recipientNameVisible: boolean
  allowDownload: boolean
  hasPdf: boolean
  originalFileName: string | null
  fileSize: number | null
  fileSha256: string | null
  fileUploadedAt: string | null
  internalNotes: string | null
  publicRemarks: string | null
  verificationUrl: string
  scans: number
  pdfViews: number
  pdfDownloads: number
  lastVerifiedAt: string | null
  createdAt: string
  activatedAt: string | null
  revokedAt: string | null
  revocationReason: string | null
  supersededBy: string | null
}

interface DocDetailPayload {
  document: DocRecord
  verificationLogs: Array<{ id: string; eventType: string; createdAt: string; sessionId: string | null }>
  auditLogs: Array<{ id: string; action: string; performedBy: string | null; previousStatus: string | null; newStatus: string | null; createdAt: string }>
}

const STATUS_BADGES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  draft: "bg-stone-100 text-stone-700 border-stone-200",
  revoked: "bg-red-50 text-red-700 border-red-200",
  expired: "bg-amber-50 text-amber-700 border-amber-200",
  superseded: "bg-indigo-50 text-indigo-700 border-indigo-200",
}

export default function DocumentsClient() {
  const [summary, setSummary] = useState<DocSummary>({
    total: 0,
    active: 0,
    draft: 0,
    revoked: 0,
    expired: 0,
    superseded: 0,
    totalScans: 0,
    totalPdfViews: 0,
    totalPdfDownloads: 0,
  })
  const [docs, setDocs] = useState<DocRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [typeFilter, setTypeFilter] = useState("all")

  const [showCreate, setShowCreate] = useState(false)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({
    recipientName: "",
    documentTitle: "",
    documentType: DOCUMENT_TYPES[0] as string,
    issueDate: new Date().toISOString().slice(0, 10),
    issuingOrganization: "XINVORA",
    customReferenceNumber: "",
    expiryDate: "",
    issuedBy: "",
    internalNotes: "",
    publicRemarks: "",
    accessMode: "qr_link",
    recipientNameVisible: true,
    allowDownload: true,
  })

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<DocDetailPayload | null>(null)
  const [detailTab, setDetailTab] = useState<"overview" | "pdf" | "history">("overview")
  const [uploading, setUploading] = useState(false)
  const [integrityMsg, setIntegrityMsg] = useState<{ intact: boolean; message: string } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const notify = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2600)
  }, [])

  const fetchList = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set("search", search.trim())
      if (statusFilter !== "all") qs.set("status", statusFilter)
      if (typeFilter !== "all") qs.set("type", typeFilter)
      const res = await fetch(`/api/admin/documents?${qs.toString()}`, { cache: "no-store" })
      const j = await res.json()
      if (!j.success) throw new Error(j.error || "Failed to load documents.")
      setSummary(j.data.summary)
      setDocs(j.data.documents)
    } catch (e: any) {
      setError(e?.message || "Failed to load documents.")
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter, typeFilter])

  useEffect(() => {
    fetchList()
  }, [fetchList])

  const loadDetail = useCallback(async (id: string) => {
    setSelectedId(id)
    setIntegrityMsg(null)
    try {
      const res = await fetch(`/api/admin/documents/${encodeURIComponent(id)}`, { cache: "no-store" })
      const j = await res.json()
      if (j.success) setDetail(j.data)
    } catch {
      notify("Failed to load document details")
    }
  }, [notify])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreating(true)
    try {
      const res = await fetch("/api/admin/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      const j = await res.json()
      if (!j.success) throw new Error(j.error || "Failed to create document.")
      setShowCreate(false)
      setForm({
        recipientName: "",
        documentTitle: "",
        documentType: DOCUMENT_TYPES[0],
        issueDate: new Date().toISOString().slice(0, 10),
        issuingOrganization: "XINVORA",
        customReferenceNumber: "",
        expiryDate: "",
        issuedBy: "",
        internalNotes: "",
        publicRemarks: "",
        accessMode: "qr_link",
        recipientNameVisible: true,
        allowDownload: true,
      })
      notify(`Created ${j.data.referenceNumber}`)
      await fetchList()
      await loadDetail(j.data.id)
    } catch (err: any) {
      notify(err?.message || "Create failed")
    } finally {
      setCreating(false)
    }
  }

  const handlePdfUpload = async (file: File) => {
    if (!selectedId) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch(`/api/admin/documents/${encodeURIComponent(selectedId)}/upload`, {
        method: "POST",
        body: fd,
      })
      const j = await res.json()
      if (!j.success) throw new Error(j.error || "Upload failed")
      notify("Original PDF uploaded & hashed")
      await Promise.all([loadDetail(selectedId), fetchList()])
    } catch (err: any) {
      notify(err?.message || "PDF upload failed")
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const handleRemovePdf = async () => {
    if (!selectedId) return
    if (!confirm("Remove the uploaded Draft PDF?")) return
    const res = await fetch(`/api/admin/documents/${encodeURIComponent(selectedId)}/upload`, {
      method: "DELETE",
    })
    const j = await res.json()
    if (j.success) {
      notify("Draft PDF removed")
      await Promise.all([loadDetail(selectedId), fetchList()])
    } else {
      notify(j.error || "Failed to remove PDF")
    }
  }

  const handleActivate = async () => {
    if (!selectedId) return
    const ok = confirm(
      "By activating this document, you confirm that the uploaded PDF is the original authorized document and that anyone possessing its QR verification link may view its contents."
    )
    if (!ok) return
    const res = await fetch(`/api/admin/documents/${encodeURIComponent(selectedId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "activate", confirmed: true }),
    })
    const j = await res.json()
    if (j.success) {
      notify("Document activated & publicly verifiable")
      await Promise.all([loadDetail(selectedId), fetchList()])
    } else {
      notify(j.error || "Activation failed")
    }
  }

  const handleRevoke = async () => {
    if (!selectedId) return
    const reason = prompt("Enter revocation reason (required):", "Document revoked by administrator")
    if (reason === null) return
    const res = await fetch(`/api/admin/documents/${encodeURIComponent(selectedId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke", reason }),
    })
    const j = await res.json()
    if (j.success) {
      notify("Document revoked — public PDF access disabled")
      await Promise.all([loadDetail(selectedId), fetchList()])
    } else {
      notify(j.error || "Revocation failed")
    }
  }

  const handleDeleteDraft = async () => {
    if (!selectedId) return
    if (!confirm("Permanently delete this unissued Draft document?")) return
    const res = await fetch(`/api/admin/documents/${encodeURIComponent(selectedId)}`, {
      method: "DELETE",
    })
    const j = await res.json()
    if (j.success) {
      notify("Draft deleted")
      setSelectedId(null)
      setDetail(null)
      await fetchList()
    } else {
      notify(j.error || "Delete failed")
    }
  }

  const handleIntegrityCheck = async () => {
    if (!selectedId) return
    const res = await fetch(`/api/admin/documents/${encodeURIComponent(selectedId)}/pdf?verify=1`)
    const j = await res.json()
    if (j.success) {
      setIntegrityMsg({
        intact: j.data.intact,
        message: j.data.intact
          ? "SHA-256 matches the originally uploaded PDF."
          : "MISMATCH detected — file integrity compromised!",
      })
    } else {
      setIntegrityMsg({ intact: false, message: j.error || "Integrity check failed." })
    }
  }

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 1500)
  }

  const activeDoc = detail?.document || null

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-stone-900">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            Document Verification
          </h1>
          <p className="mt-1 text-xs text-stone-500">
            Hybrid QR verification system for physically signed and stamped official XINVORA documents.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchList}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800"
          >
            <Plus className="h-3.5 w-3.5" /> Create Document
          </button>
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-5 right-5 z-[60] rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4" /> {error}
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {[
          ["Total", summary.total, "text-stone-900"],
          ["Active", summary.active, "text-emerald-700"],
          ["Draft", summary.draft, "text-stone-600"],
          ["Revoked", summary.revoked, "text-red-700"],
          ["Expired", summary.expired, "text-amber-700"],
          ["Scans", summary.totalScans, "text-blue-700"],
          ["PDF Views", summary.totalPdfViews, "text-indigo-700"],
          ["Downloads", summary.totalPdfDownloads, "text-violet-700"],
        ].map(([label, val, color]) => (
          <div key={String(label)} className="rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
            <div className="text-[11px] font-medium text-stone-500">{label}</div>
            <div className={`mt-1 text-xl font-semibold ${color}`}>{val}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference, recipient, title..."
            className="w-full rounded-lg border border-stone-200 py-2 pl-8 pr-3 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-stone-200 px-3 py-2 text-xs"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="revoked">Revoked</option>
          <option value="expired">Expired</option>
          <option value="superseded">Superseded</option>
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-stone-200 px-3 py-2 text-xs"
        >
          <option value="all">All Document Types</option>
          {DOCUMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Documents Table */}
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-100 text-xs">
            <thead className="bg-stone-50 text-left font-semibold text-stone-600">
              <tr>
                <th className="px-4 py-3">Reference #</th>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Issue Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">PDF</th>
                <th className="px-4 py-3 text-right">Scans</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-stone-400">
                    Loading documents...
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-stone-400">
                    No documents yet. Click &ldquo;Create Document&rdquo; to generate a reference number and QR code.
                  </td>
                </tr>
              ) : (
                docs.map((d) => (
                  <tr key={d.id} className="hover:bg-stone-50/70">
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-stone-900">
                      {d.referenceNumber}
                    </td>
                    <td className="px-4 py-3 text-stone-800">{d.recipientName}</td>
                    <td className="px-4 py-3 text-stone-700">{d.documentTitle}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-stone-500">{d.documentType}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-stone-500">{d.issueDate}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          STATUS_BADGES[d.effectiveStatus] || STATUS_BADGES.draft
                        }`}
                      >
                        {d.effectiveStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {d.hasPdf ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <FileText className="h-3.5 w-3.5" /> Uploaded
                        </span>
                      ) : (
                        <span className="text-stone-400">Missing</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-stone-700">{d.scans}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailTab("overview")
                          loadDetail(d.id)
                        }}
                        className="rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Document Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
              <h2 className="text-base font-semibold text-stone-900">Create Official Document</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded p-1 hover:bg-stone-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="max-h-[80vh] space-y-3 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-stone-700">Recipient Name *</label>
                  <input
                    required
                    value={form.recipientName}
                    onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                    placeholder="Full name of recipient"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-stone-700">Document Title *</label>
                  <input
                    required
                    value={form.documentTitle}
                    onChange={(e) => setForm({ ...form, documentTitle: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                    placeholder="e.g. Employment Verification Certificate"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Document Type *</label>
                  <select
                    value={form.documentType}
                    onChange={(e) => setForm({ ...form, documentType: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  >
                    {DOCUMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Issue Date *</label>
                  <input
                    type="date"
                    required
                    value={form.issueDate}
                    onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Issuing Organization *</label>
                  <input
                    required
                    value={form.issuingOrganization}
                    onChange={(e) => setForm({ ...form, issuingOrganization: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Custom Reference # (optional)</label>
                  <input
                    value={form.customReferenceNumber}
                    onChange={(e) => setForm({ ...form, customReferenceNumber: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                    placeholder="Auto: XIN/26/001"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Expiry Date (optional)</label>
                  <input
                    type="date"
                    value={form.expiryDate}
                    onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Issued By (optional)</label>
                  <input
                    value={form.issuedBy}
                    onChange={(e) => setForm({ ...form, issuedBy: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-700">Access Mode</label>
                  <select
                    value={form.accessMode}
                    onChange={(e) => setForm({ ...form, accessMode: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  >
                    <option value="qr_link">QR Link Access (Public PDF via QR)</option>
                    <option value="verification_only">Verification Only (No PDF)</option>
                  </select>
                </div>
                <div className="flex flex-col justify-center gap-1.5 pt-2">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.recipientNameVisible}
                      onChange={(e) => setForm({ ...form, recipientNameVisible: e.target.checked })}
                    />
                    Show recipient name publicly
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.allowDownload}
                      onChange={(e) => setForm({ ...form, allowDownload: e.target.checked })}
                    />
                    Allow PDF download
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-stone-700">Public Remarks (optional)</label>
                  <textarea
                    rows={2}
                    value={form.publicRemarks}
                    onChange={(e) => setForm({ ...form, publicRemarks: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-stone-700">Internal Notes (private)</label>
                  <textarea
                    rows={2}
                    value={form.internalNotes}
                    onChange={(e) => setForm({ ...form, internalNotes: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-stone-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-stone-200 px-4 py-2 font-medium text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-stone-900 px-4 py-2 font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create & Generate QR"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Document Management Modal */}
      {selectedId && activeDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-stone-100 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-stone-900">
                    {activeDoc.referenceNumber}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      STATUS_BADGES[activeDoc.effectiveStatus] || STATUS_BADGES.draft
                    }`}
                  >
                    {activeDoc.effectiveStatus}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-stone-500">
                  {activeDoc.documentTitle} · {activeDoc.recipientName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null)
                  setDetail(null)
                }}
                className="rounded p-1 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-1 border-b border-stone-100 bg-stone-50 px-5 py-2 text-xs">
              {(["overview", "pdf", "history"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDetailTab(t)}
                  className={`rounded-lg px-3 py-1.5 font-medium capitalize ${
                    detailTab === t ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800"
                  }`}
                >
                  {t === "overview" ? "QR & Details" : t === "pdf" ? "Original PDF & Status" : "History & Audit"}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {detailTab === "overview" && (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
                    <img
                      src={`/api/admin/documents/${encodeURIComponent(activeDoc.id)}/qr?format=png&download=0`}
                      alt="Verification QR Code"
                      className="h-48 w-48 rounded-lg border border-stone-200 bg-white p-2"
                    />
                    <div className="flex flex-wrap justify-center gap-1.5">
                      <a
                        href={`/api/admin/documents/${encodeURIComponent(activeDoc.id)}/qr?format=png`}
                        className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-stone-800"
                      >
                        <Download className="h-3 w-3" /> PNG (1024px)
                      </a>
                      <a
                        href={`/api/admin/documents/${encodeURIComponent(activeDoc.id)}/qr?format=svg`}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                      >
                        <Download className="h-3 w-3" /> SVG
                      </a>
                      <a
                        href={`/api/admin/documents/${encodeURIComponent(activeDoc.id)}/qr?format=label`}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                      >
                        <QrCode className="h-3 w-3" /> Print Label
                      </a>
                    </div>
                    <div className="flex w-full gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyText(activeDoc.verificationUrl, "url")}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                      >
                        {copiedKey === "url" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        Copy URL
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(activeDoc.referenceNumber, "ref")}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                      >
                        {copiedKey === "ref" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        Copy Ref #
                      </button>
                    </div>
                    <a
                      href={activeDoc.verificationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" /> Preview Public Verification Page
                    </a>
                  </div>

                  <div className="space-y-2.5">
                    {[
                      ["Document Type", activeDoc.documentType],
                      ["Issuing Organization", activeDoc.issuingOrganization],
                      ["Issue Date", activeDoc.issueDate],
                      ["Expiry Date", activeDoc.expiryDate || "No expiry"],
                      ["Issued By", activeDoc.issuedBy || "—"],
                      ["Access Mode", activeDoc.accessMode === "qr_link" ? "QR Link Access" : "Verification Only"],
                      ["Recipient Visible", activeDoc.recipientNameVisible ? "Yes" : "No"],
                      ["Allow PDF Download", activeDoc.allowDownload ? "Yes" : "No"],
                      ["Verification Scans", String(activeDoc.scans)],
                      ["PDF Views / Downloads", `${activeDoc.pdfViews} / ${activeDoc.pdfDownloads}`],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between border-b border-stone-100 pb-1.5">
                        <span className="text-stone-500">{k}</span>
                        <span className="font-medium text-stone-900">{v}</span>
                      </div>
                    ))}
                    {activeDoc.publicRemarks && (
                      <div className="rounded-lg bg-stone-50 p-2.5 text-[11px] text-stone-700">
                        <strong>Public Remarks:</strong> {activeDoc.publicRemarks}
                      </div>
                    )}
                    {activeDoc.internalNotes && (
                      <div className="rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-900">
                        <strong>Internal Notes:</strong> {activeDoc.internalNotes}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {detailTab === "pdf" && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-stone-900">Original Signed & Stamped PDF</div>
                        <div className="text-[11px] text-stone-500">
                          Upload the scanned original PDF (max 20 MB). Stored unmodified with SHA-256 hash.
                        </div>
                      </div>
                      {activeDoc.status === "draft" && (
                        <>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="application/pdf"
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              if (f) handlePdfUpload(f)
                            }}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {uploading ? "Uploading..." : activeDoc.hasPdf ? "Replace PDF" : "Upload PDF"}
                          </button>
                        </>
                      )}
                    </div>

                    {activeDoc.hasPdf && (
                      <div className="mt-3 space-y-2 rounded-lg border border-stone-200 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-medium text-stone-900">{activeDoc.originalFileName}</div>
                            <div className="text-[11px] text-stone-500">
                              {formatFileSize(activeDoc.fileSize)} · SHA-256:{" "}
                              <span className="font-mono">{activeDoc.fileSha256?.slice(0, 18)}…</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <a
                              href={`/api/admin/documents/${encodeURIComponent(activeDoc.id)}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-medium hover:bg-stone-50"
                            >
                              <Eye className="h-3 w-3" /> Preview
                            </a>
                            <button
                              type="button"
                              onClick={handleIntegrityCheck}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-medium hover:bg-stone-50"
                            >
                              <ShieldAlert className="h-3 w-3" /> Verify Integrity
                            </button>
                            {activeDoc.status === "draft" && (
                              <button
                                type="button"
                                onClick={handleRemovePdf}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3 w-3" /> Remove
                              </button>
                            )}
                          </div>
                        </div>
                        {integrityMsg && (
                          <div
                            className={`rounded-lg px-3 py-2 text-[11px] ${
                              integrityMsg.intact
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-red-50 text-red-800"
                            }`}
                          >
                            {integrityMsg.message}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Lifecycle Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-4">
                    <div className="flex flex-wrap gap-2">
                      {activeDoc.status === "draft" && (
                        <button
                          type="button"
                          disabled={!activeDoc.hasPdf}
                          onClick={handleActivate}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Approve & Activate
                        </button>
                      )}
                      {activeDoc.status === "active" && (
                        <button
                          type="button"
                          onClick={handleRevoke}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
                        >
                          <Ban className="h-4 w-4" /> Revoke Document
                        </button>
                      )}
                    </div>
                    {activeDoc.status === "draft" && (
                      <button
                        type="button"
                        onClick={handleDeleteDraft}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 font-medium text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete Draft
                      </button>
                    )}
                  </div>
                </div>
              )}

              {detailTab === "history" && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <h4 className="mb-2 flex items-center gap-1.5 font-semibold text-stone-900">
                      <History className="h-3.5 w-3.5" /> Verification Events
                    </h4>
                    <div className="space-y-1.5">
                      {(detail?.verificationLogs || []).length === 0 ? (
                        <p className="text-stone-400">No verification scans yet.</p>
                      ) : (
                        detail!.verificationLogs.map((l) => (
                          <div key={l.id} className="flex justify-between rounded-lg bg-stone-50 px-3 py-1.5 text-[11px]">
                            <span className="font-medium text-stone-800">{l.eventType}</span>
                            <span className="text-stone-500">{new Date(l.createdAt).toLocaleString()}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div>
                    <h4 className="mb-2 font-semibold text-stone-900">Admin Audit Log</h4>
                    <div className="space-y-1.5">
                      {(detail?.auditLogs || []).map((a) => (
                        <div key={a.id} className="rounded-lg bg-stone-50 px-3 py-1.5 text-[11px]">
                          <div className="flex justify-between font-medium text-stone-800">
                            <span>{a.action}</span>
                            <span className="text-stone-500">{new Date(a.createdAt).toLocaleString()}</span>
                          </div>
                          <div className="text-[10px] text-stone-500">{a.performedBy || "system"}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
