#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   F2 — Demo seed data.

   Populates the dedicated demo account with a placement season that looks
   genuinely in progress, so every UI state in the app is reachable from the
   demo link: each status, each eligibility verdict, overdue and imminent
   deadlines, and a parse history that includes failures.

   Idempotent by construction: it deletes the demo user's rows first, then
   inserts. Re-run it as often as you like.

   Usage:
     SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed-demo.js

   The service role key is required because these rows are written on behalf
   of the demo user, which RLS blocks for the anon key. It is read from the
   environment or from .env.local, and must never be committed or shipped to
   the browser.
   ───────────────────────────────────────────────────────────────────────── */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

// The demo auth user. Every seeded row is owned by it.
const DEMO_USER_ID = '491fa7c9-d059-4b40-aecc-65bc0c90c461'

// The academic profile the eligibility verdicts below are computed against.
// Seeded too, otherwise `eligibility_reasons` would cite numbers with no
// visible source and the F12 settings screen would look empty in the demo.
const DEMO_PROFILE = {
  id: DEMO_USER_ID,
  roll_number: '21IT1042',
  cgpa: 7.414,
  tenth_percent: 88.6,
  twelfth_percent: 82.4,
  branch: 'Information Technology',
  branch_aliases: ['IT', 'I.T.', 'Information Technology', 'B.Tech IT'],
  grad_year: 2027,
  active_backlogs: 0,
}

// ── env ────────────────────────────────────────────────────────────────────

function loadEnvLocal() {
  let text = ''
  try { text = readFileSync(join(ROOT, '.env.local'), 'utf8') } catch { return {} }
  const out = {}
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

const fileEnv = loadEnvLocal()
const SUPABASE_URL = process.env.SUPABASE_URL || fileEnv.SUPABASE_URL || fileEnv.VITE_SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY

// --dry-run builds every row and prints the same tally without touching the
// database. Useful for checking the dataset shape against the F2 spec.
const DRY_RUN = process.argv.includes('--dry-run')

if (!DRY_RUN && (!SUPABASE_URL || !SERVICE_KEY)) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  console.error('Set SUPABASE_SERVICE_ROLE_KEY in the environment or in apptrack/.env.local.')
  console.error('(Or pass --dry-run to validate the dataset without writing.)')
  process.exit(1)
}

const db = DRY_RUN ? null : createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })

// ── date helpers (IST, per F10) ────────────────────────────────────────────

const IST = '+05:30'
const DAY = 86400000
const NOW = new Date()

/** `n` days from now as a bare date, e.g. 2026-08-14 */
function dateIn(n) { return new Date(NOW.getTime() + n * DAY).toISOString().slice(0, 10) }
/** `n` days from now at a given IST wall-clock time, as a timestamptz */
function tsIn(n, time = '23:59') { return `${dateIn(n)}T${time}:00${IST}` }
/** `n` days ago as a timestamptz, for created_at / status_changed_at */
function tsAgo(n, time = '10:30') { return `${dateIn(-n)}T${time}:00${IST}` }

// ── stage construction ─────────────────────────────────────────────────────
// DB status vocabulary, matching what the app already writes:
//   upcoming | in-progress | cleared | rejected-here
// `status_changed_at` is stamped on every non-upcoming stage — F14's funnel and
// response-time metrics read it, and backfilling it later is not possible.

const DEFAULT_STAGES = ['Applied', 'OA/Screening', 'R1', 'R2', 'HR', 'Decision']

/**
 * @param labels     stage names, in order
 * @param progressed how many leading stages are `cleared`
 * @param current    index that is `in-progress` (null for none)
 * @param rejectedAt index that is `rejected-here` (null for none)
 * @param appliedOn  days ago the first stage happened; later stages are spaced out
 */
function buildStages(labels, { progressed, current = null, rejectedAt = null, appliedOn, spacing = 6 }) {
  return labels.map((label, i) => {
    const on = appliedOn - i * spacing
    let status = 'upcoming'
    if (rejectedAt !== null && i === rejectedAt) status = 'rejected-here'
    else if (i < progressed) status = 'cleared'
    else if (current !== null && i === current) status = 'in-progress'

    // `status_changed_at` is NOT NULL. A stage that is still `upcoming` has not
    // transitioned, but it did enter `upcoming` when the application was
    // created — so that is the timestamp, not a fabricated later one. F14
    // measures from the *first* change after Applied, which is unaffected.
    const touched = status !== 'upcoming'
    return {
      label,
      stage_date: touched ? dateIn(-on) : null,
      status,
      sort_order: i,
      status_changed_at: touched ? tsAgo(on) : tsAgo(appliedOn),
    }
  })
}

