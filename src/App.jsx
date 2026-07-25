import { useState, useEffect, useRef } from 'react'
import { supabase } from './supabaseClient'
import { fetchApps, insertApp, updateAppFields, deleteApp, saveStages } from './db'

/* ─────────────────────────────────────────────────────────────────────────
   AppTrack — job application tracker.
   Ported from the Claude Design component "ApplicationTracker.dc.html"
   (Modernist design system). The original ran on the design tool's x-dc
   template runtime; this is a faithful React port using the same Modernist
   CSS classes/tokens (see design-system.css) and identical logic.

   Data source: signed in → live Supabase data scoped to the user (RLS);
   signed out → the SEED array below, shown as a labelled sample preview.
   ───────────────────────────────────────────────────────────────────────── */

const STAGES = ['Applied', 'OA/Screening', 'R1', 'R2', 'HR', 'Decision']
const PILL = {
  'Applied': ['#e4e2e2', '#444141'],
  'OA/Screening': ['#fbedd2', '#77500f'],
  'Interview': ['#e1eaf6', '#1d4270'],
  'Offer': ['#dfeee3', '#1c5030'],
  'Rejected': ['#ffe0d9', '#7c1405'],
}
const MUTED = 'color-mix(in srgb, var(--color-text) 55%, transparent)'
const DAY = 86400000

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
function iso(d) { const t = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return t.toISOString().slice(0, 10) }
function offset(n) { return iso(new Date(startOfToday().getTime() + n * DAY)) }
function fmt(s) {
  if (!s) return '—'
  const d = new Date(s + 'T00:00:00')
  return d.getDate() + ' ' + d.toLocaleString('en-US', { month: 'short' })
}
function daysTo(s) { return Math.round((new Date(s + 'T00:00:00').getTime() - startOfToday().getTime()) / DAY) }
function pillStyle(status, big) {
  const c = PILL[status] || PILL.Applied
  return { display: 'inline-flex', alignItems: 'center', background: c[0], color: c[1], fontSize: big ? 12 : 11, padding: big ? '4px 10px' : '3px 9px', letterSpacing: '0.02em', whiteSpace: 'nowrap', fontWeight: 600 }
}

let uid = 100
// UUIDs for runtime-created rows so local ids match the Supabase primary keys
// (falls back to a counter where crypto is unavailable).
function newId() { return globalThis.crypto?.randomUUID?.() || ('id-' + (++uid)) }
function mkStages(reached, rejectAt, anchor) {
  return STAGES.map(function (label, i) {
    let status = 'upcoming', date = ''
    if (rejectAt != null && i === rejectAt) { status = 'rejected'; date = offset(anchor + i * 5) }
    else if (rejectAt != null && i < rejectAt) { status = 'cleared'; date = offset(anchor + i * 5) }
    else if (rejectAt == null && i < reached) { status = 'cleared'; date = offset(anchor + i * 5) }
    else if (rejectAt == null && i === reached) { status = 'in-progress'; date = offset(anchor + i * 5) }
    return { id: newId(), label: label, date: date, status: status }
  })
}

function mk(o) {
  return Object.assign({
    id: newId(), oa: 'Not started', notes: '', action: 'Follow up',
    stages: mkStages(o.reached || 0, o.rejectAt, o.anchor == null ? -20 : o.anchor),
  }, o)
}

