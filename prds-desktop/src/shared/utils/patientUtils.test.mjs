import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPatientsCsv,
  buildPatientDispensingFacilityOptions,
  calculateAge,
  filterPatientHistoryRows,
  filterPatientsByArchiveMode,
  findDuplicatePatients,
  formatPatientArchivedAt,
  formatPatientAge,
  formatPatientCode,
  formatPatientDateOfBirth,
  formatPatientHistoryDateFilterLabel,
  formatPatientName,
  formatPatientRegisteredAt,
  formatPatientRegisteredBy,
  getPatientSortLabel,
  isArchivedPatient,
  isValidPatientName,
  matchesPatientFilters,
  matchesPatientHistoryDateFilter,
  normalizePatientText,
  partitionPatientsForExport,
  PATIENT_ARCHIVE_MODES,
  PATIENT_HISTORY_DATE_MODES,
  PATIENT_MANUAL_RECORD_TYPES,
  sanitizePatientName,
  sortPatients,
  formatDispensingPatientCategory,
  formatPatientCategory,
  isPriorityPatientCategory,
  normalizePatientCategory,
  suggestPatientCategory,
  validateManualPatientRecord,
  validatePatientForm,
} from "./patientUtils.js";

const samplePatient = {
  id: "p1",
  patient_code: "PRD-0001",
  first_name: "Maria",
  middle_name: "Santos",
  last_name: "Reyes",
  suffix: "Jr.",
  gender: "FEMALE",
  date_of_birth: "1990-05-15",
  contact_number: "+639171234567",
  address: "Purok 3, Barangay San",
  facility_id: "f1",
  facility: { id: "f1", facility_name: "San Barangay Health Center", facility_code: "BHW-01" },
  created_by: "u1",
  created_at: "2026-08-01T08:00:00Z",
};

const fixedToday = new Date("2026-08-15T00:00:00");

test("calculateAge handles birthdays and edge inputs", () => {
  assert.equal(calculateAge("1990-05-15", fixedToday), 36);
  assert.equal(calculateAge("2026-08-14", fixedToday), 0);
  assert.equal(calculateAge(""), null);
  assert.equal(calculateAge("not-a-date"), null);
});

test("formatPatientAge render age or em dash", () => {
  assert.equal(formatPatientAge("1990-05-15"), "36 yrs");
  assert.equal(formatPatientAge(null), "—");
});

test("formatPatientCode returns the code or an em dash", () => {
  assert.equal(formatPatientCode("PRD-0007"), "PRD-0007");
  assert.equal(formatPatientCode(""), "—");
  assert.equal(formatPatientCode(null), "—");
});

test("formatPatientDateOfBirth renders readable date", () => {
  assert.equal(formatPatientDateOfBirth("1990-05-15"), "May 15, 1990");
  assert.equal(formatPatientDateOfBirth(null), "—");
});

test("formatPatientRegisteredAt renders readable date", () => {
  assert.equal(formatPatientRegisteredAt("2026-08-01T08:00:00Z"), "Aug 1, 2026");
  assert.equal(formatPatientRegisteredAt(null), "—");
});

test("normalizePatientText trims and lowercases", () => {
  assert.equal(normalizePatientText("  Maria   Reyes "), "maria reyes");
});

test("matchesPatientFilters filters by query and facility", () => {
  assert.equal(matchesPatientFilters({ patient: samplePatient, query: "maria" }), true);
  assert.equal(matchesPatientFilters({ patient: samplePatient, query: "PRD-0001" }), true);
  assert.equal(matchesPatientFilters({ patient: samplePatient, query: "nonexistent" }), false);
  assert.equal(
    matchesPatientFilters({ patient: samplePatient, query: "", facilityId: "f1" }),
    true
  );
  assert.equal(
    matchesPatientFilters({ patient: samplePatient, query: "", facilityId: "f2" }),
    false
  );
});

