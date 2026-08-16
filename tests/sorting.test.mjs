// List sort orders. Sorting re-orders the filtered set; it never filters.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appliedAt, byTimestamp, comparatorFor,
  APPLICATION_SORTS, DEFAULT_APPLICATION_SORT,
  rejectedAt, REJECTED_SORTS, DEFAULT_REJECTED_SORT,
} from '../src/lib/sorting.js'

const at = (iso) => iso + 'T00:00:00.000Z'
// Applied stage first (sort_order 0), then whatever rounds follow.
const app = (id, appliedIso, deadline, extra = []) => ({
  id, deadlineAt: deadline ? at(deadline) : null,
  stages: [{ label: 'Applied', status: 'cleared', statusChangedAt: appliedIso ? at(appliedIso) : null }, ...extra],
})

const order = (apps, value) =>
  apps.slice().sort(comparatorFor(APPLICATION_SORTS, value, DEFAULT_APPLICATION_SORT)).map((a) => a.id)

const APPS = [
  app('mar', '2026-03-01', '2026-12-01'),
  app('jan', '2026-01-15', '2026-10-01'),
  app('aug', '2026-08-10', '2026-11-01'),
]

test('applied date sorts both directions, and they are exact reverses', () => {
  assert.deepEqual(order(APPS, 'applied-newest'), ['aug', 'mar', 'jan'])
  assert.deepEqual(order(APPS, 'applied-oldest'), ['jan', 'mar', 'aug'])
})

test('deadline stays the default and is unchanged by the new options', () => {
  assert.equal(DEFAULT_APPLICATION_SORT, 'deadline')
  assert.deepEqual(order(APPS, 'deadline'), ['jan', 'aug', 'mar'])
  // ...and is what an unknown or absent stored value falls back to.
  assert.deepEqual(order(APPS, 'nonsense-value'), ['jan', 'aug', 'mar'])
  assert.deepEqual(order(APPS, undefined), ['jan', 'aug', 'mar'])
})

test('applied date is the Applied stage transition, not the record creation', () => {
  // A record typed in late for an application submitted early must sort by
  // the stage, which is the whole point of not using applications.created_at.
  const a = app('early-applied', '2026-01-01', null)
  a.createdAt = at('2026-09-09') // present on the row, deliberately ignored
  assert.equal(appliedAt(a), at('2026-01-01'))
})

test('the Applied stage is matched by position, never by label', () => {
  const renamed = { stages: [{ label: 'Registered on portal', status: 'cleared', statusChangedAt: at('2026-02-02') }] }
  assert.equal(appliedAt(renamed), at('2026-02-02'))

  // A LATER stage labelled "Applied" must not be picked up.
  const misleading = { stages: [
    { label: 'Screening', status: 'cleared', statusChangedAt: at('2026-05-05') },
    { label: 'Applied', status: 'cleared', statusChangedAt: at('2026-01-01') },
  ] }
  assert.equal(appliedAt(misleading), at('2026-05-05'))
})

test('rows with no usable date sort last in BOTH directions, never dropped', () => {
  const undated = { id: 'undated', deadlineAt: null, stages: [] }
  const set = [undated, ...APPS]
  for (const value of ['applied-newest', 'applied-oldest']) {
    const got = order(set, value)
    assert.equal(got.length, 4, `${value} must not drop the undated row`)
    assert.equal(got[got.length - 1], 'undated', `${value} parks it last`)
  }
})

test('appliedAt tolerates missing or empty stages', () => {
  assert.equal(appliedAt({}), null)
  assert.equal(appliedAt({ stages: [] }), null)
  assert.equal(appliedAt({ stages: [{ label: 'Applied', status: 'upcoming', statusChangedAt: null }] }), null)
})

test('byTimestamp is a total order — equal values tie rather than swapping', () => {
  const same = at('2026-04-04')
  const cmp = byTimestamp((x) => x.t, -1)
  assert.equal(cmp({ t: same }, { t: same }), 0)
  assert.equal(cmp({ t: null }, { t: null }), 0)
})

test('sorting does not mutate the array it is given', () => {
  const original = APPS.slice()
  order(APPS, 'applied-newest')
  assert.deepEqual(APPS.map((a) => a.id), original.map((a) => a.id))
})

