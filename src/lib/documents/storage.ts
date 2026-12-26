import "server-only"
import { DOCUMENT_STORAGE_BUCKET } from "./constants"

function getSupabaseStorageConfig() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "")
  const key = process.env.SUPABASE_SECRET_KEY || ""
  if (!url || !key) {
    throw new Error("Supabase storage credentials are not configured.")
  }
  return { url, key }
}

export async function uploadPdfToStorage(
  filePath: string,
  buffer: Buffer
): Promise<void> {
  const { url, key } = getSupabaseStorageConfig()
  const encodedPath = filePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")

  const res = await fetch(
    `${url}/storage/v1/object/${DOCUMENT_STORAGE_BUCKET}/${encodedPath}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        apikey: key,
        "Content-Type": "application/pdf",
        "x-upsert": "false",
      },
      body: new Uint8Array(buffer),
    }
  )

  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new Error(`Storage upload failed (${res.status}): ${errText}`)
  }
}

export async function downloadPdfFromStorage(
  filePath: string
): Promise<Buffer> {
  const { url, key } = getSupabaseStorageConfig()
  const encodedPath = filePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")

  const res = await fetch(
    `${url}/storage/v1/object/authenticated/${DOCUMENT_STORAGE_BUCKET}/${encodedPath}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${key}`,
        apikey: key,
      },
      cache: "no-store",
    }
  )

  if (!res.ok) {
    throw new Error(`Storage download failed (${res.status})`)
  }

  const ab = await res.arrayBuffer()
  return Buffer.from(ab)
}

export async function deletePdfFromStorage(filePath: string): Promise<void> {
  const { url, key } = getSupabaseStorageConfig()
  const encodedPath = filePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")

  await fetch(
    `${url}/storage/v1/object/${DOCUMENT_STORAGE_BUCKET}/${encodedPath}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${key}`,
        apikey: key,
      },
    }
  ).catch(() => {})
}
