import { useState, useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet.heat'
import { MapContainer, Polyline, CircleMarker, Marker, Popup, useMap, useMapEvents } from 'react-leaflet'
import MapTileLayer from './MapTileLayer'
import { getRoute, reportDeviation, triggerSOS } from '../hooks/useApi'
import { API_BASE, getWsUrl } from '../config'
import { useAuth } from '../auth/AuthProvider'

const BANGALORE_CENTER = [12.9716, 77.5946]
const DEVIATION_METERS = 0.002
const STATIONARY_THRESHOLD_MS = 10 * 60 * 1000
const STATIONARY_RESPONSE_MS = 10 * 1000
const AMBULANCE_PROXIMITY_KM = 0.5

delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
})

function pointToRouteDistanceKm(plat, plng, routeCoords) {
  if (!routeCoords?.length) return Infinity
  let min = Infinity
  for (let i = 0; i < routeCoords.length - 1; i++) {
    const [a0, a1] = routeCoords[i]
    const [b0, b1] = routeCoords[i + 1]
    const d = _haversineKm(plat, plng, (a0 + b0) / 2, (a1 + b1) / 2)
    if (d < min) min = d
  }
  return min
}

function _haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371
  const dlat = ((lat2 - lat1) * Math.PI) / 180
  const dlng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dlat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dlng / 2) ** 2
  return R * 2 * Math.asin(Math.sqrt(a))
}

function MapClickHandler({ onMapClick, disabled }) {
  useMapEvents({
    click: (e) => {
      if (disabled) return
      onMapClick(e.latlng.lat, e.latlng.lng)
    },
  })
  return null
}

function JourneyMarker({ position }) {
  if (!position) return null
  return (
    <CircleMarker
      center={position}
      radius={8}
      pathOptions={{ fillColor: '#22d3ee', color: '#0A0F1E', weight: 2, fillOpacity: 1 }}
    />
  )
}

function HeatmapLayer({ visible, points }) {
  const map = useMap()
  const layerRef = useRef(null)
  useEffect(() => {
    if (!L.heatLayer || !points?.length) return
    if (layerRef.current) {
      map.removeLayer(layerRef.current)
      layerRef.current = null
    }
    if (!visible) return
    const heat = L.heatLayer(points, { radius: 25, blur: 15, maxZoom: 17 })
    heat.addTo(map)
    layerRef.current = heat
    return () => {
      if (layerRef.current) map.removeLayer(layerRef.current)
    }
  }, [visible, map, points])
  return null
}

