import { PRESET_KEYS, resolveThemeTokens, THEME_PRESETS } from "./themes.js";
import { createEditor } from "./editor.js";

function esc(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function pick(val, locale, fallbackLocale = "en-US") {
  if (val == null) return "";
  if (typeof val === "string" || typeof val === "number") return String(val);
  if (typeof val === "object") {
    return String(
      val[locale] ?? val[fallbackLocale] ?? Object.values(val)[0] ?? "",
    );
  }
  return "";
}

/** Visual-editor hooks: draggable block id / editable text path. */
const mv = (id) => ` data-sf-move="${esc(id)}"`;
const tx = (path, isGlobal = false) =>
  ` data-sf-text="${esc(path)}"${isGlobal ? ' data-sf-scope="global"' : ""}`;

function applyTheme(presetName, customTokens = {}) {
  const { tokens } = resolveThemeTokens(presetName, customTokens);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(tokens)) {
    root.style.setProperty(k, v);
  }
}

function brandMarkHtml(config, sizePx = 42) {
  if (config.brand?.iconPath) {
    return `<img class="brand-logo-img" src="/brand-icon" alt="App icon" />`;
  }
  if (config.brand?.iconSvg) {
    return config.brand.iconSvg;
  }
  return `<svg width="${sizePx}" height="${sizePx}" viewBox="0 0 28 28" fill="none">
    <path d="M5 14h4l3-7 3.5 14 3-7H23" stroke="#FFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>`;
}

function phoneBezel(screenSrc, cls, lightFrame = false, moveId = "") {
  return `<div class="phone ${lightFrame ? "light-frame " : ""}${cls}" data-sf-device${
    moveId ? mv(moveId) : ""
  }>
    <div class="phone-inner" data-sf-device-screen>
      <div class="dynamic-island"></div>
      <img src="${esc(screenSrc)}" alt="" />
      <div class="phone-glare"></div>
    </div>
  </div>`;
}

function rawSrc(locale, filename) {
  return `/raw/${encodeURIComponent(locale)}/${encodeURIComponent(filename)}`;
}

