import { useState, useMemo } from "react";
import { formatPeso } from "@shared/utils/reportUtils";
import {
  Search,
  X,
  Clock,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  FileText,
  FileSpreadsheet,
  Pill,
} from "lucide-react";

const ROWS_PER_PAGE = 6;

export default function DailyWalkInDispensingTable({
  transactions = [],
  formattedDate = "Today",
  onExportWalkInSlip,
  isExporting = false,
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const walkInRows = useMemo(
    () => (transactions || []).filter((t) => !t.channelType || t.channelType === "walk_in"),
    [transactions]
  );

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return walkInRows;
    const q = searchTerm.toLowerCase().trim();
    return walkInRows.filter(
      (item) =>
        item.medicineName?.toLowerCase().includes(q) ||
        item.brandName?.toLowerCase().includes(q) ||
        item.recipient?.toLowerCase().includes(q) ||
        item.recipientSub?.toLowerCase().includes(q) ||
        item.patientCategory?.toLowerCase().includes(q) ||
        item.prescribedBy?.toLowerCase().includes(q) ||
        item.dispensedBy?.toLowerCase().includes(q)
    );
  }, [walkInRows, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  const validPage = Math.min(currentPage, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (validPage - 1) * ROWS_PER_PAGE;
    return filtered.slice(start, start + ROWS_PER_PAGE);
  }, [filtered, validPage]);

  return (
    <div className="bg-white border border-[#d8dadc] rounded-xl shadow-xs overflow-hidden transition-all">
      {/* Table Header Bar */}
      <div className="p-4 sm:p-5 border-b border-[#e5e7eb] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-blue-50 text-blue-700 border border-blue-200/70">
              <UserCheck className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-sm font-bold text-[#0d1117]">
              Walk-in Dispensing Log (CHO Pharmacy)
            </h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-blue-50 text-blue-800 border border-blue-200/70">
              {walkInRows.length} {walkInRows.length === 1 ? "Record" : "Records"}
            </span>
          </div>
          <p className="text-xs text-[#5f6673] mt-0.5">
            Direct walk-in patient dispensing transactions on {formattedDate}
          </p>
        </div>

        {/* Search + Dedicated Export */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative min-w-[230px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8c929c]" />
            <input
              type="text"
              placeholder="Search patient, medicine, prescriber..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-[#d8dadc] rounded-lg focus:outline-none focus:border-[#34769B] focus:ring-1 focus:ring-[#34769B]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8c929c] hover:text-[#0d1117]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {onExportWalkInSlip && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onExportWalkInSlip}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F9FBFB] text-[#1F4E5A] border border-[#CFDDE0] hover:bg-[#E5EFF1] hover:border-[#34769B]/50 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              title="Export CHO Walk-in Dispensing Slip (Excel)"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1F4E5A]" />
              <span>Export Walk-in Slip</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200/80 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="py-2.5 px-4 w-[110px]">Time</th>
              <th className="py-2.5 px-4 min-w-[190px]">Patient</th>
              <th className="py-2.5 px-4 min-w-[220px]">Medicine Dispensed</th>
              <th className="py-2.5 px-4 w-[110px] text-right">Quantity</th>
              <th className="py-2.5 px-4 w-[120px] text-right">Cost</th>
              <th className="py-2.5 px-4 min-w-[140px]">Prescribed By</th>
              <th className="py-2.5 px-4 min-w-[130px]">Dispensed By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f3f5]">
            {paginatedRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <FileText className="h-7 w-7 text-[#8c929c]" />
                    <span className="text-xs font-semibold text-[#0d1117]">
                      {searchTerm
                        ? "No walk-in records match your search"
                        : "No walk-in dispensing recorded on this date"}
                    </span>
                    <p className="text-[11.5px] text-[#5f6673] max-w-[360px]">
                      {searchTerm
                        ? "Try clearing the search term to view all walk-in records."
                        : `No medicines were dispensed to walk-in patients at the CHO Pharmacy on ${formattedDate}.`}
                    </p>
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => setSearchTerm("")}
                        className="mt-1 px-3 py-1 text-xs font-semibold rounded-md bg-[#f4f6f8] text-[#0d1117] hover:bg-[#e5e7eb] border border-[#d8dadc]"
                      >
                        Clear Search
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              paginatedRows.map((tx) => (
                <tr key={tx.id} className="hover:bg-[#fcfdfd] transition-colors">
                  {/* Time */}
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#5f6673] whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-[#8c929c]" />
                      {tx.timeFormatted}
                    </span>
                  </td>

                  {/* Patient */}
                  <td className="py-2.5 px-4">
                    <div className="font-bold text-[#0d1117] text-[12px] leading-tight flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                      <span>{tx.recipient}</span>
                    </div>
                    {(tx.recipientSub || tx.patientCategory) && (
                      <div className="text-[10.5px] text-[#5f6673] font-mono mt-0.5 ml-5 flex items-center gap-1.5">
                        {tx.recipientSub && <span>{tx.recipientSub}</span>}
                        {tx.patientCategory && (
                          <span className="px-1.5 py-0.2 rounded font-sans text-[9.5px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/60">
                            {tx.patientCategory}
                          </span>
                        )}
                      </div>
                    )}
                  </td>

                  {/* Medicine Dispensed */}
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-[#0d1117] flex items-center gap-1.5">
                      <Pill className="h-3 w-3 text-blue-600 shrink-0" />
                      <span>{tx.medicineName}</span>
                    </div>
                    {tx.brandName && tx.brandName !== "-" && (
                      <div className="text-[10.5px] text-[#5f6673] ml-4.5">
                        Brand: {tx.brandName}
                      </div>
                    )}
                  </td>

                  {/* Quantity */}
                  <td className="py-2.5 px-4 text-right">
                    <span className="font-black text-[#0d1117] text-[12.5px]">
                      {tx.quantity?.toLocaleString()}
                    </span>
                    <span className="text-[10.5px] text-[#5f6673] ml-1">
                      {tx.unit}
                    </span>
                  </td>

                  {/* Cost */}
                  <td className="py-2.5 px-4 text-right font-medium text-[#0d1117]">
                    {formatPeso(tx.totalCost)}
                  </td>

                  {/* Prescribed By */}
                  <td className="py-2.5 px-4 text-[#5f6673] text-[11px] truncate max-w-[150px]">
                    {tx.prescribedBy}
                  </td>

                  {/* Dispensed By */}
                  <td className="py-2.5 px-4 text-[#5f6673] text-[11px] truncate max-w-[140px]">
                    {tx.dispensedBy}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {filtered.length > ROWS_PER_PAGE && (
        <div className="p-3 border-t border-[#e5e7eb] flex items-center justify-between text-xs text-[#5f6673] bg-[#fcfdfd]">
          <div>
            Showing {(validPage - 1) * ROWS_PER_PAGE + 1} to{" "}
            {Math.min(validPage * ROWS_PER_PAGE, filtered.length)} of {filtered.length} records
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={validPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-md border border-[#d8dadc] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white text-[#0d1117]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 font-medium text-[#0d1117]">
              Page {validPage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={validPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-md border border-[#d8dadc] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white text-[#0d1117]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

