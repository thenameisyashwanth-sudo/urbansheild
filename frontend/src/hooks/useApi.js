import { useState, useEffect, useRef } from 'react'
import { API_BASE, getWsUrl } from '../config'
import { OP_TOKEN_KEY } from '../auth/AuthProvider'

const API = API_BASE

function opHeaders(extra = {}) {
  const token = localStorage.getItem(OP_TOKEN_KEY)
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra
}

export function useLiveStats() {
  const [stats, setStats] = useState({})
  useEffect(() => {
    let active = true
    const fetchStats = () => {
      fetch(`${API}/stats`)
        .then((r) => r.json())
        .then((d) => active && setStats(d))
        .catch(() => {})
    }
    fetchStats()
    const t = setInterval(fetchStats, 5000)
    return () => {
      active = false
      clearInterval(t)
    }
  }, [])
  return stats
}

export function useTrafficWebSocket(setTraffic) {
  const [wsStatus, setWsStatus] = useState('connecting')
  const pollRef = useRef(null)

  useEffect(() => {
    let unmounted = false
    let ws = null

    const stopPolling = () => {
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    }

    const startPolling = () => {
      if (pollRef.current || unmounted) return
      setWsStatus('polling')
      const poll = () =>
        fetch(`${API}/traffic`)
          .then((r) => r.json())
          .then((d) => !unmounted && setTraffic(d))
          .catch(() => {})
      poll()
      pollRef.current = setInterval(poll, 5000)
    }

    try {
      ws = new WebSocket(getWsUrl())
      ws.onopen = () => {
        if (unmounted) return
        stopPolling()
        setWsStatus('live')
      }
      ws.onmessage = (e) => {
        if (unmounted) return
        try {
          const data = JSON.parse(e.data)
          if (data.type === 'traffic') setTraffic(data.payload)
        } catch (_) {}
      }
      ws.onerror = () => {
        if (!unmounted) startPolling()
      }
      ws.onclose = () => {
        if (!unmounted) startPolling()
      }
    } catch (_) {
      startPolling()
    }

    return () => {
      unmounted = true
      stopPolling()
      if (ws && ws.readyState < 2) ws.close()
    }
  }, [setTraffic])

  return wsStatus
}

// ---------- Operator Protected Actions ----------
export async function setTrafficScenario(scenario) {
  const r = await fetch(`${API}/scenario`, {
    method: 'POST',
    headers: opHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scenario }),
  })
  if (!r.ok) throw new Error('Operator authorization required')
  return r.json()
}

export async function overrideSignal(segmentId, mode) {
  const r = await fetch(`${API}/signals/${segmentId}/override`, {
    method: 'POST',
    headers: opHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ mode }),
  })
  if (!r.ok) throw new Error('Failed to override signal')
  return r.json()
}

export async function reportRoadIncident(segmentId, kind = 'accident', severity = 'high', description = '') {
  const r = await fetch(`${API}/incidents/road`, {
    method: 'POST',
    headers: opHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ segment_id: segmentId, kind, severity, description: description || undefined }),
  })
  if (!r.ok) throw new Error('Operator authorization required')
  return r.json()
}

export async function approveCitizenHazard(incidentId, approve = true) {
  const r = await fetch(`${API}/incidents/road/${incidentId}/approve?approve=${approve}`, {
    method: 'POST',
    headers: opHeaders(),
  })
  return r.json()
}

export async function clearRoadIncident(segmentId) {
  const r = await fetch(`${API}/incidents/road/${segmentId}`, {
    method: 'DELETE',
    headers: opHeaders(),
  })
  return r.json()
}

export async function dispatchAmbulance(origin, dest, hospitalOrProviderName = null, vehicleNumber = null) {
  const body = {}
  if (origin) { body.origin_lat = origin.lat; body.origin_lng = origin.lng }
  if (dest) { body.dest_lat = dest.lat; body.dest_lng = dest.lng }
  if (hospitalOrProviderName) body.hospital_or_provider_name = hospitalOrProviderName
  if (vehicleNumber) body.vehicle_number = vehicleNumber
  const r = await fetch(`${API}/ambulance/dispatch`, {
    method: 'POST',
    headers: opHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })
  return r.json()
}

