import { useState, useMemo, Fragment } from "react";
import { formatPeso } from "@shared/utils/reportUtils";
import {
  Search,
  X,
  Clock,
  Building2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  FileText,
  FileSpreadsheet,
  Download,
  Pill,
} from "lucide-react";

const ROWS_PER_PAGE = 6;

export default function DailyBarangayIssuanceTable({
  transactions = [],
  formattedDate = "Today",
  onExportBarangayRis,
  onExportSingleRequestRis,
  isExporting = false,
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedRows, setExpandedRows] = useState(() => new Set());

  const toggleRowExpand = (id) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const requestTransactions = useMemo(
    () => (transactions || []).filter((t) => t.channelType === "requests"),
    [transactions]
  );

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return requestTransactions;
    const q = searchTerm.toLowerCase().trim();
    return requestTransactions.filter((item) => {
      const matchesSubItem = (item.items || []).some(
        (sub) =>
          sub.medicineName?.toLowerCase().includes(q) ||
          sub.brandName?.toLowerCase().includes(q)
      );
      return (
        item.medicineName?.toLowerCase().includes(q) ||
        item.brandName?.toLowerCase().includes(q) ||
        item.recipient?.toLowerCase().includes(q) ||
        item.recipientSub?.toLowerCase().includes(q) ||
        item.requestNumber?.toLowerCase().includes(q) ||
        item.requestSource?.toLowerCase().includes(q) ||
        matchesSubItem ||
        (item.requestedBy || item.prescribedBy)?.toLowerCase().includes(q) ||
        (item.releasedBy || item.dispensedBy)?.toLowerCase().includes(q)
      );
    });
  }, [requestTransactions, searchTerm]);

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
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70">
              <Building2 className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-sm font-bold text-[#0d1117]">
              Barangay Requisition Issuance Log
            </h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/70">
              {requestTransactions.length}{" "}
              {requestTransactions.length === 1 ? "Requisition" : "Requisitions"}
            </span>
          </div>
          <p className="text-xs text-[#5f6673] mt-0.5">
            Barangay health center requisitions issued on {formattedDate} (normalized per request)
          </p>
        </div>

        {/* Search + Dedicated Export */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative min-w-[230px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8c929c]" />
            <input
              type="text"
              placeholder="Search requisition ID, barangay, medicine..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-[#d8dadc] rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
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

          {onExportBarangayRis && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onExportBarangayRis}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F9FBFB] text-[#1F4E5A] border border-[#CFDDE0] hover:bg-[#E5EFF1] hover:border-[#34769B]/50 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              title="Export Barangay Request Issuance Slip (Excel)"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1F4E5A]" />
              <span>Export Barangay RIS</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200/80 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="py-2.5 px-4 w-[105px]">Time</th>
              <th className="py-2.5 px-4 w-[150px]">Requisition ID</th>
              <th className="py-2.5 px-4 min-w-[200px]">Barangay Center</th>
              <th className="py-2.5 px-4 min-w-[220px]">Medicines Issued</th>
              <th className="py-2.5 px-4 w-[115px] text-right">Total Qty</th>
              <th className="py-2.5 px-4 w-[120px] text-right">Total Value</th>
              <th className="py-2.5 px-4 min-w-[140px]">Released By</th>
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
                        ? "No barangay requisitions match your search"
                        : "No barangay supply requisitions issued on this date"}
                    </span>
                    <p className="text-[11.5px] text-[#5f6673] max-w-[360px]">
                      {searchTerm
                        ? "Try clearing the search term to view all issued requisitions."
                        : `No medicine requisitions were approved or released to barangay health centers on ${formattedDate}.`}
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
              paginatedRows.map((tx) => {
                const hasMultipleItems = tx.items && tx.items.length > 1;
                const isExpanded = expandedRows.has(tx.id);
                const reqCode = tx.requestNumber || tx.recipientSub || "RIS";
                const formattedReqCode = reqCode.startsWith("#") ? reqCode : `#${reqCode}`;
                const sourceLabel = (tx.requestSource || "Online Request").toUpperCase();

                return (
                  <Fragment key={tx.id}>
                    <tr
                      onClick={() => {
                        if (hasMultipleItems) {
                          toggleRowExpand(tx.id);
                        }
                      }}
                      className={`transition-colors ${
                        hasMultipleItems
                          ? "cursor-pointer hover:bg-emerald-50/30"
                          : "hover:bg-[#fcfdfd]"
                      } ${isExpanded ? "bg-emerald-50/15" : ""}`}
                    >
                      {/* Time */}
                      <td className="py-2.5 px-4 font-mono text-[11px] text-[#5f6673] whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#8c929c]" />
                          {tx.timeFormatted}
                        </span>
                      </td>

                      {/* Requisition ID & Source */}
                      <td className="py-2.5 px-4">
                        <div className="font-mono font-bold text-[#1F4E5A] text-[11.5px]">
                          {formattedReqCode}
                        </div>
                        <span className="mt-0.5 inline-block px-1.5 py-0.2 rounded text-[9.5px] font-bold tracking-wide bg-[#f4f6f8] text-[#5f6673] border border-[#d8dadc]">
                          {sourceLabel}
                        </span>
                      </td>

                      {/* Barangay Station */}
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-[#0d1117] text-[12px] leading-tight flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          <span>{tx.recipient}</span>
                        </div>
                        {tx.requestedBy && tx.requestedBy !== "Requisition Slip" && (
                          <div className="text-[10.5px] text-[#5f6673] mt-0.5 ml-5">
                            Req by: {tx.requestedBy}
                          </div>
                        )}
                      </td>

                      {/* Medicines Issued */}
                      <td className="py-2.5 px-4">
                        {hasMultipleItems ? (
                          <div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleRowExpand(tx.id);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80 hover:bg-emerald-100 transition cursor-pointer"
                            >
                              <Pill className="h-3.5 w-3.5 text-emerald-600" />
                              <span>{tx.items.length} medicines issued</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5 text-emerald-700" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-emerald-700" />
                              )}
                            </button>
                            <p className="text-[10.5px] text-[#5f6673] mt-1 ml-0.5">
                              Click row to {isExpanded ? "collapse" : "view line items"}
                            </p>
                          </div>
                        ) : (
                          <>
                            <div className="font-semibold text-[#0d1117] flex items-center gap-1.5">
                              <Pill className="h-3 w-3 text-emerald-600 shrink-0" />
                              <span>
                                {tx.items && tx.items[0]
                                  ? tx.items[0].medicineName
                                  : tx.medicineName}
                              </span>
                            </div>
                            {(tx.items && tx.items[0]?.brandName && tx.items[0].brandName !== "-") ||
                            (tx.brandName && tx.brandName !== "-") ? (
                              <div className="text-[10.5px] text-[#5f6673] ml-4.5">
                                Brand: {tx.items?.[0]?.brandName || tx.brandName}
                              </div>
                            ) : null}
                          </>
                        )}
                      </td>

                      {/* Total Quantity */}
                      <td className="py-2.5 px-4 text-right">
                        <span className="font-black text-[#0d1117] text-[12.5px]">
                          {tx.quantity?.toLocaleString()}
                        </span>
                        <span className="text-[10.5px] text-[#5f6673] ml-1">
                          {tx.unit}
                        </span>
                      </td>

                      {/* Total Value */}
                      <td className="py-2.5 px-4 text-right font-medium text-[#0d1117]">
                        {formatPeso(tx.totalCost)}
                      </td>

                      {/* Released By + Per-Request RIS Action */}
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#5f6673] text-[11px] truncate max-w-[120px]">
                            {tx.releasedBy || tx.dispensedBy}
                          </span>
                          {onExportSingleRequestRis && (
                            <button
                              type="button"
                              disabled={isExporting}
                              onClick={(e) => {
                                e.stopPropagation();
                                onExportSingleRequestRis(tx);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-semibold bg-[#F9FBFB] text-[#1F4E5A] border border-[#CFDDE0] hover:bg-[#E5EFF1] transition-colors cursor-pointer shrink-0"
                              title={`Export RIS Slip for ${formattedReqCode}`}
                            >
                              <Download className="h-3 w-3" />
                              <span>RIS</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Expandable Line-Items Accordion Sub-Table */}
                    {hasMultipleItems && isExpanded && (
                      <tr className="bg-emerald-50/20 border-b border-[#e5e7eb]">
                        <td colSpan={7} className="p-0">
                          <div className="px-6 py-3 space-y-2 bg-[#F9FBFB] border-y border-emerald-100/80 animate-in fade-in duration-150">
                            <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 uppercase tracking-wider">
                              <span className="flex items-center gap-1.5 text-emerald-900 font-extrabold">
                                <Pill className="h-3.5 w-3.5 text-emerald-600" />
                                Requisition Line Items ({tx.items.length} medicines)
                              </span>
                              <span className="font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60">
                                {formattedReqCode}
                              </span>
                            </div>
                            <div className="rounded-xl border border-neutral-200/90 bg-white overflow-hidden shadow-2xs divide-y divide-neutral-100">
                              {tx.items.map((sub, idx) => (
                                <div
                                  key={sub.id || idx}
                                  className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-neutral-50/70 transition-colors"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-[10px] font-black text-neutral-500">
                                      #{idx + 1}
                                    </span>
                                    <div className="min-w-0">
                                      <p className="font-bold text-neutral-900 truncate">
                                        {sub.medicineName}
                                      </p>
                                      {sub.brandName && sub.brandName !== "-" && (
                                        <p className="text-[10.5px] font-medium text-neutral-500">
                                          Brand: {sub.brandName}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-6 text-right shrink-0">
                                    <div>
                                      <span className="font-black text-neutral-900 text-[12px]">
                                        {sub.quantity.toLocaleString()}
                                      </span>
                                      <span className="text-[10.5px] text-neutral-500 ml-1">
                                        {sub.unit}
                                      </span>
                                    </div>
                                    <div className="min-w-[75px] text-right font-bold text-neutral-800 text-[12px]">
                                      {formatPeso(sub.totalCost)}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {filtered.length > ROWS_PER_PAGE && (
        <div className="p-3 border-t border-[#e5e7eb] flex items-center justify-between text-xs text-[#5f6673] bg-[#fcfdfd]">
          <div>
            Showing {(validPage - 1) * ROWS_PER_PAGE + 1} to{" "}
            {Math.min(validPage * ROWS_PER_PAGE, filtered.length)} of {filtered.length} requisitions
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

