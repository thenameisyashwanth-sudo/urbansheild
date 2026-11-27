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
    <div className="min-h-screen bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content flex items-center justify-center p-6 relative overflow-hidden">
      {/* Subtle cyberpunk grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06] dark:opacity-[0.12]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #00f0ff 1px, transparent 1px), linear-gradient(to bottom, #00f0ff 1px, transparent 1px)',
          backgroundSize: '42px 42px',
        }}
      />

      <div className="relative w-full max-w-md bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded-2xl p-8 shadow-2xl dark:shadow-[0_0_40px_rgba(0,240,255,0.08)]">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent to-cyber-purple flex items-center justify-center text-white shadow-[0_0_20px_rgba(0,240,255,0.3)]">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-mono text-xl font-bold text-slate-900 dark:text-accent">Traffic Control Center</h1>
            <p className="text-xs font-mono text-slate-500 dark:text-content/60">Authorized Operator Access Only</p>
          </div>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-content/70 mb-1.5">
              Operator ID
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-content/50" />
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter operator ID"
                className="input-base w-full pl-11 pr-4 py-2.5 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-content/70 mb-1.5">
              Access Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-content/50" />
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter control center password"
                className="input-base w-full pl-11 pr-10 py-2.5 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-accent"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {err && (
            <div className="p-3 rounded-lg bg-danger/10 border border-danger/40 text-xs text-danger font-mono">
              {err}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-accent/15 border border-accent text-slate-900 dark:text-accent font-mono font-semibold text-sm hover:bg-accent/25 dark:shadow-[0_0_20px_rgba(0,240,255,0.18)] transition disabled:opacity-50"
          >
            {loading ? 'VERIFYING CREDENTIALS…' : 'ENTER COMMAND CENTER'}
          </button>
        </form>

        <div className="mt-4 p-3 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-[11px] font-mono space-y-1">
          <div className="flex items-center justify-between text-slate-700 dark:text-accent">
            <span>Demo / Reviewer Credentials</span>
            <button
              type="button"
              onClick={() => {
                setUsername(DEMO_OPERATOR_ID)
                setPassword(DEMO_OPERATOR_PASS)
                setErr('')
              }}
              className="underline hover:opacity-80"
            >
              Reset
            </button>
          </div>
          <div className="text-slate-600 dark:text-content/70">
            ID: <strong className="text-slate-900 dark:text-white">{DEMO_OPERATOR_ID}</strong> · Pass:{' '}
            <strong className="text-slate-900 dark:text-white">{DEMO_OPERATOR_PASS}</strong>
          </div>
          <div className="text-slate-400 dark:text-content/50">
            Only these authorized credentials are accepted by the backend RBAC check.
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-cyber-border flex items-center justify-between text-xs">
          <Link to="/" className="text-slate-600 dark:text-content/70 hover:text-accent flex items-center gap-1.5 font-mono">
            <ArrowLeft className="w-3.5 h-3.5" /> Citizen Portal
          </Link>
          <span className="font-mono text-slate-400 dark:text-content/40">RBAC Protected</span>
        </div>
      </div>
    </div>
  )
}
