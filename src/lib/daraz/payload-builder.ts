import type { DarazAttributeItem } from "./client"
import type { ParsedListing } from "./markdown-parser"

export interface ProductListingInput {
  primaryCategory: string | number
  title: string // maps to Attributes -> name
  highlights?: string[] | string // maps to Attributes -> short_description
  description?: string // maps to Attributes -> description
  brand?: string // maps to Attributes -> brand (default: "No Brand")
  whiteBackgroundImage?: string // maps to Attributes -> promotion_whitebkg_image (1:1 square)
  longImage?: string // maps to Attributes -> promotion_long_image (3:4 vertical)
  normalAttributes?: Record<string, string | number | boolean>
  sku: {
    sellerSku: string // maps to Sku -> SellerSku
    price: number // maps to Sku -> price
    specialPrice?: number // maps to Sku -> special_price
    quantity?: number // maps to Sku -> quantity
    colorFamily?: string // maps to Sku -> color_family
    packageWeight: number // kg, maps to Sku -> package_weight
    packageLength?: number // cm, maps to Sku -> package_length
    packageWidth?: number // cm, maps to Sku -> package_width
    packageHeight?: number // cm, maps to Sku -> package_height
    packageContent?: string // maps to Sku -> package_content
    images: string[] // Daraz uploaded CDN image URLs
    skuAttributes?: Record<string, string | number | boolean>
  }
}

const HTTP_URL_REGEX = /^https?:\/\/\S+$/i

function isHttpUrl(val: unknown): val is string {
  return typeof val === "string" && HTTP_URL_REGEX.test(val.trim())
}

const CORE_EXCLUDED_PARSER_KEYS = new Set([
  "product_id",
  "id",
  "title",
  "name",
  "category_id",
  "category",
  "seller_sku",
  "sku",
  "price",
  "special_price",
  "stock",
  "quantity",
  "color",
  "color_family",
  "package",
  "package_weight",
  "package_length",
  "package_width",
  "package_height",
  "package_content",
  "whats_in_the_box",
  "highlights",
  "description",
  "short_description",
  "brand",
  "images",
  "promotion_whitebkg_image",
  "promotion_long_image",
  "size",
  "size_chart",
  "sizechart",
  "sizing_chart",
  "size_chart_image",
  "fabric",
  "fabric_type",
  "material",
])

/**
 * Maps a parsed listing.md object to a Daraz ProductListingInput using the live
 * GetCategoryAttributes schema so normal vs SKU attributes, exact case-sensitive
 * field keys, and size chart URLs are routed universally across all categories.
 */
