"use client"

import React, { useMemo, useState } from "react"
import { MapPin, Users, Package, X, TrendingUp } from "lucide-react"
import type { DarazCustomerRecord, DarazOrderRecord } from "@/services/daraz-customers.service"

interface NepalGeographyMapProps {
  customers: DarazCustomerRecord[]
  orders: DarazOrderRecord[]
  onSelectCustomer: (c: DarazCustomerRecord) => void
}

type GeoMetric = "netPurchaseValue" | "customerCount" | "successfulOrders" | "repeatCustomers"

// Known Nepal city approximate lat/lng for aggregate city-level marker placement (NOT individual residences)
const CITY_COORDS: Record<string, [number, number]> = {
  kathmandu: [27.7172, 85.324],
  lalitpur: [27.6644, 85.3188],
  patan: [27.6644, 85.3188],
  bhaktapur: [27.671, 85.4298],
  pokhara: [28.2096, 83.9856],
  chitwan: [27.6833, 84.4333],
  bharatpur: [27.6833, 84.4333],
  biratnagar: [26.4525, 87.2718],
  butwal: [27.7006, 83.4484],
  dharan: [26.8065, 87.2846],
  itahari: [26.6646, 87.2718],
  birgunj: [27.0104, 84.877],
  hetauda: [27.4287, 85.0322],
  janakpur: [26.7288, 85.925],
  nepalgunj: [28.05, 81.6167],
  dhangadhi: [28.6852, 80.6216],
  damak: [26.6612, 87.6929],
  birtamode: [26.6439, 87.988],
  banepa: [27.6333, 85.5167],
  dhulikhel: [27.6221, 85.5428],
  ghorahi: [28.0398, 82.4872],
  tulsipur: [28.1306, 82.2974],
  surkhet: [28.6, 81.6167],
  birendranagar: [28.6, 81.6167],
  mahendranagar: [28.9636, 80.1778],
  bhimdatta: [28.9636, 80.1778],
  lumbini: [27.4698, 83.2757],
  siddharthanagar: [27.5, 83.45],
  bhairahawa: [27.5, 83.45],
  kirtipur: [27.6782, 85.2775],
  madhyapur: [27.6806, 85.3836],
  tansen: [27.8667, 83.55],
  palpa: [27.8667, 83.55],
  gorkha: [28.0, 84.6333],
  kavre: [27.62, 85.55],
}

// Project lat/lng onto SVG viewBox (0..800, 0..380) covering Nepal bounds:
// lng 80.0..88.3, lat 26.3..30.5
function project([lat, lng]: [number, number]): [number, number] {
  const x = ((lng - 80.0) / (88.3 - 80.0)) * 740 + 30
  const y = ((30.5 - lat) / (30.5 - 26.3)) * 310 + 35
  return [x, y]
}

// Simplified accurate Nepal border silhouette (lat, lng pairs)
const NEPAL_BORDER_COORDS: Array<[number, number]> = [
  [30.2, 80.9], [30.4, 81.5], [30.1, 82.2], [29.8, 82.9], [29.3, 83.4],
  [29.1, 84.1], [28.7, 84.7], [28.4, 85.3], [28.1, 85.9], [27.9, 86.5],
  [27.8, 87.1], [27.8, 87.8], [27.6, 88.1], [27.2, 88.2], [26.8, 88.1],
  [26.4, 88.0], [26.4, 87.4], [26.5, 86.8], [26.6, 86.2], [26.7, 85.6],
  [26.8, 85.1], [27.0, 84.6], [27.3, 84.0], [27.4, 83.5], [27.6, 82.8],
  [27.9, 82.2], [28.0, 81.6], [28.4, 81.0], [28.7, 80.5], [28.9, 80.1],
  [29.4, 80.1], [29.9, 80.4], [30.2, 80.9],
]