test("findDuplicatePatients detects exact and name-only matches", () => {
  const patients = [
    samplePatient,
    {
      id: "p2",
      first_name: "Maria",
      middle_name: "Santos",
      last_name: "Reyes",
      date_of_birth: "1992-01-01",
    },
    { id: "p3", first_name: "Juan", last_name: "Cruz" },
  ];

  const exact = findDuplicatePatients({
    patients,
    formValues: {
      first_name: "Maria",
      middle_name: "Santos",
      last_name: "Reyes",
      date_of_birth: "1990-05-15",
    },
  });

  assert.equal(exact.exactMatches.length, 1);
  assert.equal(exact.exactMatches[0].id, "p1");
  assert.equal(exact.nameMatches.length, 1);
  assert.equal(exact.nameMatches[0].id, "p2");

  const nameOnly = findDuplicatePatients({
    patients,
    formValues: {
      first_name: "Maria",
      middle_name: "Santos",
      last_name: "Reyes",
      date_of_birth: "1993-03-03",
    },
  });

  assert.equal(nameOnly.exactMatches.length, 0);
  assert.equal(nameOnly.nameMatches.length, 2);

  const none = findDuplicatePatients({
    patients,
    formValues: { first_name: "Juan", last_name: "Cruz" },
  });

  assert.equal(none.exactMatches.length, 0);
  assert.equal(none.nameMatches.length, 1);

  const empty = findDuplicatePatients({
    patients,
    formValues: { first_name: "", last_name: "" },
  });

  assert.equal(empty.exactMatches.length, 0);
  assert.equal(empty.nameMatches.length, 0);
});

test("findDuplicatePatients honors excludeId", () => {
  const patients = [samplePatient];
  const result = findDuplicatePatients({
    excludeId: "p1",
    formValues: {
      first_name: "Maria",
      middle_name: "Santos",
      last_name: "Reyes",
      date_of_birth: "1990-05-15",
    },
    patients,
  });

  assert.equal(result.exactMatches.length, 0);
  assert.equal(result.nameMatches.length, 0);
});

test("sortPatients orders alphabetically by full name asc or desc", () => {
  const patients = [
    { id: "a", first_name: "MARIA", last_name: "Abad" },
    { id: "b", first_name: "Juan", last_name: "Cruz" },
    { id: "c", first_name: "ana", last_name: "Lopez" },
  ];

  assert.deepEqual(
    sortPatients({ patients, sortMode: "asc" }).map((patient) => patient.id),
    ["c", "b", "a"]
  );

  assert.deepEqual(
    sortPatients({ patients, sortMode: "desc" }).map((patient) => patient.id),
    ["a", "b", "c"]
  );

  assert.deepEqual(
    sortPatients({ patients }).map((patient) => patient.id),
    ["c", "b", "a"]
  );
});

test("getPatientSortLabel renders A-Z or Z-A", () => {
  assert.equal(getPatientSortLabel("asc"), "A–Z");
  assert.equal(getPatientSortLabel("desc"), "Z–A");
});

test("buildPatientsCsv produces quoted CSV with headers", () => {
  const csv = buildPatientsCsv({ patients: [samplePatient] });
  const lines = csv.split("\n");

  assert.equal(lines[0].includes("Patient Code"), true);
  assert.equal(lines[0].includes("Full Name"), true);
  assert.match(lines[1], /PRD-0001/);
  assert.match(lines[1], /Maria Santos Reyes Jr\./);

  const emptyCsv = buildPatientsCsv({ patients: [] });
  assert.equal(emptyCsv.split("\n").length, 1);
});