const SEED = [
  mk({ company: 'Zeta Systems', role: 'SDE Intern', source: 'On-campus', status: 'Interview', ctc: '18.5', inhand: '1,05,000', stipend: '60,000', deadline: offset(1), action: 'R2 — system design, 11:00', oa: 'Done', reached: 3, anchor: -22, notes: 'Recruiter: Anita Rao. R1 was two DSA mediums + project deep dive.' }),
  mk({ company: 'Nimbus Analytics', role: 'Data Analyst Intern', source: 'LinkedIn', status: 'OA/Screening', ctc: '12', inhand: '68,000', stipend: '40,000', deadline: offset(0), action: 'OA window closes tonight', oa: 'Scheduled', reached: 1, anchor: -9, notes: 'OA is 90 min, SQL + stats. Link in email from talent@nimbus.' }),
  mk({ company: 'Harbour Fintech', role: 'Backend Intern', source: 'Referral', status: 'Interview', ctc: '22', inhand: '1,25,000', stipend: '75,000', deadline: offset(2), action: 'HR round call', oa: 'Done', reached: 4, anchor: -30, notes: 'Referred by Kabir (batch of 24). Asked about Kafka in R2.' }),
  mk({ company: 'Orbit Retail', role: 'Product Analyst', source: 'Naukri', status: 'Applied', ctc: '9.5', inhand: '55,000', stipend: '25,000', deadline: offset(-1), action: 'Send follow-up email', reached: 0, anchor: -6 }),
  mk({ company: 'Larkspur Labs', role: 'ML Intern', source: 'On-campus', status: 'OA/Screening', ctc: '16', inhand: '92,000', stipend: '55,000', deadline: offset(3), action: 'Mock test with placement cell', oa: 'Scheduled', reached: 1, anchor: -8, notes: 'Shortlist of 40 from CGPA cutoff 7.5.' }),
  mk({ company: 'Vantage Cloud', role: 'SRE Intern', source: 'LinkedIn', status: 'Applied', ctc: '14', inhand: '80,000', stipend: '45,000', deadline: offset(4), action: 'Resume screen result expected', reached: 0, anchor: -4 }),
  mk({ company: 'Peregrine Motors', role: 'Embedded Intern', source: 'On-campus', status: 'Interview', ctc: '11', inhand: '64,000', stipend: '35,000', deadline: offset(5), action: 'Technical round 1', oa: 'Done', reached: 2, anchor: -18, notes: 'Bring hardware project report.' }),
  mk({ company: 'Cobalt Health', role: 'Frontend Intern', source: 'Referral', status: 'Offer', ctc: '15', inhand: '86,000', stipend: '50,000', deadline: offset(6), action: 'Accept/decline deadline', oa: 'Done', reached: 6, anchor: -40, notes: 'Offer letter received. Deadline to respond is firm.' }),
  mk({ company: 'Ashgrove Consulting', role: 'Business Analyst', source: 'On-campus', status: 'OA/Screening', ctc: '13.5', inhand: '76,000', stipend: '42,000', deadline: offset(7), action: 'Case study submission', oa: 'Not started', reached: 1, anchor: -7 }),
  mk({ company: 'Tessellate AI', role: 'Research Intern', source: 'Other', status: 'Applied', ctc: '20', inhand: '1,10,000', stipend: '70,000', deadline: offset(9), action: 'Statement of interest due', reached: 0, anchor: -3, notes: 'Cold email to Prof. Menon lab; mention NLP coursework.' }),
  mk({ company: 'Ridgeline Bank', role: 'Quant Intern', source: 'Naukri', status: 'OA/Screening', ctc: '24', inhand: '1,40,000', stipend: '80,000', deadline: offset(11), action: 'Aptitude + probability OA', oa: 'Scheduled', reached: 1, anchor: -5 }),
  mk({ company: 'Fernwood Media', role: 'Design Intern', source: 'LinkedIn', status: 'Applied', ctc: '8', inhand: '48,000', stipend: '22,000', deadline: offset(13), action: 'Portfolio review', reached: 0, anchor: -2 }),
  mk({ company: 'Solstice Energy', role: 'Ops Intern', source: 'On-campus', status: 'Applied', ctc: '10', inhand: '58,000', stipend: '30,000', deadline: offset(15), action: 'Pre-placement talk', reached: 0, anchor: -2 }),
  mk({ company: 'Kestrel Logistics', role: 'SDE Intern', source: 'Naukri', status: 'Interview', ctc: '13', inhand: '74,000', stipend: '40,000', deadline: offset(17), action: 'Manager round', oa: 'Done', reached: 3, anchor: -25 }),
  mk({ company: 'Marlowe Games', role: 'Gameplay Intern', source: 'Other', status: 'Applied', ctc: '9', inhand: '52,000', stipend: '28,000', deadline: offset(20), action: 'Assignment build due', reached: 0, anchor: -1 }),
  mk({ company: 'Auburn Textiles', role: 'Supply Chain Intern', source: 'On-campus', status: 'Offer', ctc: '7.5', inhand: '44,000', stipend: '20,000', deadline: offset(24), action: 'Confirm joining date', oa: 'Done', reached: 6, anchor: -45, notes: 'Backup offer. Lower package but close to home.' }),
  mk({ company: 'Halcyon Payments', role: 'SDE Intern', source: 'LinkedIn', status: 'Rejected', ctc: '19', inhand: '1,08,000', stipend: '62,000', deadline: offset(-4), action: 'Closed', oa: 'Done', rejectAt: 3, anchor: -35, notes: 'R2 went badly — got stuck on the DP question. Revise interval problems.' }),
  mk({ company: 'Bluecrest Pharma', role: 'QA Intern', source: 'Naukri', status: 'Rejected', ctc: '8.5', inhand: '50,000', stipend: '24,000', deadline: offset(-9), action: 'Closed', oa: 'Done', rejectAt: 1, anchor: -28, notes: 'OA cutoff not met.' }),
  mk({ company: 'Thornton Aerospace', role: 'Mechanical Intern', source: 'On-campus', status: 'Rejected', ctc: '12.5', inhand: '70,000', stipend: '38,000', deadline: offset(-12), action: 'Closed', oa: 'Done', rejectAt: 4, anchor: -42, notes: 'HR round — no headcount for my branch this cycle.' }),
  mk({ company: 'Wexford Media', role: 'Content Intern', source: 'Referral', status: 'Rejected', ctc: '6', inhand: '36,000', stipend: '18,000', deadline: offset(-16), action: 'Closed', oa: 'Not started', rejectAt: 0, anchor: -30, notes: 'Resume screen. Referral did not convert.' }),
  mk({ company: 'Ironwood Robotics', role: 'CV Intern', source: 'LinkedIn', status: 'Rejected', ctc: '17', inhand: '96,000', stipend: '58,000', deadline: offset(-20), action: 'Closed', oa: 'Done', rejectAt: 2, anchor: -38 }),
]

// Component props (exposed as design-tool controls in the original).
const PROPS = { upcomingLimit: 6, defaultView: 'dashboard', hideOffersFromActive: true }

function blank() {
  return { id: null, company: '', role: '', source: 'On-campus', status: 'Applied', ctc: '', inhand: '', stipend: '', deadline: offset(7), action: '', oa: 'Not started', notes: '' }
}

// Lucide-style inline icons (per the Modernist system's icon guidance).
const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }
function MoonIcon() { return (<svg {...iconProps}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>) }
function SunIcon() { return (<svg {...iconProps}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>) }

