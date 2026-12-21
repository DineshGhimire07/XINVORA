import { mapToBroadCategory, type BroadCategoryGroup } from "./category-groups"

export interface DarazExportProduct {
  item_id: string | number
  status?: string
  primary_category?: string | number
  created_time?: string | number
  updated_time?: string | number
  images?: string[]
  attributes?: Record<string, any>
  skus?: Array<{
    SkuId?: string | number
    SellerSku?: string
    ShopSku?: string
    Status?: string
    price?: number | string
    special_price?: number | string
    special_from_date?: string
    special_to_date?: string
    quantity?: number | string
    Available?: number | string
    color_family?: string
    size?: string
    package_weight?: number | string
    package_length?: number | string
    package_width?: number | string
    package_height?: number | string
    package_content?: string
    Images?: string[]
    saleProp?: Record<string, any>
  }>
}

function yamlStr(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return '""'
  return JSON.stringify(String(val))
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<img[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function extractHighlights(shortDesc?: string): string[] {
  if (!shortDesc) return []
  const liMatches = [...shortDesc.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
  if (liMatches.length > 0) {
    return liMatches
      .map((m) => stripHtmlTags(m[1]).trim())
      .filter(Boolean)
  }
  return stripHtmlTags(shortDesc)
    .split(/\n+/)
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean)
}

export function sanitizeFolderName(name: string, maxLen = 60): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim()
  return cleaned || "product"
}

export function buildListingMarkdown(product: DarazExportProduct): {
  markdown: string
  broadCategory: BroadCategoryGroup
  isMultiVariant: boolean
} {
  const attrs = product.attributes || {}
  const skus = Array.isArray(product.skus) ? product.skus : []
  const sku0 = skus[0] || {}
  const itemId = String(product.item_id)
  const title = String(attrs.name || `Daraz Product ${itemId}`)
  const categoryId = String(product.primary_category || "")
  const brand = String(attrs.brand || "No Brand")
  const broadCategory = mapToBroadCategory(categoryId, attrs.category_name, title)
  const highlights = extractHighlights(attrs.short_description)
  const descriptionText = stripHtmlTags(String(attrs.description || ""))

  const regularPrice = sku0.price !== undefined && sku0.price !== null ? Number(sku0.price) : null
  const specialPrice =
    sku0.special_price !== undefined && sku0.special_price !== null && Number(sku0.special_price) > 0
      ? Number(sku0.special_price)
      : null
  const stock =
    sku0.Available !== undefined && sku0.Available !== null
      ? Number(sku0.Available)
      : sku0.quantity !== undefined && sku0.quantity !== null
        ? Number(sku0.quantity)
        : null
  const color = sku0.color_family || sku0.saleProp?.color_family || ""
  const size = sku0.size || sku0.saleProp?.size || ""
  const isMultiVariant = skus.length > 1

  const lines: string[] = [
    "---",
    `product_id: ${yamlStr(sku0.SellerSku || itemId)}`,
    `daraz_item_id: ${yamlStr(itemId)}`,
    `title: ${yamlStr(title)}`,
    `category_id: ${categoryId || "null"}`,
    `brand: ${yamlStr(brand)}`,
    `seller_sku: ${yamlStr(sku0.SellerSku || "")}`,
    `price: ${regularPrice !== null && Number.isFinite(regularPrice) ? regularPrice : "null"}`,
    `special_price: ${specialPrice !== null && Number.isFinite(specialPrice) ? specialPrice : "null"}`,
    `stock: ${stock !== null && Number.isFinite(stock) ? stock : "null"}`,
  ]

  if (color) lines.push(`color: ${yamlStr(color)}`, `color_family: ${yamlStr(color)}`)
  if (size) lines.push(`size: ${yamlStr(size)}`)
  if (attrs.style) lines.push(`style: ${yamlStr(attrs.style)}`)
  if (attrs.Neckline) lines.push(`Neckline: ${yamlStr(attrs.Neckline)}`)

  if (highlights.length > 0) {
    lines.push("highlights:")
    for (const h of highlights) {
      lines.push(`  - ${yamlStr(h)}`)
    }
  } else {
    lines.push("highlights: []")
  }

  lines.push(
    "package:",
    `  weight: ${sku0.package_weight !== undefined && sku0.package_weight !== "" ? Number(sku0.package_weight) : "null"}`,
    `  length: ${sku0.package_length !== undefined && sku0.package_length !== "" ? Number(sku0.package_length) : "null"}`,
    `  width: ${sku0.package_width !== undefined && sku0.package_width !== "" ? Number(sku0.package_width) : "null"}`,
    `  height: ${sku0.package_height !== undefined && sku0.package_height !== "" ? Number(sku0.package_height) : "null"}`,
    `  content: ${yamlStr(sku0.package_content || "")}`
  )

  if (isMultiVariant) {
    lines.push("variants:")
    for (const v of skus) {
      const vStock =
        v.Available !== undefined && v.Available !== null
          ? Number(v.Available)
          : v.quantity !== undefined && v.quantity !== null
            ? Number(v.quantity)
            : null
      lines.push(`  - seller_sku: ${yamlStr(v.SellerSku || "")}`)
      lines.push(`    sku_id: ${yamlStr(v.SkuId ?? "")}`)
      lines.push(`    color: ${yamlStr(v.color_family || v.saleProp?.color_family || "")}`)
      if (v.size || v.saleProp?.size) lines.push(`    size: ${yamlStr(v.size || v.saleProp?.size)}`)
      lines.push(`    price: ${v.price !== undefined ? Number(v.price) : "null"}`)
      lines.push(`    stock: ${vStock !== null && Number.isFinite(vStock) ? vStock : "null"}`)
    }
  }

  lines.push("---", "", descriptionText || title, "")

  return {
    markdown: lines.join("\n"),
    broadCategory,
    isMultiVariant,
  }
}
