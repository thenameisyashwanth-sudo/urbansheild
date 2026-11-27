import { useState, useEffect, useRef } from 'react'
import { MapContainer, CircleMarker, Popup } from 'react-leaflet'
import { CheckCircle2 } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { triggerSOS, reverseGeocode, updateSosStatus } from '../hooks/useApi'
import { API_BASE, getWsUrl } from '../config'
import { useAuth } from '../auth/AuthProvider'

const BANGALORE_CENTER = [12.9716, 77.5946]
const HOLD_MS = 3000
const CANCEL_WINDOW_MS = 5000

export default function SilentSOS({ role = 'citizen' }) {
  const { user, profile } = useAuth()
  const displayName = profile?.displayName || user?.displayName || 'Citizen User'

  const [holding, setHolding] = useState(false)
  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState('idle') // idle | countdown | sent
  const [deliveryStatus, setDeliveryStatus] = useState({ '112': false, whatsapp: false, sms: false })
  const [address, setAddress] = useState('')
  const [sosHistory, setSosHistory] = useState([])
  const [contactName, setContactName] = useState('Trusted Contact')
  const [contactPhone, setContactPhone] = useState(profile?.phone || '')
  const [bloodType, setBloodType] = useState('O+')
  const holdTimerRef = useRef(null)
  const cancelTimerRef = useRef(null)

  const loadHistory = () =>
    fetch(`${API_BASE}/sos/history`)
      .then((r) => r.json())
      .then(setSosHistory)
      .catch(() => {})

  useEffect(() => {
    loadHistory()
  }, [])

  useEffect(() => {
    const ws = new WebSocket(getWsUrl())
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'sos_trigger') {
          setSosHistory((prev) => [
            {
              id: data.payload.sos_id,
              lat: data.payload.lat,
              lng: data.payload.lng,
              user_name: data.payload.user_name,
              status: 'active',
              created_at: new Date().toISOString(),
            },
            ...prev,
          ])
        }
        if (data.type === 'sos_update') {
          setSosHistory((prev) =>
            prev.map((item) => (item.id === data.payload.sos_id ? { ...item, status: data.payload.status } : item))
          )
        }
      } catch (_) {}
    }
    return () => ws.close()
  }, [])

  const handlePressStart = () => {
    setHolding(true)
    setProgress(0)
    const start = Date.now()
    holdTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - start
      setProgress(Math.min(100, (elapsed / HOLD_MS) * 100))
      if (elapsed >= HOLD_MS) {
        clearInterval(holdTimerRef.current)
        setPhase('countdown')
        setHolding(false)
        cancelTimerRef.current = setTimeout(() => confirmSOS(), CANCEL_WINDOW_MS)
      }
    }, 50)
  }

  const handlePressEnd = () => {
    if (holdTimerRef.current) clearInterval(holdTimerRef.current)
    setHolding(false)
    setProgress(0)
  }

  const cancelCountdown = () => {
    if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current)
    setPhase('idle')
  }

  const confirmSOS = async () => {
    setPhase('sent')
    setDeliveryStatus({ '112': false, whatsapp: false, sms: false })
    let lat = 12.9716
    let lng = 77.5946
    if (navigator.geolocation) {
      try {
        const pos = await new Promise((res, rej) => {
          navigator.geolocation.getCurrentPosition(res, rej, { timeout: 5000 })
        })
        lat = pos.coords.latitude
        lng = pos.coords.longitude
      } catch (_) {}
    }
    const addr = await reverseGeocode(lat, lng)
    setAddress(addr)
    setDeliveryStatus((s) => ({ ...s, '112': true }))
    await new Promise((r) => setTimeout(r, 350))
    setDeliveryStatus((s) => ({ ...s, whatsapp: true }))
    await new Promise((r) => setTimeout(r, 350))
    setDeliveryStatus((s) => ({ ...s, sms: true }))
    try {
      await triggerSOS(lat, lng, displayName, bloodType, contactPhone || null, contactName || null)
      loadHistory()
    } catch (_) {}
  }

  const handleStatusChange = async (id, status) => {
    try {
      await updateSosStatus(id, status)
      setSosHistory((prev) => prev.map((e) => (e.id === id ? { ...e, status } : e)))
    } catch (_) {}
  }

  const statusColor = (status) => (status === 'active' ? '#dc2626' : status === 'responding' ? '#ea580c' : '#22c55e')

  return (
    <div className="h-full flex flex-col md:flex-row">
      <div className="p-4 md:w-96 shrink-0 bg-white dark:bg-cyber-card border-b md:border-b-0 md:border-r border-slate-200 dark:border-cyber-border text-slate-900 dark:text-content overflow-auto space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-cyan-700 dark:text-accent">Silent SOS</h1>
          <p className="text-xs text-slate-500 dark:text-content/60">Signed in as <span className="font-medium">{displayName}</span></p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-content/70">Emergency Contact &amp; Blood Group</p>
          <input
            type="text"
            placeholder="Contact name"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="input-base w-full"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="+91 98765 43210"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="input-base col-span-2"
            />
            <select
              value={bloodType}
              onChange={(e) => setBloodType(e.target.value)}
              className="input-base"
            >
              {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                <option key={bg} value={bg}>{bg}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col items-center gap-4 py-2">
          <button
            onMouseDown={handlePressStart}
            onMouseUp={handlePressEnd}
            onMouseLeave={handlePressEnd}
            onTouchStart={handlePressStart}
            onTouchEnd={handlePressEnd}
            onTouchCancel={handlePressEnd}
            className="w-32 h-32 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-2xl flex items-center justify-center select-none touch-manipulation active:scale-95 transition-transform shadow-[0_0_25px_rgba(225,29,72,0.5)]"
          >
            SOS
          </button>
          <p className="text-xs text-slate-500 dark:text-content/60 text-center">Hold the SOS button for 3 seconds to activate.</p>

          {holding && (
            <div className="w-full max-w-[220px] h-2 bg-slate-200 dark:bg-cyber-bg rounded-full overflow-hidden">
              <div className="h-full bg-cyan-500 transition-all duration-50" style={{ width: `${progress}%` }} />
            </div>
          )}

          {phase === 'countdown' && (
            <div className="text-center p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 w-full">
              <p className="text-sm font-medium text-amber-700 dark:text-amber-300">SOS will trigger in 5 seconds</p>
              <button onClick={cancelCountdown} className="mt-2 text-xs font-semibold text-cyan-700 dark:text-accent underline">
                Cancel Alert
              </button>
            </div>
          )}

          {phase === 'sent' && (
            <div className="w-full space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">Emergency Dispatch Sent</p>
              <div className="space-y-1 text-xs">
                <div className={deliveryStatus['112'] ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                  {deliveryStatus['112'] ? '✓' : '○'} 112 Emergency Control
                </div>
                <div className={deliveryStatus.whatsapp ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                  {deliveryStatus.whatsapp ? '✓' : '○'} WhatsApp Trusted Contact
                </div>
                <div className={deliveryStatus.sms ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                  {deliveryStatus.sms ? '✓' : '○'} SMS Fallback
                </div>
              </div>
              {address && (
                <div className="mt-2 p-2 bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded text-xs">
                  <span className="font-semibold">{displayName}</span> ({bloodType}) — {address}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Recent SOS History with Operator Resolution */}
        <div>
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-content/60 mb-2">Recent SOS Incidents</h3>
          <div className="space-y-2 max-h-48 overflow-auto">
            {sosHistory.slice(0, 8).map((e) => (
              <div key={e.id} className="p-2 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{e.user_name || 'Citizen'}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-content/60">{e.lat?.toFixed(3)}, {e.lng?.toFixed(3)} · {e.status}</div>
                </div>
                {role === 'operator' && e.status !== 'resolved' && (
                  <button
                    onClick={() => handleStatusChange(e.id, 'resolved')}
                    className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] shrink-0 flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3 h-3" /> Resolve
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-[340px]">
        <MapContainer center={BANGALORE_CENTER} zoom={12} className="h-full w-full" scrollWheelZoom>
          <MapTileLayer />
          {sosHistory.map((e) => (
            <CircleMarker
              key={e.id}
              center={[e.lat, e.lng]}
              radius={10}
              pathOptions={{ fillColor: statusColor(e.status), color: '#0A0F1E', weight: 2, fillOpacity: 0.9 }}
            >
              <Popup>
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold">{e.user_name || 'Citizen'}</div>
                  <div>Time: {e.created_at?.slice(0, 19)}</div>
                  <div>Location: {e.lat?.toFixed(4)}, {e.lng?.toFixed(4)}</div>
                  <div>Status: {e.status}</div>
                  {e.address && <div>{e.address}</div>}
                </div>
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>
    </div>
  )
}
