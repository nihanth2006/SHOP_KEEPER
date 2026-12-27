-- ROLLBACK of new_fulfil_03_existing_functions.sql. NOT a migration: run it only to undo update 3, as one transaction.
-- It restores the ten functions exactly as they were before update 3 and removes the reservation records and stages that update 3 added.
-- It refuses to run once an order has used the new workflow, because the old functions cannot handle such an order.
do $$
begin
  if exists (select 1 from public.new_shop_order_allocations where status <> 'HELD')
     or exists (select 1 from public.new_shop_order_batches) or exists (select 1 from public.new_shop_order_dispatches)
     or exists (select 1 from public.new_shopbiz_quotations where allow_production and status = 'ACCEPTED') then
    raise exception 'An order already uses the new workflow. Rolling back would leave it inconsistent; fix forward instead.';
  end if;
end $$;

alter table public.new_shop_order_allocations disable trigger new_shop_order_allocations_no_delete;
alter table public.new_shop_requests disable trigger new_fulfil_stage_guard_trg;
alter table public.new_shop_requests disable trigger new_fulfil_stage_log_trg;
update public.new_shop_requests r set fulfilment_status = null where exists (select 1 from public.new_shop_order_allocations a where a.request_id = r.id);
delete from public.new_shop_order_allocations where status = 'HELD';
alter table public.new_shop_order_allocations enable trigger new_shop_order_allocations_no_delete;
alter table public.new_shop_requests enable trigger new_fulfil_stage_guard_trg;
alter table public.new_shop_requests enable trigger new_fulfil_stage_log_trg;

drop function public.new_shopbiz_quote_save(uuid, jsonb, numeric, numeric, numeric, date, date, integer, text, text, boolean, date, boolean);

