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

const MODIFIER_TOKENS = new Set([
  "light",
  "dark",
  "deep",
  "bright",
  "pastel",
  "pale",
  "soft",
  "warm",
  "cool",
  "muted",
  "dusty",
  "neon",
  "metallic",
  "matte",
  "glossy",
  "vintage",
  "washed",
])

function normalizeOptionText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bgrey\b/g, "gray")
    .replace(/\bcolour\b/g, "color")
    .replace(/\bmulticolour\b/g, "multicolor")
}

function tokenizeOptionText(value: string): string[] {
  return normalizeOptionText(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * Resolves a raw attribute value against live Daraz schema options:
 * 1. Exact case-insensitive match (name / en_name)
 * 2. Normalized alphanumeric match (e.g. "Off White" -> "Off-White", "Grey" -> "Gray")
 * 3. Token-overlap similarity against schema options (e.g. "Charcoal Grey" -> "Grey" / "Dark Grey")
 * 4. Generic schema fallback ("Other", "Others", "Not Specified", or "Multicolor" for color fields)
 */
export function resolveSchemaOption(
  rawValue: string,
  options: Array<{ name: string; en_name?: string }>,
  opts?: { isColorField?: boolean }
): string | undefined {
  const trimmed = String(rawValue).trim()
  if (!trimmed || !options || options.length === 0) return undefined

  const lower = trimmed.toLowerCase()

  // 1. Exact case-insensitive match
  for (const o of options) {
    if (o.name.trim().toLowerCase() === lower || o.en_name?.trim().toLowerCase() === lower) {
      return o.name
    }
  }

  // 2. Normalized alphanumeric match
  const compactNeedle = normalizeOptionText(trimmed).replace(/[^a-z0-9]/g, "")
  if (compactNeedle) {
    for (const o of options) {
      const compactName = normalizeOptionText(o.name).replace(/[^a-z0-9]/g, "")
      const compactEn = o.en_name ? normalizeOptionText(o.en_name).replace(/[^a-z0-9]/g, "") : ""
      if (compactName === compactNeedle || (compactEn && compactEn === compactNeedle)) {
        return o.name
      }
    }
  }

  // 3. Token-overlap similarity against live schema options
  const rawTokens = tokenizeOptionText(trimmed)
  if (rawTokens.length > 0) {
    const rawSet = new Set(rawTokens)
    let bestOption: string | undefined
    let bestScore = 0

    for (const o of options) {
      const candidates = [o.name, o.en_name].filter(Boolean) as string[]
      for (const cand of candidates) {
        const optTokens = tokenizeOptionText(cand)
        if (optTokens.length === 0) continue

        const common = optTokens.filter((t) => rawSet.has(t))
        if (common.length === 0) continue

        // Require at least one non-modifier token in common unless the option itself is a single modifier token
        const hasSubstantiveMatch =
          common.some((t) => !MODIFIER_TOKENS.has(t)) || optTokens.length === 1
        if (!hasSubstantiveMatch) continue

        const optCoverage = common.length / optTokens.length
        const rawCoverage = common.length / rawTokens.length
        const score = (optCoverage === 1 ? 10 : 0) + common.length * 2 + rawCoverage + optCoverage

        if (score > bestScore) {
          bestScore = score
          bestOption = o.name
        }
      }
    }

    if (bestOption) return bestOption
  }

  // 4. Generic fallback option from live schema ("Other", "Others", "Not Specified", or "Multicolor")
  const fallbackNames = ["other", "others", "other color", "not specified", "n/a"]
  if (opts?.isColorField) {
    fallbackNames.push("multicolor", "multi-color", "multi color", "multicolour", "assorted")
  }
  for (const target of fallbackNames) {
    const found = options.find(
      (o) =>
        o.name.trim().toLowerCase() === target ||
        o.en_name?.trim().toLowerCase() === target
    )
    if (found) return found.name
  }

  return undefined
}

function clearSchemaAttributeValue(input: ProductListingInput, attrName: string) {
  if (attrName === "color_family") {
    input.sku.colorFamily = undefined
  }
  if (input.normalAttributes && attrName in input.normalAttributes) {
    delete input.normalAttributes[attrName]
  }
  if (input.sku.skuAttributes && attrName in input.sku.skuAttributes) {
    delete input.sku.skuAttributes[attrName]
  }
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

    // Validate & resolve singleSelect options against live schema (exact -> similar -> Other -> skip if optional)
    const isColorField = attr.name.toLowerCase().includes("color")
    if (attr.input_type === "singleSelect" && attr.options && attr.options.length > 0) {
      const allowed = attr.options.map((o) => o.name)
      const match = resolveSchemaOption(String(rawVal), attr.options, { isColorField })
      if (match) {
        if (attr.name === "color_family") input.sku.colorFamily = match
        if (inNormal) input.normalAttributes![attr.name] = match
        if (inSku) input.sku.skuAttributes![attr.name] = match
      } else if (!isMandatory) {
        clearSchemaAttributeValue(input, attr.name)
      } else {
        errors.push(
          `Invalid option '${rawVal}' for '${attr.label || attr.name}' (${attr.name}). Allowed values (${allowed.length}): ${allowed.slice(0, 8).join(", ")}${allowed.length > 8 ? ", ..." : ""}`
        )
      }
    }

    // Validate & resolve multiEnumInput / multiSelect (e.g. color_family) against live schema options
    if (
      (attr.input_type === "multiEnumInput" || attr.input_type === "multiSelect") &&
      attr.options &&
      attr.options.length > 0
    ) {
      const allowed = attr.options.map((o) => o.name)
      const parts = String(rawVal).split(",").map((s) => s.trim()).filter(Boolean)
      const normalizedParts: string[] = []
      const unresolvedParts: string[] = []
      for (const part of parts) {
        const match = resolveSchemaOption(part, attr.options, { isColorField })
        if (match) {
          if (!normalizedParts.includes(match)) normalizedParts.push(match)
        } else {
          unresolvedParts.push(part)
        }
      }

      if (normalizedParts.length > 0) {
        const joined = normalizedParts.join(",")
        if (attr.name === "color_family") input.sku.colorFamily = joined
        if (inNormal) input.normalAttributes![attr.name] = joined
        if (inSku) input.sku.skuAttributes![attr.name] = joined
      } else if (!isMandatory) {
        clearSchemaAttributeValue(input, attr.name)
      } else {
        for (const part of unresolvedParts) {
          errors.push(
            `Invalid option '${part}' for '${attr.label || attr.name}' (${attr.name}). Allowed values (${allowed.length}): ${allowed.slice(0, 8).join(", ")}${allowed.length > 8 ? ", ..." : ""}`
          )
        }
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
