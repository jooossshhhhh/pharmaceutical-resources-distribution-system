import { parseMedicineCategories } from "./medicineUtils.js";
import { isChoFacility } from "./facilityUtils.js";

const monthFormatter = new Intl.DateTimeFormat("en-US", { month: "short" });

export const calculateLinearRegression = (values = []) => {
  const cleanValues = values.map(Number).filter(Number.isFinite);

  if (cleanValues.length < 2) {
    return { intercept: cleanValues[0] || 0, rSquared: 0, slope: 0 };
  }

  const n = cleanValues.length;
  const sumX = cleanValues.reduce((sum, _, index) => sum + index, 0);
  const sumY = cleanValues.reduce((sum, value) => sum + value, 0);
  const sumXY = cleanValues.reduce((sum, value, index) => sum + index * value, 0);
  const sumXX = cleanValues.reduce((sum, _, index) => sum + index * index, 0);
  const denominator = n * sumXX - sumX * sumX;
  const slope = denominator === 0 ? 0 : (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  const meanY = sumY / n;
  const totalVariance = cleanValues.reduce((sum, value) => sum + (value - meanY) ** 2, 0);
  const residualVariance = cleanValues.reduce(
    (sum, value, index) => sum + (value - (slope * index + intercept)) ** 2,
    0
  );

  return {
    intercept: roundMetric(intercept),
    rSquared: totalVariance === 0 ? 1 : roundMetric(Math.max(0, 1 - residualVariance / totalVariance)),
    slope: roundMetric(slope),
  };
};

const computeMedian = (sortedValues = []) => {
  const n = sortedValues.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 0 ? (sortedValues[mid - 1] + sortedValues[mid]) / 2 : sortedValues[mid];
};

/**
 * Winsorizes extreme one-off campaign spikes using Median / MAD bounds on non-zero months.
 * Keeps genuine baseline shifts intact while preventing outreach spikes from hijacking trends.
 */
export const winsorizeDemandSeries = (values = [], multiplier = 2.5) => {
  const cleanNums = values.map((v) => Math.max(0, Number(v || 0)));
  if (cleanNums.length < 4) {
    return { values: cleanNums, cappedCount: 0, capLimit: null };
  }

  const positive = cleanNums.filter((v) => v > 0).sort((a, b) => a - b);
  if (positive.length < 3) {
    return { values: cleanNums, cappedCount: 0, capLimit: null };
  }

  const med = computeMedian(positive);
  const deviations = positive.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  const mad = computeMedian(deviations);
  const capLimit = Math.round(Math.max(med * multiplier, med + 3.5 * 1.4826 * mad));

  let cappedCount = 0;
  const valuesCapped = cleanNums.map((v) => {
    if (v > capLimit) {
      cappedCount += 1;
      return capLimit;
    }
    return v;
  });

  return { values: valuesCapped, cappedCount, capLimit };
};

const computeSimpleExponentialSmoothing = (values = [], alpha = 0.25) => {
  if (!values.length) return 0;
  let level = Number(values[0] || 0);
  for (let i = 1; i < values.length; i++) {
    level = alpha * Number(values[i] || 0) + (1 - alpha) * level;
  }
  return level;
};

const advanceMonthKey = (monthKey, offset = 1) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ""));
  if (!match) return "";
  const year = parseInt(match[1], 10);
  const monthIndex = parseInt(match[2], 10) - 1 + offset;
  const target = new Date(year, monthIndex, 1);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}`;
};

const FORECAST_MODE_LABELS = {
  no_data: "No History",
  dormant: "Inactive (2+ mos)",
  short_history: "Short History",
  intermittent_dormant: "Inactive (Sporadic)",
  intermittent: "Sporadic Demand",
  gated_trend: "Trend Estimate",
  ses_spike_filtered: "Spike Filtered",
  ses_level: "Smoothed Average",
};

/**
 * Computes a spike-resistant, regime-routed monthly demand trajectory (+1..+horizon)
 * from completed/pro-rated historical series points.
 */
export const forecastDemandTrajectory = (historicalSeries = [], { horizon = 6 } = {}) => {
  const effectiveHorizon = Math.max(1, Number(horizon) || 6);
  const values = historicalSeries.map((pt) => Math.max(0, Number(pt?.value || 0)));
  const n = values.length;
  const lastHistKey = historicalSeries.at(-1)?.key || "";
  const rawRegression = calculateLinearRegression(values);

  const buildPoints = (perStepValues) =>
    perStepValues.map((val, idx) => ({
      key: lastHistKey ? advanceMonthKey(lastHistKey, idx + 1) : "",
      value: Math.max(0, Math.round(val)),
    }));

  if (n === 0) {
    return {
      nextMonthDemand: 0,
      forecastPoints: buildPoints(Array(effectiveHorizon).fill(0)),
      mode: "no_data",
      modeLabel: FORECAST_MODE_LABELS.no_data,
      effectiveSlope: 0,
      rSquared: 0,
      spikeCapped: false,
      rawRegression,
    };
  }

  if (n === 1) {
    const level = Math.round(values[0]);
    return {
      nextMonthDemand: level,
      forecastPoints: buildPoints(Array(effectiveHorizon).fill(level)),
      mode: "short_history",
      modeLabel: FORECAST_MODE_LABELS.short_history,
      effectiveSlope: 0,
      rSquared: rawRegression.rSquared,
      spikeCapped: false,
      rawRegression,
    };
  }

  const lastTwoZeros = values[n - 1] === 0 && values[n - 2] === 0;
  if (lastTwoZeros) {
    return {
      nextMonthDemand: 0,
      forecastPoints: buildPoints(Array(effectiveHorizon).fill(0)),
      mode: "dormant",
      modeLabel: FORECAST_MODE_LABELS.dormant,
      effectiveSlope: 0,
      rSquared: rawRegression.rSquared,
      spikeCapped: false,
      rawRegression,
    };
  }

  if (n === 2) {
    const level = Math.round(0.4 * values[0] + 0.6 * values[1]);
    return {
      nextMonthDemand: level,
      forecastPoints: buildPoints(Array(effectiveHorizon).fill(level)),
      mode: "short_history",
      modeLabel: FORECAST_MODE_LABELS.short_history,
      effectiveSlope: 0,
      rSquared: rawRegression.rSquared,
      spikeCapped: false,
      rawRegression,
    };
  }

  if (n === 3) {
    const level = Math.round(0.2 * values[0] + 0.3 * values[1] + 0.5 * values[2]);
    return {
      nextMonthDemand: level,
      forecastPoints: buildPoints(Array(effectiveHorizon).fill(level)),
      mode: "short_history",
      modeLabel: FORECAST_MODE_LABELS.short_history,
      effectiveSlope: 0,
      rSquared: rawRegression.rSquared,
      spikeCapped: false,
      rawRegression,
    };
  }

  const zeroCount = values.filter((v) => v === 0).length;
  const zeroRatio = zeroCount / n;
  const { values: cleanValues, cappedCount } = winsorizeDemandSeries(values, 2.5);
  const spikeCapped = cappedCount > 0;

  if (zeroRatio >= 0.4) {
    const last3Zeros = values.slice(-3).filter((v) => v === 0).length;
    if (values[n - 1] === 0 && last3Zeros >= 2) {
      return {
        nextMonthDemand: 0,
        forecastPoints: buildPoints(Array(effectiveHorizon).fill(0)),
        mode: "intermittent_dormant",
        modeLabel: FORECAST_MODE_LABELS.intermittent_dormant,
        effectiveSlope: 0,
        rSquared: rawRegression.rSquared,
        spikeCapped,
        rawRegression,
      };
    }

    const level = Math.max(
      0,
      Math.round(computeSimpleExponentialSmoothing(cleanValues, 0.4) * (1 - 0.3 * zeroRatio))
    );
    return {
      nextMonthDemand: level,
      forecastPoints: buildPoints(Array(effectiveHorizon).fill(level)),
      mode: "intermittent",
      modeLabel: FORECAST_MODE_LABELS.intermittent,
      effectiveSlope: 0,
      rSquared: rawRegression.rSquared,
      spikeCapped,
      rawRegression,
    };
  }

  const cleanRegression = calculateLinearRegression(cleanValues);
  const level = computeSimpleExponentialSmoothing(cleanValues, 0.25);

  if (cleanRegression.rSquared >= 0.7) {
    const dampingPhi = 0.5;
    let cumulativeDamping = 0;
    const stepValues = [];
    for (let k = 1; k <= effectiveHorizon; k++) {
      cumulativeDamping += dampingPhi ** k;
      stepValues.push(Math.max(0, Math.round(level + cumulativeDamping * cleanRegression.slope)));
    }
    return {
      nextMonthDemand: stepValues[0] ?? 0,
      forecastPoints: buildPoints(stepValues),
      mode: "gated_trend",
      modeLabel: FORECAST_MODE_LABELS.gated_trend,
      effectiveSlope: roundMetric(cleanRegression.slope * dampingPhi),
      rSquared: cleanRegression.rSquared,
      spikeCapped,
      rawRegression,
    };
  }

  const stableLevel = Math.max(0, Math.round(level));
  const mode = spikeCapped ? "ses_spike_filtered" : "ses_level";
  return {
    nextMonthDemand: stableLevel,
    forecastPoints: buildPoints(Array(effectiveHorizon).fill(stableLevel)),
    mode,
    modeLabel: FORECAST_MODE_LABELS[mode],
    effectiveSlope: 0,
    rSquared: cleanRegression.rSquared,
    spikeCapped,
    rawRegression,
  };
};

export const buildMonthlyConsumptionRows = ({ dispensingRows = [], forecastRows = [] } = {}) => {
  const historicalByMonth = groupRowsByMonth(dispensingRows, "month", "total_dispensed");
  const forecastByMonth = groupRowsByMonth(forecastRows, "forecast_month", "predicted_quantity");
  const monthKeys = Array.from(
    new Set([...Object.keys(historicalByMonth), ...Object.keys(forecastByMonth)])
  ).sort();

  return monthKeys.map((key) => ({
    key,
    label: formatMonthLabel(key),
    historical: historicalByMonth[key] || 0,
    forecasted: forecastByMonth[key] || 0,
  }));
};

export const getMedicineCategory = (genericName = "", brandName = "") => {
  const text = `${genericName} ${brandName}`.toLowerCase();
  if (text.includes("amoxicillin") || text.includes("cotrimoxazole") || text.includes("cefalexin") || text.includes("antibiotic") || text.includes("ampicillin")) return "Antibiotic";
  if (text.includes("paracetamol") || text.includes("mefenamic") || text.includes("ibuprofen") || text.includes("tramadol") || text.includes("analgesic") || text.includes("aspirin")) return "Analgesic";
  if (text.includes("metformin") || text.includes("glimepiride") || text.includes("gliclazide") || text.includes("insulin") || text.includes("antidiabetic")) return "Antidiabetic";
  if (text.includes("amlodipine") || text.includes("losartan") || text.includes("captopril") || text.includes("metoprolol") || text.includes("antihypertensive")) return "Antihypertensive";
  if (text.includes("ors") || text.includes("oral rehydration") || text.includes("rehydration") || text.includes("electrolyte")) return "Rehydration";
  if (text.includes("salbutamol") || text.includes("inhaler") || text.includes("bronchodilator") || text.includes("budesonide")) return "Bronchodilator";
  if (text.includes("ferrous") || text.includes("iron") || text.includes("vitamin") || text.includes("ascorbic") || text.includes("folic") || text.includes("zinc") || text.includes("supplement")) return "Supplement";
  if (text.includes("omeprazole") || text.includes("antacid") || text.includes("ranitidine") || text.includes("aluminum")) return "Antacid";
  if (text.includes("cetirizine") || text.includes("loratadine") || text.includes("antihistamine") || text.includes("chlorphenamine")) return "Antihistamine";
  return "General";
};

export const buildCategoryForecastRows = ({
  category,
  dispensingRows = [],
  forecastRows = [],
  inventoryRows = [],
  thresholdRows = [],
  pendingRequestRows = [],
  programRows = [],
  medicines = [],
} = {}) => {
  const categoryName = String(category || "").trim();
  const categoryId = `category:${categoryName}`;
  const categoryMedicine = {
    id: categoryId,
    generic_name: categoryName,
    brand_name: "",
    dosage: "",
    unit_of_measure: "unit",
    categories: [categoryName],
  };
  const medCatalogMap = toMedicineCatalogMap(medicines);
  const getRowMedicine = (row) => {
    if (row.medicine) return row.medicine;
    return getMedicineForId(row.medicine_id, forecastRows, inventoryRows, dispensingRows, medCatalogMap);
  };
  const matchesCategory = (row) => {
    const med = getRowMedicine(row);
    return parseMedicineCategories(med?.categories).includes(categoryName);
  };
  const aggregateSeries = (rows, periodKey, valueKey) => {
    const totals = new Map();

    rows.filter(matchesCategory).forEach((row) => {
      const period = getMonthKey(row[periodKey]);
      if (!period) return;

      const current = totals.get(period) || {
        facility: row.facility,
        facility_id: row.facility_id,
        value: 0,
      };
      current.value += Number(row[valueKey] || 0);
      totals.set(period, current);
    });

    return Array.from(totals, ([period, total]) => ({
      medicine_id: categoryId,
      facility_id: total.facility_id,
      facility: total.facility,
      medicine: categoryMedicine,
      [periodKey]: `${period}-01`,
      [valueKey]: total.value,
    }));
  };

  const now = new Date();
  const categoryInventory = inventoryRows
    .filter(matchesCategory)
    .filter((row) => !isInventoryBatchExpired(row, now));

  const categoryThresholds = thresholdRows.filter(matchesCategory);
  const resolvedCategoryThreshold = categoryThresholds.length > 0
    ? categoryThresholds.reduce((sum, row) => sum + Number(row.threshold || 0), 0)
    : categoryInventory.reduce((sum, row) => sum + Number(row.threshold || 0), 0);

  const inventory = categoryInventory.length
    ? [{
        medicine_id: categoryId,
        facility_id: categoryInventory[0].facility_id,
        facility: categoryInventory[0].facility,
        medicine: categoryMedicine,
        quantity: categoryInventory.reduce((sum, row) => sum + Number(row.quantity || 0), 0),
        threshold: resolvedCategoryThreshold,
      }]
    : [];

  const categoryPendingRequests = pendingRequestRows
    .filter(matchesCategory)
    .reduce((sum, row) => sum + Number(row.quantity || 0), 0);

  const categoryProgramUsed = programRows
    .filter(matchesCategory)
    .reduce((sum, row) => sum + Number(row.quantity_used || 0), 0);

  return {
    dispensingRows: aggregateSeries(dispensingRows, "month", "total_dispensed"),
    forecastRows: aggregateSeries(forecastRows, "forecast_month", "predicted_quantity"),
    inventoryRows: inventory,
    thresholdRows: resolvedCategoryThreshold > 0
      ? [{ medicine_id: categoryId, facility_id: inventory[0]?.facility_id || "category", threshold: resolvedCategoryThreshold }]
      : [],
    pendingRequestRows: categoryPendingRequests > 0
      ? [{ medicine_id: categoryId, quantity: categoryPendingRequests }]
      : [],
    programRows: categoryProgramUsed > 0
      ? [{ medicine_id: categoryId, quantity_used: categoryProgramUsed }]
      : [],
  };
};

export const buildMedicineChartSeries = ({
  historicalSeries = [],
  forecastSeries = [],
  slope = 0,
  intercept = 0,
  horizon = 6,
} = {}) => {
  const n = historicalSeries.length;
  const effectiveHorizon = Number(horizon) || 6;
  const result = [];

  if (n === 0 && forecastSeries.length === 0) {
    return [];
  }

  const lastHistKey = n > 0 ? (historicalSeries[n - 1]?.key || "") : "";
  const effectiveForecastSeries = lastHistKey
    ? forecastSeries.filter((pt) => !pt.key || pt.key > lastHistKey)
    : forecastSeries;

  // Calculate residual standard error for prediction interval (uncertainty cone)
  let residualStdDev = 0;
  if (n >= 3) {
    const sumResidualSq = historicalSeries.reduce((sum, pt, i) => {
      const fitted = slope * i + intercept;
      return sum + (pt.value - fitted) ** 2;
    }, 0);
    residualStdDev = Math.sqrt(sumResidualSq / Math.max(1, n - 2));
  }

  if (n > 0) {
    historicalSeries.forEach((pt, i) => {
      const isLast = i === n - 1;
      const fitVal = Math.max(0, Math.round(slope * i + intercept));
      result.push({
        month: formatMonthLabel(pt.key),
        monthKey: pt.key || "",
        historical: pt.value,
        rawValue: pt.rawValue ?? pt.value,
        isPartialMonth: Boolean(pt.isPartialMonth),
        olsFit: fitVal,
        projected: isLast ? pt.value : null,
        lowerBound: null,
        upperBound: null,
        confidenceBand: isLast && residualStdDev > 0 ? [pt.value, pt.value] : null,
      });
    });

    const lastVal = result[result.length - 1]?.historical ?? result[result.length - 1]?.projected ?? 0;
    const explicitByKey = new Map();
    const unkeyedExplicit = [];
    effectiveForecastSeries.forEach((pt) => {
      if (pt?.key) explicitByKey.set(pt.key, pt.value);
      else unkeyedExplicit.push(pt);
    });

    let anchorVal = lastVal;
    let anchorDampedStep = 0;

    for (let k = 1; k <= effectiveHorizon; k++) {
      // Keep short horizon (k <= 3) strictly linear; gently dampen long horizons (4-12 mos)
      const dampedStep = k <= 3 ? k : 3 + Math.pow(k - 3, 0.75);
      const targetKey = lastHistKey ? advanceMonthKey(lastHistKey, k) : (effectiveForecastSeries[k - 1]?.key || "");
      let explicitForecast;
      if (targetKey && explicitByKey.has(targetKey)) {
        explicitForecast = explicitByKey.get(targetKey);
      } else if (!targetKey || explicitByKey.size === 0) {
        explicitForecast = effectiveForecastSeries[k - 1]?.value;
      } else {
        explicitForecast = unkeyedExplicit[k - 1]?.value;
      }

      const projectedVal = explicitForecast != null
        ? explicitForecast
        : Math.max(0, Math.round(anchorVal + slope * (dampedStep - anchorDampedStep)));

      if (explicitForecast != null) {
        anchorVal = explicitForecast;
        anchorDampedStep = dampedStep;
      }

      const fitVal = Math.max(0, Math.round(slope * (n - 1 + dampedStep) + intercept));

      const uncertaintyFactor = Math.sqrt(1 + 1 / n + (k * k) / (n * 2));
      const margin = Math.round(1.96 * residualStdDev * uncertaintyFactor);
      const lowerBound = Math.max(0, projectedVal - margin);
      const upperBound = projectedVal + margin;

      result.push({
        month: `+${k}mo`,
        monthKey: targetKey,
        historical: null,
        olsFit: fitVal,
        projected: projectedVal,
        lowerBound: residualStdDev > 0 ? lowerBound : null,
        upperBound: residualStdDev > 0 ? upperBound : null,
        confidenceBand: residualStdDev > 0 ? [lowerBound, upperBound] : null,
      });
    }
  } else if (effectiveForecastSeries.length > 0) {
    effectiveForecastSeries.slice(0, effectiveHorizon).forEach((pt, k) => {
      result.push({
        month: formatMonthLabel(pt.key) || `+${k + 1}mo`,
        monthKey: pt.key || "",
        historical: null,
        olsFit: null,
        projected: pt.value,
        lowerBound: null,
        upperBound: null,
        confidenceBand: null,
      });
    });
  }

  return result;
};

export const buildForecastingCsv = (rows = [], facilityLabel = "All Facilities", horizon = 6) => {
  const headers = [
    "Medicine",
    "Category",
    "Facility",
    "Current Stock",
    "Trend Slope (/mo)",
    "Next Month Projected",
    `Projected (${horizon}mo Total)`,
    "Coverage Multiplier",
    "R-Squared (Fit)",
    "Risk Status",
  ];

  const lines = [headers.join(",")];

  rows.forEach((row) => {
    const medName = `"${(row.genericName + " " + (row.dosage || "")).trim().replace(/"/g, '""')}"`;
    const cat = `"${(row.category || "General").replace(/"/g, '""')}"`;
    const fac = `"${(row.facilityName || facilityLabel).replace(/"/g, '""')}"`;
    const stock = Number(row.stockQuantity || 0);
    const slope = `${row.slope >= 0 ? "+" : ""}${row.slope}`;
    const nextDemand = Number(row.nextMonthDemand || 0);
    const projTotal = Number(row.horizonProjectedDemand ?? ((row.projectedDemand || 0) * (Number(horizon) || 6)));
    const coverage = `"${row.coverageMultiplier || "—"}"`;
    const r2 = Number(row.rSquared || 0).toFixed(3);
    const risk = `"${row.circularRisk?.label || row.risk?.label || "Stable"}"`;

    lines.push([medName, cat, fac, stock, slope, nextDemand, projTotal, coverage, r2, risk].join(","));
  });

  return lines.join("\n");
};

