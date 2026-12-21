import postgres from "postgres"
import { DarazCustomersService } from "@/services/daraz-customers.service"
import { DarazClient } from "@/lib/daraz/client"
import { DarazService } from "@/services/daraz.service"

function parseAmt(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0
  const num = Number(String(val ?? "").replace(/[^0-9.\-]/g, ""))
  return Number.isFinite(num) ? num : 0
}

function safeDate(val: unknown): Date | null {
  if (!val) return null
  const d = new Date(String(val))
  return isNaN(d.getTime()) ? null : d
}

const LOCK_ID = "stage2_sync_lock"
const STALE_LOCK_MS = 10 * 60 * 1000 // 10 minutes

export async function acquireStage2SyncLock(): Promise<boolean> {
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const staleBefore = new Date(Date.now() - STALE_LOCK_MS)
    const rows = await sql`
      INSERT INTO daraz_sync_checkpoints (id, last_status, updated_at)
      VALUES (${LOCK_ID}, 'RUNNING', now())
      ON CONFLICT (id) DO UPDATE SET
        last_status = 'RUNNING',
        last_error = NULL,
        updated_at = now()
      WHERE daraz_sync_checkpoints.last_status != 'RUNNING'
         OR daraz_sync_checkpoints.updated_at < ${staleBefore}
      RETURNING id
    `
    return rows.length > 0
  } finally {
    await sql.end()
  }
}

export async function releaseStage2SyncLock(status: "SUCCESS" | "FAILED", error?: string) {
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    await sql`
      UPDATE daraz_sync_checkpoints
      SET last_status = ${status},
          last_error = ${error || null},
          last_successful_at = CASE WHEN ${status} = 'SUCCESS' THEN now() ELSE last_successful_at END,
          updated_at = now()
      WHERE id = ${LOCK_ID}
    `
  } finally {
    await sql.end()
  }
}

/**
 * Persists a full or incremental Stage 2 snapshot (customers, orders, order items, payouts, checkpoint)
 * into Supabase using safe idempotent upserts.
 */
