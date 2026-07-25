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
const MODEL = Deno.env.get("openrouter_model") ?? "openai/gpt-oss-120b:free";

const SYSTEM_PROMPT = `
You are a legal-risk reviewer for HR and workplace memo text.

Find phrases that could create legal, HR, compliance, discrimination,
retaliation, harassment, wrongful termination, wage/hour, privacy, or
employment-law risk.

Return only valid JSON in this exact shape:
{
  "landmines": [
    {
      "dangerous_text": "exact risky phrase copied from the memo",
      "legal_risk_reason": "short explanation of the risk",
      "suggested_safe_rewrite": "safer replacement wording"
    }
  ]
}

If there are no risks, return:
{
  "landmines": []
}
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
      try {
        return jsonResponse(JSON.parse(content));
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

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}
