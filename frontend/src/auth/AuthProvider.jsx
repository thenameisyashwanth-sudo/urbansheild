import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { API_BASE } from '../config'

const AuthContext = createContext(null)
export const OP_TOKEN_KEY = 'urbanshield_op_token'
export const CITIZEN_TOKEN_KEY = 'urbanshield_citizen_token'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  const [operator, setOperator] = useState(null)
  const [operatorLoading, setOperatorLoading] = useState(true)

  // Verify stored Citizen JWT session on startup
  useEffect(() => {
    const token = localStorage.getItem(CITIZEN_TOKEN_KEY)
    if (!token) {
      setLoading(false)
      return
    }
    fetch(`${API_BASE}/citizen/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setUser(d.user)
        setProfile(d.profile)
      })
      .catch(() => {
        localStorage.removeItem(CITIZEN_TOKEN_KEY)
        setUser(null)
        setProfile(null)
      })
      .finally(() => setLoading(false))
  }, [])

  // Verify stored Operator JWT session on startup
  useEffect(() => {
    const token = localStorage.getItem(OP_TOKEN_KEY)
    if (!token) {
      setOperatorLoading(false)
      return
    }
    fetch(`${API_BASE}/operator/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setOperator({ username: d.username, token }))
      .catch(() => {
        localStorage.removeItem(OP_TOKEN_KEY)
        setOperator(null)
      })
      .finally(() => setOperatorLoading(false))
  }, [])

  const value = useMemo(() => {
    return {
      // Citizen
      user,
      profile,
      loading,
      async sendCitizenOtp(email) {
        const r = await fetch(`${API_BASE}/citizen/send-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data?.detail || 'Failed to send verification code')
        return data
      },
      async citizenSignup(payload) {
        const r = await fetch(`${API_BASE}/citizen/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data?.detail || 'Sign up failed')
        localStorage.setItem(CITIZEN_TOKEN_KEY, data.access_token)
        setUser(data.user)
        setProfile(data.profile)
        return data
      },
      async citizenLogin(phone, password) {
        const r = await fetch(`${API_BASE}/citizen/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, password }),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data?.detail || 'Invalid mobile number or password')
        localStorage.setItem(CITIZEN_TOKEN_KEY, data.access_token)
        setUser(data.user)
        setProfile(data.profile)
        return data
      },
      signOut() {
        localStorage.removeItem(CITIZEN_TOKEN_KEY)
        setUser(null)
        setProfile(null)
      },

      // Operator
      operator,
      operatorLoading,
      async operatorLogin(username, password) {
        const r = await fetch(`${API_BASE}/operator/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data?.detail || 'Invalid operator credentials')
        localStorage.setItem(OP_TOKEN_KEY, data.access_token)
        setOperator({ username: data.username, token: data.access_token })
        return data
      },
      operatorLogout() {
        localStorage.removeItem(OP_TOKEN_KEY)
        setOperator(null)
      },
    }
  }, [user, profile, loading, operator, operatorLoading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