test("validatePatientForm checks required fields", () => {
  assert.equal(validatePatientForm({}), "First name is required.");
  assert.equal(
    validatePatientForm({ first_name: "Maria", last_name: "" }),
    "Last name is required."
  );
  assert.equal(
    validatePatientForm({ first_name: "Maria", last_name: "Reyes", gender: "" }),
    "Gender is required."
  );
  assert.equal(
    validatePatientForm({ first_name: "Maria", last_name: "Reyes", gender: "FEMALE" }),
    "Date of birth is required."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "2030-01-01",
    }),
    "Date of birth cannot be in the future."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
    }),
    "Facility is required."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
    }),
    ""
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria Clara",
      middle_name: "Dela Cruz",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
    }),
    ""
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria2",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
    }),
    "First name may only contain letters, hyphens, and apostrophes."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      middle_name: "Santos!",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
    }),
    "Middle name may only contain letters, hyphens, and apostrophes."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes-Cruz",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
    }),
    ""
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes#1",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
    }),
    "Last name may only contain letters, hyphens, and apostrophes."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1890-01-01",
      facility_id: "f1",
    }),
    "Date of birth cannot be older than 120 years."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
      contact_number: "09171234567",
    }),
    ""
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
      contact_number: "639171234567",
    }),
    ""
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
      contact_number: "0917 123 4567",
    }),
    ""
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
      contact_number: "12345",
    }),
    "Contact number must be an 11-digit Philippine mobile number starting with 09 (e.g. 0917 123 4567)."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
      contact_number: "08171234567",
    }),
    "Contact number must be an 11-digit Philippine mobile number starting with 09 (e.g. 0917 123 4567)."
  );
  assert.equal(
    validatePatientForm({
      first_name: "Maria",
      last_name: "Reyes",
      gender: "FEMALE",
      date_of_birth: "1990-05-15",
      facility_id: "f1",
      contact_number: "0917-abc",
    }),
    "Contact number must be an 11-digit Philippine mobile number starting with 09 (e.g. 0917 123 4567)."
  );
});

test("archive helpers separate active and archived records", () => {
  const patients = [
    { id: "active", archived_at: null },
    { id: "archived", archived_at: "2026-09-05T08:00:00Z" },
  ];

  assert.equal(formatPatientArchivedAt("2026-09-05T08:00:00Z"), "Sep 5, 2026");
  assert.equal(isArchivedPatient(patients[0]), false);
  assert.equal(isArchivedPatient(patients[1]), true);
  assert.deepEqual(
    filterPatientsByArchiveMode({ patients }).map((patient) => patient.id),
    ["active"]
  );
  assert.deepEqual(
    filterPatientsByArchiveMode({
      archiveMode: PATIENT_ARCHIVE_MODES.archived,
      patients,
    }).map((patient) => patient.id),
    ["archived"]
  );
  assert.deepEqual(
    filterPatientsByArchiveMode({
      archiveMode: PATIENT_ARCHIVE_MODES.all,
      patients,
    }).map((patient) => patient.id),
    ["active", "archived"]
  );
});

test("buildPatientsCsv adds archive fields for archive export", () => {
  const archivedPatient = {
    ...samplePatient,
    archive_reason: "Duplicate registration",
    archived_at: "2026-09-05T08:00:00Z",
  };
  const csv = buildPatientsCsv({
    archiveMode: PATIENT_ARCHIVE_MODES.archived,
    patients: [archivedPatient],
  });

  assert.equal(csv.split("\n")[0].includes("Archived"), true);
  assert.match(csv, /Duplicate registration/);
  assert.match(csv, /Sep 5, 2026/);
});

test("patient history date filters support exact date and date range modes", () => {
  const rows = [
    { id: "a", dispenseDate: "2026-08-01T08:00:00Z" },
    { id: "b", dispenseDate: "2026-08-20T08:00:00Z" },
    { id: "c", dispenseDate: "2026-09-01T08:00:00Z" },
  ];

  assert.equal(
    matchesPatientHistoryDateFilter({
      mode: PATIENT_HISTORY_DATE_MODES.date,
      row: rows[0],
      value: "2026-08-01",
    }),
    true
  );
  assert.deepEqual(
    filterPatientHistoryRows({
      end: "2026-08-31",
      mode: PATIENT_HISTORY_DATE_MODES.dateRange,
      rows,
      start: "2026-08-15",
    }).map((row) => row.id),
    ["b"]
  );
});

test("patient history date filters support month and month range modes", () => {
  const rows = [
    { id: "a", dispenseDate: "2026-03-01T08:00:00Z" },
    { id: "b", dispenseDate: "2026-04-20T08:00:00Z" },
    { id: "c", dispenseDate: "2026-06-01T08:00:00Z" },
  ];

  assert.deepEqual(
    filterPatientHistoryRows({
      mode: PATIENT_HISTORY_DATE_MODES.month,
      rows,
      value: "2026-04",
    }).map((row) => row.id),
    ["b"]
  );
  assert.deepEqual(
    filterPatientHistoryRows({
      end: "2026-05",
      mode: PATIENT_HISTORY_DATE_MODES.monthRange,
      rows,
      start: "2026-03",
    }).map((row) => row.id),
    ["a", "b"]
  );
});