function toMedicineCatalogMap(medicines) {
  if (medicines instanceof Map) return medicines;
  const map = new Map();
  if (!Array.isArray(medicines)) return map;
  for (let i = 0; i < medicines.length; i++) {
    const m = medicines[i];
    if (!m) continue;
    const key = m.id || m.medicine_id;
    if (key && !map.has(key)) map.set(key, m);
  }
  return map;
}

function groupRowsByMedicineId(rows, collectIds) {
  const byMed = new Map();
  if (!Array.isArray(rows) || rows.length === 0) return byMed;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const mid = row?.medicine_id;
    if (!mid) continue;
    if (collectIds) collectIds.add(mid);
    let bucket = byMed.get(mid);
    if (!bucket) {
      bucket = [];
      byMed.set(mid, bucket);
    }
    bucket.push(row);
  }
  return byMed;
}

function getSeriesFromSlice(matchingRows, dateKey, quantityKey, options = {}) {
  if (!matchingRows || matchingRows.length === 0) {
    return fillMissingMonths([], options);
  }
  const grouped = Object.create(null);
  for (let i = 0; i < matchingRows.length; i++) {
    const row = matchingRows[i];
    const key = getMonthKey(row?.[dateKey]);
    if (!key) continue;
    grouped[key] = (grouped[key] || 0) + Number(row?.[quantityKey] || 0);
  }
  const sorted = Object.entries(grouped)
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([key, value]) => ({ key, value }));
  return fillMissingMonths(sorted, options);
}

