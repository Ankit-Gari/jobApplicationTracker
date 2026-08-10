// parse-message — F6 extraction + F7 validation + F9 retention + F10 date sanity.
//
// Runs server-side ONLY. The Gemini key lives in Supabase secrets
// (GEMINI_API_KEY) and is read via Deno.env — it must never appear in
// frontend code or any VITE_ variable.
//
// Request  (POST, caller JWT required):
//   { raw_text: string }                — parse pasted text
//   { raw_source_id: string }          — F9 re-parse: re-run against stored text
// Response:
//   { parse_status: 'success'|'partial'|'failed', data, flags, raw_source_id,
//     model, error? }
//
// raw_sources is written BEFORE the model call under the caller's RLS, so
// failed parses are captured too. The demo account cannot write raw_sources
// (RESTRICTIVE RLS) — retention is skipped silently there; parsing still works.

import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const MODEL = "gemini-3.1-flash-lite"; // 2.5-flash-lite is closed to new API keys (Google 404s it) — see BUILD_REPORT
const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// ── F7 schema. Nulls stay nulls: naive z.coerce.number() turns null into 0,
// which would fabricate a cutoff — exactly what F6 forbids. ────────────────
const numish = z.preprocess((v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "string") {
    const n = Number(v.replace(/,/g, "").trim());
    return Number.isNaN(n) ? null : n;
  }
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}, z.number().nullable());

const strish = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null),
  z.string().nullable(),
);

const Extraction = z.object({
  company: strish.catch(null),
  role: strish.catch(null),
  eligible_branches: z.array(z.string()).nullable().catch(null),
  cgpa_cutoff: numish.catch(null),
  tenth_cutoff: numish.catch(null),
  twelfth_cutoff: numish.catch(null),
  stipend: numish.catch(null),
  ctc: numish.catch(null),
  ctc_raw_text: strish.catch(null),
  stipend_raw_text: strish.catch(null),
  deadline_at: strish.catch(null),
  apply_portal_url: strish.catch(null),
  jd_url: strish.catch(null),
  notes: strish.catch(null),
});

// ── F6 prompt ──────────────────────────────────────────────────────────────
function buildPrompt(rawText: string): string {
  const now = new Date();
  const istDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
  }).format(now);
  return `You extract structured fields from Indian campus-placement announcements (WhatsApp forwards, emails, JDs).

Return ONLY a JSON object — no prose, no markdown fences — with EXACTLY these keys:
company, role, eligible_branches, cgpa_cutoff, tenth_cutoff, twelfth_cutoff, stipend, ctc, ctc_raw_text, stipend_raw_text, deadline_at, apply_portal_url, jd_url, notes

Rules, in priority order:
1. Use null for anything the message does not state. NEVER infer, estimate, or invent a value. A missing CGPA cutoff is null, not a typical value.
2. Money is the one exception — normalize units deterministically (this is conversion, not inference):
   - ctc: annual total compensation in absolute INR as a NUMBER. "12 LPA" -> 1200000. "12,00,000" -> 1200000. "8.5 lakh" -> 850000.
   - stipend: monthly internship pay in absolute INR as a NUMBER. "40k/month" -> 40000. "Rs 25,000 pm" -> 25000.
   - Copy the original wording verbatim into ctc_raw_text / stipend_raw_text.
   - For a range ("10-12 LPA"), use the LOWER bound and mention the range in notes.
3. eligible_branches: array of branch names as written. If the message says or implies ALL branches are eligible, use null (not an empty array).
4. deadline_at: the REGISTRATION/application deadline only, as ISO 8601 with +05:30 offset. Today is ${istDate} (IST) — resolve relative dates ("this Friday", "tomorrow") from that. If only a date is given, use the date with no time component (YYYY-MM-DD). NEVER put interview/OA/round dates here — those are not registration deadlines. If no registration deadline is stated, null.
5. cgpa_cutoff on a 10 scale; tenth_cutoff/twelfth_cutoff as percentages (numbers, no % sign).
6. notes: only genuinely useful extra facts (bond terms, location, process details). null if nothing.

Worked example.
Input:
"Infosys SP role open for 2027 batch! CTC 9.5 LPA. 10th & 12th 65%+, CGPA 7. Apply by 20 Aug 5pm at https://infy.com/apply. All branches welcome."
Output:
{"company":"Infosys","role":"SP","eligible_branches":null,"cgpa_cutoff":7,"tenth_cutoff":65,"twelfth_cutoff":65,"stipend":null,"ctc":950000,"ctc_raw_text":"9.5 LPA","stipend_raw_text":null,"deadline_at":"${now.getFullYear()}-08-20T17:00:00+05:30","apply_portal_url":"https://infy.com/apply","jd_url":null,"notes":null}

Now extract from this message:
"""
${rawText}
"""`;
}

// ── fence stripping (defensive — the model is told not to fence) ───────────
function stripFences(s: string): string {
  return s.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
}

// ── F10 date sanity, applied to deadline_at ───────────────────────────────
type Flags = {
  time_inferred: boolean;
  past_deadline: boolean;
  too_far_future: boolean;
  invalid_date: boolean;
};

