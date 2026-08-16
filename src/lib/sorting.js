import { byDeadlineAt } from './ui.js'

/* ─────────────────────────────────────────────────────────────────────────
   Sort orders for the All Applications and Rejected lists.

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

/** When the application was rejected — the transition time of the stage
    carrying 'rejected' ('rejected-here' in the database).

    The LATEST wins when more than one stage is marked: that is when the
    pipeline actually closed out. (Real data has such a row — BlackRock, with
    both Applied and OA/Screening marked, though on identical timestamps.)

    null when no stage carries it, which IS reachable even though the derived
    status normally guarantees one: the manual form's Status dropdown writes
    overall_status directly without touching stages. Callers must treat null
    as "undated", never as a crash or a reason to drop the row. */
export function rejectedAt(a) {
  let latest = null
  for (const s of a.stages || []) {
    if (s.status !== 'rejected' || !s.statusChangedAt) continue
    if (latest == null || s.statusChangedAt > latest) latest = s.statusChangedAt
  }
  return latest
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

export const REJECTED_SORTS = [
  { value: 'deadline', label: 'Deadline, soonest first', cmp: byDeadlineAt },
  { value: 'rejected-newest', label: 'Most recently rejected first', cmp: byTimestamp(rejectedAt, -1) },
  { value: 'rejected-oldest', label: 'Oldest rejection first', cmp: byTimestamp(rejectedAt, 1) },
]

export const DEFAULT_APPLICATION_SORT = 'deadline'
/* Recency, not deadline — this list exists to look back at what happened, and
   a closed-out application's registration deadline no longer means anything. */
export const DEFAULT_REJECTED_SORT = 'rejected-newest'

/** The comparator for `value`, falling back to `fallback` and then to a
    no-op, so an unknown stored value can never throw or blank the list. */
export function comparatorFor(sorts, value, fallback) {
  const hit = sorts.find((s) => s.value === value) || sorts.find((s) => s.value === fallback)
  return hit ? hit.cmp : () => 0
}
