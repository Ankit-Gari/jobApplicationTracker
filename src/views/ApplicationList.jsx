import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import PageHeader from '../components/PageHeader'
import { MUTED, pillStyle, rowFor } from '../lib/ui'
import {
  APPLICATION_SORTS, REJECTED_SORTS,
  DEFAULT_APPLICATION_SORT, DEFAULT_REJECTED_SORT, comparatorFor,
} from '../lib/sorting'

/* ─────────────────────────────────────────────────────────────────────────
   Routes:
     /applications      · /applications/:id  → the old `view: 'all'`
     /rejected                               → the old `view: 'rejected'`

   `/applications/:id` renders this list with that application selected, so a
   detail view has a shareable URL. Selection itself is still shared state, so
   selecting from the dashboard or the rejected list keeps you on that view
   with the aside open, exactly as before.
   ───────────────────────────────────────────────────────────────────────── */

export default function ApplicationList({ mode }) {
  const { state, setState, select } = useAppData()
  const navigate = useNavigate()
  const { id } = useParams()

  const isRej = mode === 'rejected'

  // Deep link (/applications/:id) drives the selection. `state.apps` is in the
  // deps because the initial fetch resolves with `selId: null` — on a cold load
  // of this URL the selection has to be re-applied once the rows arrive.
  useEffect(() => {
    if (id && state.selId !== id) setState({ selId: id })
  }, [id, state.apps]) // eslint-disable-line react-hooks/exhaustive-deps

  const apps = state.apps
  const rejected = apps.filter((a) => a.status === 'Rejected')

  let list = isRej ? rejected : apps.filter(function (a) {
    return (state.fStatus === 'all' || a.status === state.fStatus)
      && (state.fSource === 'all' || a.source === state.fSource)
      && (!state.query || (a.company + ' ' + a.role).toLowerCase().indexOf(state.query.toLowerCase()) >= 0)
  })
  // Each list has its own sort options, own state key and own default —
  // Rejected defaults to recency, Applications to deadline.
  const sorts = isRej ? REJECTED_SORTS : APPLICATION_SORTS
  const sortKey = isRej ? 'sortRejected' : 'sortApps'
  const sortDefault = isRej ? DEFAULT_REJECTED_SORT : DEFAULT_APPLICATION_SORT
  // Sort re-orders the FILTERED set — the two compose, they never replace
  // each other. .slice() keeps the shared state.apps array unsorted.
  list = list.slice().sort(comparatorFor(sorts, state[sortKey], sortDefault))

  const sortField = (
    <div className="field" style={{ width: 210 }}>
      <label>Sort by</label>
      <select className="input" data-sort value={state[sortKey]} onChange={(e) => setState({ [sortKey]: e.target.value })}>
        {sorts.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </div>
  )

  const narrow = !!state.selId
  // Selecting from the All list moves the URL; from Rejected it does not, so
  // that view stays put the way it always has.
  const onRowClick = isRej ? select : (rowId) => { select(rowId); navigate('/applications/' + rowId) }

  const listRows = list.map(function (a) {
    let cell3 = a.status
    if (isRej) {
      const at = a.stages.filter((st) => st.status === 'rejected')[0]
      cell3 = 'Rejected — ' + (at ? at.label : 'unknown')
    }
    return rowFor(a, state.selId, onRowClick, {
      cell3: cell3, pillStyle: pillStyle(a.status),
      sourceCellStyle: { display: narrow ? 'none' : 'table-cell', fontSize: 13, color: MUTED },
      moneyCellStyle: { display: narrow ? 'none' : 'table-cell', fontSize: 13 },
    })
  })

  const colSecondaryStyle = { display: narrow ? 'none' : 'table-cell' }

  return (
    <>
      <PageHeader
        title={isRej ? 'Rejected' : 'All Applications'}
        sub={isRej ? rejected.length + ' closed out — kept for reference' : list.length + ' of ' + apps.length + ' records'}
      />

      <div style={{ padding: '16px 24px 32px' }}>
        {/* Rejected has no filters — just the sort, in the same bar styling. */}
        {isRej && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, paddingBottom: 14, borderBottom: '2px solid var(--color-divider)', marginBottom: 4 }}>
            {sortField}
          </div>
        )}
        {!isRej && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, paddingBottom: 14, borderBottom: '2px solid var(--color-divider)', marginBottom: 4 }}>
            <div className="field" style={{ width: 178 }}>
              <label>Status</label>
              <select className="input" value={state.fStatus} onChange={(e) => setState({ fStatus: e.target.value })}>
                <option value="all">All statuses</option>
                <option value="Applied">Applied</option>
                <option value="OA/Screening">OA/Screening</option>
                <option value="Interview">Interview</option>
                <option value="Offer">Offer</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            <div className="field" style={{ width: 178 }}>
              <label>Source</label>
              <select className="input" value={state.fSource} onChange={(e) => setState({ fSource: e.target.value })}>
                <option value="all">All sources</option>
                <option value="On-campus">On-campus</option>
                <option value="LinkedIn">LinkedIn</option>
                <option value="Naukri">Naukri</option>
                <option value="Referral">Referral</option>
                <option value="Other">Other</option>
              </select>
            </div>
            {sortField}
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>Search</label>
              <input className="input" placeholder="Company or role" value={state.query} onChange={(e) => setState({ query: e.target.value })} />
            </div>
            <button className="btn btn-secondary" onClick={() => setState({ fStatus: 'all', fSource: 'all', query: '' })}>Reset</button>
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <table className="table" style={{ minWidth: 480 }}>
            <thead>
              <tr>
                <th>Company</th>
                <th>Role</th>
                <th>{isRej ? 'Rejected at' : 'Status'}</th>
                <th style={colSecondaryStyle}>Source</th>
                <th style={colSecondaryStyle}>CTC / In-hand</th>
                <th>Deadline</th>
              </tr>
            </thead>
            <tbody>
              {listRows.map((r, i) => (
                <tr key={i} onClick={r.onClick} style={r.rowStyle}>
                  <td style={{ fontWeight: 600 }}>{r.company}</td>
                  <td>{r.role}</td>
                  <td><span style={r.pillStyle}>{r.cell3}</span>{!isRej && r.currentStage ? <span data-stage-badge style={{ display: 'block', fontSize: 10, color: MUTED, marginTop: 2 }}>@ {r.currentStage}</span> : null}</td>
                  <td style={r.sourceCellStyle}>{r.source}</td>
                  <td style={r.moneyCellStyle}>{r.money}</td>
                  <td style={r.dueStyle}>{r.dateLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: list.length ? 'none' : 'block', padding: '28px 8px', fontSize: 14, color: MUTED }}>No applications match these filters.</div>
      </div>
    </>
  )
}
