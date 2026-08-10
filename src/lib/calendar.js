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
export const CALENDAR_SCOPES = 'https://www.googleapis.com/auth/calendar.events'

// ── token cache ────────────────────────────────────────────────────────────
export function storeProviderToken(token) {
  if (!token) return
  // Google access tokens live ~60 min; renew-by is kept conservative.
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + 55 * 60000 }))
}
export function getProviderToken() {
  try {
    const { token, exp } = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') || {}
    return token && exp > Date.now() ? token : null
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

// ── API calls. Every failure path is explicit: 'no-token' and 'expired'
//    both mean "show the reconnect prompt". ─────────────────────────────────
async function call(method, path, body) {
  const token = getProviderToken()
  if (!token) return { ok: false, reason: 'no-token' }
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401 || res.status === 403) {
    clearProviderToken()
    return { ok: false, reason: 'expired' }
  }
  if (res.status === 410 || res.status === 404) return { ok: true, gone: true }
  if (!res.ok) return { ok: false, reason: `http-${res.status}` }
  const json = res.status === 204 ? null : await res.json().catch(() => null)
  return { ok: true, id: json?.id ?? null }
}

/** Create when no id yet, else update in place — never a duplicate. */
export function upsertEvent(eventId, payload) {
  return eventId ? call('PATCH', `/${encodeURIComponent(eventId)}`, payload) : call('POST', '', payload)
}
export function deleteEvent(eventId) {
  return eventId ? call('DELETE', `/${encodeURIComponent(eventId)}`) : Promise.resolve({ ok: true })
}