// ── eligibility helpers ────────────────────────────────────────────────────

const P = DEMO_PROFILE
const pass = (criterion, required, actual) => ({ criterion, required, actual, verdict: 'pass' })
const fail = (criterion, required, actual) => ({ criterion, required, actual, verdict: 'fail' })
const unknown = (criterion, required, actual) => ({ criterion, required, actual, verdict: 'unknown' })

/** The common "CGPA + both boards stated, all passing" breakdown. */
const allPass = (cg, t10, t12) => [
  pass('CGPA', cg, P.cgpa),
  pass('10th %', t10, P.tenth_percent),
  pass('12th %', t12, P.twelfth_percent),
  pass('Branch', 'All branches', P.branch),
  pass('Active backlogs', 0, P.active_backlogs),
]

// ── the dataset ────────────────────────────────────────────────────────────
// 19 applications: 5 applied only, 4 at OA, 4 in interview rounds, 2 offers,
// 4 rejections at varying stages. created_at spans just over four months.

const APPS = [
  // ── 5 applied only ──────────────────────────────────────────────────────
  {
    company: 'Bain Capability Network', role: 'Analyst Intern', source: 'On-campus',
    createdAgo: 3, deadlineIn: 4, deadlineTime: '13:30', action: 'Portal closes',
    ctc: null, ctc_raw: null, stipend: 55000, stipend_raw: '₹55,000/month',
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Not started', notes: 'Case prep: Bain BCN focuses on data interpretation over guesstimates.',
    portal: 'https://bcn.bain.com/campus/apply', jd: 'https://bcn.bain.com/campus/analyst-intern-jd.pdf',
    stages: { labels: DEFAULT_STAGES, progressed: 1, appliedOn: 3 },
    status: 'Applied',
    raw: {
      status: 'success',
      text: `*Bain Capability Network — Analyst Intern*\n\nEligibility: CGPA 6.0 and above, 60% in 10th and 12th. All branches eligible.\nStipend: ₹55,000/month\nLast date to apply: ${dateIn(4)}, 1:30 PM\nApply: https://bcn.bain.com/campus/apply\nJD: https://bcn.bain.com/campus/analyst-intern-jd.pdf`,
    },
  },
  {
    company: 'Sprinklr', role: 'Product Engineer Intern', source: 'On-campus',
    createdAgo: 6, deadlineIn: 21, deadlineTime: '18:00', action: 'Application window closes',
    ctc: null, ctc_raw: null, stipend: 80000, stipend_raw: '80k per month',
    cgpa_cutoff: 7.0, tenth_cutoff: null, twelfth_cutoff: null, branches: ['CSE', 'IT', 'ECE'],
    eligibility: 'borderline',
    reasons: [
      pass('CGPA', 7.0, P.cgpa),
      unknown('10th %', 'not stated', P.tenth_percent),
      unknown('12th %', 'not stated', P.twelfth_percent),
      pass('Branch', 'CSE, IT, ECE', P.branch),
    ],
    oa: 'Not started', notes: '',
    portal: 'https://careers.sprinklr.com/campus', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 1, appliedOn: 6 },
    status: 'Applied',
    raw: {
      status: 'partial',
      text: `Sprinklr is hiring Product Engineer Interns from our campus.\n\nBranches: CSE / IT / ECE\nCGPA: 7 and above\nStipend: 80k per month\nDeadline: ${dateIn(21)} 6 PM\nApply here: https://careers.sprinklr.com/campus`,
    },
  },
  {
    company: 'ZS Associates', role: 'Business Technology Analyst', source: 'On-campus',
    createdAgo: 11, deadlineIn: 13, deadlineTime: '17:00', action: 'Resume shortlist closes',
    ctc: 1450000, ctc_raw: '14.5 LPA CTC', stipend: null, stipend_raw: null,
    cgpa_cutoff: 7.0, tenth_cutoff: 70, twelfth_cutoff: 70, branches: null,
    eligibility: 'eligible', reasons: allPass(7.0, 70, 70),
    oa: 'Not started', notes: 'Two rounds of case + one technical. Alum said SQL comes up.',
    portal: 'https://www.zs.com/careers/campus', jd: 'https://www.zs.com/careers/bta-jd.pdf',
    stages: { labels: DEFAULT_STAGES, progressed: 1, appliedOn: 11 },
    status: 'Applied',
    raw: {
      status: 'success',
      text: `ZS Associates — Business Technology Analyst\nCTC: 14.5 LPA CTC\nEligibility: 7 CGPA, 70% in 10th & 12th, no active backlogs. Open to all branches.\nApply by ${dateIn(13)} 5:00 PM\nhttps://www.zs.com/careers/campus`,
    },
  },
  {
    company: 'Tiger Analytics', role: 'Data Analyst Intern', source: 'LinkedIn',
    createdAgo: 19, deadlineIn: -2, deadlineTime: '23:59', action: 'Applied — awaiting shortlist',
    ctc: null, ctc_raw: null, stipend: 40000, stipend_raw: '₹40,000/month',
    cgpa_cutoff: null, tenth_cutoff: null, twelfth_cutoff: null, branches: null,
    eligibility: 'unknown',
    reasons: [unknown('CGPA', 'not stated', P.cgpa), unknown('Branch', 'not stated', P.branch)],
    oa: 'Not started', notes: 'Found via LinkedIn post, no formal criteria given.',
    portal: 'https://www.tigeranalytics.com/careers/', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 1, appliedOn: 19 },
    status: 'Applied',
    raw: {
      status: 'partial',
      text: `Saw this on LinkedIn —\n\n"Tiger Analytics is looking for Data Analyst Interns for a 6-month stint. Stipend ₹40,000/month. Drop your resume at the link in comments."`,
    },
  },
  {
    company: 'Nagarro', role: 'Associate Engineer', source: 'Referral',
    createdAgo: 27, deadlineIn: -8, deadlineTime: '23:59', action: 'Referral submitted',
    ctc: 800000, ctc_raw: '8 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.5, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.5, 60, 60),
    oa: 'Not started', notes: 'Referred by Ananya (2024 batch).',
    portal: 'https://www.nagarro.com/en/careers', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 1, appliedOn: 27 },
    status: 'Applied',
    raw: {
      status: 'success',
      text: `Nagarro — Associate Engineer\n8 LPA. 6.5 CGPA cutoff, 60% 10th/12th, all branches.\nReferral link shared separately.`,
    },
  },

  // ── 4 at OA / screening ─────────────────────────────────────────────────
  {
    company: 'Zoho', role: 'Member Technical Staff', source: 'On-campus',
    createdAgo: 24, deadlineIn: 2, deadlineTime: '10:00', action: 'Online assessment',
    ctc: 1200000, ctc_raw: '12 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Scheduled', notes: 'OA is 3 hours, heavy on DS/algo. No negative marking.',
    portal: 'https://careers.zohocorp.com/campus', jd: 'https://careers.zohocorp.com/mts-jd.pdf',
    stages: { labels: DEFAULT_STAGES, progressed: 1, current: 1, appliedOn: 24, spacing: 9 },
    scheduleStage: { index: 1, at: tsIn(2, '10:00') },
    status: 'OA/Screening',
    raw: {
      status: 'success',
      text: `*Zoho Corporation — Member Technical Staff*\n\nCTC: 12 LPA\nEligibility: 6 CGPA, 60% in 10th and 12th, all branches, no active backlogs.\nOnline assessment on ${dateIn(2)} at 10:00 AM.\nRegister: https://careers.zohocorp.com/campus`,
    },
  },
  {
    company: 'Mu Sigma', role: 'Decision Scientist', source: 'On-campus',
    createdAgo: 31, deadlineIn: 19, deadlineTime: '11:00', action: 'Aptitude test',
    ctc: 950000, ctc_raw: '9.5 LPA (6.5 fixed + 3 variable)', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.5, tenth_cutoff: 65, twelfth_cutoff: 65, branches: null,
    eligibility: 'eligible', reasons: allPass(6.5, 65, 65),
    oa: 'Scheduled', notes: '',
    portal: 'https://www.mu-sigma.com/careers', jd: null,
    stages: { labels: ['Applied', 'Aptitude Test', 'Case Round', 'HR', 'Decision'], progressed: 1, current: 1, appliedOn: 31, spacing: 12 },
    scheduleStage: { index: 1, at: tsIn(19, '11:00') },
    status: 'OA/Screening',
    raw: {
      status: 'success',
      text: `Mu Sigma — Decision Scientist\n9.5 LPA (6.5 fixed + 3 variable)\n6.5 CGPA, 65% 10th and 12th. All branches.\nAptitude test ${dateIn(19)}, 11 AM.`,
    },
  },
  {
    company: 'Persistent Systems', role: 'Software Engineer', source: 'On-campus',
    createdAgo: 38, deadlineIn: -1, deadlineTime: '23:59', action: 'OA result awaited',
    ctc: 650000, ctc_raw: '6.5 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: ['CSE', 'IT', 'ECE', 'EEE'],
    eligibility: 'eligible',
    reasons: [
      pass('CGPA', 6.0, P.cgpa), pass('10th %', 60, P.tenth_percent),
      pass('12th %', 60, P.twelfth_percent), pass('Branch', 'CSE, IT, ECE, EEE', P.branch),
      pass('Active backlogs', 0, P.active_backlogs),
    ],
    oa: 'Done', notes: 'Cleared 2 of 3 coding questions. Cutoff unknown.',
    portal: 'https://www.persistent.com/careers/', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 1, current: 1, appliedOn: 38, spacing: 10 },
    status: 'OA/Screening',
    raw: {
      status: 'success',
      text: `Persistent Systems — Software Engineer\nCTC 6.5 LPA\nBranches: CSE, IT, ECE, EEE\n6 CGPA / 60% 10th / 60% 12th`,
    },
  },
  {
    company: 'Capgemini', role: 'Analyst', source: 'On-campus',
    createdAgo: 45, deadlineIn: -6, deadlineTime: '23:59', action: 'Game-based assessment done',
    ctc: 550000, ctc_raw: '5.5 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Done', notes: '',
    portal: 'https://www.capgemini.com/in-en/careers/', jd: null,
    stages: { labels: ['Applied', 'Game-Based Assessment', 'Technical Interview', 'HR', 'Decision'], progressed: 1, current: 1, appliedOn: 45, spacing: 11 },
    status: 'OA/Screening',
    raw: {
      status: 'success',
      text: `Capgemini — Analyst\n5.5 LPA. 6 CGPA, 60% throughout. All branches.\nGame-based assessment followed by technical + HR.`,
    },
  },

  // ── 4 in interview rounds ───────────────────────────────────────────────
  {
    company: 'Publicis Sapient', role: 'Associate Technology L1', source: 'On-campus',
    createdAgo: 52, deadlineIn: 16, deadlineTime: '15:00', action: 'Technical round 2',
    ctc: 1100000, ctc_raw: '11 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 7.0, tenth_cutoff: 70, twelfth_cutoff: 70, branches: null,
    eligibility: 'eligible', reasons: allPass(7.0, 70, 70),
    oa: 'Done', notes: 'R1 went well — system design basics, REST, one SQL join question.',
    portal: 'https://careers.publicissapient.com/', jd: 'https://careers.publicissapient.com/at-l1-jd.pdf',
    stages: { labels: DEFAULT_STAGES, progressed: 3, current: 3, appliedOn: 52, spacing: 11 },
    scheduleStage: { index: 3, at: tsIn(16, '15:00') },
    status: 'Interview',
    raw: {
      status: 'success',
      text: `Publicis Sapient — Associate Technology L1\nCTC: 11 LPA\n7 CGPA, 70% in 10th and 12th, all branches.\nProcess: OA → 2 technical rounds → HR`,
    },
  },
  {
    company: 'Optum', role: 'Software Engineer', source: 'On-campus',
    createdAgo: 58, deadlineIn: 17, deadlineTime: '14:00', action: 'HR round',
    ctc: 1600000, ctc_raw: '16 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 7.0, tenth_cutoff: 70, twelfth_cutoff: 70, branches: ['CSE', 'IT'],
    eligibility: 'eligible',
    reasons: [
      pass('CGPA', 7.0, P.cgpa), pass('10th %', 70, P.tenth_percent),
      pass('12th %', 70, P.twelfth_percent), pass('Branch', 'CSE, IT', P.branch),
      pass('Active backlogs', 0, P.active_backlogs),
    ],
    oa: 'Done', notes: 'Cleared both technical rounds. HR is largely a formality per seniors.',
    portal: 'https://careers.unitedhealthgroup.com/', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 4, current: 4, appliedOn: 58, spacing: 12 },
    scheduleStage: { index: 4, at: tsIn(17, '14:00') },
    status: 'Interview',
    raw: {
      status: 'success',
      text: `*Optum (UnitedHealth Group)* — Software Engineer\n16 LPA\nOnly CSE and IT. 7 CGPA, 70% 10th & 12th.\nOA → Tech 1 → Tech 2 → HR`,
    },
  },
  {
    company: 'Deloitte India', role: 'Analyst, Risk Advisory', source: 'On-campus',
    createdAgo: 66, deadlineIn: -3, deadlineTime: '23:59', action: 'Awaiting R2 schedule',
    ctc: 900000, ctc_raw: '9 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.5, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.5, 60, 60),
    oa: 'Done', notes: '',
    portal: 'https://www2.deloitte.com/in/en/careers.html', jd: null,
    stages: { labels: ['Applied', 'Aptitude', 'Technical Round 1', 'Technical Round 2', 'Partner Round', 'Decision'], progressed: 3, current: 3, appliedOn: 66, spacing: 12 },
    status: 'Interview',
    raw: {
      status: 'success',
      text: `Deloitte India — Analyst, Risk Advisory\n9 LPA. 6.5 CGPA, 60% 10th/12th. All branches welcome.`,
    },
  },
  {
    company: 'LTIMindtree', role: 'Graduate Engineer Trainee', source: 'On-campus',
    createdAgo: 74, deadlineIn: -12, deadlineTime: '23:59', action: 'Technical round done',
    ctc: 450000, ctc_raw: '4.5 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Done', notes: 'Backup option. Low CTC but early offer helps.',
    portal: 'https://www.ltimindtree.com/careers/', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 3, current: 3, appliedOn: 74, spacing: 13 },
    status: 'Interview',
    raw: {
      status: 'success',
      text: `LTIMindtree GET\n4.5 LPA, 6 CGPA, 60% 10th and 12th, all branches, no standing arrears.`,
    },
  },

  // ── 2 offers ────────────────────────────────────────────────────────────
  {
    company: 'Infosys', role: 'Systems Engineer (Power Programmer)', source: 'On-campus',
    createdAgo: 89, deadlineIn: -30, deadlineTime: '23:59', action: 'Offer accepted',
    ctc: 950000, ctc_raw: '9.5 LPA (Power Programmer track)', stipend: null, stipend_raw: null,
    cgpa_cutoff: 7.0, tenth_cutoff: 65, twelfth_cutoff: 65, branches: null,
    eligibility: 'eligible', reasons: allPass(7.0, 65, 65),
    oa: 'Done', notes: 'Offer letter received. Joining date TBD.',
    portal: 'https://www.infosys.com/careers/', jd: 'https://www.infosys.com/careers/pp-jd.pdf',
    stages: { labels: DEFAULT_STAGES, progressed: 6, appliedOn: 89, spacing: 11 },
    status: 'Offer',
    raw: {
      status: 'success',
      text: `Infosys — Systems Engineer, Power Programmer track\n9.5 LPA (Power Programmer track)\n7 CGPA, 65% in 10th and 12th. All branches.`,
    },
  },
  {
    company: 'HCLTech', role: 'Graduate Engineer Trainee', source: 'On-campus',
    createdAgo: 103, deadlineIn: -46, deadlineTime: '23:59', action: 'Offer received',
    ctc: 425000, ctc_raw: '4.25 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Done', notes: 'Holding as a safety net.',
    portal: 'https://www.hcltech.com/careers', jd: null,
    stages: { labels: ['Applied', 'OA/Screening', 'Technical', 'HR', 'Decision'], progressed: 5, appliedOn: 103, spacing: 12 },
    status: 'Offer',
    raw: {
      status: 'success',
      text: `HCLTech GET — 4.25 LPA\n6 CGPA, 60% 10th/12th, all branches.`,
    },
  },

  // ── 4 rejections, at varying stages ─────────────────────────────────────
  {
    company: 'Accenture', role: 'Associate Software Engineer', source: 'On-campus',
    createdAgo: 62, deadlineIn: -20, deadlineTime: '23:59', action: 'Not shortlisted',
    ctc: 675000, ctc_raw: '6.75 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 8.0, tenth_cutoff: 70, twelfth_cutoff: 70, branches: null,
    eligibility: 'not_eligible',
    reasons: [
      fail('CGPA', 8.0, P.cgpa),
      pass('10th %', 70, P.tenth_percent),
      pass('12th %', 70, P.twelfth_percent),
      pass('Branch', 'All branches', P.branch),
    ],
    oa: 'Not started', notes: 'Applied anyway — screened out on CGPA as expected.',
    portal: 'https://www.accenture.com/in-en/careers', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 1, rejectedAt: 1, appliedOn: 62, spacing: 10 },
    status: 'Rejected',
    raw: {
      status: 'success',
      text: `Accenture — Associate Software Engineer\n6.75 LPA\nStrictly 8.0 CGPA and above. 70% in 10th and 12th. All branches.`,
    },
  },
  {
    company: 'Cognizant', role: 'Programmer Analyst Trainee', source: 'On-campus',
    createdAgo: 78, deadlineIn: -35, deadlineTime: '23:59', action: 'Rejected after OA',
    ctc: 400000, ctc_raw: '4 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Done', notes: 'Missed the sectional cutoff in verbal ability.',
    portal: 'https://careers.cognizant.com/global/en', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 1, rejectedAt: 1, appliedOn: 78, spacing: 11 },
    status: 'Rejected',
    raw: {
      status: 'success',
      text: `Cognizant PAT — 4 LPA\n6 CGPA, 60% 10th and 12th, all branches eligible.`,
    },
  },
  {
    company: 'Wipro', role: 'Project Engineer', source: 'On-campus',
    createdAgo: 95, deadlineIn: -52, deadlineTime: '23:59', action: 'Rejected in R1',
    ctc: 370000, ctc_raw: '3.7 LPA', stipend: null, stipend_raw: null,
    cgpa_cutoff: 6.0, tenth_cutoff: 60, twelfth_cutoff: 60, branches: null,
    eligibility: 'eligible', reasons: allPass(6.0, 60, 60),
    oa: 'Done', notes: 'Struggled on the DBMS normalization question.',
    portal: 'https://careers.wipro.com/', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 2, rejectedAt: 2, appliedOn: 95, spacing: 12 },
    status: 'Rejected',
    raw: {
      status: 'success',
      text: `Wipro Project Engineer — 3.7 LPA. 6 CGPA / 60% / 60%. All branches.`,
    },
  },
  {
    company: 'TCS Digital', role: 'Systems Engineer', source: 'On-campus',
    createdAgo: 124, deadlineIn: -70, deadlineTime: '23:59', action: 'Rejected in HR round',
    ctc: 700000, ctc_raw: '7 LPA (Digital cadre)', stipend: null, stipend_raw: null,
    cgpa_cutoff: null, tenth_cutoff: 60, twelfth_cutoff: 60, branches: ['CSE', 'ECE'],
    eligibility: 'not_eligible',
    reasons: [
      unknown('CGPA', 'not stated', P.cgpa),
      pass('10th %', 60, P.tenth_percent),
      pass('12th %', 60, P.twelfth_percent),
      fail('Branch', 'CSE, ECE', P.branch),
    ],
    oa: 'Done', notes: 'Branch criteria were relaxed mid-drive, then reinstated at HR stage.',
    portal: 'https://www.tcs.com/careers', jd: null,
    stages: { labels: DEFAULT_STAGES, progressed: 4, rejectedAt: 4, appliedOn: 124, spacing: 13 },
    status: 'Rejected',
    raw: {
      status: 'failed',
      text: `fwd fwd fwd 🙏\n\nTCS DIGITAL DRIVE!!! interested students plz fill the google form ASAP last date is tomorrow\n\n(form link)\n\n- placement cell`,
    },
  },
]

