-- Manufacturer <-> Shop Owner business commerce · end-to-end workflow, RLS, immutability, payment-record and gate tests.
-- EVERYTHING runs inside one transaction that is rolled back by the final RAISE EXCEPTION; the error text is the RESULT list.
-- Razorpay itself is NOT contacted here (SQL cannot reach it): the payment RPCs are driven exactly as the Edge Function drives them
-- after it has verified the signature and the captured payment, so this proves the database side of "verified payments only".
-- Identities (same as the Shop Owner tests): approved manufacturer 179865f4-..., second manufacturer 11111111-...0002,
-- customer accounts used as Shop Owner A (sa), Shop Owner B (sb) and an unregistered user (nb).
create function pg_temp.act(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  set local role authenticated;
end $f$;
create function pg_temp.ck(o text, label text, ok boolean) returns text language sql as $f$
  select o || case when ok then E'\npass ' else E'\nFAIL ' end || label $f$;

do $$
declare
  mfg uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; mfg2 uuid := '11111111-0000-4000-8000-000000000002';
  sa uuid := '53e4598d-5f0d-47a2-a236-907439df54b3'; sb uuid := '65f8d3a2-e898-4689-bca7-20c20fe03ec4'; nb uuid := '6e48fc4b-93fd-4b02-91bf-60f74c3e8afc';
  fsid uuid := 'bd94d2aa-3f28-4c16-82bf-7af96391d2c6';
  o text := ''; v jsonb; v2 jsonb; n int; x numeric; s text; lid uuid; conv text; lines jsonb; lines2 jsonb;
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; i50 uuid; i250 uuid; i500 uuid; q1 uuid; q2 uuid; qx uuid; pid text; pid2 text; bc text; rec record; ids uuid[]; paise bigint; y numeric;
begin
  -- ===== setup: two registered shops, one listing of 20 kg at Rs. 300/kg in 50 g / 250 g / 500 g packets =====
  perform pg_temp.act(sa); v := public.new_shop_save_profile('Sri Lakshmi Stores', 'S-101', 'Test Owner A', '9876500001', '12 Main Road', 'Hyderabad', '500001', 'KIRANA', 'Telangana', 'Near bus stand', 17.385, 78.4867, 'a@example.test'); reset role;
  perform pg_temp.act(sb); v := public.new_shop_save_profile('Annapurna Provisions', 'S-102', 'Test Owner B', '9876500002', '5 Market Road', 'Warangal', '506002', 'SUPERMARKET'); reset role;
  perform pg_temp.act(mfg); v := public.new_mfg_outlet_list_stock(fsid, 20, 300, 'shopbiz test listing', array[50, 250, 500, 1000]); reset role;
  lid := (v ->> 'listingId')::uuid; select batch_code into bc from public.new_outlet_stock_listings where id = lid;

  -- ===== 1. request -> conversation is created automatically, once =====
  perform pg_temp.act(sa);
  v := public.new_shop_submit_request(jsonb_build_array(jsonb_build_object('listingId', lid, 'packetGrams', 50, 'packets', 40), jsonb_build_object('listingId', lid, 'packetGrams', 250, 'packets', 16),
        jsonb_build_object('listingId', lid, 'packetGrams', 500, 'packets', 8)), null, 'wholesale order', 'sb-k1');
  reset role; r1 := (v ->> 'requestId')::uuid;
  select count(*), min(id) into n, conv from public.new_shopbiz_conversations where shop_request_id = r1;
  o := pg_temp.ck(o, '01 conversation created automatically for the new request (' || n || ' conversation)', n = 1);
  perform pg_temp.act(sa); s := public.new_shopbiz_ensure_conversation(r1); reset role;
  o := pg_temp.ck(o, '02 ensure_conversation reuses the same conversation (no duplicate)', s = conv and (select count(*) from public.new_shopbiz_conversations where shop_request_id = r1) = 1);
  select count(*) into n from public.new_shopbiz_conversations where shop_request_id = r1 and request_no = (v ->> 'requestNo') and shop_name = 'Sri Lakshmi Stores' and shop_code like 'SO-%' and manufacturer_user_id = mfg and shop_owner_id = sa;
  o := pg_temp.ck(o, '03 conversation carries request no., shop name, Shop ID, manufacturer and shop owner ids', n = 1);
  perform pg_temp.act(mfg); v2 := public.new_shopbiz_inbox(); reset role;
  o := pg_temp.ck(o, '04 manufacturer inbox lists it with shop ID/location, unread 1 and quotation NONE / payment NOT_CREATED / status SUBMITTED',
    jsonb_array_length(v2) = 1 and v2 -> 0 ->> 'quotation_status' = 'NONE' and v2 -> 0 ->> 'payment_status' = 'PAYMENT_NOT_CREATED' and v2 -> 0 ->> 'order_status' = 'SUBMITTED'
    and (v2 -> 0 ->> 'unread_count')::int = 1 and (v2 -> 0 ->> 'shop_code') like 'SO-%' and v2 -> 0 ->> 'shop_location' like 'Hyderabad%');

  -- ===== 2. chat: messaging, unread, read receipts, attachments, privacy =====
  perform pg_temp.act(sa); v := public.new_shopbiz_send_message(conv, 'Can you do a better price for 10 kg Amla?'); reset role;
  perform pg_temp.act(mfg); v2 := public.new_shopbiz_inbox(); reset role;
  o := pg_temp.ck(o, '05 shop message increments the manufacturer unread count (now 2) and shows as preview', (v2 -> 0 ->> 'unread_count')::int = 2 and v2 -> 0 ->> 'last_message_preview' like 'Can you do%');
  o := pg_temp.ck(o, '06 manufacturer got ONE notification for the new request; follow-up messages do not spam while unread',
    (select count(*) from public.notifications where user_id = mfg and event_key = 'shopreq:' || r1 || ':SUBMITTED') = 1 and (select count(*) from public.notifications where user_id = mfg and event_key like 'shopchat:' || conv || ':%') = 0);
  perform pg_temp.act(mfg); v := public.new_shopbiz_mark_read(conv); v := public.new_shopbiz_send_message(conv, 'Yes, I will send a quotation shortly.'); reset role;
  select count(*) into n from public.new_shopbiz_messages where conversation_id = conv and sender_id = sa and message_type = 'text' and delivery_status = 'read' and read_at is not null;
  o := pg_temp.ck(o, '07 mark_read stamps the shop message read and clears the manufacturer unread count', n = 1 and (select manufacturer_unread_count from public.new_shopbiz_conversations where id = conv) = 0);
  perform pg_temp.act(sa); v := public.new_shopbiz_send_message(conv, 'Thank you'); reset role;
  o := pg_temp.ck(o, '07b once the manufacturer has read everything, the next shop message raises a chat notification', (select count(*) from public.notifications where user_id = mfg and event_key like 'shopchat:' || conv || ':%') = 1);
  perform pg_temp.act(mfg); v := public.new_shopbiz_mark_read(conv); v := public.new_shopbiz_send_message(conv, 'You are welcome.'); reset role;
  o := pg_temp.ck(o, '08 reply raised the shop owner unread count', (select shop_unread_count from public.new_shopbiz_conversations where id = conv) >= 1);
  perform pg_temp.act(sb);
  select count(*) into n from public.new_shopbiz_conversations; select count(*) + n into n from public.new_shopbiz_messages; reset role;
  o := pg_temp.ck(o, '09 another shop owner cannot read this conversation or its messages through RLS', n = 0);
  perform pg_temp.act(sb); begin perform public.new_shopbiz_conversation_detail(conv); reset role; o := pg_temp.ck(o, '10 other shop owner can open the conversation detail', false);
  exception when others then reset role; o := pg_temp.ck(o, '10 other shop owner is refused the conversation detail: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sb); begin perform public.new_shopbiz_send_message(conv, 'intruder'); reset role; o := pg_temp.ck(o, '11 other shop owner can post', false);
  exception when others then reset role; o := pg_temp.ck(o, '11 other shop owner cannot post: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(mfg2); begin perform public.new_shopbiz_send_message(conv, 'intruder'); reset role; o := pg_temp.ck(o, '12 other manufacturer can post', false);
  exception when others then reset role; o := pg_temp.ck(o, '12 other manufacturer cannot post: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(nb); begin perform public.new_shopbiz_inbox(); v := public.new_shopbiz_inbox(); reset role; o := pg_temp.ck(o, '13 unregistered user inbox is empty', jsonb_array_length(v) = 0);
  exception when others then reset role; o := pg_temp.ck(o, '13 unregistered user inbox refused: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sa); begin perform public.new_shopbiz_send_message(conv, '', 'image', jsonb_build_object('path', conv || '/images/a.jpg', 'name', 'a.jpg', 'mimeType', 'image/jpeg', 'size', 1000)); reset role; o := pg_temp.ck(o, '14 attachment without an uploaded file accepted', false);
  exception when others then reset role; o := pg_temp.ck(o, '14 attachment whose file was never uploaded is rejected: ' || left(sqlerrm, 50), true); end;
  perform pg_temp.act(sa); begin perform public.new_shopbiz_send_message(conv, '', 'image', jsonb_build_object('path', 'shopconv-other/images/a.jpg', 'name', 'a.jpg', 'mimeType', 'image/jpeg', 'size', 1000)); reset role; o := pg_temp.ck(o, '15 attachment path of another conversation accepted', false);
  exception when others then reset role; o := pg_temp.ck(o, '15 attachment path outside this conversation is rejected: ' || left(sqlerrm, 50), true); end;
  insert into storage.objects (bucket_id, name) values ('business-chat-attachments', conv || '/images/a.jpg');
  perform pg_temp.act(sa); v := public.new_shopbiz_send_message(conv, 'photo of the pack', 'image', jsonb_build_object('path', conv || '/images/a.jpg', 'name', 'a.jpg', 'mimeType', 'image/jpeg', 'size', 1000)); reset role;
  o := pg_temp.ck(o, '16 image attachment (uploaded to the participant folder) is accepted and previewed as Photo', (select last_message_preview from public.new_shopbiz_conversations where id = conv) like 'Photo%');
  perform pg_temp.act(sa); begin perform public.new_shopbiz_send_message(conv, '', 'pdf', jsonb_build_object('path', conv || '/documents/a.pdf', 'name', 'a.exe', 'mimeType', 'application/x-msdownload', 'size', 1000)); reset role; o := pg_temp.ck(o, '17 executable accepted as a document', false);
  exception when others then reset role; o := pg_temp.ck(o, '17 non-PDF document type is rejected: ' || left(sqlerrm, 40), true); end;
  o := pg_temp.ck(o, '18 storage policies for the shop-conversation folders exist and are participant-scoped', (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'new_shopbiz_chat_storage_%' and coalesce(qual, with_check) like '%new_shopbiz_is_participant%') = 2);

  -- ===== 3. direct approval is blocked for a quoted request; quotation validation =====
  perform pg_temp.act(mfg); begin v := public.new_mfg_shop_request_review(r1, 'APPROVE', null, null); reset role; o := pg_temp.ck(o, '19 manufacturer approved a quoted request directly', false);
  exception when others then reset role; o := pg_temp.ck(o, '19 direct approval of a quoted request is blocked: ' || left(sqlerrm, 60), true); end;
  select id into i50 from public.new_shop_request_items where request_id = r1 and packet_grams = 50; select id into i250 from public.new_shop_request_items where request_id = r1 and packet_grams = 250; select id into i500 from public.new_shop_request_items where request_id = r1 and packet_grams = 500;
  lines := jsonb_build_array(jsonb_build_object('requestItemId', i50, 'packets', 40, 'pricePerKg', 300), jsonb_build_object('requestItemId', i250, 'packets', 16, 'pricePerKg', 300), jsonb_build_object('requestItemId', i500, 'packets', 8, 'pricePerKg', 300));
  perform pg_temp.act(sa); begin v := public.new_shopbiz_quote_save(r1, lines, 100); reset role; o := pg_temp.ck(o, '20 shop owner issued a quotation', false);
  exception when others then reset role; o := pg_temp.ck(o, '20 a shop owner cannot issue a quotation: ' || left(sqlerrm, 50), true); end;
  perform pg_temp.act(mfg2); begin v := public.new_shopbiz_quote_save(r1, lines, 100); reset role; o := pg_temp.ck(o, '21 another manufacturer quoted this request', false);
  exception when others then reset role; o := pg_temp.ck(o, '21 another manufacturer cannot quote this request: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(mfg); begin v := public.new_shopbiz_quote_save(r1, jsonb_build_array(jsonb_build_object('requestItemId', i50, 'packets', 41, 'pricePerKg', 300)), 0); reset role; o := pg_temp.ck(o, '22 quoted more packets than requested', false);
  exception when others then reset role; o := pg_temp.ck(o, '22 quoting more than the requested packets is rejected: ' || left(sqlerrm, 50), true); end;
  perform pg_temp.act(mfg); begin v := public.new_shopbiz_quote_save(r1, lines, 0, 99999); reset role; o := pg_temp.ck(o, '23 discount above the subtotal accepted', false);
  exception when others then reset role; o := pg_temp.ck(o, '23 discount above the subtotal is rejected: ' || left(sqlerrm, 40), true); end;

  -- ===== 4. quotation: draft is private, totals are server-side (the spec example: 10 kg = Rs. 3000 + Rs. 100 delivery = Rs. 3100) =====
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r1, lines, 100, 0, 0, current_date + 2, current_date + 5, 7, 'Payment before dispatch', 'Packed fresh', false); reset role;
  q1 := (v ->> 'quotationId')::uuid;
  o := pg_temp.ck(o, '24 draft saved with server totals: subtotal 3000 + delivery 100 = 3100', v ->> 'status' = 'DRAFT' and (v ->> 'subtotal')::numeric = 3000 and (v ->> 'finalPayable')::numeric = 3100);
  perform pg_temp.act(sa); select count(*) into n from public.new_shopbiz_quotations; reset role;
  o := pg_temp.ck(o, '25 the shop owner cannot see a DRAFT quotation', n = 0);
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r1, lines, 100, 0, 0, current_date + 2, current_date + 5, 7, 'Payment before dispatch', 'Packed fresh', true); reset role;
  o := pg_temp.ck(o, '26 sending reuses the draft: same quotation, version 1, status SENT, quote no. generated', (v ->> 'quotationId')::uuid = q1 and v ->> 'status' = 'SENT' and (v ->> 'version')::int = 1 and v ->> 'quoteNo' like 'SQ-%');
  select * into rec from public.new_shopbiz_quotation_items where quotation_id = q1 and packet_grams = 250;
  o := pg_temp.ck(o, '27 line detail: 250 g x 16 packets = 4 kg = Rs. 1200 with product and manufacturer batch code', rec.packets = 16 and rec.quantity_kg = 4 and rec.line_subtotal = 1200 and rec.batch_code = bc and rec.product_id = 'prod-amla');
  perform pg_temp.act(sa); select count(*) into n from public.new_shopbiz_quotations; select count(*) + n into n from public.new_shopbiz_quotation_items; reset role;
  o := pg_temp.ck(o, '28 the shop owner now sees the quotation and its 3 lines', n = 4);
  o := pg_temp.ck(o, '29 shop owner was notified "Quotation received"', (select count(*) from public.notifications where user_id = sa and event_key = 'shopquote:' || q1 || ':SENT') = 1);
  begin update public.new_shopbiz_quotations set final_payable = 1 where id = q1; o := pg_temp.ck(o, '30 sent quotation amount edited', false);
  exception when others then o := pg_temp.ck(o, '30 the amount of a sent quotation cannot be edited: ' || left(sqlerrm, 50), true); end;
  begin update public.new_shopbiz_quotation_items set unit_price_per_kg = 1 where quotation_id = q1; o := pg_temp.ck(o, '31 sent quotation line edited', false);
  exception when others then o := pg_temp.ck(o, '31 lines of a sent quotation are locked: ' || left(sqlerrm, 40), true); end;
  begin delete from public.new_shopbiz_quotations where id = q1; o := pg_temp.ck(o, '32 quotation deleted', false);
  exception when others then o := pg_temp.ck(o, '32 quotations cannot be deleted: ' || left(sqlerrm, 40), true); end;

  -- ===== 5. negotiation: viewed -> revision requested -> revised version =====
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_viewed(q1); reset role;
  o := pg_temp.ck(o, '33 status VIEWED after the shop opens it', (select status from public.new_shopbiz_quotations where id = q1) = 'VIEWED');
  perform pg_temp.act(sa); begin v := public.new_shopbiz_quote_request_revision(q1, ''); reset role; o := pg_temp.ck(o, '34 revision without a note accepted', false);
  exception when others then reset role; o := pg_temp.ck(o, '34 revision request needs a note: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_request_revision(q1, 'Please lower the price per kg'); reset role;
  o := pg_temp.ck(o, '35 REVISION_REQUESTED with note; manufacturer notified', (select status from public.new_shopbiz_quotations where id = q1) = 'REVISION_REQUESTED' and (select count(*) from public.notifications where user_id = mfg and event_key = 'shopquote:' || q1 || ':REVISION') = 1);
  perform pg_temp.act(sa); begin v := public.new_shopbiz_quote_accept(q1); reset role; o := pg_temp.ck(o, '36 accepted a quotation in REVISION_REQUESTED', false);
  exception when others then reset role; o := pg_temp.ck(o, '36 cannot accept a quotation while a revision is requested: ' || left(sqlerrm, 50), true); end;
  lines2 := jsonb_build_array(jsonb_build_object('requestItemId', i50, 'packets', 40, 'pricePerKg', 280), jsonb_build_object('requestItemId', i250, 'packets', 16, 'pricePerKg', 280), jsonb_build_object('requestItemId', i500, 'packets', 8, 'pricePerKg', 280));
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r1, lines2, 100, 0, 0, current_date + 2, current_date + 5, 7, 'Payment before dispatch', 'Revised', true); reset role;
  q2 := (v ->> 'quotationId')::uuid;
  o := pg_temp.ck(o, '37 revision = NEW version 2 with the same quote number; version 1 became REVISED and is kept', q2 <> q1 and (v ->> 'version')::int = 2 and (select status from public.new_shopbiz_quotations where id = q1) = 'REVISED'
     and (select quote_no from public.new_shopbiz_quotations where id = q1) = (select quote_no from public.new_shopbiz_quotations where id = q2) and (select supersedes_id from public.new_shopbiz_quotations where id = q2) = q1);
  o := pg_temp.ck(o, '38 revised total Rs. 2900 (10 kg x 280 + 100)', (v ->> 'finalPayable')::numeric = 2900);
  perform pg_temp.act(sa); begin v := public.new_shopbiz_quote_accept(q1); reset role; o := pg_temp.ck(o, '39 accepted a superseded version', false);
  exception when others then reset role; o := pg_temp.ck(o, '39 a superseded version cannot be accepted: ' || left(sqlerrm, 40), true); end;

  -- ===== 6. acceptance: locks terms, reserves stock at quoted qty/price, creates exactly one payment request =====
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_accept(q2); reset role;
  pid := v ->> 'paymentRequestId';
  o := pg_temp.ck(o, '40 acceptance ok, payment request ' || coalesce(pid, '?') || ' created', v ->> 'ok' = 'true' and v ->> 'duplicate' = 'false' and pid like 'SPAY-%');
  select * into rec from public.new_shopbiz_payment_requests where id = pid;
  o := pg_temp.ck(o, '41 payment request amount Rs. 2900 = 290000 paise, status PAYMENT_REQUEST_CREATED, linked to quotation/request/manufacturer/shop', rec.amount_inr = 2900 and rec.amount_paise = 290000 and rec.status = 'PAYMENT_REQUEST_CREATED' and rec.quotation_id = q2 and rec.shop_request_id = r1 and rec.manufacturer_user_id = mfg and rec.shop_owner_id = sa);
  o := pg_temp.ck(o, '42 acceptance recorded user and timestamp; quotation ACCEPTED', (select status = 'ACCEPTED' and accepted_by = sa and accepted_at is not null from public.new_shopbiz_quotations where id = q2));
  select remaining_kg into x from public.new_outlet_stock_listings where id = lid;
  o := pg_temp.ck(o, '43 stock reserved: 20 kg - 10 kg = 10 kg left', x = 10);
  select count(*) into n from public.new_shop_request_items where request_id = r1 and item_status = 'APPROVED' and price_per_kg = 280 and packets_approved = packets_requested;
  o := pg_temp.ck(o, '44 request approved at the quoted price (Rs. 280/kg) for all 3 lines; request status APPROVED, goods value Rs. 2800', n = 3 and (select status = 'APPROVED' and total_amount = 2800 from public.new_shop_requests where id = r1));
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_accept(q2); reset role;
  o := pg_temp.ck(o, '45 second accept is idempotent (duplicate) and creates no second payment request', v ->> 'duplicate' = 'true' and (select count(*) from public.new_shopbiz_payment_requests where quotation_id = q2) = 1);
  begin insert into public.new_shopbiz_payment_requests (quotation_id, quote_no, shop_request_id, request_no, conversation_id, shop_owner_id, manufacturer_user_id, amount_inr, amount_paise)
        values (q2, 'x', r1, 'x', conv, sa, mfg, 2900, 290000); o := pg_temp.ck(o, '46 duplicate live payment request inserted', false);
  exception when unique_violation then o := pg_temp.ck(o, '46 database refuses a second live payment request for the same quotation', true); end;
  begin update public.new_shopbiz_quotations set status = 'WITHDRAWN' where id = q2; o := pg_temp.ck(o, '47 accepted quotation changed', false);
  exception when others then o := pg_temp.ck(o, '47 an accepted quotation is locked: ' || left(sqlerrm, 40), true); end;
  begin update public.new_shopbiz_quotations set discount_amount = 500 where id = q2; o := pg_temp.ck(o, '48 accepted terms edited', false);
  exception when others then o := pg_temp.ck(o, '48 accepted commercial terms cannot be edited silently: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(mfg); begin v := public.new_shopbiz_quote_withdraw(q2); reset role; o := pg_temp.ck(o, '49 accepted quotation withdrawn', false);
  exception when others then reset role; o := pg_temp.ck(o, '49 an accepted quotation cannot be withdrawn: ' || left(sqlerrm, 50), true); end;

  -- ===== 7. shop owner cannot touch commercial records or mark a payment paid =====
  perform pg_temp.act(sa); begin update public.new_shopbiz_payment_requests set status = 'PAYMENT_PAID_VERIFIED' where id = pid; reset role; o := pg_temp.ck(o, '50 shop owner marked own payment paid by UPDATE', false);
  exception when others then reset role; o := pg_temp.ck(o, '50 shop owner cannot UPDATE a payment request: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sa); begin perform public.new_shopbiz_payment_mark_paid(pid, 'order_X', 'pay_X', 290000, 'upi', 'client'); reset role; o := pg_temp.ck(o, '51 shop owner called mark_paid', false);
  exception when others then reset role; o := pg_temp.ck(o, '51 shop owner cannot call the payment-success function: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sa); begin update public.new_shopbiz_quotations set status = 'ACCEPTED' where id = q1; reset role; o := pg_temp.ck(o, '52 shop owner edited a quotation by UPDATE', false);
  exception when others then reset role; o := pg_temp.ck(o, '52 shop owner cannot UPDATE quotations directly: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sa); begin insert into public.new_shopbiz_messages (conversation_id, sender_id, sender_role, message_type, content) values (conv, sa, 'manufacturer', 'text', 'spoof'); reset role; o := pg_temp.ck(o, '53 direct message insert', false);
  exception when others then reset role; o := pg_temp.ck(o, '53 messages cannot be inserted directly (only via the RPC): ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(sa); begin perform public.new_shopbiz_payment_open(q2, sa); reset role; o := pg_temp.ck(o, '54 client called payment_open', false);
  exception when others then reset role; o := pg_temp.ck(o, '54 payment creation is server-only (no client execute): ' || left(sqlerrm, 40), true); end;

  -- ===== 8. packing / dispatch are blocked until the payment is verified =====
  perform pg_temp.act(mfg); begin v := public.new_mfg_shop_request_advance(r1, 'PREPARING', '{}'::jsonb); reset role; o := pg_temp.ck(o, '55 packing started before payment', false);
  exception when others then reset role; o := pg_temp.ck(o, '55 packing is blocked before payment: ' || left(sqlerrm, 60), true); end;

  -- ===== 9. payment records, driven as the Edge Function does after verifying with Razorpay =====
  begin perform public.new_shopbiz_payment_open(q2, sb); o := pg_temp.ck(o, '56 payment opened for another shop''s quotation', false);
  exception when others then o := pg_temp.ck(o, '56 payment_open refuses a quotation of another shop owner: ' || left(sqlerrm, 40), true); end;
  v := public.new_shopbiz_payment_open(q2, sa);
  o := pg_temp.ck(o, '57 payment_open reuses the existing request', v ->> 'state' = 'reused' and v -> 'row' ->> 'id' = pid);
  v := public.new_shopbiz_payment_attach_order(pid, 'order_TEST_A', 'test'); v2 := public.new_shopbiz_payment_attach_order(pid, 'order_TEST_B', 'test');
  o := pg_temp.ck(o, '58 Razorpay order id stored once (INITIATED); a racing second order id does not overwrite it', v ->> 'status' = 'PAYMENT_INITIATED' and v2 ->> 'razorpay_order_id' = 'order_TEST_A');
  begin perform public.new_shopbiz_payment_mark_paid(pid, 'order_TEST_A', 'pay_TEST_1', 100, 'upi', 'checkout_verify'); o := pg_temp.ck(o, '59 wrong amount accepted', false);
  exception when others then o := pg_temp.ck(o, '59 a payment with the wrong amount is rejected: ' || left(sqlerrm, 50), true); end;
  begin perform public.new_shopbiz_payment_mark_paid(pid, 'order_OTHER', 'pay_TEST_1', 290000, 'upi', 'checkout_verify'); o := pg_temp.ck(o, '60 wrong order accepted', false);
  exception when others then o := pg_temp.ck(o, '60 a payment for a different Razorpay order is rejected: ' || left(sqlerrm, 40), true); end;
  v := public.new_shopbiz_payment_mark_state(pid, 'PAYMENT_FAILED', 'Card declined', 'checkout_verify', sa);
  o := pg_temp.ck(o, '61 failure recorded (PAYMENT_FAILED) and both roles notified; retry keeps the same order', v ->> 'status' = 'PAYMENT_FAILED'
    and (select count(*) from public.notifications where user_id = mfg and event_key like 'shoppay:' || pid || ':FAILED:%') = 1 and (select count(*) from public.notifications where user_id = sa and event_key like 'shoppay:' || pid || ':FAILED:S:%') = 1
    and (public.new_shopbiz_payment_attach_order(pid, 'order_TEST_Z', 'test') ->> 'status') = 'PAYMENT_INITIATED');
  v := public.new_shopbiz_payment_mark_state(pid, 'PAYMENT_CANCELLED', 'Checkout closed', 'checkout_verify', sa); v := public.new_shopbiz_payment_attach_order(pid, 'order_TEST_Z', 'test');
  o := pg_temp.ck(o, '62 checkout dismissal -> PAYMENT_CANCELLED -> Pay Now again returns to INITIATED on the same Razorpay order', v ->> 'status' = 'PAYMENT_INITIATED' and v ->> 'razorpay_order_id' = 'order_TEST_A');
  v := public.new_shopbiz_payment_mark_paid(pid, 'order_TEST_A', 'pay_TEST_1', 290000, 'upi', 'checkout_verify');
  o := pg_temp.ck(o, '63 verified payment -> PAYMENT_PAID_VERIFIED with Razorpay payment id and signature flag', v ->> 'status' = 'PAYMENT_PAID_VERIFIED' and v ->> 'razorpay_payment_id' = 'pay_TEST_1' and (v ->> 'signature_verified')::boolean);
  v2 := public.new_shopbiz_payment_mark_paid(pid, 'order_TEST_A', 'pay_TEST_1', 290000, 'upi', 'razorpay_webhook'); v2 := public.new_shopbiz_payment_mark_paid(pid, 'order_TEST_A', 'pay_TEST_1', 290000, 'upi', 'status_reconcile');
  o := pg_temp.ck(o, '64 duplicate verification events change nothing: still one PAID history row and one notification each', (select count(*) from public.new_shopbiz_payment_history where payment_request_id = pid and payment_status = 'PAYMENT_PAID_VERIFIED') = 1
    and (select count(*) from public.notifications where event_key = 'shoppay:' || pid || ':PAID') = 1 and (select count(*) from public.notifications where event_key = 'shoppay:' || pid || ':PAID:S') = 1);
  v2 := public.new_shopbiz_payment_mark_state(pid, 'PAYMENT_FAILED', 'late failure event', 'razorpay_webhook', null);
  o := pg_temp.ck(o, '65 a late failure event cannot undo a verified payment', (select status from public.new_shopbiz_payment_requests where id = pid) = 'PAYMENT_PAID_VERIFIED');
  o := pg_temp.ck(o, '66 payment is separate from the order: request status is still APPROVED (not packed or dispatched)', (select status from public.new_shop_requests where id = r1) = 'APPROVED');
  o := pg_temp.ck(o, '67 payment history keeps the whole trail (created, initiated, failed, cancelled, paid)', (select count(distinct payment_status) from public.new_shopbiz_payment_history where payment_request_id = pid) >= 5);

  -- ===== 10. fulfilment: packing, partial dispatch, receipt with discrepancy, inventory =====
  -- (since new_fulfil_*: quoted orders go through allocation -> packaging -> ready -> dispatch -> receipt instead of the one-step functions)
  perform pg_temp.act(mfg); perform public.new_mfg_fulfil_release((select id from public.new_shop_order_allocations where request_item_id = i250 and status = 'HELD'), 1, 'one packet damaged in packing');
  perform public.new_mfg_fulfil_set_short(r1, i250, 1, 'one packet damaged in packing'); v := public.new_mfg_fulfil_use_reserved(r1); reset role;
  o := pg_temp.ck(o, '68 after verified payment the manufacturer can prepare the order', v ->> 'stage' = 'BATCH_ALLOCATED' and (select status from public.new_shop_requests where id = r1) = 'PREPARING');
  perform pg_temp.act(mfg); perform public.new_mfg_fulfil_pack(r1, (select jsonb_agg(jsonb_build_object('allocationId', id, 'packets', packets)) from public.new_shop_order_allocations where request_id = r1 and status = 'ALLOCATED')); perform public.new_mfg_fulfil_ready(r1); reset role;
  perform pg_temp.act(mfg); begin v := public.new_mfg_fulfil_dispatch(r1, jsonb_build_object('method', 'COURIER', 'tracking', 'T1')); reset role; o := pg_temp.ck(o, '69 dispatch without courier accepted', false);
  exception when others then reset role; o := pg_temp.ck(o, '69 dispatch needs transport details: ' || left(sqlerrm, 40), true); end;
  perform pg_temp.act(mfg); v := public.new_mfg_fulfil_dispatch(r1, jsonb_build_object('method', 'COURIER', 'partner', 'DTDC', 'tracking', 'T123')); reset role;
  o := pg_temp.ck(o, '70 dispatched with courier/tracking; a shortfall (15 of 16 packets) is recorded as an audit event', v ->> 'stage' = 'DISPATCHED' and (select shortfall_packets from public.new_shop_order_dispatches where request_id = r1) = 1 and (select count(*) from public.new_shopbiz_events where shop_request_id = r1 and event_type = 'DISPATCH_SHORTFALL') = 1);
  o := pg_temp.ck(o, '71 shop owner notified of the dispatch; conversation shows preparation and dispatch messages',
    (select count(*) from public.notifications where user_id = sa and event_key = 'fulfil:' || r1 || ':DISPATCHED') = 1
    and (select count(*) from public.new_shopbiz_messages where conversation_id = conv and sender_role = 'system' and (content like '%being prepared%' or content like '%was dispatched via DTDC%')) = 2);
  select count(*) into n from public.new_shop_inventory where request_id = r1;
  o := pg_temp.ck(o, '72 NO shop inventory exists before the shop confirms receipt (dispatch is not receipt)', n = 0);
  perform pg_temp.act(sa); v := public.new_shop_fulfil_receive(r1, (select jsonb_agg(jsonb_build_object('lineId', id, 'received', case when request_item_id = i250 then 13 else packets_dispatched end, 'damaged', case when request_item_id = i250 then 2 else 0 end, 'remarks', 'two packets damaged')) from public.new_shop_order_dispatch_lines where request_id = r1), 'checked at the shop'); reset role;
  select count(*), coalesce(sum(received_packets), 0), count(*) filter (where batch_code = bc) into n, x, paise from public.new_shop_inventory where request_id = r1;
  o := pg_temp.ck(o, '73 only the ACTUAL received quantity entered inventory: 40 + 13 + 8 = 61 packets', n = 3 and x = 61 and (v ->> 'discrepancy')::boolean);
  o := pg_temp.ck(o, '74 the manufacturer batch code is attached to every received stock row', paise = 3);
  perform pg_temp.act(sa); v := public.new_shop_confirm_receipt(r1, jsonb_build_array(jsonb_build_object('itemId', i50, 'packetsReceived', 40)), null); reset role;
  o := pg_temp.ck(o, '75 repeating the receipt creates no duplicate stock', v ->> 'duplicate' = 'true' and (select coalesce(sum(received_packets), 0) from public.new_shop_inventory where request_id = r1) = 61);
  o := pg_temp.ck(o, '76 receipt with discrepancy is reported to the manufacturer (notification + conversation message)', (select count(*) from public.notifications where user_id = mfg and event_key = 'fulfil:' || r1 || ':RECEIVED:M') = 1
    and (select count(*) from public.new_shopbiz_messages where conversation_id = conv and content like '%confirmed receipt with a discrepancy%') = 1);

  -- ===== 11. closing a PAID order -> refund pending -> refunded; closing an UNPAID order cancels its payment request =====
  perform pg_temp.act(sa); v := public.new_shop_submit_request(jsonb_build_array(jsonb_build_object('listingId', lid, 'packetGrams', 500, 'packets', 10)), null, 'second', 'sb-k2'); reset role; r2 := (v ->> 'requestId')::uuid;
  select id into i500 from public.new_shop_request_items where request_id = r2;
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r2, jsonb_build_array(jsonb_build_object('requestItemId', i500, 'packets', 10, 'pricePerKg', 300)), 0, 0, 5, null, null, 7, null, null, true); reset role;
  o := pg_temp.ck(o, '77 tax: 5 kg x 300 = 1500 + 5% = 1575 payable', (v ->> 'finalPayable')::numeric = 1575 and (v ->> 'tax')::numeric = 75);
  qx := (v ->> 'quotationId')::uuid;
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_accept(qx); reset role; pid2 := v ->> 'paymentRequestId';
  perform public.new_shopbiz_payment_attach_order(pid2, 'order_TEST_R2', 'test'); perform public.new_shopbiz_payment_mark_paid(pid2, 'order_TEST_R2', 'pay_TEST_R2', 157500, 'card', 'checkout_verify');
  select remaining_kg into x from public.new_outlet_stock_listings where id = lid;
  perform pg_temp.act(mfg); v := public.new_mfg_shop_request_review(r2, 'CANCEL', 'Stock damaged in storage', null); reset role;
  select remaining_kg into y from public.new_outlet_stock_listings where id = lid;
  o := pg_temp.ck(o, '78 cancelling a PAID order sets the payment to PAYMENT_REFUND_PENDING and releases the reserved stock', (select status from public.new_shopbiz_payment_requests where id = pid2) = 'PAYMENT_REFUND_PENDING' and y = x + 5);
  o := pg_temp.ck(o, '79 both roles are told about the pending refund', (select count(*) from public.notifications where event_key = 'shoppay:' || pid2 || ':REFUND_PENDING') = 1 and (select count(*) from public.notifications where event_key = 'shoppay:' || pid2 || ':REFUND_PENDING:S') = 1);
  begin perform public.new_shopbiz_payment_refund_prepare(pid2, mfg2); o := pg_temp.ck(o, '80 another manufacturer prepared the refund', false);
  exception when others then o := pg_temp.ck(o, '80 only the owning manufacturer can refund: ' || left(sqlerrm, 40), true); end;
  v := public.new_shopbiz_payment_refund_prepare(pid2, mfg); v := public.new_shopbiz_payment_refund_done(pid2, 'rfnd_TEST_1', 'refund'); v2 := public.new_shopbiz_payment_refund_done(pid2, 'rfnd_TEST_1', 'refund');
  o := pg_temp.ck(o, '81 refund recorded once -> PAYMENT_REFUNDED (idempotent)', v ->> 'status' = 'PAYMENT_REFUNDED' and v2 ->> 'status' = 'PAYMENT_REFUNDED' and (select count(*) from public.new_shopbiz_payment_history where payment_request_id = pid2 and payment_status = 'PAYMENT_REFUNDED') = 1);

  perform pg_temp.act(sa); v := public.new_shop_submit_request(jsonb_build_array(jsonb_build_object('listingId', lid, 'packetGrams', 500, 'packets', 4)), null, 'third', 'sb-k3'); reset role; r3 := (v ->> 'requestId')::uuid;
  select id into i500 from public.new_shop_request_items where request_id = r3;
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r3, jsonb_build_array(jsonb_build_object('requestItemId', i500, 'packets', 4, 'pricePerKg', 300)), 50, 0, 0, null, null, 7, null, null, true); reset role;
  qx := (v ->> 'quotationId')::uuid;
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_accept(qx); reset role; pid2 := v ->> 'paymentRequestId';
  perform pg_temp.act(mfg); v := public.new_mfg_shop_request_review(r3, 'CANCEL', 'Cannot supply', null); reset role;
  o := pg_temp.ck(o, '82 cancelling an UNPAID order cancels its payment request; payment_open then refuses', (select status from public.new_shopbiz_payment_requests where id = pid2) = 'PAYMENT_CANCELLED');
  begin perform public.new_shopbiz_payment_open(qx, sa); o := pg_temp.ck(o, '83 payment reopened for a cancelled order', false);
  exception when others then o := pg_temp.ck(o, '83 a closed order cannot be paid: ' || left(sqlerrm, 50), true); end;
  -- ===== 12. legacy requests keep the original direct flow; expiry =====
  perform pg_temp.act(sa); v := public.new_shop_submit_request(jsonb_build_array(jsonb_build_object('listingId', lid, 'packetGrams', 500, 'packets', 2)), null, 'legacy', 'sb-k5'); reset role; r5 := (v ->> 'requestId')::uuid;
  update public.new_shop_requests set commerce_mode = 'DIRECT' where id = r5;
  perform pg_temp.act(mfg); v := public.new_mfg_shop_request_review(r5, 'APPROVE', null, null); v2 := public.new_mfg_shop_request_advance(r5, 'PREPARING', '{}'::jsonb); reset role;
  o := pg_temp.ck(o, '84 requests created before this feature (DIRECT) keep the original approve -> pack flow untouched', v ->> 'status' = 'APPROVED' and v2 ->> 'status' = 'PREPARING');

  perform pg_temp.act(sa); v := public.new_shop_submit_request(jsonb_build_array(jsonb_build_object('listingId', lid, 'packetGrams', 500, 'packets', 2)), null, 'expiry', 'sb-k4'); reset role; r4 := (v ->> 'requestId')::uuid;
  select id into i500 from public.new_shop_request_items where request_id = r4;
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r4, jsonb_build_array(jsonb_build_object('requestItemId', i500, 'packets', 2, 'pricePerKg', 300)), 0, 0, 0, null, null, 1, null, null, true); reset role; qx := (v ->> 'quotationId')::uuid;
  alter table public.new_shopbiz_quotations disable trigger new_shopbiz_quotation_guard_trg;
  update public.new_shopbiz_quotations set valid_until = now() - interval '1 hour' where id = qx;
  alter table public.new_shopbiz_quotations enable trigger new_shopbiz_quotation_guard_trg;
  perform pg_temp.act(sa); v := public.new_shopbiz_quote_accept(qx); reset role;
  o := pg_temp.ck(o, '85 a quotation past its validity cannot be accepted and becomes EXPIRED', v ->> 'ok' = 'false' and v ->> 'code' = 'EXPIRED' and (select status from public.new_shopbiz_quotations where id = qx) = 'EXPIRED');
  perform pg_temp.act(mfg); v := public.new_shopbiz_quote_save(r4, jsonb_build_array(jsonb_build_object('requestItemId', i500, 'packets', 2, 'pricePerKg', 300)), 0, 0, 0, null, null, 7, null, null, true); reset role;
  o := pg_temp.ck(o, '86 after expiry the manufacturer issues a fresh version (v2 of the same quote number)', (v ->> 'version')::int = 2 and (select count(*) from public.new_shopbiz_quotations where shop_request_id = r4) = 2);

  -- ===== 13. conversation detail: complete history for both roles; audit trail =====
  perform pg_temp.act(sa); v := public.new_shopbiz_conversation_detail(conv); reset role;
  o := pg_temp.ck(o, '87 shop detail returns request, 3 items, both quotation versions, payment trail and no phone/GST of the shop', jsonb_array_length(v -> 'items') = 3 and jsonb_array_length(v -> 'quotations') = 2 and jsonb_array_length(v -> 'payment_history') >= 5 and v -> 'shop' ->> 'phone' is null);
  perform pg_temp.act(mfg); v := public.new_shopbiz_conversation_detail(conv); reset role;
  o := pg_temp.ck(o, '88 manufacturer detail includes the shop contact and a full audit trail', v -> 'shop' ->> 'phone' is not null and jsonb_array_length(v -> 'events') >= 10);
  o := pg_temp.ck(o, '89 audit events were written for quotation sent / revised / accepted and payment verified', (select count(distinct event_type) from public.new_shopbiz_events where shop_request_id = r1 and event_type in ('QUOTATION_SENT','QUOTATION_REVISED','QUOTATION_ACCEPTED','PAYMENT_VERIFIED','QUOTATION_REVISION_REQUESTED')) = 5);

  raise exception 'RESULT:%', o;
exception when others then
  if sqlerrm like 'RESULT:%' then raise; end if;
  reset role;
  raise exception E'RESULT:%\nFATAL (stopped here): %', o, sqlerrm;
end $$;
