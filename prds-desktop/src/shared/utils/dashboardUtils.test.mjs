import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDashboardForecastPreview,
  buildMonthlyDispensingChartRows,
  compileDashboardSnapshot,
  countActivePatients,
  getDashboardInventoryMetrics,
  getDashboardLayoutGroups,
  getDashboardRoleConfig,
  getDashboardStatCards,
  getDashboardStockAlertRows,
  getMonthlyDispensedQuantity,
} from "./dashboardUtils.js";

const stats = {
  activeFacilities: 13,
  activePatients: 4,
  criticalStock: 2,
  dispensedThisMonth: 420,
  lowStock: 3,
  pendingRequests: 5,
  stockedBatches: 12,
};

test("pharmacist ii dashboard includes system administration actions", () => {
  const config = getDashboardRoleConfig({
    role: "PHARMA_II",
    facilityName: "Central Health Office - City of Naga",
  });
  const cards = getDashboardStatCards({
    config,
    inventoryPath: "/inventory",
    stats,
  });

  assert.equal(config.scopeLabel, null);
  assert.equal(config.title, "City Health Office - City of Naga");
  assert.equal(config.canReviewUsers, true);
  assert.deepEqual(
    cards.map((card) => card.key),
    ["stockedBatches", "dispensedThisMonth", "activePatients", "pendingRequests", "criticalStock", "lowStock"]
  );
  assert.equal(cards.some((card) => card.key === "pendingApprovals"), false);
});

test("pharmacist i dashboard excludes user administration but keeps CHO operations", () => {
  const config = getDashboardRoleConfig({ role: "PHARMA_I" });
  const cards = getDashboardStatCards({
    config,
    inventoryPath: "/inventory",
    stats,
  });

  assert.equal(config.scopeLabel, "CHO operations monitoring");
  assert.equal(config.canReviewUsers, false);
  assert.deepEqual(
    cards.map((card) => card.key),
    ["stockedBatches", "dispensedThisMonth", "activePatients", "pendingRequests", "criticalStock", "lowStock"]
  );
  assert.equal(cards.some((card) => ["pendingApprovals", "expiringSoon", "transfersAwaitingAction", "requestFillRate"].includes(card.key)), false);
});

test("bhw dashboard is scoped to the assigned facility and routes to bhw inventory", () => {
  const config = getDashboardRoleConfig({
    role: "BHW",
    facilityName: "Tinaan Health Center",
  });
  const cards = getDashboardStatCards({
    config,
    inventoryPath: "/inventory-bhw",
    stats,
  });

  assert.equal(config.scopeLabel, "Tinaan Health Center facility view");
  assert.equal(config.canReviewUsers, false);
  assert.deepEqual(
    cards.map((card) => card.key),
    ["stockedBatches", "dispensedThisMonth", "activePatients", "pendingRequests", "criticalStock", "lowStock"]
  );
  assert.equal(cards.find((card) => card.key === "lowStock").to, "/inventory-bhw");
});

test("dashboard layout keeps all summary cards in a compact top row", () => {
  const config = getDashboardRoleConfig({ role: "PHARMA_II" });
  const cards = getDashboardStatCards({
    config,
    inventoryPath: "/inventory",
    stats,
  });
  const groups = getDashboardLayoutGroups(cards);

  assert.deepEqual(groups.summaryCards.map((card) => card.key), ["stockedBatches", "dispensedThisMonth", "activePatients", "pendingRequests", "criticalStock", "lowStock"]);
  assert.deepEqual(groups.overflowCards, []);
});

test("inventory metrics count stocked batches and keep critical separate from low stock", () => {
  const metrics = getDashboardInventoryMetrics([
    { quantity: 0, threshold: 10 },
    { quantity: 2, threshold: 10 },
    { quantity: 7, threshold: 10 },
    { quantity: 20, threshold: 10 },
  ]);

  assert.deepEqual(metrics, { stockedBatches: 3, criticalStock: 2, lowStock: 1 });
});

