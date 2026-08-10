import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import { useStartNewApplication } from '../lib/useStartNewApplication'
import ApplicationDetail from './ApplicationDetail'
import { DemoBanner, Toast } from './DemoChrome'
import { MoonIcon, SunIcon } from './icons'

/* ─────────────────────────────────────────────────────────────────────────
   The signed-in chrome: sidebar nav, profile block, theme toggle, and the
   detail aside. The routed view renders into <Outlet />.

   Which nav item is highlighted now comes from the URL rather than the old
   `view` string; the mapping is 1:1 with the four views that existed:
     dashboard → /dashboard   all      → /applications (and /applications/:id)
     rejected  → /rejected    form     → /applications/new, /applications/:id/edit
   ───────────────────────────────────────────────────────────────────────── */

export default function AppShell() {
  const {
    state, setState, profileName, signOut, dark, setDark,
    calSync, calNeedsReconnect, connectCalendar,
    rollNumber, rollLoaded, editingRoll, setEditingRoll, rollDraft, setRollDraft,
    startEditRoll, commitRoll,
  } = useAppData()
  const location = useLocation()
  const navigate = useNavigate()
  const startNew = useStartNewApplication()

  const path = location.pathname
  const isForm = path === '/applications/new' || path.endsWith('/edit')
  const isAll = !isForm && path.startsWith('/applications')
  const isRejected = path === '/rejected'
  const isDash = path === '/dashboard'
  // The old aside condition was `!!sel && view !== 'form'`.
  const isDetailRoute = isAll && path !== '/applications'

  const apps = state.apps
  const active = apps.filter((a) => a.status !== 'Rejected')
  const rejected = apps.filter((a) => a.status === 'Rejected')
  const sel = apps.filter((a) => a.id === state.selId)[0]

  const navDef = [
    ['/dashboard', 'Dashboard', active.length, isDash],
    ['/applications', 'All Applications', apps.length, isAll],
    ['/rejected', 'Rejected', rejected.length, isRejected],
    ['/parse', 'Paste & Parse', '✨', path === '/parse'],
    ['/applications/new', 'Add New', '+', isForm],
    ['/settings', 'Settings', '', path === '/settings'],
  ]

  function closeDetail() {
    setState({ selId: null })
    // Clicking ✕ on a /applications/:id URL has to drop the id too, otherwise
    // the route effect immediately re-selects it.
    if (isDetailRoute) navigate('/applications')
  }

  return (
    <>
    <DemoBanner />
    <Toast />
    {calSync && calNeedsReconnect && (
      <div data-cal-reconnect style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', background: '#fbedd2', color: '#77500f', fontSize: 13, fontWeight: 600 }}>
        <span style={{ flex: 1 }}>Google Calendar is disconnected — events are not syncing.</span>
        <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={connectCalendar}>Reconnect Google Calendar</button>
      </div>
    )}
    <div data-shell style={{ background: 'var(--color-bg)', color: 'var(--color-text)', fontFamily: 'var(--font-body)', fontSize: 15 }}>

      <aside data-side style={{ borderRight: '2px solid var(--color-divider)', position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', padding: '16px 0' }}>
        <div style={{ padding: '0 16px 18px', fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 19, letterSpacing: '-0.02em' }}>AppTrack</div>
        <div data-nav style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0 8px' }}>
          {navDef.map(([to, label, count, on], i) => (
            <button
              key={i} className="btn" data-tour={to === '/parse' ? 'parse' : undefined}
              style={{ justifyContent: 'space-between', width: '100%', fontSize: 14, padding: '8px 10px', background: on ? 'var(--color-accent)' : 'transparent', color: on ? 'var(--color-bg)' : 'var(--color-text)', border: 0 }}
              onClick={() => (to === '/applications/new' ? startNew() : navigate(to))}
            >
              <span>{label}</span>
              <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.75 }}>{count}</span>
            </button>
          ))}
        </div>
        <div style={{ marginTop: 'auto' }}>
          <div style={{ padding: '0 16px 10px', fontSize: 11, lineHeight: 1.5, color: 'color-mix(in srgb, var(--color-text) 45%, transparent)' }}>Placement season 2026<br />{apps.length} applications tracked</div>

          <div data-profile style={{ borderTop: '2px solid var(--color-divider)', padding: '12px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div title={profileName} style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{profileName}</div>
              {editingRoll ? (
                <input
                  autoFocus className="input" value={rollDraft} placeholder="Roll number"
                  onChange={(e) => setRollDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') commitRoll(); else if (e.key === 'Escape') setEditingRoll(false) }}
                  onBlur={commitRoll}
                  style={{ minHeight: 26, fontSize: 11, marginTop: 4, padding: '3px 6px' }}
                />
              ) : rollNumber ? (
                <button onClick={startEditRoll} title="Edit roll number" style={{ display: 'block', marginTop: 2, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 11, cursor: 'pointer', textAlign: 'left', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{rollNumber}</button>
              ) : rollLoaded ? (
                <button onClick={startEditRoll} style={{ display: 'block', marginTop: 2, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 11, cursor: 'pointer', textAlign: 'left', color: 'var(--color-accent)' }}>Add roll number</button>
              ) : (
                <div style={{ marginTop: 2, fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 45%, transparent)' }}>…</div>
              )}
              <button onClick={signOut} style={{ display: 'block', marginTop: 5, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 10, letterSpacing: '0.04em', textTransform: 'uppercase', cursor: 'pointer', textAlign: 'left', color: 'color-mix(in srgb, var(--color-text) 42%, transparent)' }}>Sign out</button>
            </div>
            <button className="btn btn-icon btn-secondary" onClick={() => setDark((v) => !v)} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle dark mode">
              {dark ? <SunIcon /> : <MoonIcon />}
            </button>
          </div>
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Outlet />
      </main>

      {!!sel && !isForm && <ApplicationDetail sel={sel} onClose={closeDetail} />}
    </div>
    </>
  )
}
