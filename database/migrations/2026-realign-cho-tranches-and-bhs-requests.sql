-- Realign the 185 seeded CHO-NAGA inventory lots across July–October 2026 tranches (Option 1)
-- and record 12 completed Barangay Health Center medicine requests (38 transfers, 19,770 units)
-- under Choice A (top up CHO source lots by transfer amounts prior to deducting, leaving CHO
-- ending quantities unchanged at 1,483,184 newly seeded units).
-- Walk-in dispensing (public.medicine_dispensing), patient records (public.patients),
-- historical_dispensing_baselines, the 27 original manual lots, and all 14 existing requests
-- remain completely untouched.

-- Step A: In-place Option 1 realignment + Choice A gross top-up on CHO-NAGA's 185 seeded lots
with cho_facility as (
  select id as facility_id
  from public.facilities
  where facility_code = 'CHO-NAGA'
),
realign_map (
  generic_name,
  dosage,
  unit_of_measure,
  old_batch_number,
  new_batch_number,
  new_po_number,
  new_date_received,
  cho_gross_qty
) as (
  values
    ('Acetylcysteine', '200 mg', 'tablet', '1118001', '0814001', '08-14-02', date '2026-08-14', 212),
    ('Acetylcysteine', '600 mg', 'sachet', '1118002', '0918001', '09-18-01', date '2026-09-18', 1782),
    ('Aciclovir', '400 mg', 'tablet', '1118003', '0814002', '08-14-02', date '2026-08-14', 259),
    ('Aciclovir', '800 mg', 'tablet', '1118004', '0918002', '09-18-02', date '2026-09-18', 1172),
    ('Allopurinol', '100 mg', 'tablet', '1118005', '0814003', '08-14-02', date '2026-08-14', 2543),
    ('Allopurinol', '300 mg', 'tablet', '1118006', '0918003', '09-18-02', date '2026-09-18', 3609),
    ('Aluminum Hydroxide + Magnesium Hydroxide', '225mg +200 mg /5 mL, 60 mL', 'bottle', '1118007', '0814004', '08-14-01', date '2026-08-14', 60),
    ('Amlodipine', '10 mg', 'tablet', '1118008', '0918004', '09-18-02', date '2026-09-18', 118417),
    ('Amlodipine', '5 mg', 'tablet', '1118009', '0814005', '08-14-02', date '2026-08-14', 77345),
    ('Amoxicillin', '250 mg', 'capsule', '1118010', '0918005', '09-18-02', date '2026-09-18', 184),
    ('Amoxicillin Trihydrate', '100 mg/1mL,10 mL', 'bottle', '1118011', '0814006', '08-14-01', date '2026-08-14', 383),
    ('Amoxicillin Trihydrate', '250 mg/5mL, 60 mL', 'bottle', '1118012', '0918006', '09-18-01', date '2026-09-18', 378),
    ('Amoxicillin Trihydrate', '500 mg', 'capsule', '1118013', '0814007', '08-14-02', date '2026-08-14', 3656),
    ('Aripiprazole', '10 mg', 'tablet', '1118014', '0715001', '07-15-02', date '2026-07-15', 155),
    ('Aspirin', '80 mg', 'tablet', '1118015', '0715002', '07-15-02', date '2026-07-15', 5237),
    ('Atenolol', '100 mg', 'tablet', '1118016', '0715003', '07-15-02', date '2026-07-15', 947),
    ('Atenolol', '50 mg', 'tablet', '1118017', '0715004', '07-15-02', date '2026-07-15', 289),
    ('Atorvastatin', '20 mg', 'tablet', '1118018', '1028001', '10-28-02', date '2026-10-28', 42277),
    ('Atorvastatin', '40 mg', 'tablet', '1118019', '1028002', '10-28-02', date '2026-10-28', 41524),
    ('Atorvastatin', '80 mg', 'tablet', '1118020', '0918007', '09-18-02', date '2026-09-18', 120),
    ('Azithromycin', '200 mg/5mL, 15 mL', 'bottle', '1118021', '0814008', '08-14-01', date '2026-08-14', 29),
    ('Azithromycin', '500 mg', 'tablet', '1118022', '0918008', '09-18-02', date '2026-09-18', 3280),
    ('Betahistine', '16mg', 'tablet', '1118023', '0814009', '08-14-02', date '2026-08-14', 1334),
    ('Betahistine', '24mg', 'tablet', '1118024', '0918009', '09-18-02', date '2026-09-18', 598),
    ('Betamethasone 0.1%, cream', '5 g', 'tube', '1118025', '0814010', '08-14-01', date '2026-08-14', 72),
    ('Biperiden Hydrochloride', '2 mg', 'tablet', '1118026', '0918010', '09-18-02', date '2026-09-18', 120),
    ('Bisacodyl', '5 mg', 'tablet', '1118027', '0814011', '08-14-02', date '2026-08-14', 205),
    ('Budesonide', '250mcg/mL, 2mL respiratory solution', 'nebule', '1118028', '0918011', '09-18-01', date '2026-09-18', 155),
    ('Budesonide + formoterol', '160 mcg + 4.5 mcg, 120 doses MDI', 'inhaler', '1118029', '0814012', '08-14-01', date '2026-08-14', 30),
    ('Captopril', '25 mg', 'tablet', '1118030', '0918012', '09-18-02', date '2026-09-18', 63),
    ('Carbamazepine', '200 mg', 'tablet', '1118031', '0814013', '08-14-02', date '2026-08-14', 120),
    ('Carvedilol', '25 mg', 'tablet', '1118032', '0918013', '09-18-02', date '2026-09-18', 1496),
    ('Carvedilol', '6.25 mg', 'tablet', '1118033', '0814014', '08-14-02', date '2026-08-14', 8215),
    ('Cefalexin', '100mg/mL 10 mL Oral drops', 'bottle', '1118034', '0918014', '09-18-01', date '2026-09-18', 60),
    ('Cefalexin monohydrate', '250 mg/5 mL, 60 mL', 'bottle', '1118035', '0715005', '07-15-01', date '2026-07-15', 172),
    ('Cefalexin monohydrate', '500 mg', 'capsule', '1118036', '0814015', '08-14-02', date '2026-08-14', 120),
    ('Cefixime', '100 mg/ 5mL, 60 mL', 'bottle', '1118037', '0918015', '09-18-01', date '2026-09-18', 60),
    ('Cefixime', '200 mg', 'tablet', '1118038', '1028003', '10-28-02', date '2026-10-28', 1717),
    ('Cefuroxime', '250mg/ 5mL, 50 mL', 'bottle', '1118039', '1028004', '10-28-01', date '2026-10-28', 367),
    ('Cefuroxime', '500 mg', 'tablet', '1118040', '1028005', '10-28-02', date '2026-10-28', 14651),
    ('Celecoxib', '200 mg', 'capsule', '1118041', '0814016', '08-14-02', date '2026-08-14', 10991),
    ('Cetirizine', '10 mg', 'tablet', '1118042', '0918016', '09-18-02', date '2026-09-18', 7886),
    ('Cetirizine', '1mg/mL 60mL syrup', 'bottle', '1118043', '0814017', '08-14-01', date '2026-08-14', 669),
    ('Cetirizine', '2.5 mg/mL 10 mL oral drops', 'bottle', '1118044', '0918017', '09-18-01', date '2026-09-18', 428),
    ('Chlorella Growth Factor (CGF) + Taurine + Zinc + Multivitamins', '120 mL syrup', 'bottle', '1118045', '0814018', '08-14-01', date '2026-08-14', 60),
    ('Chlorphenamine maleate', '2mg/5 mL, 60 mL', 'bottle', '1118046', '0918018', '09-18-01', date '2026-09-18', 1109),
    ('Chlorphenamine maleate', '4mg', 'tablet', '1118047', '0814019', '08-14-02', date '2026-08-14', 9665),
    ('Chlorpromazine', '100 mg', 'tablet', '1118048', '0918019', '09-18-02', date '2026-09-18', 5692),
    ('Ciprofloxacin', '500 mg', 'tablet', '1118049', '0814020', '08-14-02', date '2026-08-14', 11786),
    ('Clarithromycin', '250 mg/5mL, 50 mL', 'bottle', '1118050', '0918020', '09-18-01', date '2026-09-18', 20),
    ('Clarithromycin', '500 mg', 'tablet', '1118051', '0814021', '08-14-02', date '2026-08-14', 221),
    ('Clindamycin', '300mg', 'capsule', '1118052', '0918021', '09-18-02', date '2026-09-18', 2686),
    ('Clonidine', '150 mcg', 'tablet', '1118053', '0814022', '08-14-02', date '2026-08-14', 1397),
    ('Clonidine', '75 mcg', 'tablet', '1118054', '0715006', '07-15-02', date '2026-07-15', 1511),
    ('Clopidogrel', '75 mg', 'tablet', '1118055', '0715007', '07-15-02', date '2026-07-15', 8460),
    ('Clotrimazole 1%', '20 g cream', 'tube', '1118056', '0918022', '09-18-01', date '2026-09-18', 60),
    ('Cloxacilin', '250mg/5mL, 60 mL', 'bottle', '1118057', '0715008', '07-15-01', date '2026-07-15', 4),
    ('Cloxacillin', '500 mg', 'capsule', '1118058', '1028006', '10-28-02', date '2026-10-28', 5328),
    ('Clozapine', '25 mg', 'tablet', '1118059', '1028007', '10-28-02', date '2026-10-28', 204),
    ('Co-Amoxiclav', '200 mg + 28.5 mg / 5 mL, 70 mL', 'bottle', '1118060', '1028008', '10-28-01', date '2026-10-28', 442),
    ('Co-Amoxiclav', '400mg+57 mg/5mL, 70 mL suspension', 'bottle', '1118061', '0814023', '08-14-01', date '2026-08-14', 835),
    ('Co-Amoxiclav', '625mg', 'tablet', '1118062', '0918023', '09-18-02', date '2026-09-18', 19278),
    ('Colchicine', '500 mcg', 'tablet', '1118063', '0814024', '08-14-02', date '2026-08-14', 718),
    ('Cotrimoxazole (Sulfamethoxazole + Trimethoprim)', '800 mg + 160 mg (Forte)', 'tablet', '1118064', '0918024', '09-18-02', date '2026-09-18', 120),
    ('Dapagliflozin propan', '10 mg', 'tablet', '1118065', '0814025', '08-14-02', date '2026-08-14', 120),
    ('Dextromethorphan', '10 mg', 'tablet', '1118066', '0918025', '09-18-02', date '2026-09-18', 551),
    ('Diclofenac', '50 mg', 'tablet', '1118067', '0814026', '08-14-02', date '2026-08-14', 439),
    ('Dicycloverine', '10 mg', 'tablet', '1118068', '0918026', '09-18-02', date '2026-09-18', 310),
    ('Dicycloverine', '10 mg /5mL, 60 mL', 'bottle', '1118069', '0814027', '08-14-01', date '2026-08-14', 20),
    ('Digoxin', '250 mcg', 'tablet', '1118070', '0918027', '09-18-02', date '2026-09-18', 1188),
    ('Diphenhydramine', '25 mg', 'capsule', '1118071', '0814028', '08-14-02', date '2026-08-14', 120),
    ('Diphenhydramine', '50 mg', 'capsule', '1118072', '0918028', '09-18-02', date '2026-09-18', 239),
    ('Divalproex Sodium (Sodium Valproate + Valproic Acid)', '500 mg', 'tablet', '1118073', '0814029', '08-14-02', date '2026-08-14', 603),
    ('Dolutegravir + Lamivudine + Tenofovir Disoproxil Fumarate (TLD)', '50 mg + 300 mg + 300 mg', 'bottle', '1118074', '0918029', '09-18-01', date '2026-09-18', 60),
    ('Donepezil', '10 mg', 'tablet', '1118075', '0715009', '07-15-02', date '2026-07-15', 203),
    ('Doxycycline', '100 mg', 'capsule', '1118076', '0715010', '07-15-02', date '2026-07-15', 658),
    ('Enalapril', '5 mg', 'tablet', '1118077', '0715011', '07-15-02', date '2026-07-15', 267),
    ('Equine Rabies Immunoglobulin (ERIG)', 'Standard dose', 'vial', '1118078', '0814030', '08-14-01', date '2026-08-14', 30),
    ('Erythromycin', '500 mg', 'tablet', '1118079', '1028009', '10-28-02', date '2026-10-28', 694),
    ('Escitalopram', '10 mg( as oxalate)', 'tablet', '1118080', '1028010', '10-28-02', date '2026-10-28', 1360),
    ('Ethambutol', '400 mg', 'tablet', '1118081', '0918030', '09-18-02', date '2026-09-18', 120),
    ('Fenofibrate', '160 mg', 'capsule', '1118082', '0814031', '08-14-02', date '2026-08-14', 4347),
    ('Ferrous Sulfate + folic acid', '60 mg + 400 mcg', 'capsule', '1118083', '0918031', '09-18-02', date '2026-09-18', 320180),
    ('Finasteride', '5 mg', 'tablet', '1118084', '0814032', '08-14-02', date '2026-08-14', 7879),
    ('Fluoconazole', '50 mg', 'tablet', '1118085', '0918032', '09-18-02', date '2026-09-18', 120),
    ('Fluphenazine', '25 mg/mL (as decanoate), 1 mL', 'ampule', '1118086', '0814033', '08-14-01', date '2026-08-14', 76),
    ('Fluticasone + Salmeterol', '250 mcg + 25 mcg x120 doses MDI', 'inhaler', '1118087', '0918033', '09-18-01', date '2026-09-18', 119),
    ('Furosemide', '40 mg', 'tablet', '1118088', '0814034', '08-14-02', date '2026-08-14', 394),
    ('Fusidic acid 2%', '15 g ointment', 'tube', '1118089', '0918034', '09-18-01', date '2026-09-18', 43),
    ('Gliclazide', '30 mg MR', 'tablet', '1118090', '0814035', '08-14-02', date '2026-08-14', 6773),
    ('Gliclazide', '60 mg', 'tablet', '1118091', '0918035', '09-18-02', date '2026-09-18', 3814),
    ('Gliclazide', '80 mg', 'tablet', '1118092', '0814036', '08-14-02', date '2026-08-14', 13496),
    ('Hydroxycloroquine', '200 mg', 'tablet', '1118093', '0918036', '09-18-02', date '2026-09-18', 387),
    ('Hyoscine N-butylbromide', '10 mg', 'tablet', '1118094', '0715012', '07-15-02', date '2026-07-15', 1004),
    ('Ibuprofen', '200 mg/5mL, 60 mL', 'bottle', '1118095', '0715013', '07-15-01', date '2026-07-15', 36),
    ('Ibuprofen', '400 mg', 'tablet', '1118096', '0715014', '07-15-02', date '2026-07-15', 50),
    ('Influenza Vaccine (Quadrivalent)', 'Standard seasonal dose', 'vial', '1118097', '0814037', '08-14-01', date '2026-08-14', 30),
    ('Insulin Glargine', '100 IU/mL, 3 mL', 'vial', '1118098', '1028011', '10-28-01', date '2026-10-28', 20),
    ('Insulin, Biphasic Isophane Human 70/30 (Recombinant DNA)', '100 IU/mL, 10 mL (70% isophane + 30% soluble)', 'vial', '1118099', '1028012', '10-28-01', date '2026-10-28', 252),
    ('Ipratropium + salbutamol', '500 mcg + 2.5 mg x 2.5 mL', 'nebule', '1118100', '0918037', '09-18-01', date '2026-09-18', 120),
    ('Irbesartan', '150 mg', 'tablet', '1118101', '0814038', '08-14-02', date '2026-08-14', 986),
    ('Irbesartan', '300 mg', 'tablet', '1118102', '0918038', '09-18-02', date '2026-09-18', 2417),
    ('Isoniazid', '200 mg/5ml, 120 mL', 'bottle', '1118103', '0814039', '08-14-01', date '2026-08-14', 60),
    ('Isoniazid', '300 mg', 'tablet', '1118104', '0918039', '09-18-02', date '2026-09-18', 120),
    ('Isoniazid + Rifampicin (2-FDC)', '75 mg + 150 mg (Maintenance Phase)', 'tablet', '1118105', '0814040', '08-14-02', date '2026-08-14', 120),
    ('Isoniazid + Rifampicin + Pyrazinamide + Ethambutol (4-FDC)', '75 mg + 150 mg + 400 mg + 275 mg (Intensive Phase)', 'tablet', '1118106', '0918040', '09-18-02', date '2026-09-18', 120),
    ('Isosorbide Mononitrate (ISMN)', '60 mg', 'tablet', '1118107', '0814041', '08-14-02', date '2026-08-14', 1373),
    ('Ketoconazole 2%', '15 g cream', 'tube', '1118108', '0918041', '09-18-01', date '2026-09-18', 45),
    ('Lactulose', '3.3g/5mL, 120 mL', 'bottle', '1118109', '0814042', '08-14-01', date '2026-08-14', 106),
    ('Lagundi leaf', '300 mg', 'tablet', '1118110', '0918042', '09-18-02', date '2026-09-18', 4894),
    ('Lagundi leaf', '300 mg/5mL, 120 mL', 'bottle', '1118111', '0814043', '08-14-01', date '2026-08-14', 738),
    ('Levetiracetam', '500 mg', 'tablet', '1118112', '0918043', '09-18-02', date '2026-09-18', 245),
    ('Levodopa + Carbidopa', '100 mg +25 mg', 'tablet', '1118113', '0814044', '08-14-02', date '2026-08-14', 227),
    ('Levofloxacin', '500 mg', 'tablet', '1118114', '0715015', '07-15-02', date '2026-07-15', 60),
    ('Levonorgestrel + Ethinylestradiol', '150 mcg + 30 mcg (28 tablets/cycle)', 'cycle', '1118115', '0918044', '09-18-01', date '2026-09-18', 60),
    ('Levothyroxine', '100 mcg', 'tablet', '1118116', '0715016', '07-15-02', date '2026-07-15', 35),
    ('Lithium Carbonate', '450 mg', 'tablet', '1118117', '0814045', '08-14-02', date '2026-08-14', 120),
    ('Losartan', '100 mg', 'tablet', '1118118', '1028013', '10-28-02', date '2026-10-28', 160117),
    ('Losartan', '50 mg', 'tablet', '1118119', '1028014', '10-28-02', date '2026-10-28', 324269),
    ('Losartan + Hydrochlorothiazide (HCTZ)', '100 mg + 12.5 mg', 'tablet', '1118120', '1028015', '10-28-02', date '2026-10-28', 37),
    ('Losartan + Hydrochlorothiazide (HCTZ)', '50 mg + 12.5 mg', 'tablet', '1118121', '0918045', '09-18-02', date '2026-09-18', 2304),
    ('Medroxyprogesterone Acetate', '150 mg/mL, 1 mL suspension for injection', 'vial', '1118122', '0814046', '08-14-01', date '2026-08-14', 30),
    ('Mefenamic', '250 mg', 'capsule', '1118123', '0918046', '09-18-02', date '2026-09-18', 758),
    ('Mefenamic', '50 mg/5mL, 60 mL', 'bottle', '1118124', '0814047', '08-14-01', date '2026-08-14', 133),
    ('Mefenamic acid', '500 mg', 'capsule', '1118125', '0918047', '09-18-02', date '2026-09-18', 9112),
    ('Memantine', '10 mg', 'tablet', '1118126', '0814048', '08-14-02', date '2026-08-14', 120),
    ('Metformin Hydrochloride', '500 mg', 'tablet', '1118127', '0918048', '09-18-02', date '2026-09-18', 57434),
    ('Methimazole', '5 mg', 'tablet', '1118128', '0814049', '08-14-02', date '2026-08-14', 54),
    ('Methyldopa', '250 mg', 'capsule', '1118129', '0918049', '09-18-02', date '2026-09-18', 2752),
    ('Metoclopramide', '10 mg', 'tablet', '1118130', '0814050', '08-14-02', date '2026-08-14', 785),
    ('Metoclopramide', '5 mg/5 mL, 60 Ml', 'bottle', '1118131', '0918050', '09-18-01', date '2026-09-18', 15),
    ('Metoprolol', '100 mg', 'tablet', '1118132', '0814051', '08-14-02', date '2026-08-14', 1825),
    ('Metoprolol', '50 mg', 'tablet', '1118133', '0918051', '09-18-02', date '2026-09-18', 4820),
    ('Metronidazole', '125 mg/5 mL, 60 mL oral suspension', 'bottle', '1118134', '0715017', '07-15-01', date '2026-07-15', 28),
    ('Metronidazole', '500 mg', 'tablet', '1118135', '0715018', '07-15-02', date '2026-07-15', 818),
    ('Micronutrient Powder (MNP)', 'Multi-vitamin/mineral powder sachet', 'sachet', '1118136', '0814052', '08-14-01', date '2026-08-14', 120),
    ('Montelukast', '10 mg', 'tablet', '1118137', '0715019', '07-15-02', date '2026-07-15', 100),
    ('Multivitamins', '120 mL syrup', 'bottle', '1118138', '0918052', '09-18-01', date '2026-09-18', 60),
    ('Mupirocin 2%', '5 g ointment', 'tube', '1118139', '0814053', '08-14-01', date '2026-08-14', 60),
    ('Nifedipine', '10 mg', 'capsule', '1118140', '1028016', '10-28-02', date '2026-10-28', 1017),
    ('Olanzapine', '10 mg', 'tablet', '1118141', '0918053', '09-18-02', date '2026-09-18', 4819),
    ('Omeprazole', '20 mg', 'capsule', '1118142', '0814054', '08-14-02', date '2026-08-14', 990),
    ('Omeprazole', '40 mg', 'capsule', '1118143', '0918054', '09-18-02', date '2026-09-18', 12553),
    ('Paliperidone Palmitate', '100 mg/mL, 1 mL prolonged-release suspension', 'pre-filled syringe', '1118144', '0814055', '08-14-01', date '2026-08-14', 30),
    ('Paracetamol', '100 mg/mL, 15 mL', 'bottle', '1118145', '0918055', '09-18-01', date '2026-09-18', 680),
    ('Paracetamol', '250 mg/5mL, 60 mL, suspension', 'bottle', '1118146', '0814056', '08-14-01', date '2026-08-14', 656),
    ('Paracetamol', '500 mg', 'tablet', '1118147', '0918056', '09-18-02', date '2026-09-18', 120),
    ('Pneumococcal Conjugate Vaccine (PCV)', 'Standard immunization dose', 'vial', '1118148', '0814057', '08-14-01', date '2026-08-14', 30),
    ('Potassium Chloride (Durules)', '750 mg (approx. 10 mEq)', 'tablet', '1118149', '0918057', '09-18-02', date '2026-09-18', 695),
    ('Potassium Citrate', '10 mEq', 'tablet', '1118150', '0814058', '08-14-02', date '2026-08-14', 5211),
    ('Prednisone', '20 mg', 'tablet', '1118151', '0918058', '09-18-02', date '2026-09-18', 310),
    ('Propanolol', '10 mg', 'tablet', '1118152', '0814059', '08-14-02', date '2026-08-14', 121),
    ('Propylthiouracil (PTU)', '50 mg', 'tablet', '1118153', '0918059', '09-18-02', date '2026-09-18', 120),
    ('Pyrazinamide', '250 mg/5mL 120 mL', 'bottle', '1118154', '0814060', '08-14-01', date '2026-08-14', 60),
    ('Quitiapine', '100 mg', 'tablet', '1118155', '0918060', '09-18-02', date '2026-09-18', 120),
    ('Rabies Vaccine (Purified Chick Embryo Cell - PCEC)', 'Standard immunization dose', 'vial', '1118156', '0814061', '08-14-01', date '2026-08-14', 30),
    ('Ranitidine', '150 mg', 'tablet', '1118157', '0918061', '09-18-02', date '2026-09-18', 120),
    ('Rifampicin', '200 mg/5mL, 120 mL', 'bottle', '1118158', '0814062', '08-14-01', date '2026-08-14', 60),
    ('Risperidone', '2 mg', 'tablet', '1118159', '1028017', '10-28-02', date '2026-10-28', 8017),
    ('Rosuvastatin', '10mg', 'tablet', '1118160', '1028018', '10-28-02', date '2026-10-28', 9245),
    ('Rosuvastatin', '20mg', 'tablet', '1118161', '0918062', '09-18-02', date '2026-09-18', 19411),
    ('Salbutamol', '1 mg/mL, 2.5 mL', 'nebule', '1118162', '0814063', '08-14-01', date '2026-08-14', 1324),
    ('Salbutamol', '100 mcg/dose x 200 doses MDI', 'inhaler', '1118163', '0918063', '09-18-01', date '2026-09-18', 56),
    ('Salbutamol', '2mg', 'tablet', '1118164', '0814064', '08-14-02', date '2026-08-14', 1291),
    ('Salbutamol', '2mg/5mL, 60 mL', 'bottle', '1118165', '0918064', '09-18-01', date '2026-09-18', 221),
    ('Sambong', '500 mg', 'tablet', '1118166', '0814065', '08-14-02', date '2026-08-14', 15185),
    ('Silver Sulfadiazine 1%', '25 g', 'tube', '1118167', '0918065', '09-18-01', date '2026-09-18', 94),
    ('Simvastatin', '20 mg', 'tablet', '1118168', '0814066', '08-14-02', date '2026-08-14', 6082),
    ('Simvastatin', '40 mg', 'tablet', '1118169', '0918066', '09-18-02', date '2026-09-18', 1991),
    ('Sodium Bicarbonate', '650 mg', 'tablet', '1118170', '0814067', '08-14-02', date '2026-08-14', 7898),
    ('Spironolactone', '50 mg', 'tablet', '1118171', '0918067', '09-18-02', date '2026-09-18', 311),
    ('Tamsulosin', '400 mcg', 'tablet', '1118172', '0814068', '08-14-02', date '2026-08-14', 19673),
    ('Telmisartan', '40 mg', 'tablet', '1118173', '0918068', '09-18-02', date '2026-09-18', 120),
    ('Telmisartan', '80 mg', 'tablet', '1118174', '0715020', '07-15-02', date '2026-07-15', 1368),
    ('Tetanus Toxoid Vaccine', '0.5 mL', 'ampule', '1118175', '0814069', '08-14-01', date '2026-08-14', 30),
    ('Tobramycin', '0.3%, 5 mL', 'bottle', '1118176', '0715021', '07-15-01', date '2026-07-15', 2),
    ('Tobramycin + Dexamethasone', '0.3% + 0.1%, 5 mL eye drops', 'bottle', '1118177', '0715022', '07-15-01', date '2026-07-15', 10),
    ('Tranexamic acid', '500 mg', 'tablet', '1118178', '0918069', '09-18-02', date '2026-09-18', 120),
    ('Trimetazidine', '35 mg', 'tablet', '1118179', '1028019', '10-28-02', date '2026-10-28', 14766),
    ('Tuberculin Purified Protein Derivative (PPD)', '2 TU / 0.1 mL, 5 mL', 'vial', '1118180', '0814070', '08-14-01', date '2026-08-14', 30),
    ('Valproic acid', '500 mg', 'tablet', '1118181', '0918070', '09-18-02', date '2026-09-18', 120),
    ('Valproic Acid', '250 mg/5 mL, 120 mL Syrup Bottle', 'bottle', '1118182', '0814071', '08-14-01', date '2026-08-14', 15),
    ('Vitamin A (Retinol)', '200,000 IU', 'capsule', '1118183', '0918071', '09-18-02', date '2026-09-18', 851),
    ('Zinc sufate', '27.5 mg/mL, 15 mL, oral drops', 'bottle', '1118184', '0814072', '08-14-01', date '2026-08-14', 60),
    ('Zinc Sulfate', '55mg/5mL, 60 mL syrup', 'bottle', '1118185', '0918072', '09-18-01', date '2026-09-18', 339)
)
update public.inventory inv
set
  date_received = rm.new_date_received,
  po_number = rm.new_po_number,
  batch_number = rm.new_batch_number,
  quantity = rm.cho_gross_qty,
  updated_at = now()
