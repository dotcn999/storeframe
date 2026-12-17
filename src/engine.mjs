import { execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, readSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { chromium } from "playwright-core";
import { collectReferencedScreens, loadConfig, resolveRawFile } from "./config.mjs";
import {
  describeScreenshotDevice,
  resolveScreenshotDevice,
  screenshotFit,
} from "./devices.mjs";
import { applyStructuralEdits } from "./edits.js";
import { getEntryPath, startStoreframeServer } from "./server.mjs";

function findPlaywrightChromium() {
  const cacheBase =
    process.platform === "darwin"
      ? join(homedir(), "Library", "Caches", "ms-playwright")
      : process.platform === "win32"
        ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "ms-playwright")
        : join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ms-playwright");

  if (!existsSync(cacheBase)) return null;
  const dirs = readdirSync(cacheBase, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("chromium-"))
    .map((d) => d.name)
    .sort()
    .reverse();

  for (const dir of dirs) {
    const base = join(cacheBase, dir);
    const bins = [
      join(base, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
      join(base, "chrome-mac", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
      join(base, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
      join(base, "chrome-linux", "chrome"),
      join(base, "chrome-linux64", "chrome"),
      join(base, "chrome-win", "chrome.exe"),
      join(base, "chrome-win64", "chrome.exe"),
    ];
    for (const b of bins) {
      if (existsSync(b)) return b;
    }
  }
  return null;
}

export function findBrowserExecutable() {
  const envPath = process.env.STOREFRAME_BROWSER || process.env.CHROME_PATH;
  if (envPath && existsSync(envPath)) return envPath;

  const platformCandidates =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
      : process.platform === "win32"
        ? [
            join(process.env.PROGRAMFILES || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
            join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
            join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Google", "Chrome", "Application", "chrome.exe"),
            join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"),
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/snap/bin/chromium",
          ];

  for (const p of platformCandidates) {
    if (existsSync(p)) return p;
  }
  return findPlaywrightChromium();
}

function toRgb24Png(srcPath, destPath, cropFilter = null) {
  const vfArgs = cropFilter ? ["-vf", cropFilter] : [];
  execFileSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-i", srcPath, ...vfArgs, "-pix_fmt", "rgb24", destPath],
    { stdio: "inherit" },
  );
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function verifyImage(filePath) {
  const buf = Buffer.alloc(32);
  const fd = openSync(filePath, "r");
  try {
    const bytesRead = readSync(fd, buf, 0, 32, 0);
    if (bytesRead < 26 || !buf.subarray(0, 8).equals(PNG_SIG)) {
      throw new Error(`Invalid PNG signature: ${filePath}`);
    }
    if (buf.toString("ascii", 12, 16) !== "IHDR") {
      throw new Error(`Missing PNG IHDR chunk: ${filePath}`);
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colorType = buf[25];
    // Color types 4 (grayscale+alpha) and 6 (RGBA) contain an alpha channel.
    const hasAlpha = colorType === 4 || colorType === 6 ? "yes" : "no";
    return { width, height, hasAlpha };
  } finally {
    closeSync(fd);
  }
}

async function capturePage(browser, url, width, height, scale, outPath, fullPage = false) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(
    async () => {
      if (window.__STOREFRAME_READY__ === false) return false;
      await document.fonts.ready;
      const imgs = [...document.querySelectorAll("img")];
      return imgs.every((img) => img.complete);
    },
    null,
    { timeout: 25000 },
  );
  await page.waitForTimeout(150);
  await page.screenshot({ path: outPath, fullPage });
  await context.close();
}

function validateRawInputs(config, targetLocales) {
  const screens = collectReferencedScreens(config);
  const missing = [];
  for (const locale of targetLocales) {
    for (const screen of screens) {
      const p = resolveRawFile(config, locale, screen);
      if (!existsSync(p)) {
        missing.push({ locale, screen, expectedPath: p });
      }
    }
  }
  if (config.brand?.iconPath && !existsSync(config.brand.iconPath)) {
    missing.push({ locale: "*", screen: "brand.iconPath", expectedPath: config.brand.iconPath });
  }
  return missing;
}

export async function renderAll({
  configPath,
  locales = null,
  only = null,
  skipBoard = false,
  themeOverride = null,
  templateOverride = null,
  deviceOverride = null,
}) {
  // Apply structural edits saved by the visual editor (slide order, screen or
  // layout overrides, added / removed slides) so CLI renders match the Studio.
  const loadedConfig = await loadConfig(configPath, { templateOverride });
  const config = applyStructuralEdits(loadedConfig, loadedConfig.edits);
  if (deviceOverride) {
    config.screenshotTarget = describeScreenshotDevice(resolveScreenshotDevice(deviceOverride));
  }
  const shotTarget = config.screenshotTarget;
  const shotFit = screenshotFit(shotTarget);
  const isCustom = Boolean(config._meta.templatePath);
  const entryPath = getEntryPath(config);
  const targetLocales =
    locales && locales.length > 0 ? locales : [config.locales[0]];

  for (const loc of targetLocales) {
    if (!config.locales.includes(loc)) {
      throw new Error(`Locale "${loc}" is not declared in config.locales: [${config.locales.join(", ")}]`);
    }
  }

  const missing = validateRawInputs(config, targetLocales);
  if (missing.length > 0) {
    const lines = missing.map((m) => `  - [${m.locale}] ${m.screen} -> ${m.expectedPath}`);
    throw new Error(`Missing raw input files:\n${lines.join("\n")}`);
  }

  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    throw new Error(
      "No Chrome or Chromium executable found. Install Google Chrome, run `npx playwright install chromium`, or set STOREFRAME_BROWSER.",
    );
  }

  const doScreenshots = (!only || only === "screenshots") && config.targets.screenshots;
  const doHeader = (!only || only === "header") && config.targets.header && (isCustom || Boolean(config.header));
  const doSearch = (!only || only === "search") && config.targets.search && (isCustom || Boolean(config.search));

  const { server, baseUrl } = await startStoreframeServer(config, 0);
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu-sandbox"],
  });

  const tmpDir = join(config._meta.outDir, ".tmp-storeframe");
  await mkdir(tmpDir, { recursive: true });

  try {
    for (const locale of targetLocales) {
      const outDir = join(config._meta.outDir, locale);
      const themeQuery = themeOverride ? `&theme=${encodeURIComponent(themeOverride)}` : "";
      const outputs = [];

      console.log(`\nRendering App Store creatives [${locale}]${isCustom ? ` (custom: ${config._meta.templatePath})` : ""}...`);
      if (doScreenshots) {
        console.log(`  Screenshot target: ${shotTarget.id} (${shotTarget.width}×${shotTarget.height})`);
      }

      if (doScreenshots) {
        await mkdir(join(outDir, "screenshots"), { recursive: true });
        let slotNum = 1;
        for (const slide of config.slides) {
          if (slide.span === 2 || slide.archetype === "panorama-bridge") {
            const leftNum = String(slotNum).padStart(2, "0");
            const rightNum = String(slotNum + 1).padStart(2, "0");
            slotNum += 2;
            const tmpPano = join(tmpDir, `${locale}-${slide.id}.png`);
            const panoCssW = shotFit.cssW * 2;
            const panoCssH = shotFit.cssH;
            await capturePage(
              browser,
              `${baseUrl}${entryPath}?export=${encodeURIComponent(slide.id)}&locale=${encodeURIComponent(locale)}${themeQuery}&fitW=${panoCssW}&fitH=${panoCssH}`,
              panoCssW,
              panoCssH,
              shotTarget.dpr,
              tmpPano,
            );
            const leftOut = join(outDir, "screenshots", `${leftNum}-${slide.id}-left.png`);
            const rightOut = join(outDir, "screenshots", `${rightNum}-${slide.id}-right.png`);
            const { width: sw, height: sh } = shotTarget;
            toRgb24Png(tmpPano, leftOut, `crop=${sw}:${sh}:0:0`);
            toRgb24Png(tmpPano, rightOut, `crop=${sw}:${sh}:${sw}:0`);
            outputs.push({ path: leftOut, w: sw, h: sh });
            outputs.push({ path: rightOut, w: sw, h: sh });
          } else {
            const num = String(slotNum).padStart(2, "0");
            slotNum += 1;
            const tmpTile = join(tmpDir, `${locale}-${slide.id}.png`);
            const tileOut = join(outDir, "screenshots", `${num}-${slide.id}.png`);
            await capturePage(
              browser,
              `${baseUrl}${entryPath}?export=${encodeURIComponent(slide.id)}&locale=${encodeURIComponent(locale)}${themeQuery}&fitW=${shotFit.cssW}&fitH=${shotFit.cssH}`,
              shotFit.cssW,
              shotFit.cssH,
              shotTarget.dpr,
              tmpTile,
            );
            toRgb24Png(tmpTile, tileOut);
            outputs.push({ path: tileOut, w: shotTarget.width, h: shotTarget.height });
          }
        }
      }

      if (doHeader) {
        await mkdir(join(outDir, "header"), { recursive: true });
        const want16x9 = isCustom ? config.header?.wide16x9 !== false : Boolean(config.header?.wide16x9);
        const wantWide = isCustom ? config.header?.wideUltra !== false : Boolean(config.header?.wideUltra);

        if (want16x9) {
          const tmp = join(tmpDir, `${locale}-header-16x9.png`);
          const out = join(outDir, "header", "header-5244x2950.png");
          await capturePage(
            browser,
            `${baseUrl}${entryPath}?export=header-16x9&locale=${encodeURIComponent(locale)}${themeQuery}`,
            2622,
            1475,
            2,
            tmp,
          );
          toRgb24Png(tmp, out);
          outputs.push({ path: out, w: 5244, h: 2950 });
        }
        if (wantWide) {
          const tmp = join(tmpDir, `${locale}-header-wide.png`);
          const out = join(outDir, "header", "header-3840x1646.png");
          await capturePage(
            browser,
            `${baseUrl}${entryPath}?export=header-wide&locale=${encodeURIComponent(locale)}${themeQuery}`,
            1920,
            823,
            2,
            tmp,
          );
          toRgb24Png(tmp, out);
          outputs.push({ path: out, w: 3840, h: 1646 });
        }
      }

      if (doSearch) {
        await mkdir(join(outDir, "search"), { recursive: true });
        const jobs = [
          { id: "search-16x9", w: 2622, h: 1475, scale: 2, ew: 5244, eh: 2950, file: "search-5244x2950.png" },
          { id: "search-3x2", w: 1920, h: 1280, scale: 2, ew: 3840, eh: 2560, file: "search-3840x2560.png" },
          { id: "search-3x2", w: 1920, h: 1280, scale: 1, ew: 1920, eh: 1280, file: "search-1920x1280.png" },
        ];
        for (const job of jobs) {
          const tmp = join(tmpDir, `${locale}-${job.file}`);
          const out = join(outDir, "search", job.file);
          await capturePage(
            browser,
            `${baseUrl}${entryPath}?export=${job.id}&locale=${encodeURIComponent(locale)}${themeQuery}`,
            job.w,
            job.h,
            job.scale,
            tmp,
          );
          toRgb24Png(tmp, out);
          outputs.push({ path: out, w: job.ew, h: job.eh });
        }
      }

      if (!skipBoard) {
        const tmpBoard = join(tmpDir, `${locale}-board.png`);
        const boardOut = join(outDir, "preview-board.png");
        await capturePage(
          browser,
          `${baseUrl}${entryPath}?locale=${encodeURIComponent(locale)}${themeQuery}`,
          1660,
          1000,
          1,
          tmpBoard,
          true,
        );
        toRgb24Png(tmpBoard, boardOut);
        outputs.push({ path: boardOut, w: null, h: null });
      }

      for (const item of outputs) {
        const info = verifyImage(item.path);
        const dimOk =
          (item.w === null || info.width === item.w) &&
          (item.h === null || info.height === item.h);
        const alphaOk = info.hasAlpha === "no";
        if (!dimOk || !alphaOk) {
          throw new Error(
            `Verification failed for ${item.path}: got ${info.width}x${info.height} hasAlpha=${info.hasAlpha}`,
          );
        }
        const rel = relative(config._meta.configDir, item.path).replaceAll("\\", "/");
        console.log(`  ✓ ${rel.padEnd(48)} ${info.width}x${info.height}  hasAlpha=${info.hasAlpha}`);
      }
    }
  } finally {
    await browser.close();
    server.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
}

export async function startPreviewServer({ configPath, port = 4322, templateOverride = null }) {
  const config = await loadConfig(configPath, { templateOverride });
  const { server, baseUrl } = await startStoreframeServer(config, port);
  const url = `${baseUrl}${getEntryPath(config)}`;
  console.log(`Storeframe Studio running at: ${url}`);
  console.log(`Config:   ${config._meta.configPath}`);
  console.log(`Template: ${config._meta.templatePath || "built-in"}`);
  console.log("Press Ctrl+C to stop.");
  return { server, url };
}

function cmdExists(bin) {
  try {
    const checker = process.platform === "win32" ? "where" : "which";
    execFileSync(checker, [bin], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export async function runDoctor({ configPath = null, templateOverride = null } = {}) {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const hasNode = nodeMajor >= 20;
  const browser = findBrowserExecutable();
  const hasFfmpeg = cmdExists("ffmpeg");
  const hasGoldie = cmdExists("goldie");

  console.log("Storeframe Doctor:");
  console.log(`  ${hasNode ? "✓" : "✗"} Node.js: ${process.version}${hasNode ? "" : " (requires >=20)"}`);
  console.log(`  ${browser ? "✓" : "✗"} Browser: ${browser || "Not found (install Chrome, run `npx playwright install chromium`, or set STOREFRAME_BROWSER)"}`);
  console.log(`  ${hasFfmpeg ? "✓" : "✗"} ffmpeg:  ${hasFfmpeg ? "available" : "missing"}`);
  console.log(`  ${hasGoldie ? "✓" : "•"} goldie:  ${hasGoldie ? "installed" : "not on PATH (optional; npx goldie@0 works)"}`);

  if (!hasNode || !browser || !hasFfmpeg) {
    process.exitCode = 1;
  }

  if (configPath) {
    const config = await loadConfig(configPath, { templateOverride });
    console.log(`\nConfig check (${config._meta.configPath}):`);
    console.log(`  • Locales:  ${config.locales.join(", ")}`);
    console.log(`  ${config._meta.templatePath ? "✓" : "•"} Template: ${config._meta.templatePath || "built-in"}`);
    if (!config._meta.templatePath) {
      console.log(`  • Theme:    ${config.theme.preset}`);
    }
    console.log(`  • Slides:   ${config.slides.length} entries`);
    const target = config.screenshotTarget;
    console.log(`  • Screenshots: ${target.id} (${target.width}×${target.height})`);
    const missing = validateRawInputs(config, config.locales);
    if (missing.length === 0) {
      console.log("  ✓ All referenced raw PNG files exist.");
    } else {
      console.log("  ✗ Missing raw PNG files:");
      for (const m of missing) {
        console.log(`    - [${m.locale}] ${m.screen} -> ${m.expectedPath}`);
      }
      process.exitCode = 1;
    }
  }
}
