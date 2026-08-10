import { useEffect, useState } from 'react'
import { Navigate, Link } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'

/* ─────────────────────────────────────────────────────────────────────────
   Route: /demo — F1. The shareable link that goes on a resume.

   Cold direct load: no session → sign in as the read-only demo account via
   password (no Google flow), then land on the populated dashboard. Already
   signed in (demo or real) → straight to the dashboard. The demo banner and
   write-toast live in AppShell, keyed off `isDemo`.
   ───────────────────────────────────────────────────────────────────────── */

export default function DemoLanding() {
  const { sessionChecked, signedIn, demoSignIn, supabaseReady } = useAppData()
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!sessionChecked || signedIn || error) return
    if (!supabaseReady) { setError('Supabase is not configured.'); return }
    let cancelled = false
    demoSignIn().catch((e) => { if (!cancelled) setError(e.message || 'Could not start the demo.') })
    return () => { cancelled = true }
  }, [sessionChecked, signedIn, error]) // eslint-disable-line react-hooks/exhaustive-deps

  if (signedIn) return <Navigate to="/dashboard" replace />

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-text)', fontFamily: 'var(--font-body)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 380 }}>
        <div style={{ width: 44, height: 4, background: 'var(--color-accent)', margin: '0 auto 20px' }} />
        {error ? (
          <>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20 }}>Demo unavailable</div>
            <p style={{ fontSize: 14, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{error}</p>
            <button className="btn btn-secondary" onClick={() => setError(null)}>Retry</button>
            <div style={{ marginTop: 12 }}><Link to="/" style={{ fontSize: 13, color: 'var(--color-accent)' }}>Go to sign-in</Link></div>
          </>
        ) : (
          <>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20 }}>Starting demo…</div>
            <p style={{ fontSize: 14, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>Loading a read-only tracker with sample data.</p>
          </>
        )}
      </div>
    </div>
  )
}
