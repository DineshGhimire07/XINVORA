import { describe, it, expect } from "vitest"
import { resolveSchemaOption, validateProductPayload, type ProductListingInput } from "@/lib/daraz/payload-builder"
import type { DarazAttributeItem } from "@/lib/daraz/client"

const SAMPLE_COLOR_OPTIONS = [
  { name: "Black" },
  { name: "White" },
  { name: "Off-White" },
  { name: "Grey" },
  { name: "Dark Grey" },
  { name: "Light Blue" },
  { name: "Beige" },
  { name: "Pink" },
  { name: "Multicolor" },
  { name: "Other" },
]

function makeBaseInput(overrides?: Partial<ProductListingInput>): ProductListingInput {
  return {
    primaryCategory: "4405",
    title: "Test Product",
    highlights: ["Highlight 1"],
    description: "Description",
    brand: "No Brand",
    normalAttributes: {},
    sku: {
      sellerSku: "TEST-SKU-001",
      price: 1000,
      quantity: 1,
      packageWeight: 0.3,
      images: ["https://static-01.daraz.com.np/p/test.jpg"],
      skuAttributes: {},
    },
    ...overrides,
  }
}

describe("resolveSchemaOption - schema-driven option matching", () => {
  it("matches exact and normalized options case-insensitively", () => {
    expect(resolveSchemaOption("beige", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Beige")
    expect(resolveSchemaOption("Off White", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Off-White")
  })

  it("matches similar compound colors using live schema tokens", () => {
    expect(resolveSchemaOption("Charcoal Grey", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Grey")
    expect(resolveSchemaOption("Dark Charcoal Grey", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Dark Grey")
    expect(resolveSchemaOption("Warm Beige", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Beige")
    expect(resolveSchemaOption("Dusty Pink", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Pink")
  })

  it("does not falsely match modifier-only overlap and falls back to Other", () => {
    expect(resolveSchemaOption("Light Taupe", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Other")
    expect(resolveSchemaOption("Terracotta", SAMPLE_COLOR_OPTIONS, { isColorField: true })).toBe("Other")
  })

  it("falls back to Multicolor for color fields when Other is absent", () => {
    const noOtherColors = SAMPLE_COLOR_OPTIONS.filter((o) => o.name !== "Other")
    expect(resolveSchemaOption("Terracotta", noOtherColors, { isColorField: true })).toBe("Multicolor")
  })
})

describe("validateProductPayload - color_family and optional select handling", () => {
  it("resolves non-exact color_family values to matching or Other schema options", () => {
    const schema: DarazAttributeItem[] = [
      {
        id: 1,
        name: "color_family",
        label: "Color Family",
        input_type: "multiEnumInput",
        is_mandatory: 0,
        attribute_type: "sku",
        options: SAMPLE_COLOR_OPTIONS,
      },
    ]

    const input = makeBaseInput({
      sku: {
        sellerSku: "TEST-SKU-002",
        price: 1200,
        quantity: 2,
        colorFamily: "Charcoal Grey, Terracotta",
        packageWeight: 0.4,
        images: ["https://static-01.daraz.com.np/p/test.jpg"],
      },
    })

    const res = validateProductPayload(input, schema)
    expect(res.valid).toBe(true)
    expect(input.sku.colorFamily).toBe("Grey,Other")
  })

  it("skips optional singleSelect attribute when no match or Other exists", () => {
    const schema: DarazAttributeItem[] = [
      {
        id: 2,
        name: "pattern",
        label: "Pattern",
        input_type: "singleSelect",
        is_mandatory: 0,
        attribute_type: "normal",
        options: [{ name: "Solid" }, { name: "Striped" }],
      },
    ]

    const input = makeBaseInput({
      normalAttributes: { pattern: "Abstract Marble" },
    })

    const res = validateProductPayload(input, schema)
    expect(res.valid).toBe(true)
    expect(input.normalAttributes?.pattern).toBeUndefined()
  })

  it("still fails when a mandatory singleSelect has no match and no Other option", () => {
    const schema: DarazAttributeItem[] = [
      {
        id: 3,
        name: "warranty_type",
        label: "Warranty Type",
        input_type: "singleSelect",
        is_mandatory: 1,
        attribute_type: "normal",
        options: [{ name: "No Warranty" }, { name: "Seller Warranty" }],
      },
    ]

    const input = makeBaseInput({
      normalAttributes: { warranty_type: "Lifetime" },
    })

    const res = validateProductPayload(input, schema)
    expect(res.valid).toBe(false)
    expect(res.errors[0]).toContain("Invalid option 'Lifetime'")
  })
})
