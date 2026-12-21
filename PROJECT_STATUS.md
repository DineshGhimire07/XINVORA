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
  - `AdminSidebar.tsx` updated with `All Orders`, `Customer Intelligence`, and `Finance & Payouts` under Daraz Hub.
  - `vercel.json` cleared (Hobby-safe); hourly sync moved to `.github/workflows/daraz-hourly-sync.yml` (`0 * * * *`).
  - Shared DB-backed concurrency lock (`stage2_sync_lock` in `daraz_sync_checkpoints`) wired to both manual Live Sync and hourly cron endpoint (10-min stale-lock recovery).

## Pending / Blocked
- **Daraz API permission blocks:** `/finance/transaction/detail/get`, `/order/reverse/return/detail/list`, `/promotion/vouchers/get`, `/promotion/freeshipping/get`, `/order/failure_reason/get`.
- **Not yet done:** `git commit`/`push`, Vercel deployment (`CRON_SECRET` env var), live browser screenshot verification (requires Chrome remote debugging).

## Constraints
- No live Daraz order/listing/price/stock mutations.
- No DB resets or destructive migrations.
- No customer outreach or WhatsApp integration.
- No commit, push, or deploy without explicit approval.
