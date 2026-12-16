/**
 * Pure validation and confirmation-summary helpers for RecordStockReturnModal.
 */

export function validateStockReturnForm({ formValues, items }) {
  if (!formValues?.facility_id) {
    return { valid: false, error: "Returning facility is required.", reason: "" };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return {
      valid: false,
      error: "Please add at least one medicine item to return.",
      reason: "",
    };
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const itemNum = items.length > 1 ? ` (Item #${i + 1})` : "";
    if (!item?.source_inventory_id) {
      return {
        valid: false,
        error: `Please select a stock item from facility inventory${itemNum}.`,
        reason: "",
      };
    }
    if (!item?.lot_no?.trim()) {
      return {
        valid: false,
        error: `Lot number is missing${itemNum}.`,
        reason: "",
      };
    }
    const enteredQty = parseInt(item.quantity, 10) || 0;
    if (enteredQty <= 0) {
      return {
        valid: false,
        error: `Quantity must be greater than zero${itemNum}.`,
        reason: "",
      };
    }
    if (Number(item.available_stock) > 0 && enteredQty > Number(item.available_stock)) {
      return {
        valid: false,
        error: `Returned quantity (${enteredQty}) exceeds the facility stock on hand (${item.available_stock}) for ${item.medicine_name}${itemNum}.`,
        reason: "",
      };
    }
  }

  const selectedIds = items.map((it) => it?.source_inventory_id).filter(Boolean);
  if (new Set(selectedIds).size !== selectedIds.length) {
    return {
      valid: false,
      error:
        "Duplicate batches detected. Please adjust the quantity on the existing item instead of adding the same batch twice.",
      reason: "",
    };
  }

  const finalReason = formValues.reason?.trim() || "";
  if (!finalReason) {
    return {
      valid: false,
      error: "Please enter the reason for returning this stock.",
      reason: "",
    };
  }

  return { valid: true, error: "", reason: finalReason };
}

export function buildStockReturnPayloadInput({
  formValues,
  items,
  selectedFacility,
  isBhw,
  returnId,
  finalReason,
}) {
  const facilityCode = selectedFacility?.facility_code || (isBhw ? "BHW" : "CHO");
  const cleanReason = (finalReason ?? formValues?.reason ?? "").trim();

  return {
    return_id: returnId,
    facility_id: formValues.facility_id,
    facility_code: facilityCode,
    reason: cleanReason,
    remarks: cleanReason || null,
    status: isBhw ? "PENDING" : "CONFIRMED",
    items: (items || []).map((it) => ({
      ...it,
      quantity: parseInt(it.quantity, 10),
      unit_cost: parseFloat(it.unit_cost) || 0,
      dosage: it.dosage || null,
      unit_of_measure: it.unit_of_measure || null,
    })),
  };
}

export function buildStockReturnConfirmSummary({
  formValues,
  items = [],
  selectedFacility = null,
  currentUserProfile = null,
  isBhw = false,
}) {
  const facilityName = isBhw
    ? currentUserProfile?.facility_name ||
      selectedFacility?.facility_name ||
      "Your Barangay Health Center"
    : selectedFacility?.facility_name || "Selected Facility";

  let totalUnits = 0;
  let totalEstimatedCost = 0;

  const lineItems = (items || []).map((item, idx) => {
    const quantity = parseInt(item?.quantity, 10) || 0;
    const unitCost = parseFloat(item?.unit_cost) || 0;
    totalUnits += quantity;
    totalEstimatedCost += quantity * unitCost;

    return {
      id: item?.id || `row-${idx}`,
      medicineName: item?.medicine_name || "Unknown Medicine",
      dosage: item?.dosage || "",
      brandName: item?.brand_name || "Generic (No Brand)",
      lotNo: item?.lot_no || "—",
      expirationDate: item?.expiration_date || "",
      quantity,
      unitOfMeasure: item?.unit_of_measure || "unit",
      unitCost,
    };
  });

  return {
    facilityName,
    reason: formValues?.reason?.trim() || "",
    itemCount: lineItems.length,
    totalUnits,
    totalEstimatedCost,
    lineItems,
  };
}

