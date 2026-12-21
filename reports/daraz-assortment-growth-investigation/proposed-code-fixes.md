# Proposed Code Fixes (Not Yet Applied — Awaiting Approval)

## 1. Fix `DarazClient.getQcStatus` (`src/lib/daraz/client.ts`)
Currently sends `seller_sku_list` and omits the mandatory `offset` parameter, causing Daraz Nepal to return:
`The input parameter “offset” that is mandatory for processing this request is not supplied`.

### Proposed Replacement
```ts
  /**
   * Queries Quality Control status of submitted SKUs (/product/qc/status/get)
   */
  public async getQcStatus(
    sellerSkuList: string[],
    accessToken?: string,
    options?: { offset?: number; limit?: number }
  ): Promise<any> {
    const offset = options?.offset ?? 0
    const limit = options?.limit ?? Math.min(Math.max(sellerSkuList.length, 1), 100)
    return this.execute(
      "/product/qc/status/get",
      {
        offset: String(offset),
        limit: String(limit),
        seller_skus: JSON.stringify(sellerSkuList),
      },
      { accessToken, method: "GET" }
    )
  }
```

### Live Response Shape Verified
```json
{
  "data": [
    {
      "data_changed": "1",
      "seller_sku": "XINVORA-SWEATER-BEIGE-RUFFLE-M-001",
      "status": "approved"
    }
  ],
  "code": "0"
}
```

## 2. Refresh Local `qc_status` After `/product/create` (`src/services/daraz.service.ts`)
- Call `this.client.getQcStatus([sku], accessToken)` after successful `/product/create` (and in a periodic sync helper) to replace stale local `pending` defaults in `daraz_product_submissions.qc_status` with actual Daraz values (`approved`, `pending`, `rejected`, etc.).
- Note: this improves observability only; it does **not** trigger Assortment Growth enrollment.

## 3. Reconcile Catalogue Sync (`src/services/daraz-catalogue-importer.service.ts` & `scratch/audit-daraz-catalogue.ts`)
- Query both `filter: "live"` (`227`) and `filter: "sold-out"` (`106`) to match Seller Center's active count (`333`), or query `filter: "all"` (`346`) and classify by SKU status/quantity.

## 4. Accurate `KEY` Attribute Mapping (`src/lib/daraz/payload-builder.ts`)
- For Category `4405` (`Sweaters & Cardigans`), map specific `style` and `Neckline` values from `listing.md` metadata/title against live schema options before falling back to `"Other"`.
