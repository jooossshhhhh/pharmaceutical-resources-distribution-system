import assert from "node:assert/strict";
import test from "node:test";

import {
  buildForecastPrintTitle,
  preparePrintableChartSvgMarkup,
} from "./forecastingPrintUtils.js";
import { buildForecastPdfDocument } from "./forecastingPdfGenerator.js";

test("buildForecastPrintTitle normalizes facility label and horizon into a clean PDF filename", () => {
  assert.equal(
    buildForecastPrintTitle("City Health Office - City of Naga", 6),
    "medicine-forecast-city-health-office-city-of-naga-6mo"
  );
  assert.equal(
    buildForecastPrintTitle("All Facilities (City-Wide)", 12),
    "medicine-forecast-all-facilities-city-wide-12mo"
  );
});

test("preparePrintableChartSvgMarkup injects viewBox, responsive width, and print-prefixed gradient ids", () => {
  const rawSvg = `<svg class="recharts-surface" width="760" height="290" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="pastDispensedGradient"><stop offset="5%" /></linearGradient><linearGradient id="predictionBandGradient"><stop offset="5%" /></linearGradient></defs><path fill="url(#pastDispensedGradient)" /><path fill="url(#predictionBandGradient)" /></svg>`;

  const prepared = preparePrintableChartSvgMarkup(rawSvg, 700, 290);

  assert.match(prepared, /viewBox="0 0 760 290"/);
  assert.match(prepared, /width="100%"/);
  assert.match(prepared, /id="print-pastDispensedGradient"/);
  assert.match(prepared, /url\(#print-pastDispensedGradient\)/);
  assert.match(prepared, /id="print-predictionBandGradient"/);
  assert.match(prepared, /url\(#print-predictionBandGradient\)/);
});

test("preparePrintableChartSvgMarkup returns empty string for non-svg inputs", () => {
  assert.equal(preparePrintableChartSvgMarkup(""), "");
  assert.equal(preparePrintableChartSvgMarkup("<div>not svg</div>"), "");
});

test("buildForecastPdfDocument generates a valid multi-section PDF with zero localhost text", () => {
  const doc = buildForecastPdfDocument({
    facilityLabel: "City Health Office - City of Naga",
    monthHorizon: 6,
    generatedAtLabel: "Nov 16, 2026, 5:15 PM",
    printedByLabel: "Josh Laroa | PHARMA_II",
    nextMonthTotalDemand: 130,
    totalProjectedDemand: 1045,
    stockoutRiskCount: 3,
    stockoutRiskPercent: 25,
    healthyStockCount: 9,
    increasingCount: 0,
    selectedTitle: "Multivitamins Standard formulation",
    selectedCategory: "Nutritional Supplements",
    selectedFacilityName: "City Health Office - City of Naga",
    selectedRow: {
      medicineId: "m-1",
      genericName: "Multivitamins",
      dosage: "Standard formulation",
      stockQuantity: 18938,
      nextMonthDemand: 50,
      slope: 0,
      threshold: 4000,
      reliabilityMeta: { label: "Needs Data" },
    },
    actionFindings: {
      runout: { label: "> 1 year left", subtext: "Plenty in stock" },
      action: { label: "No Request Needed", subtext: "Stock is healthy" },
      pace: { label: "Steady demand", subtext: "Consistent usage" },
    },
    allTrendingMedicines: [
      {
        medicineId: "m-1",
        genericName: "Multivitamins",
        dosage: "Standard formulation",
        stockQuantity: 18938,
        nextMonthDemand: 50,
        horizonProjectedDemand: 520,
        coverageMonths: 18,
        slope: 0,
      },
      {
        medicineId: "m-2",
        genericName: "Ascorbic",
        dosage: "100 mg/mL, 15 mL drops",
        stockQuantity: 8,
        nextMonthDemand: 25,
        horizonProjectedDemand: 150,
        coverageMonths: 0.3,
        slope: 0.8,
      },
    ],
    isCho: true,
  });

  const pdfText = doc.output();
  assert.equal(pdfText.startsWith("%PDF-"), true);
  assert.doesNotMatch(pdfText, /localhost/i);
  assert.match(pdfText, /Page 1 of /);
});


