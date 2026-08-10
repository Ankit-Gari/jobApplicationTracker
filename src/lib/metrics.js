/* ─────────────────────────────────────────────────────────────────────────
   F14 — funnel + response-time metrics, computed entirely from the signed-in
   user's own records (the fetch is already user-scoped; nothing cross-user
   ever reaches this module).

   Stage names are user-defined, so they are normalised into canonical
   buckets for the aggregate. Reaching a bucket = having at least one stage
   in it that is no longer 'upcoming' (it was sat, cleared, or failed).
   ───────────────────────────────────────────────────────────────────────── */

export const BUCKETS = ['Applied', 'Screening', 'Interview', 'Offer']

export function bucketOf(label) {
  const l = String(label || '').toLowerCase()
  if (/applied/.test(l)) return 'Applied'
  if (/\boa\b|screen|aptitude|assessment|coding test|online test/.test(l)) return 'Screening'
  if (/decision|offer|selected/.test(l)) return 'Offer'
  if (/interview|technical|tech|\bhr\b|round|case|partner|managerial/.test(l)) return 'Interview'
  return 'Interview' // unknown custom rounds are almost always interviews
}

const entered = (s) => s.status !== 'upcoming'

/** Offer bucket: the application actually closed as an offer — a Decision
    stage merely existing (or being rejected at) is not an offer. */
function reachedBucket(app, bucket) {
  if (bucket === 'Applied') return true
  if (bucket === 'Offer') return app.status === 'Offer'
  return (app.stages || []).some((s) => bucketOf(s.label) === bucket && entered(s))
}

/** [{ bucket, count, ofPrevious: {pct, n, of} | null }] */
export function funnel(apps) {
  const rows = BUCKETS.map((bucket) => ({ bucket, count: (apps || []).filter((a) => reachedBucket(a, bucket)).length }))
  return rows.map((r, i) => {
    if (i === 0) return { ...r, ofPrevious: null }
    const prev = rows[i - 1].count
    return { ...r, ofPrevious: prev === 0 ? null : { pct: Math.round((r.count / prev) * 100), n: r.count, of: prev } }
  })
}

export function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Median days from applying to the first subsequent stage transition.
    Median, not mean — one six-week ghosting would wreck a mean. */
export function responseStats(apps) {
  const days = []
  for (const a of apps || []) {
    const stages = a.stages || []
    const applied = stages.find((s) => bucketOf(s.label) === 'Applied')
    const appliedAt = applied?.statusChangedAt || a.createdAt
    if (!appliedAt) continue
    const t0 = new Date(appliedAt).getTime()
    const nexts = stages
      .filter((s) => s !== applied && entered(s) && s.statusChangedAt)
      .map((s) => new Date(s.statusChangedAt).getTime())
      .filter((t) => t > t0)
    if (!nexts.length) continue
    days.push((Math.min(...nexts) - t0) / 86400000)
  }
  return { medianDays: median(days), sampleSize: days.length }
}
