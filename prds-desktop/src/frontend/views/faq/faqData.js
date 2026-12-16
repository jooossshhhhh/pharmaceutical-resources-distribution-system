/**
 * PRDS Help Center, Tutorials & Frequently Asked Questions (FAQ) Dataset & Search Helpers
 * Accurate to the Pharmaceutical Resources Distribution System (PRDS) — City of Naga, Cebu.
 */

export const FAQ_CATEGORIES = [
  { id: "all", label: "All Topics" },
  { id: "tutorials", label: "System Tutorials" },
  { id: "confusing", label: "Confusing Parts & Rules" },
  { id: "supply", label: "Inventory, Requests & Returns" },
  { id: "clinical", label: "Dispensing, Patients & Programs" },
  { id: "analytics", label: "Forecasting & Reports" },
  { id: "admin", label: "Facilities, Users & Settings" },
];

export function getFaqCategoriesForRole(role = "ALL") {
  return FAQ_CATEGORIES.map((cat) => {
    if (role === "BHW") {
      if (cat.id === "clinical") return { ...cat, label: "Dispensing & Patients" };
      if (cat.id === "admin") return { ...cat, label: "Logs, Notifications & Settings" };
    } else if (role === "PHARMA_I") {
      if (cat.id === "admin") return { ...cat, label: "Logs, Notifications & Settings" };
    }
    return cat;
  });
}

/**
 * Splits text into normal and matched segments for inline keyword highlighting.
 */
export function tokenizeFaqSearch(query = "") {
  return String(query || "")
    .trim()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean);
}

