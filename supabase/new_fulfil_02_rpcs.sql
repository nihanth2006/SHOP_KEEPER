-- Manufacturer <-> Shop Owner ORDER FULFILMENT · stage machine, allocation, production link, packaging, dispatch, delivery and receipt.
-- `_i` functions are internal (no EXECUTE for clients). Every client function checks the caller, locks the order row first and is safe to repeat.

-- ================================================================ stage machine
-- Order: REQUESTED > QUOTED > QUOTATION_ACCEPTED > PAYMENT_PENDING > PAID > (BATCH_ALLOCATED | PRODUCTION_IN_PROGRESS > PRODUCTION_COMPLETED) >
-- PACKAGING_IN_PROGRESS > READY_FOR_DISPATCH > DISPATCHED > IN_TRANSIT > RECEIVED > COMPLETED. Corrections before dispatch may step back inside the preparation group.
create or replace function public.new_fulfil_can_move_i(p_from text, p_to text) returns boolean language sql immutable set search_path to '' as $$
  select case
    when p_from is null then true
    when p_to in ('CANCELLED','REJECTED') then p_from not in ('DISPATCHED','IN_TRANSIT','RECEIVED','COMPLETED','CANCELLED','REJECTED')
    when p_from = 'REQUESTED' then p_to = 'QUOTED'
    when p_from = 'QUOTED' then p_to in ('REQUESTED','QUOTATION_ACCEPTED')
    when p_from = 'QUOTATION_ACCEPTED' then p_to in ('PAYMENT_PENDING','PAID')
    when p_from = 'PAYMENT_PENDING' then p_to in ('QUOTATION_ACCEPTED','PAID')
    when p_from = 'PAID' then p_to in ('BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED')
    when p_from in ('BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED','PACKAGING_IN_PROGRESS') then
      p_to in ('PAID','BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED')
      or (p_to = 'PACKAGING_IN_PROGRESS' and p_from <> 'PRODUCTION_IN_PROGRESS')
      or (p_from = 'PACKAGING_IN_PROGRESS' and p_to = 'READY_FOR_DISPATCH')
    when p_from = 'READY_FOR_DISPATCH' then p_to in ('PACKAGING_IN_PROGRESS','DISPATCHED')
    when p_from = 'DISPATCHED' then p_to in ('IN_TRANSIT','RECEIVED')
    when p_from = 'IN_TRANSIT' then p_to = 'RECEIVED'
    when p_from = 'RECEIVED' then p_to = 'COMPLETED'
    else false end $$;

create or replace function public.new_fulfil_stage_guard() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if tg_op = 'INSERT' then
    if new.commerce_mode = 'QUOTED' and new.fulfilment_status is null then new.fulfilment_status := 'REQUESTED'; end if;
    return new;
  end if;
  if new.fulfilment_status is not null and new.status is distinct from old.status and new.status in ('CANCELLED','REJECTED') then new.fulfilment_status := new.status; end if;
  if new.fulfilment_status is distinct from old.fulfilment_status then
    if not public.new_fulfil_can_move_i(old.fulfilment_status, new.fulfilment_status) then
      raise exception 'Invalid order stage change from % to %.', old.fulfilment_status, new.fulfilment_status using errcode = 'P0001';
    end if;
    -- Nothing past the payment stage without a payment that the server has verified.
    if new.fulfilment_status in ('PAID','BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED','PACKAGING_IN_PROGRESS','READY_FOR_DISPATCH','DISPATCHED','IN_TRANSIT')
       and not exists (select 1 from public.new_shopbiz_payment_requests p where p.shop_request_id = new.id and p.status = 'PAYMENT_PAID_VERIFIED') then
      raise exception 'This order can move on only after its payment has been verified.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end; $$;
create trigger new_fulfil_stage_guard_trg before insert or update on public.new_shop_requests for each row execute function public.new_fulfil_stage_guard();

create or replace function public.new_fulfil_stage_log() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.fulfilment_status is not null and (tg_op = 'INSERT' or new.fulfilment_status is distinct from old.fulfilment_status) then
    perform public.new_shopbiz_log_i(new.id, (select c.id from public.new_shopbiz_conversations c where c.shop_request_id = new.id), null, null, 'STAGE',
      jsonb_build_object('from', case when tg_op = 'UPDATE' then old.fulfilment_status end, 'to', new.fulfilment_status));
  end if;
  return new;
end; $$;
create trigger new_fulfil_stage_log_trg after insert or update on public.new_shop_requests for each row execute function public.new_fulfil_stage_log();

create or replace function public.new_fulfil_tell_i(r public.new_shop_requests, p_to text, p_key text, p_title text, p_body text, p_icon text default 'cube-outline', p_chat boolean default true)
returns void language plpgsql security definer set search_path to '' as $$
declare v_conv text;
begin
  if p_to in ('shop_owner','both') then
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_FULFILMENT', p_title, p_body, p_icon, '/shop-owner/newShopOrderTracking?id=' || r.id, null, 'fulfil:' || r.id || ':' || p_key);
  end if;
  if p_to in ('manufacturer','both') then
    perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SHOP_FULFILMENT', p_title, p_body, p_icon, '/manufacturer/newShopOrderFulfilment?id=' || r.id, null, 'fulfil:' || r.id || ':' || p_key || ':M');
  end if;
  if p_chat then
    v_conv := public.new_shopbiz_ensure_conversation_i(r.id);
    perform public.new_shopbiz_post_i(v_conv, coalesce(auth.uid(), r.manufacturer_user_id), 'system', 'system', p_title || '. ' || p_body, null, null, jsonb_build_object('event', 'fulfilment'), null, p_to);
  end if;
end; $$;

create or replace function public.new_fulfil_recalled_i(p_batch uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.new_finished_batch_stock where batch_id = p_batch and status = 'RECALLED') $$;

-- Finished kilograms of a batch that are neither packed into customer jars nor promised to a shop order.
create or replace function public.new_fulfil_batch_free_kg_i(p_batch uuid) returns numeric language sql stable security definer set search_path to '' as $$
  select greatest(0, case when b.status = 'QC_APPROVED' then coalesce(b.produced_kg, 0) - coalesce(b.wastage_kg, 0) else 0 end
    - coalesce((select k.packed_kg from public.new_batch_packing k where k.batch_id = b.id), 0)
    - coalesce((select sum(a.kg) from public.new_shop_order_allocations a where a.batch_id = b.id and a.source = 'BATCH' and a.status <> 'RELEASED'), 0))
  from public.new_production_batches b where b.id = p_batch $$;

-- Derives the preparation stage from the real records. Called after every change; never moves an order out of READY or later.
create or replace function public.new_fulfil_recompute_i(p_request uuid) returns text language plpgsql security definer set search_path to '' as $$
declare r public.new_shop_requests%rowtype; v_need integer; v_have integer; v_packed integer; v_to text;
begin
  select * into r from public.new_shop_requests where id = p_request for update;
  if r.fulfilment_status not in ('PAID','BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED','PACKAGING_IN_PROGRESS') then return r.fulfilment_status; end if;
  select coalesce(sum(packets_approved - packets_short), 0) into v_need from public.new_shop_request_items where request_id = r.id and item_status = 'APPROVED';
  select coalesce(sum(packets), 0) into v_have from public.new_shop_order_allocations where request_id = r.id and status = 'ALLOCATED';
  select coalesce(sum(k.packets), 0) into v_packed from public.new_shop_order_packages k join public.new_shop_order_allocations a on a.id = k.allocation_id and a.status = 'ALLOCATED' where k.request_id = r.id;
  v_to := case
    when v_need > 0 and v_have >= v_need then case when v_packed > 0 then 'PACKAGING_IN_PROGRESS' else 'BATCH_ALLOCATED' end
    when exists (select 1 from public.new_shop_order_batches where request_id = r.id and status = 'IN_PRODUCTION') then 'PRODUCTION_IN_PROGRESS'
    when exists (select 1 from public.new_shop_order_batches b where b.request_id = r.id and b.status = 'COMPLETED' and exists (
        select 1 from public.new_shop_request_items i where i.request_id = r.id and i.product_id = b.product_id and i.item_status = 'APPROVED'
          and i.packets_approved - i.packets_short > coalesce((select sum(a.packets) from public.new_shop_order_allocations a where a.request_item_id = i.id and a.status = 'ALLOCATED'), 0))) then 'PRODUCTION_COMPLETED'
    else 'PAID' end;
  -- packaging is always entered from a fully allocated order
  if v_to = 'PACKAGING_IN_PROGRESS' and r.fulfilment_status in ('PAID','PRODUCTION_IN_PROGRESS') then
    update public.new_shop_requests set fulfilment_status = 'BATCH_ALLOCATED' where id = r.id;
  end if;
  update public.new_shop_requests set fulfilment_status = v_to, updated_at = now() where id = r.id;
  return v_to;
end; $$;

-- First preparation step: the coarse status becomes PREPARING, which also closes the shop owner's cancel window. The existing payment gate runs here.
create or replace function public.new_fulfil_begin_i(p_request uuid) returns void language plpgsql security definer set search_path to '' as $$
declare r public.new_shop_requests%rowtype;
begin
  select * into r from public.new_shop_requests where id = p_request;
  if r.status = 'APPROVED' then
    update public.new_shop_requests set status = 'PREPARING', preparing_at = now(), updated_at = now() where id = r.id;
    perform public.new_fulfil_tell_i(r, 'shop_owner', 'PREPARING', 'Preparation started: ' || r.request_no, 'The manufacturer has started preparing your order.', 'construct-outline', false);
  end if;
