import assert from "node:assert/strict";
import test from "node:test";

import {
  canFilterNotificationsByAllRoles,
  filterDailyHeaderNotifications,
  getLocalDateString,
  getNotificationCategory,
  getNotificationCategoryDetails,
  getNotificationPanelLabel,
  getStockAlertNavigationTarget,
  getVisibleNotifications,
  isFacilityNotification,
  matchesNotificationDateFilter,
  matchesNotificationFilters,
  normalizeNotificationReadArgs,
  parseStockAlertNotification,
} from "./notificationUtils.js";

const notifications = [
  {
    id: "admin-system",
    user_id: "admin",
    title: "Account Approved",
    message: "Your PRDS account has been approved.",
    is_read: false,
    created_at: "2026-07-26T02:00:00.000Z",
    recipient_role: "PHARMA_II",
    recipient_facility_id: "cho",
    facility_name: "City Of Naga Health Office",
  },
  {
    id: "pharma-request",
    user_id: "pharma",
    title: "Request Approved",
    message: "Medicine request from Palompon District Hospital was approved.",
    is_read: true,
    created_at: "2026-07-25T02:00:00.000Z",
    recipient_role: "PHARMA_I",
    recipient_facility_id: "cho",
    facility_name: "City Of Naga Health Office",
  },
  {
    id: "bhw-low-stock-own-facility",
    user_id: "bhw-one",
    title: "Critical Low Stock",
    message: "Insulin Regular is down to 20 vials.",
    is_read: false,
    created_at: "2026-07-24T02:00:00.000Z",
    recipient_role: "BHW",
    recipient_facility_id: "hc-one",
    facility_name: "Tinaan",
  },
  {
    id: "bhw-transfer-other-facility",
    user_id: "bhw-two",
    title: "Transfer Completed",
    message: "Stock transfer completed.",
    is_read: false,
    created_at: "2026-07-23T02:00:00.000Z",
    recipient_role: "BHW",
    recipient_facility_id: "hc-two",
    facility_name: "LUTAC",
  },
];

test("detects notification categories from title and message", () => {
  assert.equal(getNotificationCategory(notifications[2]), "low_stock");
  assert.equal(getNotificationCategory(notifications[1]), "requests");
  assert.equal(getNotificationCategory(notifications[3]), "transfers");
  assert.equal(getNotificationCategory(notifications[0]), "system");
});

test("detects facility-related notifications", () => {
  assert.equal(isFacilityNotification(notifications[1]), true);
  assert.equal(isFacilityNotification(notifications[2]), true);
  assert.equal(isFacilityNotification(notifications[0]), false);
});

test("Pharma II can view all notifications", () => {
  assert.deepEqual(
    getVisibleNotifications(notifications, { id: "admin", role: "PHARMA_II" }).map(
      (notification) => notification.id
    ),
    [
      "admin-system",
      "pharma-request",
      "bhw-low-stock-own-facility",
      "bhw-transfer-other-facility",
    ]
  );
});

test("Pharma I can view only own notifications", () => {
  assert.deepEqual(
    getVisibleNotifications(notifications, { id: "pharma", role: "PHARMA_I" }).map(
      (notification) => notification.id
    ),
    ["pharma-request"]
  );
});

test("BHW can view only own notifications", () => {
  assert.deepEqual(
    getVisibleNotifications(notifications, {
      id: "bhw-one",
      role: "BHW",
      facility_id: "hc-one",
    }).map((notification) => notification.id),
    ["bhw-low-stock-own-facility"]
  );

  // Even if another user belongs to the same facility, BHW only sees own user_id
  assert.deepEqual(
    getVisibleNotifications(notifications, {
      id: "bhw-other-same-hc",
      role: "BHW",
      facility_id: "hc-one",
    }),
    []
  );
});

test("only Pharma II can filter notifications across all roles", () => {
  assert.equal(canFilterNotificationsByAllRoles("PHARMA_II"), true);
  assert.equal(canFilterNotificationsByAllRoles("PHARMA_I"), false);
  assert.equal(canFilterNotificationsByAllRoles("BHW"), false);
});

test("matches keyword, category, status, role, and facility filters", () => {
  assert.equal(
    matchesNotificationFilters(notifications[2], {
      category: "low_stock",
      currentUserId: "bhw-one",
      facilityId: "hc-one",
      keyword: "insulin",
      readFilter: "unread",
      roleFilter: "BHW",
    }),
    true
  );

  assert.equal(
    matchesNotificationFilters(notifications[2], {
      category: "requests",
      currentUserId: "bhw-one",
      facilityId: "ALL",
      keyword: "",
      readFilter: "all",
      roleFilter: "ALL",
    }),
    false
  );

  assert.equal(
    matchesNotificationFilters(notifications[0]),
    true
  );

  assert.equal(
    matchesNotificationFilters(notifications[0], {
      category: "all",
    }),
    true
  );
});

