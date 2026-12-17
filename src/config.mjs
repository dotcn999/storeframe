import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { describeScreenshotDevice, resolveScreenshotDevice } from "./devices.mjs";
import { PRESET_KEYS, resolveThemeTokens } from "./themes.js";

function resolveFrom(baseDir, targetPath) {
  if (!targetPath) return null;
  return isAbsolute(targetPath) ? targetPath : resolve(baseDir, targetPath);
}

/**
 * Load and validate a storeframe.config.json file, resolving all relative paths
 * against the directory containing the config file itself.
 */
export async function loadConfig(configPath, { templateOverride = null } = {}) {
  const absConfigPath = resolve(configPath);
  if (!existsSync(absConfigPath)) {
    throw new Error(`Config file not found: ${absConfigPath}`);
  }
  const rawJson = await readFile(absConfigPath, "utf8");
  const parsed = JSON.parse(rawJson);
  const configDir = dirname(absConfigPath);

  if (!Array.isArray(parsed.locales) || parsed.locales.length === 0) {
    throw new Error("Config requires a non-empty `locales` array (e.g. [\"zh-CN\"]).");
  }
  if (!parsed.rawDir || typeof parsed.rawDir !== "string") {
    throw new Error("Config requires `rawDir` pointing to raw simulator PNGs.");
  }
  if (!Array.isArray(parsed.slides) || parsed.slides.length === 0) {
    throw new Error("Config requires a non-empty `slides` array.");
  }

  let templatePath = null;
  if (templateOverride) {
    templatePath = resolve(process.cwd(), templateOverride);
  } else if (parsed.template) {
    templatePath = resolveFrom(configDir, parsed.template);
  }

  if (templatePath && !existsSync(templatePath)) {
    throw new Error(`Custom template file not found: ${templatePath}`);
  }

  for (const slide of parsed.slides) {
    if (!slide.id) {
      throw new Error("Every slide entry requires a non-empty `id`.");
    }
  }

  const preset = parsed.theme?.preset || "editorial-warm";
  if (!PRESET_KEYS.includes(preset)) {
    throw new Error(`Unknown theme.preset "${preset}". Valid presets: ${PRESET_KEYS.join(", ")}`);
  }

  const rawDirTemplate = resolveFrom(configDir, parsed.rawDir);
  const outDir = resolveFrom(configDir, parsed.outDir || "./out");
  const iconPath = parsed.brand?.iconPath ? resolveFrom(configDir, parsed.brand.iconPath) : null;
  const resolvedTheme = resolveThemeTokens(preset, parsed.theme?.tokens);
  const screenshotTarget = describeScreenshotDevice(
    resolveScreenshotDevice(parsed.screenshotDevice),
  );

  return {
    ...parsed,
    _meta: {
      configPath: absConfigPath,
      configDir,
      rawDirTemplate,
      outDir,
      iconPath,
      templatePath,
      templateDir: templatePath ? dirname(templatePath) : null,
    },
    brand: {
      name: parsed.brand?.name || "App",
      iconPath,
      iconSvg: parsed.brand?.iconSvg || null,
    },
    theme: {
      preset: resolvedTheme.preset,
      tokens: resolvedTheme.tokens,
    },
    screenshotTarget,
    targets: {
      screenshots: parsed.targets?.screenshots !== false,
      header: parsed.targets?.header !== false,
      search: parsed.targets?.search !== false,
    },
  };
}

/**
 * Resolve a raw simulator PNG path for a locale.
 * Supports `{locale}` in rawDir (e.g. `../goldie/out/raw/iphone-6.9/{locale}`)
 * and falls back to the base rawDir (with `{locale}` stripped) if the locale
 * subfolder does not exist.
 */
export function resolveRawFile(config, locale, screenFile) {
  const fileWithExt = screenFile.endsWith(".png") ? screenFile : `${screenFile}.png`;
  const tmpl = config._meta.rawDirTemplate;
  const candidates = [];

  if (tmpl.includes("{locale}")) {
    candidates.push(join(tmpl.replaceAll("{locale}", locale), fileWithExt));
    const fallbackDir = tmpl.replace(/\/?\{locale\}\/?/, "");
    candidates.push(join(fallbackDir, fileWithExt));
  } else {
    candidates.push(join(tmpl, locale, fileWithExt));
    candidates.push(join(tmpl, fileWithExt));
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

/**
 * List the PNG filenames available in the raw screenshots directory for a locale.
 */
export async function listRawScreens(config, locale) {
  const tmpl = config._meta.rawDirTemplate;
  const candidates = [];
  if (tmpl.includes("{locale}")) {
    candidates.push(tmpl.replaceAll("{locale}", locale));
    candidates.push(tmpl.replace(/\/?\{locale\}\/?/, ""));
  } else {
    candidates.push(join(tmpl, locale));
    candidates.push(tmpl);
  }
  for (const dir of candidates) {
    if (!dir || !existsSync(dir)) continue;
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      const files = entries
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".png"))
        .map((e) => e.name)
        .sort();
      if (files.length > 0) return files;
    } catch {
      /* try next candidate */
    }
  }
  return [];
}

