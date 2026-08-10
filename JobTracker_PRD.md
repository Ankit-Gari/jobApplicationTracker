# Job Application Tracker — Product Requirements Document

**Owner:** Ankit Gari
**Stack:** React (Vite) · Supabase (Postgres, Auth, RLS) · Google OAuth 2.0 · Google Calendar API · Render
**Purpose of this revision:** Turn a working CRUD tracker into a decision-support tool that ingests unstructured placement announcements, judges eligibility automatically, and surfaces pipeline health.

---

## 0. Current Deployment State (as of Aug 2026)

Two facts about the existing deployment that constrain the work below. Neither is blocking, but both change how features get built.

**0.1 — Deployed as a Render Static Site.** Service `jobApplicationTracker`, repo `Ankit-Gari/jobApplicationTracker`, branch `main`, auto-deploy enabled.

Consequence: there is no server process, so there is nowhere to run an LLM call. The API key cannot go in frontend code. **All LLM calls must run in a Supabase Edge Function** (see F6). This resolves Open Decision #2 in favour of Edge Functions.

Upside: static sites do not sleep on Render's free tier, so the F4 cold-start problem does not apply to the frontend. It will apply to any backend added later.

**0.2 — A sign-in gate currently blocks all public access.** Commit `db55d91` (25 Jul 2026) replaced the sample-data preview with a full sign-in gate. Signed-out visitors see only a centered Google sign-in screen.

Consequence: this is the exact wall F1 is meant to remove. **The live URL must not go on a resume until F1 ships.** F1 is not an enhancement to the current state, it is a reversal of it, done properly this time with row-level security rather than an unguarded sample-data preview.

**0.3 — Rename pending.** Service and repo are to be renamed from `jobApplicationTracker` to `placement-tracker`, with a custom domain (`placements.ankitgari.me`) pointed at the Render service. Do this before the URL is shared anywhere, since renaming breaks the old `.onrender.com` address immediately.

---

## 1. Problem Statement

During placement season, every opportunity arrives as an unstructured forwarded message — WhatsApp text, an email blast, or a PDF link. Each one contains eligibility criteria (CGPA, board percentages, branch), compensation, a deadline, and one or more application portals, in inconsistent formats.

The current workflow is: read the message, mentally check whether you qualify, manually retype 8–10 fields into a tracker, and separately set a calendar reminder. This is repeated several times a week, is error-prone under time pressure, and the failure mode is expensive — a missed deadline or an application submitted while ineligible.

**Target state:** paste the raw message → the system extracts structured fields, tells you whether you qualify and why, saves the record, and puts the deadline on your calendar. One action, zero retyping.

---

## 2. Scope

### In scope
- Demo mode with seeded data and guided walkthrough
- LLM-based extraction pipeline with schema validation and manual-review fallback
- User profile storage and automatic eligibility evaluation
- Custom, user-defined interview pipeline stages
- Upcoming-deadline view with eligibility flags
- Google Calendar sync and deadline notifications
- Cold-start mitigation

