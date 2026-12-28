-- Removes what new_validation_01_input_rules.sql added. No data is touched.
begin;
do $$
declare
  r record;
begin
  for r in select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid
           where t.tgname = 'new_zzz_validate_input' and not t.tgisinternal
  loop
    execute format('drop trigger new_zzz_validate_input on public.%I', r.relname);
  end loop;
end;
$$;
drop function if exists public.new_validate_input();
commit;
