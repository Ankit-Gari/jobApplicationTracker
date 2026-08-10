import { useState, useEffect, useRef } from 'react'
import { AppDataContext } from './AppDataContext'
import { computeEligibility } from '../lib/eligibility'
import { supabase } from '../supabaseClient'
import {
  fetchApps, insertApp, updateAppFields, deleteApp, saveStages,
  getSession, onAuthStateChange, signInWithGoogle, signInWithGoogleCalendar, signOutUser,
  fetchProfile, upsertProfile, upsertRollNumber,
  DEMO_USER_ID, signInAsDemo,
} from '../db'
import {
  CALENDAR_SCOPES, storeProviderToken, getProviderToken,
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
    fStatus: 'all', fSource: 'all', query: '', sortDir: 'asc', apps: [], draft: null,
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

  // Capture the short-lived Google token right after an OAuth redirect.
  useEffect(() => {
    if (session?.provider_token) {
      storeProviderToken(session.provider_token)
      setCalNeedsReconnect(false)
    }
  }, [session])

  function connectCalendar() { signInWithGoogleCalendar(CALENDAR_SCOPES) }
  function setCalendarSync(on) {
    setCalEnabledStored(on)
    setCalSyncState(on)
    // Enabling without a usable token → straight into the consent flow.
    if (on && !getProviderToken()) connectCalendar()
  }
  function noteCalFailure(r) {
    if (!r.ok && (r.reason === 'no-token' || r.reason === 'expired')) setCalNeedsReconnect(true)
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
  async function calendarSyncStage(appId, stage) {
    const app = state.apps.find((a) => a.id === appId)
    if (!calSync || isDemo || !app || !stage?.scheduledAt) return
    try {
      const r = noteCalFailure(await upsertEvent(stage.calendarEventId, buildStageEvent(app, stage)))
      if (r.ok && r.id && r.id !== stage.calendarEventId) {
        patchStages(appId, (arr) => arr.map((s) => (s.id === stage.id ? Object.assign({}, s, { calendarEventId: r.id }) : s)))
      }
    } catch (err) { console.error('calendarSyncStage', err) }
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
    calSync, setCalendarSync, calNeedsReconnect, connectCalendar,
    calendarSyncApp, calendarSyncStage,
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
