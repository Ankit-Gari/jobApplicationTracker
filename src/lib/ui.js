/* ─────────────────────────────────────────────────────────────────────────
   Shared presentation helpers and constants, lifted verbatim out of the old
   single-file App.jsx so every view computes dates, pills and ids the same way.
   Pure functions only — no React, no Supabase.
   ───────────────────────────────────────────────────────────────────────── */

export const STAGES = ['Applied', 'OA/Screening', 'R1', 'R2', 'HR', 'Decision']
export const PILL = {
  'Applied': ['#e4e2e2', '#444141'],
  'OA/Screening': ['#fbedd2', '#77500f'],
  'Interview': ['#e1eaf6', '#1d4270'],
  'Offer': ['#dfeee3', '#1c5030'],
  'Rejected': ['#ffe0d9', '#7c1405'],
}
export const MUTED = 'color-mix(in srgb, var(--color-text) 55%, transparent)'
const DAY = 86400000

// Component props (exposed as design-tool controls in the original).
export const PROPS = { upcomingLimit: 6, hideOffersFromActive: true }

export function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
export function iso(d) { const t = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return t.toISOString().slice(0, 10) }
export function offset(n) { return iso(new Date(startOfToday().getTime() + n * DAY)) }
export function fmt(s) {
  if (!s) return '—'
  const d = new Date(s + 'T00:00:00')
  return d.getDate() + ' ' + d.toLocaleString('en-US', { month: 'short' })
}
export function daysTo(s) { return Math.round((new Date(s + 'T00:00:00').getTime() - startOfToday().getTime()) / DAY) }
export function pillStyle(status, big) {
  const c = PILL[status] || PILL.Applied
  return { display: 'inline-flex', alignItems: 'center', background: c[0], color: c[1], fontSize: big ? 12 : 11, padding: big ? '4px 10px' : '3px 9px', letterSpacing: '0.02em', whiteSpace: 'nowrap', fontWeight: 600 }
}

/* ── money ────────────────────────────────────────────────────────────────
   Storage units, which the app model mirrors 1:1:
     ctc      absolute annual rupees   (1623000 = 16.23 LPA)
     in_hand  absolute annual rupees   (2100000 = 21 LPA)
     stipend  absolute monthly rupees  (50000   = ₹50,000/month)
   `*_raw_text` holds what the source message actually said. It is unvalidated
   free text, so it is shown verbatim, with no currency symbol assumed.
   ─────────────────────────────────────────────────────────────────────────── */

const LAKH = 100000

function isNum(v) { return v != null && v !== '' && Number.isFinite(Number(v)) }
// "12.00" → "12", "9.50" → "9.5", "16.23" → "16.23". The dot check matters:
// a bare "100" would otherwise be chewed down to "1".
function trimZeros(s) { return s.includes('.') ? s.replace(/\.?0+$/, '') : s }

/** Absolute annual rupees → "₹16.23 LPA". */
function lpa(v) { return '₹' + trimZeros((Number(v) / LAKH).toFixed(2)) + ' LPA' }

/** Annual CTC. Falls back to the raw source text when there is no number. */
export function formatCtc(ctc, ctcRawText) {
  if (isNum(ctc)) return lpa(ctc)
  if (ctcRawText) return ctcRawText
  return '—'
}

/** Absolute monthly rupees → "₹50,000/month". Falls back to the raw source text. */
export function formatStipend(stipend, stipendRawText) {
  if (isNum(stipend)) return '₹' + Number(stipend).toLocaleString('en-IN') + '/month'
  if (stipendRawText) return stipendRawText
  return '—'
}

/** Annual in-hand / base. Same unit and formatting as CTC. */
export function formatInHand(inhand) {
  if (isNum(inhand)) return lpa(inhand)
  return '—'
}

/* ── form units ───────────────────────────────────────────────────────────
   Money now crosses the draft boundary UNCONVERTED: both the manual form and
   the parse review screen use MoneyInput, which carries absolute INR and
   makes the unit an explicit control rather than an assumption baked into a
   field label. The old LPA-string boundary is gone — it was the mechanism
   behind defect 6.3, where "1,00,000" typed into a field labelled LPA saved
   silently as ₹10,00,00,00,000.
   ─────────────────────────────────────────────────────────────────────────── */

/** App record → editable draft. Money passes through in storage units. */
export function appToDraft(app) {
  return Object.assign({}, app)
}

/** Draft → app record. Inverse of appToDraft; likewise unit-preserving. */
export function draftToApp(draft) {
  return Object.assign({}, draft)
}

/* ── IST datetime helpers (deadline_at is a timestamptz; the app thinks in
   Asia/Kolkata wall-clock per F10) ─────────────────────────────────────────── */

const IST_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
})

