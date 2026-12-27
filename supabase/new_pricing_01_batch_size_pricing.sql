-- Batch pricing per jar size. A packed batch needs saved selling prices before it can be pushed to customer stock.
-- Reuses new_batch_cost_statements (one row per save = history), customer_products.sizes[] (the price customers pay) and
-- new_product_price_history. No new tables and no new policies; clients still only read, every write goes through these functions.
--
-- Cost rule (same base as new_cost_calculate): shared batch cost = priced consumed lots + ingredient cost the manufacturer adds + batch expenses,
-- spread by weight over the PRODUCED kg; each size then adds its own per-jar packing cost (jar, lid, label, labour). Nothing is invented.

alter table public.new_batch_cost_statements add column if not exists size_pricing jsonb;

create or replace function public.new_batch_material_i(p_batch_id uuid)
returns table (lines jsonb, recorded numeric, unpriced integer) language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('materialKey', c.material_key, 'lotCode', l.lot_code, 'quantity', c.quantity, 'unitCost', c.unit_cost,
           'lineCost', case when c.unit_cost is null then null else round(c.quantity * c.unit_cost, 2) end) order by c.material_key, l.received_at), '[]'::jsonb),
         round(coalesce(sum(c.quantity * c.unit_cost), 0), 2), (count(*) filter (where c.unit_cost is null))::integer
    from public.new_batch_lot_consumption c join public.new_raw_material_lots l on l.id = c.lot_id where c.batch_id = p_batch_id $$;

create or replace function public.new_batch_pricing_get(p_batch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); b public.new_production_batches%rowtype; pk public.new_batch_packing%rowtype; prod public.customer_products%rowtype;
  m record; last public.new_batch_cost_statements%rowtype; v_sizes jsonb; v_batch_inputs jsonb;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can price batches.' using errcode = '42501'; end if;
  select * into b from public.new_production_batches where id = p_batch_id;
  if not found or b.manufacturer_user_id <> v_uid then raise exception 'Batch not found.' using errcode = 'P0002'; end if;
  select * into pk from public.new_batch_packing where batch_id = b.id;
  select * into prod from public.customer_products where id = b.product_id;
  select * into m from public.new_batch_material_i(b.id);
  select * into last from public.new_batch_cost_statements where batch_id = b.id and size_pricing is not null order by created_at desc, id desc limit 1;
  -- approved packing/labour cost inputs: latest version per kind and size
  with inputs as (
    select distinct on (cost_kind, coalesce(size_label, ''), basis) cost_kind, size_label, basis, amount_inr from public.new_product_cost_inputs
     where product_id = b.product_id and status = 'APPROVED' order by cost_kind, coalesce(size_label, ''), basis, version desc)
  select coalesce((select jsonb_agg(jsonb_build_object('name', initcap(cost_kind), 'amount', amount_inr)) from inputs where basis = 'PER_BATCH'), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('grams', (s ->> 'grams')::integer, 'label', s ->> 'label', 'currentPrice', (s ->> 'price')::numeric,
              'jars', coalesce((pk.jars ->> (s ->> 'grams'))::numeric::integer, 0),
              'suggestedPackingPerJar', (select round(sum(case i.basis when 'PER_JAR' then i.amount_inr else i.amount_inr * (s ->> 'grams')::integer / 1000.0 end), 2)
                 from inputs i where i.basis in ('PER_JAR', 'PER_KG') and (i.size_label is null or i.size_label = s ->> 'label'))) order by (s ->> 'grams')::integer)
            from jsonb_array_elements(prod.sizes) s), '[]'::jsonb)
    into v_batch_inputs, v_sizes;
  return jsonb_build_object('batchId', b.id, 'batchCode', b.batch_code, 'productId', b.product_id, 'productName', b.product_name,
    'producedKg', b.produced_kg, 'finishedKg', coalesce(b.produced_kg, 0) - coalesce(b.wastage_kg, 0), 'packed', pk.id is not null, 'jars', coalesce(pk.jars, '{}'::jsonb),
    'published', exists (select 1 from public.new_batch_publications where batch_id = b.id),
    'recordedMaterialCost', m.recorded, 'unpricedLots', m.unpriced, 'suggestedExpenses', v_batch_inputs, 'sizes', v_sizes,
    'saved', case when last.id is null then null else last.size_pricing || jsonb_build_object('savedAt', last.created_at, 'expenses', last.expenses,
        'matchesPackaging', last.size_pricing -> 'packing' = pk.jars) end);
end $$;