export async function runStage2SyncToDb() {
  const start = Date.now()
  const snap = await DarazCustomersService.buildSnapshot()
  const client = new DarazClient()
  const token = await DarazService.getValidAccessToken()
  const finRes = await client.getPayoutStatus("2026-09-01T00:00:00.000Z", token)
  const statements: any[] = Array.isArray(finRes?.data) ? finRes.data : []

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const custUuidByKey = new Map<string, string>()
    for (const c of snap.customers) {
      const [row] = await sql`
        INSERT INTO daraz_customers (
          customer_key, full_name, phone_primary, phone_normalized, phone_masked, city, district, province,
          matching_confidence, has_shared_phone_warning,
          first_order_at, last_order_at, last_successful_order_at,
          total_orders, successful_orders, cancelled_orders, returned_orders,
          total_units_purchased, gross_purchase_value, net_purchase_value, avg_order_value,
          preferred_category, loyalty_tier, rfm_score, monetary_score, frequency_score, recency_score, overall_rank
        ) VALUES (
          ${c.customerId}, ${c.name}, ${c.phone || null}, ${c.phone || null}, ${c.maskedPhone}, ${c.city}, ${c.district}, ${c.province},
          ${c.matchingConfidence}, ${c.hasSharedPhoneWarning},
          ${safeDate(c.firstOrderDate)}, ${safeDate(c.lastOrderDate)}, ${safeDate(c.lastSuccessfulOrderDate)},
          ${c.totalOrders}, ${c.successfulOrders}, ${c.cancelledOrders}, ${c.returnedOrders},
          ${c.totalUnitsPurchased}, ${c.grossPurchaseValue}, ${c.netPurchaseValue}, ${c.avgOrderValue},
          ${c.preferredCategory}, ${c.loyaltyTier}, ${c.rfmScore}, ${c.monetaryScore}, ${c.frequencyScore}, ${c.recencyScore}, ${c.overallRank}
        )
        ON CONFLICT (customer_key) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          phone_primary = EXCLUDED.phone_primary,
          phone_normalized = EXCLUDED.phone_normalized,
          phone_masked = EXCLUDED.phone_masked,
          city = EXCLUDED.city,
          district = EXCLUDED.district,
          province = EXCLUDED.province,
          matching_confidence = EXCLUDED.matching_confidence,
          has_shared_phone_warning = EXCLUDED.has_shared_phone_warning,
          first_order_at = EXCLUDED.first_order_at,
          last_order_at = EXCLUDED.last_order_at,
          last_successful_order_at = EXCLUDED.last_successful_order_at,
          total_orders = EXCLUDED.total_orders,
          successful_orders = EXCLUDED.successful_orders,
          cancelled_orders = EXCLUDED.cancelled_orders,
          returned_orders = EXCLUDED.returned_orders,
          total_units_purchased = EXCLUDED.total_units_purchased,
          gross_purchase_value = EXCLUDED.gross_purchase_value,
          net_purchase_value = EXCLUDED.net_purchase_value,
          avg_order_value = EXCLUDED.avg_order_value,
          preferred_category = EXCLUDED.preferred_category,
          loyalty_tier = EXCLUDED.loyalty_tier,
          rfm_score = EXCLUDED.rfm_score,
          monetary_score = EXCLUDED.monetary_score,
          frequency_score = EXCLUDED.frequency_score,
          recency_score = EXCLUDED.recency_score,
          overall_rank = EXCLUDED.overall_rank,
          updated_at = now()
        RETURNING id
      `
      custUuidByKey.set(c.customerId, row.id)
    }

    for (const o of snap.orders) {
      const custUuid = custUuidByKey.get(o.customerId) || null
      const [oRow] = await sql`
        INSERT INTO daraz_orders (
          daraz_order_id, order_number, customer_id, customer_key, status,
          is_successful, is_cancelled, is_returned, payment_method, items_count,
          gross_amount, voucher_amount, shipping_fee, net_amount,
          city, district, province, daraz_created_at, daraz_updated_at
        ) VALUES (
          ${o.orderId}, ${o.orderNumber}, ${custUuid}, ${o.customerId}, ${o.status},
          ${o.isSuccessful}, ${o.isCancelled}, ${o.isReturned}, ${o.paymentMethod}, ${o.itemsCount},
          ${o.grossAmount}, ${o.voucher}, ${o.shippingFee}, ${o.netAmount},
          ${o.city}, ${o.district}, ${o.province}, ${safeDate(o.createdAt)}, ${safeDate(o.updatedAt)}
        )
        ON CONFLICT (daraz_order_id) DO UPDATE SET
          status = EXCLUDED.status,
          is_successful = EXCLUDED.is_successful,
          is_cancelled = EXCLUDED.is_cancelled,
          is_returned = EXCLUDED.is_returned,
          net_amount = EXCLUDED.net_amount,
          daraz_updated_at = EXCLUDED.daraz_updated_at,
          synced_at = now()
        RETURNING id
      `
      for (const it of o.items) {
        if (!it.orderItemId) continue
        await sql`
          INSERT INTO daraz_order_items (
            daraz_order_item_id, order_id, daraz_order_id, product_id, sku, title,
            broad_category, status, item_price, paid_price, reason, thumbnail_url
          ) VALUES (
            ${it.orderItemId}, ${oRow.id}, ${o.orderId}, ${it.productId || null}, ${it.sku}, ${it.name},
            ${it.broadCategory}, ${it.status}, ${it.itemPrice}, ${it.paidPrice}, ${it.reason || null}, ${it.thumbnailUrl || null}
          )
          ON CONFLICT (daraz_order_item_id) DO UPDATE SET
            status = EXCLUDED.status,
            paid_price = EXCLUDED.paid_price,
            reason = EXCLUDED.reason,
            synced_at = now()
        `
      }
    }

    for (const st of statements) {
      if (!st.statement_number) continue
      await sql`
        INSERT INTO daraz_payout_statements (
          statement_number, paid, currency, item_revenue, fees_total, refunds,
          fees_on_refunds_total, shipment_fee, shipment_fee_credit, other_revenue_total,
          payout, opening_balance, closing_balance, daraz_created_at, daraz_updated_at
        ) VALUES (
          ${st.statement_number}, ${String(st.paid) === "1"}, 'NPR',
          ${parseAmt(st.item_revenue)}, ${parseAmt(st.fees_total)}, ${parseAmt(st.refunds)},
          ${parseAmt(st.fees_on_refunds_total)}, ${parseAmt(st.shipment_fee)}, ${parseAmt(st.shipment_fee_credit)},
          ${parseAmt(st.other_revenue_total)}, ${parseAmt(st.payout)}, ${parseAmt(st.opening_balance)},
          ${parseAmt(st.closing_balance)}, ${safeDate(st.created_at)}, ${safeDate(st.updated_at)}
        )
        ON CONFLICT (statement_number) DO UPDATE SET
          paid = EXCLUDED.paid,
          payout = EXCLUDED.payout,
          closing_balance = EXCLUDED.closing_balance,
          daraz_updated_at = EXCLUDED.daraz_updated_at,
          synced_at = now()
      `
    }

    await sql`
      INSERT INTO daraz_sync_checkpoints (id, last_successful_at, last_cursor_value, last_status, records_processed)
      VALUES ('orders_historical', now(), ${snap.latestOrderDate || ""}, 'SUCCESS', ${snap.orders.length})
      ON CONFLICT (id) DO UPDATE SET
        last_successful_at = EXCLUDED.last_successful_at,
        last_cursor_value = EXCLUDED.last_cursor_value,
        last_status = EXCLUDED.last_status,
        records_processed = EXCLUDED.records_processed,
        updated_at = now()
    `

    return {
      syncedAt: new Date().toISOString(),
      durationMs: Date.now() - start,
      customers: snap.customers.length,
      orders: snap.orders.length,
      orderItems: snap.summary.totalOrderItems,
      statements: statements.length,
    }
  } finally {
    await sql.end()
  }
}
