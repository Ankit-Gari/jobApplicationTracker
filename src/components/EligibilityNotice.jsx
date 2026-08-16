import { useState } from 'react'
import { failingSummary, shouldWarnAtIntake } from '../lib/eligibility'

/* ─────────────────────────────────────────────────────────────────────────
   F11 surfaces, after the badge was removed.

   The persistent per-application badge is gone: every record here was already
   judged eligible before being added, so a green pill on every card was noise.
   What is worth an interruption is the rare case where that judgement was
   wrong — so eligibility is shown exactly twice:

   - EligibilityWarning — ONCE, at intake (parse review + manual form), and
     only for a `not_eligible` verdict. 'borderline' and 'unknown' carry too
     much uncertainty to interrupt a save over. It is a warning, never a
     block: saving always remains available.
   - EligibilityReasons — an unobtrusive "why" link in the detail panel, for
     looking a verdict up later. eligibility_status / eligibility_reasons are
     still computed and stored on every save exactly as before.
   ───────────────────────────────────────────────────────────────────────── */

const AMBER = '#b8860b'
const MUTED = 'color-mix(in srgb, var(--color-text) 55%, transparent)'

/** Renders nothing unless the verdict is `not_eligible`. `onProceed` is the
    save the caller would have run anyway — the warning offers it rather than
    withholding it. */
export function EligibilityWarning({ status, reasons, onProceed, proceedLabel = 'Add it anyway' }) {
  if (!shouldWarnAtIntake(status)) return null
  const fails = (reasons || []).filter((r) => r.verdict === 'fail')
  const detail = failingSummary(reasons)

  return (
    <div data-elig-warning style={{ border: `2px solid ${AMBER}`, padding: '11px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 13 }}>
        <strong>You may not be eligible for this role</strong>
        {detail ? ` — ${detail}.` : '.'} Still want to add it?
      </div>
      {fails.length > 1 && (
        <div style={{ fontSize: 12, color: MUTED }}>
          {fails.length} criteria fall short of what your profile records.
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {onProceed && (
          <button data-elig-proceed className="btn btn-secondary" onClick={onProceed} style={{ fontSize: 12, padding: '5px 12px' }}>
            {proceedLabel}
          </button>
        )}
        <span style={{ fontSize: 11, color: MUTED }}>
          Saving is never blocked — cutoffs are often stated loosely, and a missed shot is still worth logging.
        </span>
      </div>
    </div>
  )
}

/** The per-criterion breakdown, behind a plain text link. No badge, no colour
    pill — it is reference material, not a status you read at a glance. */
export function EligibilityReasons({ status, reasons }) {
  const [open, setOpen] = useState(false)
  const rows = reasons || []
  if (!rows.length) return null

  return (
    <div data-elig-panel>
      <button onClick={() => setOpen((v) => !v)} data-elig-why
        title="Per-criterion eligibility breakdown"
        style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontSize: 11, color: MUTED, textDecoration: 'underline' }}>
        {open ? '▾' : '▸'} why this was judged {String(status || 'unknown').replace('_', ' ')}
      </button>
      {open && (
        <table data-elig-breakdown style={{ marginTop: 6, fontSize: 12, borderCollapse: 'collapse' }}>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td style={{ padding: '2px 10px 2px 0', fontWeight: 600 }}>{r.criterion}</td>
                <td style={{ padding: '2px 10px 2px 0' }}>{String(r.required)} required</td>
                <td style={{ padding: '2px 10px 2px 0' }}>{String(r.actual)} yours</td>
                <td style={{ padding: '2px 0', fontWeight: 700, color: r.verdict === 'pass' ? '#1c5030' : r.verdict === 'fail' ? '#7c1405' : '#77500f' }}>
                  {r.verdict}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
