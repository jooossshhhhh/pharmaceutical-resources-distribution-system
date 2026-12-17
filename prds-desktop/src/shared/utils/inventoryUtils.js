export const emptyInventoryForm = {
  facility_id: "",
  medicine_id: "",
  brand_name: "",
  supplier_name: "",
  supplier_address: "",
  supplier_contact: "",
  quantity: "",
  threshold: "",
  batch_number: "",
  date_received: "",
  expiration_date: "",
  po_number: "",
  unit_cost: "",
  intake_type: "PO", // "PO" | "RETURN"
  return_reason: "",
  status: "ACTIVE",
};

export const createEmptyPoItem = (
  id = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  initialValues = {}
) => ({
  id,
  medicine_id: "",
  brand_name: "",
  batch_number: "",
  quantity: "",
  unit_cost: "",
  threshold: "100",
  is_threshold_custom: false,
  expiration_date: "",
  ...initialValues,
});

export const RETURN_REASON_OPTIONS = [
  { value: "EXCESS", label: "Excess / Overstocked" },
  { value: "NEAR_EXPIRY", label: "Near-Expiry Consolidation" },
  { value: "PROGRAM_ENDED", label: "Program Terminated / Surrendered" },
  { value: "REALLOCATION", label: "Facility Re-allocation" },
  { value: "OTHER", label: "Other / Routine Return" },
];

export const DISPOSAL_METHODS = [
  { value: "HAZARDOUS_INCINERATION", label: "Medical Waste Neutralization / Incineration" },
  { value: "LGU_CONDEMNATION", label: "LGU City Health Condemnation Protocol" },
  { value: "DOH_RETURN", label: "Returned to DOH Regional Center for Destruction" },
  { value: "CRUSHING_BURIAL", label: "Chemical Denaturing & Controlled Disposal" },
];

export const emptyPoReceiptForm = {
  facility_id: "",
  po_number: "",
  supplier_name: "",
  supplier_address: "",
  supplier_contact: "",
  intake_type: "PO",
  return_reason: "",
  date_received: new Date().toISOString().slice(0, 10),
  items: [createEmptyPoItem("item-1")],
};

export const emptyReturnReceiptForm = {
  facility_id: "",
  po_number: "",
  intake_type: "RETURN",
  return_reason: "EXCESS",
  date_received: new Date().toISOString().slice(0, 10),
  items: [createEmptyPoItem("item-1")],
};

export const normalizePoNumber = (value) =>
  Array.from(String(value || ""))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Formats/normalizes any Return ID into the compact standard format: RET-XXXXXXXX
 * Converts old long format (e.g. RET-HCINAYAGAN-20261029-HGKO) into clean short format (RET-HGKO1029).
 */
export const formatReturnId = (rawId = "") => {
  if (!rawId) return "";
  const str = String(rawId).trim();

  // If already standard RET- + 8 alphanumeric chars, return as is (uppercase)
  if (/^RET-[A-Z0-9]{8}$/i.test(str)) {
    return str.toUpperCase();
  }

  // If it's the old long format: RET-[FACILITY]-[YYYYMMDD]-[SUFFIX]
  // e.g. RET-HCINAYAGAN-20261029-HGKO -> RET-HGKO1029
  const oldLongMatch = str.match(/^RET-[A-Z0-9]+-(\d{4})(\d{2})(\d{2})-([A-Z0-9]+)$/i);
  if (oldLongMatch) {
    const [, _year, month, day, suffix] = oldLongMatch;
    return `RET-${suffix.toUpperCase()}${month}${day}`;
  }

  // If it's an old compound format with 3 or more segments (e.g. RET-xxx-yyy-zzz)
  const segments = str.split("-");
  if (segments.length >= 3 && segments[0].toUpperCase() === "RET") {
    const lastSeg = segments[segments.length - 1].toUpperCase();
    const midSeg = segments[segments.length - 2].toUpperCase();
    const candidate = `${lastSeg}${midSeg}`.replace(/[^A-Z0-9]/g, "");
    return `RET-${candidate.slice(0, 8).padEnd(8, "0")}`;
  }

  // If it starts with RET- and has more than 12 chars
  if (str.toUpperCase().startsWith("RET-") && str.length > 12) {
    const rest = str.slice(4).replace(/[^A-Z0-9]/g, "").toUpperCase();
    return `RET-${rest.slice(-8).padEnd(8, "0")}`;
  }

  return str;
};

export const calculatePoTotals = (items = []) => {
  return items.reduce(
    (acc, item) => {
      const qty = Number(item.quantity) || 0;
      const cost = Number(item.unit_cost) || 0;
      acc.totalQuantity += qty;
      acc.totalAmount += qty * cost;
      if (item.medicine_id && qty > 0) {
        acc.validItemCount += 1;
      }
      return acc;
    },
    { totalQuantity: 0, totalAmount: 0, validItemCount: 0 }
  );
};

