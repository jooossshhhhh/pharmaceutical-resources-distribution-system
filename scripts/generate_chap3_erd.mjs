import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

// Exact A4 Portrait Dimensions (1240 x 1754 px at 150 DPI)
const WIDTH = 1240;
const HEIGHT = 1754;

const STROKE_COLOR = '#000000';
const BG_COLOR = '#ffffff';

// 4 Clean Columns matching the School Guide
// Outer Frame: x=35, y=25, width=1170, height=1640
const TABLES = [
  // COLUMN 1: Core Administration & System Audit (X = 50)
  {
    name: 'Facilities',
    x: 50, y: 55, width: 255,
    keys: [
      { key: 'PK', name: 'id' }
    ],
    attributes: [
      'facility_name', 'facility_code', 'facility_type',
      'address', 'status', 'latitude', 'longitude'
    ]
  },
  {
    name: 'Profiles',
    x: 50, y: 285, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'facility_id' },
      { key: 'FK', name: 'approved_by' }
    ],
    attributes: [
      'first_name', 'last_name', 'email',
      'role', 'status', 'created_at'
    ]
  },
  {
    name: 'Profile Change Requests',
    x: 50, y: 545, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'profile_id' },
      { key: 'FK', name: 'current_facility_id' },
      { key: 'FK', name: 'requested_facility_id' }
    ],
    attributes: [
      'reason', 'status', 'reviewed_by'
    ]
  },
  {
    name: 'Activity Logs',
    x: 50, y: 785, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'user_id' }
    ],
    attributes: [
      'action', 'module', 'details', 'created_at'
    ]
  },
  {
    name: 'Notifications',
    x: 50, y: 985, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'user_id' }
    ],
    attributes: [
      'title', 'message', 'is_read', 'created_at'
    ]
  },

  // COLUMN 2: Medicines Formulary, Inventory & Returns (X = 345)
  {
    name: 'Medicines',
    x: 345, y: 55, width: 255,
    keys: [
      { key: 'PK', name: 'id' }
    ],
    attributes: [
      'generic_name', 'unit_of_measure',
      'dosage', 'categories'
    ]
  },
  {
    name: 'Facility Thresholds',
    x: 345, y: 225, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'facility_id' },
      { key: 'FK', name: 'medicine_id' }
    ],
    attributes: [
      'threshold', 'is_custom'
    ]
  },
  {
    name: 'Inventory',
    x: 345, y: 405, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'facility_id' },
      { key: 'FK', name: 'medicine_id' }
    ],
    attributes: [
      'batch_number', 'brand_name', 'po_number',
      'unit_cost', 'quantity', 'threshold',
      'date_received', 'expiration_date', 'status'
    ]
  },
  {
    name: 'Stock Returns',
    x: 345, y: 725, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'medicine_id' },
      { key: 'FK', name: 'facility_id' },
      { key: 'FK', name: 'submitted_by_id' },
      { key: 'FK', name: 'verified_by_id' }
    ],
    attributes: [
      'lot_no', 'medicine_name', 'brand_name',
      'quantity', 'unit_cost', 'expiration_date',
      'reason', 'status'
    ]
  },
  {
    name: 'Forecasting',
    x: 345, y: 1070, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'medicine_id' },
      { key: 'FK', name: 'facility_id' }
    ],
    attributes: [
      'forecast_month', 'predicted_quantity', 'generated_at'
    ]
  },

  // COLUMN 3: Requisition Workflow & Outreach Programs (X = 640)
  {
    name: 'Medicine Requests',
    x: 640, y: 55, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'requested_by' },
      { key: 'FK', name: 'facility_id' },
      { key: 'FK', name: 'approved_by' }
    ],
    attributes: [
      'request_date', 'status', 'request_source'
    ]
  },
  {
    name: 'Medicine Request Items',
    x: 640, y: 255, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'request_id' },
      { key: 'FK', name: 'medicine_id' }
    ],
    attributes: [
      'quantity'
    ]
  },
  {
    name: 'Request Fulfillments',
    x: 640, y: 415, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'request_id' },
      { key: 'FK', name: 'request_item_id' },
      { key: 'FK', name: 'source_inventory_id' },
      { key: 'FK', name: 'destination_inventory_id' },
      { key: 'FK', name: 'fulfilled_by' }
    ],
    attributes: [
      'quantity', 'fulfilled_at'
    ]
  },
  {
    name: 'Other Programs',
    x: 640, y: 695, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'facility_id' }
    ],
    attributes: [
      'program_name', 'program_date', 'status'
    ]
  },
  {
    name: 'Program Medicines',
    x: 640, y: 885, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'program_id' },
      { key: 'FK', name: 'medicine_id' }
    ],
    attributes: [
      'quantity_used'
    ]
  },

  // COLUMN 4: Patients & Frontline Dispensing (X = 935)
  {
    name: 'Patients',
    x: 935, y: 55, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'facility_id' }
    ],
    attributes: [
      'patient_code', 'first_name', 'last_name',
      'gender', 'date_of_birth', 'address'
    ]
  },
  {
    name: 'Medicine Dispensing',
    x: 935, y: 285, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'patient_id' },
      { key: 'FK', name: 'facility_id' },
      { key: 'FK', name: 'medicine_id' },
      { key: 'FK', name: 'inventory_id' },
      { key: 'FK', name: 'dispensed_by' }
    ],
    attributes: [
      'quantity', 'needed_quantity', 'dispense_date'
    ]
  },
  {
    name: 'Patient Medicine Records',
    x: 935, y: 565, width: 255,
    keys: [
      { key: 'PK', name: 'id' },
      { key: 'FK', name: 'patient_id' },
      { key: 'FK', name: 'medicine_dispensing_id' },
      { key: 'FK', name: 'medicine_id' },
      { key: 'FK', name: 'dispensed_by' }
    ],
    attributes: [
      'medicine_quantity', 'date_stamp'
    ]
  }
];

