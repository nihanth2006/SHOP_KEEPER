-- Replacement handling for customer returns. Additive: new nullable columns and two functions.
-- No existing row, policy or function is changed. A replacement stays on the same return row, so it remains linked to the
-- original order, order item, customer and manufacturer. It becomes COMPLETED only when the replacement is delivered.
alter table public.customer_returns
  add column if not exists resolution text check (resolution in ('REFUND','REPLACEMENT')),
  add column if not exists replacement_status text check (replacement_status in ('PREPARING','DISPATCHED','DELIVERED')),
  add column if not exists replacement_courier text check (length(replacement_courier) <= 80),
  add column if not exists replacement_tracking text check (length(replacement_tracking) <= 80),
  add column if not exists replacement_dispatched_at timestamptz,
  add column if not exists replacement_delivered_at timestamptz;

create or replace function public.new_approve_return_replacement(p_return_id text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  r customer_returns%rowtype;
begin
  select * into r from customer_returns where id = p_return_id for update;
  if not found or v_uid is null or not ((r.manufacturer_id = v_uid and public.is_approved_manufacturer()) or public.is_admin()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'UNDER REVIEW' then raise exception 'This return has already been reviewed.' using errcode = 'P0001'; end if;
  update customer_returns set status = 'APPROVED', resolution = 'REPLACEMENT', replacement_status = 'PREPARING',
    review_note = nullif(btrim(coalesce(p_note, '')), ''), reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
   where id = r.id;
  perform new_notify(r.user_id, 'customer', 'RETURN_APPROVED', 'Return ' || r.id || ' approved',
    'A replacement ' || r.product_name || ' is being prepared.', 'return-down-back-outline', '/customer/returns', r.order_id,
    'return_review:' || r.id);
  return jsonb_build_object('ok', true, 'returnId', r.id, 'replacementStatus', 'PREPARING');
end;
$$;

create or replace function public.new_update_return_replacement(p_return_id text, p_status text, p_courier text, p_tracking text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  r customer_returns%rowtype;
begin
  select * into r from customer_returns where id = p_return_id for update;
  if not found or v_uid is null or not ((r.manufacturer_id = v_uid and public.is_approved_manufacturer()) or public.is_admin()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if r.status <> 'APPROVED' or r.resolution is distinct from 'REPLACEMENT'
     or not ((r.replacement_status = 'PREPARING' and p_status = 'DISPATCHED') or (r.replacement_status = 'DISPATCHED' and p_status = 'DELIVERED')) then
    raise exception 'This replacement cannot move to that step.' using errcode = 'P0001';
  end if;
  if p_status = 'DISPATCHED' and length(btrim(coalesce(p_courier, ''))) < 2 then
    raise exception 'Enter the courier or delivery person.' using errcode = '22023';
  end if;
  update customer_returns set
    replacement_status = p_status,
    replacement_courier = case when p_status = 'DISPATCHED' then btrim(p_courier) else replacement_courier end,
    replacement_tracking = case when p_status = 'DISPATCHED' then nullif(btrim(coalesce(p_tracking, '')), '') else replacement_tracking end,
    replacement_dispatched_at = case when p_status = 'DISPATCHED' then now() else replacement_dispatched_at end,
    replacement_delivered_at = case when p_status = 'DELIVERED' then now() end,
    status = case when p_status = 'DELIVERED' then 'COMPLETED' else status end,
    updated_at = now()
   where id = r.id;
  perform new_notify(r.user_id, 'customer', 'RETURN_' || p_status, 'Replacement ' || lower(p_status),
    'Return ' || r.id || ': your replacement ' || r.product_name || ' was ' || lower(p_status) || '.',
    'return-down-back-outline', '/customer/returns', r.order_id, 'return_replacement:' || r.id || ':' || p_status);
  return jsonb_build_object('ok', true, 'returnId', r.id, 'replacementStatus', p_status);
end;
$$;

revoke all on function public.new_approve_return_replacement(text, text) from public, anon;
revoke all on function public.new_update_return_replacement(text, text, text, text) from public, anon;
grant execute on function public.new_approve_return_replacement(text, text) to authenticated;
grant execute on function public.new_update_return_replacement(text, text, text, text) to authenticated;