test("formatPatientHistoryDateFilterLabel renders closed filter summaries", () => {
  assert.equal(formatPatientHistoryDateFilterLabel(), "All dates");
  assert.equal(
    formatPatientHistoryDateFilterLabel({
      mode: PATIENT_HISTORY_DATE_MODES.date,
      value: "2026-09-08",
    }),
    "Sep 8, 2026"
  );
  assert.equal(
    formatPatientHistoryDateFilterLabel({
      end: "2026-05",
      mode: PATIENT_HISTORY_DATE_MODES.monthRange,
      start: "2026-03",
    }),
    "Mar-May 2026"
  );
  assert.equal(
    formatPatientHistoryDateFilterLabel({
      end: "2026-09-12",
      mode: PATIENT_HISTORY_DATE_MODES.dateRange,
      start: "2026-09-01",
    }),
    "Sep 1-12, 2026"
  );
});

test("validateManualPatientRecord checks required manual history fields", () => {
  const valid = {
    dispense_date: "2026-08-01",
    facility_id: "f1",
    manual_dispensed_by: "Nurse Ana",
    medicine_id: "m1",
    needed_quantity: 10,
    prescribed_by: "Dr. Santos",
    quantity: 8,
  };

  assert.equal(validateManualPatientRecord({}), "Medicine is required.");
  assert.equal(
    validateManualPatientRecord({ ...valid, facility_id: "" }),
    "Dispensing facility is required."
  );
  assert.equal(validateManualPatientRecord({ ...valid, quantity: 0 }), "Released quantity must be greater than 0.");
  assert.equal(
    validateManualPatientRecord({ ...valid, needed_quantity: 5, quantity: 8 }),
    "Needed quantity cannot be lower than released quantity."
  );
  assert.equal(
    validateManualPatientRecord(
      { ...valid, needed_quantity: 12, record_type: PATIENT_MANUAL_RECORD_TYPES.barangayLog, quantity: 12 },
      { availableQuantity: 10 }
    ),
    "Released quantity exceeds the 10 quantity available at the dispensing facility."
  );
  assert.equal(validateManualPatientRecord(valid), "");
});

test("buildPatientDispensingFacilityOptions only includes current and patient facilities", () => {
  const facilities = [
    { id: "cho", facility_name: "City Health Office" },
    { id: "inayagan", facility_name: "Inayagan Barangay Health Center" },
    { id: "other", facility_name: "Other Barangay Health Center" },
  ];

  assert.deepEqual(
    buildPatientDispensingFacilityOptions({
      defaultFacilityId: "cho",
      facilities,
      patient: { facility_id: "inayagan" },
    }).map((facility) => facility.id),
    ["cho", "inayagan"]
  );

  assert.deepEqual(
    buildPatientDispensingFacilityOptions({
      defaultFacilityId: "inayagan",
      facilities,
      patient: { facility_id: "inayagan" },
    }).map((facility) => facility.id),
    ["inayagan"]
  );
});

test("isValidPatientName supports Filipino names with ñ, Ñ, accented characters, hyphens, and apostrophes", () => {
  // Valid names
  assert.equal(isValidPatientName("Juan"), true);
  assert.equal(isValidPatientName("Maria Clara"), true);
  assert.equal(isValidPatientName("Peña"), true);
  assert.equal(isValidPatientName("Niño"), true);
  assert.equal(isValidPatientName("Dela-Cruz"), true);
  assert.equal(isValidPatientName("Mary-Ann"), true);
  assert.equal(isValidPatientName("D'Angelo"), true);
  assert.equal(isValidPatientName("José"), true);
  assert.equal(isValidPatientName("Ángel"), true);
  assert.equal(isValidPatientName("O'Connor"), true);

  // Invalid names
  assert.equal(isValidPatientName(""), false);
  assert.equal(isValidPatientName("A"), false); // too short (< 2)
  assert.equal(isValidPatientName("Juan123"), false);
  assert.equal(isValidPatientName("Maria <script>"), false);
  assert.equal(isValidPatientName("Santos!"), false);
  assert.equal(isValidPatientName("Dela@Cruz"), false);
  assert.equal(isValidPatientName("A".repeat(51)), false); // too long (> 50)
});