from realign_map rm
cross join cho_facility cf
join public.medicines m
  on m.generic_name = rm.generic_name
 and m.dosage = rm.dosage
 and m.unit_of_measure = rm.unit_of_measure
where inv.facility_id = cf.facility_id
  and inv.medicine_id = m.id
  and inv.batch_number = rm.old_batch_number
  and inv.po_number in ('11-18-01', '11-18-02');

-- Step B: Insert 12 completed Jul–Oct Barangay Health Center requests, 38 items,
-- 38 BHS destination inventory lots, BHS thresholds, CHO source deductions, and 38 fulfillments.
do $bhs$
declare
  v_cho_facility_id uuid;
  v_cho_pharma_id uuid;
  v_inayagan_bhw_id uuid;
  v_req record;
  v_line record;
  v_bhs_facility_id uuid;
  v_requested_by uuid;
  v_received_by uuid;
  v_encoded_by uuid;
  v_request_id uuid;
  v_medicine_id uuid;
  v_source_inv public.inventory%rowtype;
  v_request_item_id uuid;
  v_dest_inv_id uuid;
begin
  select id into v_cho_facility_id
  from public.facilities
  where facility_code = 'CHO-NAGA';

  if v_cho_facility_id is null then
    raise exception 'CHO-NAGA facility not found.';
  end if;

  select p.id into v_cho_pharma_id
  from public.profiles p
  join public.facilities f on f.id = p.facility_id
  where f.facility_code = 'CHO-NAGA'
    and p.status = 'ACTIVE'
    and p.role in ('PHARMA_II', 'PHARMA_I')
  order by case when p.role = 'PHARMA_II' then 0 else 1 end, p.id
  limit 1;

  if v_cho_pharma_id is null then
    raise exception 'Active CHO pharmacy profile not found.';
  end if;

  select p.id into v_inayagan_bhw_id
  from public.profiles p
  join public.facilities f on f.id = p.facility_id
  where f.facility_code = 'HC-INAYAGAN'
    and p.status = 'ACTIVE'
    and p.role = 'BHW'
  order by p.id
  limit 1;

  if v_inayagan_bhw_id is null then
    raise exception 'Active HC-INAYAGAN BHW profile not found.';
  end if;

  for v_req in
    select *
    from (
      values
      ('REQ-JUL-01', 'HC-INAYAGAN', 'SYSTEM', null::text, null::text, timestamptz '2026-07-20T09:15:00+08:00', timestamptz '2026-07-20T14:20:00+08:00', timestamptz '2026-07-21T10:05:00+08:00', date '2026-07-20', 'Monthly barangay maintenance & infection control replenishment (July)'),
      ('REQ-JUL-02', 'HC-ALPACO', 'MANUAL_PAPER', 'BHW Elena Saberon', 'RIS-2026-07-001', timestamptz '2026-07-23T08:45:00+08:00', timestamptz '2026-07-24T11:10:00+08:00', timestamptz '2026-07-24T15:30:00+08:00', date '2026-07-24', 'Paper requisition slip for cardiovascular & pediatric clinic stock'),
      ('REQ-JUL-03', 'HC-TUYAN', 'MANUAL_PAPER', 'BHW Marites Cañete', 'RIS-2026-07-002', timestamptz '2026-07-28T09:30:00+08:00', timestamptz '2026-07-29T10:45:00+08:00', timestamptz '2026-07-29T16:15:00+08:00', date '2026-07-29', 'End-of-July BHS hypertension & antibiotic stock allocation'),
      ('REQ-AUG-01', 'HC-COGON', 'MANUAL_PAPER', 'Maria Abella', 'RIS-2026-08-001', timestamptz '2026-08-18T08:30:00+08:00', timestamptz '2026-08-18T13:50:00+08:00', timestamptz '2026-08-19T09:40:00+08:00', date '2026-08-18', 'August hypertension, diabetes & pediatric suspension requisition'),
      ('REQ-AUG-02', 'HC-BALIRONG', 'MANUAL_PAPER', 'Ludemae', 'RIS-2026-08-002', timestamptz '2026-08-21T10:00:00+08:00', timestamptz '2026-08-22T09:30:00+08:00', timestamptz '2026-08-22T14:20:00+08:00', date '2026-08-22', 'Upland barangay clinic stock for respiratory & UTI cases'),
      ('REQ-AUG-03', 'HC-TINAAN', 'MANUAL_PAPER', 'BHW Rowena Delos Santos', 'RIS-2026-08-003', timestamptz '2026-08-26T09:10:00+08:00', timestamptz '2026-08-27T11:25:00+08:00', timestamptz '2026-08-28T10:00:00+08:00', date '2026-08-27', 'Pain relief, allergy & pediatric fever suspension allocation'),
      ('REQ-SEP-01', 'HC-INAYAGAN', 'SYSTEM', null::text, null::text, timestamptz '2026-09-21T09:05:00+08:00', timestamptz '2026-09-21T15:10:00+08:00', timestamptz '2026-09-22T11:00:00+08:00', date '2026-09-21', 'September maintenance drug & pediatric paracetamol drops replenishment'),
      ('REQ-SEP-02', 'HC-LANGTAD', 'MANUAL_PAPER', 'BHW Josephine Bacus', 'RIS-2026-09-001', timestamptz '2026-09-24T08:50:00+08:00', timestamptz '2026-09-25T10:15:00+08:00', timestamptz '2026-09-25T15:45:00+08:00', date '2026-09-25', 'Maternal iron-folate, cough syrup & bacterial infection stock'),
      ('REQ-SEP-03', 'HC-CENTRAL POBLACION', 'MANUAL_PAPER', 'BHW Carla Magsaysay', 'RIS-2026-09-002', timestamptz '2026-09-28T10:20:00+08:00', timestamptz '2026-09-29T14:00:00+08:00', timestamptz '2026-09-29T16:40:00+08:00', date '2026-09-29', 'September maintenance statin, PPI & antihistamine allocation'),
      ('REQ-OCT-01', 'HC-TUYAN', 'MANUAL_PAPER', 'BHW Marites Cañete', 'RIS-2026-10-001', timestamptz '2026-10-14T09:15:00+08:00', timestamptz '2026-10-15T11:30:00+08:00', timestamptz '2026-10-16T09:50:00+08:00', date '2026-10-15', 'October analgesic, urology & pediatric zinc replenishment'),
      ('REQ-OCT-02', 'HC-ALPACO', 'MANUAL_PAPER', 'Beatrice', 'RIS-2026-10-002', timestamptz '2026-10-22T08:40:00+08:00', timestamptz '2026-10-23T13:15:00+08:00', timestamptz '2026-10-23T16:05:00+08:00', date '2026-10-23', 'October barangay stock for beta-blocker, cough & allergy syrup'),
      ('REQ-OCT-03', 'HC-CENTRAL POBLACION', 'MANUAL_PAPER', 'BHW Carla Magsaysay', 'RIS-2026-10-003', timestamptz '2026-10-29T09:00:00+08:00', timestamptz '2026-10-29T14:45:00+08:00', timestamptz '2026-10-30T10:30:00+08:00', date '2026-10-29', 'Late-October Q4 maintenance & antibiotic restock allocation')
    ) as reqs(
      code,
      facility_code,
      request_source,
      manual_requested_by,
      paper_slip_reference,
      request_date,
      approved_at,
      received_at,
      bhs_date_received,
      remarks
    )
  loop
    select id into v_bhs_facility_id
    from public.facilities
    where facility_code = v_req.facility_code;

    if v_bhs_facility_id is null then
      raise exception 'Barangay facility % not found.', v_req.facility_code;
    end if;

    if not exists (
      select 1
      from public.medicine_requests mr
      where mr.facility_id = v_bhs_facility_id
        and mr.request_date = v_req.request_date
        and coalesce(mr.paper_slip_reference, '') = coalesce(v_req.paper_slip_reference, '')
        and coalesce(mr.remarks, '') = coalesce(v_req.remarks, '')
    ) then
      if v_req.request_source = 'SYSTEM' then
        v_requested_by := v_inayagan_bhw_id;
        v_received_by := v_inayagan_bhw_id;
        v_encoded_by := null;
      else
        v_requested_by := v_cho_pharma_id;
        v_received_by := v_cho_pharma_id;
        v_encoded_by := v_cho_pharma_id;
      end if;

      insert into public.medicine_requests (
        requested_by,
        facility_id,
        request_date,
        status,
        approved_by,
        approved_at,
        remarks,
        received_by,
        received_at,
        request_source,
        manual_requested_by,
        encoded_by,
        paper_slip_reference
      )
      values (
        v_requested_by,
        v_bhs_facility_id,
        v_req.request_date,
        'COMPLETED'::public.request_status,
        v_cho_pharma_id,
        v_req.approved_at,
        v_req.remarks,
        v_received_by,
        v_req.received_at,
        v_req.request_source,
        v_req.manual_requested_by,
        v_encoded_by,
        v_req.paper_slip_reference
      )
      returning id into v_request_id;

      for v_line in
        select *
        from (
          values
        ('REQ-JUL-01', 'Clopidogrel', '75 mg', 'tablet', '0715007', 400),
        ('REQ-JUL-01', 'Metronidazole', '500 mg', 'tablet', '0715018', 100),
        ('REQ-JUL-01', 'Cefalexin monohydrate', '250 mg/5 mL, 60 mL', 'bottle', '0715005', 20),
        ('REQ-JUL-02', 'Aspirin', '80 mg', 'tablet', '0715002', 300),
        ('REQ-JUL-02', 'Hyoscine N-butylbromide', '10 mg', 'tablet', '0715012', 150),
        ('REQ-JUL-02', 'Ibuprofen', '200 mg/5mL, 60 mL', 'bottle', '0715013', 10),
        ('REQ-JUL-03', 'Telmisartan', '80 mg', 'tablet', '0715020', 200),
        ('REQ-JUL-03', 'Atenolol', '100 mg', 'tablet', '0715003', 150),
        ('REQ-JUL-03', 'Doxycycline', '100 mg', 'capsule', '0715010', 100),
        ('REQ-AUG-01', 'Amlodipine', '5 mg', 'tablet', '0814005', 1500),
        ('REQ-AUG-01', 'Gliclazide', '80 mg', 'tablet', '0814036', 500),
        ('REQ-AUG-01', 'Amoxicillin Trihydrate', '100 mg/1mL,10 mL', 'bottle', '0814006', 30),
        ('REQ-AUG-02', 'Sambong', '500 mg', 'tablet', '0814065', 400),
        ('REQ-AUG-02', 'Ciprofloxacin', '500 mg', 'tablet', '0814020', 300),
        ('REQ-AUG-02', 'Salbutamol', '1 mg/mL, 2.5 mL', 'nebule', '0814063', 60),
        ('REQ-AUG-03', 'Celecoxib', '200 mg', 'capsule', '0814016', 400),
        ('REQ-AUG-03', 'Chlorphenamine maleate', '4mg', 'tablet', '0814019', 300),
        ('REQ-AUG-03', 'Paracetamol', '250 mg/5mL, 60 mL, suspension', 'bottle', '0814056', 30),
        ('REQ-SEP-01', 'Amlodipine', '10 mg', 'tablet', '0918004', 2000),
        ('REQ-SEP-01', 'Metformin Hydrochloride', '500 mg', 'tablet', '0918048', 1200),
        ('REQ-SEP-01', 'Paracetamol', '100 mg/mL, 15 mL', 'bottle', '0918055', 30),
        ('REQ-SEP-02', 'Ferrous Sulfate + folic acid', '60 mg + 400 mcg', 'capsule', '0918031', 3000),
        ('REQ-SEP-02', 'Co-Amoxiclav', '625mg', 'tablet', '0918023', 400),
        ('REQ-SEP-02', 'Lagundi leaf', '300 mg/5mL, 120 mL', 'bottle', '0814043', 25),
        ('REQ-SEP-03', 'Rosuvastatin', '20mg', 'tablet', '0918062', 500),
        ('REQ-SEP-03', 'Omeprazole', '40 mg', 'capsule', '0918054', 300),
        ('REQ-SEP-03', 'Cetirizine', '10 mg', 'tablet', '0918016', 400),
        ('REQ-OCT-01', 'Mefenamic acid', '500 mg', 'capsule', '0918047', 400),
        ('REQ-OCT-01', 'Tamsulosin', '400 mcg', 'tablet', '0814068', 300),
        ('REQ-OCT-01', 'Zinc Sulfate', '55mg/5mL, 60 mL syrup', 'bottle', '0918072', 20),
        ('REQ-OCT-02', 'Metoprolol', '50 mg', 'tablet', '0918051', 300),
        ('REQ-OCT-02', 'Lagundi leaf', '300 mg', 'tablet', '0918042', 300),
        ('REQ-OCT-02', 'Cetirizine', '1mg/mL 60mL syrup', 'bottle', '0814017', 25),
        ('REQ-OCT-03', 'Losartan', '50 mg', 'tablet', '1028014', 3000),
        ('REQ-OCT-03', 'Losartan', '100 mg', 'tablet', '1028013', 1500),
        ('REQ-OCT-03', 'Atorvastatin', '20 mg', 'tablet', '1028001', 800),
        ('REQ-OCT-03', 'Cefuroxime', '500 mg', 'tablet', '1028005', 300),
        ('REQ-OCT-03', 'Co-Amoxiclav', '200 mg + 28.5 mg / 5 mL, 70 mL', 'bottle', '1028008', 20)
        ) as lines(
          req_code,
          generic_name,
          dosage,
          unit_of_measure,
          cho_batch_number,
          qty
        )
        where lines.req_code = v_req.code
      loop
        select id into v_medicine_id
        from public.medicines m
        where m.generic_name = v_line.generic_name
          and m.dosage = v_line.dosage
          and m.unit_of_measure = v_line.unit_of_measure;

        if v_medicine_id is null then
          raise exception 'Medicine not found for % % (%).', v_line.generic_name, v_line.dosage, v_line.unit_of_measure;
        end if;

        select * into v_source_inv
        from public.inventory inv
        where inv.facility_id = v_cho_facility_id
          and inv.medicine_id = v_medicine_id
          and inv.batch_number = v_line.cho_batch_number
        for update;

        if v_source_inv.id is null then
          raise exception 'CHO source lot % not found for medicine %.', v_line.cho_batch_number, v_medicine_id;
        end if;

        if v_source_inv.quantity < v_line.qty then
          raise exception 'Insufficient CHO stock in lot % (% < %).', v_line.cho_batch_number, v_source_inv.quantity, v_line.qty;
        end if;

        insert into public.medicine_request_items (
          request_id,
          medicine_id,
          quantity,
          consumed_quantity
        )
        values (
          v_request_id,
          v_medicine_id,
          v_line.qty,
          0
        )
        returning id into v_request_item_id;

        insert into public.facility_medicine_thresholds (
          facility_id,
          medicine_id,
          threshold,
          is_custom,
          updated_at
        )
        values (
          v_bhs_facility_id,
          v_medicine_id,
          greatest(10, round(v_line.qty * 0.25)::integer),
          false,
          now()
        )
        on conflict (facility_id, medicine_id) do nothing;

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
          disposed_quantity,
          updated_at
        )
        values (
          v_bhs_facility_id,
          v_medicine_id,
          v_line.qty,
          v_source_inv.batch_number,
          v_req.bhs_date_received,
          v_source_inv.expiration_date,
          v_source_inv.po_number,
          v_source_inv.unit_cost,
          'PROCUREMENT',
          'ACTIVE',
          v_source_inv.brand_name,
          v_source_inv.supplier_name,
          v_source_inv.supplier_address,
          v_source_inv.supplier_contact,
          0,
          now()
        )
        returning id into v_dest_inv_id;

        update public.inventory
        set
          quantity = quantity - v_line.qty,
          updated_at = now()
        where id = v_source_inv.id;

        insert into public.medicine_request_fulfillments (
          request_id,
          request_item_id,
          source_inventory_id,
          destination_inventory_id,
          quantity,
          fulfilled_by,
          fulfilled_at
        )
        values (
          v_request_id,
          v_request_item_id,
          v_source_inv.id,
          v_dest_inv_id,
          v_line.qty,
          v_cho_pharma_id,
          v_req.approved_at
        );
      end loop;
    end if;
  end loop;