// ── model identifiers, so the parse history is not uniform ─────────────────
const MODELS = ['claude-sonnet-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001']

// ── run ────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`Seeding demo data for ${DEMO_USER_ID}${DRY_RUN ? '  (DRY RUN — nothing is written)' : ''}\n`)

  if (DRY_RUN) return dryRunReport()

  // ── 1. delete existing demo rows ────────────────────────────────────────
  // Stages carry no user_id, so they are cleared via their parent ids. Doing
  // this explicitly rather than relying on ON DELETE CASCADE, which the
  // application_stages FK may not have.
  const { data: existing, error: exErr } = await db
    .from('applications').select('id').eq('user_id', DEMO_USER_ID).eq('is_demo', true)
  if (exErr) throw exErr

  const existingIds = (existing || []).map((r) => r.id)
  if (existingIds.length) {
    const { error } = await db.from('application_stages').delete().in('application_id', existingIds)
    if (error) throw error
  }
  const { error: delAppErr } = await db
    .from('applications').delete().eq('user_id', DEMO_USER_ID).eq('is_demo', true)
  if (delAppErr) throw delAppErr

  // raw_sources has no is_demo column — the demo user owning them is equivalent.
  const { error: delRawErr } = await db.from('raw_sources').delete().eq('user_id', DEMO_USER_ID)
  if (delRawErr) throw delRawErr

  console.log(`  deleted ${existingIds.length} existing demo applications (+ stages, + raw_sources)`)

  // ── 2. profile ──────────────────────────────────────────────────────────
  const { error: profErr } = await db
    .from('profiles').upsert({ ...DEMO_PROFILE, updated_at: new Date().toISOString() })
  if (profErr) throw profErr
  console.log('  upserted demo profile')

  // ── 3. raw_sources (before applications — they hold the FK target) ──────
  const rawRows = APPS.map((a, i) => ({
    id: crypto.randomUUID(),
    user_id: DEMO_USER_ID,
    raw_text: a.raw.text,
    parsed_json: a.raw.status === 'failed' ? null : {
      company: a.company, role: a.role,
      eligible_branches: a.branches, cgpa_cutoff: a.cgpa_cutoff,
      tenth_cutoff: a.tenth_cutoff, twelfth_cutoff: a.twelfth_cutoff,
      stipend: a.stipend_raw, ctc: a.ctc_raw,
      deadline_at: tsIn(a.deadlineIn, a.deadlineTime),
      apply_portal_url: a.portal, jd_url: a.jd, notes: null,
    },
    model: MODELS[i % MODELS.length],
    parse_status: a.raw.status,
    created_at: tsAgo(a.createdAgo, '09:15'),
  }))

  const { error: rawErr } = await db.from('raw_sources').insert(rawRows)
  if (rawErr) throw rawErr
  console.log(`  inserted ${rawRows.length} raw_sources`)

  // ── 4. applications ─────────────────────────────────────────────────────
  const appRows = APPS.map((a, i) => ({
    id: crypto.randomUUID(),
    user_id: DEMO_USER_ID,
    is_demo: true,
    company: a.company,
    role: a.role,
    source: a.source,
    overall_status: a.status,
    ctc: a.ctc,
    ctc_raw_text: a.ctc_raw,
    in_hand: a.ctc == null ? null : Math.round(a.ctc * 0.78),
    stipend: a.stipend,
    stipend_raw_text: a.stipend_raw,
    deadline: dateIn(a.deadlineIn),
    deadline_at: tsIn(a.deadlineIn, a.deadlineTime),
    action: a.action,
    oa_status: a.oa,
    notes: a.notes,
    cgpa_cutoff: a.cgpa_cutoff,
    tenth_cutoff: a.tenth_cutoff,
    twelfth_cutoff: a.twelfth_cutoff,
    eligible_branches: a.branches,
    apply_portal_url: a.portal,
    jd_url: a.jd,
    eligibility_status: a.eligibility,
    eligibility_reasons: a.reasons,
    raw_source_id: rawRows[i].id,
    calendar_event_id: null,
    created_at: tsAgo(a.createdAgo, '09:20'),
  }))

  const { error: appErr } = await db.from('applications').insert(appRows)
  if (appErr) throw appErr
  console.log(`  inserted ${appRows.length} applications`)

  // ── 5. stages ───────────────────────────────────────────────────────────
  const stageRows = []
  APPS.forEach((a, i) => {
    const built = buildStages(a.stages.labels, a.stages)
    built.forEach((s, idx) => {
      const scheduled = a.scheduleStage && a.scheduleStage.index === idx ? a.scheduleStage.at : null
      stageRows.push({
        id: crypto.randomUUID(),
        application_id: appRows[i].id,
        label: s.label,
        stage_date: s.stage_date,
        status: s.status,
        sort_order: s.sort_order,
        scheduled_at: scheduled,
        status_changed_at: s.status_changed_at,
      })
    })
  })

  const { error: stErr } = await db.from('application_stages').insert(stageRows)
  if (stErr) throw stErr
  console.log(`  inserted ${stageRows.length} application_stages\n`)

  await report()
}

