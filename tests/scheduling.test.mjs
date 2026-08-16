// Chronological validation of scheduled rounds — position-based, never label-based.
// findScheduleViolations REPORTS; blockingViolations decides what stops a save.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findScheduleViolations, blockingViolations, violationsFor } from '../src/lib/scheduling.js'

// 15 Aug 2026, IST wall-clock helper.
const at = (day, hour = 10, min = 0) =>
  new Date(`2026-08-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+05:30`).toISOString()

const DEADLINE = at(15, 23, 59)

// Slot 0 is always 'Applied'; the rounds start at index 1.
const applied = { id: 's0', label: 'Applied', scheduledAt: at(14) }
const pipeline = (...rounds) => [applied, ...rounds]

test('in-order rounds after the deadline produce no violations', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(17) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(18) },
    { id: 's3', label: 'Interview Round 1', scheduledAt: at(20) },
  )
  assert.deepEqual(findScheduleViolations(stages, DEADLINE), [])
})

test('same day and same exact time are allowed — only strictly-earlier is a violation', () => {
  const sameDay = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(18, 9) },
    { id: 's2', label: 'Interview Round 1', scheduledAt: at(18, 16) }, // later that day
    { id: 's3', label: 'HR', scheduledAt: at(18, 16) },                // identical timestamp
  )
  assert.deepEqual(findScheduleViolations(sameDay, DEADLINE), [])
})

test('a round strictly before an earlier round is flagged, naming that round', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(17) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(16) }, // before the OA
  )
  const v = findScheduleViolations(stages, DEADLINE)
  assert.equal(v.length, 1)
  assert.equal(v[0].kind, 'predecessor')
  assert.equal(v[0].stageId, 's2')
  assert.equal(v[0].againstLabel, 'Online Assessment')
  assert.equal(v[0].againstAt, at(17))
})

test('a round strictly before the registration deadline is flagged against the deadline', () => {
  const stages = pipeline({ id: 's1', label: 'Online Assessment', scheduledAt: at(14) })
  const v = findScheduleViolations(stages, DEADLINE)
  assert.equal(v.length, 1)
  assert.equal(v[0].kind, 'deadline')
  assert.equal(v[0].stageId, 's1')
  assert.equal(v[0].againstAt, DEADLINE)
  assert.equal(v[0].againstLabel, null)
})

test('a round can break both rules at once and reports both', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(17) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(14) }, // before OA AND before deadline
  )
  const kinds = findScheduleViolations(stages, DEADLINE).map((x) => x.kind).sort()
  assert.deepEqual(kinds, ['deadline', 'predecessor'])
})

test('null scheduled_at rounds are skipped and do not break the chain', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(17) },
    { id: 's2', label: 'Group Discussion', scheduledAt: null },   // unscheduled, between two scheduled
    { id: 's3', label: 'Interview Round 1', scheduledAt: at(19) },
  )
  assert.deepEqual(findScheduleViolations(stages, DEADLINE), [])

  // ...and the unscheduled round itself is never the subject of a violation.
  const withBreak = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(17) },
    { id: 's2', label: 'Group Discussion', scheduledAt: null },
    { id: 's3', label: 'Interview Round 1', scheduledAt: at(16) }, // still measured against the OA
  )
  const v = findScheduleViolations(withBreak, DEADLINE)
  assert.equal(v.length, 1)
  assert.equal(v[0].stageId, 's3')
  assert.equal(v[0].againstLabel, 'Online Assessment')
})

test('reordering alone creates the violation — same dates, swapped positions', () => {
  const oa = { id: 's1', label: 'Online Assessment', scheduledAt: at(17) }
  const gd = { id: 's2', label: 'Group Discussion', scheduledAt: at(18) }

  assert.deepEqual(findScheduleViolations(pipeline(oa, gd), DEADLINE), [])

  const moved = findScheduleViolations(pipeline(gd, oa), DEADLINE)
  assert.equal(moved.length, 1)
  assert.equal(moved[0].stageId, 's1')
  assert.equal(moved[0].againstLabel, 'Group Discussion')
})

test('the binding constraint is the latest prior round, not the immediately preceding one', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(20) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(19) },      // violates s1
    { id: 's3', label: 'Interview Round 1', scheduledAt: at(19, 12) }, // after s2, still before s1
  )
  const v = findScheduleViolations(stages, DEADLINE)
  assert.deepEqual(v.map((x) => x.stageId), ['s2', 's3'])
  assert.equal(v[1].againstLabel, 'Online Assessment')
})

