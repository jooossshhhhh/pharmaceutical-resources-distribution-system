// Script to generate Draw.io (.drawio) file for PRDS ERD on Short Bond Paper (8.5 x 11 in)
// Using Draw.io's native "Table 1" Entity-Relation table format:
// - Header with Entity Name
// - Row 1: PK on left (width 32), <u>id</u> on right, horizontal divider underneath
// - Row 2: FKs on left (width 32), Attribute names on right (no horizontal lines between attributes)
// - Arial font style, 12 font size
// - Crow's foot notation (ERmandOne / ERoneToMany)
// - Table-only (no external headings, titles, or banners)
import fs from 'fs';
import path from 'path';

function xmlEscape(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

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
    id: 'rel_facilities_profiles',
    from: 'facilities', to: 'profiles',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Profiles -> Activity Logs
  {
    id: 'rel_profiles_activity_logs',
    from: 'profiles', to: 'activity_logs',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Profiles -> Notifications
  {
    id: 'rel_profiles_notifications',
    from: 'profiles', to: 'notifications',
    exitX: 0.0, exitY: 0.5,
    entryX: 0.0, entryY: 0.5,
    waypoints: [{ x: 16, y: 346 }, { x: 16, y: 914 }],
    startLabel: '1..1', endLabel: '1..*'
  },

  // Medicines -> Facility Thresholds
  {
    id: 'rel_medicines_facility_thresholds',
    from: 'medicines', to: 'facility_thresholds',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Facility Thresholds -> Inventory
  {
    id: 'rel_facility_thresholds_inventory',
    from: 'facility_thresholds', to: 'inventory',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Inventory -> Stock Returns
  {
    id: 'rel_inventory_stock_returns',
    from: 'inventory', to: 'stock_returns',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Stock Returns -> Forecasting
  {
    id: 'rel_stock_returns_forecasting',
    from: 'stock_returns', to: 'forecasting',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },

  // Facilities -> Facility Thresholds
  {
    id: 'rel_facilities_facility_thresholds',
    from: 'facilities', to: 'facility_thresholds',
    exitX: 1.0, exitY: 0.7,
    entryX: 0.0, entryY: 0.3,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Facilities -> Inventory
  {
    id: 'rel_facilities_inventory',
    from: 'facilities', to: 'inventory',
    exitX: 1.0, exitY: 0.9,
    entryX: 0.0, entryY: 0.2,
    waypoints: [{ x: 222, y: 200 }, { x: 222, y: 406 }],
    startLabel: '1..1', endLabel: '1..*'
  },

  // Medicine Requests -> Medicine Request Items
  {
    id: 'rel_medicine_requests_items',
    from: 'medicine_requests', to: 'medicine_request_items',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Medicine Request Items -> Request Fulfillments
  {
    id: 'rel_items_fulfillments',
    from: 'medicine_request_items', to: 'request_fulfillments',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Medicines -> Medicine Request Items
  {
    id: 'rel_medicines_request_items',
    from: 'medicines', to: 'medicine_request_items',
    exitX: 1.0, exitY: 0.5,
    entryX: 0.0, entryY: 0.5,
    waypoints: [{ x: 428, y: 100 }, { x: 428, y: 291 }],
    startLabel: '1..1', endLabel: '1..*'
  },
  // Inventory -> Request Fulfillments
  {
    id: 'rel_inventory_fulfillments',
    from: 'inventory', to: 'request_fulfillments',
    exitX: 1.0, exitY: 0.35,
    entryX: 0.0, entryY: 0.35,
    startLabel: '1..1', endLabel: '1..*'
  },

  // Other Programs -> Program Medicines
  {
    id: 'rel_programs_medicines',
    from: 'other_programs', to: 'program_medicines',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Facilities -> Other Programs
  {
    id: 'rel_facilities_programs',
    from: 'facilities', to: 'other_programs',
    exitX: 1.0, exitY: 0.1,
    entryX: 0.0, entryY: 0.3,
    waypoints: [
      { x: 220, y: 53 },
      { x: 220, y: 20 },
      { x: 430, y: 20 },
      { x: 430, y: 639 }
    ],
    startLabel: '1..1', endLabel: '1..*'
  },

  // Facilities -> Patients
  {
    id: 'rel_facilities_patients',
    from: 'facilities', to: 'patients',
    exitX: 0.6, exitY: 0.0,
    entryX: 0.5, entryY: 0.0,
    waypoints: [
      { x: 137, y: 15 },
      { x: 738, y: 15 }
    ],
    startLabel: '1..1', endLabel: '1..*'
  },
  // Patients -> Medicine Dispensing
  {
    id: 'rel_patients_dispensing',
    from: 'patients', to: 'medicine_dispensing',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Medicine Dispensing -> Patient Medicine Records
  {
    id: 'rel_dispensing_records',
    from: 'medicine_dispensing', to: 'patient_medicine_records',
    exitX: 0.5, exitY: 1.0,
    entryX: 0.5, entryY: 0.0,
    startLabel: '1..1', endLabel: '1..*'
  },
  // Inventory -> Medicine Dispensing
  {
    id: 'rel_inventory_dispensing',
    from: 'inventory', to: 'medicine_dispensing',
    exitX: 1.0, exitY: 0.7,
    entryX: 0.0, entryY: 0.4,
    waypoints: [
      { x: 636, y: 534 },
      { x: 636, y: 336 }
    ],
    startLabel: '1..1', endLabel: '1..*'
  }
];

export function buildDrawioXml() {
  const pkColWidth = 32;

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<mxfile host="Electron" agent="PRDS-Short-Bond-ERD" version="24.0.0" type="device">
  <diagram id="prds_erd_short_bond" name="PRDS ERD (Short Bond)">
    <mxGraphModel dx="${WIDTH}" dy="${HEIGHT}" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${WIDTH}" pageHeight="${HEIGHT}" background="#ffffff" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
`;

  // Draw Tables in Draw.io Entity-Relation "Table 1" format
  for (const table of TABLES) {
    const tableId = `tbl_${table.id}`;
    const headerValue = `&lt;b&gt;${xmlEscape(table.name)}&lt;/b&gt;`;
    const rightColWidth = table.width - pkColWidth;

    // Parent Entity Table Container (collapsible swimlane with stackLayout)
    xml += `        <mxCell id="${tableId}" value="${headerValue}" style="swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=${HEADER_H};horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;marginBottom=0;whiteSpace=wrap;html=1;fontFamily=Arial;fontSize=12;fillColor=#ffffff;strokeColor=#000000;strokeWidth=1.2;" vertex="1" parent="1">
          <mxGeometry x="${table.x}" y="${table.y}" width="${table.width}" height="${table.height}" as="geometry" />
        </mxCell>
`;

    // Row 1: Primary Key Section (PK on left, <u>id</u> on right, horizontal divider underneath)
    const row1Id = `${tableId}_row_pk`;
    xml += `        <mxCell id="${row1Id}" value="" style="swimlane;fontStyle=0;childLayout=stackLayout;horizontal=0;startSize=0;horizontalStack=1;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;whiteSpace=wrap;html=1;fillColor=none;strokeColor=none;" vertex="1" parent="${tableId}">
          <mxGeometry y="${HEADER_H}" width="${table.width}" height="${PK_ROW_H}" as="geometry" />
        </mxCell>
        <mxCell id="${row1Id}_k" value="PK" style="shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=1;right=1;overflow=hidden;html=1;fontFamily=Arial;fontSize=12;fontStyle=1;align=center;verticalAlign=middle;" vertex="1" parent="${row1Id}">
          <mxGeometry width="${pkColWidth}" height="${PK_ROW_H}" as="geometry" />
        </mxCell>
        <mxCell id="${row1Id}_v" value="&lt;u&gt;${xmlEscape(table.pk)}&lt;/u&gt;" style="shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=1;right=0;overflow=hidden;html=1;fontFamily=Arial;fontSize=12;fontStyle=1;align=left;verticalAlign=middle;spacingLeft=6;" vertex="1" parent="${row1Id}">
          <mxGeometry x="${pkColWidth}" width="${rightColWidth}" height="${PK_ROW_H}" as="geometry" />
        </mxCell>
`;

    // Row 2: Attributes Section (FK labels on left, column names on right, no horizontal dividers between lines)
    const row2Id = `${tableId}_row_attrs`;

    // Prepare left column text: FK for each foreign key, blank for regular attributes
    const leftTextLines = [];
    table.fks.forEach(() => leftTextLines.push('FK'));
    table.attrs.forEach(() => leftTextLines.push('&amp;nbsp;'));
    const leftText = leftTextLines.length > 0 ? leftTextLines.join('&lt;br&gt;') : '';

    // Prepare right column text: FK column names first, then regular attributes
    const rightTextLines = [];
    table.fks.forEach(fk => rightTextLines.push(xmlEscape(fk)));
    table.attrs.forEach(attr => rightTextLines.push(xmlEscape(attr)));
    const rightText = rightTextLines.join('&lt;br&gt;');

    xml += `        <mxCell id="${row2Id}" value="" style="swimlane;fontStyle=0;childLayout=stackLayout;horizontal=0;startSize=0;horizontalStack=1;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;whiteSpace=wrap;html=1;fillColor=none;strokeColor=none;" vertex="1" parent="${tableId}">
          <mxGeometry y="${HEADER_H + PK_ROW_H}" width="${table.width}" height="${table.attrRowH}" as="geometry" />
        </mxCell>
        <mxCell id="${row2Id}_k" value="${leftText}" style="shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=1;overflow=hidden;html=1;fontFamily=Arial;fontSize=12;fontStyle=1;align=center;verticalAlign=top;spacingTop=4;" vertex="1" parent="${row2Id}">
          <mxGeometry width="${pkColWidth}" height="${table.attrRowH}" as="geometry" />
        </mxCell>
        <mxCell id="${row2Id}_v" value="${rightText}" style="shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;overflow=hidden;html=1;fontFamily=Arial;fontSize=12;align=left;verticalAlign=top;spacingLeft=6;spacingTop=4;spacingBottom=4;" vertex="1" parent="${row2Id}">
          <mxGeometry x="${pkColWidth}" width="${rightColWidth}" height="${table.attrRowH}" as="geometry" />
        </mxCell>
`;
  }

  // Draw Connectors (Orthogonal lines with Crow's Foot markers)
  for (const rel of RELATIONSHIPS) {
    const sourceId = `tbl_${rel.from}`;
    const targetId = `tbl_${rel.to}`;

    let style = `edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;startArrow=ERmandOne;startFill=0;endArrow=ERoneToMany;endFill=0;strokeColor=#000000;strokeWidth=1.2;fontFamily=Arial;fontSize=10;fontStyle=1;`;
    if (rel.exitX !== undefined) style += `exitX=${rel.exitX};exitY=${rel.exitY};exitDx=0;exitDy=0;`;
    if (rel.entryX !== undefined) style += `entryX=${rel.entryX};entryY=${rel.entryY};entryDx=0;entryDy=0;`;

    xml += `        <mxCell id="${rel.id}" value="" style="${style}" edge="1" parent="1" source="${sourceId}" target="${targetId}">
          <mxGeometry relative="1" as="geometry">
`;
    if (rel.waypoints && rel.waypoints.length > 0) {
      xml += `            <Array as="points">
`;
      for (const pt of rel.waypoints) {
        xml += `              <mxPoint x="${pt.x}" y="${pt.y}" />
`;
      }
      xml += `            </Array>
`;
    }
    xml += `          </mxGeometry>
        </mxCell>
`;
  }

  xml += `      </root>
    </mxGraphModel>
  </diagram>
</mxfile>`;

  return xml;
}

// Generate files
const drawioContent = buildDrawioXml();
const outDb = path.resolve('database/prds_erd_short_bond.drawio');
const outDoc = path.resolve('documentation/2-Database/prds_erd_short_bond.drawio');
const outArtifact = 'C:\\Users\\laroa\\.gemini\\antigravity\\brain\\25d778fe-c226-4ae1-b802-cb78fb389862\\prds_erd_short_bond.drawio';

fs.writeFileSync(outDb, drawioContent, 'utf8');
fs.writeFileSync(outDoc, drawioContent, 'utf8');
fs.writeFileSync(outArtifact, drawioContent, 'utf8');

console.log(`Saved: ${outDb}`);
console.log(`Saved: ${outDoc}`);
console.log(`Saved: ${outArtifact}`);
