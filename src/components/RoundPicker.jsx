import { TEMPLATE_ROUNDS } from '../lib/stages'

/* F13 round template picker, shared by the two creation paths: the manual
   form at /applications/new and the F8 parse review screen at /parse. Both
   feed the same buildStagesFromTemplate, so a company's real process is
   chosen once, before any stages exist — and stays fully editable in the
   detail timeline afterwards.

   Creation only. Editing an existing application never shows this: its
   stages already exist and are reordered in place. */

export default function RoundPicker({ selected, onChange, hint }) {
  const toggle = (r) => onChange(selected.includes(r) ? selected.filter((x) => x !== r) : [...selected, r])

  return (
    <div className="field" data-template-picker>
      <label>Interview rounds this company has — tap to select (editable later)</label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {TEMPLATE_ROUNDS.map((r) => {
          const on = selected.includes(r)
          return (
            <button key={r} type="button" onClick={() => toggle(r)}
              style={{ padding: '5px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + (on ? 'var(--color-accent)' : 'var(--color-divider)'), background: on ? 'var(--color-accent)' : 'transparent', color: on ? 'var(--color-bg)' : 'var(--color-text)' }}>
              {r}
            </button>
          )
        })}
      </div>
      <span style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)', marginTop: 4 }}>
        Pipeline: Applied → {TEMPLATE_ROUNDS.filter((r) => selected.includes(r)).join(' → ') || '(no rounds)'} → Decision
      </span>
      {/* Only shown when the selection came from the message itself, so the
          pre-selection is never mistaken for a guess the app made. */}
      {hint && (
        <span data-round-hint style={{ fontSize: 11, color: '#b8860b', marginTop: 2 }}>{hint}</span>
      )}
    </div>
  )
}
