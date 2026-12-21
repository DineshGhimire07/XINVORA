# Daraz Partner Support Technical Escalation Draft

*(Draft only — do NOT submit until approved by the store owner.)*

- **Store:** XINVORA
- **Marketplace:** Daraz Nepal (`https://api.daraz.com.np/rest`)
- **Issue:** API-created products (`/product/create`) are `Active`, `sellableQuantity >= 1`, and **`status: "approved"`** in `/product/qc/status/get`, yet are reported missing from **Assortment Growth Center → Effective New Products** until after receiving a customer order.

## Evidence Summary (Read-Only Verified)
1. **Catalogue Count Reconciliation (`/products/get`):**
   - `all`: `346` | `live`: `227` | `sold-out`: `106` | `inactive`: `13` | `deleted`: `4`
   - Active in Seller Center (`333`) = `live` (`227`) + `sold-out` (`106`).
2. **QC Approval Verified (`/product/qc/status/get?offset=0&limit=50`, `request_id: 2102f0f017976964424671922`):**
   - Manual sample `1552525711`: `approved` (`data_changed: "1"`)
   - API items with specific KEY attributes (`1555608472`, `1555333859`, `1555353558`, `1555309371`): all `approved`
   - API items with orders (`1555321006`, `1555564473`, `1555303855`, `1555299936`): all `approved`
3. **Metadata Parity (`/product/item/get`):**
   - Manual `1552525711` vs. API `1555359542` (Category `4405`): identical top-level keys, identical attribute keys, `source: "asc"` on both, `Active`/`active`, `multiWarehouseInventories` (`dropshipping`, `bizType: 1`), `promotion_whitebkg_image`, `promotion_long_image`, and `size_chart_type: "image"`.
4. **Unsupported Diagnostic Endpoint:**
   - `/product/content/score/get` returns `The specified API Path is invalid` on Daraz Nepal.

## Technical Questions for Daraz Engineering
1. Does `/product/create` emit the same internal new-product registration and Assortment Growth eligibility evaluation event as Seller Center → Add Products?
2. Is there a supported post-creation OpenAPI endpoint or parameter required on Daraz Nepal for Effective New Products / Assortment Growth eligibility?
3. Do generic `"Other"` values on `KEY` attributes (`style`, `Neckline` in Category `4405`) exclude approved products from initial traffic boosting?
4. Why do approved API-created products appear in Assortment Growth after receiving a first order?
5. Can Daraz engineering bulk re-evaluate our approved API-created listings without requiring deletion and recreation?
