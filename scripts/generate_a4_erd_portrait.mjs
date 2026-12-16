import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

// Exact A4 Portrait Dimensions (1240 x 1754 px at 150 DPI)
const WIDTH = 1240;
const HEIGHT = 1754;

const STROKE_COLOR = '#000000';
const BG_COLOR = '#ffffff';

// 3 Balanced Columns with Generous 60px Corridors
// Col 1: X = 40, width = 345 (ends at 385)
// Corridor 1-2: 385 - 445 (60px)
// Col 2: X = 445, width = 345 (ends at 790)
// Corridor 2-3: 790 - 855 (65px)
// Col 3: X = 855, width = 345 (ends at 1200)

const TABLES = [
  // COLUMN 1: Administration, Users & Governance (X = 40)
  {
    name: 'FACILITIES',
    x: 40, y: 70, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'text', name: 'facility_name', key: '' },
      { type: 'text', name: 'facility_code', key: 'UK' },
      { type: 'text', name: 'facility_type', key: '' },
      { type: 'text', name: 'address', key: '' },
      { type: 'text', name: 'status', key: '' },
      { type: 'numeric', name: 'latitude', key: '' },
      { type: 'numeric', name: 'longitude', key: '' }
    ]
  },
  {
    name: 'PROFILES',
    x: 40, y: 315, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK, FK' },
      { type: 'text', name: 'first_name', key: '' },
      { type: 'text', name: 'last_name', key: '' },
      { type: 'text', name: 'email', key: 'UK' },
      { type: 'text', name: 'role', key: '' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'text', name: 'status', key: '' },
      { type: 'uuid', name: 'approved_by', key: 'FK' },
      { type: 'timestamptz', name: 'created_at', key: '' }
    ]
  },
  {
    name: 'PROFILE_FACILITY_CHANGE_REQUESTS',
    x: 40, y: 585, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'profile_id', key: 'FK' },
      { type: 'uuid', name: 'current_facility_id', key: 'FK' },
      { type: 'uuid', name: 'requested_facility_id', key: 'FK' },
      { type: 'text', name: 'reason', key: '' },
      { type: 'text', name: 'status', key: '' },
      { type: 'uuid', name: 'reviewed_by', key: 'FK' }
    ]
  },
  {
    name: 'ACTIVITY_LOGS',
    x: 40, y: 820, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'user_id', key: 'FK' },
      { type: 'text', name: 'action', key: '' },
      { type: 'text', name: 'module', key: '' },
      { type: 'text', name: 'details', key: '' },
      { type: 'timestamptz', name: 'created_at', key: '' }
    ]
  },
  {
    name: 'NOTIFICATIONS',
    x: 40, y: 1030, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'user_id', key: 'FK' },
      { type: 'text', name: 'title', key: '' },
      { type: 'text', name: 'message', key: '' },
      { type: 'boolean', name: 'is_read', key: '' },
      { type: 'timestamptz', name: 'created_at', key: '' }
    ]
  },
  {
    name: 'OTHER_PROGRAMS',
    x: 40, y: 1240, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'text', name: 'program_name', key: '' },
      { type: 'date', name: 'program_date', key: '' },
      { type: 'text', name: 'status', key: '' }
    ]
  },
  {
    name: 'PROGRAM_MEDICINES',
    x: 40, y: 1425, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'program_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'quantity_used', key: '' }
    ]
  },

  // COLUMN 2: Medicines, Inventory & Stock Returns (X = 445)
  {
    name: 'MEDICINES',
    x: 445, y: 70, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'text', name: 'generic_name', key: '' },
      { type: 'text', name: 'unit_of_measure', key: '' },
      { type: 'text', name: 'dosage', key: '' },
      { type: 'text[]', name: 'categories', key: '' }
    ]
  },
  {
    name: 'FACILITY_MEDICINE_THRESHOLDS',
    x: 445, y: 245, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'threshold', key: '' },
      { type: 'boolean', name: 'is_custom', key: '' }
    ]
  },
  {
    name: 'INVENTORY',
    x: 445, y: 425, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'text', name: 'batch_number', key: '' },
      { type: 'text', name: 'brand_name', key: '' },
      { type: 'text', name: 'po_number', key: '' },
      { type: 'numeric', name: 'unit_cost', key: '' },
      { type: 'integer', name: 'quantity', key: '' },
      { type: 'integer', name: 'threshold', key: '' },
      { type: 'date', name: 'date_received', key: '' },
      { type: 'date', name: 'expiration_date', key: '' },
      { type: 'text', name: 'status', key: '' }
    ]
  },
  {
    name: 'STOCK_RETURNS',
    x: 445, y: 755, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'text', name: 'lot_no', key: '' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'text', name: 'medicine_name', key: '' },
      { type: 'text', name: 'brand_name', key: '' },
      { type: 'integer', name: 'quantity', key: '' },
      { type: 'numeric', name: 'unit_cost', key: '' },
      { type: 'date', name: 'expiration_date', key: '' },
      { type: 'text', name: 'reason', key: '' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'uuid', name: 'submitted_by_id', key: 'FK' },
      { type: 'uuid', name: 'verified_by_id', key: 'FK' },
      { type: 'text', name: 'status', key: '' }
    ]
  },
  {
    name: 'FORECASTING',
    x: 445, y: 1105, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'date', name: 'forecast_month', key: '' },
      { type: 'integer', name: 'predicted_quantity', key: '' },
      { type: 'timestamptz', name: 'generated_at', key: '' }
    ]
  },

  // COLUMN 3: Requisition Workflow & Patient Dispensing (X = 855)
  {
    name: 'MEDICINE_REQUESTS',
    x: 855, y: 70, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'requested_by', key: 'FK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'timestamptz', name: 'request_date', key: '' },
      { type: 'text', name: 'status', key: '' },
      { type: 'uuid', name: 'approved_by', key: 'FK' },
      { type: 'text', name: 'request_source', key: '' }
    ]
  },
  {
    name: 'MEDICINE_REQUEST_ITEMS',
    x: 855, y: 285, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'request_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'quantity', key: '' }
    ]
  },
  {
    name: 'MEDICINE_REQUEST_FULFILLMENTS',
    x: 855, y: 445, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'request_id', key: 'FK' },
      { type: 'uuid', name: 'request_item_id', key: 'FK' },
      { type: 'uuid', name: 'source_inventory_id', key: 'FK' },
      { type: 'uuid', name: 'destination_inventory_id', key: 'FK' },
      { type: 'integer', name: 'quantity', key: '' },
      { type: 'uuid', name: 'fulfilled_by', key: 'FK' },
      { type: 'timestamptz', name: 'fulfilled_at', key: '' }
    ]
  },
  {
    name: 'PATIENTS',
    x: 855, y: 690, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'text', name: 'patient_code', key: 'UK' },
      { type: 'text', name: 'first_name', key: '' },
      { type: 'text', name: 'last_name', key: '' },
      { type: 'text', name: 'gender', key: '' },
      { type: 'date', name: 'date_of_birth', key: '' },
      { type: 'text', name: 'address', key: '' },
      { type: 'uuid', name: 'facility_id', key: 'FK' }
    ]
  },
  {
    name: 'MEDICINE_DISPENSING',
    x: 855, y: 935, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'patient_id', key: 'FK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'uuid', name: 'inventory_id', key: 'FK' },
      { type: 'integer', name: 'quantity', key: '' },
      { type: 'integer', name: 'needed_quantity', key: '' },
      { type: 'uuid', name: 'dispensed_by', key: 'FK' },
      { type: 'timestamptz', name: 'dispense_date', key: '' }
    ]
  },
  {
    name: 'PATIENT_MEDICINE_RECORDS',
    x: 855, y: 1205, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'patient_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_dispensing_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'medicine_quantity', key: '' },
      { type: 'uuid', name: 'dispensed_by', key: 'FK' },
      { type: 'timestamptz', name: 'date_stamp', key: '' }
    ]
  }
];

