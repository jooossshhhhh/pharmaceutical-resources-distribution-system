import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFacilityRedistributionComparison,
  buildForecastAnalytics,
  buildCategoryForecastRows,
  buildForecastInterpretation,
  buildInventoryCoverageRows,
  buildMedicineActionFindings,
  buildMedicineChartSeries,
  buildMedicineTrendRows,
  buildMonthlyConsumptionRows,
  calculateLinearRegression,
  formatSimpleForecastAction,
  formatSimpleUsageTrend,
  getInventoryRisk,
  getMedicineForId,
  getReliabilityMeta,
  getSimpleStockStatus,
} from "./forecastingUtils.js";

const medicineA = {
  id: "med-a",
  brand_name: "ReliefCare",
  dosage: "500mg",
  generic_name: "Paracetamol",
  unit_of_measure: "tablet",
};

const medicineB = {
  id: "med-b",
  brand_name: "PressureGuard",
  dosage: "50mg",
  generic_name: "Losartan",
  unit_of_measure: "tablet",
};

test("aggregates category history, forecasts, and stock", () => {
  const categoryRows = buildCategoryForecastRows({
    category: "Antibiotic",
    dispensingRows: [
      { facility_id: "cho", medicine_id: "med-a", month: "2026-01-01", total_dispensed: 10, medicine: { categories: ["Antibiotic"] } },
      { facility_id: "cho", medicine_id: "med-b", month: "2026-01-01", total_dispensed: 15, medicine: { categories: ["Antibiotic"] } },
      { facility_id: "cho", medicine_id: "med-c", month: "2026-01-01", total_dispensed: 99, medicine: { categories: ["Analgesic"] } },
    ],
    forecastRows: [
      { facility_id: "cho", medicine_id: "med-a", forecast_month: "2026-02-01", predicted_quantity: 20, medicine: { categories: ["Antibiotic"] } },
      { facility_id: "cho", medicine_id: "med-b", forecast_month: "2026-02-01", predicted_quantity: 30, medicine: { categories: ["Antibiotic"] } },
    ],
    inventoryRows: [
      { facility_id: "cho", medicine_id: "med-a", quantity: 40, threshold: 10, medicine: { categories: ["Antibiotic"] } },
      { facility_id: "cho", medicine_id: "med-b", quantity: 60, threshold: 20, medicine: { categories: ["Antibiotic"] } },
    ],
  });

  assert.equal(categoryRows.dispensingRows[0].total_dispensed, 25);
  assert.equal(categoryRows.forecastRows[0].predicted_quantity, 50);
  assert.equal(categoryRows.inventoryRows[0].quantity, 100);
  assert.equal(categoryRows.inventoryRows[0].threshold, 30);
  assert.equal(categoryRows.inventoryRows[0].medicine.generic_name, "Antibiotic");
});

test("calculates simple linear regression slope and fit", () => {
  const result = calculateLinearRegression([10, 20, 30, 40]);

  assert.equal(result.slope, 10);
  assert.equal(result.intercept, 10);
  assert.equal(result.rSquared, 1);
});

test("groups historical dispensing and forecasted quantities by month", () => {
  const rows = buildMonthlyConsumptionRows({
    dispensingRows: [
      { month: "2026-01-01", total_dispensed: 12 },
      { month: "2026-01-01", total_dispensed: 8 },
      { month: "2026-02-01", total_dispensed: 18 },
    ],
    forecastRows: [
      { forecast_month: "2026-02-01", predicted_quantity: 24 },
      { forecast_month: "2026-03-01", predicted_quantity: 30 },
    ],
  });

  assert.deepEqual(rows, [
    { key: "2026-01", label: "Jan", historical: 20, forecasted: 0 },
    { key: "2026-02", label: "Feb", historical: 18, forecasted: 24 },
    { key: "2026-03", label: "Mar", historical: 0, forecasted: 30 },
  ]);
});

