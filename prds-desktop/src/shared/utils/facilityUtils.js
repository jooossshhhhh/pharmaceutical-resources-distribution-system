import { formatFacilityType, formatStatus } from "./facilityFormat.js";

export const formatDateTime = (date) => {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
};

export const formatDate = (dateString) => {
  if (!dateString) {
    return "-";
  }

  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(dateString));
};

export const formatNumber = (value) => {
  return new Intl.NumberFormat("en-US").format(Number(value || 0));
};

export const formatCurrency = (value) => {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
};

export const getStockStatus = (item) => {
  const quantity = Number(item.quantity || 0);
  const threshold = Number(item.threshold || 0);

  if (quantity === 0 || quantity <= Math.max(1, Math.floor(threshold * 0.25))) {
    return "CRITICAL";
  }

  if (quantity <= threshold) {
    return "LOW";
  }

  if (quantity <= threshold * 1.5) {
    return "WATCH";
  }

  return "HEALTHY";
};

export const getStockPercent = (item) => {
  const quantity = Number(item.quantity || 0);
  const threshold = Number(item.threshold || 1);
  const target = Math.max(threshold * 2, quantity, 1);

  return Math.max(3, Math.min(100, Math.round((quantity / target) * 100)));
};

export const getHealthMeta = (health) => {
  const meta = {
    HEALTHY: {
      label: "Healthy",
      barClass: "bg-[#4C9F80]",
      badgeClass: "bg-[#E2F3EC] text-[#226048] border border-[#4C9F80]/20",
      iconClass: "bg-[#E2F3EC] text-[#226048]",
      topBorderClass: "border-t-[#4C9F80]",
    },
    WATCH: {
      label: "Warning",
      barClass: "bg-[#34769B]",
      badgeClass: "bg-[#E3EEF5] text-[#1F4A66] border border-[#34769B]/25",
      iconClass: "bg-[#E3EEF5] text-[#1F4A66]",
      topBorderClass: "border-t-[#34769B]",
    },
    LOW: {
      label: "Low Stock",
      barClass: "bg-[#D9826B]",
      badgeClass: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/25",
      iconClass: "bg-[#FBE9E3] text-[#8F3F2B]",
      topBorderClass: "border-t-[#D9826B]",
    },
    CRITICAL: {
      label: "Critical",
      barClass: "bg-[#D9826B]",
      badgeClass: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/30",
      iconClass: "bg-[#FBE9E3] text-[#8F3F2B]",
      topBorderClass: "border-t-[#D9826B]",
    },
    NO_DATA: {
      label: "No stock data",
      barClass: "bg-[#CFDDE0]",
      badgeClass: "bg-[#E5EFF1] text-[#5B7077]",
      iconClass: "bg-[#E5EFF1] text-[#5B7077]",
      topBorderClass: "border-t-[#CFDDE0]",
    },
  };

  return meta[health] || meta.WATCH;
};

