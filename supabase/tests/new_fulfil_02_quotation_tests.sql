-- PREPARE QUOTATION · saving, retry, made-to-order and access checks, with separate Manufacturer and Shop Owner accounts through the real RPCs.
-- One transaction that the final RAISE rolls back; the error text is the RESULT list. Needs update 3.
create function pg_temp.act(u uuid) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); set local role authenticated; end $f$;
create function pg_temp.try(u uuid, q text) returns text language plpgsql as $f$
declare m text := 'OK'; begin perform pg_temp.act(u); begin execute q; exception when others then m := sqlerrm; end; reset role; return m; end $f$;
create function pg_temp.rpc(u uuid, q text) returns jsonb language plpgsql as $f$
declare v jsonb; begin perform pg_temp.act(u); execute 'select ' || q into v; reset role; return v; end $f$;
create function pg_temp.ck(o text, label text, ok boolean) returns text language sql as $f$ select o || case when ok then E'\npass ' else E'\nFAIL ' end || label $f$;
create function pg_temp.save(r uuid, price numeric, packets integer, produce boolean, extra text default '') returns text language sql as $f$
  select format('public.new_shopbiz_quote_save(%L, (select jsonb_agg(jsonb_build_object(''requestItemId'', id, ''packets'', %s, ''pricePerKg'', %s) order by id) from public.new_shop_request_items where request_id = %L), p_allow_production => %L%s)',
    r, coalesce(packets::text, 'packets_requested'), price, r, produce, extra) $f$;

do $$
declare
  m uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; m2 uuid := '11111111-0000-4000-8000-000000000002'; a uuid := '53e4598d-5f0d-47a2-a236-907439df54b3';
  o text := ''; v jsonb; v2 jsonb; s text; r uuid; r2 uuid; l uuid; kg numeric; q uuid; conv text; fs uuid; n1 integer; n2 integer;
