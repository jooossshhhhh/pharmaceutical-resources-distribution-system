import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Layers,
  Minus,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { formatNumber } from "@shared/utils/dashboardUtils";
import { getSimpleStockStatus } from "@shared/utils/forecastingUtils";

export default function MedicineSelectList({
  medicines = [],
  selectedMedicineId = "",
  onSelectMedicine,
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "low" | "rising"

  // Medicine items filtered by query & quick filter
  const filteredMedicines = useMemo(() => {
    const q = query.trim().toLowerCase();
    return medicines.filter((m) => {
      // 1. Text filter
      if (q) {
        const full = `${m.genericName || ""} ${m.brandName || ""} ${m.dosage || ""}`.toLowerCase();
        if (!full.includes(q)) return false;
      }

      // 2. Status filter
      if (statusFilter === "low") {
        const isLow =
          m.circularRisk?.type === "stockout" ||
          m.stockQuantity === 0 ||
          (m.coverageMonths !== null && m.coverageMonths < 1.0) ||
          (m.threshold > 0 && m.stockQuantity <= m.threshold);
        if (!isLow) return false;
      } else if (statusFilter === "rising") {
        const slope = Number(m.slope || 0);
        if (slope <= 0.05 && m.direction !== "Increasing") return false;
      }

      return true;
    });
  }, [medicines, query, statusFilter]);

  const getStatusBadge = (med) => getSimpleStockStatus(med);

  const lowCount = useMemo(() => {
    return medicines.filter(
      (m) =>
        m.circularRisk?.type === "stockout" ||
        m.stockQuantity === 0 ||
        (m.coverageMonths !== null && m.coverageMonths < 1.0) ||
        (m.threshold > 0 && m.stockQuantity <= m.threshold)
    ).length;
  }, [medicines]);

  const risingCount = useMemo(() => {
    return medicines.filter((m) => Number(m.slope || 0) > 0.05 || m.direction === "Increasing").length;
  }, [medicines]);

  return (
    <section className="flex flex-col rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-xs">
      <div className="border-b border-[#CFDDE0] p-3 space-y-2.5">
        {/* Header Title */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Layers className="h-4 w-4 text-[#1F4E5A]" />
            <h2 className="text-[11px] font-black uppercase tracking-wider text-[#1B2B30]">
              Medicines
            </h2>
          </div>
          <span className="inline-flex items-center rounded-md bg-[#E5EFF1] px-1.5 py-0.5 text-[10px] font-black text-[#1F4E5A]">
            {medicines.length}
          </span>
        </div>

        {/* Search Input (Filters list below directly) */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5B7077]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search medicine..."
            className="h-8.5 w-full rounded-lg border border-[#CFDDE0] bg-[#F4F8F8] pl-8 pr-8 text-xs font-semibold text-[#1B2B30] outline-none transition placeholder:text-[#5B7077] focus:border-[#1F4E5A] focus:ring-2 focus:ring-[#1F4E5A]/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Quick Filter Chips */}
        <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                statusFilter === "all"
                  ? "bg-[#1F4E5A] text-white shadow-2xs"
                  : "bg-[#E5EFF1] text-[#5B7077] hover:text-[#1B2B30]"
              }`}
            >
              All ({medicines.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("low")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                statusFilter === "low"
                  ? "bg-[#D9826B] text-white shadow-2xs"
                  : "bg-[#FBE9E3] text-[#8F3F2B] hover:opacity-90"
              }`}
            >
              <AlertTriangle className="h-2.5 w-2.5" />
              Low Stock ({lowCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("rising")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                statusFilter === "rising"
                  ? "bg-[#2D7A5D] text-white shadow-2xs"
                  : "bg-[#E8F5F1] text-[#2D7A5D] hover:opacity-90"
              }`}
            >
              <TrendingUp className="h-2.5 w-2.5" />
              Rising ({risingCount})
            </button>
          </div>
      </div>

      {/* Interactive Medicine List */}
      <div className="max-h-[460px] overflow-y-auto divide-y divide-[#CFDDE0]/50 pr-0.5 custom-scrollbar">
        {filteredMedicines.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-xs font-semibold text-[#5B7077]">No medicines match filters</p>
              {(query || statusFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                  className="mt-2 text-xs font-bold text-[#1F4E5A] hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            filteredMedicines.map((med) => {
              const isSelected = med.medicineId === selectedMedicineId;
              const fullName = `${med.genericName} ${med.dosage || ""}`.trim();
              const slope = Number(med.slope || 0);
              const status = getStatusBadge(med);

              return (
                <button
                  key={med.medicineId}
                  type="button"
                  onClick={() => onSelectMedicine(med.medicineId)}
                  className={`group flex w-full flex-col px-3.5 py-2.5 text-left transition cursor-pointer ${
                    isSelected
                      ? "border-l-4 border-[#1F4E5A] bg-[#EBF3F5]"
                      : "border-l-4 border-transparent hover:bg-[#F4F8F8]"
                  }`}
                >
                  {/* Top row: Name + Trend Icon */}
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`truncate text-xs font-bold ${
                        isSelected ? "text-[#1F4E5A]" : "text-[#1B2B30] group-hover:text-[#1F4E5A]"
                      }`}
                    >
                      {fullName}
                    </p>
                    <div className="shrink-0">
                      {slope > 0.05 ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#D9826B]" title="Demand rising">
                          <TrendingUp className="h-3 w-3" />
                        </span>
                      ) : slope < -0.05 ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#4C9F80]" title="Demand falling">
                          <TrendingDown className="h-3 w-3" />
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-300" title="Steady demand">
                          <Minus className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Bottom row: Stock on Hand + Status Badge */}
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#5B7077]">
                      Stock: <strong className="text-[#1B2B30]">{formatNumber(med.stockQuantity || 0)}</strong>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${status.badgeClass}`}>
                      {status.label}
                    </span>
                  </div>
                </button>
              );
            })
          )}
      </div>
    </section>
  );
}
