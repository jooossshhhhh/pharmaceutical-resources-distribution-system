/*
=====================================================
Inventory Table

Purpose:
Stores the current medicine stock batches of each facility.

This table supports:
- Stock Monitoring & Batch FEFO
- Low Stock Alerts & Dynamic Thresholds
- Expiration Watchlist
- Medicine Dispensing & Walk-in Releases
- Medicine Requests & Supply Allocation
- Stock Returns Re-integration
- Demand Forecasting

Business Rules:
1. A facility can have multiple medicine batches.
2. The same medicine can have multiple batches across different expiration dates.
3. Quantity can reach 0 to preserve inventory batch history.
4. Thresholds are facility-specific (stored in facility_medicine_thresholds).
5. Expiration date must be later than the received date.
6. Supplier metadata (name, address, contact) is stored inlined on each procurement batch.
7. Facilities and medicines cannot be deleted while active inventory records reference them.
=====================================================
*/

create table inventory (
    id uuid primary key default gen_random_uuid(),

    facility_id uuid not null
        references facilities(id)
        on delete restrict,

    medicine_id uuid not null
        references medicines(id)
        on delete restrict,

    quantity integer not null
        check (quantity >= 0),

    batch_number text not null,
 
    po_number text,

    unit_cost numeric(10,2),

    date_received date not null,

    expiration_date date not null,

    brand_name text,

    supplier_name text,

    supplier_address text,

    supplier_contact text,

    origin_facility_id uuid
        references facilities(id)
        on delete set null,

    intake_type text default 'PROCUREMENT',

    return_reason text,

    status text default 'ACTIVE',

    updated_at timestamptz not null default now(),

    constraint inventory_expiration_check
        check (expiration_date > date_received),

    constraint inventory_unique_facility_batch
        unique (
            facility_id,
            medicine_id,
            batch_number
        )
);