end; $$;

-- Locks and returns the caller's paid order while it is still being prepared.
create or replace function public.new_fulfil_lock_i(p_request uuid) returns public.new_shop_requests language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can prepare shop orders.' using errcode = '42501'; end if;
  select * into r from public.new_shop_requests where id = p_request and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  if r.commerce_mode <> 'QUOTED' or r.fulfilment_status is null then raise exception 'This request follows the direct approval flow.' using errcode = 'P0001'; end if;
  if r.fulfilment_status in ('REQUESTED','QUOTED','QUOTATION_ACCEPTED','PAYMENT_PENDING') then
    raise exception 'Preparation can start only after the shop owner''s payment has been verified.' using errcode = 'P0001';
  end if;
  if r.fulfilment_status not in ('PAID','BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED','PACKAGING_IN_PROGRESS','READY_FOR_DISPATCH') then
    raise exception 'This order can no longer be changed (stage %).', r.fulfilment_status using errcode = 'P0001';
  end if;
  return r;
end; $$;

create or replace function public.new_fulfil_stock_ok_i(a public.new_shop_order_allocations) returns void language plpgsql security definer set search_path to '' as $$
begin
  if public.new_fulfil_recalled_i(a.batch_id) then raise exception 'Batch % has been recalled. Release it and choose another batch.', a.batch_code using errcode = 'P0001'; end if;
  if a.expiry_date <= current_date then raise exception 'Batch % has passed its best-before date. Release it and choose another batch.', a.batch_code using errcode = 'P0001'; end if;
end; $$;

-- Gives packets of one allocation back to where they came from (null = all of it).
create or replace function public.new_fulfil_give_back_i(p_allocation uuid, p_packets integer, p_reason text) returns void language plpgsql security definer set search_path to '' as $$
declare a public.new_shop_order_allocations%rowtype; r public.new_shop_requests%rowtype; l public.new_outlet_stock_listings%rowtype; n integer; v_kg numeric(12,3);
begin
  select * into a from public.new_shop_order_allocations where id = p_allocation for update;
  if not found or a.status not in ('HELD','ALLOCATED') then return; end if;
  n := least(coalesce(p_packets, a.packets), a.packets); v_kg := round(n * a.packet_grams / 1000.0, 3);
  select * into r from public.new_shop_requests where id = a.request_id;
  if a.source = 'LISTING' then
    update public.new_outlet_stock_listings set remaining_kg = remaining_kg + v_kg where id = a.listing_id returning * into l;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (a.manufacturer_user_id, a.listing_id, a.request_id, 'RELEASED', v_kg, l.remaining_kg, left('Released from ' || r.request_no || ': ' || coalesce(p_reason, ''), 300), auth.uid());
  end if;
  if n = a.packets then
    update public.new_shop_order_allocations set status = 'RELEASED', released_reason = left(p_reason, 300), updated_at = now() where id = a.id;
  else
    update public.new_shop_order_allocations set packets = packets - n, updated_at = now() where id = a.id;
  end if;
  perform public.new_shopbiz_log_i(a.request_id, null, null, null, 'BATCH_RELEASED',
    jsonb_build_object('allocationId', a.id, 'itemId', a.request_item_id, 'batchCode', a.batch_code, 'packets', n, 'kg', v_kg, 'reason', p_reason));
end; $$;

-- Used by the existing cancel functions: a cancelled order returns everything that was reserved for it.
create or replace function public.new_fulfil_release_all_i(p_request uuid, p_reason text) returns void language plpgsql security definer set search_path to '' as $$
declare x record;
begin
  if not exists (select 1 from public.new_shop_requests where id = p_request and fulfilment_status is not null) then return; end if;
  for x in select id from public.new_shop_order_allocations where request_id = p_request and status in ('HELD','ALLOCATED') order by listing_id, id loop
    perform public.new_fulfil_give_back_i(x.id, null, p_reason);
  end loop;
  update public.new_shop_order_batches set status = 'CANCELLED', updated_at = now() where request_id = p_request and status in ('PLANNED','IN_PRODUCTION');
  update public.new_shop_request_items set item_status = 'RELEASED' where request_id = p_request and item_status = 'APPROVED';
end; $$;

-- ================================================================ quotation / payment -> stage
create or replace function public.new_fulfil_quote_sync() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_to text; v_from text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  select fulfilment_status into v_from from public.new_shop_requests where id = new.shop_request_id;
  v_to := case when new.status in ('SENT','VIEWED') then 'QUOTED' when new.status = 'ACCEPTED' then 'QUOTATION_ACCEPTED' when new.status in ('REVISION_REQUESTED','REVISED','REJECTED','WITHDRAWN','EXPIRED') then 'REQUESTED' end;
  if v_to is null or v_from is null or v_from = v_to or v_from not in ('REQUESTED','QUOTED') then return new; end if;
  update public.new_shop_requests set fulfilment_status = v_to, updated_at = now() where id = new.shop_request_id;
  return new;
end; $$;
create trigger new_fulfil_quote_sync_trg after insert or update of status on public.new_shopbiz_quotations for each row execute function public.new_fulfil_quote_sync();

create or replace function public.new_fulfil_payment_sync() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_to text; r public.new_shop_requests%rowtype; v_open boolean;
begin
  if new.status is not distinct from old.status then return new; end if;
  select * into r from public.new_shop_requests where id = new.shop_request_id;
  v_to := case when new.status = 'PAYMENT_PAID_VERIFIED' then 'PAID' when new.status in ('PAYMENT_INITIATED','PAYMENT_PENDING','PAYMENT_AUTHORIZED') then 'PAYMENT_PENDING'
               when new.status in ('PAYMENT_FAILED','PAYMENT_CANCELLED','PAYMENT_EXPIRED') then 'QUOTATION_ACCEPTED' end;
  if v_to is null or r.status <> 'APPROVED' or r.fulfilment_status = v_to or r.fulfilment_status not in ('QUOTATION_ACCEPTED','PAYMENT_PENDING') then return new; end if;
  update public.new_shop_requests set fulfilment_status = v_to, updated_at = now() where id = r.id;
  if v_to = 'PAID' then
    select exists (select 1 from public.new_shop_request_items i where i.request_id = r.id and i.item_status = 'APPROVED'
      and i.packets_approved > coalesce((select sum(a.packets) from public.new_shop_order_allocations a where a.request_item_id = i.id and a.status in ('HELD','ALLOCATED')), 0)) into v_open;
    perform public.new_fulfil_tell_i(r, 'manufacturer', 'ALLOCATE', 'Batch allocation needed: ' || r.request_no,
      r.shop_name || ' has paid. ' || case when v_open then 'Ready stock does not cover the whole order: choose other batches or start production.' else 'Confirm the reserved batches, choose others, or start production.' end, 'layers-outline', false);
  end if;
  return new;
end; $$;
create trigger new_fulfil_payment_sync_trg after update of status on public.new_shopbiz_payment_requests for each row execute function public.new_fulfil_payment_sync();

-- ================================================================ existing production tables -> order link
create or replace function public.new_fulfil_draft_sync() returns trigger language plpgsql security definer set search_path to '' as $$
declare x record; r public.new_shop_requests%rowtype;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'STARTED' then
    for x in update public.new_shop_order_batches set batch_id = new.batch_id, batch_code = new.batch_code, status = 'IN_PRODUCTION', updated_at = now()
             where draft_id = new.id and status = 'PLANNED' returning * loop
      perform public.new_fulfil_begin_i(x.request_id);
      perform public.new_fulfil_recompute_i(x.request_id);
      select * into r from public.new_shop_requests where id = x.request_id;
      perform public.new_shopbiz_log_i(x.request_id, null, null, null, 'PRODUCTION_STARTED', jsonb_build_object('batchId', new.batch_id, 'batchCode', new.batch_code, 'product', x.product_name, 'plannedKg', new.planned_kg));
      perform public.new_fulfil_tell_i(r, 'shop_owner', 'PRODUCTION:' || new.batch_id, 'Production started for ' || r.request_no, x.product_name || ' is being prepared in batch ' || new.batch_code || '.', 'flame-outline');
    end loop;
  elsif new.status = 'CANCELLED' then
    update public.new_shop_order_batches set status = 'CANCELLED', updated_at = now() where draft_id = new.id and status = 'PLANNED';
  end if;
  return new;
end; $$;
create trigger new_fulfil_draft_sync_trg after update of status on public.new_production_drafts for each row execute function public.new_fulfil_draft_sync();

-- The finished quantity of a batch can never drop below what is already packed for customers or promised to shop orders.
create or replace function public.new_fulfil_batch_guard() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_used numeric;
begin
  select coalesce(sum(kg), 0) into v_used from public.new_shop_order_allocations where batch_id = new.id and source = 'BATCH' and status <> 'RELEASED';
  if v_used > 0 and coalesce(new.produced_kg, 0) - coalesce(new.wastage_kg, 0) < v_used + coalesce((select packed_kg from public.new_batch_packing where batch_id = new.id), 0) then
    raise exception '% kg of this batch is already allocated to shop orders. The finished quantity cannot be lower than that.', v_used using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger new_fulfil_batch_guard_trg before update of produced_kg, wastage_kg on public.new_production_batches for each row execute function public.new_fulfil_batch_guard();