function escapeRegExp(value = "") {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function splitTextByHighlight(text = "", query = "") {
  const source = String(text ?? "");
  const terms = tokenizeFaqSearch(query);
  if (!source || terms.length === 0) {
    return [{ text: source, match: false }];
  }

  // Match longest terms first so partial tokens don't shadow longer exact matches
  const uniqueTerms = Array.from(new Set(terms)).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${uniqueTerms.map(escapeRegExp).join("|")})`, "gi");
  const segments = source.split(pattern);

  return segments
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      const lower = segment.toLowerCase();
      const isMatch = uniqueTerms.some((term) => lower === term.toLowerCase());
      return { text: segment, match: isMatch };
    });
}

export function countTermMatchesInStrings(strings = [], query = "") {
  const terms = tokenizeFaqSearch(query);
  if (terms.length === 0) return 0;

  let count = 0;
  for (const raw of strings) {
    const parts = splitTextByHighlight(String(raw ?? ""), query);
    for (const part of parts) {
      if (part.match) count += 1;
    }
  }
  return count;
}

export function collectSearchableStrings(item) {
  if (!item || typeof item !== "object") return [];
  const fields = [];
  const pushValue = (val) => {
    if (typeof val === "string") {
      fields.push(val);
    } else if (Array.isArray(val)) {
      val.forEach(pushValue);
    } else if (val && typeof val === "object") {
      Object.values(val).forEach(pushValue);
    }
  };
  pushValue(item);
  return fields;
}

export function matchesRoleFilter(itemRoles = ["ALL"], roleFilter = "ALL") {
  if (!roleFilter || roleFilter === "ALL") return true;
  if (!Array.isArray(itemRoles) || itemRoles.length === 0 || itemRoles.includes("ALL")) {
    return true;
  }
  return itemRoles.includes(roleFilter);
}

export function matchesFaqItem(item, { query = "", category = "all", role = "ALL" } = {}) {
  if (!matchesRoleFilter(item?.roles, role)) return false;

  if (category && category !== "all") {
    const itemCats = Array.isArray(item?.categories)
      ? item.categories
      : [item?.category].filter(Boolean);
    if (!itemCats.includes(category)) return false;
  }

  const terms = tokenizeFaqSearch(query);
  if (terms.length === 0) return true;

  const haystack = collectSearchableStrings(item).join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term.toLowerCase()));
}

/**
 * SECTION 1: END-TO-END SYSTEM & ROLE TUTORIALS
 */
export const SYSTEM_WORKFLOW_TUTORIALS = [
  {
    id: "tutorial-supply-chain",
    title: "End-to-End Medicine Lifecycle (From CHO Delivery to Barangay Patient)",
    subtitle: "Understand how every stock movement connects Inventory, Requests, Dispensing, Returns, Reports, and Forecasting.",
    badge: "Core System Flow",
    roles: ["ALL"],
    category: "tutorials",
    categories: ["tutorials", "supply"],
    steps: [
      {
        heading: "Step 1: CHO Receives Bulk Delivery (Inventory -> Add Stock)",
        detail:
          "Only the City Health Office (CHO) can receive brand-new vendor, LGU, or DOH medicine deliveries. Pharmacist I or II opens Inventory, clicks Add Stock, and encodes the generic medicine, batch/lot number, brand, PO/reference number, unit cost, expiration date, and received quantity.",
      },
      {
        heading: "Step 2: BHW Submits a Restock Request (Requests -> New Request)",
        detail:
          "When a Barangay Health Station runs low (or below its Safety Threshold), the BHW opens Requests (or clicks 'Request Supply' directly from Forecasting) and selects the medicines needed. For Paper-Based BHS without a PC, the CHO encodes the paper RIS using Manual Paper Request.",
      },
      {
        heading: "Step 3: CHO Approves & Allocates Batches Using FEFO (Requests -> Review)",
        detail:
          "CHO opens the PENDING request and approves quantities. PRDS automatically picks unexpired CHO warehouse batches starting with the earliest expiration date (First-Expired, First-Out / FEFO). Approving moves the request to APPROVED (in transit / ready for pickup) and reserves/deducts CHO shelf stock.",
      },
      {
        heading: "Step 4: BHW Confirms Physical Receipt (Requests -> Confirm Received)",
        detail:
          "Once the medicine boxes physically arrive at the Barangay Health Station, the BHW opens the APPROVED request and clicks Confirm Received. The request becomes COMPLETED and the exact lot numbers, expiry dates, and quantities are credited to that barangay's Inventory.",
      },
      {
        heading: "Step 5: Walk-In Clinical Dispensing (Dispensing -> 3-Step Wizard)",
        detail:
          "CHO clinic staff dispense from CHO stock, and BHWs dispense from their barangay station stock. Select or register the patient, add medicines (PRDS auto-assigns FEFO batches), review, and complete. Stock deducts atomically and feeds Monthly Reports and Forecasting.",
      },
      {
        heading: "Step 6: Returns, Month-End Physical Count & Forecasting",
        detail:
          "Excess or near-expiry medicines sent back to CHO are recorded under Stock Returns. At month end, Paper-Based barangays are reconciled using Barangay Stock Reconciliation, statutory Excel forms are exported in Reports, and Forecasting projects future restock demand.",
      },
    ],
    tips: [
      "Never add supplier batches directly inside a Barangay Health Station. Always receive stock at CHO first, then fulfill a Medicine Request so Unit Cost, Lot Traceability, and Reports stay 100% accurate.",
    ],
    keywords: ["lifecycle", "hub and spoke", "supply chain", "add stock", "request", "fefo", "dispensing", "receipt"],
  },
  {
    id: "tutorial-pharma-ii",
    title: "Quick-Start Guide for Pharmacist II (Chief Pharmacist / System Admin)",
    subtitle: "Your administrative checklist, oversight powers, and daily responsibilities across all 29 facilities.",
    badge: "Role Guide · PHARMA_II",
    roles: ["PHARMA_II"],
    category: "tutorials",
    categories: ["tutorials", "admin"],
    steps: [
      {
        heading: "1. Approve Staff & Manage Facility Assignments (User Management)",
        detail:
          "Check Dashboard for 'Pending User Approvals'. Open User Management to approve newly registered staff, set roles (PHARMA_II, PHARMA_I, or BHW), and assign or transfer BHW/Pharmacist I staff to their exact facility.",
      },
      {
        heading: "2. Configure Master Facilities & Connectivity Modes (Facilities)",
        detail:
          "Verify all 28 Barangay Health Stations and CHO in Facilities. Mark stations without a computer or internet as PAPER_BASED so Staff know to encode Manual Paper Requests and Monthly Reconciliations for them.",
      },
      {
        heading: "3. Maintain the Master Formulary (Medicines)",
        detail:
          "Before receiving new deliveries, make sure the generic name, dosage, unit of measure, and reference unit cost exist in Medicines. Do not create duplicate generic entries unless dosage/form differs.",
      },
      {
        heading: "4. Oversee CHO Warehouse, Programs & Stock Returns",
        detail:
          "Manage CHO Inventory intake and expirations, run city-wide medical missions through Other Programs (returning unused bottles afterward), confirm Stock Returns from barangays, and approve/release barangay Medicine Requests.",
      },
      {
        heading: "5. Run Month-End Statutory Reports & City-Wide Forecasting",
        detail:
          "Use Forecasting (set to 'All Facilities' or individual stations) to bulk-create requisitions or verify Sync Forecast snapshots. Export official Monthly Inventory Ledgers and RIS slips in Reports.",
      },
    ],
    tips: [
      "Only PHARMA_II can access User Management, Facilities, Other Programs, and change another user's assigned health station.",
    ],
    keywords: ["pharmacist ii", "admin", "user management", "facilities", "other programs", "approval"],
  },
  {
    id: "tutorial-pharma-i",
    title: "Quick-Start Guide for Pharmacist I (CHO Warehouse & Clinic Operations)",
    subtitle: "How to handle central warehouse deliveries, barangay requisitions, walk-in dispensing, and paper-based stations.",
    badge: "Role Guide · PHARMA_I",
    roles: ["PHARMA_I"],
    category: "tutorials",
    categories: ["tutorials", "supply"],
    steps: [
      {
        heading: "1. Log Central Warehouse Stock Intake (Inventory)",
        detail:
          "Record every incoming delivery at the CHO Warehouse with accurate Batch/Lot No., Expiration Date, Date Received, and Unit Cost. Move expired lots cleanly via Dispose or inspect the Expired Stocks tab.",
      },
      {
        heading: "2. Review Digital Requests & Encode Manual Paper Requests (Requests)",
        detail:
          "Open Requests to inspect PENDING requisitions from BHWs, verify FEFO batch allocations, and approve releases. When a midwife brings a signed paper RIS slip from a Paper-Based BHS, click Manual Paper Request to encode the delivery.",
      },
      {
        heading: "3. Reconcile Paper-Based Barangays Monthly (Inventory -> Reconciliation)",
        detail:
          "At month-end, open Inventory -> Barangay Stock Reconciliation for PAPER_BASED stations to enter Beginning Stock + Monthly Issuances - Actual Ending Count so barangay consumption is reflected in system reports.",
      },
      {
        heading: "4. Confirm Stock Returns & Manage CHO Walk-In Dispensing",
        detail:
          "When barangays return excess or near-expiry stock, confirm the PENDING return slip (or click Record Return for Paper-Based stations) in Stock Returns. Use Dispensing for walk-in patients visiting the CHO clinic.",
      },
    ],
    tips: [
      "You can view and forecast all barangay stations in Forecasting and Reports, making it easy to spot which stations need restocking before an emergency occurs.",
    ],
    keywords: ["pharmacist i", "warehouse", "manual paper request", "reconciliation", "walk-in", "returns"],
  },
  {
    id: "tutorial-bhw",
    title: "Quick-Start Guide for Barangay Health Workers (BHW — Online & Offline PC)",
    subtitle: "Daily dispensing, confirming deliveries from CHO, adjusting safety thresholds, and working without internet.",
    badge: "Role Guide · BHW",
    roles: ["BHW"],
    category: "tutorials",
    categories: ["tutorials", "clinical"],
    steps: [
      {
        heading: "1. Set Up Your 6-Digit Offline Passcode While Online (Profile Settings)",
        detail:
          "While connected to Wi-Fi, open Profile Settings (click your name at the bottom of the sidebar) and click Set Up Passcode. This 6-digit PIN lets you unlock PRDS Desktop anytime even when your barangay has zero internet.",
      },
      {
        heading: "2. Dispense to Barangay Residents (Dispensing & Patients)",
        detail:
          "Open Dispensing -> search or register your resident -> add prescribed medicines (PRDS picks soonest-expiring batches first) -> Complete. Even if offline, PRDS saves your dispensing locally in SQLite, updates your station count immediately, and queues it in the Outbox.",
      },
      {
        heading: "3. Monitor Your Stock & Request Supplies (Inventory, Forecasting, Requests)",
        detail:
          "Check your Inventory for Low/Critical threshold alerts or near-expiry lots. To order from CHO, open Requests -> New Request, or open Forecasting and click 'Request Supply' / 'Bulk Request Low Stock' to pre-fill needed items automatically.",
      },
      {
        heading: "4. Confirm Physical Deliveries (Requests -> Confirm Received)",
        detail:
          "An APPROVED request from CHO does not add stock to your station until you click Confirm Received after the physical boxes arrive at your health center. Always check batch numbers match what arrived.",
      },
      {
        heading: "5. Return Excess or Near-Expiry Stock (Stock Returns -> Send Return)",
        detail:
          "Do not let surplus or near-expiry medicine sit unused until it expires. Open Stock Returns -> Send Return, select the batch and reason, and send the physical boxes back to CHO for confirmation.",
      },
    ],
    tips: [
      "Watch the Sync Status Badge in the top header: when you reconnect to internet/hotspot, wait for Pending Outbox items to drop to 0 so all offline dispensing and returns reach the CHO cloud database.",
    ],
    keywords: ["bhw", "barangay health worker", "passcode", "offline", "confirm received", "dispensing", "send return"],
  },
  {
    id: "tutorial-paper-based",
    title: "How Paper-Based Stations (No PC / No Internet) Are Handled in PRDS",
    subtitle: "Understanding how CHO staff mirror physical logbooks and paper RIS slips for disconnected stations.",
    badge: "Offline Paper Workflow",
    roles: ["PHARMA_I", "PHARMA_II"],
    category: "tutorials",
    categories: ["tutorials", "confusing", "supply"],
    steps: [
      {
        heading: "1. Station Marked as PAPER_BASED in Facilities",
        detail:
          "Barangays without a computer or internet (configured with connectivity mode PAPER_BASED in Facilities) appear clearly labeled as '[Paper-Based / Offline]' in Requests, Inventory Reconciliation, and User Management.",
      },
      {
        heading: "2. Encoding Paper Requisition & Issue Slips (Requests -> Manual Paper Request)",
        detail:
          "When a midwife submits a signed paper RIS at the CHO counter, Pharmacist I/II opens Requests -> Manual Paper Request, selects the barangay, enters requested quantities (and optional consumed quantities reported on paper), allocates CHO FEFO batches, and logs the issuance.",
      },
      {
        heading: "3. Encoding Paper Stock Returns (Stock Returns -> Record Return)",
        detail:
          "When a Paper-Based station brings back leftover/near-expiry boxes with a handwritten slip, CHO opens Stock Returns -> Record Return, chooses the Returning Facility, selects the issued batch, and saves—immediately marking it CONFIRMED.",
      },
      {
        heading: "4. Month-End Stock Count Catch-Up (Inventory -> Barangay Stock Reconciliation)",
        detail:
          "At month end, CHO encodes the midwife's physical beginning and ending shelf counts inside Barangay Stock Reconciliation. PRDS calculates implied consumption and logs any missing outflow accurately.",
      },
    ],
    tips: [
      "Encoding `consumed_quantity` during Manual Paper Requests or running Monthly Reconciliation prevents a Paper-Based station from appearing overstocked when they have actually dispensed those medicines on paper.",
    ],
    keywords: ["paper-based", "no pc", "manual paper request", "consumed_quantity", "reconciliation", "midwife"],
  },
];

/**
 * SECTION 2: CONFUSING PARTS & IMPORTANT SYSTEM RULES (Q&A)
 */
export const CONFUSING_TOPICS_FAQS = [
  {
    id: "faq-no-bhw-add-stock",
    question: "Why can't a BHW see the 'Add Stock' button or edit batches in Inventory?",
    shortAnswer:
      "PRDS enforces a strict Hub-and-Spoke supply chain: only the CHO Central Warehouse can add supplier deliveries into the system.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "supply"],
    details: [
      "Every unit of medicine at a Barangay Health Station must trace back to an official delivery lot received at CHO (with verified Lot No., Unit Cost, and Expiration Date).",
      "If BHWs could type stock numbers freely into Inventory, monthly statutory reconciliation reports would break because total barangay receipts wouldn't match CHO issuances.",
      "To increase stock at a BHS: submit a Medicine Request (or have CHO encode a Manual Paper Request), wait for CHO Approval & FEFO release, and click Confirm Received once delivered.",
    ],
    callout:
      "BHWs CAN still adjust their local Safety Threshold (minimum stock alert point) per medicine inside Inventory, even when current stock is 0.",
    keywords: ["add stock", "bhw inventory", "read-only", "hub and spoke", "threshold"],
  },
  {
    id: "faq-no-delete-inventory-dispensing",
    question: "Why is there no 'Delete' button for Inventory batches or Dispensing records?",
    shortAnswer:
      "Database audit triggers permanently block hard deletion of stock batches and dispensing history. Use Void, Dispose, or Stock Returns instead.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "clinical", "supply"],
    details: [
      "To protect government audit compliance (COA / LGU inventory accountability), PostgreSQL triggers prevent deleting rows from inventory and medicine_dispensing.",
      "Made a mistake while dispensing? Go to Dispensing -> History tab -> open the transaction -> click Void Transaction and provide a reason. Voiding reverses the stock deduction back into the original batch and marks the record VOIDED (excluded from forecasting/consumption totals).",
      "Have expired, spoiled, or broken vials? Open the batch details in Inventory and use Dispose Stock (moves it to DISPOSED / Expired Stocks so it cannot be dispensed).",
      "Need to send valid surplus or near-expiry medicine back to CHO? Use Stock Returns instead of trying to subtract stock manually.",
    ],
    callout:
      "Voided dispensing records are excluded from Forecasting calculations and Monthly Dispensing summaries, while still remaining auditable in History & Activity Logs.",
    keywords: ["delete", "void", "dispose", "condemn", "mistake", "audit trail", "undo dispensing"],
  },
  {
    id: "faq-approved-vs-completed-request",
    question: "A Medicine Request was APPROVED by CHO, why hasn't the BHW stock increased yet?",
    shortAnswer:
      "APPROVED means CHO packed and allocated batches for release; BHW stock only increases when BHW clicks Confirm Received (COMPLETED).",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "supply"],
    details: [
      "PENDING: BHW submitted the request; CHO has not yet reviewed or reserved stock.",
      "APPROVED: CHO reviewed, assigned specific FEFO warehouse batches, and deducted/reserved those units from CHO shelves. They are now 'In Transit / Ready for Pickup'.",
      "COMPLETED: Physical delivery arrived at the Barangay Health Station and BHW clicked Confirm Received (or CHO finalized a Manual Paper Request). Only at COMPLETED does the stock transfer into the BHW facility's Inventory.",
      "REJECTED: Request was declined by CHO with a stated reason; no stock moves.",
    ],
    callout:
      "Tip: While a request is PENDING or APPROVED, the Forecasting module counts those units as 'On Order: +X' so you don't accidentally request the same medicine twice!",
    keywords: ["approved", "completed", "pending", "confirm received", "in transit", "status", "stock didn't add"],
  },
  {
    id: "faq-facility-change-removed",
    question: "How do I change my assigned Barangay Health Center / Facility in Profile Settings?",
    shortAnswer:
      "Self-service Facility Change Requests were removed for security. Only Pharmacist II can reassign staff facilities in User Management.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "admin"],
    details: [
      "In Profile Settings, the 'Health Center & Role Assignment' card is read-only to prevent unauthorized access to another station's patient and inventory records.",
      "If a BHW or Pharmacist I is reassigned to a different Barangay Health Station, ask your Chief Pharmacist (Pharmacist II) to update your account.",
      "Pharmacist II steps: Go to User Management -> User Accounts -> click Manage on the staff member -> choose the new Facility from the dropdown -> Save.",
    ],
    callout:
      "After Pharmacist II updates a user's facility, the staff member should refresh or sign back in so offline SQLite mirrors and station scopes sync cleanly.",
    keywords: ["facility change", "reassign", "transfer user", "profile settings", "health center", "pharmacist ii"],
  },
  {
    id: "faq-what-is-fefo",
    question: "What does FEFO mean and why does PRDS pick batches automatically?",
    shortAnswer:
      "FEFO stands for First-Expired, First-Out — PRDS automatically selects the earliest-expiring active batch first to minimize wastage.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "clinical", "supply"],
    details: [
      "Unlike FIFO (First-In, First-Out), pharmaceutical supply chains prioritize expiration dates regardless of when boxes arrived.",
      "During Dispensing and Request Approval, PRDS filters out expired, disposed, and empty batches, sorts remaining batches by soonest expiration_date, and assigns quantities across one or more batches automatically.",
      "If a single batch doesn't have enough units to cover a full request or prescription, PRDS splits the allocation across the next-soonest expiring batch automatically.",
    ],
    callout:
      "Red or amber badges on a batch card warn you when an allocated lot is expiring soon (e.g., within 30–90 days) so staff can prioritize or return excess stock to CHO.",
    keywords: ["fefo", "first expired first out", "batch", "expiry", "allocation", "auto pick"],
  },
  {
    id: "faq-dispensable-vs-expired-tab",
    question: "Why does Inventory have both 'Dispensable Stock' and 'Expired Stocks' tabs, and why can't I dispense an expired batch?",
    shortAnswer:
      "PRDS automatically segregates batches whose expiration date has passed (or status is EXPIRED / DISPOSED / RETURNED) so expired medicine can never reach a patient.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "supply"],
    details: [
      "Dispensable Stock shows active, unexpired batches available for walk-in dispensing, requests, and usable coverage calculations.",
      "Expired Stocks segregates past-due or condemned batches for physical quarantine, Monthly Report Cols AC–AE reconciliation, and safe disposal logging (Dispose).",
      "Forecasting coverage and Stock Health status counts ONLY usable (unexpired, non-disposed) units. If you see an 'Expired: X' amber badge in Forecasting, that quantity is excluded from usable stock on hand.",
    ],
    callout:
      "Even if a lot still shows physical units on the shelf, once expiration_date <= today it is immediately blocked from Dispensing carts and Other Programs.",
    keywords: ["dispensable", "expired stocks", "quarantine", "usable stock", "coverage", "dispose"],
  },
  {
    id: "faq-thresholds-explained",
    question: "How does the Minimum Safety Threshold work, and why didn't my threshold reset when stock hit 0?",
    shortAnswer:
      "Safety thresholds are stored persistently per facility and medicine (not per batch), using Average Daily Consumption (ADC) or custom overrides.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "supply"],
    details: [
      "When a medicine is first stocked at a facility without an established policy, PRDS calculates an initial threshold using 3 tiers: (1) If dispensing history exists: ceil(ADC × 30 days) for a 1-month buffer; (2) If no dispensing history: 20% of delivery batch quantity (minimum 10 units); (3) Fallback baseline: 50 units.",
      "Because thresholds live in facility_medicine_thresholds independently of physical batches, letting stock hit 0 or disposing a lot NEVER erases your reorder threshold.",
      "Inventory alerts use total active stock across all batches of that medicine at that facility compared against the threshold (Healthy, Warning, Low, Critical).",
    ],
    callout:
      "Both CHO pharmacists and BHWs (for their own facility) can customize a medicine's threshold in Inventory if local demand changes seasonally (e.g., rainy-season dengue/flu).",
    keywords: ["threshold", "safety stock", "adc", "average daily consumption", "low stock", "reorder point", "zero stock"],
  },
  {
    id: "faq-manual-paper-request-and-consumed",
    question: "What is 'Consumed Quantity' inside CHO Manual Paper Request, and when should we fill it in?",
    shortAnswer:
      "It lets CHO record how much a Paper-Based station already dispensed on paper logbooks when issuing their replacement paper RIS — preventing phantom overstock.",
    roles: ["PHARMA_I", "PHARMA_II"],
    category: "confusing",
    categories: ["confusing", "supply"],
    details: [
      "A Paper-Based station (no PC, no internet) has no way to click 'Dispense' every time a resident visits.",
      "When that station sends a midwife with a monthly paper RIS asking for replenishment, their paper report often notes both what they are requesting AND how many tablets they consumed since the last pickup.",
      "Entering 'Consumed Qty' while encoding the Manual Paper Request lets PRDS settle their station consumption alongside issuing new batches; alternatively, use Barangay Stock Reconciliation in Inventory at month end.",
    ],
    callout:
      "Leaving Consumed Qty blank is safe if you record all paper-station consumption monthly via Inventory -> Barangay Stock Reconciliation.",
    keywords: ["manual paper request", "consumed_quantity", "consumed quantity", "paper-based", "phantom stock", "ris"],
  },
  {
    id: "faq-other-programs-vs-dispensing",
    question: "When should we use 'Other Programs' instead of 'Dispensing', and what happens to leftover boxes?",
    shortAnswer:
      "Use Other Programs for outreach events (medical missions, Operation Tuli, Anti-Rabies, deworming) so campaign bulk issuances don't distort regular walk-in patient trends.",
    roles: ["PHARMA_II", "PHARMA_I"],
    category: "confusing",
    categories: ["confusing", "clinical", "analytics"],
    details: [
      "Other Programs tracks outreach programs through UPCOMING -> ONGOING -> COMPLETED (or CANCELLED).",
      "When creating/starting a program, CHO reserves/allocates unexpired central warehouse batches to the event.",
      "When completing the campaign (Mark Completed), you enter how many units were unused & returned (`quantity_returned`). PRDS returns those intact units back to CHO inventory and counts only net dispensed (`allocated - returned`) as program outflow!",
      "In Forecasting, Other Programs consumption is kept separate from regular walk-in dispensing so a single 2,000-tablet medical mission doesn't falsely spike next month's regular walk-in Expected Need.",
    ],
    callout:
      "Wait: Only PHARMA_II can open the Other Programs module from the sidebar. Always record returned leftovers when marking a program COMPLETED.",
    keywords: ["other programs", "medical mission", "outreach", "quantity_returned", "returned", "forecast distortion"],
  },
  {
    id: "faq-forecasting-numbers-explained",
    question: "What do the simplified Forecasting terms mean? (Expected Need, Actual Used, Min. Stock, Stock Left, Reliability, On Order)",
    shortAnswer:
      "Forecasting uses a streamlined set of plain-language terms: Expected Need vs. Actual Used, Current Stock vs. Min. Stock, Stock Left, 3 stock statuses, and clear next actions.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "analytics"],
    details: [
      "Actual Used & Expected Need: Actual Used (solid teal area) shows past monthly dispensing—including Actual Used (so far) for an ongoing month. Expected Need (dashed orange line) shows projected monthly units going forward, with a hover Range showing normal ups and downs.",
      "Current Stock, Min. Stock & Stock Left: Current Stock (dashed gray line) counts usable unexpired units on the shelf (expired units are flagged separately as Expired). Min. Stock (dotted coral line) is the station's safety limit, and Stock Left estimates how many days or months current stock will last.",
      "3 Unified Stock Statuses: Out of Stock (0 usable units), Low Stock (less than 1 month left or at/below Min. Stock), and Good Stock (1+ month left and above Min. Stock).",
      "Suggested Action & On Order (+X): Actions advise Restock +X (CHO), Request +X (BHW, minus pending On Order units), Use Soon (for batches near expiry), or Sufficient. Reliability (High, Moderate, Limited, Needs Data) tells you how steady the history is.",
    ],
    callout:
      "For CHO users: Opening Forecasting or clicking Refresh automatically saves updated next-month estimates to the database.",
    keywords: ["forecasting", "expected need", "actual used", "min stock", "stock left", "reliability", "on order", "low stock", "good stock", "use soon"],
  },
  {
    id: "faq-monthly-report-cho-scope",
    question: "Why doesn't the CHO Monthly Inventory Physical Count Report add up Barangay station balances with CHO shelf stock?",
    shortAnswer:
      "Because items delivered to Barangays were already deducted from CHO as 'Less Issuances'; counting them again inside CHO's shelf total would double-count the same boxes.",
    roles: ["PHARMA_I", "PHARMA_II"],
    category: "confusing",
    categories: ["confusing", "analytics"],
    details: [
      "The statutory Monthly Physical Count Ledger (inventory-form.xlsx) audits physical boxes sitting on CHO warehouse shelves (Beginning + Additions - Walk-in Issuances - Barangay Deliveries - Other Programs - Expired = Ending CHO Balance).",
      "Barangay deliveries appear under Issuances (Column T) in the CHO report, and BHWs have their own station-scoped stock ledger in their Reports view.",
    ],
    callout:
      "Always verify the active scope/facility selector at the top of Reports before exporting Excel slips.",
    keywords: ["monthly report", "physical count", "double counting", "cho scope", "inventory-form", "excel", "ledger"],
  },
  {
    id: "faq-offline-sync-and-passcode",
    question: "How does Offline Mode work, what happens in the Outbox, and why do I need an internet connection the very first time I set a Passcode?",
    shortAnswer:
      "PRDS stores a full SQLite replica + Outbox queue locally on your PC. Once a 6-digit Passcode is set up while online, you can sign in and work seamlessly even with zero Wi-Fi.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "admin"],
    details: [
      "PRDS uses 3 layers: (1) Snapshot Store for instant startup, (2) SQLite local mirror (`prds.db` WAL) on disk, and (3) Offline Mutation Outbox Queue.",
      "Initial sign-in and Passcode creation require Supabase connectivity to bind and verify your identity securely. Afterward, on the Login screen or lock state, your 6-digit Passcode lets you unlock the workstation offline.",
      "Every offline dispensing, request, or stock return updates local SQLite immediately and enters the Outbox Queue (inspectable by clicking the Sync Status Badge in the top header).",
      "When internet reconnects, PRDS drains queued items FIFO using server-side idempotency keys so unstable Wi-Fi never double-deducts stock.",
    ],
    callout:
      "Never uninstall or clear app data while the Sync Status Badge shows pending Outbox items—connect to internet first until it turns Synced.",
    keywords: ["offline", "sync", "outbox", "sqlite", "passcode", "6-digit", "idempotency", "network"],
  },
  {
    id: "faq-gmail-password-avatar",
    question: "Why can't I freely type a new email in 'Edit Profile', or change my profile photo twice in one week?",
    shortAnswer:
      "Gmail addresses must go through verified OTP / OAuth linking ('Update Gmail'), passwords reset via a 3-minute Gmail link, and profile photos have a 7-day cooldown.",
    roles: ["ALL"],
    category: "confusing",
    categories: ["confusing", "admin"],
    details: [
      "Personal Details ('Edit Profile') lets you edit your First Name, Last Name, and Mobile Phone Number (09XXXXXXXXX format).",
      "Changing your primary Gmail requires clicking 'Update Gmail' inside Account Security & Authentication so ownership of both addresses is verified.",
      "Changing your Password sends a secure recovery link valid for 3 minutes to your verified Gmail.",
      "Uploading an avatar accepts JPEG/PNG/WebP up to 2 MB and enforces a 7-day cooldown between uploads.",
    ],
    callout:
      "Shared workstation? Always use 'Sign Out Other Devices' if you logged in on another computer and forgot to log out.",
    keywords: ["gmail", "update gmail", "password reset", "avatar", "cooldown", "phone number", "sign out others"],
  },
];

/**
 * SECTION 3: COMPLETE MODULE-BY-MODULE USER MANUAL (ALL 15 MODULES)
 */
export const MODULE_GUIDES = [
  {
    id: "mod-dashboard",
    title: "Dashboard",
    route: "/dashboard",
    category: "analytics",
    categories: ["analytics", "tutorials"],
    roles: ["ALL"],
    roleLabel: "All Roles (Role-Scoped)",
    summary:
      "Real-time command center summarizing active inventory health, pending requests, stock alerts, expiring batches, demand snapshot, and an interactive Naga City facility map.",
    functionalities: [
      "Role-tailored KPI summary cards (BHW sees assigned station; Pharmacist I sees CHO & incoming requests; Pharmacist II sees all 29 facilities + Pending User Approvals).",
      "Interactive Facility GIS Map pins color-coded by stock health (Healthy / Warning / Low / Critical).",
      "Request distribution, stock flow, and top forecast demand visual charts.",
      "Read-only executive snapshot — click sidebar modules or quick links to act on alerts.",
    ],
    howToUseSteps: [
      "Log in (via Gmail/Password or 6-Digit Offline Passcode) to land directly on Dashboard.",
      "Scan the top KPI cards for red/amber counts (Pending Requests, Low Stock Alerts, Expiring Soon, or Pending User Approvals for Pharmacist II).",
      "Scroll to the interactive Naga City map and click any facility pin to check its stock health status.",
      "Navigate to Requests, Inventory, User Management, or Forecasting using the left sidebar to act on items highlighted here.",
    ],
    watchOutFor:
      "Dashboard charts reflect live local/synced data cleanly; if you just reconnected from offline work, wait a few seconds for SyncStatusBadge to finish syncing for updated city-wide counts.",
    keywords: ["dashboard", "kpi", "map", "gis", "pins", "overview", "pending approvals"],
  },
  {
    id: "mod-inventory",
    title: "Inventory",
    route: "/inventory",
    category: "supply",
    categories: ["supply", "tutorials"],
    roles: ["ALL"],
    roleLabel: "CHO (Full Warehouse & BHS Oversight) · BHW (Own Station Read/Threshold)",
    summary:
      "Batch-level pharmaceutical stock ledger tracking active dispensable lots, expired/disposed quarantine, safety thresholds, FEFO dates, and Paper-Based Barangay monthly reconciliation.",
    functionalities: [
      "Two-tab separation: 'Dispensable Stock' (unexpired usable inventory) vs 'Expired Stocks' (expired/condemned batches locked from dispensing).",
      "Facility Picker for CHO staff to inspect CHO Warehouse OR view any Barangay Health Station's current batches.",
      "CHO 'Add Stock' modal for logging supplier/DOH deliveries (Batch No., Brand, PO No., Unit Cost, Date Received, Expiration Date).",
      "Batch Details & Demand Panel showing average daily consumption (ADC), days of supply, projected stockout date, and edit/dispose tools (CHO).",
      "Safety Threshold editor (available to CHO and BHW for their own station) updating persistent facility_medicine_thresholds.",
      "CHO 'Barangay Stock Reconciliation' modal for month-end physical count settlement of Paper-Based stations.",
    ],
    howToUseSteps: [
      "Open Inventory from the sidebar. CHO staff can switch the Facility Picker between CHO Warehouse and any Barangay Health Station.",
      "Use the Search bar (medicine generic/brand/batch) and Stock Health filter (Healthy, Warning, Low, Critical), or switch between Dispensable Stock and Expired Stocks tabs.",
      "CHO Intake: Click Add Stock -> pick Medicine from catalog -> enter Lot/Batch No., Date Received, Expiration Date, Quantity, and Unit Cost -> Save.",
      "Click any medicine/batch row to inspect lot breakdowns, edit safety thresholds, or click Dispose Stock on ruined/expired lots.",
      "For Paper-Based stations at month end (CHO): click Barangay Stock Reconciliation -> choose Facility, Month & Year -> enter Beginning Stock and Actual Ending Physical Count -> Save.",
    ],
    watchOutFor:
      "BHWs do NOT have an Add Stock button because new batches must enter through CHO Requests. Remember: deleting batches is blocked — use Dispose Stock for condemned/expired units.",
    keywords: ["inventory", "add stock", "dispensable", "expired stocks", "batch", "lot", "dispose", "threshold", "reconciliation", "adc"],
  },
  {
    id: "mod-medicines",
    title: "Medicines",
    route: "/medicines",
    category: "supply",
    categories: ["supply", "admin", "tutorials"],
    roles: ["PHARMA_I", "PHARMA_II"],
    roleLabel: "Pharmacist I & Pharmacist II Only",
    summary:
      "Normalized master pharmaceutical catalog defining generic names, dosages, units of measure, categories, and reference unit costs across the entire PRDS network.",
    functionalities: [
      "Searchable, sortable master list of every approved generic medicine.",
      "Add / Edit Medicine forms supporting 20+ units of measure (tablet, capsule, vial, ampule, syrup, sachet, etc.) plus custom units and PHP unit cost.",
      "Built-in Duplicate Warning detector alerting on Exact matches or same-Generic Name matches before saving.",
      "Protection against deleting catalog medicines that already have Inventory, Dispensing, or Request history.",
    ],
    howToUseSteps: [
      "Open Medicines from the sidebar before encoding a newly procured item that has never been stocked before.",
      "Search first to verify whether the generic + dosage + unit of measure already exists.",
      "Click Add Medicine -> enter Generic Name, Dosage (e.g., 500mg), Unit of Measure, Categories, and Unit Cost -> check any yellow duplicate advisory -> Save.",
      "Click an existing row to update descriptions, dosage formatting, or unit costs without disturbing past dispensing records.",
    ],
    watchOutFor:
      "Adding a medicine in the Medicines Catalog does NOT create physical stock on your shelf. After cataloging it here, you must go to Inventory -> Add Stock to log the actual batch and quantity.",
    keywords: ["medicines", "catalog", "formulary", "generic", "dosage", "unit of measure", "unit cost", "duplicate"],
  },
  {
    id: "mod-requests",
    title: "Medicine Requests (RIS)",
    route: "/requests",
    category: "supply",
    categories: ["supply", "tutorials"],
    roles: ["ALL"],
    roleLabel: "BHW (Request & Confirm Receipt) · CHO (Approve, Allocate FEFO & Manual Paper Entry)",
    summary:
      "Official Requisition and Issue Slip (RIS) workflow moving medicines safely from CHO Central Warehouse to the 28 Barangay Health Stations.",
    functionalities: [
      "BHW Digital Request builder with real-time CHO stock visibility, duplicate prevention, and automatic pre-fill support from Forecasting.",
      "CHO Review Queue with automatic FEFO batch selection, partial approval support (when CHO stock is limited), and Reject with Reason.",
      "Status Timeline tracking: PENDING -> APPROVED (batches reserved/packed) -> COMPLETED (BHW confirms receipt) or REJECTED.",
      "CHO 'Manual Paper Request' workflow for Paper-Based BHS stations (supporting optional consumed_quantity entry).",
      "Requisition & Issue Slip (RIS) Excel export and status/facility filtering.",
    ],
    howToUseSteps: [
      "BHW (Submit): Click New Request -> select medicines & quantities (check CHO available indicator) -> Submit Request (status: PENDING).",
      "CHO (Review): Open PENDING request -> verify requested items and auto-allocated FEFO batches -> adjust approved quantities if partial -> click Approve (status: APPROVED; CHO stock deducts) or Reject with reason.",
      "BHW (Receive): Once medicine boxes physically reach your BHS, open the APPROVED request and click Confirm Received. Stock immediately credits your station Inventory (status: COMPLETED).",
      "CHO (Paper-Based Station): Click Manual Paper Request -> select the '[Paper-Based]' barangay -> enter Requested Qty (and Consumed Qty if reported on their paper log) -> submit to log issuance cleanly.",
    ],
    watchOutFor:
      "Approving at CHO deducts from CHO Warehouse immediately, NOT yet into BHW until BHW clicks Confirm Received! Also, PENDING and APPROVED requests show up as 'On Order' in Forecasting.",
    keywords: ["requests", "ris", "requisition", "approve", "confirm received", "manual paper request", "partial", "fefo", "rejected"],
  },
  {
    id: "mod-stock-returns",
    title: "Stock Returns",
    route: "/stock-returns",
    category: "supply",
    categories: ["supply", "tutorials"],
    roles: ["BHW", "PHARMA_I", "PHARMA_II"],
    roleLabel: "All Operational Roles (BHW / Pharmacist I / Pharmacist II)",
    summary:
      "Reverse-logistics return ledger (`RET-...`) for sending excess, damaged, recalled, or near-expiry medicine batches from Barangay Health Stations back to CHO.",
    functionalities: [
      "BHW 'Send Return' workflow (works both online and offline via Outbox) deducting station stock locally once submitted.",
      "CHO 'Record Return' workflow for encoding physical slips brought in from Paper-Based stations (auto-marked CONFIRMED).",
      "CHO Confirmation queue for verifying physical boxes arriving from PC-based stations (PENDING -> CONFIRMED).",
      "Automatic segregation upon CHO confirmation: unexpired returns become ACTIVE CHO stock (searchable by RET slip ID), while expired returns land under EXPIRED.",
      "KPI filter cards: Total Returns, Pending Confirmation, Confirmed Returns, plus full line-item inspection modal.",
    ],
    howToUseSteps: [
      "BHW: Click Send Return -> pick the medicine batch from your station's active stock -> enter Returned Quantity and Reason (Nearing Expiry, Excess Stock, Damaged, Recalled) -> Submit (status: PENDING; local BHS stock deducts).",
      "CHO (Confirming PC-BHS Return): When physical boxes arrive at CHO, click the PENDING return slip -> verify batch numbers & counts -> click Confirm to integrate into CHO stock.",
      "CHO (Paper-Based BHS Return): Click Record Return -> pick Returning Facility -> pick batch -> enter quantity & reason -> Save (immediately CONFIRMED and credited back to CHO).",
    ],
    watchOutFor:
      "Do NOT wait until medicines are already expired to return excess stock. Sending near-expiry surplus 3+ months early allows the higher-volume CHO walk-in clinic to dispense them before expiration.",
    keywords: ["stock returns", "send return", "record return", "ret-", "pending", "confirmed", "nearing expiry", "excess"],
  },
  {
    id: "mod-dispensing",
    title: "Dispensing",
    route: "/dispensing",
    category: "clinical",
    categories: ["clinical", "tutorials"],
    roles: ["ALL"],
    roleLabel: "All Roles (CHO dispenses CHO stock · BHW dispenses local BHS stock)",
    summary:
      "3-step point-of-care dispensing workbench with walk-in quick patient creation, automatic FEFO batch picking, offline queueing, history lookup, and transaction voiding.",
    functionalities: [
      "Guided 3-Step Stepper: 1. Patient -> 2. Medicines (FEFO Cart) -> 3. Review & Complete.",
      "Inline 'Register Walk-In' quick patient onboarding without leaving the dispensing screen.",
      "Multi-medicine cart with real-time available stock validation and FEFO batch expiry color warnings.",
      "Atomic stock deduction (via Supabase RPC online, or local SQLite + idempotent Outbox offline).",
      "Dispensing History tab with search, date filters, Excel/CSV slip exports, and safe Void Transaction modal.",
    ],
    howToUseSteps: [
      "Open Dispensing from the sidebar. On Step 1 (Patient), search by resident name or patient code (PT-...), or click Register Walk-In to create a new patient on the spot -> click Select Patient.",
      "On Step 2 (Medicines), search and add prescribed medicines to the cart, set Needed/Dispensed quantities, and inspect the auto-assigned FEFO batch expiry badges.",
      "On Step 3 (Review & Complete), double-check patient details and quantities, then click Complete Dispensing to deduct stock and generate a transaction code.",
      "To fix an encoding error later, switch to the History tab, open that record, and click Void Transaction with an explanation (quantity returns to the batch).",
    ],
    watchOutFor:
      "Do NOT use Walk-In Dispensing for bulk community outreach events (e.g., medical missions) — PHARMA_II should log those in Other Programs so patient/trend analytics remain accurate.",
    keywords: ["dispensing", "walk-in", "cart", "fefo", "stepper", "history", "void", "transaction", "idempotent"],
  },
  {
    id: "mod-patients",
    title: "Patients",
    route: "/patients",
    category: "clinical",
    categories: ["clinical", "tutorials"],
    roles: ["ALL"],
    roleLabel: "BHW (Assigned Facility) · CHO (All Facilities)",
    summary:
      "Resident registry (`PT-YYYY-NNNNN`) tracking demographics, assigned barangay health center, duplicate detection, and complete patient medicine claim history.",
    functionalities: [
      "Searchable, sortable registry by patient name, code, gender, age, or facility.",
      "Register / Edit Patient forms with automatic duplicate detection ('Exact match' on name + DOB vs 'Name match').",
      "Patient Details & Medicine History modal displaying past dispensing claims and timestamps.",
      "CSV / formatted Patient List export.",
    ],
    howToUseSteps: [
      "Open Patients from the sidebar and search by name or PT code before registering to avoid duplicates.",
      "Click Register Patient -> enter First Name, Last Name, Date of Birth, Gender, Facility, and Address -> pay attention to any duplicate alert before saving.",
      "Click any resident row to view full details and open their past Dispensing claim history.",
      "Use Export to download your filtered patient directory.",
    ],
    watchOutFor:
      "Duplicate alerts are advisory: if two different residents share the exact same name, verify Date of Birth and Address before confirming a new entry.",
    keywords: ["patients", "registry", "pt-", "duplicate", "dob", "age", "claim history"],
  },
  {
    id: "mod-other-programs",
    title: "Other Programs",
    route: "/other-programs",
    category: "clinical",
    categories: ["clinical", "tutorials"],
    roles: ["PHARMA_II"],
    roleLabel: "Pharmacist II Only",
    summary:
      "Manages special city-wide health campaigns, medical missions, deworming, vaccination, and Operation Tuli allocations cleanly outside regular walk-in dispensing.",
    functionalities: [
      "4-stage campaign lifecycle: UPCOMING -> ONGOING -> COMPLETED (or CANCELLED).",
      "Auto-synced CHO inventory loading: opening Add/Edit Program automatically fetches all active, unexpired CHO inventory stock (including newly added batches).",
      "Dynamic single-field searchable Medicine selector: type generic name, dosage, or brand to filter matching CHO stock, or pick directly from the dropdown.",
      "End-of-program reconciliation where unused units (`quantity_returned`) are returned to CHO shelves while net used (`allocated - returned`) is recorded as program outflow.",
    ],
    howToUseSteps: [
      "Open Other Programs and click Add Program -> enter Program Name, Scheduled Date, and Description (optional).",
      "Under Medicine Allocation, click Add Medicine -> type the medicine name/brand (or open the dropdown) in the searchable medicine field to pick an item and check live dispensable stock, then enter Reserved Qty.",
      "On campaign day (or when ready to release), mark the program ONGOING so medicines are formally issued from CHO shelves.",
      "After the outreach event finishes, click Complete Program -> enter exact Returned Qty for any unopened/unused bottles brought back -> Confirm (status: COMPLETED; unused stock returns to CHO).",
    ],
    watchOutFor:
      "Never forget the final 'Complete Program' returned-quantity step — otherwise PRDS assumes 100% of allocated boxes were consumed during the outreach event.",
    keywords: ["other programs", "campaigns", "medical mission", "upcoming", "ongoing", "completed", "quantity_returned", "allocation"],
  },
  {
    id: "mod-forecasting",
    title: "Forecasting",
    route: "/forecasting",
    category: "analytics",
    categories: ["analytics", "tutorials"],
    roles: ["ALL"],
    roleLabel: "CHO (City-Wide or Per-Facility) · BHW (Own Facility)",
    summary:
      "Adaptive demand forecasting with 3/6/12-month projections, Stock Left estimates, station stock checks, PDF export, and one-click action shortcuts.",
    functionalities: [
      "Scope selector: CHO can inspect 'All Facilities (City-Wide)' or drill into any single health center; BHW sees their assigned station.",
      "Selectable 3 Months, 6 Months, or 1 Year Timeline, plus By Medicine / By Category tabs and All / Low Stock / Rising filters.",
      "Spike-filtered, gap-filled monthly history (Actual Used) with capped Actual Used (so far) estimates for ongoing months.",
      "Unified Stock Statuses (Out of Stock, Low Stock, Good Stock), Min. Stock reference line, Reliability labels, BHW On Order (+X) deductions, and Expired indicators.",
      "Print button to download a formatted PDF Forecast Report, plus Refresh button (auto-syncs CHO next-month forecast snapshots).",
      "Role-aware shortcuts: CHO jumps to Inventory Add Stock or Dispense First (oldest batches); BHW jumps to Requests, Dispensing, or Stock Returns.",
    ],
    howToUseSteps: [
      "Open Forecasting and pick your Facility scope (CHO) and Timeline (3 Months, 6 Months, or 1 Year).",
      "Review the 4 summary cards (Expected Need, Low Stock, Good Stock, Rising Demand).",
      "Pick any medicine or category on the left (or click a row in All Medicines) to view its chart, Stock Left, Suggested Action, and Usage Trend cards.",
      "Use the action button inside Suggested Action: CHO opens Inventory Add Stock or Dispensing; BHW opens Requests, Dispensing, or Stock Returns.",
      "Click Print to save a PDF report, or Refresh to pull fresh server numbers.",
    ],
    watchOutFor:
      "Medicines with fewer than 3 months of dispensing records show Reliability: Needs Data so early samples aren't over-trusted; expired lots are excluded from usable Current Stock.",
    keywords: ["forecasting", "expected need", "actual used", "min stock", "stock left", "reliability", "on order", "print pdf", "refresh", "timeline"],
  },
  {
    id: "mod-reports",
    title: "Reports",
    route: "/reports",
    category: "analytics",
    categories: ["analytics", "tutorials"],
    roles: ["ALL"],
    roleLabel: "CHO (Full Statutory Ledger & Daily Logs) · BHW (Station Reports)",
    summary:
      "Statutory reporting and Excel generator producing City of Naga Daily Dispensing Logs, Requisition & Issue Slips (RIS), and 6-Stage Monthly Inventory Physical Count Ledgers.",
    functionalities: [
      "Scope Toggle between Daily Operations (hourly flow chart, walk-in log, barangay issuance table) and Monthly Reconciliation (6-stage stock ledger).",
      "Interactive Month/Year selector and Report Calendar widget (blocking unclosed future months).",
      "Monthly Inventory Ledger with 6-stage math: Beginning Stock -> Additions -> Issuances -> Other Programs -> Expired -> Ending Balance.",
      "Area Programs Allocation Panel & Top Medicines distribution charts.",
      "One-click official Excel (.xlsx) exports matching City of Naga templates (`inventory-form.xlsx`, `dispensing-history`, `request-issuance-slip`).",
    ],
    howToUseSteps: [
      "Open Reports and toggle between Daily View and Monthly Reconciliation.",
      "Use the Calendar Widget or Month/Year Selector to jump to the target reporting period.",
      "Filter the Monthly Ledger table by ALL, ISSUED, PROGRAM, or EXPIRED to audit every movement before printing/submitting.",
      "Click the Export (Excel) button on any report card or table. Your file saves directly to the Default Download Path set in System Preferences.",
    ],
    watchOutFor:
      "Can't find an exported file? Check the top-right Downloads Tray icon or open System Preferences (gear icon) -> Default Download Path to see or change where PRDS saves Excel exports.",
    keywords: ["reports", "excel", "xlsx", "monthly reconciliation", "daily log", "ris", "downloads", "inventory-form"],
  },
  {
    id: "mod-facilities",
    title: "Facilities",
    route: "/facilities",
    category: "admin",
    categories: ["admin", "tutorials"],
    roles: ["PHARMA_II"],
    roleLabel: "Pharmacist II Only",
    summary:
      "Registry of the CHO Central Warehouse and all 28 Barangay Health Stations with stock-health monitoring, connectivity mode (`ONLINE` vs `PAPER_BASED`), and interactive Leaflet map coordinates.",
    functionalities: [
      "Searchable card grid and interactive Leaflet Map View of all health centers.",
      "Per-facility Stock Health indicator bar, active unit count, request count, patient count, and alert badges.",
      "Facility creation & editing including address, facility code, latitude/longitude map picker, ACTIVE/INACTIVE status, and Connectivity Mode (`ONLINE` vs `PAPER_BASED`).",
      "Drill-down facility modal displaying local inventory, requests, and forecast summary.",
    ],
    howToUseSteps: [
      "Open Facilities from the sidebar (PHARMA_II only).",
      "Toggle between Card Grid and Map View, or filter by Stock Health (Healthy, Warning, Low, Critical).",
      "Click Add Facility (or Edit on a card) to update name, address, map coordinates, or toggle Connectivity Mode between Online PC and Paper-Based.",
      "Click a facility card or map pin to inspect that station's full stock health and operational counts.",
    ],
    watchOutFor:
      "Always set Connectivity Mode accurately: stations marked PAPER_BASED display helpful reminders in Requests, Stock Returns, Reconciliation, and User Management.",
    keywords: ["facilities", "barangay health station", "connectivity_mode", "paper_based", "map", "coordinates", "leaflet"],
  },
  {
    id: "mod-users",
    title: "User Management",
    route: "/users",
    category: "admin",
    categories: ["admin", "confusing", "tutorials"],
    roles: ["PHARMA_II"],
    roleLabel: "Pharmacist II Only",
    summary:
      "Access-control hub where the Chief Pharmacist approves newly registered personnel, assigns system roles (`PHARMA_I`, `PHARMA_II`, `BHW`), and assigns or changes staff health facilities.",
    functionalities: [
      "Status filter cards (All, Pending Approval, Active, Rejected/Inactive) to triage new account registrations immediately.",
      "Manage Account modal to approve pending registrations, adjust Role, toggle Active/Suspended status, and assign or transfer Facility.",
      "Clear '[Paper-Based / Offline]' badges next to stations operating on paper forms.",
    ],
    howToUseSteps: [
      "Open User Management from the sidebar (or click the Pending Approval metric on Dashboard).",
      "Click the Pending summary card to filter newly registered BHWs/Pharmacists awaiting verification.",
      "Click Manage on a user -> verify their identity, choose their Role (BHW, PHARMA_I, or PHARMA_II), assign their exact Health Facility -> Save/Approve.",
      "Need to transfer a BHW or Pharmacist I to another barangay? Open Manage Account on that user, change the Facility dropdown, and save.",
    ],
    watchOutFor:
      "Pharmacist I and BHW cannot change their own assigned facility inside Profile Settings — all facility transfers MUST be done here by Pharmacist II.",
    keywords: ["user management", "users", "pending approval", "role", "assign facility", "manage account", "approve user"],
  },
  {
    id: "mod-activity-logs",
    title: "Activity Logs",
    route: "/activity-logs",
    category: "admin",
    categories: ["admin", "tutorials"],
    roles: ["ALL"],
    roleLabel: "All Roles (Role-Scoped Audit Trail)",
    summary:
      "Immutable chronological audit ledger recording user logins, stock receipts, dispensing, request approvals, stock returns, threshold edits, and exports.",
    functionalities: [
      "Chronological timeline showing actor name, module, action type, timestamp, and detailed metadata.",
      "Filtering by keyword, module, or action to investigate stock discrepancies or compliance questions.",
    ],
    howToUseSteps: [
      "Open Activity Logs from the sidebar under System.",
      "Use search/filter controls to narrow down a specific medicine, user, module (e.g., Dispensing, Requests, Inventory), or timeframe.",
      "Click/inspect log entries to verify who approved a request, voided a dispensing transaction, or adjusted a safety threshold.",
    ],
    watchOutFor:
      "Activity Logs are append-only for accountability; offline actions appear once the terminal syncs its Outbox to Supabase.",
    keywords: ["activity logs", "audit", "history", "who changed", "compliance", "timeline"],
  },
  {
    id: "mod-notifications",
    title: "Notifications",
    route: "/notifications",
    category: "admin",
    categories: ["admin", "tutorials"],
    roles: ["ALL"],
    roleLabel: "All Roles",
    summary:
      "System alert inbox tracking low-stock warnings, expiring batch alerts, requisition status updates, stock returns, and community program reminders.",
    functionalities: [
      "Accessible both via the full Notifications module in the sidebar AND the top-right Bell icon popover.",
      "Deep-link routing: clicking a notification in the Bell menu jumps straight to Requests, Stock Returns, Other Programs, or Notifications.",
      "Read/unread tracking with red badge counters in the header.",
    ],
    howToUseSteps: [
      "Click the Bell icon in the top header for your latest 5 unread alerts, or open Notifications from the sidebar for the complete list.",
      "Click a notification card to open the related operational module (Requests, Stock Returns, etc.) and mark it as read.",
    ],
    watchOutFor:
      "To get alerts when Excel/CSV reports finish exporting, keep 'Notification on Export' checked inside System Preferences (top-right gear icon).",
    keywords: ["notifications", "bell", "alerts", "unread", "low stock alert", "deep link"],
  },
  {
    id: "mod-settings",
    title: "Profile Settings & System Preferences",
    route: "/profile-settings",
    category: "admin",
    categories: ["admin", "tutorials"],
    roles: ["ALL"],
    roleLabel: "All Roles",
    summary:
      "Combines your Account Settings page (`/profile-settings` via bottom-left profile tile) and Desktop System Preferences modal (top-right Gear icon).",
    functionalities: [
      "Personal Details editing (First Name, Last Name, 09XXXXXXXXX Mobile Number) and Profile Avatar upload (2 MB limit, 7-day cooldown).",
      "Google Account (Gmail) linking & verified Gmail transfer ('Update Gmail'), plus 3-minute Password Reset emails.",
      "6-Digit Offline Passcode setup/change/removal for internet-free workstation unlocking.",
      "Session security ('Sign Out Other Devices') to revoke access on other web or desktop instances.",
      "System Preferences modal (top-right Gear icon): Default Download Folder picker, 4 Display/UI Scale presets (with Live Preview), Export Notifications toggle, Software Update checker, and Help Center / FAQ link.",
    ],
    howToUseSteps: [
      "For Account & Security: click your name/avatar at the bottom-left of the sidebar to open Profile Settings. Click Edit Profile to update name/phone, or use Account Security cards on the right to link Gmail, set up your 6-digit Passcode, or reset your password.",
      "For Desktop & Export Preferences: click the Gear icon in the top-right header to pick your Export Download folder, adjust UI Display Scale (Compact to Large), or check for app updates.",
      "Need help anytime? Open this full FAQ & Tutorial module from the System Preferences modal (top-right Gear icon).",
    ],
    watchOutFor:
      "Set up your 6-Digit Passcode BEFORE going into an area without internet! Also note that only Pharmacist II can change your assigned Health Facility in User Management.",
    keywords: ["profile settings", "system preferences", "settings", "gear icon", "passcode", "gmail", "ui scale", "download path", "updates", "faq"],
  },
];

export function filterFaqDataset({ query = "", category = "all", role = "ALL" } = {}) {
  const filterOpts = { query, category, role };
  const tutorials = SYSTEM_WORKFLOW_TUTORIALS.filter((item) => matchesFaqItem(item, filterOpts));
  const faqs = CONFUSING_TOPICS_FAQS.filter((item) => matchesFaqItem(item, filterOpts));
  const modules = MODULE_GUIDES.filter((item) => matchesFaqItem(item, filterOpts));

  const totalMatches = tutorials.length + faqs.length + modules.length;
  const keywordMatchCount = tokenizeFaqSearch(query).length
    ? [...tutorials, ...faqs, ...modules].reduce(
        (sum, item) => sum + countTermMatchesInStrings(collectSearchableStrings(item), query),
        0
      )
    : 0;

  return {
    tutorials,
    faqs,
    modules,
    totalMatches,
    keywordMatchCount,
  };
}

