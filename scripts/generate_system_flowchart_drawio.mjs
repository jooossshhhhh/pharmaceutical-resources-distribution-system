import fs from "fs";
import path from "path";

const OUTPUT_PATH = path.resolve(
  "d:/prds/documentation/3-Application/PRDS_System_Flowchart.drawio"
);

const esc = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// University & User Formatting Styles:
// - Font: Arial, size 10
// - Fill: White (#ffffff), Stroke: Black (#000000), Font Color: Black (#000000)
// - Paper size: Short Bond Paper / US-Letter (8.5" x 11" -> 850 x 1100)
// - Background: none (unchecked Background Color in Draw.io, grid=1, gridSize=10)
const BASE_FONT =
  "fontFamily=Arial;fontSize=10;fontColor=#000000;fillColor=#ffffff;strokeColor=#000000;shadow=0;";

const STYLES = {
  terminator: `rounded=1;arcSize=50;whiteSpace=wrap;html=1;${BASE_FONT}`,
  process: `rounded=0;whiteSpace=wrap;html=1;${BASE_FONT}`,
  processLeft: `rounded=0;whiteSpace=wrap;html=1;align=left;spacingLeft=8;${BASE_FONT}`,
  io: `shape=parallelogram;perimeter=parallelogramPerimeter;fixedSize=1;size=14;whiteSpace=wrap;html=1;${BASE_FONT}`,
  decision: `rhombus;whiteSpace=wrap;html=1;${BASE_FONT}`,
  offPage: `shape=offPageConnector;whiteSpace=wrap;html=1;size=0.35;${BASE_FONT}`,
  circle: `ellipse;whiteSpace=wrap;html=1;aspect=fixed;${BASE_FONT}`,
  database: `shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=10;${BASE_FONT}`,
  edge: `edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#000000;fontColor=#000000;fontFamily=Arial;fontSize=10;labelBackgroundColor=#ffffff;`,
  lineOnly: `edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#000000;endArrow=none;startArrow=none;`,
};

class DiagramBuilder {
  constructor(name, id) {
    this.name = name;
    this.id = id;
    this.cells = [];
    this.counter = 2;
  }

  nextId(prefix = "c") {
    return `${this.id}_${prefix}_${this.counter++}`;
  }

  addNode({ id, label, style, x, y, w, h }) {
    const cellId = id || this.nextId("n");
    if (!this.boxes) this.boxes = [];
    this.boxes.push({ id: cellId, label, x, y, w, h });
    this.cells.push(
      `        <mxCell id="${esc(cellId)}" value="${esc(label)}" style="${style}" vertex="1" parent="1">
          <mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" />
        </mxCell>`
    );
    return cellId;
  }

  term(label, x, y, w = 80, h = 32, id) {
    return this.addNode({ id, label, style: STYLES.terminator, x, y, w, h });
  }

  proc(label, x, y, w = 130, h = 40, id) {
    return this.addNode({ id, label, style: STYLES.process, x, y, w, h });
  }

  procLeft(label, x, y, w = 260, h = 75, id) {
    return this.addNode({ id, label, style: STYLES.processLeft, x, y, w, h });
  }

  io(label, x, y, w = 140, h = 42, id) {
    return this.addNode({ id, label, style: STYLES.io, x, y, w, h });
  }

  dec(label, x, y, w = 120, h = 76, id) {
    return this.addNode({ id, label, style: STYLES.decision, x, y, w, h });
  }

  off(label, x, y, w = 34, h = 32, id) {
    return this.addNode({ id, label, style: STYLES.offPage, x, y, w, h });
  }

  cir(label, x, y, size = 30, id) {
    return this.addNode({ id, label, style: STYLES.circle, x, y, w: size, h: size });
  }

  dbCyl(label, x, y, w = 55, h = 50, id) {
    return this.addNode({ id, label, style: STYLES.database, x, y, w, h });
  }

  edge(source, target, label = "", opts = {}) {
    const cellId = opts.id || this.nextId("e");
    const extra = [];
    if (opts.exitX !== undefined) extra.push(`exitX=${opts.exitX};exitY=${opts.exitY};exitDx=0;exitDy=0;`);
    if (opts.entryX !== undefined) extra.push(`entryX=${opts.entryX};entryY=${opts.entryY};entryDx=0;entryDy=0;`);
    if (opts.noArrow) extra.push(`endArrow=none;`);
    const style = `${STYLES.edge}${extra.join("")}`;

    let pointsXml = "";
    if (Array.isArray(opts.points) && opts.points.length > 0) {
      const pts = opts.points
        .map(([px, py]) => `              <mxPoint x="${px}" y="${py}" />`)
        .join("\n");
      pointsXml = `\n            <Array as="points">\n${pts}\n            </Array>`;
    }

    this.cells.push(
      `        <mxCell id="${esc(cellId)}" value="${esc(label)}" style="${style}" edge="1" parent="1" source="${esc(source)}" target="${esc(target)}">
          <mxGeometry relative="1" as="geometry">${pointsXml}
          </mxGeometry>
        </mxCell>`
    );
    return cellId;
  }

  toXml() {
    return `  <diagram id="${esc(this.id)}" name="${esc(this.name)}">
    <mxGraphModel dx="1050" dy="650" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
${this.cells.join("\n")}
      </root>
    </mxGraphModel>
  </diagram>`;
  }
}

