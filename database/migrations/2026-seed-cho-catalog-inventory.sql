-- Seed 185 unstocked catalog medicines for City Health Office (CHO-NAGA) only.
-- Splits procurement across the two confirmed City of Naga, Cebu partners:
--   PO 11-18-01: BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING (62 non-solid items)
--   PO 11-18-02: D&C DRUGSTORE AND GENERAL MERCHANDISE (123 oral solid items)
-- Unit costs follow Philippine DOH Drug Price Reference Index (DPRI) Median values.
-- Preserves all 27 existing manual public.inventory rows and 27 threshold rows untouched.

with cho_facility as (
  select id as facility_id
  from public.facilities
  where facility_code = 'CHO-NAGA'
),
seed_items (
  generic_name,
  dosage,
  unit_of_measure,
  po_number,
  supplier_name,
  supplier_address,
  supplier_contact,
  batch_number,
  brand_name,
  quantity,
  threshold,
  unit_cost,
  date_received,
  expiration_date
) as (
  values
    ('Acetylcysteine', '200 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118001', 'Ritemed', 212, 28, 8.44, date '2026-11-18', date '2027-08-31'),
    ('Acetylcysteine', '600 mg', 'sachet', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118002', 'Ritemed', 1782, 231, 22.40, date '2026-11-18', date '2027-09-30'),
    ('Aciclovir', '400 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118003', 'Ritemed', 259, 34, 11.15, date '2026-11-18', date '2027-10-31'),
    ('Aciclovir', '800 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118004', 'Ritemed', 1172, 152, 38.38, date '2026-11-18', date '2027-11-30'),
    ('Allopurinol', '100 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118005', 'Ritemed', 2543, 330, 1.36, date '2026-11-18', date '2027-12-31'),
    ('Allopurinol', '300 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118006', 'Ritemed', 3609, 468, 2.78, date '2026-11-18', date '2028-01-31'),
    ('Aluminum Hydroxide + Magnesium Hydroxide', '225mg +200 mg /5 mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118007', 'Ritemed', 60, 15, 30.00, date '2026-11-18', date '2028-02-29'),
    ('Amlodipine', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118008', 'Ritemed', 116417, 15092, 0.46, date '2026-11-18', date '2028-03-31'),
    ('Amlodipine', '5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118009', 'Ritemed', 75845, 9832, 0.33, date '2026-11-18', date '2028-04-30'),
    ('Amoxicillin', '250 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118010', 'Ritemed', 184, 24, 1.55, date '2026-11-18', date '2028-05-31'),
    ('Amoxicillin Trihydrate', '100 mg/1mL,10 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118011', 'Ritemed', 353, 46, 21.37, date '2026-11-18', date '2028-06-30'),
    ('Amoxicillin Trihydrate', '250 mg/5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118012', 'Ritemed', 378, 49, 70.00, date '2026-11-18', date '2027-08-31'),
    ('Amoxicillin Trihydrate', '500 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118013', 'Ritemed', 3656, 474, 2.75, date '2026-11-18', date '2027-09-30'),
    ('Aripiprazole', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118014', 'Ritemed', 155, 61, 39.98, date '2026-11-18', date '2027-10-31'),
    ('Aspirin', '80 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118015', 'Ritemed', 4937, 1921, 1.15, date '2026-11-18', date '2027-11-30'),
    ('Atenolol', '100 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118016', 'Ritemed', 797, 311, 3.00, date '2026-11-18', date '2027-12-31'),
    ('Atenolol', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118017', 'Ritemed', 289, 113, 2.55, date '2026-11-18', date '2028-01-31'),
    ('Atorvastatin', '20 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118018', 'Ritemed', 41477, 2847, 1.92, date '2026-11-18', date '2028-02-29'),
    ('Atorvastatin', '40 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118019', 'Ritemed', 41524, 2850, 3.65, date '2026-11-18', date '2028-03-31'),
    ('Atorvastatin', '80 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118020', 'Ritemed', 120, 30, 7.50, date '2026-11-18', date '2028-04-30'),
    ('Azithromycin', '200 mg/5mL, 15 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118021', 'Ritemed', 29, 10, 88.00, date '2026-11-18', date '2028-05-31'),
    ('Azithromycin', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118022', 'DOH Generic', 3280, 426, 9.56, date '2026-11-18', date '2028-06-30'),
    ('Betahistine', '16mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118023', 'Ritemed', 1334, 173, 5.45, date '2026-11-18', date '2027-08-31'),
    ('Betahistine', '24mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118024', 'Ritemed', 598, 78, 12.00, date '2026-11-18', date '2027-09-30'),
    ('Betamethasone 0.1%, cream', '5 g', 'tube', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118025', 'Ritemed', 72, 10, 51.39, date '2026-11-18', date '2027-10-31'),
    ('Biperiden Hydrochloride', '2 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118026', 'Ritemed', 120, 30, 4.78, date '2026-11-18', date '2027-11-30'),
    ('Bisacodyl', '5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118027', 'Ritemed', 205, 27, 2.48, date '2026-11-18', date '2027-12-31'),
    ('Budesonide', '250mcg/mL, 2mL respiratory solution', 'nebule', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118028', 'Ritemed', 155, 21, 32.00, date '2026-11-18', date '2028-01-31'),
    ('Budesonide + formoterol', '160 mcg + 4.5 mcg, 120 doses MDI', 'inhaler', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118029', 'Ritemed', 30, 10, 599.82, date '2026-11-18', date '2028-02-29'),
    ('Captopril', '25 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118030', 'Ritemed', 63, 10, 0.85, date '2026-11-18', date '2028-03-31'),
    ('Carbamazepine', '200 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118031', 'Ritemed', 120, 30, 3.20, date '2026-11-18', date '2028-04-30'),
    ('Carvedilol', '25 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118032', 'Ritemed', 1496, 194, 4.22, date '2026-11-18', date '2028-05-31'),
    ('Carvedilol', '6.25 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118033', 'Ritemed', 8215, 1065, 1.23, date '2026-11-18', date '2028-06-30'),
    ('Cefalexin', '100mg/mL 10 mL Oral drops', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118034', 'Ritemed', 60, 15, 24.65, date '2026-11-18', date '2027-08-31'),
    ('Cefalexin monohydrate', '250 mg/5 mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118035', 'Ritemed', 152, 60, 35.25, date '2026-11-18', date '2027-09-30'),
    ('Cefalexin monohydrate', '500 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118036', 'Ritemed', 120, 30, 4.62, date '2026-11-18', date '2027-10-31'),
    ('Cefixime', '100 mg/ 5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118037', 'Ritemed', 60, 15, 136.50, date '2026-11-18', date '2027-11-30'),
    ('Cefixime', '200 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118038', 'DOH Generic', 1717, 118, 8.28, date '2026-11-18', date '2027-12-31'),
    ('Cefuroxime', '250mg/ 5mL, 50 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118039', 'Ritemed', 367, 26, 139.50, date '2026-11-18', date '2028-01-31'),
    ('Cefuroxime', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118040', 'Ritemed', 14351, 985, 13.90, date '2026-11-18', date '2028-02-29'),
    ('Celecoxib', '200 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118041', 'Ritemed', 10591, 1373, 2.62, date '2026-11-18', date '2028-03-31'),
    ('Cetirizine', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118042', 'Ritemed', 7486, 971, 1.00, date '2026-11-18', date '2028-04-30'),
    ('Cetirizine', '1mg/mL 60mL syrup', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118043', 'Ritemed', 644, 84, 35.25, date '2026-11-18', date '2028-05-31'),
    ('Cetirizine', '2.5 mg/mL 10 mL oral drops', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118044', 'Ritemed', 428, 56, 56.87, date '2026-11-18', date '2028-06-30'),
    ('Chlorella Growth Factor (CGF) + Taurine + Zinc + Multivitamins', '120 mL syrup', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118045', 'Ritemed', 60, 15, 45.00, date '2026-11-18', date '2027-08-31'),
    ('Chlorphenamine maleate', '2mg/5 mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118046', 'Ritemed', 1109, 144, 38.00, date '2026-11-18', date '2027-09-30'),
    ('Chlorphenamine maleate', '4mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118047', 'Ritemed', 9365, 1215, 0.70, date '2026-11-18', date '2027-10-31'),
    ('Chlorpromazine', '100 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118048', 'Ritemed', 5692, 738, 3.60, date '2026-11-18', date '2027-11-30'),
    ('Ciprofloxacin', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118049', 'Ritemed', 11486, 1489, 6.00, date '2026-11-18', date '2027-12-31'),
    ('Clarithromycin', '250 mg/5mL, 50 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118050', 'Ritemed', 20, 10, 159.75, date '2026-11-18', date '2028-01-31'),
    ('Clarithromycin', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118051', 'Ritemed', 221, 29, 14.48, date '2026-11-18', date '2028-02-29'),
    ('Clindamycin', '300mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118052', 'Ritemed', 2686, 349, 5.82, date '2026-11-18', date '2028-03-31'),
    ('Clonidine', '150 mcg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118053', 'Ritemed', 1397, 182, 6.00, date '2026-11-18', date '2028-04-30'),
    ('Clonidine', '75 mcg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118054', 'Ritemed', 1511, 588, 3.69, date '2026-11-18', date '2028-05-31'),
    ('Clopidogrel', '75 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118055', 'Ritemed', 8060, 3135, 1.02, date '2026-11-18', date '2028-06-30'),
    ('Clotrimazole 1%', '20 g cream', 'tube', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118056', 'Ritemed', 60, 15, 150.00, date '2026-11-18', date '2027-08-31'),
    ('Cloxacilin', '250mg/5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118057', 'Ritemed', 4, 10, 38.75, date '2026-11-18', date '2027-09-30'),
    ('Cloxacillin', '500 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118058', 'Ritemed', 5328, 366, 3.80, date '2026-11-18', date '2027-10-31'),
    ('Clozapine', '25 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118059', 'Ritemed', 204, 14, 7.07, date '2026-11-18', date '2027-11-30'),
    ('Co-Amoxiclav', '200 mg + 28.5 mg / 5 mL, 70 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118060', 'Ritemed', 422, 29, 166.28, date '2026-11-18', date '2027-12-31'),
    ('Co-Amoxiclav', '400mg+57 mg/5mL, 70 mL suspension', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118061', 'Ritemed', 835, 109, 169.75, date '2026-11-18', date '2028-01-31'),
    ('Co-Amoxiclav', '625mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118062', 'Ritemed', 18878, 2448, 7.00, date '2026-11-18', date '2028-02-29'),
    ('Colchicine', '500 mcg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118063', 'Ritemed', 718, 94, 1.95, date '2026-11-18', date '2028-03-31'),
    ('Cotrimoxazole (Sulfamethoxazole + Trimethoprim)', '800 mg + 160 mg (Forte)', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118064', 'Ritemed', 120, 30, 2.11, date '2026-11-18', date '2028-04-30'),
    ('Dapagliflozin propan', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118065', 'Ritemed', 120, 30, 44.20, date '2026-11-18', date '2028-05-31'),
    ('Dextromethorphan', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118066', 'Ritemed', 551, 72, 2.50, date '2026-11-18', date '2028-06-30'),
    ('Diclofenac', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118067', 'Ritemed', 439, 57, 1.59, date '2026-11-18', date '2027-08-31'),
    ('Dicycloverine', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118068', 'Ritemed', 310, 41, 0.71, date '2026-11-18', date '2027-09-30'),
    ('Dicycloverine', '10 mg /5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118069', 'Ritemed', 20, 10, 28.99, date '2026-11-18', date '2027-10-31'),
    ('Digoxin', '250 mcg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118070', 'Ritemed', 1188, 154, 4.31, date '2026-11-18', date '2027-11-30'),
    ('Diphenhydramine', '25 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118071', 'Ritemed', 120, 30, 1.50, date '2026-11-18', date '2027-12-31'),
    ('Diphenhydramine', '50 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118072', 'Ritemed', 239, 32, 2.00, date '2026-11-18', date '2028-01-31'),
    ('Divalproex Sodium (Sodium Valproate + Valproic Acid)', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118073', 'Ritemed', 603, 79, 11.38, date '2026-11-18', date '2028-02-29'),
    ('Dolutegravir + Lamivudine + Tenofovir Disoproxil Fumarate (TLD)', '50 mg + 300 mg + 300 mg', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118074', 'DOH Generic', 60, 15, 1200.00, date '2026-11-18', date '2028-03-31'),
    ('Donepezil', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118075', 'Ritemed', 203, 80, 10.48, date '2026-11-18', date '2028-04-30'),
    ('Doxycycline', '100 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118076', 'DOH Generic', 558, 217, 2.91, date '2026-11-18', date '2028-05-31'),
    ('Enalapril', '5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118077', 'Ritemed', 267, 104, 3.84, date '2026-11-18', date '2028-06-30'),
    ('Equine Rabies Immunoglobulin (ERIG)', 'Standard dose', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118078', 'DOH Generic', 30, 10, 550.00, date '2026-11-18', date '2027-08-31'),
    ('Erythromycin', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118079', 'Ritemed', 694, 48, 4.80, date '2026-11-18', date '2027-09-30'),
    ('Escitalopram', '10 mg( as oxalate)', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118080', 'Ritemed', 1360, 94, 4.03, date '2026-11-18', date '2027-10-31'),
    ('Ethambutol', '400 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118081', 'DOH Generic', 120, 30, 3.72, date '2026-11-18', date '2027-11-30'),
    ('Fenofibrate', '160 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118082', 'Ritemed', 4347, 564, 18.38, date '2026-11-18', date '2027-12-31'),
    ('Ferrous Sulfate + folic acid', '60 mg + 400 mcg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118083', 'Ritemed', 317180, 41116, 0.73, date '2026-11-18', date '2028-01-31'),
    ('Finasteride', '5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118084', 'Ritemed', 7879, 1022, 7.10, date '2026-11-18', date '2028-02-29'),
    ('Fluoconazole', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118085', 'DOH Generic', 120, 30, 71.94, date '2026-11-18', date '2028-03-31'),
    ('Fluphenazine', '25 mg/mL (as decanoate), 1 mL', 'ampule', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118086', 'Ritemed', 76, 10, 64.89, date '2026-11-18', date '2028-04-30'),
    ('Fluticasone + Salmeterol', '250 mcg + 25 mcg x120 doses MDI', 'inhaler', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118087', 'Ritemed', 119, 16, 230.22, date '2026-11-18', date '2028-05-31'),
    ('Furosemide', '40 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118088', 'Ritemed', 394, 52, 1.58, date '2026-11-18', date '2028-06-30'),
    ('Fusidic acid 2%', '15 g ointment', 'tube', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118089', 'Ritemed', 43, 10, 142.00, date '2026-11-18', date '2027-08-31'),
    ('Gliclazide', '30 mg MR', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118090', 'Ritemed', 6773, 879, 2.76, date '2026-11-18', date '2027-09-30'),
    ('Gliclazide', '60 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118091', 'Ritemed', 3814, 495, 8.05, date '2026-11-18', date '2027-10-31'),
    ('Gliclazide', '80 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118092', 'Ritemed', 12996, 1685, 2.59, date '2026-11-18', date '2027-11-30'),
    ('Hydroxycloroquine', '200 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118093', 'Ritemed', 387, 51, 40.89, date '2026-11-18', date '2027-12-31'),
    ('Hyoscine N-butylbromide', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118094', 'Ritemed', 854, 333, 2.34, date '2026-11-18', date '2028-01-31'),
    ('Ibuprofen', '200 mg/5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118095', 'Ritemed', 26, 11, 55.00, date '2026-11-18', date '2028-02-29'),
    ('Ibuprofen', '400 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118096', 'Ritemed', 50, 20, 2.00, date '2026-11-18', date '2028-03-31'),
    ('Influenza Vaccine (Quadrivalent)', 'Standard seasonal dose', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118097', 'DOH Generic', 30, 10, 575.00, date '2026-11-18', date '2028-04-30'),
    ('Insulin Glargine', '100 IU/mL, 3 mL', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118098', 'Ritemed', 20, 10, 469.00, date '2026-11-18', date '2028-05-31'),
    ('Insulin, Biphasic Isophane Human 70/30 (Recombinant DNA)', '100 IU/mL, 10 mL (70% isophane + 30% soluble)', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118099', 'Ritemed', 252, 18, 215.00, date '2026-11-18', date '2028-06-30'),
    ('Ipratropium + salbutamol', '500 mcg + 2.5 mg x 2.5 mL', 'nebule', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118100', 'Ritemed', 120, 30, 10.74, date '2026-11-18', date '2027-08-31'),
    ('Irbesartan', '150 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118101', 'Ritemed', 986, 128, 2.54, date '2026-11-18', date '2027-09-30'),
    ('Irbesartan', '300 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118102', 'Ritemed', 2417, 314, 7.50, date '2026-11-18', date '2027-10-31'),
    ('Isoniazid', '200 mg/5ml, 120 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118103', 'DOH Generic', 60, 15, 86.00, date '2026-11-18', date '2027-11-30'),
    ('Isoniazid', '300 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118104', 'DOH Generic', 120, 30, 1.82, date '2026-11-18', date '2027-12-31'),
    ('Isoniazid + Rifampicin (2-FDC)', '75 mg + 150 mg (Maintenance Phase)', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118105', 'DOH Generic', 120, 30, 5.23, date '2026-11-18', date '2028-01-31'),
    ('Isoniazid + Rifampicin + Pyrazinamide + Ethambutol (4-FDC)', '75 mg + 150 mg + 400 mg + 275 mg (Intensive Phase)', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118106', 'DOH Generic', 120, 30, 7.54, date '2026-11-18', date '2028-02-29'),
    ('Isosorbide Mononitrate (ISMN)', '60 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118107', 'Ritemed', 1373, 179, 6.87, date '2026-11-18', date '2028-03-31'),
    ('Ketoconazole 2%', '15 g cream', 'tube', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118108', 'Ritemed', 45, 10, 69.87, date '2026-11-18', date '2028-04-30'),
    ('Lactulose', '3.3g/5mL, 120 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118109', 'Ritemed', 106, 14, 83.79, date '2026-11-18', date '2028-05-31'),
    ('Lagundi leaf', '300 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118110', 'Ritemed', 4594, 596, 1.38, date '2026-11-18', date '2028-06-30'),
    ('Lagundi leaf', '300 mg/5mL, 120 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118111', 'Ritemed', 713, 93, 50.00, date '2026-11-18', date '2027-08-31'),
    ('Levetiracetam', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118112', 'Ritemed', 245, 32, 11.35, date '2026-11-18', date '2027-09-30'),
    ('Levodopa + Carbidopa', '100 mg +25 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118113', 'Ritemed', 227, 30, 13.73, date '2026-11-18', date '2027-10-31'),
    ('Levofloxacin', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118114', 'Ritemed', 60, 24, 5.80, date '2026-11-18', date '2027-11-30'),
    ('Levonorgestrel + Ethinylestradiol', '150 mcg + 30 mcg (28 tablets/cycle)', 'cycle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118115', 'Ritemed', 60, 15, 20.13, date '2026-11-18', date '2027-12-31'),
    ('Levothyroxine', '100 mcg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118116', 'Ritemed', 35, 14, 6.88, date '2026-11-18', date '2028-01-31'),
    ('Lithium Carbonate', '450 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118117', 'Ritemed', 120, 30, 4.76, date '2026-11-18', date '2028-02-29'),
    ('Losartan', '100 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118118', 'Ritemed', 158617, 10886, 2.24, date '2026-11-18', date '2028-03-31'),
    ('Losartan', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118119', 'Ritemed', 321269, 22048, 0.78, date '2026-11-18', date '2028-04-30'),
    ('Losartan + Hydrochlorothiazide (HCTZ)', '100 mg + 12.5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118120', 'Ritemed', 37, 10, 3.00, date '2026-11-18', date '2028-05-31'),
    ('Losartan + Hydrochlorothiazide (HCTZ)', '50 mg + 12.5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118121', 'Ritemed', 2304, 299, 2.88, date '2026-11-18', date '2028-06-30'),
    ('Medroxyprogesterone Acetate', '150 mg/mL, 1 mL suspension for injection', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118122', 'Ritemed', 30, 10, 45.62, date '2026-11-18', date '2027-08-31'),
    ('Mefenamic', '250 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118123', 'Ritemed', 758, 99, 1.05, date '2026-11-18', date '2027-09-30'),
    ('Mefenamic', '50 mg/5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118124', 'Ritemed', 133, 18, 42.00, date '2026-11-18', date '2027-10-31'),
    ('Mefenamic acid', '500 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118125', 'Ritemed', 8712, 1130, 1.12, date '2026-11-18', date '2027-11-30'),
    ('Memantine', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118126', 'Ritemed', 120, 30, 18.00, date '2026-11-18', date '2027-12-31'),
    ('Metformin Hydrochloride', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118127', 'Ritemed', 56234, 7290, 0.54, date '2026-11-18', date '2028-01-31'),
    ('Methimazole', '5 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118128', 'Ritemed', 54, 10, 5.27, date '2026-11-18', date '2028-02-29'),
    ('Methyldopa', '250 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118129', 'Ritemed', 2752, 357, 6.80, date '2026-11-18', date '2028-03-31'),
    ('Metoclopramide', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118130', 'Ritemed', 785, 102, 1.51, date '2026-11-18', date '2028-04-30'),
    ('Metoclopramide', '5 mg/5 mL, 60 Ml', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118131', 'Ritemed', 15, 10, 23.00, date '2026-11-18', date '2028-05-31'),
    ('Metoprolol', '100 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118132', 'Ritemed', 1825, 237, 1.58, date '2026-11-18', date '2028-06-30'),
    ('Metoprolol', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118133', 'Ritemed', 4520, 586, 1.08, date '2026-11-18', date '2027-08-31'),
    ('Metronidazole', '125 mg/5 mL, 60 mL oral suspension', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118134', 'Ritemed', 28, 11, 23.50, date '2026-11-18', date '2027-09-30'),
    ('Metronidazole', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118135', 'Ritemed', 718, 280, 1.55, date '2026-11-18', date '2027-10-31'),
    ('Micronutrient Powder (MNP)', 'Multi-vitamin/mineral powder sachet', 'sachet', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118136', 'Ritemed', 120, 30, 3.50, date '2026-11-18', date '2027-11-30'),
    ('Montelukast', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118137', 'Ritemed', 100, 39, 9.75, date '2026-11-18', date '2027-12-31'),
    ('Multivitamins', '120 mL syrup', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118138', 'Ritemed', 60, 15, 45.00, date '2026-11-18', date '2028-01-31'),
    ('Mupirocin 2%', '5 g ointment', 'tube', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118139', 'Ritemed', 60, 15, 48.75, date '2026-11-18', date '2028-02-29'),
    ('Nifedipine', '10 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118140', 'Ritemed', 1017, 70, 3.18, date '2026-11-18', date '2028-03-31'),
    ('Olanzapine', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118141', 'Ritemed', 4819, 625, 2.47, date '2026-11-18', date '2028-04-30'),
    ('Omeprazole', '20 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118142', 'Ritemed', 990, 129, 0.92, date '2026-11-18', date '2028-05-31'),
    ('Omeprazole', '40 mg', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118143', 'Ritemed', 12253, 1589, 3.37, date '2026-11-18', date '2028-06-30'),
    ('Paliperidone Palmitate', '100 mg/mL, 1 mL prolonged-release suspension', 'pre-filled syringe', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118144', 'Ritemed', 30, 10, 4044.05, date '2026-11-18', date '2027-08-31'),
    ('Paracetamol', '100 mg/mL, 15 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118145', 'Ritemed', 650, 85, 19.50, date '2026-11-18', date '2027-09-30'),
    ('Paracetamol', '250 mg/5mL, 60 mL, suspension', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118146', 'Ritemed', 626, 82, 20.75, date '2026-11-18', date '2027-10-31'),
    ('Paracetamol', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118147', 'Ritemed', 120, 30, 0.67, date '2026-11-18', date '2027-11-30'),
    ('Pneumococcal Conjugate Vaccine (PCV)', 'Standard immunization dose', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118148', 'DOH Generic', 30, 10, 2849.75, date '2026-11-18', date '2027-12-31'),
    ('Potassium Chloride (Durules)', '750 mg (approx. 10 mEq)', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118149', 'Ritemed', 695, 91, 15.73, date '2026-11-18', date '2028-01-31'),
    ('Potassium Citrate', '10 mEq', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118150', 'Ritemed', 5211, 676, 8.25, date '2026-11-18', date '2028-02-29'),
    ('Prednisone', '20 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118151', 'Ritemed', 310, 41, 3.87, date '2026-11-18', date '2028-03-31'),
    ('Propanolol', '10 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118152', 'Ritemed', 121, 16, 3.13, date '2026-11-18', date '2028-04-30'),
    ('Propylthiouracil (PTU)', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118153', 'Ritemed', 120, 30, 13.41, date '2026-11-18', date '2028-05-31'),
    ('Pyrazinamide', '250 mg/5mL 120 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118154', 'DOH Generic', 60, 15, 98.75, date '2026-11-18', date '2028-06-30'),
    ('Quitiapine', '100 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118155', 'Ritemed', 120, 30, 18.00, date '2026-11-18', date '2027-08-31'),
    ('Rabies Vaccine (Purified Chick Embryo Cell - PCEC)', 'Standard immunization dose', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118156', 'DOH Generic', 30, 10, 1333.94, date '2026-11-18', date '2027-09-30'),
    ('Ranitidine', '150 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118157', 'Ritemed', 120, 30, 0.76, date '2026-11-18', date '2027-10-31'),
    ('Rifampicin', '200 mg/5mL, 120 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118158', 'DOH Generic', 60, 15, 262.14, date '2026-11-18', date '2027-11-30'),
    ('Risperidone', '2 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118159', 'Ritemed', 8017, 551, 2.43, date '2026-11-18', date '2027-12-31'),
    ('Rosuvastatin', '10mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118160', 'Ritemed', 9245, 635, 2.70, date '2026-11-18', date '2028-01-31'),
    ('Rosuvastatin', '20mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118161', 'Ritemed', 18911, 2452, 3.35, date '2026-11-18', date '2028-02-29'),
    ('Salbutamol', '1 mg/mL, 2.5 mL', 'nebule', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118162', 'Ritemed', 1264, 164, 6.02, date '2026-11-18', date '2028-03-31'),
    ('Salbutamol', '100 mcg/dose x 200 doses MDI', 'inhaler', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118163', 'Ritemed', 56, 10, 66.79, date '2026-11-18', date '2028-04-30'),
    ('Salbutamol', '2mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118164', 'Ritemed', 1291, 168, 1.50, date '2026-11-18', date '2028-05-31'),
    ('Salbutamol', '2mg/5mL, 60 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118165', 'Ritemed', 221, 29, 19.90, date '2026-11-18', date '2028-06-30'),
    ('Sambong', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118166', 'Ritemed', 14785, 1917, 1.75, date '2026-11-18', date '2027-08-31'),
    ('Silver Sulfadiazine 1%', '25 g', 'tube', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118167', 'Ritemed', 94, 13, 69.09, date '2026-11-18', date '2027-09-30'),
    ('Simvastatin', '20 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118168', 'Ritemed', 6082, 789, 1.26, date '2026-11-18', date '2027-10-31'),
    ('Simvastatin', '40 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118169', 'Ritemed', 1991, 259, 3.25, date '2026-11-18', date '2027-11-30'),
    ('Sodium Bicarbonate', '650 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118170', 'Ritemed', 7898, 1024, 1.15, date '2026-11-18', date '2027-12-31'),
    ('Spironolactone', '50 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118171', 'Ritemed', 311, 41, 9.00, date '2026-11-18', date '2028-01-31'),
    ('Tamsulosin', '400 mcg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118172', 'Ritemed', 19373, 2512, 8.00, date '2026-11-18', date '2028-02-29'),
    ('Telmisartan', '40 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118173', 'Ritemed', 120, 30, 1.95, date '2026-11-18', date '2028-03-31'),
    ('Telmisartan', '80 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118174', 'Ritemed', 1168, 455, 4.75, date '2026-11-18', date '2028-04-30'),
    ('Tetanus Toxoid Vaccine', '0.5 mL', 'ampule', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118175', 'DOH Generic', 30, 10, 41.66, date '2026-11-18', date '2028-05-31'),
    ('Tobramycin', '0.3%, 5 mL', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118176', 'Ritemed', 2, 10, 150.00, date '2026-11-18', date '2028-06-30'),
    ('Tobramycin + Dexamethasone', '0.3% + 0.1%, 5 mL eye drops', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118177', 'Ritemed', 10, 10, 180.00, date '2026-11-18', date '2027-08-31'),
    ('Tranexamic acid', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118178', 'Ritemed', 120, 30, 5.84, date '2026-11-18', date '2027-09-30'),
    ('Trimetazidine', '35 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118179', 'Ritemed', 14766, 1014, 2.39, date '2026-11-18', date '2027-10-31'),
    ('Tuberculin Purified Protein Derivative (PPD)', '2 TU / 0.1 mL, 5 mL', 'vial', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118180', 'DOH Generic', 30, 10, 602.00, date '2026-11-18', date '2027-11-30'),
    ('Valproic acid', '500 mg', 'tablet', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118181', 'Ritemed', 120, 30, 11.09, date '2026-11-18', date '2027-12-31'),
    ('Valproic Acid', '250 mg/5 mL, 120 mL Syrup Bottle', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118182', 'Ritemed', 15, 10, 243.84, date '2026-11-18', date '2028-01-31'),
    ('Vitamin A (Retinol)', '200,000 IU', 'capsule', '11-18-02', 'D&C DRUGSTORE AND GENERAL MERCHANDISE', 'Gerardo Ouano St., Brgy. Opao, Mandaue City, Cebu', '(032) 348-0990', '1118183', 'Ritemed', 851, 111, 3.50, date '2026-11-18', date '2028-02-29'),
    ('Zinc sufate', '27.5 mg/mL, 15 mL, oral drops', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118184', 'Ritemed', 60, 15, 30.00, date '2026-11-18', date '2028-03-31'),
    ('Zinc Sulfate', '55mg/5mL, 60 mL syrup', 'bottle', '11-18-01', 'BIOSAFE PHARMA AND MEDICAL SUPPLIES TRADING', 'G/F Hotel De Mercedez 7 Pelaez St., Kalubihan, Cebu City', '0961-473-9219', '1118185', 'Ritemed', 319, 42, 33.25, date '2026-11-18', date '2028-04-30')
),
resolved_items as (
  select
    cf.facility_id,
    m.id as medicine_id,
    si.po_number,
    si.supplier_name,
    si.supplier_address,
    si.supplier_contact,
    si.batch_number,
    si.brand_name,
    si.quantity,
    si.threshold,
    si.unit_cost::numeric(12,2) as unit_cost,
    si.date_received,
    si.expiration_date
  from seed_items si
  cross join cho_facility cf
  join public.medicines m
    on m.generic_name = si.generic_name
   and m.dosage = si.dosage
   and m.unit_of_measure = si.unit_of_measure
),
inserted_inventory as (
  insert into public.inventory (
    facility_id,
    medicine_id,
    quantity,
    batch_number,
    date_received,
    expiration_date,
    po_number,
    unit_cost,
    intake_type,
    status,
    brand_name,
    supplier_name,
    supplier_address,
    supplier_contact,
    disposed_quantity
  )
  select
    ri.facility_id,
    ri.medicine_id,
    ri.quantity,
    ri.batch_number,
    ri.date_received,
    ri.expiration_date,
    ri.po_number,
    ri.unit_cost,
    'PROCUREMENT',
    'ACTIVE',
    ri.brand_name,
    ri.supplier_name,
    ri.supplier_address,
    ri.supplier_contact,
    0
  from resolved_items ri
  where not exists (
    select 1
    from public.inventory existing_inv
    where existing_inv.facility_id = ri.facility_id
      and existing_inv.medicine_id = ri.medicine_id
      and existing_inv.status = 'ACTIVE'
  )
  on conflict (facility_id, medicine_id, batch_number) do nothing
  returning id
)
insert into public.facility_medicine_thresholds (
  facility_id,
  medicine_id,
  threshold,
  is_custom
)
select
  ri.facility_id,
  ri.medicine_id,
  ri.threshold,
  false
from resolved_items ri
cross join (select count(*) from inserted_inventory) as _inventory_applied
on conflict (facility_id, medicine_id) do nothing;

do $verify$
declare
  v_cho_facility_id uuid;
  v_cho_active_meds integer;
  v_catalog_count integer;
  v_po1_count integer;
  v_po1_units bigint;
  v_po2_count integer;
  v_po2_units bigint;
  v_non_seeded_count integer;
  v_bhs_count integer;
  v_cho_thresholds integer;
begin
  select id into v_cho_facility_id
  from public.facilities
  where facility_code = 'CHO-NAGA';

  if v_cho_facility_id is null then
    raise exception 'CHO-NAGA facility not found.';
  end if;

  select count(*) into v_catalog_count from public.medicines;

  select count(distinct medicine_id) into v_cho_active_meds
  from public.inventory
  where facility_id = v_cho_facility_id
    and status = 'ACTIVE';

  if v_cho_active_meds <> v_catalog_count then
    raise exception 'Expected CHO-NAGA active stocked medicines to match catalog count %, found %.', v_catalog_count, v_cho_active_meds;
  end if;

  select count(*), coalesce(sum(quantity), 0)
  into v_po1_count, v_po1_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and po_number = '11-18-01';

  if v_po1_count <> 62 or v_po1_units <> 12893 then
    raise exception 'Expected PO 11-18-01 (Biosafe) to have 62 rows and 12893 units, found % rows and % units.', v_po1_count, v_po1_units;
  end if;

  select count(*), coalesce(sum(quantity), 0)
  into v_po2_count, v_po2_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and po_number = '11-18-02';

  if v_po2_count <> 123 or v_po2_units <> 1470291 then
    raise exception 'Expected PO 11-18-02 (D&C) to have 123 rows and 1470291 units, found % rows and % units.', v_po2_count, v_po2_units;
  end if;

  select count(*) into v_non_seeded_count
  from public.inventory
  where coalesce(po_number, '') not in ('11-18-01', '11-18-02');

  if v_non_seeded_count <> 27 then
    raise exception 'Expected 27 preserved manual inventory rows, found %.', v_non_seeded_count;
  end if;

  select count(*) into v_bhs_count
  from public.inventory
  where facility_id <> v_cho_facility_id;

  if v_bhs_count <> 15 then
    raise exception 'Expected 15 preserved non-CHO inventory rows, found %.', v_bhs_count;
  end if;

  select count(*) into v_cho_thresholds
  from public.facility_medicine_thresholds
  where facility_id = v_cho_facility_id;

  if v_cho_thresholds <> v_catalog_count then
    raise exception 'Expected % CHO-NAGA threshold rows, found %.', v_catalog_count, v_cho_thresholds;
  end if;
end
$verify$;
