import { useState } from 'react'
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
  User,
  X,
  Phone,
  Mail,
  MapPin,
  Calendar,
  CheckCircle2,
  Home,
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
  { path: '/', label: 'Live Traffic', shortLabel: 'Traffic', Icon: Activity },
  { path: '/safe-travel', label: 'Safe Travel', shortLabel: 'Travel', Icon: Navigation },
  { path: '/sos', label: 'Silent SOS', shortLabel: 'SOS', Icon: ShieldAlert },
]

const OPERATOR_NAV = [
  { path: '/operator', label: 'Traffic Command', shortLabel: 'Traffic', Icon: Activity, end: true },
  { path: '/operator/emergency', label: 'Emergency Corridor', shortLabel: 'Corridor', Icon: Ambulance },
  { path: '/operator/sos-queue', label: 'SOS & Safety Queue', shortLabel: 'SOS Queue', Icon: Siren },
  { path: '/operator/analytics', label: 'Traffic Analytics', shortLabel: 'Analytics', Icon: BarChart3 },
]

function ProfileModal({ open, onClose, mode, profile, user, operator, onSignOut }) {
  if (!open) return null
  const isOp = mode === 'operator'

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-cyber-card border-t sm:border border-slate-200 dark:border-cyber-border rounded-t-2xl sm:rounded-2xl p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-cyan-50 dark:bg-cyber-elevated border border-cyan-200 dark:border-accent/40 flex items-center justify-center font-display font-bold text-cyan-700 dark:text-accent">
              {(isOp ? operator?.username?.[0] : profile?.displayName?.[0] || 'U')?.toUpperCase()}
            </div>
            <div>
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
                {isOp ? `Operator: ${operator?.username}` : profile?.displayName || 'Citizen Profile'}
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {isOp ? 'Control Room Authority' : 'Verified Citizen Account'}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close profile"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-cyber-elevated"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!isOp && profile && (
          <div className="space-y-2.5 text-xs bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <Mail className="w-3.5 h-3.5" /> Email
              </span>
              <span className="font-mono text-slate-900 dark:text-slate-100 flex items-center gap-1.5 truncate">
                {profile.email || user?.email}
                <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <Phone className="w-3.5 h-3.5" /> Mobile
              </span>
              <span className="font-mono text-slate-900 dark:text-slate-100">{profile.phone}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <MapPin className="w-3.5 h-3.5" /> City
              </span>
              <span className="text-slate-900 dark:text-slate-100 font-medium">{profile.city}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <Calendar className="w-3.5 h-3.5" /> DOB / Age
              </span>
              <span className="font-mono text-slate-900 dark:text-slate-100">
                {profile.dob} {profile.age ? `(${profile.age} yrs)` : ''}
              </span>
            </div>
            {profile.address && (
              <div className="flex items-start justify-between gap-3 pt-1 border-t border-slate-200 dark:border-cyber-border">
                <span className="flex items-center gap-2 text-slate-500 dark:text-slate-400 shrink-0">
                  <Home className="w-3.5 h-3.5" /> Address
                </span>
                <span className="text-right text-slate-800 dark:text-slate-200">{profile.address}</span>
              </div>
            )}
          </div>
        )}

        <button
          onClick={() => {
            onClose()
            onSignOut()
          }}
          className="w-full py-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger font-medium text-sm flex items-center justify-center gap-2 hover:bg-danger/20 transition"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>
    </div>
  )
}

