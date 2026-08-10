// F14 — bucket normalisation, funnel counts, median (not mean).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bucketOf, funnel, median, responseStats } from '../src/lib/metrics.js'

test('user-defined stage names normalise into canonical buckets', () => {
  assert.equal(bucketOf('Applied'), 'Applied')
  assert.equal(bucketOf('OA 2'), 'Screening')
  assert.equal(bucketOf('Game-Based Assessment'), 'Screening')
  assert.equal(bucketOf('Aptitude Test'), 'Screening')
  assert.equal(bucketOf('Technical Round 1'), 'Interview')
  assert.equal(bucketOf('HR'), 'Interview')
  assert.equal(bucketOf('Partner Round'), 'Interview')
  assert.equal(bucketOf('Decision'), 'Offer')
})

const stage = (label, status, at) => ({ label, status, statusChangedAt: at })
const APPS = [
  { status: 'Applied', stages: [stage('Applied', 'cleared', '2026-08-01T00:00:00Z'), stage('OA 1', 'upcoming', '2026-08-01T00:00:00Z')] },
  { status: 'OA/Screening', stages: [stage('Applied', 'cleared', '2026-08-01T00:00:00Z'), stage('OA 1', 'in-progress', '2026-08-03T00:00:00Z')] },
  { status: 'Interview', stages: [stage('Applied', 'cleared', '2026-08-01T00:00:00Z'), stage('OA 1', 'cleared', '2026-08-11T00:00:00Z'), stage('R1', 'in-progress', '2026-08-15T00:00:00Z')] },
  { status: 'Offer', stages: [stage('Applied', 'cleared', '2026-08-01T00:00:00Z'), stage('OA 1', 'cleared', '2026-08-02T00:00:00Z'), stage('Decision', 'cleared', '2026-08-09T00:00:00Z')] },
  { status: 'Rejected', stages: [stage('Applied', 'cleared', '2026-08-01T00:00:00Z'), stage('OA 1', 'rejected', '2026-08-05T00:00:00Z')] },
]

test('funnel counts reaching each bucket, with counts beside percentages', () => {
  const f = funnel(APPS)
  assert.deepEqual(f.map((r) => [r.bucket, r.count]), [['Applied', 5], ['Screening', 4], ['Interview', 1], ['Offer', 1]])
  assert.equal(f[1].ofPrevious.pct, 80)
  assert.deepEqual([f[1].ofPrevious.n, f[1].ofPrevious.of], [4, 5])
  // a rejected Decision stage is NOT an offer; only status==='Offer' counts
  assert.equal(f[3].count, 1)
})

test('median resists the six-week outlier that would wreck a mean', () => {
  assert.equal(median([1, 2, 100]), 2)
  assert.equal(median([1, 2, 3, 100]), 2.5)
  assert.equal(median([]), null)
})

test('response time: applied → first subsequent transition, per app', () => {
  const r = responseStats(APPS)
  // deltas: app2: 2d, app3: 10d, app4: 1d, app5: 4d (app1 has no transition)
  assert.equal(r.sampleSize, 4)
  assert.equal(r.medianDays, 3) // median of [2,10,1,4]
})
