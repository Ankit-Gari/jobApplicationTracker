# Build Report — Placement Tracker

**Session date:** 10–11 Aug 2026
**Scope:** Phases A–J of the Master Build Prompt v2
**Result:** all ten phases complete. One commit per phase, each independently revertable.

Verification vocabulary used throughout, per your request:

| Term | Meaning |
|---|---|
| **live** | run against the real Supabase project / real Gemini / real browser |
| **stubbed** | real browser + real app code, but Supabase HTTP intercepted so payloads could be asserted |
| **unit** | pure function tested in Node, no I/O |
| **unverified** | built to spec, never executed against the real dependency |

```
3b32b5e  Baseline: router/component split, seed script, money normalization
292b51d  Phase A (F1): demo mode
7f54653  Phase B (F12): profile setup
cecaae0  Phase C (F6/F7/F9/F10): parse-message Edge Function
56c9071  Phase D (F5/F8): paste-to-parse + review screen
e293737  Phase E (F11): eligibility engine + badges
34ddebc  Phase F (F13): custom pipeline stages
36454ee  Phase G (F15): upcoming deadlines panel
a1da4ec  Phase H (F16): Google Calendar sync
971c82e  Phase I (F14): funnel + response-time metrics
dcf6cc6  Phase J (F3): four-step walkthrough
```

---

## 1. Per-phase status

| Phase | Feature | Status | Notes |
|---|---|---|---|
| A | F1 demo mode | **Complete** | `/demo` cold-loads in ~2.3–2.4 s |
| B | F12 profile setup | **Complete** | |
| C | F6/F7/F9/F10 extraction | **Complete** | Model substituted — see §3.1 |
| D | F5/F8 parse + review | **Complete** | |
| E | F11 eligibility | **Complete** | |
| F | F13 pipeline stages | **Complete** | |
| G | F15 deadlines panel | **Complete** | Replaced the legacy "Next actions" section — §7.1 |
| H | F16 calendar sync | **Complete as built, functionally unverified** | Code paths and payloads tested; never run against real Google Calendar — §8.1 |
| I | F14 metrics | **Complete** | |
| J | F3 walkthrough | **Complete** | |

Phase H is the only one I would not call *finished*. Everything is written and its pure logic is unit-tested, but no event has ever been created in a real calendar. Treat it as untested integration code, not working code.

---

## 2. Gate results

### Phase A — `/demo` cold load (**live**, clean incognito context)

| Check | Result |
|---|---|
| Renders populated data | **PASS** — 13 dashboard rows |
| Under 3 seconds | **PASS** — 2306 ms (re-measured later: 2402 ms) |
| No sign-in prompt | **PASS** |
| Write attempt → toast | **PASS** — "Demo mode is read-only…" |
| Optimistic change reverts | **PASS** — stage select returned to its stored value |
| Roll-number write blocked | **PASS** |

### Phase C — extraction, called directly (**live**, not through the UI)

**(a) Real placement message** — **PASS**
```json
{"parse_status":"success",
 "company":"Bain Capability Network","role":"Analyst Intern",
 "eligible_branches":null,"cgpa_cutoff":6,"tenth_cutoff":60,"twelfth_cutoff":60,
 "stipend":55000,"stipend_raw_text":"₹55,000/month",
 "deadline_at":"2026-08-15T08:00:00.000Z",
 "apply_portal_url":"https://bcn.bain.com/campus/apply",
 "jd_url":"https://bcn.bain.com/campus/analyst-intern-jd.pdf"}
```
`eligible_branches` is `null` (not `[]`) for "All branches eligible", and the 13:30 IST deadline stored correctly as `08:00Z`.

**(b) "12 LPA"** — **PASS**. `ctc: 1200000`, `ctc_raw_text: "12 LPA"`. Not `12`, not `"12 LPA"`.

**(c) Garbage ("hello how are you")** — **PASS** after a fix (§3.2).
```json
{"parse_status":"failed","data":null,
 "error":"No recognizable placement information found",
 "flags":{"time_inferred":false,"past_deadline":false,"too_far_future":false,"invalid_date":false}}
```
No crash, no exception, graceful failure row written.

