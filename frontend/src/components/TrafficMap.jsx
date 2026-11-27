import { useState, useEffect, useMemo } from 'react'
import L from 'leaflet'
import { MapContainer, CircleMarker, Polyline, Marker, Popup, useMap } from 'react-leaflet'
import { ShieldAlert, CheckCircle2, AlertTriangle, Ambulance, SlidersHorizontal, Map as MapIcon, List } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import {
  useTrafficWebSocket,
  reportRoadIncident,
  clearRoadIncident,
  overrideSignal,
  setTrafficScenario,
  reportCitizenHazard,
  verifyAmbulanceVote,
} from '../hooks/useApi'
import { API_BASE, getWsUrl } from '../config'
import { useAuth } from '../auth/AuthProvider'

const BANGALORE_CENTER = [12.9716, 77.5946]
const VEHICLE_COLORS = {
  bike: '#22c55e',
  car: '#3b82f6',
  auto: '#eab308',
  truck: '#a855f7',
  bus: '#ef4444',
  ambulance: '#dc2626',
}

function createSignalIcon(phase, seconds, greenWave, overrideMode) {
  const bg = greenWave
    ? '#00ff88'
    : phase === 'GREEN'
    ? '#22c55e'
    : phase === 'YELLOW'
    ? '#eab308'
    : '#ff3366'
  const ring = greenWave ? 'box-shadow:0 0 0 4px rgba(0,255,136,0.45);' : ''
  const tag = overrideMode && overrideMode !== 'auto' ? 'MAN' : phase[0]
  const label = greenWave ? 'GW' : `${tag}${seconds}`
  return L.divIcon({
    className: 'custom-signal-icon',
    html: `<div style="background:${bg};color:#0a0e17;font-family:monospace;font-weight:700;font-size:10px;padding:2px 6px;border-radius:999px;border:1.5px solid #0a0e17;white-space:nowrap;${ring}">${label}</div>`,
    iconSize: [36, 20],
    iconAnchor: [18, 10],
  })
}

