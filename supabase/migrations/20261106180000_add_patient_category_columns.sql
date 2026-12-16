/*
=====================================================
Add Patient Category Columns - 2026-11-06

Purpose:
- Classify patients into categories:
  - REGULAR (None / Regular - default)
  - PWD (Person with Disability)
  - PREGNANT (Pregnant)
  - SENIOR_CITIZEN (Senior Citizen 60+)
  - OTHER (Custom category specified in patient_category_other)
- Enable Priority Lane releasing in Dispensing module.
=====================================================
*/

alter table public.patients
  add column if not exists patient_category text not null default 'REGULAR',
  add column if not exists patient_category_other text;

-- Backfill any nulls to REGULAR
update public.patients
set patient_category = 'REGULAR'
where patient_category is null;

create index if not exists idx_patients_category
  on public.patients(patient_category);

create index if not exists idx_patients_facility_category
  on public.patients(facility_id, patient_category);

