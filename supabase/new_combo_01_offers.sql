-- Combo offers, completed on the existing tables: per-item jar size and quantity, image, offer dates, live availability,
-- and a single read for the customer app. Run in one transaction. No new tables; clients still only read the combo tables.
--
-- Stock rule: a combo has no stock of its own. It is available while every included jar is in stock at the manufacturer
-- who makes it, and an order reserves those jars through the same inventory rows as single-jar orders.
-- Cart rule: a combo is one cart line keyed (combo id, new_combo_offers.size_label). The label never changes on edit.

alter table public.new_combo_offers
  add column if not exists image text not null default '',
  add column if not exists starts_on date,
  add column if not exists ends_on date,
  add column if not exists updated_at timestamptz not null default now();
alter table public.order_items add column if not exists combo_title text;

create or replace function public.new_combo_live_i(p_active boolean, p_starts date, p_ends date)
returns boolean language sql stable set search_path = '' as $$
  select p_active and (p_starts is null or p_starts <= (now() at time zone 'Asia/Kolkata')::date)
                  and (p_ends is null or p_ends >= (now() at time zone 'Asia/Kolkata')::date) $$;

-- Customers see only offers that are published and inside their dates.
drop policy if exists combos_public_read on public.new_combo_offers;
create policy combos_public_read on public.new_combo_offers for select to anon, authenticated
  using (is_active and (starts_on is null or starts_on <= (now() at time zone 'Asia/Kolkata')::date)
                   and (ends_on is null or ends_on >= (now() at time zone 'Asia/Kolkata')::date));
drop policy if exists combo_items_public_read on public.new_combo_offer_items;
create policy combo_items_public_read on public.new_combo_offer_items for select to anon, authenticated
  using (exists (select 1 from public.new_combo_offers o where o.id = combo_id));

-- One combo with its items, current jar prices and current stock.
create or replace function public.new_combo_json_i(p_combo_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select * from public.new_combo_offers where id = p_combo_id),
  it as (
    select ci.product_id, ci.size_label, ci.quantity, cp.name, cp.image,
           (s.v ->> 'price')::integer as unit_price, coalesce((s.v ->> 'grams')::integer, 0) as grams,
           -- what checkout can actually take: the inventory row, capped by approved and unexpired batch jars
           case when cp.is_active and not cp.manual_out_of_stock and s.v is not null
                then coalesce((select least(inv.available_jars, (select coalesce(sum(f.jars_remaining), 0) from public.new_finished_batch_stock f
                                        where f.manufacturer_user_id = m.manufacturer_id and f.product_id = m.product_id and f.size_label = ci.size_label
                                          and f.status = 'ELIGIBLE' and f.expiry_date > current_date))
                                 from public.new_product_manufacturer_map m
                                 join public.new_product_inventory inv on inv.product_id = m.product_id and inv.manufacturer_id = m.manufacturer_id and inv.size_label = ci.size_label
                                where m.product_id = ci.product_id), 0)::integer else 0 end as available,
           (cp.is_active and s.v is not null) as sold
      from public.new_combo_offer_items ci
      join public.customer_products cp on cp.id = ci.product_id
      left join lateral (select e.value as v from jsonb_array_elements(cp.sizes) e where e.value ->> 'label' = ci.size_label limit 1) s on true
     where ci.combo_id = p_combo_id),
  t as (
    select coalesce(sum(unit_price * quantity), 0)::integer as original, coalesce(sum(quantity), 0)::integer as jars,
           coalesce(sum(grams * quantity), 0)::integer as grams, coalesce(min(available / quantity), 0)::integer as sets,
           count(*) > 0 and bool_and(sold) as valid,
           coalesce(jsonb_agg(jsonb_build_object('productId', product_id, 'name', name, 'image', coalesce(image, ''), 'sizeLabel', size_label,
             'quantity', quantity, 'unitPrice', coalesce(unit_price, 0), 'grams', grams, 'available', available) order by name, grams), '[]'::jsonb) as items
      from it)
  select jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description,
    'image', coalesce(nullif(c.image, ''), t.items -> 0 ->> 'image', ''), 'ownImage', c.image,
    'sizeLabel', c.size_label, 'offerPrice', c.offer_price, 'originalPrice', t.original,
    'savings', greatest(t.original - c.offer_price, 0),
    'discountPct', case when t.original > c.offer_price then round((t.original - c.offer_price) * 100.0 / t.original)::integer else 0 end,
    'totalJars', t.jars, 'totalGrams', t.grams, 'maxSets', case when t.valid then t.sets else 0 end, 'available', t.valid and t.sets > 0,
    'valid', t.valid, 'isActive', c.is_active, 'startsOn', c.starts_on, 'endsOn', c.ends_on,
    'status', case when not c.is_active then 'HIDDEN'
                   when c.ends_on < (now() at time zone 'Asia/Kolkata')::date then 'EXPIRED'
                   when c.starts_on > (now() at time zone 'Asia/Kolkata')::date then 'SCHEDULED' else 'PUBLISHED' end,
    'items', t.items)
  from c cross join t $$;

