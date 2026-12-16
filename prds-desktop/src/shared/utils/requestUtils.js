export const requestStatuses = [
  { value: "ALL", label: "All statuses" },
  { value: "PENDING", label: "Pending" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "COMPLETED", label: "Completed" },
];

export const requestPriorityOptions = [
  { value: "ALL", label: "All priorities" },
  { value: "HIGH", label: "High priority" },
  { value: "MEDIUM", label: "Medium priority" },
  { value: "LOW", label: "Low priority" },
];

export const requestSortOptions = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "priority", label: "Priority first" },
];

export const dateRangeOptions = [
  { value: "ALL", label: "All time" },
  { value: "7D", label: "Last 7 days" },
  { value: "30D", label: "Last 30 days" },
  { value: "90D", label: "Last 90 days" },
  { value: "MONTH", label: "This month" },
];

export const requestStatusLabels = {
  APPROVED: "Approved",
  COMPLETED: "Completed",
  PENDING: "Pending",
  REJECTED: "Rejected",
};

export const requestStatusTones = {
  APPROVED: "bg-[#E2F3EC] text-[#226048] border border-[#4C9F80]/20",
  COMPLETED: "bg-[#E2F3EC] text-[#226048] border border-[#4C9F80]/20",
  PENDING: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/25",
  REJECTED: "bg-[#FBE9E3] text-[#8F3F2B] border border-[#D9826B]/30",
};

export const getRequestNumber = (requestId = "") => {
  return `#RQ-${requestId.slice(0, 8).toUpperCase() || "PENDING"}`;
};

export const formatRequestDate = (dateValue) => {
  if (!dateValue) {
    return "No date";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(dateValue));
};

export const getRelativeTime = (dateValue) => {
  if (!dateValue) {
    return "";
  }

  const elapsedMs = Date.now() - new Date(dateValue).getTime();
  const minutes = Math.floor(elapsedMs / 60000);

  if (minutes < 1) {
    return "just now";
  }

  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);

  if (days < 30) {
    return `${days}d ago`;
  }

  const months = Math.floor(days / 30);

  if (months < 12) {
    return `${months}mo ago`;
  }

  return `${Math.floor(months / 12)}y ago`;
};

export const isRequestWithinDateRange = (request = {}, rangeKey = "ALL") => {
  if (rangeKey === "ALL" || !request.request_date) {
    return true;
  }

  const date = new Date(request.request_date);
  const now = new Date();

  if (rangeKey === "MONTH") {
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  }

  const days = Number(rangeKey.replace("D", "")) || 0;
  const cutoff = now.getTime() - days * 86400000;

  return date.getTime() >= cutoff;
};

export const getRequesterName = (request) => {
  if (request?.request_source === "MANUAL_PAPER") {
    return request.manual_requested_by?.trim() || "Paper request";
  }

  return `${request.requester?.first_name || ""} ${request.requester?.last_name || ""}`.trim() || "Unknown requester";
};

export const getRequestSourceLabel = (request = {}) =>
  request.request_source === "MANUAL_PAPER" ? "Paper Request" : "Online Request";

export const getItemLabel = (item) => {
  const medicine = item.medicine;
  const name = medicine?.generic_name || medicine?.brand_name || "Unknown medicine";
  const dosage = medicine?.dosage ? ` ${medicine.dosage}` : "";

  return `${name}${dosage}`;
};

export const getMedicineFullLabel = (medicine = {}) => {
  const genericName = medicine.generic_name || "No generic name";
  const brandName = medicine.brand_name || "Generic";
  const unit = medicine.unit_of_measure || "No unit";
  const dosage = medicine.dosage || "No dosage";

  return `${genericName} - ${brandName} - ${unit} - ${dosage}`;
};

export const getRequestItemFullLabel = (item = {}) => {
  return getMedicineFullLabel(item.medicine || {});
};

export const getRequestTotalQuantity = (request) => {
  return (request.items || []).reduce((total, item) => total + Number(item.quantity || 0), 0);
};

