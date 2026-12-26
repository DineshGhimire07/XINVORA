export const DOCUMENT_TYPES = [
  "Employment Certificate",
  "Salary Certificate",
  "Employment & Salary Certificate",
  "Experience Letter",
  "Appointment Letter",
  "Recommendation Letter",
  "Invoice",
  "Other",
] as const

export type DocumentType = (typeof DOCUMENT_TYPES)[number]

export const DOCUMENT_STATUSES = [
  "draft",
  "active",
  "revoked",
  "expired",
  "superseded",
] as const

export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number]

export const ACCESS_MODES = ["qr_link", "verification_only"] as const
export type AccessMode = (typeof ACCESS_MODES)[number]

export const MAX_PDF_FILE_SIZE_BYTES = Number(
  process.env.DOC_MAX_PDF_SIZE_BYTES || 20 * 1024 * 1024
)

export const DOCUMENT_STORAGE_BUCKET = "verified-documents"

export function getPublicSiteOrigin(): string {
  const raw =
    process.env.DOC_PUBLIC_BASE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.xinvora.com.np"
  const normalized = raw.replace(/\/$/, "")
  // Never encode localhost into printable verification QR codes
  if (/localhost|127\.0\.0\.1/i.test(normalized)) {
    return "https://www.xinvora.com.np"
  }
  return normalized
}

export function buildVerificationUrl(token: string): string {
  return `${getPublicSiteOrigin()}/verify/${encodeURIComponent(token)}`
}

/**
 * Computes the effective runtime status of a document.
 * If an 'active' document has an expiry_date strictly in the past (UTC date comparison),
 * it is treated as 'expired' on every request.
 */
export function getEffectiveDocumentStatus(
  status: string,
  expiryDate?: string | Date | null
): DocumentStatus {
  if (status === "active" && expiryDate) {
    const expStr =
      expiryDate instanceof Date
        ? expiryDate.toISOString().slice(0, 10)
        : String(expiryDate).slice(0, 10)
    const todayStr = new Date().toISOString().slice(0, 10)
    if (expStr && expStr < todayStr) {
      return "expired"
    }
  }
  if (
    status === "draft" ||
    status === "active" ||
    status === "revoked" ||
    status === "expired" ||
    status === "superseded"
  ) {
    return status
  }
  return "draft"
}

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "—"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function isLikelyBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua) return false
  return /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegrambot|preview|curl|wget|python-requests/i.test(
    ua
  )
}
