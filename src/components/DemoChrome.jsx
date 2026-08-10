import { useAppData } from '../state/AppDataContext'
import { GoogleIcon } from './icons'

/* F1 chrome: the persistent read-only banner (demo sessions only) and the
   app-wide toast. Rendered by AppShell so every screen reachable from /demo
   carries them. */

export function DemoBanner() {
  const { isDemo, exitDemo } = useAppData()
  if (!isDemo) return null
  return (
    <div data-demo-banner style={{ position: 'sticky', top: 0, zIndex: 40, display: 'flex', alignItems: 'center', gap: 14, padding: '9px 16px', background: 'var(--color-accent)', color: 'var(--color-bg)', fontSize: 13, fontWeight: 600 }}>
      <span style={{ flex: 1, minWidth: 0 }}>Demo mode — read-only. Sign in with Google to create your own tracker.</span>
      <button
        onClick={exitDemo}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: 'none', padding: '5px 12px', background: 'var(--color-bg)', color: 'var(--color-text)', border: 0, cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700 }}
      >
        <GoogleIcon /> Sign in with Google
      </button>
    </div>
  )
}

export function Toast() {
  const { toast } = useAppData()
  if (!toast) return null
  return (
    <div data-toast role="status" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 60, maxWidth: 'min(92vw, 480px)', padding: '10px 18px', background: 'var(--color-text)', color: 'var(--color-bg)', fontSize: 13, fontWeight: 600, boxShadow: 'var(--shadow-md)' }}>
      {toast}
    </div>
  )
}