export function mapParsedListingToDarazInput(
  parsed: ParsedListing,
  categoryAttributes: DarazAttributeItem[],
  options: {
    images: string[]
    whiteBackgroundImage?: string
    longImage?: string
    sizeChartCdnUrl?: string
    categoryIdOverride?: string | number
  }
): ProductListingInput {
  const schemaList = Array.isArray(categoryAttributes) ? categoryAttributes : []
  const byLowerName = new Map<string, DarazAttributeItem>()
  for (const attr of schemaList) {
    if (attr?.name) {
      byLowerName.set(attr.name.toLowerCase(), attr)
    }
  }

  const normalAttributes: Record<string, string | number | boolean> = {}
  const skuAttributes: Record<string, string | number | boolean> = {}

  const assignBySchema = (attr: DarazAttributeItem, value: unknown) => {
    if (value === undefined || value === null || value === "") return
    const normalizedVal = typeof value === "string" ? value.trim() : (value as string | number | boolean)
    if (normalizedVal === "") return
    if (attr.attribute_type === "sku") {
      skuAttributes[attr.name] = normalizedVal
    } else {
      normalAttributes[attr.name] = normalizedVal
    }
  }

  // 1. Route generic extra attributes strictly by live schema (preserving exact key casing)
  for (const [rawKey, rawVal] of Object.entries(parsed.extraAttributes || {})) {
    const lowerKey = rawKey.toLowerCase()
    if (CORE_EXCLUDED_PARSER_KEYS.has(lowerKey)) continue
    if (rawVal === undefined || rawVal === null || rawVal === "") continue

    const schemaAttr = byLowerName.get(lowerKey)
    if (schemaAttr) {
      assignBySchema(schemaAttr, rawVal)
    } else if (schemaList.length === 0) {
      normalAttributes[rawKey] = rawVal
    }
  }

  // 2. Route `size` according to schema (SKU attribute in fashion categories, ignored if absent from schema)
  if (parsed.size !== undefined && parsed.size !== "") {
    const sizeAttr = byLowerName.get("size")
    if (sizeAttr) {
      assignBySchema(sizeAttr, parsed.size)
    } else if (schemaList.length === 0) {
      normalAttributes.size = parsed.size
    }
  }

  // 3. Route explicit `fabric` / `material` only when declared in listing.md AND supported by schema
  if (parsed.fabric !== undefined && parsed.fabric !== "") {
    const fabricAttr = byLowerName.get("fabric_type") || byLowerName.get("fabric")
    if (fabricAttr) {
      assignBySchema(fabricAttr, parsed.fabric)
    }
  }
  if (parsed.material !== undefined && parsed.material !== "") {
    const materialAttr = byLowerName.get("material")
    if (materialAttr) {
      assignBySchema(materialAttr, parsed.material)
    }
  }

  // 4. Resolve designated size chart image URL without hero thumbnail fallback or plain-text overwrite
  const extraSizeChartImg = Object.entries(parsed.extraAttributes || {}).find(
    ([k]) => k.toLowerCase() === "size_chart_image"
  )?.[1]
  const designatedSizeChartUrl = isHttpUrl(options.sizeChartCdnUrl)
    ? options.sizeChartCdnUrl.trim()
    : isHttpUrl(extraSizeChartImg)
      ? extraSizeChartImg.trim()
      : isHttpUrl(parsed.size_chart)
        ? parsed.size_chart.trim()
        : undefined

  const sizeChartAttr = byLowerName.get("size_chart")
  const sizeChartImgAttr = byLowerName.get("size_chart_image")

  if (designatedSizeChartUrl) {
    if (sizeChartAttr) {
      assignBySchema(sizeChartAttr, designatedSizeChartUrl)
      // Avoid emitting duplicate/conflicting XML tags when size_chart & Size_Chart_Image share the same Daraz attribute ID
      if (sizeChartImgAttr && String(sizeChartImgAttr.id) !== String(sizeChartAttr.id)) {
        assignBySchema(sizeChartImgAttr, designatedSizeChartUrl)
      }
    } else if (sizeChartImgAttr) {
      assignBySchema(sizeChartImgAttr, designatedSizeChartUrl)
    }
  }

  // 5. Color family & promotion_long_image (schema-gated)
  const hasColorInSchema = byLowerName.has("color_family") || schemaList.length === 0
  const colorFamily = hasColorInSchema && parsed.color ? String(parsed.color).trim() : undefined
  const hasLongImageInSchema = byLowerName.has("promotion_long_image") || schemaList.length === 0
  const longImage = hasLongImageInSchema ? options.longImage : undefined

  return {
    primaryCategory: String(options.categoryIdOverride || parsed.categoryId),
    title: parsed.title,
    highlights: parsed.highlights,
    description: parsed.description,
    brand: parsed.brand || "No Brand",
    whiteBackgroundImage: options.whiteBackgroundImage,
    longImage,
    normalAttributes,
    sku: {
      sellerSku: parsed.sellerSku,
      price: parsed.price,
      specialPrice: parsed.specialPrice,
      quantity: parsed.stock,
      colorFamily,
      packageWeight: parsed.package.weight,
      packageLength: parsed.package.length,
      packageWidth: parsed.package.width,
      packageHeight: parsed.package.height,
      packageContent: parsed.package.content,
      images: options.images,
      skuAttributes,
    },
  }
}

/**
 * Escapes XML special characters
 */