export const isStrictlyFutureDate = (dateString, referenceDate = new Date()) => {
  if (!dateString) return false;
  const targetStr = String(dateString).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetStr)) {
    return false;
  }

  const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  if (Number.isNaN(ref.getTime())) return false;

  const year = ref.getFullYear();
  const month = String(ref.getMonth() + 1).padStart(2, "0");
  const day = String(ref.getDate()).padStart(2, "0");
  const refStr = `${year}-${month}-${day}`;

  return targetStr > refStr;
};

export const getTomorrowDateString = (referenceDate = new Date()) => {
  const ref = referenceDate instanceof Date ? new Date(referenceDate.getTime()) : new Date(referenceDate);
  ref.setDate(ref.getDate() + 1);
  const year = ref.getFullYear();
  const month = String(ref.getMonth() + 1).padStart(2, "0");
  const day = String(ref.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const parseIntegerInputString = (rawValue) => {
  if (rawValue === null || rawValue === undefined) return "";
  const digits = String(rawValue).replace(/[^\d]/g, "");
  if (!digits) return "";
  // Strip redundant leading zeros unless the value is literally "0"
  return digits.replace(/^0+(?=\d)/, "");
};

export const formatIntegerInputWithCommas = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const normalized = parseIntegerInputString(value);
  if (!normalized) return "";
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};

export const parseDecimalInputString = (rawValue, maxDecimals = 4) => {
  if (rawValue === null || rawValue === undefined) return "";
  const cleaned = String(rawValue).replace(/,/g, "").replace(/[^\d.]/g, "");
  if (!cleaned) return "";

  const dotIndex = cleaned.indexOf(".");
  if (dotIndex === -1) {
    return cleaned;
  }

  const intPart = cleaned.slice(0, dotIndex);
  const decPart = cleaned
    .slice(dotIndex + 1)
    .replace(/\./g, "")
    .slice(0, maxDecimals);
  return `${intPart}.${decPart}`;
};

export const formatDecimalInputWithCommas = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const normalized = parseDecimalInputString(value);
  if (!normalized) return "";

  const dotIndex = normalized.indexOf(".");
  const rawInt = dotIndex === -1 ? normalized : normalized.slice(0, dotIndex);
  const formattedInt = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (dotIndex === -1) {
    return formattedInt;
  }

  return `${formattedInt}.${normalized.slice(dotIndex + 1)}`;
};

export const getExistingRecordsByPoNumber = (
  poNumber,
  existingInventory = [],
  excludeId = null,
  facilityId = null
) => {
  const normalized = normalizePoNumber(poNumber).toUpperCase();
  if (!normalized || !Array.isArray(existingInventory)) return [];

  return existingInventory
    .filter((item) => {
      if (excludeId && String(item?.id) === String(excludeId)) {
        return false;
      }
      if (facilityId && item?.facility_id && String(item.facility_id) !== String(facilityId)) {
        return false;
      }
      const itemPo = normalizePoNumber(item?.po_number).toUpperCase();
      return itemPo === normalized;
    })
    .sort((a, b) => {
      const dateA = String(a?.date_received || "");
      const dateB = String(b?.date_received || "");
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      return String(a?.batch_number || "").localeCompare(String(b?.batch_number || ""));
    });
};

export const isPoNumberUsed = (poNumber, existingInventory = [], excludeId = null, facilityId = null) =>
  getExistingRecordsByPoNumber(poNumber, existingInventory, excludeId, facilityId).length > 0;

export const getExistingRecordsByLotNumber = (
  lotNumber,
  existingInventory = [],
  excludeId = null,
  facilityId = null
) => {
  const normalizedKey = getLotComparisonKey(lotNumber);
  if (!normalizedKey || !Array.isArray(existingInventory)) return [];

  return existingInventory
    .filter((item) => {
      if (excludeId && String(item?.id) === String(excludeId)) {
        return false;
      }
      if (facilityId && item?.facility_id && String(item.facility_id) !== String(facilityId)) {
        return false;
      }
      const itemLotKey = getLotComparisonKey(item?.batch_number);
      return itemLotKey === normalizedKey;
    })
    .sort((a, b) => {
      const dateA = String(a?.date_received || "");
      const dateB = String(b?.date_received || "");
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      return String(a?.po_number || "").localeCompare(String(b?.po_number || ""));
    });
};

export const isLotNumberUsed = (lotNumber, existingInventory = [], excludeId = null, facilityId = null) =>
  getExistingRecordsByLotNumber(lotNumber, existingInventory, excludeId, facilityId).length > 0;

export const isLotNumberUsedInPo = (
  lotNumber,
  poNumber,
  existingInventory = [],
  excludeId = null,
  facilityId = null
) => {
  const normalizedPo = normalizePoNumber(poNumber).toUpperCase();
  const matches = getExistingRecordsByLotNumber(lotNumber, existingInventory, excludeId, facilityId);
  return matches.some(
    (item) => normalizePoNumber(item?.po_number).toUpperCase() === normalizedPo
  );
};

