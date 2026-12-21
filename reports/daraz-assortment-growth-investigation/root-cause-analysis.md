# Root-Cause Analysis

## Confirmed Technical Facts
1. **No missing mandatory or structural field in `/product/create`:**
   Read-only `/product/item/get` diffs between manual `1552525711` and API `1555359542` (Category `4405`) confirm:
   - `Only in MANUAL top`: `[]`
   - `Only in API top`: `[]`
   - `Only in MANUAL attrs`: `[]`
   - `Only in API attrs`: `[]`
   - Only SKU-level key diff: `package_content` is present on the API SKU and absent on the manual SKU.
2. **All Category `4405` products now have `style` and `Neckline` populated:**
   `0` manual and `0` API products are `MISSING_BOTH`. However, `38 / 49` (77.6%) of API products use `"Other"` vs. `4 / 12` (33.3%) of manual products.
3. **Post-creation QC call is not invoked:**
   `DarazClient.getQcStatus` (`/product/qc/status/get`) exists in `src/lib/daraz/client.ts` but is never called after `/product/create`. (Read-only check — calling it does *not* trigger enrollment, only visibility into QC status.)
4. **No public OpenAPI endpoint exists** for Assortment Growth Center, Effective New Products, or Early Bird Pricing.
5. **Daraz Nepal does not expose `/product/content/score/get`:**
   Direct read-only probe returned `The specified API Path is invalid`.

## Ranked Hypotheses (Evidence-Based)
| Rank | Hypothesis | Confidence | Evidence / Notes |
|---|---|---|---|
| 1 | **Seller Center save/publish emits an internal eligibility event that `/product/create` does not** | High (unproven) | Payload metadata is identical (`source: "asc"` on both), yet manual products enroll immediately and API products appear only after a first order triggers downstream re-evaluation. |
| 2 | **Generic `"Other"` values for `KEY` attributes (`style`, `Neckline`) lower eligibility / Content Score** | Medium | `77.6%` of API `4405` items use `Other` vs. `33.3%` of manual `4405` items. Testable immediately via the controlled experiment. |
| 3 | **First-order events trigger a downstream re-evaluation in Assortment Growth** | High (observed) | Consistent with user reports that API products appear after receiving their first order. |
| 4 | **Product age confounding order-rate stats** | High | Manual products (`111`) were uploaded earlier than API products (`116`), contributing to the `58.6%` vs `3.4%` order gap. |
| 5 | **Missing mandatory field or broken XML structure** | Eliminated | Live `/product/item/get` diff shows identical keys and `Active`/`active` statuses with `sellableQuantity: 1`. |
   