// ============================================================================
// PAGE 1: Figure 10 - Flowchart of the Proposed System (Main Flowchart)
// Covers: Use Case 001 (Login), Use Case 003 (Registration), Use Case 018 (Logout),
// and Role Dashboards (Pharmacist II, Pharmacist I, Barangay Health Worker)
// ============================================================================
function buildMainFlowchart() {
  const b = new DiagramBuilder("Figure 10 - Main Flowchart", "fig10");

  // Database cylinder at top-left (matching reference PDF Fig. 10)
  const dbCyl = b.dbCyl("Database", 120, 45, 52, 46);
  const dbIn = b.off("DB", 192, 52, 30, 28);
  const dbOut = b.off("DB", 131, 112, 30, 28);
  b.edge(dbIn, dbCyl, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(dbCyl, dbOut, "", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });

  // Start & Landing Page (Top Center)
  const start = b.term("Start", 325, 25, 70, 28);
  const landing = b.proc("Landing Page", 310, 70, 100, 32);
  const dbTop = b.off("DB", 345, 118, 30, 28);
  const hasAcc = b.dec("Does the user have an\naccount?", 305, 162, 110, 68);

  b.edge(start, landing);
  b.edge(landing, dbTop);
  b.edge(dbTop, hasAcc);

  // --- LEFT BRANCH: Use Case No.003 - REGISTRATION ---
  const regPage = b.proc("Register Page", 170, 180, 90, 32);
  const regInput = b.io("Input valid\ncredentials", 165, 228, 100, 36);
  const regValid = b.dec("Are the credentials\nvalid?", 165, 282, 100, 64);
  const regInvalid = b.io("Display Invalid\nCredentials", 52, 296, 92, 36);
  const regWait = b.proc("Wait for the Pharmacist II\nto approve the account", 155, 368, 120, 40);
  const regAppr = b.dec("Is the account\napproved?", 165, 426, 100, 64);
  const regPending = b.io("Display pending\naccount approval", 48, 440, 96, 36);
  const regSuccess = b.io("Account registered\nsuccessfully", 160, 512, 110, 36);
  const regDb = b.off("DB", 108, 516, 30, 28);

  b.edge(hasAcc, regPage, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(regPage, regInput);
  b.edge(regInput, regValid);
  b.edge(regValid, regInvalid, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(regInvalid, regInput, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 0,
    entryY: 0.5,
    points: [
      [98, 246],
    ],
  });
  b.edge(regValid, regWait, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });
  b.edge(regWait, regAppr);
  b.edge(regAppr, regPending, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(regPending, regWait, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 0,
    entryY: 0.5,
    points: [
      [96, 388],
    ],
  });
  b.edge(regAppr, regSuccess, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });
  b.edge(regSuccess, regDb, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });

  // --- RIGHT BRANCH: Use Case No.001 - LOGIN ---
  const loginPage = b.proc("Login Page", 455, 180, 86, 32);
  const c1Top = b.cir("1", 484, 232, 28);
  const loginInput = b.io("Input valid\nCredentials", 565, 178, 100, 36);
  const loginValid = b.dec("Are the credentials\nvalid?", 565, 236, 100, 64);
  const loginInvalid = b.io("Display Invalid\nCredentials", 700, 250, 96, 36);
  const checkRole = b.proc("Check User Role", 570, 322, 90, 30);

  b.edge(hasAcc, loginPage, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c1Top, loginPage, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(loginPage, loginInput, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(loginInput, loginValid);
  b.edge(loginValid, loginInvalid, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(loginInvalid, loginInput, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 1,
    entryY: 0.5,
    points: [
      [748, 196],
    ],
  });
  b.edge(loginValid, checkRole, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });

  // --- LOGOUT SUBFLOW (Bottom-Left: Use Case No.018 - LOGOUT) ---
  const c2Logout = b.cir("2", 185, 580, 28);
  const askLogout = b.dec("Are you sure you want to\nlog out?", 145, 628, 108, 68);
  const c1Logout = b.cir("1", 82, 648, 28);
  const termSess = b.proc("Terminate user's\nsession", 154, 718, 90, 32);
  const dbLogout = b.off("DB", 184, 768, 30, 28);
  const endNode = b.term("End", 164, 814, 70, 28);

  b.edge(c2Logout, askLogout);
  b.edge(askLogout, c1Logout, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(askLogout, termSess, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });
  b.edge(termSess, dbLogout);
  b.edge(dbLogout, endNode);

  // --- THREE ROLE DASHBOARD COLUMNS ---
  // Column helper that builds Activate Session -> Role Dashboard -> Vertical Spine -> Module items
  function buildDashboardColumn({ colX, roleTitle, items, checkRoleId }) {
    const actSess = b.proc("Activate User's\nSession", colX, 382, 92, 30);
    const dash = b.proc(roleTitle, colX, 426, 92, 32);

    b.edge(checkRoleId, actSess, "", {
      exitX: 0.5,
      exitY: 1,
      entryX: 0.5,
      entryY: 0,
      points: [
        [615, 366],
        [colX + 46, 366],
      ],
    });
    b.edge(actSess, dash);

    const spineX = colX - 16;
    const startY = 472;
    const rowGap = 40;

    items.forEach((item, idx) => {
      const y = startY + idx * rowGap;
      const modBox = b.proc(item.label, colX, y, 92, 28);
      // Connect Dashboard left side down spine to each module box left side
      b.edge(dash, modBox, "", {
        exitX: 0,
        exitY: 0.5,
        entryX: 0,
        entryY: 0.5,
        points: [
          [spineX, 442],
          [spineX, y + 14],
        ],
      });

      const connX = colX + 112;
      if (item.type === "circle") {
        const cir = b.cir(item.conn, connX, y, 28);
        b.edge(modBox, cir, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
      } else {
        const off = b.off(item.conn, connX, y, 30, 28);
        b.edge(modBox, off, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
      }
    });
  }

  // Column 1: Pharmacist II Dashboard (All 12 Admin/CHO Use Cases + Logout)
  buildDashboardColumn({
    colX: 310,
    roleTitle: "Pharmacist II\nDashboard",
    checkRoleId: checkRole,
    items: [
      { label: "User Management", conn: "A", type: "off" },
      { label: "Stock Return\nApproval", conn: "C", type: "off" },
      { label: "Expiration Watchlist", conn: "D", type: "off" },
      { label: "Medicine Dispensing", conn: "E", type: "off" },
      { label: "Medicine Request\nApproval", conn: "F", type: "off" },
      { label: "View Notification", conn: "G", type: "off" },
      { label: "Manage Supplier", conn: "H", type: "off" },
      { label: "Manage Stocks", conn: "I", type: "off" },
      { label: "Other Programs", conn: "J", type: "off" },
      { label: "View Forecast", conn: "K", type: "off" },
      { label: "View Report", conn: "L", type: "off" },
      { label: "System Activity Log", conn: "M", type: "off" },
      { label: "Logout", conn: "2", type: "circle" },
    ],
  });

  // Column 2: Pharmacist I Dashboard (10 CHO Use Cases + Logout, per Table 1)
  buildDashboardColumn({
    colX: 500,
    roleTitle: "Pharmacist I\nDashboard",
    checkRoleId: checkRole,
    items: [
      { label: "Stock Return\nApproval", conn: "C", type: "off" },
      { label: "Expiration Watchlist", conn: "D", type: "off" },
      { label: "Medicine Dispensing", conn: "E", type: "off" },
      { label: "Medicine Request\nApproval", conn: "F", type: "off" },
      { label: "View Notification", conn: "G", type: "off" },
      { label: "Manage Stocks", conn: "I", type: "off" },
      { label: "Other Programs", conn: "J", type: "off" },
      { label: "View Forecast", conn: "K", type: "off" },
      { label: "View Report", conn: "L", type: "off" },
      { label: "System Activity Log", conn: "M", type: "off" },
      { label: "Logout", conn: "2", type: "circle" },
    ],
  });

  // Column 3: Barangay Health Worker Dashboard (6 BHW Use Cases + Logout, per Table 1)
  buildDashboardColumn({
    colX: 690,
    roleTitle: "Barangay Health\nWorker Dashboard",
    checkRoleId: checkRole,
    items: [
      { label: "Stock Return", conn: "B", type: "off" },
      { label: "Medicine Dispensing", conn: "E", type: "off" },
      { label: "Medicine Request", conn: "O", type: "off" },
      { label: "View Notification", conn: "G", type: "off" },
      { label: "View Stock", conn: "N", type: "off" },
      { label: "View Report", conn: "L", type: "off" },
      { label: "Logout", conn: "2", type: "circle" },
    ],
  });

  return b;
}

// ============================================================================
// PAGE 2: Figure 11 - Continuation A (Use Case No.002 - USER MANAGEMENT)
// ============================================================================
function buildContinuationA() {
  const b = new DiagramBuilder("Figure 11 - Continuation A (User Management)", "fig11");

  const offA = b.off("A", 140, 56, 34, 32);
  const umProc = b.proc("User Management", 205, 52, 115, 40);
  const c4Top = b.cir("4", 248, 115, 28);
  const selRole = b.io("Select User Role", 355, 52, 120, 40);
  const db1 = b.off("DB", 505, 56, 34, 32);
  const retUsers = b.proc("Retrieve All Users", 570, 52, 115, 40);

  b.edge(offA, umProc, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c4Top, umProc, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(umProc, selRole, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(selRole, db1, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(db1, retUsers, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const hasUser = b.dec("Is there a user\naccount retrieved?", 570, 125, 115, 80);
  const noUser = b.io('Display "No user\nfound"', 715, 145, 110, 40);
  const c4NoUser = b.cir("4", 756, 90, 28);

  b.edge(retUsers, hasUser);
  b.edge(hasUser, noUser, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(noUser, c4NoUser, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });

  const dispList = b.proc("Display User List", 415, 185, 110, 40);
  const chooseAct = b.proc("Choose action", 415, 250, 110, 40);

  b.edge(hasUser, dispList, "Yes", {
    exitX: 0,
    exitY: 0.5,
    entryX: 1,
    entryY: 0.5,
    points: [
      [545, 165],
      [545, 205],
    ],
  });
  b.edge(dispList, chooseAct);

  // Branch 1: Add User (Left)
  const addUser = b.proc("Add User", 190, 340, 100, 38);
  const addInput = b.io("Input valid\ncredentials", 180, 405, 120, 42);
  const addInvalid = b.io("Display Invalid\nCredentials", 45, 405, 110, 42);
  const addValid = b.dec("Are the credentials\nvalid?", 180, 480, 120, 80);
  const addSucc = b.io("Account registered\nsuccessfully", 175, 595, 130, 42);
  const addDb = b.off("DB", 110, 600, 34, 32);

  b.edge(chooseAct, addUser, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [470, 315],
      [240, 315],
    ],
  });
  b.edge(addUser, addInput);
  b.edge(addInput, addValid);
  b.edge(addValid, addInvalid, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[100, 520]],
  });
  b.edge(addInvalid, addInput, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(addValid, addSucc, "Yes");
  b.edge(addSucc, addDb, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });

  // Branch 2: Edit User (Middle)
  const editUser = b.proc("Edit User", 385, 340, 100, 38);
  const editInput = b.io("Update user\ndetails", 375, 405, 120, 42);
  const editInvalid = b.io("Invalid\ninput\ndetails", 515, 400, 88, 48);
  const editCheck = b.dec("Check if all the details\nare correct", 370, 480, 130, 85);
  const editSave = b.dec("Save Edits", 375, 600, 120, 80);
  const editDb = b.off("DB", 418, 710, 34, 32);
  const editSucc = b.io("Show Edited\nSuccess Message", 370, 765, 130, 42);
  const c4Edit = b.cir("4", 421, 830, 28);

  b.edge(chooseAct, editUser, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [470, 315],
      [435, 315],
    ],
  });
  b.edge(editUser, editInput);
  b.edge(editInput, editCheck);
  b.edge(editCheck, editInvalid, "No", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[559, 522]],
  });
  b.edge(editInvalid, editInput, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(editCheck, editSave, "Yes");
  b.edge(editSave, editUser, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [340, 640],
      [340, 359],
    ],
  });
  b.edge(editSave, editDb, "Yes");
  b.edge(editDb, editSucc);
  b.edge(editSucc, c4Edit);

  // Branch 3: Deactivate User (Right)
  const deactUser = b.proc("Deactivate User", 650, 340, 100, 38);
  const deactAsk = b.dec("Do you want to\ndeactivate the account?", 635, 410, 130, 90);
  const c4DeactNo = b.cir("4", 790, 441, 28);
  const deactUpd = b.proc("Update Status", 650, 535, 100, 38);
  const deactRem = b.proc("Remove Account from\naccessing the system", 635, 600, 130, 42);
  const deactDb = b.off("DB", 683, 670, 34, 32);
  const deactSucc = b.io("Show account deactivated\nsuccessfully", 630, 730, 140, 42);
  const c4DeactYes = b.cir("4", 686, 798, 28);

  b.edge(chooseAct, deactUser, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [470, 315],
      [700, 315],
    ],
  });
  b.edge(deactUser, deactAsk);
  b.edge(deactAsk, c4DeactNo, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(deactAsk, deactUpd, "Yes");
  b.edge(deactUpd, deactRem);
  b.edge(deactRem, deactDb);
  b.edge(deactDb, deactSucc);
  b.edge(deactSucc, c4DeactYes);

  return b;
}

