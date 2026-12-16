import { jsPDF } from "jspdf";
import { formatNumber } from "./dashboardUtils.js";
import {
  buildMedicineActionFindings,
  formatSimpleForecastAction,
  formatSimpleUsageTrend,
} from "./forecastingUtils.js";

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 12;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_Y = PAGE_HEIGHT - 9;
const MAX_CONTENT_Y = PAGE_HEIGHT - 16;

const COLORS = {
  teal: [31, 78, 90],
  tealTint: [229, 239, 241],
  surface: [249, 251, 251],
  stripe: [244, 248, 248],
  border: [207, 221, 224],
  text: [27, 43, 48],
  muted: [91, 112, 119],
  mint: [45, 122, 93],
  coral: [217, 130, 107],
  amber: [220, 137, 57],
  white: [255, 255, 255],
};

const safeText = (value) =>
  String(value ?? "")
    .replace(/\u2014|\u2013/g, "-")
    .replace(/\u2022/g, "|")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const getCoverageLabel = (row) => {
  const stock = Number(row?.stockQuantity || 0);
  if (stock === 0) return "Out of Stock";
  if (row?.coverageMonths === null || row?.coverageMonths === undefined || row.coverageMonths > 12) {
    return "> 1 year (Good)";
  }
  if (row.coverageMonths < 1.0) {
    const days = Math.max(1, Math.round(row.coverageMonths * 30));
    return `~${days} days (Low)`;
  }
  return `~${Number(row.coverageMonths).toFixed(1)} mos (Good)`;
};

const getTrendLabel = (slope) => {
  if (slope > 0.5) return "Rising";
  if (slope < -0.5) return "Falling";
  return "Steady";
};

/**
 * Converts a live Recharts <svg> element into a high-DPI PNG data URL suitable for jsPDF.
 */
