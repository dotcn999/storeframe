/**
 * Storeframe browser SDK for custom HTML/CSS App Store creative templates.
 * Served at `/src/sdk.js` by the Storeframe local server.
 */

export function pickLocale(val, locale, fallbackLocale = "en-US") {
  if (val == null) return "";
  if (typeof val === "string" || typeof val === "number") return String(val);
  if (typeof val === "object") {
    return String(
      val[locale] ?? val[fallbackLocale] ?? Object.values(val)[0] ?? "",
    );
  }
  return "";
}

export async function getStoreframeContext() {
  const params = new URLSearchParams(location.search);
  const exportId = params.get("export");
  const safezone = params.get("safezone") === "1";
  const theme = params.get("theme");

  const config = await fetch("/api/config.json").then((r) => {
    if (!r.ok) throw new Error("Failed to load /api/config.json");
    return r.json();
  });

  const locales = Array.isArray(config.locales) && config.locales.length > 0
    ? config.locales
    : ["zh-CN"];
  const fallbackLocale = locales[0];
  let locale = params.get("locale") || fallbackLocale;
  if (!locales.includes(locale)) locale = fallbackLocale;

  return {
    config,
    locale,
    locales,
    exportId,
    safezone,
    theme,
    pick: (val, loc = locale) => pickLocale(val, loc, fallbackLocale),
    rawUrl: (screen, loc = locale) =>
      `/raw/${encodeURIComponent(loc)}/${encodeURIComponent(screen)}`,
    brandIconUrl: config.brand?.iconPath ? "/brand-icon" : null,
  };
}

let exportStyleInjected = false;

/**
 * Isolate a single `[data-export-id="<exportId>"]` artboard at `(0, 0)` with zero
 * Studio chrome when rendered by Playwright (`?export=<id>`).
 */
export function applyExportMode(exportId) {
  if (!exportId) return false;
  if (!exportStyleInjected) {
    const style = document.createElement("style");
    style.id = "storeframe-export-style";
    style.textContent = `
      body.sf-export-mode {
        margin: 0 !important;
        padding: 0 !important;
        background: transparent !important;
        overflow: clip !important;
      }
      body.sf-export-mode [data-sf-chrome] {
        display: none !important;
      }
      body.sf-export-mode .sf-export-hidden {
        display: none !important;
      }
      body.sf-export-mode .sf-export-ancestor {
        display: block !important;
        position: static !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        border-radius: 0 !important;
        background: transparent !important;
        box-shadow: none !important;
        max-inline-size: none !important;
        inline-size: auto !important;
        block-size: auto !important;
        transform: none !important;
        container-type: normal !important;
        aspect-ratio: auto !important;
      }
      body.sf-export-mode .sf-export-target {
        display: block !important;
        position: static !important;
        margin: 0 !important;
        border: none !important;
        border-radius: 0 !important;
        box-shadow: none !important;
        transform: none !important;
        container-type: normal !important;
        aspect-ratio: auto !important;
      }
      body.sf-export-mode .sf-export-target > .slot-scaler {
        position: static !important;
        transform: none !important;
      }
      body.sf-export-mode .safezone-overlay {
        display: none !important;
      }
    `;
    document.head.appendChild(style);
    exportStyleInjected = true;
  }

  document.body.classList.add("sf-export-mode");
  const target = document.querySelector(`[data-export-id="${CSS.escape(exportId)}"]`);
  if (!target) return false;

  // Hide all siblings along the ancestor chain up to <body>
  let cur = target;
  while (cur && cur !== document.body) {
    const parent = cur.parentElement;
    if (!parent) break;
    for (const child of parent.children) {
      if (child !== cur) {
        child.classList.add("sf-export-hidden");
      }
    }
    if (parent !== document.body) {
      parent.classList.add("sf-export-ancestor");
    }
    cur = parent;
  }
  target.classList.add("sf-export-target");
  applyExportFit(target);
  return true;
}

/**
 * Scale the export target's `.slot-scaler` uniformly so the artboard covers the
 * CSS-pixel box (`fitW × fitH`) requested by the renderer, producing exact
 * App Store Connect device sizes (e.g. 1206 × 2622 for iPhone 6.3").
 */
function applyExportFit(target) {
  const params = new URLSearchParams(location.search);
  const fitW = Number(params.get("fitW"));
  const fitH = Number(params.get("fitH"));
  if (!Number.isFinite(fitW) || !Number.isFinite(fitH) || fitW <= 0 || fitH <= 0) return;
  const scaler = target.querySelector(".slot-scaler") || target.firstElementChild || target;
  const baseW = Number(target.dataset.baseW) || 660;
  const scale = Math.max(fitW / baseW, fitH / 1434);
  scaler.style.setProperty("transform-origin", "top left", "important");
  scaler.style.setProperty("transform", `scale(${scale})`, "important");
}

let resizeBound = false;

export function scaleStudioSlots() {
  if (document.body.classList.contains("sf-export-mode") ||
      document.body.classList.contains("export-mode")) {
    return;
  }
  document.querySelectorAll("[data-base-w]").forEach((slot) => {
    const baseW = Number(slot.dataset.baseW);
    const scaler = slot.querySelector(".slot-scaler");
    if (!scaler || !baseW) return;
    scaler.style.transform = `scale(${slot.clientWidth / baseW})`;
  });
  if (!resizeBound) {
    window.addEventListener("resize", scaleStudioSlots);
    resizeBound = true;
  }
}

export async function markReady() {
  await document.fonts.ready;
  const imgs = [...document.querySelectorAll("img")];
  await Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise((res) => {
            img.addEventListener("load", res, { once: true });
            img.addEventListener("error", res, { once: true });
          }),
    ),
  );
  scaleStudioSlots();
  window.__STOREFRAME_READY__ = true;
}