export const getForecastDemandMap = (forecastRows = []) => {
  return forecastRows.reduce((demandMap, row) => {
    const key = `${row.facility_id}:${row.medicine_id}`;
    const current = demandMap.get(key);

    if (!current || String(row.forecast_month || "") > String(current.forecastMonth || "")) {
      demandMap.set(key, {
        forecastMonth: row.forecast_month,
        predictedQuantity: Number(row.predicted_quantity || 0),
      });
    }

    return demandMap;
  }, new Map());
};

export const getRequestPriority = (request, stockMap = null, forecastDemandMap = null) => {
  if (request.status !== "PENDING") {
    return "LOW";
  }

  const ageDays = request.request_date
    ? Math.floor((Date.now() - new Date(request.request_date).getTime()) / 86400000)
    : 0;

  if (ageDays >= 3) {
    return "HIGH";
  }

  const hasStockMap = stockMap instanceof Map;
  const hasForecastDemandMap = forecastDemandMap instanceof Map;
  let isMedium = ageDays >= 1;

  for (const item of request.items || []) {
    const key = `${request.facility_id}:${item.medicine_id}`;
    const stock = hasStockMap ? stockMap.get(key) || { quantity: 0, threshold: 0 } : null;
    const quantity = Number(stock?.quantity || 0);
    const threshold = Number(stock?.threshold || 0);
    const requestedQuantity = Number(item.quantity || 0);
    const expectedUse = hasForecastDemandMap
      ? Number(forecastDemandMap.get(key)?.predictedQuantity || 0)
      : 0;

    if (
      (hasStockMap && quantity <= 0) ||
      (hasStockMap && threshold > 0 && quantity <= threshold) ||
      (hasStockMap && requestedQuantity > quantity) ||
      (hasForecastDemandMap && expectedUse > quantity)
    ) {
      return "HIGH";
    }

    if (
      (hasStockMap && threshold > 0 && quantity <= threshold * 2) ||
      (hasForecastDemandMap && quantity > 0 && expectedUse >= quantity * 0.75)
    ) {
      isMedium = true;
    }
  }

  if (isMedium) {
    return "MEDIUM";
  }

  return "LOW";
};

export const getPriorityTone = (priority) => {
  if (priority === "HIGH") {
    return "bg-red-100 text-red-700";
  }

  if (priority === "MEDIUM") {
    return "bg-amber-100 text-amber-700";
  }

  return "bg-neutral-100 text-neutral-600";
};

export const getStockMap = (inventoryRows = []) => {
  const todayIso = new Date().toISOString().slice(0, 10);
  return inventoryRows.reduce((stockMap, row) => {
    if (!row) return stockMap;
    const status = String(row.status || "ACTIVE").toUpperCase();
    const intakeType = String(row.intake_type || "PROCUREMENT").toUpperCase();
    if (status === "DISPOSED" || row.disposed_at || intakeType === "RETURN") {
      return stockMap;
    }
    const isExpired = Boolean(row.expiration_date && String(row.expiration_date).slice(0, 10) < todayIso);
    const key = `${row.facility_id}:${row.medicine_id}`;
    const currentQuantity = stockMap.get(key)?.quantity || 0;
    const currentThreshold = stockMap.get(key)?.threshold || 0;
    const usableQty = isExpired ? 0 : Math.max(0, Number(row.quantity || 0));

    stockMap.set(key, {
      quantity: currentQuantity + usableQty,
      threshold: Math.max(currentThreshold, Number(row.threshold || 0)),
    });

    return stockMap;
  }, new Map());
};

export const getChoAvailabilityMap = (medicines = []) => {
  return medicines.reduce((availabilityMap, medicine) => {
    availabilityMap.set(medicine.id, {
      availableQuantity: Number(medicine.available_quantity || 0),
      physicalQuantity: Number(medicine.physical_quantity || 0),
      reservedQuantity: Number(medicine.reserved_quantity || 0),
    });

    return availabilityMap;
  }, new Map());
};

export const validateChoRequestAvailability = (items = [], availabilityMap = new Map()) => {
  for (const item of items) {
    const availability = availabilityMap.get(item.medicine_id);
    const requestedQuantity = Number(item.quantity || 0);

    if (!availability || availability.availableQuantity <= 0) {
      return "This medicine is not currently available at CHO.";
    }

    if (requestedQuantity > availability.availableQuantity) {
      return `Requested quantity exceeds the ${availability.availableQuantity.toLocaleString()} units currently available at CHO.`;
    }
  }

  return "";
};

