import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import { fmtAt, fmtAtTime, pillStyle, appToDraft, formatCtc, formatInHand, formatStipend, isoToIstInput, istInputToIso } from '../lib/ui'
import { newStage, withStatus, advanceTargets } from '../lib/stages'
import { findScheduleViolations, blockingViolations, violationsFor } from '../lib/scheduling'
import { EligibilityReasons } from './EligibilityNotice'
import ConfirmDialog from './ConfirmDialog'
import { askKindFor, SYNC_ASK_TEXT } from '../lib/calendarPrompt'

/* ─────────────────────────────────────────────────────────────────────────
   The right-hand detail panel: package summary, editable stage timeline,
   notes and OA status. Rendered by AppShell alongside whichever view is
   active, exactly as the original aside was.

   Chronology enforcement. A violating date is never written. The rule is
   applied to the WHOLE prospective timeline before any commit, so a date
   edit, a reorder and a status change are all gated identically — and while
   a conflict stands, nothing about the timeline persists. Two deliberate
   choices:
     - Datetime inputs commit on BLUR, not on change. A datetime-local runs
       through half-built values ("2026-08-0…") as it is typed or picked;
       validating each one makes the field unusable.
     - A rejected value stays on screen. Reverting it silently reads as the
       app discarding what you typed. It lives in component state until it
       is made valid, and only then reaches the database.
   ───────────────────────────────────────────────────────────────────────── */

const ERROR = 'var(--color-accent-700)'
const HINT = '#b8860b'

