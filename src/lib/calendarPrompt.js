/* ─────────────────────────────────────────────────────────────────────────
   Which calendar question a scheduled_at edit raises — pure, so the
   Add/Update/Remove distinction can be tested without a browser.

   The calendar_event_id is what makes 'update' and 'remove' meaningful:
   with no id there is nothing on the calendar yet, so a changed date is
   still an "Add", and a cleared date raises nothing at all.

   Only scheduled_at is in scope. The registration deadline
   (applications.deadline_at) keeps its own auto-sync.
   ───────────────────────────────────────────────────────────────────────── */

export const SYNC_ASK_TEXT = {
  add: (label, company) => `Add ${label} for ${company} to your calendar?`,
  update: (label, company) => `Update ${label} for ${company} on your calendar to the new time?`,
  remove: (label, company) => `Remove ${label} for ${company} from your calendar?`,
}

/**
 * @param before  scheduled_at before the edit (ISO or null)
 * @param after   scheduled_at after the edit (ISO or null)
 * @param eventId the stage's calendar_event_id, if it has ever been synced
 * @returns 'add' | 'update' | 'remove' | null  (null = ask nothing)
 */
export function askKindFor(before, after, eventId) {
  const from = before || null
  const to = after || null
  if (from === to) return null            // unchanged — never ask
  if (!from && to) return 'add'
  if (from && to) return eventId ? 'update' : 'add'
  return eventId ? 'remove' : null        // cleared, but nothing to remove
}