test("ranks medicine trends by positive monthly forecast slope", () => {
  const analytics = buildForecastAnalytics({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 30 },
      { medicine_id: "med-a", month: "2026-02-01", total_dispensed: 35 },
      { medicine_id: "med-b", month: "2026-01-01", total_dispensed: 50 },
      { medicine_id: "med-b", month: "2026-02-01", total_dispensed: 45 },
    ],
    forecastRows: [
      { medicine_id: "med-a", forecast_month: "2026-03-01", predicted_quantity: 42, medicine: medicineA },
      { medicine_id: "med-a", forecast_month: "2026-04-01", predicted_quantity: 54, medicine: medicineA },
      { medicine_id: "med-b", forecast_month: "2026-03-01", predicted_quantity: 40, medicine: medicineB },
      { medicine_id: "med-b", forecast_month: "2026-04-01", predicted_quantity: 38, medicine: medicineB },
    ],
    inventoryRows: [
      { medicine_id: "med-a", quantity: 70, threshold: 20, medicine: medicineA },
      { medicine_id: "med-b", quantity: 200, threshold: 50, medicine: medicineB },
    ],
  });

  assert.equal(analytics.trendingMedicines[0].medicineId, "med-a");
  assert.equal(analytics.trendingMedicines[0].direction, "Increasing");
  assert.equal(analytics.trendingMedicines[0].forecastSlope, 12);
  assert.equal(analytics.trendingMedicines[1].direction, "Declining");
});

test("builds inventory coverage from current stock and latest forecast demand", () => {
  const coverageRows = buildInventoryCoverageRows({
    forecastRows: [
      { medicine_id: "med-a", forecast_month: "2026-03-01", predicted_quantity: 60, medicine: medicineA },
      { medicine_id: "med-a", forecast_month: "2026-04-01", predicted_quantity: 120, medicine: medicineA },
    ],
    inventoryRows: [
      { facility_id: "cho", medicine_id: "med-a", quantity: 90, threshold: 30, medicine: medicineA },
    ],
  });

  assert.equal(coverageRows[0].currentStock, 90);
  assert.equal(coverageRows[0].projectedDemand, 120);
  assert.equal(coverageRows[0].coverageMonths, 0.75);
  assert.equal(coverageRows[0].risk.label, "Low Stock");
});

test("labels inventory risk using stock coverage and threshold", () => {
  assert.equal(getInventoryRisk({ coverageMonths: 0, quantity: 0, threshold: 20 }).label, "Critical");
  assert.equal(getInventoryRisk({ coverageMonths: 0.5, quantity: 30, threshold: 20 }).label, "Low Stock");
  assert.equal(getInventoryRisk({ coverageMonths: 1.25, quantity: 40, threshold: 20 }).label, "Monitor Stock");
  assert.equal(getInventoryRisk({ coverageMonths: 2.5, quantity: 80, threshold: 20 }).label, "Enough Stock");
});

test("builds plain-language forecast interpretation", () => {
  assert.equal(
    buildForecastInterpretation({
      increasingCount: 1,
      monthlyRows: [
        { historical: 10, forecasted: 0 },
        { historical: 0, forecasted: 20 },
      ],
      riskRows: [],
    }).sentence,
    "Medicine use is increasing. Review if current stock is enough for next month."
  );

  assert.equal(
    buildForecastInterpretation({
      monthlyRows: [{ historical: 10, forecasted: 0 }],
    }).sentence,
    "There are not enough records yet to estimate next month clearly."
  );
});

test("buildMedicineChartSeries returns empty array when there is no historical or forecast series", () => {
  const result = buildMedicineChartSeries({
    historicalSeries: [],
    forecastSeries: [],
    slope: 0,
    intercept: 0,
    horizon: 6,
  });

  assert.deepEqual(result, []);
});

test("buildMedicineChartSeries plots real historical series and projects forward", () => {
  const result = buildMedicineChartSeries({
    historicalSeries: [
      { key: "2026-01", value: 100 },
      { key: "2026-02", value: 120 },
    ],
    forecastSeries: [],
    slope: 20,
    intercept: 100,
    horizon: 3,
  });

  assert.equal(result.length, 5); // 2 historical + 3 projected
  assert.equal(result[0].historical, 100);
  assert.equal(result[1].historical, 120);
  assert.equal(result[1].projected, 120); // Bridge point
  assert.equal(result[2].month, "+1mo");
  assert.equal(result[2].projected, 140);
  assert.equal(result[3].month, "+2mo");
  assert.equal(result[3].projected, 160);
  assert.equal(result[4].month, "+3mo");
  assert.equal(result[4].projected, 180);
});

test("buildForecastAnalytics returns 0 avgRSquared when there are no valid regression fits", () => {
  const analytics = buildForecastAnalytics({
    dispensingRows: [],
    forecastRows: [],
    inventoryRows: [
      { medicine_id: "med-a", quantity: 60, threshold: 10, medicine: medicineA },
    ],
  });

  assert.equal(analytics.avgRSquared, 0);
  assert.equal(analytics.totalProjectedDemand, 0);
  assert.equal(analytics.increasingCount, 0);
});

