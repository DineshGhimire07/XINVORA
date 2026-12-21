import postgres from "postgres"
import { SessionService } from "@/services/session.service"

export const metadata = {
  title: "Daraz Finance & Payouts | XINVORA Admin",
  description: "Actual historical Daraz payout statements from Supabase.",
}

export const dynamic = "force-dynamic"

export default async function DarazFinancePage() {
  await SessionService.requireAdmin()

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  let rows: any[] = []
  try {
    rows = await sql`
      SELECT
        statement_number, paid, currency, item_revenue, fees_total, refunds,
        fees_on_refunds_total, shipment_fee, shipment_fee_credit, other_revenue_total,
        payout, opening_balance, closing_balance, daraz_created_at
      FROM daraz_payout_statements
      ORDER BY daraz_created_at DESC NULLS LAST
    `
  } finally {
    await sql.end()
  }

  let itemRevenue = 0
  let feesTotal = 0
  let refunds = 0
  let shipmentCredit = 0
  let paidPayout = 0
  let pendingPayout = 0
  let paidCount = 0
  let pendingCount = 0

  for (const s of rows) {
    itemRevenue += Number(s.item_revenue || 0)
    feesTotal += Number(s.fees_total || 0)
    refunds += Number(s.refunds || 0)
    shipmentCredit += Number(s.shipment_fee_credit || 0)
    const p = Number(s.payout || 0)
    if (s.paid) {
      paidPayout += p
      paidCount++
    } else {
      pendingPayout += p
      pendingCount++
    }
  }

  const fmt = (n: number) =>
    `NPR ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <h1 className="text-xl font-semibold text-stone-900">Daraz Finance & Payouts</h1>
        <p className="mt-1 text-xs text-stone-500">
          All-time historical statements reported by Daraz (loaded directly from Supabase). Reported paid statements are not independently verified bank receipts.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-medium text-stone-500">Statements</div>
          <div className="mt-1 text-lg font-semibold text-stone-900">{rows.length}</div>
          <div className="text-[11px] text-stone-500">{paidCount} paid · {pendingCount} pending</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
          <div className="text-[11px] font-medium text-emerald-700">Paid Payouts</div>
          <div className="mt-1 text-lg font-semibold text-emerald-900">{fmt(paidPayout)}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
          <div className="text-[11px] font-medium text-amber-700">Pending Payouts</div>
          <div className="mt-1 text-lg font-semibold text-amber-900">{fmt(pendingPayout)}</div>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-medium text-stone-500">Item Revenue</div>
          <div className="mt-1 text-lg font-semibold text-stone-900">{fmt(itemRevenue)}</div>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-medium text-stone-500">Total Fees</div>
          <div className="mt-1 text-lg font-semibold text-red-700">{fmt(feesTotal)}</div>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="text-[11px] font-medium text-stone-500">Refunds / Credits</div>
          <div className="mt-1 text-sm font-semibold text-stone-900">{fmt(refunds)}</div>
          <div className="text-[11px] text-emerald-700">+{fmt(shipmentCredit)} credit</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="bg-stone-50 text-[11px] font-medium text-stone-600">
            <tr>
              <th className="px-4 py-3">Statement #</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Item Revenue</th>
              <th className="px-4 py-3">Fees</th>
              <th className="px-4 py-3">Refunds</th>
              <th className="px-4 py-3">Ship Credit</th>
              <th className="px-4 py-3">Payout</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((s) => (
              <tr key={s.statement_number} className="hover:bg-stone-50">
                <td className="px-4 py-3 font-medium text-stone-900">{s.statement_number}</td>
                <td className="px-4 py-3 text-stone-600">
                  {s.daraz_created_at ? new Date(s.daraz_created_at).toISOString().slice(0, 10) : "—"}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      s.paid ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {s.paid ? "Paid" : "Pending"}
                  </span>
                </td>
                <td className="px-4 py-3">{fmt(Number(s.item_revenue || 0))}</td>
                <td className="px-4 py-3 text-red-700">{fmt(Number(s.fees_total || 0))}</td>
                <td className="px-4 py-3">{fmt(Number(s.refunds || 0))}</td>
                <td className="px-4 py-3 text-emerald-700">{fmt(Number(s.shipment_fee_credit || 0))}</td>
                <td className="px-4 py-3 font-semibold text-stone-900">{fmt(Number(s.payout || 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
