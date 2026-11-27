import { useState, useEffect, useRef } from 'react'
import { MapContainer, useMap, CircleMarker, Marker, Popup } from 'react-leaflet'
import L from 'leaflet'
import { Ambulance, Radio, CheckCircle2, Eye, XCircle } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { API_BASE, getWsUrl } from '../config'
import {
  dispatchAmbulance,
  getAmbulanceVerificationStatus,
  resolveAmbulance,
  cctvVerifyAmbulance,
} from '../hooks/useApi'

const BANGALORE_CENTER = [12.9716, 77.5946]

function createAmbulanceIcon() {
  return L.divIcon({
    className: 'custom-ambulance-marker',
    html: `<div style="background:#ff3366;color:#fff;font-size:12px;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 0 14px rgba(255,51,102,0.9);">🚑</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  })
}

function AmbulanceRoute({ route, etaSeconds, setEtaSeconds, activeStatus }) {
  const map = useMap()
  const routeRef = useRef(null)

  useEffect(() => {
    if (!route?.coordinates?.length) return
    if (routeRef.current) map.removeLayer(routeRef.current)
    const latlngs = route.coordinates.map((c) => [c[0], c[1]])
    const poly = L.polyline(latlngs, { color: '#ffaa00', weight: 6, opacity: 0.9 })
    poly.addTo(map)
    map.fitBounds(poly.getBounds(), { padding: [40, 40] })
    routeRef.current = poly
    return () => {
      if (routeRef.current) map.removeLayer(routeRef.current)
    }
  }, [route, map])

  useEffect(() => {
    if (etaSeconds <= 0 || activeStatus === 'resolved') return
    const t = setInterval(() => setEtaSeconds((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [etaSeconds, activeStatus, setEtaSeconds])

  return null
}

export default function EmergencyCorridor() {
  const [ambulance, setAmbulance] = useState(null)
  const [ambPosIdx, setAmbPosIdx] = useState(0)
  const [etaSeconds, setEtaSeconds] = useState(0)
  const [emergencyLog, setEmergencyLog] = useState([])
  const [alerts, setAlerts] = useState([])
  const [showRegisterModal, setShowRegisterModal] = useState(false)
  const [hospitalName, setHospitalName] = useState('')
  const [vehicleNumber, setVehicleNumber] = useState('')
  const [verificationStatus, setVerificationStatus] = useState(null)

  const loadLog = () => fetch(`${API_BASE}/emergency-log`).then((r) => r.json()).then(setEmergencyLog).catch(() => {})
  const loadAlerts = () => fetch(`${API_BASE}/alerts`).then((r) => r.json()).then(setAlerts).catch(() => {})

  useEffect(() => {
    loadLog()
    loadAlerts()
    fetch(`${API_BASE}/ambulance/active`)
      .then((r) => r.json())
      .then((d) => {
        if (d) {
          setAmbulance(d)
          setEtaSeconds(Math.round((d.eta_minutes || 10) * 60))
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (ambulance?.log_id) {
      getAmbulanceVerificationStatus(ambulance.log_id).then(setVerificationStatus).catch(() => {})
    }
  }, [ambulance?.log_id])

  useEffect(() => {
    const coords = ambulance?.route?.coordinates
    if (!coords?.length || ambulance?.status === 'resolved') return
    setAmbPosIdx(0)
    const t = setInterval(() => {
      setAmbPosIdx((i) => (i + 1 < coords.length ? i + 1 : 0))
    }, 600)
    return () => clearInterval(t)
  }, [ambulance?.log_id, ambulance?.status, ambulance?.route?.coordinates])

  const ambulanceLogIdRef = useRef(ambulance?.log_id)
  ambulanceLogIdRef.current = ambulance?.log_id

  useEffect(() => {
    const ws = new WebSocket(getWsUrl())
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'ambulance_dispatch') {
          setAmbulance(data.payload)
          setVerificationStatus({
            verification_status: data.payload.verification_status || 'pending',
            yes_votes: 0,
            no_votes: 0,
            total_votes: 0,
            no_percent: 0,
          })
          setEtaSeconds(Math.round((data.payload.eta_minutes || 10) * 60))
          loadLog()
          loadAlerts()
        }
        if (data.type === 'ambulance_verification_update' && ambulanceLogIdRef.current === data.payload?.log_id) {
          setVerificationStatus((prev) => (prev ? { ...prev, ...data.payload } : data.payload))
        }
        if (data.type === 'ambulance_resolved' && ambulanceLogIdRef.current === data.payload?.log_id) {
          setAmbulance((prev) => (prev ? { ...prev, status: 'resolved' } : prev))
          loadLog()
        }
      } catch (_) {}
    }
    return () => ws.close()
  }, [])

  const handleDispatch = async () => {
    setShowRegisterModal(false)
    try {
      const d = await dispatchAmbulance(null, null, hospitalName.trim() || null, vehicleNumber.trim() || null)
      setAmbulance(d)
      setVerificationStatus({ verification_status: 'pending', yes_votes: 0, no_votes: 0, total_votes: 0, no_percent: 0 })
      setEtaSeconds(Math.round((d.eta_minutes || 10) * 60))
      loadLog()
      loadAlerts()
    } catch (_) {}
  }

  const handleResolve = async () => {
    if (!ambulance?.log_id) return
    try {
      await resolveAmbulance(ambulance.log_id)
      setAmbulance((prev) => (prev ? { ...prev, status: 'resolved' } : prev))
      loadLog()
    } catch (_) {}
  }

  const handleCctvVerify = async (authentic) => {
    if (!ambulance?.log_id) return
    try {
      const updated = await cctvVerifyAmbulance(ambulance.log_id, authentic)
      setVerificationStatus((prev) => (prev ? { ...prev, ...updated } : updated))
      if (!authentic) setAmbulance((prev) => (prev ? { ...prev, status: 'resolved' } : prev))
      loadLog()
    } catch (_) {}
  }

  const route = ambulance?.route
  const roadNames = Array.isArray(ambulance?.road_names)
    ? ambulance.road_names.join(' → ')
    : ambulance?.road_names || 'Route'
  const currentAmbCoord = route?.coordinates?.[ambPosIdx]

  return (
    <div className="h-full flex flex-col">
      {showRegisterModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowRegisterModal(false)}>
          <div className="bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded-xl shadow-2xl p-6 w-full max-w-md mx-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-mono font-semibold text-slate-900 dark:text-accent mb-1 flex items-center gap-2">
              <Ambulance className="w-5 h-5 text-danger" /> Dispatch Emergency Corridor
            </h3>
            <p className="text-xs text-slate-600 dark:text-content/70 mb-4">
              Dispatches an ambulance route and activates Green-Wave signal preemption along intersecting corridors.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-mono mb-1">Hospital or Provider Name</label>
                <input
                  type="text"
                  value={hospitalName}
                  onChange={(e) => setHospitalName(e.target.value)}
                  placeholder="e.g. Apollo Hospital / 108 EMS"
                  className="input-base w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-mono mb-1">Vehicle Number</label>
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="e.g. KA-01-G-1080"
                  className="input-base w-full"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setShowRegisterModal(false)} className="flex-1 px-4 py-2 border border-slate-300 dark:border-cyber-border rounded-lg text-xs font-mono">
                Cancel
              </button>
              <button onClick={handleDispatch} className="flex-1 px-4 py-2 bg-accent/20 border border-accent text-slate-900 dark:text-accent rounded-lg font-mono font-semibold text-xs">
                Dispatch &amp; Preempt
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card">
        <div>
          <h1 className="text-lg font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100">Emergency Corridor — Green-Wave Control</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">OSRM real-road routing, live signal preemption, and CCTV dispute resolution</p>
        </div>
        <div className="flex items-center gap-2">
          {ambulance && ambulance.status !== 'resolved' && (
            <button
              onClick={handleResolve}
              className="px-3 py-2 bg-success/15 border border-success/40 text-emerald-800 dark:text-success rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" /> Mark Resolved
            </button>
          )}
          <button
            onClick={() => setShowRegisterModal(true)}
            className="px-4 py-2 bg-cyan-700 hover:bg-cyan-600 dark:bg-accentDim dark:hover:bg-cyan-500 text-white rounded-lg font-medium text-xs flex items-center gap-2 transition"
          >
            <Ambulance className="w-4 h-4" /> Dispatch Ambulance
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 min-h-[340px] relative">
          <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
            <MapTileLayer />
            <AmbulanceRoute route={route} etaSeconds={etaSeconds} setEtaSeconds={setEtaSeconds} activeStatus={ambulance?.status} />
            {ambulance?.origin && (
              <CircleMarker center={[ambulance.origin.lat, ambulance.origin.lng]} radius={8} pathOptions={{ color: '#0A0F1E', fillColor: '#00ff88', fillOpacity: 1 }}>
                <Popup>Dispatch Origin</Popup>
              </CircleMarker>
            )}
            {ambulance?.destination && (
              <CircleMarker center={[ambulance.destination.lat, ambulance.destination.lng]} radius={10} pathOptions={{ color: '#ff3366', fillColor: '#ff3366', fillOpacity: 1 }}>
                <Popup>Hospital Destination</Popup>
              </CircleMarker>
            )}
            {currentAmbCoord && ambulance?.status !== 'resolved' && (
              <Marker position={currentAmbCoord} icon={createAmbulanceIcon()}>
                <Popup>Active Ambulance ({ambulance?.vehicle_number || '108 EMS'})</Popup>
              </Marker>
            )}
          </MapContainer>

          {ambulance && (
            <div className="absolute top-3 left-3 z-[500] bg-white/95 dark:bg-cyber-card/95 backdrop-blur border border-slate-200 dark:border-cyber-border rounded-xl p-3.5 shadow-lg text-xs space-y-1.5 max-w-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-slate-900 dark:text-accent font-bold">
                  {ambulance.status === 'resolved'
                    ? 'CORRIDOR RESOLVED'
                    : `ETA: ${Math.floor(etaSeconds / 60)}:${String(etaSeconds % 60).padStart(2, '0')}`}
                </span>
                {ambulance.status !== 'resolved' && ambulance.green_wave_roads?.length > 0 && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-success/20 text-emerald-700 dark:text-success flex items-center gap-1">
                    <Radio className="w-3 h-3" /> GREEN WAVE
                  </span>
                )}
              </div>
              <div className="text-slate-600 dark:text-content/75">
                {ambulance.origin?.name} → {ambulance.destination?.name}
              </div>
              {verificationStatus && (
                <div className="pt-1 font-mono">
                  <span className={
                    verificationStatus.verification_status === 'disputed'
                      ? 'text-warn'
                      : verificationStatus.verification_status === 'rejected'
                      ? 'text-danger'
                      : 'text-emerald-700 dark:text-success'
                  }>
                    {verificationStatus.verification_status === 'crowdsource_verified' && '✓ Crowdsource Verified'}
                    {verificationStatus.verification_status === 'vision_verified' && '✓ CCTV Verified'}
                    {verificationStatus.verification_status === 'disputed' && '⚠ Disputed — CCTV Check Needed'}
                    {verificationStatus.verification_status === 'rejected' && '✗ Rejected by Control Room'}
                    {verificationStatus.verification_status === 'pending' && 'Awaiting Citizen Votes'}
                  </span>
                  {verificationStatus.total_votes > 0 && (
                    <span className="ml-1.5 text-slate-500 dark:text-content/60">
                      ({verificationStatus.yes_votes}✓ / {verificationStatus.no_votes}✗)
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <aside className="w-full lg:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card overflow-auto p-4 space-y-4">
          <div>
            <h2 className="font-mono font-semibold text-sm text-slate-900 dark:text-accent mb-2">Corridor Status &amp; CCTV Audit</h2>
            {ambulance ? (
              <div className="space-y-3">
                <div className="p-3 bg-warn/10 border border-warn/40 rounded-lg text-xs space-y-1">
                  <div className="font-mono font-semibold text-amber-800 dark:text-warn">
                    AMBULANCE: {ambulance.origin?.name} → {ambulance.destination?.name} ({ambulance.eta_minutes} min)
                  </div>
                  <div className="text-slate-700 dark:text-content/80">Route: {roadNames}</div>
                  {ambulance.green_wave_roads?.length > 0 && (
                    <div className="text-emerald-700 dark:text-success font-mono">
                      Green-Wave: {ambulance.green_wave_roads.join(', ')}
                    </div>
                  )}
                </div>

                {verificationStatus?.verification_status === 'disputed' && (
                  <div className="p-3 bg-slate-50 dark:bg-cyber-bg border border-warn/50 rounded-lg space-y-2 text-xs">
                    <div className="flex items-center gap-1.5 font-mono font-semibold text-amber-700 dark:text-warn">
                      <Eye className="w-4 h-4" /> Control Room CCTV Spot-Check
                    </div>
                    <p className="text-slate-600 dark:text-content/70">
                      &gt;20% of nearby citizens flagged this dispatch. Verify via junction CCTV before keeping Green-Wave active.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleCctvVerify(true)}
                        className="flex-1 py-1.5 px-2 rounded bg-success/20 border border-success/40 text-emerald-800 dark:text-success font-mono font-medium"
                      >
                        Confirm Authentic
                      </button>
                      <button
                        onClick={() => handleCctvVerify(false)}
                        className="flex-1 py-1.5 px-2 rounded bg-danger/20 border border-danger/40 text-danger font-mono font-medium flex items-center justify-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject Fake
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-content/60">No active ambulance dispatch.</p>
            )}
          </div>

          <div>
            <h2 className="font-mono font-semibold text-sm text-slate-900 dark:text-accent mb-2">Emergency Dispatch Log</h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-cyber-border">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 dark:bg-cyber-bg font-mono">
                  <tr className="border-b border-slate-200 dark:border-cyber-border text-slate-600 dark:text-content/70">
                    <th className="text-left py-1.5 px-2">Time</th>
                    <th className="text-left py-1.5 px-1">Vehicle</th>
                    <th className="text-right py-1.5 px-1">ETA</th>
                    <th className="text-right py-1.5 px-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {emergencyLog.slice(0, 12).map((e) => (
                    <tr key={e.id} className="border-b border-slate-100 dark:border-cyber-border/50 last:border-0">
                      <td className="py-1.5 px-2 font-mono">{e.created_at?.slice(11, 19)}</td>
                      <td className="py-1.5 px-1 truncate max-w-[90px]">{e.vehicle_number || e.kind}</td>
                      <td className="py-1.5 px-1 text-right font-mono">{e.eta_minutes != null ? `${e.eta_minutes}m` : '—'}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{e.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