create or replace function public.new_combo_offers_live()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.j - 'ownImage' order by (x.j ->> 'available')::boolean desc, x.created_at desc, x.id), '[]'::jsonb)
    from (select c.id, c.created_at, public.new_combo_json_i(c.id) as j from public.new_combo_offers c
           where public.new_combo_live_i(c.is_active, c.starts_on, c.ends_on)) x
   where (x.j ->> 'valid')::boolean $$;

create or replace function public.new_mfg_combo_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not (public.is_admin() or public.is_approved_manufacturer()) then raise exception 'Only approved manufacturers can manage combo offers.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(public.new_combo_json_i(c.id) order by c.created_at desc, c.id), '[]'::jsonb)
            from public.new_combo_offers c where public.is_admin() or c.manufacturer_user_id = v_uid);
end $$;

-- Create or edit. p_image: null keeps the current image, '' removes it.
create or replace function public.new_mfg_combo_upsert(
  p_combo_id text, p_title text, p_description text, p_offer_price integer, p_items jsonb,
  p_image text default null, p_starts_on date default null, p_ends_on date default null, p_publish boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_id text := nullif(btrim(coalesce(p_combo_id, '')), ''); v_owner uuid; it jsonb; v_pid text; v_size text; v_qty integer;
  v_orig integer := 0; v_price integer; v_jars integer := 0; v_seen text[] := '{}'; v_name text; v_dup text;
  v_title text := btrim(coalesce(p_title, '')); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not (public.is_admin() or public.is_approved_manufacturer()) then raise exception 'Only approved manufacturers can manage combo offers.' using errcode = '42501'; end if;
  if length(v_title) < 3 or length(v_title) > 80 then raise exception 'Give the combo a name of 3 to 80 characters.' using errcode = '22023'; end if;
  if length(coalesce(p_description, '')) > 600 then raise exception 'Keep the description under 600 characters.' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 10 then raise exception 'Add between 1 and 10 pickle lines.' using errcode = '22023'; end if;
  if coalesce(p_offer_price, 0) <= 0 then raise exception 'Enter the combo selling price.' using errcode = '22023'; end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then raise exception 'The end date is before the start date.' using errcode = '22023'; end if;
  if coalesce(p_publish, false) and p_ends_on < v_today then raise exception 'This offer has already ended. Change the end date to publish it.' using errcode = '22023'; end if;
  if coalesce(p_image, '') <> '' and (p_image !~ '^https://' or length(p_image) > 600) then raise exception 'The image address is not valid.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('new_mfg_combo:' || v_uid::text));
  if v_id is not null then
    select manufacturer_user_id into v_owner from public.new_combo_offers where id = v_id for update;
    if not found then raise exception 'Combo not found.' using errcode = 'P0002'; end if;
    if not public.is_admin() and v_owner is distinct from v_uid then raise exception 'You can only edit combos you created.' using errcode = '42501'; end if;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_pid := it ->> 'productId'; v_size := it ->> 'sizeLabel';
    begin v_qty := (it ->> 'quantity')::integer; exception when others then v_qty := null; end;
    if v_qty is null or v_qty not between 1 and 20 then raise exception 'Each quantity must be between 1 and 20.' using errcode = '22023'; end if;
    if (v_pid || '|' || v_size) = any (v_seen) then raise exception 'The same pickle and size is listed twice. Change its quantity instead.' using errcode = '22023'; end if;
    v_seen := v_seen || (v_pid || '|' || v_size);
    select p.name, (s.value ->> 'price')::integer into v_name, v_price from public.customer_products p
      cross join lateral jsonb_array_elements(p.sizes) s where p.id = v_pid and p.is_active and s.value ->> 'label' = v_size limit 1;
    if not found then raise exception 'A pickle in this combo is not sold in the chosen size.' using errcode = '22023'; end if;
    if not (public.is_admin() or public.new_mfg11_can_manage_product(v_pid)) then raise exception '% is made by another manufacturer.', v_name using errcode = '42501'; end if;
    v_orig := v_orig + v_price * v_qty; v_jars := v_jars + v_qty;
  end loop;
  if v_jars < 2 then raise exception 'A combo needs at least two jars.' using errcode = '22023'; end if;
  if p_offer_price >= v_orig then raise exception 'The combo price (Rs. %) must be lower than buying the jars separately (Rs. %).', p_offer_price, v_orig using errcode = '22023'; end if;

  if v_id is null then
    -- a repeated tap on Create returns the combo just made
    select c.id into v_dup from public.new_combo_offers c
     where c.manufacturer_user_id = v_uid and c.title = v_title and c.offer_price = p_offer_price and c.created_at > now() - interval '1 minute'
       and (select array_agg(i.product_id || '|' || i.size_label || '|' || i.quantity order by 1) from public.new_combo_offer_items i where i.combo_id = c.id)
         = (select array_agg((e ->> 'productId') || '|' || (e ->> 'sizeLabel') || '|' || (e ->> 'quantity') order by 1) from jsonb_array_elements(p_items) e)
     limit 1;
    if v_dup is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_dup, 'originalPrice', v_orig, 'offerPrice', p_offer_price); end if;
    v_id := public.new_mfg_short_id('combo');
    insert into public.new_combo_offers (id, title, description, size_label, original_price, offer_price, is_active, manufacturer_user_id, image, starts_on, ends_on)
    values (v_id, v_title, coalesce(btrim(p_description), ''), 'Combo', v_orig, p_offer_price, coalesce(p_publish, false), v_uid, coalesce(p_image, ''), p_starts_on, p_ends_on);
  else
    delete from public.new_combo_offer_items where combo_id = v_id;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    insert into public.new_combo_offer_items (combo_id, product_id, size_label, quantity) values (v_id, it ->> 'productId', it ->> 'sizeLabel', (it ->> 'quantity')::integer);
  end loop;
  -- the offer row changes last, so anyone listening to it reads the new items
  update public.new_combo_offers set title = v_title, description = coalesce(btrim(p_description), ''), original_price = v_orig, offer_price = p_offer_price,
    is_active = coalesce(p_publish, is_active), image = coalesce(p_image, image), starts_on = p_starts_on, ends_on = p_ends_on, updated_at = now() where id = v_id;
  insert into public.manufacturer_audit_logs (manufacturer_id, actor_user_id, actor_role, action, note)
  values (v_uid, v_uid, 'manufacturer', 'Saved combo offer', v_title || ' · ' || v_jars || ' jars · Rs. ' || p_offer_price);
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_id, 'originalPrice', v_orig, 'offerPrice', p_offer_price);
end $$;

