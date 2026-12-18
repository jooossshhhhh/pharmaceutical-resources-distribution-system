import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";

import {
  completeWalkInDispensing,
  searchDispensingPatients,
} from "@backend/services/dispensingService";
import {
  filterAndSortMedicineOptions,
  formatDispensingDate,
  formatTransactionNumber,
  getLocalTodayIso,
  getMedicineLabel,
} from "@shared/utils/dispensingUtils";
import {
  formatPatientCode,
  formatPatientName,
} from "@shared/utils/patientUtils";
import { PatientCategoryBadge } from "../patients/patientComponents";
import { DispensingModal, FOCUS_RING, PatientAvatar } from "./DispensingUi";

const getYesterdayIso = () => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return getLocalTodayIso(date);
};

export default function RecordBacklogDispensingModal({
  availableMedicines = [],
  facilityId = null,
  isCho = false,
  onClose,
  onSaved,
}) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [dispenseDate, setDispenseDate] = useState(() => getYesterdayIso());
  const [keepDateAndPrescriber, setKeepDateAndPrescriber] = useState(true);
  const [prescribedBy, setPrescribedBy] = useState("");

  // Patient search
  const [patientKeyword, setPatientKeyword] = useState("");
  const [patientResults, setPatientResults] = useState([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [highlightedPatientIndex, setHighlightedPatientIndex] = useState(0);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const patientInputRef = useRef(null);
  const patientOptionRefs = useRef([]);

  // Medicine search & cart
  const [medicineKeyword, setMedicineKeyword] = useState("");
  const [isMedicineDropdownOpen, setIsMedicineDropdownOpen] = useState(false);
  const [highlightedMedIndex, setHighlightedMedIndex] = useState(0);
  const [cart, setCart] = useState([]);
  const medicinePickerRef = useRef(null);

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [lastSavedSummary, setLastSavedSummary] = useState(null);

  const trimmedPatientKeyword = patientKeyword.trim();

  // Search patients with lightweight debounce (only when user types)
  useEffect(() => {
    if (selectedPatient || !trimmedPatientKeyword) {
      return undefined;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsSearchingPatients(true);
      try {
        const rows = await searchDispensingPatients({
          facilityId: isCho ? null : facilityId,
          keyword: trimmedPatientKeyword,
        });
        if (!cancelled) {
          setPatientResults(Array.isArray(rows) ? rows.slice(0, 12) : []);
          setHighlightedPatientIndex(0);
        }
      } catch (err) {
        console.warn("Backlog patient search failed:", err);
        if (!cancelled) {
          setPatientResults([]);
          setHighlightedPatientIndex(0);
        }
      } finally {
        if (!cancelled) {
          setIsSearchingPatients(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [facilityId, isCho, selectedPatient, trimmedPatientKeyword]);

  const visiblePatientResults = useMemo(
    () => (trimmedPatientKeyword ? patientResults : []),
    [patientResults, trimmedPatientKeyword]
  );

  const effectiveHighlightedPatientIndex =
    visiblePatientResults.length === 0
      ? 0
      : Math.min(highlightedPatientIndex, visiblePatientResults.length - 1);

  useEffect(() => {
    if (visiblePatientResults.length === 0) return;
    const el = patientOptionRefs.current[effectiveHighlightedPatientIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [effectiveHighlightedPatientIndex, visiblePatientResults.length]);

  const handleSelectPatient = (pat) => {
    if (!pat) return;
    setSelectedPatient(pat);
    setPatientResults([]);
    setHighlightedPatientIndex(0);
    setErrorMessage("");
  };

  // Close medicine dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        medicinePickerRef.current &&
        !medicinePickerRef.current.contains(event.target)
      ) {
        setIsMedicineDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const cartMedicineIds = useMemo(
    () => new Set(cart.map((line) => String(line.medicine_id))),
    [cart]
  );

  const filteredMedicineOptions = useMemo(() => {
    const sorted = filterAndSortMedicineOptions({
      options: availableMedicines,
      keyword: medicineKeyword,
      sortBy: "NAME_ASC",
    });
    return sorted.filter((opt) => !cartMedicineIds.has(String(opt.medicine_id)));
  }, [availableMedicines, medicineKeyword, cartMedicineIds]);

  const effectiveHighlightedIndex =
    filteredMedicineOptions.length === 0
      ? 0
      : Math.min(highlightedMedIndex, filteredMedicineOptions.length - 1);

  const handleAddMedicineToCart = (option) => {
    if (!option) return;
    setCart((prev) => {
      if (prev.some((line) => String(line.medicine_id) === String(option.medicine_id))) {
        return prev;
      }
      const defaultQty = Math.min(1, Math.max(0, Number(option.total_quantity || 0)));
      return [
        ...prev,
        {
          medicine_id: option.medicine_id,
          option,
          needed_quantity: defaultQty || 1,
          quantity: defaultQty || 1,
        },
      ];
    });
    setMedicineKeyword("");
    setIsMedicineDropdownOpen(false);
    setHighlightedMedIndex(0);
    setErrorMessage("");
  };

  const handleUpdateCartLine = (medicineId, field, rawValue) => {
    const digitsOnly = String(rawValue || "").replace(/[^\d]/g, "");
    const numericVal = digitsOnly === "" ? "" : Math.max(0, parseInt(digitsOnly, 10));

    setCart((prev) =>
      prev.map((line) => {
        if (String(line.medicine_id) !== String(medicineId)) return line;

        if (field === "quantity") {
          const nextQty = numericVal;
          const prevQty = Number(line.quantity || 0);
          const prevNeeded = Number(line.needed_quantity || 0);
          const nextNeeded =
            nextQty === ""
              ? line.needed_quantity
              : prevNeeded <= prevQty || nextQty > prevNeeded
                ? nextQty
                : prevNeeded;
          return {
            ...line,
            quantity: nextQty,
            needed_quantity: nextNeeded,
          };
        }

        if (field === "needed_quantity") {
          return {
            ...line,
            needed_quantity: numericVal,
          };
        }

        return line;
      })
    );
    setErrorMessage("");
  };

  const handleRemoveCartLine = (medicineId) => {
    setCart((prev) =>
      prev.filter((line) => String(line.medicine_id) !== String(medicineId))
    );
  };

  const validationError = useMemo(() => {
    if (!dispenseDate) return "Select a dispense date.";
    if (dispenseDate > todayIso) return "Dispense date cannot be in the future.";
    if (!selectedPatient?.id) return "Select a patient.";
    if (!prescribedBy.trim()) return "Enter who prescribed the medicine.";
    if (cart.length === 0) return "Add at least one medicine to record.";

    for (const line of cart) {
      const qty = Number(line.quantity || 0);
      const needed = Number(line.needed_quantity || 0);
      const avail = Number(line.option?.total_quantity || 0);
      const label = getMedicineLabel(line.option?.medicine);
      if (!Number.isInteger(qty) || qty <= 0) {
        return `Enter a valid released quantity for ${label}.`;
      }
      if (!Number.isInteger(needed) || needed < qty) {
        return `Needed quantity for ${label} must be at least ${qty}.`;
      }
      if (qty > avail) {
        return `${label} exceeds available stock (${avail.toLocaleString()} available).`;
      }
    }

    return "";
  }, [cart, dispenseDate, prescribedBy, selectedPatient, todayIso]);

  const handleSubmit = async ({ closeAfterSave }) => {
    if (isSubmitting) return;
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");
    try {
      const itemsPayload = cart.map((line) => ({
        medicine_id: line.medicine_id,
        medicine: line.option?.medicine || null,
        needed_quantity: Number(line.needed_quantity),
        quantity: Number(line.quantity),
        follow_up_action: null,
        follow_up_date: null,
        referred_facility_id: null,
      }));

      const effectiveDispenseDate =
        dispenseDate && dispenseDate < todayIso ? dispenseDate : null;

      const result = await completeWalkInDispensing({
        dispenseDate: effectiveDispenseDate,
        facilityId,
        items: itemsPayload,
        patientId: selectedPatient.id,
        prescribedBy: prescribedBy.trim(),
      });

      const savedPatientName = formatPatientName(selectedPatient);
      const savedTx = formatTransactionNumber(result?.transaction_id);
      const savedDateLabel = formatDispensingDate(dispenseDate);

      if (onSaved) {
        await onSaved();
      }

      if (closeAfterSave) {
        onClose();
        return;
      }

      // Reset for rapid next entry
      setLastSavedSummary({
        transactionNumber: savedTx,
        patientName: savedPatientName,
        dateLabel: savedDateLabel,
        itemCount: cart.length,
        queued: Boolean(result?.queued),
      });
      setSelectedPatient(null);
      setPatientKeyword("");
      setCart([]);
      setMedicineKeyword("");
      if (!keepDateAndPrescriber) {
        setDispenseDate(getYesterdayIso());
        setPrescribedBy("");
      }
      window.setTimeout(() => {
        patientInputRef.current?.focus();
      }, 40);
    } catch (err) {
      console.error("Failed to record backlog dispensing:", err);
      setErrorMessage(
        err?.message || "Failed to save backlog dispensing entry. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isBackdated = Boolean(dispenseDate && dispenseDate < todayIso);

  return (
    <DispensingModal
      title="Record Backlog Dispensing"
      subtitle="Encode past paper-logbook dispensing records without interrupting live daily dispensing."
      onClose={onClose}
      widthClass="max-w-3xl"
      footer={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="btn-secondary h-10 rounded-xl px-4 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => handleSubmit({ closeAfterSave: true })}
              disabled={isSubmitting || Boolean(validationError)}
              className="btn-secondary h-10 rounded-xl px-4 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting ? "Saving..." : "Save & Close"}
            </button>
            <button
              type="button"
              onClick={() => handleSubmit({ closeAfterSave: false })}
              disabled={isSubmitting || Boolean(validationError)}
              className="btn-primary h-10 inline-flex items-center gap-1.5 rounded-xl px-4 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isSubmitting ? "Saving..." : "Save & Add Next"}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Backdated Mode Banner */}
        <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#FEF7E6] px-3.5 py-2.5 text-xs text-[#7C4D03]">
          <CalendarClock className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
          <div className="space-y-0.5">
            <p className="font-bold">
              {isBackdated
                ? `Backdated Entry — ${formatDispensingDate(dispenseDate)}`
                : "Backlog Entry Mode"}
            </p>
            <p className="text-[11px] text-[#7C4D03]/90">
              Deducts from current active facility stock using FEFO and records the entry under the selected date for Reports, Physical Count, and Forecasting.
            </p>
          </div>
        </div>

        {/* Last Saved Toast (for rapid batch encoding) */}
        {lastSavedSummary && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#4C9F80]/35 bg-[#E2F3EC] px-3.5 py-2.5 text-xs text-[#1B4D3A]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#226048]" />
              <span>
                Saved <strong>{lastSavedSummary.transactionNumber}</strong> for{" "}
                <strong>{lastSavedSummary.patientName}</strong> ({lastSavedSummary.dateLabel},{" "}
                {lastSavedSummary.itemCount} medicine{lastSavedSummary.itemCount === 1 ? "" : "s"})
                {lastSavedSummary.queued ? " — queued offline" : ""}. Ready for next entry.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastSavedSummary(null)}
              className="text-[#226048] hover:text-[#1B2B30] cursor-pointer"
              aria-label="Dismiss saved notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Error Alert */}
        {errorMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-[#C6634B]/40 bg-[#FBE9E3] px-3.5 py-2.5 text-xs font-semibold text-[#8F3F2B]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Row 1: Dispense Date & Prescribed By */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-3.5">
          <div>
            <label
              htmlFor="backlog-dispense-date"
              className="block text-[11px] font-black uppercase tracking-wider text-[#5B7077] mb-1"
            >
              Dispense Date <span className="text-[#C6634B]">*</span>
            </label>
            <input
              id="backlog-dispense-date"
              type="date"
              max={todayIso}
              value={dispenseDate}
              onChange={(e) => {
                setDispenseDate(e.target.value);
                setErrorMessage("");
              }}
              className={`w-full h-10 rounded-xl border border-[#CFDDE0] bg-white px-3 text-xs font-bold text-[#1B2B30] ${FOCUS_RING}`}
            />
          </div>

          <div>
            <label
              htmlFor="backlog-prescribed-by"
              className="block text-[11px] font-black uppercase tracking-wider text-[#5B7077] mb-1"
            >
              Prescribed By <span className="text-[#C6634B]">*</span>
            </label>
            <input
              id="backlog-prescribed-by"
              type="text"
              value={prescribedBy}
              onChange={(e) => {
                setPrescribedBy(e.target.value);
                setErrorMessage("");
              }}
              placeholder="e.g. Dr. Maria Santos"
              className={`w-full h-10 rounded-xl border border-[#CFDDE0] bg-white px-3 text-xs font-medium text-[#1B2B30] placeholder:text-[#5B7077]/60 ${FOCUS_RING}`}
            />
          </div>

          <div className="sm:col-span-2 flex items-center gap-2 pt-0.5">
            <input
              id="backlog-keep-sticky"
              type="checkbox"
              checked={keepDateAndPrescriber}
              onChange={(e) => setKeepDateAndPrescriber(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#CFDDE0] text-[#34769B] focus:ring-[#34769B] cursor-pointer"
            />
            <label
              htmlFor="backlog-keep-sticky"
              className="text-xs font-medium text-[#5B7077] cursor-pointer select-none"
            >
              Keep Dispense Date &amp; Prescribed By for next backlog entry
            </label>
          </div>
        </div>

        {/* Row 2: Patient Selection */}
        <div className="rounded-xl border border-[#CFDDE0] bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
              Patient <span className="text-[#C6634B]">*</span>
            </label>
            {selectedPatient && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPatient(null);
                  setPatientKeyword("");
                  window.setTimeout(() => patientInputRef.current?.focus(), 30);
                }}
                className="text-[11px] font-bold text-[#34769B] hover:underline cursor-pointer"
              >
                Change Patient
              </button>
            )}
          </div>

          {selectedPatient ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#4C9F80]/35 bg-[#E2F3EC]/50 px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <PatientAvatar name={formatPatientName(selectedPatient)} sizeClass="h-8 w-8 text-[11px]" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-bold text-[#1B2B30] truncate">
                      {formatPatientName(selectedPatient)}
                    </p>
                    <PatientCategoryBadge
                      category={selectedPatient.patient_category}
                      otherLabel={selectedPatient.patient_category_other}
                    />
                  </div>
                  <p className="text-[11px] font-medium text-[#5B7077]">
                    {formatPatientCode(selectedPatient.patient_code)}
                    {selectedPatient.address ? ` · ${selectedPatient.address}` : ""}
                  </p>
                </div>
              </div>
              <UserCheck className="h-4 w-4 shrink-0 text-[#226048]" />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5B7077]" />
                <input
                  ref={patientInputRef}
                  type="text"
                  value={patientKeyword}
                  onChange={(e) => {
                    const nextValue = e.target.value;
                    setPatientKeyword(nextValue);
                    setHighlightedPatientIndex(0);
                    if (!nextValue.trim()) {
                      setPatientResults([]);
                      setIsSearchingPatients(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (!trimmedPatientKeyword || visiblePatientResults.length === 0) {
                      return;
                    }
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedPatientIndex(
                        (prev) => (prev + 1) % visiblePatientResults.length
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedPatientIndex(
                        (prev) =>
                          (prev - 1 + visiblePatientResults.length) %
                          visiblePatientResults.length
                      );
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      handleSelectPatient(
                        visiblePatientResults[effectiveHighlightedPatientIndex]
                      );
                    }
                  }}
                  placeholder="Search patient by name or PT-code (use ↑/↓ and Enter)..."
                  className={`w-full h-10 rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] pl-9 pr-8 text-xs font-medium text-[#1B2B30] placeholder:text-[#5B7077]/65 ${FOCUS_RING}`}
                />
                {patientKeyword && (
                  <button
                    type="button"
                    onClick={() => {
                      setPatientKeyword("");
                      setPatientResults([]);
                      setHighlightedPatientIndex(0);
                      setIsSearchingPatients(false);
                      patientInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B7077] hover:text-[#1B2B30] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {trimmedPatientKeyword && (
                <div className="max-h-36 overflow-y-auto rounded-xl border border-[#CFDDE0]/80 divide-y divide-[#CFDDE0]/50 bg-white">
                  {isSearchingPatients ? (
                    <p className="px-3 py-2.5 text-xs text-[#5B7077]">Searching patients...</p>
                  ) : visiblePatientResults.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-[#5B7077]">
                      No matching patients found. Register the patient in the Patients module first.
                    </p>
                  ) : (
                    visiblePatientResults.map((pat, idx) => {
                      const isHighlighted = idx === effectiveHighlightedPatientIndex;
                      return (
                        <button
                          key={pat.id}
                          ref={(el) => {
                            patientOptionRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setHighlightedPatientIndex(idx)}
                          onClick={() => handleSelectPatient(pat)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition cursor-pointer ${
                            isHighlighted
                              ? "bg-[#E5EFF1] text-[#1B2B30]"
                              : "hover:bg-[#E5EFF1]/60 text-[#1B2B30]"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1B2B30] truncate">
                              {formatPatientName(pat)}
                            </p>
                            <p className="text-[11px] text-[#5B7077] truncate">
                              {formatPatientCode(pat.patient_code)}
                              {pat.facility?.facility_name ? ` · ${pat.facility.facility_name}` : ""}
                            </p>
                          </div>
                          <PatientCategoryBadge
                            category={pat.patient_category}
                            otherLabel={pat.patient_category_other}
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Row 3: Medicines & Quantities */}
        <div className="rounded-xl border border-[#CFDDE0] bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
              Medicines Dispensed <span className="text-[#C6634B]">*</span>
            </label>
            <span className="text-[11px] font-bold text-[#5B7077]">
              {cart.length} item{cart.length === 1 ? "" : "s"} in list
            </span>
          </div>

          {/* Searchable Medicine Picker with ArrowUp/ArrowDown/Enter */}
          <div ref={medicinePickerRef} className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5B7077]" />
            <input
              type="text"
              value={medicineKeyword}
              onFocus={() => setIsMedicineDropdownOpen(true)}
              onChange={(e) => {
                setMedicineKeyword(e.target.value);
                setIsMedicineDropdownOpen(true);
                setHighlightedMedIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setIsMedicineDropdownOpen(true);
                  setHighlightedMedIndex((prev) =>
                    filteredMedicineOptions.length === 0
                      ? 0
                      : (prev + 1) % filteredMedicineOptions.length
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setIsMedicineDropdownOpen(true);
                  setHighlightedMedIndex((prev) =>
                    filteredMedicineOptions.length === 0
                      ? 0
                      : (prev - 1 + filteredMedicineOptions.length) %
                        filteredMedicineOptions.length
                  );
                } else if (
                  e.key === "Enter" &&
                  isMedicineDropdownOpen &&
                  filteredMedicineOptions.length > 0
                ) {
                  e.preventDefault();
                  handleAddMedicineToCart(
                    filteredMedicineOptions[effectiveHighlightedIndex]
                  );
                }
              }}
              placeholder="Search available facility medicine (use ↑/↓ and Enter)..."
              className={`w-full h-10 rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] pl-9 pr-8 text-xs font-medium text-[#1B2B30] placeholder:text-[#5B7077]/65 ${FOCUS_RING}`}
            />
            {medicineKeyword && (
              <button
                type="button"
                onClick={() => {
                  setMedicineKeyword("");
                  setHighlightedMedIndex(0);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B7077] hover:text-[#1B2B30] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {isMedicineDropdownOpen && (
              <div className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-[#CFDDE0] bg-white shadow-lg divide-y divide-[#CFDDE0]/40">
                {filteredMedicineOptions.length === 0 ? (
                  <p className="px-3 py-2.5 text-xs text-[#5B7077]">
                    No matching available stock found.
                  </p>
                ) : (
                  filteredMedicineOptions.slice(0, 30).map((opt, idx) => {
                    const isHighlighted = idx === effectiveHighlightedIndex;
                    return (
                      <button
                        key={opt.medicine_id}
                        type="button"
                        onMouseEnter={() => setHighlightedMedIndex(idx)}
                        onClick={() => handleAddMedicineToCart(opt)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition cursor-pointer ${
                          isHighlighted
                            ? "bg-[#E5EFF1] text-[#1B2B30]"
                            : "hover:bg-[#F9FBFB] text-[#1B2B30]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-bold truncate">
                            {getMedicineLabel(opt.medicine)}
                          </p>
                          <p className="text-[11px] text-[#5B7077] truncate">
                            Unit: {opt.medicine?.unit_of_measure || "unit"}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#E2F3EC] px-2 py-0.5 text-[11px] font-bold text-[#226048] tabular-nums">
                          {Number(opt.total_quantity || 0).toLocaleString()} avail
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Cart Table */}
          {cart.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-[#CFDDE0]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#CFDDE0] bg-[#F9FBFB] text-[10px] font-black uppercase tracking-wider text-[#5B7077]">
                  <tr>
                    <th className="px-3 py-2">Medicine</th>
                    <th className="px-3 py-2 text-right w-24">Avail</th>
                    <th className="px-3 py-2 text-right w-24">Needed</th>
                    <th className="px-3 py-2 text-right w-24">Released</th>
                    <th className="px-2 py-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#CFDDE0]/50">
                  {cart.map((line) => {
                    const avail = Number(line.option?.total_quantity || 0);
                    const qtyNum = Number(line.quantity || 0);
                    const isOverStock = qtyNum > avail;
                    return (
                      <tr key={line.medicine_id} className="bg-white">
                        <td className="px-3 py-2">
                          <p className="font-bold text-[#1B2B30]">
                            {getMedicineLabel(line.option?.medicine)}
                          </p>
                          <p className="text-[10px] text-[#5B7077]">
                            {line.option?.medicine?.unit_of_measure || "unit"}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-[#5B7077] tabular-nums">
                          {avail.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={line.needed_quantity}
                            onChange={(e) =>
                              handleUpdateCartLine(
                                line.medicine_id,
                                "needed_quantity",
                                e.target.value
                              )
                            }
                            aria-label="Needed quantity"
                            className="w-20 h-8 rounded-lg border border-[#CFDDE0] bg-white px-2 text-right text-xs font-bold text-[#1B2B30] tabular-nums outline-none focus:border-[#34769B]"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={line.quantity}
                            onChange={(e) =>
                              handleUpdateCartLine(
                                line.medicine_id,
                                "quantity",
                                e.target.value
                              )
                            }
                            aria-label="Released quantity"
                            className={`w-20 h-8 rounded-lg border px-2 text-right text-xs font-bold tabular-nums outline-none ${
                              isOverStock
                                ? "border-[#C6634B] bg-[#FBE9E3]/40 text-[#8F3F2B]"
                                : "border-[#CFDDE0] bg-white text-[#1B2B30] focus:border-[#34769B]"
                            }`}
                          />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveCartLine(line.medicine_id)}
                            className="rounded-lg p-1 text-[#5B7077] hover:bg-[#FBE9E3] hover:text-[#8F3F2B] transition cursor-pointer"
                            title="Remove medicine"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DispensingModal>
  );
}

