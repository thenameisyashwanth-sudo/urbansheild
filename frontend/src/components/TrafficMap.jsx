import { useState, useEffect, useMemo } from 'react'
import L from 'leaflet'
import { MapContainer, CircleMarker, Polyline, Marker, Popup } from 'react-leaflet'
import { AlertTriangle, Radio, ShieldAlert, CheckCircle2, Gauge, Car } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { useTrafficWebSocket, reportRoadIncident, clearRoadIncident } from '../hooks/useApi'
import { API_BASE } from '../config'

const BANGALORE_CENTER = [12.9716, 77.5946]
const VEHICLE_COLORS = {
  bike: '#22c55e',
  car: '#3b82f6',
  auto: '#eab308',
  truck: '#a855f7',
  bus: '#ef4444',
  ambulance: '#dc2626',
}

function createSignalIcon(phase, seconds, greenWave) {
  const bg = greenWave
    ? '#10b981'
    : phase === 'GREEN'
    ? '#22c55e'
    : phase === 'YELLOW'
    ? '#eab308'
    : '#ef4444'
  const ring = greenWave ? 'box-shadow:0 0 0 4px rgba(16,185,129,0.45);' : ''
  const label = greenWave ? 'GW' : `${phase[0]}${seconds}`
  return L.divIcon({
    className: 'custom-signal-icon',
    html: `<div style="background:${bg};color:#0a0e17;font-family:monospace;font-weight:700;font-size:10px;padding:2px 6px;border-radius:999px;border:1.5px solid #0a0e17;white-space:nowrap;${ring}">${label}</div>`,
    iconSize: [34, 20],
    iconAnchor: [17, 10],
  })
}

