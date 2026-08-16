// Which calendar confirmation a scheduled_at edit raises.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askKindFor, SYNC_ASK_TEXT } from '../src/lib/calendarPrompt.js'

const T1 = '2026-08-17T05:30:00.000Z'
const T2 = '2026-08-18T05:30:00.000Z'
const EVENT = 'gcal-event-123'

test('first time set: null → value asks to Add', () => {
  assert.equal(askKindFor(null, T1, null), 'add')
})

test('changed on an already-synced stage asks to Update', () => {
  assert.equal(askKindFor(T1, T2, EVENT), 'update')
})

test('changed with no event id yet is still an Add, not an Update', () => {
  // Said No the first time, then edited again — there is nothing to update.
  assert.equal(askKindFor(T1, T2, null), 'add')
})

test('cleared on a synced stage asks to Remove', () => {
  assert.equal(askKindFor(T1, null, EVENT), 'remove')
})

test('cleared with no event id asks nothing — nothing is on the calendar', () => {
  assert.equal(askKindFor(T1, null, null), null)
})

test('unchanged never asks, synced or not', () => {
  assert.equal(askKindFor(T1, T1, EVENT), null)
  assert.equal(askKindFor(T1, T1, null), null)
  assert.equal(askKindFor(null, null, null), null)
})

test("empty string and null are the same 'unset'", () => {
  assert.equal(askKindFor('', null, EVENT), null)
  assert.equal(askKindFor('', T1, null), 'add')
})

test('wording matches the three cases', () => {
  assert.equal(SYNC_ASK_TEXT.add('Online Assessment', 'PhonePe'),
    'Add Online Assessment for PhonePe to your calendar?')
  assert.equal(SYNC_ASK_TEXT.update('Online Assessment', 'PhonePe'),
    'Update Online Assessment for PhonePe on your calendar to the new time?')
  assert.equal(SYNC_ASK_TEXT.remove('Online Assessment', 'PhonePe'),
    'Remove Online Assessment for PhonePe from your calendar?')
})