test("matches notification dates", () => {
  assert.equal(
    matchesNotificationDateFilter(notifications[0], {
      dateMode: "specific",
      specificDate: "2026-07-26",
    }),
    true
  );
  assert.equal(
    matchesNotificationDateFilter(notifications[3], {
      dateMode: "range",
      endDate: "2026-07-24",
      startDate: "2026-07-22",
    }),
    true
  );
});

test("builds notification panel label from filters", () => {
  assert.equal(
    getNotificationPanelLabel({
      category: "facility",
      dateMode: "range",
      endDate: "2026-07-26",
      facilityId: "hc-one",
      facilities: [{ id: "hc-one", facility_name: "Tinaan" }],
      readFilter: "unread",
      roleFilter: "BHW",
      roleOptions: [
        { value: "ALL", label: "All visible roles" },
        { value: "BHW", label: "Barangay Health Worker" },
      ],
      startDate: "2026-07-20",
    }),
    "Facility Notifications - Unread - Barangay Health Worker - Tinaan - 2026-07-20 to 2026-07-26"
  );
});

test("normalizes notification read updates from object and legacy arguments", () => {
  assert.deepEqual(
    normalizeNotificationReadArgs([
      { notificationId: "n-1", isRead: true, profileId: "user-1" },
    ]),
    { notificationId: "n-1", isRead: true, profileId: "user-1" }
  );
  assert.deepEqual(
    normalizeNotificationReadArgs(["n-2", false, "user-2"]),
    { notificationId: "n-2", isRead: false, profileId: "user-2" }
  );
});

test("detects facility category from notification content", () => {
  const facilityNotif = {
    id: "fac-1",
    title: "Facility Supply Allocation",
    message: "New supply allocated to Main Health Center station.",
  };
  assert.equal(getNotificationCategory(facilityNotif), "facility");
});


test("detects programs category from scheduled program notification content", () => {
  const progNotif = {
    id: "prog-1",
    recipient_facility_id: "cho",
    title: "Scheduled Program Today",
    message: '"Community Outreach" is scheduled for 2026-11-04 with 500 reserved units. Mark it as Ongoing when the outreach begins.',
  };
  assert.equal(getNotificationCategory(progNotif), "programs");
  assert.equal(isFacilityNotification(progNotif), true);
});

test("classifies follow-up referral and low/expiring stock alerts accurately", () => {
  const referralNotif = {
    id: "ref-1",
    recipient_facility_id: "fac-inayagan",
    title: "Patient Medicine Referred to Center",
    message: "Jherico Maurin's remaining Ascorbic acid 500 mg balance was referred to Inayagan Barangay Health Center for dispensing.",
  };
  const lowStockNotif = {
    id: "low-1",
    recipient_facility_id: "cho",
    title: "Low Stock Alert",
    message: "Amoxicillin 500mg at City Health Office is low (20 usable units left vs threshold of 50).",
  };
  const expiryNotif = {
    id: "exp-1",
    recipient_facility_id: "cho",
    title: "Expiring Medicine Batch Alert",
    message: "Paracetamol 500mg (Batch B1, 15 units) at City Health Office is expiring on 2026-11-30 (10 days left).",
  };

  assert.equal(getNotificationCategory(referralNotif), "facility");
  assert.equal(isFacilityNotification(referralNotif), true);
  assert.equal(getNotificationCategory(lowStockNotif), "low_stock");
  assert.equal(getNotificationCategory(expiryNotif), "low_stock");
});