-- The earlier signature (still called by the published app) keeps working through the same checks.
create or replace function public.new_mfg_combo_save(
  p_combo_id text, p_title text, p_description text, p_size_label text, p_offer_price integer, p_items jsonb, p_is_active boolean default true)
returns jsonb language sql security definer set search_path = '' as $$
  select public.new_mfg_combo_upsert(p_combo_id, p_title, p_description, p_offer_price,
    (select jsonb_agg(jsonb_build_object('productId', e ->> 'productId', 'sizeLabel', p_size_label, 'quantity', e ->> 'quantity')) from jsonb_array_elements(p_items) e),
    null, null, null, coalesce(p_is_active, true)) $$;

create or replace function public.new_mfg_combo_set_active(p_combo_id text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); c public.new_combo_offers%rowtype; j jsonb;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into c from public.new_combo_offers where id = p_combo_id for update;
  if not found then raise exception 'Combo not found.' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_approved_manufacturer() and c.manufacturer_user_id = v_uid)) then raise exception 'You can only change combos you created.' using errcode = '42501'; end if;
  if p_active then
    j := public.new_combo_json_i(p_combo_id);
    if c.ends_on < (now() at time zone 'Asia/Kolkata')::date then raise exception 'This offer has ended. Edit its end date first.' using errcode = '22023'; end if;
    if not (j ->> 'valid')::boolean then raise exception 'A pickle or size in this combo is no longer sold. Edit the combo first.' using errcode = '22023'; end if;
    if (j ->> 'offerPrice')::integer >= (j ->> 'originalPrice')::integer then raise exception 'Jar prices changed: the combo is no longer cheaper than buying separately. Edit its price first.' using errcode = '22023'; end if;
  end if;
  update public.new_combo_offers set is_active = p_active, updated_at = now() where id = p_combo_id;
