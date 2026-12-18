import * as XLSX from "xlsx";
import { downloadExportFile } from "../../frontend/services/downloadManager.js";
import {
  formatReportDate,
  toDateKey,
  extractCompletedRequestItems,
  formatItemDescription,
} from "./reportUtils.js";
import { getSnapshot, STORAGE_KEYS } from "../../backend/database/snapshotStore.js";
import {
  RIS_TEMPLATE_BASE64,
  INVENTORY_FORM_TEMPLATE_BASE64,
} from "../../frontend/assets/templates-excel/reportTemplateBase64.js";
import {
  consolidateInventoryRows,
  formatPoHeader,
  groupReportItemsByPo,
  processMonthlyInventoryData,
} from "./reportInventoryMath.js";

export {
  consolidateInventoryRows,
  formatPoHeader,
  groupReportItemsByPo,
  processMonthlyInventoryData,
};

/**
 * Escapes characters for XML text nodes
 */
export function escapeXml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Safely decodes XML content from a CFB entry across both Node.js (Buffer/Uint8Array)
 * and browser/WebView environments where CFB entry content is a regular Array of byte values.
 */
export function decodeXmlContent(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  const bytes =
    content instanceof Uint8Array
      ? content
      : Array.isArray(content)
      ? new Uint8Array(content)
      : typeof globalThis.Buffer !== "undefined" && globalThis.Buffer.isBuffer(content)
      ? new Uint8Array(content.buffer, content.byteOffset, content.byteLength)
      : new Uint8Array(content);
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Matches an exact spreadsheet cell element (<c r="REF".../> or <c r="REF"...>...</c>)
 * without accidentally crossing into subsequent cell or row nodes.
 */
export const cellRegex = (cellRef) =>
  new RegExp(`<c r="${cellRef}"(?: [^>]*?)?(?:\\/>|>[\\s\\S]*?<\\/c>)`);

/**
 * Shifts row and cell indices in an XML chunk by an offset
 */
function shiftRowXml(rowXml, offset) {
  return rowXml
    .replace(/r="(\d+)"/g, (_, r) => `r="${Number(r) + offset}"`)
    .replace(/([D-I])(\d+)/g, (_, col, r) => `${col}${Number(r) + offset}`);
}

/**
 * Shifts merge cell ranges starting at or after row 18 by an offset
 */
function updateMergeCellsXml(mergeCellsXml, offset) {
  return mergeCellsXml.replace(/ref="([D-I])(\d+):([D-I])(\d+)"/g, (_, c1, r1, c2, r2) => {
    const row1 = Number(r1);
    const row2 = Number(r2);
    if (row1 >= 18) {
      return `ref="${c1}${row1 + offset}:${c2}${row2 + offset}"`;
    }
    return `ref="${c1}${row1}:${c2}${row2}"`;
  });
}

/**
 * Builds Sheet 1 (CHO) XML directly inside the template package, preserving:
 * - D1:I1 title header & D2:I2 subtitle
 * - D4:E4 date & D5:E5 RIS NO
 * - Row 7 navy blue column headers and cell borders
 * - Rows 8-17 (10 rows) data grid with exact cell borders
 * - Rows 18-30 Pharmacist & City Health Officer signature section
 */
function buildSheet1Xml(originalXml, items = [], dateStr = "", risNo = "") {
  let xml = originalXml;

  // Replace E4 date
  xml = xml.replace(
    cellRegex("E4"),
    `<c r="E4" s="5" t="inlineStr"><is><t>${escapeXml(dateStr)}</t></is></c>`
  );
  // Replace E5 RIS NO if provided; otherwise retain clean underline cell style
  if (risNo) {
    xml = xml.replace(
      cellRegex("E5"),
      `<c r="E5" s="5" t="inlineStr"><is><t>${escapeXml(risNo)}</t></is></c>`
    );
  } else {
    xml = xml.replace(cellRegex("E5"), `<c r="E5" s="5"/>`);
  }

  const itemCount = items.length;
  const numGridRows = Math.max(10, itemCount);
  const offset = numGridRows - 10;

  // Calculate dynamic column widths to prevent text clipping
  let maxDescLen = 0;
  let maxBrandLen = 0;
  let maxUnitLen = 0;
  let maxAreaLen = 0;

  items.forEach((item) => {
    if (!item) return;
    if ((item.description || "").length > maxDescLen) maxDescLen = item.description.length;
    if ((item.brand || "").length > maxBrandLen) maxBrandLen = item.brand.length;
    if ((item.unit || "").length > maxUnitLen) maxUnitLen = item.unit.length;
    if ((item.area || "").length > maxAreaLen) maxAreaLen = item.area.length;
  });

  const widthColE = Math.max(38, Math.min(75, maxDescLen + 6));
  const widthColF = Math.max(15, Math.min(30, maxBrandLen + 4));
  const widthColG = Math.max(14, Math.min(22, maxUnitLen + 4));
  const widthColI = Math.max(32, Math.min(65, maxAreaLen + 6));

  const newColsXml = `<cols><col min="4" max="4" width="8.71" customWidth="1"/><col min="5" max="5" width="${widthColE.toFixed(2)}" customWidth="1"/><col min="6" max="6" width="${widthColF.toFixed(2)}" customWidth="1"/><col min="7" max="7" width="${widthColG.toFixed(2)}" customWidth="1"/><col min="8" max="8" width="8.71" customWidth="1"/><col min="9" max="9" width="${widthColI.toFixed(2)}" customWidth="1"/></cols>`;
  xml = xml.replace(/<cols>[\s\S]*?<\/cols>/, newColsXml);

  let dataRowsXml = "";
  for (let i = 0; i < numGridRows; i++) {
    const rowNum = 8 + i;
    const item = items[i];

    const descLen = (item?.description || "").length;
    const areaLen = (item?.area || "").length;
    const estimatedLines = item
      ? Math.max(
          Math.ceil(descLen / Math.max(30, widthColE - 4)),
          Math.ceil(areaLen / Math.max(26, widthColI - 4)),
          1
        )
      : 1;
    const rowHeightAttr = estimatedLines > 1
      ? ` ht="${(22 + (estimatedLines - 1) * 16).toFixed(1)}" customHeight="1"`
      : ` ht="22" customHeight="1"`;

    dataRowsXml += `<row r="${rowNum}" spans="4:9"${rowHeightAttr} x14ac:dyDescent="0.25">`;
    if (item) {
      dataRowsXml += `<c r="D${rowNum}" s="7"><v>${i + 1}</v></c>`;
      dataRowsXml += `<c r="E${rowNum}" s="7" t="inlineStr"><is><t>${escapeXml(item.description)}</t></is></c>`;
      dataRowsXml += `<c r="F${rowNum}" s="7" t="inlineStr"><is><t>${escapeXml(item.brand || "-")}</t></is></c>`;
      dataRowsXml += `<c r="G${rowNum}" s="7" t="inlineStr"><is><t>${escapeXml(item.unit || "")}</t></is></c>`;
      dataRowsXml += `<c r="H${rowNum}" s="7"><v>${Number(item.quantity) || 0}</v></c>`;
      dataRowsXml += `<c r="I${rowNum}" s="7" t="inlineStr"><is><t>${escapeXml(item.area || "PHARMACY DISPENSING")}</t></is></c>`;
    } else {
      // Empty row preserving exact borders & alignment
      dataRowsXml += `<c r="D${rowNum}" s="7"/><c r="E${rowNum}" s="7"/><c r="F${rowNum}" s="7"/><c r="G${rowNum}" s="7"/><c r="H${rowNum}" s="7"/><c r="I${rowNum}" s="7"/>`;
    }
    dataRowsXml += `</row>`;
  }

  if (offset === 0) {
    // Exactly 10 rows: replace rows 8 through 17 while keeping rows 18-30 intact
    const oldRowsRegex = /<row r="8"[\s\S]*?<row r="17"[^>]*>[\s\S]*?<\/row>/;
    xml = xml.replace(oldRowsRegex, dataRowsXml);
  } else {
    // Dynamic expansion if > 10 items: shift spacer and signature rows (rows 18 to 30) down by offset
    const sigRowsMatch = xml.match(/(<row r="18"[\s\S]*?<\/sheetData>)/);
    if (sigRowsMatch) {
      const sigRowsWithoutEnd = sigRowsMatch[1].replace("</sheetData>", "");
      const shiftedSigRows = shiftRowXml(sigRowsWithoutEnd, offset);

      const oldRowsRegex = /<row r="8"[\s\S]*?<\/sheetData>/;
      xml = xml.replace(oldRowsRegex, `${dataRowsXml}${shiftedSigRows}</sheetData>`);
    }

    xml = xml.replace(/<dimension ref="D1:I\d+"/, `<dimension ref="D1:I${30 + offset}"`);

    xml = xml.replace(/<mergeCells count="\d+">([\s\S]*?)<\/mergeCells>/, (match, inner) => {
      const updatedInner = updateMergeCellsXml(inner, offset);
      return `<mergeCells count="26">${updatedInner}</mergeCells>`;
    });
  }

  return xml;
}

/**
 * Builds Sheet 2 (BHW) XML directly inside the template package, preserving:
 * - D1:I1 title header & D2:I2 subtitle
 * - D4:E4 date & D5:E5 RIS NO
 * - Row 7 navy blue column headers and cell borders
 * - Rows 8-17 (10 rows) data grid with exact cell borders
 * - Rows 18-27 Midwife & Pharmacist signature section with borders
 */
function buildSheet2Xml(originalXml, items = [], dateStr = "", risNo = "") {
  let xml = originalXml.replace(/topLeftCell="A28"/g, 'topLeftCell="A1"');

  // Replace E4 date
  xml = xml.replace(
    cellRegex("E4"),
    `<c r="E4" s="5" t="inlineStr"><is><t>${escapeXml(dateStr)}</t></is></c>`
  );
  // Replace E5 RIS NO if provided; otherwise retain clean underline cell style
  if (risNo) {
    xml = xml.replace(
      cellRegex("E5"),
      `<c r="E5" s="5" t="inlineStr"><is><t>${escapeXml(risNo)}</t></is></c>`
    );
  } else {
    xml = xml.replace(cellRegex("E5"), `<c r="E5" s="5"/>`);
  }

  const itemCount = items.length;
  const numGridRows = Math.max(10, itemCount);
  const offset = numGridRows - 10;

  // Calculate dynamic column widths to prevent text clipping
  let maxDescLen = 0;
  let maxBrandLen = 0;
  let maxUnitLen = 0;
  let maxAreaLen = 0;

  items.forEach((item) => {
    if (!item) return;
    if ((item.description || "").length > maxDescLen) maxDescLen = item.description.length;
    if ((item.brand || "").length > maxBrandLen) maxBrandLen = item.brand.length;
    if ((item.unit || "").length > maxUnitLen) maxUnitLen = item.unit.length;
    if ((item.area || "").length > maxAreaLen) maxAreaLen = item.area.length;
  });

  const widthColE = Math.max(38, Math.min(75, maxDescLen + 6));
  const widthColF = Math.max(15, Math.min(30, maxBrandLen + 4));
  const widthColG = Math.max(14, Math.min(22, maxUnitLen + 4));
  const widthColI = Math.max(32, Math.min(65, maxAreaLen + 6));

  const newColsXml = `<cols><col min="4" max="4" width="8.71" customWidth="1"/><col min="5" max="5" width="${widthColE.toFixed(2)}" customWidth="1"/><col min="6" max="6" width="${widthColF.toFixed(2)}" customWidth="1"/><col min="7" max="7" width="${widthColG.toFixed(2)}" customWidth="1"/><col min="8" max="8" width="8.71" customWidth="1"/><col min="9" max="9" width="${widthColI.toFixed(2)}" customWidth="1"/></cols>`;
  xml = xml.replace(/<cols>[\s\S]*?<\/cols>/, newColsXml);

  let dataRowsXml = "";
  for (let i = 0; i < numGridRows; i++) {
    const rowNum = 8 + i;
    const item = items[i];

    const descLen = (item?.description || "").length;
    const areaLen = (item?.area || "").length;
    const estimatedLines = item
      ? Math.max(
          Math.ceil(descLen / Math.max(30, widthColE - 4)),
          Math.ceil(areaLen / Math.max(26, widthColI - 4)),
          1
        )
      : 1;
    const rowHeightAttr = estimatedLines > 1
      ? ` ht="${(22 + (estimatedLines - 1) * 16).toFixed(1)}" customHeight="1"`
      : ` ht="22" customHeight="1"`;

    dataRowsXml += `<row r="${rowNum}" spans="4:9"${rowHeightAttr} x14ac:dyDescent="0.25">`;
    if (item) {
      dataRowsXml += `<c r="D${rowNum}" s="35"><v>${i + 1}</v></c>`;
      dataRowsXml += `<c r="E${rowNum}" s="7" t="inlineStr"><is><t>${escapeXml(item.description)}</t></is></c>`;
      dataRowsXml += `<c r="F${rowNum}" s="35" t="inlineStr"><is><t>${escapeXml(item.brand || "-")}</t></is></c>`;
      dataRowsXml += `<c r="G${rowNum}" s="35" t="inlineStr"><is><t>${escapeXml(item.unit || "")}</t></is></c>`;
      dataRowsXml += `<c r="H${rowNum}" s="35"><v>${Number(item.quantity) || 0}</v></c>`;
      dataRowsXml += `<c r="I${rowNum}" s="35" t="inlineStr"><is><t>${escapeXml(item.area || "BARANGAY HEALTH CENTER")}</t></is></c>`;
    } else {
      // Empty row preserving exact borders & alignment
      dataRowsXml += `<c r="D${rowNum}" s="35"/><c r="E${rowNum}" s="7"/><c r="F${rowNum}" s="35"/><c r="G${rowNum}" s="35"/><c r="H${rowNum}" s="35"/><c r="I${rowNum}" s="35"/>`;
    }
    dataRowsXml += `</row>`;
  }

  if (offset === 0) {
    const oldRowsRegex = /<row r="8"[\s\S]*?<row r="17"[^>]*>[\s\S]*?<\/row>/;
    xml = xml.replace(oldRowsRegex, dataRowsXml);
  } else {
    const sigRowsMatch = xml.match(/(<row r="18"[\s\S]*?<\/sheetData>)/);
    if (sigRowsMatch) {
      const sigRowsWithoutEnd = sigRowsMatch[1].replace("</sheetData>", "");
      const shiftedSigRows = shiftRowXml(sigRowsWithoutEnd, offset);

      const oldRowsRegex = /<row r="8"[\s\S]*?<\/sheetData>/;
      xml = xml.replace(oldRowsRegex, `${dataRowsXml}${shiftedSigRows}</sheetData>`);
    }

    xml = xml.replace(/<dimension ref="D1:I\d+"/, `<dimension ref="D1:I${27 + offset}"`);

    xml = xml.replace(/<mergeCells count="\d+">([\s\S]*?)<\/mergeCells>/, (match, inner) => {
      const updatedInner = updateMergeCellsXml(inner, offset);
      return `<mergeCells count="20">${updatedInner}</mergeCells>`;
    });
  }

  return xml;
}

function removeCfbEntry(zip, pathSuffix) {
  if (!zip || !Array.isArray(zip.FullPaths) || !Array.isArray(zip.FileIndex)) return;
  const idx = zip.FullPaths.findIndex((p) => p.endsWith(pathSuffix));
  if (idx !== -1) {
    zip.FullPaths.splice(idx, 1);
    zip.FileIndex.splice(idx, 1);
  }
}

/**
 * Builds the Excel XLSX binary buffer directly into the client's official template package.
 * Guarantees 100% preservation of:
 * - Font faces, sizes, and colors (Dark Navy headers)
 * - All cell border outlines (header and data grids)
 * - Exact column widths and row heights
 * - Centered / left alignment
 */
const appendCompletedOtherProgramRisItems = ({
  choMap,
  otherProgramsRows = [],
  targetDateKey,
  medicinesMap,
  facilityId = null,
}) => {
  (otherProgramsRows || []).forEach((prog) => {
    if (!prog) return;
    const status = String(prog.status || "").toUpperCase();
    if (status !== "COMPLETED") return;
    if (facilityId && prog.facility_id && String(prog.facility_id) !== String(facilityId)) {
      return;
    }

    const effectiveDateKey = toDateKey(prog.completed_at || prog.program_date || prog.created_at);
    if (effectiveDateKey !== targetDateKey) return;

    const area = String(prog.program_name || "OTHER PROGRAM").trim().toUpperCase() || "OTHER PROGRAM";
    const meds = Array.isArray(prog.medicines)
      ? prog.medicines
      : Array.isArray(prog.items)
        ? prog.items
        : [];

    meds.forEach((pm) => {
      if (!pm) return;
      const qty = Number(pm.quantity_used ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) return;

      const med =
        pm.medicine ||
        (pm.medicine_id ? medicinesMap.get(String(pm.medicine_id)) : null) ||
        {};
      const generic = (med.generic_name || pm.generic_name || "").trim();
      const dosage = (med.dosage || pm.dosage || "").trim();
      const desc = formatItemDescription(generic, dosage);
      const brand = (pm.brand_name || med.brand_name || "-").trim().toUpperCase() || "-";
      const unit = (pm.unit_of_measure || med.unit_of_measure || "UNIT").trim().toUpperCase() || "UNIT";
      const key = `${desc}__${brand}__${unit}__${area}`;

      if (!choMap.has(key)) {
        choMap.set(key, {
          description: desc,
          brand,
          unit,
          quantity: qty,
          area,
        });
      } else {
        choMap.get(key).quantity += qty;
      }
    });
  });
};

export function buildDailyRisBuffer({
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  selectedDate = new Date(),
  risNo = "",
  facilityName = "",
  facilityId = null,
  sheetScope = "all", // 'all' | 'walk_in' | 'requests'
  requestId = null,
  isBhw = false,
}) {
  const defaultExport = Reflect.get(XLSX, "default");
  const cfb =
    XLSX.CFB ||
    defaultExport?.CFB ||
    (typeof window !== "undefined" ? window.XLSX?.CFB || window.CFB : null);

  const scopedRequests = requestId
    ? (requestRows || []).filter((r) => String(r?.id) === String(requestId))
    : requestRows;

  let resolvedRisNo = risNo;
  if (!resolvedRisNo && requestId && scopedRequests.length === 1) {
    const req = scopedRequests[0];
    resolvedRisNo =
      req.request_number ||
      (req.id ? `RQ-${String(req.id).slice(0, 8).toUpperCase()}` : "");
  }

  if (!cfb || !RIS_TEMPLATE_BASE64) {
    const wb = buildDailyRisWorkbook({
      dispensingRows,
      requestRows: scopedRequests,
      otherProgramsRows,
      selectedDate,
      risNo: resolvedRisNo,
      facilityName,
      facilityId,
      sheetScope,
      isBhw,
    });
    return XLSX.write(wb, { bookType: "xlsx", type: "array" });
  }

  try {
    const zip = cfb.read(RIS_TEMPLATE_BASE64, { type: "base64" });
    const s1Entry = cfb.find(zip, "sheet1.xml") || cfb.find(zip, "/xl/worksheets/sheet1.xml");
    const s2Entry = cfb.find(zip, "sheet2.xml") || cfb.find(zip, "/xl/worksheets/sheet2.xml");

    if (!s1Entry || !s2Entry) {
      const wb = buildDailyRisWorkbook({
        dispensingRows,
        requestRows: scopedRequests,
        otherProgramsRows,
        selectedDate,
        risNo: resolvedRisNo,
        facilityName,
        facilityId,
        sheetScope,
        isBhw,
      });
      return XLSX.write(wb, { bookType: "xlsx", type: "array" });
    }

    const dateFormatted = formatReportDate(selectedDate).toUpperCase();
    const targetDateKey = toDateKey(selectedDate);
    const medicinesSnapshot = getSnapshot(STORAGE_KEYS.MEDICINES, []);
    const medicinesMap = new Map(medicinesSnapshot.map((m) => [String(m.id), m]));

    // 1. Sheet 1 (CHO/BHS): Dispensing record in the dispensing module
    const choRows = (dispensingRows || []).filter((r) => {
      if (!r || r.voided_at) return false;
      if (facilityId) {
        const rFac = String(r.facility_id || r.facility?.id || "");
        if (rFac && rFac !== String(facilityId)) return false;
      }
      return toDateKey(r.dispense_date || r.created_at) === targetDateKey;
    });

    const choMap = new Map();
    choRows.forEach((r) => {
      const med =
        r.medicine ||
        (r.medicine_id ? medicinesMap.get(String(r.medicine_id)) : null) ||
        {};
      const generic = (med.generic_name || r.generic_name || "").trim();
      const dosage = (med.dosage || r.dosage || "").trim();
      const desc = formatItemDescription(generic, dosage);
      const brand = (med.brand_name || r.brand_name || "-").trim().toUpperCase();
      const unit = (med.unit_of_measure || r.unit_of_measure || "UNIT").trim().toUpperCase();
      const key = `${desc}__${brand}__${unit}`;
      const qty = Number(r.quantity) || 0;

      if (!choMap.has(key)) {
        choMap.set(key, {
          description: desc,
          brand,
          unit,
          quantity: qty,
          area: facilityName ? `${facilityName.toUpperCase()} DISPENSING` : "PHARMACY DISPENSING",
        });
      } else {
        choMap.get(key).quantity += qty;
      }
    });
    if (!isBhw && sheetScope !== "requests") {
      appendCompletedOtherProgramRisItems({
        choMap,
        otherProgramsRows,
        targetDateKey,
        medicinesMap,
        facilityId,
      });
    }
    const choItems = Array.from(choMap.values());

    // 2. Sheet 2 (BHW): Completed Requests to Barangay Health Stations
    const bhwRawItems = extractCompletedRequestItems(scopedRequests, targetDateKey, medicinesMap);
    const bhwMap = new Map();
    bhwRawItems.forEach((item) => {
      const med =
        item.medicine ||
        (item.medicine_id ? medicinesMap.get(String(item.medicine_id)) : null) ||
        {};
      const generic = (med.generic_name || item.generic_name || "").trim();
      const dosage = (med.dosage || item.dosage || "").trim();
      const desc = item.description || formatItemDescription(generic, dosage);
      const brand = (med.brand_name || item.brand || "-").trim().toUpperCase();
      const unit = (med.unit_of_measure || item.unit || "UNIT").trim().toUpperCase();
      const area = (item.facilityName || "BARANGAY HEALTH CENTER").trim().toUpperCase();
      const key = `${desc}__${brand}__${unit}__${area}`;
      const qty = Number(item.quantity) || 0;

      if (!bhwMap.has(key)) {
        bhwMap.set(key, {
          description: desc,
          brand,
          unit,
          quantity: qty,
          area,
        });
      } else {
        bhwMap.get(key).quantity += qty;
      }
    });
    const bhwItems = Array.from(bhwMap.values());

    const origS1Xml = decodeXmlContent(s1Entry.content);
    const origS2Xml = decodeXmlContent(s2Entry.content);

    // For Barangay Health Center exports (isBhw), route facility dispensing into the BHW sheet
    // and strip the CHO sheet so only BHW appears in the downloaded workbook.
    const sheet1Items = isBhw ? [] : choItems;
    const sheet2Items = isBhw ? [...choItems, ...bhwItems] : bhwItems;

    const newS1Xml = buildSheet1Xml(origS1Xml, sheet1Items, dateFormatted, resolvedRisNo);
    const newS2Xml = buildSheet2Xml(origS2Xml, sheet2Items, dateFormatted, resolvedRisNo);

    s1Entry.content = new TextEncoder().encode(newS1Xml);
    s1Entry.size = s1Entry.content.length;

    s2Entry.content = new TextEncoder().encode(newS2Xml);
    s2Entry.size = s2Entry.content.length;

    if (isBhw || sheetScope === "walk_in" || sheetScope === "requests") {
      const keepCho = !isBhw && sheetScope === "walk_in";
      const wbEntry = cfb.find(zip, "workbook.xml") || cfb.find(zip, "/xl/workbook.xml");
      if (wbEntry) {
        let wbXml = decodeXmlContent(wbEntry.content);
        wbXml = wbXml.replace(/activeTab="1"\s*/, "");
        if (keepCho) {
          wbXml = wbXml.replace(/<sheet name="BHW"[^>]*\/>/, "");
        } else {
          wbXml = wbXml.replace(/<sheet name="CHO"[^>]*\/>/, "");
        }
        wbEntry.content = new TextEncoder().encode(wbXml);
        wbEntry.size = wbEntry.content.length;
      }

      const relsEntry = cfb.find(zip, "workbook.xml.rels") || cfb.find(zip, "/xl/_rels/workbook.xml.rels");
      if (relsEntry) {
        let relsXml = decodeXmlContent(relsEntry.content);
        if (keepCho) {
          relsXml = relsXml.replace(/<Relationship Id="rId2"[^>]*\/>/, "");
        } else {
          relsXml = relsXml.replace(/<Relationship Id="rId1"[^>]*\/>/, "");
        }
        relsEntry.content = new TextEncoder().encode(relsXml);
        relsEntry.size = relsEntry.content.length;
      }

      const ctEntry = cfb.find(zip, "[Content_Types].xml");
      if (ctEntry) {
        let ctXml = decodeXmlContent(ctEntry.content);
        if (keepCho) {
          ctXml = ctXml.replace(/<Override PartName="\/xl\/worksheets\/sheet2\.xml"[^>]*\/>/, "");
        } else {
          ctXml = ctXml.replace(/<Override PartName="\/xl\/worksheets\/sheet1\.xml"[^>]*\/>/, "");
        }
        ctEntry.content = new TextEncoder().encode(ctXml);
        ctEntry.size = ctEntry.content.length;
      }

      const appEntry = cfb.find(zip, "app.xml") || cfb.find(zip, "/docProps/app.xml");
      if (appEntry) {
        let appXml = decodeXmlContent(appEntry.content);
        const keptName = keepCho ? "CHO" : "BHW";
        appXml = appXml
          .replace(/<vt:i4>2<\/vt:i4>/, "<vt:i4>1</vt:i4>")
          .replace(
            /<vt:vector size="2" baseType="lpstr"><vt:lpstr>CHO<\/vt:lpstr><vt:lpstr>BHW<\/vt:lpstr><\/vt:vector>/,
            `<vt:vector size="1" baseType="lpstr"><vt:lpstr>${keptName}</vt:lpstr></vt:vector>`
          );
        appEntry.content = new TextEncoder().encode(appXml);
        appEntry.size = appEntry.content.length;
      }

      removeCfbEntry(zip, keepCho ? "sheet2.xml" : "sheet1.xml");
    }

    return cfb.write(zip, { fileType: "zip", type: "array" });
  } catch (err) {
    console.warn("Failed to inject into template CFB, falling back to XLSX.write:", err);
    const wb = buildDailyRisWorkbook({
      dispensingRows,
      requestRows: scopedRequests,
      selectedDate,
      risNo: resolvedRisNo,
      facilityName,
      facilityId,
      sheetScope,
      isBhw,
    });
    return XLSX.write(wb, { bookType: "xlsx", type: "array" });
  }
}

/**
 * Builds the 2-Sheet Request and Issuance Slip (RIS) Workbook using the official template:
 * - Sheet 1: CHO (Pharmacy Dispensing - Walk-ins)
 * - Sheet 2: BHW (Medicine Requests fulfilled to Barangay Health Stations)
 * Fallback workbook builder when binary CFB package is not available.
 */
export function buildDailyRisWorkbook({
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  selectedDate = new Date(),
  risNo = "",
  facilityName = "",
  facilityId = null,
  sheetScope = "all", // 'all' | 'walk_in' | 'requests'
  isBhw = false,
}) {
  let wb;

  try {
    if (RIS_TEMPLATE_BASE64) {
      wb = XLSX.read(RIS_TEMPLATE_BASE64, {
        type: "base64",
        cellStyles: true,
      });
    }
  } catch (err) {
    console.warn("Could not load RIS base64 template, falling back to clean workbook:", err);
  }

  // Fallback if template loading failed
  if (!wb || !wb.SheetNames || wb.SheetNames.length === 0) {
    wb = XLSX.utils.book_new();
  }

  const dateFormatted = formatReportDate(selectedDate).toUpperCase();
  const targetDateKey = toDateKey(selectedDate);
  const medicinesSnapshot = getSnapshot(STORAGE_KEYS.MEDICINES, []);
  const medicinesMap = new Map(medicinesSnapshot.map((m) => [String(m.id), m]));

  // ----------------------------------------------------
  // SHEET 1: CHO / BHS (Pharmacy/Station Dispensing from dispensing module)
  // ----------------------------------------------------
  const choRows = (dispensingRows || []).filter((r) => {
    if (!r || r.voided_at || r.record_type === "HISTORY_ONLY") return false;
    if (facilityId) {
      const rFac = String(r.facility_id || r.facility?.id || "");
      if (rFac && rFac !== String(facilityId)) return false;
    }
    return toDateKey(r.dispense_date || r.created_at) === targetDateKey;
  });

  const choMap = new Map();
  choRows.forEach((r) => {
    const med =
      r.medicine ||
      (r.medicine_id ? medicinesMap.get(String(r.medicine_id)) : null) ||
      {};
    const generic = (med.generic_name || r.generic_name || "").trim();
    const dosage = (med.dosage || r.dosage || "").trim();
    const desc = formatItemDescription(generic, dosage);
    const brand = (med.brand_name || r.brand_name || "-").trim().toUpperCase();
    const unit = (med.unit_of_measure || r.unit_of_measure || "UNIT").trim().toUpperCase();
    const key = `${desc}__${brand}__${unit}`;
    const qty = Number(r.quantity) || 0;

    if (!choMap.has(key)) {
      choMap.set(key, {
        description: desc,
        brand,
        unit,
        quantity: qty,
        area: facilityName ? `${facilityName.toUpperCase()} DISPENSING` : "PHARMACY DISPENSING",
      });
    } else {
      choMap.get(key).quantity += qty;
    }
  });
  if (!isBhw && sheetScope !== "requests") {
    appendCompletedOtherProgramRisItems({
      choMap,
      otherProgramsRows,
      targetDateKey,
      medicinesMap,
      facilityId,
    });
  }
  const choItems = Array.from(choMap.values());

  let choWs = wb.Sheets["CHO"];
  if (!choWs) {
    choWs = {};
    wb.SheetNames.push("CHO");
    wb.Sheets["CHO"] = choWs;
  }

  // Set Header Title & Date (Cells D1, D2, D4, E4, D5, E5)
  choWs["D1"] = { t: "s", v: facilityName ? facilityName.toUpperCase() : "VICENTE MENDIOLA CENTER FOR HEALTH" };
  choWs["D2"] = { t: "s", v: facilityName ? `REQUEST ISSUANCE SLIP - ${facilityName.toUpperCase()}` : "REQUEST ISSUANCE SLIP" };
  choWs["D4"] = { t: "s", v: "DATE: " };
  choWs["E4"] = { t: "s", v: dateFormatted };
  choWs["D5"] = { t: "s", v: "RIS NO." };
  choWs["E5"] = { t: "s", v: risNo || "" };

  // Set Table Column Headers (Row 7)
  choWs["D7"] = { t: "s", v: "ITEM NO" };
  choWs["E7"] = { t: "s", v: "ITEM DESCRIPTION" };
  choWs["F7"] = { t: "s", v: "BRAND" };
  choWs["G7"] = { t: "s", v: "UNIT" };
  choWs["H7"] = { t: "s", v: "QTY" };
  choWs["I7"] = { t: "s", v: "AREA " };

  // Populate data rows starting at Row 8 (10 rows in template: 8-17)
  const maxTemplateRows = Math.max(10, choItems.length);
  for (let i = 0; i < maxTemplateRows; i++) {
    const rowNum = 8 + i;
    const item = choItems[i];

    if (item) {
      choWs[`D${rowNum}`] = { t: "n", v: i + 1 };
      choWs[`E${rowNum}`] = { t: "s", v: item.description };
      choWs[`F${rowNum}`] = { t: "s", v: item.brand };
      choWs[`G${rowNum}`] = { t: "s", v: item.unit };
      choWs[`H${rowNum}`] = { t: "n", v: item.quantity };
      choWs[`I${rowNum}`] = { t: "s", v: item.area };
    } else if (i < 10) {
      // Clear sample placeholder if no data, leaving cells empty for blank template export
      choWs[`D${rowNum}`] = { t: "s", v: "" };
      choWs[`E${rowNum}`] = { t: "s", v: "" };
      choWs[`F${rowNum}`] = { t: "s", v: "" };
      choWs[`G${rowNum}`] = { t: "s", v: "" };
      choWs[`H${rowNum}`] = { t: "s", v: "" };
      choWs[`I${rowNum}`] = { t: "s", v: "" };
    }
  }

  // Auto-fit column widths and row heights for CHO sheet
  let maxChoDescLen = 0;
  let maxChoBrandLen = 0;
  let maxChoUnitLen = 0;
  let maxChoAreaLen = 0;
  choItems.forEach((item) => {
    if (!item) return;
    if ((item.description || "").length > maxChoDescLen) maxChoDescLen = item.description.length;
    if ((item.brand || "").length > maxChoBrandLen) maxChoBrandLen = item.brand.length;
    if ((item.unit || "").length > maxChoUnitLen) maxChoUnitLen = item.unit.length;
    if ((item.area || "").length > maxChoAreaLen) maxChoAreaLen = item.area.length;
  });

  choWs["!cols"] = [
    null, null, null,
    { wch: 10 }, // D: ITEM NO
    { wch: Math.max(38, Math.min(75, maxChoDescLen + 6)) }, // E: ITEM DESCRIPTION
    { wch: Math.max(15, Math.min(30, maxChoBrandLen + 4)) }, // F: BRAND
    { wch: Math.max(14, Math.min(22, maxChoUnitLen + 4)) }, // G: UNIT
    { wch: 10 }, // H: QTY
    { wch: Math.max(32, Math.min(65, maxChoAreaLen + 6)) }, // I: AREA
  ];

  // ----------------------------------------------------
  // SHEET 2: BHW (Completed Medicine Requests to Barangays)
  // ----------------------------------------------------
  const bhwRawItems = extractCompletedRequestItems(requestRows, targetDateKey, medicinesMap);
  const bhwMap = new Map();
  bhwRawItems.forEach((item) => {
    const med =
      item.medicine ||
      (item.medicine_id ? medicinesMap.get(String(item.medicine_id)) : null) ||
      {};
    const generic = (med.generic_name || item.generic_name || "").trim();
    const dosage = (med.dosage || item.dosage || "").trim();
    const desc = item.description || formatItemDescription(generic, dosage);
    const brand = (med.brand_name || item.brand || "-").trim().toUpperCase();
    const unit = (med.unit_of_measure || item.unit || "UNIT").trim().toUpperCase();
    const area = (item.facilityName || "BARANGAY HEALTH CENTER").trim().toUpperCase();
    const key = `${desc}__${brand}__${unit}__${area}`;
    const qty = Number(item.quantity) || 0;

    if (!bhwMap.has(key)) {
      bhwMap.set(key, {
        description: desc,
        brand,
        unit,
        quantity: qty,
        area,
      });
    } else {
      bhwMap.get(key).quantity += qty;
    }
  });
  const requestItems = Array.from(bhwMap.values());
  const bhwItems = isBhw ? [...choItems, ...requestItems] : requestItems;

  let bhwWs = wb.Sheets["BHW"];
  if (!bhwWs) {
    bhwWs = {};
    wb.SheetNames.push("BHW");
    wb.Sheets["BHW"] = bhwWs;
  }

  bhwWs["D1"] = {
    t: "s",
    v: isBhw && facilityName ? facilityName.toUpperCase() : "VICENTE MENDIOLA CENTER FOR HEALTH",
  };
  bhwWs["D2"] = {
    t: "s",
    v: isBhw && facilityName ? `REQUEST ISSUANCE SLIP - ${facilityName.toUpperCase()}` : "REQUEST ISSUANCE SLIP",
  };
  bhwWs["D4"] = { t: "s", v: "DATE: " };
  bhwWs["E4"] = { t: "s", v: dateFormatted };
  bhwWs["D5"] = { t: "s", v: "RIS NO." };
  bhwWs["E5"] = { t: "s", v: risNo || "" };

  // Set Table Column Headers (Row 7)
  bhwWs["D7"] = { t: "s", v: "ITEM NO" };
  bhwWs["E7"] = { t: "s", v: "ITEM DESCRIPTION" };
  bhwWs["F7"] = { t: "s", v: "BRAND" };
  bhwWs["G7"] = { t: "s", v: "UNIT" };
  bhwWs["H7"] = { t: "s", v: "QTY" };
  bhwWs["I7"] = { t: "s", v: "AREA " };

  const maxBhwRows = Math.max(10, bhwItems.length);
  for (let i = 0; i < maxBhwRows; i++) {
    const rowNum = 8 + i;
    const item = bhwItems[i];

    if (item) {
      bhwWs[`D${rowNum}`] = { t: "n", v: i + 1 };
      bhwWs[`E${rowNum}`] = { t: "s", v: item.description };
      bhwWs[`F${rowNum}`] = { t: "s", v: item.brand };
      bhwWs[`G${rowNum}`] = { t: "s", v: item.unit };
      bhwWs[`H${rowNum}`] = { t: "n", v: item.quantity };
      bhwWs[`I${rowNum}`] = { t: "s", v: item.area };
    } else if (i < 10) {
      bhwWs[`D${rowNum}`] = { t: "s", v: "" };
      bhwWs[`E${rowNum}`] = { t: "s", v: "" };
      bhwWs[`F${rowNum}`] = { t: "s", v: "" };
      bhwWs[`G${rowNum}`] = { t: "s", v: "" };
      bhwWs[`H${rowNum}`] = { t: "s", v: "" };
      bhwWs[`I${rowNum}`] = { t: "s", v: "" };
    }
  }

  // Auto-fit column widths for BHW sheet
  let maxBhwDescLen = 0;
  let maxBhwBrandLen = 0;
  let maxBhwUnitLen = 0;
  let maxBhwAreaLen = 0;
  bhwItems.forEach((item) => {
    if (!item) return;
    if ((item.description || "").length > maxBhwDescLen) maxBhwDescLen = item.description.length;
    if ((item.brand || "").length > maxBhwBrandLen) maxBhwBrandLen = item.brand.length;
    if ((item.unit || "").length > maxBhwUnitLen) maxBhwUnitLen = item.unit.length;
    if ((item.area || "").length > maxBhwAreaLen) maxBhwAreaLen = item.area.length;
  });

  bhwWs["!cols"] = [
    null, null, null,
    { wch: 10 }, // D: ITEM NO
    { wch: Math.max(38, Math.min(75, maxBhwDescLen + 6)) }, // E: ITEM DESCRIPTION
    { wch: Math.max(15, Math.min(30, maxBhwBrandLen + 4)) }, // F: BRAND
    { wch: Math.max(14, Math.min(22, maxBhwUnitLen + 4)) }, // G: UNIT
    { wch: 10 }, // H: QTY
    { wch: Math.max(32, Math.min(65, maxBhwAreaLen + 6)) }, // I: AREA
  ];

  if (!isBhw && sheetScope === "walk_in") {
    wb.SheetNames = wb.SheetNames.filter((name) => name !== "BHW");
    delete wb.Sheets["BHW"];
  } else if (isBhw || sheetScope === "requests") {
    wb.SheetNames = wb.SheetNames.filter((name) => name !== "CHO");
    delete wb.Sheets["CHO"];
  }

  return wb;
}

// Monthly inventory reconciliation helpers live in ./reportInventoryMath.js and are re-exported above.

/**
 * Builds the Monthly Inventory Physical Count XLSX binary buffer directly into the client's official
 * template package (inventory-report.xlsx).
 * Guarantees 100% preservation of:
 * - Font faces (Aptos Narrow, Amasis MT Pro Light), sizes, colors, and borders
 * - Exact column widths (<cols>) and row heights
 * - Date addressing in Row 3: C3 (Title & Month), I3 (Beginning Balance), AB3 (Remaining Balance)
 * - Row 4 subheaders
 * - Dynamic rows from Row 5 onwards with PO section headers (Option 1) and medicine items
 * - Formulas for quantities, unit costs, total costs, and grand totals
 */
export function buildMonthlyInventoryBuffer({
  inventoryRows = [],
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  stockReturnsRows = [],
  year = new Date().getFullYear(),
  month = new Date().getMonth() + 1,
  facilityName = "VMCH MEDICINE SUPPLIES",
}) {
  const defaultExport = Reflect.get(XLSX, "default");
  const cfb =
    XLSX.CFB ||
    defaultExport?.CFB ||
    (typeof window !== "undefined" ? window.XLSX?.CFB || window.CFB : null);

  if (!cfb || !INVENTORY_FORM_TEMPLATE_BASE64) {
    const wb = buildMonthlyInventoryWorkbook({
      inventoryRows,
      dispensingRows,
      requestRows,
      otherProgramsRows,
      stockReturnsRows,
      year,
      month,
      facilityName,
    });
    return XLSX.write(wb, { bookType: "xlsx", type: "array" });
  }

  try {
    const zip = cfb.read(INVENTORY_FORM_TEMPLATE_BASE64, { type: "base64" });
    const s1Entry = cfb.find(zip, "sheet1.xml") || cfb.find(zip, "/xl/worksheets/sheet1.xml");

    if (!s1Entry) {
      const wb = buildMonthlyInventoryWorkbook({
        inventoryRows,
        dispensingRows,
        requestRows,
        otherProgramsRows,
        stockReturnsRows,
        year,
        month,
        facilityName,
      });
      return XLSX.write(wb, { bookType: "xlsx", type: "array" });
    }

    let xml = decodeXmlContent(s1Entry.content);

    // 1. Calculate Dates and Formatted Headers
    const now = new Date();
    const isCurrentMonth = now.getFullYear() === year && now.getMonth() + 1 === month;

    const targetDate = new Date(year, month - 1, 1);
    const monthName = new Intl.DateTimeFormat("en-US", { month: "long" })
      .format(targetDate)
      .toUpperCase();
    const monthNameTitle = new Intl.DateTimeFormat("en-US", { month: "long" })
      .format(targetDate);
    const lastDay = new Date(year, month, 0).getDate();
    // Adaptive date: If current in-progress month, stamp active date; if closed past month, stamp month-end
    const effectiveRemDay = isCurrentMonth ? now.getDate() : lastDay;

    const remainingHeader = `REMAINING BALANCE  AS OF \n${monthName} ${effectiveRemDay}, ${year}`;

    const prevDate = new Date(year, month - 1, 0);
    const prevMonthName = new Intl.DateTimeFormat("en-US", { month: "long" })
      .format(prevDate)
      .toUpperCase();
    const prevLastDay = prevDate.getDate();
    const prevYear = prevDate.getFullYear();
    const begBalanceHeader = `BEGINNING BALANCE AS OF \n${prevMonthName} ${prevLastDay}, ${prevYear}`;

    // 2. Update Row 3 Headers: C3 (Title & Month), I3 (Beginning Balance Date), AB3 (Remaining Balance Date)
    const resolvedFacility =
      !facilityName ||
      /VICENTE MENDIOLA|CITY HEALTH OFFICE|\bCHO\b|\bVMCH\b/i.test(facilityName)
        ? "VMCH MEDICINE SUPPLIES"
        : facilityName.toUpperCase().includes("MEDICINE SUPPLIES")
        ? facilityName.toUpperCase()
        : `${facilityName.toUpperCase()} MEDICINE SUPPLIES`;
    const titleHeader = `REPORT ON PHYSICAL COUNT OF INVENTORIES: ${resolvedFacility} MONTH \n${monthNameTitle}, ${year}`;

    xml = xml.replace(
      cellRegex("C3"),
      `<c r="C3" s="20" t="inlineStr"><is><t xml:space="preserve">${escapeXml(titleHeader)}</t></is></c>`
    );
    xml = xml.replace(
      cellRegex("I3"),
      `<c r="I3" s="17" t="inlineStr"><is><t xml:space="preserve">${escapeXml(begBalanceHeader)}</t></is></c>`
    );
    xml = xml.replace(
      cellRegex("AB3"),
      `<c r="AB3" s="14" t="inlineStr"><is><t xml:space="preserve">${escapeXml(remainingHeader)}</t></is></c>`
    );

    // Ensure sheet view starts cleanly at A1 so Column C (ITEM NO) is immediately visible without horizontal scrolling
    xml = xml.replace(/topLeftCell="[A-Z0-9]+"/g, 'topLeftCell="A1"');

    // 3. Reconcile and calculate data rows
    const { items, totals } = processMonthlyInventoryData({
      inventoryRows,
      dispensingRows,
      requestRows,
      otherProgramsRows,
      stockReturnsRows,
      year,
      month,
    });

    const groups = groupReportItemsByPo(items);
    const itemCount = items.length;

    // 4. Auto-adjust column widths for Column D (Item Description), Column F (Brand), and Column G (Lot No)
    // Base template widths: Col D = 41.28515625, Col F = 12.7109375, Col G = 12.7109375
    let maxDescLen = 0;
    let maxBrandLen = 0;
    let maxLotLen = 0;

    for (const group of groups) {
      if (group.headerText) {
        maxDescLen = Math.max(maxDescLen, group.headerText.length);
      }
      for (const it of group.items || []) {
        if (it.itemDescription) {
          maxDescLen = Math.max(maxDescLen, it.itemDescription.length);
        }
        if (it.brandName) {
          maxBrandLen = Math.max(maxBrandLen, it.brandName.length);
        }
        if (it.lotNo) {
          maxLotLen = Math.max(maxLotLen, String(it.lotNo).length);
        }
      }
    }

    const baseColDWidth = 41.28515625;
    const baseColFWidth = 12.7109375;
    const baseColGWidth = 12.7109375;

    // Excel font width calculation: characters + 4 padding
    const colDWidth = Math.max(baseColDWidth, maxDescLen + 4);
    const colFWidth = Math.max(baseColFWidth, maxBrandLen + 4);
    const colGWidth = Math.max(baseColGWidth, maxLotLen + 4);

    const colsXml = `<cols>` +
      `<col min="2" max="2" width="11" customWidth="1"/>` +
      `<col min="3" max="3" width="8" customWidth="1"/>` +
      `<col min="4" max="4" width="${colDWidth}" customWidth="1"/>` +
      `<col min="5" max="5" width="15.7109375" customWidth="1"/>` +
      `<col min="6" max="6" width="${colFWidth}" style="2" customWidth="1"/>` +
      `<col min="7" max="7" width="${colGWidth}" customWidth="1"/>` +
      `<col min="8" max="8" width="13" customWidth="1"/>` +          // H (EXPIRY DATE)
      `<col min="9" max="9" width="13" customWidth="1"/>` +          // I (BEG QTY)
      `<col min="10" max="10" width="13" customWidth="1"/>` +        // J (BEG UNIT COST)
      `<col min="11" max="11" width="22" customWidth="1"/>` +      // K (BEG TOTAL COST)
      `<col min="12" max="12" width="13" customWidth="1"/>` +        // L (RETURNS QTY)
      `<col min="13" max="13" width="13" customWidth="1"/>` +        // M (RETURNS UNIT COST)
      `<col min="14" max="14" width="22" customWidth="1"/>` +      // N (RETURNS TOTAL COST)
      `<col min="15" max="15" width="13" customWidth="1"/>` +        // O (SUMMATION QTY)
      `<col min="16" max="16" width="13" customWidth="1"/>` +        // P (SUMMATION UNIT COST)
      `<col min="17" max="17" width="24" customWidth="1"/>` +        // Q (SUMMATION TOTAL COST)
      `<col min="18" max="18" width="13" customWidth="1"/>` +        // R (ISSUANCES QTY)
      `<col min="19" max="19" width="13" customWidth="1"/>` +        // S (ISSUANCES UNIT COST)
      `<col min="20" max="20" width="22" customWidth="1"/>` +      // T (ISSUANCES TOTAL COST)
      `<col min="21" max="21" width="13" customWidth="1"/>` +        // U (TRANSFERRED QTY)
      `<col min="22" max="22" width="13" customWidth="1"/>` +        // V (TRANSFERRED UNIT COST)
      `<col min="23" max="23" width="22" customWidth="1"/>` +      // W (TRANSFERRED TOTAL COST)
      `<col min="24" max="24" width="24" customWidth="1"/>` +        // X (AREA / PROGRAM)
      `<col min="25" max="25" width="13" customWidth="1"/>` +        // Y (EXPIRED QTY)
      `<col min="26" max="26" width="13" customWidth="1"/>` +        // Z (EXPIRED UNIT COST)
      `<col min="27" max="27" width="22" customWidth="1"/>` +      // AA (EXPIRED TOTAL COST)
      `<col min="28" max="28" width="13" customWidth="1"/>` +        // AB (REMAINING QTY)
      `<col min="29" max="29" width="13" customWidth="1"/>` +        // AC (REMAINING UNIT COST)
      `<col min="30" max="30" width="24" customWidth="1"/>` +        // AD (REMAINING TOTAL COST)
      `</cols>`;

    xml = xml.replace(/<cols>[\s\S]*?<\/cols>/, colsXml);

    let rowsXml = "";
    let currentRow = 5;

    if (itemCount === 0) {
      // Empty template state: 1 PO header row ("PO NO." at row 5) followed by 3 empty medicine rows (rows 6, 7, 8)
      const group = groups[0];
      rowsXml += `<row r="${currentRow}" spans="3:30" ht="20.1" customHeight="1" x14ac:dyDescent="0.25">`;
      rowsXml += `<c r="C${currentRow}" s="4"/>`;
      rowsXml += `<c r="D${currentRow}" s="32" t="inlineStr"><is><t>${escapeXml(group.headerText)}</t></is></c>`;
      rowsXml += `<c r="E${currentRow}" s="4"/><c r="F${currentRow}" s="33"/><c r="G${currentRow}" s="4"/><c r="H${currentRow}" s="4"/><c r="I${currentRow}" s="4"/>`;
      rowsXml += `<c r="J${currentRow}" s="36"/><c r="K${currentRow}" s="36"/>`;
      rowsXml += `<c r="L${currentRow}" s="4"/><c r="M${currentRow}" s="36"/><c r="N${currentRow}" s="36"/>`;
      rowsXml += `<c r="O${currentRow}" s="4"/><c r="P${currentRow}" s="36"/><c r="Q${currentRow}" s="36"/>`;
      rowsXml += `<c r="R${currentRow}" s="4"/><c r="S${currentRow}" s="36"/><c r="T${currentRow}" s="36"/>`;
      rowsXml += `<c r="U${currentRow}" s="4"/><c r="V${currentRow}" s="36"/><c r="W${currentRow}" s="36"/>`;
      rowsXml += `<c r="X${currentRow}" s="33"/><c r="Y${currentRow}" s="4"/><c r="Z${currentRow}" s="36"/><c r="AA${currentRow}" s="36"/>`;
      rowsXml += `<c r="AB${currentRow}" s="4"/><c r="AC${currentRow}" s="36"/><c r="AD${currentRow}" s="36"/>`;
      rowsXml += `</row>`;
      currentRow++;

      for (let b = 0; b < 3; b++) {
        rowsXml += `<row r="${currentRow}" spans="3:30" ht="20.1" customHeight="1" x14ac:dyDescent="0.25">`;
        rowsXml += `<c r="C${currentRow}" s="4"><v>${b + 1}</v></c>`;
        rowsXml += `<c r="D${currentRow}" s="33"/><c r="E${currentRow}" s="4"/><c r="F${currentRow}" s="33"/><c r="G${currentRow}" s="4"/><c r="H${currentRow}" s="4"/><c r="I${currentRow}" s="4"/>`;
        rowsXml += `<c r="J${currentRow}" s="36"/><c r="K${currentRow}" s="36"/>`;
        rowsXml += `<c r="L${currentRow}" s="4"/><c r="M${currentRow}" s="36"/><c r="N${currentRow}" s="36"/>`;
        rowsXml += `<c r="O${currentRow}" s="4"/><c r="P${currentRow}" s="36"/><c r="Q${currentRow}" s="36"/>`;
        rowsXml += `<c r="R${currentRow}" s="4"/><c r="S${currentRow}" s="36"/><c r="T${currentRow}" s="36"/>`;
        rowsXml += `<c r="U${currentRow}" s="4"/><c r="V${currentRow}" s="36"/><c r="W${currentRow}" s="36"/>`;
        rowsXml += `<c r="X${currentRow}" s="33"/><c r="Y${currentRow}" s="4"/><c r="Z${currentRow}" s="36"/><c r="AA${currentRow}" s="36"/>`;
        rowsXml += `<c r="AB${currentRow}" s="4"/><c r="AC${currentRow}" s="36"/><c r="AD${currentRow}" s="36"/>`;
        rowsXml += `</row>`;
        currentRow++;
      }
    } else {
      for (const group of groups) {
        // 1. PO Section Header row ABOVE the medicines (D uses s="32" for bright yellow highlight matching official template)
        rowsXml += `<row r="${currentRow}" spans="3:30" ht="20.1" customHeight="1" x14ac:dyDescent="0.25">`;
        rowsXml += `<c r="C${currentRow}" s="4"/>`;
        rowsXml += `<c r="D${currentRow}" s="32" t="inlineStr"><is><t>${escapeXml(group.headerText)}</t></is></c>`;
        rowsXml += `<c r="E${currentRow}" s="4"/><c r="F${currentRow}" s="33"/><c r="G${currentRow}" s="4"/><c r="H${currentRow}" s="4"/><c r="I${currentRow}" s="4"/>`;
        rowsXml += `<c r="J${currentRow}" s="36"/><c r="K${currentRow}" s="36"/>`;
        rowsXml += `<c r="L${currentRow}" s="4"/><c r="M${currentRow}" s="36"/><c r="N${currentRow}" s="36"/>`;
        rowsXml += `<c r="O${currentRow}" s="4"/><c r="P${currentRow}" s="36"/><c r="Q${currentRow}" s="36"/>`;
        rowsXml += `<c r="R${currentRow}" s="4"/><c r="S${currentRow}" s="36"/><c r="T${currentRow}" s="36"/>`;
        rowsXml += `<c r="U${currentRow}" s="4"/><c r="V${currentRow}" s="36"/><c r="W${currentRow}" s="36"/>`;
        rowsXml += `<c r="X${currentRow}" s="33"/><c r="Y${currentRow}" s="4"/><c r="Z${currentRow}" s="36"/><c r="AA${currentRow}" s="36"/>`;
        rowsXml += `<c r="AB${currentRow}" s="4"/><c r="AC${currentRow}" s="36"/><c r="AD${currentRow}" s="36"/>`;
        rowsXml += `</row>`;
        currentRow++;

        // 2. Medicine Items under this PO: Exact 8pt Amasis MT Pro font with uniform thin borders matching official template
        for (const item of group.items) {
          rowsXml += `<row r="${currentRow}" spans="3:30" ht="20.1" customHeight="1" x14ac:dyDescent="0.25">`;
          rowsXml += `<c r="C${currentRow}" s="4"><v>${item.index}</v></c>`;
          rowsXml += `<c r="D${currentRow}" s="33" t="inlineStr"><is><t>${escapeXml(item.itemDescription)}</t></is></c>`;
          rowsXml += `<c r="E${currentRow}" s="4" t="inlineStr"><is><t>${escapeXml(item.unitOfMeasure)}</t></is></c>`;
          rowsXml += `<c r="F${currentRow}" s="33" t="inlineStr"><is><t>${escapeXml(item.brandName)}</t></is></c>`;
          rowsXml += `<c r="G${currentRow}" s="4" t="inlineStr"><is><t>${escapeXml(item.lotNo)}</t></is></c>`;
          rowsXml += `<c r="H${currentRow}" s="4" t="inlineStr"><is><t>${escapeXml(item.expiryDate)}</t></is></c>`;
          // Beg Balance (I, J, K)
          rowsXml += `<c r="I${currentRow}" s="4"><v>${item.beginningQty}</v></c>`;
          rowsXml += `<c r="J${currentRow}" s="36"><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="K${currentRow}" s="36"><f>I${currentRow}*J${currentRow}</f><v>${item.begTotal}</v></c>`;
          // Additional Deliveries/Returns (L, M, N) - Return stocks only
          rowsXml += `<c r="L${currentRow}" s="4"><v>${item.additionalQty}</v></c>`;
          rowsXml += `<c r="M${currentRow}" s="36"><f>P${currentRow}</f><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="N${currentRow}" s="36"><f>L${currentRow}*M${currentRow}</f><v>${item.addTotal}</v></c>`;
          // Summation (O, P, Q) - Beginning Balance + Additional Procurement Delivery within month
          const oFormula = item.procurementDeliveryQty > 0
            ? `<f>I${currentRow}+${item.procurementDeliveryQty}</f>`
            : `<f>I${currentRow}</f>`;
          rowsXml += `<c r="O${currentRow}" s="4">${oFormula}<v>${item.grossQty}</v></c>`;
          rowsXml += `<c r="P${currentRow}" s="36"><f>J${currentRow}</f><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="Q${currentRow}" s="36"><f>O${currentRow}*P${currentRow}</f><v>${item.grossTotal}</v></c>`;
          // Issuances (R, S, T)
          rowsXml += `<c r="R${currentRow}" s="4"><v>${item.issuedQty}</v></c>`;
          rowsXml += `<c r="S${currentRow}" s="36"><f>P${currentRow}</f><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="T${currentRow}" s="36"><f>R${currentRow}*S${currentRow}</f><v>${item.issuedTotal}</v></c>`;
          // Transferred to Other Programs (U, V, W, X)
          rowsXml += `<c r="U${currentRow}" s="4"><v>${item.programQty}</v></c>`;
          rowsXml += `<c r="V${currentRow}" s="36"><f>P${currentRow}</f><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="W${currentRow}" s="36"><f>U${currentRow}*V${currentRow}</f><v>${item.programTotal}</v></c>`;
          rowsXml += `<c r="X${currentRow}" s="33" t="inlineStr"><is><t>${escapeXml(item.programName)}</t></is></c>`;
          // Expired (Y, Z, AA)
          rowsXml += `<c r="Y${currentRow}" s="4"><v>${item.expiredQty}</v></c>`;
          rowsXml += `<c r="Z${currentRow}" s="36"><f>P${currentRow}</f><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="AA${currentRow}" s="36"><f>Y${currentRow}*Z${currentRow}</f><v>${item.expiredTotal}</v></c>`;
          // Remaining Balance (AB, AC, AD) - Summation + Returns - (Issuances + Programs + Expired)
          rowsXml += `<c r="AB${currentRow}" s="4"><f>O${currentRow}+L${currentRow}-(R${currentRow}+U${currentRow}+Y${currentRow})</f><v>${item.remainingQty}</v></c>`;
          rowsXml += `<c r="AC${currentRow}" s="36"><f>P${currentRow}</f><v>${item.unitCost}</v></c>`;
          rowsXml += `<c r="AD${currentRow}" s="36"><f>AB${currentRow}*AC${currentRow}</f><v>${item.remainingTotal}</v></c>`;
          rowsXml += `</row>`;
          currentRow++;
        }
      }
    }

    // 5. Total Row
    const lastDataRow = currentRow - 1;
    const totalRow = currentRow;

    const kTotalContent = itemCount > 0 ? `<f>SUM(K5:K${lastDataRow})</f><v>${totals.totalBegVal}</v>` : `<is><t>₱</t></is>`;
    const kTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    const nTotalContent = itemCount > 0 ? `<f>SUM(N5:N${lastDataRow})</f><v>${totals.totalAddVal}</v>` : `<is><t>₱</t></is>`;
    const nTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    const qTotalContent = itemCount > 0 ? `<f>SUM(Q5:Q${lastDataRow})</f><v>${totals.totalGrossVal}</v>` : `<is><t>₱</t></is>`;
    const qTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    const tTotalContent = itemCount > 0 ? `<f>SUM(T5:T${lastDataRow})</f><v>${totals.totalIssuedVal}</v>` : `<is><t>₱</t></is>`;
    const tTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    const wTotalContent = itemCount > 0 ? `<f>SUM(W5:W${lastDataRow})</f><v>${totals.totalProgVal}</v>` : `<is><t>₱</t></is>`;
    const wTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    const aaTotalContent = itemCount > 0 ? `<f>SUM(AA5:AA${lastDataRow})</f><v>${totals.totalExpiredVal}</v>` : `<is><t>₱</t></is>`;
    const aaTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    const adTotalContent = itemCount > 0 ? `<f>SUM(AD5:AD${lastDataRow})</f><v>${totals.totalRemVal}</v>` : `<is><t>₱</t></is>`;
    const adTotalType = itemCount > 0 ? "" : ' t="inlineStr"';

    let totalRowXml = `<row r="${totalRow}" spans="3:30" ht="20.1" customHeight="1" x14ac:dyDescent="0.25">`;
    totalRowXml += `<c r="C${totalRow}" s="4"/>`;
    totalRowXml += `<c r="D${totalRow}" s="3" t="inlineStr"><is><t>TOTAL</t></is></c>`;
    totalRowXml += `<c r="E${totalRow}" s="3"/><c r="F${totalRow}" s="3"/><c r="G${totalRow}" s="3"/><c r="H${totalRow}" s="3"/><c r="I${totalRow}" s="37"/>`;
    totalRowXml += `<c r="J${totalRow}" s="37"/>`;
    totalRowXml += `<c r="K${totalRow}" s="37"${kTotalType}>${kTotalContent}</c>`;
    totalRowXml += `<c r="L${totalRow}" s="3"/><c r="M${totalRow}" s="37"/>`;
    totalRowXml += `<c r="N${totalRow}" s="37"${nTotalType}>${nTotalContent}</c>`;
    totalRowXml += `<c r="O${totalRow}" s="3"/><c r="P${totalRow}" s="37"/>`;
    totalRowXml += `<c r="Q${totalRow}" s="37"${qTotalType}>${qTotalContent}</c>`;
    totalRowXml += `<c r="R${totalRow}" s="3"/><c r="S${totalRow}" s="37"/>`;
    totalRowXml += `<c r="T${totalRow}" s="37"${tTotalType}>${tTotalContent}</c>`;
    totalRowXml += `<c r="U${totalRow}" s="3"/><c r="V${totalRow}" s="37"/>`;
    totalRowXml += `<c r="W${totalRow}" s="37"${wTotalType}>${wTotalContent}</c>`;
    totalRowXml += `<c r="X${totalRow}" s="3"/><c r="Y${totalRow}" s="3"/><c r="Z${totalRow}" s="37"/>`;
    totalRowXml += `<c r="AA${totalRow}" s="37"${aaTotalType}>${aaTotalContent}</c>`;
    totalRowXml += `<c r="AB${totalRow}" s="3"/><c r="AC${totalRow}" s="37"/>`;
    totalRowXml += `<c r="AD${totalRow}" s="37"${adTotalType}>${adTotalContent}</c>`;
    totalRowXml += `</row>`;

    // 6. Replace sheetData from row 5 onwards
    const sheetDataTailRegex = /<row r="5"[\s\S]*?<\/sheetData>/;
    xml = xml.replace(sheetDataTailRegex, `${rowsXml}${totalRowXml}</sheetData>`);

    // 7. Update dimensions
    xml = xml.replace(/<dimension ref="C3:AD\d+"/, `<dimension ref="C3:AD${totalRow}"`);

    // 8. Suppress all Excel background warnings (numbers stored as text, formula range, empty cells, etc.)
    const ignoredErrorsXml = `<ignoredErrors>` +
      `<ignoredError sqref="C3:AD${totalRow + 100}" numberStoredAsText="1" evalError="1" twoDigitTextYear="1" formula="1" formulaRange="1" unlockedFormula="1" emptyCellReference="1"/>` +
      `</ignoredErrors>`;
    if (xml.includes("</ignoredErrors>")) {
      xml = xml.replace(/<ignoredErrors>[\s\S]*?<\/ignoredErrors>/, ignoredErrorsXml);
    } else {
      xml = xml.replace("</worksheet>", `${ignoredErrorsXml}</worksheet>`);
    }

    s1Entry.content = new TextEncoder().encode(xml);
    s1Entry.size = s1Entry.content.length;

    return cfb.write(zip, { fileType: "zip", type: "array" });
  } catch (err) {
    console.warn("Failed to inject into Inventory Form template CFB, falling back to XLSX.write:", err);
    const wb = buildMonthlyInventoryWorkbook({
      inventoryRows,
      dispensingRows,
      requestRows,
      otherProgramsRows,
      year,
      month,
      facilityName,
    });
    return XLSX.write(wb, { bookType: "xlsx", type: "array" });
  }
}

/**
 * Builds the Monthly Inventory Physical Count Workbook using InventoryForm.xlsx template
 * (Fallback object builder for SheetJS runtime compatibility)
 */
export function buildMonthlyInventoryWorkbook({
  inventoryRows = [],
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  stockReturnsRows = [],
  year = new Date().getFullYear(),
  month = new Date().getMonth() + 1,
  facilityName = "VMCH MEDICINE SUPPLIES",
}) {
  let wb;

  try {
    if (INVENTORY_FORM_TEMPLATE_BASE64) {
      wb = XLSX.read(INVENTORY_FORM_TEMPLATE_BASE64, {
        type: "base64",
        cellStyles: true,
      });
    }
  } catch (err) {
    console.warn("Could not load Inventory Form base64 template, creating from scratch:", err);
  }

  if (!wb || !wb.SheetNames || wb.SheetNames.length === 0) {
    wb = XLSX.utils.book_new();
  }

  const sheetName = wb.SheetNames[0] || "Inventory";
  let ws = wb.Sheets[sheetName];
  if (!ws) {
    ws = {};
    wb.SheetNames.push(sheetName);
    wb.Sheets[sheetName] = ws;
  }

  // Calculate Dates and Formatted Headers
  const now = new Date();
  const isCurrentMonth = now.getFullYear() === year && now.getMonth() + 1 === month;

  const targetDate = new Date(year, month - 1, 1);
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long" })
    .format(targetDate)
    .toUpperCase();
  const monthNameTitle = new Intl.DateTimeFormat("en-US", { month: "long" })
    .format(targetDate);
  const lastDay = new Date(year, month, 0).getDate();
  // Adaptive date: If current in-progress month, stamp active date; if closed past month, stamp month-end
  const effectiveRemDay = isCurrentMonth ? now.getDate() : lastDay;

  const remainingHeader = `REMAINING BALANCE  AS OF \n${monthName} ${effectiveRemDay}, ${year}`;

  const prevDate = new Date(year, month - 1, 0);
  const prevMonthName = new Intl.DateTimeFormat("en-US", { month: "long" })
    .format(prevDate)
    .toUpperCase();
  const prevLastDay = prevDate.getDate();
  const prevYear = prevDate.getFullYear();
  const begBalanceHeader = `BEGINNING BALANCE AS OF \n${prevMonthName} ${prevLastDay}, ${prevYear}`;

  const resolvedFacilityName =
    !facilityName ||
    /VICENTE MENDIOLA|CITY HEALTH OFFICE|\bCHO\b|\bVMCH\b/i.test(facilityName)
      ? "VMCH MEDICINE SUPPLIES"
      : facilityName.toUpperCase().includes("MEDICINE SUPPLIES")
      ? facilityName.toUpperCase()
      : `${facilityName.toUpperCase()} MEDICINE SUPPLIES`;

  // Section Headers & Titles (Row 3)
  const titleText = `REPORT ON PHYSICAL COUNT OF INVENTORIES: ${resolvedFacilityName} MONTH \n${monthNameTitle}, ${year}`;
  ws["C3"] = { t: "s", v: titleText };
  ws["I3"] = { t: "s", v: begBalanceHeader };
  ws["L3"] = { t: "s", v: "ADDITIONAL DELIVERIES/RETURNS" };
  ws["O3"] = { t: "s", v: "SUMMATION ( BEGINNING BALANCE + \nADDITIONAL DELIVERY)" };
  ws["R3"] = { t: "s", v: " ISSUANCES" };
  ws["U3"] = { t: "s", v: "TRANSFERRED TO OTHER \nPROGRAM" };
  ws["X3"] = { t: "s", v: "AREA/\nPROGRAM" };
  ws["Y3"] = { t: "s", v: "EXPIRED ITEMS" };
  ws["AB3"] = { t: "s", v: remainingHeader };

  // Sub-headers in Row 4
  ws["C4"] = { t: "s", v: "ITEM NO" };
  ws["D4"] = { t: "s", v: "ITEM DESCRIPTION" };
  ws["E4"] = { t: "s", v: "UNIT " };
  ws["F4"] = { t: "s", v: "BRAND" };
  ws["G4"] = { t: "s", v: "LOT NO" };
  ws["H4"] = { t: "s", v: "EXPIRY DATE" };
  ws["I4"] = { t: "s", v: "QUANTITY" };
  ws["J4"] = { t: "s", v: "UNIT COST" };
  ws["K4"] = { t: "s", v: "TOTAL COST" };
  ws["L4"] = { t: "s", v: "QUANTITY" };
  ws["M4"] = { t: "s", v: "UNIT COST" };
  ws["N4"] = { t: "s", v: "TOTAL COST" };
  ws["O4"] = { t: "s", v: "QUANTITY" };
  ws["P4"] = { t: "s", v: "UNIT COST" };
  ws["Q4"] = { t: "s", v: "TOTAL COST" };
  ws["R4"] = { t: "s", v: "QUANTITY" };
  ws["S4"] = { t: "s", v: "UNIT COST" };
  ws["T4"] = { t: "s", v: "TOTAL COST" };
  ws["U4"] = { t: "s", v: "QUANTITY" };
  ws["V4"] = { t: "s", v: "UNIT COST" };
  ws["W4"] = { t: "s", v: "TOTAL COST" };
  ws["X4"] = { t: "s", v: "AREA/\nPROGRAM" };
  ws["Y4"] = { t: "s", v: "QUANTITY" };
  ws["Z4"] = { t: "s", v: "UNIT COST" };
  ws["AA4"] = { t: "s", v: "TOTAL COST" };
  ws["AB4"] = { t: "s", v: "QUANTITY" };
  ws["AC4"] = { t: "s", v: "UNIT COST" };
  ws["AD4"] = { t: "s", v: "TOTAL COST" };

  // Clear existing template data cells (rows >= 5)
  for (const k of Object.keys(ws)) {
    if (k.startsWith("!")) continue;
    const match = k.match(/^[A-Z]+(\d+)$/);
    if (match && parseInt(match[1], 10) >= 5) {
      delete ws[k];
    }
  }

  // Reconcile and calculate
  const { items, totals } = processMonthlyInventoryData({
    inventoryRows,
    dispensingRows,
    requestRows,
    otherProgramsRows,
    stockReturnsRows,
    year,
    month,
  });

  const groups = groupReportItemsByPo(items);
  const itemCount = items.length;

  let currentRow = 5;

  if (itemCount === 0) {
    const group = groups[0];
    ws[`D${currentRow}`] = { t: "s", v: group.headerText };
    ws[`J${currentRow}`] = { t: "s", v: "₱" };
    ws[`K${currentRow}`] = { t: "s", v: "₱" };
    ws[`M${currentRow}`] = { t: "s", v: "₱" };
    ws[`N${currentRow}`] = { t: "s", v: "₱" };
    ws[`P${currentRow}`] = { t: "s", v: "₱" };
    ws[`Q${currentRow}`] = { t: "s", v: "₱" };
    ws[`S${currentRow}`] = { t: "s", v: "₱" };
    ws[`T${currentRow}`] = { t: "s", v: "₱" };
    ws[`V${currentRow}`] = { t: "s", v: "₱" };
    ws[`W${currentRow}`] = { t: "s", v: "₱" };
    ws[`Z${currentRow}`] = { t: "s", v: "₱" };
    ws[`AA${currentRow}`] = { t: "s", v: "₱" };
    ws[`AC${currentRow}`] = { t: "s", v: "₱" };
    ws[`AD${currentRow}`] = { t: "s", v: "₱" };
    currentRow++;

    for (let b = 0; b < 3; b++) {
      ws[`C${currentRow}`] = { t: "n", v: b + 1 };
      ws[`D${currentRow}`] = { t: "s", v: "" };
      ws[`J${currentRow}`] = { t: "s", v: "₱" };
      ws[`K${currentRow}`] = { t: "s", v: "₱" };
      ws[`M${currentRow}`] = { t: "s", v: "₱" };
      ws[`N${currentRow}`] = { t: "s", v: "₱" };
      ws[`P${currentRow}`] = { t: "s", v: "₱" };
      ws[`Q${currentRow}`] = { t: "s", v: "₱" };
      ws[`S${currentRow}`] = { t: "s", v: "₱" };
      ws[`T${currentRow}`] = { t: "s", v: "₱" };
      ws[`V${currentRow}`] = { t: "s", v: "₱" };
      ws[`W${currentRow}`] = { t: "s", v: "₱" };
      ws[`Z${currentRow}`] = { t: "s", v: "₱" };
      ws[`AA${currentRow}`] = { t: "s", v: "₱" };
      ws[`AC${currentRow}`] = { t: "s", v: "₱" };
      ws[`AD${currentRow}`] = { t: "s", v: "₱" };
      currentRow++;
    }
  } else {
    for (const group of groups) {
      // 1. PO Header Row above the medicines (Option 1)
      ws[`D${currentRow}`] = { t: "s", v: group.headerText };
      currentRow++;

      // 2. Medicine Items under this PO
      for (const item of group.items) {
        ws[`C${currentRow}`] = { t: "n", v: item.index };
        ws[`D${currentRow}`] = { t: "s", v: item.itemDescription };
        ws[`E${currentRow}`] = { t: "s", v: item.unitOfMeasure };
        ws[`F${currentRow}`] = { t: "s", v: item.brandName };
        ws[`G${currentRow}`] = { t: "s", v: item.lotNo };
        ws[`H${currentRow}`] = { t: "s", v: item.expiryDate };
        ws[`I${currentRow}`] = { t: "n", v: item.beginningQty };
        ws[`J${currentRow}`] = { t: "n", v: item.unitCost, z: "₱#,##0.00" };
        ws[`K${currentRow}`] = { t: "n", f: `I${currentRow}*J${currentRow}`, v: item.begTotal, z: "₱#,##0.00" };
        ws[`L${currentRow}`] = { t: "n", v: item.additionalQty };
        ws[`M${currentRow}`] = { t: "n", f: `P${currentRow}`, v: item.unitCost, z: "₱#,##0.00" };
        ws[`N${currentRow}`] = { t: "n", f: `L${currentRow}*M${currentRow}`, v: item.addTotal, z: "₱#,##0.00" };
        const oFormula = item.procurementDeliveryQty > 0 ? `I${currentRow}+${item.procurementDeliveryQty}` : `I${currentRow}`;
        ws[`O${currentRow}`] = { t: "n", f: oFormula, v: item.grossQty };
        ws[`P${currentRow}`] = { t: "n", f: `J${currentRow}`, v: item.unitCost, z: "₱#,##0.00" };
        ws[`Q${currentRow}`] = { t: "n", f: `O${currentRow}*P${currentRow}`, v: item.grossTotal, z: "₱#,##0.00" };
        ws[`R${currentRow}`] = { t: "n", v: item.issuedQty };
        ws[`S${currentRow}`] = { t: "n", f: `P${currentRow}`, v: item.unitCost, z: "₱#,##0.00" };
        ws[`T${currentRow}`] = { t: "n", f: `R${currentRow}*S${currentRow}`, v: item.issuedTotal, z: "₱#,##0.00" };
        ws[`U${currentRow}`] = { t: "n", v: item.programQty };
        ws[`V${currentRow}`] = { t: "n", f: `P${currentRow}`, v: item.unitCost, z: "₱#,##0.00" };
        ws[`W${currentRow}`] = { t: "n", f: `U${currentRow}*V${currentRow}`, v: item.programTotal, z: "₱#,##0.00" };
        ws[`X${currentRow}`] = { t: "s", v: item.programName };
        ws[`Y${currentRow}`] = { t: "n", v: item.expiredQty };
        ws[`Z${currentRow}`] = { t: "n", f: `P${currentRow}`, v: item.unitCost, z: "₱#,##0.00" };
        ws[`AA${currentRow}`] = { t: "n", f: `Y${currentRow}*Z${currentRow}`, v: item.expiredTotal, z: "₱#,##0.00" };
        ws[`AB${currentRow}`] = { t: "n", f: `O${currentRow}+L${currentRow}-(R${currentRow}+U${currentRow}+Y${currentRow})`, v: item.remainingQty };
        ws[`AC${currentRow}`] = { t: "n", f: `P${currentRow}`, v: item.unitCost, z: "₱#,##0.00" };
        ws[`AD${currentRow}`] = { t: "n", f: `AB${currentRow}*AC${currentRow}`, v: item.remainingTotal, z: "₱#,##0.00" };
        currentRow++;
      }
    }
  }

  // TOTAL Row
  const lastDataRow = currentRow - 1;
  const totalRow = currentRow;

  ws[`D${totalRow}`] = { t: "s", v: "TOTAL" };
  ws[`K${totalRow}`] = { t: "n", f: `SUM(K5:K${lastDataRow})`, v: totals.totalBegVal, z: "₱#,##0.00" };
  ws[`N${totalRow}`] = { t: "n", f: `SUM(N5:N${lastDataRow})`, v: totals.totalAddVal, z: "₱#,##0.00" };
  ws[`Q${totalRow}`] = { t: "n", f: `SUM(Q5:Q${lastDataRow})`, v: totals.totalGrossVal, z: "₱#,##0.00" };
  ws[`T${totalRow}`] = { t: "n", f: `SUM(T5:T${lastDataRow})`, v: totals.totalIssuedVal, z: "₱#,##0.00" };
  ws[`W${totalRow}`] = { t: "n", f: `SUM(W5:W${lastDataRow})`, v: totals.totalProgVal, z: "₱#,##0.00" };
  ws[`AA${totalRow}`] = { t: "n", f: `SUM(AA5:AA${lastDataRow})`, v: totals.totalExpiredVal, z: "₱#,##0.00" };
  ws[`AD${totalRow}`] = { t: "n", f: `SUM(AD5:AD${lastDataRow})`, v: totals.totalRemVal, z: "₱#,##0.00" };



  ws["!ref"] = `C3:AD${totalRow}`;
  ws["!merges"] = [
    { s: { r: 2, c: 24 }, e: { r: 2, c: 26 } }, // Y3:AA3
    { s: { r: 2, c: 27 }, e: { r: 2, c: 29 } }, // AB3:AD3
    { s: { r: 2, c: 8 },  e: { r: 2, c: 10 } }, // I3:K3
    { s: { r: 2, c: 2 },  e: { r: 2, c: 7 } },  // C3:H3
    { s: { r: 2, c: 11 }, e: { r: 2, c: 13 } }, // L3:N3
    { s: { r: 2, c: 14 }, e: { r: 2, c: 16 } }, // O3:Q3
    { s: { r: 2, c: 17 }, e: { r: 2, c: 19 } }, // R3:T3
    { s: { r: 2, c: 20 }, e: { r: 2, c: 22 } }, // U3:W3
  ];

  let maxDescLen = 0;
  let maxBrandLen = 0;
  let maxLotLen = 0;

  for (const group of groups) {
    if (group.headerText) {
      maxDescLen = Math.max(maxDescLen, group.headerText.length);
    }
    for (const it of group.items || []) {
      if (it.itemDescription) {
        maxDescLen = Math.max(maxDescLen, it.itemDescription.length);
      }
      if (it.brandName) {
        maxBrandLen = Math.max(maxBrandLen, it.brandName.length);
      }
      if (it.lotNo) {
        maxLotLen = Math.max(maxLotLen, String(it.lotNo).length);
      }
    }
  }

  const colDWch = Math.max(42, Math.min(85, maxDescLen + 4));
  const colFWch = Math.max(13, Math.min(45, maxBrandLen + 4));
  const colGWch = Math.max(13, Math.min(30, maxLotLen + 4));

  ws["!cols"] = [
    { wch: 4 },  // A
    { wch: 11 }, // B
    { wch: 8 },  // C (ITEM NO)
    { wch: colDWch }, // D (ITEM DESCRIPTION)
    { wch: 16 }, // E (UNIT)
    { wch: colFWch }, // F (BRAND)
    { wch: colGWch }, // G (LOT NO)
    { wch: 13 }, // H (EXPIRY DATE)
    { wch: 13 }, // I (QUANTITY)
    { wch: 13 }, // J (UNIT COST)
    { wch: 22 }, // K (TOTAL COST)
    { wch: 13 }, // L (QUANTITY)
    { wch: 13 }, // M (UNIT COST)
    { wch: 22 }, // N (TOTAL COST)
    { wch: 13 }, // O (QUANTITY)
    { wch: 13 }, // P (UNIT COST)
    { wch: 24 }, // Q (TOTAL COST)
    { wch: 13 }, // R (QUANTITY)
    { wch: 13 }, // S (UNIT COST)
    { wch: 22 }, // T (TOTAL COST)
    { wch: 13 }, // U (QUANTITY)
    { wch: 13 }, // V (UNIT COST)
    { wch: 22 }, // W (TOTAL COST)
    { wch: 24 }, // X (AREA/PROGRAM)
    { wch: 13 }, // Y (QUANTITY)
    { wch: 13 }, // Z (UNIT COST)
    { wch: 22 }, // AA (TOTAL COST)
    { wch: 13 }, // AB (QUANTITY)
    { wch: 13 }, // AC (UNIT COST)
    { wch: 24 }, // AD (TOTAL COST)
  ];

  return wb;
}

/**
 * Triggers export download for Daily RIS (2 Sheets or scoped to walk_in / requests)
 */
export async function exportDailyRisExcel({
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  selectedDate = new Date(),
  risNo = "",
  facilityName = "",
  facilityId = null,
  sheetScope = "all",
  requestId = null,
  isBhw = false,
}) {
  const buffer = buildDailyRisBuffer({
    dispensingRows,
    requestRows,
    otherProgramsRows,
    selectedDate,
    risNo,
    facilityName,
    facilityId,
    sheetScope,
    requestId,
    isBhw,
  });
  const dateKey = toDateKey(selectedDate);
  let filename = `Request_Issuance_Slip_${dateKey}.xlsx`;
  if (sheetScope === "walk_in") {
    filename = `CHO_WalkIn_Dispensing_Slip_${dateKey}.xlsx`;
  } else if (sheetScope === "requests") {
    const cleanRis = risNo ? String(risNo).replace(/[^a-zA-Z0-9_-]/g, "") : "";
    filename = cleanRis
      ? `Barangay_Issuance_Slip_${cleanRis}_${dateKey}.xlsx`
      : `Barangay_Issuance_Slip_RIS_${dateKey}.xlsx`;
  }

  return downloadExportFile({
    filename,
    buffer,
    format: "xlsx",
  });
}

/**
 * Triggers dedicated export for CHO Walk-in Dispensing Slip (Sheet 1 only)
 */
export async function exportWalkInDispensingSlipExcel({
  dispensingRows = [],
  selectedDate = new Date(),
  risNo = "",
  facilityName = "",
  facilityId = null,
}) {
  return exportDailyRisExcel({
    dispensingRows,
    requestRows: [],
    selectedDate,
    risNo,
    facilityName,
    facilityId,
    sheetScope: "walk_in",
  });
}

/**
 * Triggers dedicated export for Barangay Requisition Issuance Slip (Sheet 2 only)
 */
export async function exportBarangayIssuanceSlipExcel({
  requestRows = [],
  selectedDate = new Date(),
  risNo = "",
  requestId = null,
}) {
  return exportDailyRisExcel({
    dispensingRows: [],
    requestRows,
    selectedDate,
    risNo,
    sheetScope: "requests",
    requestId,
  });
}

/**
 * Triggers export download for Monthly Inventory Form
 */
export async function exportMonthlyInventoryExcel({
  inventoryRows = [],
  dispensingRows = [],
  requestRows = [],
  otherProgramsRows = [],
  stockReturnsRows = [],
  year = new Date().getFullYear(),
  month = new Date().getMonth() + 1,
  facilityName = "VMCH MEDICINE SUPPLIES",
}) {
  const buffer = buildMonthlyInventoryBuffer({
    inventoryRows,
    dispensingRows,
    requestRows,
    otherProgramsRows,
    stockReturnsRows,
    year,
    month,
    facilityName,
  });
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const filename = `Inventory_Form_${monthKey}.xlsx`;

  return downloadExportFile({
    filename,
    buffer,
    format: "xlsx",
  });
}