test("inventory metrics aggregate multiple batches of the same medicine to prevent false alarms", () => {
  const metrics = getDashboardInventoryMetrics([
    { facility_id: "fac-1", medicine_id: "med-1", quantity: 2, threshold: 100 },
    { facility_id: "fac-1", medicine_id: "med-1", quantity: 500, threshold: 100 },
    { facility_id: "fac-1", medicine_id: "med-2", quantity: 5, threshold: 50 },
  ]);

  // med-1 has 2 + 500 = 502 (> 100) -> Healthy
  // med-2 has 5 (<= 50 * 0.25 = 12.5) -> Critical
  assert.deepEqual(metrics, { stockedBatches: 3, criticalStock: 1, lowStock: 0 });
});

test("active patient count excludes archived patients", () => {
  assert.equal(countActivePatients([
    { archived_at: null },
    { archived_at: null },
    { archived_at: "2026-09-01T00:00:00Z" },
  ]), 2);
});

test("monthly dispensing excludes voided and history-only rows and other months", () => {
  const now = new Date("2026-09-20T12:00:00Z");
  const quantity = getMonthlyDispensedQuantity([
    { dispense_date: "2026-09-01T10:00:00Z", quantity: 30, record_type: "LIVE_DISPENSING", voided_at: null },
    { dispense_date: "2026-09-10T10:00:00Z", quantity: 50, record_type: "BARANGAY_DISPENSING_LOG", voided_at: null },
    { dispense_date: "2026-09-11T10:00:00Z", quantity: 90, record_type: "LIVE_DISPENSING", voided_at: "2026-09-12T10:00:00Z" },
    { dispense_date: "2026-09-12T10:00:00Z", quantity: 100, record_type: "HISTORY_ONLY", voided_at: null },
    { dispense_date: "2026-08-31T12:00:00Z", quantity: 200, record_type: "LIVE_DISPENSING", voided_at: null },
  ], now);

  assert.equal(quantity, 80);
});

test("monthly dispensing includes completed request item quantities when requestRows are provided", () => {
  const now = new Date("2026-09-20T12:00:00Z");
  const dispensingRows = [
    { dispense_date: "2026-09-01T10:00:00Z", quantity: 50, record_type: "LIVE_DISPENSING", voided_at: null },
  ];
  const requestRows = [
    {
      status: "COMPLETED",
      approved_at: "2026-09-05T10:00:00Z",
      items: [{ quantity: 150 }, { quantity: 50 }],
    },
    {
      status: "PENDING",
      approved_at: "2026-09-05T10:00:00Z",
      items: [{ quantity: 300 }],
    },
    {
      status: "COMPLETED",
      approved_at: "2026-08-25T10:00:00Z",
      items: [{ quantity: 400 }],
    },
  ];

  const total = getMonthlyDispensedQuantity(dispensingRows, requestRows, now);
  // 50 (walk-in) + 200 (completed in Sept) = 250
  assert.equal(total, 250);
});

