const SUPABASE_EDGE_FUNCTION_URL = "https://qpssuuyaposkzzvgxwha.functions.supabase.co/process-memo";
const SUPABASE_EDGE_FUNCTION_URL_ALT = "https://qpssuuyaposkzzvgxwha.supabase.co/functions/v1/process-memo";
// Optional: set this if your Supabase function is not public and requires an anon key.
// Uses the project's publishable key — the legacy JWT-format anon key is rejected
// by the gateway on this project (returns 401 INVALID_CREDENTIALS).
const SUPABASE_ANON_KEY = "sb_publishable_xIq_B-qlzdyy8sXo5phy1A_0-obhFKW";

let activeTextarea = null;
let scanButton = null;
let tooltip = null;
let panel = null;
let overlay = null;
let overlayBackdrop = null;
let latestRisks = [];
let pinnedRisk = null;
let isApplyingRewrite = false;

init();

function init() {
  scanButton = document.createElement("button");
  scanButton.type = "button";
  scanButton.className = "hrl-scan-button";
  scanButton.textContent = "Scan for Landmines";
  scanButton.addEventListener("mousedown", (event) => event.preventDefault());
  scanButton.addEventListener("click", scanActiveTextarea);

  tooltip = document.createElement("div");
  tooltip.className = "hrl-risk-tooltip";
  tooltip.addEventListener("mouseleave", () => {
    if (!pinnedRisk) {
      hideTooltip();
    }
  });

  panel = document.createElement("div");
  panel.className = "hrl-panel";

  document.documentElement.append(scanButton, tooltip, panel);

  document.addEventListener("focusin", handleFocusIn, true);
  document.addEventListener("click", handlePossibleTextareaInteraction, true);
  document.addEventListener("click", handleDocumentClickForTooltip, true);
  document.addEventListener("keyup", handlePossibleTextareaInteraction, true);
  document.addEventListener("keydown", handleDocumentKeydown, true);
  document.addEventListener("focusout", handleFocusOut, true);
  document.addEventListener("scroll", syncUi, true);
  window.addEventListener("resize", syncUi);

  window.setInterval(() => {
    if (isSupportedTextarea(document.activeElement)) {
      setActiveTextarea(document.activeElement);
    }
  }, 800);
}

function handleFocusIn(event) {
  if (!isSupportedTextarea(event.target)) {
    return;
  }

  setActiveTextarea(event.target);
}

function handlePossibleTextareaInteraction(event) {
  if (!isSupportedTextarea(event.target)) {
    return;
  }

  setActiveTextarea(event.target);
}

function handleDocumentClickForTooltip(event) {
  if (!pinnedRisk) {
    return;
  }

  if (tooltip.contains(event.target) || event.target?.classList?.contains("hrl-risk-mark")) {
    return;
  }

  unpinTooltip();
}

function handleDocumentKeydown(event) {
  if (event.key === "Escape" && pinnedRisk) {
    unpinTooltip();
  }
}

function setActiveTextarea(textarea) {
  if (activeTextarea !== textarea) {
    unpinTooltip();
    hidePanel();
    latestRisks = [];
  }

  activeTextarea = textarea;
  ensureOverlay();
  attachTextareaListeners(activeTextarea);
  syncUi();
}

function handleFocusOut(event) {
  if (event.target !== activeTextarea) {
    return;
  }

  window.setTimeout(() => {
    if (document.activeElement !== activeTextarea && !panel.contains(document.activeElement)) {
      hideScanButton();
      unpinTooltip();
    }
  }, 120);
}

function attachTextareaListeners(textarea) {
  if (textarea.dataset.hrlListenersAttached === "true") {
    return;
  }

  textarea.dataset.hrlListenersAttached = "true";
  textarea.addEventListener("input", () => {
    if (isApplyingRewrite) {
      // Our own applyRewrite() already updated latestRisks/highlights precisely;
      // this input event is just the synthetic one it dispatched.
      isApplyingRewrite = false;
      return;
    }

    latestRisks = [];
    unpinTooltip();
    hidePanel();
    renderHighlights();
    syncUi();
  });
  textarea.addEventListener("scroll", syncOverlayScroll);
}