export default function ApplicationDetail({ sel, onClose }) {
  const { setState, patchApp, patchStages, syncStatus, calSync, showToast,
    calendarSyncApp, calendarSyncStage, calendarRemoveStage } = useAppData()
  const navigate = useNavigate()
  // Pending calendar confirmation: { kind: 'add'|'update'|'remove', stage }.
  const [syncAsk, setSyncAsk] = useState(null)
  // Uncommitted datetime-local text, keyed by stage id ('app' = the
  // registration deadline). Present only between change and blur.
  const [dateDrafts, setDateDrafts] = useState({})

  const stages = sel.stages
  // Recomputed on every render from the live stage array, so a reorder is
  // gated exactly like a date edit — both land here before persisting.
  const violations = findScheduleViolations(stages, sel.deadlineAt)
  const blockers = blockingViolations(stages, sel.deadlineAt)
  const blocked = blockers.length > 0
  const blockedIds = new Set(blockers.map((v) => v.stageId))

  const draftOf = (key, at) => (dateDrafts[key] !== undefined ? dateDrafts[key] : isoToIstInput(at))
  const setDraft = (key, v) => setDateDrafts((d) => Object.assign({}, d, { [key]: v }))
  const clearDraft = (key) => setDateDrafts((d) => { const n = Object.assign({}, d); delete n[key]; return n })

  /* Apply a change to the timeline, then persist ONLY if the result is
     chronologically sound. State always updates, so the offending value
     remains visible and correctable. Returns the prospective array and
     whether it was held back. */
  function commitStages(mutate) {
    const next = mutate(stages.slice())
    const held = blockingViolations(next, sel.deadlineAt).length > 0
    patchStages(sel.id, () => next, { persist: !held })
    return { next, held }
  }

  const rejIdx = stages.reduce((acc, st, i) => (st.status === 'rejected' ? i : acc), -1)
  // The advance button's whole rule, including Applied's skip-in-progress
  // special case, lives in lib/stages so it can be tested apart from the DOM.
  const { curIdx, clearTo, startAt } = advanceTargets(stages)

  const selPillStyle = pillStyle(sel.status, true)
  const selStatusLabel = rejIdx >= 0 ? 'Rejected — ' + stages[rejIdx].label : sel.status
  // The application's one deadline: registration. Round dates live on stages
  // and are shown in the timeline below — this line never speaks for them,
  // which is what the old "Next:" label wrongly implied. Shown to the minute:
  // a cutoff at 10 AM and one at 11:59 PM are a working day apart.
  const selDateLabel = sel.deadlineAt
    ? 'Registration deadline: ' + fmtAtTime(sel.deadlineAt) + (sel.action ? ' · ' + sel.action : '')
    : 'No registration deadline set'
  const selCtc = formatCtc(sel.ctc, sel.ctcRawText)
  const selInhand = formatInHand(sel.inhand)
  const selStipend = formatStipend(sel.stipend, sel.stipendRawText)
  const selStageNote = stages.length + ' stages · ' + (rejIdx >= 0 ? 'closed' : curIdx + 1 + ' done')
  const advanceWrapStyle = { display: rejIdx >= 0 || curIdx + 1 >= stages.length ? 'none' : 'block' }
  // Names the stage the click moves you TO — which, when Applied is skipped
  // through, is the round after it rather than Applied itself.
  const advanceLabel = startAt < stages.length ? 'Mark cleared → ' + stages[startAt].label : 'Complete'

  function onEditSel() {
    // appToDraft puts CTC into the LPA unit the form's input expects.
    setState({ draft: appToDraft(sel) })
    navigate('/applications/' + sel.id + '/edit')
  }

  // Writes deadline_at only — the legacy `deadline` column is retired — and
  // pushes the same calendar update the save paths do, so the deadline event
  // never lags the value shown here. Commits on blur for the same reason the
  // stage dates do, which also stops one calendar round-trip per keystroke.
  function onDeadlineAtBlur() {
    if (dateDrafts.app === undefined) return
    const iso = istInputToIso(dateDrafts.app)
    clearDraft('app')
    if (iso === sel.deadlineAt) return
    patchApp(sel.id, { deadlineAt: iso })
    if (iso) calendarSyncApp(Object.assign({}, sel, { deadlineAt: iso }))
  }

  /* Yes on the calendar prompt. The date is already saved; this is only the
     calendar half, so a failure here is reported without disturbing it. */
  async function onSyncConfirm() {
    const ask = syncAsk
    setSyncAsk(null)
    if (!ask) return
    const r = ask.kind === 'remove'
      ? await calendarRemoveStage(sel.id, ask.stage)
      : await calendarSyncStage(sel.id, ask.stage)
    if (r && !r.ok) {
      // Never let a confirmed sync that failed look like it worked. The
      // reconnect banner and Settings' error line come from noteCalFailure.
      showToast(`Calendar ${ask.kind} failed — ${r.googleMessage || r.reason}. The date itself is saved.`)
    }
  }

  function onAdvance() {
    // withStatus stamps status_changed_at on the stages that actually
    // transition — F14's funnel reads those timestamps.
    const now = new Date().toISOString()
    // Status only. A round's scheduled_at is when it HAPPENS, which
    // advancing does not tell us — status_changed_at records the transition.
    const { next, held } = commitStages((arr) => arr.map(function (st, i) {
      if (i <= clearTo) return withStatus(st, 'cleared', now)
      if (i === startAt) return withStatus(st, 'in-progress', now)
      return st
    }))
    // overall_status is derived from stages; deriving it from a timeline that
    // was refused would write a status the stored rounds do not support.
    if (!held) setTimeout(function () { syncStatus(sel.id, next) }, 0)
  }

  const selStages = stages.map(function (st, i) {
    const isLast = i === stages.length - 1
    const fill = st.status === 'cleared' ? 'var(--color-text)' : st.status === 'in-progress' ? 'var(--color-accent)' : st.status === 'rejected' ? 'var(--color-accent-700)' : 'transparent'
    return {
      id: st.id, label: st.label, status: st.status,
      scheduledAt: st.scheduledAt, timeConfirmed: !!st.timeConfirmed,
      // 'Applied' (slot 0) carries no user-editable date: registration timing
      // is the application's deadline_at, and status_changed_at already
      // records when the application was made.
      showDate: i > 0,
      dateValue: draftOf(st.id, st.scheduledAt),
      // Red = blocking: this value is NOT saved. Amber = a past round that
      // happened out of order, which is history, not a mistake to fix.
      blocking: blockedIds.has(st.id),
      scheduleWarnings: violationsFor(violations, st.id).map((v) => v.kind === 'deadline'
        ? `Scheduled before the registration deadline (${fmtAt(v.againstAt)})`
        : `Scheduled before ${v.againstLabel} (${fmtAt(v.againstAt)})`),
      // Non-blocking F13 prompt: a round without a date gets no reminders.
      // Reads scheduled_at, the only date a round now has.
      noDateHint: !st.scheduledAt && (st.status === 'upcoming' || st.status === 'in-progress') && i > 0 && !isLast,
      markerStyle: { width: 14, height: 14, flex: 'none', marginTop: 10, background: fill, border: '2px solid ' + (st.status === 'upcoming' ? 'var(--color-divider)' : fill) },
      lineStyle: { display: isLast ? 'none' : 'block', width: 2, flex: 1, background: 'var(--color-divider)' },
      labelStyle: { flex: 1, minHeight: 32, fontSize: 14, fontFamily: 'var(--font-heading)', fontWeight: 800, background: 'transparent', borderColor: 'transparent', padding: '4px 6px', color: st.status === 'rejected' ? 'var(--color-accent-700)' : 'var(--color-text)' },
      addWrapStyle: { display: 'inline-flex' },
      removeWrapStyle: { display: isLast || i === 0 ? 'none' : 'inline-flex' },
      moveUpStyle: { display: i === 0 || i === stages.length - 1 || i === 1 ? 'none' : 'inline-flex' },
      moveDownStyle: { display: i === 0 || i >= stages.length - 2 ? 'none' : 'inline-flex' },
      onLabel: function (e) { const v = e.target.value; commitStages(function (arr) { arr[i] = Object.assign({}, arr[i], { label: v }); return arr }) },
      onStatus: function (e) {
        const v = e.target.value
        // withStatus stamps status_changed_at — never set status directly.
        const { next, held } = commitStages(function (arr) { arr[i] = withStatus(arr[i], v); return arr })
        if (!held) setTimeout(function () { syncStatus(sel.id, next) }, 0)
      },
      // Typing only — nothing is validated or written until blur.
      onScheduledChange: function (e) { setDraft(st.id, e.target.value) },
      onScheduledBlur: function () {
        if (dateDrafts[st.id] === undefined) return
        const iso = istInputToIso(dateDrafts[st.id])
        clearDraft(st.id)
        const before = st.scheduledAt || null
        const { next, held } = commitStages(function (arr) {
          arr[i] = Object.assign({}, arr[i], { scheduledAt: iso, timeConfirmed: iso ? arr[i].timeConfirmed : false })
          return arr
        })
        // The date is saved by this point regardless of what follows. The
        // dialog only decides whether the CALENDAR is told about it.
        if (held) return                 // refused by chronology — nothing to sync
        if (!calSync) return             // global toggle off: no sync, no prompt
        if (iso === before) return       // unchanged — never ask
        const kind = askKindFor(before, iso, st.calendarEventId)
        if (kind) setSyncAsk({ kind, stage: next[i] })
      },
      // Not a scheduled_at change, so out of the confirmation's scope. Kept
      // update-only: without an existing event this would silently CREATE
      // one, which is the behaviour the prompt exists to stop.
      onTimeConfirmed: function (e) {
        const v = e.target.checked
        const { next, held } = commitStages(function (arr) { arr[i] = Object.assign({}, arr[i], { timeConfirmed: v }); return arr })
        if (!held && next[i].scheduledAt && next[i].calendarEventId) calendarSyncStage(sel.id, next[i])
      },
      onMoveUp: function () {
        commitStages(function (arr) { const t = arr[i - 1]; arr[i - 1] = arr[i]; arr[i] = t; return arr })
      },
      onMoveDown: function () {
        commitStages(function (arr) { const t = arr[i + 1]; arr[i + 1] = arr[i]; arr[i] = t; return arr })
      },
      onAdd: function () {
        commitStages(function (arr) {
          const at = isLast ? arr.length - 1 : i + 1
          arr.splice(at, 0, newStage('New round'))
          return arr
        })
      },
      onRemove: function () { commitStages(function (arr) { arr.splice(i, 1); return arr }) },
    }
  })

  return (
    <aside data-detail style={{ borderLeft: '2px solid var(--color-divider)', position: 'sticky', top: 0, height: '100vh', overflowY: 'auto', background: 'var(--color-bg)' }}>
      {/* Dismissing without choosing counts as No: the date stays saved, the
          calendar is simply not told. */}
      <ConfirmDialog
        open={!!syncAsk}
        message={syncAsk ? SYNC_ASK_TEXT[syncAsk.kind](syncAsk.stage.label, sel.company) : ''}
        detail={syncAsk && syncAsk.kind !== 'remove' && syncAsk.stage.scheduledAt
          ? fmtAtTime(syncAsk.stage.scheduledAt) + (syncAsk.stage.timeConfirmed ? ' · 24h + 2h reminders' : ' · 24h reminder')
          : syncAsk ? 'The date has already been saved either way.' : ''}
        onConfirm={onSyncConfirm}
        onCancel={() => setSyncAsk(null)}
      />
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 18px', borderBottom: '1px solid var(--color-divider)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={selPillStyle}>{selStatusLabel}</span>
          <span data-registration-deadline style={{ marginLeft: 'auto', fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{selDateLabel}</span>
        </div>
        {/* Belongs to the application, not to any stage — hence here and not
            in the timeline. Styled to match the stage date control so the two
            read as the same kind of thing. */}
        <div className="field" style={{ gap: 3 }}>
          <label style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>Registration deadline</label>
          <input className="input" type="datetime-local" data-deadline-at value={draftOf('app', sel.deadlineAt)}
            onChange={(e) => setDraft('app', e.target.value)} onBlur={onDeadlineAtBlur}
            title="When registration closes (IST)" style={{ width: 176, minHeight: 28, fontSize: 11 }} />
        </div>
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

        {/* Never a bare disabled button: name the stages at fault and what to
            do, so the blocked state explains itself. */}
        {blocked && (
          <div data-schedule-blocked style={{ border: `2px solid ${ERROR}`, padding: '10px 12px', marginBottom: 12, fontSize: 12, color: ERROR }}>
            <strong style={{ display: 'block', marginBottom: 4 }}>Timeline not saved — {blockers.length === 1 ? '1 round is' : blockers.length + ' rounds are'} out of order</strong>
            {blockers.map((v, k) => (
              <div key={v.stageId + v.kind + k}>
                <strong>{v.stageLabel}</strong>: {v.kind === 'deadline'
                  ? `scheduled before the registration deadline (${fmtAt(v.againstAt)})`
                  : `scheduled before ${v.againstLabel} (${fmtAt(v.againstAt)})`}
              </div>
            ))}
            <span style={{ display: 'block', marginTop: 4, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>
              Changes stay on screen but are not stored until this is fixed.
            </span>
          </div>
        )}

        <span style={advanceWrapStyle}>
          <button className="btn btn-primary btn-block" onClick={onAdvance} disabled={blocked}
            title={blocked ? 'Resolve the scheduling conflict above first' : undefined}
            style={blocked ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>{advanceLabel}</button>
          <span style={{ display: 'block', fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 50%, transparent)', margin: '6px 0 14px' }}>Moves the pipeline on. Set each round's own date below.</span>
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
                  <select className="input" value={s.status} onChange={s.onStatus} style={{ flex: 1, minHeight: 30, fontSize: 12 }}>
                    <option value="upcoming">Upcoming</option>
                    <option value="in-progress">In progress</option>
                    <option value="cleared">Cleared</option>
                    <option value="rejected">Rejected here</option>
                  </select>
                  <span style={s.moveUpStyle}><button className="btn btn-ghost" onClick={s.onMoveUp} title="Move round up" style={{ fontSize: 12 }}>↑</button></span>
                  <span style={s.moveDownStyle}><button className="btn btn-ghost" onClick={s.onMoveDown} title="Move round down" style={{ fontSize: 12 }}>↓</button></span>
                  <span style={s.removeWrapStyle}><button className="btn btn-ghost" onClick={s.onRemove} title="Remove this round" style={{ fontSize: 13 }}>✕</button></span>
                </div>
                {s.showDate && (
                  <div className="field" style={{ gap: 3 }}>
                    <label style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>Round date &amp; time</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <input className="input" type="datetime-local" data-scheduled value={s.dateValue}
                        onChange={s.onScheduledChange} onBlur={s.onScheduledBlur}
                        title="When this round is scheduled (IST)"
                        style={{ width: 176, minHeight: 28, fontSize: 11, ...(s.blocking ? { borderColor: ERROR } : {}) }} />
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)', cursor: 'pointer' }}>
                        <input type="checkbox" data-time-confirmed checked={s.timeConfirmed} onChange={s.onTimeConfirmed} disabled={!s.scheduledAt} />
                        exact time known
                      </label>
                    </div>
                  </div>
                )}
                {s.noDateHint && (
                  <div data-no-date-hint style={{ fontSize: 11, color: HINT }}>
                    No date set for this round — you won't be reminded about it.
                  </div>
                )}
                {s.scheduleWarnings.map((w) => (
                  <div key={w} data-schedule-warning data-blocking={s.blocking || undefined}
                    style={{ fontSize: 11, fontWeight: s.blocking ? 600 : 400, color: s.blocking ? ERROR : HINT }}>
                    {w}{s.blocking ? ' — not saved' : ''}
                  </div>
                ))}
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
          {/* Eligibility, demoted. The verdict is still computed and stored on
              every save, but it earns a text link at the foot of the panel —
              not a badge on every card. */}
          <div style={{ marginTop: 14 }}>
            <EligibilityReasons status={sel.eligibilityStatus} reasons={sel.eligibilityReasons} />
          </div>
        </div>
      </div>
    </aside>
  )
}