export const buildFefoBatchAllocations = (requestItems = [], batches = []) => {
  const batchesByMedicine = batches.reduce((batchMap, batch) => {
    const medicineBatches = batchMap.get(batch.medicine_id) || [];
    medicineBatches.push(batch);
    batchMap.set(batch.medicine_id, medicineBatches);
    return batchMap;
  }, new Map());

  batchesByMedicine.forEach((medicineBatches) => {
    medicineBatches.sort((first, second) => {
      const firstExpiry = first.expiration_date || "";
      const secondExpiry = second.expiration_date || "";
      const expiryComparison = firstExpiry.localeCompare(secondExpiry);

      if (expiryComparison !== 0) {
        return expiryComparison;
      }

      return (first.batch_number || "").localeCompare(second.batch_number || "");
    });
  });

  return requestItems.flatMap((item) => {
    let remainingQuantity = Number(item.quantity || 0);
    const medicineBatches = batchesByMedicine.get(item.medicine_id) || [];
    const allocations = [];

    for (const batch of medicineBatches) {
      if (remainingQuantity <= 0) {
        break;
      }

      // Respect recommended_quantity (capped by unreserved CHO stock in get_request_release_batches)
      // when present so auto-FEFO never allocates program-reserved stock.
      const batchAvailable = Number(batch.recommended_quantity ?? batch.quantity ?? 0);
      const allocatedQuantity = Math.min(remainingQuantity, batchAvailable);

      if (allocatedQuantity > 0) {
        allocations.push({
          request_item_id: item.id,
          source_inventory_id: batch.id,
          quantity: allocatedQuantity,
        });
        remainingQuantity -= allocatedQuantity;
      }
    }

    return allocations;
  });
};

export const getAllocationValidationError = (
  requestItems = [],
  batches = [],
  allocations = []
) => {
  const requestItemsById = new Map(requestItems.map((item) => [item.id, item]));
  const batchesById = new Map(batches.map((batch) => [batch.id, batch]));
  const allocatedByItem = new Map();
  const allocatedByBatch = new Map();

  for (const allocation of allocations) {
    const item = requestItemsById.get(allocation.request_item_id);
    const batch = batchesById.get(allocation.source_inventory_id);
    const quantity = Number(allocation.quantity || 0);

    if (!item || !batch) {
      return "Every allocation must use a valid request item and CHO batch.";
    }

    if (quantity <= 0 || !Number.isInteger(quantity)) {
      return "Batch allocation quantities must be positive whole numbers.";
    }

    if (batch.medicine_id !== item.medicine_id) {
      return "Selected CHO batch does not match the requested medicine.";
    }

    allocatedByItem.set(item.id, (allocatedByItem.get(item.id) || 0) + quantity);
    allocatedByBatch.set(batch.id, (allocatedByBatch.get(batch.id) || 0) + quantity);
  }

  for (const batch of batches) {
    const allocatedForBatch = allocatedByBatch.get(batch.id) || 0;
    if (allocatedForBatch > Number(batch.quantity || 0)) {
      return "Batch allocation exceeds the selected CHO stock quantity.";
    }
    if (
      batch.recommended_quantity !== undefined &&
      batch.recommended_quantity !== null &&
      allocatedForBatch > Number(batch.recommended_quantity)
    ) {
      return "Batch allocation exceeds unreserved CHO stock (some units are reserved for scheduled programs).";
    }
  }

  const totalAllocated = [...allocatedByItem.values()].reduce(
    (total, quantity) => total + quantity,
    0
  );

  if (totalAllocated <= 0) {
    return "Allocate at least one requested medicine before release.";
  }

  for (const item of requestItems) {
    const requestedQuantity = Number(item.quantity || 0);
    const allocatedQuantity = allocatedByItem.get(item.id) || 0;

    if (allocatedQuantity > requestedQuantity) {
      return `Release quantity cannot exceed the requested ${requestedQuantity.toLocaleString()} quantity.`;
    }
  }

  return "";
};