/**
 * List all raw screen filenames referenced by slides, header, and search targets.
 */
export function collectReferencedScreens(config) {
  const screens = new Set();
  for (const slide of config.slides) {
    if (slide.screen) screens.add(slide.screen);
    if (slide.leftScreen) screens.add(slide.leftScreen);
    if (slide.bridgeScreen) screens.add(slide.bridgeScreen);
    if (slide.rightScreen) screens.add(slide.rightScreen);
  }
  if (config.targets.header && config.header) {
    if (config.header.wide16x9?.frontScreen) screens.add(config.header.wide16x9.frontScreen);
    if (config.header.wide16x9?.backScreen) screens.add(config.header.wide16x9.backScreen);
    if (config.header.wideUltra?.frontScreen) screens.add(config.header.wideUltra.frontScreen);
    if (config.header.wideUltra?.backScreen) screens.add(config.header.wideUltra.backScreen);
  }
  if (config.targets.search && config.search?.screen) {
    screens.add(config.search.screen);
  }
  return [...screens];
}

async function detectPngs(dirPath) {
  if (!existsSync(dirPath)) return { dir: dirPath, files: [], hasLocaleSubdir: false };
  const entries = await readdir(dirPath, { withFileTypes: true });
  const direct = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".png"))
    .map((e) => e.name)
    .sort();
  if (direct.length > 0) return { dir: dirPath, files: direct, hasLocaleSubdir: false };

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const subEntries = await readdir(join(dirPath, entry.name), { withFileTypes: true });
    const subPngs = subEntries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".png"))
      .map((e) => e.name)
      .sort();
    if (subPngs.length > 0) {
      return { dir: dirPath, files: subPngs, hasLocaleSubdir: true, sampleLocale: entry.name };
    }
  }
  return { dir: dirPath, files: [], hasLocaleSubdir: false };
}

const STARTER_CUSTOM_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Custom App Store Template</title>
  <link rel="stylesheet" href="./template.css" />
