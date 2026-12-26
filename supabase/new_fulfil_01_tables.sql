-- Manufacturer <-> Shop Owner ORDER FULFILMENT · tables, columns, RLS and guards. Additive: no existing row is deleted or rewritten.
-- One order = one new_shop_requests row. Payment, allocation, production, packaging, dispatch and receipt are separate records that all point to it.
-- Raw-material procurement (suppliers) and the customer stock tables are not referenced by any of these tables.

-- ---------- order header / items / quotation ----------
-- fulfilment_status is the detailed stage of a QUOTED order. The existing coarse `status` keeps its meaning for every screen and rule that already uses it.
alter table public.new_shop_requests add column if not exists fulfilment_status text;
alter table public.new_shop_requests add constraint new_shop_requests_fulfilment_status_check check (fulfilment_status is null or fulfilment_status in (
  'REQUESTED','QUOTED','QUOTATION_ACCEPTED','PAYMENT_PENDING','PAID','BATCH_ALLOCATED','PRODUCTION_IN_PROGRESS','PRODUCTION_COMPLETED',
  'PACKAGING_IN_PROGRESS','READY_FOR_DISPATCH','DISPATCHED','IN_TRANSIT','RECEIVED','COMPLETED','CANCELLED','REJECTED'));
create index if not exists new_shop_requests_mfg_stage_idx on public.new_shop_requests (manufacturer_user_id, fulfilment_status);

alter table public.new_shop_request_items add column if not exists made_to_order boolean not null default false;
alter table public.new_shop_request_items add column if not exists packets_short integer not null default 0;
alter table public.new_shop_request_items add column if not exists short_reason text;
alter table public.new_shop_request_items add constraint new_shop_request_items_short_check check (packets_short >= 0 and packets_short <= packets_approved);

alter table public.new_shopbiz_quotations add column if not exists expected_preparation_date date;
alter table public.new_shopbiz_quotations add column if not exists allow_production boolean not null default false;

-- ---------- allocation: which batch supplies which order line ----------
create table public.new_shop_order_allocations (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.new_shop_requests(id),
  request_item_id uuid not null references public.new_shop_request_items(id),
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  product_id text not null,
  -- LISTING: kilograms reserved in the outlet pool of a finished-stock lot. BATCH: finished, still unpacked kilograms of a production batch.
  source text not null check (source in ('LISTING','BATCH')),
  listing_id uuid references public.new_outlet_stock_listings(id),
  batch_id uuid not null references public.new_production_batches(id),
  batch_code text not null,
  expiry_date date not null,
  packet_grams integer not null check (packet_grams > 0),
  packets integer not null check (packets > 0),
  kg numeric(12,3) generated always as (round(packets * packet_grams / 1000.0, 3)) stored,
  -- HELD: reserved when the quotation was accepted, the manufacturer has not chosen it yet. ALLOCATED: chosen. RELEASED: given back.
  status text not null default 'ALLOCATED' check (status in ('HELD','ALLOCATED','RELEASED','DISPATCHED')),
  released_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source = 'LISTING') = (listing_id is not null))
);
create index new_soa_request_idx on public.new_shop_order_allocations (request_id);
create index new_soa_item_idx on public.new_shop_order_allocations (request_item_id);
create index new_soa_listing_idx on public.new_shop_order_allocations (listing_id);
create index new_soa_batch_idx on public.new_shop_order_allocations (batch_id) where status <> 'RELEASED';

