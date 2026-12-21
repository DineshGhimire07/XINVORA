# Controlled Recovery Test Plan (Awaiting Approval)

**Do NOT delete, deactivate, or recreate any existing listings.**

## Target Cohort (8 Comparable Category `4405` API-Created Products)
All candidates must be `status: Active`, `sku.Status: active`, `qc_status: approved`, `quantity >= 1`, and currently **absent** from Assortment Growth → Effective New Products (confirmed via Seller Center before starting).

| Group | Action | Sample Size | Purpose |
|---|---|---:|---|
| **A — Untouched Control** | Do nothing | 2 | Measure natural delay / baseline enrollment |
| **B — Seller Center Save Only** | Open in Seller Center UI, click Save with no edits | 2 | Test if Seller Center UI Save emits an internal enrollment event |
| **C — Seller Center Save + Specific `KEY` Attrs** | Open in Seller Center UI, set accurate `style` & `Neckline` (replacing `Other`), click Save | 2 | Test combined UI Save + specific `KEY` attributes |
| **D — Public API Update + Specific `KEY` Attrs** | Call `/product/update` setting accurate `style` & `Neckline` (replacing `Other`) | 2 | Test whether `/product/update` alone triggers enrollment |

## Observation Checkpoints
Record **Assortment Growth status**, **Platform Selected**, **Boosted / Dropped Out**, **Views**, and **Orders** at:
- `T+0` (baseline, before any change)
- `T+15m`
- `T+1h`
- `T+6h`
- `T+12h`
- `T+24h`
- `T+48h`

## Decision Matrix
- **B & C enroll, D does not:** Seller Center UI save emits an internal lifecycle event that OpenAPI `/product/create` & `/product/update` do not. Escalate to Daraz Partner Support.
- **C & D enroll, B does not:** Specific `KEY` attributes (not `Other`) are the eligibility gate. Update uploader mapping and run bulk `/product/update`.
- **A also enrolls:** Processing/indexing delay only.
- **None enroll:** Internal Daraz eligibility restriction or API-channel exclusion requiring Daraz engineering intervention.