function renderSlide(slide, locale, fallbackLocale) {
  const t = (v) => esc(pick(v, locale, fallbackLocale));
  const arc = slide.archetype;
  const sid = slide.id;
  const MID = (part) => `slide:${sid}:${part}`;
  // Text paths key off the stable slide id (not its array index) so overrides
  // survive reordering / duplicating / deleting slides in the Studio.
  const TP = (suffix) => `slides.${sid}.${suffix}`;
  const head = slide.headline || {};

  if (arc === "hero-popout") {
    const card = slide.popoutCard || {};
    return `<div class="tile-slot" data-export-id="${esc(slide.id)}" data-base-w="660">
      <div class="slot-scaler">
        <article class="artboard tile-01">
          <div class="grain"></div>
          <div class="tile-head">
            <h1 class="tile-h1"${mv(MID("headline"))}>
              <span${tx(TP("headline.line1"))}>${t(head.line1)}</span><br />
              <span class="hl-accent"${tx(TP("headline.accent"))}>${t(head.accent)}</span>
            </h1>
            <p class="tile-sub"${mv(MID("subhead"))}${tx(TP("subhead"))}>${t(slide.subhead)}</p>
          </div>
          <div class="t1-stage">
            <div class="popout-card t1-popout"${mv(MID("card"))}>
              <div class="popout-top">
                <span class="popout-lbl"${tx(TP("popoutCard.label"))}>${t(card.label)}</span>
                <span class="popout-delta"${tx(TP("popoutCard.badge"))}>${t(card.badge)}</span>
              </div>
              <div class="popout-val"${tx(TP("popoutCard.value"))}>${t(card.value)}</div>
              <div class="popout-meta">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 5-5"/></svg>
                <span${tx(TP("popoutCard.meta"))}>${t(card.meta)}</span>
              </div>
            </div>
            ${phoneBezel(rawSrc(locale, slide.screen), "t1-phone", Boolean(slide.lightFrame), MID("phone"))}
          </div>
        </article>
      </div>
    </div>`;
  }

  if (arc === "dark-depth") {
    const pills = slide.pills || [];
    const p1 = pills[0] || {};
    const p2 = pills[1] || {};
    return `<div class="tile-slot" data-export-id="${esc(slide.id)}" data-base-w="660">
      <div class="slot-scaler">
        <article class="artboard tile-02">
          <div class="grain"></div>
          <div class="t2-bg-num"${mv(MID("bgNum"))}${tx(TP("bgNum"), true)}>${t(slide.bgNum || "365")}</div>
          <div class="tile-head">
            <h1 class="tile-h1"${mv(MID("headline"))}>
              <span${tx(TP("headline.line1"))}>${t(head.line1)}</span><br />
              <span class="hl-champagne serif-italic" style="font-size:84px;"${tx(TP("headline.accent"))}>${t(head.accent)}</span>
            </h1>
            <p class="tile-sub"${mv(MID("subhead"))}${tx(TP("subhead"))}>${t(slide.subhead)}</p>
          </div>
          <div class="t2-stage">
            ${p1.title ? `<div class="t2-pill t2-pill-1"${mv(MID("pill0"))}>
              <div class="t2-pill-icon" style="background:rgba(var(--accent-rgb),0.14);color:var(--accent);">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              </div>
              <div>
                <div class="t2-pill-t"${tx(TP("pills[0].title"))}>${t(p1.title)}</div>
                <div class="t2-pill-m"${tx(TP("pills[0].meta"))}>${t(p1.meta)}</div>
              </div>
            </div>` : ""}
            ${phoneBezel(rawSrc(locale, slide.screen), "t2-phone", slide.lightFrame !== false, MID("phone"))}
            ${p2.title ? `<div class="t2-pill t2-pill-2"${mv(MID("pill1"))}>
              <div class="t2-pill-icon" style="background:rgba(var(--sage-rgb),0.18);color:var(--sage);">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
              </div>
              <div>
                <div class="t2-pill-t"${tx(TP("pills[1].title"))}>${t(p2.title)}</div>
                <div class="t2-pill-m"${tx(TP("pills[1].meta"))}>${t(p2.meta)}</div>
              </div>
            </div>` : ""}
          </div>
        </article>
      </div>
    </div>`;
  }

  if (arc === "panorama-bridge") {
    return `<div class="panorama-slot" data-export-id="${esc(slide.id)}" data-base-w="1320">
      <div class="slot-scaler">
        <article class="artboard panorama-34">
          <div class="grain"></div>
          <svg class="pano-arc" width="1320" height="1434" viewBox="0 0 1320 1434" fill="none">
            <path d="M-80 1080 C 260 880, 460 1200, 680 960 C 900 720, 1080 940, 1400 760" stroke="var(--accent)" stroke-width="6" stroke-dasharray="14 14" stroke-opacity="0.34" />
            <circle cx="660" cy="980" r="320" stroke="var(--champagne)" stroke-width="2" stroke-opacity="0.35" />
          </svg>
          <div class="pano-col left">
            <h1 class="tile-h1"${mv(MID("leftHeadline"))}>
              <span${tx(TP("leftHeadline.line1"))}>${t(slide.leftHeadline?.line1)}</span><br />
              <span class="hl-accent"${tx(TP("leftHeadline.accent"))}>${t(slide.leftHeadline?.accent)}</span>
            </h1>
            <p class="tile-sub"${mv(MID("leftSubhead"))}${tx(TP("leftSubhead"))}>${t(slide.leftSubhead)}</p>
          </div>
          <div class="pano-col right">
            <h1 class="tile-h1"${mv(MID("rightHeadline"))}>
              <span${tx(TP("rightHeadline.line1"))}>${t(slide.rightHeadline?.line1)}</span><br />
              <span class="hl-accent"${tx(TP("rightHeadline.accent"))}>${t(slide.rightHeadline?.accent)}</span>
            </h1>
            <p class="tile-sub"${mv(MID("rightSubhead"))}${tx(TP("rightSubhead"))}>${t(slide.rightSubhead)}</p>
          </div>
          ${slide.bridgeChip ? `<div class="pano-bridge-chip"${mv(MID("chip"))}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            <span${tx(TP("bridgeChip"))}>${t(slide.bridgeChip)}</span>
          </div>` : ""}
          ${phoneBezel(rawSrc(locale, slide.leftScreen), "pano-phone-left", false, MID("phoneLeft"))}
          ${phoneBezel(rawSrc(locale, slide.bridgeScreen), "pano-phone-bridge", true, MID("phoneBridge"))}
          ${phoneBezel(rawSrc(locale, slide.rightScreen), "pano-phone-right", false, MID("phoneRight"))}
        </article>
      </div>
    </div>`;
  }

  if (arc === "widgets") {
    const w1 = slide.widgetTop || {};
    const w2 = slide.widgetBottom || {};
    const pct = Math.max(0, Math.min(100, Number(w2.progress ?? 80)));
    return `<div class="tile-slot" data-export-id="${esc(slide.id)}" data-base-w="660">
      <div class="slot-scaler">
        <article class="artboard tile-05">
          <div class="grain"></div>
          <div class="tile-head">
            <h1 class="tile-h1"${mv(MID("headline"))}>
              <span${tx(TP("headline.line1"))}>${t(head.line1)}</span><br />
              <span class="hl-sage"${tx(TP("headline.accent"))}>${t(head.accent)}</span>
            </h1>
            <p class="tile-sub"${mv(MID("subhead"))}${tx(TP("subhead"))}>${t(slide.subhead)}</p>
          </div>
          <div class="t5-stage">
            <div class="ios-widget widget-countdown"${mv(MID("widgetTop"))}>
              <div class="w-kicker"${tx(TP("widgetTop.label"))}>${t(w1.label)}</div>
              <div style="font-size:24px;font-weight:800;margin-block-end:12px;"${tx(TP("widgetTop.title"))}>${t(w1.title)}</div>
              <div class="w-row">
                <span class="w-big hl-accent"${tx(TP("widgetTop.highlight"))}>${t(w1.highlight)}</span>
                <span style="font-size:24px;font-weight:800;"${tx(TP("widgetTop.trailing"))}>${t(w1.trailing)}</span>
              </div>
            </div>
            <div class="ios-widget widget-budget"${mv(MID("widgetBottom"))}>
              <div class="w-kicker"${tx(TP("widgetBottom.label"))}>${t(w2.label)}</div>
              <div class="w-big hl-sage"${tx(TP("widgetBottom.value"))}>${t(w2.value)}</div>
              <div style="margin-block-start:12px;height:10px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:clip;">
                <div style="width:${pct}%;height:100%;background:var(--sage-light);border-radius:999px;"></div>
              </div>
              <div style="margin-block-start:10px;font-size:17px;opacity:0.75;font-weight:600;"${tx(TP("widgetBottom.sub"))}>${t(w2.sub)}</div>
            </div>
            ${phoneBezel(rawSrc(locale, slide.screen), "t5-phone", slide.lightFrame !== false, MID("phone"))}
          </div>
        </article>
      </div>
    </div>`;
  }

  // clean-tilt fallback archetype
  return `<div class="tile-slot" data-export-id="${esc(slide.id)}" data-base-w="660">
    <div class="slot-scaler">
      <article class="artboard tile-clean-tilt">
        <div class="grain"></div>
        <div class="tile-head">
          <h1 class="tile-h1"${mv(MID("headline"))}>
            <span${tx(TP("headline.line1"))}>${t(head.line1)}</span><br />
            <span class="hl-accent"${tx(TP("headline.accent"))}>${t(head.accent)}</span>
          </h1>
          <p class="tile-sub"${mv(MID("subhead"))}${tx(TP("subhead"))}>${t(slide.subhead)}</p>
        </div>
        <div class="t-clean-stage">
          ${phoneBezel(rawSrc(locale, slide.screen), "t-clean-phone", Boolean(slide.lightFrame), MID("phone"))}
        </div>
      </article>
    </div>
  </div>`;
}

