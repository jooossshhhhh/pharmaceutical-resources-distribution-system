import { supabase } from "../client/supabase.js";
import { saveSnapshot, getSnapshot, STORAGE_KEYS } from "../database/snapshotStore.js";
import { isCurrentNetworkOnline } from "../sync/networkStatus.js";
import { dataClient } from "../client/dataClient.js";

const getCachedChoMedicines = () => {
  const today = new Date().toISOString().slice(0, 10);
  const choFacilityIds = new Set(
    getSnapshot(STORAGE_KEYS.FACILITIES, [])
      .filter((facility) => facility.facility_type === "CHO" && facility.status === "ACTIVE")
      .map((facility) => facility.id)
  );
  const physicalByMedicine = new Map();
  getSnapshot(STORAGE_KEYS.INVENTORY, []).forEach((row) => {
    const status = String(row.status || "ACTIVE").toUpperCase();
    const intakeType = String(row.intake_type || "PROCUREMENT").toUpperCase();
    if (
      !choFacilityIds.has(row.facility_id) ||
      !row.medicine_id ||
      status !== "ACTIVE" ||
      intakeType === "RETURN" ||
      Number(row.quantity) <= 0 ||
      !row.expiration_date ||
      row.expiration_date <= today
    ) {
      return;
    }
    physicalByMedicine.set(row.medicine_id, (physicalByMedicine.get(row.medicine_id) || 0) + Number(row.quantity));
  });

  const reservedByMedicine = new Map();
  getSnapshot(STORAGE_KEYS.REQUESTS, [])
    .filter((request) => request.status === "PENDING")
    .flatMap((request) => request.items || [])
    .forEach((item) => reservedByMedicine.set(
      item.medicine_id,
      (reservedByMedicine.get(item.medicine_id) || 0) + Number(item.quantity || 0)
    ));

  getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, [])
    .filter((program) => program?.status === "UPCOMING" || program?.status === "ONGOING")
    .filter((program) => !program.facility_id || choFacilityIds.has(program.facility_id))
    .flatMap((program) => program.medicines || program.program_medicines || program.items || [])
    .forEach((item) => {
      const alloc = Number(item?.quantity_allocated ?? 0);
      if (item?.medicine_id && alloc > 0) {
        reservedByMedicine.set(
          item.medicine_id,
          (reservedByMedicine.get(item.medicine_id) || 0) + alloc
        );
      }
    });

  const medicines = new Map(getSnapshot(STORAGE_KEYS.MEDICINES, []).map((medicine) => [medicine.id, medicine]));
  return [...physicalByMedicine].map(([medicineId, physicalQuantity]) => ({
    ...(medicines.get(medicineId) || { id: medicineId }),
    physical_quantity: physicalQuantity,
    reserved_quantity: reservedByMedicine.get(medicineId) || 0,
    available_quantity: Math.max(0, physicalQuantity - (reservedByMedicine.get(medicineId) || 0)),
  }));
};

const callQueueableRequestRpc = async (functionName, params, facilityId) => {
  const result = await dataClient.rpc(functionName, {
    p_operation_id: globalThis.crypto.randomUUID(),
    ...params,
  }, { facilityId });
  if (result.error) throw result.error;
  return result.isOfflineQueued
    ? { queued: true, mutationId: result.data.mutationId }
    : result.data;
};

const buildRequestSelect = (withReceiptFields, withSourceFields) => `
    id,
    requested_by,
    facility_id,
    request_date,
    status,
    approved_by,
    approved_at,
    ${withReceiptFields ? "received_by," : ""}
    ${withReceiptFields ? "received_at," : ""}
    ${withSourceFields ? "request_source," : ""}
    ${withSourceFields ? "manual_requested_by," : ""}
    ${withSourceFields ? "encoded_by," : ""}
    ${withSourceFields ? "paper_slip_reference," : ""}
    remarks,
    facility:facilities(id, facility_name, facility_code, facility_type, address),
    requester:profiles!medicine_requests_requested_by_fkey(
      id,
      first_name,
      last_name,
      email,
      phone_number,
      role
    ),
    approver:profiles!medicine_requests_approved_by_fkey(
      id,
      first_name,
      last_name
    ),
    ${
      withReceiptFields
        ? "receiver:profiles!medicine_requests_received_by_fkey(id, first_name, last_name),"
        : ""
    }
      items:medicine_request_items(
        id,
        request_id,
        medicine_id,
        quantity,
        consumed_quantity,
        medicine:medicines(id, generic_name, dosage, unit_of_measure)
      )
`;

