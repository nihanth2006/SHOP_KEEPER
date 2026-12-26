-- MA INTI PACHALLU · Manufacturer <-> Shop Owner business commerce · part 1: tables, RLS, realtime, storage.
-- Reuses: new_shop_requests (+ items / listings / receipt RPCs), the business-chat-attachments bucket, new_notify.
-- All writes go through SECURITY DEFINER RPCs (part 2 / 3); clients get SELECT only (RLS).

-- ---------------------------------------------------------------- request commerce mode
-- Requests that already exist keep the direct approval flow ('DIRECT'); every new request follows the
-- quotation -> acceptance -> payment -> dispatch flow ('QUOTED').
alter table public.new_shop_requests add column if not exists commerce_mode text not null default 'DIRECT';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'new_shop_requests_commerce_mode_check') then
    alter table public.new_shop_requests add constraint new_shop_requests_commerce_mode_check check (commerce_mode in ('DIRECT','QUOTED'));
  end if;
end $$;
alter table public.new_shop_requests alter column commerce_mode set default 'QUOTED';

create sequence if not exists public.new_shopbiz_quote_seq;

-- ---------------------------------------------------------------- conversations
create table if not exists public.new_shopbiz_conversations (
  id text primary key default ('shopconv-' || replace(gen_random_uuid()::text, '-', '')),
  shop_request_id uuid not null unique references public.new_shop_requests (id) on delete cascade,
  request_no text not null,
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  manufacturer_name text not null default '',
  manufacturer_verified boolean not null default false,
  shop_name text not null default '',
  shop_code text not null default '',
  shop_number text not null default '',
  shop_owner_name text not null default '',
  shop_location text not null default '',
  conversation_status text not null default 'active' check (conversation_status in ('active','archived')),
  last_message_id text,
  last_message_preview text not null default '',
  last_message_at timestamptz,
  manufacturer_unread_count integer not null default 0 check (manufacturer_unread_count >= 0),
  shop_unread_count integer not null default 0 check (shop_unread_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists new_shopbiz_conv_mfg_idx on public.new_shopbiz_conversations (manufacturer_user_id, last_message_at desc);
create index if not exists new_shopbiz_conv_shop_idx on public.new_shopbiz_conversations (shop_owner_id, last_message_at desc);

-- ---------------------------------------------------------------- messages
create table if not exists public.new_shopbiz_messages (
  id text primary key default ('shopmsg-' || replace(gen_random_uuid()::text, '-', '')),
  conversation_id text not null references public.new_shopbiz_conversations (id) on delete cascade,
  sender_id uuid not null,
  sender_role text not null check (sender_role in ('manufacturer','shop_owner','system')),
  message_type text not null check (message_type in ('text','image','pdf','quotation','payment_request','system')),
  content text not null default '' check (length(content) <= 4000),
  attachment_path text,
  attachment_name text,
  attachment_mime_type text,
  attachment_size bigint,
  quotation_id uuid,
  payment_request_id text,
  metadata jsonb not null default '{}'::jsonb,
  delivery_status text not null default 'sent' check (delivery_status in ('sent','delivered','read')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists new_shopbiz_msg_conv_idx on public.new_shopbiz_messages (conversation_id, created_at);

-- ---------------------------------------------------------------- quotations (one row per VERSION)
create table if not exists public.new_shopbiz_quotations (
  id uuid primary key default gen_random_uuid(),
  quote_no text not null,
  version_no integer not null default 1 check (version_no >= 1),
  shop_request_id uuid not null references public.new_shop_requests (id) on delete cascade,
  conversation_id text not null references public.new_shopbiz_conversations (id) on delete cascade,
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  status text not null default 'DRAFT' check (status in ('DRAFT','SENT','VIEWED','REVISION_REQUESTED','REVISED','ACCEPTED','REJECTED','WITHDRAWN','EXPIRED')),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_percent numeric(5,2) not null default 0 check (tax_percent >= 0 and tax_percent <= 28),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  delivery_charge numeric(14,2) not null default 0 check (delivery_charge >= 0),
  final_payable numeric(14,2) not null default 0 check (final_payable >= 0),
  total_kg numeric(12,3) not null default 0,
  expected_dispatch_date date,
  expected_delivery_date date,
  validity_days integer not null default 7 check (validity_days between 1 and 30),
  valid_until timestamptz,
  terms text,
  notes text,
  supersedes_id uuid references public.new_shopbiz_quotations (id),
  revision_note text,
  reject_reason text,
  withdraw_reason text,
  sent_at timestamptz,
  viewed_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid,
  rejected_at timestamptz,
  withdrawn_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (quote_no, version_no)
);
create unique index if not exists new_shopbiz_quote_one_open on public.new_shopbiz_quotations (shop_request_id)
  where status in ('DRAFT','SENT','VIEWED','REVISION_REQUESTED');
create unique index if not exists new_shopbiz_quote_one_accepted on public.new_shopbiz_quotations (shop_request_id) where status = 'ACCEPTED';
create index if not exists new_shopbiz_quote_req_idx on public.new_shopbiz_quotations (shop_request_id, created_at desc);

create table if not exists public.new_shopbiz_quotation_items (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.new_shopbiz_quotations (id) on delete cascade,
  request_item_id uuid not null references public.new_shop_request_items (id),
  listing_id uuid not null,
  product_id text not null,
  product_name text not null,
  batch_code text not null,
  batch_id uuid,
  packet_grams integer not null,
  packets integer not null check (packets > 0),
  unit_price_per_kg numeric(12,2) not null check (unit_price_per_kg > 0),
  quantity_kg numeric(12,3) not null,
  line_subtotal numeric(14,2) not null,
  unique (quotation_id, request_item_id)
);

-- ---------------------------------------------------------------- payment requests / history / audit events
create table if not exists public.new_shopbiz_payment_requests (
  id text primary key default ('SPAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  quotation_id uuid not null references public.new_shopbiz_quotations (id),
  quote_no text not null,
  shop_request_id uuid not null references public.new_shop_requests (id) on delete cascade,
  request_no text not null,
  conversation_id text not null references public.new_shopbiz_conversations (id) on delete cascade,
  shop_owner_id uuid not null,
  manufacturer_user_id uuid not null,
  shop_name text not null default '',
  manufacturer_name text not null default '',
  product_summary text not null default '',
  total_kg numeric(12,3) not null default 0,
  amount_inr numeric(14,2) not null check (amount_inr >= 1),
  amount_paise bigint not null check (amount_paise >= 100),
  currency text not null default 'INR' check (currency = 'INR'),
  razorpay_mode text not null default 'test' check (razorpay_mode in ('test','live')),
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  signature_verified boolean not null default false,
  payment_method text,
  status text not null default 'PAYMENT_REQUEST_CREATED' check (status in (
    'PAYMENT_REQUEST_CREATED','PAYMENT_INITIATED','PAYMENT_PENDING','PAYMENT_AUTHORIZED','PAYMENT_PAID_VERIFIED',
    'PAYMENT_FAILED','PAYMENT_CANCELLED','PAYMENT_EXPIRED','PAYMENT_REFUND_PENDING','PAYMENT_REFUNDED')),
  failure_reason text,
  expires_at timestamptz,
  paid_at timestamptz,
  refund_razorpay_id text,
  refunded_at timestamptz,
  chat_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (amount_paise = round(amount_inr * 100))
);
-- one live payment request per accepted quotation (duplicate creation is impossible)
create unique index if not exists new_shopbiz_pay_one_live on public.new_shopbiz_payment_requests (quotation_id)
  where status not in ('PAYMENT_EXPIRED','PAYMENT_REFUNDED');
create index if not exists new_shopbiz_pay_req_idx on public.new_shopbiz_payment_requests (shop_request_id, created_at desc);

create table if not exists public.new_shopbiz_payment_history (
  id bigint generated always as identity primary key,
  payment_request_id text not null references public.new_shopbiz_payment_requests (id) on delete cascade,
  quotation_id uuid not null,
  shop_request_id uuid not null,
  conversation_id text not null,
  amount_inr numeric(14,2) not null,
  amount_paise bigint not null,
  razorpay_order_id text,
  razorpay_payment_id text,
  payment_status text not null,
  event_source text not null,
  failure_reason text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
-- a payment can be recorded as verified exactly once, whatever number of verify / reconcile calls arrive
create unique index if not exists new_shopbiz_hist_paid_once on public.new_shopbiz_payment_history (payment_request_id)
  where payment_status = 'PAYMENT_PAID_VERIFIED';
create index if not exists new_shopbiz_hist_req_idx on public.new_shopbiz_payment_history (shop_request_id, created_at desc);

create table if not exists public.new_shopbiz_events (
  id bigint generated always as identity primary key,
  shop_request_id uuid not null references public.new_shop_requests (id) on delete cascade,
  conversation_id text,
  quotation_id uuid,
  payment_request_id text,
  event_type text not null,
  actor_user_id uuid,
  actor_role text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists new_shopbiz_events_req_idx on public.new_shopbiz_events (shop_request_id, created_at);

-- ---------------------------------------------------------------- participant helper (also used by storage policies)
create or replace function public.new_shopbiz_is_participant(p_conversation_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.new_shopbiz_conversations c
    where c.id = p_conversation_id and (select auth.uid()) in (c.manufacturer_user_id, c.shop_owner_id));
$$;
revoke all on function public.new_shopbiz_is_participant(text) from public, anon;
grant execute on function public.new_shopbiz_is_participant(text) to authenticated, service_role;

-- ---------------------------------------------------------------- guards (defence in depth: commercial terms are immutable once sent)
create or replace function public.new_shopbiz_quotation_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Quotations are never deleted; withdraw or revise them instead.' using errcode = 'P0001'; end if;
  if old.status <> 'DRAFT' and (
       new.quote_no is distinct from old.quote_no or new.version_no is distinct from old.version_no
    or new.shop_request_id is distinct from old.shop_request_id or new.manufacturer_user_id is distinct from old.manufacturer_user_id
    or new.shop_owner_id is distinct from old.shop_owner_id or new.subtotal is distinct from old.subtotal
    or new.discount_amount is distinct from old.discount_amount or new.tax_percent is distinct from old.tax_percent
    or new.tax_amount is distinct from old.tax_amount or new.delivery_charge is distinct from old.delivery_charge
    or new.final_payable is distinct from old.final_payable or new.total_kg is distinct from old.total_kg
    or new.expected_dispatch_date is distinct from old.expected_dispatch_date or new.expected_delivery_date is distinct from old.expected_delivery_date
    or new.valid_until is distinct from old.valid_until or new.validity_days is distinct from old.validity_days
    or new.terms is distinct from old.terms or new.notes is distinct from old.notes) then
    raise exception 'A sent quotation cannot be edited. Send a revised version instead.' using errcode = 'P0001';
  end if;
  if old.status = 'ACCEPTED' and new.status <> 'ACCEPTED' then
    raise exception 'An accepted quotation is locked.' using errcode = 'P0001';
  end if;
  if old.status in ('REJECTED','WITHDRAWN','EXPIRED','REVISED') and new.status <> old.status then
    raise exception 'This quotation is closed (%).', old.status using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists new_shopbiz_quotation_guard_trg on public.new_shopbiz_quotations;
create trigger new_shopbiz_quotation_guard_trg before update or delete on public.new_shopbiz_quotations
  for each row execute function public.new_shopbiz_quotation_guard();

create or replace function public.new_shopbiz_quotation_item_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  select status into v_status from public.new_shopbiz_quotations where id = coalesce(new.quotation_id, old.quotation_id);
  if v_status is not null and v_status <> 'DRAFT' then
    raise exception 'Quotation lines are locked once the quotation is sent.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end; $$;
drop trigger if exists new_shopbiz_quotation_item_guard_trg on public.new_shopbiz_quotation_items;
create trigger new_shopbiz_quotation_item_guard_trg before insert or update or delete on public.new_shopbiz_quotation_items
  for each row execute function public.new_shopbiz_quotation_item_guard();

create or replace function public.new_shopbiz_payment_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Payment records are never deleted.' using errcode = 'P0001'; end if;
  if new.amount_paise is distinct from old.amount_paise or new.amount_inr is distinct from old.amount_inr
     or new.quotation_id is distinct from old.quotation_id or new.shop_request_id is distinct from old.shop_request_id then
    raise exception 'The amount of a payment request cannot change.' using errcode = 'P0001';
  end if;
  if old.status = 'PAYMENT_REFUNDED' and new.status <> 'PAYMENT_REFUNDED' then raise exception 'A refunded payment is final.' using errcode = 'P0001'; end if;
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists new_shopbiz_payment_guard_trg on public.new_shopbiz_payment_requests;
create trigger new_shopbiz_payment_guard_trg before update or delete on public.new_shopbiz_payment_requests
  for each row execute function public.new_shopbiz_payment_guard();

-- ---------------------------------------------------------------- RLS: participants read; nobody writes directly
alter table public.new_shopbiz_conversations enable row level security;
alter table public.new_shopbiz_messages enable row level security;
alter table public.new_shopbiz_quotations enable row level security;
alter table public.new_shopbiz_quotation_items enable row level security;
alter table public.new_shopbiz_payment_requests enable row level security;
alter table public.new_shopbiz_payment_history enable row level security;
alter table public.new_shopbiz_events enable row level security;

drop policy if exists new_shopbiz_conv_read on public.new_shopbiz_conversations;
create policy new_shopbiz_conv_read on public.new_shopbiz_conversations for select to authenticated
  using ((select auth.uid()) in (manufacturer_user_id, shop_owner_id) or (select public.is_admin()));

drop policy if exists new_shopbiz_msg_read on public.new_shopbiz_messages;
create policy new_shopbiz_msg_read on public.new_shopbiz_messages for select to authenticated
  using ((select public.new_shopbiz_is_participant(conversation_id)) or (select public.is_admin()));

-- the shop owner never sees a DRAFT; the manufacturer sees every version
drop policy if exists new_shopbiz_quote_read on public.new_shopbiz_quotations;
create policy new_shopbiz_quote_read on public.new_shopbiz_quotations for select to authenticated
  using (((select auth.uid()) = manufacturer_user_id)
      or ((select auth.uid()) = shop_owner_id and status <> 'DRAFT')
      or (select public.is_admin()));

drop policy if exists new_shopbiz_quote_item_read on public.new_shopbiz_quotation_items;
create policy new_shopbiz_quote_item_read on public.new_shopbiz_quotation_items for select to authenticated
  using (exists (select 1 from public.new_shopbiz_quotations q where q.id = quotation_id
    and (((select auth.uid()) = q.manufacturer_user_id) or ((select auth.uid()) = q.shop_owner_id and q.status <> 'DRAFT') or (select public.is_admin()))));

drop policy if exists new_shopbiz_pay_read on public.new_shopbiz_payment_requests;
create policy new_shopbiz_pay_read on public.new_shopbiz_payment_requests for select to authenticated
  using ((select auth.uid()) in (manufacturer_user_id, shop_owner_id) or (select public.is_admin()));

drop policy if exists new_shopbiz_hist_read on public.new_shopbiz_payment_history;
create policy new_shopbiz_hist_read on public.new_shopbiz_payment_history for select to authenticated
  using (exists (select 1 from public.new_shopbiz_payment_requests p where p.id = payment_request_id
    and ((select auth.uid()) in (p.manufacturer_user_id, p.shop_owner_id) or (select public.is_admin()))));

drop policy if exists new_shopbiz_events_read on public.new_shopbiz_events;
create policy new_shopbiz_events_read on public.new_shopbiz_events for select to authenticated
  using (exists (select 1 from public.new_shop_requests r where r.id = shop_request_id
    and ((select auth.uid()) in (r.manufacturer_user_id, r.shop_owner_id) or (select public.is_admin()))));

revoke all on public.new_shopbiz_conversations, public.new_shopbiz_messages, public.new_shopbiz_quotations,
  public.new_shopbiz_quotation_items, public.new_shopbiz_payment_requests, public.new_shopbiz_payment_history,
  public.new_shopbiz_events from anon, authenticated;
grant select on public.new_shopbiz_conversations, public.new_shopbiz_messages, public.new_shopbiz_quotations,
  public.new_shopbiz_quotation_items, public.new_shopbiz_payment_requests, public.new_shopbiz_payment_history,
  public.new_shopbiz_events to authenticated;
grant all on public.new_shopbiz_conversations, public.new_shopbiz_messages, public.new_shopbiz_quotations,
  public.new_shopbiz_quotation_items, public.new_shopbiz_payment_requests, public.new_shopbiz_payment_history,
  public.new_shopbiz_events to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------- realtime
do $$ declare t text; begin
  foreach t in array array['new_shopbiz_conversations','new_shopbiz_messages','new_shopbiz_quotations','new_shopbiz_payment_requests'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- storage: attachments in the existing private bucket
-- Path convention: <shop conversation id>/(images|documents)/<file>. The supplier policies keep working untouched.
drop policy if exists new_shopbiz_chat_storage_insert on storage.objects;
create policy new_shopbiz_chat_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'business-chat-attachments'
    and public.new_shopbiz_is_participant((storage.foldername(name))[1])
    and (storage.foldername(name))[2] = any (array['images','documents']));
drop policy if exists new_shopbiz_chat_storage_read on storage.objects;
create policy new_shopbiz_chat_storage_read on storage.objects for select to authenticated
  using (bucket_id = 'business-chat-attachments' and public.new_shopbiz_is_participant((storage.foldername(name))[1]));