async function scanActiveTextarea() {
  if (!activeTextarea || scanButton.disabled) {
    return;
  }

  const memoText = activeTextarea.value.trim();

  if (!memoText) {
    showButtonMessage("Nothing to scan", 1200);
    return;
  }

  scanButton.disabled = true;
  scanButton.textContent = "Scanning...";
  hidePanel();
  unpinTooltip();

  try {
    const headers = {
      "Content-Type": "application/json",
      "Accept": "application/json",
    };

    if (SUPABASE_ANON_KEY) {
      headers["apikey"] = SUPABASE_ANON_KEY;
      headers["Authorization"] = `Bearer ${SUPABASE_ANON_KEY}`;
    }

    console.debug("[HR Layers] Supabase request", {
      url: SUPABASE_EDGE_FUNCTION_URL,
      usesAuth: Boolean(SUPABASE_ANON_KEY),
    });

    let response = await fetch(SUPABASE_EDGE_FUNCTION_URL, {
      method: "POST",
      mode: "cors",
      cache: "no-cache",
      headers,
      body: JSON.stringify({ memo_text: memoText }),
    });

    if (response.status === 401 && SUPABASE_EDGE_FUNCTION_URL_ALT) {
      console.debug("[HR Layers] Retrying with alternate Supabase function host");
      response = await fetch(SUPABASE_EDGE_FUNCTION_URL_ALT, {
        method: "POST",
        mode: "cors",
        cache: "no-cache",
        headers,
        body: JSON.stringify({ memo_text: memoText }),
      });
    }

    const bodyText = await response.text().catch(() => null);
    let result = null;

    if (bodyText) {
      try {
        result = JSON.parse(bodyText);
      } catch {
        result = null;
      }
    }

    console.debug("[HR Layers] Supabase response", {
      status: response.status,
      ok: response.ok,
      result,
      bodyText,
    });

    if (!response.ok) {
      const errorDetail = result?.error ?? bodyText ?? "Unknown error";
      throw new Error(`HTTP ${response.status}: ${errorDetail}`);
    }

    latestRisks = normalizeRisks(result, activeTextarea.value);
    renderHighlights();

    if (latestRisks.length) {
      renderPanel();
      showPanel();
    } else {
      renderSafePanel();
      showPanel();
      window.setTimeout(hidePanel, 3500);
    }
  } catch (error) {
    console.error("[HR Layers] Landmine scan failed:", error);
    showButtonMessage(`Scan failed: ${error?.message ?? "unknown error"}`, 3000);
  } finally {
    scanButton.disabled = false;
    scanButton.textContent = "Scan for Landmines";
    syncUi();
  }
}

function normalizeRisks(result, sourceText) {
  const candidates = getRiskCandidates(result);

  if (!Array.isArray(candidates)) {
    return [];
  }

  return candidates
    .map((item) => {
      const dangerousText =
        item.dangerous_text ||
        item.sentence ||
        item.text ||
        item.risky_text ||
        item.phrase ||
        "";
      const startFromApi = Number.isInteger(item.start_index) ? item.start_index : null;
      const endFromApi = Number.isInteger(item.end_index) ? item.end_index : null;
      const start =
        startFromApi !== null && endFromApi !== null
          ? startFromApi
          : sourceText.indexOf(dangerousText);
      const end =
        startFromApi !== null && endFromApi !== null
          ? endFromApi
          : start + dangerousText.length;

      const rawRewrite =
        item.suggested_safe_rewrite || item.safe_rewrite || item.suggestion || item.rewrite || "";
      const suggestedSafeRewrite = /^safe\b/i.test(rawRewrite.trim()) ? "" : rawRewrite;

      return {
        start,
        end,
        dangerousText,
        legalRiskReason: item.legal_risk_reason || item.reason || "",
        suggestedSafeRewrite,
        severity: item.severity || "",
        category: item.category || "",
      };
    })
    .filter((item) => item.start >= 0 && item.end > item.start && item.end <= sourceText.length)
    .sort((a, b) => a.start - b.start);
}

