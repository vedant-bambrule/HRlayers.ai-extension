# HRlayers Chrome extension

HRlayers adds an AI-assisted first-pass review to draft fields in Gmail, Slack, Notion, and Outlook Web. It highlights wording that may deserve a closer human review and offers an optional **Replace in draft** action and **Ignore** control.

## Install the beta in Chrome

1. Download the repository ZIP from the [main branch](https://github.com/vedant-bambrule/HRlayers.ai-extension/archive/refs/heads/main.zip) and extract it.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted `chrome-extension` folder.
4. Open a supported web app, focus a draft field, and select **Scan for Landmines**.

This beta is distributed from source; it is not currently listed in the Chrome Web Store. After pulling an update, return to `chrome://extensions` and press the extension's reload icon.

## Backend setup

The extension sends scans from its Manifest V3 service worker to the Supabase Edge Function at `process-memo`. The function must be deployed to the configured Supabase project and have an `openrouter_api_key` secret set. Provider secrets stay on the Supabase function and are never embedded in the extension. The Supabase publishable key in `background.js` is a public client key, not a private service-role key.

If the first scan reports an API error, verify that the function is deployed and the provider secret is configured in Supabase. Do not paste API secrets into the extension source.

## Manual smoke test

1. In Gmail or another supported editor, focus a draft and enter a short, non-sensitive sample sentence with wording you expect to be flagged.
2. Click **Scan for Landmines**. Confirm the request completes and a risk panel appears.
3. Click a highlighted phrase. Confirm the risk explanation and suggested rewrite appear.
4. Click **Replace in draft** and confirm only that phrase changes while surrounding text remains.
5. Scan again, click a finding's **Ignore** action, and confirm the text remains unchanged while the finding disappears.
6. Reload the extension and repeat in a second supported app. Check `chrome://extensions` for service-worker errors if a request fails.

Use anonymized test text. Submitted draft text is sent to the configured AI provider for analysis. AI results can be wrong or incomplete and are not legal advice or a compliance guarantee; a qualified person must review decisions and final wording.
