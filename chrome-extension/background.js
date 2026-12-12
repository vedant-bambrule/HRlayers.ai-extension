const FUNCTION_URL = "https://qpssuuyaposkzzvgxwha.functions.supabase.co/process-memo";
const FUNCTION_URL_ALT = "https://qpssuuyaposkzzvgxwha.supabase.co/functions/v1/process-memo";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_xIq_B-qlzdyy8sXo5phy1A_0-obhFKW";

const SUPPORTED_HOSTS = new Set(["mail.google.com", "app.slack.com", "notion.so", "outlook.office.com", "outlook.live.com"]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "HRLAYERS_SCAN") return false;
  try {
    const host = new URL(sender.url).hostname;
    const isSupported = SUPPORTED_HOSTS.has(host) || host.endsWith(".slack.com") || host.endsWith(".notion.so") || host.endsWith(".notion.site");
    if (!isSupported) return false;
  } catch { return false; }

  scanMemo(message.memoText)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => sendResponse({ ok: false, error: error.message || "Scan failed." }));
  return true;
});

async function scanMemo(memoText) {
  if (typeof memoText !== "string" || !memoText.trim()) {
    throw new Error("Add draft text before scanning.");
  }
  if (memoText.length > 20000) {
    throw new Error("Keep drafts under 20,000 characters.");
  }

  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "apikey": SUPABASE_PUBLISHABLE_KEY,
    "Authorization": `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
  };

  let response = await fetch(FUNCTION_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ memo_text: memoText }),
  });
  if (response.status === 401) {
    response = await fetch(FUNCTION_URL_ALT, {
      method: "POST",
      headers,
      body: JSON.stringify({ memo_text: memoText }),
    });
  }

  const bodyText = await response.text();
  let result;
  try { result = bodyText ? JSON.parse(bodyText) : {}; }
  catch { throw new Error("The scanner returned an unreadable response. Try again."); }
  if (!response.ok) {
    throw new Error(result?.error || `Scanner request failed (${response.status}).`);
  }
  return result;
}