function getRiskCandidates(result) {
  if (Array.isArray(result)) {
    return result;
  }

  if (Array.isArray(result?.issues)) {
    return result.issues;
  }

  if (Array.isArray(result?.landmines)) {
    return result.landmines;
  }

  if (Array.isArray(result?.risks)) {
    return result.risks;
  }

  if (Array.isArray(result?.dangerous_text)) {
    return result.dangerous_text;
  }

  if (typeof result?.dangerous_text === "string") {
    return [result];
  }

  return [];
}

function ensureOverlay() {
  if (overlay) {
    return;
  }

  overlay = document.createElement("div");
  overlay.className = "hrl-highlight-wrap";

  overlayBackdrop = document.createElement("div");
  overlayBackdrop.className = "hrl-highlight-backdrop";

  overlay.append(overlayBackdrop);
  document.documentElement.append(overlay);
}

function renderHighlights() {
  if (!activeTextarea || !overlayBackdrop) {
    return;
  }

  const sourceText = activeTextarea.value;
  overlayBackdrop.replaceChildren();

  let cursor = 0;
  for (const risk of latestRisks) {
    if (risk.start < cursor) {
      continue;
    }

    overlayBackdrop.append(document.createTextNode(sourceText.slice(cursor, risk.start)));

    const mark = document.createElement("span");
    mark.className = "hrl-risk-mark";
    mark.textContent = sourceText.slice(risk.start, risk.end);
    mark.addEventListener("mouseenter", (event) => {
      if (pinnedRisk) {
        return;
      }
      showRiskTooltip(risk, { clientX: event.clientX, clientY: event.clientY });
    });
    mark.addEventListener("mousemove", (event) => {
      if (pinnedRisk) {
        return;
      }
      positionTooltip(event.clientX, event.clientY);
    });
    mark.addEventListener("mouseleave", () => {
      if (pinnedRisk) {
        return;
      }
      hideTooltip();
    });
    mark.addEventListener("click", (event) => {
      event.stopPropagation();
      pinnedRisk = risk;
      showRiskTooltip(risk, { pinned: true, anchorRect: mark.getBoundingClientRect() });
    });
    overlayBackdrop.append(mark);

    cursor = risk.end;
  }

  overlayBackdrop.append(document.createTextNode(sourceText.slice(cursor) || " "));
  syncOverlayStyle();
  syncOverlayScroll();
}

function syncUi() {
  if (!activeTextarea || !document.documentElement.contains(activeTextarea)) {
    hideScanButton();
    if (overlay) {
      overlay.style.display = "none";
    }
    return;
  }

  positionScanButton();
  syncOverlayStyle();
  syncOverlayScroll();
}

