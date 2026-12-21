# Daraz Open Platform API Endpoint Research

## Endpoints Currently Used in XINVORA Codebase
- `/auth/token/create`, `/auth/token/refresh` (`src/lib/daraz/client.ts`)
- `/category/tree/get`, `/category/attributes/get` (`src/lib/daraz/client.ts`)
- `/image/upload` (`src/lib/daraz/client.ts`)
- `/product/create`, `/product/update`, `/product/item/get`, `/product/qc/status/get` *(unused in upload flow)* (`src/lib/daraz/client.ts`)
- `/products/get` (`src/services/daraz-catalogue-importer.service.ts`)
- `/product/price_quantity/update` (`src/services/daraz-stock-sync.service.ts`)
- `/finance/payout/status/get`, `/finance/transaction/detail/get`, `/orders/get`, `/order/items/get` (`src/lib/daraz/client.ts`)

## Live Probes on Daraz Nepal (`https://api.daraz.com.np/rest`)
- `/product/content/score/get`: **Unsupported on Daraz Nepal** (`The specified API Path is invalid`), despite being documented on Lazada Open Platform.

## Assortment Growth / Effective New Products / Early Bird Pricing
- **No publicly documented Daraz Open Platform endpoint** exists for:
  - New-product candidate registration
  - Assortment Growth enrollment
  - Effective New Products enrollment
  - Platform Selected enrollment
  - Early Bird Pricing enrollment
  - Eligibility re-evaluation

## Official References
- Lazada/Daraz Open Platform `/product/create`: https://open.lazada.com/apps/doc/api?path=%2Fproduct%2Fcreate
- Lazada Open Platform `/product/content/score/get` (not enabled on Daraz Nepal): https://open.lazada.com/apps/doc/api?path=%2Fproduct%2Fcontent%2Fscore%2Fget
