import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import crypto from "crypto"
import { SessionService } from "@/services/session.service"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json()
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    if (body.type === "preferences") {
      await sql`
        INSERT INTO xin_connect_preferences (id, last_campaign_id, auto_advance, updated_at)
        VALUES ('default', ${body.lastCampaignId || null}, ${body.autoAdvance !== false}, now())
        ON CONFLICT (id) DO UPDATE SET
          last_campaign_id = COALESCE(${body.lastCampaignId ?? null}, xin_connect_preferences.last_campaign_id),
          auto_advance = COALESCE(${body.autoAdvance ?? null}, xin_connect_preferences.auto_advance),
          updated_at = now()
      `
      return NextResponse.json({ success: true })
    }

    if (body.type === "consent") {
      const customerId = String(body.customerId || "").trim()
      if (!customerId) return NextResponse.json({ success: false, error: "Missing customerId" }, { status: 400 })
      const optedOut = Boolean(body.optedOut)
      await sql`
        INSERT INTO xin_connect_consent (customer_id, opted_out, reason, updated_at)
        VALUES (${customerId}, ${optedOut}, ${body.reason || null}, now())
        ON CONFLICT (customer_id) DO UPDATE SET
          opted_out = ${optedOut},
          reason = COALESCE(${body.reason ?? null}, xin_connect_consent.reason),
          updated_at = now()
      `
      return NextResponse.json({ success: true })
    }

    // Default: upsert outreach status for (campaignId, customerId)
    const campaignId = String(body.campaignId || "").trim()
    const customerId = String(body.customerId || "").trim()
    const status = String(body.status || "Not Contacted").trim()
    if (!campaignId || !customerId) {
      return NextResponse.json({ success: false, error: "Missing campaignId or customerId" }, { status: 400 })
    }
    const id = `out-${crypto.randomUUID().slice(0, 8)}`
    const isSent = status === "Manually Confirmed Sent" || status === "Replied"
    const [row] = await sql`
      INSERT INTO xin_connect_outreach (
        id, campaign_id, customer_id, status, custom_message, notes, contacted_at, updated_at
      ) VALUES (
        ${id}, ${campaignId}, ${customerId}, ${status},
        ${body.customMessage ?? null},
        ${body.notes ?? null},
        ${isSent ? sql`now()` : null},
        now()
      )
      ON CONFLICT (campaign_id, customer_id) DO UPDATE SET
        status = ${status},
        custom_message = COALESCE(${body.customMessage ?? null}, xin_connect_outreach.custom_message),
        notes = COALESCE(${body.notes ?? null}, xin_connect_outreach.notes),
        contacted_at = CASE WHEN ${isSent} THEN COALESCE(xin_connect_outreach.contacted_at, now()) ELSE xin_connect_outreach.contacted_at END,
        updated_at = now()
      RETURNING *
    `
    return NextResponse.json({
      success: true,
      data: {
        id: String(row.id),
        campaignId: String(row.campaign_id),
        customerId: String(row.customer_id),
        status: String(row.status),
        contactedAt: row.contacted_at ? new Date(row.contacted_at).toISOString() : null,
        updatedAt: new Date(row.updated_at).toISOString(),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to save outreach." }, { status: 500 })
  } finally {
    await sql.end()
  }
}
