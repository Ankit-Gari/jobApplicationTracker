import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import { parseMessage } from '../db'
import PageHeader from '../components/PageHeader'
import MoneyInput from '../components/MoneyInput'
import { MUTED, newId, isoToIstInput, istInputToIso } from '../lib/ui'
import { DEFAULT_SELECTED, buildStagesFromTemplate, roundsFromText } from '../lib/stages'
import RoundPicker from '../components/RoundPicker'
import { computeEligibility } from '../lib/eligibility'
import { EligibilityWarning } from '../components/EligibilityNotice'

/* ─────────────────────────────────────────────────────────────────────────
   Route: /parse — F5 paste-to-parse plus the F8 review screen, as two steps
   of one flow. Parsing NEVER saves directly; every path lands on review.

   ?source=<raw_source_id>&app=<app_id> — F9 re-parse: re-runs extraction on
   the stored original text and, on save, updates the existing application
   instead of creating a new one.
   ───────────────────────────────────────────────────────────────────────── */

const AMBER = '#b8860b'

export default function ParseInput() {
  const { state, setState, isDemo, showToast, persistInsert, persistUpdate, profile, calendarSyncApp } = useAppData()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const reparseSourceId = params.get('source')
  const reparseAppId = params.get('app')

  const [step, setStep] = useState('input') // input | review
  const [rawText, setRawText] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [parseError, setParseError] = useState(null)
  const [result, setResult] = useState(null) // { data, flags, raw_source_id, parse_status }
  const timerRef = useRef(null)

  async function runParse(payload) {
    setBusy(true); setParseError(null); setElapsed(0)
    timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000)
    try {
      const res = await parseMessage(payload)
      if (res.parse_status === 'failed') {
        // F7: graceful — keep the text, open manual entry with everything empty.
        setResult({ ...res, data: null })
        setParseError(res.error || 'Nothing recognizable found — fill the form manually.')
        setStep('review')
      } else {
        setResult(res)
        setStep('review')
      }
    } catch (err) {
      console.error('parseMessage', err)
      setParseError('Could not reach the parser — check your connection and retry.')
    } finally {
      clearInterval(timerRef.current)
      setBusy(false)
    }
  }

  // F9 re-parse: auto-run against the stored source text on mount.
  useEffect(() => {
    if (reparseSourceId && step === 'input' && !busy && !result) {
      runParse({ rawSourceId: reparseSourceId })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (step === 'review') {
    return (
      <ReviewScreen
        result={result}
        rawText={rawText}
        sourceUrl={sourceUrl}
        reparseAppId={reparseAppId}
        onBack={() => { setStep('input'); setResult(null); setParseError(null) }}
        parseError={parseError}
        ctx={{ state, setState, isDemo, showToast, persistInsert, persistUpdate, profile, navigate, calendarSyncApp }}
      />
    )
  }

  return (
    <>
      <PageHeader title="Parse a message" sub="Paste any placement announcement — WhatsApp forward, email, JD" />
      <div style={{ padding: '20px 24px 40px', maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {reparseSourceId ? (
          <div style={{ padding: '24px 0', fontSize: 14, color: MUTED }}>
            {busy ? `Re-parsing the stored source… ${elapsed}s` : parseError || 'Preparing re-parse…'}
            {parseError && <div style={{ marginTop: 10 }}><button className="btn btn-secondary" onClick={() => runParse({ rawSourceId: reparseSourceId })}>Retry</button></div>}
          </div>
        ) : (
          <>
            <div className="field">
              <label>Raw message</label>
              <textarea
                data-parse-text className="input" rows={12} value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'Paste the full message here…\n\ne.g.\n*Acme Corp — SDE Intern*\nCGPA 7+, CSE/IT only. Stipend 50k/month.\nApply by 20 Aug 6 PM: https://acme.example/apply'}
                style={{ minHeight: 240, fontSize: 14, lineHeight: 1.5 }}
              />
            </div>
            <div className="field" style={{ maxWidth: 420 }}>
              <label>Source URL (optional — noted on the record, not fetched)</label>
              <input className="input" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://…" />
            </div>
            {parseError && <div style={{ color: 'var(--color-accent-700)', fontSize: 13 }}>{parseError}</div>}
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <button
                data-parse-btn className="btn btn-primary" disabled={busy || !rawText.trim()}
                onClick={() => runParse({ rawText })}
              >
                {busy ? `Parsing… ${elapsed}s` : 'Parse'}
              </button>
              {busy && <span style={{ fontSize: 12, color: MUTED }}>Extraction usually takes 2–5 seconds.</span>}
              {isDemo && !busy && <span style={{ fontSize: 12, color: MUTED }}>Demo: parsing works; saving is read-only.</span>}
            </div>
          </>
        )}
      </div>
    </>
  )
}

/* ── F8 review screen ────────────────────────────────────────────────────── */

function ReviewScreen({ result, rawText, sourceUrl, reparseAppId, onBack, parseError, ctx }) {
  const { setState, persistInsert, persistUpdate, navigate, showToast, isDemo, profile, calendarSyncApp } = ctx
  const data = result?.data || {}
  const flags = result?.flags || {}

  const [d, setD] = useState(() => ({
    company: data.company ?? '',
    role: data.role ?? '',
    deadlineAt: data.deadline_at ?? null,
    cgpaCutoff: data.cgpa_cutoff ?? '',
    tenthCutoff: data.tenth_cutoff ?? '',
    twelfthCutoff: data.twelfth_cutoff ?? '',
    branches: data.eligible_branches ? data.eligible_branches.join(', ') : '',
    ctc: data.ctc ?? null,
    stipend: data.stipend ?? null,
    applyPortalUrl: data.apply_portal_url ?? '',
    jdUrl: data.jd_url ?? '',
    notes: [data.notes, sourceUrl ? `Source: ${sourceUrl}` : null].filter(Boolean).join('\n'),
  }))
  const [rawOpen, setRawOpen] = useState(false)
  const [saveErr, setSaveErr] = useState(null)

  /* F13 picker, same component the manual form uses. Seeded ONCE (initialiser,
     not an effect) so re-renders never overwrite what the user tapped.
     Pre-selected only when the message states its own structure; otherwise
     the same DEFAULT_SELECTED the manual form starts from. */
  const [stated] = useState(() => roundsFromText([rawText, data.notes].filter(Boolean).join('\n')))
  const [rounds, setRounds] = useState(() => stated || DEFAULT_SELECTED)

  const missing = (k) => data[k] == null // extraction returned null → flag it
  const set = (k) => (e) => setD((s) => ({ ...s, [k]: e.target.value }))

  const notFoundMark = (cond) => cond
    ? <span style={{ fontSize: 11, color: AMBER, fontWeight: 600 }}>Not found — please fill</span>
    : null

  const txt = (label, key, dataKey, placeholder, width = 220) => (
    <div className="field" style={{ width }}>
      <label>{label}</label>
      <input className="input" value={d[key]} onChange={set(key)} placeholder={placeholder}
        style={missing(dataKey) && !d[key] ? { borderColor: AMBER } : undefined} />
      {notFoundMark(missing(dataKey) && !d[key])}
    </div>
  )

  const num = (v) => (v === '' || v == null ? null : Number(v))
  const fields = {
    company: d.company.trim(),
    role: d.role.trim(),
    deadlineAt: d.deadlineAt,
    cgpaCutoff: num(d.cgpaCutoff),
    tenthCutoff: num(d.tenthCutoff),
    twelfthCutoff: num(d.twelfthCutoff),
    eligibleBranches: d.branches.trim() ? d.branches.split(',').map((b) => b.trim()).filter(Boolean) : null,
    ctc: d.ctc,
    ctcRawText: data.ctc_raw_text ?? '',
    stipend: d.stipend,
    stipendRawText: data.stipend_raw_text ?? '',
    applyPortalUrl: d.applyPortalUrl.trim(),
    jdUrl: d.jdUrl.trim(),
    notes: d.notes,
    rawSourceId: result?.raw_source_id ?? null,
  }
  // F11: verdict computed against the current profile — stored on save, and
  // read live here so extraction's cutoffs can raise the one-time intake
  // warning below before anything is written.
  const elig = computeEligibility(fields, profile)

  function onSave() {
    if (!d.company.trim() || !d.role.trim() || !d.deadlineAt) {
      setSaveErr('Company, role and deadline are required to save.')
      return
    }
    fields.eligibilityStatus = elig.status
    fields.eligibilityReasons = elig.reasons

    if (reparseAppId) {
      // F9: apply the re-parse to the existing application.
      setState((s) => ({ apps: s.apps.map((a) => (a.id === reparseAppId ? Object.assign({}, a, fields) : a)), selId: reparseAppId }))
      persistUpdate(reparseAppId, fields)
      calendarSyncApp(Object.assign({ id: reparseAppId }, fields))
      navigate('/applications/' + reparseAppId)
      return
    }

    const created = Object.assign({
      id: newId(), source: 'On-campus', status: 'Applied', inhand: null,
      action: 'Apply', oa: 'Not started',
      stages: buildStagesFromTemplate(rounds),
    }, fields)
    setState((s) => ({ apps: [created].concat(s.apps), selId: created.id, draft: null }))
    persistInsert(created)
    calendarSyncApp(created)
    // persistInsert toasts "read-only" itself in demo mode — don't claim a
    // save happened over the top of that.
    if (!isDemo) showToast('Saved — review its pipeline stages when rounds are announced.')
    navigate('/applications/' + created.id)
  }

  return (
    <>
      <PageHeader title={reparseAppId ? 'Review re-parse' : 'Review extraction'} sub="Check every field against the original before saving — blanks are flagged, never guessed" />
      <div style={{ padding: '20px 24px 40px', maxWidth: 860, display: 'flex', flexDirection: 'column', gap: 18 }}>

        {parseError && (
          <div style={{ padding: '10px 14px', border: `2px solid ${AMBER}`, fontSize: 13 }}>
            {parseError} The original text is kept below — fill the form manually.
          </div>
        )}
        {(flags.past_deadline || flags.too_far_future || flags.time_inferred) && (
          <div data-date-flags style={{ padding: '10px 14px', border: `2px solid ${AMBER}`, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {flags.past_deadline && <span>⚠ The extracted deadline is already in the past — double-check it. Saving is still allowed (missed opportunities are worth logging).</span>}
            {flags.too_far_future && <span>⚠ The deadline is more than 24 months out — that is usually a mis-parsed year.</span>}
            {flags.time_inferred && <span>ⓘ No time was stated; defaulted to 23:59 IST and marked as inferred.</span>}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {txt('Company *', 'company', 'company', 'e.g. Zeta Systems')}
          {txt('Role *', 'role', 'role', 'e.g. SDE Intern')}
          <div className="field" style={{ width: 230 }}>
            <label>Registration deadline (IST) *</label>
            <input
              data-deadline className="input" type="datetime-local"
              value={isoToIstInput(d.deadlineAt)}
              onChange={(e) => setD((s) => ({ ...s, deadlineAt: istInputToIso(e.target.value) }))}
              style={missing('deadline_at') && !d.deadlineAt ? { borderColor: AMBER } : undefined}
            />
            {notFoundMark(missing('deadline_at') && !d.deadlineAt)}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {txt('CGPA cutoff', 'cgpaCutoff', 'cgpa_cutoff', 'e.g. 7', 120)}
          {txt('10th % cutoff', 'tenthCutoff', 'tenth_cutoff', 'e.g. 60', 120)}
          {txt('12th % cutoff', 'twelfthCutoff', 'twelfth_cutoff', 'e.g. 60', 120)}
          <div className="field" style={{ flex: 1, minWidth: 240 }}>
            <label>Eligible branches (comma-separated; blank = all branches)</label>
            <input className="input" value={d.branches} onChange={set('branches')} placeholder="all branches" />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
          <MoneyInput label="CTC (annual)" annual value={d.ctc} rawText={data.ctc_raw_text}
            notFound={missing('ctc')} testid="ctc"
            onChange={(v) => setD((s) => ({ ...s, ctc: v }))} />
          <MoneyInput label="Stipend (monthly)" annual={false} value={d.stipend} rawText={data.stipend_raw_text}
            notFound={missing('stipend')} testid="stipend"
            onChange={(v) => setD((s) => ({ ...s, stipend: v }))} />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {txt('Apply portal URL', 'applyPortalUrl', 'apply_portal_url', 'https://…', 320)}
          {txt('JD URL', 'jdUrl', 'jd_url', 'https://…', 320)}
        </div>

        <div className="field">
          <label>Notes</label>
          <textarea className="input" value={d.notes} onChange={set('notes')} style={{ minHeight: 70 }} />
        </div>

        <div style={{ border: '1px solid var(--color-divider)' }}>
          <button onClick={() => setRawOpen((v) => !v)} data-raw-toggle
            style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 14px', background: 'transparent', border: 0, cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: MUTED }}>
            {rawOpen ? '▾' : '▸'} Original pasted text
          </button>
          {rawOpen && (
            <pre data-raw-panel style={{ margin: 0, padding: '4px 14px 14px', whiteSpace: 'pre-wrap', fontSize: 13, fontFamily: 'inherit', color: MUTED }}>
              {rawText || '(re-parse: original text is stored server-side)'}
            </pre>
          )}
        </div>

        {/* Creation only. A re-parse updates an existing application, whose
            stages already exist and are reordered in the detail timeline. */}
        {!reparseAppId && (
          <RoundPicker selected={rounds} onChange={setRounds}
            hint={stated ? 'Pre-selected from the message — check it against the original.' : null} />
        )}

        {/* The one place eligibility interrupts: extraction has just filled in
            the cutoffs, and they say this role is out of reach. Warning only —
            the save button below stays live regardless. */}
        <EligibilityWarning status={elig.status} reasons={elig.reasons} onProceed={onSave}
          proceedLabel={reparseAppId ? 'Apply it anyway' : 'Add it anyway'} />

        {saveErr && <div style={{ color: 'var(--color-accent-700)', fontSize: 13 }}>{saveErr}</div>}
        <div style={{ display: 'flex', gap: 10, paddingTop: 8, borderTop: '2px solid var(--color-divider)' }}>
          <button data-review-save className="btn btn-primary" onClick={onSave}>{reparseAppId ? 'Apply to application' : 'Save application'}</button>
          <button className="btn btn-secondary" onClick={onBack}>Back</button>
        </div>
      </div>
    </>
  )
}

