export type BroadCategoryGroup =
  | "Cardigans"
  | "Posters"
  | "Skirts"
  | "Accessories"
  | "Jewellery"
  | "Home Decor"
  | "Other"

export const BROAD_CATEGORY_GROUPS: BroadCategoryGroup[] = [
  "Cardigans",
  "Posters",
  "Skirts",
  "Accessories",
  "Jewellery",
  "Home Decor",
  "Other",
]

const CATEGORY_ID_TO_GROUP: Record<string, BroadCategoryGroup> = {
  // Cardigans / Sweaters / Knitwear
  "4405": "Cardigans",
  // Posters & Wall Art
  "10000426": "Posters",
  "10000427": "Posters",
  // Skirts
  "4375": "Skirts",
  "10001958": "Skirts",
  // Accessories (hair clips, etc.)
  "1852": "Accessories",
  "9695": "Accessories",
  "5244": "Accessories",
  // Home Decor / Shelving / Drinkware
  "10000450": "Home Decor",
  "10000626": "Home Decor",
  "10000655": "Home Decor",
}

/**
 * Maps a Daraz category ID (and optional category name/title) to an internal broad category label.
 * Keeps original Daraz category ID and name unchanged. Falls back to "Other" when ambiguous.
 */
export function mapToBroadCategory(
  categoryId?: string | number | null,
  categoryName?: string | null,
  title?: string | null
): BroadCategoryGroup {
  const idStr = categoryId !== undefined && categoryId !== null ? String(categoryId).trim() : ""
  if (idStr && CATEGORY_ID_TO_GROUP[idStr]) {
    return CATEGORY_ID_TO_GROUP[idStr]
  }

  const hay = `${categoryName || ""} ${title || ""}`.toLowerCase()
  if (/\b(cardigan|sweater|knit|pullover|vest)\b/.test(hay)) return "Cardigans"
  if (/\b(poster|wall art|art print|wall print|framed print|canvas)\b/.test(hay)) return "Posters"
  if (/\b(skirt)\b/.test(hay)) return "Skirts"
  if (/\b(earring|necklace|ring|bracelet|jewellery|jewelry|pendant)\b/.test(hay)) return "Jewellery"
  if (/\b(hair|clip|clutcher|claw|scrunchie|bag|sunglass|belt|accessory|accessories)\b/.test(hay)) return "Accessories"
  if (/\b(decor|bracket|shelf|bottle|candle|vase|lamp|mirror)\b/.test(hay)) return "Home Decor"

  return "Other"
}
