import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Shield,
  User,
  Mail,
  KeyRound,
  Lock,
  MapPin,
  Calendar,
  Home,
  Phone,
  Hash,
  Eye,
  EyeOff,
} from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import Globe3DDemo from '../components/ui/3d-globe-demo'

function calculateAge(dobStr) {
  if (!dobStr) return ''
  const dob = new Date(dobStr)
  if (Number.isNaN(dob.getTime())) return ''
  const today = new Date()
  let age = today.getFullYear() - dob.getFullYear()
  const monthDiff = today.getMonth() - dob.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1
  }
  return age >= 0 && age <= 120 ? age : ''
}

export default function Login() {
  const { sendCitizenOtp, citizenSignup, citizenLogin } = useAuth()
  const [tab, setTab] = useState('signin') // 'signin' | 'signup'
  const [err, setErr] = useState('')
  const [otpInfo, setOtpInfo] = useState(null) // { message, demo_otp }
  const [otpLoading, setOtpLoading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [showPass, setShowPass] = useState(false)

  // Sign In state
  const [loginPhone, setLoginPhone] = useState('')
  const [loginPassword, setLoginPassword] = useState('')

  // Sign Up state
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    otpCode: '',
    phone: '',
    city: '',
    dob: '',
    age: '',
    address: '',
    password: '',
    confirmPassword: '',
  })

  const todayIso = new Date().toISOString().split('T')[0]

  const updateForm = (key, value) => {
    setForm((f) => {
      if (key === 'dob') {
        return { ...f, dob: value, age: calculateAge(value) }
      }
      return { ...f, [key]: value }
    })
  }

  const handleSendOtp = async () => {
    setErr('')
    setOtpInfo(null)
    const email = form.email.trim()
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setErr('Enter a valid email address before requesting OTP.')
      return
    }
    setOtpLoading(true)
    try {
      const res = await sendCitizenOtp(email)
      setOtpInfo(res)
    } catch (ex) {
      setErr(ex?.message || 'Failed to send OTP')
    } finally {
      setOtpLoading(false)
    }
  }

  const handleSignIn = async (e) => {
    e.preventDefault()
    setErr('')
    const digits = loginPhone.replace(/\D/g, '')
    if (digits.length < 10) {
      setErr('Please enter your registered mobile number (at least 10 digits).')
      return
    }
    if (!loginPassword) {
      setErr('Password is required.')
      return
    }
    setLoading(true)
    try {
      await citizenLogin(loginPhone, loginPassword)
    } catch (ex) {
      setErr(ex?.message || 'Sign in failed')
    } finally {
      setLoading(false)
    }
  }

  const handleSignUp = async (e) => {
    e.preventDefault()
    setErr('')

    const displayName = form.displayName.trim()
    const email = form.email.trim()
    const otpCode = form.otpCode.trim()
    const phoneDigits = form.phone.replace(/\D/g, '')
    const city = form.city.trim()
    const computedAge = calculateAge(form.dob)

    if (!displayName) return setErr('Full Name is required.')
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setErr('Valid Email Address is required.')
    if (!otpCode || otpCode.length < 6) return setErr('Please send and enter the 6-digit Email OTP.')
    if (phoneDigits.length < 10) return setErr('Valid Mobile Number (at least 10 digits) is required.')
    if (!city) return setErr('City is required.')
    if (!form.dob || computedAge === '' || computedAge < 5) return setErr('Please enter a valid Date of Birth.')
    if (form.password.length < 6) return setErr('Password must be at least 6 characters.')
    if (form.password !== form.confirmPassword) return setErr('Passwords do not match.')

    setLoading(true)
    try {
      await citizenSignup({
        display_name: displayName,
        email,
        otp_code: otpCode,
        phone: form.phone.trim(),
        city,
        dob: form.dob,
        age: computedAge,
        address: form.address.trim(),
        password: form.password,
      })
    } catch (ex) {
      setErr(ex?.message || 'Sign up failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-cyber-bg text-slate-900 dark:text-content flex">
      {/* Left: 3D Globe */}
      <div className="hidden lg:flex flex-1 min-h-screen relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-r from-slate-50 via-transparent to-transparent dark:from-cyber-bg z-10 pointer-events-none" />
        <div className="w-full h-full opacity-90">
          <Globe3DDemo />
        </div>
        <div className="absolute right-0 top-0 bottom-0 w-px z-20 bg-gradient-to-b from-transparent via-slate-300 dark:via-cyber-border to-transparent" />
        <div className="absolute bottom-6 left-6 z-20 text-slate-500 dark:text-slate-400 text-xs font-mono tracking-wide">
          UrbanShield · Smart Traffic &amp; Citizen Safety
        </div>
      </div>

      {/* Right: Auth Card */}
      <div className="flex-1 flex flex-col justify-center items-center p-6 lg:p-10 max-w-xl mx-auto overflow-y-auto">
        <div className="w-full bg-white dark:bg-cyber-card border border-slate-200 dark:border-cyber-border rounded-2xl p-6 sm:p-8 shadow-xl">
          <div className="flex items-center gap-3.5 mb-6">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-cyber-elevated border border-slate-200 dark:border-accent/30 flex items-center justify-center text-cyan-700 dark:text-accent">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                UrbanShield
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Citizen Traffic &amp; Safety Portal
              </p>
            </div>
          </div>

          {/* Sign In / Sign Up Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-cyber-bg border border-slate-200 dark:border-cyber-border mb-6 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setTab('signin')
                setErr('')
              }}
              className={`py-2 rounded-lg transition ${
                tab === 'signin'
                  ? 'bg-white dark:bg-cyber-elevated text-slate-900 dark:text-accent shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('signup')
                setErr('')
              }}
              className={`py-2 rounded-lg transition ${
                tab === 'signup'
                  ? 'bg-white dark:bg-cyber-elevated text-slate-900 dark:text-accent shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              First-Time Sign Up
            </button>
          </div>

          {tab === 'signin' ? (
            <form onSubmit={handleSignIn} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Mobile Number
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                  <input
                    type="tel"
                    autoComplete="tel"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="input-base w-full pl-11 pr-4 py-2.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="input-base w-full pl-11 pr-10 py-2.5"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-cyan-700 hover:bg-cyan-600 dark:bg-accentDim dark:hover:bg-cyan-500 text-white font-display font-medium text-sm transition disabled:opacity-50"
              >
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignUp} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Full Name <span className="text-danger">*</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                  <input
                    value={form.displayName}
                    onChange={(e) => updateForm('displayName', e.target.value)}
                    placeholder="Your full name"
                    className="input-base w-full pl-11 pr-4 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Email Address <span className="text-danger">*</span>
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => updateForm('email', e.target.value)}
                      placeholder="you@example.com"
                      className="input-base w-full pl-11 pr-3 py-2"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={otpLoading}
                    className="px-3 py-2 rounded-lg border border-cyan-600/40 dark:border-accent/40 bg-cyan-50 dark:bg-cyber-elevated text-cyan-700 dark:text-accent text-xs font-mono font-medium hover:bg-cyan-100 dark:hover:bg-cyber-border shrink-0 disabled:opacity-50"
                  >
                    {otpLoading ? 'Sending…' : otpInfo ? 'Resend OTP' : 'Send OTP'}
                  </button>
                </div>
              </div>

              {otpInfo && (
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-cyber-bg border border-slate-200 dark:border-accent/30 text-xs space-y-1">
                  <div className="text-slate-700 dark:text-slate-300">{otpInfo.message}</div>
                  {otpInfo.demo_otp && (
                    <div className="font-mono text-cyan-700 dark:text-accent">
                      Verification Code: <strong>{otpInfo.demo_otp}</strong>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Email OTP <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type="text"
                      maxLength={6}
                      value={form.otpCode}
                      onChange={(e) => updateForm('otpCode', e.target.value)}
                      placeholder="6-digit OTP"
                      className="input-base w-full pl-11 pr-3 py-2 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Mobile Number <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => updateForm('phone', e.target.value)}
                      placeholder="+91 98765 43210"
                      className="input-base w-full pl-11 pr-3 py-2 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    City <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      value={form.city}
                      onChange={(e) => updateForm('city', e.target.value)}
                      placeholder="Bengaluru"
                      className="input-base w-full pl-9 pr-2 py-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    DOB <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type="date"
                      max={todayIso}
                      value={form.dob}
                      onChange={(e) => updateForm('dob', e.target.value)}
                      className="input-base w-full pl-9 pr-2 py-2 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Age (Auto)
                  </label>
                  <div className="relative">
                    <Hash className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      readOnly
                      tabIndex={-1}
                      value={form.age !== '' ? `${form.age} yrs` : ''}
                      placeholder="Auto"
                      className="input-base w-full pl-9 pr-2 py-2 opacity-75 cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Address <span className="text-slate-400">(Optional)</span>
                </label>
                <div className="relative">
                  <Home className="pointer-events-none absolute left-3.5 top-2.5 w-4 h-4 text-slate-400 dark:text-slate-500" />
                  <input
                    value={form.address}
                    onChange={(e) => updateForm('address', e.target.value)}
                    placeholder="Street, area, PIN"
                    className="input-base w-full pl-11 pr-4 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Set Password <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={form.password}
                      onChange={(e) => updateForm('password', e.target.value)}
                      placeholder="Min 6 chars"
                      className="input-base w-full pl-11 pr-3 py-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Confirm Password <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={form.confirmPassword}
                      onChange={(e) => updateForm('confirmPassword', e.target.value)}
                      placeholder="Re-enter"
                      className="input-base w-full pl-11 pr-3 py-2"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-cyan-700 hover:bg-cyan-600 dark:bg-accentDim dark:hover:bg-cyan-500 text-white font-display font-medium text-sm transition disabled:opacity-50 mt-2"
              >
                {loading ? 'Creating Account…' : 'Verify & Create Account'}
              </button>
            </form>
          )}

          {err && (
            <div className="mt-4 p-3 rounded-lg bg-danger/10 border border-danger/30 text-xs text-danger">
              {err}
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-slate-200 dark:border-cyber-border text-center">
            <Link
              to="/operator/login"
              className="text-xs font-mono text-slate-600 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-accent underline underline-offset-4"
            >
              Traffic Control Operator? Sign in to Command Center →
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
