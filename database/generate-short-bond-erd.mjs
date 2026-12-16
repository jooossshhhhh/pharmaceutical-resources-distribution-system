// Generator for High-Fidelity Short Bond Paper (8.5 x 11 in) ERD
// Format: Draw.io Native "Table 1" Entity-Relation Format, Arial Font (12pt), Pure Entity Tables Only
import fs from 'fs';
import path from 'path';

const WIDTH = 850;
const HEIGHT = 1100;

const TABLES = [
  // --- COLUMN 1: Core & Accounts (x: 28, width: 182) ---
  {
    id: 'facilities',
    name: 'Facilities',
    x: 28, y: 35, width: 182,
    pk: 'id',
    fks: [],
    attrs: [
      'facility_name',
      'facility_code',
      'facility_type',
      'address',
      'status',
      'latitude',
      'longitude'
    ]
  },
  {
    id: 'profiles',
    name: 'Profiles',
    x: 28, y: 245, width: 182,
    pk: 'id',
    fks: ['facility_id', 'approved_by'],
    attrs: [
      'first_name',
      'last_name',
      'email',
      'role',
      'status',
      'created_at'
    ]
  },
  {
    id: 'activity_logs',
    name: 'Activity Logs',
    x: 28, y: 645, width: 182,
    pk: 'id',
    fks: ['user_id'],
    attrs: [
      'action',
      'module',
      'details',
      'created_at'
    ]
  },
  {
    id: 'notifications',
    name: 'Notifications',
    x: 28, y: 840, width: 182,
    pk: 'id',
    fks: ['user_id'],
    attrs: [
      'title',
      'message',
      'is_read',
      'created_at'
    ]
  },

  // --- COLUMN 2: Medicines & Inventory (x: 232, width: 186) ---
  {
    id: 'medicines',
    name: 'Medicines',
    x: 232, y: 35, width: 186,
    pk: 'id',
    fks: [],
    attrs: [
      'generic_name',
      'unit_of_measure',
      'dosage',
      'categories'
    ]
  },
  {
    id: 'facility_thresholds',
    name: 'Facility Thresholds',
    x: 232, y: 195, width: 186,
    pk: 'id',
    fks: ['facility_id', 'medicine_id'],
    attrs: [
      'threshold',
      'is_custom'
    ]
  },
  {
    id: 'inventory',
    name: 'Inventory',
    x: 232, y: 355, width: 186,
    pk: 'id',
    fks: ['facility_id', 'medicine_id'],
    attrs: [
      'batch_number',
      'brand_name',
      'po_number',
      'unit_cost',
      'quantity',
      'threshold',
      'date_received',
      'expiration_date',
      'status'
    ]
  },
  {
    id: 'stock_returns',
    name: 'Stock Returns',
    x: 232, y: 645, width: 186,
    pk: 'id',
    fks: ['medicine_id', 'facility_id', 'submitted_by_id', 'verified_by_id'],
    attrs: [
      'lot_no',
      'medicine_name',
      'brand_name',
      'quantity',
      'unit_cost',
      'expiration_date',
      'reason',
      'status'
    ]
  },
  {
    id: 'forecasting',
    name: 'Forecasting',
    x: 232, y: 945, width: 186,
    pk: 'id',
    fks: ['medicine_id', 'facility_id'],
    attrs: [
      'forecast_month',
      'predicted_quantity',
      'generated_at'
    ]
  },

  // --- COLUMN 3: Requests & Programs (x: 440, width: 190) ---
  {
    id: 'medicine_requests',
    name: 'Medicine Requests',
    x: 440, y: 35, width: 190,
    pk: 'id',
    fks: ['requested_by', 'facility_id', 'approved_by'],
    attrs: [
      'request_date',
      'status',
      'request_source'
    ]
  },
  {
    id: 'medicine_request_items',
    name: 'Medicine Request Items',
    x: 440, y: 235, width: 190,
    pk: 'id',
    fks: ['request_id', 'medicine_id'],
    attrs: [
      'quantity'
    ]
  },
  {
    id: 'request_fulfillments',
    name: 'Request Fulfillments',
    x: 440, y: 380, width: 190,
    pk: 'id',
    fks: ['request_id', 'request_item_id', 'source_inventory_id', 'destination_inventory_id', 'fulfilled_by'],
    attrs: [
      'quantity',
      'fulfilled_at'
    ]
  },
  {
    id: 'other_programs',
    name: 'Other Programs',
    x: 440, y: 600, width: 190,
    pk: 'id',
    fks: ['facility_id'],
    attrs: [
      'program_name',
      'program_date',
      'status'
    ]
  },
  {
    id: 'program_medicines',
    name: 'Program Medicines',
    x: 440, y: 765, width: 190,
    pk: 'id',
    fks: ['program_id', 'medicine_id'],
    attrs: [
      'quantity_used'
    ]
  },

  // --- COLUMN 4: Patients & Dispensing (x: 652, width: 172) ---
  {
    id: 'patients',
    name: 'Patients',
    x: 652, y: 35, width: 172,
    pk: 'id',
    fks: ['facility_id'],
    attrs: [
      'patient_code',
      'first_name',
      'last_name',
      'gender',
      'date_of_birth',
      'address'
    ]
  },
  {
    id: 'medicine_dispensing',
    name: 'Medicine Dispensing',
    x: 652, y: 255, width: 172,
    pk: 'id',
    fks: ['patient_id', 'facility_id', 'medicine_id', 'inventory_id', 'dispensed_by'],
    attrs: [
      'quantity',
      'needed_quantity',
      'dispense_date'
    ]
  },
  {
    id: 'patient_medicine_records',
    name: 'Patient Medicine Records',
    x: 652, y: 495, width: 172,
    pk: 'id',
    fks: ['patient_id', 'medicine_dispensing_id', 'medicine_id', 'dispensed_by'],
    attrs: [
      'medicine_quantity',
      'date_stamp'
    ]
  }
];

