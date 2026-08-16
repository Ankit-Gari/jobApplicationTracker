// F13 — status_changed_at discipline. Run: node --test tests/
//
// F14's funnel and response-time metrics read status_changed_at, so the
// invariant is strict: EVERY status transition stamps it; a non-transition
// never does; template stages carry their creation time (NOT NULL column).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newStage, withStatus, buildStagesFromTemplate, advanceTargets, roundsFromText, TEMPLATE_ROUNDS, DEFAULT_SELECTED } from '../src/lib/stages.js'

const STATUSES = ['upcoming', 'in-progress', 'cleared', 'rejected']

test('every distinct status transition updates status_changed_at', () => {
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      if (from === to) continue
      const s = { ...newStage('R1'), status: from, statusChangedAt: '2026-01-01T00:00:00.000Z' }
      const out = withStatus(s, to, '2026-08-11T10:00:00.000Z')
      assert.equal(out.status, to, `${from}→${to} sets status`)
      assert.equal(out.statusChangedAt, '2026-08-11T10:00:00.000Z', `${from}→${to} stamps timestamp`)
    }
  }
})

test('a no-op status "change" preserves the existing timestamp', () => {
  for (const st of STATUSES) {
    const s = { ...newStage('R1'), status: st, statusChangedAt: '2026-01-01T00:00:00.000Z' }
    const out = withStatus(s, st, '2026-08-11T10:00:00.000Z')
    assert.equal(out.statusChangedAt, '2026-01-01T00:00:00.000Z', `${st}→${st} must not restamp`)
  }
})

test('withStatus does not mutate its input', () => {
  const s = { ...newStage('R1'), status: 'upcoming', statusChangedAt: 'T0' }
  withStatus(s, 'cleared', 'T1')
  assert.equal(s.status, 'upcoming')
  assert.equal(s.statusChangedAt, 'T0')
})

test('new stages carry a creation timestamp (column is NOT NULL)', () => {
  const s = newStage('OA 1')
  assert.ok(s.statusChangedAt, 'statusChangedAt set at creation')
  assert.ok(!Number.isNaN(Date.parse(s.statusChangedAt)))
})

test('template: Applied first, Decision last, chosen rounds between, in canonical order', () => {
  const stages = buildStagesFromTemplate(['Interview Round 2', 'OA 1', 'Interview Round 1'])
  assert.deepEqual(stages.map((s) => s.label), ['Applied', 'OA 1', 'Interview Round 1', 'Interview Round 2', 'Decision'])
  assert.ok(stages.every((s) => s.statusChangedAt))
})

// Creating a record means "tracking this", not "already submitted". Applied
// starts upcoming like every other stage; the user clears it when they
// actually register. (F15 suppresses the registration deadline off exactly
// that status, so a wrong default hid live deadlines.)
test('template: every stage starts upcoming — Applied is not pre-cleared', () => {
  const stages = buildStagesFromTemplate(DEFAULT_SELECTED)
  assert.equal(stages[0].label, 'Applied')
  assert.ok(stages.every((s) => s.status === 'upcoming'), 'no stage is pre-cleared')
})

test('template: single-interview company works', () => {
  const stages = buildStagesFromTemplate(['Interview Round 1'])
  assert.deepEqual(stages.map((s) => s.label), ['Applied', 'Interview Round 1', 'Decision'])
})

test('template: OA → 2 technical → 1 HR shape is expressible (3 middle rounds)', () => {
  const stages = buildStagesFromTemplate(['OA 1', 'Interview Round 1', 'Interview Round 2', 'Interview Round 3'])
  assert.equal(stages.length, 6) // Applied + 4 + Decision — rename freely after
})

test('interviews cap at 5 in the template list', () => {
  assert.equal(TEMPLATE_ROUNDS.filter((r) => r.startsWith('Interview')).length, 5)
  assert.equal(TEMPLATE_ROUNDS.filter((r) => r.startsWith('OA')).length, 3)
  assert.ok(DEFAULT_SELECTED.every((r) => TEMPLATE_ROUNDS.includes(r)))
})

/* ── one-click advance ──────────────────────────────────────────────────────
   Applied (position 0) has no meaningful "in progress" — you have either
   submitted or you have not — so the button steps straight through it. Every
   other round keeps the three-state walk, where "sat it, waiting on the
   result" is a state worth recording on its own. */

// Applies what advanceTargets describes, exactly as the detail panel does.
const advance = (stages) => {
  const { clearTo, startAt } = advanceTargets(stages)
  return stages.map((st, i) => (i <= clearTo ? { ...st, status: 'cleared' }
    : i === startAt ? { ...st, status: 'in-progress' } : st))
}
const pipeline = (...statuses) =>
  ['Applied', 'OA 1', 'Interview Round 1', 'Decision'].map((label, i) => ({ label, status: statuses[i] || 'upcoming' }))

test('advance skips in-progress for Applied: one click goes straight to cleared', () => {
  const fresh = pipeline() // a just-created application — everything upcoming
  const { curIdx, clearTo, startAt } = advanceTargets(fresh)
  assert.equal(curIdx, -1, 'nothing underway yet')
  assert.equal(clearTo, 0, 'Applied is cleared by this click')
  assert.equal(startAt, 1, 'and the click lands on the round after it')

  const after = advance(fresh)
  assert.equal(after[0].status, 'cleared', 'Applied must NOT stop at in-progress')
  assert.equal(after[1].status, 'in-progress')
  assert.deepEqual(after.slice(2).map((s) => s.status), ['upcoming', 'upcoming'])
})

test('the button names the stage the click moves you to, skipping past Applied', () => {
  const { startAt } = advanceTargets(pipeline())
  assert.equal(pipeline()[startAt].label, 'OA 1', 'reads "Mark cleared → OA 1", not "→ Applied"')
})

