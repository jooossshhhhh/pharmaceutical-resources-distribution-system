import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStockReturnConfirmSummary,
  buildStockReturnPayloadInput,
  validateStockReturnForm,
} from "./stockReturnFormUtils.js";

const validItem = {
  id: "item-1",
  source_inventory_id: "inv-1",
  lot_no: "LOT-4021",
  medicine_id: "med-1",
  medicine_name: "Amoxicillin",
  brand_name: "Generic (No Brand)",
  dosage: "500 mg",
  unit_of_measure: "capsule",
  quantity: "25",
  unit_cost: 3.5,
  expiration_date: "2027-06-30",
  available_stock: 100,
};

test("validateStockReturnForm rejects missing facility, batch, qty, exceeded stock, duplicates, or blank reason", () => {
  assert.deepEqual(
    validateStockReturnForm({
      formValues: { facility_id: "", reason: "Excess stock" },
      items: [validItem],
    }),
    { valid: false, error: "Returning facility is required.", reason: "" }
  );

  assert.deepEqual(
    validateStockReturnForm({
      formValues: { facility_id: "fac-1", reason: "Excess stock" },
      items: [{ ...validItem, source_inventory_id: "" }],
    }),
    {
      valid: false,
      error: "Please select a stock item from facility inventory.",
      reason: "",
    }
  );

  assert.deepEqual(
    validateStockReturnForm({
      formValues: { facility_id: "fac-1", reason: "Excess stock" },
      items: [{ ...validItem, quantity: "0" }],
    }),
    { valid: false, error: "Quantity must be greater than zero.", reason: "" }
  );

  assert.deepEqual(
    validateStockReturnForm({
      formValues: { facility_id: "fac-1", reason: "Excess stock" },
      items: [{ ...validItem, quantity: "120" }],
    }),
    {
      valid: false,
      error:
        "Returned quantity (120) exceeds the facility stock on hand (100) for Amoxicillin.",
      reason: "",
    }
  );

  assert.deepEqual(
    validateStockReturnForm({
      formValues: { facility_id: "fac-1", reason: "Excess stock" },
      items: [validItem, { ...validItem, id: "item-2" }],
    }),
    {
      valid: false,
      error:
        "Duplicate batches detected. Please adjust the quantity on the existing item instead of adding the same batch twice.",
      reason: "",
    }
  );

  assert.deepEqual(
    validateStockReturnForm({
      formValues: { facility_id: "fac-1", reason: "   " },
      items: [validItem],
    }),
    {
      valid: false,
      error: "Please enter the reason for returning this stock.",
      reason: "",
    }
  );
});

test("validateStockReturnForm accepts complete valid return inputs and trims reason", () => {
  const result = validateStockReturnForm({
    formValues: { facility_id: "fac-1", reason: "  Near expiry stock  " },
    items: [validItem],
  });

  assert.deepEqual(result, {
    valid: true,
    error: "",
    reason: "Near expiry stock",
  });
});

test("buildStockReturnConfirmSummary aggregates totals and normalizes line items for confirmation popup", () => {
  const summary = buildStockReturnConfirmSummary({
    formValues: { facility_id: "fac-1", reason: "  Excess seasonal supply  " },
    items: [
      validItem,
      {
        ...validItem,
        id: "item-2",
        source_inventory_id: "inv-2",
        medicine_name: "Paracetamol",
        dosage: "500 mg",
        brand_name: "Biogesic",
        lot_no: "LOT-901",
        quantity: "10",
        unit_cost: 2,
        unit_of_measure: "tablet",
      },
    ],
    selectedFacility: { id: "fac-1", facility_name: "Inayagan Barangay Health Center" },
    currentUserProfile: { facility_name: "Inayagan Barangay Health Center" },
    isBhw: true,
  });

  assert.equal(summary.facilityName, "Inayagan Barangay Health Center");
  assert.equal(summary.reason, "Excess seasonal supply");
  assert.equal(summary.itemCount, 2);
  assert.equal(summary.totalUnits, 35);
  assert.equal(summary.totalEstimatedCost, 107.5);
  assert.equal(summary.lineItems[0].medicineName, "Amoxicillin");
  assert.equal(summary.lineItems[1].brandName, "Biogesic");
});

test("buildStockReturnPayloadInput sets PENDING for BHW and CONFIRMED for CHO with numeric quantities", () => {
  const bhwPayload = buildStockReturnPayloadInput({
    formValues: { facility_id: "fac-1", reason: "  Nearing expiry " },
    items: [validItem],
    selectedFacility: { facility_code: "HC-INAYAGAN" },
    isBhw: true,
    returnId: "RET-12345678",
    finalReason: "Nearing expiry",
  });

  assert.equal(bhwPayload.status, "PENDING");
  assert.equal(bhwPayload.facility_code, "HC-INAYAGAN");
  assert.equal(bhwPayload.items[0].quantity, 25);

  const choPayload = buildStockReturnPayloadInput({
    formValues: { facility_id: "fac-1", reason: "Overstock" },
    items: [validItem],
    selectedFacility: null,
    isBhw: false,
    returnId: "RET-87654321",
    finalReason: "Overstock",
  });

  assert.equal(choPayload.status, "CONFIRMED");
  assert.equal(choPayload.facility_code, "CHO");
});