function summarizeInventorySlice(matchingInventory = [], matchingThresholds = [], referenceNow = new Date()) {
  let nearestExpiry = null;
  let expiringSoonQty = 0;
  let expiredQuantity = 0;
  let totalQty = 0;
  let maxThreshold = 0;
  const batches = [];

  for (let i = 0; i < matchingInventory.length; i++) {
    const row = matchingInventory[i];
    const qty = Number(row.quantity || 0);
    const th = Number(row.threshold || 0);
    if (th > maxThreshold) maxThreshold = th;

    const statusUpper = String(row.status || "").toUpperCase();
    const isRemoved = statusUpper === "DISPOSED" || statusUpper === "RETURNED";
    let expDate = null;
    let daysUntil = null;

    if (row.expiration_date) {
      const parsed = new Date(row.expiration_date);
      if (!Number.isNaN(parsed.getTime())) {
        expDate = parsed;
        daysUntil = Math.round((parsed - referenceNow) / (1000 * 60 * 60 * 24));
      }
    }

    const isExpired = statusUpper === "EXPIRED" || (daysUntil !== null && daysUntil <= 0);
    if (isRemoved) continue;
    if (isExpired) {
      expiredQuantity += qty;
      continue;
    }

    totalQty += qty;
    if (expDate && daysUntil > 0) {
      if (nearestExpiry === null || expDate < nearestExpiry) {
        nearestExpiry = expDate;
      }
      if (daysUntil <= 90 && qty > 0) {
        expiringSoonQty += qty;
      }
      batches.push({
        batch_number: row.batch_number || "Default",
        expiration_date: row.expiration_date,
        quantity: qty,
        daysUntil,
      });
    }
  }

  let resolvedThreshold = maxThreshold;
  if (matchingThresholds.length > 0) {
    const byFacility = new Map();
    for (let i = 0; i < matchingThresholds.length; i++) {
      const t = matchingThresholds[i];
      const fid = t.facility_id || "_default";
      byFacility.set(fid, Math.max(byFacility.get(fid) || 0, Number(t.threshold || 0)));
    }
    resolvedThreshold = Array.from(byFacility.values()).reduce((sum, val) => sum + val, 0);
  }

  const daysToNearestExpiry = nearestExpiry
    ? Math.round((nearestExpiry - referenceNow) / (1000 * 60 * 60 * 24))
    : null;

  return {
    quantity: totalQty,
    expiredQuantity,
    threshold: resolvedThreshold,
    nearestExpiryDate: nearestExpiry ? nearestExpiry.toISOString().slice(0, 10) : null,
    daysToNearestExpiry,
    expiringSoonQty,
    batches,
  };
}

function getLatestForecastFromSlice(matchingForecasts = []) {
  let latestMonth = -Infinity;
  let latestQty = 0;
  for (let i = 0; i < matchingForecasts.length; i++) {
    const row = matchingForecasts[i];
    const t = new Date(row.forecast_month).getTime();
    if (Number.isFinite(t) && t >= latestMonth) {
      latestMonth = t;
      latestQty = Number(row?.predicted_quantity || 0);
    }
  }
  return latestQty;
}

const mergeChartForecastSeries = (
  futureForecastSeries = [],
  modelForecastPoints = [],
  hasExplicitFutureForecasts = false
) => {
  if (!Array.isArray(futureForecastSeries) || futureForecastSeries.length === 0) {
    return modelForecastPoints;
  }
  if (hasExplicitFutureForecasts || !Array.isArray(modelForecastPoints) || modelForecastPoints.length === 0) {
    return futureForecastSeries;
  }

  const explicitByKey = new Map(
    futureForecastSeries.filter((pt) => pt?.key).map((pt) => [pt.key, pt.value])
  );
  if (explicitByKey.size === 0) {
    return modelForecastPoints.map((pt, idx) =>
      futureForecastSeries[idx]?.value != null
        ? { ...pt, value: futureForecastSeries[idx].value }
        : pt
    );
  }

  return modelForecastPoints.map((pt) =>
    explicitByKey.has(pt.key)
      ? { ...pt, value: explicitByKey.get(pt.key) }
      : pt
  );
};

