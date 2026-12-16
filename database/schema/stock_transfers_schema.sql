/*
=====================================================
Stock Transfers (Legacy / Historical Schema)

Purpose:
Historical reference for inter-facility transfers.
Note: In current PRDS builds, transfers are retired in favor
of the unified medicine_requests and stock_returns workflows.
=====================================================
*/

create table stock_transfers (

    id uuid primary key default gen_random_uuid(),

    source_facility_id uuid not null
        references facilities(id)
        on delete restrict,

    destination_facility_id uuid not null
        references facilities(id)
        on delete restrict,

    requested_by uuid not null
        references profiles(id)
        on delete restrict,

    approved_by uuid
        references profiles(id)
        on delete restrict,

    approved_at timestamptz,

    status transfer_status not null
        default 'PENDING',

    created_at timestamptz not null
        default now(),

    transfer_date timestamptz,

    received_by uuid
        references profiles(id)
        on delete restrict,

    received_at timestamptz,

    remarks text,

    constraint transfer_different_facilities
        check (
            source_facility_id <> destination_facility_id
        )
);