export const getExpiryMeta = (expirationDate) => {
  if (!expirationDate) {
    return null;
  }

  const days = Math.ceil((new Date(expirationDate).getTime() - Date.now()) / 86400000);

  if (days < 0) {
    return { label: "Expired", badgeClass: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/30" };
  }

  if (days <= 30) {
    return {
      label: days === 0 ? "Expires today" : `Exp. in ${days}d`,
      badgeClass: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/25",
    };
  }

  if (days <= 90) {
    return { label: `Exp. in ${days}d`, badgeClass: "bg-[#E3EEF5] text-[#1F4A66] border border-[#34769B]/25" };
  }

  return null;
};

export const getMedicineName = (item) => {
  const genericName = item.medicine?.generic_name || "Medicine";
  const dosage = item.medicine?.dosage ? ` ${item.medicine.dosage}` : "";

  return `${genericName}${dosage}`.trim();
};

export const requestStatusMeta = {
  PENDING: "bg-[#FBE9E3] text-[#8F3F2B]",
  APPROVED: "bg-[#E2F3EC] text-[#226048]",
  COMPLETED: "bg-[#E2F3EC] text-[#226048]",
  REJECTED: "bg-[#FBE9E3] text-[#8F3F2B]",
};

export const getRequestStatusMeta = (status) => {
  return {
    label: formatStatus(status),
    badgeClass: requestStatusMeta[status] || "bg-neutral-100 text-neutral-600",
  };
};

export const buildFacilityView = (facility, related) => {
  const inventoryRows = related.inventory.filter((item) => item.facility_id === facility.id);
  const requestRows = related.requests.filter((request) => request.facility_id === facility.id);
  const patientCount = related.patients.filter((patient) => patient.facility_id === facility.id).length;
  const forecastRows = related.forecasts.filter((forecast) => forecast.facility_id === facility.id);

  const stockCounts = inventoryRows.reduce(
    (counts, item) => {
      const status = getStockStatus(item);
      counts[status] += 1;
      counts.totalQuantity += Number(item.quantity || 0);
      counts.totalValue += Number(item.quantity || 0) * Number(item.medicine?.unit_cost || 0);
      return counts;
    },
    { HEALTHY: 0, WATCH: 0, LOW: 0, CRITICAL: 0, totalQuantity: 0, totalValue: 0 }
  );

  const healthPercent =
    inventoryRows.length === 0
      ? null
      : Math.round(
          inventoryRows.reduce((sum, item) => sum + getStockPercent(item), 0) /
            inventoryRows.length
        );

  const stockHealth =
    inventoryRows.length === 0
      ? "NO_DATA"
      : stockCounts.CRITICAL > 0
        ? "CRITICAL"
        : stockCounts.LOW > 0
          ? "LOW"
          : healthPercent < 60
            ? "WATCH"
            : "HEALTHY";

  const completedRequests = requestRows.filter(
    (request) => request.status === "COMPLETED" || request.status === "APPROVED"
  ).length;
  const pendingRequests = requestRows.filter((request) => request.status === "PENDING").length;
  const distributionRate =
    requestRows.length === 0 ? 0 : Math.round((completedRequests / requestRows.length) * 100);
  const forecastTotal = forecastRows.reduce(
    (sum, forecast) => sum + Number(forecast.predicted_quantity || 0),
    0
  );

  return {
    ...facility,
    inventoryRows,
    requestRows,
    patientCount,
    forecastRows,
    stockCounts,
    healthPercent,
    stockHealth,
    distributionRate,
    pendingRequests,
    forecastTotal,
  };
};

export const filterFacilities = (facilities, { searchTerm = "", stockFilter = "ALL" } = {}) => {
  const normalizedSearch = searchTerm.trim().toLowerCase();

  return facilities.filter((facility) => {
    const healthMeta = getHealthMeta(facility.stockHealth);
    const searchableText = [
      facility.facility_name,
      facility.facility_code,
      facility.address,
      formatFacilityType(facility.facility_type),
      formatStatus(facility.status),
      healthMeta.label,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesSearch = !normalizedSearch || searchableText.includes(normalizedSearch);
    const matchesStock = stockFilter === "ALL" || facility.stockHealth === stockFilter;

    return matchesSearch && matchesStock;
  });
};

export const sortFacilities = (facilities, sortDirection = "ASC") => {
  return [...facilities].sort((firstFacility, secondFacility) => {
    const comparison = firstFacility.facility_name.localeCompare(
      secondFacility.facility_name,
      undefined,
      { sensitivity: "base" }
    );

    return sortDirection === "ASC" ? comparison : -comparison;
  });
};

export const isChoFacility = (facility) => {
  if (!facility) return false;
  if (typeof facility === "string") {
    const lower = facility.toLowerCase();
    const upper = facility.toUpperCase();
    return (
      upper === "CHO" ||
      upper === "CHO-NAGA" ||
      upper === "0B7E2EAA-1072-4FB1-8E14-D6FB46097AAD" ||
      lower.includes("city health office") ||
      lower.includes("central health office") ||
      lower.includes("cho naga")
    );
  }
  const id = String(facility.id || "").toUpperCase();
  const code = (facility.facility_code || "").toUpperCase();
  const type = (facility.facility_type || "").toUpperCase();
  const name = (facility.facility_name || "").toLowerCase();
  return (
    id === "0B7E2EAA-1072-4FB1-8E14-D6FB46097AAD" ||
    code === "CHO-NAGA" ||
    code === "CHO" ||
    type === "CHO" ||
    type === "MAIN_HEALTH_CENTER" ||
    name.includes("city health office") ||
    name.includes("central health office") ||
    name.includes("cho naga")
  );
};

export const isPaperBasedFacility = (facility) => {
  if (!facility || isChoFacility(facility)) return false;
  return (
    facility.connectivity_mode === "PAPER_BASED" ||
    facility.connectivityMode === "PAPER_BASED" ||
    facility.is_offline === true
  );
};

export const formatFacilityConnectivity = (facility) => {
  const isPaper = isPaperBasedFacility(facility);
  return {
    isPaper,
    mode: isPaper ? "PAPER_BASED" : "ONLINE_SYSTEM",
    label: isPaper ? "Paper-Based (Offline)" : "System-Connected",
    fullLabel: isPaper
      ? "Paper-Based / Offline (No PC / Internet)"
      : "System-Connected (PC & Internet)",
    shortLabel: isPaper ? "Paper-Based" : "System-Connected",
    badgeClass: isPaper
      ? "bg-amber-50 text-amber-800 border border-amber-200/80"
      : "bg-emerald-50 text-emerald-800 border border-emerald-200/80",
    iconClass: isPaper ? "text-amber-600" : "text-emerald-600",
    description: isPaper
      ? "Lacks dedicated PC / internet connection. Maintains physical logbooks and paper RIS; supplies and patient dispensing are reconciled monthly with CHO."
      : "Full online access with PC & internet. Directly encodes real-time requisitions and walk-in patient dispensing in PRDS.",
  };
};

export const getMonthlyReconciliationKey = (facilityId, year, month) => {
  if (!facilityId) return null;
  const y = Number(year) || new Date().getFullYear();
  const m = String(Number(month) || new Date().getMonth() + 1).padStart(2, "0");
  return `${facilityId}:${y}-${m}`;
};

export const getMonthlyReconciliationMap = () => {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem("prds_snapshot_stock_reconciliations");
    if (raw) return JSON.parse(raw);
  } catch {
    // Storage unavailable or corrupt JSON — return empty map.
  }
  return {};
};

export const recordMonthlyReconciliation = ({
  facilityId,
  facilityName,
  year,
  month,
  itemCount = 0,
}) => {
  if (!facilityId || typeof localStorage === "undefined") return;
  try {
    const map = getMonthlyReconciliationMap();
    const key = getMonthlyReconciliationKey(facilityId, year, month);
    map[key] = {
      facilityId,
      facilityName,
      year: Number(year) || new Date().getFullYear(),
      month: Number(month) || new Date().getMonth() + 1,
      reconciledAt: new Date().toISOString(),
      itemCount,
    };
    localStorage.setItem("prds_snapshot_stock_reconciliations", JSON.stringify(map));
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("prds:reconciliation-changed", { detail: { key, facilityId } })
      );
    }
  } catch (err) {
    console.warn("Failed to record monthly reconciliation:", err);
  }
};