test("getReliabilityMeta returns plain-language confidence labels", () => {
  assert.equal(getReliabilityMeta(0.85, 4).label, "High");
  assert.equal(getReliabilityMeta(0.5, 4).label, "Moderate");
  assert.equal(getReliabilityMeta(0.9, 3).label, "Limited");
  assert.equal(getReliabilityMeta(0.5, 3).label, "Limited");
  assert.equal(getReliabilityMeta(0.2, 4).label, "Limited");
  assert.equal(getReliabilityMeta(0.9, 1).label, "Needs Data");
  assert.equal(getReliabilityMeta(null, 4).label, "Needs Data");
});

test("buildMedicineActionFindings calculates plain runout, role-specific restock/request recommendation, and pace", () => {
  const bhwCriticalFindings = buildMedicineActionFindings(
    {
      stockQuantity: 10,
      threshold: 50,
      nextMonthDemand: 60,
      slope: 15,
      historicalSeries: [{ key: "2026-01", value: 45 }, { key: "2026-02", value: 60 }],
    },
    { isCho: false }
  );

  assert.equal(bhwCriticalFindings.runout.severity, "critical");
  assert.match(bhwCriticalFindings.runout.label, /Days Left/);
  assert.equal(bhwCriticalFindings.action.type, "reorder");
  assert.match(bhwCriticalFindings.action.label, /Request \+/);
  assert.match(bhwCriticalFindings.pace.label, /Rising/);

  const choZeroFindings = buildMedicineActionFindings(
    {
      stockQuantity: 0,
      threshold: 50,
      nextMonthDemand: 60,
      slope: 15,
      historicalSeries: [{ key: "2026-01", value: 45 }, { key: "2026-02", value: 60 }],
    },
    { isCho: true, targetIsChoFacility: true }
  );

  assert.equal(choZeroFindings.action.type, "restock_urgent");
  assert.match(choZeroFindings.action.label, /Urgent Restock: \+170 units/);
  assert.match(choZeroFindings.action.subtext, /Add Stock once supplier delivers/);

  const choViewingStationFindings = buildMedicineActionFindings(
    {
      stockQuantity: 0,
      threshold: 10,
      nextMonthDemand: 20,
      slope: 0,
      historicalSeries: [{ key: "2026-01", value: 20 }],
    },
    { isCho: true, targetIsChoFacility: false }
  );

  assert.equal(choViewingStationFindings.action.type, "station_urgent");
  assert.match(choViewingStationFindings.action.label, /Center Out of Stock/);
  assert.match(choViewingStationFindings.action.subtext, /Awaiting BHW medicine request/);

  const ampleFindings = buildMedicineActionFindings({
    stockQuantity: 500,
    threshold: 50,
    nextMonthDemand: 0,
    slope: 0,
    historicalSeries: [{ key: "2026-01", value: 0 }],
  });

  assert.equal(ampleFindings.runout.severity, "normal");
  assert.match(ampleFindings.runout.label, /Sufficient Stock/);
  assert.equal(ampleFindings.action.type, "neutral");
  assert.equal(ampleFindings.action.label, "No Restock Needed");

  // CHO Near-Expiry: Dispense First (FEFO) (central stock does not return to CHO)
  const choExpiryFindings = buildMedicineActionFindings(
    {
      stockQuantity: 200,
      threshold: 10,
      nextMonthDemand: 10,
      slope: 0,
      atRiskExpiryUnits: 150,
      daysToNearestExpiry: 30,
      circularRisk: { type: "expiry_risk" },
      historicalSeries: [{ key: "2026-01", value: 10 }],
    },
    { isCho: true }
  );

  assert.equal(choExpiryFindings.action.type, "dispense_fefo");
  assert.equal(choExpiryFindings.actionQuantity, 150);
  assert.match(choExpiryFindings.action.label, /Dispense First \(FEFO\)/);
  assert.match(choExpiryFindings.action.subtext, /release oldest batches/);

  // BHW Near-Expiry: Dual Action (Dispense Locally or Return to CHO)
  const bhwExpiryFindings = buildMedicineActionFindings(
    {
      stockQuantity: 200,
      threshold: 10,
      nextMonthDemand: 10,
      slope: 0,
      atRiskExpiryUnits: 150,
      daysToNearestExpiry: 30,
      circularRisk: { type: "expiry_risk" },
      historicalSeries: [{ key: "2026-01", value: 10 }],
    },
    { isCho: false }
  );

  assert.equal(bhwExpiryFindings.action.type, "near_expiry_bhw");
  assert.equal(bhwExpiryFindings.actionQuantity, 150);
  assert.match(bhwExpiryFindings.action.label, /Expiring Soon/);
  assert.match(bhwExpiryFindings.action.subtext, /dispense or return to CHO/);
});

