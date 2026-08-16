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

/* ── reading the round structure out of the message ───────────────────────
   Pre-selects the picker on the parse review screen when the announcement
   STATES its structure ("2 rounds of OA followed by 3 interviews"). Strictly
   textual: nothing here infers a process from the company, the role or the
   package — an unstated structure returns null and the caller falls back to
   DEFAULT_SELECTED, exactly as the manual form does.

   Deliberately narrow. Three shapes count as an explicit statement:
     "2 rounds of OA"      count + "rounds of" + kind
     "2 OA rounds"         count + kind + "rounds"
     "3 interviews"        count + plural kind
   A bare singular ("1 interview") does NOT count — it is far more often part
   of "Round 1 interview on Monday" than a statement of how many there are. */

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }
const NUM = '(\\d+|one|two|three|four|five|six)'
const OA_KIND = '(?:oa|online\\s+assessment|online\\s+test|coding\\s+test|aptitude\\s+test)'
const IV_KIND = '(?:(?:technical|tech|hr|managerial)\\s+)?interview'

function toCount(s) {
  const n = NUM_WORDS[String(s).toLowerCase()]
  return n == null ? Number(s) : n
}

function statedCount(text, kind) {
  const shapes = [
    `${NUM}\\s+rounds?\\s+of\\s+${kind}s?\\b`, // "2 rounds of OA"
    `${NUM}\\s+${kind}s?\\s+rounds?\\b`,       // "2 OA rounds"
    `${NUM}\\s+${kind}s\\b`,                   // "3 interviews" — plural only
  ]
  for (const shape of shapes) {
    // Reject "Round 2 interviews" and friends: there the number labels a
    // round, it does not count them.
    const m = new RegExp(`(?<!\\b(?:round|phase|stage)\\s{1,3})${shape}`, 'i').exec(text)
    if (m) {
      const n = toCount(m[1])
      if (Number.isFinite(n) && n > 0) return n
    }
  }
  return null
}

/** Explicitly-stated round structure → picker selection, or null when the
    text says nothing. A stated count for one kind leaves the other at the
    default of 1, rather than asserting the message ruled it out. */
export function roundsFromText(text) {
  if (!text || !String(text).trim()) return null
  const oa = statedCount(text, OA_KIND)
  const iv = statedCount(text, IV_KIND)
  if (oa == null && iv == null) return null

  const cap = (n, max) => Math.min(n, max)
  const out = []
  for (let i = 1; i <= cap(oa ?? 1, 3); i++) out.push(`OA ${i}`)
  for (let i = 1; i <= cap(iv ?? 1, 5); i++) out.push(`Interview Round ${i}`)
  return out
}

export function buildStagesFromTemplate(selected) {
  const middle = TEMPLATE_ROUNDS.filter((r) => selected.includes(r))
  const labels = ['Applied', ...middle, 'Decision']
  // Every stage starts 'upcoming', Applied included. Adding a record usually
  // means "tracking this, planning to apply" — not "already submitted" — so
  // the user clears Applied themselves once they actually register, exactly
  // as they clear any other stage.
  return labels.map((l) => newStage(l))
}
