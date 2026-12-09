import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";
import { resolveRawFile } from "./config.mjs";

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

/**
 * Start a local HTTP server serving the Storeframe HTML/CSS/JS engine alongside
 * the target project's config, custom template directory (`/custom/*`), raw
 * simulator PNGs (`/raw/<locale>/<file>`), and optional brand icon (`/brand-icon`).
 */
export function startStoreframeServer(config, port = 0) {
  const customDir = config._meta?.templateDir || null;

  return new Promise((resolveServer, rejectServer) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);

        if (reqPath === "/api/config.json") {
          res.writeHead(200, { "Content-Type": MIME[".json"] });
          res.end(JSON.stringify(config));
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