export const buildMedicineTrendRows = ({
  dispensingRows = [],
  forecastRows = [],
  inventoryRows = [],
  thresholdRows = [],
  pendingRequestRows = [],
  programRows = [],
  facilities = [],
  medicines = [],
  monthWindow = 6,
  isCho = true,
  targetIsChoFacility = true,
  referenceDate = null,
  _preindexed = null,
} = {}) => {
  const facilityMap = new Map((facilities || []).map((f) => [f.id, f.facility_name]));
  const parsedRef = referenceDate
    ? (referenceDate instanceof Date ? referenceDate : new Date(referenceDate))
    : null;
  const referenceNow = parsedRef && !Number.isNaN(parsedRef.getTime()) ? parsedRef : new Date();
  const medCatalogMap = _preindexed?.medCatalogMap || toMedicineCatalogMap(medicines);

  let dispByMed;
  let fcByMed;
  let invByMed;
  let threshByMed;
  let reqByMed;
  let medicineIds;

  if (_preindexed) {
    ({ dispByMed, fcByMed, invByMed, threshByMed, reqByMed, medicineIds } = _preindexed);
  } else {
    const idSet = new Set();
    dispByMed = groupRowsByMedicineId(dispensingRows, idSet);
    fcByMed = groupRowsByMedicineId(forecastRows, idSet);
    invByMed = groupRowsByMedicineId(inventoryRows, idSet);
    threshByMed = groupRowsByMedicineId(thresholdRows, idSet);
    reqByMed = groupRowsByMedicineId(pendingRequestRows, idSet);
    medicineIds = Array.from(idSet);
  }

  const progByMed = _preindexed?.progByMed || groupRowsByMedicineId(programRows, null);

  return medicineIds.map((medicineId) => {
    const fcSlice = fcByMed.get(medicineId) || [];
    const dispSlice = dispByMed.get(medicineId) || [];
    const invSlice = invByMed.get(medicineId) || [];
    const threshSlice = threshByMed.get(medicineId) || [];
    const reqSlice = reqByMed.get(medicineId) || [];
    const progSlice = progByMed.get(medicineId) || [];

    const forecastSeries = getSeriesFromSlice(
      fcSlice,
      "forecast_month",
      "predicted_quantity",
      { fillGaps: false }
    );
    const historicalSeries = getSeriesFromSlice(
      dispSlice,
      "month",
      "total_dispensed",
      { fillGaps: true, referenceDate }
    );
    const latestHistKey = historicalSeries.at(-1)?.key || "";
    const futureForecastSeries = latestHistKey
      ? forecastSeries.filter((pt) => pt.key > latestHistKey)
      : forecastSeries;

    const forecastRegression = calculateLinearRegression(futureForecastSeries.map((row) => row.value));
    const historicalRegression = calculateLinearRegression(historicalSeries.map((row) => row.value));
    const modelTrajectory = forecastDemandTrajectory(historicalSeries, {
      horizon: Math.max(Number(monthWindow) || 6, 12),
    });
    const medicine = getMedicineForId(medicineId, fcSlice, invSlice, dispSlice, medCatalogMap);
    const inventory = summarizeInventorySlice(invSlice, threshSlice, referenceNow);
    const latestHistorical = historicalSeries.at(-1)?.value || 0;
    const nextExpectedKey = latestHistKey ? advanceMonthKey(latestHistKey, 1) : "";
    const matchingNextForecast = nextExpectedKey
      ? futureForecastSeries.find((pt) => pt.key === nextExpectedKey)
      : futureForecastSeries[0];
    const rawProjected = (matchingNextForecast ?? (!latestHistKey ? futureForecastSeries[0] : null))?.value ?? null;

    const projectedDemand = rawProjected !== null && rawProjected !== undefined
      ? rawProjected
      : modelTrajectory.nextMonthDemand;

    const coverageMonths = projectedDemand > 0 ? roundMetric(inventory.quantity / projectedDemand) : null;
    const risk = getInventoryRisk({
      coverageMonths,
      quantity: inventory.quantity,
      threshold: inventory.threshold,
    });

    const hasThresholdBreach = inventory.threshold > 0 && inventory.quantity <= inventory.threshold;
    const dailyDemand = projectedDemand > 0 ? projectedDemand / 30 : 0;
    const usableBeforeExpiry = (inventory.daysToNearestExpiry != null && dailyDemand > 0)
      ? Math.round(dailyDemand * Math.max(0, inventory.daysToNearestExpiry))
      : null;
    const atRiskExpiryUnits = (usableBeforeExpiry != null && inventory.quantity > usableBeforeExpiry)
      ? inventory.quantity - usableBeforeExpiry
      : 0;

    let circularRisk = {
      type: "optimal",
      label: "Optimal",
      badgeClass: "inline-block rounded-full bg-emerald-100/80 text-emerald-700 px-3 py-1 text-xs font-bold whitespace-nowrap",
      cardBadgeClass: "inline-block rounded-full bg-emerald-100/80 text-emerald-700 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
    };

    if (inventory.quantity === 0) {
      circularRisk = {
        type: "stockout",
        label: "Stockout Risk",
        badgeClass: "inline-block rounded-full bg-red-100/80 text-red-600 px-3 py-1 text-xs font-bold whitespace-nowrap",
        cardBadgeClass: "inline-block rounded-full bg-red-100/80 text-red-600 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
      };
    } else if (hasThresholdBreach) {
      circularRisk = {
        type: "stockout",
        label: "Below Buffer",
        badgeClass: "inline-block rounded-full bg-red-100/80 text-red-600 px-3 py-1 text-xs font-bold whitespace-nowrap",
        cardBadgeClass: "inline-block rounded-full bg-red-100/80 text-red-600 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
      };
    } else if (coverageMonths !== null && coverageMonths < 1.0) {
      circularRisk = {
        type: "stockout",
        label: "Stockout Risk",
        badgeClass: "inline-block rounded-full bg-red-100/80 text-red-600 px-3 py-1 text-xs font-bold whitespace-nowrap",
        cardBadgeClass: "inline-block rounded-full bg-red-100/80 text-red-600 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
      };
    } else if (coverageMonths !== null && coverageMonths > 2.5) {
      if (atRiskExpiryUnits > 0 || (inventory.daysToNearestExpiry != null && inventory.daysToNearestExpiry <= 90)) {
        circularRisk = {
          type: "expiry_risk",
          label: "Expiry Risk (FEFO)",
          badgeClass: "inline-block rounded-full bg-rose-100 text-rose-700 px-3 py-1 text-xs font-bold whitespace-nowrap",
          cardBadgeClass: "inline-block rounded-full bg-rose-100 text-rose-700 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
        };
      } else {
        circularRisk = {
          type: "overstock",
          label: "Overstock",
          badgeClass: "inline-block rounded-full bg-amber-100/80 text-amber-700 px-3 py-1 text-xs font-bold whitespace-nowrap",
          cardBadgeClass: "inline-block rounded-full bg-amber-100/80 text-amber-700 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
        };
      }
    } else if (projectedDemand === 0 && inventory.quantity > 0) {
      circularRisk = {
        type: "optimal",
        label: "Ample Stock",
        badgeClass: "inline-block rounded-full bg-slate-100 text-slate-700 px-3 py-1 text-xs font-bold whitespace-nowrap",
        cardBadgeClass: "inline-block rounded-full bg-slate-100 text-slate-700 px-3.5 py-1 text-xs font-bold whitespace-nowrap",
      };
    }

    const sampleRow = fcSlice[0] || invSlice[0] || dispSlice[0] || threshSlice[0] || reqSlice[0];
    const facilityName = (facilities && facilities.length > 1)
      ? "All Facilities (City-Wide)"
      : (sampleRow?.facility?.facility_name || facilityMap.get(sampleRow?.facility_id) || facilities?.[0]?.facility_name || "Barangay Health Center");

    const hasExplicitFutureForecasts = futureForecastSeries.length >= 2;
    const activeSlope = hasExplicitFutureForecasts
      ? forecastRegression.slope
      : modelTrajectory.effectiveSlope;
    const activeRSquared = hasExplicitFutureForecasts
      ? forecastRegression.rSquared
      : modelTrajectory.rSquared;
    const activeIntercept = hasExplicitFutureForecasts
      ? forecastRegression.intercept
      : modelTrajectory.rawRegression.intercept;
    const historyCount = historicalSeries.length;
    const reliabilityMeta = getReliabilityMeta(activeRSquared, historyCount, {
      forecastMode: modelTrajectory.mode,
      spikeCapped: modelTrajectory.spikeCapped,
    });

    const chartForecastSeries = mergeChartForecastSeries(
      futureForecastSeries,
      modelTrajectory.forecastPoints,
      hasExplicitFutureForecasts
    );

    // Compute Horizon Projected Demand matching the projection chart trajectory
    const horizonChartSeries = buildMedicineChartSeries({
      historicalSeries,
      forecastSeries: chartForecastSeries,
      slope: activeSlope,
      intercept: activeIntercept,
      horizon: monthWindow,
    });
    const futureChartPoints = horizonChartSeries.filter((pt) => pt.historical == null && pt.projected != null);
    const horizonProjectedDemand = futureChartPoints.length > 0
      ? futureChartPoints.reduce((sum, pt) => sum + Number(pt.projected || 0), 0)
      : projectedDemand * (Number(monthWindow) || 6);

    // Forecast Accuracy (Predicted vs Actual for overlapping completed months)
    const histByMonth = new Map(historicalSeries.map((pt) => [pt.key, Number(pt.rawValue ?? pt.value ?? 0)]));
    const accuracyScores = [];
    forecastSeries.forEach((fPt) => {
      if (!fPt.key || (latestHistKey && fPt.key > latestHistKey)) return;
      if (!histByMonth.has(fPt.key)) return;
      const actual = histByMonth.get(fPt.key) || 0;
      const predicted = Number(fPt.value || 0);
      if (actual === 0 && predicted === 0) return;
      const score = Math.max(0, 1 - Math.abs(actual - predicted) / Math.max(actual, predicted, 1));
      accuracyScores.push(score * 100);
    });
    const forecastAccuracy = accuracyScores.length > 0
      ? Math.round(accuracyScores.reduce((sum, s) => sum + s, 0) / accuracyScores.length)
      : null;

    // In-flight requisitions & outreach program consumption
    let onOrderQuantity = 0;
    for (let i = 0; i < reqSlice.length; i++) {
      onOrderQuantity += Number(reqSlice[i].quantity || 0);
    }

    let programDispensedTotal = 0;
    for (let i = 0; i < progSlice.length; i++) {
      programDispensedTotal += Number(progSlice[i].quantity_used || 0);
    }

    const resolvedGenericName =
      medicine?.generic_name ||
      medicine?.name ||
      sampleRow?.medicine?.generic_name ||
      sampleRow?.medicine_name ||
      sampleRow?.generic_name ||
      (medicineId ? `Medicine (${String(medicineId).slice(0, 8)})` : "Medicine");

    const resolvedBrandName = medicine?.brand_name || sampleRow?.medicine?.brand_name || sampleRow?.brand_name || "";
    const resolvedDosage = medicine?.dosage || sampleRow?.medicine?.dosage || sampleRow?.dosage || "";
    const resolvedCategories =
      parseMedicineCategories(medicine?.categories)[0] ||
      parseMedicineCategories(sampleRow?.medicine?.categories)[0] ||
      getMedicineCategory(resolvedGenericName, resolvedBrandName) ||
      sampleRow?.category ||
      "General";
    const resolvedUnitOfMeasure =
      medicine?.unit_of_measure ||
      sampleRow?.medicine?.unit_of_measure ||
      sampleRow?.unit_of_measure ||
      "unit";

    const rowBase = {
      atRiskExpiryUnits,
      brandName: resolvedBrandName,
      category: resolvedCategories,
      circularRisk,
      coverageMonths,
      coverageMultiplier: coverageMonths != null
        ? `${coverageMonths.toFixed(2)}x`
        : (inventory.quantity > 0 && projectedDemand === 0 ? "Ample (>12m)" : "—"),
      daysToNearestExpiry: inventory.daysToNearestExpiry,
      direction: getTrendDirection(activeSlope),
      dosage: resolvedDosage,
      expiredStockQuantity: inventory.expiredQuantity,
      expiringSoonQty: inventory.expiringSoonQty,
      facilityName,
      forecastAccuracy,
      forecastRegression,
      forecastSeries,
      futureForecastSeries,
      chartForecastSeries,
      modelForecastSeries: modelTrajectory.forecastPoints,
      forecastMode: futureForecastSeries.length > 0 ? "stored_forecast" : modelTrajectory.mode,
      forecastModeLabel: futureForecastSeries.length > 0 ? "Saved Forecast" : modelTrajectory.modeLabel,
      spikeCapped: modelTrajectory.spikeCapped,
      forecastSlope: activeSlope,
      genericName: resolvedGenericName,
      historicalRegression,
      historicalSeries,
      historicalSlope: historicalRegression.slope,
      horizonProjectedDemand,
      intercept: activeIntercept,
      latestHistorical,
      medicineId,
      nearestExpiryDate: inventory.nearestExpiryDate,
      nextMonthDemand: projectedDemand,
      onOrderQuantity,
      programDispensedTotal,
      projectedDemand,
      reliabilityMeta,
      risk,
      rSquared: activeRSquared,
      slope: activeSlope,
      stockQuantity: inventory.quantity,
      threshold: inventory.threshold,
      unitOfMeasure: resolvedUnitOfMeasure,
    };

    return {
      ...rowBase,
      actionFindings: buildMedicineActionFindings(rowBase, { isCho, targetIsChoFacility }),
    };
  });
};

