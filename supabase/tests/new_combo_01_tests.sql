-- Combo offers end to end on a rehearsal copy. Rolled back by the final RAISE. Uses prod-amla (stocked) and prod-beetroot.
create function pg_temp.act(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated')::text end, true),
          set_config('request.jwt.claim.sub', coalesce(u::text, ''), true),
          set_config('role', case when u is null then 'anon' else 'authenticated' end, true);
end $$;
create function pg_temp.rpc(u uuid, q text) returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.act(u); execute 'select ' || q into r; perform set_config('role', 'none', true); return r; end $$;
create function pg_temp.try(u uuid, q text) returns text language plpgsql as $$
begin perform pg_temp.act(u); execute q; perform set_config('role', 'none', true); return 'OK';
exception when others then perform set_config('role', 'none', true); return sqlerrm; end $$;
create function pg_temp.ck(o text, n text, ok boolean) returns text language sql as $$ select o || case when ok then E'\npass ' else E'\nFAIL ' end || n $$;
create function pg_temp.live(id text) returns jsonb language sql as $$
  select e from jsonb_array_elements(pg_temp.rpc(null, 'public.new_combo_offers_live()')) e where e ->> 'id' = id $$;

do $$
declare
  m uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; m2 uuid := '11111111-0000-4000-8000-000000000002'; cu uuid := '53e4598d-5f0d-47a2-a236-907439df54b3';
  o text := ''; v jsonb; cid text; items jsonb; orig int; a500 int; a1k int; b500 int; stock0 int; ord jsonb; q text; snapshot text;
begin
  -- stock: amla 1 kg (with its batches) comes from the rehearsal copy; give beetroot jars too
  insert into public.new_product_manufacturer_map (product_id, manufacturer_id) values ('prod-beetroot', m), ('prod-amla', m) on conflict do nothing;
  insert into public.new_product_inventory (product_id, size_label, manufacturer_id, available_jars, reserved_jars)
  values ('prod-beetroot', '500 g', m, 9, 0) on conflict (product_id, size_label, manufacturer_id) do update set available_jars = excluded.available_jars;
  insert into public.new_finished_batch_stock (batch_id, batch_code, manufacturer_user_id, product_id, size_label, grams, jars_total, jars_remaining, manufactured_on, expiry_date, status)
  select batch_id, batch_code, m, 'prod-beetroot', '500 g', 500, 9, 9, current_date - 1, current_date + 90, 'ELIGIBLE' from public.new_finished_batch_stock limit 1;
  select (s ->> 'price')::int into a1k from public.customer_products, jsonb_array_elements(sizes) s where id = 'prod-amla' and s ->> 'label' = '1 kg';
  select (s ->> 'price')::int into b500 from public.customer_products, jsonb_array_elements(sizes) s where id = 'prod-beetroot' and s ->> 'label' = '500 g';
  orig := 3 * a1k + b500;
  items := '[{"productId":"prod-amla","sizeLabel":"1 kg","quantity":3},{"productId":"prod-beetroot","sizeLabel":"500 g","quantity":1}]';

  o := pg_temp.ck(o, '01 a customer cannot create a combo', pg_temp.try(cu, format('select public.new_mfg_combo_upsert(null,%L,%L,100,%L)', 'Hack', '', items)) like 'Only approved manufacturers%');
  o := pg_temp.ck(o, '02 nor write the table', pg_temp.try(cu, 'update public.new_combo_offers set offer_price = 1') like 'permission denied%');
  o := pg_temp.ck(o, '03 price must be below buying separately', pg_temp.try(m, format('select public.new_mfg_combo_upsert(null,%L,%L,%s,%L)', 'Family', '', orig, items)) like '%must be lower%');
  o := pg_temp.ck(o, '04 one jar is not a combo', pg_temp.try(m, format('select public.new_mfg_combo_upsert(null,%L,%L,1,%L)', 'Family', '', '[{"productId":"prod-amla","sizeLabel":"1 kg","quantity":1}]')) like '%at least two jars%');
  o := pg_temp.ck(o, '05 same pickle and size twice is refused', pg_temp.try(m, format('select public.new_mfg_combo_upsert(null,%L,%L,1,%L)', 'Family', '', '[{"productId":"prod-amla","sizeLabel":"1 kg","quantity":1},{"productId":"prod-amla","sizeLabel":"1 kg","quantity":1}]')) like '%listed twice%');
  o := pg_temp.ck(o, '06 end before start is refused', pg_temp.try(m, format('select public.new_mfg_combo_upsert(null,%L,%L,%s,%L,null,current_date+5,current_date+1)', 'Family', '', orig - 50, items)) like '%before the start%');

  v := pg_temp.rpc(m, format('public.new_mfg_combo_upsert(null,%L,%L,%s,%L)', 'Family Pickle Combo', 'Three and one', orig - 101, items)); cid := v ->> 'id';
  o := pg_temp.ck(o, '07 created, original total computed from current jar prices', (v ->> 'originalPrice')::int = orig);
  v := pg_temp.rpc(m, format('public.new_mfg_combo_upsert(null,%L,%L,%s,%L)', 'Family Pickle Combo', 'Three and one', orig - 101, items));
  o := pg_temp.ck(o, '08 a repeated create makes no second combo', (v ->> 'duplicate')::boolean and v ->> 'id' = cid);
  o := pg_temp.ck(o, '09 unpublished is hidden from customers, and from their direct reads', pg_temp.live(cid) is null
    and pg_temp.rpc(cu, format('(select to_jsonb(count(*)) from public.new_combo_offer_items where combo_id = %L)', cid))::text = '0');
  o := pg_temp.ck(o, '10 another account cannot edit, publish or list it', pg_temp.try(m2, format('select public.new_mfg_combo_upsert(%L,%L,%L,1,%L)', cid, 'Mine now', '', items)) <> 'OK'
    and pg_temp.try(m2, format('select public.new_mfg_combo_set_active(%L, true)', cid)) <> 'OK' and pg_temp.try(cu, format('select public.new_mfg_combo_set_active(%L, true)', cid)) <> 'OK');

  perform pg_temp.rpc(m, format('to_jsonb(public.new_mfg_combo_set_active(%L, true))', cid));
  v := pg_temp.live(cid);
  o := pg_temp.ck(o, '11 published: guests see items, sizes, quantities, savings and availability', (v ->> 'originalPrice')::int = orig and (v ->> 'savings')::int = 101
    and (v ->> 'totalJars')::int = 4 and (v ->> 'available')::boolean and (v ->> 'maxSets')::int = 9 and jsonb_array_length(v -> 'items') = 2);

  perform pg_temp.rpc(m, format('public.new_mfg_combo_upsert(%L,%L,%L,%s,%L,%L)', cid, 'Family Combo v2', 'Edited', orig - 100, items, 'https://example.com/c.jpg'));
  v := pg_temp.live(cid);
  o := pg_temp.ck(o, '12 edit updates the same combo, stays published, keeps its cart label', v ->> 'title' = 'Family Combo v2' and (v ->> 'offerPrice')::int = orig - 100
    and v ->> 'image' = 'https://example.com/c.jpg' and v ->> 'sizeLabel' = 'Combo' and (select count(*) from public.new_combo_offers where title like 'Family%') = 1);

  update public.new_product_inventory set available_jars = 2 where product_id = 'prod-amla' and size_label = '1 kg';
  o := pg_temp.ck(o, '13 not enough jars for one set shows out of stock, still listed', not (pg_temp.live(cid) ->> 'available')::boolean);
  update public.new_product_inventory set available_jars = 34 where product_id = 'prod-amla' and size_label = '1 kg';

  perform pg_temp.rpc(m, format('public.new_mfg_combo_upsert(%L,%L,%L,%s,%L,null,current_date+3)', cid, 'Family Combo v2', '', orig - 100, items));
  o := pg_temp.ck(o, '14 an offer not started yet is hidden and cannot enter a cart', pg_temp.live(cid) is null and pg_temp.try(cu, format('select * from public.new_catalog_price(%L, ''Combo'')', cid)) like '%no longer available%');
  update public.new_combo_offers set starts_on = current_date - 9, ends_on = current_date - 2 where id = cid;
  o := pg_temp.ck(o, '15 an expired offer is hidden, cannot be republished', pg_temp.live(cid) is null and pg_temp.try(m, format('select public.new_mfg_combo_set_active(%L, true)', cid)) like '%has ended%');
  update public.new_combo_offers set starts_on = null, ends_on = null where id = cid;

  insert into public.customer_profiles (id, full_name, mobile) values (cu, 'Test Customer', '9876500000') on conflict (id) do nothing;
  insert into public.new_checkout_settings (id) values (true) on conflict (id) do nothing;
  insert into public.customer_cart_items (user_id, product_id, size_label, quantity, unit_price) values (cu, cid, 'Combo', 2, 1)
    on conflict (user_id, product_id, size_label) do update set quantity = excluded.quantity, unit_price = 1;
  o := pg_temp.ck(o, '16 the cart line takes the server price, whatever the client sends', (select unit_price from public.customer_cart_items where user_id = cu and product_id = cid) = orig - 100);

  select available_jars into stock0 from public.new_product_inventory where product_id = 'prod-amla' and size_label = '1 kg';
  q := format('public.new_place_order(%L::jsonb)', json_build_object('items', json_build_array(
         json_build_object('productId', cid, 'sizeLabel', 'Combo', 'quantity', 2, 'unitPrice', 1),
         json_build_object('productId', 'prod-amla', 'sizeLabel', '1 kg', 'quantity', 1)),
       'paymentMethod', 'Cash on Delivery', 'address', '1 Test Street, Hyderabad', 'deliverySlot', 'morning', 'idempotencyKey', 'CMB-1'));
  ord := pg_temp.rpc(cu, q);
  o := pg_temp.ck(o, '17 checkout charges the combo price per set, to the rupee', (select sum(item_subtotal) from public.order_items where order_id = ord ->> 'orderId' and combo_id = cid) = 2 * (orig - 100));
  o := pg_temp.ck(o, '18 jars are reserved once: 2 sets x 3 plus the single jar', (select available_jars from public.new_product_inventory where product_id = 'prod-amla' and size_label = '1 kg') = stock0 - 7);
  o := pg_temp.ck(o, '19 order lines snapshot the combo name, pickles and sizes', (select count(*) from public.order_items where order_id = ord ->> 'orderId' and combo_title = 'Family Combo v2') >= 2
    and (select count(*) from jsonb_array_elements((select co.items from public.customer_orders co where co.id = ord ->> 'orderId')) e where e ->> 'comboTitle' = 'Family Combo v2') >= 2);
  o := pg_temp.ck(o, '20 the combo line left the cart', not exists (select 1 from public.customer_cart_items where user_id = cu and product_id = cid));
  select string_agg(product_name || size_label || quantity || unit_price || combo_title, ',' order by product_id, unit_price) into snapshot from public.order_items where order_id = ord ->> 'orderId' and combo_id = cid;

  perform pg_temp.rpc(m, format('public.new_mfg_combo_upsert(%L,%L,%L,%s,%L)', cid, 'Renamed', '', orig - 200, items));
  perform pg_temp.rpc(m, format('to_jsonb(public.new_mfg_combo_set_active(%L, false))', cid));
  o := pg_temp.ck(o, '21 unpublished: gone for customers, cannot be ordered', pg_temp.live(cid) is null
    and pg_temp.try(cu, 'select ' || replace(q, 'CMB-1', 'CMB-2')) like '%no longer available%');
  o := pg_temp.ck(o, '22 the placed order is unchanged by the edit and unpublish',
    snapshot = (select string_agg(product_name || size_label || quantity || unit_price || combo_title, ',' order by product_id, unit_price) from public.order_items where order_id = ord ->> 'orderId' and combo_id = cid));

  perform pg_temp.rpc(m, format('public.new_mfg_combo_save(null,%L,%L,%L,%s,%L)', 'Old app combo', '', '1 kg', 2 * a1k - 1,
    '[{"productId":"prod-amla","quantity":2}]'));
  o := pg_temp.ck(o, '23 the earlier save call still works with the same checks', exists (select 1 from public.new_combo_offers where title = 'Old app combo' and is_active));
  o := pg_temp.ck(o, '24 the manufacturer list shows published and unpublished', (select count(*) from jsonb_array_elements(pg_temp.rpc(m, 'public.new_mfg_combo_list()')) e where e ->> 'title' in ('Renamed', 'Old app combo')) = 2);

  raise exception E'RESULT%', o;
end $$;
