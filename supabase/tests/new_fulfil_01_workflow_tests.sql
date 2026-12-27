-- Manufacturer <-> Shop Owner ORDER FULFILMENT · the 24 workflow tests, run with separate Manufacturer and Shop Owner accounts through the real RPCs.
-- EVERYTHING runs in one transaction that the final RAISE rolls back; the error text is the RESULT list. Nothing persists.
-- Razorpay is NOT contacted: the service-role payment RPCs are driven exactly as the Edge Function drives them after it has verified a payment.
create function pg_temp.act(u uuid) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); set local role authenticated; end $f$;
create function pg_temp.ck(o text, label text, ok boolean) returns text language sql as $f$ select o || case when ok then E'\npass ' else E'\nFAIL ' end || label $f$;
-- runs one statement as a user and returns 'OK' or the error text
create function pg_temp.try(u uuid, q text) returns text language plpgsql as $f$
declare m text := 'OK'; begin perform pg_temp.act(u); begin execute q; exception when others then m := sqlerrm; end; reset role; return m; end $f$;
create function pg_temp.rpc(u uuid, q text) returns jsonb language plpgsql as $f$
declare v jsonb; begin perform pg_temp.act(u); execute 'select ' || q into v; reset role; return v; end $f$;
create function pg_temp.stage(r uuid) returns text language sql as $f$ select fulfilment_status from public.new_shop_requests where id = r $f$;
create function pg_temp.item(r uuid, g integer) returns uuid language sql as $f$ select id from public.new_shop_request_items where request_id = r and packet_grams = g $f$;
create function pg_temp.paid_order(m uuid, s uuid, items jsonb, prod boolean, k text) returns uuid language plpgsql as $f$
declare v jsonb; r uuid; pid text; begin
  v := pg_temp.rpc(s, format('public.new_shop_submit_request(%L::jsonb, null, %L, %L)', items, 'test', k)); r := (v ->> 'requestId')::uuid;
  v := pg_temp.rpc(m, format('public.new_shopbiz_quote_save(%L, (select jsonb_agg(jsonb_build_object(''requestItemId'', id, ''packets'', packets_requested, ''pricePerKg'', 300)) from public.new_shop_request_items where request_id = %L), p_allow_production => %L)', r, r, prod));
  v := pg_temp.rpc(s, format('public.new_shopbiz_quote_accept(%L)', v ->> 'quotationId')); pid := v ->> 'paymentRequestId';
  perform public.new_shopbiz_payment_attach_order(pid, 'order_' || k, 'test');
  perform public.new_shopbiz_payment_mark_paid(pid, 'order_' || k, 'pay_' || k, (select amount_paise from public.new_shopbiz_payment_requests where id = pid), 'upi', 'verify');
  return r; end $f$;

do $$
declare
  m uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; m2 uuid := '11111111-0000-4000-8000-000000000002';
  a uuid := '53e4598d-5f0d-47a2-a236-907439df54b3'; b uuid := '65f8d3a2-e898-4689-bca7-20c20fe03ec4';
  o text := ''; v jsonb; v2 jsonb; s text; n integer; x numeric; fs public.new_finished_batch_stock%rowtype; l uuid; r uuid; r2 uuid; r3 uuid; r4 uuid; q uuid; pid text; conv text; bt uuid; al uuid; al2 uuid; dl record; dc uuid; paise bigint; keys text[];
  cust0 text; cust1 text; sup0 text; sup1 text; old0 text; old1 text; k text; t text;
