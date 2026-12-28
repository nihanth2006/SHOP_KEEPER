-- LOCAL SHADOW DATABASE ONLY (run after shadow/new_fulfil_fixtures.sql and new_returns_01_replacement.sql). Everything is rolled back.
begin;
create temp table res (name text, ok boolean);
grant all on res to authenticated;
create function pg_temp.as_user(u uuid) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $f$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $f$ begin execute q; return false; exception when others then return true; end $f$;

do $$
declare
  cust uuid := '65f8d3a2-e898-4689-bca7-20c20fe03ec4'; other uuid := '6e48fc4b-93fd-4b02-91bf-60f74c3e8afc';
  m1 uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; m2 uuid := '11111111-0000-4000-8000-000000000002';
  f uuid := gen_random_uuid(); v jsonb; rid text; rid2 text; r public.customer_returns; fb jsonb; n int;
begin
  insert into public.customer_orders(id, user_id, order_number, invoice_number, idempotency_key, payment_method, payment_status, address, address_snapshot,
    delivery_slot_date, delivery_slot_window, date_label, expected_date, items, subtotal, total)
  values ('T-ORD-1', cust, 'T-1', 'T-INV-1', 'T-K-1', 'Cash on Delivery', 'PENDING', 'a', '{}', current_date, 'morning', 'd', 'e', '[]', 400, 400);
  insert into public.new_manufacturer_order_fulfillments(id, order_id, order_number, manufacturer_id, fulfillment_status, delivered_at, delivery_confirmation_source)
  values (f, 'T-ORD-1', 'T-1', m1, 'DELIVERED', now(), 'MANUFACTURER_DIRECT');
  insert into public.customer_products select (jsonb_populate_record(p, '{"id":"prod-avakaya","name":"Andhra Avakaya"}')).* from public.customer_products p where p.id = 'prod-amla' on conflict do nothing;
  insert into public.order_items(order_id, fulfillment_id, product_id, size_label, product_name, unit_price, quantity, item_subtotal, batch_number)
  values ('T-ORD-1', f, 'prod-amla', '500 g', 'Amla Pickle', 200, 1, 200, 'BATCH-7'),
         ('T-ORD-1', f, 'prod-avakaya', '500 g', 'Andhra Avakaya', 200, 1, 200, null);

  perform pg_temp.as_user(cust);
  insert into res values ('the old request (name with pack size, no product id) is rejected',
    pg_temp.fails($q$select public.new_create_return('{"orderId":"T-ORD-1","productName":"Amla Pickle · 500 g","reason":"Damaged jar","notes":"x"}')$q$));
  v := public.new_create_return('{"orderId":"T-ORD-1","productId":"prod-amla","productName":"Amla Pickle","reason":"Damaged jar","notes":"lid broken"}');
  rid := v->'returnRequest'->>'id';
  select * into r from public.customer_returns where id = rid;
  insert into res values ('return is linked to customer, order, item, product and manufacturer',
    r.user_id = cust and r.order_id = 'T-ORD-1' and r.manufacturer_id = m1 and r.fulfillment_id = f and r.product_id = 'prod-amla' and r.order_item_id is not null);
  insert into res values ('duplicate request is refused', pg_temp.fails($q$select public.new_create_return('{"orderId":"T-ORD-1","productId":"prod-amla","productName":"Amla Pickle","reason":"Damaged jar"}')$q$));
  insert into res values ('manufacturer is notified', exists (select 1 from public.notifications where user_id = m1 and event_key = 'return_req:' || rid));
  insert into res values ('customer cannot approve their own return', pg_temp.fails(format('select public.new_approve_return_replacement(%L, %L)', rid, '')));

  perform pg_temp.as_user(other);
  insert into res values ('another customer cannot return this order', pg_temp.fails($q$select public.new_create_return('{"orderId":"T-ORD-1","productId":"prod-amla","productName":"Amla Pickle","reason":"Damaged jar"}')$q$));
  perform pg_temp.as_user(m2);
  insert into res values ('another manufacturer cannot approve', pg_temp.fails(format('select public.new_approve_return_replacement(%L, %L)', rid, '')));
  insert into res values ('another manufacturer cannot review', pg_temp.fails(format('select public.new_review_return(%L, %L, %L)', rid, 'APPROVED', '')));

  -- row level security, as the signed-in API role
  set local role authenticated;
  select count(*) into n from public.customer_returns where id = rid; insert into res values ('another manufacturer cannot see it', n = 0);
  perform pg_temp.as_user(m1); select count(*) into n from public.customer_returns where id = rid; insert into res values ('the fulfilling manufacturer sees it', n = 1);
  insert into res values ('no direct update of a return', pg_temp.fails(format('update public.customer_returns set status = %L where id = %L', 'COMPLETED', rid)));
  reset role;

  insert into res values ('cannot dispatch before approval', pg_temp.fails(format('select public.new_update_return_replacement(%L, %L, %L, %L)', rid, 'DISPATCHED', 'DTDC', '')));
  perform public.new_approve_return_replacement(rid, 'Sending a new jar');
  select * into r from public.customer_returns where id = rid;
  insert into res values ('approval starts a replacement, not completed, no refund',
    r.status = 'APPROVED' and r.resolution = 'REPLACEMENT' and r.replacement_status = 'PREPARING' and r.refund_id is null and r.refund_amount is null
    and not exists (select 1 from public.new_refunds where return_id = rid));
  insert into res values ('cannot review twice', pg_temp.fails(format('select public.new_review_return(%L, %L, %L)', rid, 'REJECTED', 'no')));
  insert into res values ('cannot skip to delivered', pg_temp.fails(format('select public.new_update_return_replacement(%L, %L, %L, %L)', rid, 'DELIVERED', '', '')));
  insert into res values ('dispatch needs a courier', pg_temp.fails(format('select public.new_update_return_replacement(%L, %L, %L, %L)', rid, 'DISPATCHED', '', '')));
  perform public.new_update_return_replacement(rid, 'DISPATCHED', 'DTDC', 'D123');
  select * into r from public.customer_returns where id = rid;
  insert into res values ('dispatched is still not completed', r.status = 'APPROVED' and r.replacement_courier = 'DTDC');
  perform public.new_update_return_replacement(rid, 'DELIVERED', '', '');
  select * into r from public.customer_returns where id = rid;
  insert into res values ('completed only on delivery, original order link kept', r.status = 'COMPLETED' and r.replacement_delivered_at is not null and r.order_id = 'T-ORD-1' and r.replacement_tracking = 'D123');
  select count(*) into n from public.notifications where user_id = cust and order_id = 'T-ORD-1' and notification_type like 'RETURN\_%';
  insert into res values ('customer told at request, approval, dispatch and delivery', n = 4);
  insert into res values ('original order is unchanged', exists (select 1 from public.customer_orders where id = 'T-ORD-1' and total = 400 and payment_status = 'PENDING'));

  -- rejection and refund paths (existing function) still work
  perform pg_temp.as_user(cust);
  rid2 := public.new_create_return('{"orderId":"T-ORD-1","productId":"prod-avakaya","productName":"Andhra Avakaya","reason":"Oil leakage"}')->'returnRequest'->>'id';
  perform pg_temp.as_user(m1);
  insert into res values ('rejection needs a reason', pg_temp.fails(format('select public.new_review_return(%L, %L, %L)', rid2, 'REJECTED', '')));
  perform public.new_review_return(rid2, 'REJECTED', 'Seal intact in photo');
  insert into res values ('rejected with the reason stored', exists (select 1 from public.customer_returns where id = rid2 and status = 'REJECTED' and review_note = 'Seal intact in photo'));
  perform pg_temp.as_user(cust);
  rid2 := public.new_create_return('{"orderId":"T-ORD-1","productId":"prod-avakaya","productName":"Andhra Avakaya","reason":"Seal broken"}')->'returnRequest'->>'id';
  perform pg_temp.as_user(m1);
  perform public.new_review_return(rid2, 'APPROVED', '');
  insert into res values ('refund approval unchanged (COD: approved, not completed)', exists (select 1 from public.customer_returns where id = rid2 and status = 'APPROVED' and resolution is null and refund_amount = 200));

  -- taste complaint detection: classification and product / batch / manufacturer association
  perform pg_temp.as_user(cust);
  fb := public.new_submit_taste_feedback('{"orderId":"T-ORD-1","productId":"prod-amla","spiceFeedback":"Too spicy","sournessFeedback":"Just right","saltinessFeedback":"Just right","oilFeedback":"Just right","sweetnessFeedback":"Balanced","additionalIssues":["Bitter taste"],"overallRating":2,"wouldBuyAgain":"No","writtenComment":"strange smell"}');
  insert into res values ('taste issues classified (spice, bitterness, aroma)', fb->'categories' @> '[{"category":"Spice Level"},{"category":"Bitterness"},{"category":"Aroma and Smell"}]' and jsonb_array_length(fb->'categories') = 3);
  insert into res values ('feedback carries product, batch and manufacturer', exists (select 1 from public.new_taste_feedback where id::text = fb->>'id' and product_id = 'prod-amla' and batch_ref = 'BATCH-7' and manufacturer_id = m1));
  perform pg_temp.as_user(m1);
  insert into res values ('the right manufacturer receives it', public.new_manufacturer_taste_feedback()::text like '%' || (fb->>'id') || '%');
  perform pg_temp.as_user(m2);
  insert into res values ('another manufacturer does not', public.new_manufacturer_taste_feedback()::text not like '%' || (fb->>'id') || '%');
end $$;

select case when ok then 'PASS ' else 'FAIL ' end || name from res;
select 'failed ' || count(*) filter (where not ok) || ' of ' || count(*) from res;
rollback;