const isMissingReceiptColumns = (error) => {
  return (
    error?.code === "PGRST204" ||
    (error?.message || "").toLowerCase().includes("received_by") ||
    (error?.message || "").toLowerCase().includes("received_at")
  );
};

const isMissingSourceColumns = (error) => {
  const message = (error?.message || "").toLowerCase();

  return (
    message.includes("request_source") ||
      message.includes("manual_requested_by") ||
      message.includes("encoded_by")
  );
};

const fetchRequestsQuery = async ({ facilityId, requestId = null, withReceiptFields, withSourceFields }) => {
  let query = supabase
    .from("medicine_requests")
    .select(buildRequestSelect(withReceiptFields, withSourceFields));

  if (facilityId) {
    query = query.eq("facility_id", facilityId);
  }
  if (requestId) {
    query = query.eq("id", requestId);
  }

  const { data, error } = await query.order("request_date", { ascending: false });

  if (error) {
    throw error;
  }

  return data || [];
};

const fetchRequestsWithFallback = async ({ facilityId, requestId = null }) => {
  const attempts = [
    { withReceiptFields: true, withSourceFields: true },
    { withReceiptFields: true, withSourceFields: false },
    { withReceiptFields: false, withSourceFields: true },
    { withReceiptFields: false, withSourceFields: false },
  ];

  for (const attempt of attempts) {
    try {
      return await fetchRequestsQuery({ facilityId, requestId, ...attempt });
    } catch (error) {
      const isRetryable =
        (attempt.withReceiptFields && isMissingReceiptColumns(error)) ||
        (attempt.withSourceFields && isMissingSourceColumns(error));

      if (!isRetryable || attempt === attempts.at(-1)) {
        throw error;
      }
    }
  }
};

const fetchRequestById = async (requestId) => {
  if (!requestId) return null;
  const requests = await fetchRequestsWithFallback({ facilityId: null, requestId });
  return requests.find((request) => request.id === requestId) || null;
};

const attachThresholdsToInventoryRows = (inventoryRows = [], thresholdRows = []) => {
  const sourceThresholds =
    Array.isArray(thresholdRows) && thresholdRows.length > 0
      ? thresholdRows
      : getSnapshot(STORAGE_KEYS.THRESHOLDS, []);
  const thresholdByKey = new Map(
    (Array.isArray(sourceThresholds) ? sourceThresholds : [])
      .filter((t) => t?.facility_id && t?.medicine_id)
      .map((t) => [`${t.facility_id}:${t.medicine_id}`, Number(t.threshold || 0)])
  );
  return (Array.isArray(inventoryRows) ? inventoryRows : []).map((row) => {
    if (!row || (row.threshold !== undefined && row.threshold !== null)) return row;
    const mappedThreshold = thresholdByKey.get(`${row.facility_id}:${row.medicine_id}`);
    return mappedThreshold !== undefined ? { ...row, threshold: mappedThreshold } : row;
  });
};