const HEADER_HEIGHT = 28;
const ROW_HEIGHT = 20;

function getTableHeight(table) {
  return HEADER_HEIGHT + table.columns.length * ROW_HEIGHT;
}

const tableMap = {};
for (const t of TABLES) {
  t.height = getTableHeight(t);
  tableMap[t.name] = t;
}

// Clean Orthogonal Relationships with Custom Clear Label Positions
const CONNECTIONS = [
  // Col 1 Internal
  { from: 'FACILITIES', to: 'PROFILES', points: [[212, 258], [212, 315]], label: 'assigns_station', sideFrom: 'bottom', sideTo: 'top', labelPos: [212, 286] },
  { from: 'PROFILES', to: 'PROFILE_FACILITY_CHANGE_REQUESTS', points: [[212, 523], [212, 585]], label: 'submits_change', sideFrom: 'bottom', sideTo: 'top', labelPos: [212, 554] },
  { from: 'OTHER_PROGRAMS', to: 'PROGRAM_MEDICINES', points: [[212, 1368], [212, 1425]], label: 'allocates_supplies', sideFrom: 'bottom', sideTo: 'top', labelPos: [212, 1396] },

  // Col 1 to Col 2 (Through 60px corridor 385-445)
  { from: 'FACILITIES', to: 'INVENTORY', points: [[385, 140], [415, 140], [415, 450], [445, 450]], label: 'stores_stock', sideFrom: 'right', sideTo: 'left', labelPos: [415, 290] },
  { from: 'FACILITIES', to: 'STOCK_RETURNS', points: [[385, 180], [405, 180], [405, 780], [445, 780]], label: 'returns_from', sideFrom: 'right', sideTo: 'left', labelPos: [405, 700] },

  // Col 2 Internal
  { from: 'MEDICINES', to: 'FACILITY_MEDICINE_THRESHOLDS', points: [[617, 198], [617, 245]], label: 'defines_policy', sideFrom: 'bottom', sideTo: 'top', labelPos: [617, 221] },
  { from: 'FACILITY_MEDICINE_THRESHOLDS', to: 'INVENTORY', points: [[617, 373], [617, 425]], label: 'cascades_threshold', sideFrom: 'bottom', sideTo: 'top', labelPos: [617, 399] },
  { from: 'MEDICINES', to: 'STOCK_RETURNS', points: [[445, 110], [425, 110], [425, 820], [445, 820]], label: 'identifies_drug', sideFrom: 'left', sideTo: 'left', labelPos: [425, 600] },
  { from: 'MEDICINES', to: 'FORECASTING', points: [[790, 110], [820, 110], [820, 1140], [790, 1140]], label: 'projects_demand', sideFrom: 'right', sideTo: 'right', labelPos: [820, 1070] },

  // Col 2 to Col 3 (Through 65px corridor 790-855)
  { from: 'INVENTORY', to: 'MEDICINE_REQUEST_FULFILLMENTS', points: [[790, 490], [855, 490]], label: 'deducts_batch', sideFrom: 'right', sideTo: 'left', labelPos: [822, 482] },
  { from: 'INVENTORY', to: 'MEDICINE_DISPENSING', points: [[790, 540], [815, 540], [815, 960], [855, 960]], label: 'dispenses_from', sideFrom: 'right', sideTo: 'left', labelPos: [815, 750] },

  // Col 3 Internal
  { from: 'MEDICINE_REQUESTS', to: 'MEDICINE_REQUEST_ITEMS', points: [[1027, 238], [1027, 285]], label: 'contains_item', sideFrom: 'bottom', sideTo: 'top', labelPos: [1027, 261] },
  { from: 'MEDICINE_REQUEST_ITEMS', to: 'MEDICINE_REQUEST_FULFILLMENTS', points: [[1027, 393], [1027, 445]], label: 'allocates_batch', sideFrom: 'bottom', sideTo: 'top', labelPos: [1027, 419] },
  { from: 'PATIENTS', to: 'MEDICINE_DISPENSING', points: [[1027, 878], [1027, 935]], label: 'receives_medicine', sideFrom: 'bottom', sideTo: 'top', labelPos: [1027, 906] },
  { from: 'MEDICINE_DISPENSING', to: 'PATIENT_MEDICINE_RECORDS', points: [[1027, 1143], [1027, 1205]], label: 'logs_history', sideFrom: 'bottom', sideTo: 'top', labelPos: [1027, 1174] },

  // Col 1 to Col 3 (Clear transit along top corridor y = 54)
  { from: 'PROFILES', to: 'MEDICINE_REQUESTS', points: [[385, 340], [395, 340], [395, 54], [855, 54], [855, 90]], label: 'initiates_request', sideFrom: 'right', sideTo: 'top', labelPos: [620, 54] }
];

