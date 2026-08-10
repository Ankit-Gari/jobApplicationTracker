import { useState, useEffect, useRef } from 'react'
import { AppDataContext } from './AppDataContext'
import { supabase } from '../supabaseClient'
import {
  fetchApps, insertApp, updateAppFields, deleteApp, saveStages,
  getSession, onAuthStateChange, signInWithGoogle, signOutUser,
  selectRollNumber, upsertRollNumber,
} from '../db'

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
      selectRollNumber(session.user.id)
        .then(({ data, error }) => {
          if (error) console.error('profiles select', error)
          if (!cancelled) { setRollNumber(data?.roll_number ?? null); setRollLoaded(true) }
        })
      return () => { cancelled = true }
    }
    setState({ apps: [], selId: null, draft: null })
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

  function signIn() { signInWithGoogle() }
  function signOut() { signOutUser() }

  function startEditRoll() { setRollDraft(rollNumber || ''); setEditingRoll(true) }
  function commitRoll() {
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
  }

  const value = {
    state, setState,
    session, sessionChecked, signedIn, userId, profileName,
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
