import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import PageHeader from '../components/PageHeader'
import MoneyInput from '../components/MoneyInput'
import { blank, newId, appToDraft, draftToApp, isoToIstInput, istInputToIso } from '../lib/ui'
import { TEMPLATE_ROUNDS, DEFAULT_SELECTED, buildStagesFromTemplate } from '../lib/stages'
import { computeEligibility } from '../lib/eligibility'
import { EligibilityWarning } from '../components/EligibilityNotice'

/* ─────────────────────────────────────────────────────────────────────────
   Routes:
     /applications/new       → the old `view: 'form'` with a blank draft
     /applications/:id/edit  → the old `view: 'form'` with an existing draft

   This is the manual add/edit form that already existed. It is NOT the PRD's
   F5 paste-to-parse screen (that lives at /parse, Phase 2) or the F8 review
   screen — those are separate, later work.
   ───────────────────────────────────────────────────────────────────────── */

export default function ApplicationForm() {
  const { state, setState, persistInsert, persistUpdate, persistDelete, profile, calendarSyncApp } = useAppData()
  const navigate = useNavigate()
  const { id } = useParams()

  // F13: round template picker — new applications only. Which rounds does
  // this company's process have? Fully editable afterwards in the detail view.
  const [rounds, setRounds] = useState(DEFAULT_SELECTED)
  const toggleRound = (r) => setRounds((cur) => cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r])

  // Nav into the form normally seeds `draft` first; this covers deep links and
  // reloads, where there is no draft yet.
  useEffect(() => {
    if (id) {
      const app = state.apps.find((a) => a.id === id)
      if (app && (!state.draft || state.draft.id !== id)) setState({ draft: appToDraft(app) })
    } else if (!state.draft || state.draft.id) {
      setState({ draft: blank() })
    }
  }, [id, state.apps, state.draft]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = state.draft || blank()
  const put = (k, v) => setState((st) => ({ draft: Object.assign({}, st.draft || blank(), { [k]: v }) }))
  const setD = (k) => (e) => put(k, e.target.value)
  const setOa = (v) => () => setState((st) => ({ draft: Object.assign({}, st.draft, { oa: v }) }))
  // Cutoffs live as numbers on the record but as text while being typed.
  const txtVal = (k) => (d[k] == null ? '' : String(d[k]))
  const num = (v) => (v === '' || v == null ? null : Number(v))

  // F11: the verdict this save would store, computed live from the cutoff
  // fields so the intake warning can fire once they are filled in — before
  // anything is written. Only 'not_eligible' surfaces anything.
  const elig = computeEligibility({
    cgpaCutoff: num(d.cgpaCutoff),
    tenthCutoff: num(d.tenthCutoff),
    twelfthCutoff: num(d.twelfthCutoff),
    eligibleBranches: d.eligibleBranches || null,
  }, profile)

  function onCancel() {
    setState({ draft: null })
    navigate(d.id ? '/applications' : '/dashboard')
  }

  function onDelete() {
    const delId = d.id
    setState((st) => ({ apps: st.apps.filter((a) => a.id !== delId), draft: null, selId: null }))
    persistDelete(delId)
    navigate('/applications')
  }

  function onSave() {
    // Money already arrives in storage units — MoneyInput resolves the unit
    // before it reaches the draft, so nothing is reinterpreted here.
    const dr = Object.assign(draftToApp(d), {
      cgpaCutoff: num(d.cgpaCutoff),
      tenthCutoff: num(d.tenthCutoff),
      twelfthCutoff: num(d.twelfthCutoff),
      applyPortalUrl: (d.applyPortalUrl || '').trim(),
      jdUrl: (d.jdUrl || '').trim(),
    })
    if (!dr.company && !dr.role) { setState({ draft: null }); navigate('/dashboard'); return }
    // F11: same verdict-at-save-time rule the parse review screen follows, so
    // a manually-entered cutoff is stored resolved instead of "unknown".
    const saved = computeEligibility(dr, profile)
    dr.eligibilityStatus = saved.status
    dr.eligibilityReasons = saved.reasons
    if (dr.id) {
      const existing = state.apps.find((a) => a.id === dr.id)
      setState((st) => ({ apps: st.apps.map((a) => (a.id === dr.id ? Object.assign({}, a, dr) : a)), selId: dr.id, draft: null }))
      persistUpdate(dr.id, dr)
      // F16: same sync the parse flow and the detail panel run. Without it the
      // calendar event kept whatever deadline it was created with.
      calendarSyncApp(Object.assign({}, existing, dr))
      navigate('/applications/' + dr.id)
      return
    }
    const created = Object.assign({}, dr, { id: newId(), stages: buildStagesFromTemplate(rounds) })
    setState((st) => ({ apps: [created].concat(st.apps), selId: created.id, draft: null }))
    persistInsert(created)
    calendarSyncApp(created)
    navigate('/applications/' + created.id)
  }

  return (
    <>
      <PageHeader
        title={d.id ? 'Edit application' : 'New application'}
        sub="All fields except company and role are optional"
      />

      <div style={{ padding: '20px 24px 40px', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div className="field">
            <label>Company</label>
            <input className="input" value={d.company} onChange={setD('company')} placeholder="e.g. Zeta Systems" />
          </div>
          <div className="field">
            <label>Role</label>
            <input className="input" value={d.role} onChange={setD('role')} placeholder="e.g. SDE Intern" />
          </div>
          <div className="field">
            <label>Source</label>
            <select className="input" value={d.source} onChange={setD('source')}>
              <option value="On-campus">On-campus</option>
              <option value="LinkedIn">LinkedIn</option>
              <option value="Naukri">Naukri</option>
              <option value="Referral">Referral</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div className="field">
            <label>Status</label>
            <select className="input" value={d.status} onChange={setD('status')}>
              <option value="Applied">Applied</option>
              <option value="OA/Screening">OA/Screening</option>
              <option value="Interview">Interview</option>
              <option value="Offer">Offer</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>
        </div>

        <div style={{ border: '2px solid var(--color-divider)', padding: '14px 16px' }}>
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)', marginBottom: 4 }}>Registration deadline</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <input data-deadline className="input" type="datetime-local" value={isoToIstInput(d.deadlineAt)}
              onChange={(e) => put('deadlineAt', istInputToIso(e.target.value))}
              style={{ width: 230, minHeight: 44, fontSize: 17, fontFamily: 'var(--font-heading)', fontWeight: 800 }} />
            <input className="input" value={d.action} onChange={setD('action')} placeholder="What happens on that date, e.g. OA window closes" style={{ flex: 1, minWidth: 220 }} />
          </div>
          <span style={{ display: 'block', fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)', marginTop: 6 }}>
            IST. When registration closes — this is what the deadlines panel counts down to. Individual round dates are set per round in the timeline.
          </span>
        </div>

        <div>
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)', marginBottom: 8 }}>Package — keep these separate</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
            <MoneyInput label="CTC (annual)" annual value={d.ctc} rawText={d.ctcRawText} testid="ctc"
              onChange={(v) => put('ctc', v)} />
            <MoneyInput label="Base (annual)" annual value={d.inhand} testid="inhand"
              onChange={(v) => put('inhand', v)} />
            <MoneyInput label="Stipend (monthly)" annual={false} value={d.stipend} rawText={d.stipendRawText} testid="stipend"
              onChange={(v) => put('stipend', v)} />
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)', marginBottom: 8 }}>Eligibility criteria — leave blank if not stated</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            <div className="field" style={{ width: 120 }}>
              <label>CGPA cutoff</label>
              <input className="input" value={txtVal('cgpaCutoff')} onChange={setD('cgpaCutoff')} placeholder="e.g. 7" />
            </div>
            <div className="field" style={{ width: 120 }}>
              <label>10th % cutoff</label>
              <input className="input" value={txtVal('tenthCutoff')} onChange={setD('tenthCutoff')} placeholder="e.g. 60" />
            </div>
            <div className="field" style={{ width: 120 }}>
              <label>12th % cutoff</label>
              <input className="input" value={txtVal('twelfthCutoff')} onChange={setD('twelfthCutoff')} placeholder="e.g. 60" />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <div className="field" style={{ width: 320 }}>
            <label>Apply portal URL</label>
            <input className="input" value={d.applyPortalUrl || ''} onChange={setD('applyPortalUrl')} placeholder="https://…" />
          </div>
          <div className="field" style={{ width: 320 }}>
            <label>JD URL</label>
            <input className="input" value={d.jdUrl || ''} onChange={setD('jdUrl')} placeholder="https://…" />
          </div>
        </div>

        {!d.id && (
          <div className="field" data-template-picker>
            <label>Interview rounds this company has — tap to select (editable later)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {TEMPLATE_ROUNDS.map((r) => {
                const on = rounds.includes(r)
                return (
                  <button key={r} type="button" onClick={() => toggleRound(r)}
                    style={{ padding: '5px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + (on ? 'var(--color-accent)' : 'var(--color-divider)'), background: on ? 'var(--color-accent)' : 'transparent', color: on ? 'var(--color-bg)' : 'var(--color-text)' }}>
                    {r}
                  </button>
                )
              })}
            </div>
            <span style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)', marginTop: 4 }}>
              Pipeline: Applied → {TEMPLATE_ROUNDS.filter((r) => rounds.includes(r)).join(' → ') || '(no rounds)'} → Decision
            </span>
          </div>
        )}

        <div className="field">
          <label>OA / Mock status</label>
          <div className="seg">
            <label className="seg-opt"><input type="radio" name="oa" checked={d.oa === 'Not started'} onChange={setOa('Not started')} />Not started</label>
            <label className="seg-opt"><input type="radio" name="oa" checked={d.oa === 'Scheduled'} onChange={setOa('Scheduled')} />Scheduled</label>
            <label className="seg-opt"><input type="radio" name="oa" checked={d.oa === 'Done'} onChange={setOa('Done')} />Done</label>
          </div>
        </div>

        <div className="field">
          <label>Notes — recruiter name, questions asked, referral contact, anything</label>
          <textarea className="input" value={d.notes} onChange={setD('notes')} style={{ minHeight: 120 }} />
        </div>

        {/* Fires once the cutoffs are filled in, right where the save happens.
            A warning, not a gate — the save button beside it always works. */}
        <EligibilityWarning status={elig.status} reasons={elig.reasons} onProceed={onSave}
          proceedLabel={d.id ? 'Save it anyway' : 'Add it anyway'} />

        <div style={{ display: 'flex', gap: 10, paddingTop: 4, borderTop: '2px solid var(--color-divider)' }}>
          <button className="btn btn-primary" onClick={onSave} style={{ marginTop: 14 }}>{d.id ? 'Save changes' : 'Save application'}</button>
          <button className="btn btn-secondary" onClick={onCancel} style={{ marginTop: 14 }}>Cancel</button>
          <span style={{ display: d.id ? 'inline-flex' : 'none', marginLeft: 'auto' }}><button className="btn btn-ghost" onClick={onDelete} style={{ marginTop: 14 }}>Delete application</button></span>
        </div>
      </div>
    </>
  )
}
