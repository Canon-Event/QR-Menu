'use client'

import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { IconArrowRight } from '@/components/marketing/Icons'
import { dashboardReturnPath } from '@/lib/auth-redirect'
import '@/components/marketing/marketing-font.css'
import './login.css'

const themeStorageKey = 'wiit-home-theme'
const initialThemeScript = `try{if(localStorage.getItem('${themeStorageKey}')==='light')document.getElementById('wiit-auth-page').dataset.theme='light'}catch{}`

export default function LoginPage() {
  const router = useRouter()
  const pageRef = useRef<HTMLElement>(null)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useLayoutEffect(() => {
    const page = pageRef.current
    if (!page) return
    const syncTheme = () => {
      let preference: string | null = null
      try { preference = localStorage.getItem(themeStorageKey) } catch { /* Use the default theme. */ }
      page.dataset.theme = preference === 'light' ? 'light' : 'dark'
    }
    function onStorage(event: StorageEvent) {
      if (event.key === themeStorageKey || event.key === null) syncTheme()
    }
    syncTheme()
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    if (!cooldown) return
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  async function sendCode(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    const response = await fetch('/api/auth/request-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) })
    setBusy(false)
    if (!response.ok) {
      setError((await response.json().catch(() => null))?.error || 'Unable to process your request.')
      return
    }
    setStep('code')
    setCooldown(30)
    setMessage('We sent a verification code to your email.')
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const response = await fetch('/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, token: code }) })
    setBusy(false)
    if (!response.ok) {
      setError((await response.json().catch(() => null))?.error || 'Unable to verify this code.')
      return
    }
    router.push(dashboardReturnPath(new URLSearchParams(window.location.search).get('next'), window.location.origin))
    router.refresh()
  }

  return (
    <main id="wiit-auth-page" className="auth-page" ref={pageRef} suppressHydrationWarning>
      <script id="wiit-auth-theme-init" dangerouslySetInnerHTML={{ __html: initialThemeScript }} />
      <section className="auth-card" aria-labelledby="auth-title">
        <Link href="/" className="auth-brand" aria-label="WIIT home">WIIT<i aria-hidden="true" /></Link>
        <div className="auth-heading"><p className="auth-kicker">Owner access</p><h1 id="auth-title">Welcome back</h1><p>Sign in to manage your digital menu.</p></div>
        {step === 'email' ? (
          <form onSubmit={sendCode} className="auth-form">
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@restaurant.com" autoComplete="email" required />
            <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Sending code...' : 'Continue with email OTP'} <IconArrowRight className="h-4 w-4" /></button>
            <p className="auth-note">We’ll email you a secure one-time code. No password to remember.</p>
          </form>
        ) : (
          <form onSubmit={verifyCode} className="auth-form">
            <label htmlFor="code">Verification code</label>
            <input id="code" className="auth-code-input" type="text" inputMode="numeric" pattern="[0-9]{6,8}" minLength={6} maxLength={8} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} placeholder="00000000" autoComplete="one-time-code" required />
            <button className="auth-submit" type="submit" disabled={busy || code.length < 6}>{busy ? 'Verifying...' : 'Verify and sign in'} <IconArrowRight className="h-4 w-4" /></button>
            <div className="auth-secondary"><button type="button" onClick={() => { setStep('email'); setCode(''); setMessage('') }}>Use a different email</button><button type="button" disabled={cooldown > 0 || busy} onClick={sendCode}>{cooldown ? `Resend in ${cooldown}s` : 'Resend code'}</button></div>
          </form>
        )}
        {message && <p className="auth-message" role="status">{message}</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <p className="auth-footer">New to WIIT? <Link href="/register">Create your account</Link> · <Link href="/login?next=/staff">Staff access</Link></p>
      </section>
    </main>
  )
}
