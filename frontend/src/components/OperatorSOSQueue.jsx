import { useState, useEffect } from 'react'
import { MapContainer, CircleMarker, Popup, useMap } from 'react-leaflet'
import { Siren, AlertTriangle, CheckCircle2, Navigation, ShieldCheck, X } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { getWsUrl } from '../config'
import {
  fetchOperatorCommandFeed,
  updateSosStatus,
  approveCitizenHazard,
} from '../hooks/useApi'

const BANGALORE_CENTER = [12.9716, 77.5946]

function FocusPoint({ center }) {
  const map = useMap()
  useEffect(() => {
    if (center) map.setView(center, 14, { animate: true })
  }, [center, map])
  return null
}

export default function OperatorSOSQueue() {
  const [feed, setFeed] = useState({ sos_events: [], deviations: [], pending_hazards: [] })
  const [focusCoord, setFocusCoord] = useState(null)

  const loadFeed = () => {
    fetchOperatorCommandFeed().then(setFeed).catch(() => {})
  }

  useEffect(() => {
    loadFeed()
  }, [])

  useEffect(() => {
    const ws = new WebSocket(getWsUrl())
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (['sos_trigger', 'sos_update', 'deviation_alert', 'hazard_reported', 'hazard_updated'].includes(data.type)) {
          loadFeed()
        }
      } catch (_) {}
    }
    return () => ws.close()
  }, [])

  const handleSosAction = async (sosId, status) => {
    try {
      await updateSosStatus(sosId, status)
      setFeed((prev) => ({
        ...prev,
        sos_events: prev.sos_events.map((s) => (s.id === sosId ? { ...s, status } : s)),
      }))
    } catch (_) {}
  }

  const handleHazardAction = async (id, approve) => {
    try {
      await approveCitizenHazard(id, approve)
      setFeed((prev) => ({
        ...prev,
        pending_hazards: prev.pending_hazards.filter((h) => h.id !== id),
      }))
    } catch (_) {}
  }

  const statusColor = (status) => (status === 'active' ? '#ff3366' : status === 'responding' ? '#ffaa00' : '#00ff88')

  return (
    <div className="h-full flex flex-col lg:flex-row">
      {/* Left Queue Panel */}
      <aside className="w-full lg:w-[430px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card overflow-auto p-4 space-y-5">
        {/* Citizen SOS Queue */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-display font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Siren className="w-4 h-4 text-danger" /> Incoming Citizen SOS
            </h2>
            <span className="font-mono text-[11px] text-slate-500 dark:text-content/60">
              {feed.sos_events.filter((s) => s.status !== 'resolved').length} open
            </span>
          </div>

          {feed.sos_events.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-content/60">No SOS alerts recorded.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-auto pr-1">
              {feed.sos_events.map((s) => (
                <div
                  key={s.id}
                  onClick={() => setFocusCoord([s.lat, s.lng])}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border hover:border-accent/60 cursor-pointer transition space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm">{s.user_name} · <span className="font-mono text-xs">{s.blood_type}</span></span>
                    <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                      s.status === 'active'
                        ? 'bg-danger/20 text-danger'
                        : s.status === 'responding'
                        ? 'bg-warn/20 text-warn'
                        : 'bg-success/20 text-success'
                    }`}>
                      {s.status}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-content/60">
                    {s.lat?.toFixed(4)}, {s.lng?.toFixed(4)} · {s.created_at?.slice(11, 19)}
                  </div>
                  {s.status !== 'resolved' && (
                    <div className="flex gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                      {s.status === 'active' && (
                        <button
                          onClick={() => handleSosAction(s.id, 'responding')}
                          className="flex-1 py-1.5 px-2 rounded bg-warn/20 border border-warn/40 text-amber-800 dark:text-warn text-xs font-mono font-medium hover:bg-warn/30"
                        >
                          Dispatch Unit
                        </button>
                      )}
                      <button
                        onClick={() => handleSosAction(s.id, 'resolved')}
                        className="flex-1 py-1.5 px-2 rounded bg-success/20 border border-success/40 text-emerald-800 dark:text-success text-xs font-mono font-medium hover:bg-success/30 flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Citizen Hazard Reports */}
        <div>
          <h2 className="font-mono font-semibold text-sm text-slate-900 dark:text-accent flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-warn" /> Citizen Hazard Reports
          </h2>
          {feed.pending_hazards.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-content/60">No pending citizen reports.</p>
          ) : (
            <div className="space-y-2">
              {feed.pending_hazards.map((h) => (
                <div key={h.id} className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-warn/40 space-y-2 text-xs">
                  <div className="flex justify-between font-medium">
                    <span>{h.segment_name}</span>
                    <span className="font-mono uppercase text-warn">{h.kind}</span>
                  </div>
                  <div className="text-slate-600 dark:text-content/70">
                    {h.description} (by {h.reported_by || 'Citizen'})
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleHazardAction(h.id, true)}
                      className="flex-1 py-1.5 px-2 rounded bg-accent/20 border border-accent/50 text-slate-900 dark:text-accent font-mono flex items-center justify-center gap-1 hover:bg-accent/30"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Activate on Map
                    </button>
                    <button
                      onClick={() => handleHazardAction(h.id, false)}
                      className="py-1.5 px-2.5 rounded bg-slate-200 dark:bg-cyber-border/50 text-slate-700 dark:text-content/70 hover:bg-danger/20 hover:text-danger"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Route Deviation Alerts */}
        <div>
          <h2 className="font-mono font-semibold text-sm text-slate-900 dark:text-accent flex items-center gap-2 mb-2">
            <Navigation className="w-4 h-4 text-cyber-purple" /> Safe Travel Deviations
          </h2>
          {feed.deviations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-content/60">No route deviations detected.</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-auto pr-1">
              {feed.deviations.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setFocusCoord([d.lat, d.lng])}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border hover:border-cyber-purple/60 cursor-pointer text-xs"
                >
                  <div className="font-medium">{d.user_name} — off route</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-content/60 truncate">
                    {d.lat?.toFixed(4)}, {d.lng?.toFixed(4)} · {d.expected_route}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Map */}
      <div className="flex-1 min-h-[360px]">
        <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
          <MapTileLayer />
          <FocusPoint center={focusCoord} />
          {feed.sos_events.map((s) => (
            <CircleMarker
              key={`sos_${s.id}`}
              center={[s.lat, s.lng]}
              radius={s.status === 'resolved' ? 7 : 11}
              pathOptions={{
                fillColor: statusColor(s.status),
                color: '#0A0F1E',
                weight: 2,
                fillOpacity: 0.9,
              }}
            >
              <Popup>
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold">SOS: {s.user_name} ({s.blood_type})</div>
                  <div>Status: <strong>{s.status}</strong></div>
                  <div>{s.lat?.toFixed(4)}, {s.lng?.toFixed(4)}</div>
                </div>
              </Popup>
            </CircleMarker>
          ))}
          {feed.deviations.map((d) => (
            <CircleMarker
              key={`dev_${d.id}`}
              center={[d.lat, d.lng]}
              radius={7}
              pathOptions={{ fillColor: '#8b5cf6', color: '#0A0F1E', weight: 1.5, fillOpacity: 0.85 }}
            >
              <Popup>
                <div className="text-xs">
                  <strong>Deviation:</strong> {d.user_name}
                  <div>Expected: {d.expected_route}</div>
                </div>
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>
    </div>
  )
}