create or replace function public.new_fulfil_packing_guard() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_used numeric; v_cap numeric;
begin
  select coalesce(sum(kg), 0) into v_used from public.new_shop_order_allocations where batch_id = new.batch_id and source = 'BATCH' and status <> 'RELEASED';
  if v_used = 0 then return new; end if;
  select coalesce(produced_kg, 0) - coalesce(wastage_kg, 0) into v_cap from public.new_production_batches where id = new.batch_id;
  if new.packed_kg + v_used > v_cap then
    raise exception '% kg of this batch is allocated to shop orders, so at most % kg can be packed into customer jars.', v_used, v_cap - v_used using errcode = '23514';
  end if;
  return new;
end; $$;
create trigger new_fulfil_packing_guard_trg before insert or update on public.new_batch_packing for each row execute function public.new_fulfil_packing_guard();

create or replace function public.new_fulfil_batch_sync() returns trigger language plpgsql security definer set search_path to '' as $$
declare x record; r public.new_shop_requests%rowtype; v_to text;
begin
  if new.status is not distinct from old.status then return new; end if;
  v_to := case new.status when 'QC_APPROVED' then 'COMPLETED' when 'QC_REJECTED' then 'FAILED' end;
  if v_to is null then return new; end if;
  for x in update public.new_shop_order_batches set status = v_to, updated_at = now() where batch_id = new.id and status = 'IN_PRODUCTION' returning * loop
    perform public.new_fulfil_recompute_i(x.request_id);
    select * into r from public.new_shop_requests where id = x.request_id;
    perform public.new_shopbiz_log_i(x.request_id, null, null, null, 'PRODUCTION_' || v_to, jsonb_build_object('batchId', new.id, 'batchCode', new.batch_code, 'product', x.product_name, 'finishedKg', coalesce(new.produced_kg, 0) - coalesce(new.wastage_kg, 0), 'neededKg', x.needed_kg));
    if v_to = 'COMPLETED' then
      perform public.new_fulfil_tell_i(r, 'manufacturer', 'ALLOCATE:' || new.id, 'Batch ' || new.batch_code || ' is finished', 'Allocate it to order ' || r.request_no || ' (' || x.needed_kg || ' kg needed).', 'layers-outline', false);
      perform public.new_fulfil_tell_i(r, 'shop_owner', 'PRODUCED:' || new.id, 'Production completed for ' || r.request_no, x.product_name || ' batch ' || new.batch_code || ' is finished.', 'checkmark-circle-outline');
    end if;
  end loop;
  return new;
end; $$;
create trigger new_fulfil_batch_sync_trg after update of status on public.new_production_batches for each row execute function public.new_fulfil_batch_sync();

-- ================================================================ manufacturer: allocation
-- Everything that could supply one product of this order: other outlet listings, finished jars, and finished unpacked batches.
create or replace function public.new_mfg_fulfil_sources(p_request_id uuid, p_product_id text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can read finished stock.' using errcode = '42501'; end if;
  if not exists (select 1 from public.new_shop_requests r join public.new_shop_request_items i on i.request_id = r.id where r.id = p_request_id and r.manufacturer_user_id = v_uid and i.product_id = p_product_id) then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) order by s.expiry_date nulls last, s.batch_code, s.source), '[]'::jsonb) from (
    select 'LISTING' source, l.id source_id, l.batch_id, l.batch_code, l.expiry_date, l.manufactured_on, l.remaining_kg available_kg, null::integer jar_grams, null::integer jars, l.listing_no label
      from public.new_outlet_stock_listings l join public.new_finished_batch_stock f on f.id = l.finished_stock_id and f.status = 'ELIGIBLE'
     where l.manufacturer_user_id = v_uid and l.product_id = p_product_id and l.status = 'ACTIVE' and l.remaining_kg > 0 and l.expiry_date > current_date
    union all
    select 'JARS', f.id, f.batch_id, f.batch_code, f.expiry_date, f.manufactured_on, round(f.jars_remaining * f.grams / 1000.0, 3), f.grams, f.jars_remaining, f.size_label
      from public.new_finished_batch_stock f where f.manufacturer_user_id = v_uid and f.product_id = p_product_id and f.status = 'ELIGIBLE' and f.jars_remaining > 0 and f.expiry_date > current_date
    union all
    select 'BATCH', b.id, b.id, b.batch_code, b.production_date + b.shelf_life_days, b.production_date, public.new_fulfil_batch_free_kg_i(b.id), null, null, 'Finished, not packed'
      from public.new_production_batches b join public.new_batch_preservation p on p.batch_id = b.id and p.status = 'COMPLETED'
     where b.manufacturer_user_id = v_uid and b.product_id = p_product_id and b.status = 'QC_APPROVED' and public.new_fulfil_batch_free_kg_i(b.id) > 0
       and (b.shelf_life_days is null or b.production_date + b.shelf_life_days > current_date) and not public.new_fulfil_recalled_i(b.id)
  ) s);
end; $$;

create or replace function public.new_mfg_fulfil_allocate(p_request_id uuid, p_item_id uuid, p_source text, p_source_id uuid, p_packets integer, p_shelf_life_days integer default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype; f public.new_finished_batch_stock%rowtype;
  b public.new_production_batches%rowtype; v_src text := upper(btrim(coalesce(p_source, ''))); v_open integer; v_kg numeric(12,3); v_free numeric; v_id uuid; v_list uuid := p_source_id; v_jars integer; j jsonb;
  v_exp date; v_stage text; v_fssai text; v_fexp text;
begin
  r := public.new_fulfil_lock_i(p_request_id);
  if r.fulfilment_status = 'READY_FOR_DISPATCH' then raise exception 'Reopen packaging before changing the batches of this order.' using errcode = 'P0001'; end if;
  select * into i from public.new_shop_request_items where id = p_item_id and request_id = r.id for update;
  if not found or i.item_status <> 'APPROVED' then raise exception 'This order line cannot be allocated.' using errcode = 'P0002'; end if;
  if p_packets is null or p_packets <= 0 then raise exception 'Enter a whole number of packets greater than zero.' using errcode = '22023'; end if;
  select i.packets_approved - i.packets_short - coalesce(sum(packets), 0) into v_open from public.new_shop_order_allocations where request_item_id = i.id and status in ('HELD','ALLOCATED');
  if p_packets > v_open then
    raise exception 'Only % more packet(s) of % (% g) are needed for this order. Release a reserved batch first to use a different one.', greatest(v_open, 0), i.product_name, i.packet_grams using errcode = 'P0001';
  end if;
  v_kg := round(p_packets * i.packet_grams / 1000.0, 3);

  if v_src = 'JARS' then
    -- finished jars leave the customer pool through the existing outlet listing function (whole jars; the rest stays available to outlets)
    select * into f from public.new_finished_batch_stock where id = p_source_id and manufacturer_user_id = v_uid for update;
    if not found or f.product_id <> i.product_id then raise exception 'Finished stock not found for this pickle.' using errcode = 'P0002'; end if;
    v_jars := ceil(v_kg * 1000 / f.grams)::integer;
    if v_jars > f.jars_remaining then raise exception 'Only % jar(s) of batch % are available; % are needed.', f.jars_remaining, f.batch_code, v_jars using errcode = 'P0001'; end if;
    j := public.new_mfg_outlet_list_stock(f.id, v_jars, i.price_per_kg, 'Moved for order ' || r.request_no, null);
    v_list := (j ->> 'listingId')::uuid; v_src := 'LISTING';
  end if;

  if v_src = 'LISTING' then
    select * into l from public.new_outlet_stock_listings where id = v_list and manufacturer_user_id = v_uid for update;
    if not found or l.product_id <> i.product_id then raise exception 'Outlet stock not found for this pickle.' using errcode = 'P0002'; end if;
    if l.status <> 'ACTIVE' or l.expiry_date <= current_date or not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then
      raise exception 'Batch % is no longer available.', l.batch_code using errcode = 'P0001';
    end if;
    if v_kg > l.remaining_kg then raise exception 'Batch % has only % kg available; % kg is needed.', l.batch_code, l.remaining_kg, v_kg using errcode = 'P0001'; end if;
    update public.new_outlet_stock_listings set remaining_kg = remaining_kg - v_kg where id = l.id returning * into l;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (v_uid, l.id, r.id, 'ALLOCATED', v_kg, l.remaining_kg, 'Allocated to ' || r.request_no || ' (' || p_packets || ' x ' || i.packet_grams || ' g)', v_uid);
    insert into public.new_shop_order_allocations (request_id, request_item_id, manufacturer_user_id, shop_owner_id, product_id, source, listing_id, batch_id, batch_code, expiry_date, packet_grams, packets, created_by)
    values (r.id, i.id, v_uid, r.shop_owner_id, i.product_id, 'LISTING', l.id, l.batch_id, l.batch_code, l.expiry_date, i.packet_grams, p_packets, v_uid) returning id into v_id;
  elsif v_src = 'BATCH' then
    select * into b from public.new_production_batches where id = p_source_id and manufacturer_user_id = v_uid for update;
    if not found or b.product_id <> i.product_id then raise exception 'Batch not found for this pickle.' using errcode = 'P0002'; end if;
    if b.status <> 'QC_APPROVED' or not exists (select 1 from public.new_batch_preservation where batch_id = b.id and status = 'COMPLETED') then
      raise exception 'Batch % is not finished yet. Confirm preservation and the finished quantity first.', b.batch_code using errcode = 'P0001';
    end if;
    -- same food-licence rule as every other finished stock
    select btrim(coalesce(fssai_number, '')), btrim(coalesce(fssai_expiry_date, '')) into v_fssai, v_fexp from public.manufacturer_profiles where id = v_uid;
    if coalesce(v_fssai, '') = '' then raise exception 'Your FSSAI licence number is missing from your manufacturer profile.' using errcode = 'P0001'; end if;
    if v_fexp ~ '^\d{4}-\d{2}-\d{2}' and left(v_fexp, 10) < current_date::text then raise exception 'Your FSSAI licence expired on %.', left(v_fexp, 10) using errcode = 'P0001'; end if;
    if coalesce(b.shelf_life_days, 0) < 1 then
      if p_shelf_life_days is null then raise exception 'Enter the best-before period (days) for batch %.', b.batch_code using errcode = '22023', hint = 'SHELF_LIFE'; end if;
      if p_shelf_life_days < 1 or p_shelf_life_days > 1095 then raise exception 'The best-before period must be between 1 and 1095 days.' using errcode = '22023'; end if;
      update public.new_production_batches set shelf_life_days = p_shelf_life_days, updated_at = now() where id = b.id returning * into b;
      insert into public.new_batch_preservation_audit (batch_id, event, actor_user_id, detail)
      values (b.id, 'SHELF_LIFE_SET', v_uid, jsonb_build_object('days', p_shelf_life_days, 'basis', 'Entered by the manufacturer when allocating to ' || r.request_no));
    end if;
    v_exp := b.production_date + b.shelf_life_days;
    if v_exp <= current_date or public.new_fulfil_recalled_i(b.id) then raise exception 'Batch % is expired or recalled.', b.batch_code using errcode = 'P0001'; end if;
    v_free := public.new_fulfil_batch_free_kg_i(b.id);
    if v_kg > v_free then raise exception 'Batch % has only % kg available; % kg is needed.', b.batch_code, v_free, v_kg using errcode = 'P0001'; end if;
    insert into public.new_shop_order_allocations (request_id, request_item_id, manufacturer_user_id, shop_owner_id, product_id, source, batch_id, batch_code, expiry_date, packet_grams, packets, created_by)
    values (r.id, i.id, v_uid, r.shop_owner_id, i.product_id, 'BATCH', b.id, b.batch_code, v_exp, i.packet_grams, p_packets, v_uid) returning id into v_id;
  else
    raise exception 'Choose where the stock comes from.' using errcode = '22023';
  end if;
  perform public.new_fulfil_begin_i(r.id);
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'BATCH_ALLOCATED', jsonb_build_object('allocationId', v_id, 'itemId', i.id, 'product', i.product_name, 'packetGrams', i.packet_grams,
    'packets', p_packets, 'kg', v_kg, 'source', v_src, 'batchCode', coalesce(b.batch_code, l.batch_code)));
  v_stage := public.new_fulfil_recompute_i(r.id);
  return jsonb_build_object('ok', true, 'allocationId', v_id, 'stage', v_stage);
