-- MA INTI PACHALLU · Manufacturer <-> Shop Owner business commerce · part 3: payment RPCs (service role only),
-- request lifecycle gates + chat/audit sync. Payment success is written ONLY by new_shopbiz_payment_mark_paid, which the
-- new-shop-payments Edge Function calls after verifying the Razorpay signature AND the captured payment on Razorpay's side.

-- ---------------------------------------------------------------- payment RPCs
create or replace function public.new_shopbiz_payment_open(p_quotation_id uuid, p_shop_owner_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.new_shopbiz_quotations%rowtype; r public.new_shop_requests%rowtype; pr public.new_shopbiz_payment_requests%rowtype; np public.new_shopbiz_payment_requests%rowtype; v_msg text;
begin
  select * into q from public.new_shopbiz_quotations where id = p_quotation_id and shop_owner_id = p_shop_owner_id;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status <> 'ACCEPTED' then raise exception 'Only an accepted quotation can be paid.' using errcode = 'P0001'; end if;
  select * into r from public.new_shop_requests where id = q.shop_request_id for update;
  select * into pr from public.new_shopbiz_payment_requests where quotation_id = q.id and status not in ('PAYMENT_EXPIRED', 'PAYMENT_REFUNDED') for update;
  if found then
    if pr.status = 'PAYMENT_PAID_VERIFIED' then return jsonb_build_object('state', 'paid', 'row', to_jsonb(pr)); end if;
    if pr.status = 'PAYMENT_REFUND_PENDING' then raise exception 'A refund is pending for this payment.' using errcode = 'P0001'; end if;
    if r.status <> 'APPROVED' then raise exception 'This order is no longer awaiting payment (status %).', r.status using errcode = 'P0001'; end if;
    if pr.expires_at is not null and pr.expires_at < now() and pr.status <> 'PAYMENT_AUTHORIZED' then
      update public.new_shopbiz_payment_requests set status = 'PAYMENT_EXPIRED' where id = pr.id;
      insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source)
      values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, 'PAYMENT_EXPIRED', 'system');
    else
      return jsonb_build_object('state', 'reused', 'row', to_jsonb(pr));
    end if;
  else
    select * into pr from public.new_shopbiz_payment_requests where quotation_id = q.id order by created_at desc limit 1;
    if not found then raise exception 'No payment request exists for this quotation.' using errcode = 'P0001'; end if;
    if r.status <> 'APPROVED' then raise exception 'This order is no longer awaiting payment (status %).', r.status using errcode = 'P0001'; end if;
  end if;
  -- the previous request expired: open a fresh one for the same locked amount
  insert into public.new_shopbiz_payment_requests (quotation_id, quote_no, shop_request_id, request_no, conversation_id, shop_owner_id, manufacturer_user_id, shop_name, manufacturer_name,
    product_summary, total_kg, amount_inr, amount_paise, expires_at)
  values (pr.quotation_id, pr.quote_no, pr.shop_request_id, pr.request_no, pr.conversation_id, pr.shop_owner_id, pr.manufacturer_user_id, pr.shop_name, pr.manufacturer_name,
    pr.product_summary, pr.total_kg, pr.amount_inr, pr.amount_paise, now() + interval '7 days') returning * into np;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, payment_status, event_source)
  values (np.id, np.quotation_id, np.shop_request_id, np.conversation_id, np.amount_inr, np.amount_paise, 'PAYMENT_REQUEST_CREATED', 'renewed');
  v_msg := public.new_shopbiz_post_i(np.conversation_id, np.manufacturer_user_id, 'system', 'payment_request', 'Payment request ' || np.id || ' · Rs. ' || np.amount_inr, np.quotation_id, np.id,
    jsonb_build_object('event', 'payment_request_renewed'), null, 'shop_owner');
  update public.new_shopbiz_payment_requests set chat_message_id = v_msg where id = np.id;
  return jsonb_build_object('state', 'created', 'row', to_jsonb(np));