/* ── Rejected list ────────────────────────────────────────────────────────
   Sorted by when the rejection actually happened, which is a stage
   transition, not the application's deadline. */

const rejectedApp = (id, rejectedIso, deadline, label = 'OA/Screening') => ({
  id, deadlineAt: deadline ? at(deadline) : null,
  stages: [
    { label: 'Applied', status: 'cleared', statusChangedAt: at('2026-01-01') },
    { label, status: 'rejected', statusChangedAt: rejectedIso ? at(rejectedIso) : null },
  ],
})

const rejOrder = (apps, value) =>
  apps.slice().sort(comparatorFor(REJECTED_SORTS, value, DEFAULT_REJECTED_SORT)).map((a) => a.id)

const REJ = [
  rejectedApp('may', '2026-05-01', '2026-12-01'),
  rejectedApp('feb', '2026-02-01', '2026-06-01'),
  rejectedApp('sep', '2026-09-01', '2026-07-01'),
]

test('rejected: recency is the default, and it is not the deadline order', () => {
  assert.equal(DEFAULT_REJECTED_SORT, 'rejected-newest')
  assert.deepEqual(rejOrder(REJ, undefined), ['sep', 'may', 'feb'], 'default = most recent first')
  assert.deepEqual(rejOrder(REJ, 'rejected-oldest'), ['feb', 'may', 'sep'])
  // Deadline order is genuinely different, so the control is doing real work.
  assert.deepEqual(rejOrder(REJ, 'deadline'), ['feb', 'sep', 'may'])
})

test('rejection date comes from the rejected stage, not the Applied stage', () => {
  // Every fixture shares an Applied date; only the rejection differs.
  assert.equal(rejectedAt(REJ[0]), at('2026-05-01'))
  assert.equal(appliedAt(REJ[0]), at('2026-01-01'))
})

test('multiple rejected stages: the latest transition wins (the real close-out)', () => {
  const twice = { id: 'twice', deadlineAt: null, stages: [
    { label: 'Applied', status: 'rejected', statusChangedAt: at('2026-03-01') },
    { label: 'OA/Screening', status: 'rejected', statusChangedAt: at('2026-04-01') },
  ] }
  assert.equal(rejectedAt(twice), at('2026-04-01'))

  // Order within the array must not change the answer.
  const reversed = { ...twice, stages: twice.stages.slice().reverse() }
  assert.equal(rejectedAt(reversed), at('2026-04-01'))
})

test('a Rejected app with NO rejected stage is parked last, never dropped', () => {
  // Reachable: the manual form's Status dropdown sets overall_status without
  // touching stages. Must not crash, must not vanish.
  const orphan = { id: 'orphan', deadlineAt: at('2026-01-01'),
    stages: [{ label: 'Applied', status: 'cleared', statusChangedAt: at('2026-01-01') }] }
  assert.equal(rejectedAt(orphan), null)

  for (const value of ['rejected-newest', 'rejected-oldest']) {
    const got = rejOrder([...REJ, orphan], value)
    assert.equal(got.length, 4, `${value} keeps the row`)
    assert.equal(got[got.length - 1], 'orphan', `${value} parks it last`)
  }
})

test('rejectedAt ignores non-rejected stages and missing timestamps', () => {
  assert.equal(rejectedAt({ stages: [] }), null)
  assert.equal(rejectedAt({}), null)
  assert.equal(rejectedAt({ stages: [{ status: 'rejected', statusChangedAt: null }] }), null)
  assert.equal(rejectedAt({ stages: [{ status: 'cleared', statusChangedAt: at('2026-01-01') }] }), null)
})

test('the two lists keep independent sort options', () => {
  // A value valid on one list must not silently apply on the other; it falls
  // back to that list's own default instead.
  assert.ok(!REJECTED_SORTS.some((s) => s.value === 'applied-newest'))
  assert.ok(!APPLICATION_SORTS.some((s) => s.value === 'rejected-newest'))
  assert.deepEqual(rejOrder(REJ, 'applied-newest'), rejOrder(REJ, DEFAULT_REJECTED_SORT))
})
