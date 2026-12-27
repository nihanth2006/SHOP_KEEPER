-- Undo of new_combo_01: restores the previous functions and read rules. Saved combos, orders and the added columns are kept.
-- Combos that use more than one jar of a pickle cannot be ordered after this; unpublish them.
begin;
CREATE OR REPLACE FUNCTION public.new_place_order(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_key text := nullif(btrim(coalesce(p_payload->>'idempotencyKey','')), '');
  v_method text := coalesce(p_payload->>'paymentMethod', '');
  v_window text := lower(coalesce(nullif(p_payload->>'deliverySlot',''), 'morning'));
  v_existing customer_orders%rowtype;
  v_settings new_checkout_settings%rowtype;
  v_profile customer_profiles%rowtype;
  v_email text;
  v_addr customer_addresses%rowtype;
  v_address text;
  v_snapshot jsonb;
  v_promo text := upper(nullif(btrim(coalesce(p_payload->>'promoCode','')), ''));
  v_pct numeric := 0;
  v_today date := new_ist_today();
  v_slot_date date;
  v_seq bigint;
  v_order_id text;
  v_order_number text;
  v_lines jsonb := '[]'::jsonb;
  v_item jsonb;
  v_pid text; v_size text; v_qty integer;
  v_prod customer_products%rowtype;
  v_combo new_combo_offers%rowtype;
  v_sz jsonb;
  v_mfg uuid;
  v_comp record;
  v_comp_total integer; v_comp_alloc integer; v_comp_n integer; v_comp_i integer; v_share integer;
  r record;
  v_subtotal integer := 0; v_discount integer; v_tax integer; v_delivery integer; v_total integer;
  v_mfg_count integer;
  v_f_i integer := 0; v_f_disc integer; v_f_tax integer; v_f_del integer;
  v_disc_left integer; v_tax_left integer;
  v_fid uuid;
  v_awaiting boolean;
  v_expected text;
  v_attempt integer;
begin
  if v_uid is null then raise exception 'Please sign in to place an order.' using errcode = '28000'; end if;
  if v_key is null or length(v_key) > 120 then raise exception 'A checkout idempotency key is required.' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtext('new_place_order:' || v_uid::text));
  select * into v_existing from customer_orders where user_id = v_uid and idempotency_key = v_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'orderId', v_existing.id, 'orderNumber', v_existing.order_number,
      'total', v_existing.total, 'totalPaise', v_existing.total * 100, 'paymentMethod', v_existing.payment_method,
      'razorpayOrderId', v_existing.razorpay_order_id);
  end if;

  if v_method not in ('Cash on Delivery', 'Razorpay') then
    raise exception 'Unsupported payment method.' using errcode = '22023';
  end if;
  if v_window not in ('morning', 'evening') then
    raise exception 'Choose a valid delivery window.' using errcode = '22023';
  end if;
  select * into v_profile from customer_profiles where id = v_uid;
  if not found then raise exception 'A customer profile is required to place orders.' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = v_uid;
  select * into v_settings from new_checkout_settings where id;

  if nullif(p_payload->>'addressId', '') is not null then
    select * into v_addr from customer_addresses where user_id = v_uid and id = p_payload->>'addressId';
    if not found then raise exception 'Delivery address not found in your account.' using errcode = '42501'; end if;
    v_address := btrim(v_addr.line1 || case when v_addr.line2 <> '' then ', ' || v_addr.line2 else '' end);
    v_snapshot := jsonb_build_object('source', 'customer_addresses', 'addressId', v_addr.id, 'label', v_addr.label,
                                     'line1', v_addr.line1, 'line2', v_addr.line2, 'capturedAt', now());
  else
    v_address := btrim(coalesce(p_payload->>'address', ''));
    if length(v_address) < 8 then raise exception 'Please add a delivery address before checkout.' using errcode = '22023'; end if;
    v_snapshot := jsonb_build_object('source', 'checkout_text', 'text', v_address, 'capturedAt', now());
  end if;

  if v_promo is not null then
    select discount_percent into v_pct from new_promo_codes
     where code = v_promo and is_active and (valid_from is null or valid_from <= now()) and (valid_until is null or valid_until > now());
    if not found then raise exception 'Promo code % is not valid.', v_promo using errcode = '22023'; end if;
  end if;

  if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Your cart is empty.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_payload->'items') > 30 then
    raise exception 'Too many cart lines.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_payload->'items') loop
    v_pid := v_item->>'productId';
    v_size := v_item->>'sizeLabel';
    begin
      v_qty := (v_item->>'quantity')::integer;
    exception when others then
      raise exception 'Invalid quantity.' using errcode = '22023';
    end;
    if v_qty is null or v_qty < 1 or v_qty > 20 then raise exception 'Quantity must be between 1 and 20.' using errcode = '22023'; end if;

    select * into v_combo from new_combo_offers where id = v_pid and is_active;
    if found then
      if v_size is distinct from v_combo.size_label then raise exception 'Invalid combo size.' using errcode = '22023'; end if;
      select coalesce(sum((s->>'price')::int), 0), count(*) into v_comp_total, v_comp_n
        from new_combo_offer_items ci join customer_products cp on cp.id = ci.product_id
        cross join lateral jsonb_array_elements(cp.sizes) s
       where ci.combo_id = v_combo.id and s->>'label' = ci.size_label;
      if v_comp_n = 0 or v_comp_total <= 0 then raise exception 'Combo % is not configured.', v_combo.title using errcode = '22023'; end if;
      v_comp_alloc := 0; v_comp_i := 0;
      for v_comp in select ci.*, cp.name, cp.maker, cp.image, cp.is_active, cp.manual_out_of_stock,
                           (s->>'price')::int as list_price, coalesce((s->>'grams')::int, 0) as grams
                      from new_combo_offer_items ci join customer_products cp on cp.id = ci.product_id
                      cross join lateral jsonb_array_elements(cp.sizes) s
                     where ci.combo_id = v_combo.id and s->>'label' = ci.size_label
                     order by ci.product_id loop
        v_comp_i := v_comp_i + 1;
        if v_comp.quantity <> 1 then raise exception 'Combo components must be single jars.' using errcode = '22023'; end if;
        if not v_comp.is_active or v_comp.manual_out_of_stock then
          raise exception '% (in %) is currently out of stock.', v_comp.name, v_combo.title using errcode = 'P0001';
        end if;
        select manufacturer_id into v_mfg from new_product_manufacturer_map where product_id = v_comp.product_id;
        if v_mfg is null then raise exception '% is not available for delivery yet.', v_comp.name using errcode = 'P0001'; end if;
        if v_comp_i = v_comp_n then
          v_share := v_combo.offer_price - v_comp_alloc;
        else
          v_share := round(v_combo.offer_price::numeric * v_comp.list_price / v_comp_total);
          v_comp_alloc := v_comp_alloc + v_share;
        end if;
        v_lines := v_lines || jsonb_build_array(jsonb_build_object('productId', v_comp.product_id, 'sizeLabel', v_comp.size_label,
          'quantity', v_qty, 'unitPrice', v_share, 'name', v_comp.name, 'maker', v_comp.maker, 'image', v_comp.image,
          'grams', v_comp.grams, 'manufacturerId', v_mfg, 'comboId', v_combo.id));
      end loop;
      continue;
    end if;

    select * into v_prod from customer_products where id = v_pid and is_active;
    if not found then raise exception 'A product in your cart is no longer sold.' using errcode = 'P0001'; end if;
    select s into v_sz from jsonb_array_elements(v_prod.sizes) s where s->>'label' = v_size limit 1;
    if v_sz is null then raise exception 'Size % is not offered for %.', v_size, v_prod.name using errcode = '22023'; end if;
    if v_prod.manual_out_of_stock then raise exception '% is currently out of stock.', v_prod.name using errcode = 'P0001'; end if;
    select manufacturer_id into v_mfg from new_product_manufacturer_map where product_id = v_prod.id;
    if v_mfg is null then raise exception '% is not available for delivery yet.', v_prod.name using errcode = 'P0001'; end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('productId', v_prod.id, 'sizeLabel', v_size, 'quantity', v_qty,
      'unitPrice', (v_sz->>'price')::int, 'name', v_prod.name, 'maker', v_prod.maker, 'image', v_prod.image,
      'grams', coalesce((v_sz->>'grams')::int, 0), 'manufacturerId', v_mfg, 'comboId', null));
  end loop;

  for r in select l->>'productId' as product_id, l->>'sizeLabel' as size_label, (l->>'manufacturerId')::uuid as manufacturer_id,
                  sum((l->>'quantity')::int) as qty, min(l->>'name') as name
             from jsonb_array_elements(v_lines) l
            group by 1, 2, 3 order by 1, 2 loop
    update new_product_inventory set available_jars = available_jars - r.qty, reserved_jars = reserved_jars + r.qty, updated_at = now()
     where product_id = r.product_id and size_label = r.size_label and manufacturer_id = r.manufacturer_id
       and available_jars >= r.qty;
    if not found then
      raise exception 'Only limited stock is left for % (%). Please reduce the quantity.', r.name, r.size_label using errcode = 'P0001';
    end if;
  end loop;

  select coalesce(sum((l->>'unitPrice')::int * (l->>'quantity')::int), 0) into v_subtotal from jsonb_array_elements(v_lines) l;
  v_discount := round(v_subtotal * coalesce(v_pct, 0) / 100.0);
  v_tax := round(greatest(v_subtotal - v_discount, 0) * v_settings.tax_rate);
  v_delivery := v_settings.delivery_charge;
  v_total := greatest(v_subtotal - v_discount, 0) + v_tax + v_delivery;
  if v_total <= 0 then raise exception 'Order total must be positive.' using errcode = '22023'; end if;

  insert into new_delivery_slots(slot_date, slot_window, capacity)
  select v_today + v_settings.min_delivery_lead_days + g, v_window, v_settings.slot_capacity_default
    from generate_series(0, 13) g
  on conflict do nothing;
  v_slot_date := null;
  for v_attempt in 1..14 loop
    update new_delivery_slots set booked = booked + 1, updated_at = now()
     where slot_window = v_window and slot_date = (
       select slot_date from new_delivery_slots
        where slot_window = v_window and slot_date >= v_today + v_settings.min_delivery_lead_days and booked < capacity
        order by slot_date limit 1)
       and booked < capacity
    returning slot_date into v_slot_date;
    exit when v_slot_date is not null;
  end loop;
  if v_slot_date is null then raise exception 'No delivery slots are available in the next two weeks for this window.' using errcode = 'P0001'; end if;
  v_expected := to_char(v_slot_date, 'DD Mon YYYY') || ', ' || new_slot_label(v_window);

  v_seq := nextval('new_customer_order_seq');
  v_order_id := 'PP-C-' || v_seq;
  v_order_number := 'PP-' || v_seq;
  v_awaiting := (v_method = 'Razorpay');
  select count(distinct l->>'manufacturerId') into v_mfg_count from jsonb_array_elements(v_lines) l;

  insert into customer_orders(id, user_id, customer_profile_id, order_number, invoice_number, checkout_group_id, idempotency_key,
    status, payment_method, payment_status, awaiting_payment, payment_expires_at, address, address_snapshot,
    delivery_slot_date, delivery_slot_window, date_label, expected_date, items, subtotal, delivery_charge, discount, tax, total,
    promo_code, tax_rate, customer_name, customer_phone, customer_email, routing_status, fulfillment_count)
  values (v_order_id, v_uid, v_uid, v_order_number, 'INV-' || v_order_number, 'CHK-' || v_seq, v_key,
    'NEW_ORDER', v_method, case when v_awaiting then 'PENDING' else 'UNPAID' end, v_awaiting,
    case when v_awaiting then now() + interval '30 minutes' end, v_address, v_snapshot,
    v_slot_date, v_window, to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY'), v_expected, '[]'::jsonb,
    v_subtotal, v_delivery, v_discount, v_tax, v_total, v_promo, v_settings.tax_rate,
    coalesce(nullif(v_profile.full_name, ''), 'Customer'), coalesce(v_profile.mobile, ''), coalesce(v_email, ''),
    'ROUTED', v_mfg_count);

  v_disc_left := v_discount; v_tax_left := v_tax;
  for r in select (l->>'manufacturerId')::uuid as manufacturer_id,
                  sum((l->>'unitPrice')::int * (l->>'quantity')::int) as f_sub,
                  sum((l->>'quantity')::int) as f_items,
                  sum((l->>'grams')::int * (l->>'quantity')::int) as f_grams
             from jsonb_array_elements(v_lines) l group by 1 order by 1 loop
    v_f_i := v_f_i + 1;
    if v_f_i = v_mfg_count then
      v_f_disc := v_disc_left; v_f_tax := v_tax_left;
    else
      v_f_disc := round(v_discount::numeric * r.f_sub / nullif(v_subtotal, 0));
      v_f_tax := round(v_tax::numeric * r.f_sub / nullif(v_subtotal, 0));
      v_disc_left := v_disc_left - v_f_disc; v_tax_left := v_tax_left - v_f_tax;
    end if;
    v_f_del := case when v_f_i = 1 then v_delivery else 0 end;
    insert into new_manufacturer_order_fulfillments(order_id, order_number, manufacturer_id, manufacturer_profile_id,
      manufacturer_name, routing_status, fulfillment_status, visible_to_manufacturer, item_count, total_weight_grams,
      subtotal, discount, tax, delivery_charge, total, customer_name, customer_phone, delivery_address,
      delivery_slot_date, delivery_slot_window, expected_delivery_date)
    select v_order_id, v_order_number, r.manufacturer_id, r.manufacturer_id,
      coalesce(nullif(mp.company_name, ''), 'PicklePro Manufacturer'), 'ROUTED', 'NEW_ORDER', not v_awaiting,
      r.f_items, r.f_grams, r.f_sub, v_f_disc, v_f_tax, v_f_del, greatest(r.f_sub - v_f_disc, 0) + v_f_tax + v_f_del,
      coalesce(nullif(v_profile.full_name, ''), 'Customer'), coalesce(v_profile.mobile, ''), v_address,
      v_slot_date, v_window, v_expected
      from manufacturer_profiles mp where mp.id = r.manufacturer_id
    returning id into v_fid;

    insert into order_items(order_id, fulfillment_id, product_id, combo_id, size_label, product_name, maker, unit_price,
      quantity, item_subtotal, weight_grams, image, manufacturer_id, manufacturer_profile_id, routing_status, item_status, stock_state)
    select v_order_id, v_fid, l->>'productId', l->>'comboId', l->>'sizeLabel', l->>'name', l->>'maker', (l->>'unitPrice')::int,
      (l->>'quantity')::int, (l->>'unitPrice')::int * (l->>'quantity')::int, (l->>'grams')::int, l->>'image',
      r.manufacturer_id, r.manufacturer_id, 'ROUTED', 'NEW_ORDER', 'RESERVED'
      from jsonb_array_elements(v_lines) l where (l->>'manufacturerId')::uuid = r.manufacturer_id;

    insert into new_inventory_movements(product_id, size_label, manufacturer_id, movement, quantity, order_id, actor_user_id)
    select l->>'productId', l->>'sizeLabel', r.manufacturer_id, 'RESERVE', (l->>'quantity')::int, v_order_id, v_uid
      from jsonb_array_elements(v_lines) l where (l->>'manufacturerId')::uuid = r.manufacturer_id;

    if not v_awaiting then
      perform new_notify(r.manufacturer_id, 'manufacturer', 'ORDER_NEW', 'New customer order ' || v_order_number,
        'A new Cash on Delivery order is waiting for your confirmation.', 'receipt-outline',
        '/manufacturer/newCustomerOrderDetails?orderId=' || v_order_id || '&fulfillmentId=' || v_fid, v_order_id,
        'order_new:' || v_fid);
    end if;
  end loop;

  update customer_orders set manufacturer_id = case when v_mfg_count = 1 then (select manufacturer_id from new_manufacturer_order_fulfillments where order_id = v_order_id) end,
    manufacturer_profile_id = case when v_mfg_count = 1 then (select manufacturer_id from new_manufacturer_order_fulfillments where order_id = v_order_id) end,
    manufacturer_name = case when v_mfg_count = 1 then (select manufacturer_name from new_manufacturer_order_fulfillments where order_id = v_order_id) else v_mfg_count || ' Manufacturers' end
   where id = v_order_id;
  perform new_rollup_order(v_order_id);

  insert into new_order_status_history(order_id, from_status, to_status, actor_role, actor_user_id, notes, metadata)
  values (v_order_id, null, 'NEW_ORDER', 'customer', v_uid,
          case when v_awaiting then 'Order created — awaiting online payment' else 'Order placed (Cash on Delivery)' end,
          jsonb_build_object('paymentMethod', v_method, 'deliverySlot', v_slot_date || ' ' || v_window));

  if not v_awaiting then
    insert into new_payments(order_id, user_id, provider, amount_paise, status)
    values (v_order_id, v_uid, 'COD', v_total * 100, 'PENDING_COLLECTION');
    insert into new_payment_events(order_id, source, event, detail)
    values (v_order_id, 'cod', 'COD_ORDER_PLACED', jsonb_build_object('amountPaise', v_total * 100));
    delete from customer_cart_items c
     where c.user_id = v_uid
       and exists (select 1 from jsonb_array_elements(p_payload->'items') x
                    where x->>'productId' = c.product_id and x->>'sizeLabel' = c.size_label);
    perform new_notify(v_uid, 'customer', 'ORDER_PLACED', 'Order ' || v_order_number || ' placed',
      'Pay ₹' || v_total || ' in cash on delivery. Expected: ' || v_expected || '.', 'bag-check-outline',
      '/customer/order/' || v_order_id, v_order_id, 'order_placed:' || v_order_id);
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'orderId', v_order_id, 'orderNumber', v_order_number,
    'total', v_total, 'totalPaise', v_total * 100, 'paymentMethod', v_method, 'deliverySlotDate', v_slot_date,
    'deliverySlotWindow', v_window, 'razorpayOrderId', null);
