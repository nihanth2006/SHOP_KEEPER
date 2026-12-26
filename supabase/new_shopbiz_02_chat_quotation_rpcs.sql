-- MA INTI PACHALLU · Manufacturer <-> Shop Owner business commerce · part 2: chat + quotation RPCs.
-- Every function authenticates through auth.uid(); no function trusts a user id from the client.

-- ---------------------------------------------------------------- internal helpers (not callable by clients)
create or replace function public.new_shopbiz_log_i(p_request uuid, p_conv text, p_quote uuid, p_pay text, p_type text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; v_role text;
begin
  select * into r from public.new_shop_requests where id = p_request;
  v_role := case when v_uid is null then 'system' when v_uid = r.manufacturer_user_id then 'manufacturer'
                 when v_uid = r.shop_owner_id then 'shop_owner' else 'system' end;
  insert into public.new_shopbiz_events (shop_request_id, conversation_id, quotation_id, payment_request_id, event_type, actor_user_id, actor_role, detail)
  values (p_request, p_conv, p_quote, p_pay, p_type, v_uid, v_role, coalesce(p_detail, '{}'::jsonb));
end; $$;

create or replace function public.new_shopbiz_post_i(
  p_conv text, p_sender uuid, p_role text, p_type text, p_content text,
  p_quotation uuid default null, p_payment text default null, p_metadata jsonb default '{}'::jsonb,
  p_att jsonb default null, p_unread_for text default null, p_generic_notify boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.new_shopbiz_conversations%rowtype; v_id text; v_preview text; v_for text; v_prev integer; v_target uuid; v_trole text; v_route text; v_from text;
begin
  select * into c from public.new_shopbiz_conversations where id = p_conv for update;
  if not found then raise exception 'Conversation not found.' using errcode = 'P0002'; end if;
  insert into public.new_shopbiz_messages (conversation_id, sender_id, sender_role, message_type, content, attachment_path, attachment_name,
    attachment_mime_type, attachment_size, quotation_id, payment_request_id, metadata)
  values (p_conv, p_sender, p_role, p_type, coalesce(p_content, ''), p_att ->> 'path', p_att ->> 'name', p_att ->> 'mimeType',
    nullif(p_att ->> 'size', '')::bigint, p_quotation, p_payment, coalesce(p_metadata, '{}'::jsonb))
  returning id into v_id;
  v_preview := left(case p_type
      when 'image' then 'Photo' || case when btrim(coalesce(p_content, '')) <> '' then ': ' || btrim(p_content) else '' end
      when 'pdf' then 'Document: ' || coalesce(p_att ->> 'name', 'attachment')
      else regexp_replace(coalesce(p_content, ''), '\s+', ' ', 'g') end, 140);
  v_for := coalesce(p_unread_for, case p_role when 'manufacturer' then 'shop_owner' when 'shop_owner' then 'manufacturer' else 'both' end);
  update public.new_shopbiz_conversations set last_message_id = v_id, last_message_preview = v_preview, last_message_at = now(), updated_at = now(),
    manufacturer_unread_count = manufacturer_unread_count + case when v_for in ('manufacturer', 'both') then 1 else 0 end,
    shop_unread_count = shop_unread_count + case when v_for in ('shop_owner', 'both') then 1 else 0 end
  where id = p_conv;
  if p_generic_notify and p_role in ('manufacturer', 'shop_owner') then
    if p_role = 'shop_owner' then v_target := c.manufacturer_user_id; v_trole := 'manufacturer'; v_prev := c.manufacturer_unread_count;
      v_route := '/manufacturer/newShopChatConversation?id=' || c.id; v_from := coalesce(nullif(c.shop_name, ''), 'A shop');
    else v_target := c.shop_owner_id; v_trole := 'shop_owner'; v_prev := c.shop_unread_count;
      v_route := '/shop-owner/newShopBusinessChat?id=' || c.id; v_from := coalesce(nullif(c.manufacturer_name, ''), 'The manufacturer');
    end if;
    if v_prev = 0 then
      perform public.new_notify(v_target, v_trole, 'SHOP_CHAT', 'New message from ' || v_from, left(v_preview, 120), 'chatbubble-ellipses-outline', v_route, null, 'shopchat:' || c.id || ':' || v_id);
    end if;
  end if;
  return v_id;
end; $$;

create or replace function public.new_shopbiz_ensure_conversation_i(p_request_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v text; r public.new_shop_requests%rowtype; sp public.new_shop_owner_profiles%rowtype; mi record; v_created boolean := false;
begin
  select id into v from public.new_shopbiz_conversations where shop_request_id = p_request_id;
  if found then return v; end if;
  select * into r from public.new_shop_requests where id = p_request_id;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  select * into sp from public.new_shop_owner_profiles where id = r.shop_owner_id;
  select * into mi from public.new_mfg_manufacturer_info_i(r.manufacturer_user_id);
  insert into public.new_shopbiz_conversations (shop_request_id, request_no, manufacturer_user_id, shop_owner_id, manufacturer_name, manufacturer_verified,
    shop_name, shop_code, shop_number, shop_owner_name, shop_location)
  values (r.id, r.request_no, r.manufacturer_user_id, r.shop_owner_id, coalesce(mi.company_name, r.manufacturer_name, 'Manufacturer'), coalesce(mi.approved, false),
    coalesce(sp.shop_name, r.shop_name), coalesce(sp.shop_owner_code, ''), coalesce(sp.shop_number, r.shop_number), coalesce(sp.owner_name, ''),
    btrim(coalesce(sp.city, '') || case when coalesce(sp.state, '') <> '' then ', ' || sp.state else '' end))
  on conflict (shop_request_id) do nothing returning id into v;
  if v is null then select id into v from public.new_shopbiz_conversations where shop_request_id = p_request_id; return v; end if;
  perform public.new_shopbiz_post_i(v, r.shop_owner_id, 'system', 'system',
    'Stock request ' || r.request_no || ' was submitted by ' || coalesce(sp.shop_name, r.shop_name) || '. Discuss quantities, packet sizes and pricing here; the manufacturer will send a quotation.',
    null, null, jsonb_build_object('event', 'request_submitted'), null, 'manufacturer', false);
  return v;
end; $$;

-- Expires quotations / payment requests whose validity has passed (lazy: runs whenever an inbox or conversation is opened).
create or replace function public.new_shopbiz_sweep_i() returns void
language plpgsql security definer set search_path = '' as $$
declare q record; p record;
begin
  for q in update public.new_shopbiz_quotations set status = 'EXPIRED', expired_at = now()
           where status in ('SENT', 'VIEWED') and valid_until is not null and valid_until < now() returning * loop
    perform public.new_shopbiz_post_i(q.conversation_id, q.manufacturer_user_id, 'system', 'system', 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') expired.', q.id, null, '{}'::jsonb, null, 'both');
    perform public.new_notify(q.shop_owner_id, 'shop_owner', 'SHOP_QUOTATION', 'Quotation ' || q.quote_no || ' expired', 'Ask the manufacturer for a fresh quotation.', 'time-outline', '/shop-owner/newShopBusinessChat?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':EXPIRED');
    perform public.new_notify(q.manufacturer_user_id, 'manufacturer', 'SHOP_QUOTATION', 'Quotation ' || q.quote_no || ' expired', 'The shop did not respond in time. You can send a new version.', 'time-outline', '/manufacturer/newShopChatConversation?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':EXPIRED:M');
    insert into public.new_shopbiz_events (shop_request_id, conversation_id, quotation_id, event_type, actor_role) values (q.shop_request_id, q.conversation_id, q.id, 'QUOTATION_EXPIRED', 'system');
  end loop;
  for p in update public.new_shopbiz_payment_requests set status = 'PAYMENT_EXPIRED'
           where status in ('PAYMENT_REQUEST_CREATED', 'PAYMENT_INITIATED', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'PAYMENT_CANCELLED') and expires_at is not null and expires_at < now() returning * loop
    insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source)
    values (p.id, p.quotation_id, p.shop_request_id, p.conversation_id, p.amount_inr, p.amount_paise, p.razorpay_order_id, 'PAYMENT_EXPIRED', 'system');
    perform public.new_shopbiz_post_i(p.conversation_id, p.manufacturer_user_id, 'system', 'system', 'Payment request ' || p.id || ' expired. The shop owner can open a fresh payment request.', p.quotation_id, p.id, '{}'::jsonb, null, 'both');
  end loop;
end; $$;

revoke all on function public.new_shopbiz_log_i(uuid, text, uuid, text, text, jsonb), public.new_shopbiz_post_i(text, uuid, text, text, text, uuid, text, jsonb, jsonb, text, boolean),
  public.new_shopbiz_ensure_conversation_i(uuid), public.new_shopbiz_sweep_i() from public, anon, authenticated;

-- ---------------------------------------------------------------- chat RPCs
create or replace function public.new_shopbiz_ensure_conversation(p_request_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and v_uid in (manufacturer_user_id, shop_owner_id);
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  return public.new_shopbiz_ensure_conversation_i(p_request_id);
end; $$;

create or replace function public.new_shopbiz_send_message(p_conversation_id text, p_text text default '', p_type text default 'text', p_attachment jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); c public.new_shopbiz_conversations%rowtype; v_role text; v_text text := btrim(coalesce(p_text, '')); v_id text; v_mime text; v_name text; v_size bigint; v_path text;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into c from public.new_shopbiz_conversations where id = p_conversation_id;
  if not found or v_uid not in (c.manufacturer_user_id, c.shop_owner_id) then raise exception 'Conversation not found.' using errcode = 'P0002'; end if;
  if c.conversation_status <> 'active' then raise exception 'This conversation is archived.' using errcode = 'P0001'; end if;
  v_role := case when v_uid = c.manufacturer_user_id then 'manufacturer' else 'shop_owner' end;
  if p_type not in ('text', 'image', 'pdf') then raise exception 'Unsupported message type.' using errcode = '22023'; end if;
  if p_type = 'text' then
    if length(v_text) < 1 then raise exception 'Type a message first.' using errcode = '22023'; end if;
    if length(v_text) > 4000 then raise exception 'Message is too long (4000 characters maximum).' using errcode = '22023'; end if;
  else
    if p_attachment is null then raise exception 'Attachment details are missing.' using errcode = '22023'; end if;
    v_path := p_attachment ->> 'path'; v_name := left(coalesce(p_attachment ->> 'name', 'attachment'), 180); v_mime := lower(coalesce(p_attachment ->> 'mimeType', ''));
    v_size := nullif(p_attachment ->> 'size', '')::bigint;
    if v_path is null or v_path not like (c.id || '/%') or v_path like '%..%' then raise exception 'Attachment does not belong to this conversation.' using errcode = '22023'; end if;
    if p_type = 'image' and v_mime not in ('image/jpeg', 'image/png', 'image/webp') then raise exception 'Only JPEG, PNG or WebP images are allowed.' using errcode = '22023'; end if;
    if p_type = 'pdf' and v_mime <> 'application/pdf' then raise exception 'Only PDF documents are allowed.' using errcode = '22023'; end if;
    if v_size is null or v_size <= 0 or v_size > 26214400 then raise exception 'Attachment must be smaller than 25 MB.' using errcode = '22023'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'business-chat-attachments' and o.name = v_path) then
      raise exception 'The uploaded file could not be found. Please attach it again.' using errcode = 'P0001';
    end if;
    p_attachment := jsonb_build_object('path', v_path, 'name', v_name, 'mimeType', v_mime, 'size', v_size);
  end if;
  v_id := public.new_shopbiz_post_i(c.id, v_uid, v_role, p_type, v_text, null, null, '{}'::jsonb, case when p_type = 'text' then null else p_attachment end, null, true);
  return jsonb_build_object('ok', true, 'messageId', v_id);
end; $$;

create or replace function public.new_shopbiz_mark_read(p_conversation_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); c public.new_shopbiz_conversations%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into c from public.new_shopbiz_conversations where id = p_conversation_id;
  if not found or v_uid not in (c.manufacturer_user_id, c.shop_owner_id) then raise exception 'Conversation not found.' using errcode = 'P0002'; end if;
  update public.new_shopbiz_messages set delivery_status = 'read', read_at = now()
    where conversation_id = c.id and sender_id <> v_uid and read_at is null;
  update public.new_shopbiz_conversations set
    manufacturer_unread_count = case when v_uid = c.manufacturer_user_id then 0 else manufacturer_unread_count end,
    shop_unread_count = case when v_uid = c.shop_owner_id then 0 else shop_unread_count end
  where id = c.id;
  return jsonb_build_object('ok', true);
end; $$;

-- ---------------------------------------------------------------- inbox (both roles) with quotation / payment / order status
create or replace function public.new_shopbiz_inbox() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_out jsonb;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  perform public.new_shopbiz_sweep_i();
  update public.new_shopbiz_messages m set delivery_status = 'delivered'
    from public.new_shopbiz_conversations c
    where m.conversation_id = c.id and v_uid in (c.manufacturer_user_id, c.shop_owner_id) and m.sender_id <> v_uid and m.delivery_status = 'sent';
  select coalesce(jsonb_agg(s.row order by s.sort desc), '[]'::jsonb) into v_out from (
    select coalesce(c.last_message_at, c.created_at) as sort, jsonb_build_object(
      'id', c.id, 'shop_request_id', r.id, 'request_no', r.request_no,
      'manufacturer_user_id', c.manufacturer_user_id, 'shop_owner_id', c.shop_owner_id,
      'manufacturer_name', coalesce(nullif(mi.company_name, ''), c.manufacturer_name), 'manufacturer_verified', coalesce(mi.approved, c.manufacturer_verified),
      'shop_name', coalesce(nullif(sp.shop_name, ''), c.shop_name), 'shop_code', coalesce(nullif(sp.shop_owner_code, ''), c.shop_code), 'shop_number', coalesce(nullif(sp.shop_number, ''), c.shop_number),
      'shop_owner_name', coalesce(nullif(sp.owner_name, ''), c.shop_owner_name),
      'shop_location', coalesce(nullif(btrim(coalesce(sp.city, '') || case when coalesce(sp.state, '') <> '' then ', ' || sp.state else '' end), ''), c.shop_location),
      'last_message_preview', c.last_message_preview, 'last_message_at', c.last_message_at, 'created_at', c.created_at,
      'unread_count', case when v_uid = c.manufacturer_user_id then c.manufacturer_unread_count else c.shop_unread_count end,
      'viewer_role', case when v_uid = c.manufacturer_user_id then 'manufacturer' else 'shop_owner' end,
      'order_status', r.status, 'commerce_mode', r.commerce_mode, 'total_amount', r.total_amount,
      'courier_partner', r.courier_partner, 'tracking_reference', r.tracking_reference, 'dispatched_at', r.dispatched_at, 'received_at', r.received_at, 'has_discrepancy', r.has_discrepancy,
      'quotation_id', lq.id, 'quote_no', lq.quote_no, 'quotation_version', lq.version_no, 'quotation_status', coalesce(lq.status, 'NONE'), 'quotation_amount', lq.final_payable,
      'payment_request_id', lp.id, 'payment_status', coalesce(lp.status, 'PAYMENT_NOT_CREATED'), 'payment_amount', lp.amount_inr, 'razorpay_order_id', lp.razorpay_order_id, 'paid_at', lp.paid_at
    ) as row
    from public.new_shopbiz_conversations c
    join public.new_shop_requests r on r.id = c.shop_request_id
    left join public.new_shop_owner_profiles sp on sp.id = c.shop_owner_id
    left join lateral (select * from public.new_mfg_manufacturer_info_i(c.manufacturer_user_id)) mi on true
    left join lateral (select q.id, q.quote_no, q.version_no, q.status, q.final_payable from public.new_shopbiz_quotations q
        where q.shop_request_id = r.id and (q.status <> 'DRAFT' or q.manufacturer_user_id = v_uid) order by q.created_at desc limit 1) lq on true
    left join lateral (select p.id, p.status, p.amount_inr, p.razorpay_order_id, p.paid_at from public.new_shopbiz_payment_requests p
        where p.shop_request_id = r.id order by p.created_at desc limit 1) lp on true
    where v_uid in (c.manufacturer_user_id, c.shop_owner_id)
  ) s;
  return v_out;
end; $$;

-- ---------------------------------------------------------------- conversation detail: request, items, every quotation version, payments, audit trail
create or replace function public.new_shopbiz_conversation_detail(p_conversation_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); c public.new_shopbiz_conversations%rowtype; r public.new_shop_requests%rowtype; v_role text; v_mfg boolean;
  sp public.new_shop_owner_profiles%rowtype; mi record;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into c from public.new_shopbiz_conversations where id = p_conversation_id;
  if not found or v_uid not in (c.manufacturer_user_id, c.shop_owner_id) then raise exception 'Conversation not found.' using errcode = 'P0002'; end if;
  perform public.new_shopbiz_sweep_i();
  v_mfg := v_uid = c.manufacturer_user_id; v_role := case when v_mfg then 'manufacturer' else 'shop_owner' end;
  select * into r from public.new_shop_requests where id = c.shop_request_id;
  select * into sp from public.new_shop_owner_profiles where id = c.shop_owner_id;
  select * into mi from public.new_mfg_manufacturer_info_i(c.manufacturer_user_id);
  return jsonb_build_object(
    'viewer_role', v_role,
    'conversation', to_jsonb(c) || jsonb_build_object('manufacturer_name', coalesce(nullif(mi.company_name, ''), c.manufacturer_name), 'manufacturer_verified', coalesce(mi.approved, c.manufacturer_verified),
        'shop_name', coalesce(nullif(sp.shop_name, ''), c.shop_name), 'shop_code', coalesce(nullif(sp.shop_owner_code, ''), c.shop_code), 'shop_owner_name', coalesce(nullif(sp.owner_name, ''), c.shop_owner_name)),
    'request', to_jsonb(r) - 'idempotency_key',
    'items', (select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object('batch_id', l.batch_id, 'expiry_date', l.expiry_date) order by i.created_at, i.id), '[]'::jsonb)
              from public.new_shop_request_items i left join public.new_outlet_stock_listings l on l.id = i.listing_id where i.request_id = r.id),
    'quotations', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('items',
                     (select coalesce(jsonb_agg(to_jsonb(qi) order by qi.product_name, qi.packet_grams), '[]'::jsonb) from public.new_shopbiz_quotation_items qi where qi.quotation_id = q.id))
                   order by q.created_at), '[]'::jsonb)
                   from public.new_shopbiz_quotations q where q.shop_request_id = r.id and (v_mfg or q.status <> 'DRAFT')),
    'payment_requests', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at), '[]'::jsonb) from public.new_shopbiz_payment_requests p where p.shop_request_id = r.id),
    'payment_history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at), '[]'::jsonb) from public.new_shopbiz_payment_history h where h.shop_request_id = r.id),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at, e.id), '[]'::jsonb)
               from (select id, event_type, actor_role, detail, created_at, quotation_id, payment_request_id from public.new_shopbiz_events where shop_request_id = r.id
                     union all select null::bigint, event_type, actor_role, jsonb_build_object('from', from_status, 'to', to_status, 'note', note), created_at, null::uuid, null::text
                       from public.new_shop_request_events where request_id = r.id) e),
    'shop', jsonb_build_object('shop_code', coalesce(sp.shop_owner_code, c.shop_code), 'shop_number', coalesce(sp.shop_number, c.shop_number), 'city', sp.city, 'state', sp.state,
        'address', sp.address, 'phone', case when v_mfg then sp.phone else null end, 'gst_number', case when v_mfg then sp.gst_number else null end)
  );
