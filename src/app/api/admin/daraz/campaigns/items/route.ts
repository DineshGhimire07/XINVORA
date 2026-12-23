import { NextRequest, NextResponse } from "next/server"
import postgres from "postgres"
import crypto from "crypto"
import { SessionService } from "@/services/session.service"
import { slugifyCampaignName, validateSafeDestinationUrl } from "@/lib/xin-connect/templates"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json()
  const name = String(body.name || "New Campaign").trim()
  const id = `cmp-${crypto.randomUUID().slice(0, 8)}`
  const slug = `${slugifyCampaignName(name)}-${id.slice(-4)}`
  const destinationUrl = validateSafeDestinationUrl(body.destinationUrl)

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [row] = await sql`
      INSERT INTO xin_connect_campaigns (
        id, slug, name, category, is_default_template, is_promotional,
        message_template, default_message_template, destination_url,
        coupon_code, offer_details, preview_title, preview_description,
        banner_id, use_no_banner
      ) VALUES (
        ${id}, ${slug}, ${name}, ${String(body.category || "custom")}, false,
        ${body.isPromotional !== false},
        ${String(body.messageTemplate || "Hi {{first_name}}! ♡")},
        ${null},
        ${destinationUrl},
        ${String(body.couponCode || "")},
        ${String(body.offerDetails || "")},
        ${String(body.previewTitle || "XINVORA")},
        ${String(body.previewDescription || "")},
        ${body.bannerId || null},
        ${Boolean(body.useNoBanner)}
      )
      RETURNING *
    `
    return NextResponse.json({
      success: true,
      data: {
        id: String(row.id),
        slug: String(row.slug),
        name: String(row.name),
        category: String(row.category),
        isDefaultTemplate: Boolean(row.is_default_template),
        isPromotional: Boolean(row.is_promotional),
        messageTemplate: String(row.message_template),
        defaultMessageTemplate: null,
        destinationUrl: String(row.destination_url),
        couponCode: String(row.coupon_code || ""),
        offerDetails: String(row.offer_details || ""),
        previewTitle: String(row.preview_title || "XINVORA"),
        previewDescription: String(row.preview_description || ""),
        bannerId: row.banner_id ? String(row.banner_id) : null,
        useNoBanner: Boolean(row.use_no_banner),
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      },
    })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to create campaign." }, { status: 500 })
  } finally {
    await sql.end()
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json()
  const id = String(body.id || "").trim()
  if (!id) return NextResponse.json({ success: false, error: "Missing campaign id" }, { status: 400 })

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    if (body.restoreDefault) {
      const [row] = await sql`
        UPDATE xin_connect_campaigns
        SET message_template = COALESCE(default_message_template, message_template),
            updated_at = now()
        WHERE id = ${id}
        RETURNING *
      `
      if (!row) return NextResponse.json({ success: false, error: "Campaign not found" }, { status: 404 })
      return NextResponse.json({
        success: true,
        data: { messageTemplate: String(row.message_template), updatedAt: new Date(row.updated_at).toISOString() },
      })
    }

    const destinationUrl =
      body.destinationUrl !== undefined ? validateSafeDestinationUrl(body.destinationUrl) : undefined

    const [row] = await sql`
      UPDATE xin_connect_campaigns
      SET
        name = COALESCE(${body.name ?? null}, name),
        message_template = COALESCE(${body.messageTemplate ?? null}, message_template),
        destination_url = COALESCE(${destinationUrl ?? null}, destination_url),
        coupon_code = COALESCE(${body.couponCode ?? null}, coupon_code),
        offer_details = COALESCE(${body.offerDetails ?? null}, offer_details),
        preview_title = COALESCE(${body.previewTitle ?? null}, preview_title),
        preview_description = COALESCE(${body.previewDescription ?? null}, preview_description),
        is_promotional = COALESCE(${body.isPromotional ?? null}, is_promotional),
        banner_id = ${body.bannerId === undefined ? sql`banner_id` : body.bannerId},
        use_no_banner = COALESCE(${body.useNoBanner ?? null}, use_no_banner),
        updated_at = now()
      WHERE id = ${id}
      RETURNING *
    `
    if (!row) return NextResponse.json({ success: false, error: "Campaign not found" }, { status: 404 })
    return NextResponse.json({
      success: true,
      data: {
        id: String(row.id),
        slug: String(row.slug),
        name: String(row.name),
        category: String(row.category),
        isDefaultTemplate: Boolean(row.is_default_template),
        isPromotional: Boolean(row.is_promotional),
        messageTemplate: String(row.message_template),
        defaultMessageTemplate: row.default_message_template ? String(row.default_message_template) : null,
        destinationUrl: String(row.destination_url),
        couponCode: String(row.coupon_code || ""),
        offerDetails: String(row.offer_details || ""),
        previewTitle: String(row.preview_title || "XINVORA"),
        previewDescription: String(row.preview_description || ""),
        bannerId: row.banner_id ? String(row.banner_id) : null,
        useNoBanner: Boolean(row.use_no_banner),
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      },
    })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to update campaign." }, { status: 500 })
  } finally {
    await sql.end()
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await SessionService.requireAdmin()
  } catch {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const id = req.nextUrl.searchParams.get("id") || ""
  if (!id) return NextResponse.json({ success: false, error: "Missing campaign id" }, { status: 400 })

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    await sql`DELETE FROM xin_connect_campaigns WHERE id = ${id}`
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to delete campaign." }, { status: 500 })
  } finally {
    await sql.end()
  }
}
