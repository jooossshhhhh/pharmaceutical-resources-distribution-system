import {
  formatItemDescription,
  toDateKey,
} from "./reportUtils.js";

/**
 * Consolidates identical inventory rows into single entries for the monthly physical count
 */
export function consolidateInventoryRows(inventoryRows = []) {
  if (!Array.isArray(inventoryRows) || inventoryRows.length === 0) return [];

  // Pre-scan to build batchToPo and batchToCost maps
  const batchToPo = new Map();
  const batchToCost = new Map();
  for (const item of inventoryRows) {
    const batch = (item.batch_number || item.lot_number || item.lot || "").trim().toUpperCase();
    const po = String(item.po_number || item.purchase_order || item.poNumber || item.po_no || "").trim();
    if (batch && po && !batchToPo.has(batch)) {
      batchToPo.set(batch, po);
    }
    const cost = Number(item.unit_cost ?? item.medicine?.unit_cost ?? 0);
    if (batch && cost > 0 && !batchToCost.has(batch)) {
      batchToCost.set(batch, cost);
    }
  }

  const map = new Map();

  for (const item of inventoryRows) {
    const med = item.medicine || {};
    const medId = String(item.medicine_id || med.id || med.generic_name || item.generic_name || "").trim().toLowerCase();
    const batch = (item.batch_number || item.lot_number || item.lot || "").trim().toUpperCase();
    const expiry = item.expiration_date || item.expiry_date || "";
    const expiryKey = expiry ? toDateKey(expiry) : "NO_EXPIRY";
    let unitCost = Number(med.unit_cost ?? item.unit_cost ?? 0);
    if ((!unitCost || unitCost === 0) && batch && batchToCost.has(batch)) {
      unitCost = batchToCost.get(batch);
    }
    let poNumber = String(item.po_number || item.purchase_order || item.poNumber || item.po_no || "").trim();
    if (!poNumber && batch && batchToPo.has(batch)) {
      poNumber = batchToPo.get(batch);
    }

    const groupKey = `${medId}___${batch || "NO_BATCH"}___${expiryKey}___${unitCost}___${poNumber}`;

    if (!map.has(groupKey)) {
      map.set(groupKey, {
        ...item,
        po_number: poNumber,
        poNumber,
        unit_cost: unitCost,
        quantity: Number(item.quantity) || 0,
        received_quantity: item.received_quantity !== undefined ? Number(item.received_quantity) : undefined,
        additional_quantity: item.additional_quantity !== undefined ? Number(item.additional_quantity) : undefined,
        remaining_quantity: item.remaining_quantity !== undefined ? Number(item.remaining_quantity) : undefined,
        beginning_quantity: item.beginning_quantity !== undefined ? Number(item.beginning_quantity) : undefined,
        issued_quantity: item.issued_quantity !== undefined ? Number(item.issued_quantity) : undefined,
        expired_quantity: item.expired_quantity !== undefined ? Number(item.expired_quantity) : undefined,
        program_quantity: item.program_quantity !== undefined ? Number(item.program_quantity) : undefined,
      });
    } else {
      const existing = map.get(groupKey);
      if (!existing.po_number && poNumber) {
        existing.po_number = poNumber;
        existing.poNumber = poNumber;
      }
      existing.quantity = (existing.quantity || 0) + (Number(item.quantity) || 0);
      if (item.received_quantity !== undefined) {
        existing.received_quantity = (existing.received_quantity || 0) + Number(item.received_quantity);
      }
      if (item.additional_quantity !== undefined) {
        existing.additional_quantity = (existing.additional_quantity || 0) + Number(item.additional_quantity);
      }
      if (item.remaining_quantity !== undefined) {
        existing.remaining_quantity = (existing.remaining_quantity || 0) + Number(item.remaining_quantity);
      }
      if (item.beginning_quantity !== undefined) {
        existing.beginning_quantity = (existing.beginning_quantity || 0) + Number(item.beginning_quantity);
      }
      if (item.issued_quantity !== undefined) {
        existing.issued_quantity = (existing.issued_quantity || 0) + Number(item.issued_quantity);
      }
      if (item.expired_quantity !== undefined) {
        existing.expired_quantity = (existing.expired_quantity || 0) + Number(item.expired_quantity);
      }
      if (item.program_quantity !== undefined) {
        existing.program_quantity = (existing.program_quantity || 0) + Number(item.program_quantity);
      }
      if (item.date_received && (!existing.date_received || item.date_received < existing.date_received)) {
        existing.date_received = item.date_received;
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Processes and reconciles monthly inventory data from dispensing, requests, and programs
 */
export function processMonthlyInventoryData({
  inventoryRows = [],
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  stockReturnsRows = [],
  facilities = [],
  year = new Date().getFullYear(),
  month = new Date().getMonth() + 1,
}) {
  const targetMonthPrefix = `${year}-${String(month).padStart(2, "0")}`;
  const daysInTargetMonth = new Date(year, month, 0).getDate();
  const targetMonthEnd = `${targetMonthPrefix}-${String(daysInTargetMonth).padStart(2, "0")}`;

  const todayStr = new Date().toISOString().slice(0, 10);
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const isCurrentMonth = year === currentYear && month === currentMonth;
  const isPastMonth = year < currentYear || (year === currentYear && month < currentMonth);
  const isFutureMonth = year > currentYear || (year === currentYear && month > currentMonth);

  // If viewing current active month, any batch expired as of today is counted as expired;
  // If viewing a completed past month, any batch expired on or before that month end is counted as expired.
  const expirationCutoff = isCurrentMonth ? todayStr : (isPastMonth ? targetMonthEnd : "");

  const choFacility = (facilities || []).find(
    (f) => f.facility_type === "CHO" || f.is_warehouse || String(f.facility_name || "").includes("City Health")
  );
  const choFacilityId = choFacility ? String(choFacility.id) : null;

  // 1. Walk-in Dispensing: target month activity and subsequent activity
  const dispensingByBatch = new Map();
  const dispensingByMed = new Map();
  const subsequentDispensingByBatch = new Map();
  const subsequentDispensingByMed = new Map();

  dispensingRows.forEach((r) => {
    if (r.voided_at || r.record_type === "HISTORY_ONLY") return;
    if (choFacilityId && r.facility_id && String(r.facility_id) !== choFacilityId) return;
    const dateKey = toDateKey(r.dispense_date || r.created_at);
    if (!dateKey) return;

    const qty = Number(r.quantity) || 0;
    const medId = String(r.medicine_id || r.medicine?.id || "");
    const batch = (r.batch?.batch_number || r.batch_number || r.lot_no || "").trim().toUpperCase();

    if (dateKey.startsWith(targetMonthPrefix)) {
      if (batch) dispensingByBatch.set(batch, (dispensingByBatch.get(batch) || 0) + qty);
      else if (medId) dispensingByMed.set(medId, (dispensingByMed.get(medId) || 0) + qty);
    } else if (dateKey > targetMonthEnd) {
      if (batch) subsequentDispensingByBatch.set(batch, (subsequentDispensingByBatch.get(batch) || 0) + qty);
      else if (medId) subsequentDispensingByMed.set(medId, (subsequentDispensingByMed.get(medId) || 0) + qty);
    }
  });

  // 2. Completed Barangay Requests: target month activity and subsequent activity
  const requestsByBatch = new Map();
  const requestsByMed = new Map();
  const subsequentRequestsByBatch = new Map();
  const subsequentRequestsByMed = new Map();

  requestRows.forEach((req) => {
    const isCompleted =
      String(req.status || "").toUpperCase() === "COMPLETED" ||
      String(req.status || "").toUpperCase() === "FULFILLED";
    if (!isCompleted) return;
    const dateKey = toDateKey(
      req.approved_at || req.received_at || req.completed_at || req.updated_at || req.request_date || req.created_at
    );
    if (!dateKey) return;

    const items = req.items || req.data_json?.items || [];
    items.forEach((item) => {
      const qty = Number(item.approved_quantity ?? item.quantity) || 0;
      const medId = String(item.medicine_id || item.medicine?.id || "");
      const batch = (item.batch?.batch_number || item.batch_number || item.lot_no || "").trim().toUpperCase();

      if (dateKey.startsWith(targetMonthPrefix)) {
        if (batch) requestsByBatch.set(batch, (requestsByBatch.get(batch) || 0) + qty);
        else if (medId) requestsByMed.set(medId, (requestsByMed.get(medId) || 0) + qty);
      } else if (dateKey > targetMonthEnd) {
        if (batch) subsequentRequestsByBatch.set(batch, (subsequentRequestsByBatch.get(batch) || 0) + qty);
        else if (medId) subsequentRequestsByMed.set(medId, (subsequentRequestsByMed.get(medId) || 0) + qty);
      }
    });
  });

  // 3. Other Health Programs: target month activity and subsequent activity
  const programsByBatch = new Map();
  const programsByMed = new Map();
  const subsequentProgramsByBatch = new Map();
  const subsequentProgramsByMed = new Map();

  otherProgramsRows.forEach((prog, progIdx) => {
    const progStatus = String(prog.status || "").toUpperCase();
    if (progStatus === "CANCELLED" || progStatus === "UPCOMING") return;
    const dateKey = toDateKey(
      prog.program_date || prog.completed_at || prog.distribution_date || prog.date || prog.created_at
    );
    if (!dateKey) return;

    const progId =
      prog.id !== undefined && prog.id !== null && String(prog.id).trim() !== ""
        ? String(prog.id)
        : `prog-${progIdx}`;
    const progName = (prog.program_name || prog.title || "OTHER HEALTH PROGRAM").trim().toUpperCase();
    const meds = prog.medicines || prog.items || prog.data_json?.items || [];
    meds.forEach((m) => {
      const medId = String(m.medicine_id || m.medicine?.id || "");
      const qty = Number(m.quantity_used ?? m.quantity) || 0;
      const batch = (m.batch?.batch_number || m.batch_number || m.lot_no || "").trim().toUpperCase();
      if (!medId && !batch) return;

      if (dateKey.startsWith(targetMonthPrefix)) {
        const recordProgAllocation = (targetMap, key) => {
          if (!targetMap.has(key)) {
            targetMap.set(key, {
              qty,
              programName: progName,
              programIds: [progId],
              programAllocations: {
                [progId]: { qty, programName: progName },
              },
            });
          } else {
            const existing = targetMap.get(key);
            existing.qty += qty;
            if (!existing.programName.includes(progName)) {
              existing.programName += `, ${progName}`;
            }
            if (!existing.programIds.includes(progId)) {
              existing.programIds.push(progId);
            }
            if (!existing.programAllocations[progId]) {
              existing.programAllocations[progId] = { qty, programName: progName };
            } else {
              existing.programAllocations[progId].qty += qty;
            }
          }
        };

        if (batch) {
          recordProgAllocation(programsByBatch, batch);
        } else if (medId) {
          recordProgAllocation(programsByMed, medId);
        }
      } else if (dateKey > targetMonthEnd) {
        if (batch) {
          subsequentProgramsByBatch.set(batch, (subsequentProgramsByBatch.get(batch) || 0) + qty);
        } else if (medId) {
          subsequentProgramsByMed.set(medId, (subsequentProgramsByMed.get(medId) || 0) + qty);
        }
      }
    });
  });

  // 4. Confirmed Stock Returns: target month activity and subsequent activity
  const returnsByBatch = new Map();
  const returnsByMed = new Map();
  const subsequentReturnsByBatch = new Map();
  const subsequentReturnsByMed = new Map();

  (stockReturnsRows || []).forEach((ret) => {
    if (!ret) return;
    const status = String(ret.status || "").toUpperCase();
    if (status !== "CONFIRMED" && status !== "VERIFIED") return;
    const dateKey = toDateKey(ret.confirmed_at || ret.submitted_at || ret.created_at);
    if (!dateKey) return;

    const qty = Number(ret.quantity) || 0;
    const medId = String(ret.medicine_id || ret.medicine?.id || "");
    const batch = (ret.lot_no || ret.batch_number || "").trim().toUpperCase();

    if (dateKey.startsWith(targetMonthPrefix)) {
      if (batch) returnsByBatch.set(batch, (returnsByBatch.get(batch) || 0) + qty);
      else if (medId) returnsByMed.set(medId, (returnsByMed.get(medId) || 0) + qty);
    } else if (dateKey > targetMonthEnd) {
      if (batch) subsequentReturnsByBatch.set(batch, (subsequentReturnsByBatch.get(batch) || 0) + qty);
      else if (medId) subsequentReturnsByMed.set(medId, (subsequentReturnsByMed.get(medId) || 0) + qty);
    }
  });

  // Totals accumulators
  let totalBegVal = 0;
  let totalAddVal = 0;
  let totalGrossVal = 0;
  let totalIssuedVal = 0;
  let totalProgVal = 0;
  let totalExpiredVal = 0;
  let totalRemVal = 0;

  let totalBegQty = 0;
  let totalAddQty = 0;
  let totalGrossQty = 0;
  let totalIssuedQty = 0;
  let totalProgQty = 0;
  let totalExpiredQty = 0;
  let totalRemQty = 0;

  const consolidatedInventory = consolidateInventoryRows(inventoryRows);

  const items = consolidatedInventory.map((item, idx) => {
    const med = item.medicine || {};
    const medId = String(item.medicine_id || med.id || "");
    const batch = (item.batch_number || item.lot_number || item.lot || "").trim().toUpperCase();
    const poNumber = String(item.po_number || item.purchase_order || item.poNumber || item.po_no || "").trim();

    const generic = (med.generic_name || item.generic_name || "").trim();
    const dosage = (med.dosage || item.dosage || "").trim();
    const itemDescription = formatItemDescription(generic, dosage);
    const brandName = (med.brand_name || item.brand_name || "-").trim().toUpperCase();
    const unitOfMeasure = (med.unit_of_measure || item.unit_of_measure || "UNIT").trim().toUpperCase();
    const lotNo = batch || "-";
    const expiryDate = item.expiration_date || item.expiry_date || "-";
    const unitCost = Number(item.unit_cost || med.unit_cost || item.unit_cost || 0);

    // Issuances in Target Month (Walk-in + Barangay Requests)
    let walkInQty = 0;
    if (batch && dispensingByBatch.has(batch)) {
      walkInQty = dispensingByBatch.get(batch);
    } else if (medId && dispensingByMed.has(medId)) {
      walkInQty = dispensingByMed.get(medId);
      dispensingByMed.set(medId, 0);
    }

    let reqQty = 0;
    if (batch && requestsByBatch.has(batch)) {
      reqQty = requestsByBatch.get(batch);
    } else if (medId && requestsByMed.has(medId)) {
      reqQty = requestsByMed.get(medId);
      requestsByMed.set(medId, 0);
    }

    const issuedQty = Number(item.issued_quantity ?? item.issuedQty ?? (walkInQty + reqQty));

    // Other Programs in Target Month
    let programQty = 0;
    let programName = "";
    let programIds = [];
    let programAllocations = {};
    if (item.program_quantity !== undefined || item.programQty !== undefined) {
      programQty = Number(item.program_quantity ?? item.programQty ?? 0);
      programName = (item.program_name || item.programName || "").trim().toUpperCase();
      programIds = Array.isArray(item.programIds) ? item.programIds : [];
      programAllocations = item.programAllocations || {};
    } else if (batch && programsByBatch.has(batch)) {
      const prog = programsByBatch.get(batch);
      programQty = prog.qty;
      programName = prog.programName;
      programIds = prog.programIds || [];
      programAllocations = prog.programAllocations || {};
      programsByBatch.set(batch, { qty: 0, programName: "", programIds: [], programAllocations: {} });
      if (medId && programsByMed.has(medId)) {
        const medEntry = programsByMed.get(medId);
        if (medEntry && medEntry.qty <= programQty) {
          programsByMed.set(medId, { qty: 0, programName: "", programIds: [], programAllocations: {} });
        }
      }
    } else if (medId && programsByMed.has(medId)) {
      const prog = programsByMed.get(medId);
      programQty = prog.qty;
      programName = prog.programName;
      programIds = prog.programIds || [];
      programAllocations = prog.programAllocations || {};
      programsByMed.set(medId, { qty: 0, programName: "", programIds: [], programAllocations: {} });
    }

    // Subsequent Outflows (occurring after targetMonthEnd)
    let subWalkInQty = 0;
    if (batch && subsequentDispensingByBatch.has(batch)) {
      subWalkInQty = subsequentDispensingByBatch.get(batch);
    } else if (medId && subsequentDispensingByMed.has(medId)) {
      subWalkInQty = subsequentDispensingByMed.get(medId);
      subsequentDispensingByMed.set(medId, 0);
    }

    let subReqQty = 0;
    if (batch && subsequentRequestsByBatch.has(batch)) {
      subReqQty = subsequentRequestsByBatch.get(batch);
    } else if (medId && subsequentRequestsByMed.has(medId)) {
      subReqQty = subsequentRequestsByMed.get(medId);
      subsequentRequestsByMed.set(medId, 0);
    }

    let subProgQty = 0;
    if (batch && subsequentProgramsByBatch.has(batch)) {
      subProgQty = subsequentProgramsByBatch.get(batch);
    } else if (medId && subsequentProgramsByMed.has(medId)) {
      subProgQty = subsequentProgramsByMed.get(medId);
      subsequentProgramsByMed.set(medId, 0);
    }

    const subsequentOutflows = subWalkInQty + subReqQty + subProgQty;

    // Subsequent Inflows (returns occurring after targetMonthEnd)
    let subReturnQty = 0;
    if (batch && subsequentReturnsByBatch.has(batch)) {
      subReturnQty = subsequentReturnsByBatch.get(batch);
    } else if (medId && subsequentReturnsByMed.has(medId)) {
      subReturnQty = subsequentReturnsByMed.get(medId);
      subsequentReturnsByMed.set(medId, 0);
    }

    // Expired Stocks inside target month
    let expiredQty = 0;
    const expDateStr = item.expiration_date ? toDateKey(item.expiration_date) : "";
    const isExplicitlyExpired = item.status === "EXPIRED" || Boolean(item.is_expired);
    const isExpiredByDate = Boolean(expirationCutoff && expDateStr && expDateStr <= expirationCutoff);
    const isItemExpired = isExplicitlyExpired || isExpiredByDate;

    if (item.expired_quantity !== undefined || item.expiredQty !== undefined) {
      expiredQty = Number(item.expired_quantity ?? item.expiredQty ?? 0);
    } else if (isItemExpired) {
      expiredQty = Number(item.quantity) || 0;
    }

    // Physical live stock count on hand right now
    const liveQty = isItemExpired ? 0 : (Number(item.quantity) || 0);

    // Delivery date analysis
    const receivedDateKey = toDateKey(item.date_received || item.created_at);
    const wasDeliveredInTargetMonth = Boolean(receivedDateKey && receivedDateKey.startsWith(targetMonthPrefix));
    const wasDeliveredSubsequent = Boolean(receivedDateKey && receivedDateKey > targetMonthEnd);

    // When lot was received
    const rawDeliveryQty = Number(item.received_quantity ?? item.initial_quantity ?? item.quantity) || 0;
    const subsequentInflows = (wasDeliveredSubsequent ? rawDeliveryQty : 0) + subReturnQty;

    let remainingQty;
    if (item.remaining_quantity !== undefined || item.remainingQty !== undefined) {
      remainingQty = Number(item.remaining_quantity ?? item.remainingQty ?? 0);
    } else if (isPastMonth) {
      if (wasDeliveredSubsequent) {
        remainingQty = 0;
      } else {
        remainingQty = Math.max(0, liveQty - subsequentInflows + subsequentOutflows);
      }
    } else if (isFutureMonth) {
      // Future unopened month: physical count has not occurred yet, balances cannot exist
      remainingQty = 0;
    } else {
      // Current active month: live stock on hand
      remainingQty = liveQty;
    }

    // 1. Confirmed Stock Returns in Target Month (Columns L, M, N: ADDITIONAL DELIVERIES/RETURNS)
    // Only records return stocks received from health stations during the month
    let returnedQty = 0;
    if (item.returned_quantity !== undefined || item.returnedQty !== undefined) {
      returnedQty = Number(item.returned_quantity ?? item.returnedQty ?? 0);
    } else {
      if (batch && returnsByBatch.has(batch)) {
        returnedQty = returnsByBatch.get(batch) || 0;
        returnsByBatch.set(batch, 0);
      } else if (medId && returnsByMed.has(medId)) {
        returnedQty = returnsByMed.get(medId) || 0;
        returnsByMed.set(medId, 0);
      }
    }
    const additionalQty = isFutureMonth ? 0 : returnedQty;

    // 2. Additional Procurement Deliveries received in Target Month
    let procurementDeliveryQty = 0;
    if (item.procurement_quantity !== undefined || item.procurementDeliveryQty !== undefined) {
      procurementDeliveryQty = Number(item.procurement_quantity ?? item.procurementDeliveryQty ?? 0);
    } else if (wasDeliveredInTargetMonth && !isFutureMonth) {
      if (item.received_quantity !== undefined) {
        procurementDeliveryQty = Number(item.received_quantity) || 0;
      } else if (item.initial_quantity !== undefined) {
        procurementDeliveryQty = Number(item.initial_quantity) || 0;
      } else {
        procurementDeliveryQty = Math.max(0, remainingQty + issuedQty + programQty + expiredQty - returnedQty);
      }
    }

    // 3. Reconciled Beginning Balance (Columns I, J, K: BEGINNING BALANCE)
    let beginningQty;
    if (item.beginning_quantity !== undefined || item.beginningQty !== undefined) {
      beginningQty = Number(item.beginning_quantity ?? item.beginningQty ?? 0);
    } else if (wasDeliveredSubsequent || wasDeliveredInTargetMonth || isFutureMonth) {
      beginningQty = 0;
    } else {
      beginningQty = Math.max(
        0,
        remainingQty + issuedQty + programQty + expiredQty - returnedQty - procurementDeliveryQty
      );
    }

    // 4. Summation (Columns O, P, Q: SUMMATION ( BEGINNING BALANCE + ADDITIONAL DELIVERY))
    // Records beginning balance plus additional procurement delivery within the month
    const grossQty = isFutureMonth ? 0 : (beginningQty + procurementDeliveryQty);

    // 5. Remaining Balance (Columns AB, AC, AD)
    // Balance conservation: Remaining = Summation + Returns - (Issuances + Program + Expired)
    if (item.remaining_quantity === undefined && item.remainingQty === undefined) {
      remainingQty = isFutureMonth ? 0 : Math.max(0, grossQty + returnedQty - (issuedQty + programQty + expiredQty));
    }

    const begTotal = beginningQty * unitCost;
    const addTotal = additionalQty * unitCost;
    const grossTotal = grossQty * unitCost;
    const issuedTotal = issuedQty * unitCost;
    const programTotal = programQty * unitCost;
    const expiredTotal = expiredQty * unitCost;
    const remainingTotal = remainingQty * unitCost;

    totalBegVal += begTotal;
    totalAddVal += addTotal;
    totalGrossVal += grossTotal;
    totalIssuedVal += issuedTotal;
    totalProgVal += programTotal;
    totalExpiredVal += expiredTotal;
    totalRemVal += remainingTotal;

    totalBegQty += beginningQty;
    totalAddQty += additionalQty;
    totalGrossQty += grossQty;
    totalIssuedQty += issuedQty;
    totalProgQty += programQty;
    totalExpiredQty += expiredQty;
    totalRemQty += remainingQty;

    return {
      index: idx + 1,
      poNumber,
      itemDescription,
      unitOfMeasure,
      brandName,
      lotNo,
      expiryDate,
      unitCost,
      beginningQty,
      begTotal,
      additionalQty,
      addTotal,
      procurementDeliveryQty,
      grossQty,
      grossTotal,
      issuedQty,
      issuedTotal,
      programQty,
      programTotal,
      programName,
      programIds,
      programAllocations,
      expiredQty,
      expiredTotal,
      remainingQty,
      remainingTotal,
    };
  });

  // Append any confirmed returns for batches that were not present in CHO inventory rows
  returnsByBatch.forEach((retQty, retBatch) => {
    if (retQty <= 0) return;
    const retRecord = (stockReturnsRows || []).find((r) => {
      const b = (r.lot_no || r.batch_number || "").trim().toUpperCase();
      return b === retBatch;
    });
    if (!retRecord) return;

    const unitCost = Number(retRecord.unit_cost) || 0;
    const generic = (retRecord.medicine_name || retRecord.medicine?.generic_name || "").trim();
    const dosage = (retRecord.dosage || retRecord.medicine?.dosage || "").trim();
    const itemDescription = formatItemDescription(generic, dosage);
    const addTotal = retQty * unitCost;

    items.push({
      index: items.length + 1,
      poNumber: retRecord.return_id || "STOCK-RETURN",
      itemDescription,
      unitOfMeasure: (retRecord.unit_of_measure || retRecord.medicine?.unit_of_measure || "UNIT").trim().toUpperCase(),
      brandName: (retRecord.brand_name || retRecord.medicine?.brand_name || "-").trim().toUpperCase(),
      lotNo: retBatch,
      expiryDate: retRecord.expiration_date || "-",
      unitCost,
      beginningQty: 0,
      begTotal: 0,
      additionalQty: retQty,
      addTotal,
      procurementDeliveryQty: 0,
      grossQty: 0,
      grossTotal: 0,
      issuedQty: 0,
      issuedTotal: 0,
      programQty: 0,
      programTotal: 0,
      programName: "",
      expiredQty: 0,
      expiredTotal: 0,
      remainingQty: retQty,
      remainingTotal: addTotal,
    });

    totalAddVal += addTotal;
    totalRemVal += addTotal;

    totalAddQty += retQty;
    totalRemQty += retQty;
  });

  items.sort((a, b) => {
    const poA = a.poNumber || "";
    const poB = b.poNumber || "";
    if (poA && !poB) return -1;
    if (!poA && poB) return 1;
    if (poA !== poB) {
      return poA.localeCompare(poB, undefined, { numeric: true, sensitivity: "base" });
    }
    const cmp = (a.itemDescription || "").localeCompare(b.itemDescription || "");
    if (cmp !== 0) return cmp;
    return (a.lotNo || "").localeCompare(b.lotNo || "");
  });
  items.forEach((item, i) => {
    item.index = i + 1;
  });

  return {
    items,
    totals: {
      totalBegVal,
      totalAddVal,
      totalGrossVal,
      totalIssuedVal,
      totalProgVal,
      totalExpiredVal,
      totalRemVal,
      totalBegQty,
      totalAddQty,
      totalGrossQty,
      totalIssuedQty,
      totalProgQty,
      totalExpiredQty,
      totalRemQty,
    },
  };
}

export function formatPoHeader(poNumber) {
  const trimmed = String(poNumber || "").trim();
  if (!trimmed) {
    return "PO NO.";
  }
  if (/^PO\s*NO\.?\s*/i.test(trimmed)) {
    const rest = trimmed.replace(/^PO\s*NO\.?\s*/i, "").trim();
    return rest ? `PO NO. ${rest}` : "PO NO.";
  }
  if (/^PO[\s.:-]*/i.test(trimmed)) {
    const rest = trimmed.replace(/^PO[\s.:-]*/i, "").trim();
    return rest ? `PO NO. ${rest}` : "PO NO.";
  }
  return `PO NO. ${trimmed}`;
}

/**
 * Groups reconciled monthly report items by PO Number.
 * Preserves the sorted item order within each group.
 */
export function groupReportItemsByPo(items = []) {
  if (!items || items.length === 0) {
    return [
      {
        poNumber: "",
        headerText: "PO NO.",
        items: [],
      },
    ];
  }

  const groups = [];
  let currentGroup = null;

  for (const item of items) {
    const itemPo = (item.poNumber || "").trim();
    if (!currentGroup || currentGroup.poNumber !== itemPo) {
      currentGroup = {
        poNumber: itemPo,
        headerText: formatPoHeader(itemPo),
        items: [],
      };
      groups.push(currentGroup);
    }
    currentGroup.items.push(item);
  }

  return groups;
}
