/* ─────────────────────────────────────────────────────────────────────────
   F16 — Google Calendar sync. Built from scratch: there was no existing
   integration (the PRD's "extend your existing" was wrong).

   Token model, and why there is no refresh here: refreshing a Google OAuth
   token requires the client secret, which cannot live in a browser bundle.
   So the app uses the short-lived provider_token Supabase hands over right
   after the OAuth redirect (~1h), cached in localStorage with its expiry.
   When it's missing/expired/rejected, sync pauses and the UI shows an
   explicit "Reconnect Google Calendar" prompt — never a silent failure.

   Reminder rules (Part 0 of the build spec):
   - registration deadline events: 24h + 2h before, always
   - stage events: 24h always; 2h ONLY when time_confirmed
   ───────────────────────────────────────────────────────────────────────── */

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const TOKEN_KEY = 'gcal-provider-token'
const ENABLED_KEY = 'gcal-sync-enabled'
// Set immediately before the calendar-consent redirect, read on the way back.
const PENDING_KEY = 'gcal-consent-pending'
export const CALENDAR_SCOPES = 'https://www.googleapis.com/auth/calendar.events'

// ── token cache ────────────────────────────────────────────────────────────
/* An ordinary Google sign-in ALSO hands back a provider_token — one carrying
   only the baseline profile/email scopes. Caching that as though it were
   usable is what made the calendar consent screen never appear: the "do I
   already have a token?" guard was satisfied by a token that cannot touch
   the Calendar API.

   Google does not tell us, in a form Supabase surfaces, which scopes a token
   actually carries. So the grant is tracked on our side: only a token that
   came back from the calendar-consent redirect is marked calendar-capable,
   and getProviderToken returns nothing for any other. Worst case that costs
   one extra trip through consent; the alternative is silently never asking. */

export function markCalendarConsentPending() { localStorage.setItem(PENDING_KEY, '1') }

/** Reads AND clears the marker — the next token to arrive is the granted one. */
export function takeCalendarConsentPending() {
  const pending = localStorage.getItem(PENDING_KEY) === '1'
  localStorage.removeItem(PENDING_KEY)
  return pending
}

export function storeProviderToken(token, { calendar = false } = {}) {
  if (!token) return
  let scoped = calendar
  if (!scoped) {
    // Never downgrade a token already known to carry calendar consent — the
    // capture effect can run more than once for the same session, and only
    // the first run sees the (consuming) pending marker.
    try {
      const prev = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null')
      if (prev && prev.token === token && prev.calendar) scoped = true
    } catch { /* unreadable cache — treat as absent */ }
  }
  // Google access tokens live ~60 min; renew-by is kept conservative.
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + 55 * 60000, calendar: scoped }))
}

export function getProviderToken() {
  try {
    const { token, exp, calendar } = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') || {}
    // `calendar` absent = a token cached by the old build, before the grant
    // was tracked. Unknowable, so treated as unusable: one consent run fixes it.
    return token && calendar && exp > Date.now() ? token : null
  } catch { return null }
}
export function clearProviderToken() { localStorage.removeItem(TOKEN_KEY) }

export function calendarEnabled() { return localStorage.getItem(ENABLED_KEY) === '1' }
export function setCalendarEnabled(on) { localStorage.setItem(ENABLED_KEY, on ? '1' : '0') }

// ── event payloads (pure — unit-tested) ────────────────────────────────────
const HOUR_MS = 3600000

export function buildDeadlineEvent(app) {
  const start = new Date(app.deadlineAt)
  return {
    summary: `[Deadline] ${app.company} — ${app.role}`,
    description: [
      app.applyPortalUrl ? `Apply: ${app.applyPortalUrl}` : null,
      `Eligibility: ${app.eligibilityStatus || 'unknown'}`,
    ].filter(Boolean).join('\n'),
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + HOUR_MS / 2).toISOString() },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 24 * 60 },
        { method: 'popup', minutes: 2 * 60 },
      ],
    },
  }
}

