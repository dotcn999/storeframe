/**
 * Storeframe visual editor — canvas drag layer + inline text + a Studio side
 * panel for per-slide and global design edits.
 *
 * Template contract:
 *   data-sf-move="<move-id>"   draggable block; transforms stored in edits.elements
 *                              ({ dx, dy, rotate, scale }, in artboard pixels / degrees)
 *   data-sf-text="<text-path>" editable leaf text; overrides stored in edits.text
 *   data-sf-scope="global"     on a text leaf: store the override under "*"
 *
 * All edits are persisted to storeframe.config.json through `PUT /api/edits`.
 * The server merges structural edits (slide order / overrides / added / removed)
 * into `/api/config.json`, so the preview, `storeframe render`, and custom
 * templates all see the same effective config.
 */

import { normalizeEdits, serializeEdits, isEditsEmpty } from "./edits.js";
import { PRESET_KEYS, THEME_PRESETS } from "./themes.js";
import { DEFAULT_FRAME_ID, frameVariant, normalizeFrameId } from "./frames.js";

const MIN_DRAG_PX = 3;
const SAVE_DEBOUNCE_MS = 350;
const REOPEN_KEY = "sf-ed-open";
const RGB_COMPANION = {
  "--accent": "--accent-rgb",
  "--champagne": "--champagne-rgb",
  "--sage": "--sage-rgb",
};

const EDITOR_CSS = `
:root { --sf-ed-w: 356px; }
body.sf-ed-on {
  -webkit-user-select: none;
  user-select: none;
  padding-inline-end: var(--sf-ed-w) !important;
}
body.sf-ed-on [data-sf-move],
body.sf-ed-on [data-sf-text] {
  cursor: move;
}
body.sf-ed-on [data-sf-move] {
  pointer-events: auto;
}
body.sf-ed-on img {
  -webkit-user-drag: none;
  user-drag: none;
}
body.sf-ed-on [contenteditable="true"],
body.sf-ed-on [contenteditable="plaintext-only"] {
  cursor: text !important;
  outline: none !important;
  -webkit-user-select: text !important;
  user-select: text !important;
  background: rgba(224, 79, 38, 0.16) !important;
  box-shadow: 0 0 0 2px rgba(224, 79, 38, 0.95) !important;
  border-radius: 4px;
}
.sf-ed-slide-hl {
  outline: 2px solid rgba(224, 79, 38, 0.85) !important;
  outline-offset: 4px;
}
.sf-ed-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 9998;
}
.sf-ed-hover,
.sf-ed-sel {
  position: absolute;
  display: none;
  transform-origin: center center;
}
.sf-ed-hover {
  border: 1.5px dashed rgba(224, 79, 38, 0.9);
  background: rgba(224, 79, 38, 0.06);
  border-radius: 2px;
}
.sf-ed-sel {
  border: 1.5px solid #e04f26;
  background: rgba(224, 79, 38, 0.03);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.8), 0 4px 18px rgba(0, 0, 0, 0.18);
  pointer-events: none;
  --sf-ed-rot: 0deg;
}
.sf-ed-h {
  position: absolute;
  pointer-events: auto;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  box-sizing: border-box;
}
.sf-ed-h-corner {
  inline-size: 10px;
  block-size: 10px;
  background: #fff;
  border: 1.5px solid #e04f26;
  border-radius: 3px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
}
.sf-ed-h-nw { left: 0; top: 0; transform: translate(-50%, -50%); }
.sf-ed-h-ne { left: 100%; top: 0; transform: translate(-50%, -50%); }
.sf-ed-h-se { left: 100%; top: 100%; transform: translate(-50%, -50%); }
.sf-ed-h-sw { left: 0; top: 100%; transform: translate(-50%, -50%); }
.sf-ed-sel.is-tiny .sf-ed-h-corner,
.sf-ed-sel.no-handles .sf-ed-h { display: none; }
.sf-ed-h-rot {
  left: 50%;
  top: 0;
  inline-size: 22px;
  block-size: 22px;
  display: inline-grid;
  place-items: center;
  transform: translate(-50%, calc(-100% - 24px));
  border-radius: 50%;
  background: #fff;
  border: 1.5px solid #e04f26;
  color: #e04f26;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M12 4a8 8 0 1 1-7.4 5' fill='none' stroke='white' stroke-width='4.5' stroke-linecap='round'/%3E%3Cpath d='M12 4a8 8 0 1 1-7.4 5' fill='none' stroke='%23111827' stroke-width='2.2' stroke-linecap='round'/%3E%3Cpath d='M2.2 3.2 4.5 9.8 10.2 6.5' fill='none' stroke='white' stroke-width='4.5' stroke-linejoin='round' stroke-linecap='round'/%3E%3Cpath d='M2.2 3.2 4.5 9.8 10.2 6.5' fill='none' stroke='%23111827' stroke-width='2.2' stroke-linejoin='round' stroke-linecap='round'/%3E%3C/svg%3E") 12 12, crosshair;
}
.sf-ed-h-rot::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 100%;
  width: 1px;
  height: 24px;
  margin-left: -0.5px;
  background: #e04f26;
  pointer-events: none;
}
.sf-ed-h-rot svg {
  display: block;
  inline-size: 12px;
  block-size: 12px;
  transform: rotate(var(--sf-ed-rot, 0deg));
  pointer-events: none;
}
.sf-ed-h-rot:hover { background: #fff1ec; }
.sf-ed-tag {
  position: absolute;
  display: none;
  background: #e04f26;
  color: #fff;
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  padding: 4px 7px;
  border-radius: 5px 5px 5px 0;
  white-space: nowrap;
  letter-spacing: 0.01em;
  pointer-events: none;
  transform: translateY(calc(-100% - 6px));
}
.sf-ed-tag.below {
  transform: translateY(6px);
  border-radius: 0 5px 5px 5px;
}
.sf-ed-readout {
  position: absolute;
  display: none;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(17, 24, 39, 0.92);
  color: #fff;
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
  font-variant-numeric: tabular-nums;
}
.sf-ed-hint {
  position: fixed;
  inset-inline-start: calc((100% - var(--sf-ed-w)) / 2);
  inset-block-end: 18px;
  transform: translateX(-50%);
  z-index: 10000;
  pointer-events: none;
  padding: 9px 18px;
  border-radius: 999px;
  background: rgba(20, 21, 24, 0.92);
  border: 1px solid rgba(244, 240, 231, 0.16);
  color: #f4f0e7;
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
}
.sf-ed-controls {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.sf-ed-controls > button {
  appearance: none;
  border: 1px solid rgba(244, 240, 231, 0.16);
  background: rgba(244, 240, 231, 0.06);
  color: #f4f0e7;
  padding: 8px 16px;
  border-radius: 999px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.sf-ed-controls > button:hover {
  background: rgba(244, 240, 231, 0.12);
}
.sf-ed-controls > button.active {
  background: #e04f26;
  border-color: #e04f26;
  color: #ffffff;
}

/* ================= SIDE PANEL ================= */
.sf-ed-panel {
  position: fixed;
  inset-block: 0;
  inset-inline-end: 0;
  inline-size: min(var(--sf-ed-w), 100vw);
  z-index: 9999;
  display: flex;
  flex-direction: column;
  background: #faf9f7;
  color: #1d2129;
  border-inline-start: 1px solid rgba(15, 23, 42, 0.1);
  box-shadow: -18px 0 48px rgba(15, 23, 42, 0.14);
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif;
  font-size: 12px;
  line-height: 1.45;
  text-align: start;
  -webkit-font-smoothing: antialiased;
  letter-spacing: 0;
  -webkit-user-select: text;
  user-select: text;
}
.sf-ed-panel[hidden] { display: none; }
.sf-ed-panel *, .sf-ed-panel *::before, .sf-ed-panel *::after { box-sizing: border-box; }
.sf-ed-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px 10px;
  border-block-end: 1px solid rgba(15, 23, 42, 0.08);
}
.sf-ed-panel-title { display: flex; flex-direction: column; gap: 2px; }
.sf-ed-panel-title strong { font-size: 14px; font-weight: 700; letter-spacing: -0.01em; color: #14181f; }
.sf-ed-panel-title span { font-size: 11px; color: #6b7280; }
.sf-ed-icon-btn {
  appearance: none;
  display: inline-grid;
  place-items: center;
  inline-size: 28px;
  block-size: 28px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 8px;
  background: #ffffff;
  color: #4b5563;
  font-size: 12px;
  cursor: pointer;
}
.sf-ed-icon-btn:hover { background: rgba(15, 23, 42, 0.06); color: #111827; }
.sf-ed-panel-locales {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 16px;
  border-block-end: 1px solid rgba(15, 23, 42, 0.08);
}
.sf-ed-locale {
  appearance: none;
  border: 1px solid rgba(15, 23, 42, 0.14);
  background: #ffffff;
  color: #5b6472;
  padding: 4px 10px;
  border-radius: 999px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.sf-ed-locale:hover { color: #111827; border-color: rgba(15, 23, 42, 0.3); }
.sf-ed-locale.is-active { background: #e04f26; border-color: #e04f26; color: #fff; }
.sf-ed-panel-scroll {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px 0 16px;
}
.sf-ed-panel-scroll::-webkit-scrollbar { inline-size: 8px; }
.sf-ed-panel-scroll::-webkit-scrollbar-thumb { background: rgba(15, 23, 42, 0.18); border-radius: 999px; }
.sf-ed-sec {
  padding: 14px 16px 16px;
  border-block-end: 1px solid rgba(15, 23, 42, 0.08);
}
.sf-ed-sec:last-child { border-block-end: none; }
.sf-ed-sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-block-end: 10px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #7a8291;
}
.sf-ed-sec-head em { font-style: normal; font-weight: 500; letter-spacing: 0; text-transform: none; font-size: 11px; color: #8b93a1; }
.sf-ed-muted { color: #6b7280; font-size: 11.5px; line-height: 1.6; margin: 0; }
.sf-ed-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: #4b5563; }
.sf-ed-label { font-size: 11.5px; color: #4b5563; }

/* ---- buttons ---- */
.sf-ed-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  block-size: 30px;
  padding: 0 12px;
  border: 1px solid rgba(15, 23, 42, 0.15);
  border-radius: 8px;
  background: #ffffff;
  color: #1f2937;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}
.sf-ed-btn:hover:not([disabled]) { background: rgba(15, 23, 42, 0.05); border-color: rgba(15, 23, 42, 0.24); }
.sf-ed-btn[disabled] { opacity: 0.4; cursor: not-allowed; }
.sf-ed-btn-primary { background: #e04f26; border-color: #e04f26; color: #fff; }
.sf-ed-btn-primary:hover:not([disabled]) { background: #eb5c33; border-color: #eb5c33; }
.sf-ed-btn-danger { color: #c0392b; border-color: rgba(192, 57, 43, 0.3); background: #ffffff; }
.sf-ed-btn-danger:hover:not([disabled]) { background: rgba(192, 57, 43, 0.07); border-color: rgba(192, 57, 43, 0.45); }
.sf-ed-btn-ghost { border-color: transparent; background: transparent; color: #4b5563; padding: 0 6px; block-size: 24px; }
.sf-ed-btn-ghost:hover:not([disabled]) { background: rgba(15, 23, 42, 0.07); color: #111827; border-color: transparent; }
.sf-ed-icon-mini {
  appearance: none;
  display: inline-grid;
  place-items: center;
  inline-size: 24px;
  block-size: 24px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #7a8291;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.sf-ed-icon-mini:hover:not([disabled]) { background: rgba(15, 23, 42, 0.08); color: #111827; }
.sf-ed-icon-mini[disabled] { opacity: 0.3; cursor: not-allowed; }
.sf-ed-icon-mini.sf-ed-danger:hover:not([disabled]) { color: #c0392b; background: rgba(192, 57, 43, 0.1); }

/* ---- slide list ---- */
.sf-ed-slide-list { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.sf-ed-slide-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  border: 1px solid rgba(15, 23, 42, 0.1);
  border-radius: 9px;
  background: #ffffff;
}
.sf-ed-slide-item.active { border-color: rgba(224, 79, 38, 0.7); background: rgba(224, 79, 38, 0.07); }
.sf-ed-slide-item.is-dragging { opacity: 0.35; }
.sf-ed-slide-item.drop-before { box-shadow: 0 -2px 0 #e04f26; }
.sf-ed-slide-item.drop-after { box-shadow: 0 2px 0 #e04f26; }
.sf-ed-drag {
  flex: none;
  display: inline-grid;
  place-items: center;
  inline-size: 18px;
  color: #9aa3b2;
  font-size: 11px;
  letter-spacing: -2px;
  cursor: grab;
  user-select: none;
}
.sf-ed-drag:active { cursor: grabbing; }
.sf-ed-slide-idx { flex: none; width: 18px; text-align: center; color: #9aa3b2; font-size: 10.5px; font-variant-numeric: tabular-nums; }
.sf-ed-slide-pick {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: start;
  cursor: pointer;
}
.sf-ed-slide-title { font-size: 12px; font-weight: 600; color: #1d2129; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sf-ed-slide-meta { font-size: 10.5px; color: #7a8291; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sf-ed-slide-actions { flex: none; display: inline-flex; align-items: center; gap: 1px; }
.sf-ed-slide-settings {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding-block-start: 12px;
  border-block-start: 1px dashed rgba(15, 23, 42, 0.14);
}
.sf-ed-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.sf-ed-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sf-ed-field { display: flex; flex-direction: column; gap: 5px; }
.sf-ed-input, .sf-ed-select, .sf-ed-textarea {
  width: 100%;
  border: 1px solid rgba(15, 23, 42, 0.16);
  border-radius: 8px;
  background: #ffffff;
  color: #1d2129;
  font-family: inherit;
  font-size: 12px;
  line-height: 1.4;
  padding: 7px 9px;
  outline: none;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.sf-ed-input:focus, .sf-ed-select:focus, .sf-ed-textarea:focus {
  border-color: rgba(224, 79, 38, 0.85);
  box-shadow: 0 0 0 2px rgba(224, 79, 38, 0.18);
}
.sf-ed-select { appearance: none; padding-inline-end: 24px; background-image: linear-gradient(45deg, transparent 50%, #6b7280 50%), linear-gradient(135deg, #6b7280 50%, transparent 50%); background-position: calc(100% - 13px) 50%, calc(100% - 9px) 50%; background-size: 4px 4px, 4px 4px; background-repeat: no-repeat; }
.sf-ed-select option { background: #ffffff; color: #1d2129; }
.sf-ed-textarea { resize: vertical; min-height: 32px; overflow: hidden; }
.sf-ed-num { display: flex; flex-direction: column; gap: 4px; }
.sf-ed-num span { font-size: 10.5px; color: #6b7280; padding-inline-start: 2px; }
.sf-ed-num span[data-scrub] { cursor: ew-resize; -webkit-user-select: none; user-select: none; }
.sf-ed-num span[data-scrub]:hover { color: #e04f26; }
.sf-ed-chip {
  display: inline-flex;
  align-items: center;
  max-inline-size: 100%;
  padding: 3px 8px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.06);
  color: #4b5563;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sf-ed-screen-row { display: flex; flex-direction: column; gap: 6px; }
.sf-ed-screen-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.sf-ed-screen-head code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: #6b7280; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sf-ed-thumbs { display: flex; gap: 6px; overflow-x: auto; padding-block: 2px 4px; scrollbar-width: thin; }
.sf-ed-thumb {
  flex: none;
  inline-size: 42px;
  aspect-ratio: 1320 / 2868;
  padding: 0;
  border: 1.5px solid rgba(15, 23, 42, 0.16);
  border-radius: 6px;
  overflow: hidden;
  background: #eef0f2;
  cursor: pointer;
  opacity: 0.72;
  transition: opacity 0.12s ease, border-color 0.12s ease;
}
.sf-ed-thumb img { display: block; inline-size: 100%; block-size: 100%; object-fit: cover; }
.sf-ed-thumb:hover { opacity: 1; }
.sf-ed-thumb.is-active { border-color: #e04f26; opacity: 1; box-shadow: 0 0 0 2px rgba(224, 79, 38, 0.28); }
.sf-ed-elem-head { display: flex; align-items: center; gap: 8px; margin-block-end: 10px; }
.sf-ed-btn-row { display: flex; flex-wrap: wrap; gap: 6px; margin-block-start: 10px; }

/* ---- device frames ---- */
.sf-ed-frames { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.sf-ed-frame {
  appearance: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 0;
  padding: 6px 4px 7px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 10px;
  background: #ffffff;
  color: #374151;
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.12s ease, box-shadow 0.12s ease;
}
.sf-ed-frame:hover { border-color: rgba(15, 23, 42, 0.3); }
.sf-ed-frame.is-active { border-color: #e04f26; box-shadow: 0 0 0 1px #e04f26; color: #111827; }
.sf-ed-frame-thumb {
  position: relative;
  display: grid;
  place-items: center;
  inline-size: 100%;
  block-size: 56px;
  border-radius: 7px;
  background: linear-gradient(150deg, #eef1f4 0%, #dfe4ea 100%);
}
.sf-ed-frame-thumb img {
  position: absolute;
  inset: 0;
  margin: auto;
  display: block;
  inline-size: auto;
  block-size: 92%;
  max-inline-size: 82%;
  object-fit: contain;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.22));
  pointer-events: none;
}
.sf-ed-frame-none {
  display: grid;
  place-items: center;
  inline-size: 26px;
  block-size: 46px;
  border-radius: 7px;
  border: 1.5px dashed #9aa3b2;
  color: #7a8291;
  font-size: 9px;
  line-height: 1;
}
.sf-ed-frame-name { max-inline-size: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ---- design ---- */
.sf-ed-presets { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-block-end: 12px; }
.sf-ed-preset {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 10px;
  background: #ffffff;
  color: #374151;
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  text-align: start;
  cursor: pointer;
}
.sf-ed-preset:hover { border-color: rgba(15, 23, 42, 0.3); }
.sf-ed-preset.is-active { border-color: #e04f26; box-shadow: 0 0 0 1px #e04f26; color: #111827; }
.sf-ed-preset-swatch { display: block; block-size: 38px; border-radius: 6px; }
.sf-ed-preset-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sf-ed-color-list { display: flex; flex-direction: column; gap: 7px; margin-block-end: 12px; }
.sf-ed-color-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sf-ed-color-ctl { display: inline-flex; align-items: center; gap: 6px; }
.sf-ed-color-ctl input[type="color"] {
  inline-size: 26px;
  block-size: 22px;
  padding: 0;
  border: 1px solid rgba(15, 23, 42, 0.18);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}
.sf-ed-color-ctl input[type="color"]::-webkit-color-swatch-wrapper { padding: 2px; }
.sf-ed-color-ctl input[type="color"]::-webkit-color-swatch { border: none; border-radius: 3px; }
.sf-ed-color-ctl code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: #6b7280; inline-size: 58px; }

/* ---- export ---- */
.sf-ed-export-run { width: 100%; block-size: 34px; margin-block-start: 10px; }
.sf-ed-export-status { margin-block-start: 8px; font-size: 11.5px; color: #5b6472; min-block-size: 16px; word-break: break-word; }
.sf-ed-export-status.ok { color: #15803d; }
.sf-ed-export-status.err { color: #c0392b; }
.sf-ed-export-log {
  margin: 8px 0 0;
  padding: 8px 10px;
  max-block-size: 150px;
  overflow: auto;
  border: 1px solid rgba(15, 23, 42, 0.1);
  border-radius: 8px;
  background: #f1f1ee;
  color: #4b5563;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  line-height: 1.5;
  white-space: pre-wrap;
}
.sf-ed-panel-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-block-start: 1px solid rgba(15, 23, 42, 0.08);
  background: #f1f0ec;
}
.sf-ed-panel-foot .sf-ed-btn { padding: 0 9px; block-size: 28px; font-size: 11.5px; }
.sf-ed-save { margin-inline-start: auto; font-size: 11px; font-weight: 600; color: #7a8291; white-space: nowrap; }
.sf-ed-save[data-state="saved"] { color: #15803d; }
.sf-ed-save[data-state="error"] { color: #c0392b; cursor: pointer; text-decoration: underline; }

`;