export const findDuplicateLotsInBatch = (items = []) => {
  const seen = new Map();
  const duplicateIndices = new Set();

  items.forEach((item, index) => {
    const lotKey = getLotComparisonKey(item?.batch_number);
    if (lotKey) {
      if (seen.has(lotKey)) {
        duplicateIndices.add(index);
        duplicateIndices.add(seen.get(lotKey));
      } else {
        seen.set(lotKey, index);
      }
    }
  });

  return duplicateIndices;
};

export const pageSize = 10;

export const normalizeLotNumber = (value) =>
  Array.from(String(value || ""))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();

export const getLotComparisonKey = (value) => normalizeLotNumber(value).toLowerCase();

export const inventoryImportTemplate = [
  "medicine,lot_number,supplier,quantity,threshold,date_received,expiration_date",
  "Amoxicillin,1023124,MediSource,500,100,2026-01-05,2026-12-31",
  "Paracetamol,1023125,MediSource,300,50,2026-01-05,2027-01-15",
].join("\n");

const parseCsvLine = (line) => {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  result.push(current);
  return result;
};

export const parseInventoryCsv = (text) => {
  const rows = [];
  const errors = [];
  const lines = String(text || "").split(/\r?\n/);

  if (lines.length === 0 || !lines[0].trim()) {
    return { rows: [], errors: [{ row: 1, message: "The file is empty." }] };
  }

  const header = parseCsvLine(lines[0]).map((cell) =>
    cell.toLowerCase().trim().replace(/\s+/g, "_")
  );

  lines.slice(1).forEach((line, index) => {
    if (!line.trim()) {
      return;
    }

    const cells = parseCsvLine(line);
    const record = { rowNumber: index + 2 };

    header.forEach((key, cellIndex) => {
      record[key] = (cells[cellIndex] || "").trim();
    });

    rows.push(record);
  });

  return { rows, errors };
};

export const buildInventoryImportPayloads = (
  rows,
  { medicines, suppliers = [], facilityId }
) => {
  if (!facilityId) {
    return { payloads: [], errors: [{ row: 0, message: "No facility selected for import." }] };
  }

  const medicineByName = new Map(
    medicines.map((medicine) => [medicine.generic_name.toLowerCase(), medicine])
  );
  const supplierByName = new Map(
    (suppliers || []).map((supplier) => [supplier.supplier_name.toLowerCase(), supplier])
  );

  const payloads = [];
  const errors = [];

  rows.forEach((row) => {
    const line = row.rowNumber;
    const fail = (message) => errors.push({ row: line, message });

    const medicine = medicineByName.get((row.medicine || "").toLowerCase());
    if (!medicine) {
      fail(`Unknown medicine: "${row.medicine}".`);
      return;
    }

    const supplier = supplierByName.get((row.supplier || "").toLowerCase());

    const lotNumber = normalizeLotNumber(row.lot_number || row.batch);
    if (!lotNumber) {
      fail("Lot Number must contain letters and numbers only.");
      return;
    }

    const quantity = Number(row.quantity);
    if (row.quantity === "" || !Number.isFinite(quantity) || quantity < 0) {
      fail(`Quantity must be zero or higher (got "${row.quantity}").`);
      return;
    }

    const threshold = row.threshold === "" ? 0 : Number(row.threshold);
    if (!Number.isFinite(threshold) || threshold < 0) {
      fail(`Threshold must be zero or higher (got "${row.threshold}").`);
      return;
    }

    if (!row.date_received) {
      fail("Date received is required.");
      return;
    }

    if (!row.expiration_date) {
      fail("Expiration date is required.");
      return;
    }

    const dateReceived = new Date(`${row.date_received}T00:00:00`);
    const expirationDate = new Date(`${row.expiration_date}T00:00:00`);

    if (Number.isNaN(dateReceived.getTime()) || Number.isNaN(expirationDate.getTime())) {
      fail("Dates must be in YYYY-MM-DD format.");
      return;
    }

    if (expirationDate <= dateReceived) {
      fail("Expiration date must be later than date received.");
      return;
    }

    payloads.push({
      facility_id: facilityId,
      medicine_id: medicine.id,
      brand_name: row.brand_name || row.brand || supplier?.supplier_name || row.supplier || null,
      quantity,
      threshold,
      batch_number: lotNumber,
      date_received: row.date_received,
      expiration_date: row.expiration_date,
      updated_at: new Date().toISOString(),
    });
  });

  return { payloads, errors };
};

export const formatDateTime = (date) => {
  if (!date) {
    return "—";
  }

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
};

export const formatDate = (dateString) => {
  if (!dateString) {
    return "-";
  }

  const parsed = new Date(dateString);

  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
};

export const formatCurrency = (value) => {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
};

