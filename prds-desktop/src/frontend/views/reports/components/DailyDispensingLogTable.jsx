import { useState, useMemo, Fragment } from "react";
import { formatPeso } from "@shared/utils/reportUtils";
import {
  Search,
  X,
  Clock,
  UserCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  FileText,
  FileSpreadsheet,
  Pill,
} from "lucide-react";

const ROWS_PER_PAGE = 8;

export default function DailyDispensingLogTable({
  transactions = [],
  formattedDate = "Today",
  showRequestsChannel = true,
  onExportWalkInSlip,
  onExportBarangayRis,
  onExportBhwFacilityRis,
  onExportSingleRequestRis,
  isExporting = false,
}) {
  const [activeChannel, setActiveChannel] = useState("walk_in"); // 'walk_in' | 'requests'
  const effectiveChannel = showRequestsChannel ? activeChannel : "walk_in";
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

  // Channel counts (requests are normalized per requisition)
  const walkInRows = useMemo(
    () => (transactions || []).filter((t) => !t.channelType || t.channelType === "walk_in"),
    [transactions]
  );
  const requestRows = useMemo(
    () => (transactions || []).filter((t) => t.channelType === "requests"),
    [transactions]
  );

  const walkInCount = walkInRows.length;
  const requestsCount = requestRows.length;

  // Active dataset based on selected channel
  const channelDataset = effectiveChannel === "requests" ? requestRows : walkInRows;

  // Filtered transactions for active channel & search
  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return channelDataset;
    const q = searchTerm.toLowerCase().trim();

    return channelDataset.filter((item) => {
      if (effectiveChannel === "requests") {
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
          matchesSubItem ||
          item.prescribedBy?.toLowerCase().includes(q) ||
          item.dispensedBy?.toLowerCase().includes(q)
        );
      }

      return (
        item.medicineName?.toLowerCase().includes(q) ||
        item.brandName?.toLowerCase().includes(q) ||
        item.recipient?.toLowerCase().includes(q) ||
        item.recipientSub?.toLowerCase().includes(q) ||
        item.patientCategory?.toLowerCase().includes(q) ||
        item.prescribedBy?.toLowerCase().includes(q) ||
        item.dispensedBy?.toLowerCase().includes(q)
      );
    });
  }, [channelDataset, effectiveChannel, searchTerm]);

  // Reset pagination on filter change
  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  const validPage = Math.min(currentPage, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (validPage - 1) * ROWS_PER_PAGE;
    return filtered.slice(start, start + ROWS_PER_PAGE);
  }, [filtered, validPage]);

  const handleChannelChange = (channel) => {
    setActiveChannel(channel);
    setSearchTerm("");
    setCurrentPage(1);
    setExpandedRows(new Set());
  };

  const currentRecordsCount = filtered.length;

  return (
    <div className="bg-white border border-[#d8dadc] rounded-xl shadow-xs overflow-hidden transition-all">
      {/* Table Header Bar */}
      <div className="p-4 sm:p-5 border-b border-[#e5e7eb] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[#0d1117]">
              {showRequestsChannel
                ? "Today's Dispensing & Issuance Log"
                : "Today's Walk-in Dispensing Log"}
            </h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#f4f6f8] text-[#5f6673] border border-[#d8dadc]">
              {currentRecordsCount} Total {currentRecordsCount === 1 ? "Record" : "Records"}
            </span>
          </div>
          <p className="text-xs text-[#5f6673] mt-0.5">
            {effectiveChannel === "walk_in"
              ? `Walk-in patient dispensing records on ${formattedDate}`
              : `Barangay health station requisitions issued on ${formattedDate}`}
          </p>
        </div>

        {/* Filter Pills + Search + Export */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {/* Channel Filters */}
          <div className="inline-flex rounded-lg border border-[#d8dadc] p-0.5 bg-[#f4f6f8]">
            <button
              type="button"
              onClick={() => handleChannelChange("walk_in")}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                effectiveChannel === "walk_in"
                  ? "bg-white text-[#0d1117] shadow-xs border border-[#d8dadc]"
                  : "text-[#5f6673] hover:text-[#0d1117]"
              }`}
            >
              <UserCheck className="h-3.5 w-3.5 text-blue-600" />
              <span>Walk-in</span>
              <span
                className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  effectiveChannel === "walk_in"
                    ? "bg-blue-50 text-blue-800 border border-blue-200/70"
                    : "bg-[#e5e7eb] text-[#5f6673]"
                }`}
              >
                {walkInCount}
              </span>
            </button>

            {showRequestsChannel && (
              <button
                type="button"
                onClick={() => handleChannelChange("requests")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  effectiveChannel === "requests"
                    ? "bg-white text-[#0d1117] shadow-xs border border-emerald-400"
                    : "text-[#5f6673] hover:text-[#0d1117]"
                }`}
              >
                <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>Barangay Requests</span>
                <span
                  className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    effectiveChannel === "requests"
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200/70"
                      : "bg-[#e5e7eb] text-[#5f6673]"
                  }`}
                >
                  {requestsCount}
                </span>
              </button>
            )}
          </div>

          {/* Search Box */}
          <div className="relative min-w-[210px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8c929c]" />
            <input
              type="text"
              placeholder={
                effectiveChannel === "walk_in"
                  ? "Search medicine, patient, prescriber..."
                  : "Search medicine, barangay..."
              }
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

          {/* Contextual Export Button */}
          {!showRequestsChannel && onExportBhwFacilityRis ? (
            <button
              type="button"
              disabled={isExporting}
              onClick={onExportBhwFacilityRis}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F9FBFB] text-[#1F4E5A] border border-[#CFDDE0] hover:bg-[#E5EFF1] hover:border-[#34769B]/50 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              title="Export Barangay Health Center RIS (BHW Sheet Only)"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1F4E5A]" />
              <span className="hidden sm:inline">Export BHW RIS</span>
              <span className="sm:hidden">Export</span>
            </button>
          ) : (
            <>
              {effectiveChannel === "walk_in" && onExportWalkInSlip && (
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={onExportWalkInSlip}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F9FBFB] text-[#1F4E5A] border border-[#CFDDE0] hover:bg-[#E5EFF1] hover:border-[#34769B]/50 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                  title="Export Walk-in Dispensing Slip (Excel)"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#1F4E5A]" />
                  <span className="hidden sm:inline">Export Walk-in Slip</span>
                  <span className="sm:hidden">Export</span>
                </button>
              )}

              {effectiveChannel === "requests" && onExportBarangayRis && (
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={onExportBarangayRis}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F9FBFB] text-[#1F4E5A] border border-[#CFDDE0] hover:bg-[#E5EFF1] hover:border-[#34769B]/50 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                  title="Export Barangay Request Issuance Slip (Excel)"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#1F4E5A]" />
                  <span className="hidden sm:inline">Export Barangay RIS</span>
                  <span className="sm:hidden">Export</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            {effectiveChannel === "requests" ? (
              /* Normalized 5-column layout for Barangay Requests (Matching Mock) */
              <tr className="border-b border-slate-200/80 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4 w-[110px]">Time</th>
                <th className="py-2.5 px-4 min-w-[240px]">Barangay Center</th>
                <th className="py-2.5 px-4 min-w-[260px]">Medicine Issued</th>
                <th className="py-2.5 px-4 w-[130px] text-right">Quantity</th>
                <th className="py-2.5 px-4 w-[130px] text-right">Total Value</th>
              </tr>
            ) : (
              /* Standard 7-column layout for Walk-in Patient Dispensing */
              <tr className="border-b border-slate-200/80 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4 w-[105px]">Time</th>
                <th className="py-2.5 px-4 min-w-[190px]">Patient</th>
                <th className="py-2.5 px-4 min-w-[220px]">Medicine Dispensed</th>
                <th className="py-2.5 px-4 w-[110px] text-right">Quantity</th>
                <th className="py-2.5 px-4 w-[115px] text-right">Total Value</th>
                <th className="py-2.5 px-4 min-w-[140px]">Prescribed By</th>
                <th className="py-2.5 px-4 min-w-[130px]">Dispensed By</th>
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-[#f1f3f5]">
            {paginatedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={effectiveChannel === "requests" ? 5 : 7}
                  className="py-10 text-center"
                >
                  <div className="flex flex-col items-center justify-center gap-2">
                    <FileText className="h-7 w-7 text-[#8c929c]" />
                    <span className="text-xs font-semibold text-[#0d1117]">
                      {searchTerm
                        ? "No records match your search filter"
                        : effectiveChannel === "requests"
                        ? "No barangay requisitions issued on this date"
                        : "No walk-in dispensing records on this date"}
                    </span>
                    <p className="text-[11.5px] text-[#5f6673] max-w-[360px]">
                      {searchTerm
                        ? "Try clearing the search term to view all transactions."
                        : effectiveChannel === "requests"
                        ? `No medicine supplies were released to barangay health centers on ${formattedDate}.`
                        : `No direct patient walk-in dispensations were recorded on ${formattedDate}.`}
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
            ) : effectiveChannel === "requests" ? (
              /* RENDER NORMALIZED BARANGAY REQUESTS */
              paginatedRows.map((tx) => {
                const hasMultipleItems = tx.items && tx.items.length > 1;
                const isExpanded = expandedRows.has(tx.id);
                const reqCode = tx.requestNumber || tx.recipientSub || "RIS";
                const formattedReqCode = reqCode.startsWith("#") ? reqCode : reqCode;
                const sourceBadge =
                  tx.requestSource === "Paper Request" ? "Paper Request" : "Requisition";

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

                      {/* Barangay Station */}
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-[#0d1117] text-[12px] leading-tight flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          <span>{tx.recipient}</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 ml-5">
                          <span className="font-mono text-[10.5px] text-[#5f6673]">
                            {formattedReqCode}
                          </span>
                          <span className="inline-block px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-[#E5EFF1] text-[#1F4E5A] border border-[#CFDDE0]">
                            {sourceBadge}
                          </span>
                        </div>
                      </td>

                      {/* Medicine Issued (Single vs Multi-Item) */}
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
                            <p className="text-[10px] text-[#5f6673] mt-1 ml-0.5">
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

                      {/* Quantity */}
                      <td className="py-2.5 px-4 text-right">
                        <span className="font-black text-[#0d1117] text-[12.5px]">
                          {tx.quantity?.toLocaleString()}
                        </span>
                        <span className="text-[10.5px] text-[#5f6673] ml-1">
                          {tx.unit}
                        </span>
                      </td>

                      {/* Total Value */}
                      <td className="py-2.5 px-4 text-right font-bold text-[#0d1117]">
                        {formatPeso(tx.totalCost)}
                      </td>
                    </tr>

                    {/* Accordion Expand for Requisition Line Items */}
                    {hasMultipleItems && isExpanded && (
                      <tr className="bg-emerald-50/25 border-b border-emerald-100">
                        <td colSpan={5} className="py-2 px-4 sm:px-6">
                          <div className="rounded-lg border border-emerald-200/80 bg-white p-3 shadow-xs my-1">
                            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 text-[11px] font-bold text-emerald-900">
                              <span className="flex items-center gap-1.5">
                                <Pill className="h-3.5 w-3.5 text-emerald-600" />
                                Requisition Line Items ({tx.items.length} medicines)
                              </span>
                              {onExportSingleRequestRis && tx.requestId && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onExportSingleRequestRis(tx.requestId, reqCode);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100"
                                >
                                  <FileSpreadsheet className="h-3 w-3 text-emerald-700" />
                                  <span>Export Slip</span>
                                </button>
                              )}
                            </div>

                            <table className="w-full text-left text-[11px]">
                              <thead>
                                <tr className="text-slate-400 font-semibold border-b border-slate-100 text-[10px] uppercase">
                                  <th className="py-1 px-2 w-8">#</th>
                                  <th className="py-1 px-2">Medicine Description</th>
                                  <th className="py-1 px-2 w-28">Brand</th>
                                  <th className="py-1 px-2 w-24 text-right">Quantity</th>
                                  <th className="py-1 px-2 w-24 text-right">Unit Cost</th>
                                  <th className="py-1 px-2 w-28 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {tx.items.map((subItem, sIdx) => (
                                  <tr key={subItem.id || sIdx} className="hover:bg-slate-50/50">
                                    <td className="py-1.5 px-2 text-slate-400 font-mono text-[10px]">
                                      {sIdx + 1}
                                    </td>
                                    <td className="py-1.5 px-2 font-medium text-slate-800">
                                      {subItem.medicineName}
                                    </td>
                                    <td className="py-1.5 px-2 text-slate-600">
                                      {subItem.brandName && subItem.brandName !== "-"
                                        ? subItem.brandName
                                        : "—"}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-bold text-slate-800">
                                      {subItem.quantity?.toLocaleString()}{" "}
                                      <span className="text-[10px] font-normal text-slate-500">
                                        {subItem.unit}
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-right text-slate-600 font-mono">
                                      {formatPeso(subItem.unitCost)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-bold text-slate-800 font-mono">
                                      {formatPeso(subItem.totalCost)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            ) : (
              /* RENDER WALK-IN PATIENT DISPENSING */
              paginatedRows.map((tx) => (
                <tr key={tx.id} className="hover:bg-[#fcfdfd] transition-colors">
                  {/* Time */}
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#5f6673] whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-[#8c929c]" />
                      {tx.timeFormatted}
                    </span>
                  </td>

                  {/* Recipient / Patient */}
                  <td className="py-2.5 px-4">
                    <div className="font-bold text-[#0d1117] text-[12px] leading-tight flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                      <span>{tx.recipient}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 ml-5">
                      {tx.recipientSub && (
                        <span className="text-[10.5px] text-[#5f6673] font-mono">
                          {tx.recipientSub}
                        </span>
                      )}
                      {tx.patientCategory && (
                        <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-blue-50 text-blue-800 border border-blue-200/70">
                          {tx.patientCategory}
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Medicine */}
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-[#0d1117] flex items-center gap-1.5">
                      <Pill className="h-3 w-3 text-emerald-600 shrink-0" />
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

                  {/* Valuation */}
                  <td className="py-2.5 px-4 text-right font-bold text-[#0d1117]">
                    {formatPeso(tx.totalCost)}
                  </td>

                  {/* Prescriber */}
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
