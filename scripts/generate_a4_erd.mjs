import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

// Exact A4 Landscape Dimensions (1754 x 1240 px, 150 DPI)
const WIDTH = 1754;
const HEIGHT = 1240;

const STROKE_COLOR = '#000000';
const BG_COLOR = '#ffffff';

// Tables: 4 evenly-spaced columns
const TABLES = [
  // COLUMN 1: Facilities & User Core (X = 45)
  {
    name: 'FACILITIES',
    x: 45, y: 80, width: 320,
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
    x: 45, y: 350, width: 320,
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
    x: 45, y: 645, width: 320,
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
    name: 'PATIENTS',
    x: 45, y: 895, width: 320,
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

  // COLUMN 2: Medicines, Inventory & Stock Returns (X = 470)
  {
    name: 'MEDICINES',
    x: 470, y: 80, width: 330,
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
    x: 470, y: 250, width: 330,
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
    x: 470, y: 440, width: 330,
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
    x: 470, y: 790, width: 330,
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

  // COLUMN 3: Requisition Workflow & Dispensing (X = 905)
  {
    name: 'MEDICINE_REQUESTS',
    x: 905, y: 80, width: 345,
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
    x: 905, y: 305, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'request_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'quantity', key: '' }
    ]
  },
  {
    name: 'MEDICINE_REQUEST_FULFILLMENTS',
    x: 905, y: 470, width: 345,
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
    name: 'MEDICINE_DISPENSING',
    x: 905, y: 725, width: 345,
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
    x: 905, y: 995, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'patient_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_dispensing_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'medicine_quantity', key: '' },
      { type: 'uuid', name: 'dispensed_by', key: 'FK' },
      { type: 'timestamptz', name: 'date_stamp', key: '' }
    ]
  },

  // COLUMN 4: Analytics, Outreach Programs & Audit Governance (X = 1355)
  {
    name: 'ACTIVITY_LOGS',
    x: 1355, y: 80, width: 345,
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
    x: 1355, y: 280, width: 345,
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
    name: 'FORECASTING',
    x: 1355, y: 480, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'uuid', name: 'facility_id', key: 'FK' },
      { type: 'date', name: 'forecast_month', key: '' },
      { type: 'integer', name: 'predicted_quantity', key: '' },
      { type: 'timestamptz', name: 'generated_at', key: '' }
    ]
  },
  {
    name: 'OTHER_PROGRAMS',
    x: 1355, y: 705, width: 345,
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
    x: 1355, y: 895, width: 345,
    columns: [
      { type: 'uuid', name: 'id', key: 'PK' },
      { type: 'uuid', name: 'program_id', key: 'FK' },
      { type: 'uuid', name: 'medicine_id', key: 'FK' },
      { type: 'integer', name: 'quantity_used', key: '' }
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

// Clean, Uncluttered Orthogonal Routes (Never touches the header banner)
const CONNECTIONS = [
  // Col 1 Internal
  { from: 'FACILITIES', to: 'PROFILES', points: [[205, 275], [205, 350]], label: 'assigns_station', sideFrom: 'bottom', sideTo: 'top' },
  { from: 'PROFILES', to: 'PROFILE_FACILITY_CHANGE_REQUESTS', points: [[205, 575], [205, 645]], label: 'submits_change', sideFrom: 'bottom', sideTo: 'top' },
  { from: 'FACILITIES', to: 'PATIENTS', points: [[45, 125], [25, 125], [25, 935], [45, 935]], label: 'registers_at', sideFrom: 'left', sideTo: 'left' },

  // Col 2 Internal
  { from: 'MEDICINES', to: 'FACILITY_MEDICINE_THRESHOLDS', points: [[635, 205], [635, 250]], label: 'defines_policy', sideFrom: 'bottom', sideTo: 'top' },
  { from: 'FACILITY_MEDICINE_THRESHOLDS', to: 'INVENTORY', points: [[635, 380], [635, 440]], label: 'cascades_threshold', sideFrom: 'bottom', sideTo: 'top' },
  { from: 'MEDICINES', to: 'STOCK_RETURNS', points: [[800, 115], [845, 115], [845, 815], [800, 815]], label: 'identifies_returned_drug', sideFrom: 'right', sideTo: 'right' },

  // Col 1 to Col 2 (Cross-Column corridors)
  { from: 'FACILITIES', to: 'INVENTORY', points: [[365, 160], [410, 160], [410, 480], [470, 480]], label: 'stores_stock', sideFrom: 'right', sideTo: 'left' },
  { from: 'FACILITIES', to: 'STOCK_RETURNS', points: [[365, 200], [395, 200], [395, 840], [470, 840]], label: 'returns_from', sideFrom: 'right', sideTo: 'left' },

  // Col 3 Internal
  { from: 'MEDICINE_REQUESTS', to: 'MEDICINE_REQUEST_ITEMS', points: [[1077, 250], [1077, 305]], label: 'contains_item', sideFrom: 'bottom', sideTo: 'top' },
  { from: 'MEDICINE_REQUEST_ITEMS', to: 'MEDICINE_REQUEST_FULFILLMENTS', points: [[1077, 405], [1077, 470]], label: 'allocates_batch', sideFrom: 'bottom', sideTo: 'top' },
  { from: 'MEDICINE_DISPENSING', to: 'PATIENT_MEDICINE_RECORDS', points: [[1077, 935], [1077, 995]], label: 'logs_history', sideFrom: 'bottom', sideTo: 'top' },

  // Col 2 to Col 3 (Inventory deductions & Dispensing)
  { from: 'INVENTORY', to: 'MEDICINE_REQUEST_FULFILLMENTS', points: [[800, 520], [905, 520]], label: 'deducts_batch', sideFrom: 'right', sideTo: 'left' },
  { from: 'INVENTORY', to: 'MEDICINE_DISPENSING', points: [[800, 560], [860, 560], [860, 755], [905, 755]], label: 'dispenses_from', sideFrom: 'right', sideTo: 'left' },

  // Patient to Dispensing
  { from: 'PATIENTS', to: 'MEDICINE_DISPENSING', points: [[365, 945], [440, 945], [440, 785], [905, 785]], label: 'receives_medicine', sideFrom: 'right', sideTo: 'left' },

  // Col 4 Internal
  { from: 'OTHER_PROGRAMS', to: 'PROGRAM_MEDICINES', points: [[1527, 835], [1527, 895]], label: 'allocates_supplies', sideFrom: 'bottom', sideTo: 'top' }
];

export function generateSvg() {
  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" style="background-color: ${BG_COLOR};">
  <defs>
    <style>
      text {
        font-family: Arial, Helvetica, sans-serif;
        fill: #000000;
      }
      .doc-title {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 14px;
        font-weight: bold;
        fill: #000000;
      }
      .doc-sub {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11.5px;
        fill: #333333;
        text-anchor: end;
      }
      .table-title {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12.5px;
        font-weight: bold;
        text-anchor: middle;
        fill: #000000;
        letter-spacing: 0.3px;
      }
      .col-type {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        fill: #333333;
      }
      .col-name {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
        fill: #000000;
      }
      .col-key {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11px;
        font-weight: bold;
        fill: #000000;
        text-anchor: end;
      }
      .rel-label {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 9.5px;
        fill: #111111;
        font-style: italic;
      }
    </style>
  </defs>

  <!-- Clean Document Header Banner (Completely isolated at the top) -->
  <g id="header">
    <rect x="45" y="14" width="${WIDTH - 90}" height="42" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.5" />
    <text x="60" y="40" class="doc-title">PHARMACEUTICAL RESOURCES DISTRIBUTION SYSTEM (PRDS) — ENTITY RELATIONSHIP DIAGRAM (ERD)</text>
    <text x="${WIDTH - 60}" y="40" class="doc-sub">City Health Office of Naga, Cebu • Crow's Foot Notation • Arial 12pt • ISO 216 A4 Landscape</text>
  </g>

  <!-- Clean Orthogonal Relationship Lines -->
  <g id="relationships" stroke="${STROKE_COLOR}" stroke-width="1.3" fill="none">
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

    // Label along mid-point
    const midIdx = Math.floor(pts.length / 2);
    let lx = (pts[midIdx - 1][0] + pts[midIdx][0]) / 2;
    let ly = (pts[midIdx - 1][1] + pts[midIdx][1]) / 2;

    if (rel.label) {
      const bw = rel.label.length * 5.8 + 8;
      svg += `    <g transform="translate(${lx - bw / 2}, ${ly - 7})">
      <rect x="0" y="0" width="${bw}" height="14" fill="#ffffff" stroke="#aaaaaa" stroke-width="0.6" rx="2" />
      <text x="${bw / 2}" y="10.5" class="rel-label" text-anchor="middle">${rel.label}</text>
    </g>\n`;
    }
  }

  svg += `  </g>\n\n  <!-- Tables Entity Definitions -->\n  <g id="tables">\n`;

  // Draw Tables (3 columns)
  for (const t of TABLES) {
    const TYPE_COL_WIDTH = 76;
    const KEY_COL_WIDTH = 52;

    svg += `    <!-- Table: ${t.name} -->\n`;
    svg += `    <g id="tbl_${t.name}" transform="translate(${t.x}, ${t.y})">\n`;
    // Outer Border
    svg += `      <rect x="0" y="0" width="${t.width}" height="${t.height}" fill="${BG_COLOR}" stroke="${STROKE_COLOR}" stroke-width="1.4" />\n`;
    // Table Header
    svg += `      <rect x="0" y="0" width="${t.width}" height="${HEADER_HEIGHT}" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.4" />\n`;
    svg += `      <text x="${t.width / 2}" y="19" class="table-title">${t.name}</text>\n`;

    // Vertical Divider Lines
    svg += `      <line x1="${TYPE_COL_WIDTH}" y1="${HEADER_HEIGHT}" x2="${TYPE_COL_WIDTH}" y2="${t.height}" stroke="#000000" stroke-width="0.8" />\n`;
    svg += `      <line x1="${t.width - KEY_COL_WIDTH}" y1="${HEADER_HEIGHT}" x2="${t.width - KEY_COL_WIDTH}" y2="${t.height}" stroke="#000000" stroke-width="0.8" />\n`;

    // Rows
    t.columns.forEach((col, idx) => {
      const rowY = HEADER_HEIGHT + idx * ROW_HEIGHT;
      const textY = rowY + 14.5;

      // Row separator
      if (idx > 0) {
        svg += `      <line x1="0" y1="${rowY}" x2="${t.width}" y2="${rowY}" stroke="#e2e2e2" stroke-width="0.8" />\n`;
      }

      svg += `      <text x="8" y="${textY}" class="col-type">${col.type}</text>\n`;
      svg += `      <text x="${TYPE_COL_WIDTH + 8}" y="${textY}" class="col-name">${col.name}</text>\n`;
      if (col.key) {
        svg += `      <text x="${t.width - 8}" y="${textY}" class="col-key">${col.key}</text>\n`;
      }
    });

    svg += `    </g>\n`;
  }

  // Legend Box (Bottom Left corner)
  svg += `
  <g id="legend" transform="translate(45, 1120)">
    <rect x="0" y="0" width="320" height="85" fill="#ffffff" stroke="#000000" stroke-width="1.3" />
    <text x="12" y="20" font-weight="bold" font-size="12">NOTATION LEGEND (Information Engineering)</text>
    <line x1="16" y1="40" x2="52" y2="40" stroke="#000000" stroke-width="1.3" />
    <line x1="34" y1="34" x2="34" y2="46" stroke="#000000" stroke-width="1.3" />
    <line x1="40" y1="34" x2="40" y2="46" stroke="#000000" stroke-width="1.3" />
    <text x="62" y="44" font-size="11.5">One and only one (1) [Parent Entity]</text>

    <line x1="16" y1="65" x2="52" y2="65" stroke="#000000" stroke-width="1.3" />
    <path d="M 52 65 L 42 58 M 52 65 L 42 72" stroke="#000000" stroke-width="1.3" fill="none" />
    <circle cx="36" cy="65" r="3" stroke="#000000" stroke-width="1.3" fill="#ffffff" />
    <text x="62" y="69" font-size="11.5">Zero or many (0..N) [Child Entity / Foreign Key]</text>
  </g>
  `;

  svg += `  </g>\n</svg>`;
  return svg;
}

// Draw Crow's Foot (Many Side)
function drawCrowsFoot(x, y, side) {
  const size = 9;
  if (side === 'top') {
    return `    <path d="M ${x} ${y} L ${x - size} ${y - size} M ${x} ${y} L ${x + size} ${y - size}" />
    <circle cx="${x}" cy="${y - size - 4}" r="2.8" fill="#ffffff" />\n`;
  } else if (side === 'bottom') {
    return `    <path d="M ${x} ${y} L ${x - size} ${y + size} M ${x} ${y} L ${x + size} ${y + size}" />
    <circle cx="${x}" cy="${y + size + 4}" r="2.8" fill="#ffffff" />\n`;
  } else if (side === 'left') {
    return `    <path d="M ${x} ${y} L ${x - size} ${y - size} M ${x} ${y} L ${x - size} ${y + size}" />
    <circle cx="${x - size - 4}" cy="${y}" r="2.8" fill="#ffffff" />\n`;
  } else {
    return `    <path d="M ${x} ${y} L ${x + size} ${y - size} M ${x} ${y} L ${x + size} ${y + size}" />
    <circle cx="${x + size + 4}" cy="${y}" r="2.8" fill="#ffffff" />\n`;
  }
}

// Draw One-and-only-one (|| Side)
function drawOneOnly(x, y, side) {
  const length = 6.5;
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

// Generate & Render
const svgContent = generateSvg();
const svgPath = path.resolve('d:/prds/documentation/2-Database/prds_erd_a4.svg');
const htmlPath = path.resolve('d:/prds/scripts/erd_render.html');
const pngPath = path.resolve('d:/prds/documentation/2-Database/prds_erd_a4.png');
const artifactPngPath = path.resolve('C:/Users/laroa/.gemini/antigravity/brain/b92b0510-9438-4d4a-9ead-d62b486c1ff2/prds_erd_a4.png');

fs.writeFileSync(svgPath, svgContent, 'utf-8');
const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>PRDS ERD A4</title>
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
  console.log(`Generated flawless PNG: ${pngPath}`);
} catch (err) {
  console.error('Render error:', err.message);
}