test("parseStockAlertNotification and getStockAlertNavigationTarget redirect CHO to specific barangay inventory and isolate BHW to own facility", () => {
  const facilities = [
    { id: "fac-cho", facility_name: "City Health Office - City of Naga", facility_type: "CHO" },
    { id: "fac-inoburan", facility_name: "Inoburan Barangay Health Center", facility_type: "HEALTH_CENTER" },
    { id: "fac-naga", facility_name: "Main Health Center", facility_type: "HEALTH_CENTER" },
  ];
  const medicines = [
    { id: "med-1", generic_name: "Medroxyprogesterone Acetate", dosage: "150 mg/mL" },
    { id: "med-2", generic_name: "Ascorbic acid", dosage: "100 mg/mL" },
  ];

  const barangayCriticalAlert = {
    id: "n-1",
    user_id: "cho-user-1",
    recipient_facility_id: "fac-cho",
    title: "Critical Low Stock Alert",
    message:
      "Medroxyprogesterone Acetate 150 mg/mL at Inoburan Barangay Health Center is critically low (1 usable units left vs threshold of 50).",
  };

  const parsed = parseStockAlertNotification(barangayCriticalAlert, facilities, medicines);
  assert.equal(parsed.facilityId, "fac-inoburan");
  assert.equal(parsed.facilityName, "Inoburan Barangay Health Center");
  assert.equal(parsed.medicineName, "Medroxyprogesterone Acetate");
  assert.equal(parsed.stockFilter, "CRITICAL");
  assert.equal(parsed.inventoryTab, "DISPENSABLE");

  const choTarget = getStockAlertNavigationTarget(barangayCriticalAlert, {
    profile: { id: "cho-user-1", role: "PHARMA_I", facility_id: "fac-cho" },
    facilities,
    medicines,
  });
  assert.equal(choTarget.path, "/inventory");
  assert.deepEqual(choTarget.state, {
    facilityFilter: "fac-inoburan",
    facilityId: "fac-inoburan",
    filterMedicineName: "Medroxyprogesterone Acetate",
    stockFilter: "CRITICAL",
    inventoryTab: "DISPENSABLE",
  });

  // Same-facility BHW navigates strictly to /inventory-bhw without cross-facility filter access
  const bhwOwnTarget = getStockAlertNavigationTarget(barangayCriticalAlert, {
    profile: { id: "bhw-inoburan", role: "BHW", facility_id: "fac-inoburan" },
    facilities,
    medicines,
  });
  assert.equal(bhwOwnTarget.path, "/inventory-bhw");
  assert.deepEqual(bhwOwnTarget.state, {
    filterMedicineName: "Medroxyprogesterone Acetate",
    stockFilter: "CRITICAL",
    inventoryTab: "DISPENSABLE",
  });

  // BHW at a different barangay must NOT receive a cross-barangay redirect target
  const bhwOtherTarget = getStockAlertNavigationTarget(barangayCriticalAlert, {
    profile: { id: "bhw-other", role: "BHW", facility_id: "fac-naga" },
    facilities,
    medicines,
  });
  assert.equal(bhwOtherTarget, null);
});

test("matchesNotificationFilters matches barangay stock alerts via target_facility_id", () => {
  const choAlertForBarangay = {
    id: "n-2",
    user_id: "cho-user-2",
    recipient_role: "PHARMA_II",
    recipient_facility_id: "fac-cho",
    target_facility_id: "fac-inoburan",
    facility_name: "Inoburan Barangay Health Center",
    title: "Low Stock Alert",
    message: "Ascorbic acid 100 mg/mL at Inoburan Barangay Health Center is low (15 usable units left vs threshold of 50).",
    created_at: "2026-11-23T12:00:00.000Z",
    is_read: false,
  };

  assert.equal(
    matchesNotificationFilters(choAlertForBarangay, {
      facilityId: "fac-inoburan",
      category: "low_stock",
    }),
    true
  );
  assert.equal(
    matchesNotificationFilters(choAlertForBarangay, {
      facilityId: "fac-other",
      category: "low_stock",
    }),
    false
  );
});

test("parseStockAlertNotification parses concise out-of-stock, critical, low stock, and expiry formats", () => {
  const facilities = [
    { id: "fac-alpaco", facility_name: "Alpaco Barangay Health Center", facility_type: "HEALTH_CENTER" },
  ];
  const medicines = [
    { id: "med-ibu", generic_name: "Ibuprofen", dosage: "200 mg/5mL, 60 mL" },
    { id: "med-asc", generic_name: "Ascorbic acid", dosage: "100 mg/mL, 15 mL" },
  ];

  const low = parseStockAlertNotification(
    {
      title: "Low Stock Alert",
      message: "Ibuprofen 200 mg/5mL, 60 mL at Alpaco Barangay Health Center is low (10 remaining; min: 10).",
    },
    facilities,
    medicines
  );
  assert.equal(low.remainingUnits, 10);
  assert.equal(low.threshold, 10);
  assert.equal(low.isOutOfStock, false);
  assert.equal(low.specificBadgeLabel, "Low Stock");
  assert.equal(low.badgeTone, "amber");

  const zeroStock = parseStockAlertNotification(
    {
      title: "Critical Stock Alert",
      message: "Ascorbic acid 100 mg/mL, 15 mL at Alpaco Barangay Health Center is out of stock (0 remaining; min: 10).",
    },
    facilities,
    medicines
  );
  assert.equal(zeroStock.remainingUnits, 0);
  assert.equal(zeroStock.threshold, 10);
  assert.equal(zeroStock.isOutOfStock, true);
  assert.equal(zeroStock.isCritical, true);
  assert.equal(zeroStock.specificBadgeLabel, "Out of Stock");
  assert.equal(zeroStock.badgeTone, "red");
});