end; $$;

-- Option A in one tap: use the batches that were reserved when the quotation was accepted (one, or all of them).
create or replace function public.new_mfg_fulfil_use_reserved(p_request_id uuid, p_allocation_id uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r public.new_shop_requests; a public.new_shop_order_allocations%rowtype; n integer := 0; v_stage text;
begin
  r := public.new_fulfil_lock_i(p_request_id);
  for a in select * from public.new_shop_order_allocations where request_id = r.id and status = 'HELD' and (p_allocation_id is null or id = p_allocation_id) order by id for update loop
    perform public.new_fulfil_stock_ok_i(a);
    update public.new_shop_order_allocations set status = 'ALLOCATED', created_by = auth.uid(), updated_at = now() where id = a.id;
    perform public.new_shopbiz_log_i(r.id, null, null, null, 'BATCH_ALLOCATED', jsonb_build_object('allocationId', a.id, 'itemId', a.request_item_id, 'packetGrams', a.packet_grams, 'packets', a.packets, 'kg', a.kg, 'source', a.source, 'batchCode', a.batch_code));
    n := n + 1;
  end loop;
  if n > 0 then perform public.new_fulfil_begin_i(r.id); end if;
  v_stage := public.new_fulfil_recompute_i(r.id);
  return jsonb_build_object('ok', true, 'allocated', n, 'stage', v_stage);
end; $$;

create or replace function public.new_mfg_fulfil_release(p_allocation_id uuid, p_packets integer default null, p_reason text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare a public.new_shop_order_allocations%rowtype; r public.new_shop_requests; v_packed integer; v_stage text;
begin
  select * into a from public.new_shop_order_allocations where id = p_allocation_id and manufacturer_user_id = auth.uid();
  if not found then raise exception 'Allocation not found.' using errcode = 'P0002'; end if;
  r := public.new_fulfil_lock_i(a.request_id);
  if r.fulfilment_status = 'READY_FOR_DISPATCH' then raise exception 'Reopen packaging before changing the batches of this order.' using errcode = 'P0001'; end if;
  select * into a from public.new_shop_order_allocations where id = p_allocation_id for update;
  if a.status = 'RELEASED' then return jsonb_build_object('ok', true, 'duplicate', true, 'stage', r.fulfilment_status); end if;
  if p_packets is not null and (p_packets <= 0 or p_packets > a.packets) then raise exception 'Enter between 1 and % packets.', a.packets using errcode = '22023'; end if;
  select coalesce(max(packets), 0) into v_packed from public.new_shop_order_packages where allocation_id = a.id;
  if a.packets - coalesce(p_packets, a.packets) < v_packed then raise exception '% packet(s) of this batch are already packed. Lower the packed count first.', v_packed using errcode = 'P0001'; end if;
  perform public.new_fulfil_give_back_i(a.id, p_packets, coalesce(nullif(btrim(p_reason), ''), 'Changed by the manufacturer'));
  v_stage := public.new_fulfil_recompute_i(r.id);
  return jsonb_build_object('ok', true, 'stage', v_stage);
end; $$;

-- Option B: links a production batch to the order. Without p_batch_id the existing draft function creates (or resumes) the draft and its Batch ID;
-- the recipe, ingredient confirmation, preservation and finished-quantity steps all stay in the existing production workflow.
create or replace function public.new_mfg_fulfil_start_production(p_request_id uuid, p_product_id text, p_batch_id uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests; b public.new_production_batches%rowtype; o public.new_shop_order_batches%rowtype; d jsonb; v_need numeric(12,3); v_name text; v_plan numeric; v_others numeric; v_stage text;
begin
  r := public.new_fulfil_lock_i(p_request_id);
  if r.fulfilment_status = 'READY_FOR_DISPATCH' then raise exception 'Reopen packaging before changing the batches of this order.' using errcode = 'P0001'; end if;
  select max(i.product_name), round(sum((i.packets_approved - i.packets_short - coalesce(a.n, 0)) * i.packet_grams) / 1000.0, 3) into v_name, v_need
    from public.new_shop_request_items i left join lateral (select sum(packets) n from public.new_shop_order_allocations where request_item_id = i.id and status in ('HELD','ALLOCATED')) a on true
   where i.request_id = r.id and i.product_id = p_product_id and i.item_status = 'APPROVED';
  if v_name is null then raise exception 'This pickle is not part of the order.' using errcode = 'P0002'; end if;
  if v_need <= 0 then raise exception 'This pickle is already fully covered. Release a reserved batch first if you want to produce a new one.' using errcode = 'P0001'; end if;
  select * into o from public.new_shop_order_batches where request_id = r.id and product_id = p_product_id and status in ('PLANNED','IN_PRODUCTION') for update;
  if found and (o.status = 'IN_PRODUCTION' or p_batch_id is null) then
    return jsonb_build_object('ok', true, 'duplicate', true, 'linkId', o.id, 'draftId', o.draft_id, 'batchId', o.batch_id, 'batchCode', o.batch_code, 'status', o.status, 'neededKg', o.needed_kg);
  elsif found then
    update public.new_shop_order_batches set status = 'CANCELLED', updated_at = now() where id = o.id;
  end if;
  if p_batch_id is not null then
    select * into b from public.new_production_batches where id = p_batch_id and manufacturer_user_id = v_uid for update;
    if not found or b.product_id <> p_product_id then raise exception 'Batch not found for this pickle.' using errcode = 'P0002'; end if;
    if b.status not in ('IN_PRODUCTION','MATURING','QC_PENDING','NEEDS_REVIEW') then raise exception 'Batch % is not in production. A finished batch can be allocated directly.', b.batch_code using errcode = 'P0001'; end if;
    insert into public.new_shop_order_batches (request_id, manufacturer_user_id, shop_owner_id, product_id, product_name, needed_kg, batch_id, batch_code, status, created_by)
    values (r.id, v_uid, r.shop_owner_id, p_product_id, v_name, v_need, b.id, b.batch_code, 'IN_PRODUCTION', v_uid) returning * into o;
    perform public.new_fulfil_begin_i(r.id);
  else
    d := public.new_batch_draft_open(p_product_id);
    select coalesce(sum(needed_kg), 0) into v_others from public.new_shop_order_batches where draft_id = (d ->> 'draftId')::uuid and status = 'PLANNED';
    v_plan := greatest(coalesce((d ->> 'plannedKg')::numeric, 0), v_others + v_need);
    perform public.new_batch_draft_set_plan((d ->> 'draftId')::uuid, v_plan, null);
    insert into public.new_shop_order_batches (request_id, manufacturer_user_id, shop_owner_id, product_id, product_name, needed_kg, draft_id, batch_code, status, created_by)
    values (r.id, v_uid, r.shop_owner_id, p_product_id, v_name, v_need, (d ->> 'draftId')::uuid, d ->> 'batchCode', 'PLANNED', v_uid) returning * into o;
  end if;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'PRODUCTION_LINKED', jsonb_build_object('linkId', o.id, 'batchCode', o.batch_code, 'product', v_name, 'neededKg', v_need));
  v_stage := public.new_fulfil_recompute_i(r.id);
  return jsonb_build_object('ok', true, 'duplicate', false, 'linkId', o.id, 'draftId', o.draft_id, 'batchId', o.batch_id, 'batchCode', o.batch_code, 'status', o.status, 'neededKg', v_need, 'stage', v_stage);
end; $$;

-- Partial fulfilment: the manufacturer states how many packets of a line will NOT be supplied, and why. Zero undoes it.
create or replace function public.new_mfg_fulfil_set_short(p_request_id uuid, p_item_id uuid, p_packets integer, p_reason text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r public.new_shop_requests; i public.new_shop_request_items%rowtype; v_used integer; v_stage text;
begin
  r := public.new_fulfil_lock_i(p_request_id);
  if r.fulfilment_status = 'READY_FOR_DISPATCH' then raise exception 'Reopen packaging first.' using errcode = 'P0001'; end if;
  select * into i from public.new_shop_request_items where id = p_item_id and request_id = r.id for update;
  if not found or i.item_status <> 'APPROVED' then raise exception 'Order line not found.' using errcode = 'P0002'; end if;
  select coalesce(sum(packets), 0) into v_used from public.new_shop_order_allocations where request_item_id = i.id and status in ('HELD','ALLOCATED');
  if p_packets is null or p_packets < 0 or p_packets > i.packets_approved - v_used then raise exception 'Enter between 0 and % packets.', i.packets_approved - v_used using errcode = '22023'; end if;
  if p_packets > 0 and length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Tell the shop owner why these packets cannot be supplied.' using errcode = '22023'; end if;
  if (select sum(packets_approved - case when id = i.id then p_packets else packets_short end) from public.new_shop_request_items where request_id = r.id and item_status = 'APPROVED') <= 0 then
    raise exception 'At least one packet must be supplied. Cancel the order to refund everything instead.' using errcode = 'P0001';
  end if;
  if p_packets = i.packets_short then return jsonb_build_object('ok', true, 'duplicate', true, 'stage', r.fulfilment_status); end if;
  update public.new_shop_request_items set packets_short = p_packets, short_reason = case when p_packets > 0 then left(btrim(p_reason), 300) end where id = i.id;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'PARTIAL_FULFILMENT', jsonb_build_object('itemId', i.id, 'product', i.product_name, 'packetGrams', i.packet_grams, 'packets', p_packets, 'reason', p_reason));
  if p_packets > 0 then
    perform public.new_fulfil_begin_i(r.id);
    perform public.new_fulfil_tell_i(r, 'shop_owner', 'SHORT:' || i.id || ':' || p_packets || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS'), 'Partial supply on ' || r.request_no,
      p_packets || ' of ' || i.packets_approved || ' packets of ' || i.product_name || ' (' || i.packet_grams || ' g) cannot be supplied: ' || left(btrim(p_reason), 200), 'alert-circle-outline');
  end if;
  v_stage := public.new_fulfil_recompute_i(r.id);
  return jsonb_build_object('ok', true, 'stage', v_stage);
end; $$;

-- ================================================================ manufacturer: packaging
-- p_lines: [{allocationId, packets}] = packets of the order line's own packet size packed so far from that batch (absolute counts).
create or replace function public.new_mfg_fulfil_pack(p_request_id uuid, p_lines jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests; e jsonb; a public.new_shop_order_allocations%rowtype; n integer; v_stage text; v_tot integer; v_kg numeric; v_ids text[] := '{}';
begin
  r := public.new_fulfil_lock_i(p_request_id);
  if r.fulfilment_status = 'READY_FOR_DISPATCH' then raise exception 'This order is already marked ready. Reopen packaging to change it.' using errcode = 'P0001'; end if;
  if r.fulfilment_status not in ('BATCH_ALLOCATED','PACKAGING_IN_PROGRESS') then raise exception 'Allocate a batch to every line before packing.' using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Enter the packed packets.' using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    if (e ->> 'allocationId') = any (v_ids) then raise exception 'A batch line appears twice.' using errcode = '22023'; end if;
    v_ids := v_ids || (e ->> 'allocationId');
    select * into a from public.new_shop_order_allocations where id = (e ->> 'allocationId')::uuid and request_id = r.id and status = 'ALLOCATED' for update;
    if not found then raise exception 'A packed line does not belong to the batches of this order.' using errcode = '22023'; end if;
    if coalesce(e ->> 'packets', '') !~ '^\d{1,7}$' then raise exception 'Packets must be a whole number, zero or more.' using errcode = '22023'; end if;
    n := (e ->> 'packets')::integer;
    if n > a.packets then raise exception 'Batch %: only % packets (% kg) are allocated; you entered %.', a.batch_code, a.packets, a.kg, n using errcode = '23514'; end if;
    if n > 0 then perform public.new_fulfil_stock_ok_i(a); end if;
    insert into public.new_shop_order_packages (request_id, request_item_id, allocation_id, manufacturer_user_id, shop_owner_id, batch_id, batch_code, packet_grams, packets, packed_by)
    values (r.id, a.request_item_id, a.id, v_uid, r.shop_owner_id, a.batch_id, a.batch_code, a.packet_grams, n, v_uid)
    on conflict (allocation_id) do update set packets = excluded.packets, packed_by = excluded.packed_by, updated_at = now();
  end loop;
  v_stage := public.new_fulfil_recompute_i(r.id);
  select coalesce(sum(packets), 0), coalesce(sum(kg), 0) into v_tot, v_kg from public.new_shop_order_packages where request_id = r.id;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'PACKED', jsonb_build_object('lines', p_lines, 'totalPackets', v_tot, 'totalKg', v_kg));
  return jsonb_build_object('ok', true, 'stage', v_stage, 'totalPackets', v_tot, 'totalKg', v_kg);
end; $$;

create or replace function public.new_mfg_fulfil_ready(p_request_id uuid, p_ready boolean default true) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r public.new_shop_requests; a public.new_shop_order_allocations%rowtype; v_tot integer := 0; v_kg numeric := 0; n integer;
begin
  r := public.new_fulfil_lock_i(p_request_id);
  if not coalesce(p_ready, true) then
    if r.fulfilment_status <> 'READY_FOR_DISPATCH' then return jsonb_build_object('ok', true, 'duplicate', true, 'stage', r.fulfilment_status); end if;
    update public.new_shop_requests set fulfilment_status = 'PACKAGING_IN_PROGRESS', updated_at = now() where id = r.id;
    return jsonb_build_object('ok', true, 'stage', 'PACKAGING_IN_PROGRESS');
  end if;
  if r.fulfilment_status = 'READY_FOR_DISPATCH' then return jsonb_build_object('ok', true, 'duplicate', true, 'stage', r.fulfilment_status); end if;
  if r.fulfilment_status <> 'PACKAGING_IN_PROGRESS' then raise exception 'Record the packed packets first.' using errcode = 'P0001'; end if;
  for a in select * from public.new_shop_order_allocations where request_id = r.id and status = 'ALLOCATED' order by id loop
    perform public.new_fulfil_stock_ok_i(a);
    select coalesce(max(packets), 0) into n from public.new_shop_order_packages where allocation_id = a.id;
    if n <> a.packets then
      raise exception 'Batch %: % of % packets (% g) are packed. Pack the rest, or release it and record a partial supply.', a.batch_code, n, a.packets, a.packet_grams using errcode = 'P0001';
    end if;
    v_tot := v_tot + n; v_kg := v_kg + a.kg;
  end loop;
  update public.new_shop_requests set fulfilment_status = 'READY_FOR_DISPATCH', updated_at = now() where id = r.id;
  perform public.new_fulfil_tell_i(r, 'shop_owner', 'READY', 'Packaging completed: ' || r.request_no, v_tot || ' packets (' || trim_scale(v_kg) || ' kg) are packed and ready for dispatch.', 'cube-outline');
  return jsonb_build_object('ok', true, 'stage', 'READY_FOR_DISPATCH', 'totalPackets', v_tot, 'totalKg', v_kg);
end; $$;

-- ================================================================ manufacturer: dispatch and transit
create or replace function public.new_fulfil_file_ok_i(p_request uuid, p_path text) returns boolean language sql stable security definer set search_path to '' as $$
  select p_path !~ '\.\.' and exists (select 1 from public.new_shopbiz_conversations c where c.shop_request_id = p_request and starts_with(p_path, c.id || '/'))
     and exists (select 1 from storage.objects o where o.bucket_id = 'business-chat-attachments' and o.name = p_path) $$;

create or replace function public.new_mfg_fulfil_dispatch(p_request_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests; d public.new_shop_order_dispatches%rowtype; x record; l public.new_outlet_stock_listings%rowtype; a public.new_shop_order_allocations%rowtype;
  v_method text := upper(btrim(coalesce(p ->> 'method', ''))); v_partner text := nullif(left(btrim(coalesce(p ->> 'partner', '')), 120), ''); v_track text := nullif(left(btrim(coalesce(p ->> 'tracking', '')), 120), '');
  v_date date := coalesce(nullif(p ->> 'dispatchDate', '')::date, current_date); v_eta date := nullif(p ->> 'expectedDeliveryDate', '')::date; v_proof text := nullif(p ->> 'proofPath', '');
  v_tot integer; v_kg numeric(12,3); v_short integer; v_short_amt numeric(14,2);
begin
  select * into d from public.new_shop_order_dispatches where request_id = p_request_id and manufacturer_user_id = v_uid;
  if found then return jsonb_build_object('ok', true, 'duplicate', true, 'dispatchId', d.id, 'dispatchNo', d.dispatch_no); end if;
  r := public.new_fulfil_lock_i(p_request_id);
  if r.fulfilment_status <> 'READY_FOR_DISPATCH' then raise exception 'Finish packaging and mark the order ready before dispatching it.' using errcode = 'P0001'; end if;
  if v_method not in ('COURIER','TRANSPORT','OWN_VEHICLE','PICKUP') then raise exception 'Choose how the order is delivered.' using errcode = '22023'; end if;
  if v_method <> 'PICKUP' and length(coalesce(v_partner, '')) < 2 then raise exception 'Enter the courier, transporter or vehicle.' using errcode = '22023'; end if;
  if v_date > current_date + 1 or v_date < current_date - 60 then raise exception 'Check the dispatch date.' using errcode = '22023'; end if;
  if v_eta is not null and v_eta < v_date then raise exception 'Expected delivery cannot be before the dispatch date.' using errcode = '22023'; end if;
  if v_proof is not null and not public.new_fulfil_file_ok_i(r.id, v_proof) then raise exception 'The dispatch proof file was not found.' using errcode = '22023'; end if;
  for a in select * from public.new_shop_order_allocations where request_id = r.id and status = 'ALLOCATED' order by listing_id, id for update loop
    perform public.new_fulfil_stock_ok_i(a);
    if coalesce((select packets from public.new_shop_order_packages where allocation_id = a.id), 0) <> a.packets then raise exception 'Batch % is not fully packed.', a.batch_code using errcode = 'P0001'; end if;
  end loop;
  select sum(packets), sum(kg) into v_tot, v_kg from public.new_shop_order_allocations where request_id = r.id and status = 'ALLOCATED';
  select coalesce(sum(packets_short), 0), coalesce(sum(round(packets_short * packet_grams / 1000.0 * price_per_kg, 2)), 0) into v_short, v_short_amt from public.new_shop_request_items where request_id = r.id and item_status = 'APPROVED';
  insert into public.new_shop_order_dispatches (request_id, manufacturer_user_id, shop_owner_id, delivery_method, partner_name, tracking_number, dispatch_date, expected_delivery_date, notes, proof_path, proof_name,
    total_packets, total_kg, shortfall_packets, shortfall_amount, dispatched_by)
  values (r.id, v_uid, r.shop_owner_id, v_method, v_partner, v_track, v_date, v_eta, nullif(left(btrim(coalesce(p ->> 'notes', '')), 500), ''), v_proof, left(p ->> 'proofName', 160), v_tot, v_kg, v_short, v_short_amt, v_uid)
  returning * into d;
  insert into public.new_shop_order_dispatch_lines (dispatch_id, request_id, request_item_id, manufacturer_user_id, shop_owner_id, product_id, product_name, batch_id, batch_code, expiry_date, packet_grams, packets_dispatched)
  select d.id, r.id, i.id, v_uid, r.shop_owner_id, i.product_id, i.product_name, al.batch_id, min(al.batch_code), min(al.expiry_date), i.packet_grams, sum(al.packets)
    from public.new_shop_order_allocations al join public.new_shop_request_items i on i.id = al.request_item_id where al.request_id = r.id and al.status = 'ALLOCATED' group by i.id, al.batch_id;
  for a in select * from public.new_shop_order_allocations where request_id = r.id and status = 'ALLOCATED' and source = 'LISTING' order by listing_id, id loop
    select * into l from public.new_outlet_stock_listings where id = a.listing_id;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (v_uid, a.listing_id, r.id, 'DISPATCHED', a.kg, l.remaining_kg, r.request_no || ' dispatched ' || a.packets || ' x ' || a.packet_grams || ' g', v_uid);
  end loop;
  update public.new_shop_order_allocations set status = 'DISPATCHED', updated_at = now() where request_id = r.id and status = 'ALLOCATED';
  for x in select i.id, i.packet_grams, i.price_per_kg, coalesce((select sum(packets_dispatched) from public.new_shop_order_dispatch_lines where request_item_id = i.id), 0)::integer n
             from public.new_shop_request_items i where i.request_id = r.id and i.item_status = 'APPROVED' loop
    update public.new_shop_request_items set packets_dispatched = x.n, item_status = case when x.n = 0 then 'RELEASED' else 'DISPATCHED' end, line_amount = round(x.n * x.packet_grams / 1000.0 * x.price_per_kg, 2) where id = x.id;
  end loop;
  update public.new_shop_requests set status = 'DISPATCHED', fulfilment_status = 'DISPATCHED', dispatched_at = now(), updated_at = now(), courier_partner = coalesce(v_partner, 'Collected by the shop'), tracking_reference = v_track,
    total_amount = (select coalesce(sum(line_amount), 0) from public.new_shop_request_items where request_id = r.id and item_status = 'DISPATCHED'),
    status_note = case when v_short > 0 then 'Partial supply: ' || v_short || ' packet(s) were not supplied' end where id = r.id;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'DISPATCHED', jsonb_build_object('dispatchId', d.id, 'dispatchNo', d.dispatch_no, 'packets', v_tot, 'kg', v_kg, 'method', v_method, 'partner', v_partner, 'tracking', v_track));
  perform public.new_fulfil_tell_i(r, 'shop_owner', 'DISPATCHED', 'Order dispatched: ' || r.request_no, v_tot || ' packets sent' || coalesce(' via ' || v_partner, '') || coalesce(' · tracking ' || v_track, '') || '. Confirm the quantity when it arrives.', 'car-outline', false);
  return jsonb_build_object('ok', true, 'duplicate', false, 'dispatchId', d.id, 'dispatchNo', d.dispatch_no, 'stage', 'DISPATCHED');
end; $$;

-- Delivery updates. DELIVERED only says that the carrier handed the goods over; stock changes only when the shop owner confirms what arrived.
create or replace function public.new_mfg_fulfil_delivery_update(p_request_id uuid, p_to text, p_tracking text default null, p_expected date default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; d public.new_shop_order_dispatches%rowtype; v_to text := upper(btrim(coalesce(p_to, '')));
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  select * into d from public.new_shop_order_dispatches where request_id = r.id for update;
  if not found or d.status = 'RECEIVED' then raise exception 'There is no delivery on the way for this order.' using errcode = 'P0001'; end if;
  if v_to not in ('IN_TRANSIT','DELIVERED') then raise exception 'Delivery status must be IN_TRANSIT or DELIVERED.' using errcode = '22023'; end if;
  if d.status = 'DELIVERED' and v_to = 'IN_TRANSIT' then raise exception 'This delivery is already marked delivered.' using errcode = 'P0001'; end if;
  if p_expected is not null and p_expected < d.dispatch_date then raise exception 'Expected delivery cannot be before the dispatch date.' using errcode = '22023'; end if;
  update public.new_shop_order_dispatches set status = v_to, in_transit_at = coalesce(in_transit_at, now()), delivered_at = case when v_to = 'DELIVERED' then coalesce(delivered_at, now()) end,
    tracking_number = coalesce(nullif(left(btrim(coalesce(p_tracking, '')), 120), ''), tracking_number), expected_delivery_date = coalesce(p_expected, expected_delivery_date), updated_at = now() where id = d.id returning * into d;
  update public.new_shop_requests set fulfilment_status = 'IN_TRANSIT', tracking_reference = d.tracking_number, updated_at = now() where id = r.id;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'DELIVERY_' || v_to, jsonb_build_object('dispatchNo', d.dispatch_no, 'tracking', d.tracking_number));
  if v_to = 'IN_TRANSIT' then
    perform public.new_fulfil_tell_i(r, 'shop_owner', 'IN_TRANSIT', 'Order in transit: ' || r.request_no, 'Your order is on the way' || coalesce(' · tracking ' || d.tracking_number, '') || '.', 'car-outline', r.fulfilment_status = 'DISPATCHED');
  else
    perform public.new_fulfil_tell_i(r, 'shop_owner', 'DELIVERED', 'Delivery reported: ' || r.request_no, 'The manufacturer reports that your order was delivered. Count the packets and confirm the receipt to add them to your stock.', 'home-outline', d.status = 'DELIVERED' and not exists (
      select 1 from public.notifications where user_id = r.shop_owner_id and event_key = 'fulfil:' || r.id || ':DELIVERED'));
  end if;
  return jsonb_build_object('ok', true, 'status', d.status, 'stage', 'IN_TRANSIT');
end; $$;

-- ================================================================ shop owner: receipt -> inventory
-- p_lines: [{lineId, received, damaged, remarks, images:[{path,name}]}]. received = packets accepted in good condition. Missing is always calculated here.
create or replace function public.new_shop_fulfil_receive(p_request_id uuid, p_lines jsonb, p_note text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; d public.new_shop_order_dispatches%rowtype; x public.new_shop_order_dispatch_lines%rowtype; el jsonb; im jsonb; i public.new_shop_request_items%rowtype; a record;
  v_ok integer; v_dam integer; v_mis integer; v_inv uuid; v_mname text; v_bad boolean := false; v_gap text := ''; v_rem text; v_imgs jsonb; v_left integer; v_take integer; v_added integer := 0; v_kg numeric := 0; l public.new_outlet_stock_listings%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  select * into d from public.new_shop_order_dispatches where request_id = r.id for update;
  if not found then raise exception 'You can confirm receipt only after the manufacturer has dispatched the order.' using errcode = 'P0001'; end if;
  if d.status = 'RECEIVED' then return jsonb_build_object('ok', true, 'duplicate', true, 'stage', r.fulfilment_status, 'discrepancy', r.has_discrepancy); end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Enter the packets received for every line.' using errcode = '22023'; end if;
  select company_name into v_mname from public.new_mfg_manufacturer_info_i(r.manufacturer_user_id);

  for x in select * from public.new_shop_order_dispatch_lines where dispatch_id = d.id order by id for update loop
    select e.value into el from jsonb_array_elements(p_lines) e where e.value ->> 'lineId' = x.id::text limit 1;
    if el is null then raise exception 'Enter the packets received for % (% g, batch %).', x.product_name, x.packet_grams, x.batch_code using errcode = '22023'; end if;
    if coalesce(el ->> 'received', '') !~ '^\d{1,7}$' or coalesce(el ->> 'damaged', '0') !~ '^\d{1,7}$' then raise exception 'Packets must be whole numbers, zero or more.' using errcode = '22023'; end if;
    v_ok := (el ->> 'received')::integer; v_dam := coalesce((el ->> 'damaged')::integer, 0); v_mis := x.packets_dispatched - v_ok - v_dam;
    if v_mis < 0 then raise exception '% (% g, batch %): received and damaged packets cannot exceed the % dispatched.', x.product_name, x.packet_grams, x.batch_code, x.packets_dispatched using errcode = '22023'; end if;
    v_rem := nullif(left(btrim(coalesce(el ->> 'remarks', '')), 500), ''); v_imgs := coalesce(el -> 'images', '[]'::jsonb);
    if v_dam + v_mis > 0 then
      v_bad := true;
      if length(coalesce(v_rem, '')) < 3 then raise exception 'Describe what was missing or damaged for % (% g).', x.product_name, x.packet_grams using errcode = '22023'; end if;
      if jsonb_typeof(v_imgs) <> 'array' or jsonb_array_length(v_imgs) > 5 then raise exception 'Attach at most 5 photos per line.' using errcode = '22023'; end if;
      for im in select * from jsonb_array_elements(v_imgs) loop
        if not public.new_fulfil_file_ok_i(r.id, im ->> 'path') then raise exception 'A photo could not be found. Please attach it again.' using errcode = '22023'; end if;
      end loop;
      v_gap := v_gap || case when v_gap = '' then '' else '; ' end || x.product_name || ' ' || x.packet_grams || ' g: sent ' || x.packets_dispatched || ', received ' || v_ok || case when v_dam > 0 then ', damaged ' || v_dam else '' end || case when v_mis > 0 then ', missing ' || v_mis else '' end;
    end if;
    update public.new_shop_order_dispatch_lines set packets_received = v_ok, packets_damaged = v_dam, packets_missing = v_mis, remarks = v_rem where id = x.id;
    select * into i from public.new_shop_request_items where id = x.request_item_id;
    insert into public.new_shop_order_discrepancies (request_id, dispatch_line_id, manufacturer_user_id, shop_owner_id, kind, packets, kg, amount, product_name, batch_code, packet_grams, remarks, images)
    select r.id, x.id, r.manufacturer_user_id, v_uid, k.kind, k.n, round(k.n * x.packet_grams / 1000.0, 3), round(k.n * x.packet_grams / 1000.0 * i.price_per_kg, 2), x.product_name, x.batch_code, x.packet_grams, v_rem, v_imgs
      from (values ('MISSING', v_mis), ('DAMAGED', v_dam)) k(kind, n) where k.n > 0;
    if v_ok > 0 then
      insert into public.new_shop_inventory (shop_owner_id, request_id, request_item_id, manufacturer_user_id, manufacturer_name, product_id, product_name, batch_code, batch_id, dispatch_line_id, expiry_date,
        packet_grams, price_per_kg, received_packets, available_packets)
      values (v_uid, r.id, i.id, r.manufacturer_user_id, coalesce(v_mname, r.manufacturer_name, 'Manufacturer'), x.product_id, x.product_name, x.batch_code, x.batch_id, x.id, x.expiry_date, x.packet_grams, i.price_per_kg, v_ok, v_ok)
      returning id into v_inv;
      insert into public.new_shop_inventory_ledger (shop_owner_id, inventory_id, request_id, entry_type, packets, kg, balance_after, note, actor_user_id)
      values (v_uid, v_inv, r.id, 'RECEIVED', v_ok, round(v_ok * x.packet_grams / 1000.0, 3), v_ok, 'Received against ' || r.request_no || ' · dispatch ' || d.dispatch_no, v_uid);
      v_added := v_added + v_ok; v_kg := v_kg + round(v_ok * x.packet_grams / 1000.0, 3);
      v_left := v_ok;  -- the outlet ledger records what the shop confirmed, listing by listing
      for a in select * from public.new_shop_order_allocations where request_item_id = i.id and batch_id = x.batch_id and status = 'DISPATCHED' and source = 'LISTING' order by id loop
        v_take := least(v_left, a.packets); exit when v_take <= 0; v_left := v_left - v_take;
        select * into l from public.new_outlet_stock_listings where id = a.listing_id;
        insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
        values (r.manufacturer_user_id, a.listing_id, r.id, 'DELIVERED', round(v_take * a.packet_grams / 1000.0, 3), l.remaining_kg, r.request_no || ' receipt confirmed by shop: ' || v_take || ' x ' || a.packet_grams || ' g', v_uid);
      end loop;
    end if;
  end loop;

  update public.new_shop_request_items t set packets_received = s.ok, item_status = case when s.ok < t.packets_dispatched then 'DISCREPANCY' else 'RECEIVED' end, receipt_note = s.rem
    from (select request_item_id, sum(packets_received)::integer ok, left(string_agg(remarks, ' · '), 300) rem from public.new_shop_order_dispatch_lines where dispatch_id = d.id group by 1) s where t.id = s.request_item_id;
  update public.new_shop_order_dispatches set status = 'RECEIVED', delivered_at = coalesce(delivered_at, now()), received_at = now(), receipt_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''), updated_at = now() where id = d.id;
  update public.new_shop_requests set status = 'FULFILLED', fulfilment_status = 'RECEIVED', received_at = now(), delivered_at = coalesce(d.delivered_at, now()), has_discrepancy = v_bad, updated_at = now(),
    receipt_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''), status_note = case when v_bad then left('Received with a discrepancy: ' || v_gap, 500) else 'Received in full' end where id = r.id;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'RECEIPT_CONFIRMED', jsonb_build_object('dispatchNo', d.dispatch_no, 'addedPackets', v_added, 'addedKg', v_kg, 'discrepancy', v_bad));
  perform public.new_fulfil_tell_i(r, 'manufacturer', 'RECEIVED', case when v_bad then 'Discrepancy reported: ' else 'Delivery confirmed: ' end || r.request_no,
    case when v_bad then left(v_gap, 200) else r.shop_name || ' received every packet.' end, case when v_bad then 'alert-circle-outline' else 'checkmark-done-outline' end, false);
  perform public.new_fulfil_tell_i(r, 'shop_owner', 'STOCK', 'Stock updated: ' || r.request_no, v_added || ' packets (' || trim_scale(v_kg) || ' kg) were added to My Stock.' || case when v_bad then ' The manufacturer was told about the difference.' else '' end, 'cube-outline', false);
  if not v_bad then update public.new_shop_requests set fulfilment_status = 'COMPLETED', updated_at = now() where id = r.id; end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'stage', case when v_bad then 'RECEIVED' else 'COMPLETED' end, 'discrepancy', v_bad, 'addedPackets', v_added, 'addedKg', v_kg);