test("getReliabilityMeta protects against n=2 false certainty", () => {
  // With n=2, R² is mathematically 1.0, but sample size is too small for statistical certainty
  assert.equal(getReliabilityMeta(1.0, 2).label, "Needs Data");
  assert.match(getReliabilityMeta(1.0, 2).desc, /Less than 3 months/);
});

test("buildMedicineChartSeries includes continuous olsFit and prediction bounds", () => {
  const result = buildMedicineChartSeries({
    historicalSeries: [
      { key: "2026-01", value: 100 },
      { key: "2026-02", value: 120 },
      { key: "2026-03", value: 140 },
    ],
    forecastSeries: [],
    slope: 20,
    intercept: 100,
    horizon: 3,
  });

  assert.equal(result.length, 6);
  // Future months have olsFit populated
  assert.equal(result[3].month, "+1mo");
  assert.equal(result[3].olsFit, 160);
  assert.equal(result[3].projected, 160);
  assert.equal(result[4].olsFit, 180);
});

test("buildMedicineTrendRows correctly identifies threshold breaches and FEFO expiry risk", () => {
  const rows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 50 },
    ],
    forecastRows: [
      { medicine_id: "med-a", forecast_month: "2026-02-01", predicted_quantity: 50, medicine: medicineA },
      { medicine_id: "med-b", forecast_month: "2026-02-01", predicted_quantity: 10, medicine: medicineB },
    ],
    inventoryRows: [
      // Med A: threshold breach (stock <= threshold)
      { medicine_id: "med-a", quantity: 15, threshold: 30, medicine: medicineA },
      // Med B: Overstock with near expiration (expiry in 30 days, 200 units on shelf but only 10 needed/mo)
      {
        medicine_id: "med-b",
        quantity: 200,
        threshold: 10,
        medicine: medicineB,
        expiration_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      },
    ],
  });

  const medARow = rows.find((r) => r.medicineId === "med-a");
  const medBRow = rows.find((r) => r.medicineId === "med-b");

  assert.equal(medARow.circularRisk.type, "stockout");
  assert.equal(medBRow.circularRisk.type, "expiry_risk");
  assert.equal(medBRow.circularRisk.label, "Expiry Risk (FEFO)");
});

test("buildFacilityRedistributionComparison identifies deficit vs surplus facilities", () => {
  const comparison = buildFacilityRedistributionComparison({
    medicineId: "med-a",
    dispensingRows: [
      { facility_id: "fac-1", medicine_id: "med-a", month: "2026-01-01", total_dispensed: 100 },
      { facility_id: "fac-2", medicine_id: "med-a", month: "2026-01-01", total_dispensed: 20 },
    ],
    inventoryRows: [
      { facility_id: "fac-1", medicine_id: "med-a", quantity: 50, threshold: 20 }, // Deficit (has 50, needs 220 target)
      { facility_id: "fac-2", medicine_id: "med-a", quantity: 300, threshold: 10 }, // Surplus (has 300, needs 50 target)
    ],
    facilities: [
      { id: "fac-1", facility_name: "Tinaan Health Station" },
      { id: "fac-2", facility_name: "CHO Central Warehouse" },
    ],
  });

  assert.equal(comparison.length, 2);
  assert.equal(comparison[0].facilityId, "fac-1");
  assert.equal(comparison[0].status, "deficit");
  assert.equal(comparison[1].facilityId, "fac-2");
  assert.equal(comparison[1].status, "surplus");

  const stationsOnly = buildFacilityRedistributionComparison({
    medicineId: "med-a",
    dispensingRows: [
      { facility_id: "fac-1", medicine_id: "med-a", month: "2026-01-01", total_dispensed: 100 },
      { facility_id: "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad", medicine_id: "med-a", month: "2026-01-01", total_dispensed: 500 },
    ],
    inventoryRows: [
      { facility_id: "fac-1", medicine_id: "med-a", quantity: 50, threshold: 20 },
      { facility_id: "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad", medicine_id: "med-a", quantity: 0, threshold: 20 },
    ],
    facilities: [
      { id: "fac-1", facility_name: "Tinaan Health Station", facility_type: "HEALTH_CENTER" },
      { id: "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad", facility_name: "City Health Office - City of Naga", facility_type: "CHO" },
    ],
    excludeCho: true,
  });

  assert.equal(stationsOnly.length, 1);
  assert.equal(stationsOnly[0].facilityId, "fac-1");
});