end; $$;

create or replace function public.new_shopbiz_payment_attach_order(p_payment_request_id text, p_razorpay_order_id text, p_mode text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.new_shopbiz_payment_requests%rowtype; v_was text;
begin
  select * into pr from public.new_shopbiz_payment_requests where id = p_payment_request_id for update;
  if not found then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if pr.status in ('PAYMENT_PAID_VERIFIED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_REFUNDED', 'PAYMENT_EXPIRED') then
    raise exception 'This payment request is %.', pr.status using errcode = 'P0001';
  end if;
  v_was := pr.status;
  update public.new_shopbiz_payment_requests set
    razorpay_order_id = coalesce(razorpay_order_id, p_razorpay_order_id),
    razorpay_mode = case when razorpay_order_id is null and p_mode in ('test', 'live') then p_mode else razorpay_mode end,
    status = case when status in ('PAYMENT_REQUEST_CREATED', 'PAYMENT_FAILED', 'PAYMENT_CANCELLED') then 'PAYMENT_INITIATED' else status end,
    failure_reason = case when status in ('PAYMENT_FAILED', 'PAYMENT_CANCELLED') then null else failure_reason end
  where id = pr.id returning * into pr;
  if pr.status = 'PAYMENT_INITIATED' and v_was <> 'PAYMENT_INITIATED' then
    insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source)
    values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, 'PAYMENT_INITIATED', 'shop_pay_now');
  end if;
  return to_jsonb(pr);
end; $$;

