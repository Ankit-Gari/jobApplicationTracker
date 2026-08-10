import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import { GoogleIcon } from './icons'

/* ─────────────────────────────────────────────────────────────────────────
   The sign-in gate (PRD §0.2). Signed-out visitors see this and nothing else:
   no dashboard, no sidebar, no data fetch. Ported out of App.jsx unchanged.

   F1 (demo mode) is the feature that removes this wall — it is deliberately
   still in place here, since this pass is structural only.
   ───────────────────────────────────────────────────────────────────────── */

export default function SignInGate() {
  const { dark, setDark, supabaseReady, signIn } = useAppData()
  const navigate = useNavigate()
  const [signingIn, setSigningIn] = useState(false)
  const patternAlpha = dark ? 9 : 7

  return (
    <div style={{ position: 'relative', minHeight: '100vh', width: '100%', background: 'var(--color-bg)', color: 'var(--color-text)', fontFamily: 'var(--font-body)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 24px', overflow: 'hidden' }}>

      <div aria-hidden="true" style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', left: -75, top: 35,
        backgroundImage: `linear-gradient(to right, color-mix(in srgb, var(--color-text) ${patternAlpha}%, transparent) 1px, transparent 1px),linear-gradient(to bottom, color-mix(in srgb, var(--color-text) ${patternAlpha}%, transparent) 1px, transparent 1px)`,
        backgroundSize: '32px 32px', backgroundPosition: '-1px -1px',
      }} />

      <button
        data-gate-theme-btn type="button" onClick={() => setDark((v) => !v)} title="Toggle theme"
        style={{ position: 'absolute', top: 20, right: 20, zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 12px', background: 'transparent', border: '1px solid var(--color-divider)', borderRadius: 0, cursor: 'pointer', fontFamily: 'var(--font-heading)', fontWeight: 'var(--font-heading-weight)', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 65%, transparent)' }}
      >
        <span>{dark ? 'Light' : 'Dark'}</span>
      </button>

      <div style={{ position: 'relative', width: '100%', maxWidth: 412, background: 'var(--color-surface)', border: '1px solid var(--color-divider)', boxShadow: 'var(--shadow-md)', padding: '40px 40px 36px', textAlign: 'left' }}>
        <div style={{ width: 44, height: 4, background: 'var(--color-accent)', marginBottom: 24 }} />
        <h1 style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 38, lineHeight: 1.05, letterSpacing: '-0.025em', margin: 0 }}>Job Application Tracker</h1>
        <p style={{ margin: '10px 0 0', fontSize: 15, lineHeight: 1.5, color: 'color-mix(in srgb, var(--color-text) 62%, transparent)' }}>Track your placement season applications.</p>
        <hr style={{ height: 2, border: 0, background: 'var(--color-divider)', margin: '28px 0 24px' }} />
        <button
          data-gate-signin-btn type="button" disabled={!supabaseReady}
          title={supabaseReady ? undefined : 'Supabase not configured'}
          onClick={() => { setSigningIn(true); signIn() }}
          style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', height: 52, padding: '0 16px', background: 'var(--color-bg)', color: 'var(--color-text)', border: '2px solid var(--color-text)', borderRadius: 0, cursor: 'pointer', fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 14, letterSpacing: '0.01em', textAlign: 'left' }}
        >
          <GoogleIcon />
          <span>Sign in with Google</span>
          <span style={{ marginLeft: 'auto', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', fontWeight: 600, opacity: signingIn ? 0.6 : 0 }}>Redirecting</span>
        </button>
        <button
          data-gate-demo-btn type="button" disabled={!supabaseReady}
          onClick={() => navigate('/demo')}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: 44, marginTop: 10, padding: '0 16px', background: 'transparent', color: 'var(--color-text)', border: '1px solid var(--color-divider)', borderRadius: 0, cursor: 'pointer', fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 13 }}
        >
          Try demo — no sign-in needed
        </button>
      </div>
    </div>
  )
}
