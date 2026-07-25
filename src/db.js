import { supabase } from './supabaseClient'

/* ─────────────────────────────────────────────────────────────────────────
   Data layer: maps between the Supabase schema and the app's in-memory model,
   and provides owner-scoped CRUD. All reads/writes rely on RLS
   (auth.uid() = user_id) — no user_id filter is trusted client-side beyond a
   convenience .eq() on fetch.

   App model  →  DB
     status   →  applications.overall_status
     inhand   →  applications.in_hand      (numeric; formatted en-IN on read)
     oa       →  applications.oa_status
     action   →  applications.action
     stage.date   → application_stages.stage_date
     stage.status 'rejected' ↔ DB 'rejected-here'
   ───────────────────────────────────────────────────────────────────────── */

function parseNum(v) {
  if (v == null) return null
  const s = String(v).replace(/,/g, '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isNaN(n) ? null : n
}
function numToStr(n) { return n == null ? '' : Number(n).toLocaleString('en-IN') }
function ctcToStr(n) { return n == null ? '' : String(n) }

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
  deadline: (v) => ['deadline', v || null],
  action: (v) => ['action', v || null],
  oa: (v) => ['oa_status', v || null],
  notes: (v) => ['notes', v || null],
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
    stage_date: s.date || null,
    status: appStageStatusToDb(s.status),
    sort_order: i,
  }))
}

function rowToApp(row) {
  const stages = (row.application_stages || [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({ id: s.id, label: s.label, date: s.stage_date || '', status: dbStageStatusToApp(s.status) }))
  return {
    id: row.id,
    company: row.company || '',
    role: row.role || '',
    source: row.source || 'On-campus',
    status: row.overall_status || 'Applied',
    ctc: ctcToStr(row.ctc),
    inhand: numToStr(row.in_hand),
    stipend: numToStr(row.stipend),
    deadline: row.deadline || '',
    action: row.action || '',
    oa: row.oa_status || 'Not started',
    notes: row.notes || '',
    stages,
  }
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