end; $$;

-- ---------------------------------------------------------------- quotation: create / revise / send
create or replace function public.new_shopbiz_quote_save(
  p_request_id uuid, p_lines jsonb,
  p_delivery_charge numeric default 0, p_discount numeric default 0, p_tax_percent numeric default 0,
  p_expected_dispatch date default null, p_expected_delivery date default null, p_validity_days integer default 7,
  p_terms text default null, p_notes text default null, p_send boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); r public.new_shop_requests%rowtype; v_conv text; prev public.new_shopbiz_quotations%rowtype; qid uuid;
  v_fam text; v_ver integer; e jsonb; i public.new_shop_request_items%rowtype; l public.new_outlet_stock_listings%rowtype;
  v_packets integer; v_price numeric; v_kg numeric(12,3); v_line numeric(14,2); v_sub numeric(14,2) := 0; v_totkg numeric(12,3) := 0;
  v_disc numeric(14,2); v_tax numeric(14,2); v_final numeric(14,2); v_del numeric(14,2); v_n integer := 0; v_is_rev boolean := false; v_ids text[] := '{}'; v_rid text;
  v_row public.new_shopbiz_quotations%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if not public.is_approved_manufacturer() then raise exception 'Only approved manufacturers can issue quotations.' using errcode = '42501'; end if;
  select * into r from public.new_shop_requests where id = p_request_id and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if r.commerce_mode <> 'QUOTED' then raise exception 'This request was created before quotations existed and follows the direct approval flow.' using errcode = 'P0001'; end if;
  if r.status not in ('SUBMITTED', 'ACCEPTED') then raise exception 'A quotation can be prepared only while the request is open (current status %).', r.status using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one pickle line to the quotation.' using errcode = '22023'; end if;
  v_del := round(coalesce(p_delivery_charge, 0), 2); v_disc := round(coalesce(p_discount, 0), 2);
  if v_del < 0 or v_del > 1000000 then raise exception 'Delivery charge must be between 0 and 10,00,000.' using errcode = '22023'; end if;
  if v_disc < 0 then raise exception 'Discount cannot be negative.' using errcode = '22023'; end if;
  if coalesce(p_tax_percent, 0) < 0 or coalesce(p_tax_percent, 0) > 28 then raise exception 'Tax percentage must be between 0 and 28.' using errcode = '22023'; end if;
  if coalesce(p_validity_days, 7) < 1 or coalesce(p_validity_days, 7) > 30 then raise exception 'Quotation validity must be 1 to 30 days.' using errcode = '22023'; end if;
  if p_expected_dispatch is not null and p_expected_dispatch < current_date then raise exception 'Expected dispatch date cannot be in the past.' using errcode = '22023'; end if;
  if p_expected_delivery is not null and p_expected_delivery < coalesce(p_expected_dispatch, current_date) then raise exception 'Expected delivery cannot be before dispatch.' using errcode = '22023'; end if;
  if length(coalesce(p_terms, '')) > 1500 or length(coalesce(p_notes, '')) > 1500 then raise exception 'Terms and notes are limited to 1500 characters each.' using errcode = '22023'; end if;

  -- validate every line against the request and compute totals on the server (client amounts are never trusted)
  for e in select * from jsonb_array_elements(p_lines) loop
    v_rid := e ->> 'requestItemId';
    if v_rid is null then raise exception 'Every quotation line needs a request item.' using errcode = '22023'; end if;
    if v_rid = any (v_ids) then raise exception 'A request line appears twice in the quotation.' using errcode = '22023'; end if;
    v_ids := v_ids || v_rid;
    select * into i from public.new_shop_request_items where id = v_rid::uuid and request_id = r.id;
    if not found then raise exception 'A quotation line does not belong to this request.' using errcode = '22023'; end if;
    v_packets := coalesce((e ->> 'packets')::integer, 0);
    if v_packets < 0 or v_packets > i.packets_requested then raise exception 'Quoted packets for % (% g) must be between 0 and the requested %.', i.product_name, i.packet_grams, i.packets_requested using errcode = '22023'; end if;
    if v_packets = 0 then continue; end if;
    v_price := coalesce(nullif(e ->> 'pricePerKg', '')::numeric, i.price_per_kg);
    if v_price <= 0 or v_price > 100000 then raise exception 'Enter a valid wholesale price per kg for %.', i.product_name using errcode = '22023'; end if;
    v_kg := round(v_packets * i.packet_grams / 1000.0, 3); v_line := round(v_kg * round(v_price, 2), 2);
    v_sub := v_sub + v_line; v_totkg := v_totkg + v_kg; v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Quote at least one packet.' using errcode = '22023'; end if;
  if v_disc > v_sub then raise exception 'Discount cannot exceed the items subtotal.' using errcode = '22023'; end if;
  v_tax := round((v_sub - v_disc) * coalesce(p_tax_percent, 0) / 100.0, 2);
  v_final := v_sub - v_disc + v_tax + v_del;
  if v_final < 1 then raise exception 'The final payable amount must be at least Rs. 1.' using errcode = '22023'; end if;

  v_conv := public.new_shopbiz_ensure_conversation_i(r.id);
  select * into prev from public.new_shopbiz_quotations where shop_request_id = r.id and status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') for update;
  if found and prev.status = 'DRAFT' then
    qid := prev.id; v_fam := prev.quote_no; v_ver := prev.version_no;
    delete from public.new_shopbiz_quotation_items where quotation_id = qid;
    update public.new_shopbiz_quotations set subtotal = v_sub, discount_amount = v_disc, tax_percent = coalesce(p_tax_percent, 0), tax_amount = v_tax, delivery_charge = v_del,
      final_payable = v_final, total_kg = v_totkg, expected_dispatch_date = p_expected_dispatch, expected_delivery_date = p_expected_delivery,
      validity_days = coalesce(p_validity_days, 7), terms = nullif(btrim(coalesce(p_terms, '')), ''), notes = nullif(btrim(coalesce(p_notes, '')), '') where id = qid;
  else
    if found then v_is_rev := true; end if;
    select quote_no, max(version_no) into v_fam, v_ver from public.new_shopbiz_quotations where shop_request_id = r.id group by quote_no order by max(version_no) desc limit 1;
    if v_fam is null then
      v_fam := 'SQ-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.new_shopbiz_quote_seq')::text, 5, '0'); v_ver := 1;
    else v_ver := v_ver + 1; end if;
    if v_is_rev then update public.new_shopbiz_quotations set status = 'REVISED' where id = prev.id; end if;
    insert into public.new_shopbiz_quotations (quote_no, version_no, shop_request_id, conversation_id, manufacturer_user_id, shop_owner_id, status, subtotal, discount_amount,
      tax_percent, tax_amount, delivery_charge, final_payable, total_kg, expected_dispatch_date, expected_delivery_date, validity_days, terms, notes, supersedes_id)
    values (v_fam, v_ver, r.id, v_conv, r.manufacturer_user_id, r.shop_owner_id, 'DRAFT', v_sub, v_disc, coalesce(p_tax_percent, 0), v_tax, v_del, v_final, v_totkg,
      p_expected_dispatch, p_expected_delivery, coalesce(p_validity_days, 7), nullif(btrim(coalesce(p_terms, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''), case when v_is_rev then prev.id else null end)
    returning id into qid;
  end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    v_packets := coalesce((e ->> 'packets')::integer, 0);
    if v_packets = 0 then continue; end if;
    select * into i from public.new_shop_request_items where id = (e ->> 'requestItemId')::uuid and request_id = r.id;
    select * into l from public.new_outlet_stock_listings where id = i.listing_id;
    v_price := round(coalesce(nullif(e ->> 'pricePerKg', '')::numeric, i.price_per_kg), 2);
    v_kg := round(v_packets * i.packet_grams / 1000.0, 3);
    insert into public.new_shopbiz_quotation_items (quotation_id, request_item_id, listing_id, product_id, product_name, batch_code, batch_id, packet_grams, packets, unit_price_per_kg, quantity_kg, line_subtotal)
    values (qid, i.id, i.listing_id, i.product_id, i.product_name, i.batch_code, l.batch_id, i.packet_grams, v_packets, v_price, v_kg, round(v_kg * v_price, 2));
  end loop;

  if coalesce(p_send, true) then
    update public.new_shopbiz_quotations set status = 'SENT', sent_at = now(), valid_until = now() + make_interval(days => coalesce(p_validity_days, 7)) where id = qid;
    perform public.new_shopbiz_post_i(v_conv, v_uid, 'manufacturer', 'quotation', 'Quotation ' || v_fam || ' (v' || v_ver || ') · Rs. ' || v_final, qid, null,
      jsonb_build_object('event', case when v_ver > 1 then 'quotation_revised' else 'quotation_sent' end), null, null, false);
    perform public.new_notify(r.shop_owner_id, 'shop_owner', 'SHOP_QUOTATION', case when v_ver > 1 then 'Quotation revised: ' || v_fam else 'Quotation received: ' || v_fam end,
      'Request ' || r.request_no || ' · payable Rs. ' || v_final || ' · open it in Business Chat to accept, revise or reject.', 'document-text-outline',
      '/shop-owner/newShopBusinessChat?id=' || v_conv, null, 'shopquote:' || qid || ':SENT');
    perform public.new_shopbiz_log_i(r.id, v_conv, qid, null, case when v_ver > 1 then 'QUOTATION_REVISED' else 'QUOTATION_SENT' end,
      jsonb_build_object('quoteNo', v_fam, 'version', v_ver, 'finalPayable', v_final));
  else
    perform public.new_shopbiz_log_i(r.id, v_conv, qid, null, 'QUOTATION_DRAFT_SAVED', jsonb_build_object('quoteNo', v_fam, 'version', v_ver, 'finalPayable', v_final));
  end if;
  select * into v_row from public.new_shopbiz_quotations where id = qid;
  return jsonb_build_object('ok', true, 'quotationId', qid, 'quoteNo', v_fam, 'version', v_ver, 'status', v_row.status, 'finalPayable', v_final, 'subtotal', v_sub, 'tax', v_tax);
end; $$;

create or replace function public.new_shopbiz_quote_withdraw(p_quotation_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); q public.new_shopbiz_quotations%rowtype; r public.new_shop_requests%rowtype; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and manufacturer_user_id = v_uid for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status = 'ACCEPTED' then raise exception 'An accepted quotation cannot be withdrawn. Cancel the order instead.' using errcode = 'P0001'; end if;
  if q.status not in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') then raise exception 'This quotation can no longer be withdrawn (%).', q.status using errcode = 'P0001'; end if;
  select * into r from public.new_shop_requests where id = q.shop_request_id;
  update public.new_shopbiz_quotations set status = 'WITHDRAWN', withdrawn_at = now(), withdraw_reason = v_reason where id = q.id;
  if q.status <> 'DRAFT' then
    perform public.new_shopbiz_post_i(q.conversation_id, v_uid, 'system', 'system', 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') was withdrawn by the manufacturer.' || coalesce(' Reason: ' || v_reason, ''), q.id, null, '{}'::jsonb, null, 'shop_owner');
    perform public.new_notify(q.shop_owner_id, 'shop_owner', 'SHOP_QUOTATION', 'Quotation withdrawn: ' || q.quote_no, coalesce(v_reason, 'The manufacturer withdrew this quotation.'), 'close-circle-outline',
      '/shop-owner/newShopBusinessChat?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':WITHDRAWN');
  end if;
  perform public.new_shopbiz_log_i(q.shop_request_id, q.conversation_id, q.id, null, 'QUOTATION_WITHDRAWN', jsonb_build_object('reason', v_reason));
  return jsonb_build_object('ok', true, 'status', 'WITHDRAWN');
end; $$;

-- ---------------------------------------------------------------- shop owner responses
create or replace function public.new_shopbiz_quote_viewed(p_quotation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); q public.new_shopbiz_quotations%rowtype;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status = 'SENT' then
    update public.new_shopbiz_quotations set status = 'VIEWED', viewed_at = now() where id = q.id;
    perform public.new_shopbiz_log_i(q.shop_request_id, q.conversation_id, q.id, null, 'QUOTATION_VIEWED', '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.new_shopbiz_quote_request_revision(p_quotation_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); q public.new_shopbiz_quotations%rowtype; v_note text := btrim(coalesce(p_note, ''));
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status not in ('SENT', 'VIEWED') then raise exception 'You can request a revision only on a quotation that is waiting for your answer (status %).', q.status using errcode = 'P0001'; end if;
  if length(v_note) < 3 then raise exception 'Tell the manufacturer what should change (price, quantity, delivery...).' using errcode = '22023'; end if;
  update public.new_shopbiz_quotations set status = 'REVISION_REQUESTED', revision_note = left(v_note, 500) where id = q.id;
  perform public.new_shopbiz_post_i(q.conversation_id, v_uid, 'shop_owner', 'system', 'Revision requested for ' || q.quote_no || ' (v' || q.version_no || '): ' || left(v_note, 500), q.id, null, jsonb_build_object('event', 'revision_requested'), null, 'manufacturer');
  perform public.new_notify(q.manufacturer_user_id, 'manufacturer', 'SHOP_QUOTATION', 'Revision requested: ' || q.quote_no, left(v_note, 140), 'create-outline',
    '/manufacturer/newShopChatConversation?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':REVISION');
  perform public.new_shopbiz_log_i(q.shop_request_id, q.conversation_id, q.id, null, 'QUOTATION_REVISION_REQUESTED', jsonb_build_object('note', left(v_note, 500)));
  return jsonb_build_object('ok', true, 'status', 'REVISION_REQUESTED');
end; $$;

create or replace function public.new_shopbiz_quote_reject(p_quotation_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); q public.new_shopbiz_quotations%rowtype; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status not in ('SENT', 'VIEWED', 'REVISION_REQUESTED') then raise exception 'This quotation can no longer be rejected (status %).', q.status using errcode = 'P0001'; end if;
  if length(v_reason) < 3 then raise exception 'Please give a reason for rejecting the quotation.' using errcode = '22023'; end if;
  update public.new_shopbiz_quotations set status = 'REJECTED', rejected_at = now(), reject_reason = left(v_reason, 500) where id = q.id;
  perform public.new_shopbiz_post_i(q.conversation_id, v_uid, 'shop_owner', 'system', 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') was rejected: ' || left(v_reason, 500), q.id, null, jsonb_build_object('event', 'quotation_rejected'), null, 'manufacturer');
  perform public.new_notify(q.manufacturer_user_id, 'manufacturer', 'SHOP_QUOTATION', 'Quotation rejected: ' || q.quote_no, left(v_reason, 140), 'close-circle-outline',
    '/manufacturer/newShopChatConversation?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':REJECTED');
  perform public.new_shopbiz_log_i(q.shop_request_id, q.conversation_id, q.id, null, 'QUOTATION_REJECTED', jsonb_build_object('reason', left(v_reason, 500)));
  return jsonb_build_object('ok', true, 'status', 'REJECTED');
end; $$;

-- Accepting a quotation: locks its terms, reserves the stock at the quoted quantities / prices (same allocation rules as the
-- manufacturer approval), and opens the payment request for the exact final payable amount. One transaction, idempotent.
create or replace function public.new_shopbiz_quote_accept(p_quotation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); q public.new_shopbiz_quotations%rowtype; r public.new_shop_requests%rowtype; i public.new_shop_request_items%rowtype;
  qi public.new_shopbiz_quotation_items%rowtype; l public.new_outlet_stock_listings%rowtype; pr public.new_shopbiz_payment_requests%rowtype; sp public.new_shop_owner_profiles%rowtype;
  v_kg numeric(12,3); v_line numeric(14,2); v_goods numeric(14,2) := 0; v_summary text; v_mname text; v_msg text; v_any boolean := false;
begin
  if v_uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status = 'ACCEPTED' then
    select * into pr from public.new_shopbiz_payment_requests where quotation_id = q.id order by created_at desc limit 1;
    return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'ACCEPTED', 'paymentRequestId', pr.id);
  end if;
  if q.status not in ('SENT', 'VIEWED') then raise exception 'This quotation cannot be accepted (status %).', q.status using errcode = 'P0001'; end if;
  if q.valid_until is not null and q.valid_until < now() then
    update public.new_shopbiz_quotations set status = 'EXPIRED', expired_at = now() where id = q.id;
    return jsonb_build_object('ok', false, 'code', 'EXPIRED', 'error', 'This quotation has expired. Ask the manufacturer for a fresh one.');
  end if;
  select * into r from public.new_shop_requests where id = q.shop_request_id and shop_owner_id = v_uid for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if r.status not in ('SUBMITTED', 'ACCEPTED') then raise exception 'This request is no longer open (status %).', r.status using errcode = 'P0001'; end if;

  -- reserve stock at the QUOTED packets; request lines that are not on the quotation are rejected
  for i in select * from public.new_shop_request_items where request_id = r.id order by listing_id, id for update loop
    select * into qi from public.new_shopbiz_quotation_items where quotation_id = q.id and request_item_id = i.id;
    if not found then
      update public.new_shop_request_items set item_status = 'REJECTED', packets_approved = 0, line_amount = 0 where id = i.id;
      continue;
    end if;
    select * into l from public.new_outlet_stock_listings where id = i.listing_id for update;
    if l.status <> 'ACTIVE' or l.expiry_date <= current_date then raise exception '% is no longer available for outlets. Ask the manufacturer to revise the quotation.', l.product_name using errcode = 'P0001'; end if;
    if not exists (select 1 from public.new_finished_batch_stock where id = l.finished_stock_id and status = 'ELIGIBLE') then
      raise exception '% is no longer quality-approved. Ask the manufacturer to revise the quotation.', l.product_name using errcode = 'P0001';
    end if;
    v_kg := qi.quantity_kg;
    if v_kg > l.remaining_kg then raise exception 'Only % kg of % is left; the quotation needs % kg. Ask the manufacturer to revise it.', l.remaining_kg, l.product_name, v_kg using errcode = 'P0001'; end if;
    update public.new_outlet_stock_listings set remaining_kg = remaining_kg - v_kg where id = l.id returning * into l;
    insert into public.new_outlet_stock_ledger (manufacturer_user_id, listing_id, request_id, entry_type, kg, remaining_after, note, actor_user_id)
    values (r.manufacturer_user_id, l.id, r.id, 'ALLOCATED', v_kg, l.remaining_kg, 'Allocated to ' || r.request_no || ' on acceptance of ' || q.quote_no || ' (' || qi.packets || ' x ' || i.packet_grams || ' g)', v_uid);
    v_line := qi.line_subtotal; v_goods := v_goods + v_line; v_any := true;
    update public.new_shop_request_items set packets_approved = qi.packets, line_amount = v_line, price_per_kg = qi.unit_price_per_kg, item_status = 'APPROVED' where id = i.id;
  end loop;
  if not v_any then raise exception 'The quotation has no quoted lines.' using errcode = 'P0001'; end if;

  perform set_config('app.new_shopbiz_internal', 'on', true);
  update public.new_shop_requests set status = 'APPROVED', total_amount = v_goods, reviewed_at = coalesce(reviewed_at, now()), updated_at = now(),
    decision_reason = 'Quotation ' || q.quote_no || ' accepted', status_note = 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') accepted by the shop owner' where id = r.id;
  perform set_config('app.new_shopbiz_internal', '', true);

  update public.new_shopbiz_quotations set status = 'ACCEPTED', accepted_at = now(), accepted_by = v_uid where id = q.id;
  select * into sp from public.new_shop_owner_profiles where id = v_uid;
  select company_name into v_mname from public.new_mfg_manufacturer_info_i(r.manufacturer_user_id);
  select string_agg(product_name || ' ' || packets || ' x ' || packet_grams || ' g', ', ' order by product_name, packet_grams) into v_summary from public.new_shopbiz_quotation_items where quotation_id = q.id;
  insert into public.new_shopbiz_payment_requests (quotation_id, quote_no, shop_request_id, request_no, conversation_id, shop_owner_id, manufacturer_user_id, shop_name, manufacturer_name,
    product_summary, total_kg, amount_inr, amount_paise, expires_at)
  values (q.id, q.quote_no, r.id, r.request_no, q.conversation_id, v_uid, r.manufacturer_user_id, coalesce(sp.shop_name, r.shop_name), coalesce(v_mname, r.manufacturer_name, 'Manufacturer'),
    left(coalesce(v_summary, ''), 400), q.total_kg, q.final_payable, round(q.final_payable * 100)::bigint, now() + interval '7 days')
  returning * into pr;

  perform public.new_shopbiz_post_i(q.conversation_id, v_uid, 'shop_owner', 'system', 'Quotation ' || q.quote_no || ' (v' || q.version_no || ') accepted. Terms are now locked.', q.id, null, jsonb_build_object('event', 'quotation_accepted'), null, 'manufacturer');
  v_msg := public.new_shopbiz_post_i(q.conversation_id, r.manufacturer_user_id, 'system', 'payment_request', 'Payment request ' || pr.id || ' · Rs. ' || pr.amount_inr, q.id, pr.id,
    jsonb_build_object('event', 'payment_request_created'), null, 'both');
  update public.new_shopbiz_payment_requests set chat_message_id = v_msg where id = pr.id;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, payment_status, event_source)
  values (pr.id, q.id, r.id, q.conversation_id, pr.amount_inr, pr.amount_paise, 'PAYMENT_REQUEST_CREATED', 'quotation_accept');
  perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SHOP_QUOTATION', 'Quotation accepted: ' || q.quote_no, coalesce(sp.shop_name, r.shop_name) || ' accepted · awaiting payment of Rs. ' || pr.amount_inr,
    'checkmark-circle-outline', '/manufacturer/newShopChatConversation?id=' || q.conversation_id, null, 'shopquote:' || q.id || ':ACCEPTED');
  perform public.new_notify(v_uid, 'shop_owner', 'SHOP_PAYMENT', 'Payment request received', 'Pay Rs. ' || pr.amount_inr || ' for quotation ' || q.quote_no || ' to start packing.', 'card-outline',
    '/shop-owner/newShopBusinessChat?id=' || q.conversation_id, null, 'shoppay:' || pr.id || ':CREATED');
  perform public.new_shopbiz_log_i(r.id, q.conversation_id, q.id, pr.id, 'QUOTATION_ACCEPTED', jsonb_build_object('quoteNo', q.quote_no, 'version', q.version_no, 'finalPayable', q.final_payable));
  return jsonb_build_object('ok', true, 'duplicate', false, 'status', 'ACCEPTED', 'paymentRequestId', pr.id, 'amount', pr.amount_inr);
end; $$;

-- client-callable functions: signed-in users only
do $$ declare f text; begin
  foreach f in array array[
    'new_shopbiz_ensure_conversation(uuid)', 'new_shopbiz_send_message(text,text,text,jsonb)', 'new_shopbiz_mark_read(text)', 'new_shopbiz_inbox()',
    'new_shopbiz_conversation_detail(text)',
    'new_shopbiz_quote_save(uuid,jsonb,numeric,numeric,numeric,date,date,integer,text,text,boolean)', 'new_shopbiz_quote_withdraw(uuid,text)',
    'new_shopbiz_quote_viewed(uuid)', 'new_shopbiz_quote_request_revision(uuid,text)', 'new_shopbiz_quote_reject(uuid,text)', 'new_shopbiz_quote_accept(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