export function generateSvg() {
  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" style="background-color: ${BG_COLOR};">
  <defs>
    <style>
      text {
        font-family: Arial, Helvetica, sans-serif;
        font-weight: normal;
        fill: #000000;
      }
      .doc-title {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 13.5px;
        font-weight: normal;
        fill: #000000;
        letter-spacing: 0.2px;
      }
      .doc-sub {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        font-weight: normal;
        fill: #333333;
        text-anchor: end;
      }
      .table-title {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
        font-weight: normal;
        text-anchor: middle;
        fill: #000000;
        letter-spacing: 0.5px;
      }
      .col-type {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        font-weight: normal;
        fill: #333333;
      }
      .col-name {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
        font-weight: normal;
        fill: #000000;
      }
      .col-key {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        font-weight: normal;
        fill: #000000;
        text-anchor: end;
      }
      .rel-label {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 9px;
        font-weight: normal;
        fill: #111111;
        font-style: italic;
      }
    </style>
  </defs>

  <!-- Document Header Banner (Zero Bold Text) -->
  <g id="header">
    <rect x="40" y="14" width="${WIDTH - 80}" height="38" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.2" />
    <text x="55" y="38" class="doc-title">PHARMACEUTICAL RESOURCES DISTRIBUTION SYSTEM (PRDS) — ERD</text>
    <text x="${WIDTH - 55}" y="38" class="doc-sub">City Health Office of Naga, Cebu • Crow's Foot Notation • ISO 216 A4 Portrait</text>
  </g>

  <!-- Relationship Lines & Crow's Foot Markers -->
  <g id="relationships" stroke="${STROKE_COLOR}" stroke-width="1.1" fill="none">
`;

  // Draw relationship lines
  for (const rel of CONNECTIONS) {
    const pts = rel.points;
    let pathD = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      pathD += ` L ${pts[i][0]} ${pts[i][1]}`;
    }

    svg += `    <!-- Connection: ${rel.from} -> ${rel.to} -->\n`;
    svg += `    <path d="${pathD}" />\n`;

    // Parent side (one and only one ||)
    svg += drawOneOnly(pts[0][0], pts[0][1], rel.sideFrom);
    // Child side (crow's foot o<)
    svg += drawCrowsFoot(pts[pts.length - 1][0], pts[pts.length - 1][1], rel.sideTo);

    // Label along specified position
    const lx = rel.labelPos ? rel.labelPos[0] : (pts[0][0] + pts[pts.length - 1][0]) / 2;
    const ly = rel.labelPos ? rel.labelPos[1] : (pts[0][1] + pts[pts.length - 1][1]) / 2;

    if (rel.label) {
      const bw = rel.label.length * 5.4 + 8;
      svg += `    <g transform="translate(${lx - bw / 2}, ${ly - 7})">
      <rect x="0" y="0" width="${bw}" height="14" fill="#ffffff" stroke="#aaaaaa" stroke-width="0.5" rx="2" />
      <text x="${bw / 2}" y="10" class="rel-label" text-anchor="middle">${rel.label}</text>
    </g>\n`;
    }
  }

  svg += `  </g>\n\n  <!-- Tables Entity Definitions -->\n  <g id="tables">\n`;

  // Draw Tables (3 columns)
  for (const t of TABLES) {
    const TYPE_COL_WIDTH = 75;
    const KEY_COL_WIDTH = 50;

    svg += `    <!-- Table: ${t.name} -->\n`;
    svg += `    <g id="tbl_${t.name}" transform="translate(${t.x}, ${t.y})">\n`;
    // Outer Border
    svg += `      <rect x="0" y="0" width="${t.width}" height="${t.height}" fill="${BG_COLOR}" stroke="${STROKE_COLOR}" stroke-width="1.2" />\n`;
    // Table Header
    svg += `      <rect x="0" y="0" width="${t.width}" height="${HEADER_HEIGHT}" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.2" />\n`;
    svg += `      <text x="${t.width / 2}" y="18.5" class="table-title">${t.name}</text>\n`;

    // Vertical Divider Lines
    svg += `      <line x1="${TYPE_COL_WIDTH}" y1="${HEADER_HEIGHT}" x2="${TYPE_COL_WIDTH}" y2="${t.height}" stroke="#000000" stroke-width="0.6" />\n`;
    svg += `      <line x1="${t.width - KEY_COL_WIDTH}" y1="${HEADER_HEIGHT}" x2="${t.width - KEY_COL_WIDTH}" y2="${t.height}" stroke="#000000" stroke-width="0.6" />\n`;

    // Rows
    t.columns.forEach((col, idx) => {
      const rowY = HEADER_HEIGHT + idx * ROW_HEIGHT;
      const textY = rowY + 14.5;

      // Row separator
      if (idx > 0) {
        svg += `      <line x1="0" y1="${rowY}" x2="${t.width}" y2="${rowY}" stroke="#e2e2e2" stroke-width="0.6" />\n`;
      }

      svg += `      <text x="8" y="${textY}" class="col-type">${col.type}</text>\n`;
      svg += `      <text x="${TYPE_COL_WIDTH + 8}" y="${textY}" class="col-name">${col.name}</text>\n`;
      if (col.key) {
        svg += `      <text x="${t.width - 8}" y="${textY}" class="col-key">${col.key}</text>\n`;
      }
    });

    svg += `    </g>\n`;
  }

  // Legend Box (Bottom Center)
  svg += `
  <g id="legend" transform="translate(445, 1340)">
    <rect x="0" y="0" width="345" height="85" fill="#ffffff" stroke="#000000" stroke-width="1.1" />
    <text x="12" y="20" font-size="11">NOTATION LEGEND (Information Engineering)</text>
    <line x1="16" y1="40" x2="52" y2="40" stroke="#000000" stroke-width="1.1" />
    <line x1="34" y1="34" x2="34" y2="46" stroke="#000000" stroke-width="1.1" />
    <line x1="40" y1="34" x2="40" y2="46" stroke="#000000" stroke-width="1.1" />
    <text x="62" y="44" font-size="11">One and only one (1) [Parent Entity]</text>

    <line x1="16" y1="65" x2="52" y2="65" stroke="#000000" stroke-width="1.1" />
    <path d="M 52 65 L 42 58 M 52 65 L 42 72" stroke="#000000" stroke-width="1.1" fill="none" />
    <circle cx="36" cy="65" r="3" stroke="#000000" stroke-width="1.1" fill="#ffffff" />
    <text x="62" y="69" font-size="11">Zero or many (0..N) [Child Entity / Foreign Key]</text>
  </g>
  `;

  svg += `  </g>\n</svg>`;
  return svg;
}