create or replace function public.new_shopbiz_payment_mark_paid(p_payment_request_id text, p_razorpay_order_id text, p_razorpay_payment_id text, p_amount_paise bigint, p_method text, p_source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.new_shopbiz_payment_requests%rowtype; r public.new_shop_requests%rowtype;
begin
  select * into pr from public.new_shopbiz_payment_requests where id = p_payment_request_id for update;
  if not found then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if pr.razorpay_order_id is distinct from p_razorpay_order_id then raise exception 'Razorpay order mismatch.' using errcode = 'P0001'; end if;
  if p_amount_paise is distinct from pr.amount_paise then raise exception 'Paid amount does not match the payment request.' using errcode = 'P0001'; end if;
  if coalesce(p_razorpay_payment_id, '') = '' then raise exception 'Razorpay payment id is required.' using errcode = '22023'; end if;
  if pr.status in ('PAYMENT_PAID_VERIFIED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_REFUNDED') then return to_jsonb(pr); end if;
  select * into r from public.new_shop_requests where id = pr.shop_request_id for update;
  if r.status <> 'APPROVED' then
    -- money was captured but the order is no longer open: never silently keep it; flag it for refund
    update public.new_shopbiz_payment_requests set status = 'PAYMENT_REFUND_PENDING', razorpay_payment_id = p_razorpay_payment_id, signature_verified = true, payment_method = nullif(p_method, ''),
      paid_at = now(), failure_reason = 'Payment captured after the order was closed (' || r.status || '). Refund required.' where id = pr.id returning * into pr;
    insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source, failure_reason, paid_at)
    values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, p_razorpay_payment_id, 'PAYMENT_REFUND_PENDING', p_source, pr.failure_reason, now());
    perform public.new_shopbiz_post_i(pr.conversation_id, pr.manufacturer_user_id, 'system', 'system', 'A payment of Rs. ' || pr.amount_inr || ' arrived after the order was closed. A refund is pending.', pr.quotation_id, pr.id, '{}'::jsonb, null, 'both');
    perform public.new_notify(pr.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Refund needed: ' || pr.request_no, 'Rs. ' || pr.amount_inr || ' was paid after the order closed. Refund it from the payment card.', 'alert-circle-outline',
      '/manufacturer/newShopChatConversation?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':REFUND_PENDING');
    perform public.new_notify(pr.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment will be refunded', 'Your payment of Rs. ' || pr.amount_inr || ' arrived after the order closed and will be refunded.', 'alert-circle-outline',
      '/shop-owner/newShopBusinessChat?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':REFUND_PENDING:S');
    return to_jsonb(pr);
  end if;
  update public.new_shopbiz_payment_requests set status = 'PAYMENT_PAID_VERIFIED', razorpay_payment_id = p_razorpay_payment_id, signature_verified = true, payment_method = nullif(p_method, ''),
    paid_at = now(), failure_reason = null where id = pr.id returning * into pr;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source, paid_at)
  values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, p_razorpay_payment_id, 'PAYMENT_PAID_VERIFIED', p_source, now());
  perform public.new_shopbiz_post_i(pr.conversation_id, pr.manufacturer_user_id, 'system', 'system', 'Payment of Rs. ' || pr.amount_inr || ' verified by Razorpay. The manufacturer can now pack and dispatch the order.', pr.quotation_id, pr.id,
    jsonb_build_object('event', 'payment_verified'), null, 'both');
  perform public.new_notify(pr.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Payment received: ' || pr.request_no, pr.shop_name || ' paid Rs. ' || pr.amount_inr || ' (verified). You can start packing.', 'cash-outline',
    '/manufacturer/newShopChatConversation?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':PAID');
  perform public.new_notify(pr.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment verified', 'Rs. ' || pr.amount_inr || ' received for ' || pr.request_no || '. The manufacturer will pack your order.', 'checkmark-circle-outline',
    '/shop-owner/newShopBusinessChat?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':PAID:S');
  insert into public.new_shopbiz_events (shop_request_id, conversation_id, quotation_id, payment_request_id, event_type, actor_user_id, actor_role, detail)
  values (pr.shop_request_id, pr.conversation_id, pr.quotation_id, pr.id, 'PAYMENT_VERIFIED', pr.shop_owner_id, 'system', jsonb_build_object('source', p_source, 'razorpayPaymentId', p_razorpay_payment_id));
  return to_jsonb(pr);
end; $$;

create or replace function public.new_shopbiz_payment_mark_state(p_payment_request_id text, p_status text, p_reason text, p_source text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.new_shopbiz_payment_requests%rowtype; v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if p_status not in ('PAYMENT_PENDING', 'PAYMENT_AUTHORIZED', 'PAYMENT_FAILED', 'PAYMENT_CANCELLED') then raise exception 'Unsupported payment state.' using errcode = '22023'; end if;
  select * into pr from public.new_shopbiz_payment_requests where id = p_payment_request_id for update;
  if not found then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if p_actor is not null and p_actor not in (pr.shop_owner_id, pr.manufacturer_user_id) then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if pr.status in ('PAYMENT_PAID_VERIFIED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_REFUNDED', 'PAYMENT_EXPIRED') or pr.status = p_status then return to_jsonb(pr); end if;
  update public.new_shopbiz_payment_requests set status = p_status, failure_reason = case when p_status in ('PAYMENT_FAILED', 'PAYMENT_CANCELLED') then v_reason else null end where id = pr.id returning * into pr;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source, failure_reason)
  values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, p_status, coalesce(p_source, 'system'), v_reason);
  if p_status = 'PAYMENT_FAILED' then
    perform public.new_shopbiz_post_i(pr.conversation_id, pr.manufacturer_user_id, 'system', 'system', 'Payment attempt for ' || pr.id || ' failed' || coalesce(': ' || v_reason, '') || '. The shop owner can retry.', pr.quotation_id, pr.id, '{}'::jsonb, null, 'both');
    perform public.new_notify(pr.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Payment failed: ' || pr.request_no, pr.shop_name || '''s payment attempt failed. They can retry.', 'alert-circle-outline',
      '/manufacturer/newShopChatConversation?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':FAILED:' || to_char(now(), 'YYYYMMDDHH24MISS'));
    perform public.new_notify(pr.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment failed', 'Your payment for ' || pr.request_no || ' did not go through. Tap Pay Now to try again.', 'alert-circle-outline',
      '/shop-owner/newShopBusinessChat?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':FAILED:S:' || to_char(now(), 'YYYYMMDDHH24MISS'));
  end if;
  return to_jsonb(pr);
end; $$;

create or replace function public.new_shopbiz_payment_refund_prepare(p_payment_request_id text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.new_shopbiz_payment_requests%rowtype;
begin
  select * into pr from public.new_shopbiz_payment_requests where id = p_payment_request_id;
  if not found or pr.manufacturer_user_id <> p_actor then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if pr.status <> 'PAYMENT_REFUND_PENDING' then raise exception 'This payment is not waiting for a refund (status %).', pr.status using errcode = 'P0001'; end if;
  if coalesce(pr.razorpay_payment_id, '') = '' then raise exception 'There is no captured Razorpay payment to refund.' using errcode = 'P0001'; end if;
  return to_jsonb(pr);
end; $$;

create or replace function public.new_shopbiz_payment_refund_done(p_payment_request_id text, p_razorpay_refund_id text, p_source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.new_shopbiz_payment_requests%rowtype;
begin
  select * into pr from public.new_shopbiz_payment_requests where id = p_payment_request_id for update;
  if not found then raise exception 'Payment request not found.' using errcode = 'P0002'; end if;
  if pr.status = 'PAYMENT_REFUNDED' then return to_jsonb(pr); end if;
  if pr.status <> 'PAYMENT_REFUND_PENDING' then raise exception 'This payment is not waiting for a refund.' using errcode = 'P0001'; end if;
  update public.new_shopbiz_payment_requests set status = 'PAYMENT_REFUNDED', refund_razorpay_id = p_razorpay_refund_id, refunded_at = now(), failure_reason = null where id = pr.id returning * into pr;
  insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source)
  values (pr.id, pr.quotation_id, pr.shop_request_id, pr.conversation_id, pr.amount_inr, pr.amount_paise, pr.razorpay_order_id, pr.razorpay_payment_id, 'PAYMENT_REFUNDED', coalesce(p_source, 'refund'));
  perform public.new_shopbiz_post_i(pr.conversation_id, pr.manufacturer_user_id, 'system', 'system', 'Rs. ' || pr.amount_inr || ' was refunded through Razorpay (refund ' || p_razorpay_refund_id || ').', pr.quotation_id, pr.id, '{}'::jsonb, null, 'both');
  perform public.new_notify(pr.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Refund processed', 'Rs. ' || pr.amount_inr || ' for ' || pr.request_no || ' was refunded.', 'cash-outline',
    '/shop-owner/newShopBusinessChat?id=' || pr.conversation_id, null, 'shoppay:' || pr.id || ':REFUNDED');
  return to_jsonb(pr);
end; $$;

revoke all on function public.new_shopbiz_payment_open(uuid, uuid), public.new_shopbiz_payment_attach_order(text, text, text),
  public.new_shopbiz_payment_mark_paid(text, text, text, bigint, text, text), public.new_shopbiz_payment_mark_state(text, text, text, text, uuid),
  public.new_shopbiz_payment_refund_prepare(text, uuid), public.new_shopbiz_payment_refund_done(text, text, text) from public, anon, authenticated;
grant execute on function public.new_shopbiz_payment_open(uuid, uuid), public.new_shopbiz_payment_attach_order(text, text, text),
  public.new_shopbiz_payment_mark_paid(text, text, text, bigint, text, text), public.new_shopbiz_payment_mark_state(text, text, text, text, uuid),
  public.new_shopbiz_payment_refund_prepare(text, uuid), public.new_shopbiz_payment_refund_done(text, text, text) to service_role;

-- ---------------------------------------------------------------- lifecycle gates on shop requests
-- 1. a quoted request can only become APPROVED through quotation acceptance (never by a direct manufacturer approval)
-- 2. packing and dispatch need a verified payment for the accepted quotation
create or replace function public.new_shopbiz_request_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.commerce_mode = 'QUOTED' and new.status is distinct from old.status then
    if new.status = 'APPROVED' and coalesce(current_setting('app.new_shopbiz_internal', true), '') <> 'on' then
      raise exception 'Stock is reserved when the shop owner accepts your quotation. Send a quotation from Business Chat.' using errcode = 'P0001';
    end if;
    if new.status in ('PREPARING', 'DISPATCHED') and not exists (
      select 1 from public.new_shopbiz_payment_requests p join public.new_shopbiz_quotations q on q.id = p.quotation_id
      where p.shop_request_id = new.id and p.status = 'PAYMENT_PAID_VERIFIED' and q.status = 'ACCEPTED') then
      raise exception 'Packing and dispatch can start only after the shop owner''s payment has been verified.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists new_shopbiz_request_gate_trg on public.new_shop_requests;
create trigger new_shopbiz_request_gate_trg before update of status on public.new_shop_requests
  for each row execute function public.new_shopbiz_request_gate();

-- a conversation exists for every new quoted request
create or replace function public.new_shopbiz_request_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.commerce_mode = 'QUOTED' then perform public.new_shopbiz_ensure_conversation_i(new.id); end if;
  return new;
end; $$;
drop trigger if exists new_shopbiz_request_after_insert_trg on public.new_shop_requests;
create trigger new_shopbiz_request_after_insert_trg after insert on public.new_shop_requests
  for each row execute function public.new_shopbiz_request_after_insert();

-- every status change is mirrored into the conversation; closing an order settles quotations and payments
create or replace function public.new_shopbiz_request_status_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_conv text; v_sender uuid := coalesce(auth.uid(), new.manufacturer_user_id); v_short boolean; v_text text; v_for text := 'both'; q record; p record;
begin
  if new.commerce_mode <> 'QUOTED' or new.status is not distinct from old.status then return new; end if;
  select id into v_conv from public.new_shopbiz_conversations where shop_request_id = new.id;
  if v_conv is null then v_conv := public.new_shopbiz_ensure_conversation_i(new.id); end if;

  if new.status = 'ACCEPTED' then v_text := 'The manufacturer acknowledged request ' || new.request_no || '.'; v_for := 'shop_owner';
  elsif new.status = 'REVISION_REQUESTED' then v_text := 'The manufacturer asked for a quantity revision: ' || coalesce(new.status_note, ''); v_for := 'shop_owner';
  elsif new.status = 'SUBMITTED' and old.status = 'REVISION_REQUESTED' then v_text := 'The shop owner accepted the revised quantities.'; v_for := 'manufacturer';
  elsif new.status = 'PREPARING' then v_text := 'Order ' || new.request_no || ' is being packed.'; v_for := 'shop_owner';
  elsif new.status = 'DISPATCHED' then
    v_text := 'Order ' || new.request_no || ' was dispatched via ' || coalesce(new.courier_partner, 'courier') || coalesce(' · tracking ' || new.tracking_reference, '') || '. Confirm the quantity when it arrives.'; v_for := 'shop_owner';
    select exists (select 1 from public.new_shop_request_items where request_id = new.id and (item_status = 'RELEASED' or (item_status = 'DISPATCHED' and packets_dispatched < packets_approved))) into v_short;
    if v_short then
      v_text := v_text || ' Part of the approved quantity was NOT dispatched; the manufacturer must settle the difference with the shop.';
      insert into public.new_shopbiz_events (shop_request_id, conversation_id, event_type, actor_user_id, actor_role, detail)
      values (new.id, v_conv, 'DISPATCH_SHORTFALL', auth.uid(), 'manufacturer', jsonb_build_object('note', 'Dispatched less than the paid quotation'));
    end if;
  elsif new.status in ('DELIVERED', 'FULFILLED') then
    v_text := case when new.has_discrepancy then 'The shop owner confirmed receipt with a discrepancy: ' || coalesce(new.status_note, '') else 'The shop owner confirmed receipt in full. Stock was added to the shop inventory.' end; v_for := 'manufacturer';
  elsif new.status in ('CANCELLED', 'REJECTED') then
    v_text := 'Request ' || new.request_no || ' was ' || lower(new.status) || coalesce(': ' || new.decision_reason, '.');
    for q in update public.new_shopbiz_quotations set status = 'WITHDRAWN', withdrawn_at = now(), withdraw_reason = 'Request ' || lower(new.status)
             where shop_request_id = new.id and status in ('DRAFT', 'SENT', 'VIEWED', 'REVISION_REQUESTED') returning id loop
      insert into public.new_shopbiz_events (shop_request_id, conversation_id, quotation_id, event_type, actor_role) values (new.id, v_conv, q.id, 'QUOTATION_WITHDRAWN', 'system');
    end loop;
    for p in select * from public.new_shopbiz_payment_requests where shop_request_id = new.id and status not in ('PAYMENT_EXPIRED', 'PAYMENT_REFUNDED', 'PAYMENT_REFUND_PENDING', 'PAYMENT_CANCELLED') for update loop
      if p.status = 'PAYMENT_PAID_VERIFIED' then
        update public.new_shopbiz_payment_requests set status = 'PAYMENT_REFUND_PENDING', failure_reason = 'Order ' || lower(new.status) || ' after payment. Refund required.' where id = p.id;
        insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source)
        values (p.id, p.quotation_id, p.shop_request_id, p.conversation_id, p.amount_inr, p.amount_paise, p.razorpay_order_id, p.razorpay_payment_id, 'PAYMENT_REFUND_PENDING', 'order_closed');
        v_text := v_text || ' The verified payment of Rs. ' || p.amount_inr || ' is now pending refund.';
        perform public.new_notify(p.manufacturer_user_id, 'manufacturer', 'SHOP_PAYMENT', 'Refund needed: ' || p.request_no, 'Rs. ' || p.amount_inr || ' was paid and the order is now ' || lower(new.status) || '. Refund it from the payment card.', 'alert-circle-outline',
          '/manufacturer/newShopChatConversation?id=' || p.conversation_id, null, 'shoppay:' || p.id || ':REFUND_PENDING');
        perform public.new_notify(p.shop_owner_id, 'shop_owner', 'SHOP_PAYMENT', 'Payment will be refunded', 'Order ' || p.request_no || ' was ' || lower(new.status) || '. Your payment of Rs. ' || p.amount_inr || ' will be refunded.', 'cash-outline',
          '/shop-owner/newShopBusinessChat?id=' || p.conversation_id, null, 'shoppay:' || p.id || ':REFUND_PENDING:S');
      else
        update public.new_shopbiz_payment_requests set status = 'PAYMENT_CANCELLED', failure_reason = 'Order ' || lower(new.status) where id = p.id;
        insert into public.new_shopbiz_payment_history (payment_request_id, quotation_id, shop_request_id, conversation_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source)
        values (p.id, p.quotation_id, p.shop_request_id, p.conversation_id, p.amount_inr, p.amount_paise, p.razorpay_order_id, 'PAYMENT_CANCELLED', 'order_closed');
      end if;
    end loop;
  end if;
  if v_text is not null then
    perform public.new_shopbiz_post_i(v_conv, v_sender, 'system', 'system', v_text, null, null, jsonb_build_object('event', 'request_' || lower(new.status)), null, v_for);
  end if;
  return new;
end; $$;
drop trigger if exists new_shopbiz_request_status_sync_trg on public.new_shop_requests;
create trigger new_shopbiz_request_status_sync_trg after update of status on public.new_shop_requests
  for each row execute function public.new_shopbiz_request_status_sync();