export const getRequestsData = async ({ facilityId = null } = {}) => {
  if (!isCurrentNetworkOnline()) {
    let cachedRequests = getSnapshot(STORAGE_KEYS.REQUESTS, []);
    if (facilityId) {
      cachedRequests = cachedRequests.filter((r) => String(r.facility_id) === String(facilityId));
    }
    const cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    const cachedForecasts = getSnapshot(STORAGE_KEYS.FORECASTING, []);
    const cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
    return {
      facilities: cachedFacilities,
      forecastRows: cachedForecasts,
      inventoryRows: attachThresholdsToInventoryRows(cachedInventory),
      medicines: cachedMedicines,
      requests: cachedRequests,
    };
  }

  try {
    const [
      requestsResult,
      facilitiesResult,
      inventoryResult,
      forecastResult,
      medicinesResult,
      fulfillmentsResult,
      thresholdsResult,
    ] = await Promise.all([
      fetchRequestsWithFallback({ facilityId }),
      supabase
        .from("facilities")
        .select("id, facility_name, facility_code, facility_type, connectivity_mode")
        .eq("status", "ACTIVE")
        .order("facility_name", { ascending: true }),
      supabase
        .from("inventory")
        .select("id, facility_id, medicine_id, quantity, batch_number, expiration_date, po_number, unit_cost, date_received, brand_name, status")
        .then(async (res) => {
          if (
            res.error &&
            (res.error.code === "42703" ||
              String(res.error.message || "").toLowerCase().includes("does not exist") ||
              String(res.error.message || "").toLowerCase().includes("could not find the"))
          ) {
            return supabase
              .from("inventory")
              .select("id, facility_id, medicine_id, quantity, batch_number, expiration_date, brand_name");
          }
          return res;
        }),
      supabase
        .from("forecasting")
        .select("id, facility_id, medicine_id, forecast_month, predicted_quantity")
        .order("forecast_month", { ascending: false }),
      supabase
        .from("medicines")
        .select("id, generic_name, dosage, unit_of_measure")
        .order("generic_name", { ascending: true }),
      supabase
        .from("medicine_request_fulfillments")
        .select("id, request_id, request_item_id, source_inventory_id, quantity, fulfilled_by, fulfilled_at"),
      supabase
        .from("facility_medicine_thresholds")
        .select("facility_id, medicine_id, threshold")
        .then((res) => res)
        .catch(() => ({ data: [], error: null })),
    ]);

    const firstError =
      facilitiesResult.error ||
      inventoryResult.error ||
      forecastResult.error ||
      medicinesResult.error ||
      fulfillmentsResult.error;

    if (firstError) {
      throw firstError;
    }

    const inventoryById = new Map((inventoryResult.data || []).map((row) => [row.id, row]));
    const fulfillmentsByRequest = (fulfillmentsResult.data || []).reduce((requestMap, row) => {
      const sourceInventory = inventoryById.get(row.source_inventory_id) || {};
      const requestFulfillments = requestMap.get(row.request_id) || [];

      requestFulfillments.push({
        ...row,
        batch_number: sourceInventory.batch_number,
        expiration_date: sourceInventory.expiration_date,
      });
      requestMap.set(row.request_id, requestFulfillments);

      return requestMap;
    }, new Map());

    const brandMap = new Map();
    (inventoryResult.data || []).forEach((inv) => {
      const b = (inv.brand_name || "").trim();
      if (inv.medicine_id && b && !brandMap.has(inv.medicine_id)) {
        brandMap.set(inv.medicine_id, b);
      }
    });
    (medicinesResult.data || []).forEach((med) => {
      const b = (med.brand_name || "").trim();
      if (med.id && b) {
        brandMap.set(med.id, b);
      }
    });

    const requests = requestsResult.map((request) => ({
      ...request,
      fulfillments: fulfillmentsByRequest.get(request.id) || [],
      items: (request.items || []).map((item) => {
        const resolvedBrand =
          item.medicine?.brand_name ||
          brandMap.get(item.medicine_id) ||
          null;
        return {
          ...item,
          medicine: item.medicine
            ? {
                ...item.medicine,
                brand_name: resolvedBrand,
              }
            : item.medicine,
        };
      }),
    }));

    if (!facilityId) {
      saveSnapshot(STORAGE_KEYS.REQUESTS, requests);
    }

    if (thresholdsResult?.data?.length) {
      saveSnapshot(STORAGE_KEYS.THRESHOLDS, thresholdsResult.data);
    }

    return {
      facilities: facilitiesResult.data || [],
      forecastRows: forecastResult.data || [],
      inventoryRows: attachThresholdsToInventoryRows(inventoryResult.data || [], thresholdsResult?.data || []),
      medicines: medicinesResult.data || [],
      requests,
    };
  } catch (err) {
    console.warn("getRequestsData fetch failed, using snapshots:", err);
    let fallbackRequests = getSnapshot(STORAGE_KEYS.REQUESTS, []);
    if (facilityId) {
      fallbackRequests = fallbackRequests.filter((r) => String(r.facility_id) === String(facilityId));
    }
    return {
      facilities: getSnapshot(STORAGE_KEYS.FACILITIES, []),
      forecastRows: getSnapshot(STORAGE_KEYS.FORECASTING, []),
      inventoryRows: attachThresholdsToInventoryRows(getSnapshot(STORAGE_KEYS.INVENTORY, [])),
      medicines: getSnapshot(STORAGE_KEYS.MEDICINES, []),
      requests: fallbackRequests,
    };
  }
};