function istParts(iso) {
  const parts = IST_FMT.formatToParts(new Date(iso))
  const g = (t) => parts.find((p) => p.type === t)?.value
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour') === '24' ? '00' : g('hour'), mi: g('minute') }
}

/** ISO → IST calendar date "YYYY-MM-DD". The bridge between a timestamptz and
    the date-only helpers above (fmt / daysTo), which all reason in IST. */
export function istDateOf(iso) {
  if (!iso) return ''
  const { y, mo, d } = istParts(iso)
  return `${y}-${mo}-${d}`
}

/** ISO → value for <input type="datetime-local">, in IST wall-clock. */
export function isoToIstInput(iso) {
  if (!iso) return ''
  const { y, mo, d, h, mi } = istParts(iso)
  return `${y}-${mo}-${d}T${h}:${mi}`
}

/** datetime-local value (IST wall-clock) → ISO string. */
export function istInputToIso(v) {
  return v ? new Date(v + ':00+05:30').toISOString() : null
}

/* ── timestamptz → the date-shaped views ──────────────────────────────────
   deadline_at and scheduled_at are the only date columns the app reads. The
   list/table surfaces still want "13 Aug" and a days-remaining number, so
   they go through IST rather than the browser's local zone. */

/** timestamptz → "13 Aug" in IST, or "—". */
export function fmtAt(at) { return fmt(istDateOf(at)) }

/** timestamptz → "15 Aug, 11:59 PM" in IST, or "—". Used where the clock time
    carries meaning — a registration cutoff is not a whole day. */
export function fmtAtTime(at) {
  if (!at) return '—'
  const { h, mi } = istParts(at)
  const hour = Number(h)
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  return `${fmt(istDateOf(at))}, ${h12}:${mi} ${hour < 12 ? 'AM' : 'PM'}`
}

/** Whole IST days from today. Infinity when unset, so "no deadline" never
    reads as urgent in the callers' `d <= 2` comparisons. */
export function daysToAt(at) { return at ? daysTo(istDateOf(at)) : Infinity }

/** Sort comparator on deadline_at, soonest first, unset last. */
export function byDeadlineAt(a, b) {
  if (!a.deadlineAt && !b.deadlineAt) return 0
  if (!a.deadlineAt) return 1
  if (!b.deadlineAt) return -1
  return a.deadlineAt < b.deadlineAt ? -1 : a.deadlineAt > b.deadlineAt ? 1 : 0
}

let uid = 100
// UUIDs for runtime-created rows so local ids match the Supabase primary keys
// (falls back to a counter where crypto is unavailable).
export function newId() { return globalThis.crypto?.randomUUID?.() || ('id-' + (++uid)) }

export function blank() {
  return {
    id: null, company: '', role: '', source: 'On-campus', status: 'Applied',
    // Money is absolute INR (or null) — MoneyInput's contract.
    ctc: null, inhand: null, stipend: null,
    deadlineAt: null, action: '', oa: 'Not started', notes: '',
    cgpaCutoff: null, tenthCutoff: null, twelfthCutoff: null,
    applyPortalUrl: '', jdUrl: '',
  }
}

// Shared row shape for the dashboard's "active applications" table and the
// All/Rejected list. `onClick` differs per caller, so it's passed in.
export function currentStageLabel(a) {
  const st = a.stages || []
  const active = st.filter((s) => s.status !== 'upcoming')
  const cur = active[active.length - 1]
  return cur ? cur.label : (st[0] ? st[0].label : '')
}

export function rowFor(a, selId, onClick, extra) {
  const d = daysToAt(a.deadlineAt)
  const closed = a.status === 'Rejected' || a.status === 'Offer'
  const sel = selId === a.id
  return Object.assign({
    company: a.company, role: a.role, status: a.status, source: a.source,
    eligibilityStatus: a.eligibilityStatus, eligibilityReasons: a.eligibilityReasons,
    currentStage: currentStageLabel(a),
    ctc: formatCtc(a.ctc, a.ctcRawText),
    money: formatCtc(a.ctc, a.ctcRawText) + ' / ' + formatInHand(a.inhand),
    dateLabel: fmtAt(a.deadlineAt),
    pillStyle: pillStyle(a.status),
    dueStyle: { fontSize: 13, whiteSpace: 'nowrap', color: !closed && d < 0 ? 'var(--color-accent-700)' : !closed && d <= 2 ? 'var(--color-accent-700)' : MUTED, fontWeight: !closed && d <= 2 ? 600 : 400 },
    rowStyle: { cursor: 'pointer', background: sel ? 'var(--color-surface)' : 'transparent', boxShadow: sel ? 'inset 3px 0 0 var(--color-accent)' : 'none' },
    onClick: function () { onClick(a.id) },
  }, extra || {})
}
