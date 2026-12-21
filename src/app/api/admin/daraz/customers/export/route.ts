import { NextResponse } from "next/server"
import ExcelJS from "exceljs"
import { SessionService } from "@/services/session.service"
import { DarazCustomersService } from "@/services/daraz-customers.service"
import { DarazClient } from "@/lib/daraz/client"
import { DarazService } from "@/services/daraz.service"

export const dynamic = "force-dynamic"

function parseDarazAmount(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0
  const num = Number(String(val ?? "").replace(/[^0-9.\-]/g, ""))
  return Number.isFinite(num) ? num : 0
}

function safeCell(val: unknown): string | number {
  if (val === null || val === undefined) return ""
  if (typeof val === "number") return val
  const s = String(val)
  // Protect against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`
  return s
}

function addStyledSheet(
  wb: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: Array<Array<string | number>>
) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] })
  ws.addRow(headers)
  const headerRow = ws.getRow(1)
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } }
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1C1917" } }
  for (const r of rows) {
    ws.addRow(r.map(safeCell))
  }
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(rows.length + 1, 1), column: headers.length },
  }
  ws.columns.forEach((col) => {
    col.width = 20
  })
  return ws
}

/**
 * GET /api/admin/daraz/customers/export
 * Generates a 12-sheet formatted Excel workbook (XINVORA_Customer_Analytics_YYYY-MM-DD.xlsx).
 */
