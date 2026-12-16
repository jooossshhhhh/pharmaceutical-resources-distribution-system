const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;

export function getLocalTodayIso(referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const day = String(referenceDate.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseIsoDayUtcMs(dateStr) {
  const match = ISO_DATE_RE.exec(String(dateStr || "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

export function getDayDiffIso(targetDateStr, todayIso = getLocalTodayIso()) {
  const targetMs = parseIsoDayUtcMs(targetDateStr);
  const todayMs = parseIsoDayUtcMs(todayIso);
  if (targetMs === null || todayMs === null) return null;
  return Math.round((targetMs - todayMs) / 86400000);
}

export function getProgramScheduleState(programDate, todayIso = getLocalTodayIso()) {
  const diff = getDayDiffIso(programDate, todayIso);
  if (diff === null) {
    return {
      isToday: false,
      isTomorrow: false,
      isOverdue: false,
      overdueDays: 0,
      relativeBadge: null,
    };
  }

  if (diff === 0) {
    return {
      isToday: true,
      isTomorrow: false,
      isOverdue: false,
      overdueDays: 0,
      relativeBadge: {
        label: "Today",
        style: "bg-[#E8F5F1] text-[#2D7A5D] ring-[#4C9F80]/30",
      },
    };
  }

  if (diff === 1) {
    return {
      isToday: false,
      isTomorrow: true,
      isOverdue: false,
      overdueDays: 0,
      relativeBadge: {
        label: "Tomorrow",
        style: "bg-[#e6f0f7] text-[#34769B] ring-[#34769B]/30",
      },
    };
  }

  if (diff < 0) {
    const overdueDays = Math.abs(diff);
    return {
      isToday: false,
      isTomorrow: false,
      isOverdue: true,
      overdueDays,
      relativeBadge: {
        label: `Overdue · ${overdueDays}d`,
        style: "bg-[#FBE9E3] text-[#8F3F2B] ring-[#D9826B]/40",
      },
    };
  }

  return {
    isToday: false,
    isTomorrow: false,
    isOverdue: false,
    overdueDays: 0,
    relativeBadge: null,
  };
}

export function classifyDuePrograms(programs = [], todayIso = getLocalTodayIso()) {
  const scheduledTodayPrograms = [];
  const overduePrograms = [];

  for (const program of programs || []) {
    if (!program) continue;
    const status = String(program.status || "UPCOMING").trim().toUpperCase();
    if (status !== "UPCOMING" || !program.program_date) continue;

    const { isToday, isOverdue } = getProgramScheduleState(program.program_date, todayIso);
    if (isToday) {
      scheduledTodayPrograms.push(program);
    } else if (isOverdue) {
      overduePrograms.push(program);
    }
  }

  return { scheduledTodayPrograms, overduePrograms };
}

export function buildScheduledProgramNotificationCopy(program, todayIso = getLocalTodayIso()) {
  if (!program?.program_date) return null;
  const status = String(program.status || "UPCOMING").trim().toUpperCase();
  if (status !== "UPCOMING") return null;

  const scheduleState = getProgramScheduleState(program.program_date, todayIso);
  if (!scheduleState.isToday && !scheduleState.isOverdue) {
    return null;
  }

  const totalUnits = (program.medicines || []).reduce(
    (sum, m) => sum + Number(m?.quantity_allocated ?? m?.quantity_used ?? 0),
    0
  );
  const unitsLabel = `${totalUnits.toLocaleString()} reserved unit${totalUnits === 1 ? "" : "s"}`;

  if (scheduleState.isToday) {
    return {
      isOverdue: false,
      overdueDays: 0,
      markerKey: `[PROGRAM_DUE:${program.id}:${program.program_date}]`,
      fallbackId: `prog_due_${program.id}_${program.program_date}`,
      title: "Scheduled Program Today",
      message: `"${program.program_name}" is scheduled for today (${program.program_date}) with ${unitsLabel}. Mark it as In Progress when the outreach begins.`,
    };
  }

  const overdueAgo =
    scheduleState.overdueDays === 1 ? "1 day ago" : `${scheduleState.overdueDays} days ago`;

  return {
    isOverdue: true,
    overdueDays: scheduleState.overdueDays,
    markerKey: `[PROGRAM_OVERDUE:${program.id}:${program.program_date}]`,
    fallbackId: `prog_overdue_${program.id}_${program.program_date}`,
    title: "Overdue Program Schedule",
    message: `"${program.program_name}" was scheduled for ${program.program_date} (${overdueAgo}) with ${unitsLabel}. Mark it as In Progress or reschedule it.`,
  };
}