// ── verification ───────────────────────────────────────────────────────────

/** Same tally as report(), computed from the in-memory dataset. */
function dryRunReport() {
  const tally = (fn) => APPS.reduce((m, a) => ((m[fn(a)] = (m[fn(a)] || 0) + 1), m), {})
  const soon = APPS.filter((a) => a.deadlineIn >= 0 && a.deadlineIn <= 14)
  const span = Math.max(...APPS.map((a) => a.createdAgo)) - Math.min(...APPS.map((a) => a.createdAgo))
  const stageCount = APPS.reduce((n, a) => n + a.stages.labels.length, 0)

  // Re-derive overall_status from the stages the way the app's syncStatus does,
  // so a mismatch between the declared status and the stage shape is caught here
  // rather than showing up as a wrong pill in the demo.
  const derived = APPS.map((a) => {
    const st = buildStages(a.stages.labels, a.stages)
    if (st.some((s) => s.status === 'rejected-here')) return 'Rejected'
    if (st[st.length - 1].status === 'cleared') return 'Offer'
    const touched = st.filter((s) => s.status !== 'upcoming')
    const li = touched.length ? st.indexOf(touched[touched.length - 1]) : 0
    return li >= 2 ? 'Interview' : li === 1 ? 'OA/Screening' : 'Applied'
  })
  const mismatches = APPS.map((a, i) => [a.company, a.status, derived[i]]).filter(([, d, x]) => d !== x)

  console.log('── dataset (dry run) ─────────────────────────────────────')
  console.log(`applications              ${APPS.length}`)
  console.log(`overall_status            ${JSON.stringify(tally((a) => a.status))}`)
  console.log(`eligibility_status        ${JSON.stringify(tally((a) => a.eligibility))}`)
  console.log(`created_at span           ${span} days (~${(span / 30.4).toFixed(1)} months)`)
  console.log(`deadlines within 14 days  ${soon.length}  [${soon.map((a) => a.company).join(', ')}]`)
  console.log(`overdue deadlines         ${APPS.filter((a) => a.deadlineIn < 0).length}`)
  console.log(`raw_sources               ${APPS.length}`)
  console.log(`  parse_status            ${JSON.stringify(tally((a) => a.raw.status))}`)
  console.log(`application_stages        ${stageCount}`)
  console.log(`ctc set / stipend set     ${APPS.filter((a) => a.ctc != null).length} / ${APPS.filter((a) => a.stipend != null).length}`)
  console.log(`status derivation         ${mismatches.length ? 'MISMATCH ' + JSON.stringify(mismatches) : 'consistent with stages'}`)
}

