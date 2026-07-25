# HR Layers Landmine Scanner

Chrome extension that adds a floating **Scan for Landmines** button to active textareas, sends the textarea text to a Supabase Edge Function, and marks risky phrases with a red wavy underline.

## Setup

1. Open `content.js`.
2. Confirm `SUPABASE_EDGE_FUNCTION_URL` is set to `https://qpssuuyaposkzzvgxwha.functions.supabase.co/process-memo`.
3. In Chrome, open `chrome://extensions`.
4. Enable **Developer mode**.
5. Click **Load unpacked** and select this `chrome-extension` folder.

## Expected JSON

The highlighter supports an array directly or an object with `landmines`, `risks`, or `dangerous_text`.

Best response shape:

```json
{
  "landmines": [
    {
      "dangerous_text": "problematic phrase from the memo",
      "start_index": 42,
      "end_index": 69,
      "legal_risk_reason": "Why this phrase creates risk.",
      "suggested_safe_rewrite": "Safer replacement wording."
    }
  ]
}
```

`start_index` and `end_index` are optional, but including them makes highlighting more accurate when the same phrase appears more than once.