export const getAllocatedQuantityForItem = (requestItemId, allocations = []) => {
  return allocations
    .filter((allocation) => allocation.request_item_id === requestItemId)
    .reduce((total, allocation) => total + Number(allocation.quantity || 0), 0);
};

export const getLowStockRequestItems = (
  facilityId,
  stockMap = new Map(),
  availabilityMap = new Map()
) => {
  const prefix = `${facilityId}:`;

  return [...stockMap.entries()]
    .filter(([key, stock]) => key.startsWith(prefix) && stock.quantity <= stock.threshold)
    .map(([key, stock]) => {
      const medicineId = key.slice(prefix.length);
      const availableQuantity = availabilityMap.get(medicineId)?.availableQuantity || 0;
      const suggestedQuantity = Math.max(Math.ceil(stock.threshold * 2), 1);

      return {
        availableQuantity,
        medicine_id: medicineId,
        quantity: String(Math.min(suggestedQuantity, availableQuantity)),
      };
    })
    .filter((item) => item.availableQuantity > 0)
    .map(({ medicine_id, quantity }) => ({ medicine_id, quantity }));
};

export const getItemStockStatus = (item, facilityId, stockMap) => {
  const stock = stockMap.get(`${facilityId}:${item.medicine_id}`);

  if (!stock) {
    return { label: "No stock record", tone: "text-neutral-500" };
  }

  if (stock.quantity <= 0) {
    return { label: "Out of stock", tone: "text-red-600" };
  }

  if (stock.quantity < Number(item.quantity || 0)) {
    return { label: `${stock.quantity} available`, tone: "text-orange-600" };
  }

  if (stock.quantity <= stock.threshold) {
    return { label: "Low stock", tone: "text-orange-600" };
  }

  return { label: "In stock", tone: "text-blue-600" };
};

export const getDuplicateRequestMedicineIds = (items = []) => {
  const seenMedicineIds = new Set();
  const duplicateMedicineIds = new Set();

  items.forEach((item) => {
    if (!item.medicine_id) {
      return;
    }

    if (seenMedicineIds.has(item.medicine_id)) {
      duplicateMedicineIds.add(item.medicine_id);
      return;
    }

    seenMedicineIds.add(item.medicine_id);
  });

  return [...duplicateMedicineIds];
};

export const getRequestTrackingSteps = (request = {}) => {
  const status = request.status || "PENDING";
  const approvedLikeStatuses = ["APPROVED", "COMPLETED"];
  const completedDate =
    request.received_at ||
    request.completed_at ||
    (status === "COMPLETED" ? request.updated_at : null);

  return [
    {
      detail: formatRequestDate(request.request_date),
      key: "requested",
      label: "Requested",
      state: "complete",
    },
    {
      detail: request.approved_at ? formatRequestDate(request.approved_at) : "CHO review",
      key: "approved",
      label: "Approved",
      state: approvedLikeStatuses.includes(status)
        ? "complete"
        : status === "REJECTED"
          ? "rejected"
          : "current",
    },
    {
      detail:
        status === "COMPLETED"
          ? "Picked up"
          : status === "APPROVED"
            ? "Ready for pickup"
            : status === "REJECTED"
              ? "Not released"
              : "Awaiting release",
      key: "ready_to_pickup",
      label: "Ready to Pickup",
      state:
        status === "COMPLETED"
          ? "complete"
          : status === "APPROVED"
            ? "current"
            : "pending",
    },
    {
      detail:
        status === "COMPLETED"
          ? completedDate
            ? formatRequestDate(completedDate)
            : "Completed"
          : status === "APPROVED"
            ? "Awaiting pickup"
            : status === "REJECTED"
              ? "Cancelled"
              : "Pending",
      key: "completed",
      label: "Completed",
      state: status === "COMPLETED" ? "complete" : "pending",
    },
  ];
};

export const requestContainsMedicine = (request = {}, medicineId = "") => {
  if (!medicineId || medicineId === "ALL") {
    return true;
  }

  return (request.items || []).some((item) => item.medicine_id === medicineId);
};