export async function resolveAmbulance(logId) {
  const r = await fetch(`${API}/ambulance/${logId}/resolve`, {
    method: 'POST',
    headers: opHeaders(),
  })
  return r.json()
}

export async function cctvVerifyAmbulance(logId, authentic = true) {
  const r = await fetch(`${API}/ambulance/${logId}/cctv-verify?authentic=${authentic}`, {
    method: 'POST',
    headers: opHeaders(),
  })
  return r.json()
}

export async function updateSosStatus(sosId, status = 'resolved') {
  const r = await fetch(`${API}/sos/${sosId}/resolve?status=${encodeURIComponent(status)}`, {
    method: 'POST',
    headers: opHeaders(),
  })
  return r.json()
}

export async function fetchOperatorCommandFeed() {
  const r = await fetch(`${API}/operator/command-feed`, {
    headers: opHeaders(),
  })
  if (!r.ok) throw new Error('Unauthorized')
  return r.json()
}

// ---------- Citizen Actions ----------
export async function reportCitizenHazard(segmentId, kind = 'accident', description = '', reportedBy = 'Citizen') {
  const r = await fetch(`${API}/hazards/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ segment_id: segmentId, kind, description: description || undefined, reported_by: reportedBy }),
  })
  return r.json()
}

export async function lookupCitizenByPhone(phone) {
  const r = await fetch(`${API}/citizen/lookup?phone=${encodeURIComponent(phone)}`)
  return r.json()
}

export async function triggerSOS(
  lat,
  lng,
  user_name = 'Citizen User',
  emergency_type = 'Personal Safety',
  contact_phone = null,
  contact_name = null,
  include_112 = true,
  user_uid = null,
  contact_email = null,
  address = null
) {
  const body = { lat, lng, user_name, emergency_type, include_112 }
  if (user_uid) body.user_uid = user_uid
  if (contact_phone) body.contact_phone = contact_phone
  if (contact_name) body.contact_name = contact_name
  if (contact_email) body.contact_email = contact_email
  if (address) body.address = address
  const r = await fetch(`${API}/sos/trigger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return r.json()
}

export async function fetchSosHistory(userUid = null) {
  const url = userUid ? `${API}/sos/history?user_uid=${encodeURIComponent(userUid)}` : `${API}/sos/history`
  const r = await fetch(url, { headers: opHeaders() })
  return r.json()
}

export async function reverseGeocode(lat, lng) {
  const r = await fetch(`${API}/geocode/reverse?lat=${lat}&lng=${lng}`)
  const d = await r.json()
  return d.address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`
}

export async function verifyAmbulanceVote(logId, lat, lng, vote, userId = 'anonymous') {
  const r = await fetch(`${API}/ambulance/verify-vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ambulance_log_id: logId, user_id: userId, lat, lng, vote }),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : data?.detail?.[0]?.msg || 'Failed to submit vote')
  return data
}

export async function getAmbulanceVerificationStatus(logId) {
  const r = await fetch(`${API}/ambulance/${logId}/verification-status`)
  return r.json()
}

export async function getRoute(originLat, originLng, destLat, destLng) {
  const r = await fetch(
    `${API}/safe-travel/route?origin_lat=${originLat}&origin_lng=${originLng}&dest_lat=${destLat}&dest_lng=${destLng}`,
    { method: 'POST' }
  )
  return r.json()
}

export async function reportDeviation(user_name, lat, lng, expected_route, contact_phone = null, contact_name = null, user_uid = null) {
  const body = { user_name, lat, lng, expected_route }
  if (user_uid) body.user_uid = user_uid
  if (contact_phone) body.contact_phone = contact_phone
  if (contact_name) body.contact_name = contact_name
  await fetch(`${API}/safe-travel/deviation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function fetchAnalyticsOverview(days = 7) {
  const r = await fetch(`${API}/analytics/overview?days=${days}`)
  return r.json()
}
