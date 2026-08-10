/* F12 shared profile constants/helpers (module kept component-free for Fast
   Refresh). */

export const BRANCH_OPTIONS = {
  'Computer Science': ['CSE', 'CS', 'Computer Science and Engineering', 'B.Tech CSE'],
  'Information Technology': ['IT', 'I.T.', 'B.Tech IT'],
  'Electronics & Communication': ['ECE', 'E&C', 'Electronics and Communication'],
  'Electrical & Electronics': ['EEE', 'EE', 'Electrical'],
  'Mechanical': ['ME', 'Mech'],
  'Civil': ['CE'],
  'Chemical': ['CHE'],
  'Other': [],
}

// The fields that make eligibility verdicts possible. Aliases and roll number
// help but their absence doesn't force `borderline` verdicts.
export const CORE_FIELDS = ['cgpa', 'tenthPercent', 'twelfthPercent', 'branch', 'gradYear']

export function profileCompleteness(p) {
  if (!p) return 0
  return CORE_FIELDS.filter((k) => p[k] != null && p[k] !== '').length
}
