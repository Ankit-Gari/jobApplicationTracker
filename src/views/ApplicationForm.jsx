import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import PageHeader from '../components/PageHeader'
import { blank, newId, appToDraft, draftToApp } from '../lib/ui'
import { TEMPLATE_ROUNDS, DEFAULT_SELECTED, buildStagesFromTemplate } from '../lib/stages'

/* ─────────────────────────────────────────────────────────────────────────
   Routes:
     /applications/new       → the old `view: 'form'` with a blank draft
     /applications/:id/edit  → the old `view: 'form'` with an existing draft

   This is the manual add/edit form that already existed. It is NOT the PRD's
   F5 paste-to-parse screen (that lives at /parse, Phase 2) or the F8 review
   screen — those are separate, later work.
   ───────────────────────────────────────────────────────────────────────── */

export default function ApplicationForm() {
  const { state, setState, persistInsert, persistUpdate, persistDelete } = useAppData()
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
  const setD = (k) => (e) => { const v = e.target.value; setState((st) => ({ draft: Object.assign({}, st.draft || blank(), { [k]: v }) })) }
  const setOa = (v) => () => setState((st) => ({ draft: Object.assign({}, st.draft, { oa: v }) }))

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
    // draftToApp converts the LPA the user typed back to absolute rupees, so
    // "16.23" is stored as 1623000. Everything downstream — the in-memory apps
    // array and the DB write — works in storage units from here on.
    const dr = draftToApp(d)
    if (!dr.company && !dr.role) { setState({ draft: null }); navigate('/dashboard'); return }
    if (dr.id) {
      setState((st) => ({ apps: st.apps.map((a) => (a.id === dr.id ? Object.assign({}, a, dr) : a)), selId: dr.id, draft: null }))
      persistUpdate(dr.id, dr)
      navigate('/applications/' + dr.id)
      return
    }
    const created = Object.assign({}, dr, { id: newId(), stages: buildStagesFromTemplate(rounds) })
    setState((st) => ({ apps: [created].concat(st.apps), selId: created.id, draft: null }))
    persistInsert(created)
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
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-accent)', marginBottom: 4 }}>Deadline / next action date</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <input className="input" type="date" value={d.deadline} onChange={setD('deadline')} style={{ width: 190, minHeight: 44, fontSize: 17, fontFamily: 'var(--font-heading)', fontWeight: 800 }} />
            <input className="input" value={d.action} onChange={setD('action')} placeholder="What happens on that date, e.g. OA window closes" style={{ flex: 1, minWidth: 220 }} />
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'color-mix(in srgb, var(--color-text) 60%, transparent)', marginBottom: 8 }}>Package — keep these separate</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
            <div className="field">
              <label>CTC (annual, LPA)</label>
              <input className="input" value={d.ctc} onChange={setD('ctc')} placeholder="18.5" />
            </div>
            <div className="field">
              <label>Base(annualy, LPA)</label>
              <input className="input" value={d.inhand} onChange={setD('inhand')} placeholder="14" />
            </div>
            <div className="field">
              <label>Stipend (internship, ₹/mo)</label>
              <input className="input" value={d.stipend} onChange={setD('stipend')} placeholder="60,000" />
            </div>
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

        <div style={{ display: 'flex', gap: 10, paddingTop: 4, borderTop: '2px solid var(--color-divider)' }}>
          <button className="btn btn-primary" onClick={onSave} style={{ marginTop: 14 }}>{d.id ? 'Save changes' : 'Save application'}</button>
          <button className="btn btn-secondary" onClick={onCancel} style={{ marginTop: 14 }}>Cancel</button>
          <span style={{ display: d.id ? 'inline-flex' : 'none', marginLeft: 'auto' }}><button className="btn btn-ghost" onClick={onDelete} style={{ marginTop: 14 }}>Delete application</button></span>
        </div>
      </div>
    </>
  )
}
