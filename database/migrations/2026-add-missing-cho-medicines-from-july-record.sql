-- Add 6 missing CHO medicines observed in documentation/6-ClientData/July_Dispensing_Record.xlsx.
-- Uses existing CHO medicine category labels and ON CONFLICT DO NOTHING for idempotency.

insert into public.medicines (
  generic_name,
  dosage,
  unit_of_measure,
  categories
)
values
  (
    'Diclofenac',
    '50 mg',
    'tablet',
    array['Anti-Inflammatory & Symptom Relief Meds']
  ),
  (
    'Donepezil',
    '10 mg',
    'tablet',
    array['Mental Health Program']
  ),
  (
    'Fluphenazine',
    '25 mg/mL (as decanoate), 1 mL',
    'ampule',
    array['Mental Health Program']
  ),
  (
    'Losartan + Hydrochlorothiazide (HCTZ)',
    '100 mg + 12.5 mg',
    'tablet',
    array['Cardiovascular Meds']
  ),
  (
    'Tobramycin',
    '0.3%, 5 mL',
    'bottle',
    array['Anti-Infectives']
  ),
  (
    'Tobramycin + Dexamethasone',
    '0.3% + 0.1%, 5 mL eye drops',
    'bottle',
    array['Anti-Infectives']
  )
on conflict (generic_name, dosage, unit_of_measure) do nothing;