const HEADER_H = 26;
const PK_ROW_H = 24;
const LINE_H = 17;

const tableMap = new Map();
TABLES.forEach(t => {
  const totalAttrCount = t.fks.length + t.attrs.length;
  t.attrRowH = Math.max(26, totalAttrCount * LINE_H + 6);
  t.height = HEADER_H + PK_ROW_H + t.attrRowH;
  tableMap.set(t.id, t);
});

// Relationships with exact Crow's Foot entry/exit and waypoints
const RELATIONSHIPS = [
  // Facilities -> Profiles
  {
    from: 'facilities', to: 'profiles',
    start: { x: 119, y: 35 + tableMap.get('facilities').height },
    end:   { x: 119, y: 245 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Profiles -> Activity Logs
  {
    from: 'profiles', to: 'activity_logs',
    start: { x: 119, y: 245 + tableMap.get('profiles').height },
    end:   { x: 119, y: 645 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Profiles -> Notifications
  {
    from: 'profiles', to: 'notifications',
    start: { x: 28, y: 346 },
    waypoints: [
      { x: 16, y: 346 },
      { x: 16, y: 914 }
    ],
    end:   { x: 28, y: 914 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'left', toDir: 'right'
  },

  // Medicines -> Facility Thresholds
  {
    from: 'medicines', to: 'facility_thresholds',
    start: { x: 325, y: 35 + tableMap.get('medicines').height },
    end:   { x: 325, y: 195 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Facility Thresholds -> Inventory
  {
    from: 'facility_thresholds', to: 'inventory',
    start: { x: 325, y: 195 + tableMap.get('facility_thresholds').height },
    end:   { x: 325, y: 355 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Inventory -> Stock Returns
  {
    from: 'inventory', to: 'stock_returns',
    start: { x: 325, y: 355 + tableMap.get('inventory').height },
    end:   { x: 325, y: 645 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Stock Returns -> Forecasting
  {
    from: 'stock_returns', to: 'forecasting',
    start: { x: 325, y: 645 + tableMap.get('stock_returns').height },
    end:   { x: 325, y: 945 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },

  // Facilities -> Facility Thresholds
  {
    from: 'facilities', to: 'facility_thresholds',
    start: { x: 210, y: 160 },
    waypoints: [
      { x: 221, y: 160 },
      { x: 221, y: 220 }
    ],
    end:   { x: 232, y: 220 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'right', toDir: 'right'
  },
  // Facilities -> Inventory
  {
    from: 'facilities', to: 'inventory',
    start: { x: 210, y: 200 },
    waypoints: [
      { x: 222, y: 200 },
      { x: 222, y: 406 }
    ],
    end:   { x: 232, y: 406 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'right', toDir: 'right'
  },

  // Medicine Requests -> Medicine Request Items
  {
    from: 'medicine_requests', to: 'medicine_request_items',
    start: { x: 535, y: 35 + tableMap.get('medicine_requests').height },
    end:   { x: 535, y: 235 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Medicine Request Items -> Request Fulfillments
  {
    from: 'medicine_request_items', to: 'request_fulfillments',
    start: { x: 535, y: 235 + tableMap.get('medicine_request_items').height },
    end:   { x: 535, y: 380 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Medicines -> Medicine Request Items
  {
    from: 'medicines', to: 'medicine_request_items',
    start: { x: 418, y: 100 },
    waypoints: [
      { x: 428, y: 100 },
      { x: 428, y: 291 }
    ],
    end:   { x: 440, y: 291 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'right', toDir: 'right'
  },
  // Inventory -> Request Fulfillments
  {
    from: 'inventory', to: 'request_fulfillments',
    start: { x: 418, y: 430 },
    end:   { x: 440, y: 430 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'right', toDir: 'right'
  },

  // Other Programs -> Program Medicines
  {
    from: 'other_programs', to: 'program_medicines',
    start: { x: 535, y: 600 + tableMap.get('other_programs').height },
    end:   { x: 535, y: 765 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Facilities -> Other Programs
  {
    from: 'facilities', to: 'other_programs',
    start: { x: 210, y: 53 },
    waypoints: [
      { x: 220, y: 53 },
      { x: 220, y: 20 },
      { x: 430, y: 20 },
      { x: 430, y: 639 }
    ],
    end:   { x: 440, y: 639 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'right', toDir: 'right'
  },

  // Facilities -> Patients
  {
    from: 'facilities', to: 'patients',
    start: { x: 137, y: 35 },
    waypoints: [
      { x: 137, y: 15 },
      { x: 738, y: 15 }
    ],
    end:   { x: 738, y: 35 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'up', toDir: 'down'
  },
  // Patients -> Medicine Dispensing
  {
    from: 'patients', to: 'medicine_dispensing',
    start: { x: 738, y: 35 + tableMap.get('patients').height },
    end:   { x: 738, y: 255 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Medicine Dispensing -> Patient Medicine Records
  {
    from: 'medicine_dispensing', to: 'patient_medicine_records',
    start: { x: 738, y: 255 + tableMap.get('medicine_dispensing').height },
    end:   { x: 738, y: 495 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'down', toDir: 'down'
  },
  // Inventory -> Medicine Dispensing
  {
    from: 'inventory', to: 'medicine_dispensing',
    start: { x: 418, y: 534 },
    waypoints: [
      { x: 636, y: 534 },
      { x: 636, y: 336 }
    ],
    end:   { x: 652, y: 336 },
    fromCard: '1..1', toCard: '1..*',
    fromDir: 'right', toDir: 'right'
  }
];

// Generate SVG with Crow's Foot Notations in Table 1 format
function generateSVG() {
  const parts = [];
  const pkColWidth = 32;

  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="8.5in" height="11in">`);
  parts.push(`<style>
    text { font-family: Arial, Helvetica, sans-serif; }
    .table-box { fill: #ffffff; stroke: #000000; stroke-width: 1.2; }
    .table-header { fill: #fcfcfc; stroke: #000000; stroke-width: 1.0; }
    .table-title { font-size: 11px; font-weight: bold; fill: #000000; text-anchor: middle; }
    .cell-line { stroke: #000000; stroke-width: 0.8; }
    .pk-fk { font-size: 9.5px; font-weight: bold; fill: #000000; text-anchor: middle; }
    .pk-name { font-size: 10px; font-weight: bold; fill: #000000; text-decoration: underline; }
    .col-name { font-size: 10px; fill: #000000; }
    .rel-line { fill: none; stroke: #000000; stroke-width: 1.2; stroke-linejoin: round; }
    .crows-foot { fill: none; stroke: #000000; stroke-width: 1.2; }
    .card-label { font-size: 8.5px; font-weight: bold; fill: #000000; }
  </style>`);

  // Outer document frame
  parts.push(`<rect x="10" y="8" width="${WIDTH - 20}" height="${HEIGHT - 16}" fill="#ffffff" stroke="#999999" stroke-width="0.8" />`);

  // Render Relationship Lines first
  RELATIONSHIPS.forEach(rel => {
    const points = [rel.start];
    if (rel.waypoints) {
      points.push(...rel.waypoints);
    }
    points.push(rel.end);

    const pathD = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    parts.push(`<path d="${pathD}" class="rel-line" />`);

    drawOneOne(parts, points[0], rel.fromDir);
    drawCrowsFoot(parts, points[points.length - 1], rel.toDir);
  });

  // Render Tables in Table 1 format
  TABLES.forEach(table => {
    const { x, y, width, height, name, pk, fks, attrs, attrRowH } = table;

    parts.push(`<g id="table_${table.id}">`);
    // Outer table border
    parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" class="table-box" />`);

    // Header box
    parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${HEADER_H}" class="table-header" />`);
    parts.push(`<text x="${x + width / 2}" y="${y + 17}" class="table-title">${name}</text>`);

    // Row 1: Primary Key (PK | <u>id</u>)
    const row1Y = y + HEADER_H;
    parts.push(`<line x1="${x}" y1="${row1Y + PK_ROW_H}" x2="${x + width}" y2="${row1Y + PK_ROW_H}" class="cell-line" />`);
    parts.push(`<line x1="${x + pkColWidth}" y1="${row1Y}" x2="${x + pkColWidth}" y2="${y + height}" class="cell-line" />`);

    parts.push(`<text x="${x + pkColWidth / 2}" y="${row1Y + 16}" class="pk-fk">PK</text>`);
    parts.push(`<text x="${x + pkColWidth + 6}" y="${row1Y + 16}" class="pk-name">${pk}</text>`);

    // Row 2: Attributes compartment
    const row2Y = row1Y + PK_ROW_H;

    // Render FK tags
    fks.forEach((fk, idx) => {
      const lineY = row2Y + 14 + idx * LINE_H;
      parts.push(`<text x="${x + pkColWidth / 2}" y="${lineY}" class="pk-fk">FK</text>`);
    });

    // Render Attribute names (FKs first, then regular attributes)
    const allAttrs = [...fks, ...attrs];
    allAttrs.forEach((attr, idx) => {
      const lineY = row2Y + 14 + idx * LINE_H;
      parts.push(`<text x="${x + pkColWidth + 6}" y="${lineY}" class="col-name">${attr}</text>`);
    });

    parts.push(`</g>`);
  });

  parts.push(`</svg>`);
  return parts.join('\n');
}

function drawOneOne(parts, pt, dir) {
  const tickLen = 6;
  if (dir === 'down') {
    const y1 = pt.y + 5;
    const y2 = pt.y + 10;
    parts.push(`<line x1="${pt.x - tickLen}" y1="${y1}" x2="${pt.x + tickLen}" y2="${y1}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x - tickLen}" y1="${y2}" x2="${pt.x + tickLen}" y2="${y2}" class="crows-foot" />`);
    parts.push(`<text x="${pt.x + 9}" y="${y2 - 1}" class="card-label">1..1</text>`);
  } else if (dir === 'up') {
    const y1 = pt.y - 5;
    const y2 = pt.y - 10;
    parts.push(`<line x1="${pt.x - tickLen}" y1="${y1}" x2="${pt.x + tickLen}" y2="${y1}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x - tickLen}" y1="${y2}" x2="${pt.x + tickLen}" y2="${y2}" class="crows-foot" />`);
    parts.push(`<text x="${pt.x + 9}" y="${y1 - 1}" class="card-label">1..1</text>`);
  } else if (dir === 'right') {
    const x1 = pt.x + 5;
    const x2 = pt.x + 10;
    parts.push(`<line x1="${x1}" y1="${pt.y - tickLen}" x2="${x1}" y2="${pt.y + tickLen}" class="crows-foot" />`);
    parts.push(`<line x1="${x2}" y1="${pt.y - tickLen}" x2="${x2}" y2="${pt.y + tickLen}" class="crows-foot" />`);
    parts.push(`<text x="${x1 - 2}" y="${pt.y - 8}" class="card-label">1..1</text>`);
  } else if (dir === 'left') {
    const x1 = pt.x - 5;
    const x2 = pt.x - 10;
    parts.push(`<line x1="${x1}" y1="${pt.y - tickLen}" x2="${x1}" y2="${pt.y + tickLen}" class="crows-foot" />`);
    parts.push(`<line x1="${x2}" y1="${pt.y - tickLen}" x2="${x2}" y2="${pt.y + tickLen}" class="crows-foot" />`);
    parts.push(`<text x="${x2 - 16}" y="${pt.y - 8}" class="card-label">1..1</text>`);
  }
}

function drawCrowsFoot(parts, pt, dir) {
  const spread = 7;
  const depth = 11;
  const crossbarOffset = 15;
  const tickLen = 6;

  if (dir === 'down') {
    parts.push(`<line x1="${pt.x - spread}" y1="${pt.y}" x2="${pt.x}" y2="${pt.y - depth}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x + spread}" y1="${pt.y}" x2="${pt.x}" y2="${pt.y - depth}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x - tickLen}" y1="${pt.y - crossbarOffset}" x2="${pt.x + tickLen}" y2="${pt.y - crossbarOffset}" class="crows-foot" />`);
    parts.push(`<text x="${pt.x + 9}" y="${pt.y - 4}" class="card-label">1..*</text>`);
  } else if (dir === 'up') {
    parts.push(`<line x1="${pt.x - spread}" y1="${pt.y}" x2="${pt.x}" y2="${pt.y + depth}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x + spread}" y1="${pt.y}" x2="${pt.x}" y2="${pt.y + depth}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x - tickLen}" y1="${pt.y + crossbarOffset}" x2="${pt.x + tickLen}" y2="${pt.y + crossbarOffset}" class="crows-foot" />`);
    parts.push(`<text x="${pt.x + 9}" y="${pt.y + 12}" class="card-label">1..*</text>`);
  } else if (dir === 'right') {
    parts.push(`<line x1="${pt.x}" y1="${pt.y - spread}" x2="${pt.x - depth}" y2="${pt.y}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x}" y1="${pt.y + spread}" x2="${pt.x - depth}" y2="${pt.y}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x - crossbarOffset}" y1="${pt.y - tickLen}" x2="${pt.x - crossbarOffset}" y2="${pt.y + tickLen}" class="crows-foot" />`);
    parts.push(`<text x="${pt.x - 22}" y="${pt.y - 8}" class="card-label">1..*</text>`);
  } else if (dir === 'left') {
    parts.push(`<line x1="${pt.x}" y1="${pt.y - spread}" x2="${pt.x + depth}" y2="${pt.y}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x}" y1="${pt.y + spread}" x2="${pt.x + depth}" y2="${pt.y}" class="crows-foot" />`);
    parts.push(`<line x1="${pt.x + crossbarOffset}" y1="${pt.y - tickLen}" x2="${pt.x + crossbarOffset}" y2="${pt.y + tickLen}" class="crows-foot" />`);
    parts.push(`<text x="${pt.x + 8}" y="${pt.y - 8}" class="card-label">1..*</text>`);
  }
}

// Generate the SVG file
const svgContent = generateSVG();
const outSvgPath = path.resolve('database/prds_erd_short_bond.svg');
const docSvgPath = path.resolve('documentation/2-Database/prds_erd_short_bond.svg');
const artifactSvg = 'C:\\Users\\laroa\\.gemini\\antigravity\\brain\\25d778fe-c226-4ae1-b802-cb78fb389862\\prds_erd_short_bond.svg';

fs.writeFileSync(outSvgPath, svgContent, 'utf8');
fs.writeFileSync(docSvgPath, svgContent, 'utf8');
fs.writeFileSync(artifactSvg, svgContent, 'utf8');

console.log(`Saved SVG: ${outSvgPath}`);
console.log(`Saved Documentation SVG: ${docSvgPath}`);
