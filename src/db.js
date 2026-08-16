import { supabase } from './supabaseClient'

/* ─────────────────────────────────────────────────────────────────────────
   Data layer: maps between the Supabase schema and the app's in-memory model,
   and provides owner-scoped CRUD. All reads/writes rely on RLS
   (auth.uid() = user_id) — no user_id filter is trusted client-side beyond a
   convenience .eq() on fetch.

   App model  →  DB
     status   →  applications.overall_status
     inhand   →  applications.in_hand
     oa       →  applications.oa_status
     action   →  applications.action
     stage.status 'rejected' ↔ DB 'rejected-here'

   Dates — one model, one column each:
     applications.deadline_at        the registration deadline (exactly one
                                     per application)
     application_stages.scheduled_at when a specific round happens
   The legacy `applications.deadline` and `application_stages.stage_date` are
   retired. Neither is read. `stage_date` is still carried opaquely as
   `legacyStageDate` for one reason: saveStages persists by delete+insert, so
   a column absent from stagesToRows would be erased on the next stage edit,
   and these columns are being kept for post-migration verification.

   Money (ctc / stipend / inhand) is carried as plain numbers in the model, in
   whatever unit the column stores. Display formatting lives in lib/ui.js.
   Both entry points use MoneyInput, which speaks absolute INR, so no unit
   conversion happens at any boundary.
   ───────────────────────────────────────────────────────────────────────── */

function parseNum(v) {
  if (v == null) return null
  const s = String(v).replace(/,/g, '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isNaN(n) ? null : n
}
function toNum(v) { return v == null ? null : Number(v) }

function appStageStatusToDb(s) { return s === 'rejected' ? 'rejected-here' : s }
function dbStageStatusToApp(s) { return s === 'rejected-here' ? 'rejected' : s }

// Only the fields that also exist on the application row (stages handled apart).
const FIELD_TO_DB = {
  company: (v) => ['company', v],
  role: (v) => ['role', v],
  source: (v) => ['source', v],
  status: (v) => ['overall_status', v],
  ctc: (v) => ['ctc', parseNum(v)],
  inhand: (v) => ['in_hand', parseNum(v)],
  stipend: (v) => ['stipend', parseNum(v)],
  action: (v) => ['action', v || null],
  oa: (v) => ['oa_status', v || null],
  notes: (v) => ['notes', v || null],
  // Extraction-era columns (F6/F8/F11)
  deadlineAt: (v) => ['deadline_at', v || null],
  ctcRawText: (v) => ['ctc_raw_text', v || null],
  stipendRawText: (v) => ['stipend_raw_text', v || null],
  cgpaCutoff: (v) => ['cgpa_cutoff', parseNum(v)],
  tenthCutoff: (v) => ['tenth_cutoff', parseNum(v)],
  twelfthCutoff: (v) => ['twelfth_cutoff', parseNum(v)],
  eligibleBranches: (v) => ['eligible_branches', v && v.length ? v : null],
  applyPortalUrl: (v) => ['apply_portal_url', v || null],
  jdUrl: (v) => ['jd_url', v || null],
  eligibilityStatus: (v) => ['eligibility_status', v || 'unknown'],
  eligibilityReasons: (v) => ['eligibility_reasons', v || []],
  rawSourceId: (v) => ['raw_source_id', v || null],
  calendarEventId: (v) => ['calendar_event_id', v || null],
}

function patchToDb(patch) {
  const out = {}
  for (const k of Object.keys(patch)) {
    const f = FIELD_TO_DB[k]
    if (f) { const [col, val] = f(patch[k]); out[col] = val }
  }
  return out
}

function appToRow(app, userId) {
  const row = patchToDb(app)
  row.id = app.id
  row.user_id = userId
  return row
}

function stagesToRows(appId, stages) {
  return stages.map((s, i) => ({
    id: s.id,
    application_id: appId,
    label: s.label,
    // Retired column, written back verbatim so delete+insert does not erase
    // it before it has been verified and dropped. Never read by the app.
    stage_date: s.legacyStageDate || null,
    status: appStageStatusToDb(s.status),
    sort_order: i,
    scheduled_at: s.scheduledAt || null,
    time_confirmed: !!s.timeConfirmed,
    // Persistence is delete+insert, so this MUST come from the model — using
    // the column default here would stamp now() on untouched stages and
    // falsify F14's transition history.
    status_changed_at: s.statusChangedAt || new Date().toISOString(),
    calendar_event_id: s.calendarEventId || null,
  }))
}

function rowToApp(row) {
  const stages = (row.application_stages || [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({
      id: s.id, label: s.label, status: dbStageStatusToApp(s.status),
      legacyStageDate: s.stage_date || null,
      scheduledAt: s.scheduled_at || null,
      timeConfirmed: !!s.time_confirmed,
      statusChangedAt: s.status_changed_at || null,
      calendarEventId: s.calendar_event_id || null,
    }))
  return {
    id: row.id,
    company: row.company || '',
    role: row.role || '',
    source: row.source || 'On-campus',
    status: row.overall_status || 'Applied',
    // Money stays numeric in the model; formatting is lib/ui.js's job.
    ctc: toNum(row.ctc),
    inhand: toNum(row.in_hand),
    stipend: toNum(row.stipend),
    ctcRawText: row.ctc_raw_text || '',
    stipendRawText: row.stipend_raw_text || '',
    deadlineAt: row.deadline_at || null,
    cgpaCutoff: toNum(row.cgpa_cutoff),
    tenthCutoff: toNum(row.tenth_cutoff),
    twelfthCutoff: toNum(row.twelfth_cutoff),
    eligibleBranches: row.eligible_branches || null,
    applyPortalUrl: row.apply_portal_url || '',
    jdUrl: row.jd_url || '',
    eligibilityStatus: row.eligibility_status || 'unknown',
    eligibilityReasons: row.eligibility_reasons || [],
    rawSourceId: row.raw_source_id || null,
    calendarEventId: row.calendar_event_id || null,
    action: row.action || '',
    oa: row.oa_status || 'Not started',
    notes: row.notes || '',
    stages,
  }
}

// ── auth ───────────────────────────────────────────────────────────────────
// Thin pass-throughs so no component imports the Supabase client directly.
// `supabase` is null when env vars are missing, hence the optional calls.
export function getSession() { return supabase.auth.getSession() }
export function onAuthStateChange(cb) { return supabase.auth.onAuthStateChange(cb) }
export function signInWithGoogle() {
  return supabase?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
}
// F16: OAuth run that also asks for Calendar access (incremental consent —
// plain sign-in stays scopeless so ordinary users never see the calendar ask).
// access_type=offline + prompt=consent make Google return provider tokens.
export function signInWithGoogleCalendar(scopes) {
  return supabase?.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
      scopes,
      queryParams: { access_type: 'offline', prompt: 'consent' },
    },
  })
}
export function signOutUser() { return supabase?.auth.signOut() }

