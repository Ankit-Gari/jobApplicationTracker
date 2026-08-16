// F11 — the intake-time eligibility check that replaced the persistent badge.
//
// The verdict is still computed and stored on every save; what changed is
// where it surfaces. It interrupts exactly once, at intake, and only on a
// hard fail — so the rule about WHICH verdicts warn is the part worth pinning.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeEligibility, failingSummary, shouldWarnAtIntake } from '../src/lib/eligibility.js'

// The real profile this app is used with.
const PROFILE = { cgpa: 7.414, tenthPercent: 90, twelfthPercent: 85, branch: 'CSE', branchAliases: [] }

test('only a hard fail interrupts a save', () => {
  assert.equal(shouldWarnAtIntake('not_eligible'), true)
  // Both of these mean "could not tell" — warning on them would fire on most
  // saves and turn the warning into wallpaper.
  assert.equal(shouldWarnAtIntake('borderline'), false)
  assert.equal(shouldWarnAtIntake('unknown'), false)
  assert.equal(shouldWarnAtIntake('eligible'), false)
  assert.equal(shouldWarnAtIntake(undefined), false)
})

test('a CGPA cutoff above the profile warns, and names the criterion', () => {
  const { status, reasons } = computeEligibility({ cgpaCutoff: 9.0 }, PROFILE)
  assert.equal(status, 'not_eligible')
  assert.ok(shouldWarnAtIntake(status))
  // A bare "not eligible" is unactionable — the failing number must be in it.
  assert.equal(failingSummary(reasons), 'CGPA: requires 9, yours 7.414')
})

test('a restricted branch that excludes the profile warns too', () => {
  const { status, reasons } = computeEligibility({ eligibleBranches: ['ECE', 'EEE'] }, PROFILE)
  assert.equal(status, 'not_eligible')
  assert.equal(failingSummary(reasons), 'Branch: requires ECE, EEE, yours CSE')
})

test('a cutoff the profile clears does NOT warn', () => {
  // Unstated cutoffs make this 'borderline', not 'eligible' — either way, quiet.
  const { status } = computeEligibility({ cgpaCutoff: 7.0 }, PROFILE)
  assert.ok(!shouldWarnAtIntake(status), `${status} must not interrupt`)
})

test('an announcement stating no criteria at all is silent', () => {
  const { status, reasons } = computeEligibility({}, PROFILE)
  assert.equal(status, 'unknown')
  assert.deepEqual(reasons, [])
  assert.ok(!shouldWarnAtIntake(status))
})

test('failingSummary lists every failing criterion, not just the first', () => {
  const { status, reasons } = computeEligibility({ cgpaCutoff: 9.0, tenthCutoff: 95 }, PROFILE)
  assert.equal(status, 'not_eligible')
  assert.equal(failingSummary(reasons), 'CGPA: requires 9, yours 7.414; 10th %: requires 95, yours 90')
})

test('failingSummary is empty when nothing failed', () => {
  assert.equal(failingSummary([]), '')
  assert.equal(failingSummary(null), '')
  assert.equal(failingSummary(computeEligibility({ cgpaCutoff: 7 }, PROFILE).reasons), '')
})
