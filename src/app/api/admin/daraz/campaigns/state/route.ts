import { NextResponse } from "next/server"
import postgres from "postgres"
import { SessionService } from "@/services/session.service"
import { DEFAULT_XIN_CONNECT_TEMPLATES } from "@/lib/xin-connect/templates"

export const dynamic = "force-dynamic"

async function ensureSeeded(sql: ReturnType<typeof postgres>) {
  // Seed default templates ONCE — ON CONFLICT (id) DO NOTHING never overwrites user edits
  for (const t of DEFAULT_XIN_CONNECT_TEMPLATES) {
    await sql`
      INSERT INTO xin_connect_campaigns (
        id, slug, name, category, is_default_template, is_promotional,
        message_template, default_message_template, destination_url,
        coupon_code, offer_details, preview_title, preview_description
      ) VALUES (
        ${t.id}, ${t.slug}, ${t.name}, ${t.category}, true, ${t.isPromotional},
        ${t.messageTemplate}, ${t.messageTemplate}, ${t.destinationUrl},
        ${t.couponCode}, ${t.offerDetails}, ${t.previewTitle}, ${t.previewDescription}
      )
      ON CONFLICT (id) DO NOTHING
    `
  }
  await sql`
    INSERT INTO xin_connect_preferences (id, last_campaign_id, auto_advance)
    VALUES ('default', ${DEFAULT_XIN_CONNECT_TEMPLATES[0].id}, true)
    ON CONFLICT (id) DO NOTHING
  `
}

export async function GET() {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    await ensureSeeded(sql)

    const [campaigns, banners, prefs, outreach, consent] = await Promise.all([
      sql`SELECT * FROM xin_connect_campaigns ORDER BY is_default_template DESC, created_at ASC`,
      sql`SELECT * FROM xin_connect_banners ORDER BY is_default DESC, created_at DESC`,
      sql`SELECT * FROM xin_connect_preferences WHERE id = 'default' LIMIT 1`,
      sql`SELECT * FROM xin_connect_outreach ORDER BY updated_at DESC`,
      sql`SELECT * FROM xin_connect_consent`,
    ])

    return NextResponse.json({
      success: true,
      data: {
        campaigns: campaigns.map((c: any) => ({
          id: String(c.id),
          slug: String(c.slug),
          name: String(c.name),
          category: String(c.category || "custom"),
          isDefaultTemplate: Boolean(c.is_default_template),
          isPromotional: Boolean(c.is_promotional),
          messageTemplate: String(c.message_template || ""),
          defaultMessageTemplate: c.default_message_template ? String(c.default_message_template) : null,
          destinationUrl: String(c.destination_url || "https://www.xinvora.com.np"),
          couponCode: String(c.coupon_code || ""),
          offerDetails: String(c.offer_details || ""),
          previewTitle: String(c.preview_title || "XINVORA"),
          previewDescription: String(c.preview_description || ""),
          bannerId: c.banner_id ? String(c.banner_id) : null,
          useNoBanner: Boolean(c.use_no_banner),
          updatedAt: c.updated_at ? new Date(c.updated_at).toISOString() : null,
        })),
        banners: banners.map((b: any) => ({
          id: String(b.id),
          name: String(b.name),
          imageUrl: String(b.image_url),
          publicVersion: Number(b.public_version || 1),
          isDefault: Boolean(b.is_default),
          width: b.width ? Number(b.width) : null,
          height: b.height ? Number(b.height) : null,
          updatedAt: b.updated_at ? new Date(b.updated_at).toISOString() : null,
        })),
        preferences: prefs[0]
          ? {
              lastCampaignId: prefs[0].last_campaign_id ? String(prefs[0].last_campaign_id) : null,
              defaultBannerId: prefs[0].default_banner_id ? String(prefs[0].default_banner_id) : null,
              autoAdvance: Boolean(prefs[0].auto_advance),
            }
          : { lastCampaignId: null, defaultBannerId: null, autoAdvance: true },
        outreach: outreach.map((o: any) => ({
          id: String(o.id),
          campaignId: String(o.campaign_id),
          customerId: String(o.customer_id),
          status: String(o.status || "Not Contacted"),
          customMessage: o.custom_message ? String(o.custom_message) : null,
          notes: o.notes ? String(o.notes) : null,
          contactedAt: o.contacted_at ? new Date(o.contacted_at).toISOString() : null,
          updatedAt: o.updated_at ? new Date(o.updated_at).toISOString() : null,
        })),
        consent: consent.map((c: any) => ({
          customerId: String(c.customer_id),
          optedOut: Boolean(c.opted_out),
          reason: c.reason ? String(c.reason) : null,
        })),
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load XIN CONNECT state." },
      { status: 500 }
    )
  } finally {
    await sql.end()
  }
}
