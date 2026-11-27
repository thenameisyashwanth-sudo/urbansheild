import { useState, useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet.heat'
import { MapContainer, useMap, CircleMarker, Popup } from 'react-leaflet'
import { TrendingUp, Activity, Ambulance, ShieldAlert, AlertTriangle } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { fetchAnalyticsOverview } from '../hooks/useApi'
import { API_BASE } from '../config'

const BANGALORE_CENTER = [12.9716, 77.5946]

function HeatmapLayer({ points }) {
  const map = useMap()
  const layerRef = useRef(null)
  useEffect(() => {
    if (!L.heatLayer) return
    if (layerRef.current) {
      map.removeLayer(layerRef.current)
      layerRef.current = null
    }
    if (!points?.length) return
    const heat = L.heatLayer(points, { radius: 30, blur: 20, maxZoom: 17 })
    heat.addTo(map)
    layerRef.current = heat
    return () => {
      if (layerRef.current) map.removeLayer(layerRef.current)
    }
  }, [map, points])
  return null
}

function TrendChart({ series }) {
  if (!series?.length) {
    return <div className="h-36 flex items-center justify-center text-xs text-slate-400">Collecting live snapshots…</div>
  }
  const w = 520
  const h = 140
  const pad = 22
  const maxCong = Math.max(40, ...series.map((d) => d.congestion_pct || 0))
  const points = series.map((d, i) => {
    const x = pad + (i / Math.max(1, series.length - 1)) * (w - pad * 2)
    const y = h - pad - ((d.congestion_pct || 0) / maxCong) * (h - pad * 2)
    return { x, y, ...d }
  })
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(h - pad).toFixed(1)} L ${points[0].x.toFixed(1)} ${(h - pad).toFixed(1)} Z`

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36 overflow-visible">
      <defs>
        <linearGradient id="congGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75, 1].map((g) => {
        const gy = h - pad - g * (h - pad * 2)
        return (
          <g key={g}>
            <line x1={pad} y1={gy} x2={w - pad} y2={gy} stroke="currentColor" strokeOpacity="0.1" strokeDasharray="3 3" />
            <text x={2} y={gy + 3} fontSize="9" fill="currentColor" opacity="0.5">
              {Math.round(g * maxCong)}%
            </text>
          </g>
        )
      })}
      <path d={areaPath} fill="url(#congGrad)" />
      <path d={linePath} fill="none" stroke="#06b6d4" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, idx) => (
        <circle key={idx} cx={p.x} cy={p.y} r="3" fill="#06b6d4">
          <title>{`${p.time}: ${p.congestion_pct}% congestion, ${p.avg_speed_kmh} km/h`}</title>
        </circle>
      ))}
      <text x={pad} y={h - 4} fontSize="9" fill="currentColor" opacity="0.55">{series[0]?.time}</text>
      <text x={w - pad - 28} y={h - 4} fontSize="9" fill="currentColor" opacity="0.55">{series[series.length - 1]?.time}</text>
    </svg>
  )
}

export default function CityPlanner() {
  const [timeFilter, setTimeFilter] = useState(7)
  const [overview, setOverview] = useState(null)
  const [incidents, setIncidents] = useState([])
  const [budgetLakhs, setBudgetLakhs] = useState(20)
  const [allocation, setAllocation] = useState(null)

  useEffect(() => {
    fetchAnalyticsOverview(timeFilter).then(setOverview).catch(() => {})
    fetch(`${API_BASE}/planner/incidents?days=${timeFilter}`)
      .then((r) => r.json())
      .then((pts) => setIncidents(Array.isArray(pts) ? pts : []))
      .catch(() => setIncidents([]))
  }, [timeFilter])

  useEffect(() => {
    fetch(`${API_BASE}/planner/budget?available_lakhs=${budgetLakhs}`)
      .then((r) => r.json())
      .then(setAllocation)
      .catch(() => {})
  }, [budgetLakhs])

  const summary = overview?.summary || {}
  const corridors = overview?.corridors || []
  const topGapIds = new Set(overview?.top_gap_ids || [])
  const timeSeries = overview?.time_series || []
  const vehicleMix = overview?.vehicle_mix || {}
  const totalMix = Object.values(vehicleMix).reduce((a, b) => a + b, 0) || 1

  return (
    <div className="h-full flex flex-col">
      {/* Header & Controls */}
      <div className="p-4 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card flex flex-wrap items-center gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-accent">Traffic Analytics &amp; Resource Planning</h1>
          <p className="text-xs text-slate-500 dark:text-content/60">Live corridor bottlenecks, time-series congestion trends, and infrastructure allocation</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <select
            value={timeFilter}
            onChange={(e) => setTimeFilter(Number(e.target.value))}
            className="input-base"
          >
            <option value={1}>Today (24h)</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-content/80">
            Budget (₹L):
            <input
              type="number"
              min={1}
              max={200}
              value={budgetLakhs}
              onChange={(e) => setBudgetLakhs(Math.max(1, Number(e.target.value)))}
              className="input-base w-20 text-right"
            />
          </label>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-4 pb-0">
        {[
          { label: 'Avg Congestion', val: `${summary.avg_congestion_pct ?? '—'}%`, Icon: TrendingUp, color: 'text-cyan-600 dark:text-accent' },
          { label: 'Network Speed', val: `${summary.avg_speed_kmh ?? '—'} km/h`, Icon: Activity, color: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Road Incidents', val: summary.active_incidents ?? 0, Icon: AlertTriangle, color: 'text-amber-500' },
          { label: 'Ambulance Avg ETA', val: `${summary.avg_ambulance_eta_min ?? 0} min`, Icon: Ambulance, color: 'text-rose-500' },
          { label: `SOS (${timeFilter}d)`, val: summary.sos_events ?? 0, Icon: ShieldAlert, color: 'text-violet-600 dark:text-cyber-purple' },
        ].map((k) => (
          <div key={k.label} className="p-3 rounded-xl bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border flex items-center gap-3">
            <k.Icon className={`w-5 h-5 shrink-0 ${k.color}`} />
            <div>
              <div className="text-[11px] text-slate-500 dark:text-content/60">{k.label}</div>
              <div className="font-mono font-bold text-base text-slate-900 dark:text-white">{k.val}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Analytics + Map Split */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 overflow-auto">
        {/* Left: Charts & Spatial Heatmap */}
        <div className="lg:col-span-7 flex flex-col gap-4 min-h-0">
          <div className="p-4 rounded-xl bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent">Congestion Time-Series Trend</h2>
              <span className="text-[11px] text-slate-500 dark:text-content/60 font-mono">Rolling Live Snapshots</span>
            </div>
            <TrendChart series={timeSeries} />
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border">
            <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent mb-2">Vehicle Fleet Mix</h2>
            <div className="flex h-3 rounded-full overflow-hidden bg-slate-200 dark:bg-cyber-bg mb-2">
              {[
                { key: 'bike', color: '#22c55e' },
                { key: 'car', color: '#3b82f6' },
                { key: 'auto', color: '#eab308' },
                { key: 'truck', color: '#a855f7' },
                { key: 'bus', color: '#ef4444' },
                { key: 'ambulance', color: '#f97316' },
              ].map((item) => (
                <div
                  key={item.key}
                  style={{ width: `${((vehicleMix[item.key] || 0) / totalMix) * 100}%`, backgroundColor: item.color }}
                  title={`${item.key}: ${vehicleMix[item.key] || 0}`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-content/75">
              {Object.entries(vehicleMix).map(([k, v]) => (
                <span key={k} className="font-mono capitalize">{k}: <strong>{v}</strong></span>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-cyber-border">
            <MapContainer center={BANGALORE_CENTER} zoom={11} className="h-full w-full" scrollWheelZoom>
              <MapTileLayer />
              <HeatmapLayer points={incidents} />
              {corridors.map((z) => {
                const isTopGap = topGapIds.has(z.zone_id)
                return (
                  <CircleMarker
                    key={z.segment_id}
                    center={[z.lat, z.lng]}
                    radius={isTopGap ? 13 : 8}
                    pathOptions={{
                      color: isTopGap ? '#dc2626' : '#0891b2',
                      fillColor: isTopGap ? '#ef4444' : '#06b6d4',
                      fillOpacity: isTopGap ? 0.65 : 0.4,
                      weight: 2,
                    }}
                  >
                    <Popup>
                      <div className="text-xs space-y-0.5">
                        <div className="font-semibold">{z.zone_id}</div>
                        <div>Congestion: {z.congestion_pct}% · Speed: {z.avg_speed_kmh} km/h</div>
                        <div>SOS ({timeFilter}d): {z.nearby_sos} · Deviations: {z.nearby_deviations}</div>
                        <div>Gap Score: <strong>{z.gap_score}</strong></div>
                      </div>
                    </Popup>
                  </CircleMarker>
                )
              })}
            </MapContainer>
          </div>
        </div>

        {/* Right: Data-Driven Bottleneck Recommendations + Budget Optimizer */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border">
            <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent mb-3">Top Priority Corridor Actions</h2>
            <ul className="space-y-2.5 text-xs">
              {corridors.slice(0, 5).map((z, i) => (
                <li key={z.segment_id} className="p-2.5 bg-slate-50 dark:bg-cyber-bg rounded-lg border border-slate-200 dark:border-cyber-border space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">#{i + 1} {z.zone_id}</span>
                    <span className="font-mono px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px]">
                      Gap {z.gap_score}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-content/75 leading-relaxed">{z.recommendation}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border">
            <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent mb-2">
              Infrastructure Budget Optimizer (₹ {budgetLakhs}L)
            </h2>
            {allocation?.allocation?.length > 0 && (
              <div className="space-y-2 mb-4">
                {allocation.allocation.map((a, i) => (
                  <div key={i} className="flex justify-between text-xs p-2 rounded bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
                    <span className="font-medium">{a.intervention} × {a.count}</span>
                    <span className="font-mono font-semibold text-cyan-700 dark:text-accent">₹{a.cost}L</span>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {allocation?.interventions?.map((int) => (
                <div key={int.id} className="space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-content/75">
                    <span>{int.name}</span>
                    <span className="font-mono">₹{int.cost_lakhs}L · {int.impact}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-cyber-bg overflow-hidden">
                    <div
                      className="h-full rounded-full bg-cyan-500/70"
                      style={{ width: `${Math.min(100, (int.cost_lakhs / 15) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
