import { useState, useEffect } from 'react'
import { MUTED } from '../lib/ui'

/* ─────────────────────────────────────────────────────────────────────────
   F8 compound money input: number + unit toggle. The resolved absolute-INR
   figure is always shown live ("= ₹12,00,000") and is what reaches saved
   state — the typed number is interpretation, the caption is truth. This is
   what makes "1,00,000 typed into an LPA field" impossible to save silently:
   the caption would read "= ₹10,00,00,00,000" and the unit is one click away.

   `value` prop / onChange are the ABSOLUTE INR number (or null).
   ───────────────────────────────────────────────────────────────────────── */

const UNITS = [
  ['lpa', 'LPA', 100000],
  ['lakh', 'Lakhs', 100000],
  ['k', 'Thousands', 1000],
  ['inr', 'Exact ₹', 1],
]
const MULT = Object.fromEntries(UNITS.map(([k, , m]) => [k, m]))

// Pick whichever unit renders the stored number readably: 1200000 → "12" LPA,
// 40000 → "40" Thousands, 950 → "950" Exact.
function bestUnit(v, annual) {
  if (v == null) return annual ? 'lpa' : 'k'
  if (v >= 100000) return annual ? 'lpa' : 'lakh'
  if (v >= 1000) return 'k'
  return 'inr'
}
function trimZeros(s) { return s.includes('.') ? s.replace(/\.?0+$/, '') : s }

export default function MoneyInput({ label, value, onChange, rawText, annual = true, notFound = false, testid }) {
  const [unit, setUnit] = useState(() => bestUnit(value, annual))
  const [num, setNum] = useState(() => (value == null ? '' : trimZeros(String(value / MULT[bestUnit(value, annual)]))))

  // External value changes (e.g. a fresh parse landing) re-seed the input.
  useEffect(() => {
    const u = bestUnit(value, annual)
    setUnit(u)
    setNum(value == null ? '' : trimZeros(String(value / MULT[u])))
  }, [value == null ? 'null' : value]) // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = num.trim() === '' ? null : Number(num.replace(/,/g, ''))
  const valid = parsed == null || Number.isFinite(parsed)
  const resolved = parsed == null || !valid ? null : Math.round(parsed * MULT[unit])

  function emit(nextNum, nextUnit) {
    const p = nextNum.trim() === '' ? null : Number(nextNum.replace(/,/g, ''))
    onChange(p == null || !Number.isFinite(p) ? null : Math.round(p * MULT[nextUnit]))
  }

  return (
    <div className="field" data-money={testid}>
      <label>{label}</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className="input" value={num} placeholder={notFound ? '' : annual ? '12' : '40'}
          onChange={(e) => { setNum(e.target.value); emit(e.target.value, unit) }}
          style={{ width: 110, ...(notFound && parsed == null ? { borderColor: '#b8860b' } : {}) }}
        />
        <select className="input" value={unit} data-money-unit
          onChange={(e) => { setUnit(e.target.value); emit(num, e.target.value) }}
          style={{ width: 110 }}>
          {UNITS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
        </select>
      </div>
      <span data-money-resolved style={{ fontSize: 12, marginTop: 2, color: resolved == null ? MUTED : 'var(--color-text)' }}>
        {resolved == null
          ? (notFound ? <span style={{ color: '#b8860b', fontWeight: 600 }}>Not found — please fill</span> : '—')
          : <>= ₹{resolved.toLocaleString('en-IN')}{annual ? '/year' : '/month'}</>}
      </span>
      {rawText && <span style={{ fontSize: 11, color: MUTED }}>originally written as: “{rawText}”</span>}
    </div>
  )
}