CREATE OR REPLACE FUNCTION public.new_mfg_shop_request_advance(p_request_id uuid, p_to text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype;
  v_to text := upper(btrim(coalesce(p_to, ''))); v_kg numeric(12,3); v_disp integer; v_total numeric(14,2) := 0; v_any boolean := false; v_short boolean := false;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can update shop requests.' using errcode = '42501'; end if;
  if v_to = 'DELIVERED' then raise exception 'Delivery is confirmed by the shop owner when the stock arrives.' using errcode = 'P0001'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if not ((r.status = 'APPROVED' and v_to = 'PREPARING') or (r.status = 'PREPARING' and v_to = 'DISPATCHED')) then
    raise exception 'Invalid status change from % to %.', r.status, v_to using errcode = 'P0001';
  end if;
  if v_to = 'DISPATCHED' then
    if length(btrim(coalesce(p_payload ->> 'courierPartner', ''))) < 2 then raise exception 'Enter the courier or vehicle used to dispatch.' using errcode = '22023'; end if;
    for i in select * from public.new_shop_request_items where request_id = r.id and item_status = 'APPROVED' order by listing_id, id loop
      v_disp := i.packets_approved;
      if p_payload ? 'dispatched' and (p_payload -> 'dispatched') ? i.id::text then
        v_disp := ((p_payload -> 'dispatched') ->> i.id::text)::integer;
        if v_disp < 0 or v_disp > i.packets_approved then raise exception 'Dispatched packets cannot exceed the approved quantity.' using errcode = '22023'; end if;
      end if;
      select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
      if v_disp < i.packets_approved then
        v_short := true;
        v_kg := round((i.packets_approved - v_disp) * i.packet_grams / 1000.0, 3);
        update public.new_outlet_stock_listings set remaining_kg = remaining_kg + v_kg where id = i.listing_id returning * into l;
        insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
        values (v_uid, i.listing_id, r.id, 'RELEASED', v_kg, l.remaining_kg, 'Released: partial dispatch of ' || r.request_no, v_uid);
      end if;
      if v_disp = 0 then
        update public.new_shop_request_items set item_status = 'RELEASED', packets_dispatched = 0, line_amount = 0 where id = i.id;
      else
        v_kg := round(v_disp * i.packet_grams / 1000.0, 3); v_any := true;
        insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
        values (v_uid, i.listing_id, r.id, 'DISPATCHED', v_kg, l.remaining_kg, r.request_no || ' dispatched ' || v_disp || ' x ' || i.packet_grams || ' g', v_uid);
        update public.new_shop_request_items set item_status = 'DISPATCHED', packets_dispatched = v_disp, line_amount = round(v_kg * i.price_per_kg, 2) where id = i.id;
        v_total := v_total + round(v_kg * i.price_per_kg, 2);
      end if;
    end loop;
    if not v_any then raise exception 'Dispatch at least one packet, or cancel the request to release everything.' using errcode = 'P0001'; end if;
    update public.new_shop_requests set status = 'DISPATCHED', dispatched_at = now(), total_amount = v_total, updated_at = now(),
      courier_partner = nullif(btrim(p_payload ->> 'courierPartner'), ''), tracking_reference = nullif(btrim(p_payload ->> 'trackingReference'), ''),
      status_note = case when v_short then 'Partial dispatch: part of the approved quantity was released' else null end where id = r.id;
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_REQUEST', 'Request ' || r.request_no || ': stock dispatched',
      'Courier ' || btrim(p_payload ->> 'courierPartner') || '. Confirm the quantity when it arrives.' || case when v_short then ' Part of the approved quantity was not dispatched.' else '' end,
      'cube-outline', '/shop-owner/newShopReceiveStock?id=' || r.id, null, 'shopreq:' || r.id || ':DISPATCHED');
    return jsonb_build_object('ok', true, 'status', 'DISPATCHED', 'partial', v_short, 'total', v_total);
  end if;
  update public.new_shop_requests set status = 'PREPARING', preparing_at = now(), updated_at = now() where id = r.id;
  perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_REQUEST', 'Request ' || r.request_no || ': being prepared', 'The manufacturer is preparing your stock.',
    'cube-outline', '/shop-owner/newShopRequestDetails?id=' || r.id, null, 'shopreq:' || r.id || ':PREPARING');
  return jsonb_build_object('ok', true, 'status', 'PREPARING');
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_mfg_shop_request_review(p_request_id uuid, p_decision text, p_reason text DEFAULT NULL::text, p_adjustments jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype;
  v_dec text := upper(btrim(coalesce(p_decision, ''))); v_approved integer; v_kg numeric(12,3); v_total numeric(14,2) := 0; v_any boolean := false;
  v_line numeric(14,2); v_changed boolean := false;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can review shop requests.' using errcode = '42501'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if v_dec not in ('ACCEPT','REVISE','APPROVE','REJECT','CANCEL') then raise exception 'Decision must be ACCEPT, REVISE, APPROVE, REJECT or CANCEL.' using errcode = '22023'; end if;

  if v_dec = 'ACCEPT' then
    if r.status <> 'SUBMITTED' then raise exception 'Only a new request can be accepted.' using errcode = 'P0001'; end if;
    update public.new_shop_requests set status = 'ACCEPTED', accepted_at = now(), reviewed_at = coalesce(reviewed_at, now()), updated_at = now(),
      status_note = nullif(btrim(coalesce(p_reason, '')), '') where id = r.id;
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_REQUEST', 'Request ' || r.request_no || ' accepted',
      'The manufacturer accepted your request. Stock is reserved only after approval.', 'checkmark-outline', '/shop-owner/newShopRequestDetails?id=' || r.id, null, 'shopreq:' || r.id || ':ACCEPTED');
    return jsonb_build_object('ok', true, 'status', 'ACCEPTED');
  end if;

  if v_dec = 'REVISE' then
    if r.status not in ('SUBMITTED','ACCEPTED') then raise exception 'Only a new or accepted request can be sent back for revision.' using errcode = 'P0001'; end if;
    if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Tell the shop owner why the quantity must change.' using errcode = '22023'; end if;
    if p_adjustments is null or jsonb_typeof(p_adjustments) <> 'object' then raise exception 'Enter the quantity you can supply for at least one line.' using errcode = '22023'; end if;
    for i in select * from public.new_shop_request_items where request_id = r.id order by id loop
      v_approved := i.packets_requested;
      if p_adjustments ? i.id::text then
        v_approved := (p_adjustments ->> i.id::text)::integer;
        if v_approved < 0 or v_approved > i.packets_requested then raise exception 'A revised quantity cannot exceed what the shop requested.' using errcode = '22023'; end if;
        if v_approved <> i.packets_requested then v_changed := true; end if;
      end if;
      update public.new_shop_request_items set suggested_packets = v_approved where id = i.id;
    end loop;
    if not v_changed then raise exception 'Lower at least one line, or approve the request as it is.' using errcode = '22023'; end if;
    update public.new_shop_requests set status = 'REVISION_REQUESTED', revision_requested_at = now(), reviewed_at = coalesce(reviewed_at, now()), updated_at = now(),
      status_note = btrim(p_reason), decision_reason = btrim(p_reason) where id = r.id;
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_REQUEST', 'Request ' || r.request_no || ': quantity revision requested', btrim(p_reason),
      'create-outline', '/shop-owner/newShopRequestDetails?id=' || r.id, null, 'shopreq:' || r.id || ':REVISION_REQUESTED');
    return jsonb_build_object('ok', true, 'status', 'REVISION_REQUESTED');
  end if;

  if v_dec in ('REJECT','CANCEL') then
    if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required.' using errcode = '22023'; end if;
    if v_dec = 'REJECT' and r.status not in ('SUBMITTED','ACCEPTED','REVISION_REQUESTED') then raise exception 'Only a request that is not yet approved can be rejected.' using errcode = 'P0001'; end if;
    if v_dec = 'CANCEL' and r.status not in ('APPROVED','PREPARING') then raise exception 'Only an approved request that has not been dispatched can be cancelled.' using errcode = 'P0001'; end if;
    if v_dec = 'CANCEL' then
      for i in select * from public.new_shop_request_items where request_id = r.id and item_status = 'APPROVED' order by listing_id, id loop
        v_kg := round(i.packets_approved * i.packet_grams / 1000.0, 3);
        select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
        update public.new_outlet_stock_listings set remaining_kg = remaining_kg + v_kg where id = i.listing_id returning * into l;
        insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
        values (v_uid, i.listing_id, r.id, 'RELEASED', v_kg, l.remaining_kg, 'Released: ' || r.request_no || ' cancelled', v_uid);
        update public.new_shop_request_items set item_status = 'RELEASED' where id = i.id;
      end loop;
    else
      update public.new_shop_request_items set item_status = 'REJECTED' where request_id = r.id;
    end if;
    update public.new_shop_requests set status = case when v_dec = 'REJECT' then 'REJECTED' else 'CANCELLED' end, decision_reason = btrim(p_reason), status_note = btrim(p_reason),
      reviewed_at = now(), cancelled_at = case when v_dec = 'CANCEL' then now() else cancelled_at end, updated_at = now() where id = r.id;
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_REQUEST', 'Request ' || r.request_no || ' ' || case when v_dec = 'REJECT' then 'rejected' else 'cancelled' end,
      btrim(p_reason), 'close-circle-outline', '/shop-owner/newShopRequestDetails?id=' || r.id, null, 'shopreq:' || r.id || ':' || v_dec);
    return jsonb_build_object('ok', true, 'status', case when v_dec = 'REJECT' then 'REJECTED' else 'CANCELLED' end);
  end if;

  if r.status not in ('SUBMITTED','ACCEPTED') then raise exception 'Only a new or accepted request can be approved.' using errcode = 'P0001'; end if;
  for i in select * from public.new_shop_request_items where request_id = r.id order by listing_id, id loop
    v_approved := i.packets_requested;
    if p_adjustments is not null and p_adjustments ? i.id::text then
      v_approved := (p_adjustments ->> i.id::text)::integer;
      if v_approved < 0 or v_approved > i.packets_requested then raise exception 'An adjusted quantity cannot exceed what the shop requested.' using errcode = '22023'; end if;
    end if;
    if v_approved = 0 then
      update public.new_shop_request_items set item_status = 'REJECTED', packets_approved = 0, line_amount = 0 where id = i.id;
      continue;
    end if;
    select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
    v_kg := round(v_approved * i.packet_grams / 1000.0, 3);
    if l.status <> 'ACTIVE' or l.expiry_date <= current_date then raise exception '% is no longer available for outlets.', l.product_name using errcode = 'P0001'; end if;
    if not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then
      raise exception '% is no longer quality-approved.', l.product_name using errcode = 'P0001';
    end if;
    if v_kg > l.remaining_kg then
      raise exception 'Only % kg of % is left; this approval needs % kg.', l.remaining_kg, l.product_name, v_kg using errcode = 'P0001';
    end if;
    update public.new_outlet_stock_listings set remaining_kg = remaining_kg - v_kg where id = l.id returning * into l;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (v_uid, l.id, r.id, 'ALLOCATED', v_kg, l.remaining_kg, 'Allocated to ' || r.request_no || ' (' || v_approved || ' x ' || i.packet_grams || ' g)', v_uid);
    v_line := round(v_kg * i.price_per_kg, 2); v_total := v_total + v_line; v_any := true;
    update public.new_shop_request_items set packets_approved = v_approved, line_amount = v_line, item_status = 'APPROVED' where id = i.id;
  end loop;
  if not v_any then raise exception 'Every line was set to zero. Reject the request instead.' using errcode = 'P0001'; end if;
  update public.new_shop_requests set status = 'APPROVED', total_amount = v_total, reviewed_at = now(), updated_at = now(),
    decision_reason = nullif(btrim(coalesce(p_reason, '')), ''), status_note = nullif(btrim(coalesce(p_reason, '')), '') where id = r.id;
  perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_REQUEST', 'Request ' || r.request_no || ' approved', 'Stock reserved for you · approved amount Rs. ' || v_total,
    'checkmark-circle-outline', '/shop-owner/newShopRequestDetails?id=' || r.id, null, 'shopreq:' || r.id || ':APPROVED');
  return jsonb_build_object('ok', true, 'status', 'APPROVED', 'total', v_total);
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shop_cancel_request(p_request_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype; v_kg numeric(12,3);
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if r.status = 'CANCELLED' then return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'CANCELLED'); end if;
  if r.status not in ('SUBMITTED','ACCEPTED','REVISION_REQUESTED','APPROVED') then
    raise exception 'This request can no longer be cancelled here (status %). Contact the manufacturer.', r.status using errcode = 'P0001';
  end if;
  if r.status = 'APPROVED' then
    for i in select * from public.new_shop_request_items where request_id = r.id and item_status = 'APPROVED' order by listing_id, id loop
      v_kg := round(i.packets_approved * i.packet_grams / 1000.0, 3);
      select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
      update public.new_outlet_stock_listings set remaining_kg = remaining_kg + v_kg where id = i.listing_id returning * into l;
      insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
      values (r.manufacturer_user_id, i.listing_id, r.id, 'RELEASED', v_kg, l.remaining_kg, 'Released: ' || r.request_no || ' cancelled by the shop owner', v_uid);
      update public.new_shop_request_items set item_status = 'RELEASED' where id = i.id;
    end loop;
  else
    update public.new_shop_request_items set item_status = 'REJECTED' where request_id = r.id;
  end if;
  update public.new_shop_requests set status = 'CANCELLED', cancelled_at = now(), updated_at = now(),
    status_note = coalesce(nullif(btrim(p_reason), ''), 'Cancelled by the shop owner') where id = r.id;
  perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SHOP_REQUEST', 'Shop request ' || r.request_no || ' cancelled', r.shop_name || ' cancelled the request.',
    'close-circle-outline', '/manufacturer/newShopRequests', null, 'shopreq:' || r.id || ':CANCELLED');
  return jsonb_build_object('ok', true, 'status', 'CANCELLED');
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shop_confirm_receipt(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype; el jsonb;
  v_recv integer; v_kg numeric(12,3); v_short boolean := false; v_inv uuid; v_mname text; v_exp date; v_lines integer := 0; v_gap text := '';
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if r.status = 'FULFILLED' then return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'FULFILLED', 'discrepancy', r.has_discrepancy); end if;
  if r.status <> 'DISPATCHED' then raise exception 'You can confirm receipt only after the manufacturer has dispatched the stock (status %).', r.status using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Enter the quantity received for every line.' using errcode = '22023'; end if;
  select company_name into v_mname from public.new_mfg_manufacturer_info_i(r.manufacturer_user_id);
  for i in select * from public.new_shop_request_items where request_id = r.id and item_status = 'DISPATCHED' order by id loop
    select e.value into el from jsonb_array_elements(p_items) e where e.value ->> 'itemId' = i.id::text limit 1;
    if el is null then raise exception 'Enter the received quantity for % (% g).', i.product_name, i.packet_grams using errcode = '22023'; end if;
    v_recv := (el ->> 'packetsReceived')::integer;
    if v_recv is null or v_recv < 0 then raise exception 'Received packets must be zero or more.' using errcode = '22023'; end if;
    if v_recv > i.packets_dispatched then raise exception 'You cannot receive more than was dispatched (% packets of %).', i.packets_dispatched, i.product_name using errcode = '22023'; end if;
    if v_recv < i.packets_dispatched then
      v_short := true;
      if length(btrim(coalesce(el ->> 'note', p_note, ''))) < 3 then raise exception 'Add a note explaining the shortage for %.', i.product_name using errcode = '22023'; end if;
      v_gap := v_gap || case when v_gap = '' then '' else '; ' end || i.product_name || ' ' || i.packet_grams || ' g: dispatched ' || i.packets_dispatched || ', received ' || v_recv;
    end if;
    select expiry_date into v_exp from public.new_outlet_stock_listings where id = i.listing_id;
    if v_recv > 0 then
      v_kg := round(v_recv * i.packet_grams / 1000.0, 3);
      insert into public.new_shop_inventory (shop_owner_id, request_id, request_item_id, manufacturer_user_id, manufacturer_name, product_id, product_name, batch_code, expiry_date,
        packet_grams, price_per_kg, received_packets, available_packets)
      values (v_uid, r.id, i.id, r.manufacturer_user_id, coalesce(v_mname, 'Manufacturer'), i.product_id, i.product_name, i.batch_code, v_exp, i.packet_grams, i.price_per_kg, v_recv, v_recv)
      returning id into v_inv;
      insert into public.new_shop_inventory_ledger (shop_owner_id, inventory_id, request_id, entry_type, packets, kg, balance_after, note, actor_user_id)
      values (v_uid, v_inv, r.id, 'RECEIVED', v_recv, v_kg, v_recv, 'Received against ' || r.request_no, v_uid);
      select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
      insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
      values (r.manufacturer_user_id, i.listing_id, r.id, 'DELIVERED', v_kg, l.remaining_kg, r.request_no || ' receipt confirmed by shop: ' || v_recv || ' x ' || i.packet_grams || ' g', v_uid);
    end if;
    update public.new_shop_request_items set packets_received = v_recv, item_status = case when v_recv < packets_dispatched then 'DISCREPANCY' else 'RECEIVED' end,
      receipt_note = nullif(btrim(coalesce(el ->> 'note', '')), '') where id = i.id;
    v_lines := v_lines + 1;
  end loop;
  if v_lines = 0 then raise exception 'There is nothing to receive on this request.' using errcode = 'P0001'; end if;
  update public.new_shop_requests set status = 'FULFILLED', received_at = now(), delivered_at = now(), has_discrepancy = v_short, updated_at = now(),
    receipt_note = nullif(btrim(coalesce(p_note, '')), ''),
    status_note = case when v_short then 'Received with a discrepancy: ' || v_gap else 'Received in full' end where id = r.id;
  perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SHOP_REQUEST',
    case when v_short then 'Delivery discrepancy on ' || r.request_no else 'Receipt confirmed for ' || r.request_no end,
    r.shop_name || (case when v_short then ' reported: ' || left(v_gap, 200) else ' confirmed the stock was received in full.' end),
    case when v_short then 'alert-circle-outline' else 'checkmark-done-outline' end, '/manufacturer/newShopRequests', null, 'shopreq:' || r.id || ':RECEIVED');
  perform public.new_notify(v_uid, 'shop_owner', 'SHOP_REQUEST', case when v_short then 'Receipt recorded with a discrepancy' else 'Stock received: ' || r.request_no end,
    case when v_short then left(v_gap, 200) else 'Added to My Shop Stock.' end, 'cube-outline', '/shop-owner/newShopStock', null, 'shopreq:' || r.id || ':RECEIVED:SHOP');
  return jsonb_build_object('ok', true, 'duplicate', false, 'status', 'FULFILLED', 'discrepancy', v_short);
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shop_submit_request(p_items jsonb, p_delivery_address text DEFAULT NULL::text, p_notes text DEFAULT ''::text, p_idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); sp public.new_shop_owner_profiles%rowtype; v_mfg uuid; ag record; l public.new_outlet_stock_listings%rowtype;
  v_req uuid; v_no text; v_total numeric(14,2) := 0; v_line numeric(14,2); v_key text := nullif(left(btrim(coalesce(p_idempotency_key, '')), 80), '');
  dup public.new_shop_requests%rowtype; v_addr text; v_pkg text := '';
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into sp from public.new_shop_owner_profiles where id = v_uid and status = 'ACTIVE';
  if not found or not public.has_role('shop_owner') then raise exception 'Register your shop first.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-submit:' || v_uid::text, 0));
  if v_key is not null then
    select * into dup from public.new_shop_requests where shop_owner_id = v_uid and idempotency_key = v_key;
    if found then return jsonb_build_object('ok', true, 'duplicate', true, 'requestId', dup.id, 'requestNo', dup.request_no, 'total', dup.total_amount); end if;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one pickle to the request.' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Too many lines in one request.' using errcode = '22023'; end if;
  v_addr := coalesce(nullif(btrim(p_delivery_address), ''), sp.address || ', ' || sp.city);
  if length(v_addr) < 5 then raise exception 'Enter a delivery address.' using errcode = '22023'; end if;

  for ag in
    with a as (select (e ->> 'listingId')::uuid lid, (e ->> 'packetGrams')::integer g, sum(coalesce((e ->> 'packets')::integer, 0)) pk
                 from jsonb_array_elements(p_items) e group by 1, 2)
    select lid, g, pk, sum(g * pk) over (partition by lid) lid_grams from a
  loop
    select * into l from public.new_outlet_stock_listings where id = ag.lid;
    if not found or l.status <> 'ACTIVE' or l.expiry_date <= current_date then raise exception 'A selected listing is no longer available.' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then
      raise exception '% is no longer approved for sale.', l.product_name using errcode = 'P0001';
    end if;
    if v_mfg is null then v_mfg := l.manufacturer_user_id;
    elsif v_mfg <> l.manufacturer_user_id then raise exception 'One request can only contain stock from a single manufacturer.' using errcode = '22023'; end if;
    if not (ag.g = any (l.allowed_packet_grams)) then raise exception '% is not offered in % g packets by this manufacturer.', l.product_name, ag.g using errcode = '22023'; end if;
    if coalesce(ag.pk, 0) <= 0 then raise exception 'Packets must be a positive number.' using errcode = '22023'; end if;
    if ag.lid_grams / 1000.0 > l.remaining_kg then
      raise exception '% only has % kg available; you asked for % kg.', l.product_name, l.remaining_kg, round(ag.lid_grams / 1000.0, 3) using errcode = 'P0001';
    end if;
  end loop;

  begin
    insert into public.new_shop_requests (shop_owner_id, manufacturer_user_id, shop_name, shop_number, shop_phone, delivery_address, notes, idempotency_key)
    values (v_uid, v_mfg, sp.shop_name, sp.shop_number, sp.phone, v_addr, left(coalesce(p_notes, ''), 300), v_key)
    returning id, request_no into v_req, v_no;
  exception when unique_violation then
    select * into dup from public.new_shop_requests where shop_owner_id = v_uid and idempotency_key = v_key;
    return jsonb_build_object('ok', true, 'duplicate', true, 'requestId', dup.id, 'requestNo', dup.request_no, 'total', dup.total_amount);
  end;

  for ag in
    select (e ->> 'listingId')::uuid lid, (e ->> 'packetGrams')::integer g, sum((e ->> 'packets')::integer) pk
      from jsonb_array_elements(p_items) e group by 1, 2
  loop
    select * into l from public.new_outlet_stock_listings where id = ag.lid;
    v_line := round((ag.pk * ag.g / 1000.0) * l.price_per_kg, 2); v_total := v_total + v_line;
    insert into public.new_shop_request_items (request_id, listing_id, product_id, product_name, batch_code, packet_grams, packets_requested, price_per_kg, line_amount)
    values (v_req, l.id, l.product_id, l.product_name, l.batch_code, ag.g, ag.pk, l.price_per_kg, v_line);
    v_pkg := v_pkg || case when v_pkg = '' then '' else ', ' end || ag.pk || ' x ' || ag.g || ' g ' || l.product_name;
  end loop;
  update public.new_shop_requests set total_amount = v_total where id = v_req;
  perform public.new_notify(v_mfg, 'manufacturer', 'SHOP_REQUEST', 'New shop request ' || v_no, sp.shop_name || ' (shop ' || sp.shop_number || ') · Rs. ' || v_total || ' · ' || left(v_pkg, 120),
    'storefront-outline', '/manufacturer/newShopRequests', null, 'shopreq:' || v_req || ':SUBMITTED');
  perform public.new_notify(v_uid, 'shop_owner', 'SHOP_REQUEST', 'Request ' || v_no || ' submitted', 'Sent to the manufacturer · estimated Rs. ' || v_total,
    'paper-plane-outline', '/shop-owner/newShopRequestDetails?id=' || v_req, null, 'shopreq:' || v_req || ':SUBMITTED:SHOP');
  return jsonb_build_object('ok', true, 'duplicate', false, 'requestId', v_req, 'requestNo', v_no, 'total', v_total);
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shopbiz_payment_mark_paid(p_payment_request_id text, p_razorpay_order_id text, p_razorpay_payment_id text, p_amount_paise bigint, p_method text, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pr public.new_shopbiz_payment_requests%rowtype; r public.new_shop_requests%rowtype;
begin
  select * into pr from public.new_shopbiz_payment_requests where id = p_payment_request_id for update;
  if not found then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if pr.razorpay_order_id is distinct from p_razorpay_order_id then raise exception 'Razorpay order mismatch.' using errcode = 'P0001'; end if;
  if p_amount_paise is distinct from pr.amount_paise then raise exception 'Paid amount does not match the payment request.' using errcode = 'P0001'; end if;
  if coalesce(p_razorpay_payment_id, '') = '' then raise exception 'Razorpay payment id is required.' using errcode = '22023'; end if;
  if pr.status in ('PAYMENT_PAID_VERIFIED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_REFUNDED') then return to_jsonb(pr); end if;
  select * into r from public.new_shop_requests where id = pr.shop_request_id for update;
  if r.status <> 'APPROVED' then
    update public.new_shopbiz_payment_requests set status = 'PAYMENT_REFUND_PENDING', razorpay_payment_id = p_razorpay_payment_id, signature_verified = true, payment_method = nullif(p_method, ''),
      paid_at = now(), failure_reason = 'Payment captured after the order was closed (' || r.status || '). Refund required.' where id = pr.id returning * into pr;
    insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source, failure_reason, paid_at)
    values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, p_razorpay_payment_id, 'PAYMENT_REFUND_PENDING', p_source, pr.failure_reason, now());
    perform public.new_shopbiz_post_i(pr.conversation_id, pr.manufacturer_user_id, 'system', 'system', 'A payment of Rs. ' || pr.amount_inr || ' arrived after the order was closed. A refund is pending.', pr.quotation_id, pr.id, '{}'::jsonb, null, 'both');
    perform public.new_notify(pr.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Refund needed: ' || pr.request_no, 'Rs. ' || pr.amount_inr || ' was paid after the order closed. Refund it from the payment card.', 'alert-circle-outline',
      '/manufacturer/newShopChatConversation?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':REFUND_PENDING');
    perform public.new_notify(pr.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment will be refunded', 'Your payment of Rs. ' || pr.amount_inr || ' arrived after the order closed and will be refunded.', 'alert-circle-outline',
      '/shop-owner/newShopBusinessChat?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':REFUND_PENDING:S');
    return to_jsonb(pr);
  end if;
  update public.new_shopbiz_payment_requests set status = 'PAYMENT_PAID_VERIFIED', razorpay_payment_id = p_razorpay_payment_id, signature_verified = true, payment_method = nullif(p_method, ''),
    paid_at = now(), failure_reason = null where id = pr.id returning * into pr;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source, paid_at)
  values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, p_razorpay_payment_id, 'PAYMENT_PAID_VERIFIED', p_source, now());
  perform public.new_shopbiz_post_i(pr.conversation_id, pr.manufacturer_user_id, 'system', 'system', 'Payment of Rs. ' || pr.amount_inr || ' verified by Razorpay. The manufacturer can now pack and dispatch the order.', pr.quotation_id, pr.id,
    jsonb_build_object('event', 'payment_verified'), null, 'both');
  perform public.new_notify(pr.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Payment received: ' || pr.request_no, pr.shop_name || ' paid Rs. ' || pr.amount_inr || ' (verified). You can start packing.', 'cash-outline',
    '/manufacturer/newShopChatConversation?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':PAID');
  perform public.new_notify(pr.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment verified', 'Rs. ' || pr.amount_inr || ' received for ' || pr.request_no || '. The manufacturer will pack your order.', 'checkmark-circle-outline',
    '/shop-owner/newShopBusinessChat?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':PAID:S');
  insert into public.new_shopbiz_events (shop_request_id, conversation_id, quotation_id, payment_request_id, event_type, actor_user_id, actor_role, detail)
  values (pr.shop_request_id, pr.conversation_id, pr.quotation_id, pr.id, 'PAYMENT_VERIFIED', pr.shop_owner_id, 'system', jsonb_build_object('source', p_source, 'razorpayPaymentId', p_razorpay_payment_id));
  return to_jsonb(pr);
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shopbiz_quotation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'DELETE' then raise exception 'Quotations are never deleted; withdraw or revise them instead.' using errcode = 'P0001'; end if;
  if old.status <> 'DRAFT' and (
       new.quote_no is distinct from old.quote_no or new.version_no is distinct from old.version_no
    or new.shop_request_id is distinct from old.shop_request_id or new.manufacturer_user_id is distinct from old.manufacturer_user_id
    or new.shop_owner_id is distinct from old.shop_owner_id or new.subtotal is distinct from old.subtotal
    or new.discount_amount is distinct from old.discount_amount or new.tax_percent is distinct from old.tax_percent
    or new.tax_amount is distinct from old.tax_amount or new.delivery_charge is distinct from old.delivery_charge
    or new.final_payable is distinct from old.final_payable or new.total_kg is distinct from old.total_kg
    or new.expected_dispatch_date is distinct from old.expected_dispatch_date or new.expected_delivery_date is distinct from old.expected_delivery_date
    or new.valid_until is distinct from old.valid_until or new.validity_days is distinct from old.validity_days
    or new.terms is distinct from old.terms or new.notes is distinct from old.notes) then
    raise exception 'A sent quotation cannot be edited. Send a revised version instead.' using errcode = 'P0001';
  end if;
  if old.status = 'ACCEPTED' and new.status <> 'ACCEPTED' then
    raise exception 'An accepted quotation is locked.' using errcode = 'P0001';
  end if;
  if old.status in ('REJECTED','WITHDRAWN','EXPIRED','REVISED') and new.status <> old.status then
    raise exception 'This quotation is closed (%).', old.status using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shopbiz_quote_accept(p_quotation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); q public.new_shopbiz_quotations%rowtype; r public.new_shop_requests%rowtype; i public.new_shop_request_items%rowtype;
  qi public.new_shopbiz_quotation_items%rowtype; l public.new_outlet_stock_listings%rowtype; pr public.new_shopbiz_payment_requests%rowtype; sp public.new_shop_owner_profiles%rowtype;
  v_kg numeric(12,3); v_line numeric(14,2); v_goods numeric(14,2) := 0; v_summary text; v_mname text; v_msg text; v_any boolean := false;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status = 'ACCEPTED' then
    select * into pr from public.new_shopbiz_payment_requests where quotation_id = q.id order by created_at desc limit 1;
    return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'ACCEPTED', 'paymentRequestId', pr.id);
  end if;
  if q.status not in ('SENT', 'VIEWED') then raise exception 'This quotation cannot be accepted (status %).', q.status using errcode = 'P0001'; end if;
  if q.valid_until is not null and q.valid_until < now() then
    update public.new_shopbiz_quotations set status = 'EXPIRED', expired_at = now() where id = q.id;
    return jsonb_build_object('ok', false, 'code', 'EXPIRED', 'error', 'This quotation has expired. Ask the manufacturer for a fresh one.');
  end if;
  select * into r from public.new_shop_requests where id = q.shop_request_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if r.status not in ('SUBMITTED', 'ACCEPTED') then raise exception 'This request is no longer open (status %).', r.status using errcode = 'P0001'; end if;

  for i in select * from public.new_shop_request_items where request_id = r.id order by listing_id, id for update loop
    select * into qi from public.new_shopbiz_quotation_items where quotation_id = q.id and request_item_id = i.id;
    if not found then
      update public.new_shop_request_items set item_status = 'REJECTED', packets_approved = 0, line_amount = 0 where id = i.id;
      continue;
    end if;
    select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
    if l.status <> 'ACTIVE' or l.expiry_date <= current_date then raise exception '% is no longer available for outlets. Ask the manufacturer to revise the quotation.', l.product_name using errcode = 'P0001'; end if;
    if not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then
      raise exception '% is no longer quality-approved. Ask the manufacturer to revise the quotation.', l.product_name using errcode = 'P0001';
    end if;
    v_kg := qi.quantity_kg;
    if v_kg > l.remaining_kg then raise exception 'Only % kg of % is left; the quotation needs % kg. Ask the manufacturer to revise it.', l.remaining_kg, l.product_name, v_kg using errcode = 'P0001'; end if;
    update public.new_outlet_stock_listings set remaining_kg = remaining_kg - v_kg where id = l.id returning * into l;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (r.manufacturer_user_id, l.id, r.id, 'ALLOCATED', v_kg, l.remaining_kg, 'Allocated to ' || r.request_no || ' on acceptance of ' || q.quote_no || ' (' || qi.packets || ' x ' || i.packet_grams || ' g)', v_uid);
    v_line := qi.line_subtotal; v_goods := v_goods + v_line; v_any := true;
    update public.new_shop_request_items set packets_approved = qi.packets, line_amount = v_line, price_per_kg = qi.unit_price_per_kg, item_status = 'APPROVED' where id = i.id;
  end loop;
  if not v_any then raise exception 'The quotation has no quoted lines.' using errcode = 'P0001'; end if;

  perform set_config('app.new_shopbiz_internal', 'on', true);
  update public.new_shop_requests set status = 'APPROVED', total_amount = v_goods, reviewed_at = coalesce(reviewed_at, now()), updated_at = now(),
    decision_reason = 'Quotation ' || q.quote_no || ' accepted', status_note = 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') accepted by the shop owner' where id = r.id;
  perform set_config('app.new_shopbiz_internal', '', true);

  update public.new_shopbiz_quotations set status = 'ACCEPTED', accepted_at = now(), accepted_by = v_uid where id = q.id;
  select * into sp from public.new_shop_owner_profiles where id = v_uid;
  select company_name into v_mname from public.new_mfg_manufacturer_info_i(r.manufacturer_user_id);
  select string_agg(product_name || ' ' || packets || ' x ' || packet_grams || ' g', ', ' order by product_name, packet_grams) into v_summary from public.new_shopbiz_quotation_items where quotation_id = q.id;
  insert into public.new_shopbiz_payment_requests (quotation_id, quote_no, shop_request_id, request_no, conversation_id, shop_owner_id, manufacturer_user_id, shop_name, manufacturer_name,
    product_summary, total_kg, amount_inr, amount_paise, expires_at)
  values (q.id, q.quote_no, r.id, r.request_no, q.conversation_id, v_uid, r.manufacturer_user_id, coalesce(sp.shop_name, r.shop_name), coalesce(v_mname, r.manufacturer_name, 'Manufacturer'),
    left(coalesce(v_summary, ''), 400), q.total_kg, q.final_payable, round(q.final_payable * 100)::bigint, now() + interval '7 days')
  returning * into pr;

  perform public.new_shopbiz_post_i(q.conversation_id, v_uid, 'shop_owner', 'system', 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') accepted. Terms are now locked.', q.id, null, jsonb_build_object('event', 'quotation_accepted'), null, 'manufacturer');
  v_msg := public.new_shopbiz_post_i(q.conversation_id, r.manufacturer_user_id, 'system', 'payment_request', 'Payment request ' || pr.id || ' · Rs. ' || pr.amount_inr, q.id, pr.id,
    jsonb_build_object('event', 'payment_request_created'), null, 'both');
  update public.new_shopbiz_payment_requests set chat_message_id = v_msg where id = pr.id;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, payment_status, event_source)
  values (pr.id, q.id, r.id, q.conversation_id, pr.amount_inr, pr.amount_paise, 'PAYMENT_REQUEST_CREATED', 'quotation_accept');
  perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SHOP_QUOTATION', 'Quotation accepted: ' || q.quote_no, coalesce(sp.shop_name, r.shop_name) || ' accepted · awaiting payment of Rs. ' || pr.amount_inr,
    'checkmark-circle-outline', '/manufacturer/newShopChatConversation?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':ACCEPTED');
  perform public.new_notify(v_uid, 'shop_owner', 'SHOP_PAYMENT', 'Payment request received', 'Pay Rs. ' || pr.amount_inr || ' for quotation ' || q.quote_no || ' to start packing.', 'card-outline',
    '/shop-owner/newShopBusinessChat?id=' || q.conversation_id, null, 'shoppay:' || pr.id || ':CREATED');
  perform public.new_shopbiz_log_i(r.id, q.conversation_id, q.id, pr.id, 'QUOTATION_ACCEPTED', jsonb_build_object('quoteNo', q.quote_no, 'version', q.version_no, 'finalPayable', q.final_payable));
  return jsonb_build_object('ok', true, 'duplicate', false, 'status', 'ACCEPTED', 'paymentRequestId', pr.id, 'amount', pr.amount_inr);
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shopbiz_quote_save(p_request_id uuid, p_lines jsonb, p_delivery_charge numeric DEFAULT 0, p_discount numeric DEFAULT 0, p_tax_percent numeric DEFAULT 0, p_expected_dispatch date DEFAULT NULL::date, p_expected_delivery date DEFAULT NULL::date, p_validity_days integer DEFAULT 7, p_terms text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_send boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; v_conv text; prev public.new_shopbiz_quotations%rowtype; qid uuid;
  v_fam text; v_ver integer; e jsonb; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype;
  v_packets integer; v_price numeric; v_kg numeric(12,3); v_line numeric(14,2); v_sub numeric(14,2) := 0; v_totkg numeric(12,3) := 0;
  v_disc numeric(14,2); v_tax numeric(14,2); v_final numeric(14,2); v_del numeric(14,2); v_n integer := 0; v_is_rev boolean := false; v_ids text[] := '{}'; v_rid text;
  v_row public.new_shopbiz_quotations%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can issue quotations.' using errcode = '42501'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if r.commerce_mode <> 'QUOTED' then raise exception 'This request was created before quotations existed and follows the direct approval flow.' using errcode = 'P0001'; end if;
  if r.status not in ('SUBMITTED', 'ACCEPTED') then raise exception 'A quotation can be prepared only while the request is open (current status %).', r.status using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one pickle line to the quotation.' using errcode = '22023'; end if;
  v_del := round(coalesce(p_delivery_charge, 0), 2); v_disc := round(coalesce(p_discount, 0), 2);
  if v_del < 0 or v_del > 1000000 then raise exception 'Delivery charge must be between 0 and 10,00,000.' using errcode = '22023'; end if;
  if v_disc < 0 then raise exception 'Discount cannot be negative.' using errcode = '22023'; end if;
  if coalesce(p_tax_percent, 0) < 0 or coalesce(p_tax_percent, 0) > 28 then raise exception 'Tax percentage must be between 0 and 28.' using errcode = '22023'; end if;
  if coalesce(p_validity_days, 7) < 1 or coalesce(p_validity_days, 7) > 30 then raise exception 'Quotation validity must be 1 to 30 days.' using errcode = '22023'; end if;
  if p_expected_dispatch is not null and p_expected_dispatch < current_date then raise exception 'Expected dispatch date cannot be in the past.' using errcode = '22023'; end if;
  if p_expected_delivery is not null and p_expected_delivery < coalesce(p_expected_dispatch, current_date) then raise exception 'Expected delivery cannot be before dispatch.' using errcode = '22023'; end if;
  if length(coalesce(p_terms, '')) > 1500 or length(coalesce(p_notes, '')) > 1500 then raise exception 'Terms and notes are limited to 1500 characters each.' using errcode = '22023'; end if;

  for e in select * from jsonb_array_elements(p_lines) loop
    v_rid := e ->> 'requestItemId';
    if v_rid is null then raise exception 'Every quotation line needs a request item.' using errcode = '22023'; end if;
    if v_rid = any (v_ids) then raise exception 'A request line appears twice in the quotation.' using errcode = '22023'; end if;
    v_ids := v_ids || v_rid;
    select * into i from public.new_shop_request_items where id = v_rid::uuid and request_id = r.id;
    if not found then raise exception 'A quotation line does not belong to this request.' using errcode = '22023'; end if;
    v_packets := coalesce((e ->> 'packets')::integer, 0);
    if v_packets < 0 or v_packets > i.packets_requested then raise exception 'Quoted packets for % (% g) must be between 0 and the requested %.', i.product_name, i.packet_grams, i.packets_requested using errcode = '22023'; end if;
    if v_packets = 0 then continue; end if;
    v_price := coalesce(nullif(e ->> 'pricePerKg', '')::numeric, i.price_per_kg);
    if v_price <= 0 or v_price > 100000 then raise exception 'Enter a valid wholesale price per kg for %.', i.product_name using errcode = '22023'; end if;
    v_kg := round(v_packets * i.packet_grams / 1000.0, 3); v_line := round(v_kg * round(v_price, 2), 2);
    v_sub := v_sub + v_line; v_totkg := v_totkg + v_kg; v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Quote at least one packet.' using errcode = '22023'; end if;
  if v_disc > v_sub then raise exception 'Discount cannot exceed the items subtotal.' using errcode = '22023'; end if;
  v_tax := round((v_sub - v_disc) * coalesce(p_tax_percent, 0) / 100.0, 2);
  v_final := v_sub - v_disc + v_tax + v_del;
  if v_final < 1 then raise exception 'The final payable amount must be at least Rs. 1.' using errcode = '22023'; end if;

  v_conv := public.new_shopbiz_ensure_conversation_i(r.id);
  select * into prev from public.new_shopbiz_quotations where shop_request_id = r.id and status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') for update;
  if found and prev.status = 'DRAFT' then
    qid := prev.id; v_fam := prev.quote_no; v_ver := prev.version_no;
    delete from public.new_shopbiz_quotation_items where quotation_id = qid;
    update public.new_shopbiz_quotations set subtotal = v_sub, discount_amount = v_disc, tax_percent = coalesce(p_tax_percent, 0), tax_amount = v_tax, delivery_charge = v_del,
      final_payable = v_final, total_kg = v_totkg, expected_dispatch_date = p_expected_dispatch, expected_delivery_date = p_expected_delivery,
      validity_days = coalesce(p_validity_days, 7), terms = nullif(btrim(coalesce(p_terms, '')), ''), notes = nullif(btrim(coalesce(p_notes, '')), '') where id = qid;
  else
    if found then v_is_rev := true; end if;
    select quote_no, max(version_no) into v_fam, v_ver from public.new_shopbiz_quotations where shop_request_id = r.id group by quote_no order by max(version_no) desc limit 1;
    if v_fam is null then
      v_fam := 'SQ-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.new_shopbiz_quote_seq')::text, 5, '0'); v_ver := 1;
    else v_ver := v_ver + 1; end if;
    if v_is_rev then update public.new_shopbiz_quotations set status = 'REVISED' where id = prev.id; end if;
    insert into public.new_shopbiz_quotations (quote_no, version_no, shop_request_id, conversation_id, manufacturer_user_id, shop_owner_id, status, subtotal, discount_amount,
      tax_percent, tax_amount, delivery_charge, final_payable, total_kg, expected_dispatch_date, expected_delivery_date, validity_days, terms, notes, supersedes_id)
    values (v_fam, v_ver, r.id, v_conv, r.manufacturer_user_id, r.shop_owner_id, 'DRAFT', v_sub, v_disc, coalesce(p_tax_percent, 0), v_tax, v_del, v_final, v_totkg,
      p_expected_dispatch, p_expected_delivery, coalesce(p_validity_days, 7), nullif(btrim(coalesce(p_terms, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''), case when v_is_rev then prev.id else null end)
    returning id into qid;
  end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    v_packets := coalesce((e ->> 'packets')::integer, 0);
    if v_packets = 0 then continue; end if;
    select * into i from public.new_shop_request_items where id = (e ->> 'requestItemId')::uuid and request_id = r.id;
    select * into l from public.new_outlet_stock_listings where id = i.listing_id;
    v_price := round(coalesce(nullif(e ->> 'pricePerKg', '')::numeric, i.price_per_kg), 2);
    v_kg := round(v_packets * i.packet_grams / 1000.0, 3);
    insert into public.new_shopbiz_quotation_items (quotation_id, request_item_id, listing_id, product_id, product_name, batch_code, batch_id, packet_grams, packets, unit_price_per_kg, quantity_kg, line_subtotal)
    values (qid, i.id, i.listing_id, i.product_id, i.product_name, i.batch_code, l.batch_id, i.packet_grams, v_packets, v_price, v_kg, round(v_kg * v_price, 2));
  end loop;

  if coalesce(p_send, true) then
    update public.new_shopbiz_quotations set status = 'SENT', sent_at = now(), valid_until = now() + make_interval(days => coalesce(p_validity_days, 7)) where id = qid;
    perform public.new_shopbiz_post_i(v_conv, v_uid, 'manufacturer', 'quotation', 'Quotation ' || v_fam || ' (v' || v_ver || ') · Rs. ' || v_final, qid, null,
      jsonb_build_object('event', case when v_ver > 1 then 'quotation_revised' else 'quotation_sent' end), null, null, false);
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_QUOTATION', case when v_ver > 1 then 'Quotation revised: ' || v_fam else 'Quotation received: ' || v_fam end,
      'Request ' || r.request_no || ' · payable Rs. ' || v_final || ' · open it in Business Chat to accept, revise or reject.', 'document-text-outline',
      '/shop-owner/newShopBusinessChat?id=' || v_conv, null, 'shopquote:' || qid || ':SENT');
    perform public.new_shopbiz_log_i(r.id, v_conv, qid, null, case when v_ver > 1 then 'QUOTATION_REVISED' else 'QUOTATION_SENT' end,
      jsonb_build_object('quoteNo', v_fam, 'version', v_ver, 'finalPayable', v_final));
  else
    perform public.new_shopbiz_log_i(r.id, v_conv, qid, null, 'QUOTATION_DRAFT_SAVED', jsonb_build_object('quoteNo', v_fam, 'version', v_ver, 'finalPayable', v_final));
  end if;
  select * into v_row from public.new_shopbiz_quotations where id = qid;
  return jsonb_build_object('ok', true, 'quotationId', qid, 'quoteNo', v_fam, 'version', v_ver, 'status', v_row.status, 'finalPayable', v_final, 'subtotal', v_sub, 'tax', v_tax);
end; $function$
;

CREATE OR REPLACE FUNCTION public.new_shopbiz_request_status_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_conv text; v_sender uuid := coalesce(auth.uid(), new.manufacturer_user_id); v_short boolean; v_text text; v_for text := 'both'; q record; p record;
begin
  if new.commerce_mode <> 'QUOTED' or new.status is not distinct from old.status then return new; end if;
  select id into v_conv from public.new_shopbiz_conversations where shop_request_id = new.id;
  if v_conv is null then v_conv := public.new_shopbiz_ensure_conversation_i(new.id); end if;

  if new.status = 'ACCEPTED' then v_text := 'The manufacturer acknowledged request ' || new.request_no || '.'; v_for := 'shop_owner';
  elsif new.status = 'REVISION_REQUESTED' then v_text := 'The manufacturer asked for a quantity revision: ' || coalesce(new.status_note, ''); v_for := 'shop_owner';
  elsif new.status = 'SUBMITTED' and old.status = 'REVISION_REQUESTED' then v_text := 'The shop owner accepted the revised quantities.'; v_for := 'manufacturer';
  elsif new.status = 'PREPARING' then v_text := 'Order ' || new.request_no || ' is being packed.'; v_for := 'shop_owner';
  elsif new.status = 'DISPATCHED' then
    v_text := 'Order ' || new.request_no || ' was dispatched via ' || coalesce(new.courier_partner, 'courier') || coalesce(' · tracking ' || new.tracking_reference, '') || '. Confirm the quantity when it arrives.'; v_for := 'shop_owner';
    select exists (select 1 from public.new_shop_request_items where request_id = new.id and (item_status = 'RELEASED' or (item_status = 'DISPATCHED' and packets_dispatched < packets_approved))) into v_short;
    if v_short then
      v_text := v_text || ' Part of the approved quantity was NOT dispatched; the manufacturer must settle the difference with the shop.';
      insert into public.new_shopbiz_events (shop_request_id, conversation_id, event_type, actor_user_id, actor_role, detail)
      values (new.id, v_conv, 'DISPATCH_SHORTFALL', auth.uid(), 'manufacturer', jsonb_build_object('note', 'Dispatched less than the paid quotation'));
    end if;
  elsif new.status in ('DELIVERED', 'FULFILLED') then
    v_text := case when new.has_discrepancy then 'The shop owner confirmed receipt with a discrepancy: ' || coalesce(new.status_note, '') else 'The shop owner confirmed receipt in full. Stock was added to the shop inventory.' end; v_for := 'manufacturer';
  elsif new.status in ('CANCELLED', 'REJECTED') then
    v_text := 'Request ' || new.request_no || ' was ' || lower(new.status) || coalesce(': ' || new.decision_reason, '.');
    for q in update public.new_shopbiz_quotations set status = 'WITHDRAWN', withdrawn_at = now(), withdraw_reason = 'Request ' || lower(new.status)
             where shop_request_id = new.id and status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') returning id loop
      insert into public.new_shopbiz_events (shop_request_id, conversation_id, quotation_id, event_type, actor_role) values (new.id, v_conv, q.id, 'QUOTATION_WITHDRAWN', 'system');
    end loop;
    for p in select * from public.new_shopbiz_payment_requests where shop_request_id = new.id and status not in ('PAYMENT_EXPIRED', 'PAYMENT_REFUNDED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_CANCELLED') for update loop
      if p.status = 'PAYMENT_PAID_VERIFIED' then
        update public.new_shopbiz_payment_requests set status = 'PAYMENT_REFUND_PENDING', failure_reason = 'Order ' || lower(new.status) || ' after payment. Refund required.' where id = p.id;
        insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source)
        values (p.id, p.quotation_id, p.shop_request_id, p.conversation_id, p.amount_inr, p.amount_paise, p.razorpay_order_id, p.razorpay_payment_id, 'PAYMENT_REFUND_PENDING', 'order_closed');
        v_text := v_text || ' The verified payment of Rs. ' || p.amount_inr || ' is now pending refund.';
        perform public.new_notify(p.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Refund needed: ' || p.request_no, 'Rs. ' || p.amount_inr || ' was paid and the order is now ' || lower(new.status) || '. Refund it from the payment card.', 'alert-circle-outline',
          '/manufacturer/newShopChatConversation?id=' || p.conversation_id, null, 'shoppay:' || p.id || ':REFUND_PENDING');
        perform public.new_notify(p.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment will be refunded', 'Order ' || p.request_no || ' was ' || lower(new.status) || '. Your payment of Rs. ' || p.amount_inr || ' will be refunded.', 'cash-outline',
          '/shop-owner/newShopBusinessChat?id=' || p.conversation_id, null, 'shoppay:' || p.id || ':REFUND_PENDING:S');
      else
        update public.new_shopbiz_payment_requests set status = 'PAYMENT_CANCELLED', failure_reason = 'Order ' || lower(new.status) where id = p.id;
        insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source)
        values (p.id, p.quotation_id, p.shop_request_id, p.conversation_id, p.amount_inr, p.amount_paise, p.razorpay_order_id, 'PAYMENT_CANCELLED', 'order_closed');
      end if;
    end loop;
  end if;
  if v_text is not null then
    perform public.new_shopbiz_post_i(v_conv, v_sender, 'system', 'system', v_text, null, null, jsonb_build_object('event', 'request_' || lower(new.status)), null, v_for);
  end if;
  return new;
end; $function$
;

revoke all on function public.new_shopbiz_quote_save(uuid, jsonb, numeric, numeric, numeric, date, date, integer, text, text, boolean) from public, anon, authenticated;
grant execute on function public.new_shopbiz_quote_save(uuid, jsonb, numeric, numeric, numeric, date, date, integer, text, text, boolean) to authenticated;
