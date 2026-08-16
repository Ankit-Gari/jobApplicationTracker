import { useState, useEffect, useRef } from 'react'
import { AppDataContext } from './AppDataContext'
import { computeEligibility } from '../lib/eligibility'
import { DEFAULT_APPLICATION_SORT, DEFAULT_REJECTED_SORT } from '../lib/sorting'
import { supabase } from '../supabaseClient'
import {
  fetchApps, insertApp, updateAppFields, deleteApp, saveStages,
  getSession, onAuthStateChange, signInWithGoogle, signInWithGoogleCalendar, signOutUser,
  fetchProfile, upsertProfile, upsertRollNumber,
  DEMO_USER_ID, signInAsDemo,
} from '../db'
import {
  CALENDAR_SCOPES, CAL_DEBUG, storeProviderToken, getProviderToken,
  markCalendarConsentPending, takeCalendarConsentPending,
  calendarEnabled as calEnabledStored, setCalendarEnabled as setCalEnabledStored,
  buildDeadlineEvent, buildStageEvent, upsertEvent, deleteEvent,
} from '../lib/calendar'

/* ─────────────────────────────────────────────────────────────────────────
   Single source of truth for everything the views share: the auth session,
   the loaded applications, the list filters, the in-flight form draft, the
   profile roll number and the theme.

   This is the state that used to live in the one big App component. The
   `state` object keeps the original merge semantics (object OR updater fn)
   deliberately — the views were ported straight off it, so preserving the
   shape keeps the refactor behaviour-neutral. The only field that left is
   `view`, which the router now owns.

   Every write still goes through `if (!signedIn) return`, exactly as before.
   ───────────────────────────────────────────────────────────────────────── */