export const reviewMedicineRequest = async ({
  allocations = [],
  remarks,
  requestId,
  status,
}) => {
  let targetRequest;

  if (status === "APPROVED") {
    const { data, error } = await supabase.rpc("approve_and_release_medicine_request", {
      p_allocations: allocations,
      p_remarks: remarks || null,
      p_request_id: requestId,
    });

    if (error) {
      throw error;
    }

    targetRequest = await fetchRequestById(data || requestId);

    if (!targetRequest) {
      targetRequest = {
        id: data || requestId,
        status: "APPROVED",
      };
    }
  } else {
    if (status !== "REJECTED") {
      throw new Error("Unsupported request review status.");
    }

    const res = await callQueueableRequestRpc("reject_medicine_request_idempotent", {
      p_request_id: requestId,
      p_remarks: remarks || null,
    });

    if (res?.queued) {
      const nowIso = new Date().toISOString();
      const cached = getSnapshot(STORAGE_KEYS.REQUESTS, []);
      const updated = (Array.isArray(cached) ? cached : []).map((row) =>
        row?.id === requestId
          ? {
              ...row,
              status: "REJECTED",
              remarks: remarks || row.remarks || null,
              updated_at: nowIso,
              queued: true,
            }
          : row
      );
      saveSnapshot(STORAGE_KEYS.REQUESTS, updated);
      targetRequest = updated.find((row) => row?.id === requestId) || {
        id: requestId,
        status: "REJECTED",
        remarks: remarks || null,
        queued: true,
      };
    } else {
      targetRequest = await fetchRequestById(res || requestId);
      if (!targetRequest) {
        targetRequest = { id: res || requestId, status: "REJECTED" };
      }
    }
  }

  return targetRequest;
};

export const getRequestReleaseBatches = async (requestId) => {
  const { data, error } = await supabase.rpc("get_request_release_batches", {
    p_request_id: requestId,
  });

  if (error) {
    throw error;
  }

  return (data || []).map((batch) => ({
    ...batch,
    id: batch.source_inventory_id,
  }));
};

export const getBhwRequestsData = async ({ facilityId }) => {
  const buildOfflineBhwRequestsData = () => ({
    inventoryRows: attachThresholdsToInventoryRows(
      getSnapshot(STORAGE_KEYS.INVENTORY, []).filter((row) => row.facility_id === facilityId)
    ),
    medicines: getCachedChoMedicines(),
    requests: getSnapshot(STORAGE_KEYS.REQUESTS, []).filter((request) => request.facility_id === facilityId),
  });

  if (!isCurrentNetworkOnline()) {
    return buildOfflineBhwRequestsData();
  }

  try {
  const [requestsResult, medicinesResult, inventoryResult, thresholdsResult] = await Promise.all([
    fetchRequestsWithFallback({ facilityId }),
    supabase.rpc("get_cho_inventory_medicines"),
    supabase
      .from("inventory")
      .select("id, facility_id, medicine_id, quantity, brand_name, expiration_date, status, intake_type")
      .eq("facility_id", facilityId),
    supabase
      .from("facility_medicine_thresholds")
      .select("facility_id, medicine_id, threshold")
      .eq("facility_id", facilityId)
      .then((res) => res)
      .catch(() => ({ data: [], error: null })),
  ]);

  const firstError = medicinesResult.error || inventoryResult.error;

  if (firstError) {
    throw firstError;
  }

  const requestIds = (requestsResult || []).map((r) => r.id);
  let fulfillmentsResult = { data: [] };

  if (requestIds.length > 0) {
    try {
      fulfillmentsResult = await supabase
        .from("medicine_request_fulfillments")
        .select("id, request_id, request_item_id, source_inventory_id, quantity, fulfilled_by, fulfilled_at")
        .in("request_id", requestIds);
    } catch {
      fulfillmentsResult = { data: [] };
    }
  }

  const fulfillmentsByRequest = (fulfillmentsResult.data || []).reduce((requestMap, row) => {
    const list = requestMap.get(row.request_id) || [];
    list.push(row);
    requestMap.set(row.request_id, list);
    return requestMap;
  }, new Map());

  // Also query inventory brand names across the system to ensure every medicine's brand is resolved
  let inventoryBrands;
  try {
    const { data: invBrands } = await supabase
      .from("inventory")
      .select("medicine_id, brand_name")
      .not("brand_name", "is", null);
    inventoryBrands = invBrands || [];
  } catch {
    inventoryBrands = [];
  }

  const brandMap = new Map();
  inventoryBrands.forEach((inv) => {
    const b = (inv.brand_name || "").trim();
    if (inv.medicine_id && b && !brandMap.has(inv.medicine_id)) {
      brandMap.set(inv.medicine_id, b);
    }
  });
  (inventoryResult.data || []).forEach((inv) => {
    const b = (inv.brand_name || "").trim();
    if (inv.medicine_id && b) {
      brandMap.set(inv.medicine_id, b);
    }
  });
  (medicinesResult.data || []).forEach((med) => {
    const b = (med.brand_name || "").trim();
    if (med.id && b) {
      brandMap.set(med.id, b);
    }
  });

  const requests = (requestsResult || []).map((request) => ({
    ...request,
    fulfillments: fulfillmentsByRequest.get(request.id) || [],
    items: (request.items || []).map((item) => {
      const resolvedBrand =
        item.medicine?.brand_name ||
        brandMap.get(item.medicine_id) ||
        null;

      return {
        ...item,
        medicine: item.medicine
          ? {
              ...item.medicine,
              brand_name: resolvedBrand,
            }
          : item.medicine,
      };
    }),
  }));

  return {
    inventoryRows: attachThresholdsToInventoryRows(inventoryResult.data || [], thresholdsResult?.data || []),
    medicines: medicinesResult.data || [],
    requests,
  };
  } catch (err) {
    console.warn("getBhwRequestsData online fetch failed, falling back to snapshot:", err);
    return buildOfflineBhwRequestsData();
  }
};