export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  try {
    const snap = await DarazCustomersService.buildSnapshot()
    const wb = new ExcelJS.Workbook()
    wb.creator = "XINVORA"
    wb.created = new Date()

    const s = snap.summary
    // 1. Executive Overview
    addStyledSheet(wb, "Executive Overview", ["Metric", "Value"], [
      ["Synced At", snap.syncedAt],
      ["Earliest Order", snap.earliestOrderDate || "Unknown"],
      ["Latest Order", snap.latestOrderDate || "Unknown"],
      ["Total Orders", s.totalOrders],
      ["Total Order Items", s.totalOrderItems],
      ["Unique Customers", s.totalUniqueCustomers],
      ["Unique Phones", s.uniquePhones],
      ["Customers With Successful Purchases", s.customersWithSuccessfulPurchases],
      ["Repeat Customers (Successful 2+)", s.repeatCustomersSuccessful],
      ["Repeat Customers (All Statuses 2+)", s.repeatCustomersAllStatuses],
      ["Repeat Customer Rate (%)", s.repeatCustomerRate],
      ["Successful Orders", s.successfulOrders],
      ["Cancelled Orders", s.cancelledOrders],
      ["Returned / Shipped-Back Orders", s.returnedOrders],
      ["Gross Purchase Value (NPR)", s.grossPurchaseValue],
      ["Net Purchase Value (NPR)", s.netPurchaseValue],
      ["Average Order Value (NPR)", s.avgOrderValue],
      ["Average Customer LTV (NPR)", s.avgCustomerLifetimeValue],
      ["Highest Order Count", s.highestOrderCount],
      ["Highest Customer Spend (NPR)", s.highestCustomerSpend],
    ])

    // 2. Customer Database
    addStyledSheet(
      wb,
      "Customer Database",
      ["Rank", "Customer ID", "Name", "Masked Phone", "City", "District", "Province", "Tier", "RFM Score", "Total Orders", "Successful", "Cancelled", "Returned", "Net Spend (NPR)", "AOV (NPR)", "First Order", "Last Order", "Preferred Category", "Confidence"],
      snap.customers.map((c) => [
        c.overallRank, c.customerId, c.name, c.maskedPhone, c.city, c.district, c.province,
        c.loyaltyTier, c.rfmScore, c.totalOrders, c.successfulOrders, c.cancelledOrders, c.returnedOrders,
        c.netPurchaseValue, c.avgOrderValue, c.firstOrderDate || "", c.lastOrderDate || "",
        c.preferredCategory, c.matchingConfidence,
      ])
    )

    // 3. Customer Rankings
    addStyledSheet(
      wb,
      "Customer Rankings",
      ["Overall Rank", "Customer ID", "Name", "RFM Score", "M Score (40%)", "F Score (35%)", "R Score (25%)", "Tier", "Successful Orders", "Net Spend (NPR)", "AOV (NPR)", "Days Since Last"],
      snap.customers.map((c) => [
        c.overallRank, c.customerId, c.name, c.rfmScore, c.monetaryScore, c.frequencyScore, c.recencyScore,
        c.loyaltyTier, c.successfulOrders, c.netPurchaseValue, c.avgOrderValue, c.daysSinceLastPurchase ?? "",
      ])
    )

    // 4. All Orders
    addStyledSheet(
      wb,
      "All Orders",
      ["Order ID", "Order Number", "Customer ID", "Created At", "Status", "Payment Method", "Items Count", "Gross (NPR)", "Voucher (NPR)", "Net (NPR)", "Shipping (NPR)", "City", "District", "Province"],
      snap.orders.map((o) => [
        o.orderId, o.orderNumber, o.customerId, o.createdAt, o.status, o.paymentMethod,
        o.itemsCount, o.grossAmount, o.voucher, o.netAmount, o.shippingFee, o.city, o.district, o.province,
      ])
    )

    // 5. Order Items
    const itemRows: Array<Array<string | number>> = []
    for (const o of snap.orders) {
      for (const it of o.items) {
        itemRows.push([
          it.orderId, it.orderItemId, o.customerId, it.sku, it.name,
          it.broadCategory, it.status, it.itemPrice, it.paidPrice, it.reason || "",
        ])
      }
    }
    addStyledSheet(
      wb,
      "Order Items",
      ["Order ID", "Order Item ID", "Customer ID", "SKU", "Product Title", "Broad Category", "Status", "Item Price", "Paid Price", "Reason"],
      itemRows
    )

    // 6. Repeat Customers
    addStyledSheet(
      wb,
      "Repeat Customers",
      ["Rank", "Customer ID", "Name", "Masked Phone", "Tier", "Successful Orders", "Net Spend (NPR)", "AOV (NPR)", "Preferred Category"],
      snap.customers
        .filter((c) => c.successfulOrders >= 2)
        .map((c) => [c.overallRank, c.customerId, c.name, c.maskedPhone, c.loyaltyTier, c.successfulOrders, c.netPurchaseValue, c.avgOrderValue, c.preferredCategory])
    )

    // 7. Loyalty Tiers
    addStyledSheet(
      wb,
      "Loyalty Tiers",
      ["Tier", "Customer Count", "Net Purchase Value (NPR)"],
      snap.loyaltyTierDistribution.map((t) => [t.tier, t.customerCount, t.netPurchaseValue])
    )

    // 8. Geographic Analysis
    addStyledSheet(
      wb,
      "Geographic Analysis",
      ["Location (City)", "Customers", "Successful Orders", "Net Spend (NPR)", "Repeat Customers"],
      snap.geographicBreakdown.map((g) => [g.location, g.customerCount, g.successfulOrders, g.netPurchaseValue, g.repeatCustomers])
    )

    // 9. Product Preferences
    addStyledSheet(
      wb,
      "Product Preferences",
      ["Broad Category", "Units Sold", "Net Revenue (NPR)", "Cancelled Items", "Returned Items"],
      snap.categoryBreakdown.map((c) => [c.category, c.unitsSold, c.netRevenue, c.cancelledCount, c.returnedCount])
    )

    // 10. Monthly Sales
    addStyledSheet(
      wb,
      "Monthly Sales",
      ["Month", "Total Orders", "Successful Orders", "Cancelled Orders", "Returned Orders", "Net Purchase Value (NPR)"],
      snap.monthlySales.map((m) => [m.month, m.totalOrders, m.successfulOrders, m.cancelledOrders, m.returnedOrders, m.netPurchaseValue])
    )

    // 11. Cancelled and Returned Orders
    addStyledSheet(
      wb,
      "Cancelled and Returned Orders",
      ["Order ID", "Customer ID", "Created At", "Status", "Gross Amount (NPR)", "City", "Items"],
      snap.orders
        .filter((o) => o.isCancelled || o.isReturned)
        .map((o) => [o.orderId, o.customerId, o.createdAt, o.status, o.grossAmount, o.city, o.items.map((i) => i.name).join(" | ")])
    )

    // 12. Data Quality
    addStyledSheet(wb, "Data Quality", ["Check", "Count / Value"], [
      ["Last Synced", snap.syncedAt],
      ["Sync Duration (ms)", snap.durationMs],
      ["Shared Phone Numbers (multiple names)", snap.dataQuality.sharedPhoneCount],
      ["Missing Phone Orders", snap.dataQuality.missingPhoneCount],
      ["Masked Phone Orders from Source", snap.dataQuality.maskedFromSourceCount],
      ["Order Items Fetch Errors", snap.dataQuality.orderItemsErrors],
    ])

    // 13–15. Finance Statements, Payout Summary, Monthly Finance (from verified /finance/payout/status/get)
    let statements: any[] = []
    try {
      const client = new DarazClient()
      const token = await DarazService.getValidAccessToken()
      const finRes = await client.getPayoutStatus("2026-09-01T00:00:00.000Z", token)
      statements = Array.isArray(finRes?.data) ? finRes.data : []
    } catch {
      statements = []
    }

    addStyledSheet(
      wb,
      "Finance Statements",
      ["Statement Number", "Created At", "Paid", "Item Revenue", "Fees Total", "Refunds", "Shipment Fee", "Shipment Credit", "Other Revenue", "Payout", "Opening Balance", "Closing Balance"],
      statements.map((st) => [
        st.statement_number || "",
        st.created_at || "",
        String(st.paid) === "1" ? "Paid" : "Pending",
        parseDarazAmount(st.item_revenue),
        parseDarazAmount(st.fees_total),
        parseDarazAmount(st.refunds),
        parseDarazAmount(st.shipment_fee),
        parseDarazAmount(st.shipment_fee_credit),
        parseDarazAmount(st.other_revenue_total),
        parseDarazAmount(st.payout),
        parseDarazAmount(st.opening_balance),
        parseDarazAmount(st.closing_balance),
      ])
    )

    let paidTotal = 0
    let pendingTotal = 0
    let feesSum = 0
    let refundsSum = 0
    let revSum = 0
    const monthlyFin = new Map<string, { count: number; rev: number; fees: number; refunds: number; payout: number }>()
    for (const st of statements) {
      const p = parseDarazAmount(st.payout)
      const r = parseDarazAmount(st.item_revenue)
      const f = parseDarazAmount(st.fees_total)
      const rf = parseDarazAmount(st.refunds)
      revSum += r
      feesSum += f
      refundsSum += rf
      if (String(st.paid) === "1") paidTotal += p
      else pendingTotal += p
      const m = String(st.created_at || "").slice(0, 7) || "Unknown"
      if (!monthlyFin.has(m)) monthlyFin.set(m, { count: 0, rev: 0, fees: 0, refunds: 0, payout: 0 })
      const rec = monthlyFin.get(m)!
      rec.count++
      rec.rev += r
      rec.fees += f
      rec.refunds += rf
      rec.payout += p
    }

    addStyledSheet(wb, "Payout Summary", ["Metric", "Value (NPR)"], [
      ["Statement Count", statements.length],
      ["Total Item Revenue", Math.round(revSum * 100) / 100],
      ["Total Fees", Math.round(feesSum * 100) / 100],
      ["Total Refunds", Math.round(refundsSum * 100) / 100],
      ["Total Paid Payouts", Math.round(paidTotal * 100) / 100],
      ["Total Pending Payouts", Math.round(pendingTotal * 100) / 100],
      ["Total Payouts", Math.round((paidTotal + pendingTotal) * 100) / 100],
    ])

    addStyledSheet(
      wb,
      "Monthly Finance",
      ["Month", "Statements", "Item Revenue", "Fees Total", "Refunds", "Net Payout"],
      Array.from(monthlyFin.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, m]) => [
          month,
          m.count,
          Math.round(m.rev * 100) / 100,
          Math.round(m.fees * 100) / 100,
          Math.round(m.refunds * 100) / 100,
          Math.round(m.payout * 100) / 100,
        ])
    )

    // 16. Synchronisation History
    addStyledSheet(
      wb,
      "Synchronisation History",
      ["Synced At", "Duration (ms)", "Orders", "Order Items", "Unique Customers", "Finance Statements"],
      [[snap.syncedAt, snap.durationMs, snap.summary.totalOrders, snap.summary.totalOrderItems, snap.summary.totalUniqueCustomers, statements.length]]
    )

    const buffer = await wb.xlsx.writeBuffer()
    const dateStamp = new Date().toISOString().slice(0, 10)
    return new NextResponse(Buffer.from(buffer as ArrayBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="XINVORA_Customer_Analytics_${dateStamp}.xlsx"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to generate Excel report." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    )
  }
}
