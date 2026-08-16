/* ─────────────────────────────────────────────────────────────────────────
   Chronological validation for scheduled rounds.

   Stated entirely in terms of POSITION (array index = sort_order), never
   stage labels. Labels are user-editable freeform text under F13, so any
   rule keyed on "OA" or "Interview" as a string breaks silently the first
   time somebody renames a round.

   The rules:
     1. A round may not be scheduled strictly before any round above it.
     2. A round may not be scheduled strictly before the application's
        registration deadline (deadline_at).
     3. Equal timestamps are fine. Same-day, same-minute — an OA and an
        interview on one date is an ordinary placement day, not an error.
     4. Rounds with no scheduled_at are skipped, and do not break the chain
        between the scheduled rounds either side of them.

   Slot 0 is excluded from both roles. It is the 'Applied' slot, not a round:
   it carries no user-editable date in the detail panel, and applying BEFORE
   the registration deadline is the normal case, not a violation. Including
   it would raise warnings against a date the user cannot see or correct.

   Violations BLOCK persistence, with one carve-out: a round already in the
   past is historical fact, not a scheduling mistake, so it is reported but
   never blocking. findScheduleViolations reports everything;
   blockingViolations applies that policy. Keeping them separate means the UI
   can show a past out-of-order round without refusing to save around it.
   ───────────────────────────────────────────────────────────────────────── */

const FIRST_ROUND = 1 // slot 0 is 'Applied' — see above

function ms(at) { return at ? new Date(at).getTime() : null }

/**
 * @param stages     in sort_order. Each: { id, label, scheduledAt }
 * @param deadlineAt the application's registration deadline (or null)
 * @returns array of violations, in stage order:
 *   { index, stageId, stageLabel, kind: 'predecessor' | 'deadline',
 *     at, againstAt, againstLabel }
 *   `againstLabel` is null for kind 'deadline'. A single stage can appear
 *   twice — once per kind — so the UI can name every constraint it broke.
 */
export function findScheduleViolations(stages, deadlineAt) {
  const list = stages || []
  const out = []
  const deadline = ms(deadlineAt)

  // The latest round scheduled so far, which is the real constraint: a round
  // must clear ALL its predecessors, and the latest one is the binding
  // constraint. Tracking it also means unscheduled rounds in between are
  // skipped without breaking the chain.
  let latest = null // { t, label }

  for (let i = FIRST_ROUND; i < list.length; i++) {
    const st = list[i]
    const t = ms(st?.scheduledAt)
    if (t == null) continue // rule 4

    if (deadline != null && t < deadline) {
      out.push({
        index: i, stageId: st.id, stageLabel: st.label, kind: 'deadline',
        at: st.scheduledAt, againstAt: deadlineAt, againstLabel: null,
      })
    }

    if (latest != null && t < latest.t) {
      out.push({
        index: i, stageId: st.id, stageLabel: st.label, kind: 'predecessor',
        at: st.scheduledAt, againstAt: latest.at, againstLabel: latest.label,
      })
    }

    // Strictly-later only, so the FIRST stage at a given time is the one
    // named — the earlier round in the list is the more natural referent.
    if (latest == null || t > latest.t) latest = { t, at: st.scheduledAt, label: st.label }
  }

  return out
}

/**
 * The subset that blocks saving: violations on rounds that have not happened
 * yet. A round already in the past is a record of what occurred — companies
 * do reschedule out of order — and refusing to save around it would strand
 * the whole timeline on unfixable history.
 */
export function blockingViolations(stages, deadlineAt, now = Date.now()) {
  return findScheduleViolations(stages, deadlineAt).filter((v) => ms(v.at) >= now)
}

/** Violations for one stage id, for rendering beside that row. */
export function violationsFor(violations, stageId) {
  return (violations || []).filter((v) => v.stageId === stageId)
}
