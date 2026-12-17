# storeframe.config.json Schema & Custom Template Contract

All relative paths (`template`, `rawDir`, `outDir`, `brand.iconPath`) resolve relative to the directory containing `storeframe.config.json`.

## Top-Level Fields

```json
{
  "template": "./template.html",
  "brand": {
    "name": { "zh-CN": "节律账本", "en-US": "Cadence" },
    "iconPath": "../assets/icon.png"
  },
  "locales": ["zh-CN", "en-US"],
  "rawDir": "../goldie/out/raw/iphone-6.9/{locale}",
  "outDir": "./out",
  "screenshotDevice": "iphone-6.3",
  "theme": {
    "preset": "editorial-warm",
    "tokens": { "--accent": "#e04f26" }
  },
  "targets": {
    "screenshots": true,
    "header": true,
    "search": true
  },
  "slides": [],
  "header": {},
  "search": {}
}
```

- **`template`** (optional): Path to a custom HTML entrypoint relative to `storeframe.config.json` (can also be overridden via CLI `--template <path>`). When omitted, the built-in editorial template is used.
- **Localized values**: Any text field accepts `"string"` or `{ "zh-CN": "...", "en-US": "..." }`.
- **`rawDir`**: Supports `{locale}` template; automatically falls back to the base directory without `{locale}` when a locale subfolder does not exist.
- **`screenshotDevice`** (optional, default `"iphone-6.3"`): Target App Store Connect screenshot slot. `iphone-6.3` → `1206 × 2622` (ASC default "iPhone with Dynamic Island / Medium Display"), `iphone-6.1` → `1179 × 2556`, `iphone-6.9` → `1320 × 2868` (legacy large display). Can be overridden per render with `--device <id>`.

---

## Custom Template Contract (when `template` is set)

When a custom `template.html` is active, `storeframe` mounts its directory at `/custom/` and provides:

### 1. Server Endpoints
- `/api/config.json`: Effective config JSON (GET) — saved structural edits (`edits.slides`) are already merged in.
- `/api/editor`: Editor capability descriptor (GET): `{ isCustom, layoutField, layouts, designVars, fontVars, fonts, frames, defaultFrame }`, derived from the template type plus optional `config.editor`.
- `/api/screens?locale=<loc>`: Lists raw PNG filenames available in `rawDir` for the screen picker.
- `/api/edits`: Visual-editor overrides. `GET` returns `{ edits }`; `PUT` with `{ "edits": { ... } }` persists them into the `edits` block of `storeframe.config.json` and returns `{ ok, edits, config }`.
- `/api/render`: `POST { locales: [...] }` runs the full renderer from Studio and returns `{ ok, locales, outDir, logs }`.
- `/raw/<locale>/<filename>`: Resolves and streams the raw simulator PNG from `rawDir`.
- `/brand-icon`: Streams `brand.iconPath` if configured.
- `/src/sdk.js`: Browser helper SDK.
- `/src/editor.js`: Visual editor module (`createEditor({ config, getLocale, onRerender?, onLocaleChange? })` → `{ apply, applyDesign, mount, refresh, setEnabled, isEnabled, getEdits, undo, redo }`).
- `/src/frames.css`: Shared device-frame art styles (linked by built-in templates; custom templates opt in by linking it and marking phone markup).
- `/assets/frames/<variant>.png`: Bundled bezel art (`17-pro-silver`, `17-pro-blue`, `17-pro-orange`; see `assets/frames/ATTRIBUTION.md`).

### 1b. Visual Editor Contract (optional, for custom templates)
```js
import { createEditor } from "/src/editor.js";
const editor = createEditor({
  config,
  getLocale: () => locale,
  onRerender: () => renderMain(), // optional: re-render DOM after slide order/layout/screen changes
});
// initial render, then:
editor.mount(document.getElementById("sf-edit-slot")); // toolbar toggle (opens the Studio side panel)
editor.apply(root); // applies persisted transforms + text overrides + design vars + frame
```
- `data-sf-move="<stable-id>"` on a draggable block. Transforms are stored in `edits.elements[id] = { dx, dy, rotate?, scale? }` (unscaled artboard px / degrees / factor) and applied via CSS `translate` / `rotate` / `scale`.
- `data-sf-text="<path>"` on a leaf text node. Overrides are stored in `edits.text[path][locale]`, or under `"*"` when the element also has `data-sf-scope="global"`. Use stable IDs in paths (not array indexes) so copy survives slide reordering.
- **Device frames (optional)**: link `<link rel="stylesheet" href="/src/frames.css">`, add `"frames": true` under `config.editor`, and mark each phone host with `data-sf-device` plus its clipping screen element with `data-sf-device-screen` (an optional decorative bezel wrapper can take `data-sf-device-chrome`). Keep the host's own width / absolute positioning / rotation classes; `frames.css` supplies `aspect-ratio`, the screen cutout rectangle and the bezel overlay. The editor sets `<html data-sf-frame="<variant>">` from `edits.design.frame` (or the config default), so switching is CSS-only, instant, and works in export captures.
- Call `editor.apply()` after re-rendering on locale/theme changes. Without `onRerender`, structural edits fall back to a page reload with the editor re-opened automatically.
- Editor UI language follows `getLocale()` (Chinese for `zh*`, English otherwise); auto-reopen state is kept in `sessionStorage["sf-ed-open"]` (skipped in export captures since `mount()` is only called outside export mode).