export const getReliabilityMeta = (rSquared, historyCount = 2, options = {}) => {
  if (historyCount < 3 || rSquared == null || Number.isNaN(rSquared)) {
    return { label: "Needs Data", badgeClass: "bg-slate-100 text-slate-500", desc: "Less than 3 months of history (insufficient for trend)" };
  }
  if (historyCount === 3) {
    return { label: "Limited", badgeClass: "bg-amber-100 text-amber-800", desc: "Preliminary sample (3 mos); smoothed baseline active" };
  }
  if (options.forecastMode === "dormant" || options.forecastMode === "intermittent_dormant") {
    return { label: "Limited", badgeClass: "bg-amber-100 text-amber-800", desc: "No dispensing in recent closed months" };
  }
  if (options.forecastMode === "intermittent") {
    return { label: "Limited", badgeClass: "bg-amber-100 text-amber-800", desc: "Intermittent demand (>=40% zero months)" };
  }
  if (historyCount >= 4 && rSquared >= 0.7) {
    return { label: "High", badgeClass: "bg-emerald-100 text-emerald-800", desc: "Steady, predictable pattern (4+ mos)" };
  }
  if (rSquared >= 0.4) {
    return { label: "Moderate", badgeClass: "bg-blue-100 text-blue-800", desc: "Smoothed baseline (fluctuating month-to-month)" };
  }
  return { label: "Limited", badgeClass: "bg-amber-100 text-amber-800", desc: "Low correlation; smoothed baseline active" };
};

export const buildMedicineActionFindings = (row, options = {}) => {
  const isCho = options.isCho ?? true;
  const targetIsChoFacility = options.targetIsChoFacility ?? true;

  if (!row) {
    return {
      runout: { label: "—", subtext: "Select a medicine to view stock duration", severity: "normal" },
      action: {
        label: "—",
        subtext: "No action needed",
        type: "neutral",
        quantity: 0,
        isCho,
        targetIsChoFacility,
      },
      actionQuantity: 0,
      pace: { label: "—", subtext: "No dispensing data" },
    };
  }

  const currentStock = Number(row.stockQuantity ?? row.currentStock ?? 0);
  const threshold = Number(row.threshold ?? 0);
  const monthlyDemand = Number(row.nextMonthDemand ?? row.projectedDemand ?? 0);
  const slope = Number(row.slope ?? 0);
  const onOrderQuantity = Number(row.onOrderQuantity ?? 0);
  const historyCount = Array.isArray(row.historicalSeries) ? row.historicalSeries.length : 0;

  // 1. Estimated Runout (Stock Duration)
  let runoutLabel;
  let runoutSubtext;
  let runoutSeverity;

  if (currentStock === 0) {
    runoutLabel = "Out of Stock";
    runoutSubtext = onOrderQuantity > 0
      ? `${formatNumberForText(onOrderQuantity)} units on order`
      : "0 units available";
    runoutSeverity = "critical";
  } else if (monthlyDemand <= 0) {
    runoutLabel = "Sufficient Stock (> 6 mos)";
    runoutSubtext = "No recent demand";
    runoutSeverity = "normal";
  } else {
    const dailyDemand = monthlyDemand / 30;
    const daysLeft = Math.round(currentStock / dailyDemand);

    if (daysLeft <= 15) {
      runoutLabel = `~${daysLeft} Days Left`;
      runoutSubtext = "Runs out in ~2 weeks";
      runoutSeverity = "critical";
    } else if (daysLeft <= 30) {
      runoutLabel = `~${daysLeft} Days Left`;
      runoutSubtext = "Depletes within 1 month";
      runoutSeverity = "warning";
    } else if (daysLeft <= 75) {
      const mos = (daysLeft / 30).toFixed(1);
      runoutLabel = `~${daysLeft} Days (${mos} mos)`;
      runoutSubtext = "Healthy buffer";
      runoutSeverity = "normal";
    } else {
      const mos = (daysLeft / 30).toFixed(1);
      runoutLabel = `~${mos} Months Left`;
      runoutSubtext = "Above 2.5-mo buffer";
      runoutSeverity = "normal";
    }
  }

  // 2. Recommended Action
  // Only BHW initiates medicine requests in PRDS; CHO restocks own warehouse via Add Stock
  // when supplier deliveries arrive (outside system scope).
  let actionLabel;
  let actionSubtext;
  let actionType;
  let actionQuantity;

  const targetBuffer = Math.round(monthlyDemand * 2) + threshold;
  const shortage = targetBuffer - currentStock;

  if (row.circularRisk?.type === "expiry_risk") {
    const surplusToReturn = row.atRiskExpiryUnits > 0
      ? row.atRiskExpiryUnits
      : Math.max(0, currentStock - Math.round(monthlyDemand * 1.5));
    actionQuantity = surplusToReturn > 0 ? surplusToReturn : currentStock;

    if (isCho) {
      actionType = "dispense_fefo";
      actionLabel = `Dispense First (FEFO): ${actionQuantity} units`;
      actionSubtext = row.daysToNearestExpiry != null
        ? `Expires in ~${row.daysToNearestExpiry} days; release oldest batches`
        : "Release oldest batches before expiry";
    } else {
      actionType = "near_expiry_bhw";
      actionLabel = `Expiring Soon: ${actionQuantity} units`;
      actionSubtext = row.daysToNearestExpiry != null
        ? `Expires in ~${row.daysToNearestExpiry} days; dispense or return to CHO`
        : "Dispense locally or return excess to CHO";
    }
  } else if (currentStock === 0) {
    const rawQty = targetBuffer > 0 ? targetBuffer : Math.max(threshold, 100);
    const effectiveOnOrder = isCho && targetIsChoFacility ? 0 : onOrderQuantity;
    const netQty = Math.max(0, rawQty - effectiveOnOrder);

    if (isCho) {
      if (targetIsChoFacility) {
        actionType = "restock_urgent";
        actionLabel = `Urgent Restock: +${rawQty} units`;
        actionSubtext = "Add Stock once supplier delivers";
        actionQuantity = rawQty;
      } else if (netQty === 0 && effectiveOnOrder > 0) {
        actionType = "on_order";
        actionLabel = `On Order (+${formatNumberForText(effectiveOnOrder)} units)`;
        actionSubtext = "Pending BHW request covers need";
        actionQuantity = 0;
      } else {
        actionType = "station_urgent";
        actionLabel = `Center Out of Stock: +${netQty} units`;
        actionSubtext = effectiveOnOrder > 0
          ? `Awaiting BHW request (${formatNumberForText(effectiveOnOrder)} on order)`
          : "Awaiting BHW medicine request";
        actionQuantity = netQty;
      }
    } else if (netQty === 0 && effectiveOnOrder > 0) {
      actionType = "on_order";
      actionLabel = `On Order (+${formatNumberForText(effectiveOnOrder)} units)`;
      actionSubtext = "Covered by pending request";
      actionQuantity = 0;
    } else {
      actionType = "emergency";
      actionLabel = `Emergency Request: +${netQty} units`;
      actionSubtext = effectiveOnOrder > 0
        ? `Request from CHO (${formatNumberForText(effectiveOnOrder)} on order)`
        : "Request immediately from CHO";
      actionQuantity = netQty;
    }
  } else if (shortage > 0) {
    const effectiveOnOrder = isCho && targetIsChoFacility ? 0 : onOrderQuantity;
    const netQty = Math.max(0, shortage - effectiveOnOrder);

    if (isCho) {
      if (targetIsChoFacility) {
        actionType = "restock";
        actionLabel = `Restock +${shortage} units`;
        actionSubtext = "Add Stock when supplier delivers";
        actionQuantity = shortage;
      } else if (netQty === 0 && effectiveOnOrder > 0) {
        actionType = "on_order";
        actionLabel = `On Order (+${formatNumberForText(effectiveOnOrder)} units)`;
        actionSubtext = "Pending BHW request covers need";
        actionQuantity = 0;
      } else {
        actionType = "station_low";
        actionLabel = `Center Low: +${netQty} units`;
        actionSubtext = effectiveOnOrder > 0
          ? `Awaiting BHW request (${formatNumberForText(effectiveOnOrder)} on order)`
          : "BHW requests when restock is needed";
        actionQuantity = netQty;
      }
    } else if (netQty === 0 && effectiveOnOrder > 0) {
      actionType = "on_order";
      actionLabel = `On Order (+${formatNumberForText(effectiveOnOrder)} units)`;
      actionSubtext = "Covered by pending request";
      actionQuantity = 0;
    } else {
      actionType = "reorder";
      actionLabel = `Request +${netQty} units`;
      actionSubtext = effectiveOnOrder > 0
        ? `Covers 2-month need + safe limit (${formatNumberForText(effectiveOnOrder)} already on order)`
        : "Covers 2-month need + safe limit";
      actionQuantity = netQty;
    }
  } else if (currentStock > (monthlyDemand * 3 + threshold) && monthlyDemand > 0) {
    const surplus = currentStock - (monthlyDemand * 2 + threshold);
    actionLabel = `Surplus: +${surplus} units`;
    actionSubtext = isCho
      ? "Sufficient supply; pause restocking"
      : "Hold new requests; stock is sufficient";
    actionType = "surplus";
    actionQuantity = surplus;
  } else if (!(isCho && targetIsChoFacility) && onOrderQuantity > 0) {
    actionLabel = `On Order (+${formatNumberForText(onOrderQuantity)} units)`;
    actionSubtext = isCho
      ? "Pending BHW request in progress; stock covers need"
      : "In transit; current stock covers need";
    actionType = "on_order";
    actionQuantity = 0;
  } else {
    actionLabel = isCho ? "No Restock Needed" : "No Request Needed";
    actionSubtext = "Covers upcoming need";
    actionType = "neutral";
    actionQuantity = 0;
  }

  // 3. Usage Pace
  let paceLabel;
  let paceSubtext;
  const forecastMode = row.forecastMode;

  if (forecastMode === "dormant" || forecastMode === "intermittent_dormant") {
    paceLabel = "Inactive (0/mo)";
    paceSubtext = "No recent dispensing";
  } else if (forecastMode === "intermittent") {
    paceLabel = `Sporadic (~${monthlyDemand}/mo)`;
    paceSubtext = "Irregular monthly use";
  } else if (forecastMode === "ses_spike_filtered") {
    paceLabel = `Steady (~${monthlyDemand}/mo)`;
    paceSubtext = "One-time spike filtered";
  } else if (historyCount < 2) {
    paceLabel = monthlyDemand > 0 ? `Steady (~${monthlyDemand}/mo)` : "No Recent Use";
    paceSubtext = "Needs 2+ months for trend";
  } else if (slope > 0.5) {
    paceLabel = `Rising (+${Math.abs(slope).toFixed(1)}/mo)`;
    paceSubtext = "Increasing monthly use";
  } else if (slope < -0.5) {
    paceLabel = `Falling (-${Math.abs(slope).toFixed(1)}/mo)`;
    paceSubtext = "Decreasing monthly use";
  } else if (forecastMode === "ses_level") {
    paceLabel = `Steady (~${monthlyDemand}/mo)`;
    paceSubtext = "Variable monthly use";
  } else {
    paceLabel = `Steady (±0.0/mo)`;
    paceSubtext = "Consistent monthly use";
  }

  return {
    runout: { label: runoutLabel, subtext: runoutSubtext, severity: runoutSeverity },
    action: {
      label: actionLabel,
      subtext: actionSubtext,
      type: actionType,
      quantity: actionQuantity,
      isCho,
      targetIsChoFacility,
    },
    actionQuantity,
    pace: { label: paceLabel, subtext: paceSubtext },
  };
};

