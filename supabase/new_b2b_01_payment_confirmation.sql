-- PicklePro · supplier-manufacturer payment confirmation (replaces new_b2b_payment_mark_paid; same signature and grants).
-- Called only by the new-b2b-payments Edge Function (service role) after Razorpay reports the payment as captured.
--  * the supplier and the manufacturer each get one explicit payment notification;
--  * a capture on an attempt recorded as FAILED/EXPIRED is applied even if a newer unpaid attempt is open (that one expires);
--  * a capture that cannot be applied (request cancelled/refunded, order cancelled, order already paid by another
--    request) is recorded once per Razorpay payment for refund review and never changes the order.
create or replace function public.new_b2b_payment_mark_paid(
  p_payment_request_id text, p_razorpay_order_id text, p_razorpay_payment_id text, p_amount_paise bigint,
  p_method text, p_source text, p_webhook_event_id text default null)
returns public.new_supplier_payment_requests
language plpgsql security definer set search_path to ''
as $function$
declare
  v_prev_int text; r public.new_supplier_payment_requests%rowtype; o public.new_supplier_payment_requests%rowtype;
  p public.new_purchase_orders%rowtype; v_po_id uuid; v_po text; v_why text;
begin
  v_prev_int := public.new_mfg_begin_internal();
  -- Lock the order before its request so that two captures for one order are applied one after the other.
  select purchase_order_id into v_po_id from public.new_supplier_payment_requests where id = p_payment_request_id;
  if not found then raise exception 'Payment request not found.'; end if;
  select * into p from public.new_purchase_orders where id = v_po_id for update;
  select * into r from public.new_supplier_payment_requests where id = p_payment_request_id for update;
  if r.razorpay_order_id <> p_razorpay_order_id then raise exception 'Razorpay order mismatch.'; end if;
  if p_amount_paise is distinct from r.amount_paise then raise exception 'Paid amount does not match the payment request.'; end if;
  if coalesce(p_razorpay_payment_id, '') = '' then raise exception 'Razorpay payment id is required.'; end if;
  if r.status = 'PAID' then perform public.new_mfg_end_internal(v_prev_int); return r; end if;

  v_why := case
    when r.status in ('CANCELLED','REFUNDED') then 'Captured after request was ' || r.status
    when p.status = 'CANCELLED' then 'Captured after the purchase order was CANCELLED'
    when exists (select 1 from public.new_supplier_payment_requests x
                 where x.purchase_order_id = r.purchase_order_id and x.id <> r.id and x.status = 'PAID')
      then 'Captured although the purchase order was already paid'
  end;
  if v_why is not null then
    if not exists (select 1 from public.new_supplier_payment_history h
                   where h.payment_request_id = r.id and h.razorpay_payment_id = p_razorpay_payment_id) then
      insert into public.new_supplier_payment_history (payment_request_id, purchase_order_id, conversation_id, supplier_user_id,
        manufacturer_user_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source,
        webhook_event_id, failure_reason)
      values (r.id, r.purchase_order_id, r.conversation_id, r.supplier_user_id, r.manufacturer_user_id, r.agreed_amount_inr,
        r.amount_paise, r.razorpay_order_id, p_razorpay_payment_id, 'PAID', p_source, p_webhook_event_id,
        v_why || ' — needs admin reconciliation');
      perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SUPPLIER_PAYMENT', 'Payment needs review: ' || p.po_number,
        'Rs. ' || r.agreed_amount_inr || ' (' || p_razorpay_payment_id || ') was captured but not applied to the order. Do not pay again.',
        'alert-circle-outline', '/manufacturer/newPurchaseOrders', null, 'b2bpay:' || p_razorpay_payment_id || ':REVIEW');
    end if;
    perform public.new_mfg_end_internal(v_prev_int); return r;
  end if;

  -- One live request per order: close any other unpaid attempt so that this verified payment can be recorded.
  for o in update public.new_supplier_payment_requests
      set status = 'EXPIRED', failure_reason = 'Order was paid by another attempt', updated_at = now()
      where purchase_order_id = r.purchase_order_id and id <> r.id and status in ('CREATED','PENDING','AUTHORIZED')
      returning * loop
    insert into public.new_supplier_payment_history (payment_request_id, purchase_order_id, conversation_id, supplier_user_id,
      manufacturer_user_id, amount_inr, amount_paise, razorpay_order_id, payment_status, event_source, failure_reason)
    values (o.id, o.purchase_order_id, o.conversation_id, o.supplier_user_id, o.manufacturer_user_id, o.agreed_amount_inr,
      o.amount_paise, o.razorpay_order_id, 'EXPIRED', 'system', o.failure_reason);
  end loop;

  update public.new_supplier_payment_requests
  set status = 'PAID', razorpay_payment_id = p_razorpay_payment_id, razorpay_signature_verified = true,
    payment_method = p_method, paid_at = now(), failure_reason = null, updated_at = now()
  where id = r.id returning * into r;
  perform set_config('app.new_po_note', 'Verified Razorpay payment ' || p_razorpay_payment_id, true);
  update public.new_purchase_orders
  set payment_status = 'PAID', paid_at = now(), status = 'CONFIRMED', confirmed_at = now(), payment_terms = 'PREPAID'
  where id = r.purchase_order_id and status = 'AWAITING_PAYMENT'
  returning po_number into v_po;
  insert into public.new_supplier_payment_history (payment_request_id, purchase_order_id, conversation_id, supplier_user_id,
    manufacturer_user_id, amount_inr, amount_paise, razorpay_order_id, razorpay_payment_id, payment_status, event_source,
    webhook_event_id, paid_at)
  values (r.id, r.purchase_order_id, r.conversation_id, r.supplier_user_id, r.manufacturer_user_id, r.agreed_amount_inr,
    r.amount_paise, r.razorpay_order_id, p_razorpay_payment_id, 'PAID', p_source, p_webhook_event_id, now());
  insert into public.new_business_messages (id, conversation_id, sender_id, sender_role, message_type, content, metadata)
  values ('x', r.conversation_id, r.manufacturer_user_id, 'system', 'system',
    'Payment of Rs. ' || r.agreed_amount_inr || ' verified by Razorpay.' || case when v_po is not null then ' Purchase order confirmed.' else '' end,
    jsonb_build_object('event', 'payment_verified', 'paymentRequestId', r.id, 'purchaseOrderId', r.purchase_order_id));
  perform public.new_notify(r.supplier_user_id, 'supplier', 'SUPPLIER_PAYMENT', 'Payment received: ' || p.po_number,
    r.manufacturer_name || ' paid Rs. ' || r.agreed_amount_inr || ' (verified by Razorpay).', 'cash-outline',
    '/supplier/order/' || r.purchase_order_id, null, 'b2bpay:' || r.id || ':PAID');
  perform public.new_notify(r.manufacturer_user_id, 'manufacturer', 'SUPPLIER_PAYMENT', 'Payment verified: ' || p.po_number,
    'Rs. ' || r.agreed_amount_inr || ' paid to ' || r.supplier_name || '.', 'checkmark-circle-outline',
    '/manufacturer/newPurchaseOrders', null, 'b2bpay:' || r.id || ':PAID');
  perform public.new_mfg_end_internal(v_prev_int); return r;
end; $function$;

revoke all on function public.new_b2b_payment_mark_paid(text, text, text, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.new_b2b_payment_mark_paid(text, text, text, bigint, text, text, text) to service_role;
