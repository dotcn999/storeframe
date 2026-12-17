---
name: storeframe
description: >-
  Generate editorial-grade or completely bespoke App Store creatives (iPhone
  6.3" medium-display screenshots 1206x2622 by default, 6.1" / 6.9" selectable,
  Product Page Header banners 5244x2950 and 3840x1646, and
  Search Results creatives 5244x2950, 3840x2560, and 1920x1280) using raw
  simulator screenshots captured by goldie (or supplied PNGs). Supports both
  built-in editorial presets and per-app custom HTML/CSS templates via
  `storeframe init --custom`. Use this skill when the user asks for custom,
  bespoke, or polished App Store screenshots, Header banners, or Search Results
  graphics, or wants to pair goldie capture with a custom rendering pipeline.
---

# storeframe: Bespoke & Editorial App Store Creatives from Goldie Captures

`storeframe` pairs **goldie**'s simulator capture automation with a cross-platform HTML/CSS + Playwright + FFmpeg rendering engine. Goldie handles booting the simulator, pinning the status bar (`9:41`), and capturing clean raw screens; `storeframe` turns those raw PNGs into upload-ready App Store assets across all three App Store Connect slots—including the horizontal **Header** and **Search Results** creatives that Goldie does not natively produce.

Two rendering modes are supported:
1. **Built-in Editorial Mode**: Fast config-only setup using 5 built-in slide archetypes and 4 curated palettes (`editorial-warm`, `obsidian-gold`, `nordic-mint`, `cobalt-studio`).
2. **Custom Template Mode** (`"template": "./template.html"` or `--template <path>`): Write a completely bespoke `template.html` + `template.css` inside the app repo matching that specific app's aesthetic (e.g. Apple pure-white minimalism, playful illustration, bento dark grid, luxury editorial) while `storeframe` still handles `/raw/<locale>/...` serving, exact viewport rendering, `span: 2` panorama slicing, `rgb24` alpha-stripping, and PNG dimension/alpha verification.

Every CLI command below runs `storeframe <cmd>` (installed globally via `npm i -g github:dotcn999/storeframe`, or `npm i -g storeframe` / `npx -y storeframe <cmd>`).

## Step 0: Check environment

```bash
storeframe doctor
```

Requires Node.js 20+, `ffmpeg` on `PATH`, and Google Chrome or Chromium (`npx playwright install chromium`, or set `STOREFRAME_BROWSER=/path/to/chrome`).

## Step 1: Obtain raw app screens (modern iPhone captures, e.g. `1320 × 2868` or `1206 × 2622`)

Check whether the mobile app repository already has Goldie raw captures:

```bash
ls -la goldie/out/raw/iphone-6.9/ goldie/out/raw/iphone-6.9/*/ 2>/dev/null
```

- **If raw PNGs are missing** and a `goldie/goldie.config.ts` exists, run only Goldie capture first:
  ```bash
  GOLDIE_CONFIG=goldie/goldie.config.ts goldie capture
  ```
- **If the user provides screenshots manually**, place them in `storeframe/raw/iphone-6.9/` (or point `rawDir` directly there).

## Step 2: Choose Built-in vs. Custom Template & Scaffold

- **Built-in presets** (fastest for clean editorial finance/productivity looks):
  ```bash
  storeframe init --from-goldie goldie/out/raw/iphone-6.9 --out storeframe/storeframe.config.json
  ```
- **Custom template** (recommended whenever the app has a distinct visual world or the user asks for a custom/non-template look):
  ```bash
  storeframe init --custom --from-goldie goldie/out/raw/iphone-6.9 --out storeframe/storeframe.config.json
  ```
  This creates `storeframe/storeframe.config.json`, `storeframe/template.html`, and `storeframe/template.css` wired to `/src/sdk.js`.

Read `references/config-schema.md` for the full config schema AND the **Custom Template Contract** (`/src/sdk.js`, `data-export-id` viewport dimensions, `span: 2` panorama slicing, `/raw/<locale>/<file>`).

## Step 3: Tailor design, copy, and brand

- **Built-in mode**: Edit `storeframe/storeframe.config.json` (pick `theme.preset` or override `theme.tokens`, set `brand.name` / `brand.iconPath`, write benefit-led headlines, pop-outs, Header, and Search copy).
- **Custom template mode**: Design `storeframe/template.html` and `storeframe/template.css` specifically for this app's category, palette, typography, and composition while importing `/src/sdk.js` (`getStoreframeContext`, `applyExportMode`, `markReady`). Keep all artboard `data-export-id` IDs and logical dimensions exact.
- Add `storeframe/out/` to `.gitignore`, and commit `storeframe/storeframe.config.json` (plus `template.html` / `template.css` if custom).

## Step 4: Render & verify specs

```bash
storeframe render --config storeframe/storeframe.config.json --locale all
```

`storeframe render` automatically renders every slide, Header size (`5244×2950`, `3840×1646`), and Search Results size (`5244×2950`, `3840×2560`, `1920×1280`), slices `span: 2` / `panorama-bridge` seamlessly, strips alpha (`rgb24`), verifies PNG dimensions and alpha-free status, and writes `storeframe/out/<locale>/preview-board.png`.

**Screenshot size**: screenshots default to App Store Connect's current iPhone **Medium Display** slot — `1206 × 2622` (iPhone 6.3"). Override with `--device iphone-6.1` (`1179 × 2556`) or `--device iphone-6.9` (`1320 × 2868`), or set `"screenshotDevice"` in `storeframe.config.json` (the legacy 6.9" slot is the large-display tab; raw captures of any modern iPhone size can be used as input — the artboard is scaled to the target device).

## Step 5: Visual inspection & iteration

Always inspect the generated `storeframe/out/<locale>/preview-board.png` and key individual tiles visually before reporting completion:
- Check text wrapping, visual contrast, safe-zone clearance, and zero export chrome leakage.
- Iterate on config or custom HTML/CSS and re-run `storeframe render --config storeframe/storeframe.config.json --locale all` (or `--only screenshots|header|search`).
- Launch interactive Studio anytime with `storeframe preview --config storeframe/storeframe.config.json`. Click **Edit visually** to open the drag layer and Studio side panel: drag/rotate/scale elements with precise X/Y inputs, edit copy inline or from the slide copy fields, reorder/duplicate/delete slides, switch slide layouts (`archetype`/`variant`), replace screens from `rawDir` thumbnails, switch device frames (Silver / Deep Blue / Cosmic Orange / Screen only from `assets/frames/`), theme presets/colors/fonts, undo/redo, reset, and export screenshots with live logs. All choices persist to the `edits` block of `storeframe.config.json` and are applied by `storeframe render` (including slide order/overrides/additions/removals).