begin
  perform pg_temp.rpc(a, $q$public.new_shop_save_profile('Quote Test Stores','S-Q1','Owner','9876500011','12 Main Road','Hyderabad','500001','KIRANA')$q$);
  select id into fs from public.new_finished_batch_stock where manufacturer_user_id = m and status = 'ELIGIBLE' and grams = 1000 and jars_remaining >= 10 limit 1;
  v := pg_temp.rpc(m, format('public.new_mfg_outlet_list_stock(%L, 5, 300, %L, array[500,1000])', fs, 'quote test')); l := (v ->> 'listingId')::uuid;
  v := pg_temp.rpc(a, format('public.new_shop_submit_request(%L::jsonb, null, %L, %L)', jsonb_build_array(jsonb_build_object('listingId', l, 'packetGrams', 500, 'packets', 14, 'madeToOrder', true)), 'q', 'qt-1')); r := (v ->> 'requestId')::uuid;

  s := pg_temp.try(m2, 'select ' || pg_temp.save(r, 300, null, true));
  o := pg_temp.ck(o, 'another manufacturer cannot quote this request: ' || s, s <> 'OK' and not exists (select 1 from public.new_shopbiz_quotations where shop_request_id = r));
  s := pg_temp.try(a, 'select ' || pg_temp.save(r, 300, null, true));
  o := pg_temp.ck(o, 'a shop owner cannot quote: ' || s, s <> 'OK');
  s := pg_temp.try(m, 'select ' || pg_temp.save(r, 300, null, false));
  o := pg_temp.ck(o, 'box off: 7 kg against 5 kg ready is refused: ' || left(s, 60), s like 'Only 5.000 kg%');
  s := pg_temp.try(m, 'select ' || pg_temp.save(r, 0, 4, false));
  o := pg_temp.ck(o, 'zero price refused: ' || s, s <> 'OK');
  s := pg_temp.try(m, 'select ' || pg_temp.save(r, 300, 15, true));
  o := pg_temp.ck(o, 'more packets than requested refused: ' || left(s, 60), s <> 'OK');
  s := pg_temp.try(m, 'select ' || pg_temp.save(r, 300, 4, false, ', p_discount => 999999'));
  o := pg_temp.ck(o, 'discount above subtotal refused: ' || s, s <> 'OK');
  s := pg_temp.try(m, 'select ' || pg_temp.save(r, 300, 4, false, ', p_expected_preparation => current_date + 5, p_expected_dispatch => current_date + 2'));
  o := pg_temp.ck(o, 'dispatch before preparation refused: ' || s, s <> 'OK');

  select remaining_kg into kg from public.new_outlet_stock_listings where id = l;
  v := pg_temp.rpc(m, pg_temp.save(r, 300, 8, false, ', p_delivery_charge => 40, p_discount => 100, p_tax_percent => 5, p_expected_preparation => current_date + 1, p_expected_dispatch => current_date + 2, p_expected_delivery => current_date + 4, p_terms => ''t'''));
  q := (v ->> 'quotationId')::uuid;
  o := pg_temp.ck(o, 'box off: 4 kg saved and sent; server total (1200-100)*1.05+40 = ' || (v ->> 'finalPayable'), v ->> 'status' = 'SENT' and (v ->> 'finalPayable')::numeric = 1195);
  select count(*) into n1 from public.new_shopbiz_messages where quotation_id = q; select count(*) into n2 from public.notifications where user_id = a and event_key = 'shopquote:' || q || ':SENT';
  o := pg_temp.ck(o, 'one chat card and one notification for the shop', n1 = 1 and n2 = 1);
  v2 := pg_temp.rpc(m, pg_temp.save(r, 300, 8, false, ', p_delivery_charge => 40, p_discount => 100, p_tax_percent => 5, p_expected_preparation => current_date + 1, p_expected_dispatch => current_date + 2, p_expected_delivery => current_date + 4, p_terms => ''t'''));
  o := pg_temp.ck(o, 'sending the same again (retry) returns the same quotation, no new card or version', v2 ->> 'quotationId' = q::text and (v2 ->> 'duplicate')::boolean
    and (select count(*) from public.new_shopbiz_quotations where shop_request_id = r) = 1 and (select count(*) from public.new_shopbiz_messages where quotation_id = q) = 1);
  o := pg_temp.ck(o, 'quoting deducts no stock, takes no payment, creates no payment request', (select remaining_kg from public.new_outlet_stock_listings where id = l) = kg
    and not exists (select 1 from public.new_shopbiz_payment_requests where shop_request_id = r) and (select fulfilment_status from public.new_shop_requests where id = r) = 'QUOTED');
  o := pg_temp.ck(o, 'shop owner sees it under Quotations', pg_temp.rpc(a, $q$public.new_fulfil_orders('shop_owner')$q$)::text like '%' || (v ->> 'quoteNo') || '%');

  v := pg_temp.rpc(m, pg_temp.save(r, 300, null, true));
  o := pg_temp.ck(o, 'box on: 7 kg against 5 kg ready is sent as version 2', (v ->> 'version')::integer = 2 and v ->> 'status' = 'SENT'); q := (v ->> 'quotationId')::uuid;
  v := pg_temp.rpc(a, format('public.new_shopbiz_quote_accept(%L)', q));
  o := pg_temp.ck(o, 'accepting the saved id reserves only the 5 kg that exist, marks the rest made-to-order, not paid', (select sum(packets) from public.new_shop_order_allocations where request_id = r) = 10
    and (select remaining_kg from public.new_outlet_stock_listings where id = l) = 0 and (select bool_and(made_to_order) from public.new_shop_request_items where request_id = r)
    and (select fulfilment_status from public.new_shop_requests where id = r) = 'QUOTATION_ACCEPTED' and (select status from public.new_shopbiz_payment_requests where shop_request_id = r) <> 'PAYMENT_PAID_VERIFIED');
  raise exception 'RESULT%', o;
end $$;
