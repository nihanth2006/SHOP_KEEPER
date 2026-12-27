-- Batch pricing per jar size -> publish -> price edits -> customer order, through the real RPCs with separate accounts.
-- One transaction that the final RAISE rolls back; the error text is the RESULT list. Needs new_pricing_01. Uses prod-amla.
create function pg_temp.act(u uuid) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); set local role authenticated; end $f$;
create function pg_temp.try(u uuid, q text) returns text language plpgsql as $f$
declare m text := 'OK'; begin perform pg_temp.act(u); begin execute q; exception when others then m := sqlerrm; end; reset role; return m; end $f$;
create function pg_temp.rpc(u uuid, q text) returns jsonb language plpgsql as $f$
declare v jsonb; begin perform pg_temp.act(u); execute 'select ' || q into v; reset role; return v; end $f$;
create function pg_temp.ck(o text, label text, ok boolean) returns text language sql as $f$ select o || case when ok then E'\npass ' else E'\nFAIL ' end || label $f$;
create function pg_temp.prices(p text) returns text language sql as $f$ select string_agg(s ->> 'price', ',' order by (s ->> 'grams')::int) from public.customer_products c, jsonb_array_elements(c.sizes) s where c.id = p $f$;

do $$
declare
  m uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; m2 uuid := '11111111-0000-4000-8000-000000000002'; cu uuid := '53e4598d-5f0d-47a2-a236-907439df54b3';
  o text := ''; v jsonb; d jsonb; s text; bid uuid; keys text; before text; n int; save text; sizes text; ord jsonb; jars int; p text := 'prod-amla';