async function report() {
  const { data: apps, error } = await db
    .from('applications')
    .select('id, company, overall_status, eligibility_status, deadline_at, created_at, raw_source_id, ctc, stipend')
    .eq('user_id', DEMO_USER_ID).eq('is_demo', true)
  if (error) throw error

  const tally = (key) => apps.reduce((m, r) => ((m[r[key]] = (m[r[key]] || 0) + 1), m), {})
  const now = Date.now()
  const soon = apps.filter((r) => {
    const d = new Date(r.deadline_at).getTime() - now
    return d >= 0 && d <= 14 * DAY
  })
  const dates = apps.map((r) => new Date(r.created_at).getTime())
  const spanDays = Math.round((Math.max(...dates) - Math.min(...dates)) / DAY)

  const { count: rawCount } = await db
    .from('raw_sources').select('*', { count: 'exact', head: true }).eq('user_id', DEMO_USER_ID)
  const { data: rawStatuses } = await db
    .from('raw_sources').select('parse_status').eq('user_id', DEMO_USER_ID)
  const { count: stageCount } = await db
    .from('application_stages').select('*', { count: 'exact', head: true })
    .in('application_id', apps.map((r) => r.id))

  console.log('── verification ──────────────────────────────────────────')
  console.log(`applications              ${apps.length}`)
  console.log(`overall_status            ${JSON.stringify(tally('overall_status'))}`)
  console.log(`eligibility_status        ${JSON.stringify(tally('eligibility_status'))}`)
  console.log(`created_at span           ${spanDays} days (~${(spanDays / 30.4).toFixed(1)} months)`)
  console.log(`deadlines within 14 days  ${soon.length}  [${soon.map((r) => r.company).join(', ')}]`)
  console.log(`raw_sources               ${rawCount}`)
  console.log(`  parse_status            ${JSON.stringify(rawStatuses.reduce((m, r) => ((m[r.parse_status] = (m[r.parse_status] || 0) + 1), m), {}))}`)
  console.log(`applications linked       ${apps.filter((r) => r.raw_source_id).length}/${apps.length}`)
  console.log(`application_stages        ${stageCount}`)
  console.log(`ctc set / stipend set     ${apps.filter((r) => r.ctc != null).length} / ${apps.filter((r) => r.stipend != null).length}`)
}

main().catch((err) => {
  console.error('\nSeed failed:', err.message || err)
  if (err.details) console.error('details:', err.details)
  if (err.hint) console.error('hint:', err.hint)
  process.exit(1)
})