const HEADER_HEIGHT = 26;
const ROW_HEIGHT = 19;

function getTableHeight(t) {
  const keysCount = t.keys ? t.keys.length : 0;
  const attrsCount = t.attributes ? t.attributes.length : 0;
  return HEADER_HEIGHT + (keysCount + attrsCount) * ROW_HEIGHT + (attrsCount > 0 ? 4 : 0);
}

const tableMap = {};
for (const t of TABLES) {
  t.height = getTableHeight(t);
  tableMap[t.name] = t;
}

// Connections matching School Guide Multiplicity Format (1..1 and 1..*)
const CONNECTIONS = [
  // Col 1 Internal
  { from: 'Facilities', to: 'Profiles', points: [[177, 225], [177, 285]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Profiles', to: 'Profile Change Requests', points: [[177, 475], [177, 545]], fromMult: '1..1', toMult: '1..*' },

  // Col 1 to Col 2 (Through 35px corridor 305-345)
  { from: 'Facilities', to: 'Inventory', points: [[305, 120], [325, 120], [325, 435], [345, 435]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Facilities', to: 'Stock Returns', points: [[305, 160], [318, 160], [318, 765], [345, 765]], fromMult: '1..1', toMult: '1..*' },

  // Col 2 Internal
  { from: 'Medicines', to: 'Facility Thresholds', points: [[472, 175], [472, 225]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Facility Thresholds', to: 'Inventory', points: [[472, 345], [472, 405]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Medicines', to: 'Stock Returns', points: [[345, 100], [332, 100], [332, 745], [345, 745]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Medicines', to: 'Forecasting', points: [[600, 100], [620, 100], [620, 1105], [600, 1105]], fromMult: '1..1', toMult: '1..*' },

  // Col 2 to Col 3 (Inventory to Fulfillment)
  { from: 'Inventory', to: 'Request Fulfillments', points: [[600, 465], [640, 465]], fromMult: '1..1', toMult: '1..*' },

  // Col 3 Internal
  { from: 'Medicine Requests', to: 'Medicine Request Items', points: [[767, 195], [767, 255]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Medicine Request Items', to: 'Request Fulfillments', points: [[767, 335], [767, 415]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Other Programs', to: 'Program Medicines', points: [[767, 815], [767, 885]], fromMult: '1..1', toMult: '1..*' },

  // Col 3 to Col 4 (Inventory & Patients to Dispensing)
  { from: 'Inventory', to: 'Medicine Dispensing', points: [[600, 505], [624, 505], [624, 965], [915, 965], [915, 345], [935, 345]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Patients', to: 'Medicine Dispensing', points: [[1062, 225], [1062, 285]], fromMult: '1..1', toMult: '1..*' },
  { from: 'Medicine Dispensing', to: 'Patient Medicine Records', points: [[1062, 495], [1062, 565]], fromMult: '1..1', toMult: '1..*' },

  // Profiles to Requests (Clear upper transit)
  { from: 'Profiles', to: 'Medicine Requests', points: [[305, 310], [328, 310], [328, 38], [622, 38], [622, 100], [640, 100]], fromMult: '1..1', toMult: '1..*' }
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
      .tbl-name {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 11.5px;
        font-weight: normal;
        text-anchor: middle;
        fill: #000000;
      }
      .key-tag {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 10px;
        font-weight: normal;
        fill: #000000;
        text-anchor: middle;
      }
      .attr-text {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 10.5px;
        font-weight: normal;
        fill: #000000;
      }
      .mult-label {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 9px;
        font-weight: normal;
        fill: #000000;
      }
      .caption-fig {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 13px;
        font-weight: normal;
        text-anchor: middle;
        fill: #000000;
      }
      .caption-sub {
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
        font-weight: normal;
        text-anchor: middle;
        fill: #000000;
      }
    </style>
  </defs>

  <!-- Outer Diagram Frame Box (School Guide Style) -->
  <rect x="35" y="25" width="1170" height="1625" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.2" />

  <!-- Relationship Lines & Multiplicity (1..1 and 1..*) -->
  <g id="connections" stroke="${STROKE_COLOR}" stroke-width="0.9" fill="none">
`;

  // Draw relationship lines with School Guide notation
  for (const rel of CONNECTIONS) {
    const pts = rel.points;
    let pathD = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      pathD += ` L ${pts[i][0]} ${pts[i][1]}`;
    }

    svg += `    <!-- Relation: ${rel.from} -> ${rel.to} -->\n`;
    svg += `    <path d="${pathD}" />\n`;

    const p1 = pts[0];
    const p2 = pts[1];
    const pn_1 = pts[pts.length - 2];
    const pn = pts[pts.length - 1];

    // Multiplicity text labels with tiny white background to prevent collisions
    let m1X = p1[0] + 4;
    let m1Y = p1[1] + 12;
    if (p1[1] === p2[1]) {
      m1X = p1[0] + (p2[0] > p1[0] ? 4 : -22);
      m1Y = p1[1] - 4;
    }
    svg += `    <rect x="${m1X - 2}" y="${m1Y - 9}" width="20" height="11" fill="#ffffff" stroke="none" />\n`;
    svg += `    <text x="${m1X}" y="${m1Y}" class="mult-label">${rel.fromMult}</text>\n`;

    let m2X = pn[0] + 4;
    let m2Y = pn[1] - 4;
    if (pn_1[1] === pn[1]) {
      m2X = pn[0] + (pn_1[0] > pn[0] ? 4 : -22);
      m2Y = pn[1] - 4;
    }
    svg += `    <rect x="${m2X - 2}" y="${m2Y - 9}" width="20" height="11" fill="#ffffff" stroke="none" />\n`;
    svg += `    <text x="${m2X}" y="${m2Y}" class="mult-label">${rel.toMult}</text>\n`;

    // Perpendicular cross ticks
    if (p1[0] === p2[0]) {
      const dy = p2[1] > p1[1] ? 4 : -4;
      svg += `    <line x1="${p1[0] - 4}" y1="${p1[1] + dy}" x2="${p1[0] + 4}" y2="${p1[1] + dy}" />\n`;
    } else {
      const dx = p2[0] > p1[0] ? 4 : -4;
      svg += `    <line x1="${p1[0] + dx}" y1="${p1[1] - 4}" x2="${p1[0] + dx}" y2="${p1[1] + 4}" />\n`;
    }
  }

  svg += `  </g>\n\n  <!-- Entities Matching Reference Image Layout -->\n  <g id="entities">\n`;

  // Draw Tables in Exact Style of School Guide:
  // - Top Header: Table Name
  // - Keys Section: PK/FK in column 1, Key name in column 2
  // - Divider
  // - Attributes Section: Column names
  for (const t of TABLES) {
    const keysCount = t.keys ? t.keys.length : 0;
    const attrsCount = t.attributes ? t.attributes.length : 0;
    const KEY_COL_WIDTH = 34;

    svg += `    <!-- Entity: ${t.name} -->\n`;
    svg += `    <g id="ent_${t.name.replace(/\\s+/g, '_')}" transform="translate(${t.x}, ${t.y})">\n`;
    // Outer Box
    svg += `      <rect x="0" y="0" width="${t.width}" height="${t.height}" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.1" />\n`;
    // Header
    svg += `      <rect x="0" y="0" width="${t.width}" height="${HEADER_HEIGHT}" fill="#ffffff" stroke="${STROKE_COLOR}" stroke-width="1.1" />\n`;
    svg += `      <text x="${t.width / 2}" y="17.5" class="tbl-name">${t.name}</text>\n`;

    let currentY = HEADER_HEIGHT;

    // Keys Section
    if (keysCount > 0) {
      const keysHeight = keysCount * ROW_HEIGHT;
      // Vertical divider in keys section
      svg += `      <line x1="${KEY_COL_WIDTH}" y1="${HEADER_HEIGHT}" x2="${KEY_COL_WIDTH}" y2="${HEADER_HEIGHT + keysHeight}" stroke="${STROKE_COLOR}" stroke-width="0.7" />\n`;

      t.keys.forEach((k, idx) => {
        const rowY = HEADER_HEIGHT + idx * ROW_HEIGHT;
        const textY = rowY + 13.5;

        // Row line
        if (idx > 0) {
          svg += `      <line x1="0" y1="${rowY}" x2="${t.width}" y2="${rowY}" stroke="#e0e0e0" stroke-width="0.5" />\n`;
        }

        svg += `      <text x="${KEY_COL_WIDTH / 2}" y="${textY}" class="key-tag">${k.key}</text>\n`;
        svg += `      <text x="${KEY_COL_WIDTH + 8}" y="${textY}" class="attr-text" style="text-decoration: ${k.key.includes('PK') ? 'underline' : 'none'};">${k.name}</text>\n`;
      });

      currentY += keysHeight;
    }

    // Divider Line between Keys and Attributes
    if (attrsCount > 0) {
      svg += `      <line x1="0" y1="${currentY}" x2="${t.width}" y2="${currentY}" stroke="${STROKE_COLOR}" stroke-width="1.1" />\n`;

      t.attributes.forEach((attr, idx) => {
        const rowY = currentY + idx * ROW_HEIGHT;
        const textY = rowY + 13.5;

        // Subtle row divider line
        if (idx > 0) {
          svg += `      <line x1="0" y1="${rowY}" x2="${t.width}" y2="${rowY}" stroke="#ececec" stroke-width="0.5" />\n`;
        }

        svg += `      <text x="8" y="${textY}" class="attr-text">${attr}</text>\n`;
      });
    }

    svg += `    </g>\n`;
  }

  // Figure Caption below the Frame Box (Matching Page 13 of School Guide)
  svg += `
  <g id="figure_caption" transform="translate(0, 1680)">
    <text x="${WIDTH / 2}" y="18" class="caption-fig">Figure 7</text>
    <text x="${WIDTH / 2}" y="36" class="caption-sub">Entity Relationship Diagram</text>
  </g>
  `;

  svg += `  </g>\n</svg>`;
  return svg;
}

// Generate files
const svgContent = generateSvg();
const svgPath = path.resolve('d:/prds/documentation/2-Database/prds_erd_reference_style.svg');
const htmlPath = path.resolve('d:/prds/scripts/erd_render_reference.html');
const pngPath = path.resolve('d:/prds/documentation/2-Database/prds_erd_reference_style.png');
const artifactPngPath = path.resolve('C:/Users/laroa/.gemini/antigravity/brain/b92b0510-9438-4d4a-9ead-d62b486c1ff2/prds_erd_reference_style.png');

fs.writeFileSync(svgPath, svgContent, 'utf-8');

const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>PRDS ERD Reference Style</title>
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
  console.log(`Successfully generated polished reference-styled PNG: ${pngPath}`);
} catch (err) {
  console.error('Render error:', err.message);
}