function renderHeaders(config, locale, fallbackLocale) {
  if (!config.targets.header || !config.header) return "";
  const t = (v) => esc(pick(v, locale, fallbackLocale));
  const brandName = t(config.brand?.name);
  const w16 = config.header.wide16x9;
  const wu = config.header.wideUltra;
  const isZh = locale.startsWith("zh");

  return `<section class="section-block">
    <h2 class="section-heading">${isZh ? "标题横幅 · Header（5244 × 2950 & 3840 × 1646）" : "Product Page Header (5244 × 2950 & 3840 × 1646)"}</h2>
    <div class="header-grid">
      ${w16 ? `<div class="wide-slot ratio-16x9" data-export-id="header-16x9" data-base-w="2622">
        <div class="slot-scaler">
          <article class="artboard header-16x9">
            <div class="grain"></div>
            <div class="safezone-overlay">
              <div class="safezone-box" style="inset:140px 160px 210px 160px;">
                <span class="safezone-label">Header 5244×2950 Safe Zone</span>
              </div>
            </div>
            <div class="header-copy">
              <div class="brand-lockup"${mv("header16:brand")}>
                <div class="brand-mark">${brandMarkHtml(config, 42)}</div>
                <span class="brand-name"${tx("brand.name")}>${brandName}</span>
              </div>
              <h1 class="header-h1"${mv("header16:headline")}>
                <span${tx("header.wide16x9.headline.line1")}>${t(w16.headline?.line1)}</span><br />
                <span class="hl-champagne"${tx("header.wide16x9.headline.accent")}>${t(w16.headline?.accent)}</span>
              </h1>
              <p class="header-sub"${mv("header16:subhead")}${tx("header.wide16x9.subhead")}>${t(w16.subhead)}</p>
            </div>
            <div class="header-visual">
              ${phoneBezel(rawSrc(locale, w16.backScreen), "h-phone-back", true, "header16:phoneBack")}
              ${phoneBezel(rawSrc(locale, w16.frontScreen), "h-phone-front", false, "header16:phoneFront")}
              ${w16.kpiCard ? `<div class="h-kpi-card"${mv("header16:kpiCard")}>
                <div style="font-size:25px;font-weight:700;color:var(--ink-muted);"${tx("header.wide16x9.kpiCard.tag")}>${t(w16.kpiCard.tag)}</div>
                <div style="display:flex;align-items:baseline;gap:12px;margin-block:8px 10px;">
                  <span style="font-size:86px;font-weight:800;letter-spacing:-0.04em;"${tx("header.wide16x9.kpiCard.value")}>${t(w16.kpiCard.value)}</span>
                  <span style="font-size:30px;font-weight:700;color:var(--sage);"${tx("header.wide16x9.kpiCard.unit")}>${t(w16.kpiCard.unit)}</span>
                </div>
                <div style="font-size:24px;font-weight:600;color:var(--accent);"${tx("header.wide16x9.kpiCard.sub")}>${t(w16.kpiCard.sub)}</div>
              </div>` : ""}
            </div>
          </article>
        </div>
      </div>` : ""}

      ${wu ? `<div class="wide-slot ratio-wide" data-export-id="header-wide" data-base-w="1920">
        <div class="slot-scaler">
          <article class="artboard header-wide">
            <div class="grain"></div>
            <div class="safezone-overlay">
              <div class="safezone-box" style="inset:68px 120px 105px 120px;">
                <span class="safezone-label">Header 3840×1646 Safe Zone</span>
              </div>
            </div>
            <div class="header-copy">
              <div class="brand-lockup" style="margin-block-end:26px;"${mv("headerWide:brand")}>
                <div class="brand-mark" style="inline-size:58px;block-size:58px;border-radius:16px;">${brandMarkHtml(config, 32)}</div>
                <span class="brand-name" style="font-size:30px;"${tx("brand.name")}>${brandName}</span>
              </div>
              <h1 class="header-h1"${mv("headerWide:headline")}>
                <span${tx("header.wideUltra.headline.line1")}>${t(wu.headline?.line1)}</span><br />
                <span class="hl-champagne"${tx("header.wideUltra.headline.accent")}>${t(wu.headline?.accent)}</span>
              </h1>
              <p class="header-sub"${mv("headerWide:subhead")}${tx("header.wideUltra.subhead")}>${t(wu.subhead)}</p>
            </div>
            <div class="hw-visual">
              ${phoneBezel(rawSrc(locale, wu.backScreen), "hw-phone-2", true, "headerWide:phoneBack")}
              ${phoneBezel(rawSrc(locale, wu.frontScreen), "hw-phone-1", false, "headerWide:phoneFront")}
            </div>
          </article>
        </div>
      </div>` : ""}
    </div>
  </section>`;
}