export const buildFacilityStockComparison = ({
  medicineId,
  dispensingRows = [],
  inventoryRows = [],
  thresholdRows = [],
  facilities = [],
  excludeCho = false,
  referenceDate = null,
} = {}) => {
  if (!medicineId) return [];

  const now = referenceDate || new Date();
  const facilityObjMap = new Map((facilities || []).map((f) => [f.id, f]));
  const facilityMap = new Map((facilities || []).map((f) => [f.id, f.facility_name]));
  const relevantFacilityIds = new Set();

  // Single pass per input array instead of O(F * (D + I + T)) nested filters
  const invByFac = new Map();
  const maxThreshByFac = new Map();
  for (let i = 0; i < inventoryRows.length; i++) {
    const r = inventoryRows[i];
    if (r.medicine_id !== medicineId || !r.facility_id) continue;
    if (excludeCho && isChoFacility(facilityObjMap.get(r.facility_id) || r.facility_id)) continue;
    relevantFacilityIds.add(r.facility_id);
    const th = Number(r.threshold || 0);
    if (th > (maxThreshByFac.get(r.facility_id) || 0)) {
      maxThreshByFac.set(r.facility_id, th);
    }
    if (!isInventoryBatchExpired(r, now)) {
      invByFac.set(r.facility_id, (invByFac.get(r.facility_id) || 0) + Number(r.quantity || 0));
    }
  }

  const dispByFac = new Map();
  for (let i = 0; i < dispensingRows.length; i++) {
    const r = dispensingRows[i];
    if (r.medicine_id !== medicineId || !r.facility_id) continue;
    if (excludeCho && isChoFacility(facilityObjMap.get(r.facility_id) || r.facility_id)) continue;
    relevantFacilityIds.add(r.facility_id);
    let bucket = dispByFac.get(r.facility_id);
    if (!bucket) {
      bucket = [];
      dispByFac.set(r.facility_id, bucket);
    }
    bucket.push(r);
  }

  const explicitThreshByFac = new Map();
  for (let i = 0; i < (thresholdRows || []).length; i++) {
    const t = thresholdRows[i];
    if (t.medicine_id === medicineId && t.facility_id) {
      explicitThreshByFac.set(t.facility_id, Number(t.threshold || 0));
    }
  }

  return Array.from(relevantFacilityIds).map((facId) => {
    const facName = facilityMap.get(facId) || "Barangay Station";
    const facInventory = invByFac.get(facId) || 0;
    const facThreshold = explicitThreshByFac.has(facId)
      ? explicitThreshByFac.get(facId)
      : (maxThreshByFac.get(facId) || 0);

    const facDispensingSeries = getSeriesFromSlice(
      dispByFac.get(facId) || [],
      "month",
      "total_dispensed",
      { fillGaps: true, referenceDate }
    );

    const trajectory = forecastDemandTrajectory(facDispensingSeries, { horizon: 1 });
    const monthlyDemand = trajectory.nextMonthDemand;

    const targetStock = Math.round(monthlyDemand * 2) + facThreshold;
    const netBalance = facInventory - targetStock;
    const coverageMonths = monthlyDemand > 0 ? roundMetric(facInventory / monthlyDemand) : null;

    let status = "optimal";
    if (facInventory === 0 || netBalance < 0 || (coverageMonths !== null && coverageMonths < 1.0)) {
      status = "deficit";
    } else if (coverageMonths !== null && coverageMonths > 2.5) {
      status = "surplus";
    }

    return {
      facilityId: facId,
      facilityName: facName,
      currentStock: facInventory,
      threshold: facThreshold,
      monthlyDemand,
      coverageMonths,
      netBalance,
      status,
      deficitUnits: netBalance < 0 ? Math.abs(netBalance) : 0,
      surplusUnits: netBalance > 0 ? netBalance : 0,
      safeBufferTarget: targetStock,
    };
  }).sort((a, b) => a.netBalance - b.netBalance);
};

export const buildFacilityRedistributionComparison = buildFacilityStockComparison;