export const normalizeRequestErrorMessage = (message = "") => {
  if (message.includes("request_item_unique_medicine")) {
    return "Each medicine can appear only once per request. Update the existing quantity instead.";
  }

  return message;
};

export const validateManualPaperRequest = ({ facilityId = "", items = [], requestDate = "" } = {}) => {
  if (!facilityId || facilityId === "ALL") {
    return "Choose the requesting barangay facility.";
  }

  if (requestDate && isNaN(new Date(requestDate).getTime())) {
    return "Enter a valid requisition date.";
  }

  if (!items.length) {
    return "Add at least one medicine to the paper request.";
  }

  if (items.some((item) => !item.medicine_id || Number(item.quantity || 0) <= 0)) {
    return "Every paper request line needs a medicine and positive quantity.";
  }

  if (items.some((item) => Number(item.consumed_quantity || 0) < 0)) {
    return "Consumed quantity cannot be negative.";
  }

  if (getDuplicateRequestMedicineIds(items).length > 0) {
    return "Each medicine can appear only once per paper request.";
  }

  return "";
};

export const getRequestSummary = (requests = []) => {
  return requests.reduce(
    (summary, request) => {
      summary.total += 1;
      summary.pending += request.status === "PENDING" ? 1 : 0;
      summary.inTransit += request.status === "APPROVED" ? 1 : 0;
      summary.completed += request.status === "COMPLETED" ? 1 : 0;
      summary.rejected += request.status === "REJECTED" ? 1 : 0;
      return summary;
    },
    { completed: 0, inTransit: 0, pending: 0, rejected: 0, total: 0 }
  );
};

export const getCompletedRequestQuantity = (requests = []) => {
  return requests
    .filter((request) => request.status === "COMPLETED")
    .reduce((total, request) => total + getRequestTotalQuantity(request), 0);
};

export const getFacilityRequestRating = (requests = []) => {
  if (requests.length === 0) {
    return 0;
  }

  const resolvedRequests = requests.filter((request) =>
    ["APPROVED", "COMPLETED"].includes(request.status)
  ).length;

  return Math.round((resolvedRequests / requests.length) * 1000) / 10;
};

export const getAverageApprovalTimeLabel = (requests = []) => {
  const timings = requests
    .filter((request) =>
      ["APPROVED", "COMPLETED"].includes(request.status) && request.approved_at
    )
    .map(
      (request) =>
        (new Date(request.approved_at).getTime() - new Date(request.request_date).getTime()) /
        86400000
    );

  if (timings.length === 0) {
    return "—";
  }

  const average = timings.reduce((total, timing) => total + timing, 0) / timings.length;

  if (average < 1) {
    return `${Math.max(Math.round(average * 24), 1)} hours`;
  }

  return `${average.toFixed(1)} days`;
};

