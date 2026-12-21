# Executive Summary — Daraz API Assortment Growth & New-Product Visibility Audit

**Store:** XINVORA (Daraz Nepal)  
**Audit Date:** 2026-12-19  
**Mode:** Strictly Read-Only (zero live modifications, zero deletions, zero secrets exposed)

## Headline Findings (Confirmed Facts)
- **Live Catalogue Size:** `227` active products (`111` manual Seller Center uploads, `116` API `/product/create` uploads).
- **Order Conversion Gap (90-day window):**
  - **Manual products:** `65 / 111` received orders (**58.6%**).
  - **API products:** `4 / 116` received orders (**3.4%**).
  - *Note:* Manual products are older on average, so age is a confounding variable — a controlled experiment is required to isolate creation channel from product age.
- **API Payload Parity (`/product/item/get`):** Comparing manual `1552525711` vs. API `1555359542` in Category `4405` shows **identical top-level keys**, **identical attribute keys**, **`source: "asc"` on both**, identical `Active` / `active` statuses, identical `multiWarehouseInventories` (`dropshipping`, `bizType: 1`, `sellableQuantity: 1`), and both have `promotion_whitebkg_image`, `promotion_long_image`, and `size_chart_type: "image"`.
- **Category `4405` KEY Attributes (`style`, `Neckline`):**
  - Manual (`12`): `8` `SPECIFIC_BOTH`, `4` `OTHER`, `0` `MISSING_BOTH`.
  - API (`49`): `11` `SPECIFIC_BOTH`, `38` `OTHER`, `0` `MISSING_BOTH`.
- **Lazada vs. Daraz Nepal API Availability:** `/product/content/score/get` (documented on Lazada Open Platform) returns **`The specified API Path is invalid`** on `https://api.daraz.com.np/rest`.
- **No Public Assortment Growth API:** No documented public Daraz Open Platform endpoint exists for enrolling products into **Assortment Growth Center**, **Effective New Products**, **Platform Selected**, or **Early Bird Pricing**.

## Generated Data Artifacts
- [complete-catalogue-audit.csv](./complete-catalogue-audit.csv) — all `227` live products
- [manual-vs-api-comparison.csv](./manual-vs-api-comparison.csv) — aggregated comparison metrics
- [affected-products.csv](./affected-products.csv) — all `112` API-created products with `0` orders in the last 90 days
