import { NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"

export const dynamic = "force-dynamic"

/**
 * GET /api/admin/daraz/customers/finance
 * Reads verified statement-level payouts directly from Supabase `daraz_payout_statements`.
 */
export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const rows = await sql`
      SELECT
        statement_number, paid, currency, item_revenue, fees_total, refunds,
        fees_on_refunds_total, shipment_fee, shipment_fee_credit, other_revenue_total,
        payout, opening_balance, closing_balance, daraz_created_at, daraz_updated_at, synced_at
      FROM daraz_payout_statements
      ORDER BY daraz_created_at DESC NULLS LAST
    `

    let itemRevenue = 0
    let feesTotal = 0
    let refunds = 0
    let feesOnRefunds = 0
    let shipmentFee = 0
    let shipmentFeeCredit = 0
    let otherRevenue = 0
    let paidPayout = 0
    let pendingPayout = 0
    let paidCount = 0
    let pendingCount = 0

    for (const s of rows) {
      itemRevenue += Number(s.item_revenue || 0)
      feesTotal += Number(s.fees_total || 0)
      refunds += Number(s.refunds || 0)
      feesOnRefunds += Number(s.fees_on_refunds_total || 0)
      shipmentFee += Number(s.shipment_fee || 0)
      shipmentFeeCredit += Number(s.shipment_fee_credit || 0)
      otherRevenue += Number(s.other_revenue_total || 0)
      const p = Number(s.payout || 0)
      if (s.paid) {
        paidPayout += p
        paidCount++
      } else {
        pendingPayout += p
        pendingCount++
      }
    }

    const r2 = (n: number) => Math.round(n * 100) / 100
    return NextResponse.json(
      {
        success: true,
        source: "supabase",
        data: {
          fetchedAt: new Date().toISOString(),
          statementCount: rows.length,
          paidCount,
          pendingCount,
          totals: {
            itemRevenue: r2(itemRevenue),
            feesTotal: r2(feesTotal),
            refunds: r2(refunds),
            feesOnRefunds: r2(feesOnRefunds),
            shipmentFee: r2(shipmentFee),
            shipmentFeeCredit: r2(shipmentFeeCredit),
            otherRevenue: r2(otherRevenue),
            paidPayout: r2(paidPayout),
            pendingPayout: r2(pendingPayout),
            totalPayout: r2(paidPayout + pendingPayout),
          },
          statements: rows,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load payout statements from Supabase." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  } finally {
    await sql.end()
  }
}
