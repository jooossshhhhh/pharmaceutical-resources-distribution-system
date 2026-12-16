import { useEffect, useMemo, useState } from "react";
import { CheckIcon, DispensingModal, EyeIcon, FOCUS_RING, PatientAvatar } from "./DispensingUi";
import {
  FOLLOW_UP_ACTIONS,
  formatDispensingDate,
  getDefaultFollowUpDate,
  getLocalTodayIso,
  getMedicineLabel,
} from "@shared/utils/dispensingUtils";
import { formatPatientCode, formatPatientName } from "@shared/utils/patientUtils";
import { isChoFacility } from "@shared/utils/facilityUtils";
import { emitDomainChange, PRDS_DOMAINS } from "@shared/utils/dataRefreshBus";
import {
  getFacilityMedicineStockOverview,
  updateDispensingFollowUp,
} from "@backend/services/dispensingService";

const getPresetIsoDate = (daysFromToday) => {
  const target = new Date();
  target.setDate(target.getDate() + daysFromToday);
  return getLocalTodayIso(target);
};

export default function UpdateFollowUpModal({
  isOpen,
  onClose,
  patient,
  breakdown = [],
  facilities = [],
  isBhw = false,
  currentFacilityId = null,
  currentFacilityName = "",
  onSuccess,
}) {
  const patientName = patient ? formatPatientName(patient) : "";
  const patientCode = patient?.patient_code ? formatPatientCode(patient.patient_code) : "";
  const pendingItems = useMemo(
    () =>
      (Array.isArray(breakdown) ? breakdown : []).filter((item) => {
        if (!item || item.is_completed) return false;
        if (isBhw && currentFacilityId) {
          return String(item.facility_id || "") === String(currentFacilityId);
        }
        return true;
      }),
    [breakdown, isBhw, currentFacilityId]
  );

  const pendingMedicineIds = useMemo(
    () => pendingItems.map((item) => item.medicine_id).filter(Boolean),
    [pendingItems]
  );

  // Identify referral destination:
  // - CHO refers to patient's registered Barangay Health Center
  // - BHW refers to City Health Office (CHO)
  const targetBarangay = useMemo(() => {
    if (isBhw) {
      return (
        (facilities || []).find((f) => f && isChoFacility(f)) || null
      );
    }
    if (!patient) return null;
    const regId = String(patient.facility_id || patient.facility?.id || "");
    if (regId) {
      const match = (facilities || []).find((f) => String(f.id) === regId);
      if (match) return match;
    }
    if (patient.facility && patient.facility.facility_name && !isChoFacility(patient.facility)) {
      return patient.facility;
    }
    return (
      (facilities || []).find(
        (f) => f && !isChoFacility(f) && (f.status === "ACTIVE" || !f.status)
      ) || null
    );
  }, [patient, facilities, isBhw]);

  const originalPlans = useMemo(() => {
    const map = {};
    pendingItems.forEach((item) => {
      const medId = String(item.medicine_id);
      const origAction =
        item.follow_up_action === FOLLOW_UP_ACTIONS.refer
          ? FOLLOW_UP_ACTIONS.refer
          : item.follow_up_action === FOLLOW_UP_ACTIONS.schedule
          ? FOLLOW_UP_ACTIONS.schedule
          : "";
      const origDate = origAction === FOLLOW_UP_ACTIONS.schedule ? item.follow_up_date || "" : "";
      const origFacId =
        origAction === FOLLOW_UP_ACTIONS.refer
          ? String(item.referred_facility_id || targetBarangay?.id || "")
          : "";
      map[medId] = {
        followUpAction: origAction,
        followUpDate: origDate,
        referredFacilityId: origFacId,
      };
    });
    return map;
  }, [pendingItems, targetBarangay?.id]);

  const defaultFollowUpDate = useMemo(() => getDefaultFollowUpDate(), []);

  const [itemPlans, setItemPlans] = useState(() => {
    const initial = {};
    pendingItems.forEach((item) => {
      const medId = String(item.medicine_id);
      const action =
        item.follow_up_action === FOLLOW_UP_ACTIONS.refer
          ? FOLLOW_UP_ACTIONS.refer
          : FOLLOW_UP_ACTIONS.schedule;
      initial[medId] = {
        followUpAction: action,
        followUpDate: item.follow_up_date || defaultFollowUpDate,
        referredFacilityId: String(item.referred_facility_id || targetBarangay?.id || ""),
      };
    });
    return initial;
  });

  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [stockModalMedicineId, setStockModalMedicineId] = useState("");

  // Referral stock checking state
  const [referralStockRows, setReferralStockRows] = useState([]);
  const [isLoadingStock, setIsLoadingStock] = useState(false);
  const [stockError, setStockError] = useState("");

  // Synchronize default referredFacilityId if patient's registered barangay resolves asynchronously
  useEffect(() => {
    const targetId = targetBarangay?.id ? String(targetBarangay.id) : "";
    if (!targetId) return;
    queueMicrotask(() => {
      setItemPlans((prev) => {
        let updated = false;
        const next = { ...prev };
        Object.keys(next).forEach((medId) => {
          if (!next[medId].referredFacilityId) {
            next[medId] = { ...next[medId], referredFacilityId: targetId };
            updated = true;
          }
        });
        return updated ? next : prev;
      });
    });
  }, [targetBarangay?.id]);

  // Fetch live Barangay stock for all pending medicines when opened
  useEffect(() => {
    if (!isOpen || !patient || !targetBarangay?.id || pendingMedicineIds.length === 0) {
      return;
    }

    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setIsLoadingStock(true);
      setStockError("");

      getFacilityMedicineStockOverview({
        facilityId: targetBarangay.id,
        medicineIds: pendingMedicineIds,
      })
        .then((rows) => {
          if (active) {
            setReferralStockRows(rows || []);
            setStockError("");
          }
        })
        .catch((err) => {
          if (active) {
            console.warn("Failed to check barangay stock:", err);
            setStockError("Unable to verify barangay stock.");
          }
        })
        .finally(() => {
          if (active) {
            setIsLoadingStock(false);
          }
        });
    });

    return () => {
      active = false;
    };
  }, [isOpen, patient, targetBarangay?.id, pendingMedicineIds]);

  const stockByMedicineId = useMemo(() => {
    const map = new Map();
    referralStockRows.forEach((row) => {
      const medId = String(row.medicine_id);
      if (!map.has(medId)) {
        map.set(medId, { totalUnits: 0, batches: [] });
      }
      const entry = map.get(medId);
      entry.totalUnits += Number(row.quantity || 0);
      entry.batches.push(row);
    });
    return map;
  }, [referralStockRows]);

  const changedEntries = useMemo(() => {
    return pendingItems
      .map((item) => {
        const medId = String(item.medicine_id);
        const plan = itemPlans[medId];
        const orig = originalPlans[medId];
        if (!plan || !orig) return null;

        const effectiveRefId =
          plan.followUpAction === FOLLOW_UP_ACTIONS.refer
            ? String(targetBarangay?.id || plan.referredFacilityId || "")
            : "";
        const effectiveDate =
          plan.followUpAction === FOLLOW_UP_ACTIONS.schedule ? plan.followUpDate || "" : "";

        const hasChanged =
          plan.followUpAction !== orig.followUpAction ||
          (plan.followUpAction === FOLLOW_UP_ACTIONS.schedule &&
            effectiveDate !== orig.followUpDate) ||
          (plan.followUpAction === FOLLOW_UP_ACTIONS.refer &&
            effectiveRefId !== orig.referredFacilityId);

        if (!hasChanged) return null;

        return {
          item,
          followUpAction: plan.followUpAction,
          followUpDate: effectiveDate,
          referredFacilityId: effectiveRefId,
        };
      })
      .filter(Boolean);
  }, [pendingItems, itemPlans, originalPlans, targetBarangay?.id]);

  if (!isOpen || !patient) {
    return null;
  }

  const updateMedicinePlan = (medicineId, patch) => {
    const medId = String(medicineId);
    setErrorMessage("");
    setItemPlans((prev) => ({
      ...prev,
      [medId]: {
        ...(prev[medId] || {
          followUpAction: FOLLOW_UP_ACTIONS.schedule,
          followUpDate: defaultFollowUpDate,
          referredFacilityId: String(targetBarangay?.id || ""),
        }),
        ...patch,
      },
    }));
  };

  const validateAndOpenConfirm = (e) => {
    e.preventDefault();
    setErrorMessage("");

    if (changedEntries.length === 0) {
      setErrorMessage("Please modify at least one medicine's schedule or referral plan before updating.");
      return;
    }

    for (const entry of changedEntries) {
      const medLabel = getMedicineLabel(entry.item.medicine);
      if (entry.followUpAction === FOLLOW_UP_ACTIONS.schedule && !entry.followUpDate) {
        setErrorMessage(`Please choose a valid schedule date for ${medLabel}.`);
        return;
      }
      if (entry.followUpAction === FOLLOW_UP_ACTIONS.refer && !entry.referredFacilityId) {
        setErrorMessage(
          `Cannot refer ${medLabel}: patient has no registered Barangay Health Center.`
        );
        return;
      }
    }

    setIsConfirmModalOpen(true);
  };

  const handleConfirmSave = async () => {
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      // Group changed medicines that share identical target action/date/facility to minimize DB roundtrips
      const batches = new Map();
      changedEntries.forEach((entry) => {
        const key = `${entry.followUpAction}|${entry.followUpDate || ""}|${
          entry.referredFacilityId || ""
        }`;
        if (!batches.has(key)) {
          batches.set(key, {
            followUpAction: entry.followUpAction,
            followUpDate: entry.followUpDate || null,
            referredFacilityId: entry.referredFacilityId || null,
            dispensingIds: [],
          });
        }
        const batch = batches.get(key);
        batch.dispensingIds.push(...(entry.item.dispensing_ids || []));
      });

      for (const batch of batches.values()) {
        await updateDispensingFollowUp({
          dispensingIds: batch.dispensingIds,
          patientId: patient.id,
          followUpAction: batch.followUpAction,
          followUpDate:
            batch.followUpAction === FOLLOW_UP_ACTIONS.schedule ? batch.followUpDate : null,
          referredFacilityId:
            batch.followUpAction === FOLLOW_UP_ACTIONS.refer ? batch.referredFacilityId : null,
        });
      }

      setIsConfirmModalOpen(false);
      emitDomainChange([PRDS_DOMAINS.DISPENSING, PRDS_DOMAINS.INVENTORY], {
        action: "update-follow-up",
      });
      const allSameAction = changedEntries.every(
        (e) => e.followUpAction === changedEntries[0].followUpAction
      );
      onSuccess?.({
        itemCount: changedEntries.length,
        patientName,
        isMixed: !allSameAction,
        followUpAction: allSameAction ? changedEntries[0].followUpAction : "MIXED",
        followUpDate:
          allSameAction && changedEntries[0].followUpAction === FOLLOW_UP_ACTIONS.schedule
            ? changedEntries[0].followUpDate
            : null,
        referredFacilityName: targetBarangay?.facility_name || "Barangay Health Center",
        changedItems: changedEntries.map((e) => ({
          medicineLabel: getMedicineLabel(e.item.medicine),
          followUpAction: e.followUpAction,
          followUpDate: e.followUpDate,
        })),
      });
      onClose();
    } catch (err) {
      console.error("Failed to update follow-up option:", err);
      setIsConfirmModalOpen(false);
      setErrorMessage(err.message || "Failed to update follow-up option.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const todayStr = getLocalTodayIso();
  const scheduleLocationLabel = isBhw
    ? currentFacilityName || "Health Center"
    : "City Health Office";
  const scheduleShortLabel = isBhw
    ? currentFacilityName || "Health Center"
    : "CHO";
  const destinationName =
    targetBarangay?.facility_name ||
    (isBhw ? "City Health Office" : "Barangay Health Center");
  const stockModalItem = stockModalMedicineId
    ? pendingItems.find((item) => String(item.medicine_id) === String(stockModalMedicineId))
    : null;
  const stockModalEntry = stockModalMedicineId
    ? stockByMedicineId.get(String(stockModalMedicineId))
    : null;

  return (
    <>
      <DispensingModal
        isOpen={isOpen}
        onClose={onClose}
        showCloseButton={false}
        widthClass="max-w-2xl"
        title="Follow-up Action Setup"
        subtitle="Review and update the claiming method per pending medicine."
      >
        <form onSubmit={validateAndOpenConfirm} className="space-y-4">
          {/* Patient Summary Card */}
          <div className="flex items-center gap-3 rounded-xl border border-[#CFDDE0] bg-[#E3EEF5]/40 p-3.5">
            <PatientAvatar name={patientName} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-[#1B2B30] truncate">{patientName}</p>
                {patientCode && (
                  <span className="rounded bg-white border border-[#CFDDE0] px-1.5 py-0.5 text-[10px] font-bold text-[#5B7077]">
                    {patientCode}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[#5B7077] truncate">
                {patient.address || "No address on file"}
              </p>
              {targetBarangay && (
                <p className="mt-1 text-[11px] font-semibold text-[#1F4A66]">
                  Registered Barangay: {targetBarangay.facility_name}
                </p>
              )}
            </div>
          </div>

          {pendingItems.length === 0 ? (
            <div className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-4 text-center text-xs font-medium text-[#5B7077]">
              No pending follow-up medicines for this patient.
            </div>
          ) : (
            <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
              {pendingItems.map((item) => {
                const medId = String(item.medicine_id);
                const plan = itemPlans[medId] || {
                  followUpAction: FOLLOW_UP_ACTIONS.schedule,
                  followUpDate: defaultFollowUpDate,
                  referredFacilityId: String(targetBarangay?.id || ""),
                };
                const isModified = changedEntries.some(
                  (entry) => String(entry.item.medicine_id) === medId
                );
                const stock = stockByMedicineId.get(medId);
                const availableUnits = stock ? stock.totalUnits : 0;
                const remainingQty = item.remaining_quantity;

                const currentLabel =
                  item.follow_up_action === FOLLOW_UP_ACTIONS.refer
                    ? `Current: Referred · ${item.referred_facility?.facility_name || destinationName}`
                    : item.follow_up_action === FOLLOW_UP_ACTIONS.schedule && item.follow_up_date
                    ? `Current: CHO · ${formatDispensingDate(item.follow_up_date)}`
                    : "Current: CHO Follow-up";

                return (
                  <div
                    key={medId}
                    className={`rounded-xl border p-3.5 transition ${
                      isModified
                        ? "border-[#34769B] bg-[#F9FBFB] ring-1 ring-[#34769B]/30"
                        : "border-[#CFDDE0] bg-white"
                    }`}
                  >
                    {/* Medicine Header */}
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-[#1B2B30]">
                            {getMedicineLabel(item.medicine)}
                          </p>
                          {isModified && (
                            <span className="rounded-md bg-[#E3EEF5] px-1.5 py-0.5 text-[10px] font-bold text-[#1F4A66]">
                              Modified
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] font-medium text-[#5B7077]">
                          {currentLabel}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-[#42474e]">
                          Needed: {item.needed_quantity}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-[#42474e]">
                          Claimed: {item.released_quantity}
                        </span>
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                          Remaining: {remainingQty}
                        </span>
                      </div>
                    </div>

                    {/* Per-Medicine Options (matching Follow-up Action Setup) */}
                    <div className="space-y-2 border-t border-[#CFDDE0]/60 pt-2.5">
                      {/* Option A: Schedule Next Release at CHO */}
                      <div
                        className={`rounded-lg border p-2.5 transition ${
                          plan.followUpAction === FOLLOW_UP_ACTIONS.schedule
                            ? "border-[#34769B] bg-[#E3EEF5]/35 ring-1 ring-[#34769B]"
                            : "border-[#CFDDE0] bg-[#F9FBFB] hover:border-[#34769B]/40"
                        }`}
                      >
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="radio"
                            name={`update-followup-action-${medId}`}
                            checked={plan.followUpAction === FOLLOW_UP_ACTIONS.schedule}
                            onChange={() =>
                              updateMedicinePlan(medId, {
                                followUpAction: FOLLOW_UP_ACTIONS.schedule,
                                followUpDate: plan.followUpDate || defaultFollowUpDate,
                              })
                            }
                            className="mt-0.5 text-[#34769B] focus:ring-[#34769B]"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block text-xs font-bold text-[#1B2B30]">
                              Schedule next release ({scheduleShortLabel})
                            </span>
                            <span className="block text-[11px] text-[#5B7077]">
                              Patient returns to {scheduleLocationLabel} on the chosen date
                            </span>
                          </div>
                        </label>

                        {plan.followUpAction === FOLLOW_UP_ACTIONS.schedule && (
                          <div className="mt-2.5 space-y-2 border-t border-[#CFDDE0]/80 pt-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="date"
                                min={todayStr}
                                value={plan.followUpDate || ""}
                                onChange={(e) =>
                                  updateMedicinePlan(medId, { followUpDate: e.target.value })
                                }
                                className={`h-8 rounded-lg border border-[#CFDDE0] bg-white px-2.5 text-xs font-bold text-[#1B2B30] ${FOCUS_RING}`}
                              />
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateMedicinePlan(medId, { followUpDate: getPresetIsoDate(0) })
                                  }
                                  className={`rounded-md px-2.5 py-1 text-[10.5px] font-bold transition cursor-pointer ${
                                    plan.followUpDate === todayStr
                                      ? "bg-[#34769B] text-white shadow-2xs"
                                      : "btn-secondary"
                                  }`}
                                >
                                  Today
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateMedicinePlan(medId, { followUpDate: getPresetIsoDate(7) })
                                  }
                                  className="btn-secondary rounded-md px-2 py-1 text-[10.5px] font-bold shadow-xs transition cursor-pointer"
                                >
                                  +7 Days
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateMedicinePlan(medId, {
                                      followUpDate: getPresetIsoDate(14),
                                    })
                                  }
                                  className="btn-secondary rounded-md px-2 py-1 text-[10.5px] font-bold shadow-xs transition cursor-pointer"
                                >
                                  +14 Days
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateMedicinePlan(medId, {
                                      followUpDate: getPresetIsoDate(30),
                                    })
                                  }
                                  className="btn-secondary rounded-md px-2 py-1 text-[10.5px] font-bold shadow-xs transition cursor-pointer"
                                >
                                  +30 Days
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Option B: Refer to Barangay Health Center */}
                      <div
                        className={`rounded-lg border p-2.5 transition ${
                          plan.followUpAction === FOLLOW_UP_ACTIONS.refer
                            ? "border-[#34769B] bg-[#E3EEF5]/35 ring-1 ring-[#34769B]"
                            : "border-[#CFDDE0] bg-[#F9FBFB] hover:border-[#34769B]/40"
                        }`}
                      >
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="radio"
                            name={`update-followup-action-${medId}`}
                            checked={plan.followUpAction === FOLLOW_UP_ACTIONS.refer}
                            onChange={() =>
                              updateMedicinePlan(medId, {
                                followUpAction: FOLLOW_UP_ACTIONS.refer,
                                referredFacilityId: String(
                                  targetBarangay?.id || plan.referredFacilityId || ""
                                ),
                              })
                            }
                            className="mt-0.5 text-[#34769B] focus:ring-[#34769B]"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block text-xs font-bold text-[#1B2B30]">
                              {isBhw
                                ? `Refer to CHO - ${destinationName}`
                                : `Refer to barangay - ${destinationName}`}
                            </span>
                            <span className="block text-[11px] text-[#5B7077]">
                              {targetBarangay
                                ? `${destinationName} fulfills the remaining balance`
                                : isBhw
                                ? "City Health Office facility record unavailable"
                                : "No registered Barangay Health Center on patient profile"}
                            </span>
                          </div>
                        </label>

                        {targetBarangay && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#CFDDE0]/80 pt-2">
                            {isLoadingStock ? (
                              <span className="text-[11px] font-medium text-[#5B7077] animate-pulse">
                                Checking Barangay stock...
                              </span>
                            ) : stockError ? (
                              <span className="text-[11px] text-amber-700">{stockError}</span>
                            ) : availableUnits >= remainingQty ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#E2F3EC] px-2 py-0.5 text-[11px] font-bold text-[#226048]">
                                <CheckIcon /> {availableUnits.toLocaleString()} units available at Barangay
                              </span>
                            ) : availableUnits > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#E3EEF5] px-2 py-0.5 text-[11px] font-bold text-[#1F4A66]">
                                ⚠ Only {availableUnits.toLocaleString()} units at Barangay (Partial)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#FBE9E3] px-2 py-0.5 text-[11px] font-bold text-[#8F3F2B]">
                                ✕ 0 units available at Barangay
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => setStockModalMedicineId(medId)}
                              className="btn-secondary inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-bold shadow-xs transition cursor-pointer"
                            >
                              <EyeIcon /> View Barangay Stock
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-bold text-red-700">
              {errorMessage}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-between gap-2.5 border-t border-[#CFDDE0] pt-3">
            <span className="text-xs font-semibold text-[#5B7077]">
              {changedEntries.length > 0
                ? `${changedEntries.length} medicine${changedEntries.length === 1 ? "" : "s"} modified`
                : "Select changes per medicine above"}
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className={`btn-secondary h-9 rounded-lg px-4 text-xs font-bold transition cursor-pointer ${FOCUS_RING}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || pendingItems.length === 0}
                className={`btn-primary h-9 rounded-lg px-4 text-xs font-bold shadow-sm transition cursor-pointer ${FOCUS_RING} ${
                  isSubmitting ? "opacity-70 cursor-not-allowed" : ""
                }`}
              >
                {isSubmitting ? "Updating..." : "Update"}
              </button>
            </div>
          </div>
        </form>
      </DispensingModal>

      {/* Per-medicine Barangay Stock Batch Detail Sub-modal */}
      {stockModalItem && (
        <DispensingModal
          title="Barangay Stock Availability"
          subtitle={destinationName}
          onClose={() => setStockModalMedicineId("")}
          widthClass="max-w-lg"
        >
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] p-3">
              <div className="min-w-0">
                <p className="font-bold text-sm text-[#1B2B30]">
                  {getMedicineLabel(stockModalItem.medicine)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5B7077]">
                  Needed remaining balance: <strong>{stockModalItem.remaining_quantity} units</strong>
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-white border border-[#CFDDE0] px-2.5 py-1 font-bold text-[#1F4A66]">
                Total: {(stockModalEntry?.totalUnits || 0).toLocaleString()} units
              </span>
            </div>

            {stockModalEntry?.batches?.length > 0 ? (
              <div className="max-h-60 space-y-1.5 overflow-y-auto">
                {stockModalEntry.batches.map((batch) => (
                  <div
                    key={batch.id || `${batch.lot_number}-${batch.expiration_date}`}
                    className="flex items-center justify-between rounded-lg border border-[#CFDDE0]/80 bg-white px-3 py-2"
                  >
                    <div>
                      <p className="font-bold text-[#1B2B30]">
                        Lot: {batch.lot_number || "N/A"}
                      </p>
                      <p className="text-[11px] text-[#5B7077]">
                        Expires: {batch.expiration_date || "No expiry"}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#226048]">
                      {Number(batch.quantity || 0).toLocaleString()} units
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] p-4 text-center text-[#5B7077]">
                No active batches available for this medicine at {destinationName}.
              </div>
            )}

            <div className="flex justify-end border-t border-[#CFDDE0] pt-3">
              <button
                type="button"
                onClick={() => setStockModalMedicineId("")}
                className={`btn-primary h-9 rounded-lg px-4 text-xs font-bold cursor-pointer ${FOCUS_RING}`}
              >
                Close
              </button>
            </div>
          </div>
        </DispensingModal>
      )}

      {/* Confirmation Modal */}
      {isConfirmModalOpen && (
        <DispensingModal
          onClose={() => !isSubmitting && setIsConfirmModalOpen(false)}
          showCloseButton={false}
          widthClass="max-w-md"
          title="Confirm Follow-up Update"
          subtitle={`Verify the updated follow-up details for ${patientName}.`}
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-3.5 text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold uppercase tracking-wider text-[10px] text-[#5B7077]">
                  Medicines Updated
                </span>
                <span className="font-bold text-[#1B2B30]">
                  {changedEntries.length} medicine{changedEntries.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="space-y-2 border-t border-[#CFDDE0]/60 pt-2">
                {changedEntries.map((entry) => (
                  <li
                    key={entry.item.medicine_id}
                    className="rounded-lg border border-[#CFDDE0]/70 bg-white p-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#1B2B30] truncate">
                        {getMedicineLabel(entry.item.medicine)}
                      </span>
                      <span className="shrink-0 font-mono text-amber-700">
                        {entry.item.remaining_quantity} left
                      </span>
                    </div>
                    <p className="mt-0.5 font-semibold text-[#1F4A66]">
                      {entry.followUpAction === FOLLOW_UP_ACTIONS.refer
                        ? `Refer to ${destinationName}`
                        : `Schedule at ${scheduleShortLabel} on ${formatDispensingDate(entry.followUpDate)}`}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-xs leading-relaxed text-[#5B7077]">
              Are you sure you want to apply these follow-up changes?
            </p>

            <div className="flex items-center justify-end gap-2.5 border-t border-[#CFDDE0] pt-3">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsConfirmModalOpen(false)}
                className={`btn-secondary h-9 rounded-lg px-4 text-xs font-bold transition cursor-pointer ${FOCUS_RING}`}
              >
                Back
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmSave}
                className={`btn-primary h-9 rounded-lg px-4 text-xs font-bold shadow-sm transition cursor-pointer ${FOCUS_RING} ${
                  isSubmitting ? "opacity-70 cursor-not-allowed" : ""
                }`}
              >
                {isSubmitting ? "Updating..." : "Confirm Update"}
              </button>
            </div>
          </div>
        </DispensingModal>
      )}
    </>
  );
}
