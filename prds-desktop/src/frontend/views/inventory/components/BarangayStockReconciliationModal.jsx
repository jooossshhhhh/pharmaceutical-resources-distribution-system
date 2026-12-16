import { useState, useMemo } from "react";
import ModalShell from "../../../components/ModalShell";
import {
  isPaperBasedFacility,
} from "@shared/utils/facilityUtils";
import {
  isCommercialInventoryRow,
  isDisposedLot,
  isLotExpired,
} from "@shared/utils/inventoryUtils";
import { formatItemDescription } from "@shared/utils/reportUtils";
import {
  ClipboardCheck,
  Building2,
  Calendar,
  Package,
  Pill,
  Check,
  AlertCircle,
  HelpCircle,
} from "lucide-react";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function BarangayStockReconciliationModal({
  facility,
  facilities = [],
  inventoryRows = [],
  requestRows = [],
  medicines = [],
  onClose,
  onSave,
  isSaving = false,
}) {
  const [selectedFacilityId, setSelectedFacilityId] = useState(() => {
    if (facility?.id) return facility.id;
    const firstPaper = facilities.find(
      (f) => f.facility_type === "HEALTH_CENTER" && isPaperBasedFacility(f)
    );
    return firstPaper?.id || facilities[0]?.id || "";
  });

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(() => now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(() => now.getMonth() + 1);
  const [searchTerm, setSearchTerm] = useState("");
  const [saveError, setSaveError] = useState("");

  const activeFacility = useMemo(() => {
    return (
      facilities.find((f) => String(f.id) === String(selectedFacilityId)) ||
      facility
    );
  }, [facilities, selectedFacilityId, facility]);

  const medicinesMap = useMemo(() => {
    return new Map(medicines.map((m) => [String(m.id), m]));
  }, [medicines]);

  // Completed supply requisitions to this facility during the selected month
  const monthlyIssuancesMap = useMemo(() => {
    const map = new Map();
    if (!activeFacility) return map;

    const facId = String(activeFacility.id);

    (requestRows || []).forEach((req) => {
      if (req.status !== "COMPLETED") return;
      const reqFac = String(req.facility_id || req.facility?.id || "");
      if (reqFac !== facId) return;

      const rawTime =
        req.approved_at || req.received_at || req.updated_at || req.request_date;
      if (!rawTime) return;

      const d = new Date(rawTime);
      if (isNaN(d.getTime())) return;

      if (
        d.getFullYear() === Number(selectedYear) &&
        d.getMonth() + 1 === Number(selectedMonth)
      ) {
        (req.items || []).forEach((item) => {
          const medId = String(item.medicine_id || "");
          const qty = Number(item.quantity) || 0;
          if (medId) {
            map.set(medId, (map.get(medId) || 0) + qty);
          }
        });
      }
    });

    return map;
  }, [activeFacility, requestRows, selectedYear, selectedMonth]);

  // Current station stock per medicine
  const stationCurrentStockMap = useMemo(() => {
    const map = new Map();
    if (!activeFacility) return map;

    const facId = String(activeFacility.id);
    (inventoryRows || []).forEach((row) => {
      if (!row || isDisposedLot(row) || isLotExpired(row) || !isCommercialInventoryRow(row)) {
        return;
      }
      const rowFac = String(row.facility_id || row.facility?.id || "");
      if (rowFac === facId) {
        const medId = String(row.medicine_id || "");
        const qty = Number(row.quantity) || 0;
        if (medId) {
          map.set(medId, (map.get(medId) || 0) + qty);
        }
      }
    });

    return map;
  }, [activeFacility, inventoryRows]);

  // Reconciled stock rows state: medicineId -> { beginningStock, endingStock }
  const [reconciliationValues, setReconciliationValues] = useState(() => {
    return new Map();
  });

  // Candidate medicines: medicines with station stock or issued in this period
  const candidateMedicines = useMemo(() => {
    const medIds = new Set();
    stationCurrentStockMap.forEach((qty, medId) => {
      if (qty > 0) medIds.add(medId);
    });
    monthlyIssuancesMap.forEach((qty, medId) => {
      if (qty > 0) medIds.add(medId);
    });

    const list = Array.from(medIds)
      .map((medId) => {
        const med = medicinesMap.get(medId) || {};
        const generic = (med.generic_name || "Unknown Medicine").trim();
        const dosage = (med.dosage || "").trim();
        const desc = formatItemDescription(generic, dosage);
        const brand = (med.brand_name || "-").trim();
        const currentStock = stationCurrentStockMap.get(medId) || 0;
        const issued = monthlyIssuancesMap.get(medId) || 0;

        return {
          medicineId: medId,
          description: desc,
          brand,
          unit: med.unit_of_measure || "units",
          currentStock,
          issued,
        };
      })
      .sort((a, b) => a.description.localeCompare(b.description));

    return list;
  }, [stationCurrentStockMap, monthlyIssuancesMap, medicinesMap]);

  // Handle cell input change
  const handleValueChange = (medicineId, field, rawValue) => {
    setReconciliationValues((prev) => {
      const next = new Map(prev);
      const existing = next.get(medicineId) || {};
      next.set(medicineId, {
        ...existing,
        [field]: rawValue,
      });
      return next;
    });
  };

  // Filter candidate medicines by search term
  const filteredCandidates = useMemo(() => {
    if (!searchTerm.trim()) return candidateMedicines;
    const q = searchTerm.toLowerCase().trim();
    return candidateMedicines.filter(
      (m) =>
        m.description.toLowerCase().includes(q) ||
        m.brand.toLowerCase().includes(q)
    );
  }, [candidateMedicines, searchTerm]);

  // Calculated totals
  const summary = useMemo(() => {
    let totalBeginning = 0;
    let totalIssued = 0;
    let totalAvailable = 0;
    let totalEnding = 0;
    let totalConsumed = 0;
    let reconciledCount = 0;

    candidateMedicines.forEach((item) => {
      const rec = reconciliationValues.get(item.medicineId) || {};
      const beg =
        rec.beginningStock !== undefined && rec.beginningStock !== ""
          ? Number(rec.beginningStock) || 0
          : Math.max(0, item.currentStock - item.issued);
      const iss = item.issued;
      const avail = beg + iss;
      const end =
        rec.endingStock !== undefined && rec.endingStock !== ""
          ? Number(rec.endingStock)
          : null;

      totalBeginning += beg;
      totalIssued += iss;
      totalAvailable += avail;

      if (end !== null) {
        totalEnding += end;
        totalConsumed += Math.max(0, avail - end);
        reconciledCount += 1;
      }
    });

    return {
      totalBeginning,
      totalIssued,
      totalAvailable,
      totalEnding,
      totalConsumed,
      reconciledCount,
    };
  }, [candidateMedicines, reconciliationValues]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!activeFacility) {
      setSaveError("Please select a valid health center.");
      return;
    }

    setSaveError("");

    // Prepare reconciliation updates
    const updates = [];
    candidateMedicines.forEach((item) => {
      const rec = reconciliationValues.get(item.medicineId) || {};
      if (rec.endingStock !== undefined && rec.endingStock !== "") {
        const beg =
          rec.beginningStock !== undefined && rec.beginningStock !== ""
            ? Number(rec.beginningStock) || 0
            : Math.max(0, item.currentStock - item.issued);
        const iss = item.issued;
        const end = Number(rec.endingStock) || 0;
        const consumed = Math.max(0, beg + iss - end);

        updates.push({
          medicineId: item.medicineId,
          medicineName: item.description,
          beginningStock: beg,
          issuedQuantity: iss,
          totalAvailable: beg + iss,
          endingStock: end,
          consumedQuantity: consumed,
          previousStock: item.currentStock,
        });
      }
    });

    if (updates.length === 0) {
      setSaveError(
        "Please enter the Ending Stock (month-end count) for at least one medicine."
      );
      return;
    }

    try {
      await onSave({
        facilityId: activeFacility.id,
        facilityName: activeFacility.facility_name,
        year: Number(selectedYear),
        month: Number(selectedMonth),
        monthName: MONTH_NAMES[selectedMonth - 1],
        updates,
      });
      onClose();
    } catch (err) {
      setSaveError(err.message || "Failed to save monthly stock reconciliation.");
    }
  };

  const healthCenterFacilities = useMemo(() => {
    const list = facilities.filter((f) => f.facility_type === "HEALTH_CENTER");
    return list.sort((a, b) => {
      const aPaper = isPaperBasedFacility(a) ? 1 : 0;
      const bPaper = isPaperBasedFacility(b) ? 1 : 0;
      if (bPaper !== aPaper) return bPaper - aPaper;
      return (a.facility_name || "").localeCompare(b.facility_name || "");
    });
  }, [facilities]);

  return (
    <ModalShell
      labelledBy="reconciliation-modal-title"
      onClose={onClose}
      overlayClassName="bg-slate-950/40 backdrop-blur-sm"
      panelClassName="max-w-5xl w-full p-0 overflow-hidden rounded-2xl bg-white shadow-2xl border border-neutral-100"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] flex-col overflow-hidden w-full"
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-neutral-200 px-6 py-4 bg-neutral-50/70">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-800 border border-amber-200 shadow-xs">
              <ClipboardCheck className="h-4.5 w-4.5 text-amber-700" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="reconciliation-modal-title"
                  className="text-sm font-black text-neutral-900 tracking-tight"
                >
                  Monthly Barangay Stock Reconciliation
                </h2>
              </div>
              <p className="text-[11px] font-medium text-neutral-500 mt-0.5">
                Calculate medicines given to patients:{" "}
                <span className="font-bold text-neutral-700">
                  Beginning Stock + Received from CHO - Ending Stock = Dispensed
                </span>
              </p>
            </div>
          </div>
        </header>

        {/* Modal Body */}
        <div className="prds-modal-scrollbar flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {saveError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <p className="flex-1">{saveError}</p>
            </div>
          )}

          {/* Facility & Period Selector */}
          <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/50 p-3.5 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {/* Facility Selection */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  Health Center
                </label>
                <select
                  value={selectedFacilityId}
                  onChange={(e) => {
                    setSelectedFacilityId(e.target.value);
                    setReconciliationValues(new Map());
                  }}
                  className="w-full h-8.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition truncate"
                >
                  {healthCenterFacilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.facility_name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Month Selector */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  Reconciliation Month
                </label>
                <div className="flex gap-2">
                  <select
                    value={selectedMonth}
                    onChange={(e) => {
                      setSelectedMonth(Number(e.target.value));
                      setReconciliationValues(new Map());
                    }}
                    className="flex-1 h-8.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedYear}
                    onChange={(e) => {
                      setSelectedYear(Number(e.target.value));
                      setReconciliationValues(new Map());
                    }}
                    className="w-24 h-8.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
                  >
                    {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map(
                      (yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              {/* Search Filter */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  Filter Medicines
                </label>
                <input
                  type="text"
                  placeholder="Search medicine or brand..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-8.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition placeholder:text-neutral-400"
                />
              </div>
            </div>

            <p className="text-[11px] text-amber-900 bg-amber-50/80 p-2.5 rounded-lg border border-amber-200/60 leading-relaxed">
              💡 <strong>Health Center Monthly Report:</strong> Enter the <strong>Ending Stock</strong> (actual physical count on hand at month-end) from the health center midwife's monthly report. PRDS will automatically calculate how many medicines were dispensed to patients and update the center inventory.
            </p>
          </div>

          {/* Reconciliation Table */}
          <div className="rounded-xl border border-neutral-200/80 bg-white shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200/80 bg-neutral-50/70 text-[10.5px] font-bold uppercase tracking-wider text-neutral-600">
                    <th className="py-2.5 px-3 w-8 text-center">#</th>
                    <th className="py-2.5 px-3 min-w-[240px]">Medicine Description</th>
                    <th className="py-2.5 px-3 w-32 text-right bg-slate-50/50">
                      <div>Beginning Stock</div>
                      <div className="text-[9px] font-normal normal-case text-neutral-500">(Start of Month)</div>
                    </th>
                    <th className="py-2.5 px-3 w-36 text-right text-emerald-800">
                      <div>+ Received from CHO</div>
                      <div className="text-[9px] font-normal normal-case text-emerald-600">(Deliveries this Month)</div>
                    </th>
                    <th className="py-2.5 px-3 w-32 text-right font-black">
                      <div>= Total Available</div>
                      <div className="text-[9px] font-normal normal-case text-neutral-500">(Beginning + Received)</div>
                    </th>
                    <th className="py-2.5 px-3 w-36 text-right bg-amber-50/50 text-amber-900">
                      <div>Ending Stock <span className="text-red-500">*</span></div>
                      <div className="text-[9px] font-normal normal-case text-amber-700">(Month-End Count)</div>
                    </th>
                    <th className="py-2.5 px-3 w-32 text-right font-black text-purple-900">
                      <div>= Dispensed</div>
                      <div className="text-[9px] font-normal normal-case text-purple-700">(Given to Patients)</div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {filteredCandidates.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-neutral-500">
                        No medicines with active stock or CHO issuances found for this center.
                      </td>
                    </tr>
                  ) : (
                    filteredCandidates.map((med, index) => {
                      const rec = reconciliationValues.get(med.medicineId) || {};
                      const beginning =
                        rec.beginningStock !== undefined && rec.beginningStock !== ""
                          ? Number(rec.beginningStock) || 0
                          : Math.max(0, med.currentStock - med.issued);
                      const issued = med.issued;
                      const totalAvailable = beginning + issued;
                      const hasEnding =
                        rec.endingStock !== undefined && rec.endingStock !== "";
                      const ending = hasEnding ? Number(rec.endingStock) : null;
                      const consumed =
                        ending !== null ? Math.max(0, totalAvailable - ending) : null;

                      return (
                        <tr
                          key={med.medicineId}
                          className="hover:bg-neutral-50/50 transition-colors"
                        >
                          {/* Row Index */}
                          <td className="py-2 px-3 text-center text-neutral-400 font-mono text-[10px]">
                            {index + 1}
                          </td>

                          {/* Medicine Info */}
                          <td className="py-2 px-3">
                            <div className="font-semibold text-neutral-900 flex items-center gap-1.5">
                              <Pill className="h-3 w-3 text-emerald-600 shrink-0" />
                              <span>{med.description}</span>
                            </div>
                            {med.brand && med.brand !== "-" && (
                              <div className="text-[10px] text-neutral-500 ml-4.5">
                                Brand: {med.brand}
                              </div>
                            )}
                          </td>

                          {/* Beginning Stock (Editable) */}
                          <td className="py-2 px-2 text-right bg-slate-50/30">
                            <input
                              type="number"
                              min="0"
                              value={
                                rec.beginningStock !== undefined
                                  ? rec.beginningStock
                                  : beginning
                              }
                              onChange={(e) =>
                                handleValueChange(
                                  med.medicineId,
                                  "beginningStock",
                                  e.target.value
                                )
                              }
                              className="w-20 h-7 rounded border border-neutral-200 bg-white px-1.5 text-xs text-right font-medium text-neutral-800 outline-none focus:border-amber-500"
                            />
                            <span className="text-[10px] text-neutral-400 ml-1">
                              {med.unit}
                            </span>
                          </td>

                          {/* Issued by CHO */}
                          <td className="py-2 px-3 text-right font-bold text-emerald-800">
                            +{issued.toLocaleString()}{" "}
                            <span className="text-[10px] font-normal text-emerald-600">
                              {med.unit}
                            </span>
                          </td>

                          {/* Total Available */}
                          <td className="py-2 px-3 text-right font-black text-neutral-900">
                            {totalAvailable.toLocaleString()}{" "}
                            <span className="text-[10px] font-normal text-neutral-500">
                              {med.unit}
                            </span>
                          </td>

                          {/* Ending Stock (Input) */}
                          <td className="py-2 px-2 text-right bg-amber-50/30">
                            <input
                              type="number"
                              min="0"
                              placeholder="e.g. 15"
                              value={rec.endingStock ?? ""}
                              onChange={(e) =>
                                handleValueChange(
                                  med.medicineId,
                                  "endingStock",
                                  e.target.value
                                )
                              }
                              className="w-22 h-7 rounded border border-amber-300 bg-white px-2 text-xs font-bold text-right text-amber-950 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                            />
                            <span className="text-[10px] text-neutral-400 ml-1">
                              {med.unit}
                            </span>
                          </td>

                          {/* Dispensed to Patients */}
                          <td className="py-2 px-3 text-right font-black text-purple-900">
                            {consumed !== null ? (
                              <span>
                                {consumed.toLocaleString()}{" "}
                                <span className="text-[10px] font-normal text-purple-600">
                                  {med.unit}
                                </span>
                              </span>
                            ) : (
                              <span className="text-neutral-400 font-normal italic text-[11px]">
                                Enter ending stock
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Reconciliation Summary Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 px-4 py-3 bg-neutral-50/80 text-xs font-bold text-neutral-700">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-amber-700" />
                <span>
                  Reconciled:{" "}
                  <strong className="text-amber-900">
                    {summary.reconciledCount} of {candidateMedicines.length} medicines
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-4">
                <span>
                  Total Received from CHO:{" "}
                  <strong className="text-emerald-800">
                    {summary.totalIssued.toLocaleString()} units
                  </strong>
                </span>
                <span>
                  Total Dispensed to Patients:{" "}
                  <strong className="text-purple-900">
                    {summary.totalConsumed.toLocaleString()} units
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <footer className="flex items-center justify-end gap-3 border-t border-neutral-200 px-6 py-3.5 bg-neutral-50/70">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg bg-neutral-100 px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-200 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving || summary.reconciledCount === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-linear-to-r from-amber-600 to-amber-700 hover:brightness-105 active:scale-[0.99] px-4 text-xs font-bold text-white shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Check className="h-4 w-4" />
            <span>
              {isSaving
                ? "Updating Stock..."
                : `Save & Update Stock (${summary.reconciledCount})`}
            </span>
          </button>
        </footer>
      </form>
    </ModalShell>
  );
}