test("getDashboardStockAlertRows aggregates multiple batches per facility to prevent false low-stock alerts", () => {
  const inventoryRows = [
    // Ascorbic drops: batch 1 (140) + batch 2 (20) = 160 total vs threshold 150 -> Healthy (no alert)
    {
      facility_id: "fac-cho",
      medicine_id: "med-ascorbic",
      batch_number: "0827023",
      quantity: 140,
      threshold: 150,
      medicine: { generic_name: "Ascorbic", dosage: "100 mg/mL, 15 mL" },
    },
    {
      facility_id: "fac-cho",
      medicine_id: "med-ascorbic",
      batch_number: "0827024",
      quantity: 20,
      threshold: 150,
      medicine: { generic_name: "Ascorbic", dosage: "100 mg/mL, 15 mL" },
    },
    // Amoxicillin: batch 1 (30) vs threshold 100 -> Low stock (alert)
    {
      facility_id: "fac-cho",
      medicine_id: "med-amox",
      batch_number: "0827025",
      quantity: 30,
      threshold: 100,
      medicine: { generic_name: "Amoxicillin", dosage: "500 mg" },
    },
    // Paracetamol: batch 1 (2) + batch 2 (3) = 5 total vs threshold 100 (<= 25) -> Critical stock (alert)
    {
      facility_id: "fac-cho",
      medicine_id: "med-para",
      batch_number: "0827026",
      quantity: 2,
      threshold: 100,
      medicine: { generic_name: "Paracetamol", dosage: "500 mg" },
    },
    {
      facility_id: "fac-cho",
      medicine_id: "med-para",
      batch_number: "0827027",
      quantity: 3,
      threshold: 100,
      medicine: { generic_name: "Paracetamol", dosage: "500 mg" },
    },
  ];

  const alerts = getDashboardStockAlertRows(inventoryRows);

  // med-ascorbic has 160 total > 150 threshold -> NOT in alerts!
  assert.equal(alerts.some((a) => a.medicine_id === "med-ascorbic"), false);

  // 2 items in alerts: Paracetamol (Critical) sorted before Amoxicillin (Low)
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].medicine_id, "med-para");
  assert.equal(alerts[0].riskStatus, "CRITICAL");
  assert.equal(alerts[0].quantity, 5);
  assert.equal(alerts[0].batch_number, "2 batches");

  assert.equal(alerts[1].medicine_id, "med-amox");
  assert.equal(alerts[1].riskStatus, "LOW");
  assert.equal(alerts[1].quantity, 30);
  assert.equal(alerts[1].batch_number, "0827025");
});

test("stockedBatches counts only active, non-expired, non-disposed batches in the assigned facility", () => {
  const futureDate = "2099-12-31";
  const pastDate = "2020-01-01";
  const metrics = getDashboardInventoryMetrics(
    [
      { facility_id: "fac-cho", medicine_id: "m1", quantity: 100, threshold: 50, status: "ACTIVE", expiration_date: futureDate },
      { facility_id: "fac-cho", medicine_id: "m2", quantity: 25, threshold: 50, status: "ACTIVE", expiration_date: futureDate },
      { facility_id: "fac-cho", medicine_id: "m3", quantity: 40, threshold: 50, status: "ACTIVE", expiration_date: pastDate },
      { facility_id: "fac-cho", medicine_id: "m4", quantity: 30, threshold: 50, status: "DISPOSED", disposed_at: "2026-10-01T00:00:00Z", expiration_date: futureDate },
      { facility_id: "fac-cho", medicine_id: "m5", quantity: 0, threshold: 50, status: "ACTIVE", expiration_date: futureDate },
      { facility_id: "fac-bhs", medicine_id: "m1", quantity: 60, threshold: 50, status: "ACTIVE", expiration_date: futureDate },
      { facility_id: "fac-cho", medicine_id: "m6", quantity: 10, threshold: 50, intake_type: "RETURN", expiration_date: futureDate },
    ],
    { facilityId: "fac-cho" }
  );

  // Only m1 (qty 100) and m2 (qty 25) belong to fac-cho, are active, non-expired, non-disposed, and commercial.
  assert.equal(metrics.stockedBatches, 2);
});

test("buildMonthlyDispensingChartRows prefers monthly_dispensing_summary without double counting raw dispensing", () => {
  const rows = buildMonthlyDispensingChartRows({
    dispensingSummaryRows: [
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-07-01", total_dispensed: 1000 },
      { facility_id: "fac-bhs", medicine_id: "m1", month: "2026-07-01", total_dispensed: 200 },
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-08-01", total_dispensed: 1100 },
    ],
    rawDispensing: [
      { facility_id: "fac-cho", medicine_id: "m1", dispense_date: "2026-08-15T10:00:00Z", quantity: 999 },
    ],
  });

  assert.deepEqual(rows, [
    { month: "2026-07-01", total_dispensed: 1200 },
    { month: "2026-08-01", total_dispensed: 1100 },
  ]);

  const bhwRows = buildMonthlyDispensingChartRows({
    dispensingSummaryRows: [
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-07-01", total_dispensed: 1000 },
      { facility_id: "fac-bhs", medicine_id: "m1", month: "2026-07-01", total_dispensed: 200 },
    ],
    facilityId: "fac-bhs",
    isBhw: true,
  });

  assert.deepEqual(bhwRows, [{ month: "2026-07-01", total_dispensed: 200 }]);
});

