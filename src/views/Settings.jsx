import { useEffect, useState } from 'react'
import { useAppData } from '../state/AppDataContext'
import PageHeader from '../components/PageHeader'
import CalendarTestPanel from '../components/CalendarTestPanel'
import { MUTED } from '../lib/ui'
import { BRANCH_OPTIONS, CORE_FIELDS, profileCompleteness } from '../lib/profile'

/* ─────────────────────────────────────────────────────────────────────────
   Route: /settings — F12 profile setup. Captures the academic data the F11
   eligibility engine compares cutoffs against. Saving triggers
   recomputeAllEligibility (a no-op until Phase E wires the engine in).
   ───────────────────────────────────────────────────────────────────────── */

function numOrNull(v) {
  if (v == null || String(v).trim() === '') return null
  const n = Number(String(v).trim())
  return Number.isNaN(n) ? null : n
}

/* Saved profile → editable draft. Module-scope so both the initial seed and
   Cancel revert through exactly the same mapping — a Cancel that reverted
   differently from the load would be its own bug. */
function seedFrom(p) {
  return {
    rollNumber: p?.rollNumber ?? '',
    cgpa: p?.cgpa ?? '',
    tenthPercent: p?.tenthPercent ?? '',
    twelfthPercent: p?.twelfthPercent ?? '',
    branch: p?.branch ?? '',
    branchAliases: p?.branchAliases ?? [],
    gradYear: p?.gradYear ?? '',
    activeBacklogs: String(p?.activeBacklogs ?? 0),
  }
}