export async function rasterizeChartSvgToPngDataUrl(svgElement, { scale = 3 } = {}) {
  if (!svgElement || typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  const rect = svgElement.getBoundingClientRect?.();
  const rawWidth = Number(svgElement.getAttribute("width")) || rect?.width || 720;
  const rawHeight = Number(svgElement.getAttribute("height")) || rect?.height || 290;
  const width = Math.max(200, Math.round(rawWidth));
  const height = Math.max(120, Math.round(rawHeight));

  const clonedSvg = svgElement.cloneNode(true);
  clonedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clonedSvg.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  clonedSvg.setAttribute("width", String(width));
  clonedSvg.setAttribute("height", String(height));
  clonedSvg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  clonedSvg.setAttribute("font-family", "system-ui, -apple-system, 'Segoe UI', Arial, sans-serif");

  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("x", "0");
  bgRect.setAttribute("y", "0");
  bgRect.setAttribute("width", String(width));
  bgRect.setAttribute("height", String(height));
  bgRect.setAttribute("fill", "#ffffff");
  clonedSvg.insertBefore(bgRect, clonedSvg.firstChild);

  const svgString = new XMLSerializer().serializeToString(clonedSvg);
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        resolve({
          dataUrl: canvas.toDataURL("image/png"),
          width,
          height,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = svgDataUrl;
  });
}

/**
 * Generates an A4 portrait jsPDF instance for the Medicine Supply & Demand Forecast report.
 * Includes KPI summary, selected graph PNG + legend, action findings, BHS comparison, and full schedule.
 */
export function buildForecastPdfDocument(reportData = {}) {
  const {
    facilityLabel = "Selected Facility",
    monthHorizon = 6,
    generatedAtLabel = "",
    printedByLabel = "",
    nextMonthTotalDemand = 0,
    totalProjectedDemand = 0,
    stockoutRiskCount = 0,
    stockoutRiskPercent = 0,
    healthyStockCount = 0,
    increasingCount = 0,
    avgForecastAccuracy = null,
    selectedTitle = "Medicine Forecast",
    selectedCategory = "",
    selectedFacilityName = facilityLabel,
    selectedRow = null,
    actionFindings = null,
    chartPng = null,
    showStockLine = false,
    showThresholdLine = false,
    facilityStockBalance = [],
    allTrendingMedicines = [],
    isCho = true,
    targetIsChoFacility = true,
  } = reportData || {};

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  let y = MARGIN;
  const ensureSpace = (neededMm) => {
    if (y + neededMm <= MAX_CONTENT_Y) return false;
    doc.addPage();
    y = MARGIN;
    return true;
  };

  const horizonLabel = monthHorizon === 12 ? "1 Year (12 Months)" : `${monthHorizon} Months`;

  // 1. Report Header
  doc.setFillColor(...COLORS.teal);
  doc.rect(MARGIN, y, CONTENT_WIDTH, 1.5, "F");
  y += 5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.teal);
  doc.text("PHARMACEUTICAL RESOURCES DISTRIBUTION SYSTEM - CITY OF NAGA", MARGIN, y);

  if (generatedAtLabel) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.muted);
    doc.text(safeText(`Generated: ${generatedAtLabel}`), PAGE_WIDTH - MARGIN, y, { align: "right" });
  }
  y += 5.5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.text);
  doc.text("Medicine Supply & Demand Forecast Report", MARGIN, y);

  if (printedByLabel) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.muted);
    doc.text(safeText(`Prepared by: ${printedByLabel}`), PAGE_WIDTH - MARGIN, y, { align: "right" });
  }
  y += 5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.muted);
  doc.text(safeText(`Facility: ${facilityLabel}   |   Timeline: ${horizonLabel}`), MARGIN, y);
  y += 3;

  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.4);
  doc.line(MARGIN, y, PAGE_WIDTH - MARGIN, y);
  y += 4.5;

  // 2. KPI Summary Cards
  const kpiGap = 3;
  const kpiWidth = (CONTENT_WIDTH - kpiGap * 3) / 4;
  const kpiHeight = 19;
  const kpis = [
    {
      label: "EXPECTED NEED",
      value: `~${formatNumber(nextMonthTotalDemand)} units`,
      sub: `Next mo | ${monthHorizon === 12 ? "1-yr" : `${monthHorizon}-mo`}: ~${formatNumber(totalProjectedDemand)}`,
      color: COLORS.teal,
    },
    {
      label: "LOW STOCK",
      value: `${stockoutRiskCount || 0} items`,
      sub: `${stockoutRiskPercent || 0}% need restock`,
      color: COLORS.coral,
    },
    {
      label: "GOOD STOCK",
      value: `${healthyStockCount || 0} items`,
      sub: ">= 1 mo stock left",
      color: COLORS.mint,
    },
    {
      label: "RISING DEMAND",
      value: `${increasingCount || 0} items`,
      sub: avgForecastAccuracy != null ? `~${avgForecastAccuracy}% past match` : "Upward monthly trend",
      color: COLORS.text,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = MARGIN + idx * (kpiWidth + kpiGap);
    doc.setFillColor(...COLORS.surface);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(x, y, kpiWidth, kpiHeight, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(safeText(kpi.label), x + 2.5, y + 4.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...kpi.color);
    doc.text(safeText(kpi.value), x + 2.5, y + 11.2);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...COLORS.muted);
    doc.text(safeText(kpi.sub), x + 2.5, y + 16);
  });
  y += kpiHeight + 5;

  // 3. Selected Graph + Action Findings Card
  if (selectedRow) {
    const innerWidth = CONTENT_WIDTH - 8;
    const chartAspect =
      chartPng?.width > 0 && chartPng?.height > 0 ? chartPng.height / chartPng.width : 0.4;
    const chartHeightMm = chartPng?.dataUrl ? Math.min(76, Math.max(46, innerWidth * chartAspect)) : 0;
    const findingsHeight = actionFindings ? 22 : 0;
    const cardHeight = 19 + (chartPng?.dataUrl ? chartHeightMm + 11 : 8) + findingsHeight + 4;

    ensureSpace(cardHeight);

    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN, y, CONTENT_WIDTH, cardHeight, 2.5, 2.5, "FD");

    let cardY = y + 5.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...COLORS.text);
    const titleStr = safeText(
      selectedCategory ? `${selectedTitle} (${selectedCategory})` : selectedTitle
    );
    doc.text(titleStr, MARGIN + 4, cardY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.teal);
    doc.text(
      safeText(`Stock: ${formatNumber(selectedRow.stockQuantity || 0)} units`),
      PAGE_WIDTH - MARGIN - 4,
      cardY,
      { align: "right" }
    );
    cardY += 4.8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.muted);
    const metaLine = safeText(
      `${selectedFacilityName}  |  Expected Need: ~${formatNumber(selectedRow.nextMonthDemand || 0)} units/mo  |  Reliability: ${selectedRow.reliabilityMeta?.label || "Needs Data"}`
    );
    doc.text(metaLine, MARGIN + 4, cardY);
    cardY += 3;

    doc.setDrawColor(...COLORS.border);
    doc.line(MARGIN + 4, cardY, PAGE_WIDTH - MARGIN - 4, cardY);
    cardY += 3;

    if (chartPng?.dataUrl) {
      doc.addImage(chartPng.dataUrl, "PNG", MARGIN + 4, cardY, innerWidth, chartHeightMm, undefined, "FAST");
      cardY += chartHeightMm + 3;

      // Compact vector legend
      const legendItems = [
        { label: "Actual Used", color: COLORS.teal },
        { label: "Expected Need", color: COLORS.amber },
        ...(showStockLine
          ? [{ label: `Current Stock (${formatNumber(selectedRow.stockQuantity)})`, color: COLORS.muted }]
          : []),
        ...(showThresholdLine
          ? [{ label: `Min. Stock (${formatNumber(selectedRow.threshold)})`, color: COLORS.coral }]
          : []),
      ];
      let lx = MARGIN + 6;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.2);
      legendItems.forEach((item) => {
        doc.setFillColor(...item.color);
        doc.circle(lx, cardY - 0.8, 1.1, "F");
        doc.setTextColor(...COLORS.text);
        const textVal = safeText(item.label);
        doc.text(textVal, lx + 2.5, cardY);
        lx += doc.getTextWidth(textVal) + 8;
      });
      cardY += 4.5;
    } else {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.muted);
      doc.text("No historical chart series available for this selection.", MARGIN + 4, cardY + 3);
      cardY += 7;
    }

    if (actionFindings) {
      const simpleAction = actionFindings.action?.type
        ? formatSimpleForecastAction(actionFindings)
        : { label: actionFindings.action?.label || "-", subtext: actionFindings.action?.subtext || "" };
      const simpleTrend = formatSimpleUsageTrend(actionFindings.pace);
      const boxGap = 3;
      const boxWidth = (innerWidth - boxGap * 2) / 3;
      const boxHeight = 19.5;
      const boxes = [
        {
          title: "STOCK LEFT",
          headline: actionFindings.runout?.label || "-",
          subtext: actionFindings.runout?.subtext || "",
        },
        {
          title: "SUGGESTED ACTION",
          headline: simpleAction.label || "-",
          subtext: simpleAction.subtext || "",
        },
        {
          title: "USAGE TREND",
          headline: simpleTrend.label || "-",
          subtext: simpleTrend.subtext || "",
        },
      ];

      boxes.forEach((box, idx) => {
        const bx = MARGIN + 4 + idx * (boxWidth + boxGap);
        doc.setFillColor(...COLORS.stripe);
        doc.setDrawColor(...COLORS.border);
        doc.roundedRect(bx, cardY, boxWidth, boxHeight, 1.5, 1.5, "FD");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.5);
        doc.setTextColor(...COLORS.muted);
        doc.text(box.title, bx + 2.5, cardY + 4);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(...COLORS.text);
        const headlineLines = doc.splitTextToSize(safeText(box.headline), boxWidth - 5);
        doc.text(headlineLines.slice(0, 1), bx + 2.5, cardY + 8.5);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.8);
        doc.setTextColor(...COLORS.muted);
        const subLines = doc.splitTextToSize(safeText(box.subtext), boxWidth - 5);
        doc.text(subLines.slice(0, 2), bx + 2.5, cardY + 12.5);
      });
    }

    y += cardHeight + 5;
  }

  // Helper to draw a table section cleanly with auto page breaks
  const drawTableSection = ({ title, columns, rows }) => {
    if (!rows || rows.length === 0) return;

    ensureSpace(20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.teal);
    doc.text(safeText(title), MARGIN, y);
    y += 3;

    const drawHeader = () => {
      doc.setFillColor(...COLORS.tealTint);
      doc.setDrawColor(...COLORS.border);
      doc.rect(MARGIN, y, CONTENT_WIDTH, 7, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.text);
      let cx = MARGIN;
      columns.forEach((col) => {
        const align = col.align || "left";
        const tx = align === "right" ? cx + col.width - 2 : cx + 2;
        doc.text(safeText(col.label), tx, y + 4.7, { align });
        cx += col.width;
      });
      y += 7;
    };

    drawHeader();

    rows.forEach((rowCells, rowIdx) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.4);

      const cellLineArrays = columns.map((col, idx) =>
        doc.splitTextToSize(safeText(rowCells[idx]), Math.max(10, col.width - 4))
      );
      const maxLines = Math.max(1, ...cellLineArrays.map((lines) => Math.min(2, lines.length)));
      const rowHeight = maxLines * 3.8 + 3;

      if (ensureSpace(rowHeight + 1)) {
        drawHeader();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(...COLORS.stripe);
        doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight, "F");
      }
      doc.setDrawColor(...COLORS.border);
      doc.line(MARGIN, y + rowHeight, PAGE_WIDTH - MARGIN, y + rowHeight);

      doc.setTextColor(...COLORS.text);
      let cx = MARGIN;
      columns.forEach((col, idx) => {
        const align = col.align || "left";
        const tx = align === "right" ? cx + col.width - 2 : cx + 2;
        doc.setFont("helvetica", col.bold ? "bold" : "normal");
        doc.text(cellLineArrays[idx].slice(0, 2), tx, y + 4.2, { align });
        cx += col.width;
      });

      y += rowHeight;
    });

    y += 5;
  };

  // 4. BHS Stock Balance (for CHO individual medicine view)
  if (isCho && facilityStockBalance.length > 0) {
    drawTableSection({
      title: `Health Center Stock - ${selectedTitle}`,
      columns: [
        { label: "Health Center", width: 78, bold: true },
        { label: "Stock", width: 24, align: "right" },
        { label: "Expected Need", width: 28, align: "right" },
        { label: "Stock Left", width: 22, align: "right" },
        { label: "Status", width: 34, align: "right", bold: true },
      ],
      rows: facilityStockBalance.map((fac) => [
        fac.facilityName || "-",
        formatNumber(fac.currentStock || 0),
        `~${formatNumber(fac.monthlyDemand || 0)}/mo`,
        `${fac.coverageMonths ?? "-"} mo`,
        fac.status === "deficit"
          ? `-${formatNumber(fac.deficitUnits || 0)} needed`
          : fac.status === "surplus"
          ? `+${formatNumber(fac.surplusUnits || 0)} extra`
          : "Good Stock",
      ]),
    });
  }

  // 5. Full Medicine Forecast Schedule
  drawTableSection({
    title: `Medicine Forecast Summary (${allTrendingMedicines.length} items)`,
    columns: [
      { label: "Medicine", width: 54, bold: true },
      { label: "Stock", width: 18, align: "right" },
      { label: "Need/Mo", width: 20, align: "right" },
      { label: `${monthHorizon}m Total`, width: 20, align: "right" },
      { label: "Stock Left", width: 28 },
      { label: "Trend", width: 16 },
      { label: "Suggested Action", width: 30, bold: true },
    ],
    rows: allTrendingMedicines.map((row) => {
      const rowFindings =
        row.actionFindings &&
        row.actionFindings.action?.isCho === isCho &&
        (row.actionFindings.action?.targetIsChoFacility ?? true) === targetIsChoFacility
          ? row.actionFindings
          : buildMedicineActionFindings(row, { isCho, targetIsChoFacility });
      const simpleAction = formatSimpleForecastAction(rowFindings);
      return [
        `${row.genericName || ""} ${row.dosage || ""}`.trim(),
        formatNumber(row.stockQuantity || 0),
        `~${formatNumber(row.nextMonthDemand || 0)}`,
        `~${formatNumber(row.horizonProjectedDemand || 0)}`,
        getCoverageLabel(row),
        getTrendLabel(row.slope),
        simpleAction?.label || "Sufficient",
      ];
    }),
  });

  // 6. Clean PDF Footer (Page X of Y, zero localhost URLs)
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, FOOTER_Y - 3, PAGE_WIDTH - MARGIN, FOOTER_Y - 3);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.muted);
    doc.text("PRDS Naga City | Medicine Supply & Demand Forecast", MARGIN, FOOTER_Y);
    doc.text(`Page ${p} of ${totalPages}`, PAGE_WIDTH - MARGIN, FOOTER_Y, { align: "right" });
  }

  return doc;
}

export function generateForecastPdfBlob(reportData = {}) {
  const doc = buildForecastPdfDocument(reportData);
  return doc.output("blob");
}

