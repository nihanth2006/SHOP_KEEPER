-- Run on a LOCAL copy only, after new_validation_01_input_rules.sql. Everything is rolled back.
begin;
create temp table t_probe(full_name text, mobile text, gstin text, fssai_expiry_date text, price numeric, note text) on commit drop;
create trigger new_zzz_validate_input before insert or update on t_probe for each row
  execute function public.new_validate_input('full_name:name','mobile:mobile','gstin:gstin','fssai_expiry_date:isodate','price:num','note:len10');

create function pg_temp.rejects(q text) returns boolean language plpgsql as $$
begin
  execute q; return false;
exception when check_violation then return true;
end $$;

do $$
declare bad text;
begin
  foreach bad in array array[
    'insert into t_probe(full_name) values (''   '')',
    'insert into t_probe(full_name) values (''<script>x</script>'')',
    'insert into t_probe(full_name) values (repeat(''a'',121))',
    'insert into t_probe(mobile) values (''0000000000'')',
    'insert into t_probe(mobile) values (''98765abcde'')',
    'insert into t_probe(gstin) values (''NOTAGSTIN'')',
    'insert into t_probe(fssai_expiry_date) values (''2026-02-29'')',
    'insert into t_probe(price) values (''NaN'')',
    'insert into t_probe(note) values (repeat(''x'',11))']
  loop
    assert pg_temp.rejects(bad), 'accepted: ' || bad;
  end loop;

  insert into t_probe values ('K. లక్ష్మి', '+91 98765-43210', '37abcde1234f1z5', '2028-02-29', 249.50, 'ok');
  insert into t_probe default values;

  -- A value saved before the rules stays; editing another column still works, changing it to another bad value does not.
  alter table t_probe disable trigger new_zzz_validate_input;
  insert into t_probe(gstin, note) values ('OLDBADVALUE', 'legacy');
  alter table t_probe enable trigger new_zzz_validate_input;
  update t_probe set note = 'edited' where gstin = 'OLDBADVALUE';
  assert found, 'legacy row could not be edited';
  assert pg_temp.rejects('update t_probe set gstin = ''STILLBAD'' where gstin = ''OLDBADVALUE'''), 'bad change accepted';
  raise notice 'validation trigger tests passed';
end $$;
rollback;
