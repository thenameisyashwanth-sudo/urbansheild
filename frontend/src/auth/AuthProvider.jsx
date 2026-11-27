import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import { auth, googleProvider, getUserProfile, saveUserProfile } from '../firebase'
import { API_BASE } from '../config'

const AuthContext = createContext(null)
export const OP_TOKEN_KEY = 'urbanshield_op_token'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  const [operator, setOperator] = useState(null)
  const [operatorLoading, setOperatorLoading] = useState(true)

  // Citizen Firebase auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u)
      if (u) {
        try {
          const p = await getUserProfile(u.uid)
          setProfile(p)
        } catch {
          setProfile(null)
        }
      } else {
        setProfile(null)
      }
      setLoading(false)
    })
    return () => unsub()
  }, [])

  // Operator JWT verification on startup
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
      setProfile,
      loading,
      async signInWithGoogle() {
        return signInWithPopup(auth, googleProvider)
      },
      async signOut() {
        return signOut(auth)
      },
      async saveProfile(data) {
        if (!user?.uid) return
        await saveUserProfile(user.uid, data)
        setProfile(data)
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
        if (!r.ok) {
          throw new Error(data?.detail || 'Invalid operator credentials')
        }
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