// Draw Crow's Foot (Many Side)
function drawCrowsFoot(x, y, side) {
  const size = 8.5;
  if (side === 'top') {
    return `    <path d="M ${x} ${y} L ${x - size} ${y - size} M ${x} ${y} L ${x + size} ${y - size}" />
    <circle cx="${x}" cy="${y - size - 4}" r="2.6" fill="#ffffff" />\n`;
  } else if (side === 'bottom') {
    return `    <path d="M ${x} ${y} L ${x - size} ${y + size} M ${x} ${y} L ${x + size} ${y + size}" />
    <circle cx="${x}" cy="${y + size + 4}" r="2.6" fill="#ffffff" />\n`;
  } else if (side === 'left') {
    return `    <path d="M ${x} ${y} L ${x - size} ${y - size} M ${x} ${y} L ${x - size} ${y + size}" />
    <circle cx="${x - size - 4}" cy="${y}" r="2.6" fill="#ffffff" />\n`;
  } else {
    return `    <path d="M ${x} ${y} L ${x + size} ${y - size} M ${x} ${y} L ${x + size} ${y + size}" />
    <circle cx="${x + size + 4}" cy="${y}" r="2.6" fill="#ffffff" />\n`;
  }
}

// Draw One-and-only-one (|| Side)
function drawOneOnly(x, y, side) {
  const length = 6;
  if (side === 'bottom' || side === 'top') {
    const offset = side === 'bottom' ? 5 : -5;
    const offset2 = side === 'bottom' ? 10 : -10;
    return `    <line x1="${x - length}" y1="${y + offset}" x2="${x + length}" y2="${y + offset}" />
    <line x1="${x - length}" y1="${y + offset2}" x2="${x + length}" y2="${y + offset2}" />\n`;
  } else {
    const offset = side === 'right' ? 5 : -5;
    const offset2 = side === 'right' ? 10 : -10;
    return `    <line x1="${x + offset}" y1="${y - length}" x2="${x + offset}" y2="${y + length}" />
    <line x1="${x + offset2}" y1="${y - length}" x2="${x + offset2}" y2="${y + length}" />\n`;
  }
}

