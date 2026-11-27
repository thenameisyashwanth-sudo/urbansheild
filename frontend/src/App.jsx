import { Routes, Route, NavLink, Navigate } from 'react-router-dom'
import {
  Activity,
  Ambulance,
  ShieldAlert,
  Navigation,
  BarChart3,
  Siren,
  Sun,
  Moon,
  LogOut,
  Radio,
  AlertTriangle,
  Shield,
} from 'lucide-react'
import TrafficMap from './components/TrafficMap'
import EmergencyCorridor from './components/EmergencyCorridor'
import SilentSOS from './components/SilentSOS'
import SafeTravel from './components/SafeTravel'
import CityPlanner from './components/CityPlanner'
import OperatorSOSQueue from './components/OperatorSOSQueue'
import { useLiveStats } from './hooks/useApi'
import { useAuth } from './auth/AuthProvider'
import { useTheme } from './hooks/useTheme'
import Login from './pages/Login'
import OperatorLogin from './pages/OperatorLogin'

const CITIZEN_NAV = [
  { path: '/', label: 'Live Traffic', Icon: Activity },
  { path: '/safe-travel', label: 'Safe Travel', Icon: Navigation },
  { path: '/sos', label: 'Silent SOS', Icon: ShieldAlert },
]

const OPERATOR_NAV = [
  { path: '/operator', label: 'Traffic Command', Icon: Activity, end: true },
  { path: '/operator/emergency', label: 'Emergency Corridor', Icon: Ambulance },
  { path: '/operator/sos-queue', label: 'SOS & Safety Queue', Icon: Siren },
  { path: '/operator/analytics', label: 'Traffic Analytics', Icon: BarChart3 },
]

