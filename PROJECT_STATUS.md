# XINVORA — Project Status (Single Source of Truth)

**Last Updated:** 2026-12-21  
**Branch:** `main` (HEAD `40fdd64`, local changes uncommitted)  
**DB:** Supabase PostgreSQL (`aws-1-ap-southeast-1.pooler.supabase.com`, 97 tables)

## Completed & Verified
- **Stage 1 — Inventory & Bulk ZIP Export (`/admin/daraz/inventory`)**
  - Fixed `DarazClient.getQcStatus` (`offset`, `limit`, `seller_skus`) — live verified `code=0`.
  - Created `category-groups.ts`, `markdown-generator.ts`, `daraz-inventory-audit.service.ts`.
  - Disk-based background ZIP export (`POST/GET /api/admin/daraz/inventory/export`) with streaming download.
  - All 72 missing Daraz products synced into `daraz_synced_products`.
- **Stage 2 — Supabase Migration & Historical Import (`drizzle/0009_daraz_stage2_crm.sql`)**
  - Applied transactionally: 7 new tables with RLS enabled and `anon`/`authenticated` revoked.
  - Existing 90 tables untouched.
  - Imported: `228` customers, `298` orders, `371` order items, `14` payout statements, `1` sync checkpoint.
- **Stage 2 — CRM, Orders, Finance & 16-Sheet Excel Export**
  - `/admin/daraz/customers` redesigned (Shopify/Stripe style): high-contrast header, global date presets (`All/Today/7D/30D/90D`), Daily/Weekly/Monthly revenue `AreaChart`, payment method breakdown, clickable loyalty cards, customer cards with masked-by-default phone reveal/copy and clickable product thumbnail strips, Product/Cancellations/Geography tabs (interactive **Nepal Map** with clickable city bubbles showing exact customers & ordered items), and Customer 360 timeline drawer.
  - `/admin/daraz/orders` (read-only, newest→oldest, presets, search, detail drawer).
  - `/api/admin/daraz/customers/finance` (verified: 13 paid = NPR 88,744.89, 1 pending = NPR 6,281.38, total = NPR 95,026.27).
  - `/api/admin/daraz/customers/export` (16-sheet Excel workbook runtime verified via `ExcelJS`).
  - `GET /api/admin/daraz/customers` and `GET /api/admin/daraz/customers/finance` now read directly from Supabase (`source: "supabase"`).
  - `/admin/daraz/customers` auto-loads from Supabase on mount; **Live Sync** button calls `POST /api/admin/daraz/customers/sync` (with `409` concurrency lock) then reloads from DB.
  - `/admin/daraz/finance` replaced with actual historical Supabase `daraz_payout_statements` (no 55.7% estimates).
  - `AdminSidebar.tsx` updated with `All Orders`, `Customer Intelligence`, `Product Growth`, `Campaign Studio`, and `Finance & Payouts` under Daraz Hub.
- **Stage 3B — Campaign Studio (`/admin/daraz/campaigns`)**
  - Zero-cost Supabase-powered campaign builder reusing `GET /api/admin/daraz/customers`: audience presets (`All`, `One-Time`, `Repeat`, `Cancelled`, `Returned`, `Inactive 60d+`, `No Completed`), category/tier/city/search filters, 5 templates with `{{name}}`/`{{product}}`/`{{price}}`/`{{coupon}}`/`{{link}}` live WhatsApp preview, masked-by-default phone reveal/copy, individual `wa.me/977...` click-to-chat links, local draft & contacted tracking, deduplicated CSV export, and numbers-only copy.
- **Stage 3A — Product Growth Studio (`/admin/daraz/growth`)**
  - Supabase-only `GET /api/admin/daraz/growth` with growth segments (`Winning`, `Restock`, `High Cancel/Return`, `Dead Stock`, `Low Visibility`, `Steady`), Manual vs API comparison, visual product cards with campaign selection, detail drawer, and Business Advisor CSV traffic import.
  - Daraz traffic APIs probed read-only: `/product/traffic/get`, `/data/product/overview`, `/analytics/product/get`, `/business/advisor/product/get` (invalid path); `/seller/metrics/get` (permission denied).
  - `vercel.json` cleared (Hobby-safe); hourly sync moved to `.github/workflows/daraz-hourly-sync.yml` (`0 * * * *`).
  - Shared DB-backed concurrency lock (`stage2_sync_lock` in `daraz_sync_checkpoints`) wired to both manual Live Sync and hourly cron endpoint (10-min stale-lock recovery).

## Pending / Blocked
- **Daraz API permission blocks:** `/finance/transaction/detail/get`, `/order/reverse/return/detail/list`, `/promotion/vouchers/get`, `/promotion/freeshipping/get`, `/order/failure_reason/get`.
- **Vercel:** Deployed to `https://www.xinvora.com.np` with `CRON_SECRET` configured.
- **GitHub Actions:** `CRON_SECRET` and `XINVORA_SYNC_URL` configured; manual run `50855622250` succeeded in `14s`. Hourly cron (`0 * * * *`) is now active.
- **Note:** `runStage2SyncToDb()` runs in `~9–14s` using safe idempotent upserts (full order snapshot, not yet `update_after`-filtered).

## Constraints
- No live Daraz order/listing/price/stock mutations.
- No DB resets or destructive migrations.
- No customer outreach or WhatsApp integration.
- No commit, push, or deploy without explicit approval.