-- ---------- production started for an order (the batch itself lives in the existing production tables) ----------
create table public.new_shop_order_batches (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.new_shop_requests(id),
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  product_id text not null,
  product_name text not null,
  needed_kg numeric(12,3) not null check (needed_kg > 0),
  draft_id uuid references public.new_production_drafts(id),
  batch_id uuid references public.new_production_batches(id),
  batch_code text not null,
  status text not null default 'PLANNED' check (status in ('PLANNED','IN_PRODUCTION','COMPLETED','FAILED','CANCELLED')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (draft_id is not null or batch_id is not null)
);
create unique index new_sob_open_idx on public.new_shop_order_batches (request_id, product_id) where status in ('PLANNED','IN_PRODUCTION');
create index new_sob_draft_idx on public.new_shop_order_batches (draft_id);
create index new_sob_batch_idx on public.new_shop_order_batches (batch_id);

-- ---------- order-specific packaging (independent of customer jars) ----------
create table public.new_shop_order_packages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.new_shop_requests(id),
  request_item_id uuid not null references public.new_shop_request_items(id),
  allocation_id uuid not null unique references public.new_shop_order_allocations(id),
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  batch_id uuid not null references public.new_production_batches(id),
  batch_code text not null,
  packet_grams integer not null check (packet_grams > 0),
  packets integer not null check (packets >= 0),
  kg numeric(12,3) generated always as (round(packets * packet_grams / 1000.0, 3)) stored,
  packed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index new_sop_request_idx on public.new_shop_order_packages (request_id);
create index new_sop_item_idx on public.new_shop_order_packages (request_item_id);
create index new_sop_batch_idx on public.new_shop_order_packages (batch_id);

-- ---------- dispatch and delivery ----------
create table public.new_shop_order_dispatches (
  id uuid primary key default gen_random_uuid(),
  dispatch_no text not null unique default ('SD-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  request_id uuid not null unique references public.new_shop_requests(id),
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  status text not null default 'DISPATCHED' check (status in ('DISPATCHED','IN_TRANSIT','DELIVERED','RECEIVED')),
  delivery_method text not null check (delivery_method in ('COURIER','TRANSPORT','OWN_VEHICLE','PICKUP')),
  partner_name text,
  tracking_number text,
  dispatch_date date not null,
  expected_delivery_date date,
  notes text,
  proof_path text,
  proof_name text,
  total_packets integer not null check (total_packets > 0),
  total_kg numeric(12,3) not null check (total_kg > 0),
  shortfall_packets integer not null default 0 check (shortfall_packets >= 0),
  shortfall_amount numeric(14,2) not null default 0 check (shortfall_amount >= 0),
  dispatched_by uuid,
  in_transit_at timestamptz,
  delivered_at timestamptz,
  received_at timestamptz,
  receipt_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index new_sod_mfg_idx on public.new_shop_order_dispatches (manufacturer_user_id);
create index new_sod_shop_idx on public.new_shop_order_dispatches (shop_owner_id);

-- one line per order item AND batch: this is what the shop owner counts when the goods arrive
create table public.new_shop_order_dispatch_lines (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.new_shop_order_dispatches(id),
  request_id uuid not null references public.new_shop_requests(id),
  request_item_id uuid not null references public.new_shop_request_items(id),
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  product_id text not null,
  product_name text not null,
  batch_id uuid not null references public.new_production_batches(id),
  batch_code text not null,
  expiry_date date not null,
  packet_grams integer not null check (packet_grams > 0),
  packets_dispatched integer not null check (packets_dispatched > 0),
  packets_received integer check (packets_received >= 0),
  packets_damaged integer check (packets_damaged >= 0),
  packets_missing integer check (packets_missing >= 0),
  remarks text,
  created_at timestamptz not null default now(),
  unique (request_item_id, batch_id),
  check (packets_received is null or packets_received + packets_damaged + packets_missing = packets_dispatched)
);
create index new_sodl_dispatch_idx on public.new_shop_order_dispatch_lines (dispatch_id);
create index new_sodl_request_idx on public.new_shop_order_dispatch_lines (request_id);
create index new_sodl_batch_idx on public.new_shop_order_dispatch_lines (batch_id);

create table public.new_shop_order_discrepancies (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.new_shop_requests(id),
  dispatch_line_id uuid not null references public.new_shop_order_dispatch_lines(id),
  manufacturer_user_id uuid not null,
  shop_owner_id uuid not null,
  kind text not null check (kind in ('MISSING','DAMAGED')),
  packets integer not null check (packets > 0),
  kg numeric(12,3) not null check (kg > 0),
  amount numeric(14,2) not null default 0,
  product_name text not null,
  batch_code text not null,
  packet_grams integer not null,
  remarks text not null,
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array'),
  status text not null default 'OPEN' check (status in ('OPEN','RESPONDED','RESOLVED')),
  response text,
  responded_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (dispatch_line_id, kind)
);
create index new_sodc_request_idx on public.new_shop_order_discrepancies (request_id);
create index new_sodc_mfg_open_idx on public.new_shop_order_discrepancies (manufacturer_user_id) where status <> 'RESOLVED';

-- ---------- shop inventory: production batch, dispatch line and ledger balances ----------
alter table public.new_shop_inventory add column if not exists batch_id uuid references public.new_production_batches(id);
alter table public.new_shop_inventory add column if not exists dispatch_line_id uuid references public.new_shop_order_dispatch_lines(id);
-- An order line can now arrive from two batches, so the "one inventory row per order line" rule becomes "one row per order line and batch".
alter table public.new_shop_inventory drop constraint if exists new_shop_inventory_request_item_id_key;
alter table public.new_shop_inventory add constraint new_shop_inventory_item_batch_key unique (request_item_id, batch_code);
alter table public.new_shop_inventory add constraint new_shop_inventory_dispatch_line_key unique (dispatch_line_id);
create index if not exists new_shop_inventory_batch_idx on public.new_shop_inventory (batch_id);

alter table public.new_shop_inventory_ledger add column if not exists opening_packets integer;
alter table public.new_shop_inventory_ledger add column if not exists batch_id uuid;
alter table public.new_shop_inventory_ledger add column if not exists batch_code text;
alter table public.new_shop_inventory_ledger add column if not exists request_no text;
-- a stock line is received exactly once
create unique index new_ssl_one_receipt_idx on public.new_shop_inventory_ledger (inventory_id) where entry_type = 'RECEIVED';

create or replace function public.new_shop_ledger_fill() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  new.opening_packets := case when new.entry_type = 'RECEIVED' then new.balance_after - new.packets else new.balance_after + new.packets end;
  if new.batch_code is null then select i.batch_id, i.batch_code into new.batch_id, new.batch_code from public.new_shop_inventory i where i.id = new.inventory_id; end if;
  if new.request_no is null then select r.request_no into new.request_no from public.new_shop_requests r where r.id = new.request_id; end if;
  return new;
end; $$;
create trigger new_ssl_fill_trg before insert on public.new_shop_inventory_ledger for each row execute function public.new_shop_ledger_fill();

-- ---------- row level security: both parties of the order (and administrators) may read; every write goes through an RPC ----------
create or replace function public.new_fulfil_no_delete() returns trigger language plpgsql set search_path to '' as $$
begin raise exception 'Fulfilment records are kept for traceability and cannot be deleted.' using errcode = '42501'; end; $$;
do $$
declare t text;
begin
  foreach t in array array['new_shop_order_allocations','new_shop_order_batches','new_shop_order_packages','new_shop_order_dispatches','new_shop_order_dispatch_lines','new_shop_order_discrepancies'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = manufacturer_user_id or (select auth.uid()) = shop_owner_id or (select public.is_admin()))', t || '_read', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.new_fulfil_no_delete()', t || '_no_delete', t);
  end loop;
end $$;
revoke all on function public.new_fulfil_no_delete(), public.new_shop_ledger_fill() from public, anon, authenticated;