export const amountToWords = (amount) => {
  const num = Math.round((Number(amount) || 0) * 100) / 100;
  if (num <= 0) return "Zero Pesos Only";

  const units = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = [
    "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
  ];

  function convertHundreds(n) {
    let str = "";
    if (n >= 100) {
      str += units[Math.floor(n / 100)] + " Hundred ";
      n %= 100;
    }
    if (n >= 20) {
      str += tens[Math.floor(n / 10)] + (n % 10 !== 0 ? "-" + units[n % 10] : "") + " ";
    } else if (n > 0) {
      str += units[n] + " ";
    }
    return str.trim();
  }

  const integerPart = Math.floor(num);
  const cents = Math.round((num - integerPart) * 100);

  let words = "";
  let rem = integerPart;

  if (rem >= 1000000000) {
    const b = Math.floor(rem / 1000000000);
    words += convertHundreds(b) + " Billion ";
    rem %= 1000000000;
  }
  if (rem >= 1000000) {
    const m = Math.floor(rem / 1000000);
    words += convertHundreds(m) + " Million ";
    rem %= 1000000;
  }
  if (rem >= 1000) {
    const t = Math.floor(rem / 1000);
    words += convertHundreds(t) + " Thousand ";
    rem %= 1000;
  }
  if (rem > 0) {
    words += convertHundreds(rem) + " ";
  }

  words = words.trim() + " Pesos";
  if (cents > 0) {
    words += ` and ${cents}/100`;
  }
  return words + " Only";
};

export const formatNumber = (value) => {
  return new Intl.NumberFormat("en-US").format(Number(value || 0));
};

export const getStockStatus = (item) => {
  const quantity = Number(item.quantity || 0);
  const threshold = Number(item.threshold || 0);

  if (quantity === 0 || quantity <= Math.max(1, Math.floor(threshold * 0.25))) {
    return {
      key: "CRITICAL",
      label: "Critical",
      badgeClass: "bg-[#faedf0] text-[#D9826B] border border-[#D9826B]/25",
    };
  }

  if (quantity <= threshold) {
    return {
      key: "LOW",
      label: "Low Stock",
      badgeClass: "bg-[#fdf3e9] text-[#965315] border border-[#dc8939]/25",
    };
  }

  return {
    key: "NORMAL",
    label: "Normal",
    badgeClass: "bg-[#E8F5F1] text-[#2D7A5D] border border-[#4C9F80]/25",
  };
};

export const getMedicineName = (item) => {
  const genericName = item.medicine?.generic_name || "Medicine";
  const dosage = item.medicine?.dosage ? ` ${item.medicine.dosage}` : "";

  return `${genericName}${dosage}`;
};

const isValidDateValue = (dateString) => {
  if (!dateString) {
    return false;
  }

  return !Number.isNaN(new Date(dateString).getTime());
};

export const computeProgramReservations = (programs = []) => {
  const reservedByMedicine = new Map();
  const reservationsByMedicine = new Map();

  (programs || []).forEach((prog) => {
    const isActiveReservation =
      prog &&
      prog.status !== "COMPLETED" &&
      prog.status !== "CANCELLED" &&
      !prog.completed_at &&
      !prog.cancelled_at;

    if (!isActiveReservation) return;

    const programStatus =
      prog.status === "ONGOING" || Boolean(prog.started_at) ? "ONGOING" : "UPCOMING";

    const medLines = Array.isArray(prog.medicines)
      ? prog.medicines
      : Array.isArray(prog.items)
      ? prog.items
      : [];

    medLines.forEach((line) => {
      if (!line?.medicine_id) return;
      if (line.quantity_allocated !== undefined && line.quantity_allocated !== null && Number(line.quantity_allocated) <= 0) {
        return;
      }
      const medId = line.medicine_id;
      const qty = Number(
        (line.quantity_allocated > 0 ? line.quantity_allocated : null) ??
        line.quantity_used ??
        line.quantity ??
        0
      );
      if (qty <= 0) return;

      const currentTotal = reservedByMedicine.get(medId) || 0;
      reservedByMedicine.set(medId, currentTotal + qty);

      const list = reservationsByMedicine.get(medId) || [];
      list.push({
        id: `${prog.id}_${line.id || medId}`,
        program_id: prog.id,
        program_name: prog.program_name || prog.title || "Program",
        program_date: prog.program_date || "",
        program_status: programStatus,
        started_at: prog.started_at || null,
        description: prog.description || "",
        facility_id: prog.facility_id || null,
        medicine_id: medId,
        quantity_reserved: qty,
        medicine: line.medicine || null,
        status: "RESERVED",
      });
      reservationsByMedicine.set(medId, list);
    });
  });

  return { reservedByMedicine, reservationsByMedicine };
};