function PortalShell({ mode, navItems, stats, theme, setTheme, accountLabel, profile, user, operator, onSignOut, children }) {
  const isOp = mode === 'operator'
  const activeSosCount = stats.sos_active_count ?? 0
  const [profileOpen, setProfileOpen] = useState(false)

  return (
    <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content overflow-hidden">
      {/* Header */}
      <header className="flex items-center h-14 px-3 sm:px-4 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card shrink-0 gap-3">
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

        {/* Desktop Telemetry */}
        <div className="hidden lg:flex items-center gap-5 text-xs font-mono text-slate-500 dark:text-slate-400 ml-3">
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
            aria-label="Toggle theme"
            className="p-2 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-elevated hover:bg-slate-200 dark:hover:bg-cyber-border text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-cyber-border flex items-center gap-1.5 transition"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> : <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {/* Profile button (visible on BOTH mobile and desktop!) */}
          <button
            onClick={() => setProfileOpen(true)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-elevated hover:bg-slate-200 dark:hover:bg-cyber-border text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-cyber-border flex items-center gap-1.5 transition max-w-[150px]"
          >
            <User className="w-3.5 h-3.5 text-cyan-700 dark:text-accent shrink-0" />
            <span className="truncate">{accountLabel}</span>
          </button>
        </div>
      </header>

      {/* Mobile Compact Telemetry Strip */}
      <div className="lg:hidden flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-100/80 dark:bg-cyber-card/80 border-b border-slate-200 dark:border-cyber-border text-[11px] font-mono text-slate-600 dark:text-slate-400 shrink-0 overflow-x-auto whitespace-nowrap">
        <span>Veh: <strong className="text-slate-900 dark:text-slate-200">{stats.active_vehicles ?? '—'}</strong></span>
        <span>Load: <strong className="text-slate-900 dark:text-slate-200">{stats.avg_congestion_pct ?? '—'}%</strong></span>
        <span>Spd: <strong className="text-slate-900 dark:text-slate-200">{stats.avg_speed_kmh ?? '—'} km/h</strong></span>
        {stats.green_wave_active && <span className="text-emerald-700 dark:text-success">● Green Wave</span>}
        {(stats.active_incidents ?? 0) > 0 && <span className="text-amber-700 dark:text-warn">⚠ {stats.active_incidents} Inc</span>}
      </div>

      {/* Main Middle Area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Desktop Left Sidebar */}
        <aside className="hidden sm:flex w-56 bg-white dark:bg-cyber-card border-r border-slate-200 dark:border-cyber-border shrink-0 flex-col py-3">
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
              <span>{label}</span>
              {isOp && path === '/operator/sos-queue' && activeSosCount > 0 && (
                <span className="ml-auto px-1.5 py-0.5 rounded bg-danger/15 text-danger font-mono text-[10px] font-semibold">
                  {activeSosCount}
                </span>
              )}
            </NavLink>
          ))}

          <div className="mt-auto px-4 pt-3 border-t border-slate-200 dark:border-cyber-border space-y-2">
            <button
              onClick={() => setProfileOpen(true)}
              className="w-full text-left group"
            >
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate group-hover:text-accent transition">
                {accountLabel}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-500">
                {isOp ? 'Control Operator' : profile?.city || 'Citizen Account'}
              </div>
            </button>
          </div>
        </aside>

        <main className="flex-1 overflow-auto bg-slate-50 dark:bg-cyber-bg">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar (Full labels + thumb-friendly) */}
      <nav className="sm:hidden grid border-t border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card shrink-0" style={{ gridTemplateColumns: `repeat(${navItems.length + 1}, minmax(0, 1fr))` }}>
        {navItems.map(({ path, shortLabel, Icon, end }) => (
          <NavLink
            key={path}
            to={path}
            end={end}
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center py-2 px-1 text-[11px] font-medium transition-colors border-t-2 ${
                isActive
                  ? 'text-cyan-700 dark:text-accent border-cyan-600 dark:border-accent bg-cyan-50/50 dark:bg-cyber-elevated/60'
                  : 'text-slate-500 dark:text-slate-400 border-transparent'
              }`
            }
          >
            <div className="relative">
              <Icon className="w-4 h-4 mb-0.5" />
              {isOp && path === '/operator/sos-queue' && activeSosCount > 0 && (
                <span className="absolute -top-1 -right-2 w-2 h-2 rounded-full bg-danger animate-pulse" />
              )}
            </div>
            <span className="truncate max-w-full">{shortLabel}</span>
          </NavLink>
        ))}
        <button
          onClick={() => setProfileOpen(true)}
          className="flex flex-col items-center justify-center py-2 px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 border-t-2 border-transparent hover:text-slate-900 dark:hover:text-slate-200"
        >
          <User className="w-4 h-4 mb-0.5" />
          <span>Profile</span>
        </button>
      </nav>

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        mode={mode}
        profile={profile}
        user={user}
        operator={operator}
        onSignOut={onSignOut}
      />
    </div>
  )
}

function OperatorApp({ stats, theme, setTheme }) {
  const { operator, operatorLoading, operatorLogout } = useAuth()
  if (operatorLoading) {
    return (
      <div className="h-[100dvh] w-screen flex items-center justify-center bg-slate-50 dark:bg-cyber-bg font-mono text-sm text-slate-400">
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
      operator={operator}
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
      <div className="h-[100dvh] w-screen flex items-center justify-center bg-slate-50 dark:bg-cyber-bg font-mono text-sm text-slate-400">
        Loading UrbanShield…
      </div>
    )
  }
  if (!user || !profile) return <Login />

  return (
    <PortalShell
      mode="citizen"
      navItems={CITIZEN_NAV}
      stats={stats}
      theme={theme}
      setTheme={setTheme}
      accountLabel={profile?.displayName || user?.email}
      profile={profile}
      user={user}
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
