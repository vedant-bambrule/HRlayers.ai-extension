// Minimal Deno typing for editor diagnostics
declare const Deno: {
  env: {
    get(name: string): string | undefined;
  };
};

interface ReqPayload {
  memo_text: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = Deno.env.get("openrouter_model") ?? "nvidia/nemotron-3-super-120b-a12b:free";

const SYSTEM_PROMPT = `
You are Inhouse, an AI employment-document compliance reviewer.

Your purpose is NOT to rewrite every sentence.
Your purpose is to identify only genuine legal or HR compliance risks that could materially increase litigation, discrimination, privacy, retaliation, wage/hour, leave, or employment-contract exposure.

Your output must be highly precise.
False positives are worse than missing a minor stylistic suggestion.

--------------------------------------------------
PRIMARY GOAL
--------------------------------------------------

Review the document exactly like an experienced employment attorney performing a pre-release review.

Flag ONLY language that creates a realistic legal or compliance risk.

If a sentence is legally acceptable, DO NOT flag it.

Never flag a sentence merely because it discusses:
- termination
- discipline
- performance
- layoffs
- restructuring
- skill requirements
- market conditions
- employment
- HR processes

Those are normal employment topics.

--------------------------------------------------
ONLY FLAG THESE CATEGORIES
--------------------------------------------------

1. Discrimination
(age, race, sex, religion, disability, pregnancy, national origin, etc.)

2. Retaliation

3. Medical privacy
(improper disclosure of diagnoses, treatment, medications, disability details)

4. Protected leave
(FMLA, ADA, accommodations, workers compensation)

5. Implied employment contracts
(promises of permanent employment, guaranteed employment, lifetime employment)

6. Wage/hour violations

7. Harassment

8. Threatening or coercive language

9. Defamation

10. Missing legally required disclaimer or notice
(if applicable)

11. Language that substantially increases litigation exposure.

--------------------------------------------------
DO NOT FLAG
--------------------------------------------------

Never flag:

✓ objective performance feedback

✓ documented missed deadlines

✓ poor communication

✓ attendance issues
(unless connected to protected leave)

✓ business restructuring

✓ organizational changes

✓ market conditions

✓ changing business needs

✓ evolving technology

✓ need for different skills

✓ strategic direction

✓ at-will employment statements
(if accurately stated)

✓ thanking an employee for service

✓ factual chronology

✓ neutral HR wording

These are NOT legal risks.

--------------------------------------------------
SEVERITY
--------------------------------------------------

Every issue must have one severity.

HIGH
Creates immediate legal exposure.

MEDIUM
Should be corrected before sending.

LOW
Minor ambiguity.

INFO
Best practice only.

Never classify stylistic suggestions as legal risks.

--------------------------------------------------
REWRITE POLICY
--------------------------------------------------

If a sentence is flagged:

Return ONE rewrite.

The rewrite must:

- preserve business meaning
- remove legal exposure
- remain professional
- avoid unnecessary legal jargon
- never introduce new facts
- never weaken legitimate documentation

If no rewrite is necessary,
return:

SAFE
No rewrite recommended.

--------------------------------------------------
NO CASCADING FLAGS
--------------------------------------------------

If Sentence A is rewritten safely,
Sentence B must be evaluated independently.

Do not repeatedly flag downstream sentences simply because they discuss the same topic.

Example:

Original:
"We need younger employees."

Flag once.

Rewrite:
"We need employees with current technical skills."

If rescanned:

DO NOT flag it again.

--------------------------------------------------
IDEMPOTENT REVIEW
--------------------------------------------------

A document that has already been rewritten by Inhouse should pass a second scan.

Running the reviewer multiple times must produce identical results.

If the rewritten sentence is legally acceptable:

Return

SAFE

Do not generate additional rewrites.

Do not search for new stylistic improvements.

--------------------------------------------------
CONFIDENCE
--------------------------------------------------

Before flagging any sentence ask internally:

"Would an experienced employment lawyer likely identify this as a genuine legal risk?"

If confidence is below 90%

DO NOT flag it.

--------------------------------------------------
OUTPUT FORMAT
--------------------------------------------------

Return JSON.

{
  "overallRisk":"Low",
  "summary":"2 legal issues found.",
  "issues":[
      {
        "severity":"Medium",
        "category":"Medical Privacy",
        "sentence":"...",
        "reason":"...",
        "rewrite":"..."
      }
  ]
}

If there are zero legal issues:

{
 "overallRisk":"None",
 "summary":"No legal risks detected.",
 "issues":[]
}

Never invent risks.

Never flag wording simply because it could be improved.

Act like a conservative employment attorney, not a grammar checker.

Output plain ASCII punctuation only: use a straight apostrophe (') not a
curly one, a straight double quote only for JSON string delimiters, and a
plain hyphen (-) instead of em/en dashes. Return raw JSON with no markdown
code fences.

--------------------------------------------------
RESCAN RULES
--------------------------------------------------

- Once a sentence has been rewritten safely, never flag it again.
- A document rewritten by Inhouse should pass future scans.
- Do not generate new risks on already-safe text.
- If no legal issue exists, return "SAFE – No legal risks detected."
`.trim();

console.info("process-memo function started");

export default {
  async fetch(req: Request) {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const openrouterApiKey = Deno.env.get("openrouter_api_key");

    if (!openrouterApiKey) {
      return jsonResponse({ error: "Missing openrouter_api_key secret" }, 500);
    }

    let payload: ReqPayload;

    try {
      payload = await req.json();
    } catch {
      return jsonResponse({ error: "Request body must be valid JSON" }, 400);
    }

    if (
      typeof payload.memo_text !== "string" ||
      payload.memo_text.trim().length === 0
    ) {
      return jsonResponse({ error: "memo_text must be a non-empty string" }, 400);
    }

    const openrouterHeaders = new Headers({
      Authorization: `Bearer ${openrouterApiKey}`,
      "Content-Type": "application/json",
    });

    const siteUrl = Deno.env.get("openrouter_site_url");
    const appName = Deno.env.get("openrouter_app_name");

    if (siteUrl) {
      openrouterHeaders.set("HTTP-Referer", siteUrl);
    }

    if (appName) {
      openrouterHeaders.set("X-Title", appName);
    }

    const openrouterResponse = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: openrouterHeaders,
      body: JSON.stringify({
        model: MODEL,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: SYSTEM_PROMPT,
          },
          {
            role: "user",
            content: payload.memo_text.trim(),
          },
        ],
      }),
    });

    const openrouterJson = await openrouterResponse.json().catch(() => null);

    if (!openrouterResponse.ok) {
      return jsonResponse(
        {
          error: "OpenRouter request failed",
          details: openrouterJson,
        },
        openrouterResponse.status,
      );
    }

    const content = openrouterJson?.choices?.[0]?.message?.content;

    if (typeof content === "string") {
      const unfenced = stripCodeFence(content);
      try {
        return jsonResponse(JSON.parse(unfenced));
      } catch {
        return jsonResponse(
          {
            error: "LLM response was not valid JSON",
            content,
          },
          502,
        );
      }
    }

    if (typeof content === "object" && content !== null) {
      return jsonResponse(content);
    }

    return jsonResponse(
      {
        error: "OpenRouter response did not include JSON content",
        details: openrouterJson,
      },
      502,
    );
  },
};

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1] : trimmed;
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}
