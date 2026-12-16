import assert from "node:assert/strict";
import test from "node:test";
import {
  buildScheduledProgramNotificationCopy,
  classifyDuePrograms,
  getDayDiffIso,
  getProgramScheduleState,
} from "./otherProgramScheduleUtils.js";
import { getNotificationCategory } from "./notificationUtils.js";

test("getDayDiffIso and getProgramScheduleState accurately distinguish Today, Tomorrow, and Overdue dates", () => {
  const todayIso = "2026-11-19";

  assert.equal(getDayDiffIso("2026-11-19", todayIso), 0);
  assert.equal(getDayDiffIso("2026-11-20", todayIso), 1);
  assert.equal(getDayDiffIso("2026-11-18", todayIso), -1);

  const todayState = getProgramScheduleState("2026-11-19", todayIso);
  assert.equal(todayState.isToday, true);
  assert.equal(todayState.isOverdue, false);
  assert.equal(todayState.relativeBadge?.label, "Today");

  const tomorrowState = getProgramScheduleState("2026-11-20", todayIso);
  assert.equal(tomorrowState.isTomorrow, true);
  assert.equal(tomorrowState.relativeBadge?.label, "Tomorrow");

  const overdueState = getProgramScheduleState("2026-11-18", todayIso);
  assert.equal(overdueState.isToday, false);
  assert.equal(overdueState.isOverdue, true);
  assert.equal(overdueState.overdueDays, 1);
  assert.equal(overdueState.relativeBadge?.label, "Overdue · 1d");

  const futureState = getProgramScheduleState("2026-11-25", todayIso);
  assert.equal(futureState.relativeBadge, null);
});

test("classifyDuePrograms separates scheduled today programs from overdue programs and ignores non-upcoming", () => {
  const programs = [
    { id: "p-today", program_name: "Today Mission", program_date: "2026-11-19", status: "UPCOMING" },
    { id: "p-overdue", program_name: "Medical Mission", program_date: "2026-11-18", status: "UPCOMING" },
    { id: "p-future", program_name: "Next Week", program_date: "2026-11-26", status: "UPCOMING" },
    { id: "p-done", program_name: "Past Done", program_date: "2026-11-18", status: "COMPLETED" },
  ];

  const { scheduledTodayPrograms, overduePrograms } = classifyDuePrograms(programs, "2026-11-19");
  assert.deepEqual(scheduledTodayPrograms.map((p) => p.id), ["p-today"]);
  assert.deepEqual(overduePrograms.map((p) => p.id), ["p-overdue"]);
});

test("buildScheduledProgramNotificationCopy generates distinct overdue notification and categorizes under programs", () => {
  const todayNotif = buildScheduledProgramNotificationCopy(
    {
      id: "p1",
      program_name: "Nutrition Drive",
      program_date: "2026-11-19",
      status: "UPCOMING",
      medicines: [{ quantity_allocated: 200 }],
    },
    "2026-11-19"
  );
  assert.equal(todayNotif.title, "Scheduled Program Today");
  assert.equal(todayNotif.markerKey, "[PROGRAM_DUE:p1:2026-11-19]");
  assert.match(todayNotif.message, /scheduled for today \(2026-11-19\)/);

  const overdueNotif = buildScheduledProgramNotificationCopy(
    {
      id: "p2",
      program_name: "Medical Mission",
      program_date: "2026-11-18",
      status: "UPCOMING",
      medicines: [{ quantity_allocated: 500 }],
    },
    "2026-11-19"
  );
  assert.equal(overdueNotif.isOverdue, true);
  assert.equal(overdueNotif.title, "Overdue Program Schedule");
  assert.equal(overdueNotif.markerKey, "[PROGRAM_OVERDUE:p2:2026-11-18]");
  assert.match(overdueNotif.message, /was scheduled for 2026-11-18 \(1 day ago\)/);
  assert.equal(getNotificationCategory(overdueNotif), "programs");
});

