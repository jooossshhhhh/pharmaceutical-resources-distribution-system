import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Minus,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { formatNumber } from "@shared/utils/dashboardUtils";
import {
  buildMedicineActionFindings,
  formatSimpleForecastAction,
  getSimpleStockStatus,
} from "@shared/utils/forecastingUtils";
import { usePaginatedRows } from "../../../hooks/usePaginatedRows";

export default function MedicineTrendTable({
  rows = [],
  selectedMedicineId = "",
  onSelectMedicine,
  isCho = true,
  targetIsChoFacility = true,
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const getSupplyDuration = (row) => {
    const stock = Number(row?.stockQuantity || 0);
    const coverageMonths = row?.coverageMonths;
    const status = getSimpleStockStatus(row);

    if (stock === 0) {
      return {
        label: "0 days",
        sublabel: "No usable stock",
        status,
        barColor: "bg-[#8F3F2B]",
        barWidth: 0,
      };
    }
    if (coverageMonths === null || coverageMonths === undefined || coverageMonths > 12) {
      return {
        label: "> 1 yr",
        sublabel: "High stock",
        status,
        barColor: "bg-[#4C9F80]",
        barWidth: 100,
      };
    }
    if (coverageMonths < 1.0) {
      const days = Math.max(1, Math.round(coverageMonths * 30));
      const pct = Math.round(coverageMonths * 100);
      return {
        label: `~${days} days`,
        sublabel: `${pct}% of 1-mo need`,
        status,
        barColor: "bg-[#D9826B]",
        barWidth: Math.min(100, pct),
      };
    }
    const months = coverageMonths.toFixed(1);
    return {
      label: `~${months} mos`,
      sublabel: status.key === "low" ? "Below min. stock" : "Good",
      status,
      barColor: status.key === "low" ? "bg-[#D9826B]" : "bg-[#4C9F80]",
      barWidth: 100,
    };
  };

  const getSuggestedAction = (row) => {
    const findings =
      row.actionFindings &&
      row.actionFindings.action?.isCho === isCho &&
      (row.actionFindings.action?.targetIsChoFacility ?? true) === targetIsChoFacility
        ? row.actionFindings
        : buildMedicineActionFindings(row, { isCho, targetIsChoFacility });
    const simple = formatSimpleForecastAction(findings);

    const toneClassMap = {
      critical: "text-[#8F3F2B] font-bold",
      action: "text-[#2D7A5D] font-bold",
      warning: "text-[#D9826B] font-bold",
      info: "text-[#1F4E5A] font-bold",
      neutral: "text-[#5B7077] font-medium",
    };

    return {
      title: simple.label,
      detail: simple.subtext,
      className: toneClassMap[simple.tone] || "text-[#5B7077] font-medium",
    };
  };

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((row) => {
      if (q) {
        const full = `${row.genericName || ""} ${row.brandName || ""} ${row.dosage || ""} ${row.category || ""}`.toLowerCase();
        if (!full.includes(q)) return false;
      }

      if (statusFilter === "low") {
        const stock = Number(row.stockQuantity || 0);
        const threshold = Number(row.threshold || 0);
        const coverage = row.coverageMonths;
        const isLow = stock === 0 || (coverage !== null && coverage < 1.0) || (threshold > 0 && stock <= threshold);
        if (!isLow) return false;
      } else if (statusFilter === "good") {
        const stock = Number(row.stockQuantity || 0);
        const coverage = row.coverageMonths;
        const isGood = stock > 0 && (coverage === null || coverage >= 1.0);
        if (!isGood) return false;
      } else if (statusFilter === "outofstock") {
        if (Number(row.stockQuantity || 0) > 0) return false;
      }

      return true;
    });
  }, [rows, searchTerm, statusFilter]);

  const {
    currentPage,
    paginatedRows = [],
    setCurrentPage,
    totalCount,
    totalPages,
  } = usePaginatedRows(filteredRows, 10);

  const canSelect = typeof onSelectMedicine === "function";

  return (
    <section className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-xs">
      {/* Header and Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CFDDE0] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Layers className="h-4 w-4 text-[#1F4E5A]" />
          <h2 className="text-xs font-black uppercase tracking-wider text-[#1B2B30]">
            All Medicines
          </h2>
          <span className="rounded-full bg-[#E5EFF1] px-2.5 py-0.5 text-xs font-bold text-[#1F4E5A]">
            {filteredRows.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Quick Filter Buttons */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setCurrentPage(1);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                statusFilter === "all"
                  ? "bg-[#1F4E5A] text-white shadow-2xs"
                  : "bg-[#E5EFF1] text-[#5B7077] hover:text-[#1B2B30]"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("low");
                setCurrentPage(1);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                statusFilter === "low"
                  ? "bg-[#D9826B] text-white shadow-2xs"
                  : "bg-[#FBE9E3] text-[#8F3F2B] hover:opacity-90"
              }`}
            >
              Low Stock
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("outofstock");
                setCurrentPage(1);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                statusFilter === "outofstock"
                  ? "bg-[#8F3F2B] text-white shadow-2xs"
                  : "bg-[#FBE9E3] text-[#8F3F2B] hover:opacity-90"
              }`}
            >
              Out of Stock
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("good");
                setCurrentPage(1);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                statusFilter === "good"
                  ? "bg-[#2D7A5D] text-white shadow-2xs"
                  : "bg-[#E8F5F1] text-[#2D7A5D] hover:opacity-90"
              }`}
            >
              Good Stock
            </button>
          </div>

          {/* Table Search Input */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5B7077]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search in table..."
              className="h-8 w-44 sm:w-52 rounded-lg border border-[#CFDDE0] bg-[#F4F8F8] pl-8 pr-7 text-xs font-semibold text-[#1B2B30] outline-none transition placeholder:text-[#5B7077] focus:border-[#1F4E5A] focus:ring-2 focus:ring-[#1F4E5A]/20"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-left text-xs">
          <thead className="border-b border-[#CFDDE0] bg-[#F4F8F8] text-[10px] font-bold uppercase tracking-wider text-[#5B7077]">
            <tr>
              <th className="px-5 py-3">Medicine</th>
              <th className="px-4 py-3 text-right">Current Stock</th>
              <th className="px-4 py-3 text-right">Expected Need</th>
              <th className="px-4 py-3">Stock Left</th>
              <th className="px-4 py-3 text-center">Status</th>
              <th className="px-5 py-3">Suggested Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#CFDDE0]/60">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs font-semibold text-[#5B7077]">
                  No medicines match filters.
                </td>
              </tr>
            ) : (
              paginatedRows.map((row) => {
                const isSelected = row.medicineId === selectedMedicineId;
                const slope = Number(row.slope || 0);
                const fullName = `${row.genericName} ${row.dosage || ""}`.trim();
                const stock = Number(row.stockQuantity || 0);
                const need = Number(row.nextMonthDemand || row.projectedDemand || 0);
                const supply = getSupplyDuration(row);
                const action = getSuggestedAction(row);

                return (
                  <tr
                    key={row.medicineId}
                    onClick={() => canSelect && onSelectMedicine(row.medicineId)}
                    className={`transition duration-150 ${
                      isSelected
                        ? "bg-[#EBF3F5] font-medium"
                        : "hover:bg-[#F4F8F8]"
                    } ${canSelect ? "cursor-pointer" : ""}`}
                  >
                    {/* Medicine */}
                    <td className="px-5 py-3">
                      <div className="flex flex-col">
                        <span className="font-bold text-[#1B2B30]">{fullName}</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10.5px] font-medium text-[#5B7077]">
                            {row.category || "General"}
                          </span>
                          {row.brandName && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-[10px] text-slate-400">{row.brandName}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Stock on Hand */}
                    <td className="px-4 py-3 text-right font-bold text-[#1B2B30]">
                      {formatNumber(stock)} units
                      <span className="block text-[10px] font-normal text-[#5B7077]">
                        Min. stock: {formatNumber(row.threshold || 0)}
                      </span>
                      {(row.onOrderQuantity > 0 || row.expiredStockQuantity > 0) && (
                        <div className="mt-1 flex flex-wrap justify-end gap-1">
                          {row.onOrderQuantity > 0 && (
                            <span className="inline-block rounded bg-[#E5EFF1] px-1.5 py-0.5 text-[9.5px] font-bold text-[#1F4E5A]">
                              On Order: +{formatNumber(row.onOrderQuantity)}
                            </span>
                          )}
                          {row.expiredStockQuantity > 0 && (
                            <span className="inline-block rounded bg-[#FBE9E3] px-1.5 py-0.5 text-[9.5px] font-bold text-[#8F3F2B]">
                              Expired: {formatNumber(row.expiredStockQuantity)}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Needed Next Month */}
                    <td className="px-4 py-3 text-right font-bold text-[#1B2B30]">
                      <div className="flex flex-col items-end">
                        <span>~{formatNumber(need)} units</span>
                        {slope > 0.05 ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#D9826B]" title="Usage rising month-over-month">
                            <TrendingUp className="h-3 w-3" />
                            <span>Rising</span>
                          </span>
                        ) : slope < -0.05 ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#4C9F80]" title="Usage falling month-over-month">
                            <TrendingDown className="h-3 w-3" />
                            <span>Falling</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#5B7077]" title="Usage is steady">
                            <Minus className="h-3 w-3" />
                            <span>Steady</span>
                          </span>
                        )}
                      </div>
                    </td>

                    {/* How Long It Will Last */}
                    <td className="px-4 py-3 min-w-[150px]">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-[#1B2B30]">{supply.label}</span>
                          <span className="text-[10px] text-[#5B7077]">{supply.sublabel}</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#CFDDE0]/50">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${supply.barColor}`}
                            style={{ width: `${supply.barWidth}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ${supply.status.badgeClass}`}
                      >
                        {supply.status.label}
                      </span>
                    </td>

                    {/* Suggested Action */}
                    <td className="px-5 py-3">
                      <div className="flex flex-col">
                        <span className={action.className}>
                          {action.title}
                        </span>
                        <span className="text-[10.5px] text-[#5B7077]">
                          {action.detail}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#CFDDE0] bg-[#F9FBFB] px-5 py-3">
        <p className="text-xs font-medium text-[#5B7077]">
          Showing {paginatedRows.length} of {totalCount} (Page {currentPage} of {totalPages || 1})
        </p>

        {totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] text-[#5B7077] transition hover:bg-[#EBF3F5] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => setCurrentPage(pageNum)}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold transition cursor-pointer ${
                  pageNum === currentPage
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "border border-[#CFDDE0] bg-[#F9FBFB] text-[#5B7077] hover:bg-[#EBF3F5]"
                }`}
              >
                {pageNum}
              </button>
            ))}

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] text-[#5B7077] transition hover:bg-[#EBF3F5] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
