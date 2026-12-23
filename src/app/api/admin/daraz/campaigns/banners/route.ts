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
  const name = String(body.name || "XINVORA Banner").trim()
  const imageUrl = String(body.imageUrl || "").trim()
  if (!imageUrl || (!imageUrl.startsWith("https://") && !imageUrl.startsWith("http://"))) {
    return NextResponse.json({ success: false, error: "Valid persistent image URL required" }, { status: 400 })
  }

  const id = `bnr-${crypto.randomUUID().slice(0, 8)}`
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    const [row] = await sql`
      INSERT INTO xin_connect_banners (id, name, image_url, public_version, is_default, width, height)
      VALUES (${id}, ${name}, ${imageUrl}, 1, ${Boolean(body.isDefault)}, ${body.width || null}, ${body.height || null})
      RETURNING *
    `
    return NextResponse.json({
      success: true,
      data: {
        id: String(row.id),
        name: String(row.name),
        imageUrl: String(row.image_url),
        publicVersion: Number(row.public_version || 1),
        isDefault: Boolean(row.is_default),
        width: row.width ? Number(row.width) : null,
        height: row.height ? Number(row.height) : null,
        updatedAt: new Date(row.updated_at).toISOString(),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to save banner." }, { status: 500 })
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
  if (!id) return NextResponse.json({ success: false, error: "Missing banner id" }, { status: 400 })

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    if (body.setDefault) {
      await sql`UPDATE xin_connect_banners SET is_default = false`
      await sql`UPDATE xin_connect_banners SET is_default = true, updated_at = now() WHERE id = ${id}`
      await sql`
        INSERT INTO xin_connect_preferences (id, default_banner_id, updated_at)
        VALUES ('default', ${id}, now())
        ON CONFLICT (id) DO UPDATE SET default_banner_id = ${id}, updated_at = now()
      `
    }

    const replacingImage = typeof body.imageUrl === "string" && body.imageUrl.trim().length > 0
    const [row] = await sql`
      UPDATE xin_connect_banners
      SET
        name = COALESCE(${body.name ?? null}, name),
        image_url = COALESCE(${replacingImage ? body.imageUrl.trim() : null}, image_url),
        public_version = ${replacingImage ? sql`public_version + 1` : sql`public_version`},
        updated_at = now()
      WHERE id = ${id}
      RETURNING *
    `
    if (!row) return NextResponse.json({ success: false, error: "Banner not found" }, { status: 404 })
    return NextResponse.json({
      success: true,
      data: {
        id: String(row.id),
        name: String(row.name),
        imageUrl: String(row.image_url),
        publicVersion: Number(row.public_version || 1),
        isDefault: Boolean(row.is_default),
        width: row.width ? Number(row.width) : null,
        height: row.height ? Number(row.height) : null,
        updatedAt: new Date(row.updated_at).toISOString(),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to update banner." }, { status: 500 })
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
  if (!id) return NextResponse.json({ success: false, error: "Missing banner id" }, { status: 400 })

  const sql = postgres(process.env.DATABASE_URL!, { prepare: false })
  try {
    await sql`DELETE FROM xin_connect_banners WHERE id = ${id}`
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Failed to delete banner." }, { status: 500 })
  } finally {
    await sql.end()
  }
}
