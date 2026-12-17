/**
 * App Store Connect screenshot targets.
 *
 * App Store Connect's default "iPhone (medium display)" slot (iPhone with
 * Dynamic Island) accepts 6.1" / 6.3" screenshots and scales them down for
 * smaller devices:
 *   - iPhone 6.3": 1206 × 2622 (portrait) / 2622 × 1206 (landscape)
 *   - iPhone 6.1": 1179 × 2556 (portrait) / 2556 × 1179 (landscape)
 * The legacy large-display (6.9") size 1320 × 2868 is still available via
 * `screenshotDevice: "iphone-6.9"` or `--device iphone-6.9`.
 *
 * Artboards are authored at 660 × 1434 (or 1320 × 1434 for panorama slides)
 * logical px. The renderer scales that artboard uniformly to cover the target
 * device (aspect ratios are within ~0.2%), then captures at the device's 3x
 * pixel density, so every device renders at its exact native pixel size.
 */

/** Logical artboard size of a single screenshot tile. */
export const SCREENSHOT_DESIGN = { width: 660, height: 1434 };

export const SCREENSHOT_DEVICES = [
  {
    id: "iphone-6.3",
    width: 1206,
    height: 2622,
    dpr: 3,
    label: "iPhone 6.3 英寸 · 中等显示屏（ASC 默认）",
    labelEn: 'iPhone 6.3" · Medium display (ASC default)',
    aliases: ["6.3", "medium", "iphone-17-pro", "iphone-16-pro"],
  },
  {
    id: "iphone-6.1",
    width: 1179,
    height: 2556,
    dpr: 3,
    label: "iPhone 6.1 英寸 · 中等显示屏",
    labelEn: 'iPhone 6.1" · Medium display',
    aliases: ["6.1", "iphone-16", "iphone-15-pro"],
  },
  {
    id: "iphone-6.9",
    width: 1320,
    height: 2868,
    dpr: 3,
    label: "iPhone 6.9 英寸 · 大屏（旧版默认）",
    labelEn: 'iPhone 6.9" · Large display (legacy default)',
    aliases: ["6.9", "large", "iphone-17-pro-max", "iphone-16-pro-max"],
  },
];

export const DEFAULT_SCREENSHOT_DEVICE = "iphone-6.3";

export function resolveScreenshotDevice(value) {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  const id = !raw || raw === "default" ? DEFAULT_SCREENSHOT_DEVICE : raw;
  const found = SCREENSHOT_DEVICES.find((d) => d.id === id || d.aliases.includes(id));
  if (!found) {
    const valid = SCREENSHOT_DEVICES.map((d) => d.id).join(", ");
    throw new Error(`Unknown screenshotDevice "${value}". Valid devices: ${valid}`);
  }
  return found;
}

/** Public description of a device target (safe to serialize into config). */
export function describeScreenshotDevice(device) {
  return {
    id: device.id,
    width: device.width,
    height: device.height,
    dpr: device.dpr,
    label: device.label,
    labelEn: device.labelEn,
  };
}

/**
 * CSS-pixel box the export target must cover, plus the uniform scale applied
 * to an artboard of logical size `designWidth × designHeight`.
 */
export function screenshotFit(device, designWidth = SCREENSHOT_DESIGN.width, designHeight = SCREENSHOT_DESIGN.height) {
  const cssW = device.width / device.dpr;
  const cssH = device.height / device.dpr;
  return { cssW, cssH, scale: Math.max(cssW / designWidth, cssH / designHeight) };
}