/* ================= UTIL ================= */

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function clampRound(n) {
  return Math.round(n * 10) / 10;
}

function fmt(n) {
  return String(Math.round((n || 0) * 10) / 10);
}

function fmtScale(n) {
  return String(Math.round((n || 1) * 100) / 100);
}

function toFinite(val, fallback = null) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function pickLocalized(val, locale) {
  if (val == null) return "";
  if (typeof val === "string" || typeof val === "number") return String(val);
  if (typeof val === "object") {
    return String(val[locale] ?? Object.values(val).find((v) => typeof v === "string") ?? "");
  }
  return "";
}

function toHexColor(value) {
  const s = String(value || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return ("#" + s.slice(1).split("").map((c) => c + c).join("")).toLowerCase();
  }
  const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (m) {
    return (
      "#" +
      [1, 2, 3]
        .map((i) => Math.max(0, Math.min(255, Math.round(Number(m[i])))).toString(16).padStart(2, "0"))
        .join("")
    );
  }
  return "#000000";
}

function hexToRgbTriplet(hex) {
  const h = toHexColor(hex).slice(1);
  return `${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}`;
}

const TEXT_LABELS = {
  "headline.line1": "标题 · 第一行",
  "headline.accent": "标题 · 强调行",
  subhead: "副标题",
  eyebrow: "眉标",
  badge: "胶囊标签",
  voiceDuration: "语音时长",
  voiceTag: "语音说明",
  leftEyebrow: "左栏眉标",
  rightEyebrow: "右栏眉标",
  "leftHeadline.line1": "左栏标题 · 第一行",
  "leftHeadline.accent": "左栏标题 · 强调行",
  "rightHeadline.line1": "右栏标题 · 第一行",
  "rightHeadline.accent": "右栏标题 · 强调行",
  leftSubhead: "左栏副标题",
  rightSubhead: "右栏副标题",
  "popoutCard.label": "浮卡 · 标签",
  "popoutCard.badge": "浮卡 · 徽标",
  "popoutCard.value": "浮卡 · 数值",
  "popoutCard.meta": "浮卡 · 说明",
  "pills[0].title": "胶囊 1 · 标题",
  "pills[0].meta": "胶囊 1 · 说明",
  "pills[1].title": "胶囊 2 · 标题",
  "pills[1].meta": "胶囊 2 · 说明",
  "widgetTop.label": "小组件上 · 标签",
  "widgetTop.title": "小组件上 · 标题",
  "widgetTop.highlight": "小组件上 · 强调数字",
  "widgetTop.trailing": "小组件上 · 后缀",
  "widgetBottom.label": "小组件下 · 标签",
  "widgetBottom.value": "小组件下 · 数值",
  "widgetBottom.sub": "小组件下 · 说明",
  bgNum: "背景大数字",
};

const PATH_PREFIX_LABELS = [
  ["header.wide16x9.", "Header 16:9 · "],
  ["header.wideUltra.", "Header 宽版 · "],
  ["search.", "搜索结果 · "],
];

const SCREEN_FIELD_LABELS = {
  screen: "主屏",
  leftScreen: "左屏",
  rightScreen: "右屏",
  bridgeScreen: "桥接屏",
  frontScreen: "前屏",
  backScreen: "后屏",
};

function labelForTextPath(path) {
  if (path === "brand.name") return "品牌名";
  for (const [prefix, label] of PATH_PREFIX_LABELS) {
    if (path.startsWith(prefix)) {
      const rest = path.slice(prefix.length);
      if (TEXT_LABELS[rest]) return label + TEXT_LABELS[rest];
      const spec = rest.match(/^specs\.(\d+)$/);
      if (spec) return `${label}规格标签 ${Number(spec[1]) + 1}`;
      const kpi = rest.match(/^kpiCard\.(.+)$/);
      if (kpi) return `${label}KPI 卡 · ${kpi[1]}`;
      return label + rest;
    }
  }
  let suffix = path;
  const m = path.match(/^slides(?:\[[^\]]+\]|\.[^.]+)\.(.+)$/);
  if (m) suffix = m[1];
  if (TEXT_LABELS[suffix]) return TEXT_LABELS[suffix];
  let mm = suffix.match(/^themes\.(\d+)\.label$/);
  if (mm) return `色卡 ${Number(mm[1]) + 1} · 名称`;
  mm = suffix.match(/^pillars\.(\d+)\.(title|meta)$/);
  if (mm) return `支柱 ${Number(mm[1]) + 1} · ${mm[2] === "title" ? "标题" : "说明"}`;
  mm = suffix.match(/^headline\.(.+)$/);
  if (mm) return `标题 · ${mm[1]}`;
  return suffix || path;
}

/* ================= EDITOR ================= */