export const computeConfirmedReturnedLotsByMedicine = (
  stockReturns = [],
  { facilities = [], medicines = [], choFacilityId = null } = {}
) => {
  const facById = new Map();
  for (let i = 0; i < (facilities || []).length; i++) {
    const f = facilities[i];
    if (f?.id) facById.set(String(f.id), f);
  }

  const medById = new Map();
  const medByName = new Map();
  for (let i = 0; i < (medicines || []).length; i++) {
    const m = medicines[i];
    if (!m) continue;
    if (m.id) medById.set(String(m.id), m);
    const gName = String(m.generic_name || "").trim().toLowerCase();
    if (gName && !medByName.has(gName)) {
      medByName.set(gName, m);
    }
  }

  const returnedLotsByMedicine = new Map();

  for (let i = 0; i < (stockReturns || []).length; i++) {
    const row = stockReturns[i];
    if (!row) continue;

    const statusUpper = String(row.status || "").toUpperCase();
    if (statusUpper !== "CONFIRMED" && statusUpper !== "VERIFIED") continue;
    if (Number(row.quantity || 0) <= 0) continue;

    let resolvedMed = row.medicine_id ? (medById.get(String(row.medicine_id)) || null) : null;
    if (!resolvedMed && row.medicine_name) {
      const nameLower = String(row.medicine_name).trim().toLowerCase();
      resolvedMed = medByName.get(nameLower) || null;
      if (!resolvedMed && nameLower) {
        for (const [gName, med] of medByName.entries()) {
          if (gName.startsWith(nameLower) || nameLower.startsWith(gName)) {
            resolvedMed = med;
            break;
          }
        }
      }
    }

    const medicineId = row.medicine_id || resolvedMed?.id || null;
    if (!medicineId) continue;

    const originId = row.facility_id || row.source_facility_id || null;
    const originFacility =
      row.facility ||
      row.source_facility ||
      (originId ? facById.get(String(originId)) || null : null);

    const normalizedLot = {
      id: `ret_lot_${row.id}`,
      stock_return_id: row.id,
      facility_id: choFacilityId,
      origin_facility_id: originId,
      origin_facility: originFacility,
      medicine_id: medicineId,
      medicine: resolvedMed || row.medicine || null,
      brand_name: row.brand_name || resolvedMed?.brand_name || null,
      batch_number: row.lot_no || row.batch_number || "—",
      po_number: formatReturnId(row.return_id || row.return_slip_no || "RETURN"),
      quantity: Number(row.quantity || 0),
      unit_cost: Number(row.unit_cost ?? resolvedMed?.unit_cost ?? 0),
      date_received: String(row.confirmed_at || row.submitted_at || row.return_date || row.created_at || "").slice(0, 10),
      expiration_date: row.expiration_date || "",
      intake_type: "RETURN",
      return_reason: row.reason || row.return_reason || "EXCESS_STOCK",
      remarks: row.remarks || null,
      status: isLotExpired({ expiration_date: row.expiration_date }) ? "EXPIRED" : "ACTIVE",
    };

    const existing = returnedLotsByMedicine.get(medicineId);
    if (existing) {
      existing.push(normalizedLot);
    } else {
      returnedLotsByMedicine.set(medicineId, [normalizedLot]);
    }
  }

  return returnedLotsByMedicine;
};

const baseCaseCollator = new Intl.Collator(undefined, { sensitivity: "base" });

export function buildInventoryRowSearchText(item) {
  const parts = new Set();
  const add = (val) => {
    if (val) {
      const s = String(val).trim().toLowerCase();
      if (s) parts.add(s);
    }
  };
  add(item.medicine?.generic_name);
  add(item.brand_name);
  add(item.medicine?.brand_name);
  add(item.supplier_name);
  add(item.medicine?.dosage);
  add(item.medicine?.unit_of_measure);
  add(item.facility?.facility_name);
  add(item.batch_number);
  add(item.po_number);
  const lots = item.lots;
  if (Array.isArray(lots)) {
    for (let i = 0; i < lots.length; i++) {
      const lot = lots[i];
      add(lot.brand_name);
      add(lot.supplier_name || lot.supplier?.supplier_name);
      add(lot.batch_number);
      add(lot.po_number);
    }
  }
  return Array.from(parts).join(" ");
}

