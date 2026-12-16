import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import http from "node:http";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";
import { resolveRawFile, listRawScreens } from "./config.mjs";
import {
  applyStructuralEdits,
  isEditsEmpty,
  normalizeEdits,
  serializeEdits,
} from "./edits.js";
import { defaultFrameId, frameMetaList } from "./frames.js";

const BUILTIN_LAYOUTS = [
  { id: "hero-popout", label: "Hero Popout · 悬浮数据卡" },
  { id: "dark-depth", label: "Dark Depth · 深色双胶囊" },
  { id: "widgets", label: "Widgets · iOS 小组件" },
  { id: "clean-tilt", label: "Clean Tilt · 极简倾斜" },
];

const BUILTIN_DESIGN_VARS = [
  { var: "--accent", label: "强调色 Accent" },
  { var: "--champagne", label: "香槟色 Champagne" },
  { var: "--sage", label: "鼠尾草绿 Sage" },
  { var: "--canvas-light", label: "浅色画布" },
  { var: "--canvas-light-end", label: "浅色渐变末" },
  { var: "--canvas-dark", label: "深色画布" },
  { var: "--ink", label: "正文 Ink" },
  { var: "--ink-muted", label: "次要文字" },
];

const BUILTIN_FONTS = [
  { id: "default", label: "默认（Plus Jakarta Sans）", value: "" },
  {
    id: "system",
    label: "系统字体（SF Pro / PingFang）",
    value: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", sans-serif',
  },
  {
    id: "noto-sans",
    label: "Noto Sans SC",
    value: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: "serif",
    label: "衬线（Instrument Serif / Noto Serif SC）",
    value: '"Instrument Serif", "Noto Serif SC", Georgia, serif',
  },
];

/** Editor capability descriptor derived from the config + optional `config.editor` schema. */
export function buildEditorMeta(config) {
  const isCustom = Boolean(config._meta?.templatePath);
  const cfgEditor = config.editor && typeof config.editor === "object" ? config.editor : {};

  let layouts = Array.isArray(cfgEditor.layouts) ? cfgEditor.layouts : null;
  if (layouts) {
    layouts = layouts
      .map((item) =>
        typeof item === "string"
          ? { id: item, label: item }
          : item && typeof item.id === "string"
            ? { id: item.id, label: item.label || item.id }
            : null,
      )
      .filter(Boolean);
  }
  if (!layouts) {
    if (isCustom) {
      const ids = new Set();
      for (const slide of config.slides || []) if (slide?.variant) ids.add(slide.variant);
      for (const fallback of ["hero", "obsidian", "glacier", "private"]) ids.add(fallback);
      layouts = [...ids].map((id) => ({ id, label: id }));
    } else {
      layouts = BUILTIN_LAYOUTS;
    }
  }

  const designVars = Array.isArray(cfgEditor.designVars)
    ? cfgEditor.designVars
    : isCustom
      ? []
      : BUILTIN_DESIGN_VARS;
  const fontVars = Array.isArray(cfgEditor.fontVars)
    ? cfgEditor.fontVars
    : isCustom
      ? []
      : ["--sans"];
  const fonts = Array.isArray(cfgEditor.fonts) ? cfgEditor.fonts : isCustom ? [] : BUILTIN_FONTS;

  // Device frames: built-in templates always support the bundled art; custom
  // templates opt in with `editor.frames: true` (bundled variants) or pass a
  // custom array of { id, label, image } entries styled in their own CSS.
  let frames = [];
  if (cfgEditor.frames === false) {
    frames = [];
  } else if (Array.isArray(cfgEditor.frames)) {
    frames = cfgEditor.frames
      .map((item) =>
        typeof item === "string"
          ? frameMetaList().find((f) => f.id === item) || null
          : item && typeof item.id === "string"
            ? {
                id: item.id,
                label: item.label || item.id,
                labelEn: item.labelEn || item.label || item.id,
                image: typeof item.image === "string" ? item.image : "",
              }
            : null,
      )
      .filter(Boolean);
  } else if (!isCustom || cfgEditor.frames === true) {
    frames = frameMetaList();
  }

  return {
    isCustom,
    layoutField: isCustom ? "variant" : "archetype",
    layouts,
    designVars,
    fontVars,
    fonts,
    frames,
    defaultFrame: defaultFrameId(config),
  };
}