test("getNotificationCategoryDetails returns tailored category metadata without misleading Recipient labels", () => {
  const facilities = [
    { id: "fac-alpaco", facility_name: "Alpaco Barangay Health Center", facility_type: "HEALTH_CENTER" },
    { id: "fac-cho", facility_name: "City Health Office - City of Naga", facility_type: "CHO" },
  ];
  const medicines = [{ id: "med-ibu", generic_name: "Ibuprofen", dosage: "200 mg/5mL, 60 mL" }];

  const stockDetails = getNotificationCategoryDetails(
    {
      id: "n-stock",
      user_id: "cho-1",
      recipient_first_name: "Josh",
      recipient_last_name: "Laroa",
      recipient_role: "PHARMA_II",
      facility_name: "City Health Office - City of Naga",
      title: "Low Stock Alert",
      message: "Ibuprofen 200 mg/5mL, 60 mL at Alpaco Barangay Health Center is low (10 remaining; min: 10).",
      is_read: false,
    },
    { facilities, medicines, viewerRole: "PHARMA_II", currentUserId: "cho-1" }
  );

  assert.equal(stockDetails.badgeLabel, "Low Stock");
  assert.equal(stockDetails.badgeTone, "amber");
  assert.deepEqual(
    stockDetails.detailCards.map((c) => c.label),
    ["Facility", "Medicine", "Stock Level"]
  );
  assert.equal(stockDetails.detailCards[0].value, "Alpaco Barangay Health Center");
  assert.equal(stockDetails.detailCards[1].value, "Ibuprofen 200 mg/5mL, 60 mL");
  assert.equal(stockDetails.detailCards[2].value, "10 units remaining");
  assert.equal(stockDetails.detailCards[2].subtext, "Minimum threshold: 10 units");
  assert.equal(
    stockDetails.detailCards.some((c) => /recipient/i.test(c.label)),
    false
  );

  const otherBhwStockDetails = getNotificationCategoryDetails(
    {
      id: "n-bhw-stock",
      user_id: "bhw-1",
      recipient_first_name: "ForCoding",
      recipient_last_name: "Lawrence",
      recipient_role: "BHW",
      title: "Critical Stock Alert",
      message: "Ibuprofen 200 mg/5mL, 60 mL at Alpaco Barangay Health Center is out of stock (0 remaining; min: 10).",
      is_read: false,
    },
    { facilities, medicines, viewerRole: "PHARMA_II", currentUserId: "cho-1" }
  );
  assert.equal(otherBhwStockDetails.badgeLabel, "Out of Stock");
  assert.equal(otherBhwStockDetails.detailCards[3].label, "Alerted Staff");
  assert.equal(otherBhwStockDetails.detailCards[3].value, "ForCoding Lawrence");
});

test("filterDailyHeaderNotifications restricts popup to current day and respects daily clear timestamp", () => {
  const todayLocal = new Date(2026, 10, 24, 10, 0, 0);
  const todayKey = getLocalDateString(todayLocal);
  const yesterdayIso = new Date(2026, 10, 23, 21, 59, 0).toISOString();
  const morningIso = new Date(2026, 10, 24, 7, 30, 0).toISOString();
  const clearedAtIso = new Date(2026, 10, 24, 8, 0, 0).toISOString();
  const afternoonIso = new Date(2026, 10, 24, 14, 15, 0).toISOString();

  const items = [
    { id: "old-1", created_at: yesterdayIso },
    { id: "today-morning", created_at: morningIso },
    { id: "today-afternoon", created_at: afternoonIso },
  ];

  assert.deepEqual(
    filterDailyHeaderNotifications(items, { todayKey }).map((n) => n.id),
    ["today-morning", "today-afternoon"]
  );

  // After clearing at 08:00 AM today, morning entries stay hidden while newer afternoon alerts appear
  assert.deepEqual(
    filterDailyHeaderNotifications(items, {
      todayKey,
      clearedState: { date: todayKey, clearedAt: clearedAtIso },
    }).map((n) => n.id),
    ["today-afternoon"]
  );

  // Yesterday's clear state expires automatically when a new day starts
  const nextDayKey = getLocalDateString(new Date(2026, 10, 25, 0, 5, 0));
  assert.deepEqual(
    filterDailyHeaderNotifications(
      [{ id: "new-day-morning", created_at: new Date(2026, 10, 25, 0, 2, 0).toISOString() }],
      {
        todayKey: nextDayKey,
        clearedState: { date: todayKey, clearedAt: clearedAtIso },
      }
    ).map((n) => n.id),
    ["new-day-morning"]
  );
});