export const buildInventoryCoverageRows = ({
  forecastRows = [],
  inventoryRows = [],
  thresholdRows = [],
  dispensingRows = [],
  medicines = [],
  _preindexed = null,
} = {}) => {
  const referenceNow = new Date();
  const medCatalogMap = _preindexed?.medCatalogMap || toMedicineCatalogMap(medicines);
  let fcByMed;
  let invByMed;
  let threshByMed;
  let dispByMed;
  let medicineIds;

  if (_preindexed) {
    ({ fcByMed, invByMed, threshByMed, dispByMed } = _preindexed);
    const covIdSet = new Set();
    for (const id of fcByMed.keys()) covIdSet.add(id);
    for (const id of invByMed.keys()) covIdSet.add(id);
    for (const id of threshByMed.keys()) covIdSet.add(id);
    medicineIds = Array.from(covIdSet);
  } else {
    const idSet = new Set();
    fcByMed = groupRowsByMedicineId(forecastRows, idSet);
    invByMed = groupRowsByMedicineId(inventoryRows, idSet);
    threshByMed = groupRowsByMedicineId(thresholdRows, idSet);
    dispByMed = groupRowsByMedicineId(dispensingRows, null);
    medicineIds = Array.from(idSet);
  }

  return medicineIds
    .map((medicineId) => {
      const fcSlice = fcByMed.get(medicineId) || [];
      const invSlice = invByMed.get(medicineId) || [];
      const dispSlice = dispByMed.get(medicineId) || [];
      const threshSlice = threshByMed.get(medicineId) || [];

      const medicine = getMedicineForId(medicineId, fcSlice, invSlice, dispSlice, medCatalogMap);
      const inventory = summarizeInventorySlice(invSlice, threshSlice, referenceNow);
      const projectedDemand = getLatestForecastFromSlice(fcSlice);
      const coverageMonths = projectedDemand > 0 ? roundMetric(inventory.quantity / projectedDemand) : null;
      const risk = getInventoryRisk({
        coverageMonths,
        quantity: inventory.quantity,
        threshold: inventory.threshold,
      });

      return {
        brandName: medicine?.brand_name || "",
        coverageMonths,
        currentStock: inventory.quantity,
        dosage: medicine?.dosage || "",
        genericName: medicine?.generic_name || medicine?.name || (medicineId ? `Medicine (${String(medicineId).slice(0, 8)})` : "Medicine"),
        medicineId,
        projectedDemand,
        risk,
        threshold: inventory.threshold,
        unitOfMeasure: medicine?.unit_of_measure || "unit",
      };
    })
    .sort((first, second) => riskRank[first.risk.label] - riskRank[second.risk.label]);
};

export const getInventoryRisk = ({ coverageMonths, quantity, threshold }) => {
  const stock = Number(quantity || 0);
  const safety = Number(threshold || 0);
  const coverage = Number(coverageMonths);

  if (stock === 0 || stock <= Math.max(1, Math.floor(safety * 0.25))) {
    return riskMeta.Critical;
  }

  if (stock <= safety || (Number.isFinite(coverage) && coverage < 1)) {
    return riskMeta.Low;
  }

  if (stock <= safety * 1.5 || (Number.isFinite(coverage) && coverage < 2)) {
    return riskMeta.Watch;
  }

  return riskMeta.Stable;
};

export const buildForecastAnalytics = ({
  dispensingRows = [],
  forecastRows = [],
  inventoryRows = [],
  thresholdRows = [],
  pendingRequestRows = [],
  programRows = [],
  medicines = [],
  facilities = [],
  monthWindow = 6,
  isCho = true,
  targetIsChoFacility = true,
  referenceDate = null,
} = {}) => {
  const idSet = new Set();
  const dispByMed = groupRowsByMedicineId(dispensingRows, idSet);
  const fcByMed = groupRowsByMedicineId(forecastRows, idSet);
  const invByMed = groupRowsByMedicineId(inventoryRows, idSet);
  const threshByMed = groupRowsByMedicineId(thresholdRows, idSet);
  const reqByMed = groupRowsByMedicineId(pendingRequestRows, idSet);
  const progByMed = groupRowsByMedicineId(programRows, null);
  const medCatalogMap = toMedicineCatalogMap(medicines);

  const preindexed = {
    dispByMed,
    fcByMed,
    invByMed,
    threshByMed,
    reqByMed,
    progByMed,
    medCatalogMap,
    medicineIds: Array.from(idSet),
  };

  const monthlyRows = buildMonthlyConsumptionRows({ dispensingRows, forecastRows });
  const coverageRows = buildInventoryCoverageRows({
    forecastRows,
    inventoryRows,
    thresholdRows,
    dispensingRows,
    medicines,
    _preindexed: preindexed,
  });
  const trendRows = buildMedicineTrendRows({
    dispensingRows,
    forecastRows,
    inventoryRows,
    thresholdRows,
    pendingRequestRows,
    programRows,
    medicines,
    facilities,
    monthWindow,
    isCho,
    targetIsChoFacility,
    referenceDate,
    _preindexed: preindexed,
  });
  const trendingMedicines = [...trendRows].sort((first, second) => {
    if (second.forecastSlope !== first.forecastSlope) {
      return second.forecastSlope - first.forecastSlope;
    }
    return second.projectedDemand - first.projectedDemand;
  });
  const forecastTotal = forecastRows.reduce(
    (sum, row) => sum + Number(row.predicted_quantity || 0),
    0
  );
  const riskRows = coverageRows.filter((row) => row.risk.label !== "Enough Stock");
  const increasingCount = trendRows.filter((row) => row.direction === "Increasing" || row.slope > 0).length;
  const decliningCount = trendRows.filter((row) => row.direction === "Declining" || row.slope < 0).length;
  const regression = calculateLinearRegression(monthlyRows.map((row) => row.forecasted));
  const interpretation = buildForecastInterpretation({
    decliningCount,
    forecastTotal,
    increasingCount,
    monthlyRows,
    riskRows,
  });

  const horizonMonths = Number(monthWindow) || 6;
  const totalProjectedDemand = trendRows.reduce((sum, row) => {
    if (row.horizonProjectedDemand != null) {
      return sum + Number(row.horizonProjectedDemand || 0);
    }
    const perMonth = row.nextMonthDemand || row.projectedDemand || 0;
    return sum + perMonth * horizonMonths;
  }, 0);

  const stockoutRiskCount = trendRows.filter((row) => row.circularRisk?.type === "stockout").length;
  const stockoutRiskPercent = trendRows.length > 0 ? Math.round((stockoutRiskCount / trendRows.length) * 100) : 0;

  const validR2Rows = trendRows.filter((row) => Number.isFinite(row.rSquared) && row.rSquared > 0);
  const avgRSquared = validR2Rows.length > 0
    ? roundMetric(validR2Rows.reduce((sum, r) => sum + r.rSquared, 0) / validR2Rows.length)
    : 0;

  const validAccuracyRows = trendRows.filter((row) => row.forecastAccuracy != null);
  const avgForecastAccuracy = validAccuracyRows.length > 0
    ? Math.round(validAccuracyRows.reduce((sum, r) => sum + r.forecastAccuracy, 0) / validAccuracyRows.length)
    : null;

  return {
    avgForecastAccuracy,
    avgRSquared,
    coverageRows,
    decliningCount,
    forecastTotal,
    increasingCount,
    interpretation,
    monthlyRows,
    regression,
    riskRows,
    stockoutRiskCount,
    stockoutRiskPercent,
    totalProjectedDemand,
    trendingMedicines,
    trendRows,
    uniqueMedicineCount: trendRows.length,
  };
};

export const buildForecastInterpretation = ({
  decliningCount = 0,
  forecastTotal = 0,
  increasingCount = 0,
  monthlyRows = [],
  riskRows = [],
} = {}) => {
  const recordsUsed = monthlyRows.filter((row) => Number(row.historical || 0) > 0 || Number(row.forecasted || 0) > 0).length;

  if (recordsUsed < 2) {
    return {
      sentence: "There are not enough records yet to estimate next month clearly.",
      details: `${recordsUsed} month${recordsUsed === 1 ? "" : "s"} with use or forecast records.`,
    };
  }

  if (riskRows.length > 0) {
    return {
      sentence: "Some medicines may need stock review before the next month.",
      details: `${riskRows.length} medicine${riskRows.length === 1 ? "" : "s"} need attention from ${formatNumberForText(forecastTotal)} expected units.`,
    };
  }

  if (increasingCount > 0) {
    return {
      sentence: "Medicine use is increasing. Review if current stock is enough for next month.",
      details: `${increasingCount} medicine${increasingCount === 1 ? "" : "s"} show increasing use.`,
    };
  }

  if (decliningCount > 0) {
    return {
      sentence: "Medicine use is decreasing. Restocking may be lower unless requests increase.",
      details: `${decliningCount} medicine${decliningCount === 1 ? "" : "s"} show lower expected use.`,
    };
  }

  return {
    sentence: "Medicine use is stable. Current stock appears enough based on recent records.",
    details: `${formatNumberForText(forecastTotal)} expected units across the selected records.`,
  };
};

const riskMeta = {
  Critical: {
    badgeClass: "bg-[#faedf0] text-[#D9826B] border border-[#D9826B]/25",
    barClass: "bg-[#D9826B]",
    label: "Critical",
    textClass: "text-[#D9826B]",
  },
  Low: {
    badgeClass: "bg-[#fdf3e9] text-[#965315] border border-[#dc8939]/25",
    barClass: "bg-[#dc8939]",
    label: "Low Stock",
    textClass: "text-[#965315]",
  },
  Stable: {
    badgeClass: "bg-[#E8F5F1] text-[#2D7A5D] border border-[#4C9F80]/25",
    barClass: "bg-[#4C9F80]",
    label: "Enough Stock",
    textClass: "text-[#2D7A5D]",
  },
  Watch: {
    badgeClass: "bg-[#fefce8] text-[#716006] border border-[#f3f029]/60",
    barClass: "bg-[#f3f029]",
    label: "Monitor Stock",
    textClass: "text-[#716006]",
  },
};

const riskRank = {
  Critical: 0,
  "Low Stock": 1,
  "Monitor Stock": 2,
  "Enough Stock": 3,
};

const groupRowsByMonth = (rows, dateKey, quantityKey) => {
  return rows.reduce((summary, row) => {
    const key = getMonthKey(row?.[dateKey]);

    if (!key) {
      return summary;
    }

    summary[key] = (summary[key] || 0) + Number(row?.[quantityKey] || 0);
    return summary;
  }, {});
};