export default function Settings() {
  const { profile, saveProfile, showToast, calSync, setCalendarSync, calNeedsReconnect, calLastError, connectCalendar, isDemo } = useAppData()

  const [d, setD] = useState(() => seedFrom(null))
  const [aliasInput, setAliasInput] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  /* The academic fields are read-only until Edit is pressed. This section
     only — the calendar toggle and test panel below stay directly
     interactive, since neither is a value you save. */
  const [editing, setEditing] = useState(false)

  // Seed the form once the profile arrives (and re-seed if it changes under
  // us) — but never while editing, which would eat what is being typed.
  useEffect(() => {
    if (!profile || editing) return
    setD(seedFrom(profile))
  }, [profile, editing])

  const set = (k) => (e) => setD((s) => ({ ...s, [k]: e.target.value }))

  function addAlias(a) {
    const v = a.trim()
    if (!v || d.branchAliases.some((x) => x.toLowerCase() === v.toLowerCase())) return
    setD((s) => ({ ...s, branchAliases: [...s.branchAliases, v] }))
  }
  function removeAlias(a) { setD((s) => ({ ...s, branchAliases: s.branchAliases.filter((x) => x !== a) })) }

  // Selecting a branch pre-populates its common aliases (F12 spec).
  function onBranch(e) {
    const branch = e.target.value
    setD((s) => {
      const suggested = (BRANCH_OPTIONS[branch] || []).concat(branch === 'Other' ? [] : [branch])
      const merged = [...s.branchAliases]
      for (const a of suggested) if (!merged.some((x) => x.toLowerCase() === a.toLowerCase())) merged.push(a)
      return { ...s, branch, branchAliases: merged }
    })
  }

  function validate() {
    const errs = {}
    const cgpa = numOrNull(d.cgpa)
    const t10 = numOrNull(d.tenthPercent)
    const t12 = numOrNull(d.twelfthPercent)
    const year = numOrNull(d.gradYear)
    const backlogs = numOrNull(d.activeBacklogs)
    if (d.cgpa !== '' && (cgpa == null || cgpa < 0 || cgpa > 10)) errs.cgpa = 'CGPA must be between 0 and 10'
    if (d.tenthPercent !== '' && (t10 == null || t10 < 0 || t10 > 100)) errs.tenthPercent = 'Must be 0–100'
    if (d.twelfthPercent !== '' && (t12 == null || t12 < 0 || t12 > 100)) errs.twelfthPercent = 'Must be 0–100'
    if (d.gradYear !== '' && (year == null || year < 2000 || year > 2100)) errs.gradYear = 'Enter a 4-digit year'
    if (backlogs == null || backlogs < 0 || !Number.isInteger(backlogs)) errs.activeBacklogs = 'Must be 0 or more'
    return errs
  }

  function onEdit() {
    setErrors({})
    setEditing(true)
  }

  /* Discard, don't save. Reverting through seedFrom(profile) is what makes
     this a real cancel: whatever was typed never reaches saveProfile, and the
     fields return to the last saved values rather than keeping the edits
     around in a locked state. */
  function onCancel() {
    setD(seedFrom(profile))
    setAliasInput('')
    setErrors({})
    setEditing(false)
  }

  async function onSave() {
    const errs = validate()
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      await saveProfile({
        rollNumber: d.rollNumber.trim() || null,
        cgpa: numOrNull(d.cgpa),
        tenthPercent: numOrNull(d.tenthPercent),
        twelfthPercent: numOrNull(d.twelfthPercent),
        branch: d.branch || null,
        branchAliases: d.branchAliases,
        gradYear: numOrNull(d.gradYear),
        activeBacklogs: numOrNull(d.activeBacklogs) ?? 0,
      })
      // A failed save keeps the fields unlocked — locking here would strand
      // the edits behind an Edit button with nothing saying they were lost.
      setEditing(false)
    } catch (err) {
      console.error('saveProfile', err)
      showToast('Could not save profile — try again.')
    } finally {
      setSaving(false)
    }
  }

  /* Reads the SAVED profile, not the draft, so the meter reports what is
     stored regardless of what is being typed above it. Identical while
     locked, since the draft is then a copy of the profile. */
  const done = profileCompleteness(profile)
  const total = CORE_FIELDS.length

  const field = (label, key, placeholder, width = 160) => (
    <div className="field" style={{ width }}>
      <label>{label}</label>
      <input className="input" value={d[key]} onChange={set(key)} placeholder={editing ? placeholder : ''}
        disabled={!editing} data-locked={!editing || undefined}
        style={errors[key] ? { borderColor: 'var(--color-accent)' } : undefined} />
      {errors[key] && <span style={{ fontSize: 11, color: 'var(--color-accent-700)' }}>{errors[key]}</span>}
    </div>
  )

  return (
    <>
      <PageHeader title="Settings" sub="Academic profile — eligibility checks compare against this" />
      <div style={{ padding: '20px 24px 40px', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 20 }}>

        <div data-completeness style={{ border: '2px solid var(--color-divider)', padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>Profile {done}/{total} complete</span>
            <span style={{ fontSize: 12, color: MUTED }}>
              {done < total ? 'Missing fields mean more "borderline" eligibility verdicts.' : 'Eligibility checks have everything they need.'}
            </span>
          </div>
          <div style={{ height: 6, background: 'var(--color-divider)', marginTop: 8 }}>
            <div style={{ height: '100%', width: (done / total) * 100 + '%', background: done < total ? 'var(--color-accent)' : '#1c5030', transition: 'width .2s' }} />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {field('CGPA (0–10)', 'cgpa', 'e.g. 7.414')}
          {field('10th %', 'tenthPercent', 'e.g. 88.6')}
          {field('12th %', 'twelfthPercent', 'e.g. 82.4')}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <div className="field" style={{ width: 260 }}>
            <label>Branch</label>
            <select className="input" value={d.branch} onChange={onBranch} disabled={!editing} data-locked={!editing || undefined}>
              <option value="">Select branch…</option>
              {Object.keys(BRANCH_OPTIONS).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          {field('Graduation year', 'gradYear', 'e.g. 2027', 140)}
          {field('Active backlogs', 'activeBacklogs', '0', 140)}
          {field('Roll number', 'rollNumber', 'e.g. 21IT1042', 160)}
        </div>

        <div className="field">
          <label>Branch aliases — how messy JD text might name your branch</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {d.branchAliases.map((a) => (
              <span key={a} data-alias-chip style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', background: 'var(--color-accent-100, #f6e3df)', fontSize: 12, fontWeight: 600 }}>
                {a}
                {editing && (
                  <button onClick={() => removeAlias(a)} title={'Remove ' + a} style={{ background: 'none', border: 0, cursor: 'pointer', font: 'inherit', padding: 0, lineHeight: 1 }}>✕</button>
                )}
              </span>
            ))}
            {!d.branchAliases.length && (
              <span style={{ fontSize: 12, color: MUTED }}>
                {editing ? 'None yet — pick a branch to pre-fill, or type below.' : 'None saved.'}
              </span>
            )}
          </div>
          {/* The alias input is an add control, so it goes away entirely when
              locked rather than sitting there disabled and inviting a click. */}
          {editing && (
            <input
              className="input" value={aliasInput} placeholder="Type an alias and press Enter"
              onChange={(e) => setAliasInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAlias(aliasInput); setAliasInput('') } }}
            />
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, paddingTop: 12, borderTop: '2px solid var(--color-divider)' }}>
          {editing ? (
            <>
              <button className="btn btn-primary" data-profile-save onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
              <button className="btn btn-secondary" data-profile-cancel onClick={onCancel} disabled={saving}>Cancel</button>
            </>
          ) : (
            <button className="btn btn-primary" data-profile-edit onClick={onEdit}>Edit</button>
          )}
        </div>

        <div data-cal-settings style={{ border: '2px solid var(--color-divider)', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)' }}>Google Calendar sync</div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" data-cal-toggle checked={calSync} disabled={isDemo} onChange={(e) => setCalendarSync(e.target.checked)} />
            Sync registration deadlines and scheduled rounds to Google Calendar
          </label>
          <span style={{ fontSize: 12, color: MUTED }}>
            Deadlines get 24h + 2h reminders. Rounds get a 24h reminder, plus 2h when the exact time is confirmed.
            {isDemo ? ' (Disabled in demo mode.)' : ''}
          </span>
          {calSync && calNeedsReconnect && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12, color: '#77500f', fontWeight: 600 }}>
                {calLastError?.reason === 'insufficient-scope'
                  ? 'Signed in, but calendar permission was not granted.'
                  : 'Calendar access has expired or was never granted.'}
              </span>
              <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={connectCalendar}>Reconnect Google Calendar</button>
            </div>
          )}
          {/* A non-auth failure must not masquerade as a disconnection. */}
          {calLastError && !calNeedsReconnect && (
            <div data-cal-error style={{ fontSize: 12, color: 'var(--color-accent-700)' }}>
              Last calendar call failed: <code>{calLastError.reason}</code>
              {calLastError.googleMessage ? ` — ${calLastError.googleMessage}` : ''}
              <span style={{ display: 'block', color: MUTED }}>Not an authorisation problem; reconnecting will not help.</span>
            </div>
          )}
        </div>

        <CalendarTestPanel />
      </div>
    </>
  )
}
