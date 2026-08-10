import { useNavigate } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import { fmt, offset, pillStyle, appToDraft, formatCtc, formatInHand, formatStipend, isoToIstInput, istInputToIso } from '../lib/ui'
import { newStage, withStatus } from '../lib/stages'
import { EligibilityPanel } from './EligibilityBadge'

/* ─────────────────────────────────────────────────────────────────────────
   The right-hand detail panel: package summary, editable stage timeline,
   notes and OA status. Rendered by AppShell alongside whichever view is
   active, exactly as the original aside was.
   ───────────────────────────────────────────────────────────────────────── */

export default function ApplicationDetail({ sel, onClose }) {
  const { setState, patchApp, patchStages, syncStatus, calendarSyncStage } = useAppData()
  const navigate = useNavigate()

  const stages = sel.stages
  const rejIdx = stages.reduce((acc, st, i) => (st.status === 'rejected' ? i : acc), -1)
  const curIdx = stages.reduce((acc, st, i) => (st.status === 'cleared' || st.status === 'in-progress' ? i : acc), -1)
  const nextIdx = curIdx + 1

  const selPillStyle = pillStyle(sel.status, true)
  const selStatusLabel = rejIdx >= 0 ? 'Rejected — ' + stages[rejIdx].label : sel.status
  const selDateLabel = fmt(sel.deadline) + (sel.action ? ' · ' + sel.action : '')
  const selCtc = formatCtc(sel.ctc, sel.ctcRawText)
  const selInhand = formatInHand(sel.inhand)
  const selStipend = formatStipend(sel.stipend, sel.stipendRawText)
  const selStageNote = stages.length + ' stages · ' + (rejIdx >= 0 ? 'closed' : curIdx + 1 + ' done')
  const advanceWrapStyle = { display: rejIdx >= 0 || nextIdx >= stages.length ? 'none' : 'block' }
  const advanceLabel = nextIdx < stages.length ? 'Mark cleared → ' + stages[nextIdx].label : 'Complete'

  function onEditSel() {
    // appToDraft puts CTC into the LPA unit the form's input expects.
    setState({ draft: appToDraft(sel) })
    navigate('/applications/' + sel.id + '/edit')
  }

  function onAdvance() {
    patchStages(sel.id, function (arr) {
      // withStatus stamps status_changed_at on the stages that actually
      // transition — F14's funnel reads those timestamps.
      const now = new Date().toISOString()
      const out = arr.map(function (st, i) {
        if (i <= curIdx) return Object.assign({}, withStatus(st, 'cleared', now), { date: st.date || offset(0) })
        if (i === nextIdx) return Object.assign({}, withStatus(st, 'in-progress', now), { date: offset(0) })
        return st
      })
      setTimeout(function () { syncStatus(sel.id, out) }, 0)
      return out
    })
  }

  const selStages = stages.map(function (st, i) {
    const isLast = i === stages.length - 1
    const fill = st.status === 'cleared' ? 'var(--color-text)' : st.status === 'in-progress' ? 'var(--color-accent)' : st.status === 'rejected' ? 'var(--color-accent-700)' : 'transparent'
    return {
      id: st.id, label: st.label, date: st.date, status: st.status,
      scheduledAt: st.scheduledAt, timeConfirmed: !!st.timeConfirmed,
      // Non-blocking F13 prompt: a round without a date gets no reminders.
      noDateHint: !st.scheduledAt && (st.status === 'upcoming' || st.status === 'in-progress') && i > 0 && !isLast,
      markerStyle: { width: 14, height: 14, flex: 'none', marginTop: 10, background: fill, border: '2px solid ' + (st.status === 'upcoming' ? 'var(--color-divider)' : fill) },
      lineStyle: { display: isLast ? 'none' : 'block', width: 2, flex: 1, background: 'var(--color-divider)' },
      labelStyle: { flex: 1, minHeight: 32, fontSize: 14, fontFamily: 'var(--font-heading)', fontWeight: 800, background: 'transparent', borderColor: 'transparent', padding: '4px 6px', color: st.status === 'rejected' ? 'var(--color-accent-700)' : 'var(--color-text)' },
      addWrapStyle: { display: 'inline-flex' },
      removeWrapStyle: { display: isLast || i === 0 ? 'none' : 'inline-flex' },
      moveUpStyle: { display: i === 0 || i === stages.length - 1 || i === 1 ? 'none' : 'inline-flex' },
      moveDownStyle: { display: i === 0 || i >= stages.length - 2 ? 'none' : 'inline-flex' },
      onLabel: function (e) { const v = e.target.value; patchStages(sel.id, function (arr) { arr[i] = Object.assign({}, arr[i], { label: v }); return arr }) },
      onDate: function (e) { const v = e.target.value; patchStages(sel.id, function (arr) { arr[i] = Object.assign({}, arr[i], { date: v }); return arr }) },
      onStatus: function (e) {
        const v = e.target.value
        patchStages(sel.id, function (arr) {
          // withStatus stamps status_changed_at — never set status directly.
          arr[i] = Object.assign({}, withStatus(arr[i], v), { date: arr[i].date || (v === 'upcoming' ? '' : offset(0)) })
          setTimeout(function () { syncStatus(sel.id, arr) }, 0)
          return arr
        })
      },
      onScheduled: function (e) {
        const iso = istInputToIso(e.target.value)
        let updated
        patchStages(sel.id, function (arr) { updated = Object.assign({}, arr[i], { scheduledAt: iso, timeConfirmed: iso ? arr[i].timeConfirmed : false }); arr[i] = updated; return arr })
        if (updated && updated.scheduledAt) calendarSyncStage(sel.id, updated)
      },
      onTimeConfirmed: function (e) {
        const v = e.target.checked
        let updated
        patchStages(sel.id, function (arr) { updated = Object.assign({}, arr[i], { timeConfirmed: v }); arr[i] = updated; return arr })
        if (updated && updated.scheduledAt) calendarSyncStage(sel.id, updated)
      },
      onMoveUp: function () {
        patchStages(sel.id, function (arr) { const t = arr[i - 1]; arr[i - 1] = arr[i]; arr[i] = t; return arr })
      },
      onMoveDown: function () {
        patchStages(sel.id, function (arr) { const t = arr[i + 1]; arr[i + 1] = arr[i]; arr[i] = t; return arr })
      },
      onAdd: function () {
        patchStages(sel.id, function (arr) {
          const at = isLast ? arr.length - 1 : i + 1
          arr.splice(at, 0, newStage('New round'))
          return arr
        })
      },
      onRemove: function () { patchStages(sel.id, function (arr) { arr.splice(i, 1); return arr }) },
    }
  })

  return (
    <aside data-detail style={{ borderLeft: '2px solid var(--color-divider)', position: 'sticky', top: 0, height: '100vh', overflowY: 'auto', background: 'var(--color-bg)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '18px 18px 14px', borderBottom: '2px solid var(--color-divider)' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)' }}>{sel.source}</div>
          <h4 style={{ margin: '2px 0 2px' }}>{sel.company}</h4>
          <div style={{ fontSize: 13, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{sel.role}</div>
        </div>
        <button className="btn btn-secondary" onClick={onEditSel}>Edit</button>
        {sel.rawSourceId && (
          <button className="btn btn-secondary" data-reparse title="Re-run extraction on the original pasted message (F9)"
            onClick={() => navigate(`/parse?source=${sel.rawSourceId}&app=${sel.id}`)}>
            Re-parse
          </button>
        )}
        <button className="btn btn-icon btn-secondary" onClick={onClose}>✕</button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px', borderBottom: '1px solid var(--color-divider)' }}>
        <span style={selPillStyle}>{selStatusLabel}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>Next: {selDateLabel}</span>
      </div>

      <div style={{ padding: '10px 18px', borderBottom: '1px solid var(--color-divider)' }}>
        <EligibilityPanel status={sel.eligibilityStatus} reasons={sel.eligibilityReasons} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', borderBottom: '2px solid var(--color-divider)' }}>
        <div style={{ padding: '10px 12px 12px 18px' }}>
          <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>CTC</div>
          <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{selCtc}</div>
        </div>
        <div style={{ padding: '10px 12px 12px', borderLeft: '1px solid var(--color-divider)' }}>
          <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>In-hand</div>
          <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{selInhand}</div>
        </div>
        <div style={{ padding: '10px 12px 12px', borderLeft: '1px solid var(--color-divider)' }}>
          <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>Stipend</div>
          <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{selStipend}</div>
        </div>
      </div>

      <div style={{ padding: '14px 18px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 10 }}>
          <h5 style={{ margin: 0 }}>Timeline</h5>
          <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{selStageNote}</span>
        </div>

        <span style={advanceWrapStyle}>
          <button className="btn btn-primary btn-block" onClick={onAdvance}>{advanceLabel}</button>
          <span style={{ display: 'block', fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 50%, transparent)', margin: '6px 0 14px' }}>Stamps today's date — editable below.</span>
        </span>

        <div data-tour="stages" style={{ display: 'flex', flexDirection: 'column' }}>
          {selStages.map((s) => (
            <div key={s.id} style={{ display: 'grid', gridTemplateColumns: '14px 1fr', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span style={s.markerStyle}></span>
                <span style={s.lineStyle}></span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input className="input" value={s.label} onChange={s.onLabel} style={s.labelStyle} />
                  <span style={s.addWrapStyle}><button className="btn btn-ghost" onClick={s.onAdd} title="Insert a round after this one" style={{ fontSize: 16, lineHeight: 1 }}>+</button></span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input" type="date" value={s.date} onChange={s.onDate} style={{ flex: 1, minHeight: 30, fontSize: 12 }} />
                  <select className="input" value={s.status} onChange={s.onStatus} style={{ width: 132, minHeight: 30, fontSize: 12 }}>
                    <option value="upcoming">Upcoming</option>
                    <option value="in-progress">In progress</option>
                    <option value="cleared">Cleared</option>
                    <option value="rejected">Rejected here</option>
                  </select>
                  <span style={s.moveUpStyle}><button className="btn btn-ghost" onClick={s.onMoveUp} title="Move round up" style={{ fontSize: 12 }}>↑</button></span>
                  <span style={s.moveDownStyle}><button className="btn btn-ghost" onClick={s.onMoveDown} title="Move round down" style={{ fontSize: 12 }}>↓</button></span>
                  <span style={s.removeWrapStyle}><button className="btn btn-ghost" onClick={s.onRemove} title="Remove this round" style={{ fontSize: 13 }}>✕</button></span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <input className="input" type="datetime-local" data-scheduled value={isoToIstInput(s.scheduledAt)} onChange={s.onScheduled}
                    title="When this round is scheduled (IST)" style={{ width: 176, minHeight: 28, fontSize: 11 }} />
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)', cursor: 'pointer' }}>
                    <input type="checkbox" data-time-confirmed checked={s.timeConfirmed} onChange={s.onTimeConfirmed} disabled={!s.scheduledAt} />
                    exact time known
                  </label>
                </div>
                {s.noDateHint && (
                  <div data-no-date-hint style={{ fontSize: 11, color: '#b8860b' }}>
                    No date set for this round — you won't be reminded about it.
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 6, paddingTop: 14, borderTop: '1px solid var(--color-divider)' }}>
          <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)', marginBottom: 6 }}>Notes</div>
          <textarea className="input" value={sel.notes} onChange={(e) => patchApp(sel.id, { notes: e.target.value })} style={{ minHeight: 96, fontSize: 13 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
            <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>OA / Mock:</span>
            <div className="seg">
              <label className="seg-opt"><input type="radio" name="oaDetail" checked={sel.oa === 'Not started'} onChange={() => patchApp(sel.id, { oa: 'Not started' })} />Not started</label>
              <label className="seg-opt"><input type="radio" name="oaDetail" checked={sel.oa === 'Scheduled'} onChange={() => patchApp(sel.id, { oa: 'Scheduled' })} />Scheduled</label>
              <label className="seg-opt"><input type="radio" name="oaDetail" checked={sel.oa === 'Done'} onChange={() => patchApp(sel.id, { oa: 'Done' })} />Done</label>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