export function escapeXml(str: any): string {
  if (str === null || str === undefined) return ""
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/**
 * Builds the official Daraz CreateProduct XML payload matching Daraz OpenAPI specs:
 *
 * <?xml version="1.0" encoding="utf-8"?>
 * <Request>
 *   <Product>
 *     <PrimaryCategory>...</PrimaryCategory>
 *     <Attributes>
 *       <name>...</name>
 *       <short_description>...</short_description>
 *       <description>...</description>
 *       <brand>...</brand>
 *       ...
 *     </Attributes>
 *     <Skus>
 *       <Sku>
 *         <SellerSku>...</SellerSku>
 *         <price>...</price>
 *         <special_price>...</special_price>
 *         <quantity>...</quantity>
 *         <package_weight>...</package_weight>
 *         <package_length>...</package_length>
 *         <package_width>...</package_width>
 *         <package_height>...</package_height>
 *         <package_content>...</package_content>
 *         <Images>
 *           <Image>url</Image>
 *           ...
 *         </Images>
 *       </Sku>
 *     </Skus>
 *   </Product>
 * </Request>
 */
export function buildDarazProductXml(input: ProductListingInput): string {
  const brand = input.brand || "No Brand"

  // Format highlights (short_description) as CDATA HTML unordered list
  let shortDesc = ""
  if (Array.isArray(input.highlights) && input.highlights.length > 0) {
    const listHtml = `<ul>${input.highlights.map((h) => `<li>${escapeXml(h)}</li>`).join("")}</ul>`
    shortDesc = `<![CDATA[${listHtml}]]>`
  } else if (typeof input.highlights === "string" && input.highlights.trim()) {
    shortDesc = `<![CDATA[${escapeXml(input.highlights)}]]>`
  }

  // Assemble Rich Description: Images first (Daraz Lorikeet style), then text description
  const allImages = (input.sku.images || []).filter(Boolean)
  let richDescHtml = ""
  if (allImages.length > 0) {
    for (const imgUrl of allImages) {
      richDescHtml += `<p><img src="${imgUrl}" alt="${escapeXml(input.title)}" /></p>\n`
    }
  }
  if (input.description) {
    const formattedText = escapeXml(input.description)
      .replace(/\r?\n\r?\n+/g, "</p><p>")
      .replace(/\r?\n/g, "<br />")
    richDescHtml += `<p>${formattedText}</p>`
  }
  const description = richDescHtml ? `<![CDATA[${richDescHtml}]]>` : ""

  // Assemble Normal Attributes
  let normalAttrsXml = `      <name>${escapeXml(input.title)}</name>\n`
  if (shortDesc) {
    normalAttrsXml += `      <short_description>${shortDesc}</short_description>\n`
  }
  if (description) {
    normalAttrsXml += `      <description>${description}</description>\n`
  }
  normalAttrsXml += `      <brand>${escapeXml(brand)}</brand>\n`

  // White Background Image (Photo 1 formatted 1:1 square on pure white background) - Daraz Buyer Promotion Image
  const whiteBgImage = input.whiteBackgroundImage || (allImages.length > 0 ? allImages[0] : undefined)
  if (whiteBgImage) {
    normalAttrsXml += `      <promotion_whitebkg_image>${whiteBgImage}</promotion_whitebkg_image>\n`
  }
  if (input.longImage) {
    normalAttrsXml += `      <promotion_long_image>${escapeXml(input.longImage)}</promotion_long_image>\n`
  }

  const skuAttrLowerKeys = new Set(Object.keys(input.sku.skuAttributes || {}).map((k) => k.toLowerCase()))

  if (input.normalAttributes) {
    const reservedNormalKeys = new Set([
      "product_id",
      "id",
      "title",
      "name",
      "category_id",
      "category",
      "seller_sku",
      "sellersku",
      "sku",
      "price",
      "special_price",
      "special_from_date",
      "special_to_date",
      "stock",
      "quantity",
      "color",
      "color_family",
      "package",
      "package_weight",
      "package_length",
      "package_width",
      "package_height",
      "package_content",
      "whats_in_the_box",
      "highlights",
      "description",
      "short_description",
      "brand",
      "images",
      "fabric",
      "promotion_whitebkg_image",
      "promotion_long_image",
    ])

    for (const [key, val] of Object.entries(input.normalAttributes)) {
      const lowerKey = key.toLowerCase()
      if (
        val !== undefined &&
        val !== null &&
        val !== "" &&
        !reservedNormalKeys.has(lowerKey) &&
        !skuAttrLowerKeys.has(lowerKey)
      ) {
        normalAttrsXml += `      <${key}>${escapeXml(val)}</${key}>\n`
      }
    }
  }

  // Assemble Images (only valid non-empty URLs, up to 8 slots)
  const images = (input.sku.images || []).filter(Boolean).slice(0, 8)
  let imagesXml = "          <Images>\n"
  for (const imgUrl of images) {
    imagesXml += `            <Image>${escapeXml(imgUrl)}</Image>\n`
  }
  imagesXml += "          </Images>\n"

  // Assemble SKU
  const sku = input.sku
  let skuXml = "      <Sku>\n"
  skuXml += `        <SellerSku>${escapeXml(sku.sellerSku)}</SellerSku>\n`
  skuXml += `        <price>${sku.price.toFixed(2)}</price>\n`
  if (sku.specialPrice !== undefined && sku.specialPrice !== null) {
    skuXml += `        <special_price>${sku.specialPrice.toFixed(2)}</special_price>\n`
    const today = new Date().toISOString().slice(0, 10)
    const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    skuXml += `        <special_from_date>${today}</special_from_date>\n`
    skuXml += `        <special_to_date>${nextYear}</special_to_date>\n`
  }
  skuXml += `        <quantity>${sku.quantity ?? 1}</quantity>\n`
  if (sku.colorFamily && !skuAttrLowerKeys.has("color_family")) {
    skuXml += `        <color_family>${escapeXml(sku.colorFamily)}</color_family>\n`
  }
  skuXml += `        <package_weight>${sku.packageWeight}</package_weight>\n`
  if (sku.packageLength !== undefined) {
    skuXml += `        <package_length>${sku.packageLength}</package_length>\n`
  }
  if (sku.packageWidth !== undefined) {
    skuXml += `        <package_width>${sku.packageWidth}</package_width>\n`
  }
  if (sku.packageHeight !== undefined) {
    skuXml += `        <package_height>${sku.packageHeight}</package_height>\n`
  }
  if (sku.packageContent) {
    skuXml += `        <package_content>${escapeXml(sku.packageContent)}</package_content>\n`
  }

  if (sku.skuAttributes) {
    const reservedSkuKeys = new Set([
      "sellersku",
      "price",
      "special_price",
      "special_from_date",
      "special_to_date",
      "quantity",
      "package_weight",
      "package_length",
      "package_width",
      "package_height",
      "package_content",
      "images",
    ])
    for (const [key, val] of Object.entries(sku.skuAttributes)) {
      if (val !== undefined && val !== null && val !== "" && !reservedSkuKeys.has(key.toLowerCase())) {
        skuXml += `        <${key}>${escapeXml(val)}</${key}>\n`
      }
    }
  }

  skuXml += imagesXml
  skuXml += "      </Sku>\n"

  return `<?xml version="1.0" encoding="utf-8"?>
<Request>
  <Product>
    <PrimaryCategory>${input.primaryCategory}</PrimaryCategory>
    <Attributes>
${normalAttrsXml}    </Attributes>
    <Skus>
${skuXml}    </Skus>
  </Product>
</Request>`
}

/**
 * Validates product data against retrieved Daraz category attribute schema
 */
export function validateProductPayload(
  input: ProductListingInput,
  categoryAttributes: DarazAttributeItem[]
): { valid: boolean; errors: string[] } {
  const errors: string[] = []

  if (!input.primaryCategory) {
    errors.push("Missing primaryCategory ID.")
  }
  if (!input.title || input.title.trim().length === 0) {
    errors.push("Product title (name) is required.")
  }
  if (!input.sku?.sellerSku || input.sku.sellerSku.trim().length === 0) {
    errors.push("SellerSku is required.")
  }
  if (!input.sku?.price || input.sku.price <= 0) {
    errors.push("Valid positive price is required.")
  }
  if (input.sku?.packageWeight === undefined || input.sku.packageWeight <= 0) {
    errors.push("Package weight is required and must be greater than 0.")
  }
  if (!input.sku?.images || input.sku.images.length === 0) {
    errors.push("At least 1 product image URL is required.")
  }

  const hasShortDesc = Array.isArray(input.highlights)
    ? input.highlights.some((h) => Boolean(h && String(h).trim().length > 0))
    : Boolean(input.highlights && String(input.highlights).trim().length > 0)

  const providedKeys = new Set<string>()
  if (input.title?.trim()) providedKeys.add("name")
  if (hasShortDesc) providedKeys.add("short_description")
  if (input.description?.trim()) providedKeys.add("description")
  if (input.brand?.trim()) providedKeys.add("brand")
  if (input.sku?.sellerSku?.trim()) providedKeys.add("SellerSku")
  if (input.sku?.price > 0) providedKeys.add("price")
  if (input.sku?.specialPrice !== undefined && input.sku?.specialPrice !== null) providedKeys.add("special_price")
  if (input.sku?.quantity !== undefined && input.sku?.quantity !== null) providedKeys.add("quantity")
  if (input.sku?.colorFamily?.trim()) providedKeys.add("color_family")
  if (input.sku?.packageWeight > 0) providedKeys.add("package_weight")
  if (input.sku?.packageLength !== undefined && input.sku.packageLength > 0) providedKeys.add("package_length")
  if (input.sku?.packageWidth !== undefined && input.sku.packageWidth > 0) providedKeys.add("package_width")
  if (input.sku?.packageHeight !== undefined && input.sku.packageHeight > 0) providedKeys.add("package_height")
  if (input.sku?.packageContent?.trim()) providedKeys.add("package_content")
  if (input.sku?.images?.length > 0) providedKeys.add("__images__")

  for (const [k, v] of Object.entries(input.normalAttributes || {})) {
    if (v !== undefined && v !== null && v !== "") providedKeys.add(k)
  }
  for (const [k, v] of Object.entries(input.sku.skuAttributes || {})) {
    if (v !== undefined && v !== null && v !== "") providedKeys.add(k)
  }

  const hasImageSizeChartAttr = categoryAttributes.some((a) => a.name.toLowerCase() === "size_chart_image")

  for (const attr of categoryAttributes) {
    const isMandatory = attr.is_mandatory === 1 || (attr as any).isMandatory === 1
    if (isMandatory && !providedKeys.has(attr.name)) {
      if (attr.name === "size_chart" || attr.name === "Size_Chart_Image") {
        errors.push(
          `Missing mandatory category attribute: '${attr.label || attr.name}' (${attr.name}). Upload a designated Size Chart image or provide a valid http(s) image URL.`
        )
      } else {
        errors.push(`Missing mandatory category attribute: '${attr.label || attr.name}' (${attr.name}).`)
      }
    }

    const inNormal = input.normalAttributes && input.normalAttributes[attr.name] !== undefined
    const inSku = input.sku.skuAttributes && input.sku.skuAttributes[attr.name] !== undefined
    const rawVal =
      attr.name === "color_family"
        ? input.sku.colorFamily ?? input.sku.skuAttributes?.[attr.name]
        : inNormal
          ? input.normalAttributes![attr.name]
          : inSku
            ? input.sku.skuAttributes![attr.name]
            : undefined

    if (rawVal === undefined || rawVal === null || rawVal === "") continue

    if ((attr.name === "size_chart" || attr.name === "Size_Chart_Image") && hasImageSizeChartAttr && !isHttpUrl(rawVal)) {
      errors.push(
        `Invalid '${attr.label || attr.name}' (${attr.name}) value: must be a valid http(s) image URL (not plain text).`
      )
    }

    // Validate singleSelect options with case-insensitive auto-matching across normal & SKU attributes
    if (attr.input_type === "singleSelect" && attr.options && attr.options.length > 0) {
      const allowed = attr.options.map((o) => o.name)
      const match = allowed.find((opt) => opt.trim().toLowerCase() === String(rawVal).trim().toLowerCase())
      if (match) {
        if (inNormal) input.normalAttributes![attr.name] = match
        if (inSku) input.sku.skuAttributes![attr.name] = match
      } else {
        errors.push(
          `Invalid option '${rawVal}' for '${attr.label || attr.name}' (${attr.name}). Allowed values (${allowed.length}): ${allowed.slice(0, 8).join(", ")}${allowed.length > 8 ? ", ..." : ""}`
        )
      }
    }

    // Validate multiEnumInput (e.g. color_family) against schema options
    if (attr.input_type === "multiEnumInput" && attr.options && attr.options.length > 0) {
      const allowed = attr.options.map((o) => o.name)
      const parts = String(rawVal).split(",").map((s) => s.trim()).filter(Boolean)
      const normalizedParts: string[] = []
      for (const part of parts) {
        const match = allowed.find((opt) => opt.trim().toLowerCase() === part.toLowerCase())
        if (match) {
          normalizedParts.push(match)
        } else {
          errors.push(
            `Invalid option '${part}' for '${attr.label || attr.name}' (${attr.name}). Allowed values (${allowed.length}): ${allowed.slice(0, 8).join(", ")}${allowed.length > 8 ? ", ..." : ""}`
          )
        }
      }
      if (normalizedParts.length === parts.length && normalizedParts.length > 0) {
        const joined = normalizedParts.join(",")
        if (attr.name === "color_family") input.sku.colorFamily = joined
        if (inNormal) input.normalAttributes![attr.name] = joined
        if (inSku) input.sku.skuAttributes![attr.name] = joined
      }
    }

    if (attr.input_type === "numeric" && !Number.isFinite(Number(rawVal))) {
      errors.push(`Attribute '${attr.label || attr.name}' (${attr.name}) must be a valid number (got '${rawVal}').`)
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}
