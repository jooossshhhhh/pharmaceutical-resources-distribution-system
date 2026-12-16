/**
 * Pure helpers for preparing clean vector SVG chart markup and metadata
 * when printing / saving Forecasting reports as PDF.
 */

export const buildForecastPrintTitle = (facilityLabel = "All Facilities", horizon = 6) => {
  const safeFacility = String(facilityLabel || "All Facilities")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "facility";
  const safeHorizon = Number(horizon) || 6;
  return `medicine-forecast-${safeFacility}-${safeHorizon}mo`;
};

const parseNumericSvgDimension = (svgMarkup, attrName) => {
  const match = svgMarkup.match(new RegExp(`<svg[^>]*\\b${attrName}=["']([\\d.]+)(?:px)?["']`, "i"));
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
};

/**
 * Rewrites Recharts <svg> markup so it scales cleanly inside a printable PDF page
 * and avoids gradient/clipPath id collisions with the hidden interactive chart in #root.
 */
export const preparePrintableChartSvgMarkup = (svgMarkup = "", fallbackWidth = 720, fallbackHeight = 290) => {
  const raw = String(svgMarkup || "").trim();
  if (!raw || !raw.toLowerCase().startsWith("<svg")) {
    return "";
  }

  const width = parseNumericSvgDimension(raw, "width") || (Number(fallbackWidth) > 0 ? Number(fallbackWidth) : 720);
  const height = parseNumericSvgDimension(raw, "height") || (Number(fallbackHeight) > 0 ? Number(fallbackHeight) : 290);

  // Prefix any <defs> / element ids and matching url(#...) / xlink:href="#..." references
  const collectedIds = new Set();
  for (const match of raw.matchAll(/\bid=["']([^"']+)["']/g)) {
    if (match[1]) collectedIds.add(match[1]);
  }

  let updated = raw;
  for (const id of collectedIds) {
    if (id.startsWith("print-")) continue;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    updated = updated
      .replace(new RegExp(`\\bid=(["'])${escaped}\\1`, "g"), `id=$1print-${id}$1`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, "g"), `url(#print-${id})`)
      .replace(new RegExp(`(xlink:href|href)=(["'])#${escaped}\\2`, "g"), `$1=$2#print-${id}$2`);
  }

  const hasViewBox = /\bviewBox=/i.test(updated.slice(0, updated.indexOf(">") + 1));

  updated = updated.replace(/<svg\b([^>]*)>/i, (_full, attrs) => {
    let nextAttrs = attrs
      .replace(/\s+\bwidth=["'][^"']*["']/gi, "")
      .replace(/\s+\bheight=["'][^"']*["']/gi, "")
      .replace(/\s+\bstyle=["'][^"']*["']/gi, "");

    if (!hasViewBox) {
      nextAttrs += ` viewBox="0 0 ${Math.round(width)} ${Math.round(height)}"`;
    }

    return `<svg${nextAttrs} width="100%" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;max-width:100%;height:auto;">`;
  });

  return updated;
};

