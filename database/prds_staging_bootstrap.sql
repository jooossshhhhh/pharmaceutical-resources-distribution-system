  -- ============================================================================
-- PRDS Naga — Schema-Only Staging Bootstrap SQL
-- Generated from production schema (pcktrkqqwykcmgswkjlj) — ZERO patient data
-- Run once in Supabase Studio -> prds-staging -> SQL Editor
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;

-- 1. ENUMS
DO $$ BEGIN CREATE TYPE public.dispensing_type AS ENUM ('WALK_IN', 'PROGRAM', 'REQUEST'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.facility_status AS ENUM ('ACTIVE', 'INACTIVE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.facility_type AS ENUM ('CHO', 'HEALTH_CENTER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.gender_type AS ENUM ('MALE', 'FEMALE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.notification_type AS ENUM ('LOW_STOCK', 'REQUEST_APPROVED', 'REQUEST_REJECTED', 'TRANSFER_APPROVED', 'TRANSFER_COMPLETED', 'ACCOUNT_APPROVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.profile_status AS ENUM ('PENDING', 'ACTIVE', 'DEACTIVATED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.request_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.supplier_status AS ENUM ('ACTIVE', 'INACTIVE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.user_role AS ENUM ('PHARMA_II', 'PHARMA_I', 'BHW'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. PRIVATE TABLES
CREATE TABLE IF NOT EXISTS private.offline_operation_receipts (
  user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  operation_type text NOT NULL,
  result_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY (user_id, operation_id)
);

-- 3. PUBLIC TABLES
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid,
  action text NOT NULL,
  module text NOT NULL,
  details text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.deleted_items_log (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  table_name text NOT NULL,
  record_id text NOT NULL,
  deleted_at timestamp with time zone DEFAULT now() NOT NULL,
  facility_id uuid
);

CREATE TABLE IF NOT EXISTS public.dispensing_idempotency_keys (
  operation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  items jsonb NOT NULL,
  prescribed_by text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.facilities (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  facility_name text NOT NULL,
  facility_code text NOT NULL,
  facility_type facility_type NOT NULL,
  address text NOT NULL,
  status facility_status DEFAULT 'ACTIVE'::facility_status NOT NULL,
  latitude numeric(10,7),
  longitude numeric(10,7),
  connectivity_mode text DEFAULT 'ONLINE_SYSTEM'::text,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.facility_medicine_thresholds (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  facility_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  threshold integer DEFAULT 0 NOT NULL,
  is_custom boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.forecasting (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  medicine_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  forecast_month date NOT NULL,
  predicted_quantity integer NOT NULL,
  generated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.historical_dispensing_baselines (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  facility_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  month date NOT NULL,
  total_dispensed integer NOT NULL,
  source_label text NOT NULL,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.inventory (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  facility_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  quantity integer NOT NULL,
  batch_number text NOT NULL,
  date_received date NOT NULL,
  expiration_date date NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  po_number text,
  unit_cost numeric(12,4),
  intake_type text DEFAULT 'PROCUREMENT'::text,
  return_reason text,
  status text DEFAULT 'ACTIVE'::text,
  disposed_at timestamp with time zone,
  disposal_method text,
  disposed_by uuid,
  brand_name text,
  supplier_name text,
  supplier_address text,
  supplier_contact text,
  origin_facility_id uuid,
  disposed_quantity integer DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS public.medicine_dispensing (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  facility_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  inventory_id uuid,
  quantity integer NOT NULL,
  dispensing_type dispensing_type NOT NULL,
  dispensed_by uuid NOT NULL,
  patient_id uuid NOT NULL,
  dispense_date timestamp with time zone DEFAULT now() NOT NULL,
  dispensing_transaction_id uuid,
  voided_by uuid,
  voided_at timestamp with time zone,
  void_reason text,
  prescribed_by text,
  needed_quantity integer NOT NULL,
  follow_up_action text,
  follow_up_date date,
  referred_facility_id uuid,
  is_manual_record boolean DEFAULT false NOT NULL,
  manual_dispensed_by text,
  record_type text DEFAULT 'LIVE_DISPENSING'::text NOT NULL,
  unit_cost_at_dispense numeric(12,4),
  total_cost_at_dispense numeric(12,2) GENERATED ALWAYS AS (round(((quantity)::numeric * COALESCE(unit_cost_at_dispense, (0)::numeric)), 2)) STORED,
  updated_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.medicine_request_fulfillments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  request_id uuid NOT NULL,
  request_item_id uuid NOT NULL,
  source_inventory_id uuid NOT NULL,
  destination_inventory_id uuid NOT NULL,
  quantity integer NOT NULL,
  fulfilled_by uuid NOT NULL,
  fulfilled_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.medicine_request_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  request_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  quantity integer NOT NULL,
  consumed_quantity integer DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.medicine_requests (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  requested_by uuid NOT NULL,
  facility_id uuid NOT NULL,
  request_date timestamp with time zone DEFAULT now() NOT NULL,
  status request_status DEFAULT 'PENDING'::request_status NOT NULL,
  approved_by uuid,
  approved_at timestamp with time zone,
  remarks text,
  received_by uuid,
  received_at timestamp with time zone,
  request_source text DEFAULT 'SYSTEM'::text NOT NULL,
  manual_requested_by text,
  encoded_by uuid,
  paper_slip_reference text,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.medicines (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  generic_name text NOT NULL,
  unit_of_measure text NOT NULL,
  dosage text NOT NULL,
  categories text[] DEFAULT '{}'::text[] NOT NULL,
  updated_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.other_programs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  program_name text NOT NULL,
  program_date date NOT NULL,
  description text,
  facility_id uuid,
  status text DEFAULT 'UPCOMING'::text NOT NULL,
  completed_at timestamp with time zone,
  cancelled_at timestamp with time zone,
  started_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.patients (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  gender gender_type NOT NULL,
  date_of_birth date NOT NULL,
  facility_id uuid NOT NULL,
  middle_name text,
  suffix text,
  contact_number text,
  address text,
  patient_code text NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  archived_at timestamp with time zone,
  archived_by uuid,
  archive_reason text,
  patient_category text DEFAULT 'REGULAR'::text NOT NULL,
  patient_category_other text
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text,
  phone_number text,
  role user_role DEFAULT 'BHW'::user_role NOT NULL,
  facility_id uuid,
  status profile_status DEFAULT 'PENDING'::profile_status NOT NULL,
  approved_by uuid,
  approved_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  avatar_url text,
  has_passcode boolean DEFAULT false,
  passcode_updated_at timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public.program_medicines (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  program_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  quantity_used integer NOT NULL,
  quantity_allocated integer DEFAULT 0 NOT NULL,
  quantity_returned integer DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS public.stock_deficit_audits (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  dispensing_id uuid NOT NULL,
  dispensing_transaction_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  medicine_id uuid NOT NULL,
  inventory_batch_id uuid,
  batch_number text,
  dispensed_by uuid NOT NULL,
  dispensed_quantity integer NOT NULL,
  available_at_sync integer NOT NULL,
  deficit_quantity integer NOT NULL,
  status text DEFAULT 'PENDING_RECONCILIATION'::text NOT NULL,
  reconciliation_action text,
  reconciled_by uuid,
  reconciled_at timestamp with time zone,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.stock_returns (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  status text DEFAULT 'PENDING'::text NOT NULL,
  remarks text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  lot_no text NOT NULL,
  medicine_id uuid,
  medicine_name text NOT NULL,
  brand_name text,
  quantity integer NOT NULL,
  unit_cost numeric(12,4) DEFAULT 0 NOT NULL,
  expiration_date date NOT NULL,
  reason text NOT NULL,
  facility_id uuid NOT NULL,
  submitted_by_id uuid,
  submitted_at timestamp with time zone NOT NULL,
  return_id text,
  confirmed_by_id uuid,
  confirmed_at timestamp with time zone,
  source_inventory_id uuid,
  dosage text,
  unit_of_measure text
);

-- 4. CONSTRAINTS
DO $$ BEGIN ALTER TABLE public.activity_logs ADD CONSTRAINT "activity_logs_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.deleted_items_log ADD CONSTRAINT "sync_tombstones_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.dispensing_idempotency_keys ADD CONSTRAINT "dispensing_idempotency_keys_pkey" PRIMARY KEY (operation_id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facilities ADD CONSTRAINT "facilities_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facility_medicine_thresholds ADD CONSTRAINT "facility_medicine_thresholds_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.forecasting ADD CONSTRAINT "forecasting_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.historical_dispensing_baselines ADD CONSTRAINT "historical_dispensing_baselines_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_items ADD CONSTRAINT "medicine_request_items_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicines ADD CONSTRAINT "medicines_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.notifications ADD CONSTRAINT "notifications_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.other_programs ADD CONSTRAINT "other_programs_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.patients ADD CONSTRAINT "patients_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT "profiles_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.program_medicines ADD CONSTRAINT "program_medicines_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_pkey" PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facilities ADD CONSTRAINT "facilities_facility_code_key" UNIQUE (facility_code); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facility_medicine_thresholds ADD CONSTRAINT "uq_facility_medicine_threshold" UNIQUE (facility_id, medicine_id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.forecasting ADD CONSTRAINT "forecasting_unique_prediction" UNIQUE (medicine_id, facility_id, forecast_month); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.historical_dispensing_baselines ADD CONSTRAINT "uq_historical_dispensing_baselines" UNIQUE (facility_id, medicine_id, month); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "uq_inventory_facility_batch" UNIQUE (facility_id, medicine_id, batch_number); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "uq_inventory_id_medicine" UNIQUE (id, medicine_id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_unique_batch" UNIQUE (request_item_id, source_inventory_id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_items ADD CONSTRAINT "request_item_unique_medicine" UNIQUE (request_id, medicine_id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicines ADD CONSTRAINT "medicines_unique_definition" UNIQUE (generic_name, dosage, unit_of_measure); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.patients ADD CONSTRAINT "patients_patient_code_key" UNIQUE (patient_code); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT "profiles_email_key" UNIQUE (email); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.program_medicines ADD CONSTRAINT "program_medicine_unique" UNIQUE (program_id, medicine_id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facilities ADD CONSTRAINT "facilities_latitude_range_check" CHECK (((latitude IS NULL) OR ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facilities ADD CONSTRAINT "facilities_longitude_range_check" CHECK (((longitude IS NULL) OR ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facility_medicine_thresholds ADD CONSTRAINT "facility_medicine_thresholds_threshold_check" CHECK ((threshold >= 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.forecasting ADD CONSTRAINT "forecasting_predicted_quantity_check" CHECK ((predicted_quantity >= 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.historical_dispensing_baselines ADD CONSTRAINT "historical_dispensing_baselines_month_check" CHECK ((month = (date_trunc('month'::text, (month)::timestamp with time zone))::date)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.historical_dispensing_baselines ADD CONSTRAINT "historical_dispensing_baselines_total_dispensed_check" CHECK ((total_dispensed >= 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_disposed_quantity_check" CHECK ((disposed_quantity >= 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_expiration_check" CHECK ((expiration_date > date_received)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_quantity_check" CHECK ((quantity >= 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_follow_up_action_check" CHECK (((follow_up_action IS NULL) OR (follow_up_action = ANY (ARRAY['SCHEDULE_NEXT_WEEK'::text, 'REFER_TO_BARANGAY'::text])))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_needed_quantity_check" CHECK (((needed_quantity > 0) AND (needed_quantity >= quantity))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_quantity_check" CHECK ((quantity > 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_record_type_check" CHECK ((record_type = ANY (ARRAY['LIVE_DISPENSING'::text, 'HISTORY_ONLY'::text, 'BARANGAY_DISPENSING_LOG'::text]))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_quantity_check" CHECK ((quantity > 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_items ADD CONSTRAINT "medicine_request_items_quantity_check" CHECK ((quantity > 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_source_check" CHECK ((request_source = ANY (ARRAY['SYSTEM'::text, 'MANUAL_PAPER'::text]))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.other_programs ADD CONSTRAINT "other_programs_status_check" CHECK ((status = ANY (ARRAY['UPCOMING'::text, 'ONGOING'::text, 'COMPLETED'::text, 'CANCELLED'::text]))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.program_medicines ADD CONSTRAINT "program_medicines_quantity_used_check" CHECK ((quantity_used >= 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_status_check" CHECK ((status = ANY (ARRAY['PENDING_RECONCILIATION'::text, 'RECONCILED'::text, 'VOIDED'::text]))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_quantity_check" CHECK ((quantity > 0)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'RECEIVED'::text, 'VERIFIED'::text, 'CONFIRMED'::text, 'CANCELLED'::text, 'REJECTED'::text]))); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_unit_cost_check" CHECK ((unit_cost >= (0)::numeric)); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.activity_logs ADD CONSTRAINT "activity_logs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.dispensing_idempotency_keys ADD CONSTRAINT "dispensing_idempotency_keys_patient_id_fkey" FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.dispensing_idempotency_keys ADD CONSTRAINT "dispensing_idempotency_keys_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facility_medicine_thresholds ADD CONSTRAINT "facility_medicine_thresholds_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.facility_medicine_thresholds ADD CONSTRAINT "facility_medicine_thresholds_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.forecasting ADD CONSTRAINT "forecasting_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.forecasting ADD CONSTRAINT "forecasting_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.historical_dispensing_baselines ADD CONSTRAINT "historical_dispensing_baselines_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.historical_dispensing_baselines ADD CONSTRAINT "historical_dispensing_baselines_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_disposed_by_fkey" FOREIGN KEY (disposed_by) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.inventory ADD CONSTRAINT "inventory_origin_facility_id_fkey" FOREIGN KEY (origin_facility_id) REFERENCES facilities(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "fk_dispensing_inventory_medicine" FOREIGN KEY (inventory_id, medicine_id) REFERENCES inventory(id, medicine_id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_dispensed_by_fkey" FOREIGN KEY (dispensed_by) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_inventory_id_fkey" FOREIGN KEY (inventory_id) REFERENCES inventory(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_patient_id_fkey" FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_referred_facility_id_fkey" FOREIGN KEY (referred_facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_dispensing ADD CONSTRAINT "medicine_dispensing_voided_by_fkey" FOREIGN KEY (voided_by) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_destination_inventory_id_fkey" FOREIGN KEY (destination_inventory_id) REFERENCES inventory(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_fulfilled_by_fkey" FOREIGN KEY (fulfilled_by) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_request_id_fkey" FOREIGN KEY (request_id) REFERENCES medicine_requests(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_request_item_id_fkey" FOREIGN KEY (request_item_id) REFERENCES medicine_request_items(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_fulfillments ADD CONSTRAINT "medicine_request_fulfillments_source_inventory_id_fkey" FOREIGN KEY (source_inventory_id) REFERENCES inventory(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_items ADD CONSTRAINT "medicine_request_items_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_request_items ADD CONSTRAINT "medicine_request_items_request_id_fkey" FOREIGN KEY (request_id) REFERENCES medicine_requests(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_encoded_by_fkey" FOREIGN KEY (encoded_by) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_received_by_fkey" FOREIGN KEY (received_by) REFERENCES profiles(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.medicine_requests ADD CONSTRAINT "medicine_requests_requested_by_fkey" FOREIGN KEY (requested_by) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.notifications ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.other_programs ADD CONSTRAINT "other_programs_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.patients ADD CONSTRAINT "patients_archived_by_fkey" FOREIGN KEY (archived_by) REFERENCES profiles(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.patients ADD CONSTRAINT "patients_created_by_fkey" FOREIGN KEY (created_by) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.patients ADD CONSTRAINT "patients_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT "profiles_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT "profiles_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT "profiles_id_auth_users_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.program_medicines ADD CONSTRAINT "program_medicines_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.program_medicines ADD CONSTRAINT "program_medicines_program_id_fkey" FOREIGN KEY (program_id) REFERENCES other_programs(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_dispensed_by_fkey" FOREIGN KEY (dispensed_by) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_dispensing_id_fkey" FOREIGN KEY (dispensing_id) REFERENCES medicine_dispensing(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_inventory_batch_id_fkey" FOREIGN KEY (inventory_batch_id) REFERENCES inventory(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_deficit_audits ADD CONSTRAINT "stock_deficit_audits_reconciled_by_fkey" FOREIGN KEY (reconciled_by) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_confirmed_by_id_fkey" FOREIGN KEY (confirmed_by_id) REFERENCES profiles(id); EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_facility_id_fkey" FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE RESTRICT; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_medicine_id_fkey" FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE public.stock_returns ADD CONSTRAINT "stock_returns_submitted_by_id_fkey" FOREIGN KEY (submitted_by_id) REFERENCES profiles(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;

-- 5. INDEXES
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_id ON public.activity_logs USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_deleted_items_log_delta ON public.deleted_items_log USING btree (table_name, deleted_at DESC);
CREATE INDEX IF NOT EXISTS idx_deleted_items_log_facility_deleted_at ON public.deleted_items_log USING btree (facility_id, deleted_at DESC);
CREATE INDEX IF NOT EXISTS dispensing_idempotency_keys_patient_id_idx ON public.dispensing_idempotency_keys USING btree (patient_id);
CREATE INDEX IF NOT EXISTS dispensing_idempotency_keys_user_id_idx ON public.dispensing_idempotency_keys USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_facilities_code ON public.facilities USING btree (facility_code);
CREATE INDEX IF NOT EXISTS idx_facilities_updated_at ON public.facilities USING btree (updated_at);
CREATE INDEX IF NOT EXISTS idx_fmt_facility_medicine ON public.facility_medicine_thresholds USING btree (facility_id, medicine_id);
CREATE INDEX IF NOT EXISTS idx_fmt_medicine_id ON public.facility_medicine_thresholds USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_forecasting_facility_id ON public.forecasting USING btree (facility_id);
CREATE INDEX IF NOT EXISTS idx_forecasting_medicine_id ON public.forecasting USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_forecasting_updated_at ON public.forecasting USING btree (updated_at);
CREATE INDEX IF NOT EXISTS idx_historical_dispensing_baselines_facility_month ON public.historical_dispensing_baselines USING btree (facility_id, month);
CREATE INDEX IF NOT EXISTS idx_historical_dispensing_baselines_medicine ON public.historical_dispensing_baselines USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_inventory_facility_id ON public.inventory USING btree (facility_id);
CREATE INDEX IF NOT EXISTS idx_inventory_fefo_active ON public.inventory USING btree (facility_id, medicine_id, expiration_date, date_received) WHERE (quantity > 0);
CREATE INDEX IF NOT EXISTS idx_inventory_fefo_active_v2 ON public.inventory USING btree (facility_id, medicine_id, expiration_date, date_received, id) WHERE (quantity > 0);
CREATE INDEX IF NOT EXISTS idx_inventory_intake_type ON public.inventory USING btree (intake_type);
CREATE INDEX IF NOT EXISTS idx_inventory_medicine_id ON public.inventory USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_inventory_origin_facility_id ON public.inventory USING btree (origin_facility_id);
CREATE INDEX IF NOT EXISTS idx_inventory_po_number ON public.inventory USING btree (po_number);
CREATE INDEX IF NOT EXISTS idx_inventory_status ON public.inventory USING btree (status);
CREATE INDEX IF NOT EXISTS inventory_disposed_by_idx ON public.inventory USING btree (disposed_by);
CREATE INDEX IF NOT EXISTS idx_dispensing_patient_monthly_eligibility ON public.medicine_dispensing USING btree (patient_id, dispense_date) WHERE (voided_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_dispensed_by ON public.medicine_dispensing USING btree (dispensed_by);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_facility_date ON public.medicine_dispensing USING btree (facility_id, dispense_date DESC);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_facility_id ON public.medicine_dispensing USING btree (facility_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_inventory_id ON public.medicine_dispensing USING btree (inventory_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_inventory_medicine ON public.medicine_dispensing USING btree (inventory_id, medicine_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_manual_patient_date ON public.medicine_dispensing USING btree (patient_id, dispense_date DESC) WHERE (is_manual_record = true);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_medicine_id ON public.medicine_dispensing USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_patient_date ON public.medicine_dispensing USING btree (patient_id, dispense_date);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_patient_id ON public.medicine_dispensing USING btree (patient_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_patient_medicine_month ON public.medicine_dispensing USING btree (patient_id, medicine_id, dispense_date) WHERE (voided_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_record_type_patient_date ON public.medicine_dispensing USING btree (record_type, patient_id, dispense_date DESC);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_transaction ON public.medicine_dispensing USING btree (dispensing_transaction_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_tx_id ON public.medicine_dispensing USING btree (dispensing_transaction_id);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_updated_at ON public.medicine_dispensing USING btree (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_voided_by ON public.medicine_dispensing USING btree (voided_by);
CREATE INDEX IF NOT EXISTS medicine_dispensing_referred_facility_id_idx ON public.medicine_dispensing USING btree (referred_facility_id);
CREATE INDEX IF NOT EXISTS idx_request_fulfillments_destination_inventory ON public.medicine_request_fulfillments USING btree (destination_inventory_id);
CREATE INDEX IF NOT EXISTS idx_request_fulfillments_fulfilled_by ON public.medicine_request_fulfillments USING btree (fulfilled_by);
CREATE INDEX IF NOT EXISTS idx_request_fulfillments_item ON public.medicine_request_fulfillments USING btree (request_item_id);
CREATE INDEX IF NOT EXISTS idx_request_fulfillments_request ON public.medicine_request_fulfillments USING btree (request_id);
CREATE INDEX IF NOT EXISTS idx_request_fulfillments_source_inventory ON public.medicine_request_fulfillments USING btree (source_inventory_id);
CREATE INDEX IF NOT EXISTS idx_medicine_request_items_medicine_id ON public.medicine_request_items USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_medicine_request_items_request_id ON public.medicine_request_items USING btree (request_id);
CREATE INDEX IF NOT EXISTS idx_medicine_requests_approved_by ON public.medicine_requests USING btree (approved_by);
CREATE INDEX IF NOT EXISTS idx_medicine_requests_facility_id ON public.medicine_requests USING btree (facility_id);
CREATE INDEX IF NOT EXISTS idx_medicine_requests_received_by ON public.medicine_requests USING btree (received_by);
CREATE INDEX IF NOT EXISTS idx_medicine_requests_requested_by ON public.medicine_requests USING btree (requested_by);
CREATE INDEX IF NOT EXISTS idx_medicine_requests_updated_at ON public.medicine_requests USING btree (updated_at);
CREATE INDEX IF NOT EXISTS medicine_requests_encoded_by_idx ON public.medicine_requests USING btree (encoded_by);
CREATE INDEX IF NOT EXISTS idx_medicines_updated_at ON public.medicines USING btree (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications USING btree (user_id);
CREATE INDEX IF NOT EXISTS other_programs_facility_status_idx ON public.other_programs USING btree (facility_id, status, program_date);
CREATE INDEX IF NOT EXISTS idx_patients_archived_at ON public.patients USING btree (archived_at);
CREATE INDEX IF NOT EXISTS idx_patients_category ON public.patients USING btree (patient_category);
CREATE INDEX IF NOT EXISTS idx_patients_created_by ON public.patients USING btree (created_by);
CREATE INDEX IF NOT EXISTS idx_patients_facility ON public.patients USING btree (facility_id);
CREATE INDEX IF NOT EXISTS idx_patients_facility_archived_at ON public.patients USING btree (facility_id, archived_at);
CREATE INDEX IF NOT EXISTS idx_patients_facility_category ON public.patients USING btree (facility_id, patient_category);
CREATE INDEX IF NOT EXISTS patients_archived_by_idx ON public.patients USING btree (archived_by);
CREATE INDEX IF NOT EXISTS idx_profiles_approved_by ON public.profiles USING btree (approved_by);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower_unique ON public.profiles USING btree (lower(btrim(email))) WHERE ((email IS NOT NULL) AND (btrim(email) <> ''::text));
CREATE INDEX IF NOT EXISTS idx_profiles_facility ON public.profiles USING btree (facility_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique ON public.profiles USING btree (regexp_replace(phone_number, '\D'::text, ''::text, 'g'::text)) WHERE ((phone_number IS NOT NULL) AND (regexp_replace(phone_number, '\D'::text, ''::text, 'g'::text) <> ''::text));
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles USING btree (role);
CREATE INDEX IF NOT EXISTS idx_program_medicines_medicine_id ON public.program_medicines USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_program_medicines_program_id ON public.program_medicines USING btree (program_id);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_dispensed_by ON public.stock_deficit_audits USING btree (dispensed_by);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_dispensing_id ON public.stock_deficit_audits USING btree (dispensing_id);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_facility ON public.stock_deficit_audits USING btree (facility_id, status);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_inventory_batch_id ON public.stock_deficit_audits USING btree (inventory_batch_id) WHERE (inventory_batch_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_medicine_id ON public.stock_deficit_audits USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_reconciled_by ON public.stock_deficit_audits USING btree (reconciled_by) WHERE (reconciled_by IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_status ON public.stock_deficit_audits USING btree (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_tx ON public.stock_deficit_audits USING btree (dispensing_transaction_id, dispensing_id);
CREATE INDEX IF NOT EXISTS idx_stock_returns_confirmed_at ON public.stock_returns USING btree (confirmed_at);
CREATE INDEX IF NOT EXISTS idx_stock_returns_confirmed_by_id ON public.stock_returns USING btree (confirmed_by_id);
CREATE INDEX IF NOT EXISTS idx_stock_returns_facility ON public.stock_returns USING btree (facility_id);
CREATE INDEX IF NOT EXISTS idx_stock_returns_lot_no ON public.stock_returns USING btree (lot_no);
CREATE INDEX IF NOT EXISTS idx_stock_returns_medicine ON public.stock_returns USING btree (medicine_id);
CREATE INDEX IF NOT EXISTS idx_stock_returns_reason ON public.stock_returns USING btree (reason);
CREATE INDEX IF NOT EXISTS idx_stock_returns_return_id ON public.stock_returns USING btree (return_id);
CREATE INDEX IF NOT EXISTS idx_stock_returns_status ON public.stock_returns USING btree (status);
CREATE INDEX IF NOT EXISTS idx_stock_returns_submitted_at ON public.stock_returns USING btree (submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_returns_submitted_by_id ON public.stock_returns USING btree (submitted_by_id);

-- 6. FUNCTIONS & RPCs
CREATE OR REPLACE FUNCTION private.claim_offline_operation(p_operation_id uuid, p_operation_type text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_row_count integer;
  v_existing_type text;
  v_result_id uuid;
begin
  if v_user_id is null or p_operation_id is null then
    raise exception 'An authenticated user and operation ID are required.' using errcode = '42501';
  end if;

  insert into private.offline_operation_receipts (user_id, operation_id, operation_type)
  values (v_user_id, p_operation_id, p_operation_type)
  on conflict (user_id, operation_id) do nothing;

  get diagnostics v_row_count = row_count;
  if v_row_count = 1 then
    return null;
  end if;

  select receipt.operation_type, receipt.result_id
    into v_existing_type, v_result_id
    from private.offline_operation_receipts receipt
   where receipt.user_id = v_user_id
     and receipt.operation_id = p_operation_id;

  if v_existing_type <> p_operation_type or v_result_id is null then
    raise exception 'Operation ID has already been used or has no completed result.' using errcode = '23505';
  end if;

  return v_result_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_patient_manual_dispensing_record(p_patient_id uuid, p_medicine_id uuid, p_needed_quantity integer, p_quantity integer, p_dispensing_facility_id uuid, p_prescribed_by text, p_manual_dispensed_by text, p_dispense_date date, p_record_type text DEFAULT 'HISTORY_ONLY'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_available_quantity integer;
    v_batch record;
    v_caller_facility uuid;
    v_caller_id uuid;
    v_caller_role public.user_role;
    v_dispensing_id uuid;
    v_first_dispensing_id uuid;
    v_patient_facility uuid;
    v_remaining integer;
    v_take integer;
    v_transaction_id uuid := gen_random_uuid();
BEGIN
    SELECT p.id, p.role, p.facility_id
      INTO v_caller_id, v_caller_role, v_caller_facility
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE'
       AND f.facility_type = 'CHO';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active CHO account is required to add manual patient records.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Only CHO staff can add manual patient records.'
            USING errcode = '42501';
    END IF;

    SELECT pt.facility_id
      INTO v_patient_facility
      FROM public.patients pt
     WHERE pt.id = p_patient_id;

    p_record_type := COALESCE(p_record_type, 'HISTORY_ONLY');

    IF p_record_type NOT IN ('HISTORY_ONLY', 'BARANGAY_DISPENSING_LOG') THEN
        RAISE EXCEPTION 'Choose a valid record type.'
            USING errcode = '22023';
    END IF;

    IF p_patient_id IS NULL
       OR p_medicine_id IS NULL
       OR p_dispensing_facility_id IS NULL
       OR p_needed_quantity IS NULL
       OR p_quantity IS NULL
       OR p_needed_quantity <= 0
       OR p_quantity <= 0
       OR p_needed_quantity < p_quantity
       OR NULLIF(pg_catalog.btrim(COALESCE(p_prescribed_by, '')), '') IS NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(p_manual_dispensed_by, '')), '') IS NULL
       OR p_dispense_date IS NULL
       OR p_dispense_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'Complete all manual record fields with valid values.'
            USING errcode = '22023';
    END IF;

    IF v_patient_facility IS NULL THEN
        RAISE EXCEPTION 'Patient not found.'
            USING errcode = 'P0001';
    END IF;

    IF p_dispensing_facility_id NOT IN (v_caller_facility, v_patient_facility) THEN
        RAISE EXCEPTION 'Dispensing facility must be CHO/current facility or the patient registered health center.'
            USING errcode = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.medicines m WHERE m.id = p_medicine_id) THEN
        RAISE EXCEPTION 'Medicine not found.'
            USING errcode = 'P0001';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.facilities f
         WHERE f.id = p_dispensing_facility_id
           AND f.status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'Active dispensing facility not found.'
            USING errcode = 'P0001';
    END IF;

    IF p_record_type = 'HISTORY_ONLY' THEN
        INSERT INTO public.medicine_dispensing (
            facility_id,
            medicine_id,
            inventory_id,
            quantity,
            needed_quantity,
            prescribed_by,
            dispensing_type,
            dispensed_by,
            patient_id,
            dispense_date,
            dispensing_transaction_id,
            is_manual_record,
            manual_dispensed_by,
            record_type
        )
        VALUES (
            p_dispensing_facility_id,
            p_medicine_id,
            NULL,
            p_quantity,
            p_needed_quantity,
            pg_catalog.btrim(p_prescribed_by),
            'WALK_IN',
            v_caller_id,
            p_patient_id,
            p_dispense_date::timestamptz,
            v_transaction_id,
            true,
            pg_catalog.btrim(p_manual_dispensed_by),
            'HISTORY_ONLY'
        )
        RETURNING id INTO v_first_dispensing_id;
    ELSE
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(p_dispensing_facility_id::text || ':' || p_medicine_id::text, 0)
        );

        PERFORM i.id
          FROM public.inventory i
         WHERE i.facility_id = p_dispensing_facility_id
           AND i.medicine_id = p_medicine_id
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE
         ORDER BY i.expiration_date, i.date_received, i.id
         FOR UPDATE;

        SELECT COALESCE(SUM(i.quantity), 0)::integer
          INTO v_available_quantity
          FROM public.inventory i
         WHERE i.facility_id = p_dispensing_facility_id
           AND i.medicine_id = p_medicine_id
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE;

        IF v_available_quantity < p_quantity THEN
            RAISE EXCEPTION 'Not enough available stock at the selected dispensing facility. Available quantity: %.', v_available_quantity
                USING errcode = 'P0001';
        END IF;

        v_remaining := p_quantity;

        FOR v_batch IN
            SELECT i.id, i.quantity, i.unit_cost
              FROM public.inventory i
             WHERE i.facility_id = p_dispensing_facility_id
               AND i.medicine_id = p_medicine_id
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND i.expiration_date > CURRENT_DATE
             ORDER BY i.expiration_date, i.date_received, i.id
        LOOP
            EXIT WHEN v_remaining <= 0;
            v_take := LEAST(v_batch.quantity, v_remaining);

            UPDATE public.inventory
               SET quantity = quantity - v_take,
                   updated_at = pg_catalog.now()
             WHERE public.inventory.id = v_batch.id;

            INSERT INTO public.medicine_dispensing (
                facility_id,
                medicine_id,
                inventory_id,
                quantity,
                needed_quantity,
                prescribed_by,
                dispensing_type,
                dispensed_by,
                patient_id,
                dispense_date,
                dispensing_transaction_id,
                is_manual_record,
                manual_dispensed_by,
                record_type,
                unit_cost_at_dispense
            )
            VALUES (
                p_dispensing_facility_id,
                p_medicine_id,
                v_batch.id,
                v_take,
                p_needed_quantity,
                pg_catalog.btrim(p_prescribed_by),
                'WALK_IN',
                v_caller_id,
                p_patient_id,
                p_dispense_date::timestamptz,
                v_transaction_id,
                true,
                pg_catalog.btrim(p_manual_dispensed_by),
                'BARANGAY_DISPENSING_LOG',
                v_batch.unit_cost
            )
            RETURNING id INTO v_dispensing_id;

            IF v_first_dispensing_id IS NULL THEN
                v_first_dispensing_id := v_dispensing_id;
            END IF;

            v_remaining := v_remaining - v_take;
        END LOOP;
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        CASE WHEN p_record_type = 'BARANGAY_DISPENSING_LOG'
            THEN 'Barangay Dispensing Log Added'
            ELSE 'Manual Patient Record Added'
        END,
        'Patients',
        'Added '
            || pg_catalog.lower(pg_catalog.replace(p_record_type, '_', ' '))
            || ' transaction '
            || pg_catalog.upper(pg_catalog.substr(v_transaction_id::text, 1, 8))
            || ' for patient ' || p_patient_id || '.'
    );

    RETURN jsonb_build_object(
        'id', v_first_dispensing_id,
        'transaction_id', v_transaction_id,
        'record_type', p_record_type
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.add_patient_manual_dispensing_record_idempotent(p_operation_id uuid, p_patient_id uuid, p_medicine_id uuid, p_needed_quantity integer, p_quantity integer, p_dispensing_facility_id uuid, p_prescribed_by text, p_manual_dispensed_by text, p_dispense_date date, p_record_type text DEFAULT 'HISTORY_ONLY'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_existing_tx_id uuid;
    v_first_id uuid;
    v_existing_record_type text;
    v_result jsonb;
BEGIN
    v_existing_tx_id := private.claim_offline_operation(p_operation_id, 'PATIENT_MANUAL_DISPENSING');
    IF v_existing_tx_id IS NOT NULL THEN
        SELECT md.id, md.record_type
          INTO v_first_id, v_existing_record_type
          FROM public.medicine_dispensing md
         WHERE md.dispensing_transaction_id = v_existing_tx_id
         ORDER BY md.id
         LIMIT 1;

        RETURN jsonb_build_object(
            'id', v_first_id,
            'transaction_id', v_existing_tx_id,
            'record_type', COALESCE(v_existing_record_type, p_record_type, 'HISTORY_ONLY')
        );
    END IF;

    v_result := public.add_patient_manual_dispensing_record(
        p_patient_id,
        p_medicine_id,
        p_needed_quantity,
        p_quantity,
        p_dispensing_facility_id,
        p_prescribed_by,
        p_manual_dispensed_by,
        p_dispense_date,
        p_record_type
    );

    UPDATE private.offline_operation_receipts
       SET result_id = (v_result->>'transaction_id')::uuid
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;

    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.approve_and_release_medicine_request(p_request_id uuid, p_allocations jsonb, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_allocation record;
    v_caller_id uuid;
    v_destination_inventory_id uuid;
    v_request public.medicine_requests%ROWTYPE;
    v_item record;
    v_remaining_consumed integer;
    v_bhs_batch record;
    v_take_consumed integer;
    v_med_lock record;
    v_facility_name text;
BEGIN
    SELECT p.id
      INTO v_caller_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE'
       AND f.facility_type = 'CHO'
       AND f.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Only active CHO pharmacy staff can release medicine requests.'
            USING errcode = '42501';
    END IF;

    SELECT *
      INTO v_request
      FROM public.medicine_requests r
     WHERE r.id = p_request_id
     FOR UPDATE;

    IF v_request.id IS NULL THEN
        RAISE EXCEPTION 'Medicine request not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_request.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Only pending requests can be released.'
            USING errcode = 'P0001';
    END IF;

    IF p_allocations IS NULL
       OR jsonb_typeof(p_allocations) <> 'array'
       OR jsonb_array_length(p_allocations) = 0 THEN
        RAISE EXCEPTION 'Allocate at least one requested medicine before release.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_allocations) AS a(
              request_item_id uuid,
              source_inventory_id uuid,
              quantity integer
          )
         WHERE a.request_item_id IS NULL
            OR a.source_inventory_id IS NULL
            OR a.quantity IS NULL
            OR a.quantity <= 0
    ) THEN
        RAISE EXCEPTION 'Every lot allocation requires a request item, CHO lot, and positive quantity.'
            USING errcode = '22023';
    END IF;

    FOR v_med_lock IN
        SELECT DISTINCT i.facility_id, i.medicine_id
          FROM jsonb_to_recordset(p_allocations) AS a(source_inventory_id uuid)
          JOIN public.inventory i ON i.id = a.source_inventory_id
         ORDER BY i.facility_id, i.medicine_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_med_lock.facility_id::text || ':' || v_med_lock.medicine_id::text, 0)
        );
    END LOOP;

    PERFORM i.id
      FROM public.inventory i
     WHERE i.id IN (
         SELECT a.source_inventory_id
           FROM jsonb_to_recordset(p_allocations) AS a(
               request_item_id uuid,
               source_inventory_id uuid,
               quantity integer
           )
     )
     ORDER BY i.id
     FOR UPDATE;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_allocations) AS a(
              request_item_id uuid,
              source_inventory_id uuid,
              quantity integer
          )
          LEFT JOIN public.medicine_request_items ri
            ON ri.id = a.request_item_id
           AND ri.request_id = p_request_id
          LEFT JOIN public.inventory i
            ON i.id = a.source_inventory_id
          LEFT JOIN public.facilities f
            ON f.id = i.facility_id
         WHERE ri.id IS NULL
            OR i.id IS NULL
            OR f.facility_type <> 'CHO'
            OR f.status <> 'ACTIVE'
            OR COALESCE(i.status, 'ACTIVE') <> 'ACTIVE'
            OR COALESCE(i.intake_type, 'PROCUREMENT') = 'RETURN'
            OR i.medicine_id <> ri.medicine_id
            OR i.expiration_date <= CURRENT_DATE
    ) THEN
        RAISE EXCEPTION 'One or more selected lots cannot fulfill this request item.'
            USING errcode = 'P0001';
    END IF;

    IF EXISTS (
        WITH allocation_totals AS (
            SELECT a.request_item_id, SUM(a.quantity)::integer AS quantity
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
             GROUP BY a.request_item_id
        )
        SELECT 1
          FROM allocation_totals at
          JOIN public.medicine_request_items ri ON ri.id = at.request_item_id
         WHERE ri.request_id = p_request_id
           AND at.quantity > ri.quantity
    ) THEN
        RAISE EXCEPTION 'Release quantity cannot exceed requested quantity.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        WITH batch_totals AS (
            SELECT a.source_inventory_id, SUM(a.quantity)::integer AS quantity
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
             GROUP BY a.source_inventory_id
        )
        SELECT 1
          FROM batch_totals bt
          JOIN public.inventory i ON i.id = bt.source_inventory_id
         WHERE bt.quantity > i.quantity
    ) THEN
        RAISE EXCEPTION 'Lot allocation exceeds current CHO stock. Refresh and try again.'
            USING errcode = 'P0001';
    END IF;

    IF EXISTS (
        WITH medicine_alloc_totals AS (
            SELECT i.facility_id, i.medicine_id, SUM(a.quantity)::integer AS alloc_qty
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
              JOIN public.inventory i ON i.id = a.source_inventory_id
             GROUP BY i.facility_id, i.medicine_id
        ),
        cho_physical AS (
            SELECT i.facility_id, i.medicine_id, COALESCE(SUM(i.quantity), 0)::integer AS physical_qty
              FROM public.inventory i
             WHERE COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND (i.expiration_date IS NULL OR i.expiration_date > CURRENT_DATE)
             GROUP BY i.facility_id, i.medicine_id
        ),
        prog_reserved AS (
            SELECT op.facility_id, pm.medicine_id, COALESCE(SUM(pm.quantity_allocated), 0)::integer AS reserved_qty
              FROM public.program_medicines pm
              JOIN public.other_programs op ON op.id = pm.program_id
             WHERE op.status IN ('UPCOMING', 'ONGOING')
               AND pm.quantity_allocated > 0
             GROUP BY op.facility_id, pm.medicine_id
        )
        SELECT 1
          FROM medicine_alloc_totals mat
          LEFT JOIN cho_physical cp
            ON cp.facility_id = mat.facility_id AND cp.medicine_id = mat.medicine_id
          JOIN prog_reserved pr
            ON pr.facility_id = mat.facility_id AND pr.medicine_id = mat.medicine_id
         WHERE COALESCE(cp.physical_qty, 0) - pr.reserved_qty < mat.alloc_qty
    ) THEN
        RAISE EXCEPTION 'Allocated quantity exceeds unreserved CHO stock (units are reserved for active health programs).'
            USING errcode = 'P0001';
    END IF;

    FOR v_item IN
        SELECT ri.id, ri.medicine_id, ri.consumed_quantity
          FROM public.medicine_request_items ri
         WHERE ri.request_id = p_request_id
           AND ri.consumed_quantity > 0
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_request.facility_id::text || ':' || v_item.medicine_id::text, 0)
        );

        v_remaining_consumed := v_item.consumed_quantity;

        FOR v_bhs_batch IN
            SELECT i.id, i.quantity
              FROM public.inventory i
             WHERE i.facility_id = v_request.facility_id
               AND i.medicine_id = v_item.medicine_id
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
             ORDER BY i.expiration_date ASC, i.date_received ASC, i.id ASC
             FOR UPDATE
        LOOP
            EXIT WHEN v_remaining_consumed <= 0;
            v_take_consumed := LEAST(v_bhs_batch.quantity, v_remaining_consumed);

            UPDATE public.inventory
               SET quantity = quantity - v_take_consumed,
                   updated_at = pg_catalog.now()
             WHERE id = v_bhs_batch.id;

            v_remaining_consumed := v_remaining_consumed - v_take_consumed;
        END LOOP;

        IF (v_item.consumed_quantity - v_remaining_consumed) > 0 THEN
            INSERT INTO public.activity_logs (user_id, action, module, details)
            VALUES (
                v_caller_id,
                'Inventory Deducted',
                'Medicine Request',
                'Deducted ' || (v_item.consumed_quantity - v_remaining_consumed)
                    || ' past consumed units from facility ' || v_request.facility_id
                    || ' based on paper requisition.'
            );
        END IF;
    END LOOP;

    FOR v_allocation IN
        WITH allocation_rows AS (
            SELECT
                a.request_item_id,
                a.source_inventory_id,
                SUM(a.quantity)::integer AS quantity
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
             GROUP BY a.request_item_id, a.source_inventory_id
        )
        SELECT
            ar.request_item_id,
            ar.source_inventory_id,
            ar.quantity,
            i.medicine_id,
            i.batch_number,
            i.expiration_date,
            i.po_number,
            i.unit_cost,
            i.brand_name,
            i.supplier_name,
            i.supplier_address,
            i.supplier_contact
          FROM allocation_rows ar
          JOIN public.inventory i ON i.id = ar.source_inventory_id
         ORDER BY i.expiration_date, i.date_received, i.id
    LOOP
        INSERT INTO public.facility_medicine_thresholds (facility_id, medicine_id, threshold, is_custom, updated_at)
        VALUES (v_request.facility_id, v_allocation.medicine_id, 50, false, pg_catalog.now())
        ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold DO NOTHING;

        INSERT INTO public.inventory (
            facility_id,
            medicine_id,
            quantity,
            batch_number,
            date_received,
            expiration_date,
            po_number,
            unit_cost,
            brand_name,
            supplier_name,
            supplier_address,
            supplier_contact,
            status,
            updated_at
        )
        VALUES (
            v_request.facility_id,
            v_allocation.medicine_id,
            v_allocation.quantity,
            v_allocation.batch_number,
            CURRENT_DATE,
            v_allocation.expiration_date,
            v_allocation.po_number,
            v_allocation.unit_cost,
            v_allocation.brand_name,
            v_allocation.supplier_name,
            v_allocation.supplier_address,
            v_allocation.supplier_contact,
            'ACTIVE',
            pg_catalog.now()
        )
        ON CONFLICT ON CONSTRAINT uq_inventory_facility_batch
        DO UPDATE SET
            quantity = public.inventory.quantity + excluded.quantity,
            date_received = LEAST(public.inventory.date_received, CURRENT_DATE),
            expiration_date = COALESCE(excluded.expiration_date, public.inventory.expiration_date),
            unit_cost = COALESCE(excluded.unit_cost, public.inventory.unit_cost),
            brand_name = COALESCE(excluded.brand_name, public.inventory.brand_name),
            status = 'ACTIVE',
            disposed_at = NULL,
            disposal_method = NULL,
            disposed_by = NULL,
            updated_at = pg_catalog.now()
        RETURNING id INTO v_destination_inventory_id;

        UPDATE public.inventory
           SET quantity = quantity - v_allocation.quantity,
               updated_at = pg_catalog.now()
         WHERE id = v_allocation.source_inventory_id;

        INSERT INTO public.medicine_request_fulfillments (
            request_id,
            request_item_id,
            source_inventory_id,
            destination_inventory_id,
            quantity,
            fulfilled_by
        )
        VALUES (
            p_request_id,
            v_allocation.request_item_id,
            v_allocation.source_inventory_id,
            v_destination_inventory_id,
            v_allocation.quantity,
            v_caller_id
        );
    END LOOP;

    UPDATE public.medicine_requests
       SET status = 'APPROVED',
           approved_by = v_caller_id,
           approved_at = pg_catalog.now(),
           remarks = NULLIF(pg_catalog.btrim(p_remarks), '')
     WHERE id = p_request_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Request Approved',
        'Medicine Request',
        'Approved and released medicine request ' || p_request_id
    );

    IF COALESCE(v_request.request_source, 'SYSTEM') = 'SYSTEM' THEN
        SELECT f.facility_name
          INTO v_facility_name
          FROM public.facilities f
         WHERE f.id = v_request.facility_id;

        INSERT INTO public.notifications (user_id, title, message)
        SELECT DISTINCT
            recipient.id,
            'Medicine Request Approved',
            'Medicine request #RQ-' || pg_catalog.upper(pg_catalog.substr(p_request_id::text, 1, 8))
                || ' for ' || COALESCE(v_facility_name, 'Barangay Health Center')
                || ' has been approved and released by CHO. Confirm receipt once supplies arrive.'
          FROM public.profiles recipient
         WHERE recipient.status = 'ACTIVE'
           AND (
               recipient.id = v_request.requested_by
               OR (recipient.role = 'BHW' AND recipient.facility_id = v_request.facility_id)
           );
    END IF;

    RETURN p_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.audit_direct_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid;
  v_row jsonb;
  v_module text;
  v_action text;
  v_label text;
  v_details text;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    IF tg_op = 'DELETE' THEN
      RETURN old;
    END IF;
    RETURN new;
  END IF;

  v_row := CASE WHEN tg_op = 'DELETE' THEN to_jsonb(old) ELSE to_jsonb(new) END;

  IF tg_table_name = 'inventory' AND tg_op = 'UPDATE' THEN
    IF old.status IS DISTINCT FROM new.status AND new.status = 'DISPOSED' THEN
      v_label := coalesce(v_row ->> 'batch_number', v_row ->> 'id', 'inventory');
      INSERT INTO public.activity_logs (user_id, action, module, details)
      VALUES (
        v_user_id,
        'Batch Disposed',
        'Inventory',
        'Batch Disposed: ' || v_label || ' (Method: ' || coalesce(v_row ->> 'disposal_method', 'Unspecified') || ').'
      );
    END IF;
    RETURN new;
  END IF;

  v_module := CASE tg_table_name
    WHEN 'inventory' THEN 'Inventory'
    WHEN 'medicines' THEN 'Medicine Catalog'
    WHEN 'facilities' THEN 'Facility'
    WHEN 'suppliers' THEN 'Supplier'
    WHEN 'patients' THEN 'Patient'
    WHEN 'profiles' THEN 'User Account'
    WHEN 'other_programs' THEN 'Other Program'
    ELSE initcap(replace(tg_table_name, '_', ' '))
  END;

  v_action := CASE
    WHEN tg_table_name = 'inventory' AND tg_op = 'INSERT' THEN 'Stock Added'
    WHEN tg_table_name = 'inventory' AND tg_op = 'DELETE' THEN 'Stock Removed'
    WHEN tg_op = 'INSERT' THEN v_module || ' Created'
    WHEN tg_op = 'UPDATE' THEN v_module || ' Updated'
    WHEN tg_op = 'DELETE' THEN v_module || ' Deleted'
  END;

  IF tg_table_name = 'other_programs' AND tg_op = 'UPDATE' THEN
    IF (old.status IS DISTINCT FROM new.status AND new.status = 'ONGOING')
       OR (old.started_at IS NULL AND new.started_at IS NOT NULL AND new.status IN ('UPCOMING', 'ONGOING')) THEN
      v_action := 'Other Program Started';
    ELSIF old.status IS DISTINCT FROM new.status AND new.status = 'COMPLETED' THEN
      v_action := 'Other Program Completed';
    ELSIF old.status IS DISTINCT FROM new.status AND new.status = 'CANCELLED' THEN
      v_action := 'Other Program Cancelled';
    END IF;
  END IF;

  v_label := coalesce(
    CASE tg_table_name
      WHEN 'medicines' THEN v_row ->> 'generic_name'
      WHEN 'facilities' THEN v_row ->> 'facility_name'
      WHEN 'suppliers' THEN v_row ->> 'supplier_name'
      WHEN 'patients' THEN concat_ws(' ', v_row ->> 'first_name', v_row ->> 'last_name')
      WHEN 'profiles' THEN concat_ws(' ', v_row ->> 'first_name', v_row ->> 'last_name')
      WHEN 'other_programs' THEN v_row ->> 'program_name'
      WHEN 'inventory' THEN coalesce(v_row ->> 'batch_number', v_row ->> 'id')
      ELSE NULL
    END,
    tg_table_name
  );

  v_details := CASE WHEN tg_table_name = 'inventory'
    THEN v_action || ': ' || v_label || ' (' || coalesce(v_row ->> 'quantity', '0') || ' units).'
    ELSE v_action || ': ' || v_label || '.'
  END;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (v_user_id, v_action, v_module, v_details);

  IF tg_op = 'DELETE' THEN
    RETURN old;
  END IF;
  RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.audit_medicine_dispensing_followup_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
    v_patient_name text;
    v_medicine_label text;
    v_new_facility_name text;
    v_old_facility_name text;
    v_action text;
    v_details text;
    v_notif_message text;
BEGIN
    IF NOT (
        OLD.follow_up_action IS DISTINCT FROM NEW.follow_up_action
        OR OLD.follow_up_date IS DISTINCT FROM NEW.follow_up_date
        OR OLD.referred_facility_id IS DISTINCT FROM NEW.referred_facility_id
    ) THEN
        RETURN NEW;
    END IF;

    v_actor_id := COALESCE(auth.uid(), NEW.dispensed_by);
    IF v_actor_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT NULLIF(pg_catalog.btrim(concat_ws(' ', pt.first_name, pt.last_name)), '')
      INTO v_patient_name
      FROM public.patients pt
     WHERE pt.id = NEW.patient_id;
    v_patient_name := COALESCE(v_patient_name, 'Patient');

    SELECT NULLIF(pg_catalog.btrim(concat_ws(' ', m.generic_name, m.dosage)), '')
      INTO v_medicine_label
      FROM public.medicines m
     WHERE m.id = NEW.medicine_id;
    v_medicine_label := COALESCE(v_medicine_label, 'Medicine');

    IF NEW.referred_facility_id IS NOT NULL THEN
        SELECT f.facility_name INTO v_new_facility_name FROM public.facilities f WHERE f.id = NEW.referred_facility_id;
    END IF;
    IF OLD.referred_facility_id IS NOT NULL THEN
        SELECT f.facility_name INTO v_old_facility_name FROM public.facilities f WHERE f.id = OLD.referred_facility_id;
    END IF;

    IF NEW.follow_up_action = 'REFER_TO_BARANGAY' THEN
        v_action := 'Follow-up Referred';
        v_details := v_medicine_label || ' follow-up for ' || v_patient_name
            || ' referred to ' || COALESCE(v_new_facility_name, 'Barangay Health Center') || '.';
    ELSIF NEW.follow_up_action = 'SCHEDULE_NEXT_WEEK' THEN
        v_action := 'Follow-up Scheduled';
        v_details := v_medicine_label || ' follow-up for ' || v_patient_name
            || ' scheduled at CHO for ' || COALESCE(NEW.follow_up_date::text, 'unspecified date') || '.';
    ELSE
        v_action := 'Follow-up Updated';
        v_details := 'Updated follow-up plan for ' || v_medicine_label || ' (' || v_patient_name || ').';
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    SELECT v_actor_id, v_action, 'Dispensing', v_details
    WHERE NOT EXISTS (
        SELECT 1
          FROM public.activity_logs al
         WHERE al.user_id = v_actor_id
           AND al.action = v_action
           AND al.module = 'Dispensing'
           AND al.details = v_details
           AND al.created_at >= pg_catalog.now() - interval '3 seconds'
    );

    -- Notify target Barangay Health Center when referred or redirected
    IF NEW.follow_up_action = 'REFER_TO_BARANGAY'
       AND NEW.referred_facility_id IS NOT NULL
       AND (
           OLD.follow_up_action IS DISTINCT FROM 'REFER_TO_BARANGAY'
           OR OLD.referred_facility_id IS DISTINCT FROM NEW.referred_facility_id
       ) THEN
        v_notif_message := v_patient_name || '''s remaining ' || v_medicine_label
            || ' balance was referred to ' || COALESCE(v_new_facility_name, 'Barangay Health Center')
            || ' for dispensing.';
        INSERT INTO public.notifications (user_id, title, message)
        SELECT p.id, 'Patient Medicine Referred to Center', v_notif_message
          FROM public.profiles p
         WHERE p.facility_id = NEW.referred_facility_id
           AND p.role = 'BHW'
           AND p.status = 'ACTIVE'
           AND NOT EXISTS (
               SELECT 1
                 FROM public.notifications n
                WHERE n.user_id = p.id
                  AND n.title = 'Patient Medicine Referred to Center'
                  AND n.message = v_notif_message
                  AND n.created_at >= pg_catalog.now() - interval '5 seconds'
           );
    END IF;

    -- Notify previously referred Barangay Health Center if moved back to CHO
    IF OLD.follow_up_action = 'REFER_TO_BARANGAY'
       AND OLD.referred_facility_id IS NOT NULL
       AND (
           NEW.follow_up_action IS DISTINCT FROM 'REFER_TO_BARANGAY'
           OR NEW.referred_facility_id IS DISTINCT FROM OLD.referred_facility_id
       ) THEN
        v_notif_message := v_patient_name || '''s previously referred ' || v_medicine_label
            || ' balance at ' || COALESCE(v_old_facility_name, 'Barangay Health Center')
            || ' was updated to CHO claiming.';
        INSERT INTO public.notifications (user_id, title, message)
        SELECT p.id, 'Referred Medicine Rescheduled to CHO', v_notif_message
          FROM public.profiles p
         WHERE p.facility_id = OLD.referred_facility_id
           AND p.role = 'BHW'
           AND p.status = 'ACTIVE'
           AND NOT EXISTS (
               SELECT 1
                 FROM public.notifications n
                WHERE n.user_id = p.id
                  AND n.title = 'Referred Medicine Rescheduled to CHO'
                  AND n.message = v_notif_message
                  AND n.created_at >= pg_catalog.now() - interval '5 seconds'
           );
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_other_program(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not (public.is_pharma_i() or public.is_pharma_ii()) then
    raise exception 'Only CHO pharmacists can cancel Other Programs.' using errcode = '42501';
  end if;

  update public.other_programs
  set status = 'CANCELLED',
      cancelled_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where id = p_program_id and status in ('UPCOMING', 'ONGOING');

  if not found then
    if exists (select 1 from public.other_programs where id = p_program_id and status = 'CANCELLED') then
      return jsonb_build_object('program_id', p_program_id, 'status', 'CANCELLED');
    end if;
    raise exception 'Only upcoming or ongoing programs can be cancelled.' using errcode = '22023';
  end if;

  return jsonb_build_object('program_id', p_program_id, 'status', 'CANCELLED');
end;
$function$;

CREATE OR REPLACE FUNCTION public.complete_other_program(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return public.complete_other_program(p_program_id, '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.complete_other_program(p_program_id uuid, p_returns jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_program public.other_programs%ROWTYPE;
    v_item record;
    v_inventory record;
    v_allocated integer;
    v_returned integer;
    v_dispensed integer;
    v_remaining integer;
    v_take integer;
    v_stock integer;
    v_reserved integer;
    v_total_allocated integer := 0;
    v_total_returned integer := 0;
    v_total_dispensed integer := 0;
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can complete Other Programs.' USING errcode = '42501';
    END IF;

    SELECT * INTO v_program FROM public.other_programs WHERE id = p_program_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Program was not found.' USING errcode = 'P0002';
    END IF;

    IF v_program.status = 'COMPLETED' THEN
        RETURN jsonb_build_object('program_id', v_program.id, 'status', 'COMPLETED');
    END IF;

    IF v_program.status NOT IN ('UPCOMING', 'ONGOING') THEN
        RAISE EXCEPTION 'Only upcoming or ongoing programs can be completed.' USING errcode = '22023';
    END IF;

    IF v_program.facility_id IS NULL THEN
        RAISE EXCEPTION 'This program has no dispensing facility.' USING errcode = '22023';
    END IF;

    FOR v_item IN
        SELECT id, medicine_id, quantity_allocated, quantity_used
          FROM public.program_medicines
         WHERE program_id = v_program.id
           AND quantity_allocated > 0
         ORDER BY medicine_id
         FOR UPDATE
    LOOP
        v_allocated := v_item.quantity_allocated;

        SELECT COALESCE((ret.value->>'quantity_returned')::integer, 0)
          INTO v_returned
          FROM jsonb_array_elements(COALESCE(p_returns, '[]'::jsonb)) AS ret(value)
         WHERE NULLIF(ret.value->>'medicine_id', '')::uuid = v_item.medicine_id
         LIMIT 1;

        v_returned := COALESCE(v_returned, 0);

        IF v_returned < 0 OR v_returned > v_allocated THEN
            RAISE EXCEPTION 'Returned quantity must be between 0 and the allocated quantity (%).', v_allocated
                USING errcode = '22023';
        END IF;

        v_dispensed := v_allocated - v_returned;
        v_total_allocated := v_total_allocated + v_allocated;
        v_total_returned := v_total_returned + v_returned;
        v_total_dispensed := v_total_dispensed + v_dispensed;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_program.facility_id::text || ':' || v_item.medicine_id::text, 0)
        );

        IF v_dispensed > 0 THEN
            SELECT COALESCE(SUM(quantity), 0)::integer
              INTO v_stock
              FROM public.inventory
             WHERE facility_id = v_program.facility_id
               AND medicine_id = v_item.medicine_id
               AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(intake_type, 'PROCUREMENT') <> 'RETURN'
               AND quantity > 0
               AND (expiration_date IS NULL OR expiration_date > CURRENT_DATE);

            SELECT COALESCE(SUM(pm.quantity_allocated), 0)::integer
              INTO v_reserved
              FROM public.program_medicines pm
              JOIN public.other_programs op ON op.id = pm.program_id
             WHERE op.facility_id = v_program.facility_id
               AND op.status IN ('UPCOMING', 'ONGOING')
               AND op.id <> v_program.id
               AND pm.medicine_id = v_item.medicine_id
               AND pm.quantity_allocated > 0;

            IF v_stock - v_reserved < v_dispensed THEN
                RAISE EXCEPTION 'CHO stock is no longer sufficient to complete this program.' USING errcode = '22003';
            END IF;

            v_remaining := v_dispensed;
            FOR v_inventory IN
                SELECT id, quantity
                  FROM public.inventory
                 WHERE facility_id = v_program.facility_id
                   AND medicine_id = v_item.medicine_id
                   AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
                   AND COALESCE(intake_type, 'PROCUREMENT') <> 'RETURN'
                   AND quantity > 0
                   AND (expiration_date IS NULL OR expiration_date > CURRENT_DATE)
                 ORDER BY expiration_date ASC NULLS LAST, date_received ASC NULLS LAST, id
                 FOR UPDATE
            LOOP
                EXIT WHEN v_remaining = 0;
                v_take := LEAST(v_remaining, v_inventory.quantity);
                UPDATE public.inventory
                   SET quantity = quantity - v_take,
                       updated_at = pg_catalog.now()
                 WHERE id = v_inventory.id;
                v_remaining := v_remaining - v_take;
            END LOOP;
        END IF;

        UPDATE public.program_medicines
           SET quantity_allocated = v_allocated,
               quantity_returned = v_returned,
               quantity_used = v_dispensed
         WHERE id = v_item.id;
    END LOOP;

    UPDATE public.other_programs
       SET status = 'COMPLETED',
           started_at = COALESCE(started_at, pg_catalog.now()),
           completed_at = pg_catalog.now(),
           updated_at = pg_catalog.now()
     WHERE id = v_program.id;

    RETURN jsonb_build_object(
        'program_id', v_program.id,
        'status', 'COMPLETED',
        'total_allocated', v_total_allocated,
        'total_returned', v_total_returned,
        'total_dispensed', v_total_dispensed
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_request_received(request_id uuid)
 RETURNS TABLE(id uuid, status request_status, received_by uuid, received_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
    caller_profile public.profiles%rowtype;
    request_record public.medicine_requests%rowtype;
    target_request_id alias for $1;
begin
    select *
      into caller_profile
      from public.profiles p
     where p.id = auth.uid()
       and p.status = 'ACTIVE';

    if caller_profile.id is null then
        raise exception 'An active user profile is required.'
          using errcode = '42501';
    end if;

    if caller_profile.role not in ('BHW', 'PHARMA_I', 'PHARMA_II') then
        raise exception 'Only BHW or CHO pharmacy staff can complete requests.'
          using errcode = '42501';
    end if;

    select *
      into request_record
      from public.medicine_requests r
     where r.id = target_request_id
     for update;

    if request_record.id is null then
        raise exception 'Medicine request not found.'
          using errcode = 'P0001';
    end if;

    if caller_profile.role = 'BHW' and request_record.facility_id <> caller_profile.facility_id then
        raise exception 'You can only confirm receipt for requests from your own facility.'
          using errcode = '42501';
    end if;

    if request_record.status <> 'APPROVED' then
        raise exception 'Only approved requests can be marked as completed.'
          using errcode = 'P0001';
    end if;

    return query
        update public.medicine_requests
           set status = 'COMPLETED',
               received_by = auth.uid(),
               received_at = now()
         where medicine_requests.id = target_request_id
           and medicine_requests.status = 'APPROVED'
         returning
               medicine_requests.id,
               medicine_requests.status,
               medicine_requests.received_by,
               medicine_requests.received_at;

    insert into public.activity_logs (user_id, action, module, details)
    values (
        auth.uid(),
        'Request Completed',
        'Medicine Request',
        'Completed medicine request ' || target_request_id || ' by ' || caller_profile.role
    );

    if caller_profile.role = 'BHW' then
        insert into public.notifications (user_id, title, message)
        select
            p.id,
            'Request Received',
            'The medicine request ' || upper(substr(target_request_id::text, 1, 8))
                || ' has been received by ' || (
                    select f.facility_name
                      from public.facilities f
                     where f.id = caller_profile.facility_id
                ) || '.'
          from public.profiles p
         where p.role in ('PHARMA_I', 'PHARMA_II')
           and p.status = 'ACTIVE';
    else
        insert into public.notifications (user_id, title, message)
        select
            request_record.requested_by,
            'Request Completed',
            'Your medicine request ' || upper(substr(target_request_id::text, 1, 8))
                || ' has been marked as Completed.'
          where coalesce(request_record.request_source, 'SYSTEM') = 'SYSTEM'
            and request_record.requested_by is not null;
    end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_request_received_idempotent(p_operation_id uuid, request_id uuid)
 RETURNS TABLE(id uuid, status request_status, received_by uuid, received_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_existing_request_id uuid;
BEGIN
    v_existing_request_id := private.claim_offline_operation(p_operation_id, 'CONFIRM_REQUEST_RECEIVED');
    IF v_existing_request_id IS NOT NULL THEN
        RETURN QUERY
        SELECT r.id, r.status, r.received_by, r.received_at
          FROM public.medicine_requests r
         WHERE r.id = v_existing_request_id;
        RETURN;
    END IF;

    RETURN QUERY
    SELECT * FROM public.confirm_request_received(request_id);

    UPDATE private.offline_operation_receipts
       SET result_id = request_id
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_manual_medicine_request(p_facility_id uuid, p_items jsonb, p_manual_requested_by text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_caller_id uuid;
    v_request_id uuid;
    v_facility_name text;
begin
    select p.id
      into v_caller_id
      from public.profiles p
     where p.id = auth.uid()
       and p.role in ('PHARMA_I', 'PHARMA_II')
       and p.status = 'ACTIVE';

    if v_caller_id is null then
        raise exception 'Only active CHO staff can encode paper requests.'
            using errcode = '42501';
    end if;

    if p_items is null
       or jsonb_typeof(p_items) <> 'array'
       or jsonb_array_length(p_items) = 0 then
        raise exception 'Add at least one medicine to the paper request.'
            using errcode = '22023';
    end if;

    if not exists (
        select 1
          from public.facilities f
         where f.id = p_facility_id
           and f.status = 'ACTIVE'
           and f.facility_type = 'HEALTH_CENTER'
    ) then
        raise exception 'Choose an active barangay health center.'
            using errcode = 'P0001';
    end if;

    if exists (
        select 1
          from jsonb_to_recordset(p_items) as x(medicine_id uuid, quantity integer)
         where x.medicine_id is null
            or x.quantity is null
            or x.quantity <= 0
            or not exists (select 1 from public.medicines m where m.id = x.medicine_id)
    ) then
        raise exception 'Every paper request line requires a valid medicine and quantity.'
            using errcode = '22023';
    end if;

    if exists (
        select 1
          from (
              select x.medicine_id
                from jsonb_to_recordset(p_items) as x(medicine_id uuid)
               group by x.medicine_id
              having count(*) > 1
          ) duplicated
    ) then
        raise exception 'Each medicine can appear only once per paper request.'
            using errcode = '22023';
    end if;

    select facility_name into v_facility_name
      from public.facilities
     where id = p_facility_id;

    insert into public.medicine_requests (
        requested_by,
        facility_id,
        status,
        remarks,
        request_source,
        manual_requested_by,
        encoded_by
    )
    values (
        v_caller_id,
        p_facility_id,
        'PENDING',
        nullif(btrim(coalesce(p_remarks, '')), ''),
        'MANUAL_PAPER',
        nullif(btrim(coalesce(p_manual_requested_by, '')), ''),
        v_caller_id
    )
    returning id into v_request_id;

    insert into public.medicine_request_items (request_id, medicine_id, quantity)
    select v_request_id, x.medicine_id, x.quantity
      from jsonb_to_recordset(p_items) as x(medicine_id uuid, quantity integer);

    insert into public.activity_logs (user_id, action, module, details)
    values (
        v_caller_id,
        'Paper Request Encoded',
        'Medicine Request',
        'Encoded paper medicine request #RQ-'
            || upper(substr(v_request_id::text, 1, 8))
            || ' for ' || coalesce(v_facility_name, 'facility')
            || case
                when nullif(btrim(coalesce(p_manual_requested_by, '')), '') is not null
                then ' (Requested by: ' || btrim(p_manual_requested_by) || ')'
                else ''
               end
            || '.'
    );

    return v_request_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_manual_medicine_request(p_facility_id uuid, p_items jsonb, p_manual_requested_by text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text, p_request_date timestamp with time zone DEFAULT NULL::timestamp with time zone, p_paper_slip_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_request_id uuid;
BEGIN
    SELECT p.id
      INTO v_caller_id
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Only active CHO staff can encode paper requests.'
            USING errcode = '42501';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one medicine to the paper request.'
            USING errcode = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.facilities f
         WHERE f.id = p_facility_id
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'HEALTH_CENTER'
    ) THEN
        RAISE EXCEPTION 'Choose an active barangay health center.'
            USING errcode = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid, quantity integer, consumed_quantity integer)
         WHERE x.medicine_id IS NULL
            OR x.quantity IS NULL
            OR x.quantity <= 0
            OR (x.consumed_quantity IS NOT NULL AND x.consumed_quantity < 0)
            OR NOT EXISTS (SELECT 1 FROM public.medicines m WHERE m.id = x.medicine_id)
    ) THEN
        RAISE EXCEPTION 'Every paper request line requires a valid medicine and quantity.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM (
              SELECT x.medicine_id
                FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
               GROUP BY x.medicine_id
              HAVING count(*) > 1
          ) duplicated
    ) THEN
        RAISE EXCEPTION 'Each medicine can appear only once per paper request.'
            USING errcode = '22023';
    END IF;

    INSERT INTO public.medicine_requests (
        requested_by,
        facility_id,
        status,
        remarks,
        request_source,
        manual_requested_by,
        encoded_by,
        request_date,
        paper_slip_reference
    )
    VALUES (
        v_caller_id,
        p_facility_id,
        'PENDING',
        nullif(btrim(coalesce(p_remarks, '')), ''),
        'MANUAL_PAPER',
        nullif(btrim(coalesce(p_manual_requested_by, '')), ''),
        v_caller_id,
        coalesce(p_request_date, now()),
        nullif(btrim(coalesce(p_paper_slip_reference, '')), '')
    )
    RETURNING id INTO v_request_id;

    INSERT INTO public.medicine_request_items (
        request_id,
        medicine_id,
        quantity,
        consumed_quantity
    )
    SELECT v_request_id,
           x.medicine_id,
           x.quantity,
           coalesce(x.consumed_quantity, 0)
      FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid, quantity integer, consumed_quantity integer);

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Paper Request Encoded',
        'Medicine Request',
        'Encoded paper medicine request ' || v_request_id || coalesce(' (Ref: ' || p_paper_slip_reference || ')', '') || '.'
    );

    RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_manual_medicine_request_idempotent(p_operation_id uuid, p_facility_id uuid, p_items jsonb, p_manual_requested_by text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_request_id uuid;
begin
  v_request_id := private.claim_offline_operation(p_operation_id, 'MANUAL_MEDICINE_REQUEST');
  if v_request_id is not null then return v_request_id; end if;

  v_request_id := public.create_manual_medicine_request(
    p_facility_id, p_items, p_manual_requested_by, p_remarks
  );
  update private.offline_operation_receipts
     set result_id = v_request_id
   where user_id = auth.uid() and operation_id = p_operation_id;
  return v_request_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_manual_medicine_request_idempotent(p_operation_id uuid, p_facility_id uuid, p_items jsonb, p_manual_requested_by text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text, p_request_date timestamp with time zone DEFAULT NULL::timestamp with time zone, p_paper_slip_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_request_id uuid;
BEGIN
    v_request_id := private.claim_offline_operation(p_operation_id, 'MANUAL_MEDICINE_REQUEST');
    IF v_request_id IS NOT NULL THEN
        RETURN v_request_id;
    END IF;

    v_request_id := public.create_manual_medicine_request(
        p_facility_id,
        p_items,
        p_manual_requested_by,
        p_remarks,
        p_request_date,
        p_paper_slip_reference
    );

    UPDATE private.offline_operation_receipts
       SET result_id = v_request_id
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;

    RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispense_walk_in(p_patient_id uuid, p_items jsonb, p_prescribed_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RETURN public.dispense_walk_in(p_patient_id, p_items, p_prescribed_by, NULL::uuid);
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispense_walk_in(p_patient_id uuid, p_items jsonb, p_prescribed_by text, p_transaction_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_facility uuid;
    v_caller_facility_type public.facility_type;
    v_caller_role public.user_role;
    v_patient public.patients%ROWTYPE;
    v_transaction_id uuid;
    v_item record;
    v_batch record;
    v_take integer;
    v_available integer;
    v_program_reserved integer;
    v_request_reserved integer;
    v_total_reserved integer;
    v_remaining integer;
    v_dispensing_id uuid;
    v_last_batch_id uuid;
    v_last_batch_num text;
    v_last_unit_cost numeric(10,2);
    v_fallback_batch_id uuid;
    v_fallback_batch_num text;
    v_fallback_unit_cost numeric(10,2);
    v_deficit_count integer := 0;
    v_month_start timestamptz := pg_catalog.date_trunc('month', pg_catalog.now());
    v_month_end timestamptz := pg_catalog.date_trunc('month', pg_catalog.now()) + interval '1 month';
    v_prior_released integer;
    v_prior_needed integer;
    v_prior_follow_up_action text;
    v_prior_referred_facility_id uuid;
    v_referred_facility_name text;
    v_medicine_label text;
    v_patient_name text;
    v_total_after integer;
    v_needed_total integer;
    v_remaining_after integer;
BEGIN
    SELECT p.id, p.facility_id, f.facility_type, p.role
      INTO v_caller_id, v_caller_facility, v_caller_facility_type, v_caller_role
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active account assigned to an active facility is required to dispense medicine.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Your role cannot perform walk-in dispensing.'
            USING errcode = '42501';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(p_prescribed_by, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Prescribed by is required.'
            USING errcode = '22023';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one medicine before completing the dispensing.'
            USING errcode = '22023';
    END IF;

    IF v_caller_role = 'BHW' AND EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(follow_up_action text)
         WHERE x.follow_up_action = 'REFER_TO_BARANGAY'
    ) THEN
        RAISE EXCEPTION 'Barangay health workers cannot refer claims to another facility.'
            USING errcode = '42501';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(
              medicine_id uuid,
              needed_quantity integer,
              quantity integer,
              follow_up_action text,
              follow_up_date date,
              referred_facility_id uuid
          )
         WHERE x.medicine_id IS NULL
            OR x.quantity IS NULL
            OR x.needed_quantity IS NULL
            OR x.quantity <= 0
            OR x.needed_quantity <= 0
            OR x.needed_quantity < x.quantity
            OR (
                x.follow_up_action IS NOT NULL
                AND (
                    x.follow_up_action NOT IN ('SCHEDULE_NEXT_WEEK', 'REFER_TO_BARANGAY')
                    OR (x.follow_up_action = 'SCHEDULE_NEXT_WEEK' AND x.follow_up_date IS NULL)
                    OR (
                        x.follow_up_action = 'REFER_TO_BARANGAY'
                        AND (
                            x.referred_facility_id IS NULL
                            OR NOT EXISTS (
                                SELECT 1
                                  FROM public.facilities rf
                                 WHERE rf.id = x.referred_facility_id
                                   AND rf.status = 'ACTIVE'
                            )
                        )
                    )
                )
            )
    ) THEN
        RAISE EXCEPTION 'Every cart line requires valid needed, released, and follow-up details.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM (
              SELECT x.medicine_id
                FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
               GROUP BY x.medicine_id
              HAVING count(*) > 1
          ) duplicated
    ) THEN
        RAISE EXCEPTION 'Each medicine may only appear once in the cart.'
            USING errcode = '22023';
    END IF;

    SELECT *
      INTO v_patient
      FROM public.patients pt
     WHERE pt.id = p_patient_id
       AND pt.archived_at IS NULL
     FOR UPDATE;

    IF v_patient.id IS NULL THEN
        RAISE EXCEPTION 'Active patient not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_caller_role = 'BHW' AND v_patient.facility_id <> v_caller_facility THEN
        RAISE EXCEPTION 'Barangay health workers can only dispense to patients of their own facility.'
            USING errcode = '42501';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid, quantity integer)
          JOIN LATERAL (
              SELECT
                  max(COALESCE(md.needed_quantity, md.quantity))::integer AS needed_quantity,
                  COALESCE(sum(md.quantity), 0)::integer AS released_quantity
                FROM public.medicine_dispensing md
               WHERE COALESCE(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
                 AND COALESCE(md.is_manual_record, false) = false
                 AND md.patient_id = p_patient_id
                 AND md.medicine_id = x.medicine_id
                 AND md.voided_at IS NULL
                 AND md.dispense_date >= v_month_start
                 AND md.dispense_date < v_month_end
          ) prior ON true
         WHERE prior.needed_quantity IS NOT NULL
           AND (
               prior.released_quantity >= prior.needed_quantity
               OR prior.released_quantity + x.quantity > prior.needed_quantity
           )
    ) THEN
        RAISE EXCEPTION 'This patient has already reached or exceeded the prescribed quantity for this medicine this month.'
            USING errcode = 'P0001';
    END IF;

    FOR v_item IN
        SELECT DISTINCT x.medicine_id
          FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
         ORDER BY x.medicine_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_caller_facility::text || ':' || v_item.medicine_id::text, 0)
        );
    END LOOP;

    PERFORM i.id
      FROM public.inventory i
     WHERE i.facility_id = v_caller_facility
       AND i.medicine_id IN (
           SELECT x.medicine_id
             FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
       )
     ORDER BY i.expiration_date, i.date_received, i.id
     FOR UPDATE;

    v_transaction_id := COALESCE(p_transaction_id, gen_random_uuid());
    v_patient_name := NULLIF(
        pg_catalog.btrim(COALESCE(v_patient.first_name, '') || ' ' || COALESCE(v_patient.last_name, '')),
        ''
    );

    FOR v_item IN
        SELECT
            x.medicine_id,
            max(x.needed_quantity)::integer AS needed_quantity,
            sum(x.quantity)::integer AS quantity,
            max(x.follow_up_action) FILTER (WHERE x.needed_quantity > x.quantity) AS follow_up_action,
            max(x.follow_up_date) FILTER (WHERE x.needed_quantity > x.quantity) AS follow_up_date,
            (max(x.referred_facility_id::text) FILTER (WHERE x.needed_quantity > x.quantity))::uuid AS referred_facility_id
          FROM jsonb_to_recordset(p_items) AS x(
              medicine_id uuid,
              needed_quantity integer,
              quantity integer,
              follow_up_action text,
              follow_up_date date,
              referred_facility_id uuid
          )
         GROUP BY x.medicine_id
         ORDER BY x.medicine_id
    LOOP
        v_prior_released := 0;
        v_prior_needed := 0;
        v_prior_follow_up_action := NULL;
        v_prior_referred_facility_id := NULL;

        IF v_caller_facility_type = 'CHO' THEN
            SELECT
                COALESCE(SUM(md.quantity), 0)::integer,
                COALESCE(MAX(COALESCE(md.needed_quantity, md.quantity)), 0)::integer
              INTO v_prior_released, v_prior_needed
              FROM public.medicine_dispensing md
             WHERE COALESCE(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
               AND COALESCE(md.is_manual_record, false) = false
               AND md.patient_id = p_patient_id
               AND md.medicine_id = v_item.medicine_id
               AND md.voided_at IS NULL
               AND md.dispense_date >= v_month_start
               AND md.dispense_date < v_month_end;

            SELECT md.follow_up_action, md.referred_facility_id
              INTO v_prior_follow_up_action, v_prior_referred_facility_id
              FROM public.medicine_dispensing md
             WHERE COALESCE(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
               AND COALESCE(md.is_manual_record, false) = false
               AND md.patient_id = p_patient_id
               AND md.medicine_id = v_item.medicine_id
               AND md.voided_at IS NULL
               AND md.dispense_date >= v_month_start
               AND md.dispense_date < v_month_end
               AND md.follow_up_action IS NOT NULL
             ORDER BY md.dispense_date DESC, md.id DESC
             LIMIT 1;
        END IF;

        SELECT COALESCE(SUM(i.quantity), 0)::integer
          INTO v_available
          FROM public.inventory i
         WHERE i.facility_id = v_caller_facility
           AND i.medicine_id = v_item.medicine_id
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE;

        SELECT COALESCE(SUM(pm.quantity_allocated), 0)::integer
          INTO v_program_reserved
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
         WHERE op.facility_id = v_caller_facility
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.medicine_id = v_item.medicine_id
           AND pm.quantity_allocated > 0;

        v_request_reserved := 0;
        IF v_caller_facility_type = 'CHO' THEN
            SELECT COALESCE(SUM(ri.quantity), 0)::integer
              INTO v_request_reserved
              FROM public.medicine_request_items ri
              JOIN public.medicine_requests r ON r.id = ri.request_id
             WHERE ri.medicine_id = v_item.medicine_id
               AND r.status = 'PENDING'
               AND NOT EXISTS (
                   SELECT 1
                     FROM public.medicine_request_fulfillments mf
                    WHERE mf.request_item_id = ri.id
               );
        END IF;

        v_total_reserved := v_program_reserved + v_request_reserved;

        IF v_total_reserved > 0 AND v_item.quantity > GREATEST(0, v_available - v_total_reserved) THEN
            RAISE EXCEPTION 'Requested quantity (%) exceeds unreserved stock (% units reserved for scheduled programs and pending barangay requests).',
                v_item.quantity, v_total_reserved
                USING errcode = '22003';
        END IF;

        v_remaining := v_item.quantity;
        v_last_batch_id := NULL;
        v_last_batch_num := NULL;
        v_last_unit_cost := NULL;

        FOR v_batch IN
            SELECT i.id, i.quantity, i.batch_number, i.unit_cost
              FROM public.inventory i
             WHERE i.facility_id = v_caller_facility
               AND i.medicine_id = v_item.medicine_id
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND i.expiration_date > CURRENT_DATE
             ORDER BY i.expiration_date ASC, i.date_received ASC, i.id ASC
        LOOP
            EXIT WHEN v_remaining <= 0;

            v_take := LEAST(v_batch.quantity, v_remaining);
            v_last_batch_id := v_batch.id;
            v_last_batch_num := v_batch.batch_number;
            v_last_unit_cost := v_batch.unit_cost;

            UPDATE public.inventory
               SET quantity = quantity - v_take,
                   updated_at = pg_catalog.now()
             WHERE public.inventory.id = v_batch.id;

            INSERT INTO public.medicine_dispensing (
                facility_id,
                medicine_id,
                inventory_id,
                quantity,
                needed_quantity,
                prescribed_by,
                follow_up_action,
                follow_up_date,
                referred_facility_id,
                dispensing_type,
                dispensed_by,
                patient_id,
                dispense_date,
                dispensing_transaction_id,
                record_type,
                unit_cost_at_dispense
            )
            VALUES (
                v_caller_facility,
                v_item.medicine_id,
                v_batch.id,
                v_take,
                v_item.needed_quantity,
                pg_catalog.btrim(p_prescribed_by),
                v_item.follow_up_action,
                v_item.follow_up_date,
                v_item.referred_facility_id,
                'WALK_IN',
                v_caller_id,
                p_patient_id,
                pg_catalog.now(),
                v_transaction_id,
                'LIVE_DISPENSING',
                v_batch.unit_cost
            )
            RETURNING public.medicine_dispensing.id INTO v_dispensing_id;

            v_remaining := v_remaining - v_take;
        END LOOP;

        IF v_remaining > 0 THEN
            v_deficit_count := v_deficit_count + 1;

            IF v_last_batch_id IS NOT NULL THEN
                v_fallback_batch_id := v_last_batch_id;
                v_fallback_batch_num := v_last_batch_num;
                v_fallback_unit_cost := v_last_unit_cost;
            ELSE
                SELECT i.id, i.batch_number, i.unit_cost
                  INTO v_fallback_batch_id, v_fallback_batch_num, v_fallback_unit_cost
                  FROM public.inventory i
                 WHERE i.facility_id = v_caller_facility
                   AND i.medicine_id = v_item.medicine_id
                   AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
                   AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
                 ORDER BY
                     CASE WHEN i.expiration_date > CURRENT_DATE THEN 0 ELSE 1 END,
                     i.expiration_date ASC,
                     i.date_received DESC,
                     i.id ASC
                 LIMIT 1;
            END IF;

            INSERT INTO public.medicine_dispensing (
                facility_id,
                medicine_id,
                inventory_id,
                quantity,
                needed_quantity,
                prescribed_by,
                follow_up_action,
                follow_up_date,
                referred_facility_id,
                dispensing_type,
                dispensed_by,
                patient_id,
                dispense_date,
                dispensing_transaction_id,
                record_type,
                unit_cost_at_dispense
            )
            VALUES (
                v_caller_facility,
                v_item.medicine_id,
                v_fallback_batch_id,
                v_remaining,
                v_item.needed_quantity,
                pg_catalog.btrim(p_prescribed_by),
                v_item.follow_up_action,
                v_item.follow_up_date,
                v_item.referred_facility_id,
                'WALK_IN',
                v_caller_id,
                p_patient_id,
                pg_catalog.now(),
                v_transaction_id,
                'LIVE_DISPENSING',
                COALESCE(v_fallback_unit_cost, 0)
            )
            RETURNING public.medicine_dispensing.id INTO v_dispensing_id;

            INSERT INTO public.stock_deficit_audits (
                dispensing_id,
                dispensing_transaction_id,
                facility_id,
                medicine_id,
                inventory_batch_id,
                batch_number,
                dispensed_by,
                dispensed_quantity,
                available_at_sync,
                deficit_quantity,
                status
            )
            VALUES (
                v_dispensing_id,
                v_transaction_id,
                v_caller_facility,
                v_item.medicine_id,
                v_fallback_batch_id,
                v_fallback_batch_num,
                v_caller_id,
                v_item.quantity,
                v_available,
                v_remaining,
                'PENDING_RECONCILIATION'
            );

            INSERT INTO public.notifications (
                user_id,
                title,
                message,
                created_at
            )
            SELECT
                p.id,
                'Stock Deficit Warning (Offline Sync)',
                pg_catalog.format(
                    'Walk-in dispensing recorded a deficit of %s units for medicine %s at facility %s.',
                    v_remaining,
                    v_item.medicine_id,
                    v_caller_facility
                ),
                pg_catalog.now()
              FROM public.profiles p
             WHERE p.role = 'PHARMA_II'
               AND p.status = 'ACTIVE';
        END IF;

        IF v_caller_facility_type = 'CHO'
           AND v_prior_follow_up_action = 'REFER_TO_BARANGAY'
           AND v_prior_referred_facility_id IS NOT NULL
           AND v_prior_referred_facility_id <> v_caller_facility THEN
            SELECT
                pg_catalog.btrim(
                    COALESCE(m.generic_name, 'Medicine') ||
                    CASE
                        WHEN NULLIF(pg_catalog.btrim(COALESCE(m.dosage, '')), '') IS NOT NULL
                            THEN ' ' || pg_catalog.btrim(m.dosage)
                        ELSE ''
                    END
                )
              INTO v_medicine_label
              FROM public.medicines m
             WHERE m.id = v_item.medicine_id;

            SELECT f.facility_name
              INTO v_referred_facility_name
              FROM public.facilities f
             WHERE f.id = v_prior_referred_facility_id;

            v_total_after := COALESCE(v_prior_released, 0) + v_item.quantity;
            v_needed_total := GREATEST(COALESCE(v_prior_needed, 0), v_item.needed_quantity);
            v_remaining_after := GREATEST(0, v_needed_total - v_total_after);

            INSERT INTO public.notifications (
                user_id,
                title,
                message,
                created_at
            )
            SELECT
                p.id,
                'Referred Medicine Claimed at CHO',
                CASE
                    WHEN v_remaining_after = 0 THEN
                        pg_catalog.format(
                            '%s (%s units) for %s — previously referred to %s — has been released at City Health Office. Claim status: Completed (%s/%s claimed).',
                            COALESCE(v_medicine_label, 'Medicine'),
                            v_item.quantity,
                            COALESCE(v_patient_name, 'patient'),
                            COALESCE(v_referred_facility_name, 'Barangay Health Center'),
                            v_total_after,
                            v_needed_total
                        )
                    ELSE
                        pg_catalog.format(
                            '%s (%s units) for %s — previously referred to %s — was released at City Health Office (%s/%s claimed, %s remaining).',
                            COALESCE(v_medicine_label, 'Medicine'),
                            v_item.quantity,
                            COALESCE(v_patient_name, 'patient'),
                            COALESCE(v_referred_facility_name, 'Barangay Health Center'),
                            v_total_after,
                            v_needed_total,
                            v_remaining_after
                        )
                END,
                pg_catalog.now()
              FROM public.profiles p
             WHERE p.facility_id = v_prior_referred_facility_id
               AND p.status = 'ACTIVE';
        END IF;
    END LOOP;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        CASE WHEN v_deficit_count > 0 THEN 'Medicine Released (Deficit Logged)' ELSE 'Medicine Released' END,
        'Dispensing',
        'Released walk-in dispensing transaction '
            || pg_catalog.upper(pg_catalog.substr(v_transaction_id::text, 1, 8))
            || ' for patient ' || p_patient_id
            || CASE WHEN v_deficit_count > 0 THEN ' with stock deficit logged for review.' ELSE '.' END
    );

    RETURN jsonb_build_object(
        'transaction_id', v_transaction_id,
        'facility_id', v_caller_facility,
        'patient_id', p_patient_id,
        'dispensed_at', pg_catalog.now(),
        'deficits_logged', v_deficit_count
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispense_walk_in_idempotent(p_operation_id uuid, p_patient_id uuid, p_items jsonb, p_prescribed_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_existing public.dispensing_idempotency_keys%rowtype;
  v_result jsonb;
BEGIN
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation ID is required.' USING errcode = '22023';
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING errcode = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_operation_id::text, 0)
  );

  SELECT *
    INTO v_existing
    FROM public.dispensing_idempotency_keys
   WHERE operation_id = p_operation_id;

  IF FOUND THEN
    IF v_existing.user_id IS DISTINCT FROM auth.uid()
      OR v_existing.patient_id IS DISTINCT FROM p_patient_id
      OR v_existing.items IS DISTINCT FROM p_items
      OR v_existing.prescribed_by IS DISTINCT FROM pg_catalog.btrim(p_prescribed_by)
    THEN
      RAISE EXCEPTION 'Operation ID was already used for a different dispensing request.'
        USING errcode = '22023';
    END IF;

    RETURN v_existing.result;
  END IF;

  v_result := public.dispense_walk_in(p_patient_id, p_items, p_prescribed_by, p_operation_id);

  INSERT INTO public.dispensing_idempotency_keys (
    operation_id,
    user_id,
    patient_id,
    items,
    prescribed_by,
    result
  )
  VALUES (
    p_operation_id,
    auth.uid(),
    p_patient_id,
    p_items,
    pg_catalog.btrim(p_prescribed_by),
    v_result
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispose_inventory_batches(p_inventory_ids uuid[], p_method text, p_remarks text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_role public.user_role;
    v_caller_facility uuid;
    v_method text := NULLIF(pg_catalog.btrim(COALESCE(p_method, '')), '');
    v_remarks text := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
    v_batch record;
    v_disposed_ids uuid[] := ARRAY[]::uuid[];
    v_total_units integer := 0;
BEGIN
    SELECT p.id, p.role, p.facility_id
      INTO v_caller_id, v_caller_role, v_caller_facility
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL OR v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'An active staff account is required to dispose inventory batches.'
            USING errcode = '42501';
    END IF;

    IF p_inventory_ids IS NULL OR pg_catalog.array_length(p_inventory_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'Select at least one batch to dispose.'
            USING errcode = '22023';
    END IF;

    IF v_method IS NULL THEN
        v_method := 'Condemned & Disposed';
    END IF;

    IF v_caller_role = 'BHW' AND EXISTS (
        SELECT 1
          FROM public.inventory i
         WHERE i.id = ANY(p_inventory_ids)
           AND i.facility_id IS DISTINCT FROM v_caller_facility
    ) THEN
        RAISE EXCEPTION 'Barangay health workers can only dispose inventory belonging to their assigned facility.'
            USING errcode = '42501';
    END IF;

    FOR v_batch IN
        SELECT i.id, i.facility_id, i.medicine_id, i.quantity, i.batch_number, i.status
          FROM public.inventory i
         WHERE i.id = ANY(p_inventory_ids)
         ORDER BY i.id
         FOR UPDATE
    LOOP
        IF COALESCE(v_batch.status, 'ACTIVE') = 'DISPOSED' THEN
            CONTINUE;
        END IF;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_batch.facility_id::text || ':' || v_batch.medicine_id::text, 0)
        );

        UPDATE public.inventory
           SET disposed_quantity = COALESCE(disposed_quantity, 0) + COALESCE(v_batch.quantity, 0),
               quantity = 0,
               status = 'DISPOSED',
               disposed_at = pg_catalog.now(),
               disposal_method = v_method,
               disposed_by = v_caller_id,
               updated_at = pg_catalog.now()
         WHERE id = v_batch.id;

        v_disposed_ids := pg_catalog.array_append(v_disposed_ids, v_batch.id);
        v_total_units := v_total_units + COALESCE(v_batch.quantity, 0);

        INSERT INTO public.activity_logs (user_id, action, module, details)
        VALUES (
            v_caller_id,
            'Stock Disposed',
            'Inventory',
            'Disposed ' || COALESCE(v_batch.quantity, 0) || ' units (Lot #'
                || COALESCE(v_batch.batch_number, 'N/A') || '). Method: ' || v_method
                || CASE WHEN v_remarks IS NOT NULL THEN ' (' || v_remarks || ')' ELSE '' END
        );
    END LOOP;

    RETURN jsonb_build_object(
        'disposed_ids', v_disposed_ids,
        'disposed_count', COALESCE(pg_catalog.array_length(v_disposed_ids, 1), 0),
        'total_units_disposed', v_total_units
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_active_profile_required_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'ACTIVE' THEN
    IF NULLIF(pg_catalog.btrim(COALESCE(NEW.first_name, '')), '') IS NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(NEW.last_name, '')), '') IS NULL THEN
      RAISE EXCEPTION 'First name and last name are required before activating a user account';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(NEW.email, '')), '') IS NULL
       AND NULLIF(pg_catalog.btrim(COALESCE(NEW.phone_number, '')), '') IS NULL THEN
      RAISE EXCEPTION 'An email address or phone number is required before activating a user account';
    END IF;

    IF NEW.role IS NULL THEN
      RAISE EXCEPTION 'An assigned role is required before activating a user account';
    END IF;

    IF NEW.facility_id IS NULL THEN
      RAISE EXCEPTION 'An assigned facility is required before approving and activating a user account';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_medicine_dispensing_update_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    -- SECURITY DEFINER RPCs (e.g. void_dispensing_transaction) run as the function
    -- owner (`postgres`), whereas direct PostgREST client calls run as `authenticated`/`anon`.
    IF current_user IN ('authenticated', 'anon') THEN
        IF NOT (public.is_bhw() OR public.is_pharma_i() OR public.is_pharma_ii()) THEN
            RAISE EXCEPTION 'Only active staff can update dispensing follow-up details.'
                USING errcode = '42501';
        END IF;

        IF OLD.voided_at IS NOT NULL THEN
            RAISE EXCEPTION 'Voided dispensing records cannot be modified.'
                USING errcode = 'P0001';
        END IF;

        -- Note: total_cost_at_dispense is a STORED generated column; inside PostgreSQL
        -- BEFORE UPDATE triggers NEW.total_cost_at_dispense is NULL before recomputation,
        -- while both source columns (quantity, unit_cost_at_dispense) are guarded below.
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
           OR NEW.medicine_id IS DISTINCT FROM OLD.medicine_id
           OR NEW.inventory_id IS DISTINCT FROM OLD.inventory_id
           OR NEW.quantity IS DISTINCT FROM OLD.quantity
           OR NEW.dispensing_type IS DISTINCT FROM OLD.dispensing_type
           OR NEW.dispensed_by IS DISTINCT FROM OLD.dispensed_by
           OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
           OR NEW.dispense_date IS DISTINCT FROM OLD.dispense_date
           OR NEW.dispensing_transaction_id IS DISTINCT FROM OLD.dispensing_transaction_id
           OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
           OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
           OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
           OR NEW.prescribed_by IS DISTINCT FROM OLD.prescribed_by
           OR NEW.needed_quantity IS DISTINCT FROM OLD.needed_quantity
           OR NEW.is_manual_record IS DISTINCT FROM OLD.is_manual_record
           OR NEW.manual_dispensed_by IS DISTINCT FROM OLD.manual_dispensed_by
           OR NEW.record_type IS DISTINCT FROM OLD.record_type
           OR NEW.unit_cost_at_dispense IS DISTINCT FROM OLD.unit_cost_at_dispense THEN
            RAISE EXCEPTION 'Only follow-up details may be edited on an existing dispensing record.'
                USING errcode = '42501';
        END IF;

        IF NEW.follow_up_action IS NOT NULL THEN
            IF NEW.follow_up_action NOT IN ('SCHEDULE_NEXT_WEEK', 'REFER_TO_BARANGAY') THEN
                RAISE EXCEPTION 'Invalid follow-up action.'
                    USING errcode = '22023';
            END IF;

            IF NEW.follow_up_action = 'SCHEDULE_NEXT_WEEK' AND NEW.follow_up_date IS NULL THEN
                RAISE EXCEPTION 'Follow-up date is required when scheduling a return visit.'
                    USING errcode = '22023';
            END IF;

            IF NEW.follow_up_action = 'REFER_TO_BARANGAY' AND (
                NEW.referred_facility_id IS NULL
                OR NOT EXISTS (
                    SELECT 1
                      FROM public.facilities f
                     WHERE f.id = NEW.referred_facility_id
                       AND f.status = 'ACTIVE'
                )
            ) THEN
                RAISE EXCEPTION 'A valid active barangay health center is required for referral.'
                    USING errcode = '22023';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_patient_archive_and_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_has_history boolean := false;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF new.archived_at IS DISTINCT FROM old.archived_at
           OR new.archived_by IS DISTINCT FROM old.archived_by
           OR COALESCE(new.archive_reason, '') IS DISTINCT FROM COALESCE(old.archive_reason, '')
        THEN
            IF NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
                RAISE EXCEPTION 'Only CHO staff can archive or restore patient records.';
            END IF;

            IF old.archived_at IS NULL AND new.archived_at IS NOT NULL THEN
                new.archived_by := public.get_current_profile_id();
                new.archive_reason := NULLIF(pg_catalog.btrim(COALESCE(new.archive_reason, '')), '');
            ELSIF old.archived_at IS NOT NULL AND new.archived_at IS NULL THEN
                new.archived_by := NULL;
                new.archive_reason := NULL;
            ELSE
                new.archived_by := COALESCE(old.archived_by, public.get_current_profile_id());
                new.archive_reason := NULLIF(pg_catalog.btrim(COALESCE(new.archive_reason, '')), '');
            END IF;
        END IF;

        RETURN new;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF NOT public.is_pharma_ii() THEN
            RAISE EXCEPTION 'Only Pharmacist II can permanently delete patient records.';
        END IF;

        IF old.archived_at IS NULL THEN
            RAISE EXCEPTION 'Archive the patient before permanent deletion.';
        END IF;

        SELECT EXISTS (
            SELECT 1
              FROM public.medicine_dispensing md
             WHERE md.patient_id = old.id
        ) INTO v_has_history;

        IF v_has_history THEN
            RAISE EXCEPTION 'This patient has dispensing history and cannot be permanently deleted. Keep the archived record for audit history.';
        END IF;

        RETURN old;
    END IF;

    RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.evaluate_facility_medicine_stock_alert(p_facility_id uuid, p_medicine_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_facility_name text;
    v_med_label text;
    v_lot_count bigint := 0;
    v_usable_qty bigint := 0;
    v_threshold integer := 50;
    v_critical_cutoff integer := 1;
    v_severity text;
    v_title text;
    v_dedup_prefix text;
    v_message text;
    v_today_manila date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
    IF p_facility_id IS NULL OR p_medicine_id IS NULL THEN
        RETURN;
    END IF;

    SELECT f.facility_name
      INTO v_facility_name
      FROM public.facilities f
     WHERE f.id = p_facility_id
       AND f.status = 'ACTIVE';

    IF v_facility_name IS NULL THEN
        RETURN;
    END IF;

    SELECT pg_catalog.btrim(
               m.generic_name || COALESCE(' ' || NULLIF(pg_catalog.btrim(m.dosage), ''), '')
           )
      INTO v_med_label
      FROM public.medicines m
     WHERE m.id = p_medicine_id;

    IF v_med_label IS NULL OR v_med_label = '' THEN
        RETURN;
    END IF;

    SELECT COUNT(*)::bigint,
           COALESCE(
               SUM(
                   CASE
                       WHEN COALESCE(i.quantity, 0) > 0
                            AND (i.expiration_date IS NULL OR i.expiration_date > CURRENT_DATE)
                       THEN i.quantity
                       ELSE 0
                   END
               ),
               0
           )::bigint
      INTO v_lot_count, v_usable_qty
      FROM public.inventory i
     WHERE i.facility_id = p_facility_id
       AND i.medicine_id = p_medicine_id
       AND COALESCE(i.status, 'ACTIVE') <> 'DISPOSED'
       AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
       AND i.origin_facility_id IS NULL
       AND COALESCE(i.po_number, '') NOT LIKE 'RET-%';

    IF COALESCE(v_lot_count, 0) = 0 THEN
        RETURN;
    END IF;

    SELECT COALESCE(fmt.threshold, 50)
      INTO v_threshold
      FROM public.facility_medicine_thresholds fmt
     WHERE fmt.facility_id = p_facility_id
       AND fmt.medicine_id = p_medicine_id
     LIMIT 1;

    v_threshold := COALESCE(v_threshold, 50);
    IF v_threshold <= 0 THEN
        RETURN;
    END IF;

    v_critical_cutoff := GREATEST(1, FLOOR(v_threshold * 0.25)::integer);

    IF v_usable_qty = 0 OR v_usable_qty <= v_critical_cutoff THEN
        v_severity := 'CRITICAL';
        v_title := 'Critical Stock Alert';
    ELSIF v_usable_qty <= v_threshold THEN
        v_severity := 'LOW';
        v_title := 'Low Stock Alert';
    ELSE
        RETURN;
    END IF;

    v_dedup_prefix := v_med_label || ' at ' || v_facility_name || ' is ';
    IF v_usable_qty = 0 THEN
        v_message := v_dedup_prefix || 'out of stock (0 remaining; min: ' || v_threshold || ').';
    ELSIF v_severity = 'CRITICAL' THEN
        v_message := v_dedup_prefix || 'critically low (' || v_usable_qty || ' remaining; min: ' || v_threshold || ').';
    ELSE
        v_message := v_dedup_prefix || 'low (' || v_usable_qty || ' remaining; min: ' || v_threshold || ').';
    END IF;

    -- Notify all active CHO pharmacy staff (across CHO + every Barangay Health Center),
    -- and notify active BHW staff ONLY when the alert belongs to their own assigned facility.
    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        v_title,
        v_message
      FROM public.profiles p
     WHERE p.status = 'ACTIVE'
       AND (
           p.role IN ('PHARMA_I', 'PHARMA_II')
           OR (p.role = 'BHW' AND p.facility_id = p_facility_id)
       )
       AND NOT EXISTS (
           SELECT 1
             FROM public.notifications n
            WHERE n.user_id = p.id
              AND (
                  n.title = v_title
                  OR (v_title = 'Critical Stock Alert' AND n.title = 'Critical Low Stock Alert')
              )
              AND (n.created_at AT TIME ZONE 'Asia/Manila')::date = v_today_manila
              AND pg_catalog.left(n.message, pg_catalog.length(v_dedup_prefix)) = v_dedup_prefix
       );
END;
$function$;

CREATE OR REPLACE FUNCTION public.generate_patient_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    new.patient_code := 'PRD-' || pg_catalog.lpad(pg_catalog.nextval('public.patient_code_seq')::text, 4, '0');
    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_cho_inventory_medicines()
 RETURNS TABLE(id uuid, generic_name text, brand_name text, dosage text, unit_of_measure text, physical_quantity bigint, reserved_quantity bigint, available_quantity bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_bhw() OR public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only active PRDS staff can view CHO inventory availability.'
            USING errcode = '42501';
    END IF;

    RETURN QUERY
    WITH physical_stock AS (
        SELECT
            i.medicine_id,
            SUM(i.quantity)::bigint AS quantity,
            STRING_AGG(DISTINCT NULLIF(pg_catalog.btrim(i.brand_name), ''), ', ') AS brand_name
          FROM public.inventory i
          JOIN public.facilities f ON f.id = i.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND (i.expiration_date IS NULL OR i.expiration_date > CURRENT_DATE)
         GROUP BY i.medicine_id
        HAVING SUM(i.quantity) > 0
    ),
    request_reserved AS (
        SELECT ri.medicine_id, SUM(ri.quantity)::bigint AS quantity
          FROM public.medicine_request_items ri
          JOIN public.medicine_requests r ON r.id = ri.request_id
         WHERE r.status = 'PENDING'
           AND NOT EXISTS (
               SELECT 1
                 FROM public.medicine_request_fulfillments mf
                WHERE mf.request_item_id = ri.id
           )
         GROUP BY ri.medicine_id
    ),
    program_reserved AS (
        SELECT pm.medicine_id, SUM(pm.quantity_allocated)::bigint AS quantity
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
          JOIN public.facilities f ON f.id = op.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.quantity_allocated > 0
         GROUP BY pm.medicine_id
    ),
    reserved_stock AS (
        SELECT
            COALESCE(rr.medicine_id, pr.medicine_id) AS medicine_id,
            (COALESCE(rr.quantity, 0) + COALESCE(pr.quantity, 0))::bigint AS quantity
          FROM request_reserved rr
          FULL OUTER JOIN program_reserved pr ON pr.medicine_id = rr.medicine_id
    )
    SELECT
        m.id,
        m.generic_name,
        ps.brand_name AS brand_name,
        m.dosage,
        m.unit_of_measure,
        ps.quantity AS physical_quantity,
        COALESCE(rs.quantity, 0)::bigint AS reserved_quantity,
        GREATEST(ps.quantity - COALESCE(rs.quantity, 0), 0)::bigint AS available_quantity
      FROM physical_stock ps
      JOIN public.medicines m ON m.id = ps.medicine_id
      LEFT JOIN reserved_stock rs ON rs.medicine_id = ps.medicine_id
     ORDER BY m.generic_name, m.dosage;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_current_profile_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.get_patient_monthly_claim_status(p_patient_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_facility uuid;
    v_caller_role public.user_role;
    v_patient_facility uuid;
    v_claimed boolean;
    v_month_start timestamptz := pg_catalog.date_trunc('month', pg_catalog.now());
    v_month_end timestamptz := pg_catalog.date_trunc('month', pg_catalog.now()) + interval '1 month';
BEGIN
    SELECT p.id, p.facility_id, p.role
      INTO v_caller_id, v_caller_facility, v_caller_role
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active account is required to view patient dispensing status.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Your role cannot view patient dispensing status.'
            USING errcode = '42501';
    END IF;

    SELECT pt.facility_id
      INTO v_patient_facility
      FROM public.patients pt
     WHERE pt.id = p_patient_id;

    IF v_patient_facility IS NULL THEN
        RAISE EXCEPTION 'Patient not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_caller_role = 'BHW' AND v_patient_facility IS DISTINCT FROM v_caller_facility THEN
        RAISE EXCEPTION 'Barangay health workers can only view dispensing status for patients of their own facility.'
            USING errcode = '42501';
    END IF;

    WITH claim_groups AS (
        SELECT
            md.medicine_id,
            max(coalesce(md.needed_quantity, md.quantity))::integer AS needed_quantity,
            sum(md.quantity)::integer AS released_quantity
          FROM public.medicine_dispensing md
         WHERE coalesce(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
           AND coalesce(md.is_manual_record, false) = false
           AND md.patient_id = p_patient_id
           AND md.voided_at IS NULL
           AND md.dispense_date >= v_month_start
           AND md.dispense_date < v_month_end
         GROUP BY md.medicine_id
    )
    SELECT EXISTS (SELECT 1 FROM claim_groups)
       AND NOT EXISTS (
           SELECT 1
             FROM claim_groups cg
            WHERE cg.released_quantity < cg.needed_quantity
       )
      INTO v_claimed;

    RETURN jsonb_build_object('claimed_this_month', coalesce(v_claimed, false));
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_request_release_batches(p_request_id uuid)
 RETURNS TABLE(request_item_id uuid, medicine_id uuid, source_inventory_id uuid, supplier_id uuid, supplier_name text, batch_number text, quantity integer, threshold integer, date_received date, expiration_date date, recommended_quantity integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM public.profiles p
         WHERE p.id = auth.uid()
           AND p.role IN ('PHARMA_I', 'PHARMA_II')
           AND p.status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'Only active CHO pharmacy staff can view release batches.'
            USING errcode = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.medicine_requests r
         WHERE r.id = p_request_id
    ) THEN
        RAISE EXCEPTION 'Medicine request not found.'
            USING errcode = 'P0001';
    END IF;

    RETURN QUERY
    WITH requested_items AS (
        SELECT
            ri.id AS request_item_id,
            ri.medicine_id,
            ri.quantity AS requested_quantity
          FROM public.medicine_request_items ri
         WHERE ri.request_id = p_request_id
    ),
    program_reserved AS (
        SELECT
            pm.medicine_id,
            SUM(pm.quantity_allocated)::bigint AS reserved_qty
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
          JOIN public.facilities f ON f.id = op.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.quantity_allocated > 0
         GROUP BY pm.medicine_id
    ),
    cho_batches AS (
        SELECT
            rb.request_item_id,
            rb.medicine_id,
            rb.requested_quantity,
            i.id AS source_inventory_id,
            NULL::uuid AS supplier_id,
            i.supplier_name AS supplier_name,
            i.batch_number,
            i.quantity,
            COALESCE(fmt.threshold, 0) AS threshold,
            i.date_received,
            i.expiration_date,
            COALESCE(pr.reserved_qty, 0)::bigint AS program_reserved_qty,
            SUM(i.quantity) OVER (PARTITION BY rb.request_item_id)::bigint AS total_physical_qty,
            COALESCE(
                SUM(i.quantity) OVER (
                    PARTITION BY rb.request_item_id
                    ORDER BY i.expiration_date, i.date_received, i.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                ),
                0
            ) AS prior_quantity
          FROM requested_items rb
          JOIN public.inventory i ON i.medicine_id = rb.medicine_id
          JOIN public.facilities f ON f.id = i.facility_id
          LEFT JOIN public.facility_medicine_thresholds fmt
            ON fmt.facility_id = i.facility_id AND fmt.medicine_id = i.medicine_id
          LEFT JOIN program_reserved pr ON pr.medicine_id = rb.medicine_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE
    )
    SELECT
        cb.request_item_id,
        cb.medicine_id,
        cb.source_inventory_id,
        cb.supplier_id,
        cb.supplier_name,
        cb.batch_number,
        cb.quantity,
        cb.threshold,
        cb.date_received,
        cb.expiration_date,
        GREATEST(
            LEAST(
                cb.quantity,
                cb.requested_quantity - cb.prior_quantity,
                GREATEST(cb.total_physical_qty - cb.program_reserved_qty, 0) - cb.prior_quantity
            ),
            0
        )::integer AS recommended_quantity
      FROM cho_batches cb
     ORDER BY cb.request_item_id, cb.expiration_date, cb.date_received, cb.source_inventory_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_facility()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT p.facility_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = public.get_current_profile_id()
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE';
$function$;

CREATE OR REPLACE FUNCTION public.get_visible_notifications()
 RETURNS TABLE(id uuid, user_id uuid, title text, message text, is_read boolean, created_at timestamp with time zone, recipient_first_name text, recipient_last_name text, recipient_email text, recipient_phone_number text, recipient_role user_role, recipient_facility_id uuid, facility_name text, facility_code text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH current_profile AS (
    SELECT id, role, facility_id, status
      FROM public.profiles
     WHERE id = auth.uid()
  ), visible_rows AS (
    SELECT
      n.id,
      n.user_id,
      n.title,
      n.message,
      n.is_read,
      n.created_at,
      p.first_name AS recipient_first_name,
      p.last_name AS recipient_last_name,
      p.email AS recipient_email,
      p.phone_number AS recipient_phone_number,
      p.role AS recipient_role,
      p.facility_id AS recipient_facility_id,
      f.facility_name,
      f.facility_code,
      cp.id AS current_profile_id,
      cp.role AS current_role,
      cp.facility_id AS current_facility_id,
      pg_catalog.lower(COALESCE(n.title, '') || ' ' || COALESCE(n.message, '')) AS searchable_notification
    FROM public.notifications n
    JOIN public.profiles p ON p.id = n.user_id
    LEFT JOIN public.facilities f ON f.id = p.facility_id
    CROSS JOIN current_profile cp
    WHERE cp.status = 'ACTIVE'
  )
  SELECT
    id,
    user_id,
    title,
    message,
    is_read,
    created_at,
    recipient_first_name,
    recipient_last_name,
    recipient_email,
    recipient_phone_number,
    recipient_role,
    recipient_facility_id,
    facility_name,
    facility_code
  FROM visible_rows
  WHERE
    user_id = current_profile_id
    OR current_role = 'PHARMA_II'
    OR (
      current_role = 'PHARMA_I'
      AND recipient_facility_id IS NOT NULL
      AND (
        searchable_notification LIKE '%stock%'
        OR searchable_notification LIKE '%inventory%'
        OR searchable_notification LIKE '%request%'
        OR searchable_notification LIKE '%transfer%'
        OR searchable_notification LIKE '%dispens%'
        OR searchable_notification LIKE '%medicine%'
        OR searchable_notification LIKE '%expir%'
        OR searchable_notification LIKE '%facility%'
      )
    )
    OR (
      current_role = 'BHW'
      AND recipient_facility_id = current_facility_id
      AND recipient_facility_id IS NOT NULL
      AND (
        searchable_notification LIKE '%stock%'
        OR searchable_notification LIKE '%inventory%'
        OR searchable_notification LIKE '%request%'
        OR searchable_notification LIKE '%transfer%'
        OR searchable_notification LIKE '%dispens%'
        OR searchable_notification LIKE '%medicine%'
        OR searchable_notification LIKE '%expir%'
        OR searchable_notification LIKE '%facility%'
      )
    )
  ORDER BY created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    full_name text;
    first_name_value text;
    last_name_value text;
BEGIN
    IF new.email IS NULL THEN
        RETURN new;
    END IF;

    full_name := NULLIF(
        pg_catalog.btrim(COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')),
        ''
    );

    first_name_value := COALESCE(
        NULLIF(pg_catalog.split_part(full_name, ' ', 1), ''),
        'Google'
    );

    last_name_value := COALESCE(
        NULLIF(pg_catalog.btrim(pg_catalog.substr(full_name, pg_catalog.length(first_name_value) + 1)), ''),
        'User'
    );

    INSERT INTO public.profiles (
        id,
        first_name,
        last_name,
        email,
        role,
        status
    )
    VALUES (
        new.id,
        first_name_value,
        last_name_value,
        new.email,
        'BHW',
        'PENDING'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_row_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_stock_return_lifecycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_target_inventory_id uuid;
    v_current_qty integer;
    v_actor_id uuid;
    v_facility_name text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.quantity IS NULL OR NEW.quantity <= 0 THEN
            RAISE EXCEPTION 'Return quantity must be a positive whole number.'
                USING errcode = '22023';
        END IF;

        IF NEW.source_inventory_id IS NOT NULL THEN
            SELECT i.id, i.quantity
              INTO v_target_inventory_id, v_current_qty
              FROM public.inventory i
             WHERE i.id = NEW.source_inventory_id
               AND i.facility_id = NEW.facility_id
             FOR UPDATE;
        END IF;

        IF v_target_inventory_id IS NULL THEN
            SELECT i.id, i.quantity
              INTO v_target_inventory_id, v_current_qty
              FROM public.inventory i
             WHERE i.facility_id = NEW.facility_id
               AND upper(pg_catalog.btrim(i.batch_number)) = upper(pg_catalog.btrim(NEW.lot_no))
               AND (NEW.medicine_id IS NULL OR i.medicine_id = NEW.medicine_id)
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
             ORDER BY i.quantity DESC, i.expiration_date ASC, i.id ASC
             LIMIT 1
             FOR UPDATE;
        END IF;

        IF v_target_inventory_id IS NULL THEN
            RAISE EXCEPTION 'Source inventory lot not found at facility for batch %.', COALESCE(NEW.lot_no, 'N/A')
                USING errcode = 'P0001';
        END IF;

        IF COALESCE(v_current_qty, 0) < NEW.quantity THEN
            RAISE EXCEPTION 'Return quantity (%) exceeds available stock (%) for batch %.',
                NEW.quantity, COALESCE(v_current_qty, 0), COALESCE(NEW.lot_no, 'N/A')
                USING errcode = '22003';
        END IF;

        UPDATE public.inventory
           SET quantity = quantity - NEW.quantity,
               updated_at = pg_catalog.now()
         WHERE id = v_target_inventory_id;

        v_actor_id := COALESCE(NEW.submitted_by_id, auth.uid());
        IF v_actor_id IS NOT NULL THEN
            INSERT INTO public.activity_logs (user_id, action, module, details)
            VALUES (
                v_actor_id,
                CASE WHEN NEW.status IN ('CONFIRMED', 'VERIFIED') THEN 'Stock Return Confirmed' ELSE 'Stock Return Submitted' END,
                'Stock Returns',
                'Submitted stock return ' || COALESCE(NEW.return_id, NEW.id::text)
                    || ' (Lot ' || NEW.lot_no || ': ' || NEW.quantity || ' units of ' || NEW.medicine_name || ').'
            );
        END IF;

        IF NEW.status = 'PENDING' THEN
            SELECT f.facility_name
              INTO v_facility_name
              FROM public.facilities f
             WHERE f.id = NEW.facility_id;

            INSERT INTO public.notifications (user_id, title, message)
            SELECT
                p.id,
                'New Stock Return Submitted',
                COALESCE(v_facility_name, 'Barangay Health Center')
                    || ' submitted return ' || COALESCE(NEW.return_id, NEW.id::text)
                    || ' for ' || NEW.quantity || ' unit(s) of ' || NEW.medicine_name
                    || ' (Lot: ' || NEW.lot_no || ').'
              FROM public.profiles p
             WHERE p.role IN ('PHARMA_I', 'PHARMA_II')
               AND p.status = 'ACTIVE';
        END IF;

        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
            IF OLD.status IN ('PENDING', 'RECEIVED') AND NEW.status IN ('CANCELLED', 'REJECTED') THEN
                IF COALESCE(NEW.source_inventory_id, OLD.source_inventory_id) IS NOT NULL THEN
                    SELECT i.id
                      INTO v_target_inventory_id
                      FROM public.inventory i
                     WHERE i.id = COALESCE(NEW.source_inventory_id, OLD.source_inventory_id)
                       AND i.facility_id = OLD.facility_id
                     FOR UPDATE;
                END IF;

                IF v_target_inventory_id IS NULL THEN
                    SELECT i.id
                      INTO v_target_inventory_id
                      FROM public.inventory i
                     WHERE i.facility_id = OLD.facility_id
                       AND upper(pg_catalog.btrim(i.batch_number)) = upper(pg_catalog.btrim(OLD.lot_no))
                       AND (OLD.medicine_id IS NULL OR i.medicine_id = OLD.medicine_id)
                     ORDER BY i.expiration_date ASC, i.id ASC
                     LIMIT 1
                     FOR UPDATE;
                END IF;

                IF v_target_inventory_id IS NOT NULL AND OLD.quantity > 0 THEN
                    UPDATE public.inventory
                       SET quantity = quantity + OLD.quantity,
                           status = CASE WHEN COALESCE(status, 'ACTIVE') = 'DISPOSED' THEN 'ACTIVE' ELSE status END,
                           updated_at = pg_catalog.now()
                     WHERE id = v_target_inventory_id;
                END IF;

                v_actor_id := COALESCE(auth.uid(), OLD.submitted_by_id);
                IF v_actor_id IS NOT NULL THEN
                    INSERT INTO public.activity_logs (user_id, action, module, details)
                    VALUES (
                        v_actor_id,
                        CASE WHEN NEW.status = 'CANCELLED' THEN 'Stock Return Cancelled' ELSE 'Stock Return Rejected' END,
                        'Stock Returns',
                        'Stock return ' || COALESCE(NEW.return_id, NEW.id::text)
                            || ' marked ' || NEW.status || '; restored ' || OLD.quantity || ' units to facility lot ' || OLD.lot_no || '.'
                    );
                END IF;
            ELSIF NEW.status IN ('CONFIRMED', 'VERIFIED') THEN
                v_actor_id := COALESCE(NEW.confirmed_by_id, auth.uid());
                IF v_actor_id IS NOT NULL THEN
                    INSERT INTO public.activity_logs (user_id, action, module, details)
                    VALUES (
                        v_actor_id,
                        'Stock Return Confirmed',
                        'Stock Returns',
                        'Confirmed stock return ' || COALESCE(NEW.return_id, NEW.id::text)
                            || ' (Lot ' || NEW.lot_no || ': ' || NEW.quantity || ' units of ' || NEW.medicine_name || ').'
                    );
                END IF;
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_bhw()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
          FROM public.profiles p
          JOIN public.facilities f ON f.id = p.facility_id
         WHERE p.id = public.get_current_profile_id()
           AND p.role = 'BHW'
           AND p.status = 'ACTIVE'
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'HEALTH_CENTER'
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_pharma_i()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
          FROM public.profiles p
          JOIN public.facilities f ON f.id = p.facility_id
         WHERE p.id = public.get_current_profile_id()
           AND p.role = 'PHARMA_I'
           AND p.status = 'ACTIVE'
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'CHO'
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_pharma_ii()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
          FROM public.profiles p
          JOIN public.facilities f ON f.id = p.facility_id
         WHERE p.id = public.get_current_profile_id()
           AND p.role = 'PHARMA_II'
           AND p.status = 'ACTIVE'
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'CHO'
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_same_facility(target_facility uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT target_facility = public.get_user_facility();
$function$;

CREATE OR REPLACE FUNCTION public.log_deleted_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_facility_id uuid;
BEGIN
    v_facility_id := CASE
        WHEN TG_TABLE_NAME = 'facilities' THEN OLD.id
        ELSE NULLIF(pg_catalog.to_jsonb(OLD)->>'facility_id', '')::uuid
    END;

    INSERT INTO public.deleted_items_log (table_name, record_id, facility_id, deleted_at)
    VALUES (TG_TABLE_NAME, OLD.id::text, v_facility_id, pg_catalog.now());

    RETURN OLD;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_dispensing_follow_up_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid;
  v_patient_name text;
  v_medicine_name text;
  v_target_facility text;
  v_details text;
BEGIN
  IF NEW.voided_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.follow_up_action IS NOT DISTINCT FROM NEW.follow_up_action
     AND OLD.follow_up_date IS NOT DISTINCT FROM NEW.follow_up_date
     AND OLD.referred_facility_id IS NOT DISTINCT FROM NEW.referred_facility_id THEN
    RETURN NEW;
  END IF;

  v_actor_id := COALESCE(auth.uid(), NEW.dispensed_by);
  IF v_actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT NULLIF(pg_catalog.btrim(concat_ws(' ', p.first_name, p.last_name)), '')
    INTO v_patient_name
    FROM public.patients p
   WHERE p.id = NEW.patient_id;

  SELECT m.generic_name
    INTO v_medicine_name
    FROM public.medicines m
   WHERE m.id = NEW.medicine_id;

  IF NEW.follow_up_action = 'REFER_TO_BARANGAY' AND NEW.referred_facility_id IS NOT NULL THEN
    SELECT f.facility_name
      INTO v_target_facility
      FROM public.facilities f
     WHERE f.id = NEW.referred_facility_id;

    v_details := format(
      'Updated follow-up for %s (%s): referred remaining claim to %s.',
      COALESCE(v_patient_name, 'Patient'),
      COALESCE(v_medicine_name, 'Medicine'),
      COALESCE(v_target_facility, 'designated health facility')
    );
  ELSIF NEW.follow_up_action = 'SCHEDULE_RETURN' AND NEW.follow_up_date IS NOT NULL THEN
    v_details := format(
      'Updated follow-up for %s (%s): scheduled return on %s.',
      COALESCE(v_patient_name, 'Patient'),
      COALESCE(v_medicine_name, 'Medicine'),
      to_char(NEW.follow_up_date, 'YYYY-MM-DD')
    );
  ELSE
    v_details := format(
      'Updated follow-up plan for %s (%s).',
      COALESCE(v_patient_name, 'Patient'),
      COALESCE(v_medicine_name, 'Medicine')
    );
  END IF;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (v_actor_id, 'Follow-up Updated', 'Dispensing', v_details);

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_own_password_change()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (auth.uid(), 'Password Changed', 'User Account', 'User changed their account password.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_profile_contact_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  cleaned_email text;
BEGIN
  IF NEW.email IS NOT NULL THEN
    cleaned_email := lower(btrim(NEW.email));
    IF cleaned_email <> '' THEN
      IF cleaned_email ~ '@(gmail\.con|gamil\.com|gmial\.com|gmal\.com|gnail\.com|gmail\.co)$' THEN
        RAISE EXCEPTION 'Invalid Gmail address domain: %. Please use a valid @gmail.com address.', cleaned_email
          USING ERRCODE = '22023';
      END IF;
      NEW.email := cleaned_email;
    END IF;
  END IF;

  IF NEW.phone_number IS NOT NULL THEN
    NEW.phone_number := btrim(NEW.phone_number);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_on_inventory_stock_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF COALESCE(NEW.intake_type, 'PROCUREMENT') = 'RETURN' OR NEW.origin_facility_id IS NOT NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND (OLD.facility_id IS DISTINCT FROM NEW.facility_id OR OLD.medicine_id IS DISTINCT FROM NEW.medicine_id) THEN
        PERFORM public.evaluate_facility_medicine_stock_alert(OLD.facility_id, OLD.medicine_id);
    END IF;

    PERFORM public.evaluate_facility_medicine_stock_alert(NEW.facility_id, NEW.medicine_id);
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_on_threshold_stock_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    PERFORM public.evaluate_facility_medicine_stock_alert(NEW.facility_id, NEW.medicine_id);
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_pharma_ii_on_pending_registration()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_contact text;
    v_facility_name text;
    v_full_name text;
    v_role_label text;
    v_message text;
BEGIN
    IF NEW.status <> 'PENDING' OR NEW.facility_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.status = 'PENDING'
       AND OLD.facility_id IS NOT NULL THEN
        RETURN NEW;
    END IF;

    SELECT f.facility_name
      INTO v_facility_name
      FROM public.facilities f
     WHERE f.id = NEW.facility_id;

    v_full_name := COALESCE(
        NULLIF(pg_catalog.btrim(concat_ws(' ', NEW.first_name, NEW.last_name)), ''),
        'A new user'
    );
    v_contact := COALESCE(NULLIF(pg_catalog.btrim(NEW.email), ''), NULLIF(pg_catalog.btrim(NEW.phone_number), ''), 'No contact');
    v_role_label := CASE NEW.role::text
        WHEN 'PHARMA_II' THEN 'Pharmacist II'
        WHEN 'PHARMA_I' THEN 'Pharmacist I'
        WHEN 'BHW' THEN 'Barangay Health Worker'
        ELSE COALESCE(NEW.role::text, 'Staff')
    END;

    v_message := v_full_name
        || ' (' || v_contact || ') registered as ' || v_role_label
        || ' for ' || COALESCE(v_facility_name, 'assigned facility')
        || ' and is awaiting credential review and account approval.';

    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        'Account Registration Pending Approval',
        v_message
      FROM public.profiles p
     WHERE p.role = 'PHARMA_II'
       AND p.status = 'ACTIVE'
       AND p.id <> NEW.id
       AND NOT EXISTS (
           SELECT 1
             FROM public.notifications n
            WHERE n.user_id = p.id
              AND n.title = 'Account Registration Pending Approval'
              AND n.message = v_message
       );

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_duplicate_daily_stock_notifications()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  target_day date;
BEGIN
  IF NEW.title IN (
    'Low Stock Alert',
    'Critical Stock Alert',
    'Critical Low Stock Alert',
    'Expired Medicine Batch Alert',
    'Expiring Medicine Batch Alert'
  ) THEN
    target_day := (COALESCE(NEW.created_at, now()) AT TIME ZONE 'Asia/Manila')::date;

    IF EXISTS (
      SELECT 1
      FROM public.notifications existing
      WHERE existing.user_id = NEW.user_id
        AND existing.title = NEW.title
        AND existing.message = NEW.message
        AND (existing.created_at AT TIME ZONE 'Asia/Manila')::date = target_day
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_last_active_pharma_ii_lockout()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_was_active_cho_pharma_ii boolean := false;
    v_will_remain_active_cho_pharma_ii boolean := false;
    v_other_active_cho_pharma_ii_count integer := 0;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.facilities f
             WHERE f.id = old.facility_id
               AND old.role = 'PHARMA_II'
               AND old.status = 'ACTIVE'
               AND f.status = 'ACTIVE'
               AND f.facility_type = 'CHO'
        )
        INTO v_was_active_cho_pharma_ii;

        IF NOT v_was_active_cho_pharma_ii THEN
            RETURN new;
        END IF;

        SELECT EXISTS (
            SELECT 1
              FROM public.facilities f
             WHERE f.id = new.facility_id
               AND new.role = 'PHARMA_II'
               AND new.status = 'ACTIVE'
               AND f.status = 'ACTIVE'
               AND f.facility_type = 'CHO'
        )
        INTO v_will_remain_active_cho_pharma_ii;

        IF v_will_remain_active_cho_pharma_ii THEN
            RETURN new;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.facilities f
             WHERE f.id = old.facility_id
               AND old.role = 'PHARMA_II'
               AND old.status = 'ACTIVE'
               AND f.status = 'ACTIVE'
               AND f.facility_type = 'CHO'
        )
        INTO v_was_active_cho_pharma_ii;

        IF NOT v_was_active_cho_pharma_ii THEN
            RETURN old;
        END IF;
    END IF;

    SELECT pg_catalog.count(*)::integer
      INTO v_other_active_cho_pharma_ii_count
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id <> old.id
       AND p.role = 'PHARMA_II'
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE'
       AND f.facility_type = 'CHO';

    IF v_other_active_cho_pharma_ii_count = 0 THEN
        RAISE EXCEPTION 'At least one active Pharmacist II assigned to CHO must remain.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN old;
    END IF;

    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_transaction_deletion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Physical deletion of % records is prohibited by audit policy. Use voiding, disposal status, or cancellation instead.', TG_TABLE_NAME
    USING errcode = '23504';
END;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_stock_deficit(p_audit_id uuid, p_action text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_role public.user_role;
    v_audit public.stock_deficit_audits%ROWTYPE;
BEGIN
    SELECT p.id, p.role
      INTO v_caller_id, v_caller_role
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE'
       AND f.facility_type = 'CHO'
       AND f.status = 'ACTIVE';

    IF v_caller_id IS NULL OR v_caller_role NOT IN ('PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Only active CHO pharmacists can reconcile stock deficits.'
            USING errcode = '42501';
    END IF;

    IF p_action NOT IN ('ADJUSTED_LEDGER', 'REALLOCATED_FROM_CHO', 'ACKNOWLEDGED_LOSS') THEN
        RAISE EXCEPTION 'Invalid reconciliation action: %.', p_action
            USING errcode = '22023';
    END IF;

    SELECT *
      INTO v_audit
      FROM public.stock_deficit_audits
     WHERE id = p_audit_id
     FOR UPDATE;

    IF v_audit.id IS NULL THEN
        RAISE EXCEPTION 'Stock deficit audit record not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_audit.status <> 'PENDING_RECONCILIATION' THEN
        RAISE EXCEPTION 'This deficit audit has already been reconciled or voided.'
            USING errcode = '22023';
    END IF;

    UPDATE public.stock_deficit_audits
       SET status = 'RECONCILED',
           reconciliation_action = p_action,
           reconciled_by = v_caller_id,
           reconciled_at = pg_catalog.now(),
           notes = COALESCE(p_notes, notes),
           updated_at = pg_catalog.now()
     WHERE id = p_audit_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Stock Deficit Reconciled',
        'Inventory',
        pg_catalog.format(
            'Reconciled deficit of %s units for medicine %s with action %s.',
            v_audit.deficit_quantity,
            v_audit.medicine_id,
            p_action
        )
    );

    RETURN jsonb_build_object(
        'audit_id', p_audit_id,
        'status', 'RECONCILED',
        'reconciliation_action', p_action
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_activity_log(p_action text, p_module text, p_details text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_log_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required to record an activity.' USING errcode = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.profiles
     WHERE id = v_user_id
       AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'An active profile is required to record an activity.' USING errcode = '42501';
  END IF;

  IF NOT (
    (p_module = 'Inventory' AND p_action IN ('Stock Added', 'Stock Removed', 'Stock Imported', 'Stock Updated', 'Batch Disposed'))
    OR (p_module = 'Stock Returns' AND p_action IN ('Stock Return Submitted', 'Stock Return Confirmed', 'Stock Return Updated'))
    OR (p_module = 'Authentication' AND p_action IN ('User Signed In', 'User Signed Out', 'Passcode Configured', 'Passcode Removed'))
  ) THEN
    RAISE EXCEPTION 'This activity action must be recorded by its owning database operation.' USING errcode = '42501';
  END IF;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (
    v_user_id,
    nullif(pg_catalog.btrim(p_action), ''),
    nullif(pg_catalog.btrim(p_module), ''),
    nullif(pg_catalog.btrim(p_details), '')
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_medicine_request(p_request_id uuid, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_request public.medicine_requests%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can reject medicine requests.' USING errcode = '42501';
    END IF;

    SELECT *
      INTO v_request
      FROM public.medicine_requests
     WHERE id = p_request_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Medicine request was not found.' USING errcode = 'P0002';
    END IF;

    IF v_request.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Only pending medicine requests can be rejected.' USING errcode = '22023';
    END IF;

    UPDATE public.medicine_requests
       SET approved_by = auth.uid(),
           approved_at = pg_catalog.now(),
           remarks = NULLIF(pg_catalog.btrim(p_remarks), ''),
           status = 'REJECTED'
     WHERE id = p_request_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        auth.uid(),
        'Request Rejected',
        'Medicine Request',
        'Request Rejected for '
            || COALESCE((SELECT facility_name FROM public.facilities WHERE id = v_request.facility_id), 'facility')
            || ' (' || pg_catalog.upper(pg_catalog.left(v_request.id::text, 8)) || ').'
    );

    IF v_request.requested_by IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, title, message)
        VALUES (
            v_request.requested_by,
            'Request Rejected',
            'Your medicine request ' || pg_catalog.upper(pg_catalog.left(v_request.id::text, 8))
                || ' has been rejected by CHO.'
        );
    END IF;

    RETURN p_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_medicine_request_idempotent(p_operation_id uuid, p_request_id uuid, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_result_id uuid;
BEGIN
    v_result_id := private.claim_offline_operation(p_operation_id, 'REJECT_MEDICINE_REQUEST');
    IF v_result_id IS NOT NULL THEN
        RETURN v_result_id;
    END IF;

    v_result_id := public.reject_medicine_request(p_request_id, p_remarks);

    UPDATE private.offline_operation_receipts
       SET result_id = v_result_id
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;

    RETURN v_result_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_login_email_by_phone(p_phone_number text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RAISE EXCEPTION 'Phone login lookup has been disabled.'
        USING errcode = '42501';
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_other_program(p_program_id uuid DEFAULT NULL::uuid, p_program_name text DEFAULT NULL::text, p_program_date date DEFAULT NULL::date, p_description text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_program public.other_programs%ROWTYPE;
    v_facility_id uuid;
    v_item record;
    v_stock integer;
    v_program_reserved integer;
    v_request_reserved integer;
    v_reserved integer;
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can manage Other Programs.' USING errcode = '42501';
    END IF;

    IF NULLIF(pg_catalog.btrim(p_program_name), '') IS NULL OR p_program_date IS NULL THEN
        RAISE EXCEPTION 'Program name and date are required.' USING errcode = '22023';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one program medicine is required.' USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(p_items) AS item
         WHERE NULLIF(item->>'medicine_id', '') IS NULL
            OR COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer, 0) <= 0
    ) THEN
        RAISE EXCEPTION 'Each program medicine needs a positive allocated quantity.' USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(p_items) AS item
         GROUP BY (item->>'medicine_id')::uuid
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Each medicine may only appear once in a program allocation list.' USING errcode = '22023';
    END IF;

    SELECT facility_id INTO v_facility_id FROM public.profiles WHERE id = auth.uid();
    IF v_facility_id IS NULL THEN
        RAISE EXCEPTION 'Your account is not assigned to a facility.' USING errcode = '22023';
    END IF;

    IF p_program_id IS NULL THEN
        INSERT INTO public.other_programs (facility_id, program_name, program_date, description, status)
        VALUES (
            v_facility_id,
            pg_catalog.btrim(p_program_name),
            p_program_date,
            NULLIF(pg_catalog.btrim(p_description), ''),
            'UPCOMING'
        )
        RETURNING * INTO v_program;
    ELSE
        SELECT * INTO v_program FROM public.other_programs WHERE id = p_program_id FOR UPDATE;
        IF NOT FOUND THEN
            INSERT INTO public.other_programs (id, facility_id, program_name, program_date, description, status)
            VALUES (
                p_program_id,
                v_facility_id,
                pg_catalog.btrim(p_program_name),
                p_program_date,
                NULLIF(pg_catalog.btrim(p_description), ''),
                'UPCOMING'
            )
            RETURNING * INTO v_program;
        ELSE
            IF v_program.status NOT IN ('UPCOMING', 'ONGOING') THEN
                RAISE EXCEPTION 'Only upcoming or ongoing programs can be edited.' USING errcode = '22023';
            END IF;
            IF v_program.facility_id IS NOT NULL AND v_program.facility_id <> v_facility_id THEN
                RAISE EXCEPTION 'This program belongs to another facility.' USING errcode = '42501';
            END IF;

            UPDATE public.other_programs
               SET facility_id = COALESCE(v_program.facility_id, v_facility_id),
                   program_name = pg_catalog.btrim(p_program_name),
                   program_date = p_program_date,
                   description = NULLIF(pg_catalog.btrim(p_description), ''),
                   updated_at = pg_catalog.now()
             WHERE id = p_program_id
            RETURNING * INTO v_program;
        END IF;
    END IF;

    FOR v_item IN
        SELECT
            (item->>'medicine_id')::uuid AS medicine_id,
            SUM(COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer))::integer AS quantity
          FROM jsonb_array_elements(p_items) AS item
         GROUP BY (item->>'medicine_id')::uuid
         ORDER BY (item->>'medicine_id')::uuid
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_program.facility_id::text || ':' || v_item.medicine_id::text, 0)
        );

        PERFORM i.id
          FROM public.inventory i
         WHERE i.facility_id = v_program.facility_id
           AND i.medicine_id = v_item.medicine_id
         ORDER BY i.expiration_date, i.date_received, i.id
         FOR UPDATE;

        SELECT COALESCE(SUM(quantity), 0)::integer
          INTO v_stock
          FROM public.inventory
         WHERE facility_id = v_program.facility_id
           AND medicine_id = v_item.medicine_id
           AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(intake_type, 'PROCUREMENT') <> 'RETURN'
           AND quantity > 0
           AND (expiration_date IS NULL OR expiration_date > CURRENT_DATE);

        SELECT COALESCE(SUM(pm.quantity_allocated), 0)::integer
          INTO v_program_reserved
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
         WHERE op.facility_id = v_program.facility_id
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND op.id <> v_program.id
           AND pm.medicine_id = v_item.medicine_id
           AND pm.quantity_allocated > 0;

        SELECT COALESCE(SUM(ri.quantity), 0)::integer
          INTO v_request_reserved
          FROM public.medicine_request_items ri
          JOIN public.medicine_requests r ON r.id = ri.request_id
         WHERE ri.medicine_id = v_item.medicine_id
           AND r.status = 'PENDING'
           AND NOT EXISTS (
               SELECT 1
                 FROM public.medicine_request_fulfillments mf
                WHERE mf.request_item_id = ri.id
           );

        v_reserved := v_program_reserved + v_request_reserved;

        IF v_stock - v_reserved < v_item.quantity THEN
            RAISE EXCEPTION 'Insufficient available CHO stock for the selected medicine.' USING errcode = '22003';
        END IF;
    END LOOP;

    UPDATE public.program_medicines
       SET quantity_allocated = 0,
           quantity_returned = 0
     WHERE program_id = v_program.id
       AND medicine_id NOT IN (
           SELECT (item->>'medicine_id')::uuid
             FROM jsonb_array_elements(p_items) AS item
            WHERE NULLIF(item->>'medicine_id', '') IS NOT NULL
       );

    INSERT INTO public.program_medicines (program_id, medicine_id, quantity_allocated, quantity_returned, quantity_used)
    SELECT
        v_program.id,
        (item->>'medicine_id')::uuid,
        COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer),
        0,
        COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer)
      FROM jsonb_array_elements(p_items) AS item
    ON CONFLICT (program_id, medicine_id) DO UPDATE
    SET quantity_allocated = excluded.quantity_allocated,
        quantity_returned = 0,
        quantity_used = excluded.quantity_used;

    RETURN v_program.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_own_passcode_status(p_has_passcode boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.' USING errcode = '42501';
  END IF;

  UPDATE public.profiles
     SET has_passcode = coalesce(p_has_passcode, false),
         passcode_updated_at = CASE WHEN p_has_passcode THEN pg_catalog.now() ELSE NULL END
   WHERE id = v_user_id
     AND status = 'ACTIVE';

  BEGIN
    PERFORM public.record_activity_log(
      CASE WHEN p_has_passcode THEN 'Passcode Configured' ELSE 'Passcode Removed' END,
      'Authentication',
      CASE WHEN p_has_passcode THEN 'User successfully configured a 6-digit login passcode.' ELSE 'User removed their 6-digit login passcode.' END
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'success', true,
    'has_passcode', coalesce(p_has_passcode, false),
    'updated_at', pg_catalog.now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_other_program(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_program public.other_programs%rowtype;
  v_today date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
begin
  if auth.uid() is null or not (public.is_pharma_i() or public.is_pharma_ii()) then
    raise exception 'Only CHO pharmacists can start Other Programs.' using errcode = '42501';
  end if;

  select * into v_program from public.other_programs where id = p_program_id for update;
  if not found then
    raise exception 'Program was not found.' using errcode = 'P0002';
  end if;

  if v_program.status = 'COMPLETED' then
    return jsonb_build_object(
      'program_id', v_program.id,
      'status', 'COMPLETED',
      'started_at', v_program.started_at
    );
  end if;

  if v_program.status = 'ONGOING' or (v_program.status = 'UPCOMING' and v_program.started_at is not null) then
    return jsonb_build_object(
      'program_id', v_program.id,
      'status', 'ONGOING',
      'started_at', v_program.started_at
    );
  end if;

  if v_program.status <> 'UPCOMING' then
    raise exception 'Only upcoming programs can be marked as in progress.' using errcode = '22023';
  end if;

  if v_program.program_date > v_today then
    raise exception 'Scheduled date has not arrived yet. Please reschedule the program to today first.' using errcode = '22023';
  end if;

  begin
    update public.other_programs
    set status = 'ONGOING',
        started_at = coalesce(started_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
    where id = v_program.id
    returning * into v_program;
  exception when check_violation then
    update public.other_programs
    set started_at = coalesce(started_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
    where id = v_program.id
    returning * into v_program;
  end;

  return jsonb_build_object(
    'program_id', v_program.id,
    'status', 'ONGOING',
    'started_at', v_program.started_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_bhw_medicine_request(p_items jsonb, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_available_quantity bigint;
    v_facility_id uuid;
    v_facility_name text;
    v_item record;
    v_item_count integer;
    v_lock record;
    v_physical_quantity bigint;
    v_profile_id uuid;
    v_requester_name text;
    v_request_id uuid;
    v_request_reserved bigint;
    v_program_reserved bigint;
    v_reserved_quantity bigint;
BEGIN
    SELECT p.id,
           p.facility_id,
           NULLIF(pg_catalog.btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
           f.facility_name
      INTO v_profile_id, v_facility_id, v_requester_name, v_facility_name
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.role = 'BHW'
       AND p.status = 'ACTIVE'
       AND f.facility_type = 'HEALTH_CENTER'
       AND f.status = 'ACTIVE';

    IF v_profile_id IS NULL OR v_facility_id IS NULL THEN
        RAISE EXCEPTION 'An active BHW account assigned to an active health center is required.'
            USING errcode = '42501';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one medicine to the request.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
         WHERE item.medicine_id IS NULL OR item.quantity IS NULL OR item.quantity <= 0
    ) THEN
        RAISE EXCEPTION 'Every request item requires a medicine and a positive whole-number quantity.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
         GROUP BY item.medicine_id
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Each medicine can appear only once per request.'
            USING errcode = '23505';
    END IF;

    FOR v_lock IN
        SELECT f.id AS cho_facility_id, item.medicine_id
          FROM public.facilities f
          CROSS JOIN (
              SELECT DISTINCT x.medicine_id
                FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
          ) item
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
         ORDER BY f.id, item.medicine_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_lock.cho_facility_id::text || ':' || v_lock.medicine_id::text, 0)
        );
    END LOOP;

    PERFORM i.id
      FROM public.inventory i
      JOIN public.facilities f ON f.id = i.facility_id
     WHERE f.facility_type = 'CHO'
       AND f.status = 'ACTIVE'
       AND i.medicine_id IN (
           SELECT item.medicine_id
             FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
       )
     ORDER BY i.id
     FOR UPDATE OF i;

    FOR v_item IN
        SELECT item.medicine_id, item.quantity
          FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
         ORDER BY item.medicine_id
    LOOP
        SELECT COALESCE(SUM(i.quantity), 0)::bigint
          INTO v_physical_quantity
          FROM public.inventory i
          JOIN public.facilities f ON f.id = i.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.expiration_date > CURRENT_DATE
           AND i.medicine_id = v_item.medicine_id;

        SELECT COALESCE(SUM(ri.quantity), 0)::bigint
          INTO v_request_reserved
          FROM public.medicine_request_items ri
          JOIN public.medicine_requests r ON r.id = ri.request_id
         WHERE ri.medicine_id = v_item.medicine_id
           AND r.status = 'PENDING'
           AND NOT EXISTS (
               SELECT 1
                 FROM public.medicine_request_fulfillments mf
                WHERE mf.request_item_id = ri.id
           );

        SELECT COALESCE(SUM(pm.quantity_allocated), 0)::bigint
          INTO v_program_reserved
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
          JOIN public.facilities f ON f.id = op.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.medicine_id = v_item.medicine_id
           AND pm.quantity_allocated > 0;

        v_reserved_quantity := v_request_reserved + v_program_reserved;
        v_available_quantity := GREATEST(v_physical_quantity - v_reserved_quantity, 0);

        IF v_physical_quantity <= 0 THEN
            RAISE EXCEPTION 'The selected medicine is not currently stocked at CHO.'
                USING errcode = 'P0001';
        END IF;

        IF v_item.quantity > v_available_quantity THEN
            RAISE EXCEPTION 'Requested quantity exceeds the % units currently available at CHO.',
                v_available_quantity
                USING errcode = 'P0001';
        END IF;
    END LOOP;

    INSERT INTO public.medicine_requests (requested_by, facility_id, remarks)
    VALUES (v_profile_id, v_facility_id, NULLIF(pg_catalog.btrim(p_remarks), ''))
    RETURNING id INTO v_request_id;

    INSERT INTO public.medicine_request_items (request_id, medicine_id, quantity)
    SELECT v_request_id, item.medicine_id, item.quantity
      FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer);

    v_item_count := jsonb_array_length(p_items);

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_profile_id,
        'Medicine Request Submitted',
        'Medicine Request',
        'Submitted medicine request ' || v_request_id
    );

    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        'New Medicine Request',
        'Barangay medicine request #RQ-' || pg_catalog.upper(pg_catalog.substr(v_request_id::text, 1, 8))
            || ' from ' || COALESCE(v_facility_name, 'Barangay Health Center')
            || ' (' || v_item_count || CASE WHEN v_item_count = 1 THEN ' item' ELSE ' items' END || ')'
            || ' was submitted by ' || COALESCE(v_requester_name, 'Barangay Health Worker')
            || ' and is awaiting CHO review.'
      FROM public.profiles p
     WHERE p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE';

    RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_bhw_medicine_request_idempotent(p_operation_id uuid, p_items jsonb, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_request_id uuid;
begin
  v_request_id := private.claim_offline_operation(p_operation_id, 'BHW_MEDICINE_REQUEST');
  if v_request_id is not null then return v_request_id; end if;

  v_request_id := public.submit_bhw_medicine_request(p_items, p_remarks);
  update private.offline_operation_receipts
     set result_id = v_request_id
   where user_id = auth.uid() and operation_id = p_operation_id;
  return v_request_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_google_identity_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    remaining_google_email text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF old.provider = 'google' AND old.email IS NOT NULL THEN
            SELECT i.email
              INTO remaining_google_email
              FROM auth.identities i
             WHERE i.user_id = old.user_id
               AND i.provider = 'google'
               AND i.email IS NOT NULL
             ORDER BY i.created_at DESC
             LIMIT 1;

            UPDATE auth.users
               SET email = remaining_google_email,
                   email_confirmed_at = CASE
                       WHEN remaining_google_email IS NULL THEN NULL
                       ELSE COALESCE(email_confirmed_at, pg_catalog.now())
                   END,
                   updated_at = pg_catalog.now()
             WHERE id = old.user_id
               AND (email = old.email OR email IS NULL);

            UPDATE public.profiles
               SET email = remaining_google_email,
                   updated_at = pg_catalog.now()
             WHERE id = old.user_id
               AND (email = old.email OR email IS NULL);
        END IF;

        RETURN old;
    END IF;

    IF new.provider = 'google' AND new.email IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
              FROM auth.users existing_user
             WHERE existing_user.email = new.email
               AND existing_user.id <> new.user_id
        ) THEN
            UPDATE auth.users
               SET email = new.email,
                   email_confirmed_at = COALESCE(email_confirmed_at, pg_catalog.now()),
                   updated_at = pg_catalog.now()
             WHERE id = new.user_id
               AND (email IS NULL OR email = new.email);
        END IF;

        IF NOT EXISTS (
            SELECT 1
              FROM public.profiles existing_profile
             WHERE existing_profile.email = new.email
               AND existing_profile.id <> new.user_id
        ) THEN
            UPDATE public.profiles
               SET email = new.email,
                   updated_at = pg_catalog.now()
             WHERE id = new.user_id
               AND (email IS NULL OR email = new.email);
        END IF;
    END IF;

    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_bhw_inventory_threshold(p_medicine_id uuid, p_threshold integer, p_facility_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, medicine_id uuid, facility_id uuid, threshold integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  v_caller_profile public.profiles%ROWTYPE;
  v_target_facility_id uuid;
  v_fmt_id uuid;
BEGIN
  SELECT *
    INTO v_caller_profile
    FROM public.profiles p
   WHERE p.id = auth.uid()
     AND p.status = 'ACTIVE';

  IF v_caller_profile.id IS NULL THEN
    RAISE EXCEPTION 'An active user profile is required.'
      USING errcode = '42501';
  END IF;

  IF v_caller_profile.role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
    RAISE EXCEPTION 'Only BHWs or CHO pharmacy staff can update inventory thresholds.'
      USING errcode = '42501';
  END IF;

  IF v_caller_profile.role = 'BHW' THEN
    IF NOT public.is_bhw() THEN
      RAISE EXCEPTION 'Your assigned health center must be active to update thresholds.'
        USING errcode = '42501';
    END IF;

    IF p_facility_id IS NOT NULL AND p_facility_id <> v_caller_profile.facility_id THEN
      RAISE EXCEPTION 'You can only edit inventory thresholds for your own barangay health station.'
        USING errcode = '42501';
    END IF;

    v_target_facility_id := v_caller_profile.facility_id;
  ELSE
    IF NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
      RAISE EXCEPTION 'Only active CHO pharmacy staff can update facility thresholds.'
        USING errcode = '42501';
    END IF;

    v_target_facility_id := COALESCE(p_facility_id, v_caller_profile.facility_id);
  END IF;

  IF v_target_facility_id IS NULL OR NOT EXISTS (
    SELECT 1
      FROM public.facilities f
     WHERE f.id = v_target_facility_id
       AND f.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Active target facility not found.'
      USING errcode = 'P0001';
  END IF;

  IF p_threshold IS NULL OR p_threshold < 0 THEN
    RAISE EXCEPTION 'Threshold must be zero or higher.'
      USING errcode = '22023';
  END IF;

  INSERT INTO public.facility_medicine_thresholds AS fmt (
    facility_id,
    medicine_id,
    threshold,
    is_custom,
    updated_at
  )
  VALUES (
    v_target_facility_id,
    p_medicine_id,
    p_threshold,
    true,
    pg_catalog.now()
  )
  ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold DO UPDATE
  SET threshold = EXCLUDED.threshold,
      is_custom = true,
      updated_at = EXCLUDED.updated_at
  RETURNING fmt.id INTO v_fmt_id;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (
    auth.uid(),
    'Update Threshold',
    'Inventory',
    'Updated inventory threshold to ' || p_threshold || ' for medicine ' || p_medicine_id || ' at facility ' || v_target_facility_id
  );

  RETURN QUERY
  SELECT
    fmt.id,
    fmt.medicine_id,
    fmt.facility_id,
    fmt.threshold
  FROM public.facility_medicine_thresholds fmt
  WHERE fmt.id = v_fmt_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_inventory_batch(p_inventory_id uuid, p_supplier_id uuid, p_quantity integer, p_threshold integer, p_batch_number text, p_date_received date, p_expiration_date date, p_po_number text DEFAULT NULL::text, p_unit_cost numeric DEFAULT NULL::numeric, p_brand_name text DEFAULT NULL::text, p_supplier_name text DEFAULT NULL::text, p_supplier_address text DEFAULT NULL::text, p_supplier_contact text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller_id uuid;
  v_existing public.inventory%rowtype;
BEGIN
  SELECT p.id
    INTO v_caller_id
    FROM public.profiles p
    JOIN public.facilities f ON f.id = p.facility_id
   WHERE p.id = auth.uid()
     AND p.role IN ('PHARMA_I', 'PHARMA_II')
     AND p.status = 'ACTIVE'
     AND f.status = 'ACTIVE'
     AND f.facility_type = 'CHO';

  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Only active CHO pharmacy staff can update inventory batches.'
      USING errcode = '42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 0 THEN
    RAISE EXCEPTION 'Quantity must be zero or higher.'
      USING errcode = '22023';
  END IF;

  IF p_threshold IS NOT NULL AND p_threshold < 0 THEN
    RAISE EXCEPTION 'Threshold must be zero or higher.'
      USING errcode = '22023';
  END IF;

  IF nullif(btrim(coalesce(p_batch_number, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Batch number is required.'
      USING errcode = '22023';
  END IF;

  IF p_date_received IS NULL OR p_expiration_date IS NULL THEN
    RAISE EXCEPTION 'Date received and expiration date are required.'
      USING errcode = '22023';
  END IF;

  IF p_expiration_date <= p_date_received THEN
    RAISE EXCEPTION 'Expiration date must be later than date received.'
      USING errcode = '22023';
  END IF;

  SELECT *
    INTO v_existing
    FROM public.inventory i
   WHERE i.id = p_inventory_id
   FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'Inventory batch not found.'
      USING errcode = 'P0001';
  END IF;

  IF p_threshold IS NOT NULL THEN
    INSERT INTO public.facility_medicine_thresholds (facility_id, medicine_id, threshold, is_custom, updated_at)
    VALUES (v_existing.facility_id, v_existing.medicine_id, p_threshold, true, NOW())
    ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold
    DO UPDATE SET
      threshold = EXCLUDED.threshold,
      is_custom = true,
      updated_at = NOW();
  END IF;

  UPDATE public.inventory
     SET quantity = p_quantity,
         batch_number = upper(btrim(p_batch_number)),
         date_received = p_date_received,
         expiration_date = p_expiration_date,
         po_number = coalesce(p_po_number, po_number),
         unit_cost = coalesce(p_unit_cost, unit_cost),
         brand_name = coalesce(p_brand_name, brand_name),
         supplier_name = coalesce(p_supplier_name, supplier_name),
         supplier_address = coalesce(p_supplier_address, supplier_address),
         supplier_contact = coalesce(p_supplier_contact, supplier_contact),
         updated_at = now()
   WHERE id = p_inventory_id;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (
    v_caller_id,
    'Stock Updated',
    'Inventory',
    'Updated inventory batch ' || upper(btrim(p_batch_number))
      || ': ' || p_quantity || ' units.'
  );

  RETURN p_inventory_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_inventory_batch_delta(p_inventory_id uuid, p_supplier_id uuid, p_quantity integer, p_threshold integer, p_batch_number text, p_date_received date, p_expiration_date date, p_po_number text DEFAULT NULL::text, p_unit_cost numeric DEFAULT NULL::numeric, p_brand_name text DEFAULT NULL::text, p_supplier_name text DEFAULT NULL::text, p_supplier_address text DEFAULT NULL::text, p_supplier_contact text DEFAULT NULL::text, p_original_quantity integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_existing public.inventory%ROWTYPE;
    v_delta integer;
    v_next_quantity integer;
BEGIN
    SELECT p.id
      INTO v_caller_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE'
       AND f.facility_type = 'CHO';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Only active CHO pharmacy staff can update inventory batches.'
            USING errcode = '42501';
    END IF;

    IF p_quantity IS NULL OR p_quantity < 0 THEN
        RAISE EXCEPTION 'Quantity must be zero or higher.'
            USING errcode = '22023';
    END IF;

    IF p_threshold IS NOT NULL AND p_threshold < 0 THEN
        RAISE EXCEPTION 'Threshold must be zero or higher.'
            USING errcode = '22023';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(p_batch_number, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Batch number is required.'
            USING errcode = '22023';
    END IF;

    IF p_date_received IS NULL OR p_expiration_date IS NULL THEN
        RAISE EXCEPTION 'Date received and expiration date are required.'
            USING errcode = '22023';
    END IF;

    IF p_expiration_date <= p_date_received THEN
        RAISE EXCEPTION 'Expiration date must be later than date received.'
            USING errcode = '22023';
    END IF;

    SELECT *
      INTO v_existing
      FROM public.inventory i
     WHERE i.id = p_inventory_id
     FOR UPDATE;

    IF v_existing.id IS NULL THEN
        RAISE EXCEPTION 'Inventory batch not found.'
            USING errcode = 'P0001';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(v_existing.facility_id::text || ':' || v_existing.medicine_id::text, 0)
    );

    IF p_original_quantity IS NOT NULL THEN
        v_delta := p_quantity - p_original_quantity;
        v_next_quantity := v_existing.quantity + v_delta;
        IF v_next_quantity < 0 THEN
            RAISE EXCEPTION 'Stock adjustment (% units) would reduce current batch quantity (% units) below zero.',
                v_delta, v_existing.quantity
                USING errcode = '22003';
        END IF;
    ELSE
        v_next_quantity := p_quantity;
    END IF;

    IF p_threshold IS NOT NULL THEN
        INSERT INTO public.facility_medicine_thresholds (facility_id, medicine_id, threshold, is_custom, updated_at)
        VALUES (v_existing.facility_id, v_existing.medicine_id, p_threshold, true, pg_catalog.now())
        ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold
        DO UPDATE SET
            threshold = EXCLUDED.threshold,
            is_custom = true,
            updated_at = pg_catalog.now();
    END IF;

    UPDATE public.inventory
       SET quantity = v_next_quantity,
           batch_number = pg_catalog.upper(pg_catalog.btrim(p_batch_number)),
           date_received = p_date_received,
           expiration_date = p_expiration_date,
           po_number = CASE WHEN p_po_number = '' THEN NULL ELSE COALESCE(p_po_number, po_number) END,
           unit_cost = CASE WHEN p_unit_cost IS NOT NULL AND p_unit_cost < 0 THEN NULL ELSE COALESCE(p_unit_cost, unit_cost) END,
           brand_name = CASE WHEN p_brand_name = '' THEN NULL ELSE COALESCE(p_brand_name, brand_name) END,
           supplier_name = CASE WHEN p_supplier_name = '' THEN NULL ELSE COALESCE(p_supplier_name, supplier_name) END,
           supplier_address = CASE WHEN p_supplier_address = '' THEN NULL ELSE COALESCE(p_supplier_address, supplier_address) END,
           supplier_contact = CASE WHEN p_supplier_contact = '' THEN NULL ELSE COALESCE(p_supplier_contact, supplier_contact) END,
           updated_at = pg_catalog.now()
     WHERE id = p_inventory_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Stock Updated',
        'Inventory',
        'Updated inventory batch ' || pg_catalog.upper(pg_catalog.btrim(p_batch_number))
            || ': ' || v_next_quantity || ' units.'
    );

    RETURN p_inventory_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_own_profile_avatar(p_avatar_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    UPDATE public.profiles
       SET avatar_url = NULLIF(pg_catalog.btrim(COALESCE(p_avatar_url, '')), ''),
           updated_at = pg_catalog.now()
     WHERE id = (SELECT auth.uid())
       AND status = 'ACTIVE';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active profile not found';
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        (SELECT auth.uid()),
        'Profile Photo Updated',
        'User Account',
        'User updated their profile photo.'
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_own_profile_contact(p_first_name text, p_last_name text, p_email text DEFAULT NULL::text, p_phone_number text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_profile public.profiles%ROWTYPE;
    v_auth_email text;
    v_auth_phone text;
    v_auth_phone_digits text;
    v_auth_phone_local text;
    v_next_first_name text := pg_catalog.btrim(p_first_name);
    v_next_last_name text := pg_catalog.btrim(p_last_name);
    v_next_email text := NULLIF(pg_catalog.btrim(COALESCE(p_email, '')), '');
    v_next_phone_number text := NULLIF(pg_catalog.btrim(COALESCE(p_phone_number, '')), '');
    v_next_phone_digits text;
    v_next_phone_local text;
    v_details text[] := ARRAY[]::text[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    IF NULLIF(v_next_first_name, '') IS NULL THEN
        RAISE EXCEPTION 'First name is required';
    END IF;

    IF NULLIF(v_next_last_name, '') IS NULL THEN
        RAISE EXCEPTION 'Last name is required';
    END IF;

    SELECT email, phone
      INTO v_auth_email, v_auth_phone
      FROM auth.users
     WHERE id = auth.uid();

    v_auth_phone_digits := pg_catalog.regexp_replace(COALESCE(v_auth_phone, ''), '[^0-9]', '', 'g');
    v_auth_phone_local := CASE
        WHEN v_auth_phone_digits ~ '^63[0-9]{10}$' THEN '0' || pg_catalog.substr(v_auth_phone_digits, 3)
        WHEN v_auth_phone_digits ~ '^09[0-9]{9}$' THEN v_auth_phone_digits
        ELSE NULL
    END;

    v_next_phone_digits := pg_catalog.regexp_replace(COALESCE(v_next_phone_number, ''), '[^0-9]', '', 'g');
    v_next_phone_local := CASE
        WHEN v_next_phone_digits = '' THEN NULL
        WHEN v_next_phone_digits ~ '^63[0-9]{10}$' THEN '0' || pg_catalog.substr(v_next_phone_digits, 3)
        WHEN v_next_phone_digits ~ '^09[0-9]{9}$' THEN v_next_phone_digits
        ELSE NULL
    END;

    IF v_next_phone_number IS NOT NULL AND v_next_phone_local IS NULL THEN
        RAISE EXCEPTION 'Phone number must use 09XXXXXXXXX format';
    END IF;

    SELECT *
      INTO v_profile
      FROM public.profiles
     WHERE id = auth.uid()
       AND status = 'ACTIVE'
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'An active profile is required to update contact details';
    END IF;

    IF v_profile.email IS DISTINCT FROM v_next_email THEN
        IF v_next_email IS NULL THEN
            IF v_auth_email IS NOT NULL THEN
                RAISE EXCEPTION 'Remove Gmail login through Supabase Auth before clearing the profile email';
            END IF;
        ELSIF pg_catalog.lower(v_next_email) IS DISTINCT FROM pg_catalog.lower(COALESCE(v_auth_email, '')) THEN
            RAISE EXCEPTION 'Email updates require a verified Supabase Auth email';
        END IF;

        v_details := pg_catalog.array_append(
            v_details,
            'Gmail changed from "' || COALESCE(v_profile.email, 'Not connected') || '" to "' || COALESCE(v_next_email, 'Not connected') || '"'
        );
    END IF;

    IF COALESCE(v_profile.phone_number, '') IS DISTINCT FROM COALESCE(v_next_phone_local, '') THEN
        IF v_next_phone_local IS NULL THEN
            IF v_auth_phone_local IS NOT NULL THEN
                RAISE EXCEPTION 'Remove phone login through Supabase Auth before clearing the profile phone number';
            END IF;
        ELSIF v_next_phone_local IS DISTINCT FROM v_auth_phone_local THEN
            RAISE EXCEPTION 'Phone updates require verified Supabase Auth phone login';
        END IF;

        v_details := pg_catalog.array_append(
            v_details,
            'Phone number changed from "' || COALESCE(v_profile.phone_number, 'Not connected') || '" to "' || COALESCE(v_next_phone_local, 'Not connected') || '"'
        );
    END IF;

    IF v_profile.first_name IS DISTINCT FROM v_next_first_name THEN
        v_details := pg_catalog.array_append(v_details, 'First name changed from "' || COALESCE(v_profile.first_name, '') || '" to "' || v_next_first_name || '"');
    END IF;

    IF v_profile.last_name IS DISTINCT FROM v_next_last_name THEN
        v_details := pg_catalog.array_append(v_details, 'Last name changed from "' || COALESCE(v_profile.last_name, '') || '" to "' || v_next_last_name || '"');
    END IF;

    UPDATE public.profiles
       SET first_name = v_next_first_name,
           last_name = v_next_last_name,
           email = v_next_email,
           phone_number = v_next_phone_local,
           updated_at = pg_catalog.now()
     WHERE id = auth.uid();

    IF COALESCE(pg_catalog.array_length(v_details, 1), 0) > 0 THEN
        INSERT INTO public.activity_logs (user_id, action, module, details)
        VALUES (auth.uid(), 'Profile Updated', 'User Account', pg_catalog.array_to_string(v_details, '; '));
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.validate_other_program_date()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_today date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
begin
  if new.status = 'UPCOMING' and new.started_at is null and new.program_date < v_today then
    if tg_op = 'INSERT' or old.program_date is distinct from new.program_date then
      raise exception 'Upcoming program date cannot be before the current date.' using errcode = '22023';
    end if;
  end if;

  if (new.status = 'ONGOING' or (new.status = 'UPCOMING' and new.started_at is not null))
     and (tg_op = 'INSERT' or (old.status is distinct from 'ONGOING' and old.started_at is null)) then
    if new.program_date > v_today then
      raise exception 'Scheduled date has not arrived yet. Reschedule the program to today before marking it as in progress.' using errcode = '22023';
    end if;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.void_dispensing_transaction(p_transaction_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_voider_name text;
    v_first_id uuid;
BEGIN
    IF NOT public.is_pharma_ii() THEN
        RAISE EXCEPTION 'Only Pharmacist II can void dispensing transactions.'
            USING errcode = '42501';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'A void reason is required.'
            USING errcode = '22023';
    END IF;

    SELECT md.id
      INTO v_first_id
      FROM public.medicine_dispensing md
     WHERE md.dispensing_transaction_id = p_transaction_id
     ORDER BY md.id
     FOR UPDATE
     LIMIT 1;

    IF v_first_id IS NULL THEN
        RAISE EXCEPTION 'Dispensing transaction not found.'
            USING errcode = 'P0001';
    END IF;

    PERFORM md.id
      FROM public.medicine_dispensing md
     WHERE md.dispensing_transaction_id = p_transaction_id
     ORDER BY md.id
     FOR UPDATE;

    IF EXISTS (
        SELECT 1
          FROM public.medicine_dispensing md
         WHERE md.dispensing_transaction_id = p_transaction_id
           AND md.voided_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'This transaction has already been voided.'
            USING errcode = 'P0001';
    END IF;

    PERFORM sda.id
      FROM public.stock_deficit_audits sda
     WHERE sda.dispensing_transaction_id = p_transaction_id
     ORDER BY sda.id
     FOR UPDATE;

    WITH deficit_by_dispensing AS (
        SELECT
            sda.dispensing_id,
            COALESCE(SUM(sda.deficit_quantity), 0)::integer AS unrecovered_deficit
          FROM public.stock_deficit_audits sda
         WHERE sda.dispensing_transaction_id = p_transaction_id
           AND sda.status IN ('PENDING_RECONCILIATION', 'RECONCILED')
         GROUP BY sda.dispensing_id
    ),
    voidable_rows AS (
        SELECT
            md.inventory_id,
            SUM(GREATEST(0, md.quantity - COALESCE(dbd.unrecovered_deficit, 0)))::integer AS restore_qty
          FROM public.medicine_dispensing md
          LEFT JOIN deficit_by_dispensing dbd ON dbd.dispensing_id = md.id
         WHERE md.dispensing_transaction_id = p_transaction_id
           AND md.voided_at IS NULL
           AND md.inventory_id IS NOT NULL
         GROUP BY md.inventory_id
        HAVING SUM(GREATEST(0, md.quantity - COALESCE(dbd.unrecovered_deficit, 0))) > 0
    )
    UPDATE public.inventory i
       SET quantity = i.quantity + vr.restore_qty,
           status = CASE WHEN COALESCE(i.status, 'ACTIVE') = 'DISPOSED' AND vr.restore_qty > 0 THEN 'ACTIVE' ELSE i.status END,
           updated_at = pg_catalog.now()
      FROM voidable_rows vr
     WHERE i.id = vr.inventory_id;

    UPDATE public.stock_deficit_audits
       SET status = 'VOIDED',
           notes = CASE
               WHEN COALESCE(notes, '') = '' THEN 'Voided with dispensing transaction: ' || pg_catalog.btrim(p_reason)
               ELSE notes || E'\nVoided with dispensing transaction: ' || pg_catalog.btrim(p_reason)
           END,
           updated_at = pg_catalog.now()
     WHERE dispensing_transaction_id = p_transaction_id
       AND status IN ('PENDING_RECONCILIATION', 'RECONCILED');

    UPDATE public.medicine_dispensing md
       SET voided_by = auth.uid(),
           voided_at = pg_catalog.now(),
           void_reason = pg_catalog.btrim(p_reason)
     WHERE md.dispensing_transaction_id = p_transaction_id;

    SELECT pg_catalog.concat_ws(' ', p.first_name, p.last_name)
      INTO v_voider_name
      FROM public.profiles p
     WHERE p.id = auth.uid();

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        auth.uid(),
        'Dispensing Voided',
        'Dispensing',
        'Voided dispensing transaction '
            || pg_catalog.upper(pg_catalog.substr(p_transaction_id::text, 1, 8))
            || '. Stock restored. Reason: '
            || pg_catalog.btrim(p_reason)
    );

    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        'Dispensing Transaction Voided',
        'Walk-in transaction ' || pg_catalog.upper(pg_catalog.substr(p_transaction_id::text, 1, 8))
            || ' was voided by ' || COALESCE(v_voider_name, 'an administrator')
            || ' and the deducted stock was returned to inventory.'
      FROM public.profiles p
     WHERE p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE';
END;
$function$;

-- 7. VIEWS
CREATE OR REPLACE VIEW public.low_stock_view AS
SELECT f.id AS facility_id,
    f.facility_name,
    m.id AS medicine_id,
    m.generic_name,
    m.dosage,
    m.unit_of_measure,
    (COALESCE(sum(i.quantity) FILTER (WHERE ((COALESCE(i.status, 'ACTIVE'::text) = 'ACTIVE'::text) AND ((i.expiration_date IS NULL) OR (i.expiration_date > CURRENT_DATE)))), (0)::bigint))::integer AS total_quantity,
    fmt.threshold AS reorder_threshold,
    (count(i.id) FILTER (WHERE ((COALESCE(i.status, 'ACTIVE'::text) = 'ACTIVE'::text) AND ((i.expiration_date IS NULL) OR (i.expiration_date > CURRENT_DATE)))))::integer AS active_batches_count
   FROM (((facility_medicine_thresholds fmt
     JOIN facilities f ON ((f.id = fmt.facility_id)))
     JOIN medicines m ON ((m.id = fmt.medicine_id)))
     LEFT JOIN inventory i ON (((i.facility_id = fmt.facility_id) AND (i.medicine_id = fmt.medicine_id))))
  GROUP BY f.id, f.facility_name, m.id, m.generic_name, m.dosage, m.unit_of_measure, fmt.threshold
 HAVING (COALESCE(sum(i.quantity) FILTER (WHERE ((COALESCE(i.status, 'ACTIVE'::text) = 'ACTIVE'::text) AND ((i.expiration_date IS NULL) OR (i.expiration_date > CURRENT_DATE)))), (0)::bigint) <= fmt.threshold);

CREATE OR REPLACE VIEW public.monthly_dispensing_summary AS
SELECT facility_id,
    medicine_id,
    month,
    (sum(total_dispensed))::bigint AS total_dispensed
   FROM ( SELECT md.facility_id,
            md.medicine_id,
            (date_trunc('month'::text, md.dispense_date))::date AS month,
            sum(md.quantity) AS total_dispensed
           FROM medicine_dispensing md
          WHERE ((COALESCE(md.record_type, 'LIVE_DISPENSING'::text) <> 'HISTORY_ONLY'::text) AND (md.voided_at IS NULL))
          GROUP BY md.facility_id, md.medicine_id, ((date_trunc('month'::text, md.dispense_date))::date)
        UNION ALL
         SELECT hb.facility_id,
            hb.medicine_id,
            hb.month,
            (hb.total_dispensed)::bigint AS total_dispensed
           FROM historical_dispensing_baselines hb) combined
  GROUP BY facility_id, medicine_id, month;

CREATE OR REPLACE VIEW public.patient_medicine_records AS
SELECT id,
    patient_id,
    id AS medicine_dispensing_id,
    medicine_id,
    quantity AS medicine_quantity,
    prescribed_by AS remarks,
    dispensed_by,
    dispense_date AS date_stamp
   FROM medicine_dispensing
  WHERE (voided_at IS NULL);

-- 8. ROW LEVEL SECURITY
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_items_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispensing_idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_medicine_thresholds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecasting ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historical_dispensing_baselines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_dispensing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_request_fulfillments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.other_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_deficit_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pharma_ii_insert_logs" ON public.activity_logs;
CREATE POLICY "pharma_ii_insert_logs" ON public.activity_logs AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (is_pharma_ii());
DROP POLICY IF EXISTS "role_scoped_view_logs" ON public.activity_logs;
CREATE POLICY "role_scoped_view_logs" ON public.activity_logs AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_ii() OR (is_pharma_i() AND ((user_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM profiles log_profile
  WHERE ((log_profile.id = activity_logs.user_id) AND (log_profile.role = 'BHW'::user_role)))))) OR (is_bhw() AND (user_id = ( SELECT auth.uid() AS uid)))));
DROP POLICY IF EXISTS "Allow authenticated read deleted_items_log" ON public.deleted_items_log;
CREATE POLICY "Allow authenticated read deleted_items_log" ON public.deleted_items_log AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND (((facility_id IS NULL) AND (table_name = ANY (ARRAY['medicines'::text, 'facilities'::text]))) OR (facility_id = get_user_facility())))));
DROP POLICY IF EXISTS "bhw_can_view_own_facility" ON public.facilities;
CREATE POLICY "bhw_can_view_own_facility" ON public.facilities AS PERMISSIVE FOR SELECT TO authenticated USING ((id = get_user_facility()));
DROP POLICY IF EXISTS "pharma_ii_manage_facilities" ON public.facilities;
CREATE POLICY "pharma_ii_manage_facilities" ON public.facilities AS PERMISSIVE FOR ALL TO authenticated USING (is_pharma_ii()) WITH CHECK (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_staff_can_view_facilities" ON public.facilities;
CREATE POLICY "pharma_staff_can_view_facilities" ON public.facilities AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "registration_can_view_active_facilities" ON public.facilities;
CREATE POLICY "registration_can_view_active_facilities" ON public.facilities AS PERMISSIVE FOR SELECT TO anon, authenticated USING ((status = 'ACTIVE'::facility_status));
DROP POLICY IF EXISTS "Allow read facility_medicine_thresholds for authenticated users" ON public.facility_medicine_thresholds;
CREATE POLICY "Allow read facility_medicine_thresholds for authenticated users" ON public.facility_medicine_thresholds AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND is_same_facility(facility_id))));
DROP POLICY IF EXISTS "Allow write facility_medicine_thresholds for authorized staff" ON public.facility_medicine_thresholds;
CREATE POLICY "Allow write facility_medicine_thresholds for authorized staff" ON public.facility_medicine_thresholds AS PERMISSIVE FOR ALL TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND is_same_facility(facility_id)))) WITH CHECK ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND is_same_facility(facility_id))));
DROP POLICY IF EXISTS "bhw_view_own_forecasts" ON public.forecasting;
CREATE POLICY "bhw_view_own_forecasts" ON public.forecasting AS PERMISSIVE FOR SELECT TO authenticated USING ((facility_id = get_user_facility()));
DROP POLICY IF EXISTS "pharma_staff_manage_forecasts" ON public.forecasting;
CREATE POLICY "pharma_staff_manage_forecasts" ON public.forecasting AS PERMISSIVE FOR ALL TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_staff_view_forecasts" ON public.forecasting;
CREATE POLICY "pharma_staff_view_forecasts" ON public.forecasting AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "historical_baselines_delete_for_cho" ON public.historical_dispensing_baselines;
CREATE POLICY "historical_baselines_delete_for_cho" ON public.historical_dispensing_baselines AS PERMISSIVE FOR DELETE TO authenticated USING ((( SELECT is_pharma_i() AS is_pharma_i) OR ( SELECT is_pharma_ii() AS is_pharma_ii)));
DROP POLICY IF EXISTS "historical_baselines_insert_for_cho" ON public.historical_dispensing_baselines;
CREATE POLICY "historical_baselines_insert_for_cho" ON public.historical_dispensing_baselines AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((( SELECT is_pharma_i() AS is_pharma_i) OR ( SELECT is_pharma_ii() AS is_pharma_ii)));
DROP POLICY IF EXISTS "historical_baselines_select_for_roles" ON public.historical_dispensing_baselines;
CREATE POLICY "historical_baselines_select_for_roles" ON public.historical_dispensing_baselines AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT is_pharma_i() AS is_pharma_i) OR ( SELECT is_pharma_ii() AS is_pharma_ii) OR (( SELECT is_bhw() AS is_bhw) AND is_same_facility(facility_id))));
DROP POLICY IF EXISTS "historical_baselines_update_for_cho" ON public.historical_dispensing_baselines;
CREATE POLICY "historical_baselines_update_for_cho" ON public.historical_dispensing_baselines AS PERMISSIVE FOR UPDATE TO authenticated USING ((( SELECT is_pharma_i() AS is_pharma_i) OR ( SELECT is_pharma_ii() AS is_pharma_ii))) WITH CHECK ((( SELECT is_pharma_i() AS is_pharma_i) OR ( SELECT is_pharma_ii() AS is_pharma_ii)));
DROP POLICY IF EXISTS "bhw_view_own_inventory" ON public.inventory;
CREATE POLICY "bhw_view_own_inventory" ON public.inventory AS PERMISSIVE FOR SELECT TO authenticated USING ((facility_id = get_user_facility()));
DROP POLICY IF EXISTS "pharma_i_insert_inventory" ON public.inventory;
CREATE POLICY "pharma_i_insert_inventory" ON public.inventory AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_i_update_inventory" ON public.inventory;
CREATE POLICY "pharma_i_update_inventory" ON public.inventory AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_ii_delete_inventory" ON public.inventory;
CREATE POLICY "pharma_ii_delete_inventory" ON public.inventory AS PERMISSIVE FOR DELETE TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_staff_view_inventory" ON public.inventory;
CREATE POLICY "pharma_staff_view_inventory" ON public.inventory AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "bhw_insert_dispensing" ON public.medicine_dispensing;
CREATE POLICY "bhw_insert_dispensing" ON public.medicine_dispensing AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "bhw_update_dispensing" ON public.medicine_dispensing;
CREATE POLICY "bhw_update_dispensing" ON public.medicine_dispensing AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_bhw() AND (facility_id = get_user_facility()) AND (voided_at IS NULL))) WITH CHECK ((is_bhw() AND (facility_id = get_user_facility()) AND (voided_at IS NULL)));
DROP POLICY IF EXISTS "bhw_view_own_dispensing" ON public.medicine_dispensing;
CREATE POLICY "bhw_view_own_dispensing" ON public.medicine_dispensing AS PERMISSIVE FOR SELECT TO authenticated USING (((facility_id = get_user_facility()) OR (EXISTS ( SELECT 1
   FROM patients p
  WHERE ((p.id = medicine_dispensing.patient_id) AND (p.facility_id = get_user_facility()))))));
DROP POLICY IF EXISTS "pharma_ii_delete_dispensing" ON public.medicine_dispensing;
CREATE POLICY "pharma_ii_delete_dispensing" ON public.medicine_dispensing AS PERMISSIVE FOR DELETE TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_staff_update_dispensing" ON public.medicine_dispensing;
CREATE POLICY "pharma_staff_update_dispensing" ON public.medicine_dispensing AS PERMISSIVE FOR UPDATE TO authenticated USING (((is_pharma_i() OR is_pharma_ii()) AND (voided_at IS NULL))) WITH CHECK (((is_pharma_i() OR is_pharma_ii()) AND (voided_at IS NULL)));
DROP POLICY IF EXISTS "pharma_staff_view_dispensing" ON public.medicine_dispensing;
CREATE POLICY "pharma_staff_view_dispensing" ON public.medicine_dispensing AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "view_request_fulfillments" ON public.medicine_request_fulfillments;
CREATE POLICY "view_request_fulfillments" ON public.medicine_request_fulfillments AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR (EXISTS ( SELECT 1
   FROM medicine_requests r
  WHERE ((r.id = medicine_request_fulfillments.request_id) AND (r.facility_id = get_user_facility()))))));
DROP POLICY IF EXISTS "create_request_items" ON public.medicine_request_items;
CREATE POLICY "create_request_items" ON public.medicine_request_items AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM medicine_requests mr
  WHERE ((mr.id = medicine_request_items.request_id) AND (mr.status = 'PENDING'::request_status) AND (is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND (mr.requested_by = ( SELECT auth.uid() AS uid)) AND (mr.facility_id = get_user_facility())))))));
DROP POLICY IF EXISTS "delete_request_items" ON public.medicine_request_items;
CREATE POLICY "delete_request_items" ON public.medicine_request_items AS PERMISSIVE FOR DELETE TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "update_request_items" ON public.medicine_request_items;
CREATE POLICY "update_request_items" ON public.medicine_request_items AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "view_request_items" ON public.medicine_request_items;
CREATE POLICY "view_request_items" ON public.medicine_request_items AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM medicine_requests mr
  WHERE ((mr.id = medicine_request_items.request_id) AND ((mr.facility_id = get_user_facility()) OR is_pharma_i() OR is_pharma_ii())))));
DROP POLICY IF EXISTS "bhw_create_requests" ON public.medicine_requests;
CREATE POLICY "bhw_create_requests" ON public.medicine_requests AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_bhw() AND (requested_by = ( SELECT auth.uid() AS uid)) AND (facility_id = get_user_facility()) AND (status = 'PENDING'::request_status) AND (approved_by IS NULL) AND (approved_at IS NULL)));
DROP POLICY IF EXISTS "bhw_view_own_facility_requests" ON public.medicine_requests;
CREATE POLICY "bhw_view_own_facility_requests" ON public.medicine_requests AS PERMISSIVE FOR SELECT TO authenticated USING ((facility_id = get_user_facility()));
DROP POLICY IF EXISTS "pharma_ii_delete_requests" ON public.medicine_requests;
CREATE POLICY "pharma_ii_delete_requests" ON public.medicine_requests AS PERMISSIVE FOR DELETE TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_staff_update_requests" ON public.medicine_requests;
CREATE POLICY "pharma_staff_update_requests" ON public.medicine_requests AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_staff_view_requests" ON public.medicine_requests;
CREATE POLICY "pharma_staff_view_requests" ON public.medicine_requests AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_ii_delete_medicines" ON public.medicines;
CREATE POLICY "pharma_ii_delete_medicines" ON public.medicines AS PERMISSIVE FOR DELETE TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_staff_insert_medicines" ON public.medicines;
CREATE POLICY "pharma_staff_insert_medicines" ON public.medicines AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_staff_update_medicines" ON public.medicines;
CREATE POLICY "pharma_staff_update_medicines" ON public.medicines AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_staff_view_medicines" ON public.medicines;
CREATE POLICY "pharma_staff_view_medicines" ON public.medicines AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR is_bhw()));
DROP POLICY IF EXISTS "pharma_ii_can_insert_notifications" ON public.notifications;
CREATE POLICY "pharma_ii_can_insert_notifications" ON public.notifications AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (is_pharma_ii());
DROP POLICY IF EXISTS "users_can_update_own_notifications" ON public.notifications;
CREATE POLICY "users_can_update_own_notifications" ON public.notifications AS PERMISSIVE FOR UPDATE TO authenticated USING ((user_id = get_current_profile_id())) WITH CHECK ((user_id = get_current_profile_id()));
DROP POLICY IF EXISTS "users_can_view_own_notifications" ON public.notifications;
CREATE POLICY "users_can_view_own_notifications" ON public.notifications AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = get_current_profile_id()));
DROP POLICY IF EXISTS "manage_programs" ON public.other_programs;
CREATE POLICY "manage_programs" ON public.other_programs AS PERMISSIVE FOR ALL TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "view_programs" ON public.other_programs;
CREATE POLICY "view_programs" ON public.other_programs AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR is_bhw()));
DROP POLICY IF EXISTS "bhw_insert_patients" ON public.patients;
CREATE POLICY "bhw_insert_patients" ON public.patients AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_bhw() AND (facility_id = get_user_facility())));
DROP POLICY IF EXISTS "bhw_update_patients" ON public.patients;
CREATE POLICY "bhw_update_patients" ON public.patients AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_bhw() AND (facility_id = get_user_facility()))) WITH CHECK ((is_bhw() AND (facility_id = get_user_facility())));
DROP POLICY IF EXISTS "bhw_view_own_patients" ON public.patients;
CREATE POLICY "bhw_view_own_patients" ON public.patients AS PERMISSIVE FOR SELECT TO authenticated USING ((facility_id = get_user_facility()));
DROP POLICY IF EXISTS "pharma_ii_delete_patients" ON public.patients;
CREATE POLICY "pharma_ii_delete_patients" ON public.patients AS PERMISSIVE FOR DELETE TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_staff_insert_patients" ON public.patients;
CREATE POLICY "pharma_staff_insert_patients" ON public.patients AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_pharma_ii() OR is_pharma_i()));
DROP POLICY IF EXISTS "pharma_staff_update_patients" ON public.patients;
CREATE POLICY "pharma_staff_update_patients" ON public.patients AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "pharma_staff_view_patients" ON public.patients;
CREATE POLICY "pharma_staff_view_patients" ON public.patients AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "bhw_view_patient_history_dispensers" ON public.profiles;
CREATE POLICY "bhw_view_patient_history_dispensers" ON public.profiles AS PERMISSIVE FOR SELECT TO authenticated USING (((id = get_current_profile_id()) OR (EXISTS ( SELECT 1
   FROM (medicine_dispensing md
     JOIN patients p ON ((p.id = md.patient_id)))
  WHERE ((md.dispensed_by = profiles.id) AND (p.facility_id = get_user_facility()))))));
DROP POLICY IF EXISTS "pharma_ii_can_update_profiles" ON public.profiles;
CREATE POLICY "pharma_ii_can_update_profiles" ON public.profiles AS PERMISSIVE FOR UPDATE TO authenticated USING (is_pharma_ii()) WITH CHECK (is_pharma_ii());
DROP POLICY IF EXISTS "pharma_ii_can_view_all_profiles" ON public.profiles;
CREATE POLICY "pharma_ii_can_view_all_profiles" ON public.profiles AS PERMISSIVE FOR SELECT TO authenticated USING (is_pharma_ii());
DROP POLICY IF EXISTS "users_can_complete_pending_profile" ON public.profiles;
CREATE POLICY "users_can_complete_pending_profile" ON public.profiles AS PERMISSIVE FOR UPDATE TO authenticated USING (((id = ( SELECT auth.uid() AS uid)) AND (status = 'PENDING'::profile_status) AND (email IS NOT NULL) AND (approved_by IS NULL) AND (approved_at IS NULL))) WITH CHECK (((id = ( SELECT auth.uid() AS uid)) AND (status = 'PENDING'::profile_status) AND (lower(email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))) AND (role = ANY (ARRAY['BHW'::user_role, 'PHARMA_I'::user_role])) AND (approved_by IS NULL) AND (approved_at IS NULL) AND ((phone_number IS NULL) OR (phone_number ~ '^09[0-9]{9}$'::text) OR (phone_number ~ '^\+639[0-9]{9}$'::text)) AND (EXISTS ( SELECT 1
   FROM facilities f
  WHERE ((f.id = profiles.facility_id) AND (f.status = 'ACTIVE'::facility_status))))));
DROP POLICY IF EXISTS "users_can_insert_own_profile" ON public.profiles;
CREATE POLICY "users_can_insert_own_profile" ON public.profiles AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((id = ( SELECT auth.uid() AS uid)) AND (status = 'PENDING'::profile_status) AND (role = ANY (ARRAY['BHW'::user_role, 'PHARMA_I'::user_role])) AND (approved_by IS NULL) AND (approved_at IS NULL)));
DROP POLICY IF EXISTS "users_can_view_own_profile" ON public.profiles;
CREATE POLICY "users_can_view_own_profile" ON public.profiles AS PERMISSIVE FOR SELECT TO authenticated USING ((id = get_current_profile_id()));
DROP POLICY IF EXISTS "manage_program_medicines" ON public.program_medicines;
CREATE POLICY "manage_program_medicines" ON public.program_medicines AS PERMISSIVE FOR ALL TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "view_program_medicines" ON public.program_medicines;
CREATE POLICY "view_program_medicines" ON public.program_medicines AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR is_bhw()));
DROP POLICY IF EXISTS "Pharma review stock deficit audits" ON public.stock_deficit_audits;
CREATE POLICY "Pharma review stock deficit audits" ON public.stock_deficit_audits AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "Staff read stock deficit audits" ON public.stock_deficit_audits;
CREATE POLICY "Staff read stock deficit audits" ON public.stock_deficit_audits AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND (facility_id = get_user_facility()))));
DROP POLICY IF EXISTS "stock_returns_delete_for_pharma" ON public.stock_returns;
CREATE POLICY "stock_returns_delete_for_pharma" ON public.stock_returns AS PERMISSIVE FOR DELETE TO authenticated USING ((is_pharma_i() OR is_pharma_ii()));
DROP POLICY IF EXISTS "stock_returns_insert_for_roles" ON public.stock_returns;
CREATE POLICY "stock_returns_insert_for_roles" ON public.stock_returns AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND is_same_facility(facility_id) AND (status = 'PENDING'::text) AND ((submitted_by_id IS NULL) OR (submitted_by_id = ( SELECT auth.uid() AS uid))) AND (confirmed_by_id IS NULL) AND (confirmed_at IS NULL))));
DROP POLICY IF EXISTS "stock_returns_select_for_roles" ON public.stock_returns;
CREATE POLICY "stock_returns_select_for_roles" ON public.stock_returns AS PERMISSIVE FOR SELECT TO authenticated USING ((is_pharma_i() OR is_pharma_ii() OR (is_bhw() AND is_same_facility(facility_id))));
DROP POLICY IF EXISTS "stock_returns_update_for_pharma" ON public.stock_returns;
CREATE POLICY "stock_returns_update_for_pharma" ON public.stock_returns AS PERMISSIVE FOR UPDATE TO authenticated USING ((is_pharma_i() OR is_pharma_ii())) WITH CHECK ((is_pharma_i() OR is_pharma_ii()));

-- 9. PUBLIC TRIGGERS
DROP TRIGGER IF EXISTS "audit_facilities_change" ON public.facilities;
CREATE TRIGGER audit_facilities_change AFTER INSERT OR DELETE OR UPDATE ON public.facilities FOR EACH ROW EXECUTE FUNCTION audit_direct_row_change();
DROP TRIGGER IF EXISTS "trg_facilities_deleted_item" ON public.facilities;
CREATE TRIGGER trg_facilities_deleted_item AFTER DELETE ON public.facilities FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "trg_facilities_set_updated_at" ON public.facilities;
CREATE TRIGGER trg_facilities_set_updated_at BEFORE UPDATE ON public.facilities FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();
DROP TRIGGER IF EXISTS "trg_fmt_deleted_item" ON public.facility_medicine_thresholds;
CREATE TRIGGER trg_fmt_deleted_item AFTER DELETE ON public.facility_medicine_thresholds FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "trg_threshold_low_critical_stock_notify" ON public.facility_medicine_thresholds;
CREATE TRIGGER trg_threshold_low_critical_stock_notify AFTER INSERT OR UPDATE OF threshold ON public.facility_medicine_thresholds FOR EACH ROW EXECUTE FUNCTION notify_on_threshold_stock_alert();
DROP TRIGGER IF EXISTS "trg_forecasting_set_updated_at" ON public.forecasting;
CREATE TRIGGER trg_forecasting_set_updated_at BEFORE UPDATE ON public.forecasting FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();
DROP TRIGGER IF EXISTS "trg_historical_dispensing_baselines_updated_at" ON public.historical_dispensing_baselines;
CREATE TRIGGER trg_historical_dispensing_baselines_updated_at BEFORE UPDATE ON public.historical_dispensing_baselines FOR EACH ROW EXECUTE FUNCTION handle_row_updated_at();
DROP TRIGGER IF EXISTS "audit_inventory_add_remove" ON public.inventory;
CREATE TRIGGER audit_inventory_add_remove AFTER INSERT OR DELETE ON public.inventory FOR EACH ROW EXECUTE FUNCTION audit_direct_row_change();
DROP TRIGGER IF EXISTS "trg_inventory_deleted_item" ON public.inventory;
CREATE TRIGGER trg_inventory_deleted_item AFTER DELETE ON public.inventory FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "trg_inventory_low_critical_stock_notify" ON public.inventory;
CREATE TRIGGER trg_inventory_low_critical_stock_notify AFTER INSERT OR UPDATE OF quantity, status, expiration_date, intake_type, facility_id, medicine_id ON public.inventory FOR EACH ROW EXECUTE FUNCTION notify_on_inventory_stock_alert();
DROP TRIGGER IF EXISTS "trg_prevent_delete_inventory" ON public.inventory;
CREATE TRIGGER trg_prevent_delete_inventory BEFORE DELETE ON public.inventory FOR EACH ROW EXECUTE FUNCTION prevent_transaction_deletion();
DROP TRIGGER IF EXISTS "trg_audit_medicine_dispensing_followup" ON public.medicine_dispensing;
CREATE TRIGGER trg_audit_medicine_dispensing_followup AFTER UPDATE OF follow_up_action, follow_up_date, referred_facility_id ON public.medicine_dispensing FOR EACH ROW EXECUTE FUNCTION audit_medicine_dispensing_followup_change();
DROP TRIGGER IF EXISTS "trg_enforce_medicine_dispensing_update_guard" ON public.medicine_dispensing;
CREATE TRIGGER trg_enforce_medicine_dispensing_update_guard BEFORE UPDATE ON public.medicine_dispensing FOR EACH ROW EXECUTE FUNCTION enforce_medicine_dispensing_update_guard();
DROP TRIGGER IF EXISTS "trg_log_dispensing_follow_up_update" ON public.medicine_dispensing;
CREATE TRIGGER trg_log_dispensing_follow_up_update AFTER UPDATE ON public.medicine_dispensing FOR EACH ROW EXECUTE FUNCTION log_dispensing_follow_up_update();
DROP TRIGGER IF EXISTS "trg_medicine_dispensing_updated_at" ON public.medicine_dispensing;
CREATE TRIGGER trg_medicine_dispensing_updated_at BEFORE UPDATE ON public.medicine_dispensing FOR EACH ROW EXECUTE FUNCTION handle_row_updated_at();
DROP TRIGGER IF EXISTS "trg_prevent_delete_dispensing" ON public.medicine_dispensing;
CREATE TRIGGER trg_prevent_delete_dispensing BEFORE DELETE ON public.medicine_dispensing FOR EACH ROW EXECUTE FUNCTION prevent_transaction_deletion();
DROP TRIGGER IF EXISTS "trg_medicine_requests_set_updated_at" ON public.medicine_requests;
CREATE TRIGGER trg_medicine_requests_set_updated_at BEFORE UPDATE ON public.medicine_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();
DROP TRIGGER IF EXISTS "trg_requests_deleted_item" ON public.medicine_requests;
CREATE TRIGGER trg_requests_deleted_item AFTER DELETE ON public.medicine_requests FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "audit_medicines_change" ON public.medicines;
CREATE TRIGGER audit_medicines_change AFTER INSERT OR DELETE OR UPDATE ON public.medicines FOR EACH ROW EXECUTE FUNCTION audit_direct_row_change();
DROP TRIGGER IF EXISTS "trg_medicines_deleted_item" ON public.medicines;
CREATE TRIGGER trg_medicines_deleted_item AFTER DELETE ON public.medicines FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "trg_medicines_updated_at" ON public.medicines;
CREATE TRIGGER trg_medicines_updated_at BEFORE UPDATE ON public.medicines FOR EACH ROW EXECUTE FUNCTION handle_row_updated_at();
DROP TRIGGER IF EXISTS "trg_prevent_duplicate_daily_stock_notifications" ON public.notifications;
CREATE TRIGGER trg_prevent_duplicate_daily_stock_notifications BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION prevent_duplicate_daily_stock_notifications();
DROP TRIGGER IF EXISTS "audit_other_programs_change" ON public.other_programs;
CREATE TRIGGER audit_other_programs_change AFTER INSERT OR DELETE OR UPDATE ON public.other_programs FOR EACH ROW EXECUTE FUNCTION audit_direct_row_change();
DROP TRIGGER IF EXISTS "trg_other_programs_deleted_item" ON public.other_programs;
CREATE TRIGGER trg_other_programs_deleted_item AFTER DELETE ON public.other_programs FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "validate_other_program_date" ON public.other_programs;
CREATE TRIGGER validate_other_program_date BEFORE INSERT OR UPDATE OF program_date, status ON public.other_programs FOR EACH ROW EXECUTE FUNCTION validate_other_program_date();
DROP TRIGGER IF EXISTS "audit_patients_change" ON public.patients;
CREATE TRIGGER audit_patients_change AFTER INSERT OR DELETE OR UPDATE ON public.patients FOR EACH ROW EXECUTE FUNCTION audit_direct_row_change();
DROP TRIGGER IF EXISTS "enforce_patient_archive_and_delete_on_delete" ON public.patients;
CREATE TRIGGER enforce_patient_archive_and_delete_on_delete BEFORE DELETE ON public.patients FOR EACH ROW EXECUTE FUNCTION enforce_patient_archive_and_delete();
DROP TRIGGER IF EXISTS "enforce_patient_archive_and_delete_on_update" ON public.patients;
CREATE TRIGGER enforce_patient_archive_and_delete_on_update BEFORE UPDATE ON public.patients FOR EACH ROW EXECUTE FUNCTION enforce_patient_archive_and_delete();
DROP TRIGGER IF EXISTS "on_patient_code_generated" ON public.patients;
CREATE TRIGGER on_patient_code_generated BEFORE INSERT ON public.patients FOR EACH ROW WHEN ((new.patient_code IS NULL)) EXECUTE FUNCTION generate_patient_code();
DROP TRIGGER IF EXISTS "trg_patients_deleted_item" ON public.patients;
CREATE TRIGGER trg_patients_deleted_item AFTER DELETE ON public.patients FOR EACH ROW EXECUTE FUNCTION log_deleted_item();
DROP TRIGGER IF EXISTS "audit_profiles_change" ON public.profiles;
CREATE TRIGGER audit_profiles_change AFTER UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION audit_direct_row_change();
DROP TRIGGER IF EXISTS "enforce_active_profile_required_fields" ON public.profiles;
CREATE TRIGGER enforce_active_profile_required_fields BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION enforce_active_profile_required_fields();
DROP TRIGGER IF EXISTS "on_profile_pending_registration_notify" ON public.profiles;
CREATE TRIGGER on_profile_pending_registration_notify AFTER INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION notify_pharma_ii_on_pending_registration();
DROP TRIGGER IF EXISTS "prevent_last_active_pharma_ii_lockout_on_delete" ON public.profiles;
CREATE TRIGGER prevent_last_active_pharma_ii_lockout_on_delete BEFORE DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION prevent_last_active_pharma_ii_lockout();
DROP TRIGGER IF EXISTS "prevent_last_active_pharma_ii_lockout_on_update" ON public.profiles;
CREATE TRIGGER prevent_last_active_pharma_ii_lockout_on_update BEFORE UPDATE OF role, status, facility_id ON public.profiles FOR EACH ROW EXECUTE FUNCTION prevent_last_active_pharma_ii_lockout();
DROP TRIGGER IF EXISTS "trg_normalize_profile_contact_fields" ON public.profiles;
CREATE TRIGGER trg_normalize_profile_contact_fields BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION normalize_profile_contact_fields();
DROP TRIGGER IF EXISTS "trg_handle_stock_return_lifecycle" ON public.stock_returns;
CREATE TRIGGER trg_handle_stock_return_lifecycle AFTER INSERT OR UPDATE ON public.stock_returns FOR EACH ROW EXECUTE FUNCTION handle_stock_return_lifecycle();
DROP TRIGGER IF EXISTS "trg_prevent_delete_stock_returns" ON public.stock_returns;
CREATE TRIGGER trg_prevent_delete_stock_returns BEFORE DELETE ON public.stock_returns FOR EACH ROW EXECUTE FUNCTION prevent_transaction_deletion();
DROP TRIGGER IF EXISTS "trg_stock_returns_deleted_item" ON public.stock_returns;
CREATE TRIGGER trg_stock_returns_deleted_item AFTER DELETE ON public.stock_returns FOR EACH ROW EXECUTE FUNCTION log_deleted_item();

-- 10. AUTH TRIGGERS
DROP TRIGGER IF EXISTS on_auth_user_created_create_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_create_profile AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user_profile();
DROP TRIGGER IF EXISTS on_google_identity_email_synced ON auth.identities;
CREATE TRIGGER on_google_identity_email_synced AFTER INSERT OR UPDATE OF provider, email ON auth.identities FOR EACH ROW EXECUTE FUNCTION public.sync_google_identity_email();
DROP TRIGGER IF EXISTS on_google_identity_email_removed ON auth.identities;
CREATE TRIGGER on_google_identity_email_removed AFTER DELETE ON auth.identities FOR EACH ROW EXECUTE FUNCTION public.sync_google_identity_email();

-- 11. API GRANTS (GOVERNED BY RLS)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT SELECT ON public.facilities, public.medicines, public.stock_returns TO anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;

-- 12. SUPABASE REALTIME PUBLICATION
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'activity_logs') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_logs; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'facilities') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.facilities; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'facility_medicine_thresholds') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.facility_medicine_thresholds; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'forecasting') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.forecasting; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'inventory') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'medicine_dispensing') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.medicine_dispensing; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'medicine_requests') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.medicine_requests; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'medicines') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.medicines; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'other_programs') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.other_programs; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'patients') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.patients; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'profiles') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'stock_returns') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.stock_returns; END IF; END $$;