function createIncidentIcon() {
  return L.divIcon({
    className: 'custom-incident-icon',
    html: `<div style="background:#ffaa00;color:#0a0e17;font-weight:800;font-size:11px;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #0a0e17;box-shadow:0 0 12px rgba(255,170,0,0.75);">!</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

function MapAutoResize({ active }) {
  const map = useMap()
  useEffect(() => {
    if (active) {
      const t = setTimeout(() => map.invalidateSize(), 60)
      return () => clearTimeout(t)
    }
  }, [active, map])
  return null
}

export default function TrafficMap({ mode = 'citizen' }) {
  const isOperator = mode === 'operator'
  const { user, profile } = useAuth()

  const [mobileTab, setMobileTab] = useState('map') // 'map' | 'panel'
  const [traffic, setTraffic] = useState(null)
  const [vehicleFilter, setVehicleFilter] = useState('all')
  const [selectedSegId, setSelectedSegId] = useState(3)
  const [incidentKind, setIncidentKind] = useState('accident')
  const [hazardNote, setHazardNote] = useState('')
  const [hazardFeedback, setHazardFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [activeAmb, setActiveAmb] = useState(null)
  const [ambVoted, setAmbVoted] = useState(false)
  const [ambVoteMsg, setAmbVoteMsg] = useState('')
  const wsStatus = useTrafficWebSocket(setTraffic)

  useEffect(() => {
    fetch(`${API_BASE}/traffic`).then((r) => r.json()).then(setTraffic).catch(() => {})
    if (!isOperator) {
      fetch(`${API_BASE}/ambulance/active`).then((r) => r.json()).then(setActiveAmb).catch(() => {})
    }
  }, [isOperator])

  useEffect(() => {
    if (isOperator) return
    const ws = new WebSocket(getWsUrl())
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'ambulance_dispatch') {
          setActiveAmb(data.payload)
          setAmbVoted(false)
          setAmbVoteMsg('')
        }
        if (data.type === 'ambulance_resolved') {
          setActiveAmb(null)
        }
      } catch (_) {}
    }
    return () => ws.close()
  }, [isOperator])

  const vehicles = traffic?.vehicles ?? []
  const segmentStats = traffic?.segment_stats ?? []
  const topCongested = traffic?.top_congested ?? []
  const activeIncidents = traffic?.active_incidents ?? []

  const filteredVehicles = useMemo(() => {
    if (vehicleFilter === 'all') return vehicles
    if (vehicleFilter === 'heavy') return vehicles.filter((v) => v.type === 'truck' || v.type === 'bus')
    return vehicles.filter((v) => v.type === vehicleFilter)
  }, [vehicles, vehicleFilter])

  const sortedSegments = useMemo(
    () => [...segmentStats].sort((a, b) => b.congestion_index - a.congestion_index),
    [segmentStats]
  )

  const colorMap = { green: '#22c55e', yellow: '#eab308', red: '#ff3366' }

  const handleInjectIncident = async () => {
    setBusy(true)
    try {
      const res = await reportRoadIncident(Number(selectedSegId), incidentKind, 'high')
      if (res?.segment_id) {
        const fresh = await fetch(`${API_BASE}/traffic`).then((r) => r.json())
        setTraffic(fresh)
      }
    } catch (_) {
    } finally {
      setBusy(false)
    }
  }

  const handleClearIncident = async (segId) => {
    setBusy(true)
    try {
      await clearRoadIncident(segId)
      const fresh = await fetch(`${API_BASE}/traffic`).then((r) => r.json())
      setTraffic(fresh)
    } catch (_) {
    } finally {
      setBusy(false)
    }
  }

  const handleOverride = async (segId, nextMode) => {
    try {
      const res = await overrideSignal(segId, nextMode)
      if (res?.snapshot) setTraffic(res.snapshot)
    } catch (_) {}
  }

  const handleCitizenHazard = async (e) => {
    e.preventDefault()
    setBusy(true)
    setHazardFeedback('')
    try {
      await reportCitizenHazard(
        Number(selectedSegId),
        incidentKind,
        hazardNote.trim(),
        profile?.displayName || user?.email || 'Citizen'
      )
      setHazardNote('')
      setHazardFeedback('Hazard sent to Control Room for verification.')
    } catch (_) {
      setHazardFeedback('Could not submit hazard report.')
    } finally {
      setBusy(false)
    }
  }

  const handleCitizenAmbVote = async (vote) => {
    if (!activeAmb?.log_id || ambVoted) return
    try {
      await verifyAmbulanceVote(
        activeAmb.log_id,
        activeAmb.origin?.lat ?? 12.97,
        activeAmb.origin?.lng ?? 77.59,
        vote,
        user?.uid || 'citizen_user'
      )
      setAmbVoted(true)
      setAmbVoteMsg('Thank you — your sighting helps verify emergency priority.')
    } catch (ex) {
      setAmbVoteMsg(ex?.message || 'Vote already submitted.')
    }
  }

  return (
    <div className="h-full flex flex-col lg:flex-row">
      {/* Mobile View Switcher */}
      <div className="lg:hidden grid grid-cols-2 gap-1 p-2 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card shrink-0">
        <button
          onClick={() => setMobileTab('map')}
          className={`py-1.5 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            mobileTab === 'map'
              ? 'bg-cyan-50 dark:bg-cyber-elevated text-cyan-700 dark:text-accent border border-cyan-200 dark:border-accent/40'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <MapIcon className="w-3.5 h-3.5" /> Live Map
        </button>
        <button
          onClick={() => setMobileTab('panel')}
          className={`py-1.5 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
            mobileTab === 'panel'
              ? 'bg-cyan-50 dark:bg-cyber-elevated text-cyan-700 dark:text-accent border border-cyan-200 dark:border-accent/40'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <List className="w-3.5 h-3.5" /> {isOperator ? 'Signals & Controls' : 'Corridors & Report'}
        </button>
      </div>

      {/* Sidebar */}
      <aside className={`${mobileTab === 'panel' ? 'flex-1' : 'hidden'} lg:block w-full lg:w-96 shrink-0 lg:border-r border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card overflow-auto p-4 space-y-5`}>
        {/* Top 5 Congested */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100">Top 5 Congested Corridors</h2>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
              wsStatus === 'live'
                ? 'border-success/30 text-emerald-700 dark:text-success bg-success/10'
                : 'border-warn/30 text-amber-700 dark:text-warn bg-warn/10'
            }`}>
              {wsStatus === 'live' ? 'LIVE WS' : 'POLLING'}
            </span>
          </div>
          <ul className="space-y-2">
            {topCongested.map((s, i) => {
              const pct = Math.round(s.congestion_index * 100)
              return (
                <li key={s.segment_id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
                  <div className="flex items-center gap-2 text-xs mb-1.5">
                    <span className="w-5 h-5 rounded bg-slate-200/80 dark:bg-cyber-elevated text-slate-700 dark:text-accent flex items-center justify-center font-mono text-[11px] font-medium">{i + 1}</span>
                    <span className="flex-1 font-medium text-slate-800 dark:text-slate-200 truncate">{s.name}</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">{s.avg_speed_kmh} km/h</span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">{pct}%</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-slate-200 dark:bg-cyber-border overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(6, pct))}%`,
                        backgroundColor: colorMap[s.color] || '#22d3ee',
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        {/* Signal Timing Table (with Operator Manual Overrides) */}
        <div>
          <h2 className="font-display font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100 mb-2">
            {isOperator ? 'Signal Phase & Overrides' : 'Live Signal Phases'}
          </h2>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-cyber-border">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-cyber-bg">
                <tr className="border-b border-slate-200 dark:border-cyber-border text-slate-600 dark:text-content/70 font-mono">
                  <th className="text-left py-2 px-2">Corridor</th>
                  <th className="text-center py-2 px-1">Phase</th>
                  <th className="text-right py-2 px-1">Green</th>
                  {isOperator && <th className="text-right py-2 px-2">Override</th>}
                </tr>
              </thead>
              <tbody>
                {sortedSegments.slice(0, 8).map((s) => (
                  <tr key={s.segment_id} className="border-b border-slate-100 dark:border-cyber-border/50 last:border-0">
                    <td className="py-1.5 px-2 truncate max-w-[115px] font-medium" title={s.name}>{s.name}</td>
                    <td className="py-1.5 px-1 text-center">
                      <span className={`inline-block px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                        s.green_wave
                          ? 'bg-success/20 text-emerald-700 dark:text-success'
                          : s.signal_phase === 'GREEN'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : s.signal_phase === 'YELLOW'
                          ? 'bg-warn/20 text-amber-700 dark:text-warn'
                          : 'bg-danger/20 text-danger'
                      }`}>
                        {s.green_wave ? 'WAVE' : `${s.signal_phase[0]} ${s.signal_seconds_left}s`}
                      </span>
                    </td>
                    <td className="py-1.5 px-1 text-right font-mono text-slate-800 dark:text-accent">{s.recommended_green_seconds}s</td>
                    {isOperator && (
                      <td className="py-1.5 px-2 text-right">
                        <select
                          value={s.signal_override || 'auto'}
                          onChange={(e) => handleOverride(s.segment_id, e.target.value)}
                          className="bg-slate-100 dark:bg-cyber-bg border border-slate-300 dark:border-cyber-border rounded px-1 py-0.5 text-[10px] font-mono cursor-pointer"
                        >
                          <option value="auto">Auto</option>
                          <option value="force_green">Green</option>
                          <option value="force_red">Red</option>
                        </select>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Citizen Mode: Active Ambulance Sighting Vote + Hazard Report */}
        {!isOperator && (
          <div className="space-y-4">
            {activeAmb && (
              <div className="p-3 rounded-lg bg-warn/10 border border-warn/40 space-y-2 text-xs">
                <div className="font-mono font-semibold text-amber-800 dark:text-warn flex items-center gap-1.5">
                  <Ambulance className="w-4 h-4" /> Active Ambulance Nearby
                </div>
                <p className="text-slate-700 dark:text-content/80">
                  {activeAmb.hospital_or_provider_name || 'Emergency EMS'} ({activeAmb.vehicle_number || '108'}). Can you confirm it is an emergency vehicle?
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleCitizenAmbVote('yes')}
                    disabled={ambVoted}
                    className="flex-1 py-1.5 rounded bg-success/20 border border-success/40 text-emerald-800 dark:text-success font-medium disabled:opacity-50"
                  >
                    Yes
                  </button>
                  <button
                    onClick={() => handleCitizenAmbVote('no')}
                    disabled={ambVoted}
                    className="flex-1 py-1.5 rounded bg-danger/20 border border-danger/40 text-danger font-medium disabled:opacity-50"
                  >
                    No
                  </button>
                </div>
                {ambVoteMsg && <div className="text-[11px] font-mono text-accent">{ambVoteMsg}</div>}
              </div>
            )}

            <form onSubmit={handleCitizenHazard} className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border space-y-2.5">
              <div className="font-mono font-semibold text-xs text-slate-900 dark:text-accent flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-warn" /> Report Road Hazard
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
                  <option value="roadwork">Roadblock</option>
                  <option value="waterlogging">Waterlogging</option>
                </select>
              </div>
              <input
                type="text"
                value={hazardNote}
                onChange={(e) => setHazardNote(e.target.value)}
                placeholder="Brief details (optional)"
                className="input-base w-full text-xs py-1.5"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full py-1.5 rounded-lg bg-accent/15 border border-accent/60 text-slate-900 dark:text-accent font-mono font-semibold text-xs hover:bg-accent/25 disabled:opacity-50"
              >
                {busy ? 'Sending…' : 'Send to Control Room'}
              </button>
              {hazardFeedback && <div className="text-[11px] font-mono text-emerald-700 dark:text-success">{hazardFeedback}</div>}
            </form>
          </div>
        )}

        {/* Operator Mode: Road Incident Control & Collapsible Feed Simulator */}
        {isOperator && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border space-y-2.5">
              <div className="flex items-center gap-2 font-mono font-semibold text-xs text-amber-700 dark:text-warn">
                <ShieldAlert className="w-4 h-4" /> Incident &amp; Bottleneck Control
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
                disabled={busy}
                className="w-full py-1.5 px-3 rounded-lg bg-warn/20 border border-warn/50 text-amber-900 dark:text-warn font-mono font-semibold text-xs hover:bg-warn/30 disabled:opacity-50"
              >
                {busy ? 'Updating…' : 'Activate Road Incident'}
              </button>

              {activeIncidents.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {activeIncidents.map((inc) => (
                    <div key={inc.id} className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-warn/10 border border-warn/30">
                      <span className="truncate font-medium">{inc.segment_name} ({inc.kind})</span>
                      <button
                        onClick={() => handleClearIncident(inc.segment_id)}
                        className="px-2 py-0.5 rounded bg-success/20 border border-success/40 text-emerald-800 dark:text-success text-[11px] font-mono shrink-0 flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Clear
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <details className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs">
              <summary className="font-mono font-semibold text-slate-600 dark:text-content/70 cursor-pointer flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" /> Traffic Feed Scenario ({traffic?.scenario || 'normal'})
              </summary>
              <div className="grid grid-cols-3 gap-1.5 mt-2.5">
                {[
                  { id: 'normal', label: 'Normal' },
                  { id: 'peak_hour', label: 'Peak Hr' },
                  { id: 'monsoon', label: 'Monsoon' },
                ].map((sc) => (
                  <button
                    key={sc.id}
                    onClick={() => setTrafficScenario(sc.id).then((r) => r?.snapshot && setTraffic(r.snapshot)).catch(() => {})}
                    className={`py-1.5 rounded font-mono text-[11px] border ${
                      traffic?.scenario === sc.id
                        ? 'bg-accent/20 border-accent text-slate-900 dark:text-accent font-semibold'
                        : 'border-slate-200 dark:border-cyber-border text-slate-600 dark:text-content/70'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </details>
          </div>
        )}
      </aside>

      {/* Map */}
      <div className={`${mobileTab === 'map' ? 'flex-1' : 'hidden'} lg:block lg:flex-1 min-h-[300px] relative`}>
        <div className="absolute top-3 left-14 right-3 lg:left-auto lg:right-3 z-[500] flex items-center gap-1 overflow-x-auto bg-white/95 dark:bg-cyber-card/95 backdrop-blur px-2 py-1.5 rounded-lg border border-slate-200 dark:border-cyber-border shadow-md">
          {[
            { id: 'all', label: 'All' },
            { id: 'bike', label: 'Bike' },
            { id: 'car', label: 'Car' },
            { id: 'auto', label: 'Auto' },
            { id: 'heavy', label: 'Heavy' },
            { id: 'ambulance', label: 'EMS' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setVehicleFilter(f.id)}
              className={`px-2 py-1 rounded text-[11px] font-mono whitespace-nowrap transition ${
                vehicleFilter === f.id
                  ? 'bg-accent/20 border border-accent/60 text-slate-900 dark:text-accent font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-cyber-border/50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
          <MapAutoResize active={mobileTab === 'map'} />
          <MapTileLayer />
          {segmentStats.map((s) => (
            <Polyline
              key={s.segment_id}
              positions={[[s.lat_start, s.lng_start], [s.lat_end, s.lng_end]]}
              pathOptions={{
                color: s.green_wave ? '#00ff88' : colorMap[s.color] || '#64748b',
                weight: s.green_wave ? 8 : 6,
                opacity: 0.85,
              }}
            >
              <Popup>
                <div className="text-xs space-y-1">
                  <div className="font-semibold">{s.name}</div>
                  <div>Load: {(s.congestion_index * 100).toFixed(0)}% ({s.vehicle_count}/{s.capacity})</div>
                  <div>Avg Speed: {s.avg_speed_kmh} km/h</div>
                  <div>Signal: {s.green_wave ? 'GREEN WAVE PREEMPTED' : `${s.signal_phase} (${s.signal_seconds_left}s)`}</div>
                  {s.incident && <div className="text-amber-600 font-semibold">⚠ {s.incident.kind}: {s.incident.description}</div>}
                </div>
              </Popup>
            </Polyline>
          ))}

          {segmentStats.map((s) => (
            <Marker
              key={`sig_${s.segment_id}`}
              position={[s.lat_end, s.lng_end]}
              icon={createSignalIcon(s.signal_phase || 'GREEN', s.signal_seconds_left ?? 20, s.green_wave, s.signal_override)}
            >
              <Popup>
                <div className="text-xs">
                  <strong>{s.name}</strong>
                  <div>Phase: {s.green_wave ? 'GREEN WAVE' : s.signal_phase}</div>
                  <div>Recommended Green: {s.recommended_green_seconds}s</div>
                </div>
              </Popup>
            </Marker>
          ))}

          {segmentStats.filter((s) => s.incident).map((s) => (
            <Marker
              key={`inc_${s.segment_id}`}
              position={[(s.lat_start + s.lat_end) / 2, (s.lng_start + s.lng_end) / 2]}
              icon={createIncidentIcon()}
            >
              <Popup>
                <div className="text-xs">
                  <strong className="text-amber-600">{s.incident.kind}</strong>
                  <div>{s.incident.description}</div>
                </div>
              </Popup>
            </Marker>
          ))}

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

        <div className="absolute bottom-6 sm:bottom-3 left-3 z-[500] bg-white/90 dark:bg-cyber-card/90 backdrop-blur px-2.5 py-1 rounded-lg border border-slate-200 dark:border-cyber-border text-[10px] sm:text-[11px] font-mono flex flex-wrap gap-2.5 shadow-md">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Free / Green Wave</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Moderate</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-danger inline-block" /> Heavy</span>
        </div>
      </div>
    </div>
  )
}
