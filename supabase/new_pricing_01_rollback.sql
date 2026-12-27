-- Undo of new_pricing_01: batches can be pushed without saved prices again. Saved pricing rows, the size_pricing column and price history are kept.
begin;
create function pg_temp.patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n integer;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if n <> 1 then raise exception 'patch %: fragment found % times: %', p_fn, n, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $f$;

select pg_temp.patch('new_batch_publish_check', $a$  if pk.id is not null and not exists (select 1 from (select size_pricing from public.new_batch_cost_statements where batch_id = b.id and size_pricing is not null
       order by created_at desc, id desc limit 1) z where z.size_pricing -> 'packing' = pk.jars) then
    v_block := array_append(v_block, 'Selling prices are not saved for this packaging. Open the Cost Simulator for this batch.'); end if;
  select * into mp from public.manufacturer_profiles where id = v_uid;$a$, $b$  select * into mp from public.manufacturer_profiles where id = v_uid;$b$);
select pg_temp.patch('new_batch_publish', $a$perform public.new_batch_apply_pricing_i(b.id, v_uid); perform public.new_recompute_product_availability(b.product_id);$a$, $b$perform public.new_recompute_product_availability(b.product_id);$b$);
drop function public.new_batch_pricing_save(uuid, jsonb, numeric, jsonb, numeric, boolean);
drop function public.new_batch_pricing_get(uuid);
drop function public.new_batch_apply_pricing_i(uuid, uuid);
drop function public.new_batch_material_i(uuid);
commit;
