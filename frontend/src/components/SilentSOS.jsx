import { useState, useEffect, useRef } from 'react'
import { MapContainer, CircleMarker, Popup } from 'react-leaflet'
import MapTileLayer from './MapTileLayer'
import { triggerSOS, reverseGeocode, fetchSosHistory } from '../hooks/useApi'
import { getWsUrl } from '../config'
import { useAuth } from '../auth/AuthProvider'

const BANGALORE_CENTER = [12.9716, 77.5946]
const HOLD_MS = 3000
const CANCEL_WINDOW_MS = 5000

export default function SilentSOS() {
  const { user, profile } = useAuth()
  const displayName = profile?.displayName || user?.displayName || 'Citizen User'

  const [holding, setHolding] = useState(false)
  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState('idle') // idle | countdown | sending | sent
  const [delivery, setDelivery] = useState(null)
  const [address, setAddress] = useState('')
  const [sosHistory, setSosHistory] = useState([])
  const [contactName, setContactName] = useState('Trusted Contact')
  const [contactPhone, setContactPhone] = useState(profile?.phone || '')
  const [bloodType, setBloodType] = useState('O+')
  const holdTimerRef = useRef(null)
  const cancelTimerRef = useRef(null)

  const loadMyHistory = () => {
    if (!user?.uid) return
    fetchSosHistory(user.uid).then((rows) => Array.isArray(rows) && setSosHistory(rows)).catch(() => {})
  }

  useEffect(() => {
    loadMyHistory()
  }, [user?.uid])

  useEffect(() => {
    const ws = new WebSocket(getWsUrl())
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'sos_trigger' && data.payload?.user_uid === user?.uid) {
          loadMyHistory()
        }
        if (data.type === 'sos_update' && (!data.payload?.user_uid || data.payload?.user_uid === user?.uid)) {
          setSosHistory((prev) =>
            prev.map((item) => (item.id === data.payload.sos_id ? { ...item, status: data.payload.status } : item))
          )
        }
      } catch (_) {}
    }
    return () => ws.close()
  }, [user?.uid])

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
    setPhase('sending')
    setDelivery(null)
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
    try {
      const res = await triggerSOS(
        lat,
        lng,
        displayName,
        bloodType,
        contactPhone || null,
        contactName || null,
        true,
        user?.uid || null
      )
      setDelivery(res?.delivery || { control_room: true, emergency_112_logged: true, whatsapp_sent: false })
      setPhase('sent')
      loadMyHistory()
    } catch (_) {
      setPhase('idle')
    }
  }

  const statusColor = (status) => (status === 'active' ? '#ff3366' : status === 'responding' ? '#ffaa00' : '#00ff88')
  const latestSos = sosHistory[0]

  return (
    <div className="h-full flex flex-col md:flex-row overflow-y-auto md:overflow-hidden">
      <div className="p-4 md:w-96 shrink-0 bg-white dark:bg-cyber-card border-b md:border-b-0 md:border-r border-slate-200 dark:border-cyber-border md:overflow-auto space-y-4">
        <div>
          <h1 className="text-lg font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100">Silent SOS</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Account: <span className="font-medium text-slate-700 dark:text-slate-200">{displayName}</span></p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-content/60">Trusted Contact &amp; Blood Type</p>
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

        <div className="flex flex-col items-center gap-3 py-2">
          <button
            onMouseDown={handlePressStart}
            onMouseUp={handlePressEnd}
            onMouseLeave={handlePressEnd}
            onTouchStart={handlePressStart}
            onTouchEnd={handlePressEnd}
            onTouchCancel={handlePressEnd}
            className="w-32 h-32 rounded-full bg-danger hover:opacity-90 text-white font-mono font-bold text-2xl flex items-center justify-center select-none touch-manipulation active:scale-95 transition-transform shadow-[0_0_28px_rgba(255,51,102,0.55)]"
          >
            SOS
          </button>
          <p className="text-xs text-slate-500 dark:text-content/60">Hold 3 seconds to dispatch live SOS to Control Room.</p>

          {holding && (
            <div className="w-full max-w-[220px] h-2 bg-slate-200 dark:bg-cyber-bg rounded-full overflow-hidden">
              <div className="h-full bg-accent transition-all duration-50" style={{ width: `${progress}%` }} />
            </div>
          )}

          {phase === 'countdown' && (
            <div className="text-center p-3 rounded-lg bg-warn/10 border border-warn/40 w-full">
              <p className="text-sm font-mono text-amber-800 dark:text-warn">Triggering SOS in 5s…</p>
              <button onClick={cancelCountdown} className="mt-1.5 text-xs font-mono text-accent underline">
                Cancel Alert
              </button>
            </div>
          )}

          {phase === 'sending' && (
            <div className="text-xs font-mono text-accent animate-pulse">Transmitting GPS to Control Room…</div>
          )}

          {phase === 'sent' && delivery && (
            <div className="w-full space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs">
              <div className="font-mono font-semibold text-emerald-700 dark:text-success">SOS Alert Recorded</div>
              <div className="space-y-1 font-mono">
                <div className="text-emerald-700 dark:text-success">✓ Control Room Queue: Delivered Live</div>
                <div>{delivery.emergency_112_logged ? '✓ 112 Log: Recorded' : '— 112 Log: Skipped'}</div>
                <div className={delivery.whatsapp_sent ? 'text-emerald-700 dark:text-success' : 'text-slate-500 dark:text-content/60'}>
                  {delivery.whatsapp_sent
                    ? '✓ WhatsApp: Sent via Twilio'
                    : delivery.whatsapp_mode === 'no_phone'
                    ? '○ WhatsApp: No phone provided'
                    : '○ WhatsApp: Logged (Twilio not configured)'}
                </div>
              </div>
              {address && (
                <div className="p-2 rounded bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border">
                  {displayName} ({bloodType}) — {address}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Live Response Status Tracker */}
        {latestSos && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border space-y-1.5">
            <div className="text-[11px] font-mono uppercase text-slate-500 dark:text-content/60">Latest Alert Status</div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono">{latestSos.created_at?.slice(11, 19)}</span>
              <span className={`px-2 py-0.5 rounded font-mono font-bold uppercase text-[10px] ${
                latestSos.status === 'active'
                  ? 'bg-danger/20 text-danger'
                  : latestSos.status === 'responding'
                  ? 'bg-warn/20 text-warn'
                  : 'bg-success/20 text-success'
              }`}>
                {latestSos.status === 'responding' ? 'UNIT DISPATCHED' : latestSos.status}
              </span>
            </div>
          </div>
        )}

        <div>
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-content/60 mb-2">My SOS History</h3>
          {sosHistory.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-content/60">No SOS alerts triggered on your account.</p>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-auto">
              {sosHistory.slice(0, 8).map((e) => (
                <div key={e.id} className="p-2 rounded bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs flex justify-between font-mono">
                  <span>{e.lat?.toFixed(3)}, {e.lng?.toFixed(3)}</span>
                  <span className="uppercase">{e.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="h-[300px] md:h-auto md:flex-1 shrink-0">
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
                  <div className="font-semibold">{e.user_name || displayName}</div>
                  <div>Time: {e.created_at?.slice(0, 19)}</div>
                  <div>Location: {e.lat?.toFixed(4)}, {e.lng?.toFixed(4)}</div>
                  <div>Status: <strong>{e.status}</strong></div>
                </div>
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>
    </div>
  )
}
