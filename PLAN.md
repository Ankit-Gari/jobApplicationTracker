# Implementation Plan — Job Application Tracker

Derived from `JobTracker_PRD.md`. Written **2026-08-10**, before any implementation code.
Scope of this document: reconcile the PRD against the repo as it actually exists, restate
the §5 build order as a checklist, and list the manual Supabase work that must happen
before code can depend on it.

---

## 1. PRD assumptions vs. what's actually in the repo

### 1.1 Repo layout and tooling

| PRD assumes | Actual | Verdict |
|---|---|---|
| A React (Vite) app | Vite 8 + React 19, `type: module` | ✅ matches |
| Repo `Ankit-Gari/jobApplicationTracker` | `origin` = `https://github.com/Ankit-Gari/jobApplicationTracker.git` | ✅ matches; rename to `placement-tracker` still pending (§0.3) |
| — | **Git repo root is `apptrack/`, not the workspace folder.** The PRD and this plan live inside `apptrack/` and `JobTracker_PRD.md` is currently untracked. | ⚠️ note — all paths in the PRD (`scripts/seed-demo.js`, `supabase/`) resolve relative to `apptrack/` |
| `zod` for validation (F7) | not installed | ❌ to add |
| `driver.js` / `react-joyride` (F3) | not installed | ❌ to add |
| Supabase Edge Functions (F6) | no `supabase/` dir, no `functions/`, no `config.toml`; **Supabase CLI and Deno are not installed on this machine** | ❌ to add + tooling install |
| A seed script (F2) | no `scripts/` dir | ❌ to add |
| Routing between demo landing / dashboard / review screen | **No router at all.** `react-router` is not a dependency. Navigation is a `view` string in one `useState` inside [App.jsx:80-83](src/App.jsx#L80-L83), switched by the sidebar nav. | ⚠️ decision needed — see §1.5 |
| Components to extend | **There are no components.** [src/App.jsx](src/App.jsx) is a single 817-line default export holding auth, data loading, derived-view computation (`renderVals`), and all JSX. `src/` has no `components/` dir. | ⚠️ significant — see §1.5 |
| `.env.local` example checked in | No `.env.local.example`. A real `.env.local` exists (gitignored via `.env*.local`) with `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` only. The README documents the two vars in prose instead. | ⚠️ minor — worth adding an example file |
| Migrations tracked in repo | **No migrations exist anywhere.** The current schema was created by hand in the Supabase dashboard. | ❌ see §3 |

Full current dependency list: `@supabase/supabase-js ^2.110.8`, `react ^19.2.7`, `react-dom ^19.2.7`
(prod); `@vitejs/plugin-react`, `vite ^8.1.1`, `oxlint`, `@types/react*` (dev). Linting is
`oxlint`, not ESLint. No test runner, no TypeScript — the codebase is plain `.jsx`.

### 1.2 The sign-in gate (§0.2) — **confirmed present**

Yes, it's there, exactly as §0.2 describes. [App.jsx:427-466](src/App.jsx#L427-L466):

- `if (!sessionChecked)` → renders an empty full-height div (blank screen while the session resolves).
- `if (!signedIn)` → returns the centered Google sign-in card and **nothing else**. The dashboard,
  sidebar, and every data fetch sit below this early return, so a signed-out visitor cannot reach
  any of it.
- Commit `db55d91` "Add sign-in gate and Google Analytics tag" is the current `HEAD`.

So F1 is, as the PRD says, a reversal of the current state rather than an addition to it.
Note the pre-gate sample-data fallback is **still partly wired**: `supabaseClient.js` returns
`null` when env vars are missing and its comment still refers to "the labelled sample-data
preview", and `db.js`/`App.jsx` guard every write with `if (!signedIn) return`. That dead path
should be removed or repurposed when F1 lands, not left half-alive.

### 1.3 Database — what exists vs. §3

Verified live against the project at `hwbudssoqodexrcoyewd.supabase.co` by probing PostgREST
column-by-column with the anon key (a missing column returns Postgres `42703`; an existing one
returns `[]` because RLS correctly blocks anon reads).

**`applications` — exists.** Present: `id`, `user_id`, `company`, `role`, `source`,
`overall_status`, `ctc`, `in_hand`, `stipend`, `deadline`, `action`, `oa_status`, `notes`,
`created_at`.

Every single column §3.2 asks for is **missing**: `cgpa_cutoff`, `tenth_cutoff`,
`twelfth_cutoff`, `eligible_branches`, `deadline_at`, `apply_portal_url`, `jd_url`,
`eligibility_status`, `eligibility_reasons`, `raw_source_id`, `calendar_event_id`, `is_demo`.

Three type mismatches worth deciding on before writing the migration:

1. **`deadline` is a date, not a timestamptz.** The PRD adds a separate `deadline_at timestamptz`
   (F10 requires time-of-day and IST handling). That leaves two deadline columns. Recommendation:
   add `deadline_at`, backfill from `deadline` at 23:59 IST, and migrate the UI off `deadline`
   in the same change rather than carrying both indefinitely.
2. **`ctc` and `stipend` are numeric today** ([db.js:36-45](src/db.js#L36-L45) runs them through
   `parseNum` and formats with `toLocaleString('en-IN')`). §3.2 specifies both as **free text**
   because "formats vary wildly". Changing the type is a breaking change to `db.js` and to the
   `X LPA` / `₹X` rendering in `renderVals`. Recommendation: follow the PRD (text), and drop the
   numeric formatting — but flagging it because it's a visible downgrade to the existing UI.
3. **No `ON DELETE CASCADE`** on `application_stages.application_id` — [db.js:127](src/db.js#L127)
   deletes children manually. Adding `raw_sources` and calendar events multiplies this problem.
   Recommendation: add the cascade in the same migration.

**`profiles` — exists, but is not the PRD's `profiles`.** It currently has exactly two columns:
`id` (PK, used as the auth user id — see [App.jsx:178](src/App.jsx#L178) `upsert({ id: userId, ... })`)
and `roll_number`. None of `cgpa`, `tenth_percent`, `twelfth_percent`, `branch`, `branch_aliases`,
`grad_year`, `active_backlogs`, `updated_at` exist.

⚠️ **Naming conflict:** §3.1 specifies the PK as `user_id`; the live table uses `id`. Renaming
breaks the working roll-number feature. Recommendation: **keep `id`** as the PK and treat §3.1's
`user_id` as a naming preference, not a requirement — but this is your call, and it needs to be
settled before F12 code is written. `roll_number` is not in the PRD at all; it should be preserved.

**`application_stages` — exists.** Columns: `id`, `application_id`, `label`, `stage_date`,
`status`, `sort_order`.

⚠️ §3.4 introduces `pipeline_stages` as a **new** table with `stage_name`, `stage_order`,
`scheduled_at`, `status_changed_at`. This is the existing `application_stages` table under a new
name with two columns added. **Do not create a second table.** Recommendation: extend
`application_stages` with `scheduled_at timestamptz` and `status_changed_at timestamptz` and map
`stage_name`→`label`, `stage_order`→`sort_order` in the data layer. Confirmed missing today:
`status_changed_at`, `scheduled_at`.

Also note the app already stores stage status as `'rejected-here'` in the DB and translates to
`'rejected'` in memory ([db.js:31-32](src/db.js#L31-L32)); the PRD's enum
(`pending`/`cleared`/`rejected`/`skipped`) differs from the app's
(`upcoming`/`in-progress`/`cleared`/`rejected`). Pick one vocabulary before F13.

**`raw_sources` — does not exist.** Confirmed `PGRST205`, not in schema cache.

**RLS:** anon `SELECT` on all three existing tables returns `[]` rather than rows, which is
consistent with RLS being enabled and enforcing `auth.uid() = user_id`. I could not read the
actual policy definitions with the anon key — that needs dashboard access (§3).

### 1.4 Google Calendar (F16) — **the integration the PRD assumes does not exist**

F16 says "**extend your existing** Google Calendar integration". There is no Google Calendar code
in this repo. `grep -ri "calendar"` across `src/`, `index.html`, and `vite.config.js` returns
nothing. What exists is Supabase Google OAuth for **sign-in only** ([App.jsx:167-169](src/App.jsx#L167-L169)),
called with no `scopes` option, so:

- No `https://www.googleapis.com/auth/calendar.events` scope is requested.
- No `provider_token` / `provider_refresh_token` is being captured or persisted anywhere.

F16 is therefore a **build from scratch**, not an extension — and it is meaningfully larger than
the PRD's Phase-4 estimate implies, because it needs the OAuth scope added, refresh-token storage,
and a server-side path to call the Calendar API (the refresh token must not live in the browser,
same argument as §0.1/F6). Budget accordingly, or accept it slipping.

### 1.5 Architectural mismatches that need a decision before Phase 2

1. **No routing.** F1 (public landing + "Try demo"), F5 (paste page/modal), F8 (review screen),
   F12 (settings), and F15 all imply distinct addressable screens. Growing the `view`-string
   switch to ~9 views inside one component will not hold. Recommendation: add `react-router-dom`
   and give the demo landing a real URL — a shareable deep link matters for the resume use case.
2. **One 817-line component.** Every new feature in the PRD adds state to the same component.
   Recommendation: before Phase 2, split `App.jsx` into a shell + per-view components and lift the
   `apps` array into a context or small store. This is not in the PRD's build order and adds time
   — but doing Phase 2 and 3 on top of the current structure will cost more than the split does.
   **Flagging it as a scope addition for you to approve or reject.**
3. **No TypeScript.** F7 recommends zod "TypeScript-native". Zod works fine in plain JS; no
   migration needed, just noting the PRD's phrasing.
4. **F4 likely drops out**, as §4/F4 itself allows: the frontend is a Render Static Site and there
   is no Render Web Service. Per the PRD's own instruction, verify by leaving the site idle for an
   hour and loading it. If it's fine, **Phase 1 becomes F2 → F1 → F3** and the keep-alive cron is
   not built.
5. **Open Decision #1 (which LLM API) is still open.** F6 can't be written until it's picked. Given
   the stack and the extraction task, Claude (`claude-sonnet-5`) via the Anthropic API is the
   default recommendation; the key goes in a Supabase secret either way.

---

## 2. Build order checklist (PRD §5)

### Phase 1 — Screener-ready (target: 1 day)

- [ ] **F4 — Cold-start mitigation** *(P0)* — **first verify this is needed.** Leave the live site
      untouched for an hour, then load it. Static site ⇒ likely a no-op; if so, tick this as
      "N/A, verified" and move on.
  - [ ] Keep-alive cron hitting `/health` every 10 min (only if a Web Service exists)
  - [ ] Instant static shell + honest loading state on data fetch
- [ ] **F2 — Seed dataset** *(P0)* — `scripts/seed-demo.js`, idempotent (delete demo rows, insert)
  - [ ] 18–20 applications spread over 4 months of `created_at`
  - [ ] Stage mix: ~5 applied, ~4 OA, ~4 interviewing, 2 offers, 4 rejections
  - [ ] At least one `not_eligible` and one `borderline`
  - [ ] 2–3 deadlines inside the next 14 days
  - [ ] Each record linked to a plausible `raw_sources` row
- [ ] **F1 — Demo mode** *(P0)* — removes the §0.2 gate
  - [ ] Dedicated demo auth user with a fixed UUID
  - [ ] All demo rows `is_demo = true`
  - [ ] RLS: demo user `SELECT` only; INSERT/UPDATE/DELETE denied **at the database**
  - [ ] "Try demo" establishes the demo session without a Google flow
  - [ ] Persistent read-only banner
  - [ ] Friendly toast on attempted write (not an error)
  - [ ] Acceptance: loads populated in <3s; no visitor action mutates demo data
- [ ] **F3 — Click-based walkthrough** *(P1)* — `driver.js` or `react-joyride`, do not hand-roll
  - [ ] 4 steps max: paste input → eligibility badge → pipeline stages → deadlines panel
  - [ ] Auto-start on first demo load, dismissible, dismissal in localStorage
  - [ ] "Replay tour" link in header

### Phase 2 — Extraction core (target: 2 days)

- [ ] **F12 — Profile setup** *(P0, blocks F11)*
  - [ ] Form: CGPA, 10th %, 12th %, branch dropdown, branch aliases tag input, grad year, backlogs
  - [ ] Prompt for completion on first login
  - [ ] Range validation (CGPA 0–10, percentages 0–100)
  - [ ] On save, recompute eligibility across all applications
  - [ ] Completeness indicator explaining why gaps ⇒ more `borderline`
- [ ] **F6 — Structured extraction** *(P0)* — Supabase Edge Function, key as a Supabase secret
  - [ ] Pick the LLM API (Open Decision #1) — **blocked until decided**
  - [ ] Prompt: JSON only; **explicit "use null, do not infer"**; current date supplied;
        `eligible_branches = null` means all branches; one few-shot example
  - [ ] Function reads the caller's JWT for per-user access
  - [ ] Acceptance: Bain BCN text → company/role/6.0/60/60/null branches/`2026-08-06T13:30:00+05:30`/both URLs
- [ ] **F7 — Schema validation layer** *(P0)* — add `zod`
  - [ ] Pipeline: strip fences → `JSON.parse` in try/catch → `safeParse` → branch
  - [ ] Failure ⇒ `raw_sources.parse_status = 'failed'`, return raw text + manual form, never crash
  - [ ] Partial ⇒ `'partial'`, review with gaps flagged
  - [ ] Explicit type coercion (`"6.0"` vs `6.0`)
  - [ ] Acceptance: "hello how are you" degrades gracefully
- [ ] **F10 — Date sanity checks** *(P0)*
  - [ ] Valid ISO 8601 required
  - [ ] Past dates ⇒ flag `borderline` with warning, never silently reject
  - [ ] Beyond 24 months ⇒ reject as hallucination
  - [ ] Default to `Asia/Kolkata` when no timezone; store `timestamptz`
  - [ ] Missing time-of-day ⇒ 23:59 local, marked time-inferred
- [ ] **F8 — Review & manual-entry UI** *(P0)*
  - [ ] All fields editable, pre-filled where extraction succeeded
  - [ ] Nulls render **empty + "Not found — please fill"** marker; never auto-guess
  - [ ] Raw pasted text in a collapsible panel alongside
  - [ ] Required to save: company, role, deadline
  - [ ] Save writes `applications` + links `raw_source_id`
- [ ] **F5 — Paste-to-parse input** *(P0)*
  - [ ] Textarea ≥10 rows, modal or dedicated page
  - [ ] Pasted URL recorded (no URL fetching this revision)
  - [ ] Parse button with a real loading state
  - [ ] Always routes to F8 review, never straight to save
- [ ] **F9 — Raw source retention** *(P1)*
  - [ ] Write to `raw_sources` **before** validation
  - [ ] Store unmodified `parsed_json` and the `model` identifier
  - [ ] "Re-parse" action on saved applications

### Phase 3 — The differentiator (target: 1 day)

- [ ] **F11 — Eligibility auto-check** *(P0 — the feature that makes the project interesting)*
  - [ ] Per-criterion `{criterion, required, actual, verdict}` records
  - [ ] Verdicts: any fail ⇒ `not_eligible`; all pass ⇒ `eligible`; anything missing ⇒
        `borderline`; nothing extractable ⇒ `unknown`
  - [ ] Branch matching against `branch` **and** `branch_aliases`, case-insensitive + trimmed;
        `null` ⇒ all branches ⇒ always passes
  - [ ] Badge green/red/amber/grey on every card; click expands the breakdown
  - [ ] `not_eligible` names the specific failing criterion
  - [ ] Recompute on save, on profile update (all records), on re-parse
  - [ ] Acceptance: 7.414 CGPA profile ⇒ Bain record `eligible`, three criteria itemised
- [ ] **F15 — Upcoming deadlines view** *(P0)*
  - [ ] Default: next 14 days, ascending
  - [ ] Row: company, role, relative time remaining, eligibility badge, apply link
  - [ ] Red <24h, amber <72h
  - [ ] Toggle to hide `not_eligible`
  - [ ] Reassuring empty state
  - [ ] First thing visible on the dashboard

> **If time runs out: stop here.** Parse + eligibility is a complete story; a half-built
> pipeline-stage system is not.

### Phase 4 — Depth (target: 1–2 days)

- [ ] **F13 — Custom pipeline stages** *(P1)*
  - [ ] Add / rename / reorder / delete stages per application
  - [ ] Default template on create: Applied → Application Deadline → OA → Interview Round 1 → Offer
  - [ ] Status + optional `scheduled_at` per stage
  - [ ] **`status_changed_at` written on every transition — non-negotiable, F14 depends on it**
  - [ ] Terminal states: any `rejected` closes as rejected; final `cleared` closes as offer
  - [ ] Horizontal stepper on detail view, compact badge on card
- [ ] **F16 — Calendar sync & notifications** *(P1)* — ⚠️ **build from scratch, see §1.4**
  - [ ] Add the Calendar OAuth scope and persist the refresh token server-side
  - [ ] Create event on save: `[Deadline] {Company} — {Role}`, reminders at 24h and 2h
  - [ ] Store `calendar_event_id`; update in place on edit (no duplicates)
  - [ ] Delete event on application delete/withdraw
  - [ ] `scheduled_at` stages get their own events
  - [ ] Token expiry ⇒ visible "Reconnect Google Calendar" prompt, never a silent failure
  - [ ] User toggle to disable sync
  - [ ] In-app dismissible banner for anything due within 48h
- [ ] **F14 — Funnel & response-time metrics** *(P2, Open Decision #3 — recommended in)*
  - [ ] Funnel counts + stage-to-stage conversion, normalised into Applied/Screening/Interview/Offer
  - [ ] **Median** days from applied to first subsequent `status_changed_at`
  - [ ] Counts shown alongside every percentage

### Cross-cutting, not in §5 but required

- [ ] Decide: keep `profiles.id` or rename to `user_id` (§1.3)
- [ ] Decide: extend `application_stages` vs. create `pipeline_stages` (§1.3 — recommend extend)
- [ ] Decide: `ctc`/`stipend` numeric → text (§1.3)
- [ ] Decide: add `react-router-dom` (§1.5)
- [ ] Decide: split `App.jsx` before Phase 2 (§1.5)
- [ ] Decide: which LLM API (Open Decision #1)
- [ ] Add `.env.local.example` and update the README
- [ ] §0.3 rename: `jobApplicationTracker` → `placement-tracker`, custom domain
      `placements.ankitgari.me` — **do this before sharing the URL anywhere**
- [ ] §6 testing checklist (all 10 items) before the link goes on a resume

---

## 3. Supabase setup you need to do manually first

**Access status:** the project **is reachable from this environment** — `hwbudssoqodexrcoyewd.supabase.co`
answers, and I confirmed the exact table/column state above through it. But I only have the
**anon key** from `.env.local`, which is read-only and RLS-bound. I **cannot** create tables, alter
columns, write RLS policies, create the demo auth user, or set Edge Function secrets with it.

**So before code that touches the new schema can be written, one of these has to happen:**

- **(a)** You give me the **service role key** and/or the **Postgres connection string**, plus
  install the Supabase CLI (`brew install supabase/tap/supabase`) — neither the CLI nor Deno is on
  this machine. I'd then write versioned migrations under `supabase/migrations/` and apply them.
  *(Service role key bypasses RLS entirely — put it in `.env.local`, never in the repo, and never
  in anything shipped to the browser.)*
- **(b)** I write the migration SQL into `supabase/migrations/` and you paste it into the Supabase
  SQL editor yourself. Slower per round-trip, but you keep the credentials.

**(b) is the safer default; (a) is faster.** Either way the SQL gets checked into the repo — the
current "created by hand in the dashboard" state is a liability the moment a second environment exists.

### 3.1 Things only you can do (dashboard/CLI, no way around it)

1. **Create the demo auth user** (F1). Supabase Auth → Users → add a user with a fixed UUID.
   Record that UUID; the seed script and the RLS policies both hard-code it. Decide how the
   frontend authenticates as it — a fixed email/password pair the client signs in with is the
   simplest, and safe *only* because the RLS policy below makes the account read-only.
2. **Store the LLM API key as a Supabase secret** (F6) —
   `supabase secrets set ANTHROPIC_API_KEY=...` or via the dashboard. Never in `.env.local`
   (Vite inlines `VITE_`-prefixed vars into the bundle) and never in the repo.
3. **Confirm Edge Functions are enabled** on the project and that you can deploy one.
4. **F16 only:** in Google Cloud Console, add the Calendar scope to the OAuth consent screen and
   re-verify the client. This is a Google-side change, not a Supabase one, and it can take time
   if the consent screen needs re-review — start it early if F16 matters.
5. **Existing RLS audit.** I can't read policy definitions with the anon key. Before F1 ships,
   confirm in the dashboard that `applications`, `application_stages`, and `profiles` each have
   RLS **enabled** with `auth.uid() = user_id` (`= id` for `profiles`) on all four verbs. The
   behaviour I observed is consistent with this, but "consistent with" is not "verified".

### 3.2 Schema changes to apply (I'll write these as migrations; you or I apply them)

- `applications`: add the 12 columns from §3.2, create the `eligibility_status` and `parse_status`
  enums, backfill `deadline_at` from `deadline`, add `ON DELETE CASCADE` to the
  `application_stages` FK.
- `profiles`: add the 7 academic columns from §3.1 (keeping `id` and `roll_number`).
- `raw_sources`: create new, with RLS.
- `application_stages`: add `scheduled_at`, `status_changed_at`.

### 3.3 RLS policies to add

- `raw_sources`: `auth.uid() = user_id` on all four verbs.
- New columns inherit the existing table policies — nothing extra needed there.
- **Demo user policies (F1), the important one:** on every table, a policy granting the demo UUID
  `SELECT` where `is_demo = true`, and **no** INSERT/UPDATE/DELETE policy for that UUID. In
  Postgres RLS, absence of a permissive policy is the denial — so the correct implementation is to
  *not write* write-policies for the demo user, and to verify by attempting a write as that user
  (§6 test #8). Do not rely on a `USING (false)` write policy alongside a broader permissive one;
  permissive policies OR together.

---

## 4. Immediate blockers

1. **Supabase write credentials or your agreement to run migrations yourself** (§3) — blocks all
   schema-dependent work, which is most of Phases 2–4.
2. **LLM API choice** (Open Decision #1) — blocks F6.
3. **The `profiles.id` vs `user_id`, `application_stages` vs `pipeline_stages`, and `ctc`/`stipend`
   type decisions** (§1.3) — blocks writing the migration correctly the first time.
4. **Routing / App.jsx split** (§1.5) — not blocking Phase 1, but decide before Phase 2.

Phase 1 F2 (seed script) and F4 (verify-only) can start before any of these are resolved, except
that the seed script needs the demo UUID and `is_demo` column, so it depends on #1 too.
