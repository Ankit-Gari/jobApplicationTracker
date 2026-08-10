import { useState } from 'react'
import { failingSummary } from '../lib/eligibility'

/* F11 badge: green / red / amber / grey. Compact form for table rows (tooltip
   names the failing criterion); expanded form for the detail panel, where
   clicking reveals the per-criterion breakdown. */

const STYLES = {
  eligible: ['#dfeee3', '#1c5030', 'Eligible'],
  not_eligible: ['#ffe0d9', '#7c1405', 'Not eligible'],
  borderline: ['#fbedd2', '#77500f', 'Borderline'],
  unknown: ['#e4e2e2', '#444141', 'Unknown'],
}

export function EligibilityBadge({ status, reasons, compact = false }) {
  const [bg, fg, label] = STYLES[status] || STYLES.unknown
  const fail = failingSummary(reasons)
  // A bare "Not eligible" is useless — always carry the failing criterion.
  const text = status === 'not_eligible' && fail && !compact ? `${label} — ${fail.split(';')[0]}` : label
  return (
    <span data-elig={status} title={fail || label}
      style={{ display: 'inline-flex', alignItems: 'center', background: bg, color: fg, fontSize: compact ? 10 : 11, padding: compact ? '2px 6px' : '3px 9px', letterSpacing: '0.02em', whiteSpace: 'nowrap', fontWeight: 600 }}>
      {text}
    </span>
  )
}

export function EligibilityPanel({ status, reasons }) {
  const [open, setOpen] = useState(false)
  const rows = reasons || []
  return (
    <div data-elig-panel>
      <button onClick={() => setOpen((v) => !v)} title="Show per-criterion breakdown"
        style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <EligibilityBadge status={status} reasons={reasons} />
        {rows.length > 0 && <span style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{open ? '▾' : '▸'} why</span>}
      </button>
      {open && rows.length > 0 && (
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
