import { byDeadlineAt } from './ui.js'

/* ─────────────────────────────────────────────────────────────────────────
   Sort orders for the All Applications list.

   Sorting RE-ORDERS whatever the Status/Source/Search filters produced — it
   never filters. The two are composed, never substituted.

   Every comparator here is total and null-safe, and an undated row sorts
   LAST in both directions rather than vanishing: a row that disappears from
   a list reads as data loss, not as a sort.
   ───────────────────────────────────────────────────────────────────────── */

/** When the person actually applied — the Applied stage's transition time.
    Position 0 (sort_order 0), matched by POSITION and never by label, the
    same rule F15's deadline suppression and the advance button follow.

    Deliberately NOT applications.created_at: that is when the record was
    typed in, which can be weeks off. status_changed_at is NOT NULL, carrying
    the row's creation time until the stage first transitions and the real
    date once the user marks Applied cleared. */
export function appliedAt(a) {
  return (a.stages || [])[0]?.statusChangedAt || null
}

/** Comparator over a nullable ISO timestamp read by `get`.
    dir 1 = oldest first, -1 = newest first. Undated rows sort last either way. */
export function byTimestamp(get, dir) {
  return function (a, b) {
    const x = get(a)
    const y = get(b)
    if (!x && !y) return 0
    if (!x) return 1
    if (!y) return -1
    // Early-out on equality: multiplying 0 by a negative dir yields -0, which
    // sorts fine but compares unequal to 0 under Object.is.
    if (x === y) return 0
    return (x < y ? -1 : 1) * dir
  }
}

/* The dropdown's contents. `value` is what lands in app state, so treat these
   strings as an interface rather than renaming them casually. */
export const APPLICATION_SORTS = [
  { value: 'deadline', label: 'Deadline, soonest first', cmp: byDeadlineAt },
  { value: 'applied-newest', label: 'Applied date, newest first', cmp: byTimestamp(appliedAt, -1) },
  { value: 'applied-oldest', label: 'Applied date, oldest first', cmp: byTimestamp(appliedAt, 1) },
]

export const DEFAULT_APPLICATION_SORT = 'deadline'

/** The comparator for `value`, falling back to `fallback` and then to a
    no-op, so an unknown stored value can never throw or blank the list. */
export function comparatorFor(sorts, value, fallback) {
  const hit = sorts.find((s) => s.value === value) || sorts.find((s) => s.value === fallback)
  return hit ? hit.cmp : () => 0
}