end $$;

-- Order lines for p_sets of a combo. The combo price is shared across the jars by their list price, to the exact rupee.
create or replace function public.new_combo_expand_i(p_combo_id text, p_sets integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.new_combo_offers%rowtype; r record; v_lines jsonb := '[]'::jsonb; v_total integer; v_n integer; v_i integer := 0;
  v_alloc integer := 0; v_line integer; v_jars integer; v_unit integer; v_rem integer; v_mfg uuid; base jsonb;
begin
  select * into c from public.new_combo_offers where id = p_combo_id;
  select coalesce(sum((s.value ->> 'price')::integer * ci.quantity), 0), count(*) into v_total, v_n
    from public.new_combo_offer_items ci join public.customer_products cp on cp.id = ci.product_id
    cross join lateral jsonb_array_elements(cp.sizes) s where ci.combo_id = c.id and s.value ->> 'label' = ci.size_label;
  if v_n = 0 or v_total <= 0 or v_n <> (select count(*) from public.new_combo_offer_items where combo_id = c.id) then
    raise exception 'Combo % is not configured.', c.title using errcode = '22023'; end if;
  for r in select ci.product_id, ci.size_label, ci.quantity, cp.name, cp.maker, cp.image, cp.is_active, cp.manual_out_of_stock,
                  (s.value ->> 'price')::integer as list_price, coalesce((s.value ->> 'grams')::integer, 0) as grams
             from public.new_combo_offer_items ci join public.customer_products cp on cp.id = ci.product_id
             cross join lateral jsonb_array_elements(cp.sizes) s
            where ci.combo_id = c.id and s.value ->> 'label' = ci.size_label order by ci.product_id, ci.size_label loop
    v_i := v_i + 1;
    if not r.is_active or r.manual_out_of_stock then raise exception '% (in %) is currently out of stock.', r.name, c.title using errcode = 'P0001'; end if;
    select manufacturer_id into v_mfg from public.new_product_manufacturer_map where product_id = r.product_id;
    if v_mfg is null then raise exception '% is not available for delivery yet.', r.name using errcode = 'P0001'; end if;
    v_line := case when v_i = v_n then c.offer_price - v_alloc else floor(c.offer_price::numeric * r.list_price * r.quantity / v_total)::integer end;
    v_alloc := v_alloc + v_line;
    v_jars := r.quantity * p_sets; v_unit := (v_line * p_sets) / v_jars; v_rem := (v_line * p_sets) - v_unit * v_jars;
    base := jsonb_build_object('productId', r.product_id, 'sizeLabel', r.size_label, 'name', r.name, 'maker', r.maker, 'image', r.image,
      'grams', r.grams, 'manufacturerId', v_mfg, 'comboId', c.id, 'comboTitle', c.title);
    v_lines := v_lines || jsonb_build_array(base || jsonb_build_object('quantity', v_jars - v_rem, 'unitPrice', v_unit));
    if v_rem > 0 then v_lines := v_lines || jsonb_build_array(base || jsonb_build_object('quantity', v_rem, 'unitPrice', v_unit + 1)); end if;
  end loop;
  return v_lines;
end $$;

-- Exact-fragment edits to existing functions: each fails, changing nothing, unless its fragment is found exactly once.
create function pg_temp.patch(p_fn text, p_from text, p_to text, p_new text) returns void language plpgsql as $f$
declare d text; a integer; b integer;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if (length(d) - length(replace(d, p_from, ''))) / length(p_from) <> 1 then raise exception 'patch %: start not found once: %', p_fn, left(p_from, 80); end if;
  a := strpos(d, p_from);
  b := case when p_to is null then a + length(p_from) else strpos(substr(d, a), p_to) + a - 1 + length(p_to) end;
  if b <= a then raise exception 'patch %: end not found: %', p_fn, left(p_to, 80); end if;
  execute substr(d, 1, a - 1) || p_new || substr(d, b);
end $f$;

select pg_temp.patch('new_place_order',
  $a$select * into v_combo from new_combo_offers where id = v_pid and is_active;$a$,
  $z$      continue;
    end if;$z$,
  $n$select * into v_combo from new_combo_offers where id = v_pid;
    if found then
      if not public.new_combo_live_i(v_combo.is_active, v_combo.starts_on, v_combo.ends_on) then
        raise exception 'The offer % is no longer available. Remove it from your cart.', v_combo.title using errcode = 'P0001'; end if;
      if v_size is distinct from v_combo.size_label then raise exception 'Invalid combo size.' using errcode = '22023'; end if;
      v_lines := v_lines || public.new_combo_expand_i(v_combo.id, v_qty);
      continue;
    end if;$n$);
select pg_temp.patch('new_place_order', $a$product_id, combo_id, size_label, product_name$a$, null, $n$product_id, combo_id, combo_title, size_label, product_name$n$);
select pg_temp.patch('new_place_order', $a$l->>'productId', l->>'comboId', l->>'sizeLabel'$a$, null, $n$l->>'productId', l->>'comboId', l->>'comboTitle', l->>'sizeLabel'$n$);
select pg_temp.patch('new_rollup_order', $a$'comboId', i.combo_id)$a$, null, $n$'comboId', i.combo_id, 'comboTitle', i.combo_title)$n$);
select pg_temp.patch('new_catalog_price',
  $a$select * into v_combo from new_combo_offers c where c.id = p_product_id and c.is_active;
  if found then$a$, null,
  $n$select * into v_combo from new_combo_offers c where c.id = p_product_id;
  if found then
    if not public.new_combo_live_i(v_combo.is_active, v_combo.starts_on, v_combo.ends_on) then
      raise exception 'This combo offer is no longer available.' using errcode = '22023'; end if;$n$);