export default function SafeTravel() {
  const { user, profile } = useAuth()
  const userName = profile?.displayName || user?.displayName || 'Citizen User'

  const savedContact = (() => {
    try { return JSON.parse(localStorage.getItem('urbanshield_trusted_contact') || '{}') } catch { return {} }
  })()

  const [destination, setDestination] = useState('')
  const [contactName, setContactName] = useState(savedContact.name || '')
  const [contactPhone, setContactPhone] = useState(savedContact.phone || '')
  const [origin, setOrigin] = useState(null)
  const [destCoords, setDestCoords] = useState(null)
  const [route, setRoute] = useState(null)
  const [useAltRoute, setUseAltRoute] = useState(false)
  const [journeyStarted, setJourneyStarted] = useState(false)
  const [journeyPosition, setJourneyPosition] = useState(null)
  const [etaSeconds, setEtaSeconds] = useState(0)
  const [deviationAlert, setDeviationAlert] = useState(null)
  const [checkInPrompt, setCheckInPrompt] = useState(false)
  const [nightRiskVisible, setNightRiskVisible] = useState(false)
  const [incidentPoints, setIncidentPoints] = useState([])
  const [routeWarning, setRouteWarning] = useState(false)
  const [stationaryPrompt, setStationaryPrompt] = useState(false)
  const [ambulanceAlert, setAmbulanceAlert] = useState(false)
  const [ambulanceData, setAmbulanceData] = useState(null)
  const [showSetup, setShowSetup] = useState(true)

  const routeCoordsRef = useRef([])
  const journeyIndexRef = useRef(0)
  const checkInTimerRef = useRef(null)
  const stationaryResponseTimerRef = useRef(null)
  const lastPositionTimeRef = useRef(Date.now())

  const defaultDestCoords = { lat: 12.9352, lng: 77.6245 }

  useEffect(() => {
    fetch(`${API_BASE}/planner/incidents?days=30`)
      .then((r) => r.json())
      .then((pts) => Array.isArray(pts) && setIncidentPoints(pts))
      .catch(() => {})
  }, [])

  const handleMapClick = async (lat, lng) => {
    setDestCoords({ lat, lng })
    try {
      const r = await fetch(`${API_BASE}/geocode/reverse?lat=${lat}&lng=${lng}`)
      const d = await r.json()
      if (d?.address) setDestination(d.address)
    } catch (_) {
      setDestination(`${lat.toFixed(4)}, ${lng.toFixed(4)}`)
    }
  }

  const activeRouteObj = useAltRoute && route?.alternative ? route.alternative : route

  const startJourney = async () => {
    let lat = 12.9716
    let lng = 77.5946
    if (navigator.geolocation) {
      try {
        const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 5000 }))
        lat = pos.coords.latitude
        lng = pos.coords.longitude
      } catch (_) {}
    }
    lastPositionTimeRef.current = Date.now()
    setOrigin({ lat, lng })
    const dest = destCoords || defaultDestCoords
    setDestCoords(dest)
    try {
      const r = await getRoute(lat, lng, dest.lat, dest.lng)
      const pickAlt = r?.recommended_choice === 'alternative' && Boolean(r?.alternative)
      setRoute(r)
      setUseAltRoute(pickAlt)
      const chosen = pickAlt ? r.alternative : r
      routeCoordsRef.current = chosen?.coordinates || []
      setEtaSeconds(Math.round(chosen?.effective_duration_seconds || chosen?.duration_seconds || 600))
      setJourneyStarted(true)
      setShowSetup(false)
      setJourneyPosition([lat, lng])
      journeyIndexRef.current = 0
      const nearIncident = incidentPoints.some((p) => (p[0] - lat) ** 2 + (p[1] - lng) ** 2 < 0.0004)
      setRouteWarning(nearIncident || (chosen?.incident_warnings?.length ?? 0) > 0)
    } catch (_) {
      setRoute({ coordinates: [[lat, lng], [dest.lat, dest.lng]], duration_seconds: 600 })
      routeCoordsRef.current = [[lat, lng], [dest.lat, dest.lng]]
      setJourneyStarted(true)
      setShowSetup(false)
      setJourneyPosition([lat, lng])
      setEtaSeconds(600)
    }
  }

  const switchRouteChoice = (alt) => {
    setUseAltRoute(alt)
    const chosen = alt && route?.alternative ? route.alternative : route
    if (chosen?.coordinates?.length) {
      routeCoordsRef.current = chosen.coordinates
      journeyIndexRef.current = 0
      setJourneyPosition([chosen.coordinates[0][0], chosen.coordinates[0][1]])
      setEtaSeconds(Math.round(chosen.effective_duration_seconds || chosen.duration_seconds || 600))
    }
  }

  const simulateJourney = () => {
    const coords = routeCoordsRef.current
    if (!coords.length) return
    lastPositionTimeRef.current = Date.now()
    const idx = Math.min(journeyIndexRef.current + 3, coords.length - 1)
    journeyIndexRef.current = idx
    setJourneyPosition([coords[idx][0], coords[idx][1]])
    if (idx >= coords.length - 1) {
      setCheckInPrompt(true)
      checkInTimerRef.current = setTimeout(() => {
        setDeviationAlert({ type: 'escalate', message: 'No response — escalating to SOS protocol' })
      }, 10000)
    }
  }

  const simulateDeviation = () => {
    const coords = routeCoordsRef.current
    if (!coords.length || !journeyPosition) return
    const offLat = journeyPosition[0] + DEVIATION_METERS * (Math.random() > 0.5 ? 1 : -1)
    const offLng = journeyPosition[1] + DEVIATION_METERS * (Math.random() > 0.5 ? 1 : -1)
    setJourneyPosition([offLat, offLng])
    reportDeviation(userName, offLat, offLng, destination || 'Planned route', contactPhone, contactName, user?.uid || null)
    setDeviationAlert({
      message: `Deviation alert sent to Control Room & ${contactName} (${offLat.toFixed(4)}, ${offLng.toFixed(4)}).`,
    })
  }

  const handleCheckIn = async (safe) => {
    if (checkInTimerRef.current) clearTimeout(checkInTimerRef.current)
    setCheckInPrompt(false)
    if (!safe) {
      setDeviationAlert({ type: 'sos', message: 'Initiating SOS to Control Room + 112' })
      const [lat, lng] = journeyPosition || [12.9716, 77.5946]
      try {
        await triggerSOS(lat, lng, userName, 'Safe Travel SOS', contactPhone, contactName, true, user?.uid || null)
      } catch (_) {}
    }
  }

  const handleStationaryResponse = async (sendSOS) => {
    if (stationaryResponseTimerRef.current) clearTimeout(stationaryResponseTimerRef.current)
    stationaryResponseTimerRef.current = null
    setStationaryPrompt(false)
    if (sendSOS) {
      const [lat, lng] = journeyPosition || [12.9716, 77.5946]
      try {
        await triggerSOS(lat, lng, userName, 'Safe Travel SOS', contactPhone, contactName, true, user?.uid || null)
        setDeviationAlert({ type: 'sos', message: 'SOS sent to Control Room + 112' })
      } catch (_) {}
    } else {
      lastPositionTimeRef.current = Date.now()
    }
  }

  useEffect(() => {
    if (!journeyStarted || checkInPrompt || stationaryPrompt) return
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastPositionTimeRef.current
      if (elapsed >= STATIONARY_THRESHOLD_MS) {
        if (stationaryResponseTimerRef.current) clearTimeout(stationaryResponseTimerRef.current)
        setStationaryPrompt(true)
        stationaryResponseTimerRef.current = setTimeout(async () => {
          const [lat, lng] = journeyPosition || [12.9716, 77.5946]
          try {
            await triggerSOS(lat, lng, userName, 'Stationary Alert SOS', contactPhone, contactName, false, user?.uid || null)
            setDeviationAlert({ type: 'sos', message: 'No response — SOS sent to trusted contacts' })
          } catch (_) {}
          setStationaryPrompt(false)
          stationaryResponseTimerRef.current = null
        }, STATIONARY_RESPONSE_MS)
      }
    }, 60000)
    return () => clearInterval(interval)
  }, [journeyStarted, checkInPrompt, stationaryPrompt, journeyPosition, contactPhone, contactName, userName, user?.uid])

  useEffect(() => {
    fetch(`${API_BASE}/ambulance/active`).then((r) => r.json()).then((d) => d && setAmbulanceData(d)).catch(() => {})
    const ws = new WebSocket(getWsUrl())
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'ambulance_dispatch') setAmbulanceData(data.payload)
        if (data.type === 'ambulance_resolved') {
          setAmbulanceData(null)
          setAmbulanceAlert(false)
        }
      } catch (_) {}
    }
    return () => ws.close()
  }, [])

  useEffect(() => {
    if (!journeyStarted || !journeyPosition || !ambulanceData?.route?.coordinates) {
      setAmbulanceAlert(false)
      return
    }
    const dist = pointToRouteDistanceKm(journeyPosition[0], journeyPosition[1], ambulanceData.route.coordinates)
    setAmbulanceAlert(dist <= AMBULANCE_PROXIMITY_KM)
  }, [journeyStarted, journeyPosition, ambulanceData])

  return (
    <div className="h-full flex flex-col">
      <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card space-y-2.5">
        {(!journeyStarted || showSetup) && (
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3">
            <input
              type="text"
              placeholder="Destination (or tap map)"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="input-base w-full sm:w-52"
            />
            <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
              <input
                type="text"
                placeholder="Contact name"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="input-base w-full sm:w-36"
              />
              <input
                type="text"
                placeholder="Contact phone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="input-base w-full sm:w-36"
              />
            </div>
            <button
              onClick={startJourney}
              className="w-full sm:w-auto px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-semibold text-xs transition"
            >
              Start Journey
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {journeyStarted && (
            <>
              <button
                onClick={() => setShowSetup((s) => !s)}
                className="px-2.5 py-1.5 bg-slate-100 dark:bg-cyber-elevated border border-slate-200 dark:border-cyber-border rounded-lg text-xs font-medium"
              >
                {showSetup ? 'Hide Setup' : 'Edit Trip'}
              </button>
              <button onClick={simulateJourney} className="px-2.5 py-1.5 bg-slate-200 dark:bg-cyber-border/70 rounded-lg text-xs font-medium">
                Step Route
              </button>
              <button onClick={simulateDeviation} className="px-2.5 py-1.5 bg-warn/20 border border-warn/40 text-amber-800 dark:text-warn rounded-lg text-xs font-medium">
                Test Deviation
              </button>
              <button
                onClick={() => {
                  setStationaryPrompt(true)
                  if (stationaryResponseTimerRef.current) clearTimeout(stationaryResponseTimerRef.current)
                  stationaryResponseTimerRef.current = setTimeout(async () => {
                    const [lat, lng] = journeyPosition || [12.9716, 77.5946]
                    try {
                      await triggerSOS(lat, lng, userName, 'Stationary Alert SOS', contactPhone, contactName, false, user?.uid || null)
                      setDeviationAlert({ type: 'sos', message: 'No response — SOS sent to trusted contacts' })
                    } catch (_) {}
                    setStationaryPrompt(false)
                    stationaryResponseTimerRef.current = null
                  }, STATIONARY_RESPONSE_MS)
                }}
                className="px-2.5 py-1.5 bg-danger/15 border border-danger/40 text-danger rounded-lg text-xs font-medium"
              >
                Test Stationary
              </button>
            </>
          )}

          <label className="flex items-center gap-2 text-xs font-medium ml-auto cursor-pointer">
            <input type="checkbox" checked={nightRiskVisible} onChange={(e) => setNightRiskVisible(e.target.checked)} />
            Risk Heatmap ({incidentPoints.length})
          </label>
        </div>
      </div>

      {activeRouteObj?.incident_warnings?.length > 0 && (
        <div className="px-4 py-2 bg-warn/15 border-b border-warn/40 text-xs text-amber-900 dark:text-warn">
          ⚠ Active incident along route: {activeRouteObj.incident_warnings.map((w) => `${w.segment_name} (${w.kind})`).join(', ')}
        </div>
      )}

      {route?.alternative && (
        <div className="px-4 py-2 bg-slate-100 dark:bg-cyber-card border-b border-slate-200 dark:border-cyber-border flex flex-wrap items-center gap-2.5 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Routes:</span>
          <button
            onClick={() => switchRouteChoice(false)}
            className={`px-2.5 py-1 rounded border font-medium ${
              !useAltRoute ? 'bg-cyan-600 border-cyan-600 text-white' : 'border-slate-300 dark:border-cyber-border'
            }`}
          >
            Primary · {Math.round((route.effective_duration_seconds || route.duration_seconds || 0) / 60)} min
            {route.congestion_delay_seconds > 0 ? ` (+${Math.round(route.congestion_delay_seconds / 60)}m delay)` : ''}
            {route.recommended_choice === 'primary' ? ' ★' : ''}
          </button>
          <button
            onClick={() => switchRouteChoice(true)}
            className={`px-2.5 py-1 rounded border font-medium ${
              useAltRoute ? 'bg-cyan-600 border-cyan-600 text-white' : 'border-slate-300 dark:border-cyber-border'
            }`}
          >
            Alternate · {Math.round((route.alternative.effective_duration_seconds || route.alternative.duration_seconds || 0) / 60)} min
            {route.alternative.congestion_delay_seconds > 0 ? ` (+${Math.round(route.alternative.congestion_delay_seconds / 60)}m delay)` : ''}
            {route.recommended_choice === 'alternative' ? ' ★ Fastest' : ''}
          </button>
        </div>
      )}

      {routeWarning && nightRiskVisible && (
        <div className="px-4 py-2 bg-warn/15 text-amber-900 dark:text-warn text-xs border-b border-warn/30">
          ⚠ Route passes near reported incident clusters.
        </div>
      )}

      {deviationAlert && (
        <div className="px-4 py-2 bg-danger/15 border-b border-danger/40 text-xs text-danger font-medium">
          ⚠ {deviationAlert.message}
        </div>
      )}

      {checkInPrompt && (
        <div className="px-4 py-2.5 bg-cyan-500/10 border-b border-cyan-500/30 flex items-center gap-4 text-xs">
          <span>Destination reached — have you arrived safely?</span>
          <button onClick={() => handleCheckIn(true)} className="px-3 py-1 bg-success text-white rounded font-medium">Yes</button>
          <button onClick={() => handleCheckIn(false)} className="px-3 py-1 bg-danger text-white rounded font-medium">No / SOS</button>
        </div>
      )}

      {stationaryPrompt && (
        <div className="px-4 py-2.5 bg-warn/15 border-b border-warn/40 flex flex-wrap items-center gap-3 text-xs">
          <span>Stationary for 10 min — traffic or need help?</span>
          <button onClick={() => handleStationaryResponse(false)} className="px-3 py-1 bg-slate-600 text-white rounded font-medium">I&apos;m fine</button>
          <button onClick={() => handleStationaryResponse(true)} className="px-3 py-1 bg-danger text-white rounded font-medium">Send SOS</button>
        </div>
      )}

      {ambulanceAlert && (
        <div className="fixed bottom-16 sm:bottom-4 left-1/2 -translate-x-1/2 z-[1000] bg-amber-500 text-slate-950 px-4 py-3 rounded-xl shadow-xl font-semibold text-xs animate-pulse">
          🚑 Ambulance approaching on your route — move to the left
        </div>
      )}

      <div className="flex-1 min-h-[300px] relative flex flex-col">
        <p className="text-xs text-slate-500 dark:text-slate-400 px-4 py-1.5 bg-slate-100 dark:bg-cyber-card border-b border-slate-200 dark:border-cyber-border">
          Tap anywhere on the map to set your destination before starting
        </p>
        <div className="flex-1 relative">
          <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
            <MapTileLayer />
            <MapClickHandler onMapClick={handleMapClick} disabled={journeyStarted} />
            <HeatmapLayer visible={nightRiskVisible} points={incidentPoints} />
            {origin && (
              <CircleMarker center={[origin.lat, origin.lng]} radius={6} pathOptions={{ fillColor: '#10b981', color: '#0A0F1E', weight: 2, fillOpacity: 1 }}>
                <Popup>Start</Popup>
              </CircleMarker>
            )}
            {destCoords && !journeyStarted && (
              <Marker position={[destCoords.lat, destCoords.lng]}>
                <Popup>Destination — tap map to change</Popup>
              </Marker>
            )}
            {destCoords && journeyStarted && (
              <CircleMarker center={[destCoords.lat, destCoords.lng]} radius={8} pathOptions={{ fillColor: '#f43f5e', color: '#0A0F1E', weight: 2, fillOpacity: 1 }}>
                <Popup>Destination</Popup>
              </CircleMarker>
            )}
            {route?.alternative?.coordinates?.length > 0 && (
              <Polyline
                positions={route.alternative.coordinates}
                pathOptions={{ color: useAltRoute ? '#22d3ee' : '#64748b', weight: useAltRoute ? 5 : 3, dashArray: useAltRoute ? undefined : '6 6', opacity: 0.85 }}
              />
            )}
            {route?.coordinates?.length > 0 && (
              <Polyline
                positions={route.coordinates}
                pathOptions={{ color: !useAltRoute ? '#22d3ee' : '#64748b', weight: !useAltRoute ? 5 : 3, dashArray: !useAltRoute ? undefined : '6 6', opacity: 0.9 }}
              />
            )}
            <JourneyMarker position={journeyPosition} />
          </MapContainer>
          {journeyStarted && etaSeconds > 0 && (
            <div className="absolute top-3 right-3 z-[500] bg-white/95 dark:bg-cyber-card/95 border border-slate-200 dark:border-cyber-border rounded-lg px-3 py-2 text-xs font-semibold tabular-nums shadow-lg">
              ETA: {Math.floor(etaSeconds / 60)}:{String(etaSeconds % 60).padStart(2, '0')} · {((activeRouteObj?.distance_meters || 0) / 1000).toFixed(1)} km
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