function matchCityCoord(city: string): [number, number] | null {
  const key = city.toLowerCase().trim()
  if (CITY_COORDS[key]) return CITY_COORDS[key]
  for (const [k, coords] of Object.entries(CITY_COORDS)) {
    if (key.includes(k)) return coords
  }
  return null
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export default function NepalGeographyMap({
  customers,
  orders,
  onSelectCustomer,
}: NepalGeographyMapProps) {
  const [metric, setMetric] = useState<GeoMetric>("netPurchaseValue")
  const [hoveredCity, setHoveredCity] = useState<string | null>(null)
  const [selectedCity, setSelectedCity] = useState<string | null>(null)

  const ordersByCust = useMemo(() => {
    const m = new Map<string, DarazOrderRecord[]>()
    for (const o of orders) {
      if (!m.has(o.customerId)) m.set(o.customerId, [])
      m.get(o.customerId)!.push(o)
    }
    return m
  }, [orders])

  const cityGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        location: string
        customers: DarazCustomerRecord[]
        netPurchaseValue: number
        customerCount: number
        successfulOrders: number
        repeatCustomers: number
        coords: [number, number] | null
      }
    >()

    for (const c of customers) {
      const loc = (c.city || "Unknown").trim() || "Unknown"
      if (!map.has(loc)) {
        map.set(loc, {
          location: loc,
          customers: [],
          netPurchaseValue: 0,
          customerCount: 0,
          successfulOrders: 0,
          repeatCustomers: 0,
          coords: matchCityCoord(loc),
        })
      }
      const g = map.get(loc)!
      g.customers.push(c)
      g.customerCount++
      g.successfulOrders += c.successfulOrders
      g.netPurchaseValue += c.netPurchaseValue
      if (c.successfulOrders >= 2) g.repeatCustomers++
    }

    return Array.from(map.values()).sort((a, b) => b[metric] - a[metric])
  }, [customers, metric])

  const mappedCities = useMemo(() => cityGroups.filter((g) => g.coords !== null), [cityGroups])
  const maxVal = useMemo(() => Math.max(1, ...mappedCities.map((g) => g[metric])), [mappedCities, metric])

  const borderPath = useMemo(() => {
    return (
      NEPAL_BORDER_COORDS.map((pt, i) => {
        const [x, y] = project(pt)
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`
      }).join(" ") + " Z"
    )
  }, [])

  const activeCityData = useMemo(
    () => cityGroups.find((g) => g.location === selectedCity) || null,
    [cityGroups, selectedCity]
  )

  const hoveredCityData = useMemo(
    () => cityGroups.find((g) => g.location === hoveredCity) || null,
    [cityGroups, hoveredCity]
  )

  const metricLabel = (m: GeoMetric) => {
    if (m === "netPurchaseValue") return "Net Sales (NPR)"
    if (m === "customerCount") return "Customers"
    if (m === "successfulOrders") return "Delivered Orders"
    return "Repeat Buyers"
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Interactive Nepal Map */}
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                <MapPin className="h-4 w-4 text-emerald-600" />
                Nepal Customer Distribution Map
              </h3>
              <p className="text-[11px] text-stone-500">
                Click any city bubble to view exact customers and what they ordered.
              </p>
            </div>
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as GeoMetric)}
              className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-800"
            >
              <option value="netPurchaseValue">Net Sales (NPR)</option>
              <option value="customerCount">Customers</option>
              <option value="successfulOrders">Delivered Orders</option>
              <option value="repeatCustomers">Repeat Buyers</option>
            </select>
          </div>

          <div className="relative mt-4 overflow-hidden rounded-xl border border-stone-100 bg-gradient-to-br from-slate-50 via-stone-50 to-emerald-50/30 p-2">
            <svg viewBox="0 0 800 380" className="h-[340px] w-full">
              {/* Subtle lat/lng grid */}
              {[100, 200, 300].map((y) => (
                <line key={y} x1="20" y1={y} x2="780" y2={y} stroke="#e7e5e4" strokeDasharray="4 4" />
              ))}
              {[150, 300, 450, 600].map((x) => (
                <line key={x} x1={x} y1="20" x2={x} y2="360" stroke="#e7e5e4" strokeDasharray="4 4" />
              ))}

              {/* Nepal silhouette */}
              <path
                d={borderPath}
                fill="#ffffff"
                stroke="#78716c"
                strokeWidth="2"
                strokeLinejoin="round"
                className="drop-shadow-sm"
              />

              {/* Aggregate city bubbles */}
              {mappedCities.map((g) => {
                const [cx, cy] = project(g.coords!)
                const ratio = g[metric] / maxVal
                const radius = 6 + ratio * 22
                const isSelected = selectedCity === g.location
                const isHovered = hoveredCity === g.location

                return (
                  <g
                    key={g.location}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredCity(g.location)}
                    onMouseLeave={() => setHoveredCity(null)}
                    onClick={() => setSelectedCity(g.location)}
                  >
                    {(isSelected || isHovered) && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius + 6}
                        fill={isSelected ? "rgba(16,185,129,0.22)" : "rgba(24,24,27,0.12)"}
                        className="transition-all duration-200"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={radius}
                      fill={isSelected ? "#059669" : "#18181b"}
                      fillOpacity={isSelected ? 0.9 : 0.75}
                      stroke="#ffffff"
                      strokeWidth={2}
                      className="transition-all duration-200"
                    />
                    {(ratio > 0.2 || isSelected || isHovered) && (
                      <text
                        x={cx}
                        y={cy - radius - 6}
                        textAnchor="middle"
                        className="fill-stone-800 text-[10px] font-semibold"
                        style={{ pointerEvents: "none" }}
                      >
                        {g.location}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>

            {/* Hover Tooltip */}
            {hoveredCityData && (
              <div className="pointer-events-none absolute left-4 top-4 rounded-xl border border-stone-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
                <div className="font-semibold text-stone-900">{hoveredCityData.location}</div>
                <div className="mt-0.5 text-[11px] text-stone-600">
                  {hoveredCityData.customerCount} customers · {hoveredCityData.successfulOrders} delivered
                </div>
                <div className="text-[11px] font-semibold text-emerald-700">
                  NPR {hoveredCityData.netPurchaseValue.toLocaleString()}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* City Rankings Sidebar (also clickable for unmapped cities) */}
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-stone-900">Locations ({cityGroups.length})</h3>
          <p className="text-[11px] text-stone-500">Sorted by {metricLabel(metric)}</p>
          <div className="mt-3 max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
            {cityGroups.map((g) => {
              const active = selectedCity === g.location
              return (
                <button
                  key={g.location}
                  type="button"
                  onClick={() => setSelectedCity(g.location)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                    active
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "border-stone-100 bg-stone-50 hover:border-stone-300 hover:bg-white"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{g.location}</div>
                    <div className="text-[10px] text-stone-500">
                      {g.customerCount} customers · {g.successfulOrders} delivered
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-semibold text-stone-900">
                    {metric === "netPurchaseValue"
                      ? `NPR ${g.netPurchaseValue.toLocaleString()}`
                      : g[metric]}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Drill-down Panel: Exact Customers & Products Ordered in Selected City */}
      {activeCityData && (
        <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm transition-all">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                <MapPin className="h-4 w-4 text-emerald-600" />
                {activeCityData.location} — Customers & Orders
              </h3>
              <p className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {activeCityData.customerCount} customers</span>
                <span className="inline-flex items-center gap-1"><TrendingUp className="h-3.5 w-3.5 text-emerald-600" /> NPR {activeCityData.netPurchaseValue.toLocaleString()}</span>
                <span>{activeCityData.successfulOrders} delivered · {activeCityData.repeatCustomers} repeat</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCity(null)}
              className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {activeCityData.customers.map((c) => {
              const custOrders = ordersByCust.get(c.customerId) || []
              const items = custOrders.flatMap((o) => o.items.map((it) => ({ it, o })))
              return (
                <div
                  key={c.customerId}
                  onClick={() => onSelectCustomer(c)}
                  className="cursor-pointer rounded-xl border border-stone-200 bg-stone-50/60 p-4 transition hover:border-emerald-400 hover:bg-white hover:shadow-sm"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-stone-900 text-xs font-semibold text-white">
                      {getInitials(c.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-stone-900">{c.name}</div>
                      <div className="text-[11px] text-stone-500">
                        {c.loyaltyTier} · NPR {c.netPurchaseValue.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-1.5">
                    {items.slice(0, 3).map(({ it, o }, idx) => (
                      <div key={`${it.orderItemId}-${idx}`} className="flex items-center gap-2 rounded-lg bg-white p-1.5 text-[11px] border border-stone-100">
                        {it.thumbnailUrl ? (
                          <img src={it.thumbnailUrl} alt={it.name} className="h-7 w-7 shrink-0 rounded object-cover" />
                        ) : (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-stone-100">
                            <Package className="h-3.5 w-3.5 text-stone-400" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-stone-800">{it.name}</div>
                          <div className="text-[10px] text-stone-500">
                            NPR {it.paidPrice.toLocaleString()} · {o.status.toUpperCase()}
                          </div>
                        </div>
                      </div>
                    ))}
                    {items.length > 3 && (
                      <div className="text-[10px] font-medium text-emerald-700">
                        +{items.length - 3} more item(s) — click for full profile
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
