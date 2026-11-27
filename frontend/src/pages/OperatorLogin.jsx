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
      {/* Subtle architectural grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04] dark:opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #22d3ee 1px, transparent 1px), linear-gradient(to bottom, #22d3ee 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <div className="relative w-full max-w-md bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded-2xl p-8 shadow-xl">
        <div className="flex items-center gap-3.5 mb-7">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-cyber-elevated border border-slate-200 dark:border-accent/30 flex items-center justify-center text-cyan-700 dark:text-accent">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Traffic Control Center
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Authorized operator access
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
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
                className="input-base w-full pl-11 pr-4 py-2.5 font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Access Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="input-base w-full pl-11 pr-10 py-2.5 font-mono text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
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
            className="w-full py-2.5 rounded-xl bg-cyan-700 hover:bg-cyan-600 dark:bg-accentDim dark:hover:bg-cyan-500 text-white font-display font-medium text-sm tracking-wide transition disabled:opacity-50"
          >
            {loading ? 'Verifying credentials…' : 'Sign in to Control Center'}
          </button>
        </form>

        <div className="mt-5 p-3 rounded-xl bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs space-y-1">
          <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 font-medium">
            <span>Demo reviewer access</span>
            <button
              type="button"
              onClick={() => {
                setUsername(DEMO_OPERATOR_ID)
                setPassword(DEMO_OPERATOR_PASS)
                setErr('')
              }}
              className="text-cyan-700 dark:text-accent hover:underline font-mono text-[11px]"
            >
              Reset
            </button>
          </div>
          <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
            ID: <span className="text-slate-900 dark:text-slate-200">{DEMO_OPERATOR_ID}</span> · Pass:{' '}
            <span className="text-slate-900 dark:text-slate-200">{DEMO_OPERATOR_PASS}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-500">
            Any other credentials are rejected by server RBAC.
          </p>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-cyber-border flex items-center justify-between text-xs">
          <Link to="/" className="text-slate-600 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-accent flex items-center gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5" /> Citizen Portal
          </Link>
          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">JWT · RBAC</span>
        </div>
      </div>
    </div>
  )
}
