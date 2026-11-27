import { useState, useEffect, useRef } from 'react'
import { MapContainer, useMap, CircleMarker, Marker, Popup } from 'react-leaflet'
import L from 'leaflet'
import { Ambulance, Radio, CheckCircle2, Eye, ShieldAlert, XCircle } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { API_BASE, getWsUrl } from '../config'
import {
  verifyAmbulanceVote,
  getAmbulanceVerificationStatus,
  resolveAmbulance,
  visionVerifyAmbulance,
} from '../hooks/useApi'
import { useAuth } from '../auth/AuthProvider'

const BANGALORE_CENTER = [12.9716, 77.5946]

function createAmbulanceIcon() {
  return L.divIcon({
    className: 'custom-ambulance-marker',
    html: `<div style="background:#ef4444;color:#fff;font-size:12px;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 0 14px rgba(239,68,68,0.9);">🚑</div>`,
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
    const poly = L.polyline(latlngs, { color: '#f97316', weight: 6, opacity: 0.9 })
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

function DriverAlert({ show, message }) {
  if (!show) return null
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1000] bg-amber-400 text-slate-950 px-4 py-3 rounded-xl shadow-xl font-semibold text-sm animate-pulse border border-amber-500">
      ⚠️ {message}
    </div>
  )
}

export default function EmergencyCorridor({ role = 'operator' }) {
  const { user } = useAuth()
  const [ambulance, setAmbulance] = useState(null)
  const [ambPosIdx, setAmbPosIdx] = useState(0)
  const [etaSeconds, setEtaSeconds] = useState(0)
  const [emergencyLog, setEmergencyLog] = useState([])
  const [alerts, setAlerts] = useState([])
  const [driverAlert, setDriverAlert] = useState(false)
  const [showRegisterModal, setShowRegisterModal] = useState(false)
  const [hospitalName, setHospitalName] = useState('')
  const [vehicleNumber, setVehicleNumber] = useState('')
  const [verificationStatus, setVerificationStatus] = useState(null)
  const [voteError, setVoteError] = useState('')
  const [userVoted, setUserVoted] = useState(false)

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

  // Animate moving ambulance marker along the OSRM route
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
          setUserVoted(false)
          setVoteError('')
          setEtaSeconds(Math.round((data.payload.eta_minutes || 10) * 60))
          setDriverAlert(true)
          setTimeout(() => setDriverAlert(false), 8000)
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
      const body = {}
      if (hospitalName.trim()) body.hospital_or_provider_name = hospitalName.trim()
      if (vehicleNumber.trim()) body.vehicle_number = vehicleNumber.trim()
      const r = await fetch(`${API_BASE}/ambulance/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await r.json()
      setAmbulance(d)
      setVerificationStatus({ verification_status: 'pending', yes_votes: 0, no_votes: 0, total_votes: 0, no_percent: 0 })
      setUserVoted(false)
      setVoteError('')
      setEtaSeconds(Math.round((d.eta_minutes || 10) * 60))
      setDriverAlert(true)
      setTimeout(() => setDriverAlert(false), 8000)
      loadLog()
      loadAlerts()
    } catch (_) {}
  }

  const handleVerifyVote = async (vote) => {
    if (!ambulance?.log_id || userVoted) return
    setVoteError('')
    try {
      const lat = ambulance?.origin?.lat ?? 12.97
      const lng = ambulance?.origin?.lng ?? 77.59
      const voterId = user?.uid || 'citizen_guest'
      await verifyAmbulanceVote(ambulance.log_id, lat, lng, vote, voterId)
      setUserVoted(true)
      getAmbulanceVerificationStatus(ambulance.log_id).then(setVerificationStatus).catch(() => {})
    } catch (e) {
      setVoteError(e?.message || 'Failed to submit vote')
    }
  }

  const handleResolve = async () => {
    if (!ambulance?.log_id) return
    try {
      await resolveAmbulance(ambulance.log_id)
      setAmbulance((prev) => (prev ? { ...prev, status: 'resolved' } : prev))
      loadLog()
    } catch (_) {}
  }

  const handleVisionAudit = async (authentic) => {
    if (!ambulance?.log_id) return
    try {
      const updated = await visionVerifyAmbulance(ambulance.log_id, authentic)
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
      {/* Registration Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowRegisterModal(false)}>
          <div className="bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded-xl shadow-2xl p-6 w-full max-w-md mx-4 text-slate-900 dark:text-content" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-1 flex items-center gap-2">
              <Ambulance className="w-5 h-5 text-rose-500" /> Dispatch Emergency Corridor
            </h3>
            <p className="text-xs text-slate-600 dark:text-content/70 mb-4">
              Dispatches an ambulance route and automatically triggers Green-Wave signal preemption along intersecting corridors.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Hospital or Provider Name</label>
                <input
                  type="text"
                  value={hospitalName}
                  onChange={(e) => setHospitalName(e.target.value)}
                  placeholder="e.g. Apollo Hospital / 108 EMS"
                  className="input-base w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Vehicle Number</label>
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
              <button onClick={() => setShowRegisterModal(false)} className="flex-1 px-4 py-2 border border-slate-300 dark:border-cyber-border rounded-lg text-sm font-medium hover:bg-slate-100 dark:hover:bg-cyber-bg">
                Cancel
              </button>
              <button onClick={handleDispatch} className="flex-1 px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium text-sm">
                Dispatch &amp; Preempt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-accent">Emergency Corridor — Green-Wave Dispatch</h1>
          <p className="text-xs text-slate-500 dark:text-content/60">OSRM real-road routing with automatic traffic signal preemption and crowdsourced verification</p>
        </div>
        <div className="flex items-center gap-2">
          {ambulance && ambulance.status !== 'resolved' && role === 'operator' && (
            <button
              onClick={handleResolve}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" /> Mark Resolved
            </button>
          )}
          <button
            onClick={() => setShowRegisterModal(true)}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium text-sm flex items-center gap-2"
          >
            <Ambulance className="w-4 h-4" /> Ambulance Dispatch
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 min-h-[340px] relative">
          <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
            <MapTileLayer />
            <AmbulanceRoute route={route} etaSeconds={etaSeconds} setEtaSeconds={setEtaSeconds} activeStatus={ambulance?.status} />
            {ambulance?.origin && (
              <CircleMarker center={[ambulance.origin.lat, ambulance.origin.lng]} radius={8} pathOptions={{ color: '#0A0F1E', fillColor: '#22c55e', fillOpacity: 1 }}>
                <Popup>Dispatch Origin</Popup>
              </CircleMarker>
            )}
            {ambulance?.destination && (
              <CircleMarker center={[ambulance.destination.lat, ambulance.destination.lng]} radius={10} pathOptions={{ color: '#dc2626', fillColor: '#ef4444', fillOpacity: 1 }}>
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
            <div className="absolute top-3 left-3 z-[500] bg-white/95 dark:bg-cyber-card/95 backdrop-blur border border-slate-200 dark:border-cyber-border rounded-xl p-3.5 shadow-lg text-sm space-y-1.5 max-w-xs text-slate-900 dark:text-content">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-cyan-700 dark:text-accent font-bold">
                  {ambulance.status === 'resolved'
                    ? 'CORRIDOR RESOLVED'
                    : `ETA: ${Math.floor(etaSeconds / 60)}:${String(etaSeconds % 60).padStart(2, '0')}`}
                </span>
                {ambulance.status !== 'resolved' && ambulance.green_wave_roads?.length > 0 && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <Radio className="w-3 h-3" /> GREEN WAVE
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-600 dark:text-content/75">
                {ambulance.origin?.name} → {ambulance.destination?.name}
              </div>
              {(ambulance.hospital_or_provider_name || ambulance.vehicle_number) && (
                <div className="text-xs text-slate-500 dark:text-content/60 pt-1 border-t border-slate-200 dark:border-cyber-border">
                  {ambulance.hospital_or_provider_name && <div>{ambulance.hospital_or_provider_name}</div>}
                  {ambulance.vehicle_number && <div className="font-mono">{ambulance.vehicle_number}</div>}
                </div>
              )}
              {verificationStatus && (
                <div className="text-xs pt-1">
                  <span className={`font-medium ${
                    verificationStatus.verification_status === 'crowdsource_verified' || verificationStatus.verification_status === 'vision_verified'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : verificationStatus.verification_status === 'disputed'
                      ? 'text-amber-600 dark:text-amber-400'
                      : verificationStatus.verification_status === 'rejected'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-content/70'
                  }`}>
                    {verificationStatus.verification_status === 'crowdsource_verified' && '✓ Crowdsource Verified'}
                    {verificationStatus.verification_status === 'vision_verified' && '✓ Vision AI Verified'}
                    {verificationStatus.verification_status === 'disputed' && '⚠ Disputed — Vision AI Audit Needed'}
                    {verificationStatus.verification_status === 'rejected' && '✗ Rejected by Vision AI'}
                    {verificationStatus.verification_status === 'pending' && 'Verification pending'}
                  </span>
                  {verificationStatus.total_votes > 0 && (
                    <span className="ml-1.5 text-slate-500 dark:text-content/60 font-mono">
                      ({verificationStatus.yes_votes}✓ / {verificationStatus.no_votes}✗)
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Panel */}
        <aside className="w-full lg:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card overflow-auto p-4 text-slate-900 dark:text-content space-y-4">
          <div>
            <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent mb-2">Corridor Alerts &amp; Verification</h2>
            {ambulance ? (
              <div className="space-y-3">
                <div className="p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg text-xs space-y-1">
                  <div className="font-semibold text-amber-800 dark:text-amber-300">
                    AMBULANCE ALERT: {ambulance.origin?.name} → {ambulance.destination?.name} (ETA {ambulance.eta_minutes} min)
                  </div>
                  <div className="text-slate-700 dark:text-content/80">Route: {roadNames}</div>
                  {ambulance.green_wave_roads?.length > 0 && (
                    <div className="text-emerald-700 dark:text-emerald-300 font-mono">
                      Green-Wave Preempted: {ambulance.green_wave_roads.join(', ')}
                    </div>
                  )}
                </div>

                {/* Crowdsourced Verification */}
                <div className="p-3 bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border rounded-lg text-sm">
                  <div className="font-medium text-xs mb-1">Nearby Driver Check: Is this really an ambulance?</div>
                  <p className="text-[11px] text-slate-500 dark:text-content/60 mb-2">
                    &gt;20% &quot;No&quot; votes escalate to CCTV / Vision AI verification.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleVerifyVote('yes')}
                      disabled={userVoted}
                      className="flex-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium disabled:opacity-50"
                    >
                      Yes (Authentic)
                    </button>
                    <button
                      onClick={() => handleVerifyVote('no')}
                      disabled={userVoted}
                      className="flex-1 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-medium disabled:opacity-50"
                    >
                      No (Misuse)
                    </button>
                  </div>
                  {userVoted && <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-2">Vote recorded for your account.</p>}
                  {voteError && <p className="text-xs text-rose-600 dark:text-rose-400 mt-2">{voteError}</p>}

                  {/* Vision AI Resolution Controls for Operator */}
                  {role === 'operator' && verificationStatus?.verification_status === 'disputed' && (
                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-cyber-border space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                        <Eye className="w-3.5 h-3.5" /> Vision AI / CCTV Audit Required
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleVisionAudit(true)}
                          className="flex-1 py-1.5 px-2 rounded bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-medium"
                        >
                          Verify Authentic
                        </button>
                        <button
                          onClick={() => handleVisionAudit(false)}
                          className="flex-1 py-1.5 px-2 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium flex items-center justify-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject Fake
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-content/60">No active ambulance dispatch. Click Ambulance Dispatch to activate a Green Wave corridor.</p>
            )}
          </div>

          <div>
            <h3 className="font-mono font-semibold text-xs text-slate-600 dark:text-content/70 uppercase tracking-wider mb-2">Recent Alerts</h3>
            <div className="space-y-1.5 max-h-40 overflow-auto">
              {alerts.slice(0, 8).map((a) => (
                <div key={a.id} className="text-xs p-2 bg-slate-50 dark:bg-cyber-bg rounded border border-slate-200 dark:border-cyber-border">
                  <span className="font-mono text-cyan-700 dark:text-accent uppercase">{a.channel}</span> — {a.title}
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="font-mono font-semibold text-sm text-cyan-700 dark:text-accent mb-2">Emergency Dispatch Log</h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-cyber-border">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 dark:bg-cyber-bg">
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
                      <td className="py-1.5 px-2 text-right">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          e.status === 'resolved'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}>
                          {e.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </aside>
      </div>

      <DriverAlert show={driverAlert} message="Ambulance approaching — Green-Wave active, move to the left" />
    </div>
  )
}
