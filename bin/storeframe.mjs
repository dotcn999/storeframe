#!/usr/bin/env node
import { resolve } from "node:path";
import { loadConfig, scaffoldConfig } from "../src/config.mjs";
import { renderAll, runDoctor, startPreviewServer } from "../src/engine.mjs";

function printHelp() {
  console.log(`storeframe - Config-driven & custom-template App Store creative renderer

Usage:
  storeframe init    [--from-goldie <dir>] [--out <path>] [--custom]
  storeframe render  [--config <path>] [--template <path>] [--locale <loc|all>] [--only screenshots|header|search] [--theme <preset>] [--device iphone-6.3|iphone-6.1|iphone-6.9] [--skip-board]
  storeframe preview [--config <path>] [--template <path>] [--port <port>]
  storeframe doctor  [--config <path>] [--template <path>]
  storeframe help

Presets (built-in template): editorial-warm | obsidian-gold | nordic-mint | cobalt-studio
Screenshot devices: iphone-6.3 (default, 1206x2622, ASC medium display) | iphone-6.1 (1179x2556) | iphone-6.9 (1320x2868)
Custom templates: pass --custom on init or set "template": "./template.html" in config.
`);
}

function getFlag(args, name, fallback = null) {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")) {
    return args[idx + 1];
  }
  return fallback;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  const cwd = process.cwd();
  const defaultConfig = resolve(cwd, "storeframe/storeframe.config.json");

  if (cmd === "init") {
    const fromGoldieDir = getFlag(args, "--from-goldie");
    const outPath = getFlag(args, "--out", "storeframe/storeframe.config.json");
    const customTemplate = args.includes("--custom");
    const res = await scaffoldConfig({ cwd, fromGoldieDir, outPath, customTemplate });
    for (const file of res.createdFiles) {
      console.log(`Created: ${file}`);
    }
    console.log(`Raw dir scanned: ${res.rawDir} (${res.detectedCount} PNGs found)`);
    return;
  }

  if (cmd === "render") {
    const configPath = getFlag(args, "--config", defaultConfig);
    const localeArg = getFlag(args, "--locale");
    const only = getFlag(args, "--only");
    const themeOverride = getFlag(args, "--theme");
    const templateOverride = getFlag(args, "--template");
    const deviceOverride = getFlag(args, "--device");
    const skipBoard = args.includes("--skip-board");

    const cfg = await loadConfig(configPath, { templateOverride });
    const locales =
      localeArg === "all"
        ? cfg.locales
        : localeArg
          ? localeArg.split(",").map((s) => s.trim())
          : [cfg.locales[0]];

    await renderAll({ configPath, locales, only, skipBoard, themeOverride, templateOverride, deviceOverride });
    return;
  }

  if (cmd === "preview") {
    const configPath = getFlag(args, "--config", defaultConfig);
    const templateOverride = getFlag(args, "--template");
    const port = Number(getFlag(args, "--port", "4322"));
    await startPreviewServer({ configPath, port, templateOverride });
    return;
  }

  if (cmd === "doctor") {
    const configPath = getFlag(args, "--config");
    const templateOverride = getFlag(args, "--template");
    await runDoctor({ configPath, templateOverride });
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