test("buildDashboardForecastPreview reads monthly_dispensing_summary and avoids double-counting raw dispensing", () => {
  const referenceDate = new Date("2026-11-18T10:00:00Z");
  const medicines = [{ id: "m1", generic_name: "Losartan", dosage: "50 mg", unit_of_measure: "tablet", categories: ["Cardiovascular Meds"] }];
  const facilities = [{ id: "fac-cho", facility_name: "City Health Office - City of Naga" }];

  const preview = buildDashboardForecastPreview({
    dispensingSummaryRows: [
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-07-01", total_dispensed: 1000 },
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-08-01", total_dispensed: 1000 },
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-09-01", total_dispensed: 1000 },
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-10-01", total_dispensed: 1000 },
    ],
    rawDispensing: [
      { facility_id: "fac-cho", medicine_id: "m1", dispense_date: "2026-10-10T10:00:00Z", quantity: 500 },
    ],
    inventoryRows: [
      { facility_id: "fac-cho", medicine_id: "m1", quantity: 1500, expiration_date: "2099-12-31", status: "ACTIVE" },
    ],
    thresholdRows: [
      { facility_id: "fac-cho", medicine_id: "m1", threshold: 200 },
    ],
    medicines,
    facilities,
    isBhw: false,
    referenceDate,
  });

  assert.equal(preview.trendRows.length, 1);
  assert.equal(preview.trendRows[0].nextMonthDemand, 1000);
  assert.equal(preview.trendRows[0].threshold, 200);
});

test("buildDashboardForecastPreview falls back to raw dispensing and completed requests when summary is empty", () => {
  const referenceDate = new Date("2026-11-18T10:00:00Z");
  const medicines = [{ id: "m1", generic_name: "Amlodipine", dosage: "10 mg", unit_of_measure: "tablet" }];
  const facilities = [{ id: "fac-cho", facility_name: "City Health Office - City of Naga" }];

  const preview = buildDashboardForecastPreview({
    dispensingSummaryRows: [],
    rawDispensing: [
      { facility_id: "fac-cho", medicine_id: "m1", dispense_date: "2026-10-10T10:00:00Z", quantity: 300 },
    ],
    requestRows: [
      { status: "COMPLETED", approved_at: "2026-10-15T10:00:00Z", facility_id: "fac-bhs", items: [{ medicine_id: "m1", quantity: 200 }] },
    ],
    medicines,
    facilities,
    isBhw: false,
    referenceDate,
  });

  assert.equal(preview.trendRows.length, 1);
  assert.equal(preview.trendRows[0].nextMonthDemand, 500);
});

test("compileDashboardSnapshot retains scoped dispensingSummaryRows and thresholdRows", () => {
  const snapshot = compileDashboardSnapshot({
    dispensingSummary: [
      { facility_id: "fac-cho", medicine_id: "m1", month: "2026-07-01", total_dispensed: 500 },
      { facility_id: "fac-bhs", medicine_id: "m1", month: "2026-07-01", total_dispensed: 120 },
    ],
    thresholds: [
      { facility_id: "fac-cho", medicine_id: "m1", threshold: 100 },
      { facility_id: "fac-bhs", medicine_id: "m1", threshold: 40 },
    ],
    facilityId: "fac-bhs",
    role: "BHW",
  });

  assert.deepEqual(snapshot.dispensingRows, [{ month: "2026-07-01", total_dispensed: 120 }]);
  assert.equal(snapshot.dispensingSummaryRows.length, 1);
  assert.equal(snapshot.thresholdRows.length, 1);
});