export const ENGINE_ROOT = resolve(import.meta.dirname, "..");

function isInside(rootDir, targetPath) {
  const rel = relative(rootDir, targetPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

/**
 * Return the HTTP entry URL path for either a custom template or the built-in template.
 */
export function getEntryPath(config) {
  if (config._meta?.templatePath) {
    return `/custom/${encodeURIComponent(basename(config._meta.templatePath))}`;
  }
  return "/src/templates.html";
}

function readRequestBody(req, limit = 1024 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        rejectBody(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rejectBody);
  });
}

/**
 * Persist visual-editor overrides (`edits`) into the config file on disk,
 * preserving all other fields and formatting with 2-space indentation.
 */
export async function writeEditsToConfig(configPath, edits) {
  const raw = JSON.parse(await readFile(configPath, "utf8"));
  if (isEditsEmpty(edits)) delete raw.edits;
  else raw.edits = serializeEdits(edits);
  const tmpPath = `${configPath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmpPath, JSON.stringify(raw, null, 2) + "\n", "utf8");
  await rename(tmpPath, configPath);
  return raw.edits || { elements: {}, text: {} };
}

/**
 * Start a local HTTP server serving the Storeframe HTML/CSS/JS engine alongside
 * the target project's config, custom template directory (`/custom/*`), raw
 * simulator PNGs (`/raw/<locale>/<file>`), and optional brand icon (`/brand-icon`).
 */
export function startStoreframeServer(config, port = 0) {
  const customDir = config._meta?.templateDir || null;
  let renderInProgress = false;

  return new Promise((resolveServer, rejectServer) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
        const reqQuery = (req.url || "").includes("?")
          ? (req.url || "").slice((req.url || "").indexOf("?"))
          : "";

        // Redirect the bare root to the entry document so relative assets
        // (./styles.css, ./template.css, ./renderer-client.js) resolve correctly.
        if (reqPath === "/") {
          res.writeHead(302, { Location: getEntryPath(config) + reqQuery });
          res.end();
          return;
        }

        if (reqPath === "/favicon.ico") {
          res.writeHead(204);
          res.end();
          return;
        }

        if (reqPath === "/api/config.json") {
          // Serve the effective config: structural edits (slide order, screen
          // / layout overrides, added or removed slides) are merged in so
          // templates and the CLI renderer see the same result.
          res.writeHead(200, { "Content-Type": MIME[".json"] });
          res.end(JSON.stringify(applyStructuralEdits(config, config.edits)));
          return;
        }

        if (reqPath === "/api/editor") {
          res.writeHead(200, { "Content-Type": MIME[".json"] });
          res.end(JSON.stringify(buildEditorMeta(config)));
          return;
        }

        if (reqPath === "/api/screens") {
          const urlObj = new URL(req.url || "/", "http://127.0.0.1");
          const locale = urlObj.searchParams.get("locale") || config.locales[0];
          const files = config.locales.includes(locale) ? await listRawScreens(config, locale) : [];
          res.writeHead(200, { "Content-Type": MIME[".json"] });
          res.end(JSON.stringify({ locale, files }));
          return;
        }

        if (reqPath === "/api/render" && req.method === "POST") {
          try {
            const configPath = config._meta?.configPath;
            if (!configPath) throw new Error("No config file bound to this preview server");
            const body = await readRequestBody(req);
            const parsedBody = JSON.parse(body || "{}");
            const requested = Array.isArray(parsedBody.locales) && parsedBody.locales.length > 0
              ? parsedBody.locales
              : config.locales;
            const locales = requested.filter((loc) => config.locales.includes(loc));
            if (locales.length === 0) throw new Error("No valid locales requested");
            if (renderInProgress) throw new Error("A render is already running");
            renderInProgress = true;
            const logs = [];
            const origLog = console.log;
            console.log = (...args) => {
              logs.push(args.map((a) => (typeof a === "string" ? a : String(a))).join(" "));
              origLog(...args);
            };
            try {
              const { renderAll } = await import("./engine.mjs");
              await renderAll({ configPath, locales });
            } finally {
              console.log = origLog;
              renderInProgress = false;
            }
            res.writeHead(200, { "Content-Type": MIME[".json"] });
            res.end(
              JSON.stringify({
                ok: true,
                locales,
                outDir: config._meta.outDir,
                logs,
              }),
            );
          } catch (err) {
            res.writeHead(400, { "Content-Type": MIME[".json"] });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (reqPath === "/api/edits" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": MIME[".json"] });
          res.end(JSON.stringify({ edits: normalizeEdits(config.edits) }));
          return;
        }

        if (reqPath === "/api/edits" && req.method === "PUT") {
          try {
            const configPath = config._meta?.configPath;
            if (!configPath) throw new Error("No config file bound to this preview server");
            const body = await readRequestBody(req);
            const parsedBody = JSON.parse(body || "{}");
            const edits = normalizeEdits(parsedBody.edits);
            config.edits = await writeEditsToConfig(configPath, edits);
            res.writeHead(200, { "Content-Type": MIME[".json"] });
            res.end(
              JSON.stringify({
                ok: true,
                edits: normalizeEdits(config.edits),
                config: applyStructuralEdits(config, config.edits),
              }),
            );
          } catch (err) {
            res.writeHead(400, { "Content-Type": MIME[".json"] });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (reqPath === "/brand-icon" && config.brand?.iconPath) {
          if (!existsSync(config.brand.iconPath)) {
            res.writeHead(404);
            res.end("Brand icon not found");
            return;
          }
          const data = await readFile(config.brand.iconPath);
          res.writeHead(200, {
            "Content-Type": MIME[extname(config.brand.iconPath).toLowerCase()] || "image/png",
          });
          res.end(data);
          return;
        }

        if (reqPath.startsWith("/raw/")) {
          const rest = reqPath.slice("/raw/".length);
          const slashIdx = rest.indexOf("/");
          if (slashIdx === -1) {
            res.writeHead(400);
            res.end("Invalid /raw/<locale>/<file> path");
            return;
          }
          const locale = rest.slice(0, slashIdx);
          const filename = rest.slice(slashIdx + 1);
          const filePath = resolveRawFile(config, locale, filename);
          if (!existsSync(filePath)) {
            res.writeHead(404);
            res.end(`Raw file not found: ${filePath}`);
            return;
          }
          const data = await readFile(filePath);
          res.writeHead(200, { "Content-Type": MIME[".png"] });
          res.end(data);
          return;
        }

        if (reqPath.startsWith("/custom/") && customDir) {
          const relCustom = reqPath.slice("/custom/".length);
          const fullCustom = resolve(customDir, relCustom);
          if (!isInside(customDir, fullCustom)) {
            res.writeHead(403);
            res.end("Forbidden");
            return;
          }
          const data = await readFile(fullCustom);
          res.writeHead(200, {
            "Content-Type": MIME[extname(fullCustom).toLowerCase()] || "application/octet-stream",
          });
          res.end(data);
          return;
        }

        const safePath = reqPath === "/" ? getEntryPath(config) : reqPath;
        if (safePath.startsWith("/custom/") && customDir) {
          const relCustom = safePath.slice("/custom/".length);
          const fullCustom = resolve(customDir, relCustom);
          if (!isInside(customDir, fullCustom)) {
            res.writeHead(403);
            res.end("Forbidden");
            return;
          }
          const data = await readFile(fullCustom);
          res.writeHead(200, {
            "Content-Type": MIME[extname(fullCustom).toLowerCase()] || "application/octet-stream",
          });
          res.end(data);
          return;
        }

        const fullPath = resolve(ENGINE_ROOT, "." + safePath.replace(/^\/+/, "/"));
        if (!isInside(ENGINE_ROOT, fullPath)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        const data = await readFile(fullPath);
        res.writeHead(200, {
          "Content-Type": MIME[extname(fullPath).toLowerCase()] || "application/octet-stream",
        });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("Not found");
      }
    });

    server.on("error", rejectServer);
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      resolveServer({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}
