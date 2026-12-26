-- Trigger functions are fired by the database only; nobody needs EXECUTE on them (the privilege is checked at CREATE TRIGGER, not when it fires).
revoke all on function public.new_shopbiz_payment_guard(), public.new_shopbiz_quotation_guard(), public.new_shopbiz_quotation_item_guard(),
  public.new_shopbiz_request_after_insert(), public.new_shopbiz_request_gate(), public.new_shopbiz_request_status_sync() from public, anon, authenticated;
-- RLS / storage policies call this helper as the signed-in user.
revoke all on function public.new_shopbiz_is_participant(text) from public, anon;
grant execute on function public.new_shopbiz_is_participant(text) to authenticated;
