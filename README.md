English | [中文](./README.zh-CN.md)

# storeframe

Cross-platform App Store creative pipeline & Agent Skill designed to pair with **[goldie](https://github.com/software-mansion-labs/goldie)**.

- **goldie** drives the iOS simulator (`goldie capture`) to produce clean, status-bar-pinned raw app screens (`goldie/out/raw/iphone-6.9/*.png`).
- **storeframe** turns those raw PNGs into upload-ready App Store **iPhone 6.3" Screenshots** (`1206 × 2622` — App Store Connect's default **iPhone with Dynamic Island / Medium Display** slot; `1179 × 2556` for 6.1" and `1320 × 2868` for legacy 6.9" are selectable), **Product Page Headers** (`5244 × 2950`, `3840 × 1646`), and **Search Results Creatives** (`5244 × 2950`, `3840 × 2560`, `1920 × 1280`), stripping alpha (`rgb24`) and verifying PNG dimensions automatically.

## Prerequisites

- **Node.js** 20+
- **ffmpeg** on `PATH` (`brew install ffmpeg` on macOS, `apt install ffmpeg` on Linux, `winget install ffmpeg` on Windows)
- **Google Chrome** or Playwright Chromium (`npx playwright install chromium`, or set `STOREFRAME_BROWSER=/path/to/chrome`)

## Install CLI & Agent Skill

Install the CLI:

```bash
npm i -g github:dotcn999/storeframe
# or if published to npm: npm i -g storeframe / npx -y storeframe <command>
```

Install the Skill for **Claude Code, Codex, Cursor, or Antigravity**:

```bash
npx skills add dotcn999/storeframe
```

Or copy [`skills/storeframe`](./skills/storeframe) manually into your agent's skills directory:
- **Claude Code**: `~/.claude/skills/storeframe`
- **Codex**: `~/.codex/skills/storeframe`
- **Cursor / OpenClaw / Agents**: `~/.agents/skills/storeframe`
- **Antigravity**: `~/.gemini/config/skills/storeframe`

## Two Rendering Modes

1. **Built-in Editorial Mode**: Config-only setup using 4 curated palettes (`editorial-warm`, `obsidian-gold`, `nordic-mint`, `cobalt-studio`) and 5 slide archetypes (`hero-popout`, `dark-depth`, `panorama-bridge`, `widgets`, `clean-tilt`).
2. **Custom Template Mode (`--custom` / `"template": "./template.html"`)**: Write a completely bespoke HTML/CSS template per app importing `/src/sdk.js`—zero lock-in to any single visual style.

## Use with a Coding Agent (Recommended)

Once `goldie` and `storeframe` are installed in your global skills directory, open your mobile app repository in **Claude Code, Codex, Cursor, or Antigravity** and prompt in plain language:

- **Create a bespoke visual style tailored to your app**:
  > "Use `goldie` to capture raw simulator screenshots of this app, then use `storeframe` in custom template mode to design bespoke App Store screenshots, Header banners, and Search Results creatives (in English and Chinese) matching our app's brand."
- **Quick generation with a built-in preset**:
  > "Capture raw screens with `goldie`, then render the full App Store screenshot, Header, and Search Results suite using `storeframe`'s `nordic-mint` preset."
- **Use existing raw screenshots (skip Goldie)**:
  > "I placed raw screenshots in `screenshots/raw/`. Use `storeframe --custom` to create a minimalist set of App Store screenshots, Header banners, and Search Results graphics."

The agent will scaffold the config, author the copy/template, render all sizes without alpha channels, and visually inspect `preview-board.png`. Follow-up edits work in natural language too (e.g., *"make the headlines larger"* or *"switch slide 3 to a light canvas"*).

## Manual CLI Workflow

Run from the root of your mobile app repository:

```bash
# 1. Check environment
storeframe doctor

# 2. Capture raw screens in your app repo with Goldie
GOLDIE_CONFIG=goldie/goldie.config.ts goldie capture

# 3. Scaffold config (add --custom for a standalone template.html + template.css)
storeframe init --from-goldie goldie/out/raw/iphone-6.9 --custom

# 4. Render all configured locales
storeframe render --config storeframe/storeframe.config.json --locale all

# 5. Open interactive Studio (live locale switcher, preset preview, Header safe-zone overlay, visual drag editing)
storeframe preview --config storeframe/storeframe.config.json
```

Useful flags:
- Render a single slot: `--only screenshots`, `--only header`, or `--only search`
- Try another built-in preset: `--theme cobalt-studio`
- Override template path: `--template ./my-style.html`
- Screenshot device slot: `--device iphone-6.3` (default, `1206 × 2622`), `--device iphone-6.1` (`1179 × 2556`), or `--device iphone-6.9` (`1320 × 2868`); or set `"screenshotDevice"` in config.

### Visual Editing (Studio Side Panel)

In Studio, click **Edit visually** (`可视化编辑`) to open the drag layer and the Studio side panel:

**Canvas**
- **Drag** any phone, headline, card, pill, widget, or badge to move it (offsets stored in artboard pixels, so exports match the preview).
- Selected blocks show a **frame aligned to the element**: drag the **corner handles** to scale proportionally (opposite corner stays anchored; hold `Alt` to scale from center, `Shift` snaps to 5% steps), and drag the **round handle above the top edge** to rotate directly (0.1° precision, hold `Shift` to snap to 15°). A live readout next to the pointer shows the angle / scale; press `Esc` mid-drag to cancel.
- **Double-click** any text to edit inline; `Enter` commits, `Esc` cancels. Overrides are stored per locale.
- **Arrow keys** nudge the selected block by 1px (`Shift` = 10px); `Esc` deselects. `⌘/Ctrl+Z` and `⇧⌘/Ctrl+Z` undo/redo.

**Pages panel**
- Reorder slides by dragging the handle or using ↑/↓, and **duplicate / delete** slides.
- Switch each slide's **layout** (`archetype` for built-in, `variant` for custom templates; panorama slides stay fixed).
- Change each slide's **screen** by clicking thumbnails listed from `rawDir`.
- Edit all copy fields of the active slide in the sidebar (synced with inline editing).

**Element panel**
- Numeric **X / Y / rotate / scale** controls for the selected block, plus **Reset element**. Drag the X / Y / rotate / scale labels horizontally to **scrub** values (`Shift` = 10× speed, `Alt` = 0.1×); the inputs stay in sync.

**Design panel**
- **Device frame**: switch real iPhone 17 Pro bezel art between Silver (`17-pro-silver`), Deep Blue (`17-pro-blue`), Cosmic Orange (`17-pro-orange`) and Screen only (`none`). The bezel PNGs in `assets/frames/` have a transparent screen cutout and Dynamic Island, so screenshots composite behind them automatically. Default is `17-pro-silver`; set top-level `"frame": "17-pro-blue"` to change the default. The choice is stored in `edits.design.frame`.
- Built-in template: 4 **theme preset** swatches, color pickers for accent / champagne / sage / canvas / ink tokens, and font stack presets.
- Custom templates: color pickers and font choices declared through the optional `editor` block in `storeframe.config.json`; add `"editor": { "frames": true }` to reuse the bundled device frames.

**Export panel**
- Pick the current locale or all locales and click **导出截图** (`Export`) to run the same renderer from Studio, with a live log and output path.

**Reset / history**: footer **重置全部** clears every override (undoable); save status is shown next to it, and failed saves can be retried in place.

All edits are saved automatically to `storeframe.config.json` under `edits` (`elements` transforms, `text` per-locale copy, `slides` order/overrides/added/removed, `design` preset + device frame + CSS variable overrides), and `storeframe render` applies them automatically. Custom templates opt in by importing `/src/editor.js`, marking draggable blocks with `data-sf-move="<id>"` and editable text leaves with `data-sf-text="<path>"`, and optionally passing an `onRerender` callback so structural edits re-render without a page reload; to use the device frames, also link `/src/frames.css` and mark phone hosts with `data-sf-device` / `data-sf-device-screen` — see `storeframe init --custom` and `skills/storeframe/references/config-schema.md`.

## Output & App Store Connect Mapping

Rendered `rgb24` (alpha-free) PNGs are saved under `storeframe/out/<locale>/`:

| Output Path | Dimensions | App Store Connect Slot |
|---|---|---|
| `screenshots/*.png` | `1206 × 2622` (default, 6.3") · `1179 × 2556` (6.1") · `1320 × 2868` (6.9") | **App Previews and Screenshots** → iPhone with Dynamic Island (Medium Display) |
| `header/header-*.png` | `5244 × 2950`, `3840 × 1646` | **Header and Search Results** → **Header** |
| `search/search-*.png` | `5244 × 2950`, `3840 × 2560`, `1920 × 1280` | **Header and Search Results** → **Search Results** |
| `preview-board.png` | Contact sheet | Local visual review (do not upload) |

## Examples in This Repo

- Built-in editorial demo: `npm run demo` ([`examples/cadence`](./examples/cadence))
- Custom Apple-minimalist demo: `npm run demo:minimal` ([`examples/minimal-custom`](./examples/minimal-custom))