export function buildStageEvent(app, stage) {
  const start = new Date(stage.scheduledAt)
  const overrides = [{ method: 'popup', minutes: 24 * 60 }]
  // A date without a confirmed time can't support an hours-before reminder
  // meaningfully — 2h fires only when the user marked the time as real.
  if (stage.timeConfirmed) overrides.push({ method: 'popup', minutes: 2 * 60 })
  return {
    summary: `[${stage.label}] ${app.company}`,
    description: `${app.role}\nEligibility: ${app.eligibilityStatus || 'unknown'}`,
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + HOUR_MS).toISOString() },
    reminders: { useDefault: false, overrides },
  }
}

/* TEMPORARY — OAuth/calendar debugging. Set to false (or delete this const
   and the three `if (CAL_DEBUG)` blocks: one below, two in AppData.jsx) once
   the connection is working. Logs the token shape, never the token itself. */
export const CAL_DEBUG = true

/* ── API calls ──────────────────────────────────────────────────────────────
   Google's error body is the only thing that says WHY a call failed, so it is
   captured and passed up verbatim rather than collapsed into a status code.

   401 and 403 are NOT the same failure and are no longer treated as one:
     401                          → the token really is expired/invalid
     403 insufficientPermissions  → token is valid but lacks the calendar scope
     403 accessNotConfigured      → Calendar API disabled for the Cloud project
     403 rateLimitExceeded/quota  → nothing wrong with the token at all
   Only the first two justify a reconnect prompt, and only the first two
   justify discarding the cached token. Clearing it on any 403 was actively
   harmful: a quota error would throw away a working token and leave the app
   permanently claiming "expired".
   ─────────────────────────────────────────────────────────────────────────── */
async function call(method, path, body) {
  const token = getProviderToken()
  if (!token) return { ok: false, reason: 'no-token' }
  const url = API + path
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  // Read once, as text — an error body is not always JSON.
  const text = res.status === 204 ? '' : await res.text().catch(() => '')
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* non-JSON body */ }

  if (CAL_DEBUG) {
    console.log('[cal] request', method, url, {
      tokenLength: token.length,
      tokenHead: token.slice(0, 12) + '…',
      status: res.status,
      rawBody: text || '(empty)',
    })
  }

  const gErr = json?.error
  const gReason = gErr?.errors?.[0]?.reason || gErr?.status || null
  const gMessage = gErr?.message || null
  // Everything a caller might want to show the user, verbatim.
  const detail = { status: res.status, raw: text, googleReason: gReason, googleMessage: gMessage }

  if (res.status === 401) {
    clearProviderToken()
    return { ok: false, reason: 'expired', ...detail }
  }
  if (res.status === 403) {
    if (gReason === 'insufficientPermissions' || gReason === 'forbidden') {
      // Valid token, wrong scopes — re-consent is genuinely required.
      clearProviderToken()
      return { ok: false, reason: 'insufficient-scope', ...detail }
    }
    // Project config or quota. The token is fine; keep it.
    return { ok: false, reason: `forbidden:${gReason || 'unknown'}`, ...detail }
  }
  if (res.status === 410 || res.status === 404) return { ok: true, gone: true }
  if (!res.ok) return { ok: false, reason: `http-${res.status}`, ...detail }
  // htmlLink is Google's own "open this event" URL. Ignored by the sync
  // callers, surfaced by the F16 test panel so a payload can be eyeballed
  // against the real calendar entry.
  return { ok: true, id: json?.id ?? null, htmlLink: json?.htmlLink ?? null, raw: text }
}

/** Create when no id yet, else update in place — never a duplicate. */
export function upsertEvent(eventId, payload) {
  return eventId ? call('PATCH', `/${encodeURIComponent(eventId)}`, payload) : call('POST', '', payload)
}
export function deleteEvent(eventId) {
  return eventId ? call('DELETE', `/${encodeURIComponent(eventId)}`) : Promise.resolve({ ok: true })
}