// Execute Generation
const svgContent = generateSvg();
const svgPath = path.resolve('d:/prds/documentation/2-Database/prds_erd_a4_portrait.svg');
const htmlPath = path.resolve('d:/prds/scripts/erd_render_portrait.html');
const pngPath = path.resolve('d:/prds/documentation/2-Database/prds_erd_a4_portrait.png');
const artifactPngPath = path.resolve('C:/Users/laroa/.gemini/antigravity/brain/b92b0510-9438-4d4a-9ead-d62b486c1ff2/prds_erd_a4_portrait.png');

fs.writeFileSync(svgPath, svgContent, 'utf-8');

const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>PRDS ERD A4 Portrait</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: #ffffff; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; }
    svg { width: 100%; height: 100%; display: block; }
  </style>
</head>
<body>
  ${svgContent}
</body>
</html>`;

fs.writeFileSync(htmlPath, htmlContent, 'utf-8');

try {
  const chromeCmd = `cmd.exe /c ""C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --no-sandbox --disable-gpu --window-size=${WIDTH},${HEIGHT} --screenshot="${pngPath}" "file:///${htmlPath.replace(/\\\\/g, '/')}"`;
  execSync(chromeCmd, { stdio: 'inherit' });
  fs.copyFileSync(pngPath, artifactPngPath);
  console.log(`Generated flawless A4 Portrait PNG: ${pngPath}`);
} catch (err) {
  console.error('Render error:', err.message);
}
