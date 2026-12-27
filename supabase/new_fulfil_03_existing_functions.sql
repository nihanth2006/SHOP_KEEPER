-- Manufacturer <-> Shop Owner ORDER FULFILMENT · small, exact changes to functions that already exist, and the link for orders that are already paid.
-- Each change replaces one known fragment of the current definition and aborts the whole migration if that fragment is not there exactly once.
create function pg_temp.patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n integer;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if n <> 1 then raise exception 'patch %: fragment found % times: %', p_fn, n, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ---------- request: an order may exceed the ready stock, but only when the shop asks for it explicitly (madeToOrder) ----------
select pg_temp.patch('new_shop_submit_request', $a$    if ag.lid_grams / 1000.0 > l.remaining_kg then$a$,
$b$    if ag.lid_grams > 1000000 then raise exception 'One request can ask for at most 1000 kg of a pickle.' using errcode = '22023'; end if;
    if ag.lid_grams / 1000.0 > l.remaining_kg
       and not exists (select 1 from jsonb_array_elements(p_items) e where (e ->> 'listingId')::uuid = ag.lid and coalesce((e ->> 'madeToOrder')::boolean, false)) then$b$);
select pg_temp.patch('new_shop_submit_request', $a$  update public.new_shop_requests set total_amount = v_total where id = v_req;$a$,
$b$  update public.new_shop_requests set total_amount = v_total where id = v_req;
  update public.new_shop_request_items i set made_to_order = true from public.new_outlet_stock_listings l2
   where i.request_id = v_req and l2.id = i.listing_id and l2.remaining_kg * 1000 < (select sum(z.packets_requested * z.packet_grams) from public.new_shop_request_items z where z.request_id = v_req and z.listing_id = i.listing_id);$b$);