**Extra F10 check** (not required, ran anyway): "Apply by 5 Jan 2026" → `past_deadline: true`, `time_inferred: true`, record still saveable.

### Phase C — secret leakage (**live build**, the check you said you would not take on trust)

Commands and verbatim output, run against a freshly built `dist/`:

```
$ rm -rf dist && npm run build
dist/assets/index-BwutZQ7z.js   550.75 kB │ gzip: 157.61 kB
✓ built in 113ms

$ grep -ri 'GEMINI' dist/
  → exit 1
$ grep -ri 'gemini' dist/
  → exit 1
$ grep -ri 'generativelanguage' dist/
  → exit 1
$ grep -ri 'AQ.Ab8RN' dist/          # first chars of the actual key
  → exit 1
$ grep -ri 'x-goog-api-key' dist/
  → exit 1
$ grep -rn 'GEMINI' src/
  → exit 1
```

Every grep produced **no output and exit code 1** (grep's "no match"). **The Gemini key does not appear in the shipped bundle, and nothing in `src/` references it.** The key is read only inside the Edge Function via `Deno.env.get('GEMINI_API_KEY')`.

One related note: `.env.local` contains `SUPABASE_SERVICE_ROLE_KEY`. It is *not* `VITE_`-prefixed so Vite does not inline it, and `grep -ri 'service_role' dist/` is likewise empty — but it is a live RLS-bypassing credential sitting in a file the dev server reads. It was needed for the seed script and stays gitignored; worth deleting again when you are done with it.

### Phase D — parse and review (**live** demo session, real Gemini)

| Check | Result |
|---|---|
| Message omitting CGPA → field blank, never invented | **PASS** — value `""`, 3 amber "Not found — please fill" markers |
| "stipend of 40k/month" → 40000 stored | **PASS** — resolves to `= ₹40,000/month` |
| Unit toggle recalculates, not relabels | **PASS** — Thousands→Exact ₹ changed `₹40,000/month` to `₹40/month`; toggling back restored it |
| Raw-text caption | **PASS** — `originally written as: "40k/month"` |
| Parse button loading state | **PASS** — `Parsing… 0s`, counts up |
| Collapsible original text | **PASS** |
| Required company/role/deadline | **PASS** — save blocked with a message |
| Garbage → manual-entry mode | **PASS** |

### Phase E — eligibility (**live**, demo profile CGPA 7.414)

| Check | Result |
|---|---|
| Application with `cgpa_cutoff` 6.0 → `eligible` | **PASS** |
| Criterion itemised | **PASS** — `CGPA · 6 required · 7.414 yours · pass` |
| `not_eligible` names the failing criterion | **PASS** — "Not eligible — CGPA: requires 8, yours 7.414" |
| Badges on every row | **PASS** — 13 |

Plus **7 unit cases** on the engine (all branch/alias/missing-data permutations).

### Phase F — pipeline stages (**stubbed**, so persisted payloads could be asserted)

17 checks, all **PASS**:

| Check | Evidence |
|---|---|
| OA → 2 technical → 1 HR modelled | `Applied \| OA 1 \| Interview Round 1 \| Interview Round 2 \| Interview Round 3 \| Decision` |
| Single-interview company modelled | `Applied \| Interview Round 1 \| Decision` |
| Insert a round *between* two existing | `Applied \| OA 1 \| New round \| Technical Round 1 \| …` |
| Ordering survives insertion | `sort_order` sequential 0..n |
| Rename persists | `Interview Round 1` → `Technical Round 1` |
| **Timestamp updates on transition** | `2026-08-10T20:39:00.630Z` → `2026-08-10T20:39:03.479Z` |
| **Untouched stages keep their timestamps** | all others unchanged |
| Terminal states | `rejected-here` → application closes as `Rejected` |
| `scheduled_at` as 4 PM IST | stored `2026-08-13T10:30:00.000Z` |
| `time_confirmed` persists | `true` |
| No-date hint | 3 shown on unscheduled rounds |

The required "timestamp updates on every transition, not merely some" test is `tests/stages.test.mjs` — it walks **all 12 distinct status-pair transitions** and asserts each one stamps, plus asserts that a no-op re-selection does *not* restamp.

### Phase G — deadlines panel (**live** demo data)

Panel is first on the dashboard, above the summary strip. 4 rows from live data, both tiers present and labelled distinctly (`Registration closes` vs `OA/Screening at`), relative times rendering (`1 day 7 hours`), hide-not-eligible toggle works. Plus **4 unit tests** on collection/sorting/urgency thresholds.

### Phase H — calendar

- Event payloads: **4 unit tests**, including your worked example. A 4 PM 13-Aug interview with `time_confirmed: true` produces reminders at 1440 and 120 minutes; the same interview with `time_confirmed: false` produces **only** 1440. Correct per the Part 0 rules.
- UI: **live** — 48 h banner appears and dismisses, sync toggle present and disabled in demo, reminder rules stated in the UI.
- **Never executed against Google Calendar.** No event has been created, updated or deleted for real. See §8.1.

### Phase I — metrics (**live** on the 19 seeded applications)

```
APPLIED    19
SCREENING  14 · 74% (14 of 19)
INTERVIEW   8 · 57% (8 of 14)
OFFER       2 · 25% (2 of 8)
median first response: 11.5 days (14 applications)
```
Counts ride beside every percentage. Plus **4 unit tests**, including one asserting the median resists an outlier that would distort a mean.

### Phase J — walkthrough (**live**)

Auto-starts on first demo load; four steps in the specified order; closing persists `apptrack-tour-seen`; a reload does **not** re-trigger it; "Replay tour" restarts it; dismissible mid-way. 8/8 **PASS**.

### Final regression sweep (**live**)

Every route renders, all phase-specific elements present simultaneously in the detail panel, demo banner on every screen, **zero JS errors across the entire sweep**. `npm test`: **20 pass, 0 fail**. `npm run lint`: clean. `npm run build`: clean.

---

## 3. What went wrong

Ordered worst first.

### 3.1 The specified Gemini model does not exist for this API key *(blocking, fixed)*

`gemini-2.5-flash-lite` — named in Part 0 as a settled decision — returned **HTTP 404** on the first real call:

> `This model models/gemini-2.5-flash-lite is no longer available to new users. Please update your code to use a newer model for the latest features and improvements.`

The key itself was fine (it listed 50 models). I deployed a throwaway diagnostic function to enumerate what the key could actually reach, confirmed `2.5-flash-lite` 404s on `generateContent` while `gemini-flash-lite-latest` returns 200, and **switched to `gemini-3.1-flash-lite`** — a pinned id (not a floating `-latest` alias, so your behaviour cannot change under you without a code change) from the same free-tier lite family.

This contradicts Part 0, which is why I am flagging rather than quietly substituting. If you want a different model, it is one constant at the top of `supabase/functions/parse-message/index.ts`.

### 3.2 Garbage input reported `partial`, not `failed` *(gate failure, fixed)*

Gate (c) failed on first run. The model behaved *correctly* — given "hello how are you" it dutifully returned well-formed JSON with every field `null`. But my `statusOf()` only checked "are the three required fields present", so all-nulls classified as `partial`, and the UI would have presented an empty review form as a partial success rather than a failure.

Fixed: a valid-JSON response with **nothing** extracted is now `failed`, with `data: null` and an explicit error. Re-verified live.

This is the kind of bug that only surfaces because the gate demanded a specific input. Worth noting the gate earned its keep.

### 3.3 `status_changed_at` would have been silently falsified *(latent data-corruption bug, avoided)*

Stage persistence is delete-then-insert (`saveStages`). The column has `DEFAULT now()`. So if the model didn't carry `statusChangedAt` and write it back explicitly, **every stage edit would have restamped every stage on that application with the current time** — and F14's entire funnel history would have been quietly destroyed, one edit at a time, with nothing visibly wrong.

`stagesToRows` now writes the model's value verbatim, and the gate asserts untouched stages keep their original timestamps. I found this while reading the existing `saveStages`, not from a test failure — flagging it because the failure mode is invisible.

### 3.4 F9 retention was passing its gates without ever being exercised

Every Phase C/D gate ran as the demo user, whose RESTRICTIVE RLS blocks `raw_sources` INSERT. So `raw_source_id` came back `null` every time, the function handled it gracefully, gates passed — and **the retention path had never actually run**.

I caught this in the final sweep by querying `raw_sources` and seeing only seeded rows. To close it properly I created a temporary non-demo auth user, ran two real parses as them, and confirmed:

- success case → row written, `raw_source_id` returned, `parsed_json` holds the unmodified model output, `model` recorded as `gemini-3.1-flash-lite`
- garbage case → row written with `parse_status: 'failed'` and the raw text preserved

Then deleted the probe user and its rows. DB is back to 19 demo applications / 19 demo `raw_sources` / 147 stages, plus your 6 real applications.

**Generalised lesson worth keeping:** the demo account is a bad harness for anything write-shaped, because RLS makes failures look like successes. Anything I "verified" only in demo mode should be treated as unverified for real users.

### 3.5 Two gate failures that were my test's fault, not the app's

- **Phase B**, first run: profile fields read as empty. The profile loads asynchronously after session restore and my assertion raced it. Added a wait for the form to seed; all passed. The app was correct.
- **Phase G**, first run: panel showed 0 rows. Same race — I waited for the panel element but not for the applications fetch. Same fix.

Both are worth mentioning because a less careful reading would have "fixed" a non-existent bug in the app.

### 3.6 Small things I hit and fixed

- Phase D: after saving in demo mode, the success toast overwrote the "read-only" toast, so a blocked write looked like it had succeeded. Suppressed the success toast when `isDemo`.
- Fast-refresh lint warnings from mixing components and constants in one module (twice) — split into `lib/profile.js` and `state/AppDataContext.js`.
- `node --test tests/` doesn't glob directories on Node 25; added `npm test` → `node --test tests/*.mjs`.
- `src/lib/stages.js` needed an explicit `.js` extension to be importable by the Node test runner (Vite is more forgiving than Node).
- Deleted `src/App.css` — dead since the pre-session refactor, nothing imported it.

---

## 4. What went cleanly

No rework at all in these; you shouldn't need to re-examine them:

- **Phase A (F1)** — every gate passed first run.
- **Phase E (F11)** — 7 unit cases and 5 live checks all passed first run. The engine is a pure function with no I/O, which is why.
- **Phase F (F13)** — 17 stubbed assertions passed first run.
- **Phase I (F14)** — passed first run.
- **Phase J (F3)** — passed first run.
- **The pre-session architecture held up.** Adding six features required no structural changes: `db.js` stayed the only Supabase caller, views stayed independent, `lib/` grew four pure modules that are trivially unit-testable. The router/component split earned back its cost.

---

## 5. Guesses and judgement calls

Places I inferred intent. All defensible, all worth a second opinion.

1. **`eligible_branches = null` is not itemised in the breakdown.** The PRD says null "always passes"; its own acceptance example expects the Bain record to show **three** criteria. Showing "Branch: all branches — pass" would make four. I followed the acceptance example. Branch is itemised only when the JD actually restricts it.

2. **An omitted numeric cutoff is itemised as `unknown`, which forces `borderline`.** The PRD is explicit that a missing 10th-percentage cutoff "isn't a pass — it's unknown", so a JD stating only CGPA lands `borderline` rather than `eligible`. This is deliberately conservative and will produce more amber badges than a naive reading might expect.

3. **`parse_status` semantics.** The spec defines `failed` and `partial` loosely. I settled on: `failed` = unusable output *or* nothing extracted; `success` = all three required-to-save fields present; `partial` = something extracted but a required field missing.

4. **Demo write handling is optimistic-then-reverted.** UPDATE/DELETE under RLS don't error — they match zero rows and return success. So "catch the rejection" is not sufficient for detection. The client knows the demo UUID, toasts immediately, and refetches ~900 ms later to snap the UI back to the truth. The database remains the only enforcement; this is presentation only.

5. **The 2-hour stage reminder is gated on `time_confirmed`, and `time_confirmed` is disabled until a date is set.** Follows from the Part 0 rule, but the UI coupling was my call.

6. **Funnel bucket mapping.** `bucketOf()` uses regex on user-defined labels; unrecognised custom rounds fall into **Interview** (empirically the most common custom round). "Reached Offer" counts only applications whose overall status is `Offer` — a `Decision` stage that exists or was rejected at is not an offer.

7. **Response time is measured from the `Applied` stage's `status_changed_at`**, falling back to `created_at`, to the earliest subsequent transition.

8. **The walkthrough opens the detail aside before starting**, so all four targets exist on one screen. The alternative — a tour that navigates between routes — is materially more fragile. Consequence: starting the tour selects your first application.

9. **Round template picker defaults to OA 1 + Interview Round 1** ("most companies have one OA"), with `Applied` and `Decision` always present and not selectable.

10. **The `/parse` review screen writes `source: 'On-campus'`** for parsed applications, since the column is NOT NULL with a CHECK constraint and parsed messages don't state a source.

---

## 6. Known defects shipped

Worst first.

### 6.1 Calendar sync depends on a ~1-hour token and cannot refresh itself

Google OAuth refresh requires the client secret, which cannot ship in a browser bundle. So sync uses the short-lived `provider_token` Supabase surfaces right after the OAuth redirect, cached ~55 minutes. **In practice this means calendar sync works for about an hour after you connect, then stops until you click "Reconnect Google Calendar."**

This is a real limitation, not a bug I can fix client-side. The proper fix is an Edge Function holding the client secret that stores the refresh token server-side and mints access tokens on demand — roughly a half-day of work. I did not build it because Phase H did not ask for it and it needs credentials I don't have.

The failure is at least loud: banner in the shell, prompt in Settings, never silent.

### 6.2 Calendar sync is fire-and-forget

`calendarSyncApp` / `calendarSyncStage` are not awaited by their callers, and a `.catch` swallows unexpected errors after logging. A transient network failure means the event silently doesn't exist (though the reconnect banner covers the common auth case). A retry queue would be the fix.

### 6.3 The manual add/edit form and the parse flow have diverged

`/applications/new` still has the old free-text LPA inputs, while `/parse`'s review screen has the compound unit-toggle input. Typing `1,00,000` into the *old* form's LPA field still silently produces a nonsense value — the defect the toggle was built to kill, still live on the other screen. The old form also can't set `deadline_at`, cutoffs, or URLs; it only writes the legacy `deadline` date column.

Fix: reuse `MoneyInput` in `ApplicationForm` and add the extraction-era fields. I left it alone because touching it wasn't in any phase and the parse flow is the intended path.

### 6.4 Two deadline columns are both live

`deadline` (legacy date) and `deadline_at` (timestamptz) coexist. The parse flow writes both; the old form writes only `deadline`; the detail panel's "Next:" line still reads `deadline`; the deadlines panel reads only `deadline_at`. **An application created through the old form will not appear in the F15 panel.** Consolidating onto `deadline_at` is a small migration plus a few read-site changes.

### 6.5 `recomputeAllEligibility` batches unbounded writes

A profile save fires one `PATCH` per changed application, all at once. Fine at 25 applications, wasteful at 500. Should batch into a single upsert.

### 6.6 Stage reordering can't move a round into or out of the terminal slots

The ↑/↓ buttons deliberately can't displace `Applied` (first) or `Decision` (last), which is right, but it also means you can't reorder into position 1 from below. Minor.

### 6.7 Demo-mode revert refetches the whole application list

`demoWriteBlocked()` refetches everything ~900 ms after a blocked write. Correct, slightly heavy. Invisible at demo scale.

### 6.8 A retired diagnostic Edge Function still exists

`debug-gemini` is deployed as a dead stub returning HTTP 410. The MCP tooling can deploy but not delete functions. **Delete it from the Supabase dashboard when convenient** — it is inert but shouldn't linger.

### 6.9 Bundle is 550 kB (157 kB gzipped) in a single chunk

Vite warns about it. `driver.js` and `@supabase/supabase-js` dominate. Route-level code splitting would fix it; not urgent for a static site on a CDN.

---

## 7. Deviations

### 7.1 The dashboard's "Next actions" section was removed *(Phase G)*

F15 asked for the deadlines panel to be "first and most prominent". The existing "Next actions" section did the same job worse — single-tier, built on the legacy `deadline` date column, no eligibility badges, no apply links. Keeping both would have shown the same obligations twice with different data. I replaced it. **This is a visible change to a screen you already had**, so flagging explicitly rather than burying it.

### 7.2 Model substituted — see §3.1.

### 7.3 Two new nav items

"Paste & Parse" and "Settings" were added to the sidebar. The routes were reserved but unreachable without typing URLs.

### 7.4 `driver.js` added as a dependency

Explicitly sanctioned ("use `driver.js` or `react-joyride`"). Noting it because it is the one new runtime dependency.

### 7.5 A temporary auth user was created and deleted

To close §3.4. `f9probe@placements.local`, used for two parses, then it and its rows were deleted. Verified gone.

### 7.6 A diagnostic Edge Function was deployed

`debug-gemini`, twice, to identify the model problem. It only ever returned model *names* and HTTP statuses — never the key. Now a dead stub; see §6.8.

---

## 8. Untested paths

### 8.1 Google Calendar — the whole integration

Never executed. No event has been created, updated, or deleted. Specifically untested: the OAuth flow with calendar scopes, whether Supabase actually surfaces `provider_token`, create/update/delete against the real API, the 401→reconnect path, and event deletion on application delete.

**To test:** add the Calendar scope to your OAuth consent screen (Testing mode, your email as a test user), sign in with Google in the app, enable sync in Settings, save an application with a deadline, and check your calendar. The unit tests only prove the *payloads* are shaped correctly.

### 8.2 Real Google sign-in

Every live test ran as the demo account (password auth). The Google OAuth path is unchanged from before this session, but I never exercised it. Neither the first-login profile prompt nor "exit demo → Google" has been through a real OAuth redirect.

### 8.3 F9 "Re-parse" round trip through the UI

The Re-parse button appears on records with a `raw_source_id`, and the Edge Function's `raw_source_id` branch is implemented. But no seeded demo record can be re-parsed usefully (demo can't write), and I did not click it end-to-end as a real user. The server side of it is verified; the button is not.