export const buildRequestsCsv = (requests = []) => {
  const escapeCell = (value) => {
    const text = String(value ?? "");

    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const header = ["Request Number", "Source", "Date", "Status", "Items", "Total Quantity", "Remarks"];
  const rows = requests.map((request) => [
    getRequestNumber(request.id),
    getRequestSourceLabel(request),
    formatRequestDate(request.request_date),
    request.status,
    (request.items || []).map(getItemLabel).join("; "),
    getRequestTotalQuantity(request),
    request.remarks || "",
  ]);

  return [header, ...rows].map((row) => row.map(escapeCell).join(",")).join("\n");
};

export const matchesRequestFilters = (
  request,
  {
    dateRange = "ALL",
    facilityId = "ALL",
    forecastDemandMap = null,
    keyword = "",
    priority = "ALL",
    status = "ALL",
    stockMap = null,
  } = {}
) => {
  if (!isRequestWithinDateRange(request, dateRange)) {
    return false;
  }

  const normalizedKeyword = keyword.trim().toLowerCase();
  const searchableText = [
    getRequestNumber(request.id),
    request.status,
    request.remarks,
    request.facility?.facility_name,
    request.facility?.facility_code,
    getRequesterName(request),
    getRequestSourceLabel(request),
    request.manual_requested_by,
    formatRequestDate(request.request_date),
    ...(request.items || []).map(getItemLabel),
    ...(request.items || []).map((item) => String(item.quantity ?? "")),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (normalizedKeyword && !searchableText.includes(normalizedKeyword)) {
    return false;
  }

  if (facilityId !== "ALL" && request.facility_id !== facilityId) {
    return false;
  }

  if (status !== "ALL" && request.status !== status) {
    return false;
  }

  if (priority !== "ALL") {
    const requestPriority = getRequestPriority(request, stockMap, forecastDemandMap);
    if (requestPriority !== priority) {
      return false;
    }
  }

  return true;
};

export const sortRequests = (requests = [], sortMode = "newest", stockMap = null, forecastDemandMap = null) => {
  return [...requests].sort((first, second) => {
    if (sortMode === "oldest") {
      return new Date(first.request_date).getTime() - new Date(second.request_date).getTime();
    }

    if (sortMode === "priority") {
      const priorityWeight = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return (
        priorityWeight[getRequestPriority(first, stockMap, forecastDemandMap)] -
          priorityWeight[getRequestPriority(second, stockMap, forecastDemandMap)] ||
        new Date(second.request_date).getTime() - new Date(first.request_date).getTime()
      );
    }

    return new Date(second.request_date).getTime() - new Date(first.request_date).getTime();
  });
};

export const validateSupplyRequestSubmission = ({
  profileId,
  facilityId,
  requestItems = [],
  medicines = [],
  choAvailabilityMap = new Map(),
}) => {
  const validItems = (requestItems || []).filter(
    (item) => item?.medicine_id && Number(item.quantity) > 0
  );

  if (!profileId || !facilityId) {
    return {
      valid: false,
      error: "Your account is not assigned to a facility.",
      validItems: [],
    };
  }

  if (validItems.length === 0) {
    return {
      valid: false,
      error: "Please add at least one medicine and quantity.",
      validItems: [],
    };
  }

  const duplicateMedicineIds = getDuplicateRequestMedicineIds(validItems);
  if (duplicateMedicineIds.length > 0) {
    const duplicateNames = duplicateMedicineIds.map((medicineId) => {
      const duplicateMedicine = (medicines || []).find(
        (medicine) => medicine.id === medicineId
      );
      return duplicateMedicine
        ? `${duplicateMedicine.brand_name || duplicateMedicine.generic_name} ${duplicateMedicine.dosage || ""}`.trim()
        : "selected medicine";
    });

    return {
      valid: false,
      error: `Each medicine can appear only once per request. Update the quantity for ${duplicateNames.join(", ")} instead.`,
      validItems: [],
    };
  }

  const availabilityError = validateChoRequestAvailability(validItems, choAvailabilityMap);
  if (availabilityError) {
    return {
      valid: false,
      error: availabilityError,
      validItems: [],
    };
  }

  return {
    valid: true,
    error: "",
    validItems,
  };
};

export const buildSupplyRequestConfirmSummary = ({
  facilityName = "",
  requestItems = [],
  medicines = [],
  choAvailabilityMap = new Map(),
  remarks = "",
}) => {
  const validItems = (requestItems || []).filter(
    (item) => item?.medicine_id && Number(item.quantity) > 0
  );
  const medLookup = new Map((medicines || []).map((med) => [med.id, med]));

  let totalUnits = 0;
  const lineItems = validItems.map((item, idx) => {
    const med = medLookup.get(item.medicine_id) || {};
    const quantity = Number(item.quantity || 0);
    const choAvail = choAvailabilityMap?.get?.(item.medicine_id)?.availableQuantity ?? 0;
    totalUnits += quantity;

    return {
      id: `${item.medicine_id}-${idx}`,
      medicineId: item.medicine_id,
      genericName: med.generic_name || "Unknown Medicine",
      brandName: med.brand_name || "",
      dosage: med.dosage || "",
      unitOfMeasure: med.unit_of_measure || med.packaging_unit || "units",
      quantity,
      choAvailable: choAvail,
    };
  });

  return {
    facilityName: facilityName || "Your Barangay Health Center",
    remarks: remarks?.trim() || "",
    itemCount: lineItems.length,
    totalUnits,
    lineItems,
  };
};