end; $$;

create or replace function public.new_mfg_fulfil_respond(p_discrepancy_id uuid, p_response text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare x public.new_shop_order_discrepancies%rowtype; r public.new_shop_requests%rowtype; v text := left(btrim(coalesce(p_response, '')), 500);
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into x from public.new_shop_order_discrepancies where id = p_discrepancy_id and manufacturer_user_id = auth.uid() for update;
  if not found then raise exception 'Discrepancy not found.' using errcode = 'P0002'; end if;
  if x.status = 'RESOLVED' then raise exception 'This discrepancy is already resolved.' using errcode = 'P0001'; end if;
  if length(v) < 3 then raise exception 'Write how you will settle this with the shop owner.' using errcode = '22023'; end if;
  update public.new_shop_order_discrepancies set status = 'RESPONDED', response = v, responded_at = now() where id = x.id;
  select * into r from public.new_shop_requests where id = x.request_id;
  update public.new_shop_requests set updated_at = now() where id = r.id;
  perform public.new_shopbiz_log_i(r.id, null, null, null, 'DISCREPANCY_RESPONSE', jsonb_build_object('discrepancyId', x.id, 'response', v));
  perform public.new_fulfil_tell_i(r, 'shop_owner', 'RESPONSE:' || x.id || ':' || md5(v), 'Discrepancy response: ' || r.request_no, x.product_name || ' (' || x.packets || ' ' || lower(x.kind) || '): ' || left(v, 200), 'chatbox-ellipses-outline');
  return jsonb_build_object('ok', true, 'status', 'RESPONDED');
end; $$;

create or replace function public.new_shop_fulfil_resolve(p_discrepancy_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare x public.new_shop_order_discrepancies%rowtype; r public.new_shop_requests%rowtype; v_done boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = (select request_id from public.new_shop_order_discrepancies where id = p_discrepancy_id and shop_owner_id = auth.uid()) for update;
  if not found then raise exception 'Discrepancy not found.' using errcode = 'P0002'; end if;
  select * into x from public.new_shop_order_discrepancies where id = p_discrepancy_id for update;
  if x.status <> 'RESOLVED' then
    update public.new_shop_order_discrepancies set status = 'RESOLVED', resolved_at = now() where id = x.id;
    perform public.new_shopbiz_log_i(r.id, null, null, null, 'DISCREPANCY_RESOLVED', jsonb_build_object('discrepancyId', x.id));
  end if;
  v_done := not exists (select 1 from public.new_shop_order_discrepancies where request_id = r.id and status <> 'RESOLVED');
  if v_done and r.fulfilment_status = 'RECEIVED' then
    update public.new_shop_requests set fulfilment_status = 'COMPLETED', updated_at = now() where id = r.id;
    perform public.new_fulfil_tell_i(r, 'manufacturer', 'COMPLETED', 'Order completed: ' || r.request_no, r.shop_name || ' closed the reported differences.', 'checkmark-done-outline');
  else update public.new_shop_requests set updated_at = now() where id = r.id; end if;
  return jsonb_build_object('ok', true, 'status', 'RESOLVED', 'completed', v_done);
end; $$;

-- ================================================================ reads (both roles)
create or replace function public.new_fulfil_orders(p_role text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if p_role not in ('manufacturer','shop_owner') then raise exception 'Unknown role.' using errcode = '22023'; end if;
  return (select coalesce(jsonb_agg(o.j order by o.at desc), '[]'::jsonb) from (
    select r.updated_at at, jsonb_build_object('id', r.id, 'request_no', r.request_no, 'status', r.status, 'stage', r.fulfilment_status, 'shop_name', r.shop_name, 'shop_number', r.shop_number, 'shop_code', sp.shop_owner_code,
      'manufacturer_name', r.manufacturer_name, 'created_at', r.created_at, 'updated_at', r.updated_at, 'has_discrepancy', r.has_discrepancy, 'conversation_id', c.id,
      'quote_no', q.quote_no, 'quotation_status', q.status, 'final_payable', coalesce(q.final_payable, r.total_amount), 'expected_preparation_date', q.expected_preparation_date, 'expected_dispatch_date', q.expected_dispatch_date,
      'expected_delivery_date', coalesce(d.expected_delivery_date, q.expected_delivery_date), 'payment_status', coalesce(p.status, 'PAYMENT_NOT_CREATED'), 'paid_at', p.paid_at,
      'dispatch_no', d.dispatch_no, 'delivery_status', d.status, 'partner_name', d.partner_name, 'tracking_number', d.tracking_number, 'dispatch_date', d.dispatch_date,
      'open_discrepancies', (select count(*) from public.new_shop_order_discrepancies x where x.request_id = r.id and x.status <> 'RESOLVED'),
      'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'product_name', i.product_name, 'packet_grams', i.packet_grams, 'requested', i.packets_requested, 'approved', i.packets_approved, 'short', i.packets_short, 'item_status', i.item_status,
          'held', coalesce(a.held, 0), 'allocated', coalesce(a.alloc, 0), 'packed', coalesce((select sum(k.packets) from public.new_shop_order_packages k join public.new_shop_order_allocations ka on ka.id = k.allocation_id and ka.status <> 'RELEASED' where k.request_item_id = i.id), 0)) order by i.product_name, i.packet_grams)
        from public.new_shop_request_items i left join lateral (select sum(packets) filter (where status = 'HELD') held, sum(packets) filter (where status in ('ALLOCATED','DISPATCHED')) alloc from public.new_shop_order_allocations where request_item_id = i.id) a on true where i.request_id = r.id)) j
    from public.new_shop_requests r
    left join public.new_shop_owner_profiles sp on sp.id = r.shop_owner_id
    left join public.new_shopbiz_conversations c on c.shop_request_id = r.id
    left join lateral (select * from public.new_shopbiz_quotations z where z.shop_request_id = r.id and (z.status <> 'DRAFT' or p_role = 'manufacturer') order by (z.status = 'ACCEPTED') desc, z.created_at desc limit 1) q on true
    left join lateral (select * from public.new_shopbiz_payment_requests z where z.shop_request_id = r.id order by (z.status = 'PAYMENT_PAID_VERIFIED') desc, z.created_at desc limit 1) p on true
    left join public.new_shop_order_dispatches d on d.request_id = r.id
    where r.fulfilment_status is not null and case when p_role = 'manufacturer' then r.manufacturer_user_id = v_uid else r.shop_owner_id = v_uid end
    order by r.updated_at desc limit 300) o);
