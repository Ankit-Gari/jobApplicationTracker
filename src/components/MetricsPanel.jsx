import { useAppData } from '../state/AppDataContext'
import { funnel, responseStats } from '../lib/metrics'
import { MUTED } from '../lib/ui'

/* F14 — funnel + response time. Counts always ride next to percentages:
   "50% (1 of 2)" must never read like a strong signal. */

export default function MetricsPanel() {
  const { state } = useAppData()
  const rows = funnel(state.apps)
  const resp = responseStats(state.apps)
  const max = Math.max(1, rows[0]?.count || 1)

  return (
    <section data-metrics>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
        <h5 style={{ margin: 0 }}>Your funnel</h5>
        <span style={{ fontSize: 12, color: MUTED }}>
          {resp.medianDays == null
            ? 'response time: not enough data yet'
            : `median first response: ${resp.medianDays.toFixed(1)} days (${resp.sampleSize} application${resp.sampleSize === 1 ? '' : 's'})`}
        </span>
      </div>
      <div style={{ border: '2px solid var(--color-divider)', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows.map((r) => (
          <div key={r.bucket} data-funnel-row style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 86, flex: 'none', fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{r.bucket}</span>
            <div style={{ flex: 1, height: 18, background: 'color-mix(in srgb, var(--color-divider) 40%, transparent)' }}>
              <div style={{ height: '100%', width: `${(r.count / max) * 100}%`, background: 'var(--color-accent)', opacity: 0.85, transition: 'width .2s' }} />
            </div>
            <span style={{ width: 170, flex: 'none', fontSize: 12, textAlign: 'right' }}>
              <strong>{r.count}</strong>
              {r.ofPrevious && (
                <span style={{ color: MUTED }}> · {r.ofPrevious.pct}% ({r.ofPrevious.n} of {r.ofPrevious.of})</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
