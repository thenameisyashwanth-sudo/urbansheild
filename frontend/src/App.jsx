import { useState } from 'react'
import { Routes, Route, NavLink } from 'react-router-dom'
import {
  Activity,
  Ambulance,
  ShieldAlert,
  Navigation,
  BarChart3,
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
import { useLiveStats, setTrafficScenario } from './hooks/useApi'
import { useAuth } from './auth/AuthProvider'
import { useTheme } from './hooks/useTheme'
import Login from './pages/Login'

const NAV = [
  { path: '/', label: 'Traffic Intelligence', Icon: Activity },
  { path: '/emergency', label: 'Emergency Corridor', Icon: Ambulance },
  { path: '/sos', label: 'Silent SOS', Icon: ShieldAlert },
  { path: '/safe-travel', label: 'Safe Travel', Icon: Navigation },
  { path: '/planner', label: 'Traffic Analytics', Icon: BarChart3 },
]

export default function App() {
  const stats = useLiveStats()
  const [role, setRole] = useState('operator') // 'operator' | 'citizen'
  const [scenario, setScenario] = useState('normal')
  const { user, profile, loading, signOut } = useAuth()
  const { theme, setTheme } = useTheme()

  const handleScenarioChange = async (next) => {
    setScenario(next)
    try {
      await setTrafficScenario(next)
    } catch (_) {}
  }

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content">
        <div className="text-sm font-mono opacity-80 text-cyan-600 dark:text-accent animate-pulse">Loading UrbanShield…</div>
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

  const activeScenario = stats.scenario || scenario

  return (
    <div className="flex flex-col h-screen bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content overflow-hidden">
      {/* Top Command Header */}
      <header className="flex items-center min-h-14 px-4 py-2 border-b border-slate-200 dark:border-cyber-border bg-white dark:bg-cyber-card shrink-0 gap-3 flex-wrap dark:shadow-[0_0_20px_rgba(0,240,255,0.08)]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-500 to-violet-600 flex items-center justify-center text-white font-bold text-sm shadow-md">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <span className="font-mono font-bold text-slate-900 dark:text-accent block leading-tight">UrbanShield</span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-content/50">Smart Traffic &amp; Safety</span>
          </div>
        </div>

        {/* Live Telemetry Pills */}
        <div className="hidden xl:flex items-center gap-4 text-xs ml-2 text-slate-600 dark:text-content/80">
          <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
            Vehicles: <strong className="font-mono text-slate-900 dark:text-white">{stats.active_vehicles ?? '—'}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
            Congestion: <strong className="font-mono text-slate-900 dark:text-white">{stats.avg_congestion_pct ?? '—'}%</strong>
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
            Avg Speed: <strong className="font-mono text-slate-900 dark:text-white">{stats.avg_speed_kmh ?? '—'} km/h</strong>
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border">
            SOS Today: <strong className="font-mono text-rose-600 dark:text-rose-400">{stats.sos_alerts_today ?? '0'}</strong>
          </span>
          {stats.green_wave_active && (
            <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-mono flex items-center gap-1.5 animate-pulse">
              <Radio className="w-3.5 h-3.5" /> GREEN WAVE ACTIVE
            </span>
          )}
          {(stats.active_incidents ?? 0) > 0 && (
            <span className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-mono flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> {stats.active_incidents} Incident{stats.active_incidents > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* Right Controls */}
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          {/* Role Switcher */}
          <div className="flex items-center rounded-lg p-0.5 bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-xs">
            <button
              onClick={() => setRole('operator')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition ${
                role === 'operator'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-content/70 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Control Center
            </button>
            <button
              onClick={() => setRole('citizen')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition ${
                role === 'citizen'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-content/70 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Citizen View
            </button>
          </div>

          {/* Traffic Scenario Selector */}
          <select
            aria-label="Traffic scenario"
            value={activeScenario}
            onChange={(e) => handleScenarioChange(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border text-slate-800 dark:text-content cursor-pointer"
          >
            <option value="normal">Scenario: Normal</option>
            <option value="peak_hour">Scenario: Peak Hour</option>
            <option value="monsoon">Scenario: Monsoon</option>
          </select>

          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-border/50 hover:bg-slate-200 dark:hover:bg-cyber-border text-slate-700 dark:text-accent border border-slate-200 dark:border-cyber-border/50 flex items-center gap-1.5"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            onClick={signOut}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-cyber-border/50 hover:bg-slate-200 dark:hover:bg-cyber-border text-slate-700 dark:text-content border border-slate-200 dark:border-cyber-border/50 flex items-center gap-1.5"
            title={user?.email || 'Sign out'}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="w-16 sm:w-56 bg-white dark:bg-cyber-card border-r border-slate-200 dark:border-cyber-border shrink-0 flex flex-col py-3">
          {NAV.map(({ path, label, Icon }) => (
            <NavLink
              key={path}
              to={path}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 text-sm font-medium transition-all border-l-2 ${
                  isActive
                    ? 'bg-cyan-500/10 text-cyan-700 dark:text-accent border-cyan-600 dark:border-accent'
                    : 'border-transparent text-slate-600 dark:text-content/80 hover:bg-slate-100 dark:hover:bg-cyber-border/30 hover:text-slate-900 dark:hover:text-content'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{label}</span>
            </NavLink>
          ))}

          <div className="mt-auto px-4 pt-3 border-t border-slate-200 dark:border-cyber-border hidden sm:block">
            <div className="text-xs font-medium text-slate-800 dark:text-content truncate">{profile?.displayName || user?.email}</div>
            <div className="text-[11px] text-slate-500 dark:text-content/50 font-mono">
              {role === 'operator' ? 'Operator Mode' : 'Citizen Mode'}
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-auto bg-slate-50 dark:bg-cyber-bg">
          <Routes>
            <Route path="/" element={<TrafficMap role={role} />} />
            <Route path="/emergency" element={<EmergencyCorridor role={role} />} />
            <Route path="/sos" element={<SilentSOS role={role} />} />
            <Route path="/safe-travel" element={<SafeTravel role={role} />} />
            <Route path="/planner" element={<CityPlanner role={role} />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}
