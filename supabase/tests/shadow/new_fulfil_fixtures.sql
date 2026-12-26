-- LOCAL SHADOW DATABASE ONLY (a copy of the live SCHEMA, no live user data). Creates test accounts and one finished batch through the real production RPCs.
create function public.t_as(u uuid) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false); perform set_config('request.jwt.claim.sub', u::text, false); end $f$;
insert into auth.users (id, email) values ('179865f4-0840-435f-bba2-12f9e72fa51a','m1@example.test'),('11111111-0000-4000-8000-000000000002','m2@example.test'),
  ('53e4598d-5f0d-47a2-a236-907439df54b3','a@example.test'),('65f8d3a2-e898-4689-bca7-20c20fe03ec4','b@example.test'),('6e48fc4b-93fd-4b02-91bf-60f74c3e8afc','n@example.test') on conflict do nothing;
insert into public.platform_roles (id, label) values ('manufacturer','Manufacturer'),('shop_owner','Shop owner') on conflict do nothing;
insert into public.platform_user_roles (user_id, role_id) values ('179865f4-0840-435f-bba2-12f9e72fa51a','manufacturer'),('11111111-0000-4000-8000-000000000002','manufacturer');
insert into public.manufacturer_profiles (id, company_name, city, state, status, fssai_number, fssai_expiry_date) values
  ('179865f4-0840-435f-bba2-12f9e72fa51a','Test Pickles','Vijayawada','AP','APPROVED','12345678901234','2030-01-01'),('11111111-0000-4000-8000-000000000002','Other Pickles','Guntur','AP','APPROVED','12345678901235','2030-01-01');
do $$
declare m uuid := '179865f4-0840-435f-bba2-12f9e72fa51a'; v jsonb; b uuid; fs uuid; l uuid; sa uuid := '53e4598d-5f0d-47a2-a236-907439df54b3'; rq uuid; q uuid; pid text; i record; ln jsonb := '[]';
begin
  perform public.t_as(m);
  perform public.new_recipe_save('prod-amla', 120, 5, 'test recipe', '[{"materialName":"Amla","quantityPerKg":0.8,"unit":"kg"},{"materialName":"Salt","quantityPerKg":0.1,"unit":"kg"}]');
  v := public.new_batch_draft_open('prod-amla');
  v := public.new_start_production_from_draft((v->>'draftId')::uuid, 45, (select array_agg(material_key) from public.new_recipe_ingredients where recipe_id = (v->>'recipeId')::uuid), '', '');
  b := (v->>'batchId')::uuid;
  perform public.new_preservation_confirm_simple(b, current_date - 1, current_date + 5, current_date, '');
  perform public.new_batch_confirm_quantity(b, 45, 0);
  perform public.new_batch_packing_save(b, 45, '{"1000":44}');
  perform public.new_batch_publish(b, 120);
  delete from public.new_batch_publications where batch_id = b; update public.new_finished_batch_stock set id = 'bd94d2aa-3f28-4c16-82bf-7af96391d2c6' where batch_id = b returning id into fs; -- the lot id the older tests use
  v := public.new_mfg_outlet_list_stock(fs, 10, 300, '', array[10,20,50,100]); l := (v->>'listingId')::uuid;
  -- one order that is already paid BEFORE the migration (same shape as the live one)
  perform public.t_as(sa); perform public.new_shop_save_profile('Old Shop','S-900','Owner','9876500900','12 Main Road','Hyderabad','500001','KIRANA');
  v := public.new_shop_submit_request(jsonb_build_array(jsonb_build_object('listingId',l,'packetGrams',50,'packets',10),jsonb_build_object('listingId',l,'packetGrams',100,'packets',10)), null, 'old order', 'old-1'); rq := (v->>'requestId')::uuid;
  perform public.t_as(m);
  for i in select * from public.new_shop_request_items where request_id = rq loop ln := ln || jsonb_build_object('requestItemId', i.id, 'packets', i.packets_requested, 'pricePerKg', 300); end loop;
  v := public.new_shopbiz_quote_save(rq, ln); q := (v->>'quotationId')::uuid;
  perform public.t_as(sa); v := public.new_shopbiz_quote_accept(q); pid := v->>'paymentRequestId';
  perform public.new_shopbiz_payment_attach_order(pid, 'order_old', 'test');
  perform public.new_shopbiz_payment_mark_paid(pid, 'order_old', 'pay_old', (select amount_paise from public.new_shopbiz_payment_requests where id = pid), 'upi', 'verify');
end $$;
