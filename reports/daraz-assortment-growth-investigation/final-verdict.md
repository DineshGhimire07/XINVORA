# Final Verdict & Next Steps

1. **Why do manual products automatically appear in Assortment Growth?**  
   Confirmed identical metadata (`source: "asc"`, `Active`, `marketImages`, `size_chart_type: "image"`) points to an **internal Seller Center save/publish event** that runs outside the public `/product/item/get` schema (unproven until the controlled experiment completes).
2. **Is there a documented public API for Assortment Growth / new-product registration?**  
   **No.** Neither Assortment Growth nor Effective New Products has a public Daraz Open Platform endpoint.
3. **Is there a missing mandatory parameter or broken XML in our uploader?**  
   **No.** Live `/product/item/get` diffs confirm structural parity between manual (`1552525711`) and API (`1555359542`).
4. **Are `KEY` attributes (`style`, `Neckline`) or `"Other"` values responsible?**  
   **Possible contributing factor:** `38/49` (77.6%) of API `4405` listings use `"Other"` vs. `4/12` (33.3%) of manual `4405` listings, though `11/49` API listings *do* have specific values.
5. **Can the 112 affected API products be recovered without deleting/recreating?**  
   **Yes, pending a 48-hour test:**
   - **Group A (Control):** Leave 2 untouched.
   - **Group B (Seller Center UI Save + Specific KEY attrs):** Update `style` & `Neckline` to specific values in Seller Center UI and click Save on 2 items.
   - **Group C (API Update + Specific KEY attrs):** Update `style` & `Neckline` via `/product/update` on 2 items.
   - **Group D (Seller Center UI Save, no changes):** Open and Save 2 items in Seller Center UI.
   - Check Assortment Growth → Effective New Products after 1h, 6h, 12h, 24h, and 48h.
   - If **Group B/D** enroll and **Group C** does not, escalate to Daraz Partner Support with the evidence in this folder and request bulk re-evaluation of the `112` affected Item IDs in `affected-products.csv`.