export const isFacilityReconciledForMonth = (facilityId, year, month, recMap = null) => {
  if (!facilityId) return false;
  const map = recMap || getMonthlyReconciliationMap();
  const key = getMonthlyReconciliationKey(facilityId, year, month);
  return Boolean(map[key]);
};

export const getFacilityNetworkStats = (
  facilities = [],
  year = new Date().getFullYear(),
  month = new Date().getMonth() + 1,
  recMap = null
) => {
  const list = Array.isArray(facilities) ? facilities : [];
  const map = recMap || getMonthlyReconciliationMap();

  let mappedCount = 0;
  let choHubCount = 0;
  let onlineCount = 0;
  let paperCount = 0;
  let reconciledPaperCount = 0;
  let pendingPaperCount = 0;

  list.forEach((fac) => {
    const lat = Number(fac.latitude);
    const lng = Number(fac.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    mappedCount += 1;
    if (isChoFacility(fac)) {
      choHubCount += 1;
      return;
    }

    if (isPaperBasedFacility(fac)) {
      paperCount += 1;
      if (isFacilityReconciledForMonth(fac.id, year, month, map)) {
        reconciledPaperCount += 1;
      } else {
        pendingPaperCount += 1;
      }
    } else {
      onlineCount += 1;
    }
  });

  const barangayStationsTotal = onlineCount + paperCount;
  const adoptionPercent =
    barangayStationsTotal > 0
      ? Math.round((onlineCount / barangayStationsTotal) * 100)
      : 0;

  return {
    mappedCount,
    choHubCount,
    barangayStationsTotal,
    onlineCount,
    paperCount,
    reconciledPaperCount,
    pendingPaperCount,
    adoptionPercent,
    rolloutLabel: `${onlineCount} of ${barangayStationsTotal} (${adoptionPercent}%) System-Connected`,
  };
};

export const normalizeFacilityText = (value) => {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
};

export const normalizeFacilityCode = (value) => {
  return String(value || "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
};

export const hasMatchingFacilityCoordinates = (first, second, tolerance = 0.0001) => {
  if (!first || !second) return false;
  const hasFirstCoords =
    first.latitude !== null &&
    first.latitude !== undefined &&
    first.latitude !== "" &&
    first.longitude !== null &&
    first.longitude !== undefined &&
    first.longitude !== "";
  const hasSecondCoords =
    second.latitude !== null &&
    second.latitude !== undefined &&
    second.latitude !== "" &&
    second.longitude !== null &&
    second.longitude !== undefined &&
    second.longitude !== "";

  if (!hasFirstCoords || !hasSecondCoords) return false;

  const lat1 = Number(first.latitude);
  const lng1 = Number(first.longitude);
  const lat2 = Number(second.latitude);
  const lng2 = Number(second.longitude);

  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return false;
  }

  return (
    Math.abs(lat1 - lat2) <= tolerance &&
    Math.abs(lng1 - lng2) <= tolerance
  );
};

const formatHumanList = (items = []) => {
  if (items.length <= 1) return items[0] || "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
};

export const findDuplicateFacilities = ({
  facilities = [],
  formValues = {},
  excludeId = null,
} = {}) => {
  const targetName = normalizeFacilityText(formValues.facility_name);
  const targetCode = normalizeFacilityCode(formValues.facility_code);
  const targetAddress = normalizeFacilityText(formValues.address);

  const matchedByField = {
    facility_name: null,
    facility_code: null,
    address: null,
    coordinates: null,
  };
  const matches = [];

  (Array.isArray(facilities) ? facilities : []).forEach((facility) => {
    if (!facility || (excludeId && facility.id === excludeId)) {
      return;
    }

    const fieldLabels = [];
    const matchedFields = [];

    if (targetName && normalizeFacilityText(facility.facility_name) === targetName) {
      matchedFields.push("facility_name");
      fieldLabels.push("facility name");
      if (!matchedByField.facility_name) {
        matchedByField.facility_name = facility;
      }
    }

    if (targetCode && normalizeFacilityCode(facility.facility_code) === targetCode) {
      matchedFields.push("facility_code");
      fieldLabels.push("facility code");
      if (!matchedByField.facility_code) {
        matchedByField.facility_code = facility;
      }
    }

    if (targetAddress && normalizeFacilityText(facility.address) === targetAddress) {
      matchedFields.push("address");
      fieldLabels.push("address / location");
      if (!matchedByField.address) {
        matchedByField.address = facility;
      }
    }

    if (hasMatchingFacilityCoordinates(formValues, facility)) {
      matchedFields.push("coordinates");
      fieldLabels.push("map pin location");
      if (!matchedByField.coordinates) {
        matchedByField.coordinates = facility;
      }
    }

    if (matchedFields.length > 0) {
      matches.push({
        facility,
        matchedFields,
        fieldLabels,
      });
    }
  });

  let duplicateMessage = "";
  if (matches.length === 1) {
    const { facility, fieldLabels } = matches[0];
    const codePart = facility.facility_code ? ` (${facility.facility_code})` : "";
    duplicateMessage = `This facility already exists: "${facility.facility_name || "Existing Facility"}"${codePart} already uses this ${formatHumanList(fieldLabels)}. You cannot create a duplicate facility.`;
  } else if (matches.length > 1) {
    const details = matches
      .slice(0, 3)
      .map(({ facility, fieldLabels }) => {
        const codePart = facility.facility_code ? ` (${facility.facility_code})` : "";
        return `"${facility.facility_name || "Existing Facility"}"${codePart} [${formatHumanList(fieldLabels)}]`;
      });
    duplicateMessage = `This facility already exists (${details.join("; ")}). Enter a unique facility name, facility code, and location before saving.`;
  }

  return {
    hasDuplicate: matches.length > 0,
    matches,
    matchedByField,
    duplicateMessage,
  };
};

export const formatFacilitySaveError = (error) => {
  const code = String(error?.code || "").trim();
  const message = String(error?.message || "").trim();
  const combined = `${code} ${message}`.toLowerCase();

  if (
    code === "23505" ||
    combined.includes("duplicate key") ||
    combined.includes("facilities_facility_code_key") ||
    combined.includes("already exists")
  ) {
    return "This facility already exists (a facility with that name, code, or location is already registered).";
  }

  return message || "Could not save this facility.";
};