test("resolves medicine names from catalog and dispensing when out of physical stock", () => {
  const medicineId = "53b236d3-9fac-45ec-9924-5b67bdd50fd9";
  const catalogMedicines = [
    {
      id: medicineId,
      generic_name: "Acetylcysteine",
      dosage: "200 mg",
      unit_of_measure: "sachet",
      categories: ["Respiratory"],
    },
  ];

  // getMedicineForId resolves from catalog even with empty forecast and inventory
  const resolved = getMedicineForId(medicineId, [], [], [], catalogMedicines);
  assert.equal(resolved?.generic_name, "Acetylcysteine");
  assert.equal(resolved?.dosage, "200 mg");

  // buildMedicineTrendRows resolves name and category properly when stock is 0
  const rows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: medicineId, month: "2026-11-01", total_dispensed: 40 },
    ],
    forecastRows: [],
    inventoryRows: [],
    medicines: catalogMedicines,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].genericName, "Acetylcysteine");
  assert.equal(rows[0].dosage, "200 mg");
  assert.equal(rows[0].category, "Respiratory");
  assert.equal(rows[0].stockQuantity, 0);
  assert.equal(rows[0].circularRisk.type, "stockout");

  // buildForecastAnalytics propagates the resolved medicine
  const analytics = buildForecastAnalytics({
    dispensingRows: [
      { medicine_id: medicineId, month: "2026-11-01", total_dispensed: 40 },
    ],
    forecastRows: [],
    inventoryRows: [],
    medicines: catalogMedicines,
  });

  assert.equal(analytics.trendingMedicines.length, 1);
  assert.equal(analytics.trendingMedicines[0].genericName, "Acetylcysteine");
});

test("zero-fills missing calendar months and pro-rates partial current month when referenceDate is provided", () => {
  const rows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 100 },
      // 2026-02 and 2026-03 missing (0 dispensed)
      { medicine_id: "med-a", month: "2026-04-01", total_dispensed: 120 },
    ],
    medicines: [medicineA],
    referenceDate: new Date("2026-05-15T10:00:00"),
  });

  assert.equal(rows[0].historicalSeries.length, 4);
  assert.deepEqual(
    rows[0].historicalSeries.map((pt) => ({ key: pt.key, value: pt.value })),
    [
      { key: "2026-01", value: 100 },
      { key: "2026-02", value: 0 },
      { key: "2026-03", value: 0 },
      { key: "2026-04", value: 120 },
    ]
  );

  // Mid-month partial dispensing is pro-rated upward (capped at 1.5x prior average)
  const partialRows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-10-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-11-01", total_dispensed: 40 },
    ],
    medicines: [medicineA],
    referenceDate: new Date("2026-11-15T10:00:00"), // Day 15 of 30 -> 40 * 2 = 80 (<= 1.5 * 100 = 150)
  });

  const novPoint = partialRows[0].historicalSeries.at(-1);
  assert.equal(novPoint.isPartialMonth, true);
  assert.equal(novPoint.rawValue, 40);
  assert.equal(novPoint.value, 80);
});

test("excludes expired batches from usable stock and resolves custom thresholds when inventory is empty", () => {
  const pastDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
  const futureDate = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);

  const rows = buildMedicineTrendRows({
    dispensingRows: [
      { facility_id: "fac-1", medicine_id: "med-a", month: "2026-09-01", total_dispensed: 30 },
      { facility_id: "fac-1", medicine_id: "med-b", month: "2026-09-01", total_dispensed: 20 },
    ],
    inventoryRows: [
      { facility_id: "fac-1", medicine_id: "med-a", quantity: 50, expiration_date: pastDate, status: "ACTIVE" },
      { facility_id: "fac-1", medicine_id: "med-a", quantity: 25, expiration_date: futureDate, status: "EXPIRED" },
      { facility_id: "fac-1", medicine_id: "med-a", quantity: 40, expiration_date: futureDate, status: "ACTIVE" },
    ],
    thresholdRows: [
      { facility_id: "fac-1", medicine_id: "med-a", threshold: 60 },
      { facility_id: "fac-1", medicine_id: "med-b", threshold: 45 },
    ],
    medicines: [medicineA, medicineB],
  });

  const medA = rows.find((r) => r.medicineId === "med-a");
  const medB = rows.find((r) => r.medicineId === "med-b");

  assert.equal(medA.stockQuantity, 40);
  assert.equal(medA.expiredStockQuantity, 75);
  assert.equal(medA.threshold, 60);
  assert.equal(medB.stockQuantity, 0);
  assert.equal(medB.threshold, 45);
});

