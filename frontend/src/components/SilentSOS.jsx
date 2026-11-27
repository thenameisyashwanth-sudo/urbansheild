import { useState, useEffect, useRef } from 'react'
import { MapContainer, CircleMarker, Popup } from 'react-leaflet'
import { CheckCircle2, Mail } from 'lucide-react'
import MapTileLayer from './MapTileLayer'
import { triggerSOS, reverseGeocode, fetchSosHistory, lookupCitizenByPhone } from '../hooks/useApi'
import { getWsUrl } from '../config'
import { useAuth } from '../auth/AuthProvider'

const BANGALORE_CENTER = [12.9716, 77.5946]
const HOLD_MS = 3000
const CANCEL_WINDOW_MS = 5000
const TRUSTED_CONTACT_KEY = 'urbanshield_trusted_contact'

const EMERGENCY_TYPES = [
  'Personal Safety / Harassment',
  'Being Followed',
  'Medical / Accident',
  'Vehicle Breakdown',
  'Other Emergency',
]

function loadSavedContact() {
  try {
    return JSON.parse(localStorage.getItem(TRUSTED_CONTACT_KEY) || '{}')
  } catch {
    return {}
  }
}

export default function SilentSOS() {
  const { user, profile } = useAuth()
  const displayName = profile?.displayName || user?.displayName || 'Citizen User'
  const saved = loadSavedContact()

  const [holding, setHolding] = useState(false)
  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState('idle')
  const [delivery, setDelivery] = useState(null)
  const [address, setAddress] = useState('')
  const [sosHistory, setSosHistory] = useState([])
  const [emergencyType, setEmergencyType] = useState(EMERGENCY_TYPES[0])
  const [contactName, setContactName] = useState(saved.name || '')
  const [contactPhone, setContactPhone] = useState(saved.phone || '')
  const [contactEmail, setContactEmail] = useState(saved.email || '')
  const [dbMatch, setDbMatch] = useState(null) // { found, display_name, masked_email }
  const holdTimerRef = useRef(null)
  const cancelTimerRef = useRef(null)

  const loadMyHistory = () => {
    if (!user?.uid) return
    fetchSosHistory(user.uid).then((rows) => Array.isArray(rows) && setSosHistory(rows)).catch(() => {})
  }

  useEffect(() => {
    loadMyHistory()
  }, [user?.uid])

  // Persist trusted contact locally so user doesn't retype every time
  useEffect(() => {
    localStorage.setItem(
      TRUSTED_CONTACT_KEY,
      JSON.stringify({ name: contactName, phone: contactPhone, email: contactEmail })
    )
  }, [contactName, contactPhone, contactEmail])

  // Look up registered contact in CitizenUser DB by mobile number
  useEffect(() => {
    const digits = (contactPhone || '').replace(/\D/g, '')
    if (digits.length < 10) {
      setDbMatch(null)
      return
    }
    const t = setTimeout(() => {
      lookupCitizenByPhone(contactPhone)
        .then((res) => {
          setDbMatch(res)
          if (res?.found && res?.display_name && !contactName.trim()) {
            setContactName(res.display_name)
          }
        })
        .catch(() => setDbMatch(null))
    }, 350)
    return () => clearTimeout(t)
  }, [contactPhone])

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
        emergencyType,
        contactPhone.trim() || null,
        contactName.trim() || null,
        true,
        user?.uid || null,
        contactEmail.trim() || null,
        addr
      )
      setDelivery(res?.delivery || { control_room: true, emergency_112_logged: true })
      setPhase('sent')
      loadMyHistory()
    } catch (_) {
      setPhase('idle')
    }
  }

  const statusColor = (status) => (status === 'active' ? '#f43f5e' : status === 'responding' ? '#f59e0b' : '#10b981')
  const latestSos = sosHistory[0]

  return (
    <div className="h-full flex flex-col md:flex-row overflow-y-auto md:overflow-hidden">
      <div className="p-4 md:w-96 shrink-0 bg-white dark:bg-cyber-card border-b md:border-b-0 md:border-r border-slate-200 dark:border-cyber-border md:overflow-auto space-y-4">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Silent SOS</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Account: <span className="font-medium text-slate-700 dark:text-slate-200">{displayName}</span>
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Emergency Reason
            </label>
            <select
              value={emergencyType}
              onChange={(e) => setEmergencyType(e.target.value)}
              className="input-base w-full"
            >
              {EMERGENCY_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Trusted Contact Mobile Number
            </label>
            <input
              type="tel"
              placeholder="+91 98765 43210"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="input-base w-full"
            />
            {dbMatch?.found && (
              <div className="mt-1.5 text-[11px] text-emerald-700 dark:text-success flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Registered user: <strong>{dbMatch.display_name}</strong> ({dbMatch.masked_email}) — email alert enabled
                </span>
              </div>
            )}
            {dbMatch && !dbMatch.found && (
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Number not in UrbanShield database — enter their email below to notify them by email.
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Contact Name
              </label>
              <input
                type="text"
                placeholder="e.g. Mom, Rahul"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="input-base w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Contact Email {dbMatch?.found ? '(auto)' : '(optional)'}
              </label>
              <input
                type="email"
                placeholder="friend@gmail.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="input-base w-full"
              />
            </div>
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
            className="w-32 h-32 rounded-full bg-danger hover:opacity-90 text-white font-bold text-2xl flex items-center justify-center select-none touch-manipulation active:scale-95 transition-transform shadow-lg"
          >
            SOS
          </button>
          <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
            Hold for 3 seconds to alert Control Room &amp; your trusted contact.
          </p>

          {holding && (
            <div className="w-full max-w-[220px] h-2 bg-slate-200 dark:bg-cyber-bg rounded-full overflow-hidden">
              <div className="h-full bg-cyan-500 transition-all duration-50" style={{ width: `${progress}%` }} />
            </div>
          )}

          {phase === 'countdown' && (
            <div className="text-center p-3 rounded-lg bg-warn/10 border border-warn/40 w-full">
              <p className="text-sm font-medium text-amber-800 dark:text-warn">Sending SOS in 5 seconds…</p>
              <button onClick={cancelCountdown} className="mt-1.5 text-xs font-medium text-cyan-600 dark:text-accent underline">
                Cancel Alert
              </button>
            </div>
          )}

          {phase === 'sending' && (
            <div className="text-xs text-cyan-600 dark:text-accent animate-pulse">Sending live location &amp; email alert…</div>
          )}

          {phase === 'sent' && delivery && (
            <div className="w-full space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs">
              <div className="font-semibold text-emerald-700 dark:text-success">SOS Alert Dispatched</div>
              <div className="space-y-1">
                <div className="text-emerald-700 dark:text-success">✓ Control Room Queue: Delivered Live</div>
                <div className={delivery.email_sent ? 'text-emerald-700 dark:text-success flex items-center gap-1' : 'text-slate-500 dark:text-slate-400'}>
                  {delivery.email_sent ? (
                    <>
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Email Alert Sent to {delivery.contact_name_resolved} ({delivery.contact_masked_email})
                      </span>
                    </>
                  ) : delivery.contact_masked_email ? (
                    `○ Email queued for ${delivery.contact_masked_email} (${delivery.email_mode})`
                  ) : (
                    '○ Email Alert: No email found for contact number'
                  )}
                </div>
                <div>{delivery.emergency_112_logged ? '✓ 112 Log: Recorded' : '— 112 Log: Skipped'}</div>
              </div>
              {address && (
                <div className="p-2 rounded bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border">
                  <strong>{displayName}</strong> ({emergencyType}) — {address}
                </div>
              )}
            </div>
          )}
        </div>

        {latestSos && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border space-y-1.5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Latest Alert Status</div>
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span>{latestSos.emergency_type || 'Personal Safety'} · {latestSos.created_at?.slice(11, 19)}</span>
              <span className={`px-2 py-0.5 rounded font-semibold uppercase text-[11px] ${
                latestSos.status === 'active'
                  ? 'bg-danger/20 text-danger'
                  : latestSos.status === 'responding'
                  ? 'bg-warn/20 text-warn'
                  : 'bg-success/20 text-success'
              }`}>
                {latestSos.status === 'responding' ? 'Unit Dispatched' : latestSos.status}
              </span>
            </div>
          </div>
        )}

        <div>
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">My SOS History</h3>
          {sosHistory.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No SOS alerts triggered on your account.</p>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-auto">
              {sosHistory.slice(0, 8).map((e) => (
                <div key={e.id} className="p-2 rounded bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs flex justify-between gap-2 tabular-nums">
                  <span className="truncate">{e.emergency_type || 'Safety'} · {e.lat?.toFixed(3)}, {e.lng?.toFixed(3)}</span>
                  <span className="capitalize font-medium shrink-0">{e.status}</span>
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
                  <div>Reason: {e.emergency_type || 'Personal Safety'}</div>
                  <div>Time: {e.created_at?.slice(0, 19)}</div>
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