export const getChoInventoryMedicines = async () => {
  if (!isCurrentNetworkOnline()) return getCachedChoMedicines();

  const { data, error } = await supabase.rpc("get_cho_inventory_medicines");

  if (error) {
    throw error;
  }

  return data || [];
};

export const createBhwMedicineRequest = async ({
  items,
  remarks,
}) => {
  const requestItems = items.map((item) => ({
    medicine_id: item.medicine_id,
    quantity: Number(item.quantity),
  }));

  return callQueueableRequestRpc("submit_bhw_medicine_request_idempotent", {
    p_items: requestItems,
    p_remarks: remarks || null,
  });
};

export const createManualMedicineRequest = async ({
  facilityId,
  items,
  manualRequestedBy,
  remarks,
  requestDate,
  paperSlipReference,
}) => {
  const requestItems = items.map((item) => ({
    medicine_id: item.medicine_id,
    quantity: Number(item.quantity),
    consumed_quantity: Number(item.consumed_quantity || 0),
  }));

  return callQueueableRequestRpc("create_manual_medicine_request_idempotent", {
    p_facility_id: facilityId,
    p_items: requestItems,
    p_manual_requested_by: manualRequestedBy || null,
    p_remarks: remarks || null,
    p_request_date: requestDate ? new Date(requestDate).toISOString() : null,
    p_paper_slip_reference: paperSlipReference || null,
  }, facilityId).catch((error) => {
    if ((error.message || "").includes("create_manual_medicine_request")) {
      throw new Error("Manual request database update is not applied yet. Apply the latest Supabase migration, then try again.");
    }
    throw error;
  });
};

export const normalizeRequestCompletionDateIso = (value) => {
  if (!value) {
    return null;
  }

  const trimmed = String(value).trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T12:00:00+08:00`;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return trimmed;
};

export const confirmRequestReceived = async ({ requestId, completedAt = null }) => {
  const normalizedCompletedAt = normalizeRequestCompletionDateIso(completedAt);
  const rpcPayload = {
    request_id: requestId,
  };
  if (normalizedCompletedAt) {
    rpcPayload.p_completed_at = normalizedCompletedAt;
  }

  const res = await callQueueableRequestRpc("confirm_request_received_idempotent", rpcPayload);

  if (res?.queued) {
    const nowIso = new Date().toISOString();
    const effectiveCompletedIso = normalizedCompletedAt || nowIso;
    const cached = getSnapshot(STORAGE_KEYS.REQUESTS, []);
    const updated = (Array.isArray(cached) ? cached : []).map((row) => {
      if (row?.id !== requestId) return row;
      const shouldAlignApprovedAt =
        Boolean(normalizedCompletedAt) &&
        (!row.approved_at ||
          new Date(effectiveCompletedIso).getTime() < new Date(row.approved_at).getTime());
      return {
        ...row,
        status: "COMPLETED",
        received_at: effectiveCompletedIso,
        approved_at: shouldAlignApprovedAt ? effectiveCompletedIso : row.approved_at,
        updated_at: nowIso,
      };
    });
    saveSnapshot(STORAGE_KEYS.REQUESTS, updated);
    return [{ id: requestId, status: "COMPLETED", received_at: effectiveCompletedIso, queued: true }];
  }

  return res;
};