test("deducts onOrderQuantity from recommended BHW request quantities and ignores incoming BHW requests for CHO warehouse", () => {
  const fullyCovered = buildMedicineActionFindings(
    {
      stockQuantity: 10,
      threshold: 20,
      nextMonthDemand: 50, // targetBuffer = 100 + 20 = 120 -> shortage 110
      onOrderQuantity: 120,
      historicalSeries: [{ key: "2026-01", value: 50 }],
    },
    { isCho: false }
  );

  assert.equal(fullyCovered.action.type, "on_order");
  assert.equal(fullyCovered.actionQuantity, 0);
  assert.match(fullyCovered.action.label, /On Order \(\+120 units\)/);

  const partiallyCovered = buildMedicineActionFindings(
    {
      stockQuantity: 10,
      threshold: 20,
      nextMonthDemand: 50, // targetBuffer = 120 -> shortage 110
      onOrderQuantity: 60, // net = 50
      historicalSeries: [{ key: "2026-01", value: 50 }],
    },
    { isCho: false }
  );

  assert.equal(partiallyCovered.action.type, "reorder");
  assert.equal(partiallyCovered.actionQuantity, 50);
  assert.match(partiallyCovered.action.label, /Request \+50 units/);
  assert.match(partiallyCovered.action.subtext, /60 already on order/);

  const choOwnRestock = buildMedicineActionFindings(
    {
      stockQuantity: 10,
      threshold: 20,
      nextMonthDemand: 50, // targetBuffer = 120 -> shortage 110
      onOrderQuantity: 60, // BHW requests are outbound, NOT incoming CHO stock
      historicalSeries: [{ key: "2026-01", value: 50 }],
    },
    { isCho: true, targetIsChoFacility: true }
  );

  assert.equal(choOwnRestock.action.type, "restock");
  assert.equal(choOwnRestock.actionQuantity, 110);
  assert.match(choOwnRestock.action.label, /Restock \+110 units/);
});

test("computes forecastAccuracy, ignores stale past forecasts, and builds confidenceBand range + horizonProjectedDemand", () => {
  const analytics = buildForecastAnalytics({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-02-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-03-01", total_dispensed: 100 },
    ],
    forecastRows: [
      // Past forecast for Feb (90 predicted vs 100 actual => 90% accuracy), no future forecast
      { medicine_id: "med-a", forecast_month: "2026-02-01", predicted_quantity: 90, medicine: medicineA },
    ],
    inventoryRows: [{ medicine_id: "med-a", quantity: 100, medicine: medicineA }],
    medicines: [medicineA],
    monthWindow: 6,
  });

  const medA = analytics.trendingMedicines[0];
  assert.equal(medA.forecastAccuracy, 90);
  assert.equal(analytics.avgForecastAccuracy, 90);
  // Stale Feb forecast (90) must NOT override live trend (100)
  assert.equal(medA.nextMonthDemand, 100);
  assert.equal(medA.horizonProjectedDemand, 600);
  assert.equal(analytics.totalProjectedDemand, 600);

  // Check confidenceBand [lowerBound, upperBound] shape with non-zero residual variance
  const chart = buildMedicineChartSeries({
    historicalSeries: [
      { key: "2026-01", value: 80 },
      { key: "2026-02", value: 140 },
      { key: "2026-03", value: 120 },
    ],
    slope: 20,
    intercept: 93.33,
    horizon: 6,
  });

  const plus6 = chart.at(-1);
  assert.equal(plus6.month, "+6mo");
  assert.ok(Array.isArray(plus6.confidenceBand));
  assert.equal(plus6.confidenceBand.length, 2);
  assert.equal(plus6.confidenceBand[0], plus6.lowerBound);
  assert.equal(plus6.confidenceBand[1], plus6.upperBound);
  // 6th month should be damped compared to full 120 + 20 * 6 = 240
  assert.ok(plus6.projected < 240);
});

