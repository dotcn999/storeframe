# storeframe

Cross-platform App Store creative pipeline & Agent Skill designed to pair with **goldie** (`software-mansion-labs/goldie`).

- **goldie** drives the iOS simulator (`goldie capture`) to produce clean, status-bar-pinned raw app screens (`goldie/out/raw/iphone-6.9/*.png`).
- **storeframe** turns those raw PNGs into App Store **iPhone 6.9" Screenshots** (`1320 × 2868`), **Product Page Headers** (`5244 × 2950`, `3840 × 1646`), and **Search Results Creatives** (`5244 × 2950`, `3840 × 2560`, `1920 × 1280`), stripping alpha (`rgb24`) and verifying PNG dimensions automatically.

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

## Two Modes

1. **Built-in Editorial Mode**: Config-only setup using 4 curated palettes (`editorial-warm`, `obsidian-gold`, `nordic-mint`, `cobalt-studio`) and 5 slide archetypes (`hero-popout`, `dark-depth`, `panorama-bridge`, `widgets`, `clean-tilt`).
2. **Custom Template Mode (`--custom` / `"template": "./template.html"`)**: Write a completely bespoke HTML/CSS template per app importing `/src/sdk.js`—zero lock-in to any single visual style.

## Quick Workflow

```bash
# 1. Check environment
storeframe doctor

# 2. Capture raw screens in your app repo with Goldie
GOLDIE_CONFIG=goldie/goldie.config.ts goldie capture

# 3. Scaffold config (add --custom for a standalone template.html + template.css)
storeframe init --from-goldie goldie/out/raw/iphone-6.9 --custom

# 4. Render all configured locales
storeframe render --config storeframe/storeframe.config.json --locale all

# 5. Open interactive Studio
storeframe preview --config storeframe/storeframe.config.json
```

## Examples in This Repo

- Built-in editorial demo: `npm run demo` ([`examples/cadence`](./examples/cadence))
- Custom Apple-minimalist demo: `npm run demo:minimal` ([`examples/minimal-custom`](./examples/minimal-custom))