### 8.4 Concurrent editing / multi-tab

Untouched. The debounced writes are last-write-wins.

### 8.5 Mobile layout

The existing responsive CSS handles the shell, but I added a lot of UI (deadlines panel, metrics, review screen, template picker) and viewed all of it at 1400–1500 px. Narrow-screen layout is unverified.

### 8.6 Production deploy

Everything ran against `localhost:5173`. The Render rewrite rule is assumed in place per Part 0; I did not verify it and did not code around it.

### 8.7 Rate limits and large inputs

The function truncates input at 20 000 characters, untested at that boundary. Gemini free-tier rate limiting has not been hit or handled specifically — it would surface as a `Model call failed (429)`.

---

## 9. Manual steps you still owe

Only what I found actual evidence for:

1. **Google Calendar OAuth consent screen** — add `https://www.googleapis.com/auth/calendar.events`, keep the app in **Testing** mode, add your email as a test user. Phase H cannot be verified until this exists. *(Anticipated by the prompt, but it is genuinely still blocking, so listing it.)*
2. **Delete the `debug-gemini` Edge Function** from the dashboard (§6.8). MCP could deploy it but not remove it.
3. **Consider removing `SUPABASE_SERVICE_ROLE_KEY` from `.env.local` again** now that seeding is done (§2, secret-leakage note). It is gitignored and not bundled, but it bypasses RLS.

Demo credentials, the Gemini secret, and the Render rewrite rule were all as described — no evidence any of them is missing or misconfigured. The Gemini *key* is fine; only the *model id* was wrong (§3.1).

---

## 10. Secret-leakage check

Reproduced verbatim from §2 for the section you asked for it in.

```
$ rm -rf dist && npm run build
✓ built in 113ms

$ grep -ri 'GEMINI' dist/
  → exit 1
$ grep -ri 'gemini' dist/
  → exit 1
$ grep -ri 'generativelanguage' dist/
  → exit 1
$ grep -ri 'AQ.Ab8RN' dist/
  → exit 1
$ grep -ri 'x-goog-api-key' dist/
  → exit 1
$ grep -rn 'GEMINI' src/
  → exit 1
```

All six produced **no output, exit code 1**. Plainly stated: **the Gemini API key does not appear in the shipped bundle.** It is read exclusively inside the Edge Function via `Deno.env.get('GEMINI_API_KEY')`, and no file under `src/` mentions it in any form.