test("pads trailing dormant zero months, fixes 0 fallback, and aligns table with chart trajectory", () => {
  const dormantRows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 120 },
      { medicine_id: "med-a", month: "2026-02-01", total_dispensed: 80 },
      { medicine_id: "med-a", month: "2026-03-01", total_dispensed: 40 },
    ],
    medicines: [medicineA],
    monthWindow: 3,
    referenceDate: new Date("2026-07-15T10:00:00"),
  });

  const dormant = dormantRows[0];
  assert.deepEqual(
    dormant.historicalSeries.map((pt) => `${pt.key}:${pt.value}`),
    ["2026-01:120", "2026-02:80", "2026-03:40", "2026-04:0", "2026-05:0", "2026-06:0"]
  );
  assert.equal(dormant.nextMonthDemand, 0);
  assert.equal(dormant.horizonProjectedDemand, 0);
  assert.equal(dormant.forecastMode, "dormant");

  const alignedChart = buildMedicineChartSeries({
    historicalSeries: dormant.historicalSeries,
    forecastSeries: dormant.modelForecastSeries,
    slope: dormant.slope,
    intercept: dormant.intercept,
    horizon: 3,
  });
  assert.equal(alignedChart.find((pt) => pt.month === "+1mo")?.projected, dormant.nextMonthDemand);
});

test("dampens extreme outreach campaign spikes via MAD winsorization and handles n=1 partial months", () => {
  const spikedRows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 50 },
      { medicine_id: "med-a", month: "2026-02-01", total_dispensed: 50 },
      { medicine_id: "med-a", month: "2026-03-01", total_dispensed: 50 },
      { medicine_id: "med-a", month: "2026-04-01", total_dispensed: 50 },
      { medicine_id: "med-a", month: "2026-05-01", total_dispensed: 500 },
    ],
    medicines: [medicineA],
    referenceDate: new Date("2026-06-05T10:00:00"),
  });

  assert.equal(spikedRows[0].spikeCapped, true);
  assert.ok(spikedRows[0].nextMonthDemand < 120, `Expected spike-filtered baseline < 120, got ${spikedRows[0].nextMonthDemand}`);

  // n=1 partial month pro-rates safely with 3x cap
  const singlePartial = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-b", month: "2026-06-01", total_dispensed: 15 },
    ],
    medicines: [medicineB],
    referenceDate: new Date("2026-06-05T10:00:00"),
  });

  assert.equal(singlePartial[0].historicalSeries[0].isPartialMonth, true);
  assert.equal(singlePartial[0].historicalSeries[0].value, 45);
  assert.equal(singlePartial[0].nextMonthDemand, 45);
});

test("groups month keys safely across local midnight timezones", () => {
  const rows = buildMonthlyConsumptionRows({
    dispensingRows: [
      { month: new Date(2026, 7, 1, 0, 0, 0), total_dispensed: 75 },
      { month: "2026-08-01", total_dispensed: 25 },
    ],
  });

  assert.deepEqual(rows, [
    { key: "2026-08", label: "Aug", historical: 100, forecasted: 0 },
  ]);
});

test("preserves explicit zero forecast projections without falling back to OLS trend and handles UTC month boundaries", () => {
  const zeroRows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-01-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-02-01", total_dispensed: 125 },
      { medicine_id: "med-a", month: "2026-03-01", total_dispensed: 150 },
    ],
    forecastRows: [
      { medicine_id: "med-a", forecast_month: "2026-04-01", predicted_quantity: 0, medicine: medicineA },
    ],
    medicines: [medicineA],
    referenceDate: new Date("2026-04-01T10:00:00"),
  });
  assert.equal(zeroRows[0].nextMonthDemand, 0);

  const zeroSeries = buildMedicineChartSeries({
    historicalSeries: [
      { key: "2026-01", value: 100 },
      { key: "2026-02", value: 125 },
      { key: "2026-03", value: 150 },
    ],
    forecastSeries: [{ key: "2026-04", value: 0 }],
    slope: 25,
    intercept: 100,
    horizon: 1,
  });

  const plusOne = zeroSeries.find((pt) => pt.month === "+1mo");
  assert.equal(plusOne?.projected, 0);

  // Date-only ISO string keeps calendar month literal, while UTC timestamp converts to local timezone
  const localTs = new Date("2026-06-30T16:30:00Z");
  const expectedLocalMonth = `${localTs.getFullYear()}-${String(localTs.getMonth() + 1).padStart(2, "0")}`;
  const grouped = buildMonthlyConsumptionRows({
    dispensingRows: [
      { month: "2026-06-01", total_dispensed: 10 },
      { month: "2026-06-30T16:30:00Z", total_dispensed: 20 },
    ],
  });

  assert.equal(grouped.find((r) => r.key === "2026-06")?.historical >= 10, true);
  assert.equal(grouped.find((r) => r.key === expectedLocalMonth)?.historical >= 20, true);
});

