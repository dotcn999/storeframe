/**
 * Edit-override data model shared by the Studio browser client, the local
 * server, and the CLI renderer. Persisted under `edits` in
 * storeframe.config.json (compact form, see serializeEdits):
 *
 *   "edits": {
 *     "elements": { "slide:hero:phone": { "dx": 12, "dy": -8, "rotate": 4, "scale": 1.05 } },
 *     "text": { "slides.hero.headline.line1": { "zh-CN": "新的标题" } },
 *     "slides": {
 *       "order": ["hero", "dark"],
 *       "overrides": { "hero": { "screen": "02.png", "variant": "obsidian" } },
 *       "added": [ { "id": "hero-copy", ...full slide object... } ],
 *       "removed": ["old-slide"]
 *     },
 *     "design": { "preset": "nordic-mint", "vars": { "--accent": "#157a5e" }, "frame": "17-pro-blue" }
 *   }
 *
 * `elements` offsets are in unscaled artboard pixels keyed by `data-sf-move`.
 * `text` overrides are keyed by `data-sf-text` path then locale ("*" means
 * locale-independent). `slides` and `design` are structural / global edits
 * merged into the effective config served to templates and used by `render`.
 */

function round(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function toFinite(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function normalizeEdits(input) {
  const elements = {};
  const text = {};
  const slides = { order: [], overrides: {}, added: [], removed: [] };
  const design = { preset: "", vars: {}, frame: "" };

  if (!isPlainObject(input)) return { elements, text, slides, design };

  /* ---------- element transforms ---------- */
  if (isPlainObject(input.elements)) {
    for (const [id, raw] of Object.entries(input.elements)) {
      if (!id || !isPlainObject(raw)) continue;
      const entry = {};
      const dx = toFinite(raw.dx);
      const dy = toFinite(raw.dy);
      const rotate = toFinite(raw.rotate);
      const scale = toFinite(raw.scale);
      if (dx !== null && dx !== 0) entry.dx = round(dx, 2);
      if (dy !== null && dy !== 0) entry.dy = round(dy, 2);
      if (rotate !== null && rotate !== 0) entry.rotate = round(rotate, 1);
      if (scale !== null && scale > 0 && round(scale, 3) !== 1) entry.scale = round(scale, 3);
      if (Object.keys(entry).length > 0) elements[id] = entry;
    }
  }

  /* ---------- text overrides ---------- */
  if (isPlainObject(input.text)) {
    for (const [path, raw] of Object.entries(input.text)) {
      if (!path || !isPlainObject(raw)) continue;
      const entry = {};
      for (const [locale, value] of Object.entries(raw)) {
        if (typeof value === "string") entry[locale] = value;
      }
      if (Object.keys(entry).length > 0) text[path] = entry;
    }
  }

  /* ---------- structural slide edits ---------- */
  const rawSlides = isPlainObject(input.slides) ? input.slides : {};
  if (Array.isArray(rawSlides.order)) {
    slides.order = [...new Set(rawSlides.order.filter((id) => typeof id === "string" && id))];
  }
  if (Array.isArray(rawSlides.removed)) {
    slides.removed = [...new Set(rawSlides.removed.filter((id) => typeof id === "string" && id))];
  }
  if (Array.isArray(rawSlides.added)) {
    const seen = new Set();
    for (const item of rawSlides.added) {
      if (!isPlainObject(item) || typeof item.id !== "string" || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      try {
        slides.added.push(JSON.parse(JSON.stringify(item)));
      } catch {
        /* ignore unserializable */
      }
    }
  }
  if (isPlainObject(rawSlides.overrides)) {
    for (const [id, raw] of Object.entries(rawSlides.overrides)) {
      if (!id || !isPlainObject(raw)) continue;
      const entry = {};
      for (const [key, value] of Object.entries(raw)) {
        if (key === "id") continue;
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
          entry[key] = value;
        }
      }
      if (Object.keys(entry).length > 0) slides.overrides[id] = entry;
    }
  }

  /* ---------- global design overrides ---------- */
  const rawDesign = isPlainObject(input.design) ? input.design : {};
  if (typeof rawDesign.preset === "string") design.preset = rawDesign.preset;
  if (typeof rawDesign.frame === "string" && rawDesign.frame.trim()) {
    design.frame = rawDesign.frame.trim();
  }
  if (isPlainObject(rawDesign.vars)) {
    for (const [name, value] of Object.entries(rawDesign.vars)) {
      if (typeof name === "string" && name.startsWith("--") && typeof value === "string" && value) {
        design.vars[name] = value;
      }
    }
  }

  return { elements, text, slides, design };
}

/** Compact, file-friendly form: omits empty sections. */
export function serializeEdits(input) {
  const n = normalizeEdits(input);
  const out = {};
  if (Object.keys(n.elements).length > 0) out.elements = n.elements;
  if (Object.keys(n.text).length > 0) out.text = n.text;
  const slides = {};
  if (n.slides.order.length > 0) slides.order = n.slides.order;
  if (Object.keys(n.slides.overrides).length > 0) slides.overrides = n.slides.overrides;
  if (n.slides.added.length > 0) slides.added = n.slides.added;
  if (n.slides.removed.length > 0) slides.removed = n.slides.removed;
  if (Object.keys(slides).length > 0) out.slides = slides;
  const design = {};
  if (n.design.preset) design.preset = n.design.preset;
  if (n.design.frame) design.frame = n.design.frame;
  if (Object.keys(n.design.vars).length > 0) design.vars = n.design.vars;
  if (Object.keys(design).length > 0) out.design = design;
  return out;
}

export function isEditsEmpty(edits) {
  return Object.keys(serializeEdits(edits)).length === 0;
}

/**
 * Resolve structural edits (slide order, per-slide field overrides, added and
 * removed slides) into a new config object. Text overrides are NOT merged here
 * because they are locale-specific and applied client-side by the editor.
 */
export function applyStructuralEdits(config, rawEdits) {
  const edits = normalizeEdits(rawEdits);
  const baseSlides = Array.isArray(config.slides) ? config.slides : [];
  const removed = new Set(edits.slides.removed);
  const overrides = edits.slides.overrides;

  const merged = [];
  for (const slide of baseSlides) {
    if (!slide || typeof slide !== "object" || removed.has(slide.id)) continue;
    const ov = overrides[slide.id];
    merged.push(ov ? { ...slide, ...ov } : { ...slide });
  }

  const existing = new Set(merged.map((s) => s.id));
  for (const added of edits.slides.added) {
    if (!added || typeof added.id !== "string" || removed.has(added.id) || existing.has(added.id)) continue;
    const ov = overrides[added.id];
    merged.push(ov ? { ...added, ...ov } : { ...added });
    existing.add(added.id);
  }

  // Saved order decides first; slides not listed keep their relative position after.
  const byId = new Map(merged.map((s) => [s.id, s]));
  const ordered = [];
  const seen = new Set();
  for (const id of edits.slides.order) {
    if (byId.has(id) && !seen.has(id)) {
      ordered.push(byId.get(id));
      seen.add(id);
    }
  }
  for (const slide of merged) {
    if (!seen.has(slide.id)) ordered.push(slide);
  }

  return { ...config, slides: ordered };
}