test("slot 0 is excluded: 'Applied' before the deadline is normal, not a violation", () => {
  // Applied on the 14th, deadline the 15th — the ordinary case.
  const stages = pipeline({ id: 's1', label: 'Online Assessment', scheduledAt: at(16) })
  assert.deepEqual(findScheduleViolations(stages, DEADLINE), [])

  // Slot 0 also never constrains the rounds below it.
  const lateApplied = [
    { id: 's0', label: 'Applied', scheduledAt: at(30) },
    { id: 's1', label: 'Online Assessment', scheduledAt: at(16) },
  ]
  assert.deepEqual(findScheduleViolations(lateApplied, DEADLINE), [])
})

test('a null deadline_at disables rule 2 but leaves rule 1 intact', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(2) }, // long before any deadline
    { id: 's2', label: 'Group Discussion', scheduledAt: at(1) },
  )
  const v = findScheduleViolations(stages, null)
  assert.equal(v.length, 1)
  assert.equal(v[0].kind, 'predecessor')
})

test('empty and absent stage lists are safe', () => {
  assert.deepEqual(findScheduleViolations([], DEADLINE), [])
  assert.deepEqual(findScheduleViolations(undefined, DEADLINE), [])
  assert.deepEqual(findScheduleViolations([applied], DEADLINE), [])
})

test('violationsFor narrows to one stage', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(17) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(14) },
  )
  const all = findScheduleViolations(stages, DEADLINE)
  assert.equal(violationsFor(all, 's2').length, 2)
  assert.deepEqual(violationsFor(all, 's1'), [])
  assert.deepEqual(violationsFor(all, 'nope'), [])
})

/* ── blocking policy ──────────────────────────────────────────────────────
   The UI treats a non-empty blockingViolations list as a hard stop: the
   value is not persisted, the message goes red, saving is disabled. The one
   carve-out is a round that already happened. */

const NOW = Date.parse('2026-08-16T12:00:00+05:30')
// Deadline well before the past rounds below, so those fixtures isolate
// ordering violations without also tripping rule 2.
const EARLY_DEADLINE = at(10, 23, 59)

test('a future out-of-order round blocks', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(20) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(19) },
  )
  const b = blockingViolations(stages, DEADLINE, NOW)
  assert.equal(b.length, 1)
  assert.equal(b[0].stageId, 's2')
})

test('a PAST out-of-order round is reported but never blocks', () => {
  // Both rounds already happened, GD before the OA above it.
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(15, 9) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(15, 8) },
  )
  assert.equal(findScheduleViolations(stages, EARLY_DEADLINE).length, 1) // still reported
  assert.deepEqual(blockingViolations(stages, EARLY_DEADLINE, NOW), []) // but not blocking
})

test('a past round before the registration deadline does not block either', () => {
  const stages = pipeline({ id: 's1', label: 'Online Assessment', scheduledAt: at(14) })
  assert.equal(findScheduleViolations(stages, DEADLINE)[0].kind, 'deadline')
  assert.deepEqual(blockingViolations(stages, DEADLINE, NOW), [])
})

test('past and future violations in one timeline: only the future one blocks', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(15, 9) },
    { id: 's2', label: 'Group Discussion', scheduledAt: at(15, 8) },  // past, out of order
    { id: 's3', label: 'Interview Round 1', scheduledAt: at(25) },
    { id: 's4', label: 'HR', scheduledAt: at(24) },                   // future, out of order
  )
  assert.equal(findScheduleViolations(stages, EARLY_DEADLINE).length, 2)
  const b = blockingViolations(stages, EARLY_DEADLINE, NOW)
  assert.deepEqual(b.map((v) => v.stageId), ['s4'])
})

test('a round exactly at now counts as future and blocks', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(20) },
    { id: 's2', label: 'Group Discussion', scheduledAt: new Date(NOW).toISOString() },
  )
  assert.equal(blockingViolations(stages, DEADLINE, NOW).length, 1)
})

test('reordering into a future violation blocks; the same swap in the past does not', () => {
  const futureA = { id: 'f1', label: 'Online Assessment', scheduledAt: at(20) }
  const futureB = { id: 'f2', label: 'Group Discussion', scheduledAt: at(21) }
  assert.deepEqual(blockingViolations(pipeline(futureA, futureB), DEADLINE, NOW), [])
  assert.equal(blockingViolations(pipeline(futureB, futureA), DEADLINE, NOW).length, 1)

  const pastA = { id: 'p1', label: 'Online Assessment', scheduledAt: at(15, 9) }
  const pastB = { id: 'p2', label: 'Group Discussion', scheduledAt: at(15, 10) }
  assert.deepEqual(blockingViolations(pipeline(pastB, pastA), DEADLINE, NOW), [])
})

test('a clean timeline blocks nothing, and nulls still never block', () => {
  const stages = pipeline(
    { id: 's1', label: 'Online Assessment', scheduledAt: at(20) },
    { id: 's2', label: 'Group Discussion', scheduledAt: null },
    { id: 's3', label: 'Interview Round 1', scheduledAt: at(22) },
  )
  assert.deepEqual(blockingViolations(stages, DEADLINE, NOW), [])
})
