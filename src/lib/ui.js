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
   The CTC and in-hand inputs are typed in LPA ("16.23"), not rupees — both
   fields are labelled that way in the form. Conversion happens at the two
   draft boundaries below so the form never has to think about it and the two
   directions cannot drift apart. Stipend is typed in whole rupees, matching
   how it is stored.
   ─────────────────────────────────────────────────────────────────────────── */

function parseNum(v) {
  if (v == null) return null
  const s = String(v).replace(/,/g, '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isNaN(n) ? null : n
}
function groupIn(n) { return n == null ? '' : Number(n).toLocaleString('en-IN') }
// rupees → the bare LPA number the input shows: 1623000 → "16.23".
// Full precision, NOT the 2dp used for display: 2 decimals of LPA is only
// 1000-rupee granularity, so 288600 would come back as 289000 on save.
function toLpaInput(v) { return isNum(v) ? String(Number(v) / LAKH) : '' }
// the typed LPA number → rupees: "16.23" → 1623000
function fromLpaInput(v) { const n = parseNum(v); return n == null ? null : Math.round(n * LAKH) }

/** App record → editable draft: CTC and in-hand in LPA, stipend grouped en-IN. */
export function appToDraft(app) {
  return Object.assign({}, app, {
    ctc: toLpaInput(app.ctc),
    inhand: toLpaInput(app.inhand),
    stipend: groupIn(app.stipend),
  })
}

/** Draft → app record: everything back to the units the columns store. */
export function draftToApp(draft) {
  return Object.assign({}, draft, {
    ctc: fromLpaInput(draft.ctc),
    inhand: fromLpaInput(draft.inhand),
    stipend: parseNum(draft.stipend),
  })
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

/** ISO → IST calendar date "YYYY-MM-DD" (for the legacy `deadline` date column). */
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

let uid = 100
// UUIDs for runtime-created rows so local ids match the Supabase primary keys
// (falls back to a counter where crypto is unavailable).
export function newId() { return globalThis.crypto?.randomUUID?.() || ('id-' + (++uid)) }

export function mkStages(reached, rejectAt, anchor) {
  return STAGES.map(function (label, i) {
    let status = 'upcoming', date = ''
    if (rejectAt != null && i === rejectAt) { status = 'rejected'; date = offset(anchor + i * 5) }
    else if (rejectAt != null && i < rejectAt) { status = 'cleared'; date = offset(anchor + i * 5) }
    else if (rejectAt == null && i < reached) { status = 'cleared'; date = offset(anchor + i * 5) }
    else if (rejectAt == null && i === reached) { status = 'in-progress'; date = offset(anchor + i * 5) }
    return { id: newId(), label: label, date: date, status: status }
  })
}

export function blank() {
  return { id: null, company: '', role: '', source: 'On-campus', status: 'Applied', ctc: '', inhand: '', stipend: '', deadline: offset(7), action: '', oa: 'Not started', notes: '' }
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
  const d = daysTo(a.deadline)
  const closed = a.status === 'Rejected' || a.status === 'Offer'
  const sel = selId === a.id
  return Object.assign({
    company: a.company, role: a.role, status: a.status, source: a.source,
    eligibilityStatus: a.eligibilityStatus, eligibilityReasons: a.eligibilityReasons,
    currentStage: currentStageLabel(a),
    ctc: formatCtc(a.ctc, a.ctcRawText),
    money: formatCtc(a.ctc, a.ctcRawText) + ' / ' + formatInHand(a.inhand),
    dateLabel: fmt(a.deadline),
    pillStyle: pillStyle(a.status),
    dueStyle: { fontSize: 13, whiteSpace: 'nowrap', color: !closed && d < 0 ? 'var(--color-accent-700)' : !closed && d <= 2 ? 'var(--color-accent-700)' : MUTED, fontWeight: !closed && d <= 2 ? 600 : 400 },
    rowStyle: { cursor: 'pointer', background: sel ? 'var(--color-surface)' : 'transparent', boxShadow: sel ? 'inset 3px 0 0 var(--color-accent)' : 'none' },
    onClick: function () { onClick(a.id) },
  }, extra || {})
}
