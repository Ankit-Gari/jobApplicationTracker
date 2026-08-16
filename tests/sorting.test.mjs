// List sort orders. Sorting re-orders the filtered set; it never filters.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appliedAt, byTimestamp, comparatorFor,
  APPLICATION_SORTS, DEFAULT_APPLICATION_SORT,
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