// F1 demo mode. The password is deliberately public: this account is read-only
// at the RLS layer (RESTRICTIVE deny on all writes for the demo UUID), so the
// credential unlocks nothing that matters. The .local domain is non-routable —
// never run email flows (recovery, magic link) against this account.
export const DEMO_USER_ID = '491fa7c9-d059-4b40-aecc-65bc0c90c461'
export async function signInAsDemo() {
  if (!supabase) throw new Error('Supabase not configured')
  const { error } = await supabase.auth.signInWithPassword({
    email: 'demo@placements.local',
    password: '12341234',
  })
  if (error) throw error
}

// ── profile ────────────────────────────────────────────────────────────────
// App model (camelCase) ↔ profiles row (snake_case). PK is `id` = auth uid.

function rowToProfile(row) {
  if (!row) return null
  return {
    rollNumber: row.roll_number ?? null,
    cgpa: row.cgpa == null ? null : Number(row.cgpa),
    tenthPercent: row.tenth_percent == null ? null : Number(row.tenth_percent),
    twelfthPercent: row.twelfth_percent == null ? null : Number(row.twelfth_percent),
    branch: row.branch ?? null,
    branchAliases: row.branch_aliases ?? [],
    gradYear: row.grad_year ?? null,
    activeBacklogs: row.active_backlogs ?? 0,
  }
}

export async function fetchProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, roll_number, cgpa, tenth_percent, twelfth_percent, branch, branch_aliases, grad_year, active_backlogs')
    .eq('id', userId).maybeSingle()
  if (error) throw error
  return rowToProfile(data)
}

export async function upsertProfile(userId, p) {
  const { error } = await supabase.from('profiles').upsert({
    id: userId,
    roll_number: p.rollNumber || null,
    cgpa: p.cgpa,
    tenth_percent: p.tenthPercent,
    twelfth_percent: p.twelfthPercent,
    branch: p.branch,
    branch_aliases: p.branchAliases || [],
    grad_year: p.gradYear,
    active_backlogs: p.activeBacklogs ?? 0,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
}

export function upsertRollNumber(userId, rollNumber) {
  return supabase.from('profiles').upsert({ id: userId, roll_number: rollNumber })
}

// ── extraction (F5/F6) ─────────────────────────────────────────────────────
// Calls the parse-message Edge Function. Pass { rawText } for a fresh parse or
// { rawSourceId } for an F9 re-parse of stored text. The Gemini key lives
// server-side only — this is a plain authenticated invoke.
export async function parseMessage({ rawText, rawSourceId }) {
  const { data, error } = await supabase.functions.invoke('parse-message', {
    body: rawText != null ? { raw_text: rawText } : { raw_source_id: rawSourceId },
  })
  if (error) throw error
  return data
}

// ── reads ──────────────────────────────────────────────────────────────────
export async function fetchApps(userId) {
  const { data, error } = await supabase
    .from('applications')
    .select('*, application_stages(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToApp)
}

// ── writes ─────────────────────────────────────────────────────────────────
export async function insertApp(userId, app) {
  const { error: e1 } = await supabase.from('applications').insert(appToRow(app, userId))
  if (e1) throw e1
  if (app.stages && app.stages.length) {
    const { error: e2 } = await supabase.from('application_stages').insert(stagesToRows(app.id, app.stages))
    if (e2) throw e2
  }
}

export async function updateAppFields(id, patch) {
  const row = patchToDb(patch)
  if (!Object.keys(row).length) return
  const { error } = await supabase.from('applications').update(row).eq('id', id)
  if (error) throw error
}

export async function deleteApp(id) {
  // No ON DELETE CASCADE on the FK, so remove child stages first.
  const { error: e1 } = await supabase.from('application_stages').delete().eq('application_id', id)
  if (e1) throw e1
  const { error: e2 } = await supabase.from('applications').delete().eq('id', id)
  if (e2) throw e2
}

// Replace the full stage set for one application (used for reorders/adds/removes
// and inline edits). Simpler and id-stable since local stage ids are UUIDs.
export async function saveStages(appId, stages) {
  const { error: e1 } = await supabase.from('application_stages').delete().eq('application_id', appId)
  if (e1) throw e1
  if (stages.length) {
    const { error: e2 } = await supabase.from('application_stages').insert(stagesToRows(appId, stages))
    if (e2) throw e2
  }
}