test('every other stage keeps the three-state walk', () => {
  // Applied cleared, OA 1 underway → clearing OA 1 must LAND on in-progress
  // for the next round, not skip it.
  const mid = pipeline('cleared', 'in-progress')
  assert.deepEqual(advanceTargets(mid), { curIdx: 1, clearTo: 1, startAt: 2 })
  const after = advance(mid)
  assert.deepEqual(after.map((s) => s.status), ['cleared', 'cleared', 'in-progress', 'upcoming'])

  // ...and the interview round behaves the same way one step later.
  const late = pipeline('cleared', 'cleared', 'in-progress')
  assert.deepEqual(advanceTargets(late), { curIdx: 2, clearTo: 2, startAt: 3 })
})

test('the skip fires on position 0 only, never on a stage labelled "Applied"', () => {
  // A pipeline whose first round was renamed still skips...
  const renamed = [{ label: 'Registered on portal', status: 'upcoming' }, { label: 'OA 1', status: 'upcoming' }]
  assert.deepEqual(advanceTargets(renamed), { curIdx: -1, clearTo: 0, startAt: 1 })

  // ...and a LATER stage labelled "Applied" gets no special treatment.
  const misleading = [{ label: 'Screening', status: 'cleared' }, { label: 'Applied', status: 'upcoming' }]
  assert.deepEqual(advanceTargets(misleading), { curIdx: 0, clearTo: 0, startAt: 1 })
})

test('advancing a resumed pipeline does not re-open earlier cleared rounds', () => {
  const after = advance(pipeline('cleared', 'cleared', 'in-progress'))
  assert.deepEqual(after.map((s) => s.status), ['cleared', 'cleared', 'cleared', 'in-progress'])
})

test('a one-stage pipeline clears Applied with nothing to move on to', () => {
  const solo = [{ label: 'Applied', status: 'upcoming' }]
  const { clearTo, startAt } = advanceTargets(solo)
  assert.equal(clearTo, 0)
  assert.equal(startAt, 1, 'out of range → the panel shows "Complete", not a stage name')
  assert.deepEqual(advance(solo).map((s) => s.status), ['cleared'])
})

test('advanceTargets tolerates an empty timeline', () => {
  assert.deepEqual(advanceTargets([]), { curIdx: -1, clearTo: 0, startAt: 1 })
  assert.deepEqual(advanceTargets(undefined), { curIdx: -1, clearTo: 0, startAt: 1 })
})

/* ── round structure stated in the message ──────────────────────────────────
   Pre-selects the parse review screen's picker, but only from what the text
   actually says. Silence must return null so the caller falls back to the
   same default the manual form uses — never a guess from the company name. */

test('an explicitly stated structure is read out of the text', () => {
  assert.deepEqual(roundsFromText('2 rounds of OA followed by 3 interview rounds'),
    ['OA 1', 'OA 2', 'Interview Round 1', 'Interview Round 2', 'Interview Round 3'])
  assert.deepEqual(roundsFromText('Process: 2 OA rounds, then 2 technical interviews'),
    ['OA 1', 'OA 2', 'Interview Round 1', 'Interview Round 2'])
  // Number words count as much as digits.
  assert.deepEqual(roundsFromText('There will be two rounds of online assessment'),
    ['OA 1', 'OA 2', 'Interview Round 1'])
})

test('a count stated for one kind leaves the other at the default of 1', () => {
  // "3 interviews" says nothing about OAs — it must not assert zero of them.
  assert.deepEqual(roundsFromText('Shortlisted candidates sit 3 interviews'),
    ['OA 1', 'Interview Round 1', 'Interview Round 2', 'Interview Round 3'])
})

test('silence returns null so the caller uses the manual form default', () => {
  assert.equal(roundsFromText('Acme Corp is hiring SDE Interns. CGPA 7+. Apply by 20 Aug.'), null)
  assert.equal(roundsFromText(''), null)
  assert.equal(roundsFromText(null), null)
  assert.equal(roundsFromText('   '), null)
})

test('a round LABEL is not a round COUNT', () => {
  // The number here names a round; it does not say how many there are.
  assert.equal(roundsFromText('Round 2 interviews will be held on Monday'), null)
  assert.equal(roundsFromText('Stage 3 interview scheduled'), null)
  // A bare singular is too often part of "Round 1 interview" to trust.
  assert.equal(roundsFromText('1 interview'), null)
})

test('unrelated numbers never produce a selection', () => {
  assert.equal(roundsFromText('Stipend 50000 per month, 6 month duration'), null)
  assert.equal(roundsFromText('CGPA 7.5, 2 backlogs allowed, apply by 2 Sept'), null)
  assert.equal(roundsFromText('CTC 12 LPA'), null)
})

test('counts are capped at what the template offers (3 OA, 5 interviews)', () => {
  const out = roundsFromText('9 rounds of OA and 9 interview rounds')
  assert.deepEqual(out.filter((r) => r.startsWith('OA')), ['OA 1', 'OA 2', 'OA 3'])
  assert.equal(out.filter((r) => r.startsWith('Interview')).length, 5)
  // Everything it returns must be selectable in the picker.
  assert.ok(out.every((r) => TEMPLATE_ROUNDS.includes(r)))
})

test('whatever it returns builds a valid pipeline', () => {
  const stages = buildStagesFromTemplate(roundsFromText('2 rounds of OA, 2 interviews'))
  assert.deepEqual(stages.map((s) => s.label),
    ['Applied', 'OA 1', 'OA 2', 'Interview Round 1', 'Interview Round 2', 'Decision'])
  assert.ok(stages.every((s) => s.status === 'upcoming'))
})