test("sanitizePatientName removes HTML tags, angle brackets, and normalizes whitespace", () => {
  assert.equal(sanitizePatientName(""), "");
  assert.equal(sanitizePatientName(null), "");
  assert.equal(sanitizePatientName(undefined), "");
  assert.equal(sanitizePatientName("  Maria   Clara  "), "Maria Clara");
  assert.equal(sanitizePatientName("Maria<script>alert(1)</script>"), "Mariaalert(1)");
  assert.equal(sanitizePatientName("<b>Peña</b>"), "Peña");
  assert.equal(sanitizePatientName("Dela-Cruz<img src=x onerror=alert(1)>"), "Dela-Cruz");
  assert.equal(sanitizePatientName("<>D'Angelo<>"), "D'Angelo");
});

test("formatPatientRegisteredBy stamps name and role accurately", () => {
  // Pharmacist II
  assert.equal(
    formatPatientRegisteredBy({
      first_name: "Juan",
      last_name: "Dela Cruz",
      role: "PHARMA_II",
    }),
    "Juan Dela Cruz (Pharmacist II)"
  );

  // Pharmacist I
  assert.equal(
    formatPatientRegisteredBy({
      first_name: "Maria",
      last_name: "Santos",
      role: "PHARMA_I",
    }),
    "Maria Santos (Pharmacist I)"
  );

  // Barangay Health Worker
  assert.equal(
    formatPatientRegisteredBy({
      first_name: "Ana",
      last_name: "Reyes",
      role: "BHW",
    }),
    "Ana Reyes (Barangay Health Worker)"
  );

  // Without role
  assert.equal(
    formatPatientRegisteredBy({
      first_name: "Pedro",
      last_name: "Penduko",
    }),
    "Pedro Penduko"
  );

  // String value
  assert.equal(formatPatientRegisteredBy("Dr. Jose Rizal"), "Dr. Jose Rizal");

  // Fallback resolution via createdBy and fallbackUsers list
  const fallbackUsers = [
    { id: "u-101", first_name: "Clara", last_name: "Santos", role: "PHARMA_II" },
  ];
  assert.equal(
    formatPatientRegisteredBy(null, "u-101", fallbackUsers),
    "Clara Santos (Pharmacist II)"
  );

  // Missing author
  assert.equal(formatPatientRegisteredBy(null, null), "—");
  assert.equal(formatPatientRegisteredBy({}, null), "—");
});

test("buildPatientsCsv includes Registered By in header and row", () => {
  const patientWithRegistrar = {
    ...samplePatient,
    registered_by: {
      first_name: "Juan",
      last_name: "Dela Cruz",
      role: "PHARMA_II",
    },
  };
  const csv = buildPatientsCsv({ patients: [patientWithRegistrar] });
  const lines = csv.split("\n");

  assert.equal(lines[0].includes("Registered By"), true);
  assert.match(lines[1], /Juan Dela Cruz \(Pharmacist II\)/);
});

test("normalizePatientCategory maps invalid or missing to REGULAR", () => {
  assert.equal(normalizePatientCategory(), "REGULAR");
  assert.equal(normalizePatientCategory(""), "REGULAR");
  assert.equal(normalizePatientCategory("UNKNOWN"), "REGULAR");
  assert.equal(normalizePatientCategory("pwd"), "PWD");
  assert.equal(normalizePatientCategory("PREGNANT"), "PREGNANT");
  assert.equal(normalizePatientCategory("SENIOR_CITIZEN"), "SENIOR_CITIZEN");
  assert.equal(normalizePatientCategory("OTHER"), "OTHER");
});