export function AppDataProvider({ children }) {
  const [state, rawSet] = useState({
    selId: null,
    fStatus: 'all', fSource: 'all', query: '', apps: [], draft: null,
    // List sort orders. Filters narrow the set; these only re-order it.
    sortApps: DEFAULT_APPLICATION_SORT, sortRejected: DEFAULT_REJECTED_SORT,
  })
  // Mirror the original this.setState merge semantics (object OR updater fn).
  const setState = (p) => rawSet((s) => Object.assign({}, s, typeof p === 'function' ? p(s) : p))

  // ── auth / profile / theme state ────────────────────────────────────────
  const [session, setSession] = useState(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [profile, setProfile] = useState(null)
  const [rollNumber, setRollNumber] = useState(null)
  const [rollLoaded, setRollLoaded] = useState(false)
  const [editingRoll, setEditingRoll] = useState(false)
  const [rollDraft, setRollDraft] = useState('')
  const [dark, setDark] = useState(false)

  const signedIn = !!session?.user
  const userId = session?.user?.id
  // F1: the demo account. Reads work normally; every write is denied by
  // RESTRICTIVE RLS policies. The client also knows, so it can toast instead
  // of surfacing raw rejections — but the DATABASE is the security boundary,
  // not this flag.
  const isDemo = userId === DEMO_USER_ID
  const profileName = isDemo ? 'Demo account'
    : session?.user?.user_metadata?.full_name
    || session?.user?.user_metadata?.name
    || session?.user?.email
    || 'Signed in'

  // F3: bumping this re-runs the walkthrough ("Replay tour" in the header).
  const [tourNonce, setTourNonce] = useState(0)
  function replayTour() { setTourNonce((n) => n + 1) }

  // ── toast (single, auto-dismissing) ─────────────────────────────────────
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  function showToast(msg) {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3500)
  }

  // Track the auth session.
  useEffect(() => {
    if (!supabase) { setSessionChecked(true); return }
    getSession().then(({ data }) => { setSession(data.session); setSessionChecked(true) })
    const { data: sub } = onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // Load the user's data + profile on sign-in; clear it all on sign-out.
  useEffect(() => {
    if (!supabase) return
    if (session?.user) {
      let cancelled = false
      fetchApps(session.user.id)
        .then((apps) => { if (!cancelled) setState({ apps, selId: null, draft: null }) })
        .catch((err) => console.error('fetchApps', err))
      fetchProfile(session.user.id)
        .then((p) => {
          if (!cancelled) { setProfile(p); setRollNumber(p?.rollNumber ?? null); setRollLoaded(true) }
        })
        .catch((err) => { console.error('profiles select', err); if (!cancelled) setRollLoaded(true) })
      return () => { cancelled = true }
    }
    setState({ apps: [], selId: null, draft: null })
    setProfile(null); setRollNumber(null); setRollLoaded(false); setEditingRoll(false)
  }, [session]) // eslint-disable-line react-hooks/exhaustive-deps

  // Apply the (non-persisted) dark theme class to the document root.
  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', dark)
  }, [dark])

  // ── persistence (no-ops unless signed in; debounced for chatty edits) ────
  const patchTimers = useRef({}), pendingPatch = useRef({})
  const stageTimers = useRef({}), pendingStages = useRef({})
  const demoRevertTimer = useRef(null)

  // Demo write attempt: toast, and revert the optimistic local change by
  // refetching shortly after (debounced — a slider of rapid edits reverts
  // once). The write itself is still attempted with the rejection swallowed:
  // RLS is the enforcement, this path is only the polite UX around it. Note
  // UPDATE/DELETE under RLS don't error — they match zero rows — which is why
  // detection can't rely on catching rejections alone.
  function demoWriteBlocked() {
    showToast('Demo mode is read-only. Sign in with Google to keep changes.')
    clearTimeout(demoRevertTimer.current)
    demoRevertTimer.current = setTimeout(() => {
      fetchApps(userId)
        .then((apps) => setState({ apps }))
        .catch(() => {})
    }, 900)
  }

  function persistInsert(app) {
    if (!signedIn) return
    if (isDemo) { demoWriteBlocked(); insertApp(userId, app).catch(() => {}); return }
    insertApp(userId, app).catch((err) => console.error('insertApp', err))
  }
  function persistUpdate(id, patch) {
    if (!signedIn) return
    if (isDemo) { demoWriteBlocked(); updateAppFields(id, patch).catch(() => {}); return }
    pendingPatch.current[id] = Object.assign({}, pendingPatch.current[id], patch)
    clearTimeout(patchTimers.current[id])
    patchTimers.current[id] = setTimeout(() => {
      const p = pendingPatch.current[id]; delete pendingPatch.current[id]
      updateAppFields(id, p).catch((err) => console.error('updateAppFields', err))
    }, 600)
  }
  function persistDelete(id) {
    if (!signedIn) return
    if (isDemo) { demoWriteBlocked(); return }
    // F16: a deleted application takes its calendar events with it.
    calendarRemoveApp(state.apps.find((a) => a.id === id))
    deleteApp(id).catch((err) => console.error('deleteApp', err))
  }
  function persistStages(id, stages) {
    if (!signedIn) return
    if (isDemo) { demoWriteBlocked(); return }
    pendingStages.current[id] = stages
    clearTimeout(stageTimers.current[id])
    stageTimers.current[id] = setTimeout(() => {
      const st = pendingStages.current[id]; delete pendingStages.current[id]
      saveStages(id, st).catch((err) => console.error('saveStages', err))
    }, 600)
  }

  // F11: recompute eligibility for every application against the (possibly
  // just-saved) profile and persist changed verdicts. Called on profile save;
  // per-application recompute happens at save/re-parse time in the review flow.
  function recomputeAllEligibility(nextProfile) {
    const p = nextProfile ?? profile
    const changed = state.apps
      .map((a) => ({ a, r: computeEligibility(a, p) }))
      .filter(({ a, r }) => r.status !== a.eligibilityStatus
        || JSON.stringify(r.reasons) !== JSON.stringify(a.eligibilityReasons))
    if (!changed.length) return
    setState((s) => ({
      apps: s.apps.map((x) => {
        const hit = changed.find((c) => c.a.id === x.id)
        return hit ? Object.assign({}, x, { eligibilityStatus: hit.r.status, eligibilityReasons: hit.r.reasons }) : x
      }),
    }))
    for (const { a, r } of changed) {
      persistUpdate(a.id, { eligibilityStatus: r.status, eligibilityReasons: r.reasons })
    }
  }

  async function saveProfile(p) {
    if (isDemo) { showToast('Demo mode is read-only. Sign in with Google to keep changes.'); return false }
    if (!signedIn) return false
    await upsertProfile(userId, p)
    setProfile(p)
    setRollNumber(p.rollNumber ?? null)
    recomputeAllEligibility(p)
    showToast('Profile saved')
    return true
  }

  // ── F16 Google Calendar sync ─────────────────────────────────────────────
  const [calSync, setCalSyncState] = useState(calEnabledStored())
  const [calNeedsReconnect, setCalNeedsReconnect] = useState(false)
  // Last non-ok result from the Calendar API, kept verbatim so the UI can
  // show what Google actually said instead of a guess at what it meant.
  const [calLastError, setCalLastError] = useState(null)

  // Capture the short-lived Google token right after an OAuth redirect. Only
  // a token returned from the calendar-consent run is usable for the Calendar
  // API — a plain sign-in yields a scopeless one that would 403.
  useEffect(() => {
    // TEMPORARY — remove with CAL_DEBUG. Reports whether Supabase hands the
    // provider tokens over at all, without ever printing them.
    if (CAL_DEBUG && session) {
      console.log('[cal] session after redirect', {
        hasSession: true,
        provider_token: session.provider_token
          ? `present (${session.provider_token.length} chars, starts ${session.provider_token.slice(0, 12)}…)`
          : 'ABSENT',
        provider_refresh_token: session.provider_refresh_token
          ? `present (${session.provider_refresh_token.length} chars)`
          : 'ABSENT',
        consentPendingMarker: localStorage.getItem('gcal-consent-pending') === '1',
        cachedToken: localStorage.getItem('gcal-provider-token') || '(none)',
      })
    }
    if (!session?.provider_token) return
    const granted = takeCalendarConsentPending()
    storeProviderToken(session.provider_token, { calendar: granted })
    if (CAL_DEBUG) console.log('[cal] token cached', { markedCalendarScoped: granted })
    // Only a real grant clears the prompt; a scopeless token leaves it standing.
    if (granted) setCalNeedsReconnect(false)
  }, [session])

  function connectCalendar() {
    // Marked before redirecting, since the token arrives on the way back with
    // nothing on it to say which consent run produced it.
    markCalendarConsentPending()
    signInWithGoogleCalendar(CALENDAR_SCOPES)
  }
  function setCalendarSync(on) {
    setCalEnabledStored(on)
    setCalSyncState(on)
    // Enabling without a usable token → straight into the consent flow.
    if (on && !getProviderToken()) connectCalendar()
  }
  // Only genuine token problems raise the reconnect prompt. A 403 for a
  // disabled API or a blown quota is not an auth failure, and labelling it
  // one sends you re-authorising against a problem consent cannot fix.
  const NEEDS_RECONNECT = ['no-token', 'expired', 'insufficient-scope']
  function noteCalFailure(r) {
    if (!r.ok) {
      setCalLastError(r.reason === 'no-token' ? null : r)
      if (NEEDS_RECONNECT.includes(r.reason)) setCalNeedsReconnect(true)
    } else if (r.ok && !r.gone) setCalLastError(null)
    return r
  }

  /** Deadline event for one application: create or update via stored id. */
  async function calendarSyncApp(app) {
    if (!calSync || isDemo || !app?.deadlineAt) return
    try {
      const r = noteCalFailure(await upsertEvent(app.calendarEventId, buildDeadlineEvent(app)))
      if (r.ok && r.id && r.id !== app.calendarEventId) {
        setState((s) => ({ apps: s.apps.map((a) => (a.id === app.id ? Object.assign({}, a, { calendarEventId: r.id }) : a)) }))
        updateAppFields(app.id, { calendarEventId: r.id }).catch(() => {})
      }
    } catch (err) { console.error('calendarSyncApp', err) }
  }

  /** Event for one scheduled round — separate per stage, so editing one
      round's time never disturbs another's. */
  // Returns the API result so the caller can report a failure. A confirmed
  // "Yes" that quietly failed would be worse than never asking.
  async function calendarSyncStage(appId, stage) {
    const app = state.apps.find((a) => a.id === appId)
    if (!calSync || isDemo || !app || !stage?.scheduledAt) return { ok: true, skipped: true }
    try {
      const r = noteCalFailure(await upsertEvent(stage.calendarEventId, buildStageEvent(app, stage)))
      if (r.ok && r.id && r.id !== stage.calendarEventId) {
        patchStages(appId, (arr) => arr.map((s) => (s.id === stage.id ? Object.assign({}, s, { calendarEventId: r.id }) : s)))
      }
      return r
    } catch (err) {
      console.error('calendarSyncStage', err)
      return { ok: false, reason: err?.message || 'threw' }
    }
  }

  /** Drop one round's event and forget its id (the date was cleared). */
  async function calendarRemoveStage(appId, stage) {
    if (!calSync || isDemo || !stage?.calendarEventId) return { ok: true, skipped: true }
    try {
      const r = noteCalFailure(await deleteEvent(stage.calendarEventId))
      // Only forget the id once Google confirms it is gone, otherwise a
      // failed delete would orphan the event with nothing left pointing at it.
      if (r.ok) patchStages(appId, (arr) => arr.map((s) => (s.id === stage.id ? Object.assign({}, s, { calendarEventId: null }) : s)))
      return r
    } catch (err) {
      console.error('calendarRemoveStage', err)
      return { ok: false, reason: err?.message || 'threw' }
    }
  }

  /* ── F16 test harness ───────────────────────────────────────────────────
     The same pipeline calendarSyncStage runs — buildStageEvent →
     upsertEvent → noteCalFailure — driven by an ad-hoc event instead of a
     stored round. Byte-for-byte the same request; the only thing absent is
     the write-back of the returned id, because there is no application row
     to write it to. The panel holds the id in component state instead.

     Shaped so buildStageEvent needs no changes: it renders
     `[${stage.label}] ${app.company}`, so label 'Test' + the typed name
     produces the "[Test] …" summary that makes these easy to find and
     delete by hand. */
  async function calendarTestUpsert(eventId, { name, scheduledAt, timeConfirmed }) {
    if (isDemo) return { ok: false, reason: 'demo' }
    const app = { company: name, role: 'F16 calendar sync test', eligibilityStatus: 'unknown' }
    const payload = buildStageEvent(app, { label: 'Test', scheduledAt, timeConfirmed })
    const r = noteCalFailure(await upsertEvent(eventId, payload))
    return Object.assign({ payload }, r)
  }

  async function calendarTestDelete(eventId) {
    if (isDemo) return { ok: false, reason: 'demo' }
    return noteCalFailure(await deleteEvent(eventId))
  }

  /** Delete every event tied to an application (delete / withdrawal). */
  async function calendarRemoveApp(app) {
    if (isDemo || !app) return
    try {
      await deleteEvent(app.calendarEventId)
      for (const s of app.stages || []) await deleteEvent(s.calendarEventId)
    } catch (err) { console.error('calendarRemoveApp', err) }
  }

  function signIn() { signInWithGoogle() }
  function signOut() { signOutUser() }
  // /demo cold load calls this; resolves via onAuthStateChange → signedIn.
  function demoSignIn() { return signInAsDemo() }
  // Exit demo into the real Google flow. OAuth redirects away; the returning
  // session replaces the demo one.
  function exitDemo() { signInWithGoogle() }

  function startEditRoll() { setRollDraft(rollNumber || ''); setEditingRoll(true) }
  function commitRoll() {
    if (isDemo) { setEditingRoll(false); showToast('Demo mode is read-only. Sign in with Google to keep changes.'); return }
    const v = rollDraft.trim()
    setEditingRoll(false)
    setRollNumber(v || null)
    if (signedIn) {
      upsertRollNumber(userId, v || null)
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
  // `persist: false` updates the in-memory timeline WITHOUT writing it. That
  // is how a chronology violation is held: the value the user typed stays on
  // screen (silently reverting reads as the app eating input) but never
  // reaches the database until the conflict is resolved.
  const patchStages = (id, fn, opts) => {
    const cur = state.apps.find((a) => a.id === id)
    if (!cur) return
    const ns = fn(cur.stages.slice())
    setState((s) => ({ apps: s.apps.map((a) => (a.id === id ? Object.assign({}, a, { stages: ns }) : a)) }))
    if (opts?.persist === false) return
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
    // F16: withdrawal/rejection removes the application's calendar events.
    if (status === 'Rejected') calendarRemoveApp(state.apps.find((a) => a.id === id))
  }

  const value = {
    state, setState,
    session, sessionChecked, signedIn, userId, profileName,
    isDemo, demoSignIn, exitDemo,
    toast, showToast,
    tourNonce, replayTour,
    profile, saveProfile, recomputeAllEligibility,
    calSync, setCalendarSync, calNeedsReconnect, calLastError, connectCalendar,
    calendarSyncApp, calendarSyncStage, calendarRemoveStage,
    calendarTestUpsert, calendarTestDelete,
    supabaseReady: !!supabase,
    dark, setDark,
    rollNumber, rollLoaded, editingRoll, setEditingRoll, rollDraft, setRollDraft,
    startEditRoll, commitRoll,
    signIn, signOut,
    select, patchApp, patchStages, syncStatus,
    persistInsert, persistUpdate, persistDelete, persistStages,
  }

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
}