test("merges single-month stored forecast snapshot smoothly across multi-month horizon without step discontinuity", () => {
  const rows = buildMedicineTrendRows({
    dispensingRows: [
      { medicine_id: "med-a", month: "2026-07-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-08-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-09-01", total_dispensed: 100 },
      { medicine_id: "med-a", month: "2026-10-01", total_dispensed: 220 },
    ],
    forecastRows: [
      // Single stored snapshot for next month (Nov), e.g., produced by CHO auto-sync SES baseline
      { medicine_id: "med-a", forecast_month: "2026-11-01", predicted_quantity: 130, medicine: medicineA },
    ],
    inventoryRows: [{ medicine_id: "med-a", quantity: 500, threshold: 20, medicine: medicineA }],
    medicines: [medicineA],
    monthWindow: 6,
    referenceDate: new Date("2026-11-01T10:00:00"),
  });

  const med = rows[0];
  const series = buildMedicineChartSeries({
    historicalSeries: med.historicalSeries,
    forecastSeries: med.chartForecastSeries,
    slope: med.slope,
    intercept: med.intercept,
    horizon: 6,
  });

  const futurePoints = series.filter((pt) => pt.historical == null);
  assert.equal(futurePoints.length, 6);
  assert.equal(futurePoints[0].monthKey, "2026-11");
  assert.equal(futurePoints[1].monthKey, "2026-12");
  // +1mo and +2mo..+6mo should follow the smoothed baseline (130), not jump back to Oct's 220
  assert.equal(futurePoints[0].projected, 130);
  assert.equal(futurePoints[1].projected, 130);
  assert.equal(futurePoints[5].projected, 130);
  assert.equal(med.horizonProjectedDemand, 780);
});

test("anchors buildMedicineChartSeries continuation from explicit forecast points and sets sequential monthKey", () => {
  const series = buildMedicineChartSeries({
    historicalSeries: [
      { key: "2026-09", value: 100 },
      { key: "2026-10", value: 200 },
    ],
    forecastSeries: [{ key: "2026-11", value: 120 }],
    slope: 10,
    intercept: 100,
    horizon: 3,
  });

  const future = series.filter((pt) => pt.historical == null);
  assert.deepEqual(
    future.map((pt) => ({ month: pt.month, monthKey: pt.monthKey, projected: pt.projected })),
    [
      { month: "+1mo", monthKey: "2026-11", projected: 120 },
      { month: "+2mo", monthKey: "2026-12", projected: 130 },
      { month: "+3mo", monthKey: "2027-01", projected: 140 },
    ]
  );
});

test("maps stock status, actions, and usage trends onto unified simplified UI labels", () => {
  assert.equal(getSimpleStockStatus({ stockQuantity: 0 }).label, "Out of Stock");
  assert.equal(getSimpleStockStatus({ stockQuantity: 25, threshold: 30, coverageMonths: 2 }).label, "Low Stock");
  assert.equal(getSimpleStockStatus({ stockQuantity: 50, threshold: 20, coverageMonths: 0.7 }).label, "Low Stock");
  assert.equal(getSimpleStockStatus({ stockQuantity: 100, threshold: 20, coverageMonths: 2.5 }).label, "Good Stock");

  assert.equal(formatSimpleForecastAction({ action: { type: "restock_urgent", quantity: 120 } }).label, "Restock +120");
  assert.equal(formatSimpleForecastAction({ action: { type: "emergency", quantity: 80 } }).label, "Request +80");
  assert.equal(formatSimpleForecastAction({ action: { type: "dispense_fefo", quantity: 40 } }).label, "Use Soon (40)");
  assert.equal(formatSimpleForecastAction({ action: { type: "surplus", quantity: 200 } }).label, "Sufficient");

  assert.equal(formatSimpleUsageTrend({ label: "Inactive (0/mo)" }).label, "No Recent Use");
  assert.equal(formatSimpleUsageTrend({ label: "Sporadic (~12/mo)" }).label, "Steady (~12/mo)");
});