export const buildInventoryMedicineRows = (items = [], options = {}) => {
  const {
    reservedByMedicine = new Map(),
    reservationsByMedicine = new Map(),
    returnedLotsByMedicine = new Map(),
  } = options instanceof Map ? { reservedByMedicine: options } : options;

  const groups = new Map();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (isDisposedLot(item)) continue;
    const key = `${item.facility_id || "no-facility"}:${item.medicine_id || "no-medicine"}`;
    let group = groups.get(key);
    if (!group) {
      group = [];
      groups.set(key, group);
    }
    group.push(item);
  }

  const rows = [];
  for (const [key, lots] of groups.entries()) {
    const sortedLots = lots.length > 1
      ? [...lots].sort((first, second) => {
          const firstDate = first.expiration_date || "9999-12-31";
          const secondDate = second.expiration_date || "9999-12-31";
          return firstDate < secondDate ? -1 : firstDate > secondDate ? 1 : 0;
        })
      : [...lots];

    let nearestWithStock = null;
    let nearestWithDate = null;
    let maxThreshold = 0;
    let maxUpdatedAt = "";
    let grossQuantity = 0;
    const brandSet = new Set();
    const searchParts = new Set();

    const addSearch = (val) => {
      if (val) {
        const s = String(val).trim().toLowerCase();
        if (s) searchParts.add(s);
      }
    };

    for (let i = 0; i < sortedLots.length; i++) {
      const lot = sortedLots[i];
      const qty = Number(lot.quantity || 0);
      grossQuantity += qty;
      const th = Number(lot.threshold || 0);
      if (th > maxThreshold) maxThreshold = th;
      if (lot.updated_at && lot.updated_at > maxUpdatedAt) {
        maxUpdatedAt = lot.updated_at;
      }

      const validDate = isValidDateValue(lot.expiration_date);
      if (!nearestWithDate && validDate) nearestWithDate = lot;
      if (!nearestWithStock && qty > 0 && validDate) nearestWithStock = lot;

      const rawBrand = (lot.brand_name || lot.medicine?.brand_name || "").trim();
      if (rawBrand && rawBrand !== "-" && rawBrand !== "—") {
        brandSet.add(rawBrand);
      }
      addSearch(lot.brand_name);
      addSearch(lot.supplier_name || lot.supplier?.supplier_name);
      addSearch(lot.batch_number);
      addSearch(lot.po_number);
    }

    const nearestLot = nearestWithStock || nearestWithDate || sortedLots[0] || {};
    const resolvedBrandName =
      Array.from(brandSet).join(", ") ||
      nearestLot.brand_name ||
      nearestLot.medicine?.brand_name ||
      "";

    addSearch(nearestLot.medicine?.generic_name);
    addSearch(resolvedBrandName);
    addSearch(nearestLot.medicine?.brand_name);
    addSearch(nearestLot.supplier_name);
    addSearch(nearestLot.medicine?.dosage);
    addSearch(nearestLot.medicine?.unit_of_measure);
    addSearch(nearestLot.facility?.facility_name);
    addSearch(nearestLot.batch_number);
    addSearch(nearestLot.po_number);

    const medicineId = nearestLot.medicine_id || lots[0]?.medicine_id;
    const reservedQuantity = Number(
      reservedByMedicine?.get?.(medicineId) ??
      reservedByMedicine?.[medicineId] ??
      0
    );
    const reservations =
      reservationsByMedicine?.get?.(medicineId) ??
      reservationsByMedicine?.[medicineId] ??
      [];
    const returnedLots =
      returnedLotsByMedicine?.get?.(medicineId) ??
      returnedLotsByMedicine?.[medicineId] ??
      [];
    const returnedQuantity = returnedLots.reduce((sum, l) => sum + Number(l.quantity || 0), 0);
    const netDispensableQuantity = Math.max(0, grossQuantity - reservedQuantity);

    const rowObj = {
      ...nearestLot,
      id: key,
      isGrouped: true,
      brand_name: resolvedBrandName,
      medicine: {
        ...(nearestLot.medicine || {}),
        brand_name: resolvedBrandName || nearestLot.medicine?.brand_name || "",
      },
      lots: sortedLots,
      lotCount: sortedLots.length,
      gross_quantity: grossQuantity,
      reserved_quantity: reservedQuantity,
      reservations,
      returned_lots: returnedLots,
      returned_quantity: returnedQuantity,
      quantity: netDispensableQuantity,
      threshold: maxThreshold,
      expiration_date: nearestLot.expiration_date || "",
      updated_at: maxUpdatedAt,
      _searchText: Array.from(searchParts).join(" "),
    };
    rowObj._sortName = getMedicineName(rowObj).toLowerCase();
    rows.push(rowObj);
  }

  return rows;
};

export const sortInventoryRows = (rows = [], sort = { key: "medicine", direction: "ASC" }) => {
  const { key, direction } = sort;
  const factor = direction === "DESC" ? -1 : 1;

  return [...rows].sort((first, second) => {
    if (key === "quantity") {
      return (Number(first.quantity || 0) - Number(second.quantity || 0)) * factor;
    }

    if (key === "expiration_date" || key === "updated_at") {
      const a = String(first[key] || "");
      const b = String(second[key] || "");
      return (a < b ? -1 : a > b ? 1 : 0) * factor;
    }

    const aName = first._sortName ?? getMedicineName(first);
    const bName = second._sortName ?? getMedicineName(second);
    return baseCaseCollator.compare(aName, bName) * factor;
  });
};