const fillMissingMonths = (series = [], options = {}) => {
  if (!Array.isArray(series) || series.length === 0) {
    return [];
  }

  let result = series.map((pt) => ({ ...pt }));
  const parsedRef = options.referenceDate
    ? (options.referenceDate instanceof Date ? options.referenceDate : new Date(options.referenceDate))
    : null;
  const hasValidRef = parsedRef && !Number.isNaN(parsedRef.getTime());

  if (options.fillGaps !== false && (result.length >= 2 || hasValidRef)) {
    const startParts = String(result[0].key || "").split("-");
    let endKey = String(result[result.length - 1].key || "");

    if (hasValidRef) {
      const prevClosed = new Date(parsedRef.getFullYear(), parsedRef.getMonth() - 1, 1);
      const prevClosedKey = `${prevClosed.getFullYear()}-${String(prevClosed.getMonth() + 1).padStart(2, "0")}`;
      if (prevClosedKey > endKey) {
        endKey = prevClosedKey;
      }
    }

    const endParts = endKey.split("-");
    const startY = parseInt(startParts[0], 10);
    const startM = parseInt(startParts[1], 10);
    const endY = parseInt(endParts[0], 10);
    const endM = parseInt(endParts[1], 10);

    if (
      Number.isFinite(startY) &&
      Number.isFinite(startM) &&
      Number.isFinite(endY) &&
      Number.isFinite(endM)
    ) {
      const valueByKey = new Map(result.map((pt) => [pt.key, Number(pt.value || 0)]));
      const dense = [];
      let curY = startY;
      let curM = startM;
      let steps = 0;

      while ((curY < endY || (curY === endY && curM <= endM)) && steps < 120) {
        const key = `${curY}-${String(curM).padStart(2, "0")}`;
        dense.push({ key, value: valueByKey.get(key) ?? 0 });
        curM += 1;
        if (curM > 12) {
          curM = 1;
          curY += 1;
        }
        steps += 1;
      }

      if (dense.length > 0) {
        result = dense;
      }
    }
  }

  if (hasValidRef && result.length >= 1) {
    const refYear = parsedRef.getFullYear();
    const refMonthIndex = parsedRef.getMonth();
    const refKey = `${refYear}-${String(refMonthIndex + 1).padStart(2, "0")}`;
    const dayOfMonth = parsedRef.getDate();
    const daysInMonth = new Date(refYear, refMonthIndex + 1, 0).getDate();
    const lastIdx = result.length - 1;

    if (result[lastIdx].key === refKey && dayOfMonth < daysInMonth) {
      const rawVal = Number(result[lastIdx].value || 0);
      const priorValues = result.slice(0, -1).map((pt) => Number(pt.value || 0));
      const prevAvg = priorValues.length > 0
        ? priorValues.reduce((sum, v) => sum + v, 0) / priorValues.length
        : 0;
      const proRatedRaw = Math.round(rawVal * (daysInMonth / Math.max(1, dayOfMonth)));
      const cappedVal = prevAvg > 0
        ? Math.min(proRatedRaw, Math.round(prevAvg * 1.5))
        : Math.min(proRatedRaw, rawVal * 3);

      result[lastIdx] = {
        ...result[lastIdx],
        value: Math.max(rawVal, cappedVal),
        rawValue: rawVal,
        isPartialMonth: true,
      };
    }
  }

  return result;
};

function isInventoryBatchExpired(row, referenceDate = new Date()) {
  const statusUpper = String(row?.status || "").toUpperCase();
  if (statusUpper === "EXPIRED" || statusUpper === "DISPOSED" || statusUpper === "RETURNED") {
    return true;
  }

  if (row?.expiration_date) {
    const expDate = new Date(row.expiration_date);
    if (!Number.isNaN(expDate.getTime())) {
      const daysUntil = Math.round((expDate - referenceDate) / (1000 * 60 * 60 * 24));
      if (daysUntil <= 0) {
        return true;
      }
    }
  }

  return false;
}

export const getMedicineForId = (
  medicineId,
  forecastRows = [],
  inventoryRows = [],
  dispensingRows = [],
  medicines = []
) => {
  if (!medicineId) return null;

  // 1. Direct medicines catalog lookup (Map or Array)
  if (medicines instanceof Map) {
    const direct = medicines.get(medicineId);
    if (direct) return direct;
  } else if (Array.isArray(medicines) && medicines.length > 0) {
    const direct = medicines.find(
      (m) => m && (m.id === medicineId || m.medicine_id === medicineId)
    );
    if (direct) return direct;
  }

  const sources = [forecastRows, inventoryRows, dispensingRows];

  // 2. Check candidate rows for embedded medicine object without concatenating arrays
  for (let s = 0; s < sources.length; s++) {
    const list = sources[s];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const candidate = list[i];
      if (!candidate || candidate.medicine_id !== medicineId) continue;
      if (candidate.medicine && (candidate.medicine.generic_name || candidate.medicine.name)) {
        return candidate.medicine;
      }
    }
  }

  // 3. Check candidate rows for top-level medicine attributes
  for (let s = 0; s < sources.length; s++) {
    const list = sources[s];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const candidate = list[i];
      if (!candidate || candidate.medicine_id !== medicineId) continue;
      if (candidate.generic_name || candidate.medicine_name) {
        return {
          id: medicineId,
          generic_name: candidate.generic_name || candidate.medicine_name,
          brand_name: candidate.brand_name || "",
          dosage: candidate.dosage || "",
          unit_of_measure: candidate.unit_of_measure || "unit",
          categories: candidate.categories || candidate.category || "General",
        };
      }
    }
  }

  return null;
};

const getTrendDirection = (slope) => {
  if (slope > 0.5) {
    return "Increasing";
  }

  if (slope < -0.5) {
    return "Declining";
  }

  return "Flat";
};

const getMonthKey = (value) => {
  if (!value) {
    return "";
  }

  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value.trim());
    if (match) {
      return `${match[1]}-${match[2]}`;
    }
  }

  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};

const formatMonthLabel = (monthKey) => {
  const date = new Date(`${monthKey}-01T00:00:00`);
  return Number.isNaN(date.getTime()) ? monthKey : monthFormatter.format(date);
};

const roundMetric = (value) => {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.round(value * 100) / 100;
};

const formatNumberForText = (value) => Number(value || 0).toLocaleString();

/**
 * Maps inventory metrics onto 3 unified UI stock statuses:
 * "Out of Stock", "Low Stock", or "Good Stock".
 */
export const getSimpleStockStatus = (row = {}) => {
  const stock = Number(row?.stockQuantity ?? row?.currentStock ?? 0);
  const threshold = Number(row?.threshold ?? 0);
  const coverage = row?.coverageMonths;

  if (stock === 0) {
    return {
      key: "out",
      label: "Out of Stock",
      badgeClass: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/30",
    };
  }

  if ((coverage != null && coverage < 1.0) || (threshold > 0 && stock <= threshold)) {
    return {
      key: "low",
      label: "Low Stock",
      badgeClass: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/30",
    };
  }

  return {
    key: "good",
    label: "Good Stock",
    badgeClass: "bg-[#E8F5F1] text-[#2D7A5D] border border-[#4C9F80]/30",
  };
};

/**
 * Simplifies raw action findings into 4 consistent, plain-language UI actions:
 * Restock/Request (+X), Use Soon (X), On Order (+X), or Sufficient.
 */
export const formatSimpleForecastAction = (findings = {}) => {
  const action = findings?.action || {};
  const type = action.type || "neutral";
  const qty = Number(action.quantity ?? findings?.actionQuantity ?? 0);
  const qtyText = qty > 0 ? formatNumberForText(qty) : "";

  if (type === "restock_urgent" || type === "restock") {
    return {
      label: qtyText ? `Restock +${qtyText}` : "Restock",
      subtext: "Add stock when supplier delivers",
      tone: type === "restock_urgent" ? "critical" : "action",
    };
  }

  if (type === "station_urgent" || type === "station_low") {
    return {
      label: qtyText ? `Needs +${qtyText}` : "Needs Stock",
      subtext: action.subtext || "Awaiting center request",
      tone: type === "station_urgent" ? "critical" : "warning",
    };
  }

  if (type === "emergency" || type === "reorder") {
    return {
      label: qtyText ? `Request +${qtyText}` : "Request",
      subtext: action.subtext || "Request from CHO",
      tone: type === "emergency" ? "critical" : "action",
    };
  }

  if (type === "dispense_fefo" || type === "near_expiry_bhw") {
    return {
      label: qtyText ? `Use Soon (${qtyText})` : "Use Soon",
      subtext: action.subtext || "Use oldest stock before expiry",
      tone: "warning",
    };
  }

  if (type === "return") {
    return {
      label: qtyText ? `Return (${qtyText})` : "Return",
      subtext: action.subtext || "Return excess to CHO",
      tone: "warning",
    };
  }

  if (type === "on_order") {
    return {
      label: action.label || "On Order",
      subtext: action.subtext || "Pending request covers need",
      tone: "info",
    };
  }

  return {
    label: "Sufficient",
    subtext: "Covers upcoming need",
    tone: "neutral",
  };
};

/**
 * Simplifies usage pace labels to Rising, Falling, Steady, or No Recent Use.
 */
export const formatSimpleUsageTrend = (pace = {}) => {
  const label = String(pace?.label || "—");
  const subtext = String(pace?.subtext || "Consistent monthly use");

  if (label.startsWith("Inactive")) {
    return { label: "No Recent Use", subtext: "No dispensing in recent months" };
  }

  if (label.startsWith("Sporadic")) {
    return { label: label.replace(/^Sporadic/, "Steady"), subtext: "Irregular monthly use" };
  }

  return { label, subtext };
};