select pg_temp.patch('new_catalog_price', $a$coalesce((select cp.image from new_combo_offer_items ci$a$, null,
  $n$coalesce(nullif(v_combo.image, ''), (select cp.image from new_combo_offer_items ci$n$);

revoke all on function public.new_combo_json_i(text), public.new_combo_expand_i(text, integer), public.new_combo_live_i(boolean, date, date) from public, anon, authenticated;
revoke all on function public.new_combo_offers_live() from public;
grant execute on function public.new_combo_offers_live() to anon, authenticated;
revoke all on function public.new_mfg_combo_list(), public.new_mfg_combo_upsert(text, text, text, integer, jsonb, text, date, date, boolean),
  public.new_mfg_combo_save(text, text, text, text, integer, jsonb, boolean), public.new_mfg_combo_set_active(text, boolean) from public, anon;
grant execute on function public.new_mfg_combo_list(), public.new_mfg_combo_upsert(text, text, text, integer, jsonb, text, date, date, boolean),
  public.new_mfg_combo_save(text, text, text, text, integer, jsonb, boolean), public.new_mfg_combo_set_active(text, boolean) to authenticated;

-- Customer screens refresh when a published offer changes.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'new_combo_offers') then
    alter publication supabase_realtime add table public.new_combo_offers;
  end if;
end $$;