create or replace function public.new_batch_pricing_save(p_batch_id uuid, p_sizes jsonb, p_other_material numeric default 0,
  p_expenses jsonb default '[]'::jsonb, p_target_margin numeric default null, p_allow_below_cost boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); b public.new_production_batches%rowtype; pk public.new_batch_packing%rowtype; prod public.customer_products%rowtype;
  m record; e jsonb; s jsonb; v_exp numeric := 0; v_shared numeric; v_cpk numeric; v_out jsonb := '[]'::jsonb; v_g integer; v_price numeric; v_pack numeric;
  v_share numeric; v_cost numeric; v_jars integer; v_doc jsonb; last public.new_batch_cost_statements%rowtype; v_id uuid; v_below text[] := '{}';
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can price batches.' using errcode = '42501'; end if;
  select * into b from public.new_production_batches where id = p_batch_id for update;
  if not found or b.manufacturer_user_id <> v_uid then raise exception 'Batch not found.' using errcode = 'P0002'; end if;
  if not public.new_mfg11_can_manage_product(b.product_id) then raise exception 'You cannot price this product.' using errcode = '42501'; end if;
  if exists (select 1 from public.new_batch_publications where batch_id = b.id) then
    raise exception 'This batch is already in customer stock. Change its prices in Customer Shop Stock.' using errcode = 'P0001'; end if;
  select * into pk from public.new_batch_packing where batch_id = b.id;
  if not found then raise exception 'Confirm the packaging before pricing this batch.' using errcode = 'P0001'; end if;
  if coalesce(b.produced_kg, 0) <= 0 then raise exception 'Record the actual finished quantity before pricing.' using errcode = 'P0001'; end if;
  select * into prod from public.customer_products where id = b.product_id;
  if not found then raise exception 'The product is not in the customer catalogue.' using errcode = 'P0002'; end if;
  if coalesce(p_other_material, 0) < 0 then raise exception 'Costs cannot be negative.' using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(coalesce(p_expenses, '[]'::jsonb)) loop
    if coalesce((e ->> 'amount')::numeric, -1) < 0 then raise exception 'Costs cannot be negative.' using errcode = '22023'; end if;
    v_exp := v_exp + (e ->> 'amount')::numeric;
  end loop;
  select * into m from public.new_batch_material_i(b.id);
  v_shared := m.recorded + round(coalesce(p_other_material, 0), 2) + v_exp;
  if v_shared <= 0 then raise exception 'Enter the cost of this batch (ingredients or expenses). No price of the consumed lots is on record.' using errcode = '22023'; end if;
  v_cpk := v_shared / b.produced_kg;
  if p_sizes is null or jsonb_typeof(p_sizes) <> 'array' then raise exception 'Enter a selling price for every packed size.' using errcode = '22023'; end if;
  if (select count(*) <> count(distinct x ->> 'grams') from jsonb_array_elements(p_sizes) x) then raise exception 'A jar size appears twice.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_sizes) x where not exists (select 1 from jsonb_array_elements(prod.sizes) z where z ->> 'grams' = x ->> 'grams')) then
    raise exception 'This pickle does not offer one of the jar sizes.' using errcode = '22023'; end if;
  for s in select * from jsonb_array_elements(prod.sizes) order by 1 loop
    v_g := (s ->> 'grams')::integer; v_jars := coalesce((pk.jars ->> v_g::text)::numeric::integer, 0);
    select x into e from jsonb_array_elements(p_sizes) x where (x ->> 'grams')::integer = v_g;
    if not found then
      if v_jars > 0 then raise exception 'Enter a selling price for the % jars packed in this batch.', s ->> 'label' using errcode = '22023'; end if;
      continue;
    end if;
    v_price := (e ->> 'price')::numeric; v_pack := round(coalesce((e ->> 'packingPerJar')::numeric, 0), 2);
    if v_price is null or v_price < 1 or v_price <> round(v_price) or v_price > 1000000 then raise exception 'Enter the % selling price in whole rupees.', s ->> 'label' using errcode = '22023'; end if;
    if v_pack < 0 then raise exception 'Costs cannot be negative.' using errcode = '22023'; end if;
    v_share := round(v_cpk * v_g / 1000.0, 2); v_cost := v_share + v_pack;
    if v_price < v_cost then v_below := v_below || ((s ->> 'label') || ' (cost Rs. ' || v_cost || ', price Rs. ' || v_price || ')'); end if;
    v_out := v_out || jsonb_build_object('grams', v_g, 'label', s ->> 'label', 'jars', v_jars, 'sharedPerJar', v_share, 'packingPerJar', v_pack,
      'costPerJar', v_cost, 'price', v_price::integer, 'grossMarginPct', round((v_price - v_cost) / v_price * 100, 2));
  end loop;
  if cardinality(v_below) > 0 and not coalesce(p_allow_below_cost, false) then
    raise exception 'Selling below cost: %. Confirm to save anyway.', array_to_string(v_below, '; ') using errcode = 'P0001', hint = 'BELOW_COST'; end if;
  v_doc := jsonb_build_object('method', 'by-weight-over-produced-kg', 'packing', pk.jars, 'recordedMaterial', m.recorded, 'enteredMaterial', round(coalesce(p_other_material, 0), 2),
    'targetMargin', p_target_margin, 'costPerKg', round(v_cpk, 2), 'sizes', v_out);
  select * into last from public.new_batch_cost_statements where batch_id = b.id and size_pricing is not null order by created_at desc, id desc limit 1;
  if found and last.size_pricing = v_doc and last.expenses = coalesce(p_expenses, '[]'::jsonb) then
    return jsonb_build_object('ok', true, 'duplicate', true, 'statementId', last.id, 'sizes', v_out); end if;
  insert into public.new_batch_cost_statements (manufacturer_user_id, batch_id, batch_code, product_id, product_name, produced_kg, material_lines, material_cost,
    material_cost_complete, expenses, expense_total, cogs_total, cogs_per_kg, selling_price_per_kg, gross_margin_pct, size_pricing, created_at)
  values (v_uid, b.id, b.batch_code, b.product_id, b.product_name, b.produced_kg, m.lines, m.recorded + round(coalesce(p_other_material, 0), 2),
    true, coalesce(p_expenses, '[]'::jsonb), v_exp, round(v_shared, 2), round(v_cpk, 2), null, null, v_doc, clock_timestamp()) returning id into v_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'statementId', v_id, 'sizes', v_out);
