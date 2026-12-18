-- Support optional backdated completion date for CHO "Mark as Completed"
-- on Approved medicine requests while keeping normal daily completion and
-- BHW confirmation 100% backwards-compatible.
-- Drops the previous 1-arg / 2-arg overloads before creating the new
-- defaulted-parameter signatures so PostgREST RPC resolution is unambiguous.

DROP FUNCTION IF EXISTS public.confirm_request_received_idempotent(uuid, uuid);
DROP FUNCTION IF EXISTS public.confirm_request_received(uuid);

CREATE OR REPLACE FUNCTION public.confirm_request_received(
    request_id uuid,
    p_completed_at timestamptz DEFAULT NULL::timestamptz
)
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
    v_effective_completed_at timestamptz := COALESCE(p_completed_at, pg_catalog.now());
    v_completed_date_pht date := (COALESCE(p_completed_at, pg_catalog.now()) AT TIME ZONE 'Asia/Manila')::date;
    v_today_pht date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
    v_request_date_pht date;
    v_is_backdated boolean := p_completed_at IS NOT NULL
        AND (p_completed_at AT TIME ZONE 'Asia/Manila')::date < (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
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

    if p_completed_at is not null and caller_profile.role not in ('PHARMA_I', 'PHARMA_II') then
        raise exception 'Only CHO pharmacy staff can set a custom completion date.'
          using errcode = '42501';
    end if;

    if p_completed_at is not null and v_completed_date_pht > v_today_pht then
        raise exception 'Completion date cannot be in the future.'
          using errcode = '22023';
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

    if p_completed_at is not null and request_record.request_date is not null then
        v_request_date_pht := (request_record.request_date AT TIME ZONE 'Asia/Manila')::date;
        if v_completed_date_pht < v_request_date_pht then
            raise exception 'Completion date cannot be earlier than the requisition date (%).',
                pg_catalog.to_char(v_request_date_pht, 'YYYY-MM-DD')
              using errcode = '22023';
        end if;
    end if;

    -- When CHO records a backdated completion date earlier than approved_at,
    -- align approved_at and destination BHS inventory date_received so
    -- Reports, Monthly Physical Count, Dashboard, and Request Timeline stay
    -- chronologically consistent with the actual fulfillment date.
    if v_is_backdated then
        update public.inventory inv
           set date_received = LEAST(inv.date_received, v_completed_date_pht),
               updated_at = pg_catalog.now()
          from public.medicine_request_fulfillments mrf
         where mrf.request_id = target_request_id
           and mrf.destination_inventory_id = inv.id;
    end if;

    return query
        update public.medicine_requests
           set status = 'COMPLETED',
               received_by = auth.uid(),
               received_at = v_effective_completed_at,
               approved_at = CASE
                   WHEN v_is_backdated THEN
                       LEAST(COALESCE(medicine_requests.approved_at, v_effective_completed_at), v_effective_completed_at)
                   ELSE
                       medicine_requests.approved_at
               END,
               updated_at = pg_catalog.now()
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
        CASE WHEN v_is_backdated THEN 'Request Completed (Backlog)' ELSE 'Request Completed' END,
        'Medicine Request',
        'Completed medicine request ' || target_request_id || ' by ' || caller_profile.role
            || CASE
                   WHEN v_is_backdated THEN ' (Backdated to ' || pg_catalog.to_char(v_completed_date_pht, 'YYYY-MM-DD') || ')'
                   ELSE ''
               END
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

CREATE OR REPLACE FUNCTION public.confirm_request_received_idempotent(
    p_operation_id uuid,
    request_id uuid,
    p_completed_at timestamptz DEFAULT NULL::timestamptz
)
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
    SELECT * FROM public.confirm_request_received(request_id, p_completed_at);

    UPDATE private.offline_operation_receipts
       SET result_id = request_id
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_request_received(uuid, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_request_received_idempotent(uuid, uuid, timestamptz) TO authenticated, service_role;