end;
$function$

;
CREATE OR REPLACE FUNCTION public.new_rollup_order(p_order_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
  v_active integer;
  v_all integer;
  v_single record;
begin
  select count(*) filter (where fulfillment_status not in ('CANCELLED','REJECTED','RETURNED')), count(*)
    into v_active, v_all from new_manufacturer_order_fulfillments where order_id = p_order_id;
  if v_all = 0 then return null; end if;
  if v_active = 0 then
    select case
      when bool_and(fulfillment_status = 'CANCELLED') then 'CANCELLED'
      when bool_and(fulfillment_status = 'REJECTED') then 'REJECTED'
      when bool_and(fulfillment_status = 'RETURNED') then 'RETURNED'
      else 'CANCELLED' end into v_status
      from new_manufacturer_order_fulfillments where order_id = p_order_id;
  else
    select case when bool_and(fulfillment_status = 'DELIVERED') then 'DELIVERED' else null end into v_status
      from new_manufacturer_order_fulfillments
     where order_id = p_order_id and fulfillment_status not in ('CANCELLED','REJECTED','RETURNED');
    if v_status is null then
      select fulfillment_status into v_status from new_manufacturer_order_fulfillments
       where order_id = p_order_id and fulfillment_status not in ('CANCELLED','REJECTED','RETURNED','DELIVERED')
       order by case fulfillment_status when 'NEW_ORDER' then 1 when 'CONFIRMED' then 2 when 'PREPARING' then 3
         when 'READY_FOR_DISPATCH' then 4 when 'PICKED_UP' then 5 when 'DISPATCHED' then 5 when 'IN_TRANSIT' then 6
         when 'OUT_FOR_DELIVERY' then 6 when 'DELIVERY_FAILED' then 7 when 'RETURN_REQUESTED' then 8 else 9 end
       limit 1;
    end if;
  end if;
  select courier_partner, tracking_id, dispatch_notes, delivery_confirmation_source, delivery_proof_note
    into v_single from new_manufacturer_order_fulfillments where order_id = p_order_id
   order by created_at limit 1;
  update customer_orders o set
    status = v_status,
    items = coalesce((select jsonb_agg(jsonb_build_object(
        'productId', i.product_id, 'name', i.product_name, 'maker', i.maker, 'sizeLabel', i.size_label,
        'weightGrams', i.weight_grams, 'unitPrice', i.unit_price, 'quantity', i.quantity, 'lineTotal', i.item_subtotal,
        'image', i.image, 'manufacturerId', i.manufacturer_id, 'manufacturerProfileId', i.manufacturer_profile_id,
        'fulfillmentId', i.fulfillment_id, 'routingStatus', i.routing_status, 'batchId', i.batch_id,
        'batchNumber', i.batch_number, 'preservationRecordId', i.preservation_record_id, 'itemStatus', i.item_status,
        'comboId', i.combo_id) order by i.created_at, i.product_id)
      from order_items i where i.order_id = o.id), '[]'::jsonb),
    confirmed_at = coalesce(o.confirmed_at, case when v_status in ('CONFIRMED','PREPARING','READY_FOR_DISPATCH','PICKED_UP','DISPATCHED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED') then (select min(confirmed_at) from new_manufacturer_order_fulfillments where order_id = o.id) end),
    preparing_at = coalesce(o.preparing_at, (select min(preparing_at) from new_manufacturer_order_fulfillments where order_id = o.id and v_status not in ('NEW_ORDER','CONFIRMED'))),
    ready_for_dispatch_at = coalesce(o.ready_for_dispatch_at, (select min(ready_for_dispatch_at) from new_manufacturer_order_fulfillments where order_id = o.id and v_status not in ('NEW_ORDER','CONFIRMED','PREPARING'))),
    picked_up_at = coalesce(o.picked_up_at, (select min(picked_up_at) from new_manufacturer_order_fulfillments where order_id = o.id)),
    dispatched_at = coalesce(o.dispatched_at, (select min(dispatched_at) from new_manufacturer_order_fulfillments where order_id = o.id and v_status in ('DISPATCHED','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','PICKED_UP'))),
    out_for_delivery_at = coalesce(o.out_for_delivery_at, (select min(out_for_delivery_at) from new_manufacturer_order_fulfillments where order_id = o.id and v_status in ('OUT_FOR_DELIVERY','DELIVERED','IN_TRANSIT'))),
    delivered_at = case when v_status = 'DELIVERED' then coalesce(o.delivered_at, (select max(delivered_at) from new_manufacturer_order_fulfillments where order_id = o.id)) else o.delivered_at end,
    cancelled_at = case when v_status = 'CANCELLED' then coalesce(o.cancelled_at, now()) else o.cancelled_at end,
    rejected_at = case when v_status = 'REJECTED' then coalesce(o.rejected_at, now()) else o.rejected_at end,
    courier_partner = case when o.fulfillment_count = 1 then v_single.courier_partner else o.courier_partner end,
    tracking_id = case when o.fulfillment_count = 1 then v_single.tracking_id else o.tracking_id end,
    dispatch_notes = case when o.fulfillment_count = 1 then v_single.dispatch_notes else o.dispatch_notes end,
    delivery_confirmation_source = case when o.fulfillment_count = 1 then v_single.delivery_confirmation_source else o.delivery_confirmation_source end,
    delivery_proof_note = case when o.fulfillment_count = 1 then v_single.delivery_proof_note else o.delivery_proof_note end,
    updated_at = now()
  where o.id = p_order_id;
  if v_status in ('CANCELLED','REJECTED') then
    perform new_release_order_slot(p_order_id);
  end if;
  return v_status;
end;
$function$

;
CREATE OR REPLACE FUNCTION public.new_catalog_price(p_product_id text, p_size_label text)
 RETURNS TABLE(product_id text, name text, maker text, image text, unit_price integer, weight_grams integer, is_combo boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_prod customer_products%rowtype;
  v_combo new_combo_offers%rowtype;
  v_size jsonb;
begin
  select * into v_combo from new_combo_offers c where c.id = p_product_id and c.is_active;
  if found then
    if p_size_label is distinct from v_combo.size_label then
      raise exception 'Invalid size for combo %', p_product_id using errcode = '22023';
    end if;
    return query select v_combo.id, v_combo.title, 'PicklePro Combo Offers'::text,
      coalesce((select cp.image from new_combo_offer_items ci join customer_products cp on cp.id = ci.product_id
                 where ci.combo_id = v_combo.id order by ci.product_id limit 1), ''),
      v_combo.offer_price,
      coalesce((select sum(coalesce((s->>'grams')::int, 0) * ci.quantity)::int
                  from new_combo_offer_items ci join customer_products cp on cp.id = ci.product_id
                  cross join lateral jsonb_array_elements(cp.sizes) s
                 where ci.combo_id = v_combo.id and s->>'label' = ci.size_label), 0),
      true;
    return;
  end if;
  select * into v_prod from customer_products cp where cp.id = p_product_id and cp.is_active;
  if not found then
    raise exception 'Product % is not in the catalogue', p_product_id using errcode = '22023';
  end if;
  select s into v_size from jsonb_array_elements(v_prod.sizes) s where s->>'label' = p_size_label limit 1;
  if v_size is null then
    raise exception 'Size % is not offered for %', p_size_label, v_prod.name using errcode = '22023';
  end if;
  return query select v_prod.id, v_prod.name, v_prod.maker, v_prod.image, (v_size->>'price')::int,
    coalesce((v_size->>'grams')::int, 0), false;
end;
$function$

;
CREATE OR REPLACE FUNCTION public.new_mfg_combo_save(p_combo_id text, p_title text, p_description text, p_size_label text, p_offer_price integer, p_items jsonb, p_is_active boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid(); v_id text := nullif(btrim(coalesce(p_combo_id, '')), ''); v_owner uuid; it jsonb; v_orig integer := 0; v_price integer; v_n integer := 0; v_seen text[] := '{}';
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not (public.is_admin() or public.is_approved_manufacturer()) then raise exception 'Only approved manufacturers can manage combo offers.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_title, ''))) < 3 then raise exception 'Give the combo a title (at least 3 characters).' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 2 then raise exception 'A combo needs at least two pickles.' using errcode = '22023'; end if;
  if coalesce(p_offer_price, 0) <= 0 then raise exception 'Enter the combo price.' using errcode = '22023'; end if;
  if v_id is not null then
    select manufacturer_user_id into v_owner from public.new_combo_offers where id = v_id for update;
    if not found then raise exception 'Combo not found.' using errcode = 'P0002'; end if;
    if not public.is_admin() and v_owner is distinct from v_uid then raise exception 'You can only edit combos you created.' using errcode = '42501'; end if;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if (it ->> 'productId') = any (v_seen) then raise exception 'A pickle can appear only once in a combo.' using errcode = '22023'; end if;
    v_seen := v_seen || (it ->> 'productId');
    if coalesce((it ->> 'quantity')::integer, 0) <= 0 then raise exception 'Quantities must be at least 1.' using errcode = '22023'; end if;
    select c.unit_price into v_price from public.new_catalog_price(it ->> 'productId', p_size_label) c;
    if v_price is null then raise exception '% is not sold in size %.', it ->> 'productId', p_size_label using errcode = '22023'; end if;
    v_orig := v_orig + v_price * (it ->> 'quantity')::integer; v_n := v_n + 1;
  end loop;
  if p_offer_price >= v_orig then raise exception 'The combo price (%) must be lower than the separate price (%).', p_offer_price, v_orig using errcode = '22023'; end if;
  if v_id is null then
    v_id := public.new_mfg_short_id('combo');
    insert into public.new_combo_offers (id, title, description, size_label, original_price, offer_price, is_active, manufacturer_user_id)
    values (v_id, btrim(p_title), coalesce(btrim(p_description), ''), p_size_label, v_orig, p_offer_price, coalesce(p_is_active, true), v_uid);
  else
    update public.new_combo_offers set title = btrim(p_title), description = coalesce(btrim(p_description), ''), size_label = p_size_label,
      original_price = v_orig, offer_price = p_offer_price, is_active = coalesce(p_is_active, is_active) where id = v_id;
    delete from public.new_combo_offer_items where combo_id = v_id;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    insert into public.new_combo_offer_items (combo_id, product_id, size_label, quantity) values (v_id, it ->> 'productId', p_size_label, (it ->> 'quantity')::integer);
  end loop;
  insert into public.manufacturer_audit_logs (manufacturer_id, actor_user_id, actor_role, action, note)
  values (v_uid, v_uid, 'manufacturer', 'Saved combo offer', btrim(p_title) || ' · ' || v_n || ' pickles · Rs. ' || p_offer_price);
  return jsonb_build_object('ok', true, 'id', v_id, 'originalPrice', v_orig, 'offerPrice', p_offer_price);
end; $function$

;
CREATE OR REPLACE FUNCTION public.new_mfg_combo_set_active(p_combo_id text, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := auth.uid(); v_owner uuid;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select manufacturer_user_id into v_owner from public.new_combo_offers where id = p_combo_id for update;
  if not found then raise exception 'Combo not found.' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_approved_manufacturer() and v_owner = v_uid)) then raise exception 'You can only change combos you created.' using errcode = '42501'; end if;
  update public.new_combo_offers set is_active = p_active where id = p_combo_id;
end; $function$

;
drop function public.new_mfg_combo_upsert(text, text, text, integer, jsonb, text, date, date, boolean);
drop function public.new_mfg_combo_list();
drop function public.new_combo_offers_live();
drop function public.new_combo_json_i(text);
drop function public.new_combo_expand_i(text, integer);
drop policy if exists combos_public_read on public.new_combo_offers;
create policy combos_public_read on public.new_combo_offers for select to anon, authenticated using (is_active);
drop policy if exists combo_items_public_read on public.new_combo_offer_items;
create policy combo_items_public_read on public.new_combo_offer_items for select to anon, authenticated using (true);
drop function public.new_combo_live_i(boolean, date, date);
commit;
