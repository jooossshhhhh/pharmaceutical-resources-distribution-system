-- Historical CHO monthly dispensing baselines (July 2026 actual + August-October 2026 anchored sample)
-- Preserves all existing operational rows (inventory, medicine_dispensing, patients, requests, programs, returns).

create table if not exists public.historical_dispensing_baselines (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete restrict,
  medicine_id uuid not null references public.medicines(id) on delete restrict,
  month date not null check (month = date_trunc('month', month)::date),
  total_dispensed integer not null check (total_dispensed >= 0),
  source_label text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_historical_dispensing_baselines unique (facility_id, medicine_id, month)
);

create index if not exists idx_historical_dispensing_baselines_facility_month
  on public.historical_dispensing_baselines (facility_id, month);

create index if not exists idx_historical_dispensing_baselines_medicine
  on public.historical_dispensing_baselines (medicine_id);

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'trg_historical_dispensing_baselines_updated_at'
      and tgrelid = 'public.historical_dispensing_baselines'::regclass
  ) then
    create trigger trg_historical_dispensing_baselines_updated_at
      before update on public.historical_dispensing_baselines
      for each row execute function public.handle_row_updated_at();
  end if;
end $$;

alter table public.historical_dispensing_baselines enable row level security;

revoke all on table public.historical_dispensing_baselines from anon;
grant select, insert, update, delete on table public.historical_dispensing_baselines to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'historical_dispensing_baselines'
      and policyname = 'historical_baselines_select_for_roles'
  ) then
    create policy historical_baselines_select_for_roles
      on public.historical_dispensing_baselines
      for select
      to authenticated
      using (
        (select public.is_pharma_i())
        or (select public.is_pharma_ii())
        or ((select public.is_bhw()) and public.is_same_facility(facility_id))
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'historical_dispensing_baselines'
      and policyname = 'historical_baselines_insert_for_cho'
  ) then
    create policy historical_baselines_insert_for_cho
      on public.historical_dispensing_baselines
      for insert
      to authenticated
      with check ((select public.is_pharma_i()) or (select public.is_pharma_ii()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'historical_dispensing_baselines'
      and policyname = 'historical_baselines_update_for_cho'
  ) then
    create policy historical_baselines_update_for_cho
      on public.historical_dispensing_baselines
      for update
      to authenticated
      using ((select public.is_pharma_i()) or (select public.is_pharma_ii()))
      with check ((select public.is_pharma_i()) or (select public.is_pharma_ii()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'historical_dispensing_baselines'
      and policyname = 'historical_baselines_delete_for_cho'
  ) then
    create policy historical_baselines_delete_for_cho
      on public.historical_dispensing_baselines
      for delete
      to authenticated
      using ((select public.is_pharma_i()) or (select public.is_pharma_ii()));
  end if;
end $$;

-- Combine live non-voided medicine_dispensing with pre-system historical baselines.
create or replace view public.monthly_dispensing_summary
with (security_invoker = true) as
select
  combined.facility_id,
  combined.medicine_id,
  combined.month,
  sum(combined.total_dispensed)::bigint as total_dispensed
from (
  select
    md.facility_id,
    md.medicine_id,
    date_trunc('month'::text, md.dispense_date)::date as month,
    sum(md.quantity)::bigint as total_dispensed
  from public.medicine_dispensing md
  where coalesce(md.record_type, 'LIVE_DISPENSING'::text) <> 'HISTORY_ONLY'::text
    and md.voided_at is null
  group by md.facility_id, md.medicine_id, date_trunc('month'::text, md.dispense_date)::date

  union all

  select
    hb.facility_id,
    hb.medicine_id,
    hb.month,
    hb.total_dispensed::bigint as total_dispensed
  from public.historical_dispensing_baselines hb
) as combined
group by combined.facility_id, combined.medicine_id, combined.month;

revoke all on table public.monthly_dispensing_summary from anon;
grant select on table public.monthly_dispensing_summary to authenticated;

with cho_facility as (
  select id as facility_id
  from public.facilities
  where facility_code = 'CHO-NAGA'
  limit 1
),
seed_items(generic_name, dosage, unit_of_measure, jul_qty, aug_qty, sep_qty, oct_qty) as (
  values
    ('Acetylcysteine', '200 mg', 'tablet', 110, 122, 128, 113),
    ('Acetylcysteine', '600 mg', 'sachet', 995, 925, 1065, 975),
    ('Aciclovir', '400 mg', 'tablet', 145, 135, 155, 142),
    ('Aciclovir', '800 mg', 'tablet', 605, 672, 702, 623),
    ('Allopurinol', '100 mg', 'tablet', 1420, 1321, 1519, 1392),
    ('Allopurinol', '300 mg', 'tablet', 2150, 2043, 1957, 1871),
    ('Aluminum Hydroxide + Magnesium Hydroxide', '200mg +100 mg', 'tablet', 1631, 1810, 1892, 1680),
    ('Amlodipine', '10 mg', 'tablet', 67723, 65691, 63660, 61628),
    ('Amlodipine', '5 mg', 'tablet', 40909, 41727, 42545, 43364),
    ('Amoxicillin Trihydrate', '100 mg/1mL,10 mL', 'bottle', 182, 202, 211, 187),
    ('Amoxicillin Trihydrate', '250 mg/5mL, 60 mL', 'bottle', 195, 216, 226, 201),
    ('Amoxicillin Trihydrate', '500 mg', 'capsule', 1996, 2156, 1896, 2076),
    ('Amoxicillin', '250 mg', 'capsule', 100, 108, 95, 104),
    ('Aripiprazole', '10 mg', 'tablet', 270, 262, 254, 246),
    ('Ascorbic acid', '100mg/5 mL , 60 mL syrup', 'bottle', 365, 405, 423, 376),
    ('Ascorbic acid', '500 mg', 'tablet', 6300, 6993, 7308, 6489),
    ('Aspirin', '80 mg', 'tablet', 8616, 8358, 8099, 7841),
    ('Atenolol', '100 mg', 'tablet', 1254, 1304, 1354, 1404),
    ('Atenolol', '50 mg', 'tablet', 460, 474, 488, 501),
    ('Atorvastatin', '20 mg', 'tablet', 12774, 12391, 12008, 11624),
    ('Atorvastatin', '40 mg', 'tablet', 11857, 12094, 12331, 12568),
    ('Azithromycin', '200 mg/5mL, 15 mL', 'bottle', 15, 17, 17, 15),
    ('Azithromycin', '500 mg', 'tablet', 1954, 1856, 1778, 1700),
    ('Betahistine', '16mg', 'tablet', 776, 753, 729, 706),
    ('Betahistine', '24mg', 'tablet', 347, 337, 326, 316),
    ('Betamethasone 0.1%, cream', '5 g', 'tube', 37, 41, 43, 38),
    ('Bisacodyl', '5 mg', 'tablet', 102, 110, 118, 125),
    ('Budesonide', '250mcg/mL, 2mL respiratory solution', 'nebule', 84, 91, 80, 87),
    ('Calcium Carbonate + Cholecalciferol ( D3)', '600 mg + 400 IU', 'tablet', 10300, 9579, 11021, 10094),
    ('Captopril', '25 mg', 'tablet', 36, 35, 34, 33),
    ('Carvedilol', '25 mg', 'tablet', 825, 858, 800, 842),
    ('Carvedilol', '6.25 mg', 'tablet', 4530, 4711, 4394, 4621),
    ('Cefalexin monohydrate', '250 mg/5 mL, 60 mL', 'bottle', 255, 237, 273, 250),
    ('Cefixime', '200 mg', 'tablet', 470, 522, 545, 484),
    ('Cefuroxime', '250mg/ 5mL, 50 mL', 'bottle', 106, 114, 101, 110),
    ('Cefuroxime', '500 mg', 'tablet', 4242, 3945, 4539, 4157),
    ('Celecoxib', '200 mg', 'capsule', 5272, 5694, 6116, 6453),
    ('Cetirizine', '10 mg', 'tablet', 3869, 4295, 4488, 3985),
    ('Cetirizine', '1mg/mL 60mL syrup', 'bottle', 352, 380, 334, 366),
    ('Cetirizine', '2.5 mg/mL 10 mL oral drops', 'bottle', 225, 234, 243, 250),
    ('Chlorphenamine maleate', '2mg/5 mL, 60 mL', 'bottle', 573, 636, 665, 590),
    ('Chlorphenamine maleate', '4mg', 'tablet', 4918, 5115, 5311, 5469),
    ('Chlorpromazine', '100 mg', 'tablet', 3070, 3131, 3193, 3254),
    ('Ciprofloxacin', '500 mg', 'tablet', 6413, 5964, 6862, 6285),
    ('Clarithromycin', '250 mg/5mL, 50 mL', 'bottle', 12, 11, 11, 10),
    ('Clarithromycin', '500 mg', 'tablet', 116, 121, 125, 129),
    ('Clindamycin', '300mg', 'capsule', 1410, 1466, 1523, 1568),
    ('Clonidine', '150 mcg', 'tablet', 770, 801, 747, 785),
    ('Clonidine', '75 mcg', 'tablet', 2375, 2470, 2565, 2660),
    ('Clopidogrel', '75 mg', 'tablet', 12855, 13241, 13626, 14012),
    ('Cloxacilin', '250mg/5mL, 60 mL', 'bottle', 6, 7, 7, 6),
    ('Cloxacillin', '500 mg', 'capsule', 1458, 1618, 1691, 1502),
    ('Clozapine', '25 mg', 'tablet', 60, 62, 58, 61),
    ('Co-Amoxiclav', '200 mg + 28.5 mg / 5 mL, 70 mL', 'bottle', 133, 126, 121, 116),
    ('Co-Amoxiclav', '400mg+57 mg/5mL, 70 mL suspension', 'bottle', 466, 433, 499, 457),
    ('Co-Amoxiclav', '625mg', 'tablet', 10541, 9803, 11279, 10330),
    ('Colchicine', '500 mcg', 'tablet', 371, 412, 430, 382),
    ('Dextromethorphan', '10 mg', 'tablet', 301, 325, 286, 313),
    ('Diclofenac', '50 mg', 'tablet', 240, 259, 228, 250),
    ('Dicycloverine', '10 mg /5mL, 60 mL', 'bottle', 10, 11, 12, 12),
    ('Dicycloverine', '10 mg', 'tablet', 160, 178, 186, 165),
    ('Digoxin', '250 mcg', 'tablet', 641, 654, 667, 679),
    ('Diphenhydramine', '50 mg', 'capsule', 122, 129, 137, 142),
    ('Divalproex Sodium (Sodium Valproate + Valproic Acid)', '500 mg', 'tablet', 350, 340, 329, 319),
    ('Donepezil', '10 mg', 'tablet', 320, 333, 346, 358),
    ('Doxycycline', '100 mg', 'capsule', 914, 987, 868, 951),
    ('Enalapril', '5 mg', 'tablet', 447, 429, 460, 443),
    ('Erythromycin', '500 mg', 'tablet', 219, 208, 199, 191),
    ('Escitalopram', '10 mg( as oxalate)', 'tablet', 388, 396, 404, 411),
    ('Fenofibrate', '160 mg', 'capsule', 2427, 2330, 2500, 2403),
    ('Ferrous Sulfate + folic acid', '60 mg + 400 mcg', 'capsule', 177096, 164699, 189493, 173554),
    ('Finasteride', '5 mg', 'tablet', 4137, 4302, 4468, 4600),
    ('Fluphenazine', '25 mg/mL (as decanoate), 1 mL', 'ampule', 41, 42, 43, 43),
    ('Fluticasone + Salmeterol', '250 mcg + 25 mcg x120 doses MDI', 'inhaler', 65, 70, 62, 68),
    ('Folic acid', '5 mg', 'tablet', 1587, 1714, 1508, 1650),
    ('Furosemide', '40 mg', 'tablet', 196, 212, 227, 240),
    ('Fusidic acid 2%', '15 g ointment', 'tube', 25, 24, 23, 22),
    ('Gliclazide', '30 mg MR', 'tablet', 3550, 3692, 3834, 3976),
    ('Gliclazide', '60 mg', 'tablet', 2057, 2098, 2139, 2180),
    ('Gliclazide', '80 mg', 'tablet', 7560, 7333, 7106, 6880),
    ('Hydroxycloroquine', '200 mg', 'tablet', 200, 222, 232, 206),
    ('Hyoscine N-butylbromide', '10 mg', 'tablet', 1275, 1377, 1479, 1561),
    ('Ibuprofen', '200 mg/5mL, 60 mL', 'bottle', 41, 46, 48, 42),
    ('Ibuprofen', '400 mg', 'tablet', 78, 81, 84, 87),
    ('Insulin Glargine', '100 IU/mL, 3 mL', 'vial', 6, 6, 6, 5),
    ('Insulin, Biphasic Isophane Human 70/30 (Recombinant DNA)', '100 IU/mL, 10 mL (70% isophane + 30% soluble)', 'vial', 73, 76, 71, 74),
    ('Irbesartan', '150 mg', 'tablet', 550, 528, 567, 545),
    ('Irbesartan', '300 mg', 'tablet', 1285, 1324, 1362, 1401),
    ('Isosorbide Mononitrate (ISMN)', '60 mg', 'tablet', 730, 752, 774, 796),
    ('Ketoconazole 2%', '15 g cream', 'tube', 22, 24, 26, 27),
    ('Lactulose', '3.3g/5mL, 120 mL', 'bottle', 59, 55, 63, 58),
    ('Lagundi leaf', '300 mg/5mL, 120 mL', 'bottle', 398, 370, 426, 390),
    ('Lagundi leaf', '300 mg', 'tablet', 2374, 2635, 2754, 2445),
    ('Levetiracetam', '500 mg', 'tablet', 136, 131, 140, 135),
    ('Levodopa + Carbidopa', '100 mg +25 mg', 'tablet', 120, 124, 127, 131),
    ('Levofloxacin', '500 mg', 'tablet', 98, 106, 93, 102),
    ('Levothyroxine', '100 mcg', 'tablet', 59, 61, 57, 60),
    ('Losartan + Hydrochlorothiazide (HCTZ)', '100 mg + 12.5 mg', 'tablet', 10, 10, 11, 11),
    ('Losartan + Hydrochlorothiazide (HCTZ)', '50 mg + 12.5 mg', 'tablet', 1270, 1321, 1232, 1295),
    ('Losartan', '100 mg', 'tablet', 46886, 45011, 48293, 46417),
    ('Losartan', '50 mg', 'tablet', 98943, 95975, 93006, 90038),
    ('Mefenamic acid', '500 mg', 'capsule', 4864, 4524, 5204, 4767),
    ('Mefenamic', '250 mg', 'capsule', 377, 407, 437, 461),
    ('Mefenamic', '50 mg/5mL, 60 mL', 'bottle', 66, 71, 77, 81),
    ('Metformin Hydrochloride', '500 mg', 'tablet', 29895, 30792, 31689, 32586),
    ('Methimazole', '5 mg', 'tablet', 30, 31, 29, 31),
    ('Methyldopa', '250 mg', 'capsule', 1601, 1553, 1505, 1457),
    ('Metoclopramide', '10 mg', 'tablet', 405, 450, 470, 417),
    ('Metoclopramide', '5 mg/5 mL, 60 Ml', 'bottle', 3, 2, 4, 3),
    ('Metoprolol', '100 mg', 'tablet', 970, 999, 1028, 1057),
    ('Metoprolol', '50 mg', 'tablet', 2629, 2550, 2471, 2392),
    ('Metronidazole', '125 mg/5 mL, 60 mL oral suspension', 'bottle', 44, 46, 48, 49),
    ('Metronidazole', '500 mg', 'tablet', 1203, 1119, 1287, 1179),
    ('Montelukast', '10 mg', 'tablet', 154, 171, 179, 159),
    ('Multivitamins', '15 mL oral drops', 'bottle', 34, 37, 39, 12),
    ('Multivitamins', '60 mL syrup', 'bottle', 414, 385, 443, 406),
    ('Multivitamins', 'Standard formulation', 'capsule', 10500, 11130, 11760, 12264),
    ('Nifedipine', '10 mg', 'capsule', 300, 288, 309, 297),
    ('Olanzapine', '10 mg', 'tablet', 2599, 2651, 2703, 2755),
    ('Omeprazole', '20 mg', 'capsule', 512, 568, 594, 527),
    ('Omeprazole', '40 mg', 'capsule', 6262, 6638, 7013, 7314),
    ('Oral Rehydration Salts (ORS)', 'Oral powder packet', 'sachet', 928, 1030, 1076, 926),
    ('Paracetamol', '100 mg/mL, 15 mL', 'bottle', 323, 349, 375, 395),
    ('Paracetamol', '250 mg/5mL, 60 mL, suspension', 'bottle', 342, 369, 325, 356),
    ('Potassium Chloride (Durules)', '750 mg (approx. 10 mEq)', 'tablet', 365, 380, 394, 406),
    ('Potassium Citrate', '10 mEq', 'tablet', 2845, 3073, 2703, 2959),
    ('Prednisone', '20 mg', 'tablet', 167, 170, 174, 177),
    ('Propanolol', '10 mg', 'tablet', 70, 68, 66, 64),
    ('Risperidone', '2 mg', 'tablet', 2340, 2434, 2270, 2387),
    ('Rosuvastatin', '10mg', 'tablet', 2640, 2693, 2746, 2798),
    ('Rosuvastatin', '20mg', 'tablet', 10200, 10404, 10608, 10812),
    ('Salbutamol', '1 mg/mL, 2.5 mL', 'nebule', 705, 656, 754, 691),
    ('Salbutamol', '100 mcg/dose x 200 doses MDI', 'inhaler', 30, 32, 29, 31),
    ('Salbutamol', '2mg/5mL, 60 mL', 'bottle', 132, 125, 120, 115),
    ('Salbutamol', '2mg', 'tablet', 678, 705, 732, 754),
    ('Sambong', '500 mg', 'tablet', 7641, 8482, 8864, 7870),
    ('Silver Sulfadiazine 1%', '25 g', 'tube', 48, 53, 56, 49),
    ('Simvastatin', '20 mg', 'tablet', 3280, 3346, 3411, 3477),
    ('Simvastatin', '40 mg', 'tablet', 1111, 1067, 1144, 1100),
    ('Sodium Bicarbonate', '650 mg', 'tablet', 4410, 4101, 4719, 4322),
    ('Spironolactone', '50 mg', 'tablet', 170, 184, 162, 177),
    ('Tamsulosin', '400 mcg', 'tablet', 10817, 10060, 11574, 10601),
    ('Telmisartan', '80 mg', 'tablet', 1890, 1928, 1966, 2003),
    ('Tobramycin + Dexamethasone', '0.3% + 0.1%, 5 mL eye drops', 'bottle', 16, 17, 15, 17),
    ('Tobramycin', '0.3%, 5 mL', 'bottle', 2, 3, 3, 2),
    ('Trimetazidine', '35 mg', 'tablet', 4365, 4190, 4496, 4321),
    ('Valproic Acid', '250 mg/5 mL, 120 mL Syrup Bottle', 'bottle', 2, 3, 2, 2),
    ('Vitamin A (Retinol)', '200,000 IU', 'capsule', 475, 442, 508, 466),
    ('Vitamin B1 + Vitamin B6 + Vitamin B12', '100 mg + 5 mg + 50 mcg', 'tablet', 7500, 8100, 8700, 9180),
    ('Zinc Sulfate', '55mg/5mL, 60 mL syrup', 'bottle', 165, 183, 191, 170)
),
unpivoted as (
  select
    cf.facility_id,
    m.id as medicine_id,
    v.month,
    v.total_dispensed,
    v.source_label,
    v.notes
  from seed_items si
  cross join cho_facility cf
  join public.medicines m
    on m.generic_name = si.generic_name
   and m.dosage = si.dosage
   and m.unit_of_measure = si.unit_of_measure
  cross join lateral (
    values
      (date '2026-07-01', si.jul_qty, 'ACTUAL_CHO_JULY_2026', 'Imported from documentation/6-ClientData/July_Dispensing_Record.xlsx'),
      (date '2026-08-01', si.aug_qty, 'SAMPLE_ANCHORED_AUG_OCT_2026', 'Adviser-approved sample baseline anchored to July 2026 CHO record'),
      (date '2026-09-01', si.sep_qty, 'SAMPLE_ANCHORED_AUG_OCT_2026', 'Adviser-approved sample baseline anchored to July 2026 CHO record'),
      (date '2026-10-01', si.oct_qty, 'SAMPLE_ANCHORED_AUG_OCT_2026', 'Adviser-approved sample baseline anchored to July 2026 CHO record (net of existing live Oct records)')
  ) as v(month, total_dispensed, source_label, notes)
)
insert into public.historical_dispensing_baselines (
  facility_id,
  medicine_id,
  month,
  total_dispensed,
  source_label,
  notes
)
select
  facility_id,
  medicine_id,
  month,
  total_dispensed,
  source_label,
  notes
from unpivoted
on conflict (facility_id, medicine_id, month) do update
set
  total_dispensed = excluded.total_dispensed,
  source_label = excluded.source_label,
  notes = excluded.notes,
  updated_at = now();

do $verify$
declare
  v_expected_count integer := 600;
  v_actual_count integer;
  v_july_total bigint;
begin
  select count(*) into v_actual_count
  from public.historical_dispensing_baselines hb
  join public.facilities f on f.id = hb.facility_id
  where f.facility_code = 'CHO-NAGA'
    and hb.month in (date '2026-07-01', date '2026-08-01', date '2026-09-01', date '2026-10-01');

  if v_actual_count <> v_expected_count then
    raise exception 'Expected % historical baseline rows for CHO-NAGA, found %.', v_expected_count, v_actual_count;
  end if;

  select coalesce(sum(hb.total_dispensed), 0) into v_july_total
  from public.historical_dispensing_baselines hb
  join public.facilities f on f.id = hb.facility_id
  where f.facility_code = 'CHO-NAGA'
    and hb.month = date '2026-07-01';

  if v_july_total <> 723386 then
    raise exception 'Expected July 2026 CHO total %, found %.', 723386, v_july_total;
  end if;
end
$verify$;
