/* ─────────────────────────────────────────────────────────────────────────
   F11 — eligibility engine. Pure function: application + profile → verdict.

   Criteria and how they count:
   - cgpa / 10th / 12th cutoffs: itemised whenever the JD states them
     (pass/fail against the profile; 'unknown' when the profile lacks the
     value). A numeric the JD does NOT state is itemised as unknown too —
     the PRD is explicit that an omitted cutoff is not a pass.
   - branch: itemised only when the JD restricts branches.
     eligible_branches = null means "all branches" — an explicit pass that is
     NOT itemised and does not gate the verdict (per the PRD's Bain acceptance
     example: three itemised criteria, verdict eligible).

   Verdict:  any fail → not_eligible
             else any unknown → borderline
             else all pass → eligible
             nothing stated at all → unknown
   ───────────────────────────────────────────────────────────────────────── */

const row = (criterion, required, actual, verdict) => ({ criterion, required, actual, verdict })

function numericCriterion(label, cutoff, actual) {
  if (cutoff == null) return row(label, 'not stated', actual ?? null, 'unknown')
  if (actual == null) return row(label, cutoff, 'not in profile', 'unknown')
  return row(label, cutoff, actual, Number(actual) >= Number(cutoff) ? 'pass' : 'fail')
}

function branchMatches(eligibleBranches, profile) {
  const names = [profile?.branch, ...(profile?.branchAliases || [])]
    .filter(Boolean)
    .map((b) => b.trim().toLowerCase())
  return eligibleBranches.some((b) => names.includes(String(b).trim().toLowerCase()))
}

export function computeEligibility(app, profile) {
  const statedNumeric = app.cgpaCutoff != null || app.tenthCutoff != null || app.twelfthCutoff != null
  const statedBranches = app.eligibleBranches != null && app.eligibleBranches.length > 0

  // No criteria extractable at all → unknown, with nothing to itemise.
  if (!statedNumeric && !statedBranches) return { status: 'unknown', reasons: [] }

  const reasons = [
    numericCriterion('CGPA', app.cgpaCutoff, profile?.cgpa),
    numericCriterion('10th %', app.tenthCutoff, profile?.tenthPercent),
    numericCriterion('12th %', app.twelfthCutoff, profile?.twelfthPercent),
  ]

  if (statedBranches) {
    if (!profile?.branch && !(profile?.branchAliases || []).length) {
      reasons.push(row('Branch', app.eligibleBranches.join(', '), 'not in profile', 'unknown'))
    } else {
      reasons.push(row(
        'Branch',
        app.eligibleBranches.join(', '),
        profile.branch || (profile.branchAliases || [])[0],
        branchMatches(app.eligibleBranches, profile) ? 'pass' : 'fail',
      ))
    }
  }

  const verdicts = reasons.map((r) => r.verdict)
  const status = verdicts.includes('fail') ? 'not_eligible'
    : verdicts.includes('unknown') ? 'borderline'
    : 'eligible'
  return { status, reasons }
}

/** Which verdicts are worth interrupting a save over — ONLY a hard fail.
    'borderline' and 'unknown' both mean "we could not tell", usually because
    the profile is missing a number or the JD never stated one; warning on
    those would fire on most saves and train the warning into wallpaper. */
export function shouldWarnAtIntake(status) {
  return status === 'not_eligible'
}

/** The one thing a not-eligible notice must always carry: WHICH criterion
    failed. A bare "not eligible" is unactionable. */
export function failingSummary(reasons) {
  const fails = (reasons || []).filter((r) => r.verdict === 'fail')
  if (!fails.length) return ''
  return fails.map((r) => `${r.criterion}: requires ${r.required}, yours ${r.actual}`).join('; ')
}