end
$bhs$;

-- Step C: Post-migration assertions
do $verify$
declare
  v_cho_facility_id uuid;
  v_cho_lots integer;
  v_cho_distinct_meds integer;
  v_cho_total_units bigint;
  v_old_po_cnt integer;
  v_jul_cnt integer;
  v_jul_units bigint;
  v_aug_cnt integer;
  v_aug_units bigint;
  v_sep_cnt integer;
  v_sep_units bigint;
  v_oct_cnt integer;
  v_oct_units bigint;
  v_non_cho_cnt integer;
  v_bhs_new_cnt integer;
  v_bhs_new_units bigint;
  v_req_cnt integer;
  v_req_item_cnt integer;
  v_fulfill_cnt integer;
  v_chrono_bad integer;
  v_dispensing_cnt integer;
begin
  select id into v_cho_facility_id
  from public.facilities
  where facility_code = 'CHO-NAGA';

  select count(*), count(distinct medicine_id), coalesce(sum(quantity), 0)
  into v_cho_lots, v_cho_distinct_meds, v_cho_total_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and status = 'ACTIVE';

  if v_cho_lots <> 197 or v_cho_distinct_meds <> 197 or v_cho_total_units <> 1579425 then
    raise exception 'CHO ending state mismatch: lots=%, distinct_meds=%, total_units=%.',
      v_cho_lots, v_cho_distinct_meds, v_cho_total_units;
  end if;

  select count(*) into v_old_po_cnt
  from public.inventory
  where po_number in ('11-18-01', '11-18-02');

  if v_old_po_cnt <> 0 then
    raise exception 'Expected 0 inventory rows left with PO 11-18-01/11-18-02, found %.', v_old_po_cnt;
  end if;

  select count(*), coalesce(sum(quantity), 0) into v_jul_cnt, v_jul_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and date_received = date '2026-07-15'
    and po_number in ('07-15-01', '07-15-02');
  if v_jul_cnt <> 22 or v_jul_units <> 19984 then
    raise exception 'July CHO tranche mismatch: rows=%, units=%.', v_jul_cnt, v_jul_units;
  end if;

  select count(*), coalesce(sum(quantity), 0) into v_aug_cnt, v_aug_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and date_received = date '2026-08-14'
    and po_number in ('08-14-01', '08-14-02');
  if v_aug_cnt <> 72 or v_aug_units <> 227015 then
    raise exception 'August CHO tranche mismatch: rows=%, units=%.', v_aug_cnt, v_aug_units;
  end if;

  select count(*), coalesce(sum(quantity), 0) into v_sep_cnt, v_sep_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and date_received = date '2026-09-18'
    and po_number in ('09-18-01', '09-18-02');
  if v_sep_cnt <> 72 or v_sep_units <> 615501 then
    raise exception 'September CHO tranche mismatch: rows=%, units=%.', v_sep_cnt, v_sep_units;
  end if;

  select count(*), coalesce(sum(quantity), 0) into v_oct_cnt, v_oct_units
  from public.inventory
  where facility_id = v_cho_facility_id
    and date_received = date '2026-10-28'
    and po_number in ('10-28-01', '10-28-02');
  if v_oct_cnt <> 19 or v_oct_units <> 620684 then
    raise exception 'October CHO tranche mismatch: rows=%, units=%.', v_oct_cnt, v_oct_units;
  end if;

  select count(*) into v_non_cho_cnt
  from public.inventory
  where facility_id <> v_cho_facility_id;
  if v_non_cho_cnt <> 53 then
    raise exception 'Expected 53 total non-CHO inventory rows, found %.', v_non_cho_cnt;
  end if;

  select count(*), coalesce(sum(quantity), 0)
  into v_bhs_new_cnt, v_bhs_new_units
  from public.inventory
  where facility_id <> v_cho_facility_id
    and po_number in ('07-15-01','07-15-02','08-14-01','08-14-02','09-18-01','09-18-02','10-28-01','10-28-02');
  if v_bhs_new_cnt <> 38 or v_bhs_new_units <> 19770 then
    raise exception 'New BHS inventory mismatch: rows=%, units=%.', v_bhs_new_cnt, v_bhs_new_units;
  end if;

  select count(*) into v_req_cnt from public.medicine_requests;
  select count(*) into v_req_item_cnt from public.medicine_request_items;
  select count(*) into v_fulfill_cnt from public.medicine_request_fulfillments;
  if v_req_cnt <> 26 or v_req_item_cnt <> 69 or v_fulfill_cnt <> 61 then
    raise exception 'Request table count mismatch: requests=%, items=%, fulfillments=%.',
      v_req_cnt, v_req_item_cnt, v_fulfill_cnt;
  end if;

  select count(*) into v_chrono_bad
  from public.medicine_request_fulfillments mrf
  join public.inventory src on src.id = mrf.source_inventory_id
  where (mrf.fulfilled_at at time zone 'Asia/Manila')::date < src.date_received;
  if v_chrono_bad <> 0 then
    raise exception 'Found % fulfillments earlier than source lot date_received.', v_chrono_bad;
  end if;

  select count(*) into v_dispensing_cnt from public.medicine_dispensing;
  if v_dispensing_cnt <> 11 then
    raise exception 'Expected medicine_dispensing to remain untouched at 11 rows, found %.', v_dispensing_cnt;
  end if;
end
$verify$;
