alter table public.patients
  add column if not exists patient_category text not null default 'REGULAR',
  add column if not exists patient_category_other text;

update public.patients
set patient_category = 'REGULAR'
where patient_category is null;

create index if not exists idx_patients_category
  on public.patients(patient_category);

create index if not exists idx_patients_facility_category
  on public.patients(facility_id, patient_category);