end $$;

-- the saved prices of a batch become the customer prices at the moment the batch is pushed
create or replace function public.new_batch_apply_pricing_i(p_batch_id uuid, p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.new_production_batches%rowtype; r public.customer_products%rowtype; doc jsonb; s jsonb; v_price integer; v_new jsonb := '[]'::jsonb; v_changed integer := 0;
begin
  select * into b from public.new_production_batches where id = p_batch_id;
  if not public.new_mfg11_can_manage_product(b.product_id) then return; end if;
  select size_pricing into doc from public.new_batch_cost_statements where batch_id = b.id and size_pricing is not null order by created_at desc, id desc limit 1;
  select * into r from public.customer_products where id = b.product_id for update;
  for s in select * from jsonb_array_elements(r.sizes) loop
    select (x ->> 'price')::integer into v_price from jsonb_array_elements(doc -> 'sizes') x where x ->> 'grams' = s ->> 'grams';
    if v_price is not null and v_price <> (s ->> 'price')::numeric then
      insert into public.new_product_price_history (product_id, size_label, previous_price, new_price, reason, batch_id, batch_code, actor_user_id)
      values (r.id, s ->> 'label', (s ->> 'price')::numeric, v_price, 'Batch pricing confirmed when the batch was pushed to customer stock', b.id, b.batch_code, p_uid);
      v_new := v_new || jsonb_set(s, '{price}', to_jsonb(v_price)); v_changed := v_changed + 1;
    else v_new := v_new || s; end if;
  end loop;
  if v_changed > 0 then update public.customer_products set sizes = v_new, updated_at = now() where id = r.id; end if;
end $$;

revoke all on function public.new_batch_material_i(uuid), public.new_batch_apply_pricing_i(uuid, uuid) from public, anon, authenticated;
revoke all on function public.new_batch_pricing_get(uuid), public.new_batch_pricing_save(uuid, jsonb, numeric, jsonb, numeric, boolean) from public, anon, authenticated;
grant execute on function public.new_batch_pricing_get(uuid), public.new_batch_pricing_save(uuid, jsonb, numeric, jsonb, numeric, boolean) to authenticated;

-- ---------- exact, checked changes to two existing functions ----------
create function pg_temp.patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n integer;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if n <> 1 then raise exception 'patch %: fragment found % times: %', p_fn, n, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $f$;

select pg_temp.patch('new_batch_publish_check', $a$  select * into mp from public.manufacturer_profiles where id = v_uid;$a$,
$b$  if pk.id is not null and not exists (select 1 from (select size_pricing from public.new_batch_cost_statements where batch_id = b.id and size_pricing is not null
       order by created_at desc, id desc limit 1) z where z.size_pricing -> 'packing' = pk.jars) then
    v_block := array_append(v_block, 'Selling prices are not saved for this packaging. Open the Cost Simulator for this batch.'); end if;
  select * into mp from public.manufacturer_profiles where id = v_uid;$b$);
select pg_temp.patch('new_batch_publish', $a$perform public.new_recompute_product_availability(b.product_id);$a$,
$b$perform public.new_batch_apply_pricing_i(b.id, v_uid); perform public.new_recompute_product_availability(b.product_id);$b$);