</head>
<body>
  <header class="sf-studio-bar" data-sf-chrome>
    <strong id="sf-title">Storeframe Custom Studio</strong>
    <div id="sf-locale-bar" class="sf-controls"><span id="sf-edit-slot"></span></div>
  </header>

  <main class="sf-main" id="sf-root"></main>

  <script type="module">
    import { applyExportMode, getStoreframeContext, markReady } from "/src/sdk.js";
    import { createEditor } from "/src/editor.js";

    const ctx = await getStoreframeContext();
    const { config, locale, locales, exportId, safezone, pick, rawUrl } = ctx;
    const editor = createEditor({ config, getLocale: () => locale });

    document.documentElement.lang = locale;
    document.getElementById("sf-title").textContent = \`\${pick(config.brand?.name)} · Custom Studio\`;
    if (safezone) document.body.classList.add("show-safezones");

    const slidesHtml = config.slides.map((s) => {
      if (s.span === 2 || s.archetype === "panorama-bridge") {
        return \`<div class="slot panorama" data-export-id="\${s.id}" data-base-w="1320">
          <div class="slot-scaler">
            <article class="board board-panorama">
              <div class="pano-head">
                <div><h1 data-sf-move="slide:\${s.id}:leftHeadline"><span data-sf-text="slide:\${s.id}:leftHeadline.line1">\${pick(s.leftHeadline?.line1)}</span> <span data-sf-text="slide:\${s.id}:leftHeadline.accent">\${pick(s.leftHeadline?.accent)}</span></h1><p data-sf-move="slide:\${s.id}:leftSubhead" data-sf-text="slide:\${s.id}:leftSubhead">\${pick(s.leftSubhead)}</p></div>
                <div><h1 data-sf-move="slide:\${s.id}:rightHeadline"><span data-sf-text="slide:\${s.id}:rightHeadline.line1">\${pick(s.rightHeadline?.line1)}</span> <span data-sf-text="slide:\${s.id}:rightHeadline.accent">\${pick(s.rightHeadline?.accent)}</span></h1><p data-sf-move="slide:\${s.id}:rightSubhead" data-sf-text="slide:\${s.id}:rightSubhead">\${pick(s.rightSubhead)}</p></div>
              </div>
              <div class="pano-phones">
                <img class="raw-shot" data-sf-move="slide:\${s.id}:phoneLeft" src="\${rawUrl(s.leftScreen)}" alt="" />
                <img class="raw-shot center" data-sf-move="slide:\${s.id}:phoneBridge" src="\${rawUrl(s.bridgeScreen)}" alt="" />
                <img class="raw-shot" data-sf-move="slide:\${s.id}:phoneRight" src="\${rawUrl(s.rightScreen)}" alt="" />
              </div>
            </article>
          </div>
        </div>\`;
      }
      return \`<div class="slot tile" data-export-id="\${s.id}" data-base-w="660">
        <div class="slot-scaler">
          <article class="board board-tile">
            <h1 data-sf-move="slide:\${s.id}:headline"><span data-sf-text="slide:\${s.id}:headline.line1">\${pick(s.headline?.line1)}</span><br /><span data-sf-text="slide:\${s.id}:headline.accent">\${pick(s.headline?.accent)}</span></h1>
            <p data-sf-move="slide:\${s.id}:subhead" data-sf-text="slide:\${s.id}:subhead">\${pick(s.subhead)}</p>
            <img class="raw-shot" data-sf-move="slide:\${s.id}:phone" src="\${rawUrl(s.screen)}" alt="" />
          </article>
        </div>
      </div>\`;
    }).join("");

    document.getElementById("sf-root").innerHTML = \`
      <section class="strip">\${slidesHtml}</section>
      <section class="wide-row">
        <div class="slot wide-16x9" data-export-id="header-16x9" data-base-w="2622">
          <div class="slot-scaler"><article class="board board-header-16x9">
            <div class="safezone-overlay"></div>
            <div data-sf-move="header16:copy"><h1 data-sf-text="header.wide16x9.headline.line1">\${pick(config.header?.wide16x9?.headline?.line1)}</h1><p data-sf-text="header.wide16x9.subhead">\${pick(config.header?.wide16x9?.subhead)}</p></div>
            <img class="raw-shot" data-sf-move="header16:phone" src="\${rawUrl(config.header?.wide16x9?.frontScreen || config.slides[0]?.screen)}" alt="" />
          </article></div>
        </div>
        <div class="slot wide-ultra" data-export-id="header-wide" data-base-w="1920">
          <div class="slot-scaler"><article class="board board-header-wide">
            <div class="safezone-overlay"></div>
            <div data-sf-move="headerWide:copy"><h1 data-sf-text="header.wideUltra.headline.line1">\${pick(config.header?.wideUltra?.headline?.line1)}</h1><p data-sf-text="header.wideUltra.subhead">\${pick(config.header?.wideUltra?.subhead)}</p></div>
            <img class="raw-shot" data-sf-move="headerWide:phone" src="\${rawUrl(config.header?.wideUltra?.frontScreen || config.slides[0]?.screen)}" alt="" />
          </article></div>
        </div>
        <div class="slot wide-16x9" data-export-id="search-16x9" data-base-w="2622">
          <div class="slot-scaler"><article class="board board-search-16x9">
            <div data-sf-move="search16:copy"><h1 data-sf-text="search.headline.line1">\${pick(config.search?.headline?.line1)}</h1><p data-sf-text="search.subhead">\${pick(config.search?.subhead)}</p></div>
            <img class="raw-shot" data-sf-move="search16:phone" src="\${rawUrl(config.search?.screen || config.slides[0]?.screen)}" alt="" />
          </article></div>
        </div>
        <div class="slot wide-3x2" data-export-id="search-3x2" data-base-w="1920">
          <div class="slot-scaler"><article class="board board-search-3x2">
            <div data-sf-move="search3x2:copy"><h1 data-sf-text="search.headline.line1">\${pick(config.search?.headline?.line1)}</h1><p data-sf-text="search.subhead">\${pick(config.search?.subhead)}</p></div>
            <img class="raw-shot" data-sf-move="search3x2:phone" src="\${rawUrl(config.search?.screen || config.slides[0]?.screen)}" alt="" />
          </article></div>
        </div>
      </section>
    \`;

    editor.mount(document.getElementById("sf-edit-slot"));
    editor.apply(document.getElementById("sf-root"));
    applyExportMode(exportId);
    await markReady();
  </script>
</body>
</html>
`;

