/* ─────────────────────────────────────────────────────────────────────────
   F15 — upcoming deadlines. Combines BOTH deadline tiers into one list:
   - registration deadlines  (applications.deadline_at)
   - scheduled rounds        (application_stages.scheduled_at)
   The two are visually distinct in the panel — "registration closes" is a
   different obligation from "OA at 10 AM", and conflating them is how a
   panel becomes misleading.
   ───────────────────────────────────────────────────────────────────────── */

const DAY = 86400000
const HOUR = 3600000

export function collectDeadlines(apps, { withinDays = 14, hideNotEligible = false, now = Date.now() } = {}) {
  const horizon = now + withinDays * DAY
  const out = []
  for (const a of apps || []) {
    if (a.status === 'Rejected') continue
    if (hideNotEligible && a.eligibilityStatus === 'not_eligible') continue
    if (a.deadlineAt) {
      const t = new Date(a.deadlineAt).getTime()
      if (t >= now && t <= horizon) out.push({ kind: 'registration', at: a.deadlineAt, t, app: a, what: 'Registration closes' })
    }
    for (const s of a.stages || []) {
      if (!s.scheduledAt) continue
      if (s.status !== 'upcoming' && s.status !== 'in-progress') continue
      const t = new Date(s.scheduledAt).getTime()
      if (t >= now && t <= horizon) out.push({ kind: 'round', at: s.scheduledAt, t, app: a, stage: s, what: s.label })
    }
  }
  return out.sort((x, y) => x.t - y.t)
}

/** "1 day 4 hours" / "3 hours 20 min" / "12 min" */
export function relativeTime(at, now = Date.now()) {
  let ms = new Date(at).getTime() - now
  if (ms < 0) ms = 0
  const days = Math.floor(ms / DAY)
  const hours = Math.floor((ms % DAY) / HOUR)
  const mins = Math.floor((ms % HOUR) / 60000)
  if (days > 0) return `${days} day${days === 1 ? '' : 's'} ${hours} hour${hours === 1 ? '' : 's'}`
  if (hours > 0) return `${hours} hour${hours === 1 ? '' : 's'} ${mins} min`
  return `${mins} min`
}

/** 'red' under 24h, 'amber' under 72h, null otherwise. */
export function urgency(at, now = Date.now()) {
  const ms = new Date(at).getTime() - now
  if (ms < 24 * HOUR) return 'red'
  if (ms < 72 * HOUR) return 'amber'
  return null
}