// ============================================================================
// PAGE 3: Figure 12 - Continuation B (Use Case No.004 - STOCK RETURN)
// Aligned with Table 1 Use Case No.004 & PRDS Stock Returns Module
// ============================================================================
function buildContinuationB() {
  const b = new DiagramBuilder("Figure 12 - Continuation B (Stock Return)", "fig12");

  const offB = b.off("B", 160, 56, 34, 32);
  const srMod = b.proc("Stock Return", 230, 52, 115, 40);
  const c5Top = b.cir("5", 273, 118, 28);
  const db1 = b.off("DB", 380, 56, 34, 32);
  const dispStock = b.io("Display health center\nmedicine batches & returns", 445, 50, 160, 44);
  const checkInv = b.proc("Check local medicine batch\nquantities & expiry dates", 640, 50, 150, 44);

  b.edge(offB, srMod, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c5Top, srMod, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(srMod, db1, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(db1, dispStock, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(dispStock, checkInv, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const wantReturn = b.dec("Do you want to\nreturn stock to CHO?", 650, 130, 130, 84);
  const c5No = b.cir("5", 805, 158, 28);

  b.edge(checkInv, wantReturn);
  b.edge(wantReturn, c5No, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const inputDetails = b.io(
    "Select medicine batch, lot number,\nquantity, and return reason\n(Excess, Damaged, Recalled, Near-Expiry)",
    585,
    250,
    240,
    60
  );
  const validQty = b.dec(
    "Is quantity within\navailable stock & valid?",
    640,
    345,
    150,
    90
  );
  const invalidMsg = b.io("Display invalid return\ndetails message", 425, 368, 150, 44);

  b.edge(wantReturn, inputDetails, "Yes");
  b.edge(inputDetails, validQty);
  b.edge(validQty, invalidMsg, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(invalidMsg, inputDetails, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 0,
    entryY: 0.5,
    points: [[500, 280]],
  });

  const deductLocal = b.proc(
    "Generate Return ID & deduct\nreturned quantity from local stock",
    625,
    475,
    180,
    46
  );
  const db2 = b.off("DB", 698, 550, 34, 32);
  const notifyCho = b.proc(
    "Submit return request & notify\nPharmacist II and Pharmacist I at CHO",
    615,
    610,
    200,
    46
  );

  b.edge(validQty, deductLocal, "Yes");
  b.edge(deductLocal, db2);
  b.edge(db2, notifyCho);

  const dispProg = b.io("Display progress status\nfor the stock return", 385, 610, 165, 46);
  const waitAppr = b.proc("Wait for Pharmacist\napproval and verification", 170, 610, 155, 46);
  const isApproved = b.dec("Is the stock return\napproved by CHO?", 392, 700, 150, 90);
  const updStatus = b.proc("Update return status to\nConfirmed in inventory ledger", 625, 722, 175, 46);
  const db3 = b.off("DB", 695, 800, 34, 32);
  const c5End = b.cir("5", 698, 860, 28);

  b.edge(notifyCho, dispProg, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(dispProg, isApproved);
  b.edge(isApproved, waitAppr, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[247, 745]],
  });
  b.edge(waitAppr, dispProg, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(isApproved, updStatus, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(updStatus, db3);
  b.edge(db3, c5End);

  return b;
}

// ============================================================================
// PAGE 4: Figure 13 - Continuation C (Use Case No.005 - STOCK RETURN APPROVAL)
// Aligned with Table 1 Use Case No.005 & PRDS Stock Return Approval
// ============================================================================
function buildContinuationC() {
  const b = new DiagramBuilder("Figure 13 - Continuation C (Stock Return Approval)", "fig13");

  const offC = b.off("C", 408, 40, 34, 32);
  const sraMod = b.proc("Stock Return\nApproval", 365, 95, 120, 40);
  const c7Top = b.cir("6", 535, 101, 28);
  const db1 = b.off("DB", 408, 160, 34, 32);
  const retReq = b.proc("Retrieve data for\nstock return requests", 360, 215, 130, 42);

  b.edge(offC, sraMod);
  b.edge(c7Top, sraMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(sraMod, db1);
  b.edge(db1, retReq);

  const hasReq = b.dec("Is there any stock\nreturn request?", 355, 285, 140, 90);
  const noReq = b.io("Display no request\nas of the moment", 545, 308, 140, 44);
  const c7No = b.cir("6", 725, 316, 28);

  b.edge(retReq, hasReq);
  b.edge(hasReq, noReq, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(noReq, c7No, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const evalReq = b.proc(
    "Review batch lot number, quantity,\nexpiration date, and return reason",
    335,
    405,
    180,
    44
  );
  const isValid = b.dec("Approve or deny the\nstock return request?", 355, 480, 140, 90);
  const denyReq = b.io("Deny / cancel return\nrequest & notify BHW", 145, 503, 155, 44);

  b.edge(hasReq, evalReq, "Yes");
  b.edge(evalReq, isValid);
  b.edge(isValid, denyReq, "Deny", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });

  const apprReq = b.proc(
    "Approve & confirm stock return and\nre-integrate batch into CHO inventory",
    330,
    605,
    190,
    46
  );
  const notifyReq = b.proc("Notify the requesting\nBarangay Health Worker", 355, 680, 140, 42);
  const recAudit = b.proc(
    "Record administrative decision\nin immutable audit trail",
    345,
    750,
    160,
    42
  );
  const db2 = b.off("DB", 408, 820, 34, 32);
  const c7End = b.cir("6", 411, 880, 28);

  b.edge(isValid, apprReq, "Approve");
  b.edge(apprReq, notifyReq);
  b.edge(notifyReq, recAudit);
  b.edge(denyReq, recAudit, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0,
    entryY: 0.5,
    points: [[222, 771]],
  });
  b.edge(recAudit, db2);
  b.edge(db2, c7End);

  return b;
}

// ============================================================================
// PAGE 5: Figure 14 - Continuation D (Use Case No.006 - EXPIRATION WATCHLIST)
// ============================================================================
function buildContinuationD() {
  const b = new DiagramBuilder("Figure 14 - Continuation D (Expiration Watchlist)", "fig14");

  const offD = b.off("D", 408, 50, 34, 32);
  const ewMod = b.proc("Expiration Watchlist", 360, 110, 130, 40);
  const c7Top = b.cir("7", 545, 116, 28);
  const db1 = b.off("DB", 408, 180, 34, 32);
  const retInv = b.proc("Retrieve all medicine\ninventory status", 355, 240, 140, 42);
  const dispMed = b.io("Display all medicines with their\nexpiration dates", 330, 315, 190, 46);
  const filtNear = b.proc("Filter all medicine status based on\nnear-expiry medicines", 335, 395, 180, 44);
  const selMed = b.io("Select a\nmedicine", 375, 470, 100, 42);
  const askPrio = b.dec("Do you want to add the\nmedicine to the priority list?", 345, 545, 160, 100);
  const c7No = b.cir("7", 555, 581, 28);
  const labelPrio = b.proc("Label the selected\nmedicine as priority to\ndispense", 155, 570, 140, 50);
  const db2 = b.off("DB", 208, 655, 34, 32);
  const c7End = b.cir("7", 211, 720, 28);

  b.edge(offD, ewMod);
  b.edge(c7Top, ewMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(ewMod, db1);
  b.edge(db1, retInv);
  b.edge(retInv, dispMed);
  b.edge(dispMed, filtNear);
  b.edge(filtNear, selMed);
  b.edge(selMed, askPrio);
  b.edge(askPrio, c7No, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(askPrio, labelPrio, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(labelPrio, db2);
  b.edge(db2, c7End);

  return b;
}

// ============================================================================
// PAGE 6: Figure 15 - Continuation E (Use Case No.007 - MEDICINE DISPENSING)
// ============================================================================
function buildContinuationE() {
  const b = new DiagramBuilder("Figure 15 - Continuation E (Medicine Dispensing)", "fig15");

  const offE = b.off("E", 170, 52, 34, 32);
  const mdMod = b.proc("Medicine Dispensing", 240, 48, 125, 40);
  const c9 = b.cir("9", 185, 120, 28);
  const c8Top = b.cir("8", 255, 120, 28);
  const off1 = b.off("1", 325, 120, 32, 30);

  const db1 = b.off("DB", 400, 52, 34, 32);
  const retRec = b.proc(
    "Retrieve the information for all records of the\npast patients and medicines",
    470,
    46,
    220,
    44
  );
  const enterPat = b.io("Enter patient's\ninformation", 670, 120, 130, 44);
  const checkRes = b.dec("Check if the patient is a\nresident of City of Naga", 655, 200, 160, 88);

  b.edge(offE, mdMod, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c9, mdMod, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 0.25,
    entryY: 1,
    points: [
      [199, 105],
      [271, 105],
    ],
  });
  b.edge(c8Top, mdMod, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(off1, mdMod, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 0.75,
    entryY: 1,
    points: [
      [341, 105],
      [334, 105],
    ],
  });
  b.edge(mdMod, db1, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(db1, retRec, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(retRec, enterPat, "", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 0,
    points: [[735, 68]],
  });
  b.edge(enterPat, checkRes);

  const fetchPat = b.proc("Fetch patient\nrecord from\ndatabase", 525, 214, 95, 60);
  const existPat = b.dec(
    "Does the patient already exist in the\ndatabase and have last month medicine\ndispensed?",
    315,
    194,
    180,
    100
  );
  const dispHist = b.io("Display the history\ndispensed of the patient", 330, 330, 150, 44);
  const dontDisp = b.proc("Don't dispense\nmedicine", 355, 410, 100, 44);
  const c8Mid = b.cir("8", 500, 418, 28);

  b.edge(checkRes, fetchPat, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(checkRes, dontDisp, "No", {
    exitX: 0.5,
    exitY: 1,
    entryX: 1,
    entryY: 0.5,
    points: [
      [735, 310],
      [510, 310],
      [510, 432],
    ],
  });
  b.edge(fetchPat, existPat, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(existPat, dispHist, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });
  b.edge(dispHist, dontDisp);
  b.edge(dontDisp, c8Mid, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const needPresc = b.dec("Does the medicine\nneed a prescription?", 145, 204, 140, 80);
  const validPresc = b.dec(
    "Is the patient's prescription\nvalid or legitimate?",
    135,
    320,
    160,
    88
  );
  const searchMed = b.io("Search the medicine in the\nsearch bar", 140, 440, 150, 44);
  const checkStock = b.proc("Check the stock\nof the medicine", 160, 515, 110, 42);

  b.edge(existPat, needPresc, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(needPresc, validPresc, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });
  b.edge(needPresc, searchMed, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [110, 244],
      [110, 462],
    ],
  });
  b.edge(validPresc, dontDisp, "No", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [315, 364],
      [315, 432],
    ],
  });
  b.edge(validPresc, searchMed, "Yes");
  b.edge(searchMed, checkStock);

  const isAvail = b.dec("Is the medicine available?", 330, 491, 150, 90);
  const c9Mid = b.cir("9", 495, 470, 28);
  const dispMed = b.io("Dispense the\nmedicine", 535, 515, 110, 42);
  const enterDet = b.proc("Enter the details\nof the dispensing", 675, 515, 110, 42);
  const autoAdj = b.proc("The system\nautomatically adjusts\nthe inventory stock", 675, 430, 110, 48);
  const recDisp = b.proc(
    "The system records\nthe dispensing to add\nfor the consumption\ndata",
    670,
    340,
    120,
    56
  );

  b.edge(checkStock, isAvail, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c9Mid, isAvail, "", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 0,
    points: [[405, 484]],
  });
  b.edge(isAvail, dispMed, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(dispMed, enterDet, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(enterDet, autoAdj, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(autoAdj, recDisp, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(recDisp, c8Mid, "", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 0,
    points: [[514, 368]],
  });

  const isPharm = b.dec("Is the user a\nPharmacist?", 235, 615, 140, 88);
  const offO = b.off("O", 435, 643, 34, 32);
  const alertSys = b.proc("Alert the system for\nthe out-of-stock\nmedicine", 250, 735, 110, 48);
  const db2 = b.off("DB", 205, 810, 34, 32);
  const c8Bot = b.cir("8", 135, 812, 28);

  b.edge(isAvail, isPharm, "No", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [405, 595],
      [305, 595],
    ],
  });
  b.edge(isPharm, offO, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(isPharm, alertSys, "Yes", { exitX: 0.5, exitY: 1, entryX: 0.5, entryY: 0 });
  b.edge(alertSys, db2, "", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 0,
    points: [[222, 759]],
  });
  b.edge(db2, c8Bot, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });

  return b;
}

// ============================================================================
// PAGE 7: Figure 16 - Continuation F (Use Case No.009 - MEDICINE REQUEST APPROVAL)
// ============================================================================
function buildContinuationF() {
  const b = new DiagramBuilder("Figure 16 - Continuation F (Medicine Request Approval)", "fig16");

  const offF = b.off("F", 408, 40, 34, 32);
  const mraMod = b.proc("Medicine Request\nApproval", 365, 95, 120, 40);
  const c10Top = b.cir("10", 535, 101, 28);
  const db1 = b.off("DB", 408, 160, 34, 32);
  const retAppr = b.proc("Retrieve all approval\ndata from the database", 355, 215, 140, 44);

  b.edge(offF, mraMod);
  b.edge(c10Top, mraMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(mraMod, db1);
  b.edge(db1, retAppr);

  const hasReq = b.dec("Is there any medicine\nrequest?", 355, 290, 140, 90);
  const noReq = b.io("Display no request\nas of the moment", 545, 313, 140, 44);
  const c10No = b.cir("10", 725, 321, 28);

  const dispList = b.io("Display all list\nof medicine requests", 160, 313, 145, 44);
  const selReq = b.proc("Select a medicine request", 160, 465, 145, 42);
  const checkStock = b.dec(
    "Check the Central Inventory\nStock if it has enough medicine\nto cater the request",
    330,
    436,
    190,
    100
  );
  const outStock = b.io("Display out of\nstock medicine", 565, 464, 135, 44);
  const c10Out = b.cir("10", 735, 472, 28);

  b.edge(retAppr, hasReq);
  b.edge(hasReq, noReq, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(noReq, c10No, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(hasReq, dispList, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(dispList, selReq);
  b.edge(selReq, checkStock, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(checkStock, outStock, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(outStock, c10Out, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const prepMed = b.proc("Prepare & allocate\nthe medicine batches", 365, 570, 120, 40);
  const enterMed = b.io("Enter the medicines\nthat will be released", 350, 635, 150, 44);
  const dispMed = b.proc("Release the\nmedicine", 370, 705, 110, 40);
  const dispProg = b.io("Display the\nrelease progress", 525, 703, 140, 44);
  const waitProg = b.proc("Wait for the\nprogress", 705, 705, 95, 40);
  const isComp = b.dec("Is the release\ncompleted?", 535, 780, 120, 80);
  const recDisp = b.proc("Record the\nreleased request", 370, 800, 110, 40);
  const updStock = b.proc("Update stock\nlevels", 230, 800, 100, 40);
  const db2 = b.off("DB", 155, 804, 34, 32);
  const c10End = b.cir("10", 158, 735, 28);

  b.edge(checkStock, prepMed, "Yes");
  b.edge(prepMed, enterMed);
  b.edge(enterMed, dispMed);
  b.edge(dispMed, dispProg, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(dispProg, isComp);
  b.edge(isComp, waitProg, "No", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[752, 820]],
  });
  b.edge(waitProg, dispProg, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(isComp, recDisp, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(recDisp, updStock, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(updStock, db2, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(db2, c10End, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });

  return b;
}

// ============================================================================
// PAGE 8: Figure 17 - Continuation G (Use Case No.010 - VIEW NOTIFICATION)
// ============================================================================
function buildContinuationG() {
  const b = new DiagramBuilder("Figure 17 - Continuation G (View Notification)", "fig17");

  const offG = b.off("G", 408, 45, 34, 32);
  const vnMod = b.proc("View Notification", 365, 105, 120, 40);
  const c11Top = b.cir("11", 545, 111, 28);
  const db1 = b.off("DB", 408, 170, 34, 32);
  const retNotif = b.proc("Retrieve all\nnotifications", 375, 230, 100, 42);
  const dispNotif = b.io("Display All Notifications", 335, 300, 180, 44);
  const filtNotif = b.proc(
    "Filter notifications based on\ncategorization (e.g. Low stock alert,\npending request, account approval)",
    325,
    375,
    200,
    48
  );
  const selNotif = b.io("Select Notification", 355, 455, 140, 42);
  const askExp = b.dec("Do you want to\nexpand notification\ndetails?", 350, 530, 150, 100);
  const c11No = b.cir("11", 555, 566, 28);
  const viewMore = b.io("View more\nnotification details", 170, 558, 140, 44);
  const askClose = b.dec("Close\nnotification?", 240, 650, 110, 80);
  const c11Close = b.cir("11", 405, 676, 28);

  b.edge(offG, vnMod);
  b.edge(c11Top, vnMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(vnMod, db1);
  b.edge(db1, retNotif);
  b.edge(retNotif, dispNotif);
  b.edge(dispNotif, filtNotif);
  b.edge(filtNotif, selNotif);
  b.edge(selNotif, askExp);
  b.edge(askExp, c11No, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(askExp, viewMore, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(viewMore, askClose, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [240, 625],
      [295, 625],
    ],
  });
  b.edge(askClose, viewMore, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [135, 690],
      [135, 580],
    ],
  });
  b.edge(askClose, c11Close, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  return b;
}

// ============================================================================
// PAGE 9: Figure 18 - Continuation H (Use Case No.014 - MANAGE SUPPLIER)
// ============================================================================
function buildContinuationH() {
  const b = new DiagramBuilder("Figure 18 - Continuation H (Manage Supplier)", "fig18");

  const offH = b.off("H", 205, 56, 34, 32);
  const msMod = b.proc("Manage Supplier", 275, 52, 115, 40);
  const c12Top = b.cir("12", 318, 115, 28);
  const db1 = b.off("DB", 425, 56, 34, 32);
  const retSupp = b.proc("Retrieve All Suppliers", 495, 52, 120, 40);

  b.edge(offH, msMod, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c12Top, msMod, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(msMod, db1, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(db1, retSupp, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  const hasSupp = b.dec("Is there a supplier\nrecord retrieved?", 565, 125, 115, 80);
  const noSupp = b.io('Display "No supplier\nretrieved"', 715, 145, 115, 40);
  const c12No = b.cir("12", 758, 90, 28);

  b.edge(retSupp, hasSupp, "", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 0,
    points: [[622, 72]],
  });
  b.edge(hasSupp, noSupp, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(noSupp, c12No, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });

  const dispList = b.proc("Display Supplier List", 415, 145, 115, 40);
  const chooseAct = b.proc("Choose action", 415, 225, 115, 40);

  b.edge(hasSupp, dispList, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(dispList, chooseAct);

  // Branch 1: Add Supplier (Left)
  const addSupp = b.proc("Add Supplier", 190, 325, 100, 38);
  const addInput = b.io("Input valid\nsupplier details", 180, 390, 120, 42);
  const addInvalid = b.io("Display Invalid\nDetails", 45, 390, 110, 42);
  const addValid = b.dec("Are the details\nvalid?", 180, 465, 120, 80);
  const addSucc = b.io("Supplier Added\nSuccessfully", 175, 580, 130, 42);
  const addDb = b.off("DB", 110, 585, 34, 32);

  b.edge(chooseAct, addSupp, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [472, 295],
      [240, 295],
    ],
  });
  b.edge(addSupp, addInput);
  b.edge(addInput, addValid);
  b.edge(addValid, addInvalid, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[100, 505]],
  });
  b.edge(addInvalid, addInput, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(addValid, addSucc, "Yes");
  b.edge(addSucc, addDb, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });

  // Branch 2: Edit Supplier (Middle)
  const editSupp = b.proc("Edit Supplier", 385, 325, 100, 38);
  const editInput = b.io("Update supplier\ndetails", 375, 390, 120, 42);
  const editInvalid = b.io("Invalid\ninput\ndetails", 515, 385, 88, 48);
  const editCheck = b.dec("Check if all the details\nare correct", 370, 465, 130, 85);
  const editSave = b.dec("Save Edits", 375, 585, 120, 80);
  const editDb = b.off("DB", 418, 695, 34, 32);
  const editSucc = b.io("Show Edited\nSuccess Message", 370, 750, 130, 42);
  const c12Edit = b.cir("12", 421, 815, 28);

  b.edge(chooseAct, editSupp, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [472, 295],
      [435, 295],
    ],
  });
  b.edge(editSupp, editInput);
  b.edge(editInput, editCheck);
  b.edge(editCheck, editInvalid, "No", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[559, 507]],
  });
  b.edge(editInvalid, editInput, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(editCheck, editSave, "Yes");
  b.edge(editSave, editSupp, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [340, 625],
      [340, 344],
    ],
  });
  b.edge(editSave, editDb, "Yes");
  b.edge(editDb, editSucc);
  b.edge(editSucc, c12Edit);

  // Branch 3: Deactivate Supplier (Right)
  const deactSupp = b.proc("Deactivate Supplier", 650, 325, 105, 38);
  const deactAsk = b.dec("Do you want to\ndeactivate the supplier?", 635, 395, 130, 90);
  const c12DeactNo = b.cir("12", 790, 426, 28);
  const deactUpd = b.proc("Update Status", 650, 520, 100, 38);
  const deactHide = b.proc("Hide the supplier details from\nthe active list of suppliers", 630, 585, 140, 42);
  const deactDb = b.off("DB", 683, 655, 34, 32);
  const deactSucc = b.io("Show supplier\ndeactivated successfully", 630, 715, 140, 42);
  const c12DeactYes = b.cir("12", 686, 783, 28);

  b.edge(chooseAct, deactSupp, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [472, 295],
      [702, 295],
    ],
  });
  b.edge(deactSupp, deactAsk);
  b.edge(deactAsk, c12DeactNo, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(deactAsk, deactUpd, "Yes");
  b.edge(deactUpd, deactHide);
  b.edge(deactHide, deactDb);
  b.edge(deactDb, deactSucc);
  b.edge(deactSucc, c12DeactYes);

  return b;
}

// ============================================================================
// PAGE 10: Figure 19 - Continuation I (Use Case No.011 - MANAGE STOCKS)
// ============================================================================
function buildContinuationI() {
  const b = new DiagramBuilder("Figure 19 - Continuation I (Manage Stocks)", "fig19");

  const offI = b.off("I", 170, 56, 34, 32);
  const msMod = b.proc("Manage Stocks", 240, 52, 115, 40);
  const c13Top = b.cir("13", 283, 115, 28);
  const db1 = b.off("DB", 390, 56, 34, 32);
  const retMed = b.proc("Retrieve All\nMedicines", 460, 52, 115, 40);
  const dispMed = b.proc("Display All Medicines", 460, 130, 115, 40);
  const chooseAct = b.proc("Choose action", 460, 205, 115, 40);

  b.edge(offI, msMod, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(c13Top, msMod, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(msMod, db1, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(db1, retMed, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(retMed, dispMed);
  b.edge(dispMed, chooseAct);

  // Branch 1: Add Medicine (Left)
  const addMed = b.proc("Add Medicine", 210, 300, 100, 38);
  const enterDet = b.io(
    "Enter Medicine Details\n(e.g. Generic Name, Brand\nName, Unit of Measure, Lot\nNumber, Expiration, Unit Cost,\nSource of Stocks)",
    165,
    365,
    190,
    80
  );
  const dispInv = b.io("Display Invalid\ndetails", 70, 480, 110, 42);
  const checkDet = b.dec("Are the entered details\ncorrect?", 195, 535, 130, 85);
  const medAdded = b.io("Medicine added\nsuccessfully", 195, 650, 130, 42);
  const addDb = b.off("DB", 125, 655, 34, 32);

  b.edge(chooseAct, addMed, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [517, 270],
      [260, 270],
    ],
  });
  b.edge(addMed, enterDet);
  b.edge(enterDet, checkDet);
  b.edge(checkDet, dispInv, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[125, 577]],
  });
  b.edge(dispInv, enterDet, "", {
    exitX: 0.5,
    exitY: 0,
    entryX: 0,
    entryY: 0.5,
    points: [[125, 405]],
  });
  b.edge(checkDet, medAdded, "Yes");
  b.edge(medAdded, addDb, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });

  // Branch 2: Edit Medicine (Middle)
  const editMed = b.proc("Edit Medicine", 405, 300, 100, 38);
  const updDet = b.io("Update Medicine\nDetails", 395, 365, 120, 42);
  const invDet = b.io("Invalid\ninput\ndetails", 535, 360, 88, 48);
  const checkEdit = b.dec("Check if all the details\nare correct", 390, 440, 130, 85);
  const saveEdit = b.dec("Save Edits", 395, 560, 120, 80);
  const editDb = b.off("DB", 438, 670, 34, 32);
  const editSucc = b.io("Show Edited\nSuccess Message", 390, 725, 130, 42);
  const c13Edit = b.cir("13", 441, 790, 28);

  b.edge(chooseAct, editMed, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [517, 270],
      [455, 270],
    ],
  });
  b.edge(editMed, updDet);
  b.edge(updDet, checkEdit);
  b.edge(checkEdit, invDet, "No", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[579, 482]],
  });
  b.edge(invDet, updDet, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(checkEdit, saveEdit, "Yes");
  b.edge(saveEdit, editMed, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [365, 600],
      [365, 319],
    ],
  });
  b.edge(saveEdit, editDb, "Yes");
  b.edge(editDb, editSucc);
  b.edge(editSucc, c13Edit);

  // Branch 3: Remove / Adjust Medicine (Right)
  const remMed = b.proc("Remove Medicine", 665, 300, 100, 38);
  const askRem = b.dec("Do you want to\nremove medicine?", 650, 370, 130, 90);
  const c13RemNo = b.cir("13", 805, 401, 28);
  const updStat = b.proc("Update Status", 665, 495, 100, 38);
  const remDbProc = b.proc("Remove the medicine in the\ndatabase", 645, 560, 140, 42);
  const remDb = b.off("DB", 698, 630, 34, 32);
  const remSucc = b.io("Show removed success\nmessage", 645, 690, 140, 42);
  const c13RemYes = b.cir("13", 701, 758, 28);

  b.edge(chooseAct, remMed, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [517, 270],
      [715, 270],
    ],
  });
  b.edge(remMed, askRem);
  b.edge(askRem, c13RemNo, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(askRem, updStat, "Yes");
  b.edge(updStat, remDbProc);
  b.edge(remDbProc, remDb);
  b.edge(remDb, remSucc);
  b.edge(remSucc, c13RemYes);

  return b;
}

// ============================================================================
// PAGE 11: Figure 20 - Continuation J (Use Case No.013 - OTHER PROGRAMS)
// ============================================================================
function buildContinuationJ() {
  const b = new DiagramBuilder("Figure 20 - Continuation J (Other Programs)", "fig20");

  const offJ = b.off("J", 423, 45, 34, 32);
  const opMod = b.proc("Other Programs", 380, 105, 120, 40);
  const c13Top = b.cir("13", 315, 111, 28);
  const db1 = b.off("DB", 423, 170, 34, 32);
  const retProg = b.proc("Retrieve all\nprograms that have\nbeen created", 380, 230, 120, 48);
  const dispProg = b.io("Display all programs", 365, 305, 150, 42);

  b.edge(offJ, opMod);
  b.edge(c13Top, opMod, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(opMod, db1);
  b.edge(db1, retProg);
  b.edge(retProg, dispProg);

  const askAdd = b.dec("Do you want to add new\nprogram?", 360, 375, 160, 90);
  const askEdit = b.dec("Do you want to edit existing\nprogram?", 565, 375, 165, 90);
  const c13No = b.cir("13", 765, 406, 28);

  const enterDet = b.io("Enter program\ndetails", 205, 399, 120, 42);
  const dispInv = b.io("Display invalid\nprogram details", 55, 399, 115, 42);
  const checkDet = b.dec("Are the details\ncorrect?", 205, 480, 120, 85);
  const prepBulk = b.proc("Prepare bulk\nmedicine allocation\nfor the program", 205, 600, 120, 52);
  const showProg = b.io("Show progress\nfor the program", 200, 680, 130, 44);
  const askDone = b.dec("Is the program done?", 200, 755, 130, 85);
  const trackMed = b.proc(
    "Track the medicines that are used for the\nprogram and the medicines\nreturned from the program",
    375,
    771,
    210,
    54
  );
  const updDb = b.proc("Update the\ndatabase", 430, 690, 100, 42);
  const db2 = b.off("DB", 463, 630, 34, 32);
  const c13End = b.cir("13", 466, 575, 28);

  b.edge(dispProg, askAdd);
  b.edge(askAdd, askEdit, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(askEdit, c13No, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(askEdit, enterDet, "Yes", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [647, 480],
      [345, 480],
      [345, 380],
      [265, 380],
    ],
  });
  b.edge(askAdd, enterDet, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(enterDet, checkDet);
  b.edge(checkDet, dispInv, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[112, 522]],
  });
  b.edge(dispInv, enterDet, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(checkDet, prepBulk, "Yes");
  b.edge(prepBulk, showProg);
  b.edge(showProg, askDone);
  b.edge(askDone, showProg, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [165, 797],
      [165, 702],
    ],
  });
  b.edge(askDone, trackMed, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(trackMed, updDb);
  b.edge(updDb, db2);
  b.edge(db2, c13End);

  return b;
}

// ============================================================================
// PAGE 12: Figure 21 - Continuation K (Use Case No.015 - VIEW FORECAST)
// ============================================================================
function buildContinuationK() {
  const b = new DiagramBuilder("Figure 21 - Continuation K (View Forecast)", "fig21");

  const offK = b.off("K", 408, 45, 34, 32);
  const vfMod = b.proc("View Forecast", 365, 105, 120, 40);
  const c14Top = b.cir("14", 535, 111, 28);
  const db1 = b.off("DB", 408, 170, 34, 32);
  const retData = b.proc("Retrieve Analytics\nData", 365, 225, 120, 42);
  const isAvail = b.dec("Is the Data\navailable?", 360, 295, 130, 85);
  const noData = b.io('Display "No data\navailable"', 535, 316, 130, 42);
  const c14No = b.cir("14", 700, 323, 28);

  const dispDash = b.io("Display Analytics\nDashboard", 350, 415, 150, 46);
  const dispCho = b.io(
    "Display historical\nconsumption of\nCity Health Office",
    200,
    505,
    150,
    54
  );
  const dispBrgy = b.io(
    "Display historical\nconsumption of\neach barangay of\nCity of Naga",
    500,
    505,
    150,
    54
  );

  const askFilt = b.dec("Apply Filters?", 365, 600, 120, 80);
  const c14NoFilt = b.cir("14", 525, 626, 28);
  const selType = b.proc("Select filtering\ntype", 370, 710, 110, 40);
  const filtBox = b.procLeft(
    "• Medicine Details (e.g., Medicine Type, Fast-Moving, Slow-Moving)\n• Stock Health (e.g., Near Expiry, Expired, Low Stock, Stock Waste)\n• Forecast Horizon (e.g., 3 Months, 6 Months, 12 Months)",
    260,
    780,
    330,
    80
  );
  const c14End = b.cir("14", 635, 806, 28);

  b.edge(offK, vfMod);
  b.edge(c14Top, vfMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(vfMod, db1);
  b.edge(db1, retData);
  b.edge(retData, isAvail);
  b.edge(isAvail, noData, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(noData, c14No, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(isAvail, dispDash, "Yes");
  b.edge(dispDash, dispCho, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [425, 480],
      [275, 480],
    ],
  });
  b.edge(dispDash, dispBrgy, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [425, 480],
      [575, 480],
    ],
  });
  b.edge(dispCho, askFilt, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [275, 580],
      [425, 580],
    ],
  });
  b.edge(dispBrgy, askFilt, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [575, 580],
      [425, 580],
    ],
  });
  b.edge(askFilt, c14NoFilt, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(askFilt, selType, "Yes");
  b.edge(selType, filtBox);
  b.edge(filtBox, c14End, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  return b;
}

// ============================================================================
// PAGE 13: Figure 22 - Continuation L (Use Case No.016 - VIEW REPORT)
// ============================================================================
function buildContinuationL() {
  const b = new DiagramBuilder("Figure 22 - Continuation L (View Report)", "fig22");

  const offL = b.off("L", 160, 56, 34, 32);
  const vrMod = b.proc("View Report", 230, 52, 110, 40);
  const db1 = b.off("DB", 380, 56, 34, 32);
  const dispMenu = b.io("Display menu of\nreport types", 450, 50, 140, 44);
  const chooseType = b.proc("Choose report\ntypes", 630, 48, 110, 48);
  const repTypes = b.proc(
    "Report Types (e.g., Inventory\nSummary, Dispensing Logs, or\nStock Return History).",
    595,
    140,
    180,
    50
  );

  b.edge(offL, vrMod, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(vrMod, db1, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(db1, dispMenu, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(dispMenu, chooseType, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(chooseType, repTypes);

  const askFilt = b.dec("Apply Filters?", 420, 120, 125, 90);
  const c14Left = b.cir("14", 271, 151, 28);
  const hasData = b.dec("Does the selected filter\ncontain data?", 412, 265, 140, 95);
  const c14Right = b.cir("14", 595, 298, 28);
  const queryDb = b.proc(
    "The system queries the\ndatabase based on the\nselected filters",
    412,
    405,
    140,
    50
  );
  const db2 = b.off("DB", 465, 485, 34, 32);
  const aggData = b.proc(
    "The system aggregates the\ndata (e.g., calculates total\nquantities dispensed or total\nstock remaining).",
    402,
    545,
    160,
    60
  );
  const prevData = b.io("Preview the data", 225, 553, 135, 44);
  const askExp = b.dec("Export or View Only?", 225, 650, 135, 95);
  const dlFile = b.proc(
    "The system downloads the\nfile and logs the report\ngeneration event.",
    405,
    672,
    155,
    50
  );
  const c14Bot = b.cir("14", 595, 683, 28);

  b.edge(repTypes, askFilt, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(askFilt, c14Left, "No", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(c14Left, vrMod, "", { exitX: 0.5, exitY: 0, entryX: 0.5, entryY: 1 });
  b.edge(askFilt, hasData, "Yes");
  b.edge(hasData, c14Right, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(hasData, queryDb, "Yes");
  b.edge(queryDb, db2);
  b.edge(db2, aggData);
  b.edge(aggData, prevData, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(prevData, askExp);
  b.edge(askExp, prevData, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [185, 697],
      [185, 575],
    ],
  });
  b.edge(askExp, dlFile, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(dlFile, c14Bot, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  return b;
}

// ============================================================================
// PAGE 14: Figure 23 - Continuation M (Use Case No.017 - SYSTEM ACTIVITY LOG)
// Aligned with Table 1 Use Case No.017 (Pharmacist II and Pharmacist I)
// ============================================================================
function buildContinuationM() {
  const b = new DiagramBuilder("Figure 23 - Continuation M (System Activity Log)", "fig23");

  const offM = b.off("M", 408, 50, 34, 32);
  const salMod = b.proc("System Activity Log", 360, 110, 130, 40);
  const c15Top = b.cir("15", 545, 116, 28);
  const db1 = b.off("DB", 408, 180, 34, 32);
  const checkRole = b.dec("Check User Role", 360, 240, 130, 85);

  const p2Role = b.proc("Pharmacist II", 230, 370, 120, 42);
  const p1Role = b.proc("Pharmacist I", 500, 370, 120, 42);

  const p2Fetch = b.proc("Fetch All System &\nUser Activities", 230, 450, 120, 46);
  const p1Fetch = b.proc("Fetch All Barangay &\nInventory Activities", 500, 450, 120, 46);

  const retDb = b.proc("Retrieve Data\nfrom DB", 365, 550, 120, 44);
  const dispLogs = b.proc("Display Filtered\nLogs", 365, 635, 120, 44);
  const c15Bot = b.cir("15", 411, 715, 28);

  b.edge(offM, salMod);
  b.edge(c15Top, salMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(salMod, db1);
  b.edge(db1, checkRole);
  b.edge(checkRole, p2Role, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [425, 345],
      [290, 345],
    ],
  });
  b.edge(checkRole, p1Role, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [425, 345],
      [560, 345],
    ],
  });
  b.edge(p2Role, p2Fetch);
  b.edge(p1Role, p1Fetch);
  b.edge(p2Fetch, retDb, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [290, 525],
      [425, 525],
    ],
  });
  b.edge(p1Fetch, retDb, "", {
    exitX: 0.5,
    exitY: 1,
    entryX: 0.5,
    entryY: 0,
    points: [
      [560, 525],
      [425, 525],
    ],
  });
  b.edge(retDb, dispLogs);
  b.edge(dispLogs, c15Bot);

  return b;
}

// ============================================================================
// PAGE 15: Figure 24 - Continuation N (Use Case No.012 - VIEW STOCK)
// ============================================================================
function buildContinuationN() {
  const b = new DiagramBuilder("Figure 24 - Continuation N (View Stock)", "fig24");

  const offN = b.off("N", 408, 45, 34, 32);
  const vsMod = b.proc("View Stock", 365, 105, 120, 40);
  const c16Top = b.cir("16", 545, 111, 28);
  const db1 = b.off("DB", 408, 175, 34, 32);
  const idBrgy = b.proc(
    "Identify the BHW's Barangay\nthrough session data",
    345,
    235,
    160,
    44
  );
  const queryLocal = b.proc(
    "Query database for Local\nBarangay Stocks & Expiry",
    345,
    310,
    160,
    44
  );
  const stockAvail = b.dec("Stock Available?", 360, 390, 130, 90);
  const c16No = b.cir("16", 545, 421, 28);

  const dispInv = b.io("Display Inventory\nList", 200, 413, 130, 44);
  const applyFilt = b.proc("Apply Local\nFilters (Low Stock\n/ Search)", 210, 495, 110, 52);
  const needReq = b.dec("Need to Request\nStock?", 200, 585, 130, 90);
  const redirReq = b.proc('Redirect to "Medicine\nRequest" Module', 375, 608, 130, 44);
  const offO = b.off("O", 545, 614, 34, 32);

  b.edge(offN, vsMod);
  b.edge(c16Top, vsMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(vsMod, db1);
  b.edge(db1, idBrgy);
  b.edge(idBrgy, queryLocal);
  b.edge(queryLocal, stockAvail);
  b.edge(stockAvail, c16No, "No", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(stockAvail, dispInv, "Yes", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(dispInv, applyFilt);
  b.edge(applyFilt, needReq);
  b.edge(needReq, dispInv, "No", {
    exitX: 0,
    exitY: 0.5,
    entryX: 0,
    entryY: 0.5,
    points: [
      [155, 630],
      [155, 435],
    ],
  });
  b.edge(needReq, redirReq, "Yes", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });
  b.edge(redirReq, offO, "", { exitX: 1, exitY: 0.5, entryX: 0, entryY: 0.5 });

  return b;
}

// ============================================================================
// PAGE 16: Figure 25 - Continuation O (Use Case No.008 - MEDICINE REQUEST)
// ============================================================================
function buildContinuationO() {
  const b = new DiagramBuilder("Figure 25 - Continuation O (Medicine Request)", "fig25");

  const offO = b.off("O", 408, 45, 34, 32);
  const mrMod = b.proc("Medicine Request", 365, 105, 120, 40);
  const c17Top = b.cir("17", 535, 111, 28);
  const enterReq = b.proc(
    "The Barangay Health Worker enters\nthe information for creation of the\nmedicine request",
    330,
    175,
    190,
    50
  );
  const db1 = b.off("DB", 408, 255, 34, 32);
  const notifyPharm = b.proc(
    "Notifies the dashboard\nof Pharmacist II and Pharmacist I",
    345,
    315,
    160,
    46
  );
  const dispProg = b.io("Display the\nprogress of the\nrequest", 360, 390, 130, 48);
  const waitProg = b.proc("Wait for the\nprogress", 535, 393, 110, 42);
  const isAppr = b.dec("Is the request\napproved?", 360, 470, 130, 85);
  const confRec = b.proc("Confirm receipt of\nreleased medicines", 360, 585, 130, 44);
  const adjStock = b.proc("Adjust the local\ninventory stock", 360, 660, 130, 44);
  const db2 = b.off("DB", 408, 730, 34, 32);
  const c17Bot = b.cir("17", 411, 790, 28);

  b.edge(offO, mrMod);
  b.edge(c17Top, mrMod, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(mrMod, enterReq);
  b.edge(enterReq, db1);
  b.edge(db1, notifyPharm);
  b.edge(notifyPharm, dispProg);
  b.edge(dispProg, isAppr);
  b.edge(isAppr, waitProg, "No", {
    exitX: 1,
    exitY: 0.5,
    entryX: 0.5,
    entryY: 1,
    points: [[590, 512]],
  });
  b.edge(waitProg, dispProg, "", { exitX: 0, exitY: 0.5, entryX: 1, entryY: 0.5 });
  b.edge(isAppr, confRec, "Yes");
  b.edge(confRec, adjStock);
  b.edge(adjStock, db2);
  b.edge(db2, c17Bot);

  return b;
}

const pages = [
  buildMainFlowchart(),
  buildContinuationA(),
  buildContinuationB(),
  buildContinuationC(),
  buildContinuationD(),
  buildContinuationE(),
  buildContinuationF(),
  buildContinuationG(),
  buildContinuationH(),
  buildContinuationI(),
  buildContinuationJ(),
  buildContinuationK(),
  buildContinuationL(),
  buildContinuationM(),
  buildContinuationN(),
  buildContinuationO(),
];

const drawioXml = `<?xml version="1.0" encoding="UTF-8"?>
<mxfile host="Electron" modified="${new Date().toISOString()}" agent="PRDS-Flowchart-Generator" version="24.7.5" type="device" pages="${pages.length}">
${pages.map((p) => p.toXml()).join("\n")}
</mxfile>
`;

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, drawioXml, "utf8");
console.log(`Generated ${pages.length}-page Draw.io file at: ${OUTPUT_PATH}`);

for (const p of pages) {
  const boxes = p.boxes || [];
  let minX = 9999, minY = 9999, maxX = 0, maxY = 0, overlaps = 0;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    minX = Math.min(minX, a.x);
    minY = Math.min(minY, a.y);
    maxX = Math.max(maxX, a.x + a.w);
    maxY = Math.max(maxY, a.y + a.h);
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) {
        overlaps++;
        console.log(`OVERLAP in ${p.name}: "${a.label}" vs "${b.label}"`);
      }
    }
  }
  console.log(`${p.name} -> nodes: ${boxes.length}, bounds: [${minX}, ${minY}, ${maxX}, ${maxY}], overlaps: ${overlaps}`);
}