const STARTER_CUSTOM_CSS = `* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; background: #141518; color: #f5f5f7; }
.sf-studio-bar { display: flex; justify-content: space-between; align-items: center; padding: 16px 28px; border-bottom: 1px solid rgba(255,255,255,0.1); }
.sf-main { max-width: 1500px; margin: 0 auto; padding: 32px; display: grid; gap: 32px; }
.strip { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; }
.wide-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.slot { container-type: inline-size; position: relative; overflow: clip; border-radius: 16px; }
.slot.tile { aspect-ratio: 660 / 1434; }
.slot.panorama { grid-column: span 2; aspect-ratio: 1320 / 1434; }
.slot.wide-16x9 { aspect-ratio: 2622 / 1475; }
.slot.wide-ultra { aspect-ratio: 1920 / 823; }
.slot.wide-3x2 { aspect-ratio: 1920 / 1280; }
.slot-scaler { position: absolute; top: 0; left: 0; transform-origin: top left; }
.board { background: #ffffff; color: #111111; padding: 72px 48px 0; overflow: clip; position: relative; }
.board-tile { width: 660px; height: 1434px; display: flex; flex-direction: column; gap: 20px; text-align: center; align-items: center; }
.board-panorama { width: 1320px; height: 1434px; display: flex; flex-direction: column; gap: 28px; }
.pano-head { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; }
.pano-phones { display: flex; gap: 28px; justify-content: center; }
.board-header-16x9, .board-search-16x9 { width: 2622px; height: 1475px; padding: 140px; display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 64px; }
.board-header-wide { width: 1920px; height: 823px; padding: 72px 120px; display: grid; grid-template-columns: 1.1fr 0.9fr; align-items: center; }
.board-search-3x2 { width: 1920px; height: 1280px; padding: 96px 120px; display: grid; grid-template-columns: 1fr 1fr; align-items: center; }
h1 { font-size: 64px; line-height: 1.08; letter-spacing: -0.03em; }
h1 span { color: #0071e3; }
p { font-size: 24px; color: #6e6e73; }
.raw-shot { width: 480px; border-radius: 44px; box-shadow: 0 28px 60px rgba(0,0,0,0.16); }
.safezone-overlay { display: none; position: absolute; inset: 9%; border: 3px dashed #0071e3; pointer-events: none; }
body.show-safezones .safezone-overlay { display: block; }
`;

/**
 * Scaffold a new storeframe.config.json (and optional starter custom template)
 * from an existing Goldie raw capture directory.
 */
