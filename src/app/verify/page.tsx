"use client"

import React, { useState } from "react"

export default function ManualVerifyPage() {
  const [referenceNumber, setReferenceNumber] = useState("")
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch("/api/verify/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referenceNumber }),
      })
      const j = await res.json()
      if (!j.success) throw new Error(j.error || "Lookup failed.")
      setResult(j)
    } catch (err: any) {
      setError(err?.message || "Unable to check reference number.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#faf8f4] text-stone-900">
      <header className="border-b border-[#e7e2d9] bg-white">
        <div className="mx-auto max-w-2xl px-4 py-4">
          <div className="text-sm font-semibold tracking-[0.26em] text-stone-900">XINVORA</div>
          <div className="text-[11px] text-stone-500">Official Document Verification</div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-12">
        <div className="rounded-2xl border border-[#e7e2d9] bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold text-stone-900">Verify by Reference Number</h1>
          <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
            Enter a document reference number (for example <span className="font-mono">XIN/26/001</span>) to confirm its issuance status. To view the original signed PDF, scan the secure QR code printed on the official document.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 flex gap-2">
            <input
              type="text"
              required
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="XIN/26/001"
              className="flex-1 rounded-lg border border-stone-300 px-3.5 py-2.5 font-mono text-sm focus:border-stone-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-stone-900 px-5 py-2.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              {loading ? "Checking..." : "Verify"}
            </button>
          </form>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          )}

          {result && !result.found && (
            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-stone-700">
              {result.message}
            </div>
          )}

          {result && result.found && result.data && (
            <div className="mt-5 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500">Reference Number</span>
                <span className="font-mono font-semibold text-stone-900">
                  {result.data.referenceNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Status</span>
                <span className="font-semibold capitalize text-emerald-800">
                  {result.data.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Document Type</span>
                <span className="font-medium text-stone-900">{result.data.documentType}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Issue Date</span>
                <span className="font-medium text-stone-900">{result.data.issueDate || "—"}</span>
              </div>
              <p className="border-t border-emerald-200/70 pt-2 text-[11px] text-emerald-900">
                {result.data.note}
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