export function createEditor(options = {}) {
  const { config, getLocale } = options;

  const state = {
    edits: normalizeEdits(config?.edits),
    enabled: false,
    selected: null,
    hovered: null,
    editingEl: null,
    editBefore: "",
    drag: null,
    scrub: null,
    activeSlideId: null,
  };

  let meta = {
    isCustom: Boolean(config?._meta?.templatePath),
    layoutField: config?._meta?.templatePath ? "variant" : "archetype",
    layouts: [],
    designVars: [],
    fontVars: [],
    fonts: [],
    frames: [],
    defaultFrame: normalizeFrameId(config?.frame) || DEFAULT_FRAME_ID,
    loaded: false,
  };

  let ui = null; // { root, toggleBtn }
  let overlay = null; // { layer, hoverBox, selBox, tag }
  let hintEl = null;
  let panel = null;
  let saveTimer = null;
  let saveState = "idle"; // idle | pending | saving | saved | error
  let dirty = false;
  let listenersBound = false;

  const history = [];
  const future = [];
  const baseVarValues = new Map();
  const appliedDesignVars = new Set();
  let appliedDesignPreset = "";
  let lastNudgeAt = 0;
  let fieldSnapshot = null;
  let fieldPushed = false;
  let textEditSnapshot = null;
  let dragSlide = null;
  let exportScope = "current";
  const exportUi = { running: false, ok: null, status: "", logs: [], outDir: "" };
  const screensCache = new Map();
  let pendingCommit = Promise.resolve();

  /* ---------------- helpers ---------------- */

  const isZh = () => String(getLocale() || "").toLowerCase().startsWith("zh");
  const isCustom = () => Boolean(meta.isCustom);
  const currentSlides = () => (Array.isArray(config.slides) ? config.slides : []);
  const snapshot = () => JSON.stringify(serializeEdits(state.edits));

  function overrideFor(path, locale, isGlobal) {
    const map = state.edits.text[path];
    if (!map) return undefined;
    const key = isGlobal ? "*" : locale;
    return typeof map[key] === "string" ? map[key] : undefined;
  }

  function replaceConfig(next) {
    if (!next || typeof next !== "object") return;
    for (const key of Object.keys(next)) config[key] = next[key];
  }

  function saveStateLabel() {
    const zh = isZh();
    switch (saveState) {
      case "pending":
      case "saving":
        return zh ? "保存中…" : "Saving…";
      case "saved":
        return zh ? "已保存" : "Saved";
      case "error":
        return zh ? "保存失败 · 点击重试" : "Save failed · click to retry";
      default:
        return "";
    }
  }

  /* ---------------- apply overrides ---------------- */

  function applyElements(root = document) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll("[data-sf-move]").forEach((el) => {
      const off = state.edits.elements[el.dataset.sfMove];
      if (!off) {
        el.style.translate = "";
        el.style.rotate = "";
        el.style.scale = "";
        return;
      }
      const dx = off.dx || 0;
      const dy = off.dy || 0;
      el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
      el.style.rotate = off.rotate ? `${off.rotate}deg` : "";
      el.style.scale = off.scale && off.scale !== 1 ? String(off.scale) : "";
    });
  }

  function applyText(root = document) {
    const scope = root && root.querySelectorAll ? root : document;
    const locale = getLocale();
    scope.querySelectorAll("[data-sf-text]").forEach((el) => {
      if (el === state.editingEl) return;
      if (el.dataset.sfBase === undefined) el.dataset.sfBase = el.textContent;
      const path = el.dataset.sfText;
      const isGlobal = el.dataset.sfScope === "global";
      const ov = overrideFor(path, locale, isGlobal);
      el.textContent = ov !== undefined ? ov : el.dataset.sfBase;
    });
  }

  function applyDesign() {
    const root = document.documentElement;
    const custom = isCustom();
    const preset = state.edits.design.preset;

    if (!custom) {
      if (preset && THEME_PRESETS[preset]) {
        for (const [k, v] of Object.entries(THEME_PRESETS[preset].tokens)) {
          root.style.setProperty(k, v);
        }
        appliedDesignPreset = preset;
      } else if (appliedDesignPreset) {
        // Preset override cleared: restore the config's base theme tokens.
        const base = config.theme?.tokens || {};
        for (const [k, v] of Object.entries(base)) root.style.setProperty(k, v);
        appliedDesignPreset = "";
      }
    }

    for (const name of [...appliedDesignVars]) {
      if (!(name in state.edits.design.vars)) {
        if (custom) {
          const prev = baseVarValues.get(name);
          if (prev) root.style.setProperty(name, prev);
          else root.style.removeProperty(name);
        } else {
          const tokens = (preset && THEME_PRESETS[preset]?.tokens) || config.theme?.tokens || {};
          if (tokens[name] !== undefined) root.style.setProperty(name, tokens[name]);
          else root.style.removeProperty(name);
        }
        baseVarValues.delete(name);
        appliedDesignVars.delete(name);
      }
    }

    for (const [name, val] of Object.entries(state.edits.design.vars)) {
      if (!appliedDesignVars.has(name)) {
        baseVarValues.set(name, root.style.getPropertyValue(name));
        appliedDesignVars.add(name);
      }
      root.style.setProperty(name, val);
    }

    applyFrame();
  }

  function currentFrameId() {
    return (
      normalizeFrameId(state.edits.design.frame) ||
      normalizeFrameId(meta.defaultFrame) ||
      normalizeFrameId(config?.frame) ||
      DEFAULT_FRAME_ID
    );
  }

  function applyFrame() {
    const root = document.documentElement;
    const id = currentFrameId();
    root.dataset.sfFrame = id;
    const known = meta.frames.find((f) => f.id === id) || frameVariant(id);
    const image = known?.image || "";
    let pre = document.getElementById("sf-frame-preload");
    if (image) {
      if (!pre) {
        pre = document.createElement("img");
        pre.id = "sf-frame-preload";
        pre.alt = "";
        pre.setAttribute("aria-hidden", "true");
        pre.style.cssText =
          "position:fixed;left:0;top:0;inline-size:1px;block-size:1px;opacity:0;pointer-events:none;";
        document.body.appendChild(pre);
      }
      if (pre.getAttribute("src") !== image) pre.setAttribute("src", image);
    } else if (pre) {
      pre.remove();
    }
  }

  function apply(root = document) {
    applyElements(root);
    applyText(root);
    applyDesign();
    updateSlideHighlight();
  }

  /* ---------------- UI skeleton ---------------- */

  function ensureStyle() {
    if (document.getElementById("sf-editor-style")) return;
    const style = document.createElement("style");
    style.id = "sf-editor-style";
    style.textContent = EDITOR_CSS;
    document.head.appendChild(style);
  }

  function ensureUI() {
    ensureStyle();
    if (ui) return;
    const root = document.createElement("span");
    root.className = "sf-ed-controls";
    root.setAttribute("data-sf-ed-ui", "");
    root.innerHTML = `<button type="button" class="ctrl-btn sf-ed-toggle" data-sf-edit-toggle></button>`;
    const toggleBtn = root.querySelector("[data-sf-edit-toggle]");
    toggleBtn.addEventListener("click", () => setEnabled(!state.enabled));
    ui = { root, toggleBtn };

    hintEl = document.createElement("div");
    hintEl.className = "sf-ed-hint";
    hintEl.setAttribute("data-sf-ed-ui", "");
    hintEl.hidden = true;
    document.body.appendChild(hintEl);
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    ensureStyle();
    const layer = document.createElement("div");
    layer.className = "sf-ed-layer";
    layer.setAttribute("data-sf-ed-ui", "");
    layer.innerHTML = `<div class="sf-ed-hover"></div><div class="sf-ed-sel">
      <span class="sf-ed-h sf-ed-h-rot" data-sf-handle="rot" title="拖动旋转（按住 Shift 吸附 15°）"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.55-3.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M11.9 1.7v3.2H8.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <span class="sf-ed-h sf-ed-h-corner sf-ed-h-nw" data-sf-handle="nw"></span>
      <span class="sf-ed-h sf-ed-h-corner sf-ed-h-ne" data-sf-handle="ne"></span>
      <span class="sf-ed-h sf-ed-h-corner sf-ed-h-se" data-sf-handle="se"></span>
      <span class="sf-ed-h sf-ed-h-corner sf-ed-h-sw" data-sf-handle="sw"></span>
    </div><span class="sf-ed-tag"></span><span class="sf-ed-readout"></span>`;
    document.body.appendChild(layer);
    overlay = {
      layer,
      hoverBox: layer.querySelector(".sf-ed-hover"),
      selBox: layer.querySelector(".sf-ed-sel"),
      tag: layer.querySelector(".sf-ed-tag"),
      readout: layer.querySelector(".sf-ed-readout"),
      corners: [...layer.querySelectorAll(".sf-ed-h-corner")],
    };
    return overlay;
  }

  function ensurePanel() {
    if (panel) return panel;
    ensureStyle();
    panel = document.createElement("aside");
    panel.className = "sf-ed-panel";
    panel.setAttribute("data-sf-ed-ui", "");
    panel.hidden = true;
    panel.innerHTML = `
      <div class="sf-ed-panel-head">
        <div class="sf-ed-panel-title">
          <strong>Storeframe Studio</strong>
          <span>可视化编辑 · 拖动 / 改字 / 换图 / 调样式</span>
        </div>
        <button type="button" class="sf-ed-icon-btn" data-sf-panel-close title="完成编辑">✕</button>
      </div>
      <div class="sf-ed-panel-locales" data-sf-panel-locales></div>
      <div class="sf-ed-panel-scroll">
        <section class="sf-ed-sec">
          <div class="sf-ed-sec-head"><span>卡片 Pages</span><em data-sf-slide-count></em></div>
          <ul class="sf-ed-slide-list" data-sf-slide-list></ul>
          <div class="sf-ed-slide-settings" data-sf-slide-settings></div>
        </section>
        <section class="sf-ed-sec">
          <div class="sf-ed-sec-head"><span>选中元素 Element</span></div>
          <div data-sf-inspector></div>
        </section>
        <section class="sf-ed-sec">
          <div class="sf-ed-sec-head"><span>外观 Design</span></div>
          <div data-sf-design></div>
        </section>
        <section class="sf-ed-sec">
          <div class="sf-ed-sec-head"><span>导出 Export</span></div>
          <div data-sf-export></div>
        </section>
      </div>
      <div class="sf-ed-panel-foot">
        <button type="button" class="sf-ed-btn" data-sf-undo title="撤销 (⌘Z)">撤销</button>
        <button type="button" class="sf-ed-btn" data-sf-redo title="重做 (⇧⌘Z)">重做</button>
        <button type="button" class="sf-ed-btn sf-ed-btn-danger" data-sf-reset-all>重置全部</button>
        <span class="sf-ed-save" data-sf-save-state></span>
      </div>
    `;
    document.body.appendChild(panel);
    bindPanelEvents(panel);
    initExportSection();
    return panel;
  }

  function ensureMeta() {
    if (meta.requested) return;
    meta.requested = true;
    fetch("/api/editor")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        meta = { ...meta, ...data, loaded: true, requested: true };
        if (data.defaultFrame !== undefined) applyDesign();
        if (state.enabled) renderPanelSections();
      })
      .catch(() => {
        meta.loaded = true;
      });
  }

  function getScreens(locale) {
    if (screensCache.has(locale)) return screensCache.get(locale);
    screensCache.set(locale, null);
    fetch(`/api/screens?locale=${encodeURIComponent(locale)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        screensCache.set(locale, Array.isArray(data?.files) ? data.files : []);
        if (state.enabled && getLocale() === locale) renderSlideSettings();
      })
      .catch(() => screensCache.set(locale, []));
    return null;
  }

  /* ---------------- overlay ---------------- */

  function placeBox(box, frame) {
    const left = Math.round((frame.cx - frame.w / 2) * 100) / 100;
    const top = Math.round((frame.cy - frame.h / 2) * 100) / 100;
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${Math.max(Math.round(frame.w * 100) / 100, 1)}px`;
    box.style.height = `${Math.max(Math.round(frame.h * 100) / 100, 1)}px`;
    box.style.transform = frame.angle ? `rotate(${Math.round(frame.angle * 100) / 100}deg)` : "";
  }

  function refreshOverlay() {
    if (!state.enabled) {
      if (overlay) {
        overlay.hoverBox.style.display = "none";
        overlay.selBox.style.display = "none";
        overlay.tag.style.display = "none";
        overlay.readout.style.display = "none";
      }
      return;
    }
    const ov = ensureOverlay();
    if (state.selected && !state.selected.isConnected) state.selected = null;
    if (state.hovered && !state.hovered.isConnected) state.hovered = null;

    const sel = state.selected;
    if (sel) {
      const frame = computeFrame(sel);
      placeBox(ov.selBox, frame);
      ov.selBox.style.display = "block";
      ov.selBox.classList.toggle("no-handles", !frame.isMove);
      ov.selBox.classList.toggle("is-tiny", frame.w < 40 || frame.h < 26);
      ov.selBox.style.setProperty("--sf-ed-rot", `${-(frame.isMove ? frame.angle : 0)}deg`);
      if (frame.isMove) {
        const a = frame.angle || 0;
        const cur = {
          nw: cornerCursor(-1, -1, a),
          ne: cornerCursor(1, -1, a),
          se: cornerCursor(1, 1, a),
          sw: cornerCursor(-1, 1, a),
        };
        for (const h of ov.corners) {
          const dir = h.dataset.sfHandle;
          if (cur[dir] && h.style.cursor !== cur[dir]) h.style.cursor = cur[dir];
        }
      }
      const r = frame.rect;
      const id = sel.dataset.sfMove || sel.dataset.sfText || "";
      const off = sel.dataset.sfMove ? state.edits.elements[sel.dataset.sfMove] : null;
      const parts = [];
      if (off?.dx || off?.dy) parts.push(`Δ${fmt(off.dx)}, ${fmt(off.dy)}`);
      if (off?.rotate) parts.push(`${fmt(off.rotate)}°`);
      if (off?.scale && off.scale !== 1) parts.push(`${fmtScale(off.scale)}×`);
      ov.tag.textContent = parts.length ? `${id}  ${parts.join(" · ")}` : id;
      ov.tag.style.display = "block";
      const tagW = ov.tag.offsetWidth || 0;
      const panelW = panel && !panel.hidden ? panel.offsetWidth : 0;
      const tagLeft = Math.min(
        Math.max(4, r.left),
        Math.max(4, window.innerWidth - panelW - tagW - 8),
      );
      ov.tag.style.left = `${Math.round(tagLeft)}px`;
      ov.tag.style.top = `${Math.max(4, Math.round(r.top))}px`;
      ov.tag.classList.toggle("below", r.top < 28);
    } else {
      ov.selBox.style.display = "none";
      ov.tag.style.display = "none";
    }

    const hov = state.hovered;
    if (hov && hov !== sel && !state.drag && hov.isConnected) {
      const frame = computeFrame(hov);
      placeBox(ov.hoverBox, frame);
      ov.hoverBox.style.display = "block";
    } else {
      ov.hoverBox.style.display = "none";
    }
  }

  function updateSlideHighlight() {
    document.querySelectorAll(".sf-ed-slide-hl").forEach((el) => el.classList.remove("sf-ed-slide-hl"));
    if (!state.enabled || !state.activeSlideId) return;
    const slides = currentSlides();
    if (!slides.some((s) => s.id === state.activeSlideId)) return;
    const slot = [...document.querySelectorAll("[data-export-id]")].find(
      (el) => el.dataset.exportId === state.activeSlideId,
    );
    if (slot) slot.classList.add("sf-ed-slide-hl");
  }

  /* ---------------- top bar / footer ---------------- */

  function renderControls() {
    if (ui) {
      const zh = isZh();
      const enabled = state.enabled;
      ui.toggleBtn.textContent = enabled
        ? zh
          ? "完成编辑"
          : "Done editing"
        : zh
          ? "可视化编辑"
          : "Edit visually";
      ui.toggleBtn.classList.toggle("active", enabled);
    }
    if (hintEl) {
      hintEl.hidden = !state.enabled;
      hintEl.textContent = isZh()
        ? "拖动移动 · 四角缩放 · 顶部圆柄旋转 · 双击改字 · 右侧面板：换图 / 换版式 / 调样式 / 导出"
        : "Drag to move · Corner handles scale · Top knob rotates · Double-click text · Side panel: screens, layouts, styles, export";
    }
    renderFooter();
  }

  function renderFooter() {
    if (!panel) return;
    const undoBtn = panel.querySelector("[data-sf-undo]");
    const redoBtn = panel.querySelector("[data-sf-redo]");
    const resetBtn = panel.querySelector("[data-sf-reset-all]");
    const saveEl = panel.querySelector("[data-sf-save-state]");
    if (undoBtn) undoBtn.disabled = history.length === 0;
    if (redoBtn) redoBtn.disabled = future.length === 0;
    if (resetBtn) resetBtn.disabled = isEditsEmpty(state.edits);
    if (saveEl) {
      saveEl.textContent = saveStateLabel();
      saveEl.dataset.state = saveState;
    }
  }

  /* ---------------- panel rendering ---------------- */

  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(Math.max(ta.scrollHeight, 30), 180)}px`;
  }

  function autoGrowAll(scope) {
    if (!scope) return;
    scope.querySelectorAll("textarea").forEach(autoGrow);
  }

  function syncActiveSlide() {
    const slides = currentSlides();
    if (!slides.length) {
      state.activeSlideId = null;
      return;
    }
    if (!state.activeSlideId || !slides.some((s) => s.id === state.activeSlideId)) {
      state.activeSlideId = slides[0].id;
    }
  }

  function renderPanelLocales() {
    if (!panel) return;
    const box = panel.querySelector("[data-sf-panel-locales]");
    const locales = Array.isArray(config.locales) && config.locales.length ? config.locales : [getLocale()];
    box.innerHTML = locales
      .map(
        (loc) =>
          `<button type="button" class="sf-ed-locale ${loc === getLocale() ? "is-active" : ""}" data-panel-locale="${esc(loc)}">${esc(
            loc === "zh-CN" ? "中文" : loc,
          )}</button>`,
      )
      .join("");
  }

  function isPanoSlide(slide) {
    return slide?.span === 2 || slide?.archetype === "panorama-bridge";
  }

  function slideTitle(slide) {
    const raw = isPanoSlide(slide)
      ? pickLocalized(slide.leftHeadline?.line1, getLocale())
      : pickLocalized(slide.headline?.line1, getLocale());
    return raw || slide.id;
  }

  function slideLayoutId(slide) {
    const field = meta.layoutField;
    if (field === "archetype") return slide.archetype || "clean-tilt";
    return slide.variant || "hero";
  }

  function renderSlidesList() {
    if (!panel) return;
    const list = panel.querySelector("[data-sf-slide-list]");
    const countEl = panel.querySelector("[data-sf-slide-count]");
    const slides = currentSlides();
    if (countEl) countEl.textContent = `${slides.length} 张`;
    list.innerHTML = slides
      .map((slide, i) => {
        const active = slide.id === state.activeSlideId;
        const layoutId = slideLayoutId(slide);
        const layoutLabel = meta.layouts.find((l) => l.id === layoutId)?.label || layoutId;
        const canDelete = slides.length > 1;
        return `<li class="sf-ed-slide-item ${active ? "active" : ""}" data-slide-id="${esc(slide.id)}">
          <span class="sf-ed-drag" draggable="true" data-slide-drag="${esc(slide.id)}" title="拖拽排序">⋮⋮</span>
          <span class="sf-ed-slide-idx">${String(i + 1).padStart(2, "0")}</span>
          <button type="button" class="sf-ed-slide-pick" data-slide-pick="${esc(slide.id)}">
            <span class="sf-ed-slide-title">${esc(slideTitle(slide))}</span>
            <span class="sf-ed-slide-meta">${esc(layoutLabel)} · ${isPanoSlide(slide) ? "双屏" : "单屏"}</span>
          </button>
          <span class="sf-ed-slide-actions">
            <button type="button" class="sf-ed-icon-mini" data-slide-up="${esc(slide.id)}" title="上移" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="sf-ed-icon-mini" data-slide-down="${esc(slide.id)}" title="下移" ${i === slides.length - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="sf-ed-icon-mini" data-slide-dup="${esc(slide.id)}" title="复制卡片">⧉</button>
            <button type="button" class="sf-ed-icon-mini sf-ed-danger" data-slide-del="${esc(slide.id)}" title="删除卡片" ${canDelete ? "" : "disabled"}>✕</button>
          </span>
        </li>`;
      })
      .join("");
  }

  function textLeavesFor(root) {
    if (!root) return [];
    const map = new Map();
    root.querySelectorAll("[data-sf-text]").forEach((el) => {
      const p = el.dataset.sfText;
      if (p && !map.has(p)) map.set(p, el);
    });
    return [...map.entries()].map(([path, el]) => ({ path, el }));
  }

  function findTextEl(path) {
    const els = document.querySelectorAll("[data-sf-text]");
    for (const el of els) {
      if (el.dataset.sfText === path) return el;
    }
    return null;
  }

  function textFieldHtml(path, el) {
    const locale = getLocale();
    const isGlobal = el?.dataset.sfScope === "global";
    const base = el?.dataset.sfBase ?? el?.textContent ?? "";
    const ov = overrideFor(path, locale, isGlobal);
    const value = ov !== undefined ? ov : base;
    return `<label class="sf-ed-field">
      <span class="sf-ed-label">${esc(labelForTextPath(path))}</span>
      <textarea class="sf-ed-textarea" rows="1" spellcheck="false" data-edit-text="${esc(path)}">${esc(value)}</textarea>
    </label>`;
  }

  function renderSlideSettings() {
    if (!panel) return;
    const box = panel.querySelector("[data-sf-slide-settings]");
    const slides = currentSlides();
    const slide = slides.find((s) => s.id === state.activeSlideId) || slides[0];
    if (!slide) {
      box.innerHTML = `<p class="sf-ed-muted">配置里没有卡片。</p>`;
      return;
    }
    state.activeSlideId = slide.id;
    const pano = isPanoSlide(slide);
    const locale = getLocale();

    let layoutHtml = "";
    if (pano) {
      layoutHtml = `<div class="sf-ed-row"><span class="sf-ed-label">版式</span><span class="sf-ed-chip">双屏拼图（固定）</span></div>`;
    } else if (meta.layouts.length > 0) {
      const cur = slideLayoutId(slide);
      const options = meta.layouts
        .map((l) => `<option value="${esc(l.id)}" ${l.id === cur ? "selected" : ""}>${esc(l.label)}</option>`)
        .join("");
      layoutHtml = `<div class="sf-ed-row"><span class="sf-ed-label">版式</span><select class="sf-ed-select" style="max-inline-size:200px" data-slide-layout>${options}</select></div>`;
    }

    const screenFields = ["screen", "leftScreen", "bridgeScreen", "rightScreen"].filter(
      (f) => typeof slide[f] === "string",
    );
    let screensHtml = "";
    if (screenFields.length > 0) {
      const files = getScreens(locale);
      screensHtml = screenFields
        .map((field) => {
          let thumbs;
          if (files === null) {
            thumbs = `<span class="sf-ed-muted">加载截图列表…</span>`;
          } else if (files.length === 0) {
            thumbs = `<span class="sf-ed-muted">rawDir 中没有 PNG 截图</span>`;
          } else {
            thumbs = files
              .map(
                (file) => `<button type="button" class="sf-ed-thumb ${file === slide[field] ? "is-active" : ""}" data-pick-screen="${esc(field)}" data-screen-file="${esc(file)}" title="${esc(file)}"><img src="/raw/${encodeURIComponent(locale)}/${encodeURIComponent(file)}" alt="" loading="lazy" /></button>`,
              )
              .join("");
          }
          return `<div class="sf-ed-screen-row">
            <div class="sf-ed-screen-head"><span class="sf-ed-label">${esc(SCREEN_FIELD_LABELS[field] || field)}</span><code>${esc(slide[field])}</code></div>
            <div class="sf-ed-thumbs">${thumbs}</div>
          </div>`;
        })
        .join("");
    }

    const slot = [...document.querySelectorAll("[data-export-id]")].find(
      (el) => el.dataset.exportId === slide.id,
    );
    const leaves = textLeavesFor(slot);
    const copyHtml = leaves.length
      ? leaves.map(({ path, el }) => textFieldHtml(path, el)).join("")
      : `<p class="sf-ed-muted">当前卡片没有可编辑的文字标记。</p>`;

    box.dataset.settingsSlide = slide.id;
    box.innerHTML = `
      ${layoutHtml}
      ${screensHtml}
      <div class="sf-ed-field" style="gap:8px">
        <span class="sf-ed-label" style="font-weight:700;color:#374151">卡片文案（${esc(locale)}）</span>
        ${copyHtml}
      </div>
    `;
    autoGrowAll(box);
  }

  function renderInspector() {
    if (!panel) return;
    const box = panel.querySelector("[data-sf-inspector]");
    const sel = state.selected && state.selected.isConnected ? state.selected : null;
    if (!sel) {
      box.innerHTML = `<p class="sf-ed-muted">点击画布上的元素选中：拖动移动，四角控制点缩放（按住 Alt 从中心缩放），顶部圆形手柄旋转（按住 Shift 吸附 15°）；标签可左右拖动微调数值。<br>当前卡片：<code class="sf-ed-code">${esc(
        state.activeSlideId || "—",
      )}</code></p>`;
      return;
    }
    const moveId = sel.dataset.sfMove || "";
    const off = moveId ? state.edits.elements[moveId] || {} : null;
    let html = `<div class="sf-ed-elem-head"><span class="sf-ed-chip">${esc(moveId || sel.dataset.sfText || "element")}</span></div>`;
    if (moveId) {
      html += `<div class="sf-ed-grid2">
        <label class="sf-ed-num"><span data-scrub="dx" title="按住左右拖动微调（Shift 加速）">X（px）</span><input class="sf-ed-input" type="number" step="1" data-el-prop="dx" value="${fmt(off.dx || 0)}" /></label>
        <label class="sf-ed-num"><span data-scrub="dy" title="按住左右拖动微调（Shift 加速）">Y（px）</span><input class="sf-ed-input" type="number" step="1" data-el-prop="dy" value="${fmt(off.dy || 0)}" /></label>
        <label class="sf-ed-num"><span data-scrub="rotate" title="按住左右拖动旋转（Shift 更快）">旋转（°）</span><input class="sf-ed-input" type="number" step="0.5" data-el-prop="rotate" value="${fmt(off.rotate || 0)}" /></label>
        <label class="sf-ed-num"><span data-scrub="scale" title="按住左右拖动缩放（Shift 更快）">缩放</span><input class="sf-ed-input" type="number" step="0.01" min="0.2" max="3" data-el-prop="scale" value="${fmtScale(off.scale || 1)}" /></label>
      </div>`;
    }
    const leaves = sel.matches("[data-sf-text]") ? [sel] : [...sel.querySelectorAll("[data-sf-text]")];
    const uniq = new Map();
    leaves.forEach((el) => {
      if (el.dataset.sfText && !uniq.has(el.dataset.sfText)) uniq.set(el.dataset.sfText, el);
    });
    if (uniq.size > 0) {
      html += `<div class="sf-ed-field" style="gap:8px;margin-block-start:10px">${[...uniq.entries()]
        .map(([path, el]) => textFieldHtml(path, el))
        .join("")}</div>`;
    } else if (moveId) {
      html += `<p class="sf-ed-muted" style="margin-block-start:8px">此元素没有可编辑文字：拖动移动，四角控制点缩放，顶部圆形手柄旋转。</p>`;
    }
    if (moveId) {
      html += `<div class="sf-ed-btn-row"><button type="button" class="sf-ed-btn" data-sf-reset-sel>重置该元素</button></div>`;
    }
    box.innerHTML = html;
    autoGrowAll(box);
  }

  function renderDesign() {
    if (!panel) return;
    const box = panel.querySelector("[data-sf-design]");
    const root = document.documentElement;
    const zh = isZh();
    let html = "";

    if (meta.frames.length > 0) {
      const curFrame = currentFrameId();
      html += `<div class="sf-ed-field" style="gap:7px;margin-block-end:14px">
        <span class="sf-ed-label" style="font-weight:700;color:#374151">${zh ? "真机边框 Frame" : "Device frame"}</span>
        <div class="sf-ed-frames">${meta.frames
          .map((f) => {
            const name = zh ? f.label || f.id : f.labelEn || f.label || f.id;
            const thumb = f.image
              ? `<img src="${esc(f.image)}" alt="" loading="lazy" />`
              : `<span class="sf-ed-frame-none">${zh ? "无" : "—"}</span>`;
            return `<button type="button" class="sf-ed-frame ${f.id === curFrame ? "is-active" : ""}" data-set-frame="${esc(
              f.id,
            )}" title="${esc(name)}">
              <span class="sf-ed-frame-thumb">${thumb}</span>
              <span class="sf-ed-frame-name">${esc(name)}</span>
            </button>`;
          })
          .join("")}</div>
      </div>`;
    }

    if (!isCustom()) {
      const basePreset = config.theme?.preset || "editorial-warm";
      const currentPreset = state.edits.design.preset || basePreset;
      html += `<div class="sf-ed-presets">${PRESET_KEYS.map((k) => {
        const tk = THEME_PRESETS[k].tokens;
        const bg = `linear-gradient(150deg, ${tk["--canvas-light"]} 0%, ${tk["--canvas-light-end"]} 52%, ${tk["--accent"]} 135%)`;
        return `<button type="button" class="sf-ed-preset ${k === currentPreset ? "is-active" : ""}" data-set-preset="${esc(k)}">
          <span class="sf-ed-preset-swatch" style="background:${esc(bg)}"></span>
          <span class="sf-ed-preset-name">${esc(THEME_PRESETS[k].label)}</span>
        </button>`;
      }).join("")}</div>`;
    }

    if (meta.designVars.length > 0) {
      html += `<div class="sf-ed-color-list">${meta.designVars
        .map((v) => {
          const overridden = v.var in state.edits.design.vars;
          const raw = overridden
            ? state.edits.design.vars[v.var]
            : getComputedStyle(root).getPropertyValue(v.var).trim();
          const hex = toHexColor(raw);
          return `<div class="sf-ed-color-row">
            <span class="sf-ed-label">${esc(v.label || v.var)}</span>
            <span class="sf-ed-color-ctl">
              <input type="color" data-design-var="${esc(v.var)}" value="${hex}" />
              <code data-design-val="${esc(v.var)}">${esc(hex)}</code>
              <button type="button" class="sf-ed-icon-mini" data-reset-var="${esc(v.var)}" title="恢复默认" ${overridden ? "" : "disabled"}>↺</button>
            </span>
          </div>`;
        })
        .join("")}</div>`;
    }

    if (meta.fonts.length > 0 && meta.fontVars.length > 0) {
      const curVal = meta.fontVars.map((v) => state.edits.design.vars[v]).find(Boolean) || "";
      let matched = meta.fonts.find((f) => (f.value || "") === curVal);
      const fallbackDefault = meta.fonts.find((f) => !f.value);
      if (!matched && !curVal && fallbackDefault) matched = fallbackDefault;
      const curId = matched ? matched.id : "__custom__";
      const opts = meta.fonts
        .map((f) => `<option value="${esc(f.id)}" ${f.id === curId ? "selected" : ""}>${esc(f.label)}</option>`)
        .join("");
      html += `<div class="sf-ed-row" style="margin-block-end:10px"><span class="sf-ed-label">字体 Font</span>
        <select class="sf-ed-select" style="max-inline-size:200px" data-font-select>${opts}${
          curId === "__custom__" ? `<option value="__custom__" selected>自定义</option>` : ""
        }</select></div>`;
    }

    if (isCustom() && meta.designVars.length === 0 && meta.fonts.length === 0) {
      html += `<p class="sf-ed-muted">该自定义模板未声明可调样式。可在配置中添加 <code class="sf-ed-code">editor.designVars</code> / <code class="sf-ed-code">editor.fonts</code>。</p>`;
    }

    const hasDesignEdits =
      Boolean(state.edits.design.preset) ||
      Boolean(state.edits.design.frame) ||
      Object.keys(state.edits.design.vars).length > 0;
    html += `<button type="button" class="sf-ed-btn sf-ed-btn-ghost" data-sf-reset-design ${hasDesignEdits ? "" : "disabled"}>恢复默认外观</button>`;
    box.innerHTML = html;
  }

  function renderFooterWithState() {
    renderFooter();
  }

  function renderPanelSections() {
    if (!panel || !state.enabled) return;
    renderPanelLocales();
    syncActiveSlide();
    renderSlidesList();
    renderSlideSettings();
    renderInspector();
    renderDesign();
    renderFooter();
    syncExportLabels();
    updateSlideHighlight();
  }

  function syncPanelTextValues() {
    if (!panel || !state.enabled) return;
    panel.querySelectorAll("textarea[data-edit-text]").forEach((ta) => {
      if (document.activeElement === ta) return;
      const path = ta.dataset.editText;
      const el = findTextEl(path);
      if (!el) return;
      const base = el.dataset.sfBase ?? el.textContent ?? "";
      const ov = overrideFor(path, getLocale(), el.dataset.sfScope === "global");
      const value = ov !== undefined ? ov : base;
      if (ta.value !== value) ta.value = value;
      autoGrow(ta);
    });
  }

  function syncInspectorValues() {
    if (!panel || !state.enabled) return;
    const sel = state.selected;
    if (!sel || !sel.dataset.sfMove) return;
    const off = state.edits.elements[sel.dataset.sfMove] || {};
    panel.querySelectorAll("[data-el-prop]").forEach((input) => {
      if (document.activeElement === input) return;
      const prop = input.dataset.elProp;
      const next =
        prop === "scale" ? fmtScale(off.scale || 1) : fmt(off[prop] || 0);
      if (input.value !== next) input.value = next;
    });
  }

  /* ---------------- export UI ---------------- */

  function initExportSection() {
    const box = panel?.querySelector("[data-sf-export]");
    if (!box) return;
    box.innerHTML = `
      <div class="sf-ed-row">
        <span class="sf-ed-label">范围</span>
        <select class="sf-ed-select" style="max-inline-size:200px" data-export-scope></select>
      </div>
      <button type="button" class="sf-ed-btn sf-ed-btn-primary sf-ed-export-run" data-sf-export-run>导出截图</button>
      <div class="sf-ed-export-status" data-sf-export-status></div>
      <pre class="sf-ed-export-log" data-sf-export-log hidden></pre>
    `;
    syncExportLabels();
    updateExportUI();
  }

  function syncExportLabels() {
    if (!panel) return;
    const select = panel.querySelector("[data-export-scope]");
    if (!select) return;
    const locales = Array.isArray(config.locales) ? config.locales : [getLocale()];
    select.innerHTML = `
      <option value="current">当前语言（${esc(getLocale())}）</option>
      <option value="all">全部语言（${esc(locales.join(", "))}）</option>
    `;
    select.value = exportScope;
  }

  function updateExportUI() {
    if (!panel) return;
    const btn = panel.querySelector("[data-sf-export-run]");
    const status = panel.querySelector("[data-sf-export-status]");
    const log = panel.querySelector("[data-sf-export-log]");
    if (btn) {
      btn.disabled = exportUi.running;
      btn.textContent = exportUi.running ? "导出中…" : "导出截图";
    }
    if (status) {
      status.textContent = exportUi.status;
      status.className = `sf-ed-export-status${exportUi.ok === true ? " ok" : exportUi.ok === false ? " err" : ""}`;
    }
    if (log) {
      if (exportUi.logs.length > 0) {
        log.hidden = false;
        log.textContent = exportUi.logs.join("\n");
        log.scrollTop = log.scrollHeight;
      } else {
        log.hidden = true;
        log.textContent = "";
      }
    }
  }

  async function runExport() {
    if (exportUi.running) return;
    exportUi.running = true;
    exportUi.ok = null;
    exportUi.status = "";
    exportUi.logs = [];
    exportUi.outDir = "";
    updateExportUI();
    try {
      if (dirty || saveTimer) {
        const ok = await persist();
        if (!ok) throw new Error("保存失败，请先重试保存");
      }
      const locales =
        exportScope === "all"
          ? [...(config.locales || [])]
          : [getLocale()];
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locales }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      exportUi.ok = true;
      exportUi.logs = Array.isArray(data.logs) ? data.logs : [];
      exportUi.outDir = data.outDir || "";
      exportUi.status = `导出完成 · ${(data.locales || locales).join(", ")}${data.outDir ? ` → ${data.outDir}` : ""}`;
    } catch (err) {
      exportUi.ok = false;
      exportUi.status = `导出失败：${err.message}`;
    } finally {
      exportUi.running = false;
      updateExportUI();
    }
  }

  /* ---------------- selection ---------------- */

  function hitTest(target) {
    if (!(target instanceof Element)) return null;
    if (target.closest("[data-sf-ed-ui]")) return null;
    return target.closest("[data-sf-move]") || target.closest("[data-sf-text]");
  }

  function syncActiveSlideFromEl(el) {
    if (!(el instanceof Element)) return;
    const slot = el.closest("[data-export-id]");
    if (!slot) return;
    const id = slot.dataset.exportId;
    if (currentSlides().some((s) => s.id === id)) {
      state.activeSlideId = id;
      updateSlideHighlight();
    }
  }

  function select(el, opts = {}) {
    const next = el && el.isConnected ? el : null;
    if (next) syncActiveSlideFromEl(next);
    if (state.selected === next) {
      if (!opts.silent) renderInspector();
      return;
    }
    state.selected = next;
    refreshOverlay();
    if (state.enabled) {
      if (opts.panel === false) {
        renderInspector();
      } else {
        renderPanelSections();
      }
    }
  }

  function hasSelectedEdits() {
    const sel = state.selected;
    if (!sel) return false;
    const moveId = sel.dataset.sfMove;
    if (moveId && state.edits.elements[moveId]) return true;
    const locale = getLocale();
    const leaves = sel.matches("[data-sf-text]") ? [sel] : [...sel.querySelectorAll("[data-sf-text]")];
    return leaves.some((leaf) => {
      const key = leaf.dataset.sfScope === "global" ? "*" : locale;
      return Boolean(state.edits.text[leaf.dataset.sfText]?.[key]);
    });
  }

  /* ---------------- history ---------------- */

  function pushHistorySnapshot(snap) {
    const s = snap === undefined ? snapshot() : snap;
    history.push(s);
    if (history.length > 60) history.shift();
    future.length = 0;
    renderFooter();
  }

  function pushHistory() {
    pushHistorySnapshot(snapshot());
  }

  function ensureFieldHistory() {
    if (fieldPushed) return;
    pushHistorySnapshot(fieldSnapshot ?? snapshot());
    fieldPushed = true;
  }

  async function restoreFromSnapshot(target) {
    finishTextEdit(false);
    const next = normalizeEdits(JSON.parse(target));
    const prevSlides = JSON.stringify(serializeEdits(state.edits).slides || {});
    const nextSlides = JSON.stringify(serializeEdits(next).slides || {});
    state.edits = next;
    if (prevSlides !== nextSlides) {
      await persist();
      await rerenderFromConfig();
      renderPanelSections();
    } else {
      apply(document);
      refreshOverlay();
      renderPanelSections();
      scheduleSave();
    }
  }

  async function undo() {
    if (history.length === 0) return;
    future.push(snapshot());
    const target = history.pop();
    await restoreFromSnapshot(target);
  }

  async function redo() {
    if (future.length === 0) return;
    history.push(snapshot());
    const target = future.pop();
    await restoreFromSnapshot(target);
  }

  /* ---------------- mutations ---------------- */

  function writeElementEntry(id, next) {
    if (Object.keys(next).length > 0) state.edits.elements[id] = next;
    else delete state.edits.elements[id];
  }

  function setElementProp(id, prop, rawValue) {
    const el = document.querySelector(`[data-sf-move="${CSS.escape(id)}"]`);
    if (!el) return;
    const cur = { ...(state.edits.elements[id] || {}) };
    if (prop === "scale") {
      const v = Number(rawValue);
      if (!Number.isFinite(v) || v <= 0) return;
      const rounded = Math.round(v * 1000) / 1000;
      if (rounded === 1) delete cur.scale;
      else cur.scale = rounded;
    } else {
      const v = Number(rawValue);
      if (!Number.isFinite(v)) return;
      const rounded = prop === "rotate" ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
      if (rounded === 0) delete cur[prop];
      else cur[prop] = rounded;
    }
    writeElementEntry(id, cur);
    applyElements();
    refreshOverlay();
    renderFooter();
    scheduleSave();
  }

  function nudgeSelected(dx, dy) {
    const sel = state.selected;
    const id = sel?.dataset.sfMove;
    if (!id) return;
    const cur = { ...(state.edits.elements[id] || {}) };
    const nextDx = clampRound((cur.dx || 0) + dx);
    const nextDy = clampRound((cur.dy || 0) + dy);
    if (nextDx) cur.dx = nextDx;
    else delete cur.dx;
    if (nextDy) cur.dy = nextDy;
    else delete cur.dy;
    writeElementEntry(id, cur);
    sel.style.translate = nextDx || nextDy ? `${nextDx}px ${nextDy}px` : "";
    refreshOverlay();
    syncInspectorValues();
    renderFooter();
    scheduleSave();
  }

  function setTextOverride(path, value, referenceEl) {
    const key = referenceEl?.dataset.sfScope === "global" ? "*" : getLocale();
    const base = referenceEl?.dataset.sfBase ?? "";
    const map = { ...(state.edits.text[path] || {}) };
    if (value === base) {
      delete map[key];
      if (Object.keys(map).length === 0) delete state.edits.text[path];
      else state.edits.text[path] = map;
    } else {
      map[key] = value;
      state.edits.text[path] = map;
    }
    apply(document);
    refreshOverlay();
    renderFooter();
    scheduleSave();
  }

  function resetSelected() {
    const sel = state.selected;
    if (!sel) return;
    const before = snapshot();
    let changed = false;
    const moveId = sel.dataset.sfMove;
    if (moveId && state.edits.elements[moveId]) {
      delete state.edits.elements[moveId];
      changed = true;
    }
    const locale = getLocale();
    const leaves = sel.matches("[data-sf-text]") ? [sel] : [...sel.querySelectorAll("[data-sf-text]")];
    for (const leaf of leaves) {
      const key = leaf.dataset.sfScope === "global" ? "*" : locale;
      const map = state.edits.text[leaf.dataset.sfText];
      if (map && key in map) {
        delete map[key];
        if (Object.keys(map).length === 0) delete state.edits.text[leaf.dataset.sfText];
        changed = true;
      }
    }
    if (!changed) return;
    pushHistorySnapshot(before);
    apply(document);
    refreshOverlay();
    renderPanelSections();
    scheduleSave();
  }

  async function resetAll() {
    if (isEditsEmpty(state.edits)) return;
    finishTextEdit(false);
    pushHistory();
    state.edits = normalizeEdits(null);
    apply(document);
    refreshOverlay();
    renderPanelSections();
    await persist();
    await rerenderFromConfig();
    renderPanelSections();
  }

  function setDesignPreset(key) {
    const base = config.theme?.preset || "editorial-warm";
    pushHistory();
    if (key && key !== base) state.edits.design.preset = key;
    else delete state.edits.design.preset;
    applyDesign();
    renderDesign();
    renderFooter();
    scheduleSave();
  }

  function setDesignVar(name, value) {
    const vars = state.edits.design.vars;
    const comp = !isCustom() ? RGB_COMPANION[name] : null;
    if (value) {
      vars[name] = value;
      if (comp && /^#[0-9a-f]{6}$/i.test(value)) vars[comp] = hexToRgbTriplet(value);
    } else {
      delete vars[name];
      if (comp) delete vars[comp];
    }
    applyDesign();
    renderFooter();
    scheduleSave();
  }

  function setDesignFrame(frameId) {
    const id = normalizeFrameId(frameId);
    if (!id) return;
    const base = meta.defaultFrame || DEFAULT_FRAME_ID;
    const next = id === base ? "" : id;
    if ((state.edits.design.frame || "") === next) return;
    pushHistory();
    if (next) state.edits.design.frame = next;
    else delete state.edits.design.frame;
    applyDesign();
    renderDesign();
    renderFooter();
    scheduleSave();
  }

  function resetDesign() {
    const hasPreset = Boolean(state.edits.design.preset);
    const hasVars = Object.keys(state.edits.design.vars).length > 0;
    const hasFrame = Boolean(state.edits.design.frame);
    if (!hasPreset && !hasVars && !hasFrame) return;
    pushHistory();
    if (!isCustom()) {
      // applyDesign() restores base theme tokens when the preset override goes away.
      state.edits.design.preset = "";
    }
    delete state.edits.design.frame;
    state.edits.design.vars = {};
    applyDesign();
    renderDesign();
    renderFooter();
    scheduleSave();
  }

  function applyFontChoice(fontId) {
    const font = meta.fonts.find((f) => f.id === fontId);
    if (!font) return;
    ensureFieldHistory();
    for (const v of meta.fontVars) {
      if (font.value) state.edits.design.vars[v] = font.value;
      else delete state.edits.design.vars[v];
    }
    applyDesign();
    renderDesign();
    fieldSnapshot = null;
    fieldPushed = false;
    renderFooter();
    scheduleSave();
  }

  /* ---------------- structural slide mutations ---------------- */

  function rerenderFromConfig() {
    if (typeof options.onRerender === "function") {
      options.onRerender();
      apply(document);
      refreshOverlay();
      syncActiveSlide();
      renderPanelSections();
      return Promise.resolve(true);
    }
    try {
      sessionStorage.setItem(REOPEN_KEY, "1");
    } catch {
      /* ignore */
    }
    location.reload();
    return Promise.resolve(false);
  }

  function commitStructure() {
    pendingCommit = pendingCommit
      .catch(() => {})
      .then(async () => {
        const ok = await persist();
        if (!ok) return;
        await rerenderFromConfig();
        renderPanelSections();
      });
    return pendingCommit;
  }

  function setSlideOverride(slideId, field, value) {
    pushHistory();
    const prev = state.edits.slides.overrides[slideId] || {};
    state.edits.slides.overrides[slideId] = { ...prev, [field]: value };
    commitStructure();
  }

  function moveSlide(id, dir) {
    const ids = currentSlides().map((s) => s.id);
    const idx = ids.indexOf(id);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= ids.length) return;
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    pushHistory();
    state.edits.slides.order = ids;
    commitStructure();
  }

  function reorderTo(dragId, targetId, after) {
    const ids = currentSlides().map((s) => s.id);
    const from = ids.indexOf(dragId);
    if (from === -1) return;
    ids.splice(from, 1);
    let to = ids.indexOf(targetId);
    if (to === -1) return;
    if (after) to += 1;
    ids.splice(to, 0, dragId);
    if (ids.every((id, i) => id === currentSlides()[i].id)) return;
    pushHistory();
    state.edits.slides.order = ids;
    commitStructure();
  }

  function uniqueSlideId(base, existing) {
    const used = new Set(existing);
    let id = `${base}-copy`;
    let n = 2;
    while (used.has(id)) {
      id = `${base}-copy-${n}`;
      n += 1;
    }
    return id;
  }

  function duplicateSlide(id) {
    const slides = currentSlides();
    const idx = slides.findIndex((s) => s.id === id);
    if (idx === -1) return;
    const copy = JSON.parse(JSON.stringify(slides[idx]));
    copy.id = uniqueSlideId(slides[idx].id, slides.map((s) => s.id));
    pushHistory();
    state.edits.slides.added.push(copy);
    const ids = slides.map((s) => s.id);
    ids.splice(idx + 1, 0, copy.id);
    state.edits.slides.order = ids;
    state.activeSlideId = copy.id;
    state.selected = null;
    commitStructure();
  }

  function deleteSlide(id) {
    const slides = currentSlides();
    if (slides.length <= 1) return;
    pushHistory();
    const isAdded = state.edits.slides.added.some((s) => s.id === id);
    if (isAdded) {
      state.edits.slides.added = state.edits.slides.added.filter((s) => s.id !== id);
    } else if (!state.edits.slides.removed.includes(id)) {
      state.edits.slides.removed.push(id);
    }
    delete state.edits.slides.overrides[id];
    const ids = slides.map((s) => s.id).filter((x) => x !== id);
    state.edits.slides.order = ids;
    if (state.activeSlideId === id) state.activeSlideId = ids[0] || null;
    const slot = state.selected?.closest?.("[data-export-id]");
    if (slot && slot.dataset.exportId === id) state.selected = null;
    commitStructure();
  }

  /* ---------------- drag handling ---------------- */

  function normalizeDeg(n) {
    let v = (((n + 180) % 360) + 360) % 360 - 180;
    if (v === -180) v = 180;
    return v;
  }

  function parseTemplateTransform(el) {
    const t = getComputedStyle(el).transform;
    if (!t || t === "none") return { angle: 0, scale: 1 };
    let a = 1, b = 0;
    const m2 = t.match(/^matrix\(([^)]+)\)$/);
    const m3 = t.match(/^matrix3d\(([^)]+)\)$/);
    if (m2) {
      [a, b] = m2[1].split(",").map(Number);
    } else if (m3) {
      [a, b] = m3[1].split(",").map(Number);
    } else {
      return { angle: 0, scale: 1 };
    }
    const safeA = Number.isFinite(a) ? a : 1;
    const safeB = Number.isFinite(b) ? b : 0;
    return {
      angle: (Math.atan2(safeB, safeA) * 180) / Math.PI,
      scale: Math.hypot(safeA, safeB) || 1,
    };
  }

  function computeFrame(el) {
    const zoom = getScale(el);
    const moveId = el.dataset.sfMove;
    const rect = el.getBoundingClientRect();
    const base = {
      rect,
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
      w: Math.max(rect.width, 1),
      h: Math.max(rect.height, 1),
      angle: 0,
      tmplAngle: 0,
      zoom,
      isMove: false,
    };
    if (!moveId) return base;
    const off = state.edits.elements[moveId] || {};
    const tmpl = parseTemplateTransform(el);
    const s = off.scale || 1;
    const z = Math.max(zoom, 1e-6);
    const ts = Math.max(tmpl.scale, 1e-6);
    const layoutW = el.offsetWidth || rect.width / z / ts / s;
    const layoutH = el.offsetHeight || rect.height / z / ts / s;
    return {
      ...base,
      w: Math.max(layoutW * zoom * tmpl.scale * s, 1),
      h: Math.max(layoutH * zoom * tmpl.scale * s, 1),
      angle: tmpl.angle + (off.rotate || 0),
      tmplAngle: tmpl.angle,
      isMove: true,
    };
  }

  function cornerCursor(sx, sy, angleDeg) {
    const r = (angleDeg * Math.PI) / 180;
    const dx = sx * Math.cos(r) - sy * Math.sin(r);
    const dy = sx * Math.sin(r) + sy * Math.cos(r);
    let a = (Math.atan2(dy, dx) * 180) / Math.PI;
    a = ((a % 180) + 180) % 180;
    const idx = Math.round(a / 45) % 4;
    return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][idx];
  }

  function showReadout(text, e) {
    const ov = overlay;
    if (!ov) return;
    const r = ov.readout;
    r.textContent = text;
    r.style.display = "block";
    const panelW = panel && !panel.hidden ? panel.offsetWidth : 0;
    const maxX = Math.max(8, window.innerWidth - panelW - r.offsetWidth - 8);
    const x = Math.min(Math.max(8, e.clientX + 16), maxX);
    const y = Math.min(Math.max(8, e.clientY + 18), window.innerHeight - r.offsetHeight - 8);
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
  }

  function hideReadout() {
    if (overlay?.readout) {
      overlay.readout.style.display = "none";
      overlay.readout.textContent = "";
    }
  }

  function startTransformDrag(mode, e) {
    const sel = state.selected;
    const id = sel?.dataset?.sfMove;
    if (!sel || !id) return;
    const frame = computeFrame(sel);
    const off = { ...(state.edits.elements[id] || {}) };
    const angleRad = (frame.angle * Math.PI) / 180;
    const drag = {
      mode,
      el: sel,
      id,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      snapshot: snapshot(),
      zoom: frame.zoom || 1,
      center: { x: frame.cx, y: frame.cy },
      angleRad,
      frameW: frame.w,
      frameH: frame.h,
      baseScale: off.scale || 1,
    };
    if (mode === "rot") {
      drag.startPointerAngle = (Math.atan2(e.clientY - frame.cy, e.clientX - frame.cx) * 180) / Math.PI;
      drag.baseRotate = off.rotate || 0;
      drag.tmplAngle = frame.tmplAngle || 0;
    } else {
      const signs = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] }[mode] || [1, 1];
      const ux = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
      const uy = { x: -Math.sin(angleRad), y: Math.cos(angleRad) };
      const hw = frame.w / 2;
      const hh = frame.h / 2;
      const corner = {
        x: signs[0] * hw * ux.x + signs[1] * hh * uy.x,
        y: signs[0] * hw * ux.y + signs[1] * hh * uy.y,
      };
      drag.signs = signs;
      drag.ux = ux;
      drag.uy = uy;
      drag.hw = hw;
      drag.hh = hh;
      drag.fromCenter = e.altKey;
      drag.layoutCenter = {
        x: frame.cx - (off.dx || 0) * drag.zoom,
        y: frame.cy - (off.dy || 0) * drag.zoom,
      };
      if (drag.fromCenter) {
        drag.anchor = { x: frame.cx, y: frame.cy };
        drag.diag = { x: corner.x, y: corner.y };
      } else {
        drag.anchor = { x: frame.cx - corner.x, y: frame.cy - corner.y };
        drag.diag = { x: corner.x * 2, y: corner.y * 2 };
      }
    }
    state.drag = drag;
    state.hovered = null;
    refreshOverlay();
  }

  function getScale(el) {
    const scaler = el.closest(".slot-scaler");
    if (!scaler) return 1;
    const rect = scaler.getBoundingClientRect();
    const base = scaler.offsetWidth;
    return base > 0 && rect.width > 0 ? rect.width / base : 1;
  }

  function onPointerDown(e) {
    if (!state.enabled || e.button !== 0) return;
    const handleEl = e.target instanceof Element ? e.target.closest("[data-sf-handle]") : null;
    if (handleEl) {
      e.preventDefault();
      e.stopPropagation();
      startTransformDrag(handleEl.dataset.sfHandle, e);
      return;
    }
    if (state.scrub) return;
    if (e.target instanceof Element && e.target.closest("[data-sf-ed-ui]")) return;

    if (state.editingEl) {
      if (e.target instanceof Node && state.editingEl.contains(e.target)) return;
      finishTextEdit(true);
    }

    const moveEl = e.target instanceof Element ? e.target.closest("[data-sf-move]") : null;
    if (!moveEl) {
      const textEl = e.target instanceof Element ? e.target.closest("[data-sf-text]") : null;
      if (textEl) {
        select(textEl.closest("[data-sf-move]") || textEl, { silent: true });
        syncActiveSlideFromEl(textEl);
        renderPanelSections();
      } else {
        select(null);
      }
      return;
    }

    select(moveEl);
    const id = moveEl.dataset.sfMove;
    const off = state.edits.elements[id] || {};
    state.drag = {
      el: moveEl,
      id,
      startX: e.clientX,
      startY: e.clientY,
      baseDx: off.dx || 0,
      baseDy: off.dy || 0,
      scale: getScale(moveEl),
      moved: false,
      snapshot: snapshot(),
    };
    state.hovered = null;
    refreshOverlay();
  }

  function onPointerMove(e) {
    if (!state.enabled) return;

    if (state.scrub) {
      const sc = state.scrub;
      const dx = e.clientX - sc.startX;
      if (!sc.moved && Math.abs(dx) < 2) return;
      if (!sc.moved) {
        sc.moved = true;
        pushHistorySnapshot(sc.snapshot);
      }
      const perPx = { dx: 1, dy: 1, rotate: 1, scale: 0.01 }[sc.prop] || 1;
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      let next = sc.base + dx * perPx * mult;
      if (sc.prop === "rotate") {
        next = normalizeDeg(next);
        next = Math.round(next * 10) / 10;
      } else if (sc.prop === "scale") {
        next = Math.min(3, Math.max(0.2, Math.round(next * 1000) / 1000));
      } else {
        next = Math.round(next * 100) / 100;
      }
      setElementProp(sc.id, sc.prop, next);
      syncInspectorValues();
      return;
    }

    const drag = state.drag;
    if (drag && drag.mode === "rot") {
      const mx = e.clientX - drag.startX;
      const my = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(mx, my) < MIN_DRAG_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        pushHistorySnapshot(drag.snapshot);
      }
      const ang = (Math.atan2(e.clientY - drag.center.y, e.clientX - drag.center.x) * 180) / Math.PI;
      let delta = ang - drag.startPointerAngle;
      delta = ((((delta + 540) % 360) + 360) % 360) - 180;
      let next = drag.baseRotate + delta;
      if (e.shiftKey) {
        const total = drag.tmplAngle + next;
        next = (Math.round(total / 15) * 15) - drag.tmplAngle;
      }
      next = normalizeDeg(next);
      next = Math.round(next * 10) / 10;
      if (next === 0) next = 0;
      const cur = { ...(state.edits.elements[drag.id] || {}) };
      if (next) cur.rotate = next;
      else delete cur.rotate;
      writeElementEntry(drag.id, cur);
      drag.el.style.rotate = next ? `${next}deg` : "";
      refreshOverlay();
      syncInspectorValues();
      showReadout(`旋转 ${fmt(next)}°${e.shiftKey ? " · 15° 吸附" : ""}`, e);
      return;
    }
    if (drag && drag.mode !== "move" && drag.mode) {
      const mx = e.clientX - drag.startX;
      const my = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(mx, my) < MIN_DRAG_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        pushHistorySnapshot(drag.snapshot);
      }
      const dot = mx * drag.diag.x + my * drag.diag.y;
      const len2 = drag.diag.x * drag.diag.x + drag.diag.y * drag.diag.y || 1;
      const k = 1 + dot / len2;
      let nextScale = drag.baseScale * k;
      if (e.shiftKey) nextScale = Math.round(nextScale * 20) / 20;
      nextScale = Math.min(3, Math.max(0.2, Math.round(nextScale * 1000) / 1000));
      const kEff = nextScale / drag.baseScale;
      const hw = drag.hw * kEff;
      const hh = drag.hh * kEff;
      const sx = drag.signs[0];
      const sy = drag.signs[1];
      const ux = drag.ux;
      const uy = drag.uy;
      let newCx;
      let newCy;
      if (drag.fromCenter) {
        newCx = drag.anchor.x;
        newCy = drag.anchor.y;
      } else {
        newCx = drag.anchor.x + (sx * hw * ux.x + sy * hh * uy.x);
        newCy = drag.anchor.y + (sx * hw * ux.y + sy * hh * uy.y);
      }
      const newDx = clampRound((newCx - drag.layoutCenter.x) / drag.zoom);
      const newDy = clampRound((newCy - drag.layoutCenter.y) / drag.zoom);
      const cur = { ...(state.edits.elements[drag.id] || {}) };
      if (newDx) cur.dx = newDx;
      else delete cur.dx;
      if (newDy) cur.dy = newDy;
      else delete cur.dy;
      if (nextScale === 1) delete cur.scale;
      else cur.scale = nextScale;
      writeElementEntry(drag.id, cur);
      drag.el.style.translate = newDx || newDy ? `${newDx}px ${newDy}px` : "";
      drag.el.style.scale = nextScale !== 1 ? String(nextScale) : "";
      refreshOverlay();
      syncInspectorValues();
      showReadout(`缩放 ${Math.round(nextScale * 100)}%${drag.fromCenter ? " · 中心" : ""}`, e);
      return;
    }
    if (drag) {
      const mx = e.clientX - drag.startX;
      const my = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(mx, my) < MIN_DRAG_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        pushHistorySnapshot(drag.snapshot);
      }
      let dx = drag.baseDx + mx / drag.scale;
      let dy = drag.baseDy + my / drag.scale;
      if (e.shiftKey) {
        if (Math.abs(mx) >= Math.abs(my)) dy = drag.baseDy;
        else dx = drag.baseDx;
      }
      dx = clampRound(dx);
      dy = clampRound(dy);
      const cur = { ...(state.edits.elements[drag.id] || {}) };
      if (dx) cur.dx = dx;
      else delete cur.dx;
      if (dy) cur.dy = dy;
      else delete cur.dy;
      writeElementEntry(drag.id, cur);
      drag.el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
      refreshOverlay();
      syncInspectorValues();
      return;
    }

    const hit = hitTest(e.target);
    if (hit !== state.hovered) {
      state.hovered = hit;
      refreshOverlay();
    }
  }

  function onPointerUp() {
    if (state.scrub) {
      const sc = state.scrub;
      state.scrub = null;
      if (sc.moved) {
        scheduleSave();
        renderFooter();
        syncInspectorValues();
      }
      return;
    }
    const drag = state.drag;
    if (!drag) return;
    state.drag = null;
    hideReadout();
    if (drag.moved) {
      scheduleSave();
      refreshOverlay();
      renderFooter();
      syncInspectorValues();
    } else {
      refreshOverlay();
    }
  }

  /* ---------------- inline text editing ---------------- */

  function onEditKeydown(e) {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      finishTextEdit(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finishTextEdit(false);
    }
  }

  function onEditBlur() {
    finishTextEdit(true);
  }

  function startTextEdit(el) {
    if (!state.enabled || state.editingEl === el) return;
    finishTextEdit(true);
    textEditSnapshot = snapshot();
    state.editingEl = el;
    state.editBefore = el.textContent;
    el.setAttribute("contenteditable", "plaintext-only");
    if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
    el.classList.add("sf-ed-editing");
    el.addEventListener("keydown", onEditKeydown);
    el.addEventListener("blur", onEditBlur);
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    const root = el.closest("[data-sf-move]") || el;
    select(root);
    syncActiveSlideFromEl(el);
    refreshOverlay();
  }

  function finishTextEdit(commit) {
    const el = state.editingEl;
    if (!el) return;
    state.editingEl = null;
    el.removeEventListener("keydown", onEditKeydown);
    el.removeEventListener("blur", onEditBlur);
    el.classList.remove("sf-ed-editing");
    el.removeAttribute("contenteditable");

    const path = el.dataset.sfText;
    const base = el.dataset.sfBase ?? "";
    if (commit && path) {
      const next = el.textContent.replace(/\s+/g, " ").trim();
      const key = el.dataset.sfScope === "global" ? "*" : getLocale();
      if (next === base) {
        const map = state.edits.text[path];
        if (map && key in map) {
          pushHistorySnapshot(textEditSnapshot ?? snapshot());
          delete map[key];
          if (Object.keys(map).length === 0) delete state.edits.text[path];
          el.textContent = base;
          scheduleSave();
        }
      } else {
        const prev = overrideFor(path, getLocale(), el.dataset.sfScope === "global");
        el.textContent = next;
        if (prev !== next) {
          pushHistorySnapshot(textEditSnapshot ?? snapshot());
          (state.edits.text[path] ||= {})[key] = next;
          scheduleSave();
        }
      }
    } else {
      el.textContent = state.editBefore ?? base;
    }
    textEditSnapshot = null;

    apply(document);
    state.selected = el.closest("[data-sf-move]") || el;
    refreshOverlay();
    renderFooter();
    syncPanelTextValues();
    syncInspectorValues();
  }

  function onDblClick(e) {
    if (!state.enabled) return;
    const textEl = e.target instanceof Element ? e.target.closest("[data-sf-text]") : null;
    if (!textEl) return;
    e.preventDefault();
    e.stopPropagation();
    startTextEdit(textEl);
  }

  /* ---------------- keyboard ---------------- */

  function onKeyDown(e) {
    if (!state.enabled) return;
    const target = e.target;
    const inField =
      target instanceof Element &&
      Boolean(target.closest("input, select, textarea, [contenteditable], button"));
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !inField && !state.editingEl && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && !inField && !state.editingEl && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }

    if (state.drag && state.drag.mode && state.drag.mode !== "move" && e.key === "Escape") {
      e.preventDefault();
      const snap = state.drag.snapshot;
      const wasMoved = state.drag.moved;
      state.drag = null;
      hideReadout();
      if (wasMoved && history.length > 0 && history[history.length - 1] === snap) history.pop();
      state.edits = normalizeEdits(JSON.parse(snap));
      apply(document);
      refreshOverlay();
      renderPanelSections();
      return;
    }
    if (state.editingEl || !state.selected) return;
    if (inField) return;
    if (e.key === "Escape") {
      select(null);
      return;
    }
    const dirs = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const dir = dirs[e.key];
    if (!dir) return;
    const id = state.selected.dataset.sfMove;
    if (!id) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const now = Date.now();
    if (now - lastNudgeAt > 600) pushHistory();
    lastNudgeAt = now;
    nudgeSelected(dir[0] * step, dir[1] * step);
  }

  /* ---------------- persistence ---------------- */

  async function persist() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveState = "saving";
    renderFooter();
    try {
      const res = await fetch("/api/edits", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits: serializeEdits(state.edits) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      if (data.config) replaceConfig(data.config);
      saveState = "saved";
      dirty = false;
      renderFooter();
      return true;
    } catch {
      saveState = "error";
      dirty = true;
      renderFooter();
      return false;
    }
  }

  function scheduleSave() {
    dirty = true;
    saveState = "pending";
    renderFooter();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persist();
    }, SAVE_DEBOUNCE_MS);
  }

  function flushOnExit() {
    if (!dirty) return;
    try {
      fetch("/api/edits", {
        method: "PUT",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits: serializeEdits(state.edits) }),
      });
      dirty = false;
    } catch {
      /* ignore */
    }
  }

  function retrySave() {
    if (saveState !== "error") return;
    persist().then((ok) => {
      if (ok) rerenderFromConfig();
    });
  }

  /* ---------------- panel events ---------------- */

  function cleanupSlideDrag() {
    dragSlide = null;
    if (!panel) return;
    panel.querySelectorAll(".sf-ed-slide-item").forEach((li) => {
      li.classList.remove("is-dragging", "drop-before", "drop-after");
    });
  }

  function onPanelClick(e) {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const btn = target.closest("button");
    if (!btn) return;

    if (btn.dataset.sfPanelClose !== undefined) {
      setEnabled(false);
      return;
    }
    if (btn.dataset.panelLocale) {
      const loc = btn.dataset.panelLocale;
      if (loc === getLocale()) return;
      if (typeof options.onLocaleChange === "function") {
        options.onLocaleChange(loc);
      } else {
        const url = new URL(location.href);
        url.searchParams.set("locale", loc);
        try {
          sessionStorage.setItem(REOPEN_KEY, "1");
        } catch {
          /* ignore */
        }
        location.href = url.toString();
      }
      return;
    }
    if (btn.dataset.slidePick) {
      state.activeSlideId = btn.dataset.slidePick;
      state.selected = null;
      refreshOverlay();
      renderPanelSections();
      const slot = [...document.querySelectorAll("[data-export-id]")].find(
        (el) => el.dataset.exportId === state.activeSlideId,
      );
      if (slot) slot.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (btn.dataset.slideUp) {
      moveSlide(btn.dataset.slideUp, -1);
      return;
    }
    if (btn.dataset.slideDown) {
      moveSlide(btn.dataset.slideDown, 1);
      return;
    }
    if (btn.dataset.slideDup) {
      duplicateSlide(btn.dataset.slideDup);
      return;
    }
    if (btn.dataset.slideDel) {
      deleteSlide(btn.dataset.slideDel);
      return;
    }
    if (btn.dataset.pickScreen) {
      const host = btn.closest("[data-settings-slide]");
      const slideId = host?.dataset.settingsSlide || state.activeSlideId;
      const field = btn.dataset.pickScreen;
      const file = btn.dataset.screenFile;
      if (!slideId || !field || !file) return;
      const slide = currentSlides().find((s) => s.id === slideId);
      if (slide && slide[field] === file) return;
      setSlideOverride(slideId, field, file);
      return;
    }
    if (btn.dataset.sfResetSel !== undefined) {
      resetSelected();
      return;
    }
    if (btn.dataset.setPreset) {
      setDesignPreset(btn.dataset.setPreset);
      return;
    }
    if (btn.dataset.setFrame) {
      setDesignFrame(btn.dataset.setFrame);
      return;
    }
    if (btn.dataset.resetVar) {
      ensureFieldHistory();
      setDesignVar(btn.dataset.resetVar, "");
      renderDesign();
      return;
    }
    if (btn.dataset.sfResetDesign !== undefined) {
      resetDesign();
      return;
    }
    if (btn.dataset.sfUndo !== undefined) {
      undo();
      return;
    }
    if (btn.dataset.sfRedo !== undefined) {
      redo();
      return;
    }
    if (btn.dataset.sfResetAll !== undefined) {
      resetAll();
      return;
    }
    if (btn.dataset.sfExportRun !== undefined) {
      runExport();
      return;
    }
    if (btn.closest("[data-sf-save-state]")) {
      retrySave();
    }
  }

  function onPanelInput(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches("textarea[data-edit-text]")) {
      const path = t.dataset.editText;
      const el = findTextEl(path);
      if (!el) return;
      ensureFieldHistory();
      setTextOverride(path, t.value, el);
      autoGrow(t);
      return;
    }
    if (t.matches("input[data-el-prop]")) {
      const sel = state.selected;
      const id = sel?.dataset?.sfMove;
      if (!id) return;
      ensureFieldHistory();
      setElementProp(id, t.dataset.elProp, t.value);
      return;
    }
    if (t.matches("input[data-design-var]")) {
      ensureFieldHistory();
      const name = t.dataset.designVar;
      setDesignVar(name, t.value);
      const code = t.parentElement?.querySelector(`[data-design-val="${CSS.escape(name)}"]`);
      if (code) code.textContent = t.value;
    }
  }

  function onPanelChange(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches("[data-slide-layout]")) {
      const host = t.closest("[data-settings-slide]");
      const slideId = host?.dataset.settingsSlide || state.activeSlideId;
      if (!slideId) return;
      setSlideOverride(slideId, meta.layoutField, t.value);
      return;
    }
    if (t.matches("[data-font-select]")) {
      applyFontChoice(t.value);
      return;
    }
    if (t.matches("[data-export-scope]")) {
      exportScope = t.value;
    }
  }

  function onPanelFocusIn(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches("input, textarea, select")) {
      fieldSnapshot = snapshot();
      fieldPushed = false;
    }
  }

  function onPanelFocusOut() {
    fieldSnapshot = null;
    fieldPushed = false;
  }

  function bindPanelEvents(el) {
    el.addEventListener("click", (e) => {
      const saveEl = e.target instanceof Element ? e.target.closest("[data-sf-save-state]") : null;
      if (saveEl) {
        retrySave();
        return;
      }
      onPanelClick(e);
    });
    el.addEventListener("pointerdown", (e) => {
      const scrub = e.target instanceof Element ? e.target.closest("[data-scrub]") : null;
      if (!scrub || e.button !== 0) return;
      const sel = state.selected;
      const id = sel?.dataset?.sfMove;
      if (!id) return;
      const prop = scrub.dataset.scrub;
      const off = state.edits.elements[id] || {};
      state.scrub = {
        id,
        prop,
        startX: e.clientX,
        base: prop === "scale" ? off.scale || 1 : off[prop] || 0,
        moved: false,
        snapshot: snapshot(),
      };
      try {
        scrub.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      e.preventDefault();
    });
    el.addEventListener("input", onPanelInput);
    el.addEventListener("change", onPanelChange);
    el.addEventListener("focusin", onPanelFocusIn);
    el.addEventListener("focusout", onPanelFocusOut);

    el.addEventListener("dragstart", (e) => {
      const handle = e.target instanceof Element ? e.target.closest("[data-slide-drag]") : null;
      if (!handle) return;
      dragSlide = handle.dataset.slideDrag;
      try {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", dragSlide);
      } catch {
        /* ignore */
      }
      const li = handle.closest(".sf-ed-slide-item");
      if (li) setTimeout(() => li.classList.add("is-dragging"), 0);
    });
    el.addEventListener("dragover", (e) => {
      if (!dragSlide) return;
      const li = e.target instanceof Element ? e.target.closest(".sf-ed-slide-item") : null;
      if (!li || li.dataset.slideId === dragSlide) return;
      e.preventDefault();
      try {
        e.dataTransfer.dropEffect = "move";
      } catch {
        /* ignore */
      }
      const rect = li.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      el.querySelectorAll(".sf-ed-slide-item").forEach((item) => {
        if (item !== li) item.classList.remove("drop-before", "drop-after");
      });
      li.classList.toggle("drop-before", !after);
      li.classList.toggle("drop-after", after);
    });
    el.addEventListener("drop", (e) => {
      if (!dragSlide) return;
      const li = e.target instanceof Element ? e.target.closest(".sf-ed-slide-item") : null;
      if (!li || li.dataset.slideId === dragSlide) return;
      e.preventDefault();
      const rect = li.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      const dragId = dragSlide;
      const targetId = li.dataset.slideId;
      cleanupSlideDrag();
      reorderTo(dragId, targetId, after);
    });
    el.addEventListener("dragend", cleanupSlideDrag);
  }

  function bindGlobalListeners() {
    if (listenersBound) return;
    listenersBound = true;
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, true);
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("pointercancel", onPointerUp, true);
    document.addEventListener("dblclick", onDblClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("dragstart", (e) => {
      if (state.enabled && !(e.target instanceof Element && e.target.closest("[data-sf-ed-ui]"))) {
        e.preventDefault();
      }
    });
    window.addEventListener("scroll", refreshOverlay, true);
    window.addEventListener("resize", refreshOverlay);
    window.addEventListener("pagehide", flushOnExit);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushOnExit();
    });
  }

  /* ---------------- enable / disable ---------------- */

  function refreshStudioLayout() {
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
    setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }

  function setEnabled(value) {
    const next = Boolean(value);
    if (state.enabled === next) return;
    if (!next) {
      finishTextEdit(false);
      state.selected = null;
      state.hovered = null;
      state.drag = null;
      cleanupSlideDrag();
    }
    state.enabled = next;
    document.body.classList.toggle("sf-ed-on", next);
    if (next) {
      ensureMeta();
      ensurePanel();
      panel.hidden = false;
      syncActiveSlide();
      try {
        sessionStorage.setItem(REOPEN_KEY, "1");
      } catch {
        /* ignore */
      }
      renderPanelSections();
    } else {
      try {
        sessionStorage.removeItem(REOPEN_KEY);
      } catch {
        /* ignore */
      }
      if (panel) panel.hidden = true;
      document.querySelectorAll(".sf-ed-slide-hl").forEach((el) => el.classList.remove("sf-ed-slide-hl"));
    }
    refreshOverlay();
    renderControls();
    refreshStudioLayout();
  }

  bindGlobalListeners();
  ensureMeta();

  return {
    apply,
    applyDesign,
    refresh() {
      if (state.selected && !state.selected.isConnected) state.selected = null;
      if (state.hovered && !state.hovered.isConnected) state.hovered = null;
      if (state.editingEl && !state.editingEl.isConnected) state.editingEl = null;
      refreshOverlay();
      renderControls();
      updateSlideHighlight();
      if (state.enabled) renderPanelSections();
    },
    mount(container) {
      ensureUI();
      if (container && ui.root.parentNode !== container) container.appendChild(ui.root);
      renderControls();
      let reopen = false;
      try {
        reopen = sessionStorage.getItem(REOPEN_KEY) === "1";
      } catch {
        reopen = false;
      }
      if (reopen && !state.enabled) setEnabled(true);
    },
    setEnabled,
    isEnabled: () => state.enabled,
    getEdits: () => serializeEdits(state.edits),
    undo,
    redo,
  };
}
