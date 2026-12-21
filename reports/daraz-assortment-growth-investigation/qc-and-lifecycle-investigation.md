# QC Status, Catalogue Reconciliation & Product Lifecycle Investigation

**Store:** XINVORA (Daraz Nepal)  
**Date:** 2026-12-19  
**Mode:** Strictly Read-Only (zero live modifications, zero deletions, zero secrets exposed)

---

## 1. Confirmed Resolution: The `qc_status = "pending"` Discrepancy

**The `pending` status seen in `complete-catalogue-audit.csv` was NOT a live Daraz QC status.**  
It was a stale local database value read from `daraz_product_submissions.qc_status` (which is never refreshed after `/product/create`).

### Bug Found in `DarazClient.getQcStatus` (`src/lib/daraz/client.ts`)
- Calling the existing method `client.getQcStatus([sku], token)` failed with:
  `The input parameter “offset” that is mandatory for processing this request is not supplied`
- Calling `/product/qc/status/get` with the required `offset=0`, `limit=50`, and `seller_skus` JSON array returned `code: "0"` and actual live QC statuses.

### Live Raw `/product/qc/status/get` Results (All 9 Target Products)
Request: `GET /product/qc/status/get?offset=0&limit=50&seller_skus=[...]`  
Request ID: `2102f0f017976964424671922`

| Group | Item ID | Seller SKU | Live `status` | `data_changed` |
|---|---|---|---|---|
| `MANUAL_SAMPLE` | `1552525711` | `1552525711-1794497004914-0` | **`approved`** | `"1"` |
| `API_SPECIFIC_KEY` | `1555608472` | `XINVORA-SWEATER-BEIGE-RUFFLE-M-001` | **`approved`** | `"1"` |
| `API_SPECIFIC_KEY` | `1555333859` | `XINVORA-SWEATER-BLUSHPINK-L-001` | **`approved`** | `"1"` |
| `API_SPECIFIC_KEY` | `1555353558` | `XINVORA-SWEATER-DUSTYROSE-L-001` | **`approved`** | `"1"` |
| `API_SPECIFIC_KEY` | `1555309371` | `XINVORA-SWEATER-NAVY-HEART-001-M` | **`approved`** | `"1"` |
| `API_WITH_ORDERS` | `1555321006` | `X-POSTER-1129221524` | **`approved`** | `"1"` |
| `API_WITH_ORDERS` | `1555564473` | `X-POSTER-1129203856` | **`approved`** | `"1"` |
| `API_WITH_ORDERS` | `1555303855` | `X-POSTER-1129195028` | **`approved`** | `"1"` |
| `API_WITH_ORDERS` | `1555299936` | `X-POSTER-1129220017` | **`approved`** | `"1"` |

**Conclusion:** QC approval is **NOT** blocking these API-created products — all tested API products (both with and without orders) are live **`approved`** in Daraz QC.

---

## 2. Confirmed Resolution: Catalogue Count Reconciliation (`333` vs `227`)

Direct read-only calls to `/products/get` across all Daraz status filters reconciled the exact count:

| Filter | `total_products` | Notes |
|---|---:|---|
| `all` | `346` | Total catalogue in Daraz |
| `live` | `227` | Active & in-stock (what `audit-daraz-catalogue.ts` queried) |
| **`sold-out`** | **`106`** | **Exact missing count (`227 + 106 = 333`!)** |
| `inactive` | `13` | Deactivated products (`333 + 13 = 346`!) |
| `deleted` | `4` | Deleted products (excluded from `all`) |
| `pending` | `0` (`N/A`) | No pending products |
| `rejected` | `0` (`N/A`) | No rejected products |
| `image-missing` | Error `E036` | Invalid status filter on Daraz Nepal |

**Exact reconciliation:**
- **Seller Center Active (`333`)** = `live` (`227`) + `sold-out` (`106`).
- **Total `all` (`346`)** = `live` (`227`) + `sold-out` (`106`) + `inactive` (`13`).
- `audit-daraz-catalogue.ts` previously filtered by `filter: "live"`, which excluded the `106` `sold-out` products.

---

## 3. Classification Methodology Verification

- `creation_method` in `audit-daraz-catalogue.ts` was classified strictly by matching `daraz_item_id` or `seller_sku` against actual `daraz_product_submissions` rows in Postgres (not by SKU naming patterns).
- Zero orders in 90 days is **not** proof of missing Assortment Growth enrollment; Assortment Growth membership is unavailable via public Daraz Open Platform APIs and must be verified directly in Seller Center.

---

## 4. What Is Proven vs. Still Unproven

**Proven (Confirmed via Live API):**
1. The `109` API items showing `qc_status = "pending"` in the earlier CSV were caused by stale local DB state and a bug in `DarazClient.getQcStatus` (missing `offset` parameter and using `seller_sku_list` instead of `seller_skus`).
2. All 9 checked products (1 manual, 4 API with specific KEY attributes, 4 API with orders) are **`status: "approved"`** in Daraz QC and **`Active` / `active`** in `/product/item/get`.
3. The `106` missing products between `227` and `333` are **`sold-out`** products (`227 + 106 = 333`).
4. `/product/content/score/get` is **not supported** on Daraz Nepal (`The specified API Path is invalid`).
5. No public Daraz Open Platform API exists for Assortment Growth / Effective New Products enrollment or eligibility re-evaluation.

**Still Unproven (Requires Seller Center UI Inspection / Controlled Test):**
1. Whether API-created products are completely absent from the Assortment Growth candidate pool or present with an ineligible flag.
2. Whether a manual Seller Center UI Save triggers an internal eligibility event that `/product/create` and `/product/update` do not.
3. Whether specific `style`/`Neckline` values vs. `"Other"` affect Assortment Growth enrollment.