begin
  -- snapshots of everything this workflow must leave alone
  select md5(coalesce(string_agg(z::text, '|' order by z::text), '')) into cust0 from (select o1 from public.customer_orders o1 union all select null where false) z;
  sup0 := (select md5(coalesce(string_agg(z::text, '|' order by z::text), '')) from public.new_supplier_ingredients z);
  select md5(string_agg(z::text, '|' order by id::text)) into old0 from public.new_shop_order_allocations z;

  perform pg_temp.rpc(a, $q$public.new_shop_save_profile('Sri Lakshmi Stores','S-T101','Test Owner A','9876500001','12 Main Road','Hyderabad','500001','KIRANA')$q$);
  perform pg_temp.rpc(b, $q$public.new_shop_save_profile('Annapurna Provisions','S-T102','Test Owner B','9876500002','5 Market Road','Warangal','506002','SUPERMARKET')$q$);
  select * into fs from public.new_finished_batch_stock where manufacturer_user_id = m and status = 'ELIGIBLE' and grams = 1000 and jars_remaining >= 20 order by created_at limit 1;
  v := pg_temp.rpc(m, format('public.new_mfg_outlet_list_stock(%L, 12, 300, %L, array[100,250,500,1000])', fs.id, 'fulfil test')); l := (v ->> 'listingId')::uuid;

  -- ===== 1-2 request =====
  v := pg_temp.rpc(a, format('public.new_shop_submit_request(%L::jsonb, null, %L, %L)', jsonb_build_array(jsonb_build_object('listingId', l, 'packetGrams', 250, 'packets', 20), jsonb_build_object('listingId', l, 'packetGrams', 500, 'packets', 6), jsonb_build_object('listingId', l, 'packetGrams', 1000, 'packets', 2)), 'mixed', 'f-1'));
  r := (v ->> 'requestId')::uuid; select id into conv from public.new_shopbiz_conversations where shop_request_id = r;
  o := pg_temp.ck(o, '01 shop owner submits a mixed-size request (' || (v ->> 'requestNo') || '), stage REQUESTED, listing not touched', pg_temp.stage(r) = 'REQUESTED' and (select remaining_kg from public.new_outlet_stock_listings where id = l) = 12);
  v := pg_temp.rpc(m, $q$public.new_fulfil_orders('manufacturer')$q$); v2 := pg_temp.rpc(b, $q$public.new_fulfil_orders('shop_owner')$q$);
  o := pg_temp.ck(o, '02 manufacturer sees the request with Shop ID; another shop does not', exists (select 1 from jsonb_array_elements(v) e where e ->> 'id' = r::text and e ->> 'shop_code' like 'SO-%') and v2::text not like '%' || r || '%'
     and exists (select 1 from public.notifications where user_id = m and event_key = 'shopreq:' || r || ':SUBMITTED'));

  -- ===== 3-4 quotation =====
  t := format('public.new_shopbiz_quote_save(%L, (select jsonb_agg(jsonb_build_object(''requestItemId'', id, ''packets'', packets_requested, ''pricePerKg'', 310)) from public.new_shop_request_items where request_id = %L), 50, 0, 0, current_date + 3, current_date + 5, 7, null, null, true, current_date + 2, false)', r, r);
  v := pg_temp.rpc(m, t); q := (v ->> 'quotationId')::uuid;
  o := pg_temp.ck(o, '03 quotation with preparation, dispatch and delivery dates is received; stage QUOTED; payable 10 kg x 310 + 50 = 3150', (v ->> 'finalPayable')::numeric = 3150 and pg_temp.stage(r) = 'QUOTED'
     and (select expected_preparation_date from public.new_shopbiz_quotations where id = q) = current_date + 2 and exists (select 1 from public.notifications where user_id = a and event_key = 'shopquote:' || q || ':SENT'));
  o := pg_temp.ck(o, '03b a preparation date after the dispatch date is refused', pg_temp.try(m, 'select public.new_shopbiz_quote_save(''' || r || ''', ''[]''::jsonb, p_expected_dispatch => current_date + 1, p_expected_preparation => current_date + 2)') <> 'OK');
  v := pg_temp.rpc(a, format('public.new_shopbiz_quote_accept(%L)', q)); pid := v ->> 'paymentRequestId';
  o := pg_temp.ck(o, '04 acceptance reserves 10 kg as HELD allocations and moves to QUOTATION_ACCEPTED', pg_temp.stage(r) = 'QUOTATION_ACCEPTED' and (select sum(kg) from public.new_shop_order_allocations where request_id = r and status = 'HELD') = 10 and (select remaining_kg from public.new_outlet_stock_listings where id = l) = 2);

  -- ===== 5, 6, 20 payment =====
  o := pg_temp.ck(o, '05a no preparation before payment', pg_temp.try(m, format('select public.new_mfg_fulfil_use_reserved(%L)', r)) like 'Preparation can start only after%');
  perform public.new_shopbiz_payment_attach_order(pid, 'order_f1', 'test');
  o := pg_temp.ck(o, '05 payment initiated: stage PAYMENT_PENDING, not paid', pg_temp.stage(r) = 'PAYMENT_PENDING');
  perform public.new_shopbiz_payment_mark_state(pid, 'PAYMENT_FAILED', 'card declined', 'verify', null);
  o := pg_temp.ck(o, '20 failed payment does not move the order forward (back to QUOTATION_ACCEPTED, preparation still refused)', pg_temp.stage(r) = 'QUOTATION_ACCEPTED' and pg_temp.try(m, format('select public.new_mfg_fulfil_use_reserved(%L)', r)) <> 'OK');
  o := pg_temp.ck(o, '20b shop owner and manufacturer cannot mark a payment verified themselves', pg_temp.try(a, format('select public.new_shopbiz_payment_mark_paid(%L, ''order_f1'', ''pay_x'', 1, ''upi'', ''x'')', pid)) like 'permission denied%' and pg_temp.try(m, format('update public.new_shop_requests set fulfilment_status = ''PAID'' where id = %L', r)) like 'permission denied%');
  select amount_paise into paise from public.new_shopbiz_payment_requests where id = pid;
  begin perform public.new_shopbiz_payment_mark_paid(pid, 'order_f1', 'pay_f1', paise - 1, 'upi', 'verify'); s := 'OK'; exception when others then s := sqlerrm; end;
  o := pg_temp.ck(o, '06a a wrong amount is refused by the backend', s like '%does not match%' and pg_temp.stage(r) <> 'PAID');
  perform public.new_shopbiz_payment_mark_paid(pid, 'order_f1', 'pay_f1', paise, 'upi', 'verify'); perform public.new_shopbiz_payment_mark_paid(pid, 'order_f1', 'pay_f1', paise, 'upi', 'webhook');
  o := pg_temp.ck(o, '06 backend-verified payment moves the order to PAID once; stock is not delivered and shop inventory is empty', pg_temp.stage(r) = 'PAID' and (select status from public.new_shop_requests where id = r) = 'APPROVED'
     and (select count(*) from public.new_shopbiz_payment_history where payment_request_id = pid and payment_status = 'PAYMENT_PAID_VERIFIED') = 1 and not exists (select 1 from public.new_shop_inventory where request_id = r)
     and (select count(*) from public.notifications where user_id = m and event_key = 'fulfil:' || r || ':ALLOCATE:M') = 1);
  v := pg_temp.rpc(m, $q$public.new_fulfil_orders('manufacturer')$q$);
  o := pg_temp.ck(o, '07 paid order appears for the manufacturer with stage PAID, verified payment, Rs. 3150 and all lines', exists (select 1 from jsonb_array_elements(v) e where e ->> 'id' = r::text and e ->> 'stage' = 'PAID' and e ->> 'payment_status' = 'PAYMENT_PAID_VERIFIED' and (e ->> 'final_payable')::numeric = 3150 and jsonb_array_length(e -> 'items') = 3));

  -- ===== 8, 19 existing stock =====
  o := pg_temp.ck(o, '08a the other manufacturer cannot open or allocate this order', pg_temp.try(m2, format('select public.new_mfg_fulfil_use_reserved(%L)', r)) = 'Order not found.' and pg_temp.try(m2, format('select public.new_fulfil_order_detail(%L)', r)) = 'Order not found.' and pg_temp.try(a, format('select public.new_mfg_fulfil_use_reserved(%L)', r)) like 'Only approved%');
  select id into al from public.new_shop_order_allocations where request_id = r and packet_grams = 1000;
  o := pg_temp.ck(o, '19a allocating more packets than the order needs is refused', pg_temp.try(m, format('select public.new_mfg_fulfil_allocate(%L, %L, ''LISTING'', %L, 1)', r, pg_temp.item(r, 1000), l)) like 'Only 0 more packet%');
  -- choose a different source for the 1 kg packets: release, then take finished jars of the same batch
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_release(%L)', al));
  select jars_remaining into n from public.new_finished_batch_stock where id = fs.id;
  v := pg_temp.rpc(m, format('public.new_mfg_fulfil_allocate(%L, %L, ''JARS'', %L, 2)', r, pg_temp.item(r, 1000), fs.id));
  o := pg_temp.ck(o, '08 released stock returns to the listing (2 -> 4 kg) and finished jars of a chosen batch are linked to the order line', (select remaining_kg from public.new_outlet_stock_listings where id = l) = 4 and (select jars_remaining from public.new_finished_batch_stock where id = fs.id) = n - 2
     and (select batch_id from public.new_shop_order_allocations where id = (v ->> 'allocationId')::uuid) = fs.batch_id and (select status from public.new_shop_requests where id = r) = 'PREPARING');
  v := pg_temp.rpc(m, format('public.new_mfg_fulfil_use_reserved(%L)', r));
  o := pg_temp.ck(o, '08b using the reserved batches completes the allocation: BATCH_ALLOCATED, 10 kg', v ->> 'stage' = 'BATCH_ALLOCATED' and (select sum(kg) from public.new_shop_order_allocations where request_id = r and status = 'ALLOCATED') = 10);
  o := pg_temp.ck(o, '08c shop owner can no longer cancel after preparation started', pg_temp.try(a, format('select public.new_shop_cancel_request(%L, ''x'')', r)) like '%can no longer be cancelled%');
  -- same stock cannot be promised twice: shop B wants 5 kg, 4 kg is left
  v := pg_temp.rpc(b, format('public.new_shop_submit_request(%L::jsonb, null, '''', ''f-2'')', jsonb_build_array(jsonb_build_object('listingId', l, 'packetGrams', 1000, 'packets', 4)))); r2 := (v ->> 'requestId')::uuid;
  s := pg_temp.try(b, format('select public.new_shop_submit_request(%L::jsonb, null, '''', ''f-3'')', jsonb_build_array(jsonb_build_object('listingId', l, 'packetGrams', 1000, 'packets', 5))));
  o := pg_temp.ck(o, '19 stock reserved for one order is not available to another (5 kg asked, 4 kg free)', s like '%only has 4%');
  o := pg_temp.ck(o, '19b a new request starts as REQUESTED and stage jumps are impossible', pg_temp.stage(r2) = 'REQUESTED' and pg_temp.try(m, format('select public.new_mfg_fulfil_dispatch(%L, ''{"method":"PICKUP"}'')', r2)) like 'Preparation can start%');
  begin update public.new_shop_requests set fulfilment_status = 'DISPATCHED' where id = r2; s := 'OK'; exception when others then s := sqlerrm; end;
  o := pg_temp.ck(o, '19c the stage guard rejects REQUESTED -> DISPATCHED even for the database owner', s like 'Invalid order stage change%');

  -- ===== 11-12 packaging =====
  select id into al from public.new_shop_order_allocations where request_id = r and packet_grams = 250 and status = 'ALLOCATED';
  o := pg_temp.ck(o, '11 packaging above the allocated weight, negative or fractional counts are refused', pg_temp.try(m, format('select public.new_mfg_fulfil_pack(%L, ''[{"allocationId":"%s","packets":21}]'')', r, al)) like '%only 20 packets%'
     and pg_temp.try(m, format('select public.new_mfg_fulfil_pack(%L, ''[{"allocationId":"%s","packets":-1}]'')', r, al)) like 'Packets must be%' and pg_temp.try(m, format('select public.new_mfg_fulfil_pack(%L, ''[{"allocationId":"%s","packets":1.5}]'')', r, al)) like 'Packets must be%');
  v := pg_temp.rpc(m, format('public.new_mfg_fulfil_pack(%L, ''[{"allocationId":"%s","packets":10}]'')', r, al));
  o := pg_temp.ck(o, '11b partial packing is saved: PACKAGING_IN_PROGRESS, 2.5 kg', v ->> 'stage' = 'PACKAGING_IN_PROGRESS' and (v ->> 'totalKg')::numeric = 2.5);
  o := pg_temp.ck(o, '12a cannot be marked ready while packets are missing; dispatch is refused too', pg_temp.try(m, format('select public.new_mfg_fulfil_ready(%L)', r)) like '%are packed. Pack the rest%' and pg_temp.try(m, format('select public.new_mfg_fulfil_dispatch(%L, ''{"method":"PICKUP"}'')', r)) like 'Finish packaging%');
  o := pg_temp.ck(o, '12b packed packets cannot be released', pg_temp.try(m, format('select public.new_mfg_fulfil_release(%L)', al)) like '%already packed%');
  v := pg_temp.rpc(m, format('public.new_mfg_fulfil_pack(%L, (select jsonb_agg(jsonb_build_object(''allocationId'', id, ''packets'', packets)) from public.new_shop_order_allocations where request_id = %L and status = ''ALLOCATED''))', r, r));
  v2 := pg_temp.rpc(m, format('public.new_mfg_fulfil_ready(%L)', r));
  o := pg_temp.ck(o, '12 mixed packing 20x250 g + 6x500 g + 2x1 kg = 28 packets, 10 kg -> READY_FOR_DISPATCH', (v ->> 'totalPackets')::int = 28 and (v ->> 'totalKg')::numeric = 10 and v2 ->> 'stage' = 'READY_FOR_DISPATCH' and exists (select 1 from public.notifications where user_id = a and event_key = 'fulfil:' || r || ':READY'));

  -- ===== 13-14 dispatch =====
  insert into storage.objects (bucket_id, name) values ('business-chat-attachments', conv || '/images/proof.jpg'), ('business-chat-attachments', conv || '/images/broken.jpg');
  o := pg_temp.ck(o, '13a dispatch needs a carrier, a sensible date and a real proof file', pg_temp.try(m, format('select public.new_mfg_fulfil_dispatch(%L, ''{"method":"COURIER"}'')', r)) like 'Enter the courier%'
     and pg_temp.try(m, format('select public.new_mfg_fulfil_dispatch(%L, ''{"method":"PICKUP","proofPath":"other/images/x.jpg"}'')', r)) like '%proof file%' and pg_temp.try(m, format('select public.new_mfg_fulfil_dispatch(%L, ''{"method":"PICKUP","dispatchDate":"2020-01-01"}'')', r)) like 'Check the dispatch%');
  t := format('public.new_mfg_fulfil_dispatch(%L, %L::jsonb)', r, jsonb_build_object('method', 'COURIER', 'partner', 'DTDC', 'tracking', 'TRK-77', 'expectedDeliveryDate', current_date + 3, 'notes', 'Keep upright', 'proofPath', conv || '/images/proof.jpg', 'proofName', 'proof.jpg'));
  v := pg_temp.rpc(m, t); v2 := pg_temp.rpc(m, t);
  o := pg_temp.ck(o, '13 dispatch recorded once with batches, 28 packets and 10 kg; repeating it returns the same dispatch', v ->> 'stage' = 'DISPATCHED' and v2 ->> 'duplicate' = 'true' and v2 ->> 'dispatchId' = v ->> 'dispatchId' and (select count(*) from public.new_shop_order_dispatches where request_id = r and total_packets = 28 and total_kg = 10) = 1 and (select count(*) from public.new_shop_order_dispatch_lines where request_id = r and batch_id = fs.batch_id) = 3);
  o := pg_temp.ck(o, '13b dispatching does not add stock to the shop', not exists (select 1 from public.new_shop_inventory where request_id = r) and (select status from public.new_shop_requests where id = r) = 'DISPATCHED');
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_delivery_update(%L, ''IN_TRANSIT'')', r)); s := pg_temp.stage(r);
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_delivery_update(%L, ''DELIVERED'')', r));
  v := pg_temp.rpc(a, format('public.new_fulfil_order_detail(%L)', r));
  o := pg_temp.ck(o, '14 shop owner sees dispatch number, tracking, transit and "delivered, awaiting receipt"; still no stock added', s = 'IN_TRANSIT' and v -> 'dispatch' ->> 'tracking_number' = 'TRK-77' and v -> 'dispatch' ->> 'status' = 'DELIVERED' and jsonb_array_length(v -> 'dispatch_lines') = 3
     and not exists (select 1 from public.new_shop_inventory where request_id = r) and exists (select 1 from public.notifications where user_id = a and event_key = 'fulfil:' || r || ':DISPATCHED'));

  -- ===== 15-18, 21-22 receipt: 28 sent, 26 good, 1 damaged, 1 missing =====
  select id into al from public.new_shop_order_dispatch_lines where request_id = r and packet_grams = 250;
  v2 := (select jsonb_agg(jsonb_build_object('lineId', id, 'received', case when packet_grams = 250 then 18 else packets_dispatched end, 'damaged', case when packet_grams = 250 then 1 else 0 end)) from public.new_shop_order_dispatch_lines where request_id = r);
  o := pg_temp.ck(o, '15a receiving more than was sent, skipping a line, or a difference without remarks is refused; strangers cannot confirm', pg_temp.try(a, format('select public.new_shop_fulfil_receive(%L, ''[{"lineId":"%s","received":21}]'')', r, al)) <> 'OK' and pg_temp.try(a, format('select public.new_shop_fulfil_receive(%L, ''[]'')', r)) like 'Enter the packets received%'
     and pg_temp.try(a, format('select public.new_shop_fulfil_receive(%L, %L::jsonb)', r, v2)) like 'Describe what%' and pg_temp.try(b, format('select public.new_shop_fulfil_receive(%L, %L::jsonb)', r, v2)) = 'Order not found.' and pg_temp.try(m, format('select public.new_shop_fulfil_receive(%L, %L::jsonb)', r, v2)) = 'Order not found.');
  v2 := (select jsonb_agg(case when e ->> 'lineId' = al::text then e || jsonb_build_object('remarks', '1 leaked, 1 not in the box', 'images', jsonb_build_array(jsonb_build_object('path', conv || '/images/broken.jpg', 'name', 'broken.jpg'))) else e end) from jsonb_array_elements(v2) e);
  t := format('public.new_shop_fulfil_receive(%L, %L::jsonb, ''counted at the shop'')', r, v2);
  v := pg_temp.rpc(a, t);
  o := pg_temp.ck(o, '15 receipt confirmed with a discrepancy: stage RECEIVED', v ->> 'stage' = 'RECEIVED' and (v ->> 'addedPackets')::int = 26 and pg_temp.stage(r) = 'RECEIVED');
  o := pg_temp.ck(o, '16 inventory grew by exactly the accepted quantity (18 of 20 x 250 g; 26 packets in total), damaged and missing excluded', (select sum(received_packets) from public.new_shop_inventory where request_id = r) = 26 and (select available_packets from public.new_shop_inventory where request_id = r and packet_grams = 250) = 18);
  o := pg_temp.ck(o, '17 ledger has opening 0, received, closing, batch ID and order reference; inventory keeps the production batch', (select count(*) from public.new_shop_inventory_ledger g join public.new_shop_inventory i on i.id = g.inventory_id where g.request_id = r and g.entry_type = 'RECEIVED' and g.opening_packets = 0 and g.balance_after = g.packets
      and g.batch_id = fs.batch_id and g.batch_code = fs.batch_code and g.request_no = (select request_no from public.new_shop_requests where id = r) and i.batch_id = fs.batch_id and i.expiry_date = fs.expiry_date) = 3);
  perform pg_temp.rpc(a, format('public.new_shop_record_stock_movement((select id from public.new_shop_inventory where request_id = %L and packet_grams = 250), ''SOLD'', 5)', r));
  o := pg_temp.ck(o, '17b a sale continues the same ledger: opening 18, sold 5, closing 13', exists (select 1 from public.new_shop_inventory_ledger where request_id = r and entry_type = 'SOLD' and opening_packets = 18 and packets = 5 and balance_after = 13 and batch_code = fs.batch_code));
  v2 := pg_temp.rpc(a, t);
  o := pg_temp.ck(o, '18 confirming again changes nothing', v2 ->> 'duplicate' = 'true' and (select sum(received_packets) from public.new_shop_inventory where request_id = r) = 26 and (select count(*) from public.new_shop_inventory_ledger where request_id = r and entry_type = 'RECEIVED') = 3 and (select count(*) from public.notifications where user_id = a and event_key = 'fulfil:' || r || ':STOCK') = 1);
  o := pg_temp.ck(o, '18b the old receipt function reports the order as already done and the old one-step dispatch refuses quoted orders', pg_temp.try(a, format('select public.new_shop_confirm_receipt(%L, ''[]'')', r)) = 'OK' and pg_temp.try(m, format('select public.new_mfg_shop_request_advance(%L, ''DISPATCHED'')', r2)) like 'Paid orders are prepared%');
  o := pg_temp.ck(o, '21 partial delivery: line shows sent 20, received 18, damaged 1, missing 1', exists (select 1 from public.new_shop_order_dispatch_lines where id = al and packets_dispatched = 20 and packets_received = 18 and packets_damaged = 1 and packets_missing = 1) and (select has_discrepancy from public.new_shop_requests where id = r));
  select id into dc from public.new_shop_order_discrepancies where request_id = r and kind = 'DAMAGED';
  o := pg_temp.ck(o, '22a each difference is a record with batch, amount, remarks and photo', (select count(*) from public.new_shop_order_discrepancies where request_id = r and packets = 1 and batch_code = fs.batch_code and amount = 77.50 and jsonb_array_length(images) = 1) = 2);
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_respond(%L, ''Will replace it with the next order'')', dc));
  perform pg_temp.rpc(a, format('public.new_shop_fulfil_resolve(%L)', dc)); s := pg_temp.stage(r);
  perform pg_temp.rpc(a, format('public.new_shop_fulfil_resolve((select id from public.new_shop_order_discrepancies where request_id = %L and kind = ''MISSING''))', r));
  o := pg_temp.ck(o, '22 manufacturer response reaches the shop; the order completes only when every difference is closed', s = 'RECEIVED' and pg_temp.stage(r) = 'COMPLETED' and exists (select 1 from public.notifications where user_id = a and event_key like 'fulfil:' || r || ':RESPONSE:%'));
  o := pg_temp.ck(o, '22b full history: every stage in order with user and time', (select string_agg(detail ->> 'to', '>' order by id) from public.new_shopbiz_events where shop_request_id = r and event_type = 'STAGE') =
     'REQUESTED>QUOTED>QUOTATION_ACCEPTED>PAYMENT_PENDING>QUOTATION_ACCEPTED>PAID>BATCH_ALLOCATED>PACKAGING_IN_PROGRESS>READY_FOR_DISPATCH>DISPATCHED>IN_TRANSIT>RECEIVED>COMPLETED');

  -- ===== 9-10 new production batch: shop B orders 14 kg, only 4 kg is ready =====
  s := pg_temp.try(b, format('select public.new_shop_submit_request(%L::jsonb, null, '''', ''f-4'')', jsonb_build_array(jsonb_build_object('listingId', l, 'packetGrams', 500, 'packets', 28))));
  r3 := pg_temp.paid_order(m, b, jsonb_build_array(jsonb_build_object('listingId', l, 'packetGrams', 500, 'packets', 28, 'madeToOrder', true)), true, 'f-5');
  select coalesce(sum(packets), 0) into n from public.new_shop_order_allocations where request_id = r3;
  o := pg_temp.ck(o, '09a more than the ready stock needs an explicit made-to-order request; 8 packets are reserved, 20 stay open', s like '%only has 4%' and n = 8 and pg_temp.stage(r3) = 'PAID' and (select made_to_order from public.new_shop_request_items where request_id = r3));
  v := pg_temp.rpc(m, format('public.new_mfg_fulfil_start_production(%L, %L)', r3, fs.product_id)); v2 := pg_temp.rpc(m, format('public.new_mfg_fulfil_start_production(%L, %L)', r3, fs.product_id));
  o := pg_temp.ck(o, '09b production is linked through the existing draft (batch ID ' || (v ->> 'batchCode') || ', 10 kg planned); repeating it does not create another', (v ->> 'neededKg')::numeric = 10 and v2 ->> 'duplicate' = 'true' and v2 ->> 'draftId' = v ->> 'draftId' and (select planned_kg from public.new_production_drafts where id = (v ->> 'draftId')::uuid) >= 10);
  select array_agg(i.material_key) into keys from public.new_recipe_ingredients i join public.new_production_drafts d on d.recipe_id = i.recipe_id where d.id = (v ->> 'draftId')::uuid;
  v2 := pg_temp.rpc(m, format('public.new_start_production_from_draft(%L, 12, %L::text[])', v ->> 'draftId', keys)); bt := (v2 ->> 'batchId')::uuid;
  o := pg_temp.ck(o, '09 the existing production workflow starts the batch and the order follows: PRODUCTION_IN_PROGRESS', pg_temp.stage(r3) = 'PRODUCTION_IN_PROGRESS' and (select batch_id from public.new_shop_order_batches where request_id = r3) = bt);
  o := pg_temp.ck(o, '09c an unfinished batch cannot be allocated', pg_temp.try(m, format('select public.new_mfg_fulfil_allocate(%L, %L, ''BATCH'', %L, 20)', r3, pg_temp.item(r3, 500), bt)) like '%is not finished yet%');
  perform pg_temp.rpc(m, format('public.new_preservation_confirm_simple(%L, current_date - 1, current_date + 5, current_date, '''')', bt));
  perform pg_temp.rpc(m, format('public.new_batch_confirm_quantity(%L, 12, 0.5)', bt));
  o := pg_temp.ck(o, '10a finished quantity recorded: PRODUCTION_COMPLETED, 12 kg free, manufacturer told to allocate', pg_temp.stage(r3) = 'PRODUCTION_COMPLETED' and public.new_fulfil_batch_free_kg_i(bt) = 12 and exists (select 1 from public.notifications where user_id = m and event_key = 'fulfil:' || r3 || ':ALLOCATE:' || bt || ':M'));
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_use_reserved(%L)', r3));
  v := pg_temp.rpc(m, format('public.new_mfg_fulfil_allocate(%L, %L, ''BATCH'', %L, 20, 120)', r3, pg_temp.item(r3, 500), bt));
  o := pg_temp.ck(o, '10 the new batch is linked to this order only (10 kg); one line is supplied from two batches; 2 kg surplus stays available', v ->> 'stage' = 'BATCH_ALLOCATED' and (select count(distinct batch_id) from public.new_shop_order_allocations where request_id = r3 and status = 'ALLOCATED') = 2 and public.new_fulfil_batch_free_kg_i(bt) = 2 and not exists (select 1 from public.new_shop_order_allocations where batch_id = bt and request_id <> r3));
  o := pg_temp.ck(o, '10b customer packing of that batch is limited to the 2 kg surplus, and its finished quantity cannot be lowered', pg_temp.try(m, format('select public.new_batch_packing_save(%L, 12, ''{"1000":3}'')', bt)) like '%allocated to shop orders%' and pg_temp.try(m, format('select public.new_batch_packing_save(%L, 12, ''{"1000":2}'')', bt)) = 'OK' and pg_temp.try(m, format('select public.new_batch_confirm_quantity(%L, 11, 0)', bt)) like '%already allocated%');
  perform pg_temp.rpc(m, format('public.new_batch_pricing_save(%L, ''[{"grams":1000,"price":500}]''::jsonb, 200)', bt));   -- since new_pricing_01 a batch is priced before it is pushed
  v := pg_temp.rpc(m, format('public.new_batch_publish(%L)', bt));
  o := pg_temp.ck(o, '28 the 2 kg surplus is still published to Customer Stock by the unchanged customer workflow; the order share is not', (v ->> 'jarsPublished')::int = 2 and (select sum(jars_total * grams) from public.new_finished_batch_stock where batch_id = bt) = 2000 and public.new_fulfil_batch_free_kg_i(bt) = 0);
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_pack(%L, (select jsonb_agg(jsonb_build_object(''allocationId'', id, ''packets'', packets)) from public.new_shop_order_allocations where request_id = %L and status = ''ALLOCATED''))', r3, r3));
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_ready(%L)', r3)); perform pg_temp.rpc(m, format('public.new_mfg_fulfil_dispatch(%L, ''{"method":"PICKUP"}'')', r3));
  v := pg_temp.rpc(b, format('public.new_shop_fulfil_receive(%L, (select jsonb_agg(jsonb_build_object(''lineId'', id, ''received'', packets_dispatched)) from public.new_shop_order_dispatch_lines where request_id = %L))', r3, r3));
  o := pg_temp.ck(o, '10c two-batch order received in full: COMPLETED, two inventory rows with their own batch IDs', v ->> 'stage' = 'COMPLETED' and (select count(distinct batch_id) from public.new_shop_inventory where request_id = r3) = 2 and (select sum(received_packets) from public.new_shop_inventory where request_id = r3) = 28);

  -- ===== underproduction / partial supply and cancellation =====
  perform pg_temp.rpc(m, format('public.new_mfg_shop_request_review(%L, ''REJECT'', ''Out of stock'')', r2));
  o := pg_temp.ck(o, '23a a rejected request ends as REJECTED with its reason', pg_temp.stage(r2) = 'REJECTED' and (select decision_reason from public.new_shop_requests where id = r2) = 'Out of stock');
  v := pg_temp.rpc(m, format('public.new_mfg_outlet_list_stock(%L, 3, 300)', fs.id));
  r4 := pg_temp.paid_order(m, b, jsonb_build_array(jsonb_build_object('listingId', v ->> 'listingId', 'packetGrams', 1000, 'packets', 5, 'madeToOrder', true)), true, 'f-6');
  s := pg_temp.try(m, format('select public.new_mfg_fulfil_set_short(%L, %L, 3, ''Batch gave less'')', r4, pg_temp.item(r4, 1000)));
  perform pg_temp.rpc(m, format('public.new_mfg_fulfil_set_short(%L, %L, 2, ''Batch gave less than planned'')', r4, pg_temp.item(r4, 1000)));
  v2 := pg_temp.rpc(m, format('public.new_mfg_fulfil_use_reserved(%L)', r4));
  o := pg_temp.ck(o, '21b partial supply: 2 of 5 packets recorded short with a reason, the shop is told, the rest can go ahead', s <> 'OK' and v2 ->> 'stage' = 'BATCH_ALLOCATED' and exists (select 1 from public.notifications where user_id = b and event_key like 'fulfil:' || r4 || ':SHORT:%'));
  perform pg_temp.rpc(m, format('public.new_mfg_shop_request_review(%L, ''CANCEL'', ''Machine breakdown'')', r4));
  o := pg_temp.ck(o, '23b cancelling a paid order returns all reserved stock exactly once and marks the payment for refund', pg_temp.stage(r4) = 'CANCELLED' and (select remaining_kg from public.new_outlet_stock_listings where id = (v ->> 'listingId')::uuid) = 3 and (select status from public.new_shopbiz_payment_requests where shop_request_id = r4) = 'PAYMENT_REFUND_PENDING' and pg_temp.try(m, format('select public.new_mfg_fulfil_use_reserved(%L)', r4)) like '%can no longer be changed%');

  -- ===== security =====
  o := pg_temp.ck(o, '25 RLS: shop B reads none of shop A''s fulfilment rows and nobody can write them directly', pg_temp.rpc(b, format('to_jsonb((select count(*) from public.new_shop_order_allocations where request_id = %L) + (select count(*) from public.new_shop_order_dispatches where request_id = %L) + (select count(*) from public.new_shop_order_discrepancies where request_id = %L) + (select count(*) from public.new_shop_inventory where request_id = %L))', r, r, r, r)) = '0'::jsonb
     and pg_temp.rpc(a, format('to_jsonb((select count(*) from public.new_shop_order_dispatches where request_id = %L))', r)) = '1'::jsonb and pg_temp.try(m, format('update public.new_shop_order_allocations set packets = 1 where request_id = %L', r)) like 'permission denied%' and pg_temp.try(a, format('update public.new_shop_inventory set available_packets = 99 where request_id = %L', r)) like 'permission denied%');
  o := pg_temp.ck(o, '26 internal functions cannot be called by clients; nothing is open to anonymous users', pg_temp.try(m, format('select public.new_fulfil_release_all_i(%L, ''x'')', r)) like 'permission denied%' and pg_temp.try(m, format('select public.new_fulfil_recompute_i(%L)', r)) like 'permission denied%' and not has_function_privilege('anon', 'public.new_fulfil_orders(text)', 'execute') and not has_function_privilege('anon', 'public.new_shop_fulfil_receive(uuid,jsonb,text)', 'execute'));
  o := pg_temp.ck(o, '27 no outlet listing, batch or shop stock is negative', not exists (select 1 from public.new_outlet_stock_listings where remaining_kg < 0) and not exists (select 1 from public.new_finished_batch_stock where jars_remaining < 0) and not exists (select 1 from public.new_shop_inventory where available_packets < 0));

  -- ===== 23-24 independence =====
  sup1 := (select md5(coalesce(string_agg(z::text, '|' order by z::text), '')) from public.new_supplier_ingredients z);
  o := pg_temp.ck(o, '23 supplier listings unchanged; no table of this workflow refers to a supplier', sup0 = sup1 and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name like 'new\_shop\_order\_%' and column_name like '%supplier%'));
  select md5(coalesce(string_agg(z::text, '|' order by z::text), '')) into cust1 from (select o1 from public.customer_orders o1 union all select null where false) z;
  select md5(string_agg(z::text, '|' order by id::text)) into old1 from public.new_shop_order_allocations z where request_id not in (r, r2, r3, r4);
  o := pg_temp.ck(o, '24 customer orders unchanged; customer jars changed only by the 12 + 2 + 3 jars moved to outlet sales; earlier shop orders untouched', cust0 = cust1 and old0 is not distinct from old1 and (select jars_remaining from public.new_finished_batch_stock where id = fs.id) = fs.jars_remaining - 17);
  raise exception E'RESULT (rolled back)%\n% passed, % failed', o, (length(o) - length(replace(o, E'\npass ', ''))) / 6, (length(o) - length(replace(o, E'\nFAIL ', ''))) / 6;
end $$;
