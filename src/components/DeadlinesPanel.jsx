import { useState } from 'react'
import { useAppData } from '../state/AppDataContext'
import { collectDeadlines, relativeTime, urgency } from '../lib/deadlines'
import { EligibilityBadge } from './EligibilityBadge'
import { MUTED } from '../lib/ui'

/* F15 — the panel that answers "what do I need to act on". First thing on
   the dashboard. Registration deadlines and scheduled rounds share the list
   but never the same label. */

const KIND_STYLE = {
  registration: { background: '#ffe0d9', color: '#7c1405' },
  round: { background: '#e1eaf6', color: '#1d4270' },
}

export default function DeadlinesPanel() {
  const { state, select } = useAppData()
  const [hideNotEligible, setHideNotEligible] = useState(false)
  const items = collectDeadlines(state.apps, { hideNotEligible })

  return (
    <section data-deadlines style={{ border: '2px solid var(--color-accent)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, padding: '14px 16px', borderBottom: '2px solid var(--color-divider)' }}>
        <h4 style={{ margin: 0 }}>Upcoming deadlines</h4>
        <span style={{ fontSize: 12, color: MUTED }}>next 14 days — registrations and scheduled rounds</span>
        <label style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', color: MUTED }}>
          <input type="checkbox" data-hide-inelig checked={hideNotEligible} onChange={(e) => setHideNotEligible(e.target.checked)} />
          hide not-eligible
        </label>
      </div>

      {items.length === 0 && (
        <div data-deadlines-empty style={{ padding: '22px 16px', fontSize: 14, color: MUTED }}>
          No deadlines in the next 14 days. Anything new you parse or schedule will show up here.
        </div>
      )}

      {items.map((it, i) => {
        const u = urgency(it.at)
        const border = u === 'red' ? 'var(--color-accent)' : u === 'amber' ? '#b8860b' : 'transparent'
        const timeColor = u === 'red' ? 'var(--color-accent-700)' : u === 'amber' ? '#77500f' : 'var(--color-text)'
        return (
          <div key={i} data-deadline-row
            style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderBottom: '1px solid var(--color-divider)', borderLeft: `3px solid ${border}`, cursor: 'pointer' }}
            onClick={() => select(it.app.id)}>
            <span style={{ width: 128, flex: 'none', display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span data-deadline-remaining style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15, lineHeight: 1.1, color: timeColor }}>{relativeTime(it.at)}</span>
              <span style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED }}>
                {new Date(it.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </span>
            </span>
            <span data-deadline-kind style={{ ...KIND_STYLE[it.kind], flex: 'none', fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', padding: '3px 7px', whiteSpace: 'nowrap' }}>
              {it.kind === 'registration' ? 'Registration closes' : `${it.what} at`}
            </span>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{it.app.company}</span>
              <span style={{ fontSize: 12, color: MUTED, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.app.role}</span>
            </span>
            <EligibilityBadge compact status={it.app.eligibilityStatus} reasons={it.app.eligibilityReasons} />
            {it.kind === 'registration' && it.app.applyPortalUrl && (
              <a href={it.app.applyPortalUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                className="btn btn-secondary" style={{ fontSize: 11, padding: '4px 10px', textDecoration: 'none' }}>
                Apply ↗
              </a>
            )}
          </div>
        )
      })}
    </section>
  )
}
