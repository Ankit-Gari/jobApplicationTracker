import { useState } from 'react'
import { useAppData } from '../state/AppDataContext'
import { MUTED, isoToIstInput, istInputToIso, fmtAtTime } from '../lib/ui'

/* ─────────────────────────────────────────────────────────────────────────
   F16 test harness — create / update / delete one throwaway calendar event
   without going through an application and its stages.

   It drives the REAL pipeline (calendarTestUpsert → buildStageEvent →
   upsertEvent), not a mock, so a green result here means the actual request
   Google receives is well-formed. The payload is printed verbatim for the
   same reason: a 200 from our own code is not evidence the calendar entry
   looks right, so the reminders that were sent are shown, not described.

   Failures are shown as they are. The expired-token path drops into the
   same "Reconnect Google Calendar" flow the rest of the app uses — seeing
   the real failure is the point of a harness.
   ───────────────────────────────────────────────────────────────────────── */

const ERROR = 'var(--color-accent-700)'

function minutesLabel(m) {
  if (m % 1440 === 0) return `${m / 1440} day${m === 1440 ? '' : 's'} before`
  if (m % 60 === 0) return `${m / 60} hour${m === 60 ? '' : 's'} before`
  return `${m} min before`
}

export default function CalendarTestPanel() {
  const { isDemo, calSync, calNeedsReconnect, connectCalendar, calendarTestUpsert, calendarTestDelete } = useAppData()

  const [name, setName] = useState('Test Event')
  const [when, setWhen] = useState(() => isoToIstInput(new Date(Date.now() + 3 * 86400000).toISOString()))
  const [timeConfirmed, setTimeConfirmed] = useState(true)

  const [eventId, setEventId] = useState(null)
  const [last, setLast] = useState(null)   // { action, payload, htmlLink, sameId }
  const [err, setErr] = useState(null)     // { reason, action }
  const [busy, setBusy] = useState(null)

  // Real Google identity required — the demo account has none, and this
  // writes to a live calendar.
  if (isDemo) {
    return (
      <section data-cal-test style={{ border: '2px solid var(--color-divider)', padding: '14px 16px' }}>
        <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)', marginBottom: 6 }}>Test calendar sync</div>
        <p data-cal-test-demo style={{ margin: 0, fontSize: 13, color: MUTED }}>
          Unavailable in demo mode. This panel writes to a real Google Calendar, and the shared
          demo account has no Google identity to write with — nor should a public account be
          able to create events anywhere. Sign in with your own Google account to use it.
        </p>
      </section>
    )
  }

  const scheduledAt = istInputToIso(when)
  const canRun = calSync && !!scheduledAt && !!name.trim()

  async function run(action) {
    setBusy(action); setErr(null)
    try {
      if (action === 'delete') {
        const r = await calendarTestDelete(eventId)
        if (!r.ok) { setErr(Object.assign({ action }, r)); return }
        setLast({ action: 'delete', gone: true })
        setEventId(null)
        return
      }
      const prevId = action === 'update' ? eventId : null
      const r = await calendarTestUpsert(prevId, { name: name.trim(), scheduledAt, timeConfirmed })
      if (!r.ok) { setErr(Object.assign({ action }, r)); return }
      // PATCH returns the same id it was given. A different one would mean a
      // duplicate was created instead of the original being updated.
      const returnedId = r.id || prevId
      setEventId(returnedId)
      setLast({ action, payload: r.payload, htmlLink: r.htmlLink, id: returnedId, sameId: prevId ? returnedId === prevId : null })
    } catch (e) {
      setErr({ reason: e?.message || 'threw', action })
    } finally { setBusy(null) }
  }

  const needsReconnect = err && ['no-token', 'expired', 'insufficient-scope'].includes(err.reason)

  return (
    <section data-cal-test style={{ border: '2px solid var(--color-divider)', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)' }}>Test calendar sync</div>
        <span style={{ fontSize: 12, color: MUTED }}>
          Creates a throwaway event through the real sync pipeline. Titled “[Test] …” so it is easy to spot and delete by hand.
        </span>
      </div>

      {!calSync && (
        <div data-cal-test-off style={{ fontSize: 12, color: '#77500f', fontWeight: 600 }}>
          Turn on Google Calendar sync above first — the sync path refuses to run while it is off, and this panel uses that same path.
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
        <div className="field" style={{ width: 200 }}>
          <label>Event name</label>
          <input className="input" data-cal-test-name value={name} onChange={(e) => setName(e.target.value)} placeholder="Test Event" />
        </div>
        <div className="field" style={{ width: 210 }}>
          <label>Date &amp; time (IST)</label>
          <input className="input" type="datetime-local" data-cal-test-when value={when} onChange={(e) => setWhen(e.target.value)} />
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', paddingBottom: 8 }}>
          <input type="checkbox" data-cal-test-confirmed checked={timeConfirmed} onChange={(e) => setTimeConfirmed(e.target.checked)} />
          exact time known
        </label>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button className="btn btn-primary" data-cal-test-create disabled={!canRun || !!busy} onClick={() => run('create')}>
          {busy === 'create' ? 'Creating…' : 'Create test event'}
        </button>
        <button className="btn btn-secondary" data-cal-test-update disabled={!canRun || !eventId || !!busy} onClick={() => run('update')}
          title={eventId ? 'PATCH the stored event id with the current date/time' : 'Create an event first'}>
          {busy === 'update' ? 'Updating…' : 'Update'}
        </button>
        <button className="btn btn-secondary" data-cal-test-delete disabled={!eventId || !!busy} onClick={() => run('delete')}>
          {busy === 'delete' ? 'Deleting…' : 'Delete'}
        </button>
      </div>

      {err && (
        <div data-cal-test-error style={{ border: `2px solid ${ERROR}`, padding: '10px 12px', fontSize: 12, color: ERROR, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>{err.action} failed — {err.reason}{err.status ? ` (HTTP ${err.status})` : ''}</strong>
          {err.googleReason && <div>Google reason: <code>{err.googleReason}</code></div>}
          {err.googleMessage && <div>{err.googleMessage}</div>}
          {err.raw && (
            <div>
              <div style={{ color: MUTED }}>raw response body:</div>
              <pre data-cal-test-raw style={{ margin: 0, padding: '6px 8px', background: 'var(--color-surface)', color: 'var(--color-text)', fontSize: 11, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 220, overflow: 'auto' }}>{err.raw}</pre>
            </div>
          )}
          {needsReconnect
            ? <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ color: MUTED }}>Token missing, expired, or lacking the calendar scope.</span>
                <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={connectCalendar}>Reconnect Google Calendar</button>
              </div>
            : <span style={{ color: MUTED }}>Not an auth failure — reconnecting will not fix this one.</span>}
        </div>
      )}

      {calSync && calNeedsReconnect && !err && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 12, color: '#77500f', fontWeight: 600 }}>Calendar access has expired.</span>
          <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={connectCalendar}>Reconnect Google Calendar</button>
        </div>
      )}

      {last?.gone && (
        <div data-cal-test-result style={{ fontSize: 12, color: '#1c5030', fontWeight: 600 }}>
          Deleted. The stored id is cleared — create another to test again.
        </div>
      )}

      {last && !last.gone && (
        <div data-cal-test-result style={{ border: '1px solid var(--color-divider)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
          <div><strong>{last.action === 'create' ? 'Created' : 'Updated'}</strong> · starts {fmtAtTime(last.payload.start.dateTime)}</div>
          <div style={{ wordBreak: 'break-all' }}>
            <span style={{ color: MUTED }}>calendar_event_id: </span><code>{last.id || '(none returned)'}</code>
          </div>
          {last.sameId !== null && (
            <div style={{ color: last.sameId ? '#1c5030' : ERROR, fontWeight: 600 }}>
              {last.sameId ? 'Same id returned — updated in place, no duplicate.' : 'Different id returned — a duplicate was created.'}
            </div>
          )}
          {last.htmlLink
            ? <a href={last.htmlLink} target="_blank" rel="noreferrer" style={{ color: 'var(--color-accent-700)' }}>Open in Google Calendar ↗</a>
            : <span style={{ color: MUTED }}>No htmlLink in the response (PATCH responses may omit it).</span>}
          <div>
            <span style={{ color: MUTED }}>summary: </span><code>{last.payload.summary}</code>
          </div>
          <div>
            <div style={{ color: MUTED }}>reminders sent (useDefault: {String(last.payload.reminders.useDefault)}):</div>
            <ul data-cal-test-reminders style={{ margin: '2px 0 0', paddingLeft: 18 }}>
              {last.payload.reminders.overrides.map((o) => (
                <li key={o.method + o.minutes}><code>{o.method}</code> · {minutesLabel(o.minutes)} ({o.minutes} min)</li>
              ))}
            </ul>
            <span style={{ color: MUTED }}>
              {timeConfirmed ? 'Exact time known → 24h + 2h.' : 'Time not confirmed → 24h only.'}
            </span>
          </div>
        </div>
      )}
    </section>
  )
}
