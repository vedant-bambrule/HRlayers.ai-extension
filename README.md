# HRlayers.ai Chrome Extension

A Chrome extension that flags legally risky language in HR documents — directly inside Gmail, Slack, Notion, and Outlook Web — before they're sent.

## What it does

Paste or draft a termination letter, PIP, or performance review. HRlayers highlights risky phrases inline, cites the exact law being violated (ADEA, ADA, FMLA, EEOC), and generates a compliant rewrite — in real time, without leaving the tab.

## Architecture


Chrome Content Script (injected into Gmail / Slack / Notion / Outlook Web)
↓ captures document text
Supabase Edge Function: /functions/process-memo
↓ structured prompt → OpenAI / Claude API
↓ returns typed JSON schema: { risks[], citations[], rewrite }
Content Script renders red-line overlay in the browser



## Tech Stack

- **Chrome Extension** — Manifest V3, content scripts, background service worker
- **Supabase Edge Functions** — serverless backend (`process-memo`)
- **OpenAI / Anthropic Claude API** — structured prompting with forced JSON schema output
- **Platforms supported** — Gmail, Slack, Notion, Outlook Web

## Key Design Decision

The LLM layer uses a strict output schema — not open-ended chat. The model returns a typed JSON object every time: risk classifications, cited laws, and a compliant rewrite. This is what makes the extension reliable in production rather than just a demo.

## Setup

1. Clone the repo
2. Add your Supabase project URL and anon key to the extension config
3. Deploy `supabase/functions/process-memo` to your Supabase project
4. Add your OpenAI or Anthropic API key to the Edge Function environment
5. Load `chrome-extension/` as an unpacked extension in Chrome (`chrome://extensions` → Developer mode → Load unpacked)

## Live Product

→ [legal-landmines-protection-for-hr.vercel.app](https://legal-landmines-protection-for-hr.vercel.app)

## Author

Built solo by [Vedant Bambrule](https://github.com/vedant-bambrule)  
B.Tech IT · MGM University · Open to Global Remote
