// F15 — deadline collection combines both tiers, filters, and sorts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectDeadlines, relativeTime, urgency } from '../src/lib/deadlines.js'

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
