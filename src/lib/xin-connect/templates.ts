export interface XinConnectTemplateSeed {
  id: string
  slug: string
  name: string
  category: string
  isPromotional: boolean
  messageTemplate: string
  destinationUrl: string
  couponCode: string
  offerDetails: string
  previewTitle: string
  previewDescription: string
}

export const XIN_CONNECT_VARIABLES = [
  { key: "customer_name", label: "Customer Name", token: "{{customer_name}}" },
  { key: "first_name", label: "First Name", token: "{{first_name}}" },
  { key: "product_name", label: "Product Name", token: "{{product_name}}" },
  { key: "order_id", label: "Order ID", token: "{{order_id}}" },
  { key: "order_date", label: "Order Date", token: "{{order_date}}" },
  { key: "order_status", label: "Order Status", token: "{{order_status}}" },
  { key: "price", label: "Price", token: "{{price}}" },
  { key: "coupon_code", label: "Coupon Code", token: "{{coupon_code}}" },
  { key: "offer_details", label: "Offer Details", token: "{{offer_details}}" },
  { key: "website_url", label: "Website URL", token: "{{website_url}}" },
] as const

export const OUTREACH_STATUSES = [
  "Not Contacted",
  "Copied",
  "Opened",
  "Manually Confirmed Sent",
  "Replied",
  "Skipped",
  "Unavailable",
  "Opted Out",
] as const

export type OutreachStatus = (typeof OUTREACH_STATUSES)[number]

export const DEFAULT_XIN_CONNECT_TEMPLATES: XinConnectTemplateSeed[] = [
  {
    id: "tpl-thank-you-review",
    slug: "thank-you-review",
    name: "Thank You & Review Request",
    category: "thank_you",
    isPromotional: false,
    messageTemplate: `Hi {{customer_name}}! ♡

Thank you for shopping with XINVORA. We hope you loved your {{product_name}}!

If you enjoyed your purchase, we'd really appreciate a review. Your feedback helps our small business grow.

Thank you for supporting XINVORA! 🎀`,
    destinationUrl: "https://www.xinvora.com.np",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA — Thank You!",
    previewDescription: "Thank you for supporting XINVORA.",
  },
  {
    id: "tpl-order-dispatched",
    slug: "order-dispatched",
    name: "Order Dispatched",
    category: "order_dispatched",
    isPromotional: false,
    messageTemplate: `Hi {{customer_name}}! ♡

Your XINVORA order has been handed over for delivery.

We hope you love your purchase. Thank you for shopping with us!`,
    destinationUrl: "https://www.xinvora.com.np",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA — Order Dispatched",
    previewDescription: "Your XINVORA order is on its way.",
  },
  {
    id: "tpl-delivery-followup",
    slug: "delivery-followup",
    name: "Delivery Follow-up",
    category: "delivery_followup",
    isPromotional: false,
    messageTemplate: `Hi {{customer_name}}! ♡

We wanted to check if everything was okay with your recent XINVORA purchase.

If you need any assistance, feel free to message us.`,
    destinationUrl: "https://www.xinvora.com.np",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA — Delivery Follow-up",
    previewDescription: "Checking in on your recent XINVORA order.",
  },
  {
    id: "tpl-new-arrivals",
    slug: "new-arrivals",
    name: "New Arrivals",
    category: "new_arrivals",
    isPromotional: true,
    messageTemplate: `Hi {{customer_name}}! ♡

Something lovely has arrived at XINVORA! Explore our latest collection.

{{website_url}}`,
    destinationUrl: "https://www.xinvora.com.np/collections",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA — New Arrivals",
    previewDescription: "Explore our latest collection at XINVORA.",
  },
  {
    id: "tpl-stock-clearance",
    slug: "stock-clearance",
    name: "Stock Clearance",
    category: "stock_clearance",
    isPromotional: true,
    messageTemplate: `Hi {{customer_name}}! 🎀

We're having a limited-stock clearance at XINVORA. Discover your favourite finds before they're gone!

{{website_url}}`,
    destinationUrl: "https://www.xinvora.com.np/collections",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA — Stock Clearance",
    previewDescription: "Limited-stock clearance at XINVORA.",
  },
  {
    id: "tpl-returning-offer",
    slug: "returning-offer",
    name: "Returning Customer Offer",
    category: "returning_offer",
    isPromotional: true,
    messageTemplate: `Hi {{customer_name}}! ♡

Thank you for being part of XINVORA. We'd love to welcome you back with a special offer.

{{offer_details}}

{{website_url}}`,
    destinationUrl: "https://www.xinvora.com.np",
    couponCode: "XINVORA10",
    offerDetails: "Use code XINVORA10 for 10% off your next order.",
    previewTitle: "XINVORA — Special Offer for You",
    previewDescription: "Welcome back with an exclusive XINVORA offer.",
  },
  {
    id: "tpl-customer-support",
    slug: "customer-support",
    name: "Customer Support",
    category: "customer_support",
    isPromotional: false,
    messageTemplate: `Hi {{customer_name}}!

We're reaching out from XINVORA support regarding your order {{order_id}}. Please let us know how we can help!`,
    destinationUrl: "https://www.xinvora.com.np",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA — Customer Support",
    previewDescription: "We are here to help with your order.",
  },
  {
    id: "tpl-custom-campaign",
    slug: "custom-campaign",
    name: "Custom Campaign",
    category: "custom",
    isPromotional: true,
    messageTemplate: `Hi {{first_name}}! ♡

{{offer_details}}

{{website_url}}`,
    destinationUrl: "https://www.xinvora.com.np",
    couponCode: "",
    offerDetails: "",
    previewTitle: "XINVORA",
    previewDescription: "Discover XINVORA.",
  },
]