function renderSearch(config, locale, fallbackLocale) {
  if (!config.targets.search || !config.search) return "";
  const t = (v) => esc(pick(v, locale, fallbackLocale));
  const brandName = t(config.brand?.name);
  const s = config.search;
  const pop = s.popCard;
  const isZh = locale.startsWith("zh");
  const simLabel16 = isZh ? "App Store 搜索结果模拟卡片 (16:9)" : "App Store Search Card Preview (16:9)";
  const simLabel32 = isZh ? "App Store 搜索结果模拟卡片 (3:2)" : "App Store Search Card Preview (3:2)";

  return `<section class="section-block">
    <h2 class="section-heading">${isZh ? "搜索结果创意图 · Search Results（5244 × 2950 / 3840 × 2560 / 1920 × 1280）" : "Search Results Creatives (5244 × 2950 / 3840 × 2560 / 1920 × 1280)"}</h2>
    <div class="search-mockup-wrap">
      <div class="appstore-search-sim">
        <div class="sim-app-row">
          <div class="sim-icon">${brandMarkHtml(config, 24)}</div>
          <div>
            <div style="font-weight:700;font-size:15px;">${brandName}</div>
            <div style="font-size:12px;color:#9aa1ac;">${simLabel16}</div>
          </div>
          <div class="sim-get">GET</div>
        </div>
        <div class="wide-slot ratio-16x9" data-export-id="search-16x9" data-base-w="2622">
          <div class="slot-scaler">
            <article class="artboard search-16x9">
              <div class="grain"></div>
              <div class="header-copy">
                <h1 class="search-h1"${mv("search16:headline")}>
                  <span${tx("search.headline.line1")}>${t(s.headline?.line1)}</span><br />
                  <span class="hl-accent"${tx("search.headline.accent")}>${t(s.headline?.accent)}</span>
                </h1>
                <p class="search-sub"${mv("search16:subhead")}${tx("search.subhead")}>${t(s.subhead)}</p>
                ${pop ? `<div class="search-card-pop"${mv("search16:popCard")}>
                  <div>
                    <div style="font-size:26px;color:rgba(246,243,236,0.68);font-weight:600;"${tx("search.popCard.label")}>${t(pop.label)}</div>
                    <div style="font-size:74px;font-weight:800;letter-spacing:-0.04em;margin-block-start:4px;"${tx("search.popCard.value")}>${t(pop.value)}</div>
                  </div>
                  <div style="padding:14px 26px;border-radius:999px;background:rgba(26,127,90,0.28);color:#77ebb9;font-size:28px;font-weight:800;"${tx("search.popCard.delta")}>${t(pop.delta)}</div>
                </div>` : ""}
              </div>
              <div class="search-visual">
                ${phoneBezel(rawSrc(locale, s.screen), "search-phone-main", false, "search16:phone")}
              </div>
            </article>
          </div>
        </div>
      </div>

      <div class="appstore-search-sim">
        <div class="sim-app-row">
          <div class="sim-icon">${brandMarkHtml(config, 24)}</div>
          <div>
            <div style="font-weight:700;font-size:15px;">${brandName}</div>
            <div style="font-size:12px;color:#9aa1ac;">${simLabel32}</div>
          </div>
          <div class="sim-get">GET</div>
        </div>
        <div class="wide-slot ratio-3x2" data-export-id="search-3x2" data-base-w="1920">
          <div class="slot-scaler">
            <article class="artboard search-3x2">
              <div class="grain"></div>
              <div class="header-copy">
                <h1 class="search-h1"${mv("search3x2:headline")}>
                  <span${tx("search.headline.line1")}>${t(s.headline?.line1)}</span><br />
                  <span class="hl-accent"${tx("search.headline.accent")}>${t(s.headline?.accent)}</span>
                </h1>
                <p class="search-sub"${mv("search3x2:subhead")}${tx("search.subhead")}>${t(s.subhead)}</p>
                ${pop ? `<div class="search-card-pop"${mv("search3x2:popCard")}>
                  <div>
                    <div style="font-size:22px;color:rgba(246,243,236,0.68);font-weight:600;"${tx("search.popCard.label")}>${t(pop.label)}</div>
                    <div style="font-size:60px;font-weight:800;letter-spacing:-0.04em;margin-block-start:4px;"${tx("search.popCard.value")}>${t(pop.value)}</div>
                  </div>
                  <div style="padding:12px 22px;border-radius:999px;background:rgba(26,127,90,0.28);color:#77ebb9;font-size:24px;font-weight:800;"${tx("search.popCard.delta")}>${t(pop.delta)}</div>
                </div>` : ""}
              </div>
              <div class="search-visual">
                ${phoneBezel(rawSrc(locale, s.screen), "search-phone-main", false, "search3x2:phone")}
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

/**
 * In export mode the artboard (660×1434 or 1320×1434 logical px) is scaled
 * uniformly to cover the CSS-pixel box of the target device (`fitW × fitH`),
 * so screenshots land at exact App Store Connect pixel sizes.
 */
function applyExportFit(target) {
  const params = new URLSearchParams(location.search);
  const fitW = Number(params.get("fitW"));
  const fitH = Number(params.get("fitH"));
  if (!Number.isFinite(fitW) || !Number.isFinite(fitH) || fitW <= 0 || fitH <= 0) return;
  const scaler = target.querySelector(".slot-scaler");
  if (!scaler) return;
  const baseW = Number(target.dataset.baseW) || 660;
  const scale = Math.max(fitW / baseW, fitH / 1434);
  scaler.style.setProperty("transform-origin", "top left", "important");
  scaler.style.setProperty("transform", `scale(${scale})`, "important");
}

function scaleStudioSlots() {
  if (document.body.classList.contains("export-mode")) return;
  document.querySelectorAll("[data-base-w]").forEach((slot) => {
    const baseW = Number(slot.dataset.baseW);
    const scaler = slot.querySelector(".slot-scaler");
    if (!scaler || !baseW) return;
    const scale = slot.clientWidth / baseW;
    scaler.style.transform = `scale(${scale})`;
  });
}

async function waitForImages() {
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
}

async function init() {
  window.__STOREFRAME_READY__ = false;
  const params = new URLSearchParams(location.search);
  const exportId = params.get("export");
  const showSafe = params.get("safezone") === "1";

  const config = await fetch("/api/config.json").then((r) => r.json());
  const locales = config.locales || ["zh-CN"];
  const fallbackLocale = locales[0];
  let currentLocale = params.get("locale") || fallbackLocale;
  if (!locales.includes(currentLocale)) currentLocale = fallbackLocale;

  let currentPreset = params.get("theme") || config.theme?.preset || "editorial-warm";

  const editor = createEditor({
    config,
    getLocale: () => currentLocale,
    onRerender: () => renderApp(),
    onLocaleChange: (loc) => {
      if (!locales.includes(loc) || loc === currentLocale) return;
      currentLocale = loc;
      renderApp();
      requestAnimationFrame(scaleStudioSlots);
    },
  });

  function renderApp() {
    document.documentElement.lang = currentLocale;
    applyTheme(currentPreset, config.theme?.tokens);

    const brandLabel = pick(config.brand?.name, currentLocale, fallbackLocale);
    const isZh = currentLocale.startsWith("zh");
    document.getElementById("studio-brand-icon").innerHTML = brandMarkHtml(config, 18);
    document.getElementById("studio-title").textContent = `${brandLabel} · ${
      isZh ? "App Store 创意素材工坊" : "App Store Creative Studio"
    }`;

    const stripCols = config.slides.reduce(
      (sum, s) => sum + (s.archetype === "panorama-bridge" ? 2 : 1),
      0,
    );

    const shot = config.screenshotTarget || {
      width: 1206,
      height: 2622,
      label: 'iPhone 6.3 英寸 · 中等显示屏（ASC 默认）',
      labelEn: 'iPhone 6.3" · Medium display (ASC default)',
    };
    const screenshotsSection = config.targets.screenshots
      ? `<section class="section-block">
          <h2 class="section-heading">${
            isZh
              ? `App 截屏 · ${shot.label}（${shot.width} × ${shot.height}）`
              : `App Screenshots · ${shot.labelEn} (${shot.width} × ${shot.height})`
          }</h2>
          <div class="iphone-strip" style="--strip-cols:${stripCols};">
            ${config.slides.map((s) => renderSlide(s, currentLocale, fallbackLocale)).join("")}
          </div>
        </section>`
      : "";

    const main = document.getElementById("studio-main");
    main.innerHTML =
      screenshotsSection +
      renderHeaders(config, currentLocale, fallbackLocale) +
      renderSearch(config, currentLocale, fallbackLocale);

    // Controls bar
    const controls = document.getElementById("studio-controls");
    const localeBtns = locales
      .map(
        (loc) =>
          `<button class="ctrl-btn ${loc === currentLocale ? "active" : ""}" data-locale="${esc(
            loc,
          )}">${esc(loc === "zh-CN" ? "中文" : loc === "en-US" ? "English" : loc)}</button>`,
      )
      .join("");

    const presetOptions = PRESET_KEYS.map(
      (k) =>
        `<option value="${esc(k)}" ${k === currentPreset ? "selected" : ""}>${esc(
          THEME_PRESETS[k].label,
        )}</option>`,
    ).join("");

    controls.innerHTML = `
      ${localeBtns}
      <select class="ctrl-select" id="theme-select" title="Theme preset">${presetOptions}</select>
      <button class="ctrl-btn ${
        document.body.classList.contains("show-safezones") ? "active" : ""
      }" id="btn-safe">${isZh ? "显示安全区" : "Show Safe Zones"}</button>
      <span id="sf-edit-slot"></span>
    `;

    controls.querySelectorAll("[data-locale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentLocale = btn.dataset.locale;
        renderApp();
        requestAnimationFrame(scaleStudioSlots);
      });
    });

    document.getElementById("theme-select")?.addEventListener("change", (e) => {
      currentPreset = e.target.value;
      applyTheme(currentPreset, config.theme?.tokens);
    });

    document.getElementById("btn-safe")?.addEventListener("click", (e) => {
      document.body.classList.toggle("show-safezones");
      e.currentTarget.classList.toggle("active");
    });

    if (!exportId) {
      editor.mount(document.getElementById("sf-edit-slot"));
    }

    // Apply persisted drag offsets + text overrides to the freshly rendered DOM.
    editor.apply(main);
    editor.refresh();

    if (exportId) {
      document.body.classList.add("export-mode");
      const target = document.querySelector(`[data-export-id="${CSS.escape(exportId)}"]`);
      if (target) {
        target.classList.add("is-export-target");
        applyExportFit(target);
      }
    } else {
      requestAnimationFrame(scaleStudioSlots);
      setTimeout(scaleStudioSlots, 120);
    }
  }

  if (showSafe) {
    document.body.classList.add("show-safezones");
  }

  window.addEventListener("resize", scaleStudioSlots);
  renderApp();
  await document.fonts.ready;
  await waitForImages();
  scaleStudioSlots();
  window.__STOREFRAME_READY__ = true;
}

init();
