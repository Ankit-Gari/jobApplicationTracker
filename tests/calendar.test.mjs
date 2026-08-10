// F16 — event payload builders. The worked example from the build spec: an
// interview at 4 PM on 13 Aug must produce a 24h reminder (12 Aug) and a
// ~2h-before reminder (1–2 PM on the 13th) — the latter ONLY when the time
// is confirmed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDeadlineEvent, buildStageEvent } from '../src/lib/calendar.js'

const APP = { company: 'Acme', role: 'SDE', deadlineAt: '2026-08-13T10:30:00.000Z', applyPortalUrl: 'https://a.example', eligibilityStatus: 'eligible' }

test('deadline event: title, description, 24h + 2h reminders always', () => {
  const e = buildDeadlineEvent(APP)
  assert.equal(e.summary, '[Deadline] Acme — SDE')
  assert.match(e.description, /Apply: https:\/\/a\.example/)
  assert.match(e.description, /Eligibility: eligible/)
  assert.equal(e.start.dateTime, '2026-08-13T10:30:00.000Z')
  assert.deepEqual(e.reminders.overrides.map((o) => o.minutes).sort((a, b) => a - b), [120, 1440])
})

test('stage event, time confirmed: 4 PM IST interview → 24h AND 2h reminders', () => {
  const stage = { label: 'Interview Round 1', scheduledAt: '2026-08-13T10:30:00.000Z', timeConfirmed: true } // 16:00 IST
  const e = buildStageEvent(APP, stage)
  assert.equal(e.summary, '[Interview Round 1] Acme')
  assert.deepEqual(e.reminders.overrides.map((o) => o.minutes).sort((a, b) => a - b), [120, 1440])
})

test('stage event, time NOT confirmed: 24h reminder only', () => {
  const stage = { label: 'OA 1', scheduledAt: '2026-08-13T10:30:00.000Z', timeConfirmed: false }
  const e = buildStageEvent(APP, stage)
  assert.deepEqual(e.reminders.overrides.map((o) => o.minutes), [1440])
})

test('reminders never use calendar defaults (predictable behaviour)', () => {
  assert.equal(buildDeadlineEvent(APP).reminders.useDefault, false)
  assert.equal(buildStageEvent(APP, { label: 'X', scheduledAt: APP.deadlineAt }).reminders.useDefault, false)
})