end; $$;

create or replace function public.new_fulfil_order_detail(p_request_id uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; v_mfg boolean;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and v_uid in (manufacturer_user_id, shop_owner_id);
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  v_mfg := v_uid = r.manufacturer_user_id;
  return jsonb_build_object('viewer_role', case when v_mfg then 'manufacturer' else 'shop_owner' end,
    'order', (to_jsonb(r) - 'idempotency_key') || jsonb_build_object('shop_code', (select shop_owner_code from public.new_shop_owner_profiles where id = r.shop_owner_id)),
    'conversation_id', (select id from public.new_shopbiz_conversations where shop_request_id = r.id),
    'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.product_name, i.packet_grams), '[]'::jsonb) from public.new_shop_request_items i where i.request_id = r.id),
    'quotation', (select to_jsonb(q) from public.new_shopbiz_quotations q where q.shop_request_id = r.id and (v_mfg or q.status <> 'DRAFT') order by (q.status = 'ACCEPTED') desc, q.created_at desc limit 1),
    'payment', (select jsonb_build_object('id', p.id, 'status', p.status, 'amount_inr', p.amount_inr, 'paid_at', p.paid_at, 'razorpay_payment_id', p.razorpay_payment_id, 'failure_reason', p.failure_reason)
      from public.new_shopbiz_payment_requests p where p.shop_request_id = r.id order by (p.status = 'PAYMENT_PAID_VERIFIED') desc, p.created_at desc limit 1),
    'allocations', (select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('packed', coalesce(k.packets, 0), 'recalled', public.new_fulfil_recalled_i(a.batch_id)) order by a.created_at, a.id), '[]'::jsonb)
      from public.new_shop_order_allocations a left join public.new_shop_order_packages k on k.allocation_id = a.id where a.request_id = r.id and a.status <> 'RELEASED'),
    'batches', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('batch_status', pb.status, 'planned_kg', coalesce(pb.planned_output_kg, dr.planned_kg), 'finished_kg', case when pb.status = 'QC_APPROVED' then pb.produced_kg - coalesce(pb.wastage_kg, 0) end)
        || case when v_mfg then jsonb_build_object('free_kg', public.new_fulfil_batch_free_kg_i(pb.id)) else '{}'::jsonb end order by b.created_at), '[]'::jsonb)
      from public.new_shop_order_batches b left join public.new_production_batches pb on pb.id = b.batch_id left join public.new_production_drafts dr on dr.id = b.draft_id where b.request_id = r.id and b.status <> 'CANCELLED'),
    'dispatch', (select to_jsonb(d) from public.new_shop_order_dispatches d where d.request_id = r.id),
    'dispatch_lines', (select coalesce(jsonb_agg(to_jsonb(x) order by x.product_name, x.packet_grams, x.batch_code), '[]'::jsonb) from public.new_shop_order_dispatch_lines x where x.request_id = r.id),
    'discrepancies', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]'::jsonb) from public.new_shop_order_discrepancies x where x.request_id = r.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'type', e.event_type, 'role', e.actor_role, 'detail', e.detail, 'at', e.created_at) order by e.id), '[]'::jsonb) from public.new_shopbiz_events e where e.shop_request_id = r.id));
end; $$;

-- ================================================================ privileges
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'new\_fulfil\_%' or p.proname like 'new\_mfg\_fulfil\_%' or p.proname like 'new\_shop\_fulfil\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'new\_mfg\_fulfil\_%' or f.proname like 'new\_shop\_fulfil\_%' or f.proname in ('new_fulfil_orders','new_fulfil_order_detail') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