export const daysUntilExpiry = (dateString) => {
  if (!dateString) return null;

  let expiry;
  const ymdMatch =
    typeof dateString === "string" && dateString.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    expiry = new Date(y, m - 1, d);
    if (expiry.getFullYear() !== y || expiry.getMonth() !== m - 1 || expiry.getDate() !== d) {
      return null;
    }
  } else {
    expiry = new Date(dateString);
  }

  if (Number.isNaN(expiry.getTime())) {
    return null;
  }

  // Compare local calendar dates so a YYYY-MM-DD expiration date is evaluated against
  // local midnight (e.g. Asia/Manila) instead of UTC midnight (08:00 AM PHT).
  const now = new Date();
  const todayLocalMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const expiryLocalMidnight = new Date(expiry.getFullYear(), expiry.getMonth(), expiry.getDate());

  return Math.round((expiryLocalMidnight - todayLocalMidnight) / 86400000);
};

export const getExpiryStatus = (item) => {
  const days = daysUntilExpiry(item.expiration_date);

  if (days === null) {
    return {
      key: "NO_DATE",
      label: "No date",
      badgeClass: "bg-neutral-100 text-neutral-500",
      days: null,
    };
  }

  if (days < 0) {
    return {
      key: "EXPIRED",
      label: "Expired",
      badgeClass: "bg-[#faedf0] text-[#D9826B] border border-[#D9826B]/25",
      days,
    };
  }

  if (days <= 30) {
    return {
      key: "EXPIRING",
      label: "Expiring soon",
      badgeClass: "bg-[#fefee6] text-[#716006] border border-[#f3f029]/60",
      days,
    };
  }

  return {
    key: "OK",
    label: "OK",
    badgeClass: "bg-[#E8F5F1] text-[#2D7A5D] border border-[#4C9F80]/25",
    days,
  };
};

export const isLotExpired = (lot) => {
  if (!lot?.expiration_date) {
    return false;
  }
  return getExpiryStatus(lot).key === "EXPIRED";
};

export const getExpiredDays = (dateString) => {
  const days = daysUntilExpiry(dateString);
  if (days === null || days >= 0) {
    return 0;
  }
  return Math.abs(days);
};

export const getLotStatus = (lot) => {
  const quantity = Number(lot?.quantity || 0);

  if (quantity === 0) {
    return {
      key: "DEPLETED",
      label: "Depleted",
      badgeClass: "bg-neutral-100 text-neutral-600 border border-neutral-200",
    };
  }

  const expiry = getExpiryStatus(lot);

  if (expiry.key === "EXPIRED") {
    return {
      key: "EXPIRED",
      label: "Expired",
      badgeClass: "bg-[#faedf0] text-[#D9826B] border border-[#D9826B]/25",
    };
  }

  if (expiry.days !== null && expiry.days <= 0) {
    return {
      key: "EXPIRES_TODAY",
      label: "Expires Today",
      badgeClass: "bg-[#faedf0] text-[#D9826B] border border-[#D9826B]/30",
    };
  }

  if (expiry.key === "EXPIRING") {
    return {
      key: "EXPIRING",
      label: "Expiring Soon",
      badgeClass: "bg-[#fefee6] text-[#716006] border border-[#f3f029]/60",
    };
  }

  return {
    key: "ACTIVE",
    label: "Available",
    badgeClass: "bg-[#E8F5F1] text-[#2D7A5D] border border-[#4C9F80]/25",
  };
};

export const isReturnedLot = (lot) => {
  if (!lot) return false;
  return (
    lot.intake_type === "RETURN" ||
    Boolean(lot.origin_facility_id) ||
    Boolean(lot.origin_facility) ||
    (typeof lot.po_number === "string" && lot.po_number.startsWith("RET-"))
  );
};

export const getReturnReasonLabel = (reason) => {
  if (!reason) return "Routine Return";
  const found = RETURN_REASON_OPTIONS.find((opt) => opt.value === reason);
  return found ? found.label : reason;
};

export const isDisposedLot = (lot) => {
  if (!lot) return false;
  return lot.status === "DISPOSED" || Boolean(lot.disposed_at);
};

/**
 * Dynamically computes a suggested inventory restock threshold based on:
 * 1. Average Daily Consumption (ADC) if dispensing history is available (bufferDays default: 30 days)
 * 2. Received batch quantity ratio if no ADC exists (fallbackRatio default: 20%)
 * 3. Default minimum baseline (default: 50 units)
 */
export const calculateDynamicThreshold = ({
  adc = null,
  quantity = 0,
  bufferDays = 30,
  fallbackRatio = 0.20,
  defaultMinimum = 50,
} = {}) => {
  const numericAdc = Number(adc);
  if (Number.isFinite(numericAdc) && numericAdc > 0) {
    return Math.max(1, Math.ceil(numericAdc * bufferDays));
  }

  const numericQty = Number(quantity);
  if (Number.isFinite(numericQty) && numericQty > 0) {
    return Math.max(10, Math.round(numericQty * fallbackRatio));
  }

  return defaultMinimum;
};

/**
 * Returns detailed calculation metadata for display in the UI so pharmacists
 * know why a particular threshold is suggested and can decide whether to accept or edit it.
 */
