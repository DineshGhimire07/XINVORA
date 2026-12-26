import crypto from "crypto"

const ALGORITHM = "aes-256-gcm"
const IV_LENGTH = 12
const AUTH_TAG_LENGTH = 16

function getEncryptionKey(): Buffer {
  const secret =
    process.env.DOC_VERIFICATION_ENCRYPTION_KEY ||
    process.env.AUTH_SECRET ||
    process.env.DARAZ_ENCRYPTION_KEY ||
    "xinvora-doc-verification-dev-key-change-me"
  return crypto.createHash("sha256").update(secret).digest()
}

/**
 * Generates a cryptographically secure URL-safe verification token with 256 bits of entropy
 * (exceeding the 128-bit minimum requirement).
 */
export function generateVerificationToken(): string {
  return crypto.randomBytes(32).toString("base64url")
}

/**
 * Hashes a verification token using SHA-256 for secure database lookup.
 */
export function hashVerificationToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex")
}

/**
 * Encrypts the raw verification token (AES-256-GCM) so authorized admins can retrieve
 * the permanent QR URL later without storing the plaintext token in the database.
 */
export function encryptVerificationToken(plainToken: string): string {
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  })
  let encrypted = cipher.update(plainToken, "utf8", "hex")
  encrypted += cipher.final("hex")
  const authTag = cipher.getAuthTag().toString("hex")
  return `${iv.toString("hex")}:${authTag}:${encrypted}`
}

export function decryptVerificationToken(payload: string): string {
  const parts = payload.split(":")
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted verification token payload.")
  }
  const [ivHex, authTagHex, encryptedHex] = parts
  const key = getEncryptionKey()
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivHex, "hex"),
    { authTagLength: AUTH_TAG_LENGTH }
  )
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"))
  let decrypted = decipher.update(encryptedHex, "hex", "utf8")
  decrypted += decipher.final("utf8")
  return decrypted
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex")
}

/**
 * Validates that a buffer begins with the standard PDF magic signature (%PDF-).
 */
export function isValidPdfSignature(buffer: Buffer): boolean {
  if (buffer.length < 5) return false
  return (
    buffer[0] === 0x25 && // %
    buffer[1] === 0x50 && // P
    buffer[2] === 0x44 && // D
    buffer[3] === 0x46 && // F
    buffer[4] === 0x2d // -
  )
}

/**
 * Generates an anonymized session identifier for verification analytics
 * without storing full IP addresses or precise visitor locations.
 */
export function buildAnonymizedSessionId(
  ip: string | null | undefined,
  ua: string | null | undefined
): string {
  const daySalt = new Date().toISOString().slice(0, 10)
  return crypto
    .createHash("sha256")
    .update(`${daySalt}|${ip || "unknown"}|${(ua || "").slice(0, 80)}`)
    .digest("hex")
    .slice(0, 16)
}