### Out of scope (this revision)
- Bulk CSV import
- Cross-user or admin analytics
- Mobile-specific redesign
- Source-attribution analytics (#16)

---

## 3. Data Model

Changes to your existing Supabase schema. All tables carry `user_id uuid references auth.users` with row-level security enforcing `auth.uid() = user_id`.

### 3.1 `profiles` (new)

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid PK | FK to auth.users |
| `cgpa` | numeric(4,3) | e.g. 7.414 |
| `tenth_percent` | numeric(5,2) | |
| `twelfth_percent` | numeric(5,2) | |
| `branch` | text | e.g. "Information Technology" |
| `branch_aliases` | text[] | e.g. {"IT","Information Technology","B.Tech IT"} — needed for matching messy JD text |
| `grad_year` | int | e.g. 2027 |
| `active_backlogs` | int | default 0 |
| `updated_at` | timestamptz | |

### 3.2 `applications` (extend existing)

Add:

| Column | Type | Notes |
|---|---|---|
| `cgpa_cutoff` | numeric(4,3) | nullable |
| `tenth_cutoff` | numeric(5,2) | nullable |
| `twelfth_cutoff` | numeric(5,2) | nullable |
| `eligible_branches` | text[] | nullable; null means "all branches" |
| `stipend` | text | free text — formats vary wildly |
| `ctc` | text | free text |
| `deadline_at` | timestamptz | |
| `apply_portal_url` | text | |
| `jd_url` | text | |
| `eligibility_status` | enum | `eligible` / `not_eligible` / `borderline` / `unknown` |
| `eligibility_reasons` | jsonb | array of `{criterion, required, actual, verdict}` |
| `raw_source_id` | uuid | FK to `raw_sources` |
| `calendar_event_id` | text | nullable; Google Calendar event ID |
| `is_demo` | boolean | default false |

### 3.3 `raw_sources` (new)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | |
| `raw_text` | text | exact pasted input |
| `parsed_json` | jsonb | raw model output before validation |
| `model` | text | model identifier used |
| `parse_status` | enum | `success` / `partial` / `failed` |
| `created_at` | timestamptz | |

**Why this table exists:** re-parseable when you improve the prompt, and it's your evidence that you designed for model unreliability rather than assuming success.

### 3.4 `pipeline_stages` (new)

User-defined stages per application, since interview structures differ per company.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `application_id` | uuid | FK |
| `stage_name` | text | e.g. "OA", "Technical Round 1", "HR" |
| `stage_order` | int | |
| `status` | enum | `pending` / `cleared` / `rejected` / `skipped` |
| `scheduled_at` | timestamptz | nullable |
| `status_changed_at` | timestamptz | **required for funnel + response-time metrics** |

---

## 4. Features

### F1 — Demo Mode
**Priority:** P0 (do first — highest return per hour)

**Requirement:** An unauthenticated visitor can click "Try demo" on the landing page and immediately see a fully populated dashboard.

**Note:** this reverses commit `db55d91`, which gated the whole app behind Google sign-in (see §0.2). Do not simply revert that commit — the earlier sample-data preview was unguarded. Rebuild it with database-level read-only enforcement as specified below.

**Implementation:**
1. Create one dedicated demo user in Supabase Auth with a fixed UUID.
2. Seed all demo records with `is_demo = true`.
3. Add an RLS policy: the demo user can `SELECT` only. All `INSERT`/`UPDATE`/`DELETE` are denied at the database level, not the UI level.
4. "Try demo" signs into the demo account via a session the frontend establishes without a Google flow.
5. Display a persistent banner: "Demo mode — read-only. Sign in with Google to create your own tracker."
6. When a demo user attempts a write, show a friendly toast rather than an error.

**Why read-only at the RLS layer:** UI-level guards get bypassed. Database-level guards don't.

**Acceptance:** Demo loads populated in under 3 seconds. No visitor action can alter demo data.

---

### F2 — Seed Dataset
**Priority:** P0

**Requirement:** 18–20 applications that look like a real, in-progress placement season.

**Composition:**
- Spread across 4 months of `created_at` timestamps
- Stage distribution: ~5 applied only, ~4 at OA, ~4 in interview rounds, 2 offers, 4 rejections at varying stages
- Mixed eligibility verdicts, including at least one `not_eligible` and one `borderline` so those UI states are visible
- 2–3 upcoming deadlines within the next 14 days so the deadline view is populated
- Realistic company names and role titles; realistic CTC/stipend formats
- Each seeded record links to a plausible `raw_sources` entry so the parse history is demonstrable

**Implementation:** Write a single seed script (Node or SQL) checked into the repo as `scripts/seed-demo.js`. It must be idempotent — delete existing demo rows, then insert. You will re-run it.

**Acceptance:** Every UI state in the app is reachable from the demo data. No empty charts, no blank states.

---

### F3 — Click-Based Walkthrough
**Priority:** P1

**Requirement:** A first-time demo visitor is guided through the three things that matter: paste-to-parse, the eligibility verdict, and the pipeline view.

**Implementation:**
1. Use a lightweight tour library (`driver.js` or `react-joyride`) — do not build this yourself.
2. Four steps maximum:
   - "Paste any placement message here" → highlights the parse input
   - "The system extracts every field and checks if you qualify" → highlights an eligibility badge
   - "Track each company's rounds separately" → highlights pipeline stages
   - "Never miss a deadline" → highlights the upcoming-deadlines panel
3. Auto-start on first demo load; dismissible; store dismissal in localStorage so it doesn't repeat.
4. A "Replay tour" link in the header.

**Acceptance:** A visitor who clicks through understands the product's point without reading documentation.

---

### F4 — Cold-Start Mitigation
**Priority:** P0

**Problem:** Render free-tier services sleep after ~15 minutes idle. Wake time is 30–50 seconds. A recruiter clicking your resume link during that window sees a dead page.

**Scope narrowed:** the frontend is a Render Static Site (§0.1) and does not sleep, so the landing page and demo dashboard are unaffected. This feature applies only if a Render Web Service is added later. Supabase Edge Functions do not sleep in the same way, though cold invocations still add latency, which F5's loading state covers.

If the architecture stays static-site plus Edge Functions, **F4 drops out of Phase 1 entirely** and Phase 1 becomes F2 → F1 → F3. Verify current behaviour by leaving the site untouched for an hour and then loading it before deciding.

**Implementation (do both):**
1. **Keep-alive:** a free cron service (cron-job.org, UptimeRobot) hitting a `/health` endpoint every 10 minutes. Confirm this is permitted under Render's current free-tier terms before relying on it.
2. **Instant shell:** ensure the frontend is served statically so *something* renders immediately, with a loading state on the data fetch rather than a blank page. If the backend is waking, show "Starting up, this takes a few seconds" — an honest loading state reads as competent; a white screen reads as broken.

**Acceptance:** Cold click renders visible, branded content within 2 seconds regardless of backend state.

---

### F5 — Paste-to-Parse Input
**Priority:** P0

**Requirement:** A single textarea accepting raw pasted text of any format — WhatsApp forward, email body, plain JD.

**Implementation:**
1. Modal or dedicated page with a large textarea, minimum 10 rows.
2. Optional: accept a pasted URL and note it in the record (do not build URL fetching this revision).
3. "Parse" button with a clear loading state — LLM calls take 2–5 seconds and silence reads as a hang.
4. On completion, route to the review screen (F8), never straight to save.

**Acceptance:** Pasting the Bain BCN message and clicking Parse produces a populated review form.

---

### F6 — Structured Extraction
**Priority:** P0

**Critical architecture note:** the LLM call **must** run server-side. Never put an API key in frontend code, since it is visible to anyone who opens devtools.

**Decided:** use a **Supabase Edge Function**. The frontend is a Render Static Site with no server process (§0.1), so a Render backend would mean standing up and maintaining a second service. The Edge Function keeps auth, database, and the parsing endpoint on one platform, and the function can read the caller's JWT to enforce per-user access without extra plumbing. Store the API key as a Supabase secret, never in the repo.

**Target schema:**

```json
{
  "company": "string | null",
  "role": "string | null",
  "eligible_branches": ["string"] | null,
  "cgpa_cutoff": "number | null",
  "tenth_cutoff": "number | null",
  "twelfth_cutoff": "number | null",
  "stipend": "string | null",
  "ctc": "string | null",
  "deadline_at": "ISO 8601 datetime | null",
  "apply_portal_url": "string | null",
  "jd_url": "string | null",
  "notes": "string | null"
}
```

**Prompt design principles:**
1. Instruct the model to return **only** JSON — no prose, no markdown fences. Strip fences defensively anyway.
2. Instruct it explicitly: **use null for anything not stated. Do not infer or estimate.** This is the single most important line in the prompt. Without it the model invents plausible cutoffs.
3. Provide the current date in the prompt so relative dates ("by next Friday") resolve correctly.
4. Specify that `eligible_branches` should be `null` when the message says "all branches" — semantically different from an empty list.
5. Include one worked example in the prompt (few-shot) using a message structurally similar to your college's format.

**Acceptance:** Given your Bain BCN screenshot text, extraction returns company "Bain Capability Network", role "Analyst Intern", cgpa_cutoff 6.0, tenth_cutoff 60, twelfth_cutoff 60, eligible_branches null, deadline_at 2026-08-06T13:30:00+05:30, and both URLs.

---

### F7 — Schema Validation Layer
**Priority:** P0

**Requirement:** No model output reaches the database unvalidated.

**Implementation:**
1. Define the schema with a validation library (`zod` recommended — TypeScript-native, good error messages).
2. Pipeline: raw model response → strip fences → `JSON.parse` in a try/catch → `zod.safeParse` → branch on result.
3. On parse failure: store the record in `raw_sources` with `parse_status = 'failed'`, return the raw text to the user with the manual-entry form pre-opened. Never crash.
4. On partial success (valid JSON, some fields null): `parse_status = 'partial'`, proceed to review with gaps flagged.
5. Coerce types explicitly — models return `"6.0"` and `6.0` interchangeably.

**Acceptance:** Feeding the endpoint deliberate garbage ("hello how are you") produces a graceful failure state, not an exception.

---

### F8 — Review & Manual-Entry UI
**Priority:** P0

**Requirement:** Every parsed record passes through human review before saving.

**Implementation:**
1. Review screen renders all fields as editable inputs, pre-filled where extraction succeeded.
2. Fields returning null render **empty with a visible "Not found — please fill" marker**. Amber border or similar. Never auto-fill a guess.
3. Show the raw pasted text in a collapsible panel beside the form so the user can verify against the source.
4. Required-to-save: company, role, deadline. Everything else optional.
5. "Save" writes to `applications` and links `raw_source_id`.

**Design principle:** the system is explicit about what it doesn't know. This is the difference between a tool you can trust and one you have to double-check anyway.

**Acceptance:** A message omitting CGPA leaves that field blank and flagged, never populated with an invented number.

---

### F9 — Raw Source Retention
**Priority:** P1

**Requirement:** Original text and raw model output persist for every parse attempt.

**Implementation:**
1. Write to `raw_sources` **before** validation, so failures are captured too.
2. Store `parsed_json` as the unmodified model response.
3. Record the model identifier — you will change models, and you'll want to know which parses came from which.
4. Add a "Re-parse" action on saved applications that re-runs extraction against the stored raw text.

**Why:** lets you improve the prompt and retroactively fix earlier records. Also the honest answer to "how would you improve this?" in an interview.

---

### F10 — Date Sanity Checks
**Priority:** P0

**Requirement:** No invalid or nonsensical deadline reaches the database.

**Rules:**
1. Must parse as a valid ISO 8601 datetime.
2. Must be in the future relative to parse time. If past, flag as `borderline` with a warning — do not silently reject, since users legitimately log missed opportunities.
3. Must be within 24 months. Anything beyond is almost certainly a hallucination or a year-parsing error.
4. Assume IST (`Asia/Kolkata`) when no timezone is stated. Store as `timestamptz`.
5. If time-of-day is absent, default to 23:59 local and mark the field as time-inferred.

**Acceptance:** "6th Aug 2026, 1:30pm" stores as `2026-08-06T13:30:00+05:30`. A model returning "2019-01-01" is caught and flagged.

---

### F11 — Eligibility Auto-Check
**Priority:** P0 — **this is the feature that makes the project interesting**

**Requirement:** Every application is automatically labelled against the user's stored profile.

**Logic:**

```
For each criterion where a cutoff exists:
  compare profile value against cutoff
  record { criterion, required, actual, verdict }

Verdict rules:
  - Any criterion failed              → not_eligible
  - All criteria passed               → eligible
  - Any criterion missing from JD or profile → borderline
  - No criteria extractable at all    → unknown
```

**Branch matching:** compare `eligible_branches` against `profile.branch` **and** `profile.branch_aliases`, case-insensitive, trimmed. `eligible_branches = null` means all branches — always passes. This alias handling matters because messages say "IT", "I.T.", and "Information Technology" interchangeably.

**Borderline is deliberate.** A JD that omits a 10th-percentage cutoff isn't a pass — it's unknown. Saying so is more useful than a false green light.

**UI:**
- Badge on every application card: green / red / amber / grey
- Clicking the badge expands the per-criterion breakdown: `CGPA: 6.0 required, 7.414 yours — pass`
- On a `not_eligible` verdict, name the specific failing criterion. "Not eligible" alone is useless; "Not eligible — requires 0 active backlogs" is actionable.

**Recompute triggers:** on save, on profile update (recompute all), and on manual re-parse.

**Acceptance:** With a 7.414 CGPA profile, the Bain record returns `eligible` with three passing criteria itemised.

---

### F12 — Profile Setup
**Priority:** P0 (blocks F11)

**Requirement:** A settings screen capturing the data F11 needs.

**Implementation:**
1. Form: CGPA, 10th %, 12th %, branch (dropdown), branch aliases (tag input, pre-populated from branch selection), graduation year, active backlogs.
2. Prompt for completion on first login — F11 is inert without it.
3. Validate ranges: CGPA 0–10, percentages 0–100.
4. On save, recompute eligibility for all existing applications.
5. Show a completeness indicator; incomplete profile means more `borderline` verdicts, and the user should understand why.

---

### F13 — Custom Pipeline Stages
**Priority:** P1

**Requirement:** Per-application, user-defined interview stages, since structures differ by company.

**Default template on application creation:**
`Applied → Application Deadline → OA → Interview Round 1 → Offer`

**Implementation:**
1. User can add, rename, reorder, and delete stages per application.
2. Each stage carries status (`pending` / `cleared` / `rejected` / `skipped`) and optional `scheduled_at`.
3. **`status_changed_at` must be written on every status transition.** Non-negotiable — F14 and the funnel both depend on it.
4. Terminal states: any stage set to `rejected` closes the application as rejected; final stage `cleared` closes it as an offer.
5. Visual: horizontal stepper on the detail view, compact current-stage badge on the card.

**Acceptance:** A company with OA → 2 technical → 1 HR can be modelled exactly, and a company with a single interview can too.

---

### F14 — Funnel & Response-Time Metrics
**Priority:** P2

**Requirement:** Aggregate view of the user's own pipeline. **Not an admin feature — computed entirely from the signed-in user's records.**

**Metrics:**
1. **Funnel:** count of applications reaching each stage, with stage-to-stage conversion percentages. Because stage names are user-defined, normalise into canonical buckets (Applied / Screening / Interview / Offer) for the aggregate view.
2. **Response time:** median days between `applied` and the first subsequent `status_changed_at`. Report median, not mean — a single six-week outlier destroys a mean.
3. Report counts alongside every percentage. "50% conversion" on 2 applications is noise, and the UI should make that obvious.

**Cost note:** this is cheap only because F13 already records `status_changed_at`. If F13 slips, this slips with it.

---

### F15 — Upcoming Deadlines View
**Priority:** P0

**Requirement:** A prominent panel answering "what do I need to act on."

**Implementation:**
1. Default filter: deadlines within 14 days, ascending.
2. Each row: company, role, time remaining (relative — "1 day 4 hours"), eligibility badge, direct apply link.
3. Visual urgency: red under 24 hours, amber under 72.
4. Filter toggle: hide `not_eligible` entries.
5. Empty state should be reassuring, not blank: "No deadlines in the next 14 days."

**Acceptance:** This panel is the first thing visible on the dashboard and answers "what's urgent" in one glance.

---

### F16 — Calendar Sync & Notifications
**Priority:** P1

**Requirement:** Extend your existing Google Calendar integration so parsed deadlines and scheduled stages sync automatically.

**Implementation:**
1. On save with a valid `deadline_at`, create a Calendar event: title `[Deadline] {Company} — {Role}`, description containing the apply URL and eligibility verdict, with reminders at 24h and 2h.
2. Store the returned `calendar_event_id` on the application.
3. On deadline edit, update the existing event via stored ID — do not create duplicates.
4. On application delete or withdrawal, delete the event.
5. Scheduled pipeline stages (`scheduled_at`) create their own events.
6. **Handle token expiry gracefully:** OAuth refresh tokens fail. On failure, surface a "Reconnect Google Calendar" prompt rather than failing silently — a silent calendar failure is worse than no calendar integration, because the user stops checking manually.
7. User toggle to disable sync entirely.

**In-app notifications:** on dashboard load, surface a dismissible banner for anything due within 48 hours.

---

## 5. Build Order

Sequenced by dependency and by return if you run out of time.

**Phase 1 — Screener-ready (target: 1 day)**
F4 → F2 → F1 → F3

Rationale: the link on your resume must work and look populated. If you build nothing else, this alone changes the project's value. F4 first because a sleeping service makes everything else invisible.

**Phase 2 — Extraction core (target: 2 days)**
F12 → F6 → F7 → F10 → F8 → F5 → F9

Rationale: F12 before F6 because eligibility needs a profile to compare against. Build the backend chain (extract → validate → sanity-check) before the UI that sits on it, so you're debugging one layer at a time.

**Phase 3 — The differentiator (target: 1 day)**
F11 → F15

Rationale: this is what turns a parser into a decision tool. Highest interview value per hour of work.

**Phase 4 — Depth (target: 1–2 days)**
F13 → F16 → F14

Rationale: F13 must precede F14 (timestamps). F16 is mostly extending code you already have.

**If time runs out:** stop after Phase 3. A working demo with parse + eligibility is a complete, defensible story. A half-built pipeline-stage system is not.

---

## 6. Testing Checklist

Before you put this link on a resume:

1. Paste the actual Bain BCN message → verify every field extracts correctly
2. Paste a JD PDF's text → verify graceful handling of a different format
3. Paste nonsense → verify graceful failure, no crash
4. Paste a message with a past deadline → verify flagging
5. Paste a message with no CGPA mentioned → verify the field stays blank and flagged, never invented
6. Set profile CGPA below a cutoff → verify `not_eligible` with the correct reason named
7. Open the demo link in an incognito window on mobile data → verify load time and that nothing requires sign-in
8. Attempt a write in demo mode → verify RLS blocks it
9. Delete an application → verify the calendar event is removed
10. Revoke Google Calendar access, then save an application → verify the reconnect prompt appears

---

## 7. Resume Bullets (post-build)

Draft — tighten once the build is done and you know what actually shipped:

- Built and deployed a full-stack placement tracker end-to-end using React, Supabase Postgres with row-level security, and Google OAuth 2.0 on Render, taking the product from problem identification through MVP to production.
- Integrated a server-side LLM extraction pipeline converting unstructured placement announcements into validated structured records via enforced JSON schema, with type coercion, date sanity checks, and explicit null-handling so unextractable fields are flagged for review rather than inferred.
- Implemented an automated eligibility engine evaluating each posting against a stored academic profile across CGPA, board, and branch criteria, and synced parsed deadlines to Google Calendar with idempotent event handling.

---

## 8. Open Decisions

1. **Which LLM API?** Whichever you pick, the key stays server-side. Cost is negligible at your volume, but check free-tier limits before depending on it.
2. ~~Supabase Edge Function vs Render backend endpoint.~~ **Resolved:** Edge Function. See §0.1 and F6.
3. **F14 in or out?** It's nearly free once F13 exists, and it's the only thing on the resume that reads as *analytical* rather than *engineering*. Given the role you're targeting, I'd keep it. Your call.