export default function App() {
  const props = PROPS
  const [state, rawSet] = useState({
    view: props.defaultView || 'dashboard', selId: null,
    fStatus: 'all', fSource: 'all', query: '', sortDir: 'asc', apps: SEED, draft: null,
  })
  // Mirror the original this.setState merge semantics (object OR updater fn).
  const setState = (p) => rawSet((s) => Object.assign({}, s, typeof p === 'function' ? p(s) : p))

  // ── auth / profile / theme state ────────────────────────────────────────
  const [session, setSession] = useState(null)
  const [rollNumber, setRollNumber] = useState(null)
  const [rollLoaded, setRollLoaded] = useState(false)
  const [editingRoll, setEditingRoll] = useState(false)
  const [rollDraft, setRollDraft] = useState('')
  const [dark, setDark] = useState(false)

  const signedIn = !!session?.user
  const userId = session?.user?.id
  const profileName = session?.user?.user_metadata?.full_name
    || session?.user?.user_metadata?.name
    || session?.user?.email
    || 'Signed in'

  // Track the auth session.
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // Load the user's real data + profile on sign-in; fall back to sample on sign-out.
  useEffect(() => {
    if (!supabase) return
    if (session?.user) {
      let cancelled = false
      fetchApps(session.user.id)
        .then((apps) => { if (!cancelled) setState({ apps, selId: null, draft: null }) })
        .catch((err) => console.error('fetchApps', err))
      supabase.from('profiles').select('roll_number').eq('id', session.user.id).maybeSingle()
        .then(({ data, error }) => {
          if (error) console.error('profiles select', error)
          if (!cancelled) { setRollNumber(data?.roll_number ?? null); setRollLoaded(true) }
        })
      return () => { cancelled = true }
    }
    // signed out → sample preview
    setState({ apps: SEED, selId: null, draft: null })
    setRollNumber(null); setRollLoaded(false); setEditingRoll(false)
  }, [session]) // eslint-disable-line react-hooks/exhaustive-deps

  // Apply the (non-persisted) dark theme class to the document root.
  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', dark)
  }, [dark])

  // ── persistence (no-ops unless signed in; debounced for chatty edits) ────
  const patchTimers = useRef({}), pendingPatch = useRef({})
  const stageTimers = useRef({}), pendingStages = useRef({})

  function persistInsert(app) {
    if (!signedIn) return
    insertApp(userId, app).catch((err) => console.error('insertApp', err))
  }
  function persistUpdate(id, patch) {
    if (!signedIn) return
    pendingPatch.current[id] = Object.assign({}, pendingPatch.current[id], patch)
    clearTimeout(patchTimers.current[id])
    patchTimers.current[id] = setTimeout(() => {
      const p = pendingPatch.current[id]; delete pendingPatch.current[id]
      updateAppFields(id, p).catch((err) => console.error('updateAppFields', err))
    }, 600)
  }
  function persistDelete(id) {
    if (!signedIn) return
    deleteApp(id).catch((err) => console.error('deleteApp', err))
  }
  function persistStages(id, stages) {
    if (!signedIn) return
    pendingStages.current[id] = stages
    clearTimeout(stageTimers.current[id])
    stageTimers.current[id] = setTimeout(() => {
      const st = pendingStages.current[id]; delete pendingStages.current[id]
      saveStages(id, st).catch((err) => console.error('saveStages', err))
    }, 600)
  }

  function signIn() {
    supabase?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
  }
  function signOut() { supabase?.auth.signOut() }

  function startEditRoll() { setRollDraft(rollNumber || ''); setEditingRoll(true) }
  function commitRoll() {
    const v = rollDraft.trim()
    setEditingRoll(false)
    setRollNumber(v || null)
    if (signedIn) {
      supabase.from('profiles').upsert({ id: userId, roll_number: v || null })
        .then(({ error }) => { if (error) console.error('roll upsert', error) })
    }
  }

  const select = (id) => setState({ selId: id })
  const patchApp = (id, patch) => {
    setState((s) => ({ apps: s.apps.map((a) => (a.id === id ? Object.assign({}, a, patch) : a)) }))
    persistUpdate(id, patch)
  }
  // Compute the new stage array outside setState so DB persistence runs once
  // (and not twice under StrictMode's double-invoked updater).
  const patchStages = (id, fn) => {
    const cur = state.apps.find((a) => a.id === id)
    if (!cur) return
    const ns = fn(cur.stages.slice())
    setState((s) => ({ apps: s.apps.map((a) => (a.id === id ? Object.assign({}, a, { stages: ns }) : a)) }))
    persistStages(id, ns)
  }
  function syncStatus(id, stages) {
    const rejected = stages.some((s) => s.status === 'rejected')
    const decision = stages[stages.length - 1]
    let status
    if (rejected) status = 'Rejected'
    else if (decision && decision.status === 'cleared') status = 'Offer'
    else {
      const active = stages.filter((s) => s.status !== 'upcoming')
      const cur = active[active.length - 1]
      const li = cur ? stages.indexOf(cur) : 0
      status = li >= 2 ? 'Interview' : li === 1 ? 'OA/Screening' : 'Applied'
    }
    patchApp(id, { status: status })
  }

  function rowFor(a, extra) {
    const d = daysTo(a.deadline)
    const closed = a.status === 'Rejected' || a.status === 'Offer'
    const sel = state.selId === a.id
    return Object.assign({
      company: a.company, role: a.role, status: a.status, source: a.source,
      ctc: a.ctc ? a.ctc + ' LPA' : '—',
      money: (a.ctc ? a.ctc + ' LPA' : '—') + ' / ' + (a.inhand ? '₹' + a.inhand : '—'),
      dateLabel: fmt(a.deadline),
      pillStyle: pillStyle(a.status),
      dueStyle: { fontSize: 13, whiteSpace: 'nowrap', color: !closed && d < 0 ? 'var(--color-accent-700)' : !closed && d <= 2 ? 'var(--color-accent-700)' : MUTED, fontWeight: !closed && d <= 2 ? 600 : 400 },
      rowStyle: { cursor: 'pointer', background: sel ? 'var(--color-surface)' : 'transparent', boxShadow: sel ? 'inset 3px 0 0 var(--color-accent)' : 'none' },
      onClick: function () { select(a.id) },
    }, extra || {})
  }

  // ── derived render values (ported 1:1 from the original renderVals) ──────
  function renderVals() {
    const s = state, apps = s.apps
    const count = (st) => apps.filter((a) => a.status === st).length
    const active = apps.filter((a) => a.status !== 'Rejected')
    const rejected = apps.filter((a) => a.status === 'Rejected')

    const navDef = [['dashboard', 'Dashboard', active.length], ['all', 'All Applications', apps.length], ['rejected', 'Rejected', rejected.length], ['form', 'Add New', '+']]
    const nav = navDef.map(function (n) {
      const on = s.view === n[0]
      return {
        label: n[1], count: n[2],
        style: { justifyContent: 'space-between', width: '100%', fontSize: 14, padding: '8px 10px', background: on ? 'var(--color-accent)' : 'transparent', color: on ? 'var(--color-bg)' : 'var(--color-text)', border: 0 },
        countStyle: { fontSize: 11, fontWeight: 400, opacity: 0.75 },
        onClick: function () { setState(n[0] === 'form' ? { view: 'form', draft: blank(), selId: null } : { view: n[0] }) },
      }
    })

    const summary = [['Applied', 'Applied'], ['OA/Screening', 'OA / Screening'], ['Interview', 'Interview'], ['Offer', 'Offer'], ['Rejected', 'Rejected']].map(function (st, i) {
      return {
        label: st[1], count: count(st[0]),
        style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, padding: '14px 16px', background: 'transparent', border: 0, borderLeft: i === 0 ? 0 : '1px solid var(--color-divider)', cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'left' },
        barStyle: { display: 'block', width: 26, height: 4, background: PILL[st[0]][1] },
        onClick: function () { setState({ view: st[0] === 'Rejected' ? 'rejected' : 'all', fStatus: st[0] === 'Rejected' ? 'all' : st[0] }) },
      }
    })

    const upcoming = active.filter((a) => a.status !== 'Offer' || daysTo(a.deadline) >= 0)
      .sort((a, b) => (a.deadline < b.deadline ? -1 : 1)).slice(0, props.upcomingLimit || 6)
      .map(function (a) {
        const d = daysTo(a.deadline), late = d < 0, soon = d <= 2
        return Object.assign(rowFor(a), {
          action: a.action,
          daysNum: late ? Math.abs(d) : d === 0 ? 'Today' : d,
          daysUnit: late ? (Math.abs(d) === 1 ? 'day late' : 'days late') : d === 0 ? '' : d === 1 ? 'day' : 'days',
          daysStyle: { width: 74, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, color: late || soon ? 'var(--color-accent-700)' : 'var(--color-text)' },
          rowStyle: { display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '12px 16px', background: s.selId === a.id ? 'var(--color-surface)' : 'transparent', border: 0, borderBottom: '1px solid var(--color-divider)', borderLeft: late || soon ? '3px solid var(--color-accent)' : '3px solid transparent', cursor: 'pointer', font: 'inherit', color: 'inherit' },
        })
      })
    const overdueCount = active.filter((a) => daysTo(a.deadline) < 0).length

    const hideOffers = props.hideOffersFromActive !== false
    const activeRows = active.filter((a) => !hideOffers || a.status !== 'Offer')
      .sort((a, b) => (a.deadline < b.deadline ? -1 : 1)).map((a) => rowFor(a))

    const isRej = s.view === 'rejected'
    let list = isRej ? rejected : apps.filter(function (a) {
      return (s.fStatus === 'all' || a.status === s.fStatus)
        && (s.fSource === 'all' || a.source === s.fSource)
        && (!s.query || (a.company + ' ' + a.role).toLowerCase().indexOf(s.query.toLowerCase()) >= 0)
    })
    list = list.slice().sort((a, b) => (a.deadline < b.deadline ? -1 : 1) * (s.sortDir === 'asc' ? 1 : -1))
    const narrow = !!s.selId
    const listRows = list.map(function (a) {
      let cell3 = a.status, ps = pillStyle(a.status)
      if (isRej) {
        const at = a.stages.filter((st) => st.status === 'rejected')[0]
        cell3 = 'Rejected — ' + (at ? at.label : 'unknown')
      }
      return rowFor(a, {
        cell3: cell3, pillStyle: ps,
        sourceCellStyle: { display: narrow ? 'none' : 'table-cell', fontSize: 13, color: MUTED },
        moneyCellStyle: { display: narrow ? 'none' : 'table-cell', fontSize: 13 },
      })
    })

    const sel = apps.filter((a) => a.id === s.selId)[0]
    const vals = {
      nav: nav, totalCount: apps.length, summary: summary, upcoming: upcoming,
      overdueNote: overdueCount ? overdueCount + ' past due' : '',
      activeRows: activeRows, activeCount: activeRows.length,
      isDash: s.view === 'dashboard', isAll: s.view === 'all', isRejected: isRej,
      isList: s.view === 'all' || isRej, isForm: s.view === 'form',
      pageTitle: s.view === 'dashboard' ? 'Dashboard' : s.view === 'all' ? 'All Applications' : isRej ? 'Rejected' : (s.draft && s.draft.id ? 'Edit application' : 'New application'),
      pageSub: s.view === 'dashboard' ? 'What needs doing next' : s.view === 'all' ? list.length + ' of ' + apps.length + ' records' : isRej ? rejected.length + ' closed out — kept for reference' : 'All fields except company and role are optional',
      fStatus: s.fStatus, fSource: s.fSource, query: s.query,
      col3: isRej ? 'Rejected at' : 'Status',
      colSecondaryStyle: { display: narrow ? 'none' : 'table-cell' },
      sortArrow: s.sortDir === 'asc' ? '↑' : '↓',
      listRows: listRows,
      emptyStyle: { display: list.length ? 'none' : 'block', padding: '28px 8px', fontSize: 14, color: MUTED },
      onSortDue: function () { setState({ sortDir: s.sortDir === 'asc' ? 'desc' : 'asc' }) },
      onFStatus: function (e) { setState({ fStatus: e.target.value }) },
      onFSource: function (e) { setState({ fSource: e.target.value }) },
      onQuery: function (e) { setState({ query: e.target.value }) },
      onClearFilters: function () { setState({ fStatus: 'all', fSource: 'all', query: '' }) },
      onNew: function () { setState({ view: 'form', draft: blank(), selId: null }) },
      hasSel: !!sel && s.view !== 'form',
    }

    const d = s.draft || blank()
    const setD = (k) => (e) => { const v = e.target.value; setState((st) => ({ draft: Object.assign({}, st.draft || blank(), { [k]: v }) })) }
    Object.assign(vals, {
      dCompany: d.company, dRole: d.role, dSource: d.source, dStatus: d.status, dDeadline: d.deadline,
      dAction: d.action, dCtc: d.ctc, dInhand: d.inhand, dStipend: d.stipend, dNotes: d.notes,
      onDCompany: setD('company'), onDRole: setD('role'), onDSource: setD('source'), onDStatus: setD('status'),
      onDDeadline: setD('deadline'), onDAction: setD('action'), onDCtc: setD('ctc'), onDInhand: setD('inhand'),
      onDStipend: setD('stipend'), onDNotes: setD('notes'),
      oaNot: d.oa === 'Not started', oaSch: d.oa === 'Scheduled', oaDone: d.oa === 'Done',
      onOaNot: function () { setState((st) => ({ draft: Object.assign({}, st.draft, { oa: 'Not started' }) })) },
      onOaSch: function () { setState((st) => ({ draft: Object.assign({}, st.draft, { oa: 'Scheduled' }) })) },
      onOaDone: function () { setState((st) => ({ draft: Object.assign({}, st.draft, { oa: 'Done' }) })) },
      saveLabel: d.id ? 'Save changes' : 'Save application',
      deleteWrapStyle: { display: d.id ? 'inline-flex' : 'none', marginLeft: 'auto' },
      onCancel: function () { setState({ view: d.id ? 'all' : 'dashboard', draft: null }) },
      onDelete: function () {
        const id = d.id
        setState((st) => ({ apps: st.apps.filter((a) => a.id !== id), view: 'all', draft: null, selId: null }))
        persistDelete(id)
      },
      onSave: function () {
        const dr = d
        if (!dr.company && !dr.role) { setState({ view: 'dashboard', draft: null }); return }
        if (dr.id) {
          setState((st) => ({ apps: st.apps.map((a) => (a.id === dr.id ? Object.assign({}, a, dr) : a)), view: 'all', selId: dr.id, draft: null }))
          persistUpdate(dr.id, dr)
          return
        }
        const created = Object.assign({}, dr, { id: newId(), stages: mkStages(0, null, 0) })
        created.stages[0].date = offset(0)
        setState((st) => ({ apps: [created].concat(st.apps), view: 'all', selId: created.id, draft: null }))
        persistInsert(created)
      },
    })

    if (sel) {
      const stages = sel.stages
      const rejIdx = stages.reduce((acc, st, i) => (st.status === 'rejected' ? i : acc), -1)
      const curIdx = stages.reduce((acc, st, i) => (st.status === 'cleared' || st.status === 'in-progress' ? i : acc), -1)
      const nextIdx = curIdx + 1
      Object.assign(vals, {
        selCompany: sel.company, selRole: sel.role, selSource: sel.source, selNotes: sel.notes,
        selPillStyle: pillStyle(sel.status, true),
        selStatusLabel: rejIdx >= 0 ? 'Rejected — ' + stages[rejIdx].label : sel.status,
        selDateLabel: fmt(sel.deadline) + (sel.action ? ' · ' + sel.action : ''),
        selCtc: sel.ctc ? sel.ctc + ' LPA' : '—',
        selInhand: sel.inhand ? '₹' + sel.inhand : '—',
        selStipend: sel.stipend ? '₹' + sel.stipend : '—',
        selStageNote: stages.length + ' stages · ' + (rejIdx >= 0 ? 'closed' : curIdx + 1 + ' done'),
        advanceWrapStyle: { display: rejIdx >= 0 || nextIdx >= stages.length ? 'none' : 'block' },
        advanceLabel: nextIdx < stages.length ? 'Mark cleared → ' + stages[nextIdx].label : 'Complete',
        onEditSel: function () { setState({ view: 'form', draft: Object.assign({}, sel) }) },
        onCloseSel: function () { setState({ selId: null }) },
        onSelNotes: function (e) { patchApp(sel.id, { notes: e.target.value }) },
        selOaNot: sel.oa === 'Not started', selOaSch: sel.oa === 'Scheduled', selOaDone: sel.oa === 'Done',
        onSelOaNot: function () { patchApp(sel.id, { oa: 'Not started' }) },
        onSelOaSch: function () { patchApp(sel.id, { oa: 'Scheduled' }) },
        onSelOaDone: function () { patchApp(sel.id, { oa: 'Done' }) },
        onAdvance: function () {
          patchStages(sel.id, function (arr) {
            const out = arr.map(function (st, i) {
              if (i <= curIdx) return Object.assign({}, st, { status: 'cleared', date: st.date || offset(0) })
              if (i === nextIdx) return Object.assign({}, st, { status: 'in-progress', date: st.date || offset(0) })
              return st
            })
            if (curIdx >= 0) out[curIdx].date = out[curIdx].date || offset(0)
            out[nextIdx].date = offset(0)
            setTimeout(function () { syncStatus(sel.id, out) }, 0)
            return out
          })
        },
        selStages: stages.map(function (st, i) {
          const isLast = i === stages.length - 1
          const fill = st.status === 'cleared' ? 'var(--color-text)' : st.status === 'in-progress' ? 'var(--color-accent)' : st.status === 'rejected' ? 'var(--color-accent-700)' : 'transparent'
          return {
            id: st.id, label: st.label, date: st.date, status: st.status,
            markerStyle: { width: 14, height: 14, flex: 'none', marginTop: 10, background: fill, border: '2px solid ' + (st.status === 'upcoming' ? 'var(--color-divider)' : fill) },
            lineStyle: { display: isLast ? 'none' : 'block', width: 2, flex: 1, background: 'var(--color-divider)' },
            labelStyle: { flex: 1, minHeight: 32, fontSize: 14, fontFamily: 'var(--font-heading)', fontWeight: 800, background: 'transparent', borderColor: 'transparent', padding: '4px 6px', color: st.status === 'rejected' ? 'var(--color-accent-700)' : 'var(--color-text)' },
            addWrapStyle: { display: 'inline-flex' },
            removeWrapStyle: { display: isLast || i === 0 ? 'none' : 'inline-flex' },
            onLabel: function (e) { const v = e.target.value; patchStages(sel.id, function (arr) { arr[i] = Object.assign({}, arr[i], { label: v }); return arr }) },
            onDate: function (e) { const v = e.target.value; patchStages(sel.id, function (arr) { arr[i] = Object.assign({}, arr[i], { date: v }); return arr }) },
            onStatus: function (e) {
              const v = e.target.value
              patchStages(sel.id, function (arr) {
                arr[i] = Object.assign({}, arr[i], { status: v, date: arr[i].date || (v === 'upcoming' ? '' : offset(0)) })
                setTimeout(function () { syncStatus(sel.id, arr) }, 0)
                return arr
              })
            },
            onAdd: function () {
              patchStages(sel.id, function (arr) {
                const at = isLast ? arr.length - 1 : i + 1
                arr.splice(at, 0, { id: newId(), label: 'New round', date: '', status: 'upcoming' })
                return arr
              })
            },
            onRemove: function () { patchStages(sel.id, function (arr) { arr.splice(i, 1); return arr }) },
          }
        }),
      })
    }
    return vals
  }

  const vals = renderVals()

  // ── view ────────────────────────────────────────────────────────────────
  return (
    <div data-shell style={{ background: 'var(--color-bg)', color: 'var(--color-text)', fontFamily: 'var(--font-body)', fontSize: 15 }}>

      <aside data-side style={{ borderRight: '2px solid var(--color-divider)', position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', padding: '16px 0' }}>
        <div style={{ padding: '0 16px 18px', fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 19, letterSpacing: '-0.02em' }}>AppTrack</div>
        <div data-nav style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0 8px' }}>
          {vals.nav.map((n, i) => (
            <button key={i} className="btn" style={n.style} onClick={n.onClick}>
              <span>{n.label}</span>
              <span style={n.countStyle}>{n.count}</span>
            </button>
          ))}
        </div>
        <div style={{ marginTop: 'auto' }}>
          <div style={{ padding: '0 16px 10px', fontSize: 11, lineHeight: 1.5, color: 'color-mix(in srgb, var(--color-text) 45%, transparent)' }}>Placement season 2026<br />{vals.totalCount} applications tracked</div>

          <div data-profile style={{ borderTop: '2px solid var(--color-divider)', padding: '12px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {signedIn ? (
                <>
                  <div title={profileName} style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{profileName}</div>
                  {editingRoll ? (
                    <input
                      autoFocus className="input" value={rollDraft} placeholder="Roll number"
                      onChange={(e) => setRollDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') commitRoll(); else if (e.key === 'Escape') setEditingRoll(false) }}
                      onBlur={commitRoll}
                      style={{ minHeight: 26, fontSize: 11, marginTop: 4, padding: '3px 6px' }}
                    />
                  ) : rollNumber ? (
                    <button onClick={startEditRoll} title="Edit roll number" style={{ display: 'block', marginTop: 2, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 11, cursor: 'pointer', textAlign: 'left', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{rollNumber}</button>
                  ) : rollLoaded ? (
                    <button onClick={startEditRoll} style={{ display: 'block', marginTop: 2, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 11, cursor: 'pointer', textAlign: 'left', color: 'var(--color-accent)' }}>Add roll number</button>
                  ) : (
                    <div style={{ marginTop: 2, fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 45%, transparent)' }}>…</div>
                  )}
                  <button onClick={signOut} style={{ display: 'block', marginTop: 5, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 10, letterSpacing: '0.04em', textTransform: 'uppercase', cursor: 'pointer', textAlign: 'left', color: 'color-mix(in srgb, var(--color-text) 42%, transparent)' }}>Sign out</button>
                </>
              ) : (
                <button className="btn btn-secondary" onClick={signIn} disabled={!supabase} title={supabase ? 'Sign in with Google' : 'Supabase not configured'} style={{ width: '100%', justifyContent: 'flex-start', fontSize: 12 }}>Sign in with Google</button>
              )}
            </div>
            <button className="btn btn-icon btn-secondary" onClick={() => setDark((v) => !v)} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle dark mode">
              {dark ? <SunIcon /> : <MoonIcon />}
            </button>
          </div>
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {!signedIn && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 24px', background: 'var(--color-accent-100)', borderBottom: '2px solid var(--color-divider)' }}>
            <span className="tag tag-accent">SAMPLE DATA</span>
            <span style={{ fontSize: 12, color: 'var(--color-accent-800)' }}>Example applications — sign in with Google to track your own.</span>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, padding: '20px 24px 16px', borderBottom: '2px solid var(--color-divider)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0 }}>{vals.pageTitle}</h3>
            <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{vals.pageSub}</div>
          </div>
          <button className="btn btn-primary" onClick={vals.onNew}>Add new</button>
        </div>

        {vals.isDash && (
          <div style={{ padding: '20px 24px 32px', display: 'flex', flexDirection: 'column', gap: 28 }}>

            <div data-strip style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', border: '2px solid var(--color-divider)' }}>
              {vals.summary.map((s, i) => (
                <button key={i} onClick={s.onClick} style={s.style}>
                  <span style={s.barStyle}></span>
                  <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 30, lineHeight: 1 }}>{s.count}</span>
                  <span style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{s.label}</span>
                </button>
              ))}
            </div>

            <section style={{ border: '2px solid var(--color-divider)' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, padding: '14px 16px', borderBottom: '2px solid var(--color-divider)' }}>
                <h4 style={{ margin: 0 }}>Next actions</h4>
                <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>soonest first</span>
                <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--color-accent-700)' }}>{vals.overdueNote}</span>
              </div>
              {vals.upcoming.map((u, i) => (
                <button key={i} onClick={u.onClick} style={u.rowStyle}>
                  <span style={u.daysStyle}>
                    <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 22, lineHeight: 1 }}>{u.daysNum}</span>
                    <span style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{u.daysUnit}</span>
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                    <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 16 }}>{u.company}</span>
                    <span style={{ fontSize: 13, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{u.role} · {u.action}</span>
                  </span>
                  <span style={u.pillStyle}>{u.status}</span>
                  <span style={{ fontSize: 12, width: 74, textAlign: 'right', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{u.dateLabel}</span>
                </button>
              ))}
            </section>

            <section>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
                <h5 style={{ margin: 0 }}>Active applications</h5>
                <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{vals.activeCount} open</span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="table" style={{ minWidth: 560 }}>
                  <thead>
                    <tr><th>Company</th><th>Role</th><th>Status</th><th>CTC</th><th>Deadline</th></tr>
                  </thead>
                  <tbody>
                    {vals.activeRows.map((r, i) => (
                      <tr key={i} onClick={r.onClick} style={r.rowStyle}>
                        <td style={{ fontWeight: 600 }}>{r.company}</td>
                        <td>{r.role}</td>
                        <td><span style={r.pillStyle}>{r.status}</span></td>
                        <td>{r.ctc}</td>
                        <td style={r.dueStyle}>{r.dateLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {vals.isList && (
          <div style={{ padding: '16px 24px 32px' }}>
            {vals.isAll && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, paddingBottom: 14, borderBottom: '2px solid var(--color-divider)', marginBottom: 4 }}>
                <div className="field" style={{ width: 178 }}>
                  <label>Status</label>
                  <select className="input" value={vals.fStatus} onChange={vals.onFStatus}>
                    <option value="all">All statuses</option>
                    <option value="Applied">Applied</option>
                    <option value="OA/Screening">OA/Screening</option>
                    <option value="Interview">Interview</option>
                    <option value="Offer">Offer</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
                <div className="field" style={{ width: 178 }}>
                  <label>Source</label>
                  <select className="input" value={vals.fSource} onChange={vals.onFSource}>
                    <option value="all">All sources</option>
                    <option value="On-campus">On-campus</option>
                    <option value="LinkedIn">LinkedIn</option>
                    <option value="Naukri">Naukri</option>
                    <option value="Referral">Referral</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div className="field" style={{ flex: 1, minWidth: 160 }}>
                  <label>Search</label>
                  <input className="input" placeholder="Company or role" value={vals.query} onChange={vals.onQuery} />
                </div>
                <button className="btn btn-secondary" onClick={vals.onClearFilters}>Reset</button>
              </div>
            )}
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ minWidth: 480 }}>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Role</th>
                    <th>{vals.col3}</th>
                    <th style={vals.colSecondaryStyle}>Source</th>
                    <th style={vals.colSecondaryStyle}>CTC / In-hand</th>
                    <th onClick={vals.onSortDue} style={{ cursor: 'pointer', userSelect: 'none' }}>Deadline {vals.sortArrow}</th>
                  </tr>
                </thead>
                <tbody>
                  {vals.listRows.map((r, i) => (
                    <tr key={i} onClick={r.onClick} style={r.rowStyle}>
                      <td style={{ fontWeight: 600 }}>{r.company}</td>
                      <td>{r.role}</td>
                      <td><span style={r.pillStyle}>{r.cell3}</span></td>
                      <td style={r.sourceCellStyle}>{r.source}</td>
                      <td style={r.moneyCellStyle}>{r.money}</td>
                      <td style={r.dueStyle}>{r.dateLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={vals.emptyStyle}>No applications match these filters.</div>
          </div>
        )}

        {vals.isForm && (
          <div style={{ padding: '20px 24px 40px', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="field">
                <label>Company</label>
                <input className="input" value={vals.dCompany} onChange={vals.onDCompany} placeholder="e.g. Zeta Systems" />
              </div>
              <div className="field">
                <label>Role</label>
                <input className="input" value={vals.dRole} onChange={vals.onDRole} placeholder="e.g. SDE Intern" />
              </div>
              <div className="field">
                <label>Source</label>
                <select className="input" value={vals.dSource} onChange={vals.onDSource}>
                  <option value="On-campus">On-campus</option>
                  <option value="LinkedIn">LinkedIn</option>
                  <option value="Naukri">Naukri</option>
                  <option value="Referral">Referral</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="field">
                <label>Status</label>
                <select className="input" value={vals.dStatus} onChange={vals.onDStatus}>
                  <option value="Applied">Applied</option>
                  <option value="OA/Screening">OA/Screening</option>
                  <option value="Interview">Interview</option>
                  <option value="Offer">Offer</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </div>
            </div>

            <div style={{ border: '2px solid var(--color-divider)', padding: '14px 16px' }}>
              <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)', marginBottom: 4 }}>Deadline / next action date</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                <input className="input" type="date" value={vals.dDeadline} onChange={vals.onDDeadline} style={{ width: 190, minHeight: 44, fontSize: 17, fontFamily: 'var(--font-heading)', fontWeight: 800 }} />
                <input className="input" value={vals.dAction} onChange={vals.onDAction} placeholder="What happens on that date, e.g. OA window closes" style={{ flex: 1, minWidth: 220 }} />
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)', marginBottom: 8 }}>Package — keep these separate</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
                <div className="field">
                  <label>CTC (annual, LPA)</label>
                  <input className="input" value={vals.dCtc} onChange={vals.onDCtc} placeholder="18.5" />
                </div>
                <div className="field">
                  <label>Base(annualy, LPA)</label>
                  <input className="input" value={vals.dInhand} onChange={vals.onDInhand} placeholder="14" />
                </div>
                <div className="field">
                  <label>Stipend (internship, ₹/mo)</label>
                  <input className="input" value={vals.dStipend} onChange={vals.onDStipend} placeholder="60,000" />
                </div>
              </div>
            </div>

            <div className="field">
              <label>OA / Mock status</label>
              <div className="seg">
                <label className="seg-opt"><input type="radio" name="oa" checked={vals.oaNot} onChange={vals.onOaNot} />Not started</label>
                <label className="seg-opt"><input type="radio" name="oa" checked={vals.oaSch} onChange={vals.onOaSch} />Scheduled</label>
                <label className="seg-opt"><input type="radio" name="oa" checked={vals.oaDone} onChange={vals.onOaDone} />Done</label>
              </div>
            </div>

            <div className="field">
              <label>Notes — recruiter name, questions asked, referral contact, anything</label>
              <textarea className="input" value={vals.dNotes} onChange={vals.onDNotes} style={{ minHeight: 120 }} />
            </div>

            <div style={{ display: 'flex', gap: 10, paddingTop: 4, borderTop: '2px solid var(--color-divider)' }}>
              <button className="btn btn-primary" onClick={vals.onSave} style={{ marginTop: 14 }}>{vals.saveLabel}</button>
              <button className="btn btn-secondary" onClick={vals.onCancel} style={{ marginTop: 14 }}>Cancel</button>
              <span style={vals.deleteWrapStyle}><button className="btn btn-ghost" onClick={vals.onDelete} style={{ marginTop: 14 }}>Delete application</button></span>
            </div>
          </div>
        )}
      </main>

      {vals.hasSel && (
        <aside data-detail style={{ borderLeft: '2px solid var(--color-divider)', position: 'sticky', top: 0, height: '100vh', overflowY: 'auto', background: 'var(--color-bg)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '18px 18px 14px', borderBottom: '2px solid var(--color-divider)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)' }}>{vals.selSource}</div>
              <h4 style={{ margin: '2px 0 2px' }}>{vals.selCompany}</h4>
              <div style={{ fontSize: 13, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{vals.selRole}</div>
            </div>
            <button className="btn btn-secondary" onClick={vals.onEditSel}>Edit</button>
            <button className="btn btn-icon btn-secondary" onClick={vals.onCloseSel}>✕</button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px', borderBottom: '1px solid var(--color-divider)' }}>
            <span style={vals.selPillStyle}>{vals.selStatusLabel}</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>Next: {vals.selDateLabel}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', borderBottom: '2px solid var(--color-divider)' }}>
            <div style={{ padding: '10px 12px 12px 18px' }}>
              <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>CTC</div>
              <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{vals.selCtc}</div>
            </div>
            <div style={{ padding: '10px 12px 12px', borderLeft: '1px solid var(--color-divider)' }}>
              <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>In-hand</div>
              <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{vals.selInhand}</div>
            </div>
            <div style={{ padding: '10px 12px 12px', borderLeft: '1px solid var(--color-divider)' }}>
              <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>Stipend</div>
              <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{vals.selStipend}</div>
            </div>
          </div>

          <div style={{ padding: '14px 18px 18px' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 10 }}>
              <h5 style={{ margin: 0 }}>Timeline</h5>
              <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{vals.selStageNote}</span>
            </div>

            <span style={vals.advanceWrapStyle}>
              <button className="btn btn-primary btn-block" onClick={vals.onAdvance}>{vals.advanceLabel}</button>
              <span style={{ display: 'block', fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 50%, transparent)', margin: '6px 0 14px' }}>Stamps today's date — editable below.</span>
            </span>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {vals.selStages.map((s) => (
                <div key={s.id} style={{ display: 'grid', gridTemplateColumns: '14px 1fr', gap: 12 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <span style={s.markerStyle}></span>
                    <span style={s.lineStyle}></span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input className="input" value={s.label} onChange={s.onLabel} style={s.labelStyle} />
                      <span style={s.addWrapStyle}><button className="btn btn-ghost" onClick={s.onAdd} title="Insert a round after this one" style={{ fontSize: 16, lineHeight: 1 }}>+</button></span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="input" type="date" value={s.date} onChange={s.onDate} style={{ flex: 1, minHeight: 30, fontSize: 12 }} />
                      <select className="input" value={s.status} onChange={s.onStatus} style={{ width: 132, minHeight: 30, fontSize: 12 }}>
                        <option value="upcoming">Upcoming</option>
                        <option value="in-progress">In progress</option>
                        <option value="cleared">Cleared</option>
                        <option value="rejected">Rejected here</option>
                      </select>
                      <span style={s.removeWrapStyle}><button className="btn btn-ghost" onClick={s.onRemove} title="Remove this round" style={{ fontSize: 13 }}>✕</button></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 6, paddingTop: 14, borderTop: '1px solid var(--color-divider)' }}>
              <div style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 55%, transparent)', marginBottom: 6 }}>Notes</div>
              <textarea className="input" value={vals.selNotes} onChange={vals.onSelNotes} style={{ minHeight: 96, fontSize: 13 }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
                <span style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>OA / Mock:</span>
                <div className="seg">
                  <label className="seg-opt"><input type="radio" name="oaDetail" checked={vals.selOaNot} onChange={vals.onSelOaNot} />Not started</label>
                  <label className="seg-opt"><input type="radio" name="oaDetail" checked={vals.selOaSch} onChange={vals.onSelOaSch} />Scheduled</label>
                  <label className="seg-opt"><input type="radio" name="oaDetail" checked={vals.selOaDone} onChange={vals.onSelOaDone} />Done</label>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  )
}
