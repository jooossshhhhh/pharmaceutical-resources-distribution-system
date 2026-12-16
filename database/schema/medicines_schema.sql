create table medicines (
    id uuid primary key default gen_random_uuid(),

    generic_name text not null,

    unit_of_measure text not null,

    dosage text not null,

    categories text[] not null default '{}',

    updated_at timestamptz not null default now()
);

-- The live database also applies medicines_unique_definition
-- in database/schema/medicine_constraint_schema.sql.
