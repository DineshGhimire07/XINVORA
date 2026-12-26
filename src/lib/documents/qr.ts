import QRCode from "qrcode"

/**
 * Generates a high-contrast black-and-white QR SVG with a proper 4-module white quiet zone.
 */
export async function generateQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: "svg",
    errorCorrectionLevel: "H",
    margin: 4,
    color: {
      dark: "#000000",
      light: "#FFFFFF",
    },
  })
}

/**
 * Generates a high-contrast black-and-white QR PNG (1024x1024 minimum) with white quiet zone.
 */
export async function generateQrPngBuffer(url: string, width = 1024): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: "png",
    width: Math.max(width, 1024),
    errorCorrectionLevel: "H",
    margin: 4,
    color: {
      dark: "#000000",
      light: "#FFFFFF",
    },
  })
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/**
 * Generates a printable QR label SVG containing:
 * Scan to Verify / Reference: XIN/26/001 / www.xinvora.com.np
 */
export async function generateQrLabelSvg(
  url: string,
  referenceNumber: string
): Promise<string> {
  const innerSvg = await QRCode.toString(url, {
    type: "svg",
    errorCorrectionLevel: "H",
    margin: 2,
    width: 320,
    color: {
      dark: "#000000",
      light: "#FFFFFF",
    },
  })

  // Extract viewBox and inner paths from the QR SVG
  const innerMatch = innerSvg.match(/<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*?)<\/svg>/i)
  const viewBox = innerMatch ? innerMatch[1] : "0 0 41 41"
  const paths = innerMatch ? innerMatch[2] : innerSvg

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="440" height="540" viewBox="0 0 440 540">
  <rect x="0" y="0" width="440" height="540" rx="16" fill="#FFFFFF" stroke="#E5E1D8" stroke-width="2"/>
  <text x="220" y="48" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="22" font-weight="700" fill="#111111" letter-spacing="0.08em">SCAN TO VERIFY</text>
  <rect x="52" y="70" width="336" height="336" rx="8" fill="#FFFFFF" stroke="#F0ECE4" stroke-width="1"/>
  <svg x="60" y="78" width="320" height="320" viewBox="${viewBox}">${paths}</svg>
  <text x="220" y="446" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="16" font-weight="600" fill="#111111">Reference: ${escapeXml(referenceNumber)}</text>
  <text x="220" y="478" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="14" fill="#57534E">www.xinvora.com.np</text>
  <text x="220" y="508" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#A8A29E" letter-spacing="0.12em">XINVORA OFFICIAL VERIFICATION</text>
</svg>`
}