export async function scaffoldConfig({
  cwd,
  fromGoldieDir,
  outPath,
  customTemplate = false,
}) {
  const absOut = resolve(cwd, outPath || "storeframe/storeframe.config.json");
  const outDir = dirname(absOut);

  const searchDirs = fromGoldieDir
    ? [resolve(cwd, fromGoldieDir)]
    : [
        resolve(cwd, "goldie/out/raw/iphone-6.3"),
        resolve(cwd, "goldie/out/raw/iphone-6.9"),
        resolve(cwd, "out/raw/iphone-6.3"),
        resolve(cwd, "out/raw/iphone-6.9"),
        resolve(cwd, "raw/iphone-6.3"),
        resolve(cwd, "raw/iphone-6.9"),
      ];

  let found = { dir: searchDirs[0], files: [], hasLocaleSubdir: false, sampleLocale: "zh-CN" };
  for (const d of searchDirs) {
    const res = await detectPngs(d);
    if (res.files?.length > 0) {
      found = res;
      break;
    }
  }

  const s = (idx, fallback) => found.files[idx] || found.files[0] || fallback;
  const locale = found.sampleLocale || "zh-CN";

  let relRaw = (relative(outDir, found.dir) || ".").replaceAll("\\", "/");
  if (!relRaw.startsWith(".")) relRaw = `./${relRaw}`;
  if (found.hasLocaleSubdir) relRaw = `${relRaw}/{locale}`;

  const config = {
    ...(customTemplate ? { template: "./template.html" } : {}),
    brand: {
      name: { [locale]: "MyApp" },
    },
    locales: [locale],
    rawDir: relRaw,
    outDir: "./out",
    screenshotDevice: "iphone-6.3",
    ...(!customTemplate ? { theme: { preset: "editorial-warm" } } : {}),
    targets: {
      screenshots: true,
      header: true,
      search: true,
    },
    slides: [
      {
        id: "hero",
        archetype: "hero-popout",
        screen: s(0, "01-home.png"),
        headline: {
          line1: { [locale]: "核心卖点一句讲清" },
          accent: { [locale]: "直击痛点" },
        },
        subhead: { [locale]: "用一句话补充说明产品带来的直接收益。" },
        popoutCard: {
          label: { [locale]: "关键指标" },
          value: { [locale]: "98.4%" },
          badge: { [locale]: "+24% 效率" },
          meta: { [locale]: "替换为你 App 内的真实数据高亮" },
        },
      },
      {
        id: "depth",
        archetype: "dark-depth",
        screen: s(1, "02-analytics.png"),
        bgNum: "01",
        headline: {
          line1: { [locale]: "关键能力" },
          accent: { [locale]: "一眼看懂" },
        },
        subhead: { [locale]: "深色画布衬托核心界面，放大最值得强调的两项特性。" },
        pills: [
          { title: { [locale]: "亮点标签 A" }, meta: { [locale]: "简短说明" } },
          { title: { [locale]: "亮点标签 B" }, meta: { [locale]: "简短说明" } },
        ],
      },
      {
        id: "panorama",
        archetype: "panorama-bridge",
        span: 2,
        leftScreen: s(2, "03-workflow.png"),
        bridgeScreen: s(0, "01-home.png"),
        rightScreen: s(3, "04-detail.png"),
        leftHeadline: {
          line1: { [locale]: "第一步操作，" },
          accent: { [locale]: "流畅连贯" },
        },
        leftSubhead: { [locale]: "跨屏全景展示工作流前半段。" },
        rightHeadline: {
          line1: { [locale]: "结果即时呈现，" },
          accent: { [locale]: "省时省心" },
        },
        rightSubhead: { [locale]: "主设备跨过接缝形成视觉连贯性。" },
        bridgeChip: { [locale]: "核心流程 · 无缝联动" },
      },
      {
        id: "widgets",
        archetype: "widgets",
        screen: s(4, "05-widgets.png"),
        headline: {
          line1: { [locale]: "桌面小组件" },
          accent: { [locale]: "抬腕即查" },
        },
        subhead: { [locale]: "无需打开 App，关键状态实时掌握。" },
        widgetTop: {
          label: { [locale]: "实时状态" },
          title: { [locale]: "下一项待办" },
          highlight: { [locale]: "3 分钟前" },
          trailing: { [locale]: "已同步" },
        },
        widgetBottom: {
          label: { [locale]: "本周进度" },
          value: { [locale]: "80%" },
          progress: 80,
          sub: { [locale]: "节奏良好 · 持续推进中" },
        },
      },
    ],
    header: {
      wide16x9: {
        frontScreen: s(0, "01-home.png"),
        backScreen: s(1, "02-analytics.png"),
        headline: {
          line1: { [locale]: "一句话说清产品价值" },
          accent: { [locale]: "打动首屏访客" },
        },
        subhead: { [locale]: "亮点一 · 亮点二 · 亮点三" },
        kpiCard: {
          tag: { [locale]: "真实效果" },
          value: { [locale]: "10×" },
          unit: { [locale]: "效率提升" },
          sub: { [locale]: "替换为你产品最有力的数据证明" },
        },
      },
      wideUltra: {
        frontScreen: s(0, "01-home.png"),
        backScreen: s(2, "03-workflow.png"),
        headline: {
          line1: { [locale]: "让复杂工作" },
          accent: { [locale]: "简单高效" },
        },
        subhead: { [locale]: "App Store 超宽标题横幅安全区排版" },
      },
    },
    search: {
      screen: s(0, "01-home.png"),
      headline: {
        line1: { [locale]: "高对比首屏" },
        accent: { [locale]: "搜索即一眼识别" },
      },
      subhead: { [locale]: "核心卖点 1 · 核心卖点 2" },
      popCard: {
        label: { [locale]: "核心亮点" },
        value: { [locale]: "4.9 ★" },
        delta: { [locale]: "编辑推荐" },
      },
    },
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(absOut, JSON.stringify(config, null, 2) + "\n", "utf8");

  const createdFiles = [absOut];
  if (customTemplate) {
    const htmlPath = join(outDir, "template.html");
    const cssPath = join(outDir, "template.css");
    await writeFile(htmlPath, STARTER_CUSTOM_HTML, "utf8");
    await writeFile(cssPath, STARTER_CUSTOM_CSS, "utf8");
    createdFiles.push(htmlPath, cssPath);
  }

  return { absOut, detectedCount: found.files.length, rawDir: found.dir, createdFiles };
}
