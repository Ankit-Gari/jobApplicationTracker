// F15 — deadline collection combines both tiers, filters, and sorts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectDeadlines, relativeTime, urgency, hasApplied } from '../src/lib/deadlines.js'

const NOW = Date.parse('2026-08-11T00:00:00Z')
const D = 86400000, H = 3600000
const iso = (ms) => new Date(NOW + ms).toISOString()

const apps = [
  { id: 'a', status: 'Applied', eligibilityStatus: 'eligible', deadlineAt: iso(2 * D), stages: [] },
  { id: 'b', status: 'OA/Screening', eligibilityStatus: 'not_eligible', deadlineAt: iso(1 * D), stages: [] },
  { id: 'c', status: 'Interview', eligibilityStatus: 'eligible', deadlineAt: iso(-3 * D), // past reg, but a round is coming
    stages: [{ label: 'HR', status: 'upcoming', scheduledAt: iso(5 * D) }] },
  { id: 'd', status: 'Rejected', eligibilityStatus: 'eligible', deadlineAt: iso(3 * D), stages: [] },
  { id: 'e', status: 'Applied', eligibilityStatus: 'unknown', deadlineAt: iso(20 * D), stages: [] }, // beyond 14d
  { id: 'f', status: 'Interview', eligibilityStatus: 'eligible', deadlineAt: null,
    stages: [{ label: 'OA 1', status: 'cleared', scheduledAt: iso(1 * D) }, // cleared → not upcoming
             { label: 'R1', status: 'in-progress', scheduledAt: iso(6 * H) }] },
]

test('combines both tiers, drops rejected/past/beyond-horizon, sorts ascending', () => {
  const items = collectDeadlines(apps, { now: NOW })
  assert.deepEqual(items.map((i) => [i.app.id, i.kind]), [
    ['f', 'round'], ['b', 'registration'], ['a', 'registration'], ['c', 'round'],
  ])
})

/* A registration deadline is an obligation only until registration is done.
   Keyed off the FIRST stage (sort_order 0), never off its label — labels are
   user-editable, so "Applied" may well have been renamed. */
const applied = (status, label = 'Applied') => [{ label, status, scheduledAt: null }]

test('a cleared first stage suppresses that app\'s registration deadline', () => {
  // The live Futures First case: Applied cleared, deadline still 28 min out.
  const ff = { id: 'ff', status: 'Applied', eligibilityStatus: 'eligible',
    deadlineAt: iso(28 * 60000), stages: applied('cleared') }
  const items = collectDeadlines([ff], { now: NOW })
  assert.deepEqual(items, [], 'nothing left to act on — must not show an Apply CTA')
})

test('an un-cleared first stage still shows its registration deadline', () => {
  for (const st of ['upcoming', 'in-progress']) {
    const app = { id: 'x', status: 'Applied', eligibilityStatus: 'eligible',
      deadlineAt: iso(28 * 60000), stages: applied(st) }
    const items = collectDeadlines([app], { now: NOW })
    assert.deepEqual(items.map((i) => i.kind), ['registration'], `first stage ${st} → still actionable`)
  }
})

test('suppression matches by position, not by label', () => {
  const renamed = { id: 'r', status: 'Applied', deadlineAt: iso(1 * D), stages: applied('cleared', 'Registered on portal') }
  assert.deepEqual(collectDeadlines([renamed], { now: NOW }), [], 'a renamed first stage suppresses just the same')

  // ...and a LATER stage happening to be labelled "Applied" must not suppress.
  const misleading = { id: 'm', status: 'Applied', deadlineAt: iso(1 * D),
    stages: [{ label: 'Screening', status: 'upcoming' }, { label: 'Applied', status: 'cleared' }] }
  assert.deepEqual(collectDeadlines([misleading], { now: NOW }).map((i) => i.kind), ['registration'])
})

test('suppression never touches stage-round entries', () => {
  // Applied cleared, but an OA is scheduled in 2 days — that round still stands.
  const app = { id: 'o', status: 'OA/Screening', deadlineAt: iso(1 * D),
    stages: [{ label: 'Applied', status: 'cleared' }, { label: 'OA 1', status: 'upcoming', scheduledAt: iso(2 * D) }] }
  const items = collectDeadlines([app], { now: NOW })
  assert.deepEqual(items.map((i) => i.kind), ['round'], 'registration suppressed, round kept')
})

test('hasApplied: empty/missing stages are never "applied"', () => {
  assert.equal(hasApplied({ stages: [] }), false)
  assert.equal(hasApplied({}), false)
  assert.equal(hasApplied({ stages: [{ label: 'Applied', status: 'cleared' }] }), true)
})

test('hideNotEligible removes not_eligible apps', () => {
  const items = collectDeadlines(apps, { now: NOW, hideNotEligible: true })
  assert.ok(!items.some((i) => i.app.id === 'b'))
})

test('relative time reads naturally', () => {
  assert.equal(relativeTime(iso(1 * D + 4 * H), NOW), '1 day 4 hours')
  assert.equal(relativeTime(iso(3 * H + 20 * 60000), NOW), '3 hours 20 min')
  assert.equal(relativeTime(iso(12 * 60000), NOW), '12 min')
})

test('urgency thresholds: red <24h, amber <72h', () => {
  assert.equal(urgency(iso(6 * H), NOW), 'red')
  assert.equal(urgency(iso(48 * H), NOW), 'amber')
  assert.equal(urgency(iso(100 * H), NOW), null)
})