export interface ResolveMessageContext {
  customerName?: string | null
  productName?: string | null
  orderId?: string | null
  orderDate?: string | null
  orderStatus?: string | null
  price?: number | string | null
  couponCode?: string | null
  offerDetails?: string | null
  websiteUrl?: string | null
}

/**
 * Resolves all 10 personalization tokens locally with graceful missing-value handling.
 * Never leaves unresolved `{{...}}` placeholders, `undefined`, or `null`.
 */
export function resolveXinConnectMessage(template: string, ctx: ResolveMessageContext): string {
  const fullName = (ctx.customerName || "").trim() || "there"
  const firstName = fullName.split(/\s+/)[0] || fullName
  const productName = (ctx.productName || "").trim() || "XINVORA order"
  const orderId = (ctx.orderId || "").trim()
  const orderDate = (ctx.orderDate || "").trim()
  const orderStatus = (ctx.orderStatus || "").trim()
  const priceStr =
    ctx.price !== null && ctx.price !== undefined && String(ctx.price).trim() !== ""
      ? String(Math.round(Number(ctx.price)))
      : ""
  const couponCode = (ctx.couponCode || "").trim()
  const offerDetails = (ctx.offerDetails || "").trim()
  const websiteUrl = (ctx.websiteUrl || "").trim()

  const values: Record<string, string> = {
    customer_name: fullName,
    first_name: firstName,
    product_name: productName,
    order_id: orderId,
    order_date: orderDate,
    order_status: orderStatus,
    price: priceStr ? `NPR ${priceStr}` : "",
    coupon_code: couponCode,
    offer_details: offerDetails,
    website_url: websiteUrl,
  }

  let out = template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key: string) => {
    const k = key.toLowerCase()
    return k in values ? values[k] : ""
  })

  // Clean up excessive blank lines left when optional placeholders are empty
  out = out.replace(/\n{3,}/g, "\n\n").trim()
  return out
}

/**
 * Strict URL validation to prevent open redirects and javascript:/data: URLs.
 * Allows only https:// or http:// URLs, defaulting safely to https://www.xinvora.com.np.
 */
export function validateSafeDestinationUrl(raw?: string | null): string {
  const fallback = "https://www.xinvora.com.np"
  if (!raw || typeof raw !== "string") return fallback
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString()
    }
    return fallback
  } catch {
    return fallback
  }
}

export function slugifyCampaignName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
  return base || "campaign"
}

export function normalizeWaPhone(raw?: string | null): string | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, "")
  if (digits.length === 10 && digits.startsWith("9")) return `977${digits}`
  if (digits.startsWith("977") && digits.length >= 12) return digits
  return digits.length >= 10 ? digits : null
}
