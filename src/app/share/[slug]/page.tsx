import type { Metadata } from "next"
import postgres from "postgres"
import { notFound } from "next/navigation"
import { validateSafeDestinationUrl } from "@/lib/xin-connect/templates"

export const dynamic = "force-dynamic"

const SITE_ORIGIN = "https://www.xinvora.com.np"

interface ShareCampaignRow {
  slug: string
  name: string
  preview_title: string | null
  preview_description: string | null
  destination_url: string
  use_no_banner: boolean
  image_url: string | null
  public_version: number | null
  banner_width: number | null
  banner_height: number | null
}

async function fetchPublicCampaign(slug: string): Promise<ShareCampaignRow | null> {
  if (!process.env.DATABASE_URL) return null
  const sql = postgres(process.env.DATABASE_URL, { prepare: false })
  try {
    const rows = await sql`
      SELECT
        c.slug,
        c.name,
        c.preview_title,
        c.preview_description,
        c.destination_url,
        c.use_no_banner,
        b.image_url,
        b.public_version,
        b.width AS banner_width,
        b.height AS banner_height
      FROM xin_connect_campaigns c
      LEFT JOIN xin_connect_banners b ON b.id = c.banner_id
      WHERE c.slug = ${slug}
      LIMIT 1
    `
    return (rows[0] as unknown as ShareCampaignRow) || null
  } catch {
    return null
  } finally {
    await sql.end()
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const campaign = await fetchPublicCampaign(slug)
  if (!campaign) {
    return {
      title: "XINVORA",
      description: "Explore XINVORA.",
    }
  }

  const title = (campaign.preview_title || campaign.name || "XINVORA").trim()
  const description = (campaign.preview_description || "Explore the latest from XINVORA.").trim()
  const canonicalUrl = `${SITE_ORIGIN}/share/${encodeURIComponent(campaign.slug)}`

  const hasImage = !campaign.use_no_banner && Boolean(campaign.image_url)
  const versionedImageUrl = hasImage
    ? `${campaign.image_url}${campaign.image_url!.includes("?") ? "&" : "?"}v=${campaign.public_version || 1}`
    : null

  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "XINVORA",
      url: canonicalUrl,
      title,
      description,
      ...(versionedImageUrl
        ? {
            images: [
              {
                url: versionedImageUrl,
                width: campaign.banner_width || 1200,
                height: campaign.banner_height || 630,
                alt: title,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: versionedImageUrl ? "summary_large_image" : "summary",
      title,
      description,
      ...(versionedImageUrl ? { images: [versionedImageUrl] } : {}),
    },
  }
}

export default async function ShareCampaignPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const campaign = await fetchPublicCampaign(slug)
  if (!campaign) notFound()

  const title = (campaign.preview_title || campaign.name || "XINVORA").trim()
  const description = (campaign.preview_description || "Explore the latest from XINVORA.").trim()
  const safeDestination = validateSafeDestinationUrl(campaign.destination_url)
  const hasImage = !campaign.use_no_banner && Boolean(campaign.image_url)
  const versionedImageUrl = hasImage
    ? `${campaign.image_url}${campaign.image_url!.includes("?") ? "&" : "?"}v=${campaign.public_version || 1}`
    : null

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#faf8f5] px-4 py-12 text-stone-900">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
        {versionedImageUrl && (
          <div className="aspect-[1200/630] w-full overflow-hidden bg-stone-100">
            <img
              src={versionedImageUrl}
              alt={title}
              className="h-full w-full object-cover"
            />
          </div>
        )}
        <div className="space-y-4 p-8 text-center">
          <div className="text-xs font-semibold tracking-[0.28em] text-stone-500">
            XINVORA
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-stone-600">{description}</p>
          <div className="pt-2">
            <a
              href={safeDestination}
              className="inline-flex items-center justify-center rounded-full bg-stone-900 px-7 py-3 text-sm font-medium text-white transition hover:bg-stone-800"
            >
              Continue to XINVORA
            </a>
          </div>
        </div>
      </div>
    </main>
  )
}