begin
  d := pg_temp.rpc(m, format('public.new_batch_draft_open(%L)', p));
  perform pg_temp.rpc(m, format('to_jsonb(public.new_batch_draft_set_plan(%L, 20, %L))', d ->> 'draftId', d ->> 'recipeId'));
  v := pg_temp.rpc(m, format('public.new_production_check(%L, 20, %L)', p, d ->> 'recipeId'));
  select array_agg(e ->> 'materialKey')::text into keys from jsonb_array_elements(v -> 'requirements') e;
  v := pg_temp.rpc(m, format('public.new_start_production_from_draft(%L, 20, %L::text[], ''Godown'', '''')', d ->> 'draftId', keys)); bid := (v ->> 'batchId')::uuid;
  perform pg_temp.rpc(m, format('public.new_preservation_confirm_simple(%L, current_date - 1, current_date + 5, current_date, '''')', bid));
  perform pg_temp.rpc(m, format('public.new_batch_confirm_quantity(%L, 20, 0)', bid));
  perform pg_temp.rpc(m, format('public.new_batch_packing_save(%L, 20, ''{"250":20,"500":10}''::jsonb)', bid));
  before := pg_temp.prices(p);
  v := pg_temp.rpc(m, format('public.new_batch_publish_check(%L, 365)', bid));
  o := pg_temp.ck(o, '01 a packed batch without saved prices is blocked', not (v ->> 'ready')::boolean and v ->> 'blockers' like '%Cost Simulator%');
  s := pg_temp.try(m, format('select public.new_batch_publish(%L, 365)', bid)); o := pg_temp.ck(o, '02 and cannot be pushed: ' || left(s, 80), s like '%Selling prices are not saved%');
  v := pg_temp.rpc(m, format('public.new_batch_pricing_get(%L)', bid));
  o := pg_temp.ck(o, '03 batch, product and packed jars are prefilled', v ->> 'productId' = p and (v ->> 'finishedKg')::numeric = 20 and v -> 'jars' = '{"250":20,"500":10}'::jsonb and jsonb_array_length(v -> 'sizes') = 3);
  sizes := '[{"grams":250,"price":150,"packingPerJar":12},{"grams":500,"price":280,"packingPerJar":18},{"grams":1000,"price":520,"packingPerJar":25}]';
  save := format('public.new_batch_pricing_save(%L, %L::jsonb, 3000, ''[{"name":"Labour","amount":600}]''::jsonb, 40)', bid, sizes);
  s := pg_temp.try(m, format('select public.new_batch_pricing_save(%L, %L::jsonb)', bid, sizes)); o := pg_temp.ck(o, '04 no cost is invented: ' || left(s, 70), s like 'Enter the cost%' or (v ->> 'recordedMaterialCost')::numeric > 0);
  s := pg_temp.try(m, format('select public.new_batch_pricing_save(%L, ''[{"grams":250,"price":150}]''::jsonb, 3000)', bid)); o := pg_temp.ck(o, '05 every packed size needs a price: ' || s, s like 'Enter a selling price for the 500 g%');
  s := pg_temp.try(m, format('select public.new_batch_pricing_save(%L, ''[{"grams":250,"price":20},{"grams":500,"price":280}]''::jsonb, 3000)', bid)); o := pg_temp.ck(o, '06 below cost is warned: ' || left(s, 60), s like 'Selling below cost%');
  s := pg_temp.try(m2, 'select ' || save); o := pg_temp.ck(o, '07 another account cannot price the batch: ' || s, s <> 'OK');
  s := pg_temp.try(cu, 'select ' || save); o := pg_temp.ck(o, '08 a customer cannot price the batch: ' || s, s <> 'OK');
  s := pg_temp.try(cu, format('select public.new_mfg_publish_price(%L, ''[{"label":"500 g","price":1}]''::jsonb, ''cheap'')', p)); o := pg_temp.ck(o, '09 a customer cannot edit a price: ' || s, s <> 'OK');
  s := pg_temp.try(cu, format('update public.customer_products set price = 1 where id = %L', p)); o := pg_temp.ck(o, '10 nor write the table: ' || s, s like 'permission denied%');
  v := pg_temp.rpc(m, save);
  o := pg_temp.ck(o, '11 each size has its own cost = its share by weight + its packing, and its own margin', (v #>> '{sizes,0,sharedPerJar}')::numeric * 2 = (v #>> '{sizes,1,sharedPerJar}')::numeric
    and (v #>> '{sizes,0,costPerJar}')::numeric = (v #>> '{sizes,0,sharedPerJar}')::numeric + 12 and v #>> '{sizes,0,grossMarginPct}' <> v #>> '{sizes,1,grossMarginPct}');
  v := pg_temp.rpc(m, save); select count(*) into n from public.new_batch_cost_statements where batch_id = bid;
  o := pg_temp.ck(o, '12 saving the same again adds no record', (v ->> 'duplicate')::boolean and n = 1);
  o := pg_temp.ck(o, '13 saving does not change customer prices yet', pg_temp.prices(p) = before);
  perform pg_temp.rpc(m, format('public.new_batch_packing_save(%L, 20, ''{"250":24,"500":10}''::jsonb)', bid));
  s := pg_temp.try(m, format('select public.new_batch_publish(%L, 365)', bid)); o := pg_temp.ck(o, '14 changed packaging needs the prices saved again', s like '%Selling prices are not saved%');
  perform pg_temp.rpc(m, save);
  v := pg_temp.rpc(m, format('public.new_batch_publish(%L, 365)', bid));
  o := pg_temp.ck(o, '15 pushed: packed quantities only', (v ->> 'jarsPublished')::int = 34 and (select count(*) from public.new_finished_batch_stock where batch_id = bid) = 2
    and not exists (select 1 from public.new_finished_batch_stock where batch_id = bid and grams = 1000));
  o := pg_temp.ck(o, '16 the confirmed prices are now the customer prices, with history for this batch', pg_temp.prices(p) = '150,280,520' and (select count(*) from public.new_product_price_history where batch_id = bid and actor_user_id = m) >= 1);
  s := pg_temp.try(m, format('select public.new_batch_publish(%L, 365)', bid)); o := pg_temp.ck(o, '17 no second publication: ' || s, s <> 'OK');
  s := pg_temp.try(m, 'select ' || save); o := pg_temp.ck(o, '18 batch pricing is closed after publication: ' || left(s, 50), s like '%already in customer stock%');
  insert into public.customer_profiles (id, full_name, mobile) values (cu, 'Test Customer', '9876500000') on conflict (id) do nothing;
  insert into public.new_checkout_settings (id) values (true) on conflict (id) do nothing;
  select available_jars into jars from public.customer_products where id = p;
  ord := pg_temp.rpc(cu, $q$public.new_place_order(jsonb_build_object('idempotencyKey','pr-1','paymentMethod','Cash on Delivery','deliverySlot','morning','address','Test address, Hyderabad 500001','items', jsonb_build_array(
    jsonb_build_object('productId','prod-amla','sizeLabel','250 g','quantity',2), jsonb_build_object('productId','prod-amla','sizeLabel','500 g','quantity',1))))$q$);
  o := pg_temp.ck(o, '19 customer order: each size at its own price', (select string_agg(size_label || '@' || unit_price, ',' order by size_label) from public.order_items where order_id = ord ->> 'orderId') = '250 g@150,500 g@280');
  select available_jars into jars from public.customer_products where id = p;
  perform pg_temp.rpc(m, format('public.new_mfg_publish_price(%L, ''[{"label":"250 g","price":160}]''::jsonb, ''250 edit'')', p));
  o := pg_temp.ck(o, '20 edit 250 g only', pg_temp.prices(p) = '160,280,520');
  perform pg_temp.rpc(m, format('public.new_mfg_publish_price(%L, ''[{"label":"500 g","price":295}]''::jsonb, ''500 edit'')', p));
  o := pg_temp.ck(o, '21 edit 500 g only', pg_temp.prices(p) = '160,295,520');
  perform pg_temp.rpc(m, format('public.new_mfg_publish_price(%L, ''[{"label":"1 kg","price":540}]''::jsonb, ''1 kg edit (none in stock)'')', p));
  o := pg_temp.ck(o, '22 edit 1 kg, which has no stock', pg_temp.prices(p) = '160,295,540');
  o := pg_temp.ck(o, '23 price edits move no stock', (select available_jars from public.customer_products where id = p) = jars and (select sum(jars_total) from public.new_finished_batch_stock where batch_id = bid) = 34);
  o := pg_temp.ck(o, '24 the placed order keeps its prices', (select string_agg(unit_price::text, ',' order by size_label) from public.order_items where order_id = ord ->> 'orderId') = '150,280');
  o := pg_temp.ck(o, '25 the default card price follows its size', (select price from public.customer_products where id = p) = 295);
  s := pg_temp.try(m2, format('select public.new_mfg_publish_price(%L, ''[{"label":"500 g","price":1}]''::jsonb, ''not mine'')', p)); o := pg_temp.ck(o, '26 another account cannot edit this manufacturer''s price: ' || s, s <> 'OK');
  raise exception 'RESULT%', o;
end $$;