-- ---------- quotation: expected preparation date, and whether the manufacturer will produce what the ready stock does not cover ----------
do $$
declare d text; o text;
begin
  select pg_get_functiondef(oid), oid::regprocedure::text into strict d, o from pg_proc where pronamespace = 'public'::regnamespace and proname = 'new_shopbiz_quote_save';
  if position('p_send boolean DEFAULT true)' in d) = 0 or position('p_expected_dispatch, p_expected_delivery, coalesce(p_validity_days, 7)' in d) = 0
     or position('expected_dispatch_date = p_expected_dispatch,' in d) = 0 or position('final_payable, total_kg, expected_dispatch_date,' in d) = 0
     or position('  if length(coalesce(p_terms' in d) = 0 then raise exception 'new_shopbiz_quote_save is not the expected version'; end if;
  d := replace(d, 'p_send boolean DEFAULT true)', 'p_send boolean DEFAULT true, p_expected_preparation date DEFAULT NULL::date, p_allow_production boolean DEFAULT false)');
  d := replace(d, 'p_expected_dispatch, p_expected_delivery, coalesce(p_validity_days, 7)', 'p_expected_preparation, coalesce(p_allow_production, false), p_expected_dispatch, p_expected_delivery, coalesce(p_validity_days, 7)');
  d := replace(d, 'expected_dispatch_date = p_expected_dispatch,', 'expected_preparation_date = p_expected_preparation, allow_production = coalesce(p_allow_production, false), expected_dispatch_date = p_expected_dispatch,');
  d := replace(d, 'final_payable, total_kg, expected_dispatch_date,', 'final_payable, total_kg, expected_preparation_date, allow_production, expected_dispatch_date,');
  d := replace(d, '  if length(coalesce(p_terms', '  if p_expected_preparation is not null and p_expected_preparation < current_date then raise exception ''Expected preparation date cannot be in the past.'' using errcode = ''22023''; end if;
  if p_expected_preparation is not null and p_expected_dispatch is not null and p_expected_dispatch < p_expected_preparation then raise exception ''Dispatch cannot be before the preparation is finished.'' using errcode = ''22023''; end if;
  if length(coalesce(p_terms');
  -- without "I will produce", a quotation cannot exceed the stock that is ready and saleable now
  if position($x$'Quote at least one packet.' using errcode = '22023'; end if;$x$ in d) = 0 or position($x$status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') for update;$x$ in d) = 0 then raise exception 'new_shopbiz_quote_save is not the expected version'; end if;
  d := replace(d, $x$'Quote at least one packet.' using errcode = '22023'; end if;$x$, $x$'Quote at least one packet.' using errcode = '22023'; end if;
  if not coalesce(p_allow_production, false) then
    select t.listing_id::text, t.kg into v_rid, v_kg
      from (select ri.listing_id, sum((a ->> 'packets')::integer * ri.packet_grams) / 1000.0 as kg
              from jsonb_array_elements(p_lines) a join public.new_shop_request_items ri on ri.id = (a ->> 'requestItemId')::uuid and ri.request_id = r.id group by ri.listing_id) t
      join public.new_outlet_stock_listings z on z.id = t.listing_id
     where t.kg > 0 and (z.status <> 'ACTIVE' or z.expiry_date <= current_date or t.kg > z.remaining_kg
           or not exists (select 1 from public.new_finished_batch_stock s where s.id = z.finished_stock_id and s.status = 'ELIGIBLE'))
     limit 1;
    if found then
      select * into l from public.new_outlet_stock_listings where id = v_rid::uuid;
      if l.status <> 'ACTIVE' or l.expiry_date <= current_date or not exists (select 1 from public.new_finished_batch_stock s where s.id = l.finished_stock_id and s.status = 'ELIGIBLE') then
        raise exception 'The ready stock of % is no longer available. Tick "I will produce what my ready stock does not cover", or reject the request.', l.product_name using errcode = 'P0001';
      end if;
      raise exception 'Only % kg of % is ready and this quotation needs % kg. Quote less, or tick "I will produce what my ready stock does not cover".', l.remaining_kg, l.product_name, round(v_kg, 3) using errcode = 'P0001';
    end if;
  end if;$x$);
  -- pressing Send again with nothing changed (a lost reply, a double tap) returns the quotation that was already sent
  d := replace(d, $x$status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') for update;$x$, $x$status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') for update;
  if coalesce(p_send, true) and prev.status in ('SENT', 'VIEWED') and prev.valid_until > now() then
    if prev.final_payable = v_final and prev.subtotal = v_sub and prev.discount_amount = v_disc and prev.delivery_charge = v_del and prev.tax_percent = coalesce(p_tax_percent, 0)
       and prev.total_kg = v_totkg and prev.validity_days = coalesce(p_validity_days, 7) and prev.allow_production = coalesce(p_allow_production, false)
       and prev.expected_preparation_date is not distinct from p_expected_preparation and prev.expected_dispatch_date is not distinct from p_expected_dispatch
       and prev.expected_delivery_date is not distinct from p_expected_delivery and prev.terms is not distinct from nullif(btrim(coalesce(p_terms, '')), '')
       and prev.notes is not distinct from nullif(btrim(coalesce(p_notes, '')), '')
       and (select count(*) from public.new_shopbiz_quotation_items where quotation_id = prev.id) = v_n
       and not exists (
         select (a ->> 'requestItemId')::uuid, (a ->> 'packets')::integer, round(coalesce(nullif(a ->> 'pricePerKg', '')::numeric, ri.price_per_kg), 2)
           from jsonb_array_elements(p_lines) a join public.new_shop_request_items ri on ri.id = (a ->> 'requestItemId')::uuid and ri.request_id = r.id
          where coalesce((a ->> 'packets')::integer, 0) > 0
         except select request_item_id, packets, unit_price_per_kg from public.new_shopbiz_quotation_items where quotation_id = prev.id) then
      return jsonb_build_object('ok', true, 'duplicate', true, 'quotationId', prev.id, 'quoteNo', prev.quote_no, 'version', prev.version_no, 'status', prev.status, 'finalPayable', prev.final_payable, 'subtotal', prev.subtotal, 'tax', prev.tax_amount);
    end if;
  end if;$x$);
  execute 'drop function ' || o;   -- same function with two more optional arguments; existing callers use named arguments
  execute d;
end $$;
revoke all on function public.new_shopbiz_quote_save(uuid, jsonb, numeric, numeric, numeric, date, date, integer, text, text, boolean, date, boolean) from public, anon, authenticated;
grant execute on function public.new_shopbiz_quote_save(uuid, jsonb, numeric, numeric, numeric, date, date, integer, text, text, boolean, date, boolean) to authenticated;
select pg_temp.patch('new_shopbiz_quotation_guard', $a$    or new.valid_until is distinct from old.valid_until$a$,
$b$    or new.expected_preparation_date is distinct from old.expected_preparation_date or new.allow_production is distinct from old.allow_production
    or new.valid_until is distinct from old.valid_until$b$);

-- ---------- acceptance: the reservation is recorded as a HELD allocation; with allow_production a shortage is left for production ----------
select pg_temp.patch('new_shopbiz_quote_accept', $a$v_msg text; v_any boolean := false;$a$, $b$v_msg text; v_any boolean := false; v_res integer; v_usable boolean;$b$);
select pg_temp.patch('new_shopbiz_quote_accept', $a$    if l.status <> 'ACTIVE' or l.expiry_date <= current_date then raise$a$,
$b$    v_usable := l.status = 'ACTIVE' and l.expiry_date > current_date and exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE');
    if not q.allow_production and (l.status <> 'ACTIVE' or l.expiry_date <= current_date) then raise$b$);
select pg_temp.patch('new_shopbiz_quote_accept', $a$    if not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then$a$,
$b$    if not q.allow_production and not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then$b$);
select pg_temp.patch('new_shopbiz_quote_accept', $a$    if v_kg > l.remaining_kg then raise$a$,
$b$    v_res := case when v_usable then least(qi.packets, floor(l.remaining_kg * 1000 / i.packet_grams)::integer) else 0 end;
    if v_res < qi.packets and not q.allow_production then raise$b$);
select pg_temp.patch('new_shopbiz_quote_accept', $a$    update public.new_outlet_stock_listings set remaining_kg = remaining_kg - v_kg where id = l.id returning * into l;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (r.manufacturer_user_id, l.id, r.id, 'ALLOCATED', v_kg, l.remaining_kg, 'Allocated to ' || r.request_no || ' on acceptance of ' || q.quote_no || ' (' || qi.packets || ' x ' || i.packet_grams || ' g)', v_uid);$a$,
$b$    if v_res > 0 then
      v_kg := round(v_res * i.packet_grams / 1000.0, 3);
      update public.new_outlet_stock_listings set remaining_kg = remaining_kg - v_kg where id = l.id returning * into l;
      insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
      values (r.manufacturer_user_id, l.id, r.id, 'ALLOCATED', v_kg, l.remaining_kg, 'Allocated to ' || r.request_no || ' on acceptance of ' || q.quote_no || ' (' || v_res || ' x ' || i.packet_grams || ' g)', v_uid);
      insert into public.new_shop_order_allocations (request_id, request_item_id, manufacturer_user_id, shop_owner_id, product_id, source, listing_id, batch_id, batch_code, expiry_date, packet_grams, packets, status, created_by)
      values (r.id, i.id, r.manufacturer_user_id, r.shop_owner_id, i.product_id, 'LISTING', l.id, l.batch_id, l.batch_code, l.expiry_date, i.packet_grams, v_res, 'HELD', v_uid);
    end if;
    if v_res < qi.packets then update public.new_shop_request_items set made_to_order = true where id = i.id; end if;$b$);

-- ---------- cancelling: allocations are the record of what was reserved, so they are what is given back ----------
select pg_temp.patch('new_shop_cancel_request', $a$  if r.status = 'APPROVED' then$a$, $b$  if r.status = 'APPROVED' then
    perform public.new_fulfil_release_all_i(r.id, 'Order cancelled by the shop owner');$b$);
select pg_temp.patch('new_mfg_shop_request_review', $a$    if v_dec = 'CANCEL' then$a$, $b$    if v_dec = 'CANCEL' then
      perform public.new_fulfil_release_all_i(r.id, 'Order cancelled by the manufacturer');$b$);

-- ---------- quoted orders use the staged workflow; the older one-step functions keep serving DIRECT requests only ----------
select pg_temp.patch('new_mfg_shop_request_advance', $a$  if not ((r.status = 'APPROVED' and v_to = 'PREPARING')$a$,
$b$  if r.commerce_mode = 'QUOTED' then
    raise exception 'Paid orders are prepared in Pickle Outlet Sales: allocate batches, pack, then dispatch.' using errcode = 'P0001';
  end if;
  if not ((r.status = 'APPROVED' and v_to = 'PREPARING')$b$);
select pg_temp.patch('new_shop_confirm_receipt', $a$  if r.status <> 'DISPATCHED' then raise$a$,
$b$  if exists (select 1 from public.new_shop_order_dispatches where request_id = r.id) then
    raise exception 'Confirm this delivery in Delivery Tracking, batch by batch.' using errcode = 'P0001';
  end if;
  if r.status <> 'DISPATCHED' then raise$b$);
select pg_temp.patch('new_shopbiz_request_status_sync', $a$' is being packed.'$a$, $b$' is being prepared.'$b$);
select pg_temp.patch('new_shopbiz_payment_mark_paid', $a$The manufacturer can now pack and dispatch the order.$a$, $b$The manufacturer can now allocate batches and prepare the order.$b$);
select pg_temp.patch('new_shopbiz_payment_mark_paid', $a$(verified). You can start packing.'$a$, $b$(verified). Allocate batches in Pickle Outlet Sales.'$b$);

-- ---------- quoted orders that already exist (also those accepted between the earlier migrations and this one):
-- record the reservation that acceptance already made, and derive the stage from their real quotation and payment records ----------
insert into public.new_shop_order_allocations (request_id, request_item_id, manufacturer_user_id, shop_owner_id, product_id, source, listing_id, batch_id, batch_code, expiry_date, packet_grams, packets, status)
select r.id, i.id, r.manufacturer_user_id, r.shop_owner_id, i.product_id, 'LISTING', l.id, l.batch_id, l.batch_code, l.expiry_date, i.packet_grams, i.packets_approved, 'HELD'
  from public.new_shop_requests r join public.new_shop_request_items i on i.request_id = r.id and i.item_status = 'APPROVED' and i.packets_approved > 0
  join public.new_outlet_stock_listings l on l.id = i.listing_id
 where r.commerce_mode = 'QUOTED' and r.status in ('APPROVED','PREPARING') and l.batch_id is not null
   and not exists (select 1 from public.new_shop_order_allocations a where a.request_id = r.id);
update public.new_shop_requests r set fulfilment_status = case
    when r.status in ('CANCELLED','REJECTED') then r.status
    when r.status in ('APPROVED','PREPARING') and exists (select 1 from public.new_shopbiz_payment_requests p where p.shop_request_id = r.id and p.status = 'PAYMENT_PAID_VERIFIED') then 'PAID'
    when r.status in ('APPROVED','PREPARING') then 'QUOTATION_ACCEPTED'
    when exists (select 1 from public.new_shopbiz_quotations q where q.shop_request_id = r.id and q.status in ('SENT','VIEWED')) then 'QUOTED'
    else 'REQUESTED' end
 where r.commerce_mode = 'QUOTED' and r.fulfilment_status is null and r.status in ('SUBMITTED','ACCEPTED','REVISION_REQUESTED','APPROVED','PREPARING','CANCELLED','REJECTED');
