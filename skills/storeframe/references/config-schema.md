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

---

## Custom Template Contract (when `template` is set)

When a custom `template.html` is active, `storeframe` mounts its directory at `/custom/` and provides:

### 1. Server Endpoints
- `/api/config.json`: Normalized config JSON.
- `/raw/<locale>/<filename>`: Resolves and streams the raw simulator PNG from `rawDir`.
- `/brand-icon`: Streams `brand.iconPath` if configured.
- `/src/sdk.js`: Browser helper SDK.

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
| Single screenshot slide | `<slide.id>` | `660 × 1434` | `2x` | `1320 × 2868` |
| 2-tile panorama slide (`span: 2`) | `<slide.id>` | `1320 × 1434` | `2x` | Sliced into two `1320 × 2868` PNGs |
| Header 16:9 | `header-16x9` | `2622 × 1475` | `2x` | `5244 × 2950` |
| Header Ultra-Wide | `header-wide` | `1920 × 823` | `2x` | `3840 × 1646` |
| Search 16:9 | `search-16x9` | `2622 × 1475` | `2x` | `5244 × 2950` |
| Search 3:2 | `search-3x2` | `1920 × 1280` | `2x` & `1x` | `3840 × 2560` & `1920 × 1280` |

Notes:
- Mark Studio toolbar/chrome elements with `data-sf-chrome` so `applyExportMode()` hides them automatically during export.
- In custom template mode, set `"header": { "wideUltra": false }` or `"targets": { "header": false }` if you want to skip specific wide slots.

---

## Built-in Mode: Theme Presets & Slide Archetypes

When `template` is omitted, `storeframe` uses the built-in template:
- **Presets (`theme.preset`)**: `editorial-warm`, `obsidian-gold`, `nordic-mint`, `cobalt-studio` (tokens overridable via `theme.tokens`).
- **Archetypes (`slides[].archetype`)**: `hero-popout`, `dark-depth`, `panorama-bridge` (emits 2 tiles), `widgets`, `clean-tilt`.
- Reference working examples in `examples/cadence/` (built-in) and `examples/minimal-custom/` (custom Apple pure-white minimalist) inside the `storeframe` repository.