test("formatPatientCategory formats labels correctly", () => {
  assert.equal(formatPatientCategory("REGULAR"), "None / Regular");
  assert.equal(formatPatientCategory(null), "None / Regular");
  assert.equal(formatPatientCategory("PWD"), "PWD");
  assert.equal(formatPatientCategory("PREGNANT"), "Pregnant");
  assert.equal(formatPatientCategory("SENIOR_CITIZEN"), "Senior Citizen");
  assert.equal(formatPatientCategory("OTHER"), "Other");
  assert.equal(formatPatientCategory("OTHER", "Bedridden"), "Other: Bedridden");
  assert.equal(formatPatientCategory("OTHER", "Other: Bedridden"), "Other: Bedridden");
  assert.equal(formatPatientCategory("OTHER", "Bedridden", { omitPrefix: true }), "Bedridden");
  assert.equal(formatDispensingPatientCategory("OTHER", "Brain Threemore"), "Brain Threemore");
  assert.equal(formatDispensingPatientCategory("OTHER", "Other: Brain Threemore"), "Brain Threemore");
  assert.equal(formatDispensingPatientCategory("OTHER", "OTHER: BRAIN THREEMORE"), "BRAIN THREEMORE");
  assert.equal(formatDispensingPatientCategory("OTHER", ""), "Other");
  assert.equal(formatDispensingPatientCategory("PWD"), "PWD");
});

test("isPriorityPatientCategory identifies priority lane categories", () => {
  assert.equal(isPriorityPatientCategory("REGULAR"), false);
  assert.equal(isPriorityPatientCategory(null), false);
  assert.equal(isPriorityPatientCategory("PWD"), true);
  assert.equal(isPriorityPatientCategory("PREGNANT"), true);
  assert.equal(isPriorityPatientCategory("SENIOR_CITIZEN"), true);
  assert.equal(isPriorityPatientCategory("OTHER"), true);
});

test("suggestPatientCategory suggests SENIOR_CITIZEN if age >= 60", () => {
  assert.equal(suggestPatientCategory("1950-01-01", "REGULAR"), "SENIOR_CITIZEN");
  assert.equal(suggestPatientCategory("1995-01-01", "REGULAR"), "REGULAR");
  assert.equal(suggestPatientCategory("1950-01-01", "PWD"), "PWD");
});

test("matchesPatientFilters supports categoryFilter", () => {
  const pwdPatient = { ...samplePatient, patient_category: "PWD" };
  const regPatient = { ...samplePatient, patient_category: "REGULAR" };

  assert.equal(matchesPatientFilters({ patient: pwdPatient, categoryFilter: "ALL" }), true);
  assert.equal(matchesPatientFilters({ patient: pwdPatient, categoryFilter: "PWD" }), true);
  assert.equal(matchesPatientFilters({ patient: pwdPatient, categoryFilter: "REGULAR" }), false);
  assert.equal(matchesPatientFilters({ patient: regPatient, categoryFilter: "REGULAR" }), true);
});

test("validatePatientForm requires category description if OTHER selected", () => {
  const base = {
    first_name: "Maria",
    last_name: "Reyes",
    gender: "FEMALE",
    date_of_birth: "1990-05-15",
    facility_id: "f1",
    patient_category: "OTHER",
    patient_category_other: "",
  };
  assert.equal(validatePatientForm(base), "Please specify the category when selecting 'Other'.");
  assert.equal(validatePatientForm({ ...base, patient_category_other: "Bedridden" }), "");
});

test("partitionPatientsForExport preserves all patients when categoryFilter is ALL and splits active vs archived", () => {
  const list = [
    { ...samplePatient, id: "p-1", first_name: "Ana", last_name: "Reyes", patient_category: "PWD", archived_at: null },
    { ...samplePatient, id: "p-2", first_name: "Ben", last_name: "Cruz", patient_category: "REGULAR", archived_at: null },
    { ...samplePatient, id: "p-3", first_name: "Cara", last_name: "Lim", patient_category: "SENIOR_CITIZEN", archived_at: "2026-11-01T00:00:00Z" },
  ];

  const allResult = partitionPatientsForExport({
    patients: list,
    categoryFilter: "ALL",
  });
  assert.deepEqual(
    allResult.activePatients.map((p) => p.id),
    ["p-1", "p-2"]
  );
  assert.deepEqual(
    allResult.archivedPatients.map((p) => p.id),
    ["p-3"]
  );

  const pwdOnly = partitionPatientsForExport({
    patients: list,
    categoryFilter: "PWD",
  });
  assert.deepEqual(
    pwdOnly.activePatients.map((p) => p.id),
    ["p-1"]
  );
  assert.equal(pwdOnly.archivedPatients.length, 0);
});