export const getThresholdCalculationDetails = ({
  adc = null,
  quantity = 0,
  bufferDays = 30,
  fallbackRatio = 0.20,
  defaultMinimum = 50,
} = {}) => {
  const numericAdc = Number(adc);
  if (Number.isFinite(numericAdc) && numericAdc > 0) {
    const threshold = Math.max(1, Math.ceil(numericAdc * bufferDays));
    const roundedAdc = Math.round(numericAdc * 10) / 10;
    return {
      threshold,
      method: "ADC",
      isAdcBased: true,
      description: `Auto-calculated ${bufferDays}-day safety buffer (~${roundedAdc}/day consumption)`,
      shortLabel: `${bufferDays}d buffer (${roundedAdc}/day)`,
    };
  }

  const numericQty = Number(quantity);
  if (Number.isFinite(numericQty) && numericQty > 0) {
    const threshold = Math.max(10, Math.round(numericQty * fallbackRatio));
    const percent = Math.round(fallbackRatio * 100);
    return {
      threshold,
      method: "RATIO",
      isAdcBased: false,
      description: `Auto-calculated ${percent}% buffer of batch volume (${formatNumber(numericQty)} units)`,
      shortLabel: `${percent}% of batch`,
    };
  }

  return {
    threshold: defaultMinimum,
    method: "DEFAULT",
    isAdcBased: false,
    description: `Standard baseline buffer (${defaultMinimum} units)`,
    shortLabel: `Default (${defaultMinimum})`,
  };
};

const hasRemoteField = (obj, key) =>
  Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined);

const pickRemoteOrLocalField = (remoteItem, localRow, key, fallback = null) =>
  hasRemoteField(remoteItem, key) ? remoteItem[key] : (localRow?.[key] ?? fallback);

/**
 * Returns true when an inventory batch represents commercial procurement stock
 * (excluding field-returned BHS rows).
 */
export const isCommercialInventoryRow = (row) =>
  !String(row?.id || "").startsWith("inv_ret_") &&
  row?.intake_type !== "RETURN" &&
  !row?.origin_facility_id &&
  !(typeof row?.po_number === "string" && row.po_number.startsWith("RET-"));

/**
 * Merges remote Supabase inventory metadata with a local SQLite row.
 * Remote columns take precedence—including explicit nulls—so stale local
 * SQLite metadata (such as cleared origin_facility_id) never overrides cloud state.
 * Falls back to localRow only when the remote query omitted that column.
 */
export const mergeRemoteInventoryMetadata = (
  remoteItem,
  localRow = null,
  {
    unitCostDefault = 0,
    medicineBrandName = null,
    supplierName = null,
    supplierAddress = null,
    supplierContact = null,
  } = {}
) => {
  const poNumber = pickRemoteOrLocalField(remoteItem, localRow, "po_number", null);
  const unitCostRaw = pickRemoteOrLocalField(remoteItem, localRow, "unit_cost", unitCostDefault);
  const originFacilityId = pickRemoteOrLocalField(remoteItem, localRow, "origin_facility_id", null);
  const rawIntakeType = pickRemoteOrLocalField(remoteItem, localRow, "intake_type", null);
  const intakeType =
    rawIntakeType ||
    (poNumber && String(poNumber).startsWith("RET-") ? "RETURN" : "PROCUREMENT");

  const brandFromField = pickRemoteOrLocalField(remoteItem, localRow, "brand_name", null);
  const supplierNameFromField = pickRemoteOrLocalField(remoteItem, localRow, "supplier_name", null);
  const supplierAddressFromField = pickRemoteOrLocalField(remoteItem, localRow, "supplier_address", null);
  const supplierContactFromField = pickRemoteOrLocalField(remoteItem, localRow, "supplier_contact", null);

  return {
    po_number: poNumber,
    brand_name: brandFromField || medicineBrandName || remoteItem?.medicine?.brand_name || null,
    supplier_name: supplierNameFromField || supplierName || remoteItem?.supplier?.supplier_name || null,
    supplier_address: supplierAddressFromField || supplierAddress || remoteItem?.supplier?.address || null,
    supplier_contact: supplierContactFromField || supplierContact || remoteItem?.supplier?.contact_number || null,
    unit_cost: unitCostRaw ?? unitCostDefault,
    origin_facility_id: originFacilityId,
    intake_type: intakeType,
    return_reason: pickRemoteOrLocalField(remoteItem, localRow, "return_reason", null),
    status: pickRemoteOrLocalField(remoteItem, localRow, "status", "ACTIVE") || "ACTIVE",
    disposed_at: pickRemoteOrLocalField(remoteItem, localRow, "disposed_at", null),
    disposal_method: pickRemoteOrLocalField(remoteItem, localRow, "disposal_method", null),
    disposed_by: pickRemoteOrLocalField(remoteItem, localRow, "disposed_by", null),
    disposed_quantity: pickRemoteOrLocalField(remoteItem, localRow, "disposed_quantity", 0) ?? 0,
  };
};