function PortalShell({ mode, navItems, stats, theme, setTheme, accountLabel, onSignOut, children }) {
  const isOp = mode === 'operator'
  const activeSosCount = stats.sos_active_count ?? 0

  return (
    <div className="flex flex-col h-screen bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content overflow-hidden">
      {/* Sleek Cyberpunk Command Header */}
      <header className="flex items-center h-14 px-4 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card shrink-0 gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-cyber-elevated border border-slate-200 dark:border-accent/30 flex items-center justify-center text-cyan-700 dark:text-accent">
            <Shield className="w-4 h-4" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100">
              UrbanShield
            </span>
            {isOp && (
              <span className="text-[10px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded bg-slate-100 dark:bg-cyber-elevated border border-slate-200 dark:border-cyber-border text-slate-600 dark:text-accent">
                Control
              </span>
            )}
          </div>
        </div>

        <div className="hidden md:flex items-center gap-5 text-xs font-mono text-slate-500 dark:text-slate-400 ml-3">
          <span>Vehicles <strong className="text-slate-900 dark:text-slate-100 font-medium">{stats.active_vehicles ?? '—'}</strong></span>
          <span>Load <strong className="text-slate-900 dark:text-slate-100 font-medium">{stats.avg_congestion_pct ?? '—'}%</strong></span>
          <span>Avg Speed <strong className="text-slate-900 dark:text-slate-100 font-medium">{stats.avg_speed_kmh ?? '—'} km/h</strong></span>
          {stats.green_wave_active && (
            <span className="text-emerald-700 dark:text-success flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 animate-pulse" /> Green Wave
            </span>
          )}
          {isOp && activeSosCount > 0 && (
            <NavLink to="/operator/sos-queue" className="text-danger flex items-center gap-1 font-medium">
              <Siren className="w-3.5 h-3.5 animate-pulse" /> {activeSosCount} Active SOS
            </NavLink>
          )}
          {(stats.active_incidents ?? 0) > 0 && (
            <span className="text-amber-700 dark:text-warn flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> {stats.active_incidents} Incident
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-elevated hover:bg-slate-200 dark:hover:bg-cyber-border text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-cyber-border flex items-center gap-1.5 transition"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button
            onClick={onSignOut}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-elevated hover:bg-slate-200 dark:hover:bg-cyber-border text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-cyber-border flex items-center gap-1.5 transition"
            title={accountLabel}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-16 sm:w-56 bg-white dark:bg-cyber-card border-r border-slate-200 dark:border-cyber-border shrink-0 flex flex-col py-3">
          {navItems.map(({ path, label, Icon, end }) => (
            <NavLink
              key={path}
              to={path}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors border-l-2 ${
                  isActive
                    ? 'bg-cyan-50 dark:bg-cyber-elevated text-cyan-700 dark:text-accent border-cyan-600 dark:border-accent font-medium'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-cyber-elevated/60 hover:text-slate-900 dark:hover:text-slate-200'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{label}</span>
              {isOp && path === '/operator/sos-queue' && activeSosCount > 0 && (
                <span className="ml-auto hidden sm:inline-block px-1.5 py-0.5 rounded bg-danger/15 text-danger font-mono text-[10px] font-semibold">
                  {activeSosCount}
                </span>
              )}
            </NavLink>
          ))}

          <div className="mt-auto px-4 pt-3 border-t border-slate-200 dark:border-cyber-border hidden sm:block">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{accountLabel}</div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-500">
              {isOp ? 'Control Operator' : 'Citizen Account'}
            </div>
          </div>
        </aside>

        <main className="flex-1 overflow-auto bg-slate-50 dark:bg-cyber-bg">{children}</main>
      </div>
    </div>
  )
}

function OperatorApp({ stats, theme, setTheme }) {
  const { operator, operatorLoading, operatorLogout } = useAuth()
  if (operatorLoading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-cyber-bg font-mono text-sm text-slate-400">
        Verifying operator session…
      </div>
    )
  }
  if (!operator) return <Navigate to="/operator/login" replace />

  return (
    <PortalShell
      mode="operator"
      navItems={OPERATOR_NAV}
      stats={stats}
      theme={theme}
      setTheme={setTheme}
      accountLabel={operator.username}
      onSignOut={operatorLogout}
    >
      <Routes>
        <Route path="/" element={<TrafficMap mode="operator" />} />
        <Route path="/emergency" element={<EmergencyCorridor mode="operator" />} />
        <Route path="/sos-queue" element={<OperatorSOSQueue />} />
        <Route path="/analytics" element={<CityPlanner />} />
        <Route path="*" element={<Navigate to="/operator" replace />} />
      </Routes>
    </PortalShell>
  )
}

function CitizenApp({ stats, theme, setTheme }) {
  const { user, profile, loading, signOut } = useAuth()
  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-cyber-bg font-mono text-sm text-slate-400">
        Loading UrbanShield…
      </div>
    )
  }
  const isProfileComplete = Boolean(
    profile?.displayName?.trim() &&
    profile?.city?.trim() &&
    profile?.dob?.trim() &&
    profile?.phone?.trim()
  )
  if (!user || !isProfileComplete) return <Login />

  return (
    <PortalShell
      mode="citizen"
      navItems={CITIZEN_NAV}
      stats={stats}
      theme={theme}
      setTheme={setTheme}
      accountLabel={profile?.displayName || user?.email}
      onSignOut={signOut}
    >
      <Routes>
        <Route path="/" element={<TrafficMap mode="citizen" />} />
        <Route path="/safe-travel" element={<SafeTravel />} />
        <Route path="/sos" element={<SilentSOS />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </PortalShell>
  )
}

export default function App() {
  const stats = useLiveStats()
  const { theme, setTheme } = useTheme()

  return (
    <Routes>
      <Route path="/operator/login" element={<OperatorLogin />} />
      <Route path="/operator/*" element={<OperatorApp stats={stats} theme={theme} setTheme={setTheme} />} />
      <Route path="/*" element={<CitizenApp stats={stats} theme={theme} setTheme={setTheme} />} />
    </Routes>
  )
}
