import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import PageHeader from '../components/PageHeader'
import { profileCompleteness } from '../lib/profile'
import { EligibilityBadge } from '../components/EligibilityBadge'
import DeadlinesPanel from '../components/DeadlinesPanel'
import MetricsPanel from '../components/MetricsPanel'
import Walkthrough from '../components/Walkthrough'
import { collectDeadlines, relativeTime } from '../lib/deadlines'
import { PILL, PROPS, rowFor } from '../lib/ui'

/* Route: /dashboard — the old `view: 'dashboard'`. */

export default function Dashboard() {
  const { state, setState, select, profile, rollLoaded, isDemo } = useAppData()
  const navigate = useNavigate()

  // F12: nudge until the profile can power eligibility checks. Dismiss lasts
  // the browser session; an incomplete profile brings it back next visit.
  const [promptDismissed, setPromptDismissed] = useState(() => sessionStorage.getItem('profilePromptDismissed') === '1')
  const incomplete = rollLoaded && !isDemo && profileCompleteness(profile) < 5
  const showProfilePrompt = incomplete && !promptDismissed
  function dismissPrompt() { sessionStorage.setItem('profilePromptDismissed', '1'); setPromptDismissed(true) }

  // F16.8: in-app nudge for anything due within 48 hours, dismissible per session.
  const [dueDismissed, setDueDismissed] = useState(() => sessionStorage.getItem('dueSoonDismissed') === '1')
  const dueSoon = collectDeadlines(state.apps, { withinDays: 2 })
  const showDueBanner = dueSoon.length > 0 && !dueDismissed
  function dismissDue() { sessionStorage.setItem('dueSoonDismissed', '1'); setDueDismissed(true) }

  const apps = state.apps
  const count = (st) => apps.filter((a) => a.status === st).length
  const active = apps.filter((a) => a.status !== 'Rejected')

  const summary = [['Applied', 'Applied'], ['OA/Screening', 'OA / Screening'], ['Interview', 'Interview'], ['Offer', 'Offer'], ['Rejected', 'Rejected']].map(function (st, i) {
    return {
      label: st[1], count: count(st[0]),
      style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, padding: '14px 16px', background: 'transparent', border: 0, borderLeft: i === 0 ? 0 : '1px solid var(--color-divider)', cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'left' },
      barStyle: { display: 'block', width: 26, height: 4, background: PILL[st[0]][1] },
      onClick: function () {
        if (st[0] === 'Rejected') { setState({ fStatus: 'all' }); navigate('/rejected') }
        else { setState({ fStatus: st[0] }); navigate('/applications') }
      },
    }
  })

  const hideOffers = PROPS.hideOffersFromActive !== false
  const activeRows = active.filter((a) => !hideOffers || a.status !== 'Offer')
    .sort((a, b) => (a.deadline < b.deadline ? -1 : 1)).map((a) => rowFor(a, state.selId, select))

  return (
    <>
      <PageHeader title="Dashboard" sub="What needs doing next" />
      <Walkthrough />

      <div style={{ padding: '20px 24px 32px', display: 'flex', flexDirection: 'column', gap: 28 }}>

        {showProfilePrompt && (
          <div data-profile-prompt style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', border: '2px solid var(--color-accent)', fontSize: 13 }}>
            <span style={{ flex: 1 }}>
              <strong>Complete your profile</strong> — eligibility checks need your CGPA, board percentages and branch.{' '}
              <Link to="/settings" style={{ color: 'var(--color-accent)', fontWeight: 700 }}>Go to Settings</Link>
            </span>
            <button onClick={dismissPrompt} title="Dismiss" style={{ background: 'none', border: 0, cursor: 'pointer', font: 'inherit', fontSize: 14 }}>✕</button>
          </div>
        )}

        {showDueBanner && (
          <div data-due-banner style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', background: 'var(--color-accent)', color: 'var(--color-bg)', fontSize: 13, fontWeight: 600 }}>
            <span style={{ flex: 1 }}>
              ⏰ Due within 48 hours: {dueSoon.slice(0, 3).map((d) => `${d.app.company} (${d.kind === 'registration' ? 'register' : d.what} in ${relativeTime(d.at)})`).join(' — ')}
            </span>
            <button onClick={dismissDue} style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', font: 'inherit', fontSize: 14 }}>✕</button>
          </div>
        )}

        <DeadlinesPanel />

        <div data-strip style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', border: '2px solid var(--color-divider)' }}>
          {summary.map((s, i) => (
            <button key={i} onClick={s.onClick} style={s.style}>
              <span style={s.barStyle}></span>
              <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 30, lineHeight: 1 }}>{s.count}</span>
              <span style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{s.label}</span>
            </button>
          ))}
        </div>


        <section>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
            <h5 style={{ margin: 0 }}>Active applications</h5>
            <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{activeRows.length} open</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ minWidth: 560 }}>
              <thead>
                <tr><th>Company</th><th>Role</th><th>Status</th><th>CTC</th><th>Deadline</th></tr>
              </thead>
              <tbody>
                {activeRows.map((r, i) => (
                  <tr key={i} onClick={r.onClick} style={r.rowStyle}>
                    <td style={{ fontWeight: 600 }}>{r.company} <EligibilityBadge compact status={r.eligibilityStatus} reasons={r.eligibilityReasons} /></td>
                    <td>{r.role}</td>
                    <td><span style={r.pillStyle}>{r.status}</span></td>
                    <td>{r.ctc}</td>
                    <td style={r.dueStyle}>{r.dateLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <MetricsPanel />
      </div>
    </>
  )
}
