import { newId } from './ui.js'

/* ─────────────────────────────────────────────────────────────────────────
   F13 — pipeline-stage helpers.

   status_changed_at discipline (F14 depends on it entirely):
   - EVERY status transition stamps statusChangedAt, via withStatus below —
     there is no other legitimate way to change a stage's status.
   - Stages that have never transitioned carry their creation time (the
     column is NOT NULL; this matches the existing data convention).
   - saveStages persists by delete+insert, so the value must ride along in
     the model — stagesToRows writes it back verbatim. Without that, every
     edit would stamp now() on every stage and falsify the funnel history.
   ───────────────────────────────────────────────────────────────────────── */

export function newStage(label, overrides = {}) {
  return {
    id: newId(),
    label,
    status: 'upcoming',
    // The round's one date. Optional — usually unknown until the company
    // announces it. `timeConfirmed` says whether a real clock time is known.
    scheduledAt: null,
    legacyStageDate: null,
    timeConfirmed: false,
    statusChangedAt: new Date().toISOString(),
    calendarEventId: null,
    ...overrides,
  }
}

/** The ONLY way to change a stage's status. Stamps statusChangedAt iff the
    status actually changed; a no-op "change" preserves history. */
export function withStatus(stage, status, now = new Date().toISOString()) {
  if (stage.status === status) return stage
  return { ...stage, status, statusChangedAt: now }
}

/* ── one-click advance ────────────────────────────────────────────────────
   What the advance button does to a timeline, as two indices: everything up
   to and including `clearTo` becomes 'cleared', and `startAt` becomes
   'in-progress'. `curIdx` is the furthest stage already underway (-1 when
   nothing has started), which the panel also uses for its progress note and
   for hiding the button once the pipeline is done.

   Position 0 — the "Applied" stage, matched by POSITION because labels are
   user-editable and rename freely — is special: it has no meaningful
   "in progress". A person has either submitted an application or has not.
   So advancing into it steps straight through to cleared. Every other round
   keeps the three-state walk, where "sat it, waiting on the result" is a
   real state worth tracking separately.

   This governs the BUTTON only. The per-stage status dropdown still offers
   all four values on every stage, Applied included, for whatever edge case
   wants one recorded by hand. */
export function advanceTargets(stages) {
  const curIdx = (stages || []).reduce(
    (acc, st, i) => (st.status === 'cleared' || st.status === 'in-progress' ? i : acc), -1)
  const nextIdx = curIdx + 1
  // Applied is the stage being advanced INTO → clear it and move past it, so
  // one click lands where two used to.
  if (nextIdx === 0) return { curIdx, clearTo: 0, startAt: 1 }
  return { curIdx, clearTo: curIdx, startAt: nextIdx }
}

/* ── round template picker (application creation) ─────────────────────────
   Most companies: one OA, 1–2 interviews. Some: two OAs. Rare: three.
   Interviews capped at 5. 'Applied' opens and 'Decision' closes every
   pipeline; the picker chooses what sits between. */

export const TEMPLATE_ROUNDS = [
  'OA 1', 'OA 2', 'OA 3',
  'Interview Round 1', 'Interview Round 2', 'Interview Round 3', 'Interview Round 4', 'Interview Round 5',
]

export const DEFAULT_SELECTED = ['OA 1', 'Interview Round 1']

export function buildStagesFromTemplate(selected) {
  const middle = TEMPLATE_ROUNDS.filter((r) => selected.includes(r))
  const labels = ['Applied', ...middle, 'Decision']
  // Every stage starts 'upcoming', Applied included. Adding a record usually
  // means "tracking this, planning to apply" — not "already submitted" — so
  // the user clears Applied themselves once they actually register, exactly
  // as they clear any other stage.
  return labels.map((l) => newStage(l))
}