function syncOverlayStyle() {
  if (!activeTextarea || !overlay || !overlayBackdrop) {
    return;
  }

  const rect = activeTextarea.getBoundingClientRect();
  const computedStyle = window.getComputedStyle(activeTextarea);

  overlay.style.display = latestRisks.length ? "block" : "none";
  overlay.style.left = `${rect.left + window.scrollX}px`;
  overlay.style.top = `${rect.top + window.scrollY}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;

  overlayBackdrop.style.width = `${activeTextarea.scrollWidth}px`;
  overlayBackdrop.style.minHeight = `${activeTextarea.scrollHeight}px`;
  overlayBackdrop.style.padding = computedStyle.padding;
  overlayBackdrop.style.border = computedStyle.border;
  overlayBackdrop.style.font = computedStyle.font;
  overlayBackdrop.style.letterSpacing = computedStyle.letterSpacing;
  overlayBackdrop.style.lineHeight = computedStyle.lineHeight;
  overlayBackdrop.style.textAlign = computedStyle.textAlign;
}

function syncOverlayScroll() {
  if (!activeTextarea || !overlayBackdrop) {
    return;
  }

  overlayBackdrop.style.transform = `translate(${-activeTextarea.scrollLeft}px, ${-activeTextarea.scrollTop}px)`;
}

function positionScanButton() {
  const rect = activeTextarea.getBoundingClientRect();
  scanButton.style.display = "inline-flex";
  scanButton.classList.remove("hrl-fallback-position");

  const buttonWidth = scanButton.offsetWidth || 150;
  const top = rect.top > 48 ? rect.top - 8 : rect.bottom + 42;
  const left = Math.min(
    window.innerWidth - buttonWidth - 8,
    Math.max(8, rect.right - buttonWidth),
  );

  const rectIsVisible =
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth;

  if (!rectIsVisible) {
    scanButton.classList.add("hrl-fallback-position");
    return;
  }

  scanButton.style.top = `${Math.max(48, top)}px`;
  scanButton.style.left = `${left}px`;
}

function showRiskTooltip(risk, { pinned = false, anchorRect = null, clientX, clientY } = {}) {
  const actions = document.createElement("div");
  actions.className = "hrl-tooltip-actions";

  const insertBtn = document.createElement("button");
  insertBtn.type = "button";
  insertBtn.className = "hrl-tooltip-btn hrl-tooltip-btn-primary";
  insertBtn.textContent = "Insert rewrite";
  insertBtn.disabled = !risk.suggestedSafeRewrite;
  insertBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    unpinTooltip();
    applyRewrite(risk);
  });

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "hrl-tooltip-btn";
  copyBtn.textContent = "Copy";
  copyBtn.disabled = !risk.suggestedSafeRewrite;
  copyBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    copySafeRewrite(risk, copyBtn);
  });

  actions.append(insertBtn, copyBtn);

  const children = [
    label("Legal risk"),
    text(risk.legalRiskReason || "No reason provided."),
    label("Suggested rewrite"),
    text(risk.suggestedSafeRewrite || "No rewrite provided."),
    actions,
  ];

  if (pinned) {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "hrl-tooltip-close";
    closeBtn.textContent = "×";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      unpinTooltip();
    });
    children.unshift(closeBtn);
  }

  tooltip.replaceChildren(...children);
  tooltip.classList.toggle("hrl-risk-tooltip-pinned", pinned);
  tooltip.style.display = "block";

  if (pinned && anchorRect) {
    positionTooltipNear(anchorRect);
  } else if (clientX != null && clientY != null) {
    positionTooltip(clientX, clientY);
  }
}

// Replaces risk.dangerousText with risk.suggestedSafeRewrite in the textarea,
// then shifts every remaining risk that comes after it by the resulting
// length delta so their highlighted positions stay correct. This lets the
// panel resolve issues one at a time (or all at once) without losing track
// of the others, instead of wiping every highlight on any edit.
function applyRewrite(risk) {
  if (!activeTextarea || !risk.suggestedSafeRewrite) {
    return;
  }

  const nativeValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    "value",
  )?.set;

  const value = activeTextarea.value;
  const newValue = value.slice(0, risk.start) + risk.suggestedSafeRewrite + value.slice(risk.end);
  const delta = risk.suggestedSafeRewrite.length - (risk.end - risk.start);
  const cursorPos = risk.start + risk.suggestedSafeRewrite.length;

  isApplyingRewrite = true;

  if (nativeValueSetter) {
    nativeValueSetter.call(activeTextarea, newValue);
  } else {
    activeTextarea.value = newValue;
  }

  activeTextarea.focus();
  activeTextarea.setSelectionRange(cursorPos, cursorPos);
  activeTextarea.dispatchEvent(new Event("input", { bubbles: true }));

  latestRisks = latestRisks
    .filter((r) => r !== risk)
    .map((r) => (r.start >= risk.end ? { ...r, start: r.start + delta, end: r.end + delta } : r));

  renderHighlights();
  syncUi();
  renderPanel();

  if (!latestRisks.length) {
    hidePanel();
    showButtonMessage("All landmines resolved", 1800);
  }
}

function ignoreRisk(risk) {
  latestRisks = latestRisks.filter((r) => r !== risk);
  renderHighlights();
  renderPanel();

  if (!latestRisks.length) {
    hidePanel();
  }
}

function acceptAllRewrites() {
  // Re-reads latestRisks on every iteration since applyRewrite mutates it
  // (including shifting positions), so this always operates on current data.
  let next = latestRisks.find((r) => r.suggestedSafeRewrite);
  while (next) {
    applyRewrite(next);
    next = latestRisks.find((r) => r.suggestedSafeRewrite);
  }
}

async function copySafeRewrite(risk, buttonEl) {
  if (!risk.suggestedSafeRewrite) {
    return;
  }

  try {
    await navigator.clipboard.writeText(risk.suggestedSafeRewrite);
    flashButtonLabel(buttonEl, "Copied!");
  } catch (error) {
    console.error("[HR Layers] Copy failed:", error);
    flashButtonLabel(buttonEl, "Copy failed");
  }
}

function flashButtonLabel(buttonEl, message) {
  const original = buttonEl.textContent;
  buttonEl.textContent = message;
  window.setTimeout(() => {
    buttonEl.textContent = original;
  }, 1200);
}

function positionTooltip(clientX, clientY) {
  const x = Math.min(clientX + 12, window.innerWidth - tooltip.offsetWidth - 8);
  const y = Math.min(clientY + 14, window.innerHeight - tooltip.offsetHeight - 8);

  tooltip.style.left = `${Math.max(8, x) + window.scrollX}px`;
  tooltip.style.top = `${Math.max(8, y) + window.scrollY}px`;
}

function positionTooltipNear(anchorRect) {
  const width = tooltip.offsetWidth;
  const height = tooltip.offsetHeight;

  const x = Math.min(anchorRect.left, window.innerWidth - width - 8);
  const fitsBelow = anchorRect.bottom + 8 + height <= window.innerHeight;
  const y = fitsBelow ? anchorRect.bottom + 8 : Math.max(8, anchorRect.top - height - 8);

  tooltip.style.left = `${Math.max(8, x) + window.scrollX}px`;
  tooltip.style.top = `${Math.max(8, y) + window.scrollY}px`;
}

function unpinTooltip() {
  pinnedRisk = null;
  hideTooltip();
}

function label(value) {
  const element = document.createElement("strong");
  element.textContent = value;
  return element;
}

function text(value) {
  const element = document.createElement("div");
  element.textContent = value;
  return element;
}

function hideScanButton() {
  scanButton.style.display = "none";
}

function hideTooltip() {
  tooltip.style.display = "none";
  tooltip.classList.remove("hrl-risk-tooltip-pinned");
}

// --- Review panel: lists every flagged sentence at once, with Insert/Ignore
// per item and an Accept all shortcut. Closes itself once the list is empty.

function renderSafePanel() {
  panel.classList.add("hrl-panel-safe");
  panel.replaceChildren();

  const header = document.createElement("div");
  header.className = "hrl-panel-header";

  const title = document.createElement("div");
  title.className = "hrl-panel-title hrl-panel-title-safe";
  title.textContent = "Legal Risk Review";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "hrl-panel-close";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.addEventListener("click", hidePanel);

  header.append(title, closeBtn);

  const body = document.createElement("div");
  body.className = "hrl-panel-safe-body";

  const icon = document.createElement("div");
  icon.className = "hrl-panel-safe-icon";
  icon.textContent = "✓";

  const message = document.createElement("div");
  message.className = "hrl-panel-safe-message";
  message.textContent = "This memo looks safe — no legal risks detected.";

  body.append(icon, message);
  panel.append(header, body);
}

function renderPanel() {
  panel.classList.remove("hrl-panel-safe");
  panel.replaceChildren();

  const header = document.createElement("div");
  header.className = "hrl-panel-header";

  const title = document.createElement("div");
  title.className = "hrl-panel-title";
  title.textContent = "Legal Risk Review";

  const count = document.createElement("span");
  count.className = "hrl-panel-count";
  count.textContent = String(latestRisks.length);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "hrl-panel-close";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.addEventListener("click", hidePanel);

  header.append(title, count, closeBtn);

  const summary = document.createElement("div");
  summary.className = "hrl-panel-summary";

  const summaryText = document.createElement("span");
  const plural = latestRisks.length === 1 ? "line" : "lines";
  summaryText.textContent = `${latestRisks.length} risky ${plural} found`;

  const acceptAllBtn = document.createElement("button");
  acceptAllBtn.type = "button";
  acceptAllBtn.className = "hrl-panel-accept-all";
  acceptAllBtn.textContent = "Accept all";
  acceptAllBtn.disabled = !latestRisks.some((r) => r.suggestedSafeRewrite);
  acceptAllBtn.addEventListener("click", acceptAllRewrites);

  summary.append(summaryText, acceptAllBtn);

  const list = document.createElement("div");
  list.className = "hrl-panel-list";

  for (const risk of latestRisks) {
    list.append(buildPanelItem(risk));
  }

  panel.append(header, summary, list);
}

function buildPanelItem(risk) {
  const item = document.createElement("div");
  item.className = "hrl-panel-item";

  if (risk.severity || risk.category) {
    const chips = document.createElement("div");
    chips.className = "hrl-panel-chips";

    if (risk.severity) {
      const chip = document.createElement("span");
      chip.className = `hrl-chip hrl-chip-${risk.severity.toLowerCase()}`;
      chip.textContent = risk.severity;
      chips.append(chip);
    }

    if (risk.category) {
      const chip = document.createElement("span");
      chip.className = "hrl-chip hrl-chip-category";
      chip.textContent = risk.category;
      chips.append(chip);
    }

    item.append(chips);
  }

  const sentence = document.createElement("div");
  sentence.className = "hrl-panel-sentence";
  sentence.textContent = risk.dangerousText;
  item.append(sentence);

  if (risk.legalRiskReason) {
    const reason = document.createElement("div");
    reason.className = "hrl-panel-reason";
    reason.textContent = risk.legalRiskReason;
    item.append(reason);
  }

  if (risk.suggestedSafeRewrite) {
    const rewrite = document.createElement("div");
    rewrite.className = "hrl-panel-rewrite";
    rewrite.textContent = risk.suggestedSafeRewrite;
    item.append(rewrite);
  }

  const actions = document.createElement("div");
  actions.className = "hrl-panel-item-actions";

  const insertBtn = document.createElement("button");
  insertBtn.type = "button";
  insertBtn.className = "hrl-tooltip-btn hrl-tooltip-btn-primary";
  insertBtn.textContent = "Insert";
  insertBtn.disabled = !risk.suggestedSafeRewrite;
  insertBtn.addEventListener("click", () => applyRewrite(risk));

  const ignoreBtn = document.createElement("button");
  ignoreBtn.type = "button";
  ignoreBtn.className = "hrl-tooltip-btn";
  ignoreBtn.textContent = "Ignore";
  ignoreBtn.addEventListener("click", () => ignoreRisk(risk));

  actions.append(insertBtn, ignoreBtn);
  item.append(actions);

  return item;
}

function showPanel() {
  panel.style.display = "flex";
  positionPanel();
}

function hidePanel() {
  if (panel) {
    panel.style.display = "none";
  }
}

function positionPanel() {
  panel.style.top = "80px";
  panel.style.right = "20px";
}

function showButtonMessage(message, duration) {
  const originalText = scanButton.textContent;
  scanButton.textContent = message;

  window.setTimeout(() => {
    scanButton.textContent = originalText === "Scanning..." ? "Scan for Landmines" : originalText;
  }, duration);
}

function isSupportedTextarea(target) {
  return target instanceof HTMLTextAreaElement && !target.readOnly && !target.disabled;
}
