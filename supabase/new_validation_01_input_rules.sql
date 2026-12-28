-- Server-side input rules for the tables the app writes to.
--
-- Applied to the live project on 2026-12-28 as migration new_validation_01_input_rules.
-- Additive only: one function and one trigger per table. No data is changed.
-- A value is checked only when a row is inserted or when that value changes,
-- so rows saved before these rules stay editable.
-- Rollback: new_validation_01_rollback.sql

begin;

create or replace function public.new_validate_input()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_arg text;
  v_col text;
  v_rule text;
  v_val text;
  v_label text;
  v_ok boolean;
begin
  foreach v_arg in array tg_argv loop
    v_col := split_part(v_arg, ':', 1);
    v_rule := split_part(v_arg, ':', 2);
    v_val := v_new ->> v_col;
    continue when v_val is null or v_val = '';
    continue when tg_op = 'UPDATE' and v_val is not distinct from (v_old ->> v_col);
    v_label := replace(v_col, '_', ' ');

    if v_rule = 'num' then
      -- numeric accepts 'NaN', and NaN > 0 is true, so range checks alone let it in.
      v_ok := v_val not in ('NaN', 'Infinity', '-Infinity');
    elsif v_rule = 'name' then
      v_ok := length(btrim(v_val)) between 1 and 120 and v_val !~ '<[A-Za-z!/][^>]*>';
    elsif v_rule = 'email' then
      v_ok := length(v_val) <= 254 and btrim(v_val) ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$';
    elsif v_rule = 'mobile' then
      v_ok := regexp_replace(v_val, '[[:space:]()-]', '', 'g') ~ '^(\+91|91|0)?[6-9][0-9]{9}$';
    elsif v_rule = 'phone' then
      v_ok := v_val ~ '^\+?[0-9[:space:]()-]{7,20}$';
    elsif v_rule = 'pin' then
      v_ok := btrim(v_val) ~ '^[1-9][0-9]{5}$';
    elsif v_rule = 'gstin' then
      v_ok := upper(btrim(v_val)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$';
    elsif v_rule = 'pan' then
      v_ok := upper(btrim(v_val)) ~ '^[A-Z]{5}[0-9]{4}[A-Z]$';
    elsif v_rule = 'fssai' then
      v_ok := btrim(v_val) ~ '^[0-9]{14}$';
    elsif v_rule = 'account' then
      v_ok := btrim(v_val) ~ '^[0-9]{9,18}$';
    elsif v_rule = 'isodate' then
      v_ok := v_val ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$';
      if v_ok then
        begin
          perform v_val::date;
        exception when others then
          v_ok := false;
        end;
      end if;
    elsif v_rule ~ '^len[0-9]+$' then
      v_ok := length(v_val) <= substr(v_rule, 4)::int;
    else
      raise exception 'Unknown input rule % on %', v_rule, tg_table_name;
    end if;

    if not v_ok then
      raise exception 'Invalid %', v_label using errcode = '23514', column = v_col, table = tg_table_name;
    end if;
  end loop;
  return new;
end;
$$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('customer_profiles', array['full_name:name','mobile:mobile','avatar_url:len1000']),
    ('manufacturer_profiles', array['full_name:name','company_name:name','contact_person_name:name','business_email:email',
      'mobile_number:mobile','alternate_mobile:mobile','gstin:gstin','pan_number:pan','fssai_number:fssai',
      'fssai_expiry_date:isodate','pin_code:pin','business_address:len500','manufacturing_unit_address:len500',
      'state:len120','district:len120','city:len120','designation:len120','business_reg_number:len120',
      'production_capacity:len500','shelf_life_standards:len2000','raw_material_sources:len2000','hygiene_certifications:len2000']),
    ('supplier_profiles', array['org_name:name','contact_person:name','email:email','mobile:mobile','gstin:gstin',
      'pan_number:pan','pin_code:pin','account_number:account','account_holder_name:name','bank_name:len120',
      'branch_name:len120','city:len120','district:len120','state:len120','fssai_or_reg_no:len120','description:len2000']),
    ('manufacturer_bank_details', array['account_holder_name:name','account_number:account','bank_name:len120','branch_name:len120']),
    ('new_supplier_godowns', array['contact_person:len120','contact_number:phone','postal_code:pin','address:len500',
      'city:len120','state:len120','godown_type:len120','registration_details:len500','storage_capacity_kg:num']),
    ('new_supplier_ingredients', array['postal_code:pin','description:len2000','custom_quality_specs:len2000','godown_address:len500',
      'city:len120','state:len120','total_quantity_kg:num','available_quantity_kg:num','reserved_quantity_kg:num',
      'sold_quantity_kg:num','price_per_kg:num','min_order_quantity_kg:num']),
    ('new_open_requests', array['specifications:len2000','additional_instructions:len2000','delivery_location:len500',
      'quality_grade:len200','required_quantity:num','maximum_expected_price:num']),
    ('new_open_request_offers', array['supplier_message:len2000','offered_quantity:num','offered_price:num']),
    ('new_business_messages', array['text:len4000','content:len4000']),
    ('new_business_chat_quotations', array['additional_requirements:len2000','delivery_commitment:len2000',
      'additional_terms:len2000','revision_note:len2000','required_quantity:num','expected_price:num',
      'quoted_price_per_unit:num','available_quantity:num','delivery_charge:num','other_charge:num']),
    ('new_manufacturer_requirements', array['additional_requirements:len2000','manufacturer_delivery_location:len500',
      'supplier_response_note:len2000','required_quantity_kg:num']),
    ('manufacturer_products', array['selling_price:num']),
    ('new_support_tickets', array['contact_phone:phone']),
    ('customer_complaints', array['product_name:len200','batch_ref:len120','category:len120'])
  ) as t(tbl, rules)
  loop
    execute format('drop trigger if exists new_zzz_validate_input on public.%I', r.tbl);
    execute format('create trigger new_zzz_validate_input before insert or update on public.%I for each row execute function public.new_validate_input(%s)',
      r.tbl, (select string_agg(quote_literal(x), ',') from unnest(r.rules) x));
  end loop;
end;
$$;

revoke all on function public.new_validate_input() from public, anon, authenticated;

commit;