function sanitizeDeadline(
  raw: string | null,
): { value: string | null; flags: Flags } {
  const flags: Flags = {
    time_inferred: false,
    past_deadline: false,
    too_far_future: false,
    invalid_date: false,
  };
  if (raw == null) return { value: null, flags };

  let s = raw.trim();
  // Date-only → 23:59 IST, marked time-inferred.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    s = `${s}T23:59:00+05:30`;
    flags.time_inferred = true;
  } else if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)
  ) {
    // Datetime with no offset → assume IST.
    s = `${s}${s.length === 16 ? ":00" : ""}+05:30`;
  }

  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    flags.invalid_date = true;
    return { value: null, flags };
  }
  const now = Date.now();
  if (d.getTime() < now) flags.past_deadline = true;
  const months24 = 24 * 30.44 * 86400000;
  if (d.getTime() > now + months24) flags.too_far_future = true;
  return { value: d.toISOString(), flags };
}

// ── parse_status semantics ─────────────────────────────────────────────────
// failed  = model output unusable, or usable JSON with NOTHING extracted
//           (garbage input dutifully returns all-nulls — that's a failure,
//           not a partial)
// success = the three required-to-save fields (company, role, deadline) all extracted
// partial = valid JSON, something extracted, but a required field missing
function statusOf(data: z.infer<typeof Extraction>, deadline: string | null) {
  if (data.company && data.role && deadline) return "success";
  const anything = Object.values({ ...data, deadline_at: deadline })
    .some((v) => v !== null);
  return anything ? "partial" : "failed";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...CORS, "Content-Type": "application/json" },
    });

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return respond({ error: "GEMINI_API_KEY not configured" }, 500);

    // Caller-scoped client: RLS applies as the signed-in user.
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization")! } } },
    );
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) return respond({ error: "Unauthorized" }, 401);
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    let rawText: string | null = typeof body.raw_text === "string"
      ? body.raw_text
      : null;

    // F9 re-parse: load the stored original text.
    if (!rawText && typeof body.raw_source_id === "string") {
      const { data: src } = await supabase
        .from("raw_sources")
        .select("raw_text")
        .eq("id", body.raw_source_id)
        .maybeSingle();
      rawText = src?.raw_text ?? null;
    }
    if (!rawText || !rawText.trim()) {
      return respond({ error: "raw_text is required" }, 400);
    }
    if (rawText.length > 20000) rawText = rawText.slice(0, 20000);

    // F9: capture BEFORE the model call, so even model failures leave a row.
    // Best-effort — the demo account's RLS rejects this insert, and parsing
    // must still work there.
    let rawSourceId: string | null = null;
    {
      const { data: ins } = await supabase
        .from("raw_sources")
        .insert({
          user_id: userId,
          raw_text: rawText,
          parsed_json: null,
          model: MODEL,
          parse_status: "failed",
        })
        .select("id")
        .maybeSingle();
      rawSourceId = ins?.id ?? null;
    }

    // ── F6: call Gemini ───────────────────────────────────────────────────
    const gemRes = await fetch(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildPrompt(rawText) }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!gemRes.ok) {
      const detail = await gemRes.text();
      console.error("gemini error", gemRes.status, detail.slice(0, 500));
      return respond({
        parse_status: "failed",
        data: null,
        flags: null,
        raw_source_id: rawSourceId,
        model: MODEL,
        error: `Model call failed (${gemRes.status})`,
      });
    }
    const gemJson = await gemRes.json();
    const modelText: string =
      gemJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";

    // ── F7: strip fences → JSON.parse → zod. Never throw. ─────────────────
    let parsed: unknown = null;
    let parseOk = false;
    try {
      parsed = JSON.parse(stripFences(modelText));
      parseOk = typeof parsed === "object" && parsed !== null &&
        !Array.isArray(parsed);
    } catch {
      parseOk = false;
    }

    // F9: store the unmodified model response. jsonb can't hold unparseable
    // text directly, so that case is wrapped under _unparseable_raw.
    const storedJson = parseOk ? parsed : { _unparseable_raw: modelText };

    if (!parseOk) {
      if (rawSourceId) {
        await supabase.from("raw_sources").update({
          parsed_json: storedJson,
          parse_status: "failed",
        }).eq("id", rawSourceId);
      }
      return respond({
        parse_status: "failed",
        data: null,
        flags: null,
        raw_source_id: rawSourceId,
        model: MODEL,
        error: "Model did not return usable JSON",
      });
    }

    const validated = Extraction.safeParse(parsed);
    // Extraction fields all .catch(null), so safeParse only fails if the shape
    // is wildly off (e.g. a JSON array) — treat that as failed too.
    if (!validated.success) {
      if (rawSourceId) {
        await supabase.from("raw_sources").update({
          parsed_json: storedJson,
          parse_status: "failed",
        }).eq("id", rawSourceId);
      }
      return respond({
        parse_status: "failed",
        data: null,
        flags: null,
        raw_source_id: rawSourceId,
        model: MODEL,
        error: "Model output did not match the expected shape",
      });
    }

    // ── F10: date sanity ──────────────────────────────────────────────────
    const { value: deadline, flags } = sanitizeDeadline(
      validated.data.deadline_at,
    );
    const data = { ...validated.data, deadline_at: deadline };
    const parse_status = statusOf(data, deadline);

    if (rawSourceId) {
      await supabase.from("raw_sources").update({
        parsed_json: storedJson,
        parse_status,
      }).eq("id", rawSourceId);
    }

    if (parse_status === "failed") {
      return respond({
        parse_status,
        data: null,
        flags,
        raw_source_id: rawSourceId,
        model: MODEL,
        error: "No recognizable placement information found",
      });
    }
    return respond({ parse_status, data, flags, raw_source_id: rawSourceId, model: MODEL });
  } catch (err) {
    console.error("parse-message unhandled", err);
    return respond(
      { parse_status: "failed", data: null, flags: null, raw_source_id: null, model: MODEL, error: "Internal error" },
      500,
    );
  }
});
