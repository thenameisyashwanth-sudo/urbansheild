import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Shield, Lock, UserCheck, ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'

const DEMO_OPERATOR_ID = 'operator'
const DEMO_OPERATOR_PASS = 'UrbanShield@2026'

export default function OperatorLogin() {
  const { operator, operatorLogin } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState(DEMO_OPERATOR_ID)
  const [password, setPassword] = useState(DEMO_OPERATOR_PASS)
  const [showPass, setShowPass] = useState(false)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  if (operator) return <Navigate to="/operator" replace />

  const onSubmit = async (e) => {
    e.preventDefault()
    setErr('')
    if (!username.trim() || !password) {
      setErr('Operator ID and password are required.')
      return
    }
    setLoading(true)
    try {
      await operatorLogin(username.trim(), password)
      navigate('/operator', { replace: true })
    } catch (ex) {
      setErr(ex?.message || 'Authentication failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded-2xl p-8 shadow-xl">
        <div className="flex items-center gap-3.5 mb-7">
          <div className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyber-elevated border border-cyan-200 dark:border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-accent">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Traffic Control Center
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Operator sign in
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Operator ID
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter operator ID"
                className="input-base w-full pl-11 pr-4 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="input-base w-full pl-11 pr-10 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {err && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-xs text-danger">
              {err}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-sm transition disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in to Control Center'}
          </button>
        </form>

        <div className="mt-5 p-3.5 rounded-xl bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs space-y-1">
          <div className="flex items-center justify-between text-slate-700 dark:text-slate-200 font-medium">
            <span>Demo reviewer credentials</span>
            <button
              type="button"
              onClick={() => {
                setUsername(DEMO_OPERATOR_ID)
                setPassword(DEMO_OPERATOR_PASS)
                setErr('')
              }}
              className="text-cyan-600 dark:text-accent hover:underline font-medium"
            >
              Reset
            </button>
          </div>
          <div className="text-slate-600 dark:text-slate-400">
            ID: <span className="font-semibold text-slate-900 dark:text-slate-100">{DEMO_OPERATOR_ID}</span> · Password:{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">{DEMO_OPERATOR_PASS}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-500">
            Other credentials are rejected by server authentication.
          </p>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-cyber-border flex items-center justify-between text-xs">
          <Link to="/" className="text-slate-600 dark:text-slate-400 hover:text-cyan-600 dark:hover:text-accent flex items-center gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Citizen Portal
          </Link>
        </div>
      </div>
    </div>
  )
}