### 1c. `editor` Config Block (optional, custom template design schema)
```json
"editor": {
  "layouts": [{ "id": "hero", "label": "Hero" }, { "id": "obsidian", "label": "Obsidian" }],
  "designVars": [
    { "var": "--cl-primary", "label": "主色 Primary" },
    { "var": "--cl-ink", "label": "文字 Ink" }
  ],
  "fontVars": ["--font-display", "--font-body"],
  "fonts": [
    { "id": "default", "label": "默认字体", "value": "" },
    { "id": "system", "label": "系统字体", "value": "-apple-system, sans-serif" }
  ],
  "frames": true
}
```
- `layouts` are written to `slides[i].variant` for custom templates (built-in templates use `archetype` with a built-in list).
- `designVars` render color pickers; overrides are stored in `edits.design.vars` and applied as CSS custom properties on `document.documentElement` (including export captures). A font option with `value: ""` clears the override so the template's own CSS wins.
- `frames`: `true` exposes the bundled device frames (Silver / Deep Blue / Cosmic Orange / Screen only) in the Design panel; an array of `{ id, label, image }` declares custom frames styled by your own CSS (`html[data-sf-frame="<id>"]`); `false` hides the section. Built-in templates always expose the bundled frames. The default frame is top-level `"frame": "17-pro-silver"` (or `{ "variant": "..." }`), falling back to `17-pro-silver`; the Studio override is stored in `edits.design.frame` (picking the default clears the override).
- Built-in templates expose theme presets (`edits.design.preset`), token color pickers, and font stacks automatically.

### 1d. `edits` Data Model
```json
"edits": {
  "elements": { "slide:hero:phone": { "dx": 12, "dy": -8, "rotate": 4, "scale": 1.05 } },
  "text": { "slides.hero.headline.line1": { "zh-CN": "新的标题" } },
  "slides": {
    "order": ["hero", "dark"],
    "overrides": { "hero": { "screen": "02.png", "variant": "obsidian" } },
    "added": [{ "id": "hero-copy", "...": "full slide object" }],
    "removed": ["old-slide"]
  },
  "design": { "preset": "nordic-mint", "vars": { "--accent": "#157a5e" }, "frame": "17-pro-blue" }
}
```
`applyStructuralEdits()` in `src/edits.js` resolves `slides` into an effective config used by `/api/config.json` and `storeframe render`.

### 2. Browser SDK (`/src/sdk.js`)
```js
import { applyExportMode, getStoreframeContext, markReady } from "/src/sdk.js";

const ctx = await getStoreframeContext();
// ctx = { config, locale, locales, exportId, safezone, theme, pick(val), rawUrl(screen), brandIconUrl }

// Render DOM using data-export-id="<id>" and data-base-w="<logicalWidth>" + .slot-scaler ...
applyExportMode(ctx.exportId); // Isolates [data-export-id="<id>"] at (0,0) and hides [data-sf-chrome]
await markReady();             // Waits for fonts + images, scales Studio slots, sets __STOREFRAME_READY__ = true
```

### 3. Required `data-export-id` Elements & Logical Sizes

| Target | `data-export-id` | Logical Artboard Size | Capture Scale | Output PNG Size |
|---|---|---|---|---|
| Single screenshot slide | `<slide.id>` | `660 × 1434` | `3x`, scaled to `fitW × fitH` | `1206 × 2622` (default `iphone-6.3`; `1179 × 2556` / `1320 × 2868` selectable) |
| 2-tile panorama slide (`span: 2`) | `<slide.id>` | `1320 × 1434` | `3x`, scaled to `fitW × fitH` | Sliced into two `1206 × 2622` PNGs (same device target) |
| Header 16:9 | `header-16x9` | `2622 × 1475` | `2x` | `5244 × 2950` |
| Header Ultra-Wide | `header-wide` | `1920 × 823` | `2x` | `3840 × 1646` |
| Search 16:9 | `search-16x9` | `2622 × 1475` | `2x` | `5244 × 2950` |
| Search 3:2 | `search-3x2` | `1920 × 1280` | `2x` & `1x` | `3840 × 2560` & `1920 × 1280` |

Notes:
- Mark Studio toolbar/chrome elements with `data-sf-chrome` so `applyExportMode()` hides them automatically during export.
- Screenshot artboards stay authored at their logical `660 × 1434` (or `1320 × 1434`) size; during export the renderer passes `fitW` / `fitH` (CSS px of the target device) and `applyExportMode()` (SDK) or the built-in renderer scales `.slot-scaler` uniformly to cover that box, so no per-device CSS is needed.
- In custom template mode, set `"header": { "wideUltra": false }` or `"targets": { "header": false }` if you want to skip specific wide slots.

---

## Built-in Mode: Theme Presets & Slide Archetypes

When `template` is omitted, `storeframe` uses the built-in template:
- **Presets (`theme.preset`)**: `editorial-warm`, `obsidian-gold`, `nordic-mint`, `cobalt-studio` (tokens overridable via `theme.tokens`).
- **Archetypes (`slides[].archetype`)**: `hero-popout`, `dark-depth`, `panorama-bridge` (emits 2 tiles), `widgets`, `clean-tilt`.
- Reference working examples in `examples/cadence/` (built-in) and `examples/minimal-custom/` (custom Apple pure-white minimalist) inside the `storeframe` repository.