function createIncidentIcon() {
  return L.divIcon({
    className: 'custom-incident-icon',
    html: `<div style="background:#f59e0b;color:#0a0e17;font-weight:800;font-size:11px;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #0a0e17;box-shadow:0 0 12px rgba(245,158,11,0.7);">!</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

export default function TrafficMap({ role = 'operator' }) {
  const [traffic, setTraffic] = useState(null)
  const [vehicleFilter, setVehicleFilter] = useState('all')
  const [selectedSegId, setSelectedSegId] = useState(3)
  const [incidentKind, setIncidentKind] = useState('accident')
  const [busyIncident, setBusyIncident] = useState(false)
  const wsStatus = useTrafficWebSocket(setTraffic)

  useEffect(() => {
    fetch(`${API_BASE}/traffic`).then((r) => r.json()).then(setTraffic).catch(() => {})
  }, [])

  const vehicles = traffic?.vehicles ?? []
  const segmentStats = traffic?.segment_stats ?? []
  const topCongested = traffic?.top_congested ?? []
  const activeIncidents = traffic?.active_incidents ?? []
  const gwIds = traffic?.green_wave_segment_ids ?? []

  const filteredVehicles = useMemo(() => {
    if (vehicleFilter === 'all') return vehicles
    if (vehicleFilter === 'heavy') return vehicles.filter((v) => v.type === 'truck' || v.type === 'bus')
    return vehicles.filter((v) => v.type === vehicleFilter)
  }, [vehicles, vehicleFilter])

  const sortedSegments = useMemo(
    () => [...segmentStats].sort((a, b) => b.congestion_index - a.congestion_index),
    [segmentStats]
  )

  const colorMap = { green: '#22c55e', yellow: '#eab308', red: '#ef4444' }

  const handleInjectIncident = async () => {
    setBusyIncident(true)
    try {
      await reportRoadIncident(Number(selectedSegId), incidentKind, 'high')
      const fresh = await fetch(`${API_BASE}/traffic`).then((r) => r.json())
      setTraffic(fresh)
    } catch (_) {
    } finally {
      setBusyIncident(false)
    }
  }

  const handleClearIncident = async (segId) => {
    setBusyIncident(true)
    try {
      await clearRoadIncident(segId)
      const fresh = await fetch(`${API_BASE}/traffic`).then((r) => r.json())
      setTraffic(fresh)
    } catch (_) {
    } finally {
      setBusyIncident(false)
    }
  }

  const congestedCount = segmentStats.filter((s) => s.congestion_index >= 0.3).length

  return (
    <div className="h-full flex flex-col">
      {/* Top KPI Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-3 border-b border-slate-200 dark:border-cyber-border bg-white/80 dark:bg-cyber-card/80">
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
          <Car className="w-5 h-5 text-cyan-600 dark:text-accent shrink-0" />
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-content/60">Tracked Vehicles</div>
            <div className="font-mono font-bold text-base text-slate-900 dark:text-white">{vehicles.length}</div>
          </div>
        </div>
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
          <Gauge className="w-5 h-5 text-violet-600 dark:text-cyber-purple shrink-0" />
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-content/60">Network Avg Speed</div>
            <div className="font-mono font-bold text-base text-slate-900 dark:text-white">{traffic?.avg_speed_kmh ?? '—'} km/h</div>
          </div>
        </div>
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-content/60">Mod/High Corridors</div>
            <div className="font-mono font-bold text-base text-slate-900 dark:text-white">{congestedCount} / {segmentStats.length || 10}</div>
          </div>
        </div>
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
          <Radio className={`w-5 h-5 shrink-0 ${gwIds.length ? 'text-emerald-500 animate-pulse' : 'text-slate-400'}`} />
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-content/60">Green-Wave Signals</div>
            <div className="font-mono font-bold text-base text-slate-900 dark:text-white">
              {gwIds.length ? `${gwIds.length} Preempted` : 'Adaptive Normal'}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Sidebar: Top 5 Congested + Signal Table + Operator Controls */}
        <aside className="w-full lg:w-96 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card overflow-auto p-4 text-slate-900 dark:text-content space-y-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent">Top 5 Congested Corridors</h2>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                wsStatus === 'live'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}>
                {wsStatus === 'live' ? '● LIVE WS' : '● POLLING'}
              </span>
            </div>
            <ul className="space-y-2.5">
              {topCongested.map((s, i) => {
                const pct = Math.round(s.congestion_index * 100)
                return (
                  <li key={s.segment_id} className="p-2 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="w-5 h-5 rounded bg-cyan-500/15 text-cyan-700 dark:text-accent flex items-center justify-center font-mono font-bold">{i + 1}</span>
                      <span className="flex-1 font-medium truncate">{s.name}</span>
                      <span className="font-mono text-slate-500 dark:text-content/70">{s.avg_speed_kmh} km/h</span>
                      <span className="font-mono font-semibold">{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-cyber-border overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          s.color === 'green' ? 'bg-emerald-500' : s.color === 'yellow' ? 'bg-amber-500' : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(6, pct))}%` }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          {/* Adaptive Signal Timing Table (always populated) */}
          <div>
            <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent mb-2">Adaptive Signal Timing</h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-cyber-border">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 dark:bg-cyber-bg">
                  <tr className="border-b border-slate-200 dark:border-cyber-border text-slate-600 dark:text-content/70">
                    <th className="text-left py-2 px-2">Corridor</th>
                    <th className="text-center py-2 px-1">Phase</th>
                    <th className="text-right py-2 px-1">Load</th>
                    <th className="text-right py-2 px-2">Green</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedSegments.slice(0, 8).map((s) => (
                    <tr key={s.segment_id} className="border-b border-slate-100 dark:border-cyber-border/50 last:border-0">
                      <td className="py-1.5 px-2 truncate max-w-[125px] font-medium" title={s.name}>{s.name}</td>
                      <td className="py-1.5 px-1 text-center">
                        <span className={`inline-block px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                          s.green_wave
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : s.signal_phase === 'GREEN'
                            ? 'bg-green-500/15 text-green-700 dark:text-green-300'
                            : s.signal_phase === 'YELLOW'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}>
                          {s.green_wave ? 'WAVE' : `${s.signal_phase[0]} ${s.signal_seconds_left}s`}
                        </span>
                      </td>
                      <td className="py-1.5 px-1 text-right font-mono">{(s.congestion_index * 100).toFixed(0)}%</td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-cyan-700 dark:text-accent">{s.recommended_green_seconds}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-content/60 mt-1.5">PCU-weighted green duration across bike/car/auto/truck/bus mix.</p>
          </div>

          {/* Operator Incident Simulator */}
          {role === 'operator' && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border space-y-2.5">
              <div className="flex items-center gap-2 font-mono font-semibold text-xs text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-4 h-4" />
                Incident &amp; Bottleneck Control
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={selectedSegId}
                  onChange={(e) => setSelectedSegId(Number(e.target.value))}
                  className="input-base text-xs py-1.5"
                >
                  {segmentStats.map((s) => (
                    <option key={s.segment_id} value={s.segment_id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={incidentKind}
                  onChange={(e) => setIncidentKind(e.target.value)}
                  className="input-base text-xs py-1.5"
                >
                  <option value="accident">Accident</option>
                  <option value="roadwork">Roadwork</option>
                  <option value="waterlogging">Waterlogging</option>
                </select>
              </div>
              <button
                onClick={handleInjectIncident}
                disabled={busyIncident}
                className="w-full py-1.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs transition disabled:opacity-50"
              >
                {busyIncident ? 'Updating…' : 'Inject Road Incident'}
              </button>

              {activeIncidents.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {activeIncidents.map((inc) => (
                    <div key={inc.id} className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-amber-500/10 border border-amber-500/30">
                      <span className="truncate font-medium">{inc.segment_name} ({inc.kind})</span>
                      <button
                        onClick={() => handleClearIncident(inc.segment_id)}
                        className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] hover:bg-emerald-700 shrink-0 flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Clear
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Interactive Map */}
        <div className="flex-1 min-h-[380px] relative">
          {/* Vehicle Type Filter Bar */}
          <div className="absolute top-3 right-3 z-[500] flex flex-wrap gap-1.5 bg-white/90 dark:bg-cyber-card/90 backdrop-blur px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-cyber-border shadow-md">
            {[
              { id: 'all', label: 'All' },
              { id: 'bike', label: 'Bike' },
              { id: 'car', label: 'Car' },
              { id: 'auto', label: 'Auto' },
              { id: 'heavy', label: 'Bus/Truck' },
              { id: 'ambulance', label: 'Ambulance' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setVehicleFilter(f.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition ${
                  vehicleFilter === f.id
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-600 dark:text-content/80 hover:bg-slate-200/70 dark:hover:bg-cyber-border/50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
            <MapTileLayer />
            {segmentStats.map((s) => (
              <Polyline
                key={s.segment_id}
                positions={[[s.lat_start, s.lng_start], [s.lat_end, s.lng_end]]}
                pathOptions={{
                  color: s.green_wave ? '#10b981' : colorMap[s.color] || '#64748b',
                  weight: s.green_wave ? 8 : 6,
                  opacity: 0.85,
                }}
              >
                <Popup>
                  <div className="text-xs space-y-1">
                    <div className="font-semibold">{s.name}</div>
                    <div>Congestion: {(s.congestion_index * 100).toFixed(0)}% ({s.vehicle_count}/{s.capacity})</div>
                    <div>Avg Speed: {s.avg_speed_kmh} km/h</div>
                    <div>Signal: {s.green_wave ? 'GREEN WAVE PREEMPTED' : `${s.signal_phase} (${s.signal_seconds_left}s)`}</div>
                    {s.incident && <div className="text-amber-600 font-semibold">⚠ {s.incident.kind}: {s.incident.description}</div>}
                  </div>
                </Popup>
              </Polyline>
            ))}

            {/* Signal Junction Markers */}
            {segmentStats.map((s) => (
              <Marker
                key={`sig_${s.segment_id}`}
                position={[s.lat_end, s.lng_end]}
                icon={createSignalIcon(s.signal_phase || 'GREEN', s.signal_seconds_left ?? 20, s.green_wave)}
              >
                <Popup>
                  <div className="text-xs">
                    <strong>{s.name} Junction</strong>
                    <div>Phase: {s.green_wave ? 'GREEN WAVE (Ambulance Priority)' : s.signal_phase}</div>
                    <div>Recommended Green: {s.recommended_green_seconds}s</div>
                  </div>
                </Popup>
              </Marker>
            ))}

            {/* Road Incident Markers */}
            {segmentStats.filter((s) => s.incident).map((s) => (
              <Marker
                key={`inc_${s.segment_id}`}
                position={[(s.lat_start + s.lat_end) / 2, (s.lng_start + s.lng_end) / 2]}
                icon={createIncidentIcon()}
              >
                <Popup>
                  <div className="text-xs">
                    <strong className="text-amber-600">Incident: {s.incident.kind}</strong>
                    <div>{s.incident.description}</div>
                  </div>
                </Popup>
              </Marker>
            ))}

            {/* Vehicle Markers */}
            {filteredVehicles.map((v) => (
              <CircleMarker
                key={v.id}
                center={[v.lat, v.lng]}
                radius={v.type === 'ambulance' ? 8 : 5}
                pathOptions={{
                  fillColor: VEHICLE_COLORS[v.type] || '#64748b',
                  color: '#0A0F1E',
                  weight: 1,
                  fillOpacity: 0.9,
                  className: v.type === 'ambulance' ? 'ambulance-dot' : '',
                }}
              >
                <Popup>
                  <span className="font-mono text-xs font-semibold">{v.type}</span> · {v.speed_kmh} km/h — {v.segment_name}
                </Popup>
              </CircleMarker>
            ))}
          </MapContainer>

          {/* Compact Map Legend */}
          <div className="absolute bottom-3 left-3 z-[500] bg-white/90 dark:bg-cyber-card/90 backdrop-blur px-3 py-2 rounded-lg border border-slate-200 dark:border-cyber-border text-[11px] flex flex-wrap gap-3 shadow-md">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Free / Green Wave</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Moderate</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Heavy</span>
          </div>
        </div>
      </div>
    </div>
  )
}
