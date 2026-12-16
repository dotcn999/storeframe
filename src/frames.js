/**
 * Device frame variants ("真机边框") shared by the Studio editor, the server
 * meta endpoint and the CLI. Assets live in assets/frames/ (see ATTRIBUTION.md).
 *
 * A frame is selected globally (like goldie's `frame` config): either through
 * top-level `frame` in storeframe.config.json (string or { variant }) or via
 * the Studio override `edits.design.frame`.
 */

export const FRAME_GEOMETRY = {
  width: 606,
  height: 1252,
  screen: { x: 24, y: 21, width: 557, height: 1210 },
  screenRadius: 82,
};

export const FRAME_VARIANTS = [
  {
    id: "17-pro-silver",
    label: "银色",
    labelEn: "Silver",
    image: "/assets/frames/17-pro-silver.png",
  },
  {
    id: "17-pro-blue",
    label: "深蓝",
    labelEn: "Deep Blue",
    image: "/assets/frames/17-pro-blue.png",
  },
  {
    id: "17-pro-orange",
    label: "宇宙橙",
    labelEn: "Cosmic Orange",
    image: "/assets/frames/17-pro-orange.png",
  },
  {
    id: "none",
    label: "无边框",
    labelEn: "Screen only",
    image: "",
  },
];

export const DEFAULT_FRAME_ID = "17-pro-silver";

export function normalizeFrameId(value) {
  let raw = value;
  if (raw && typeof raw === "object") raw = raw.variant ?? raw.id ?? "";
  if (typeof raw !== "string") return "";
  const id = raw.trim();
  if (!id) return "";
  return FRAME_VARIANTS.some((f) => f.id === id) ? id : "";
}

/** Frame id used when the user has not picked an override. */
export function defaultFrameId(config) {
  return normalizeFrameId(config?.frame) || DEFAULT_FRAME_ID;
}

/** Effective frame id: Studio override first, then config, then default. */
export function resolveFrameId(config, edits) {
  const override = normalizeFrameId(edits?.design?.frame);
  return override || defaultFrameId(config);
}

export function frameVariant(id) {
  return FRAME_VARIANTS.find((f) => f.id === id) || null;
}

/** Serializable frame list for GET /api/editor. */
export function frameMetaList() {
  return FRAME_VARIANTS.map(({ id, label, labelEn, image }) => ({ id, label, labelEn, image }));
}
