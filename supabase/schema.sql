-- Pop Up — Supabase setup
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once.

-- ── Profiles: one per signed-in user (name + avatar) ──
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  name          text not null default 'Someone' check (char_length(name) <= 24),
  avatar_seed   text not null default 'popup',
  avatar_style  text not null default 'sand',  -- colour of the initials bubble
  updated_at    timestamptz not null default now()
);

-- ── Events people post ──
create table if not exists public.events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 60),
  category     text not null default 'music',
  venue        text not null default '',
  lat          double precision not null check (lat between -90 and 90),
  lng          double precision not null check (lng between -180 and 180),
  starts_at    timestamptz not null,
  hours        numeric not null default 3 check (hours > 0 and hours <= 72),
  price        text not null default 'Free',
  description  text not null default '' check (char_length(description) <= 400),
  image_url    text,
  links        jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
-- deals: optional offer text and promo code
alter table public.events add column if not exists deal  text not null default '' check (char_length(deal) <= 60);
alter table public.events add column if not exists promo text not null default '' check (char_length(promo) <= 24);
create index if not exists events_geo_time on public.events (starts_at, lat, lng);

-- ── Who's going (works for posted events AND Ticketmaster events, so event_id is text) ──
create table if not exists public.going (
  event_id    text not null,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- ── Row level security: everyone can read, you can only change your own rows ──
alter table public.profiles enable row level security;
alter table public.events   enable row level security;
alter table public.going    enable row level security;

drop policy if exists "profiles readable" on public.profiles;
drop policy if exists "profiles own insert" on public.profiles;
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles readable"   on public.profiles for select using (true);
create policy "profiles own insert" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles own update" on public.profiles for update using (auth.uid() = id);

drop policy if exists "events readable" on public.events;
drop policy if exists "events own insert" on public.events;
drop policy if exists "events own update" on public.events;
drop policy if exists "events own delete" on public.events;
create policy "events readable"   on public.events for select using (true);
create policy "events own insert" on public.events for insert with check (auth.uid() = user_id);
create policy "events own update" on public.events for update using (auth.uid() = user_id);
create policy "events own delete" on public.events for delete using (auth.uid() = user_id);

drop policy if exists "going readable" on public.going;
drop policy if exists "going own insert" on public.going;
drop policy if exists "going own delete" on public.going;
create policy "going readable"   on public.going for select using (true);
create policy "going own insert" on public.going for insert with check (auth.uid() = user_id);
create policy "going own delete" on public.going for delete using (auth.uid() = user_id);

-- ── Live updates: new posts and "going" taps show up on everyone's map ──
do $$ begin
  alter publication supabase_realtime add table public.events;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.going;
exception when others then null; end $$;

-- ── Photo storage: public bucket, each user uploads into their own folder ──
insert into storage.buckets (id, name, public)
values ('event-images', 'event-images', true)
on conflict (id) do nothing;

drop policy if exists "event images readable" on storage.objects;
drop policy if exists "event images own upload" on storage.objects;
drop policy if exists "event images own delete" on storage.objects;
create policy "event images readable" on storage.objects for select
  using (bucket_id = 'event-images');
create policy "event images own upload" on storage.objects for insert
  with check (bucket_id = 'event-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "event images own delete" on storage.objects for delete
  using (bucket_id = 'event-images' and (storage.foldername(name))[1] = auth.uid()::text);


-- ════════════════════════════════════════════════════════════════
--  Fashion: brands, their 3D pieces, follows and orders
-- ════════════════════════════════════════════════════════════════

-- ── Brands: one per account ──
create table if not exists public.brands (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null unique default auth.uid() references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 32),
  tagline     text not null default '' check (char_length(tagline) <= 48),
  area        text not null default '' check (char_length(area) <= 32),
  color       text not null default '#1F3A5F' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  logo_url    text,
  created_at  timestamptz not null default now()
);

-- ── 3D pieces a brand posts (drawn from these settings, or from the brand's own .glb file) ──
create table if not exists public.items (
  id           uuid primary key default gen_random_uuid(),
  brand_id     uuid not null references public.brands (id) on delete cascade,
  owner_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  slot         text not null check (slot in ('top', 'bottom', 'shoes', 'hat', 'eyewear', 'neck')),
  style        text not null check (char_length(style) <= 16),
  color        text not null default '#ffffff' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  accent       text not null default '#111111' check (accent ~ '^#[0-9A-Fa-f]{6}$'),
  pattern      text not null default 'solid' check (char_length(pattern) <= 16),
  print        text not null default '' check (char_length(print) <= 14),
  print_url    text,                          -- brand artwork (in brand-files storage)
  print_mode   text not null default 'chest' check (print_mode in ('chest', 'allover')),
  model_url    text,                          -- brand's own .glb (in brand-files storage)
  price        integer not null check (price between 0 and 100000000),  -- naira
  sizes        text[] not null default '{}' check (coalesce(array_length(sizes, 1), 0) <= 12),
  description  text not null default '' check (char_length(description) <= 300),
  drop_at      timestamptz,                   -- on sale from this time (null = now)
  created_at   timestamptz not null default now()
);
create index if not exists items_brand on public.items (brand_id, created_at desc);

-- ── Who follows which brand (for drop and pop-up alerts) ──
create table if not exists public.follows (
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  brand_id    uuid not null references public.brands (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, brand_id)
);

-- ── Orders ──
-- NOTE: while checkout is a demo, the app writes the order itself. Once Paystack is on, orders
-- must be created by the server from Paystack's webhook instead (see SETUP.md, section 5),
-- and the "orders own insert" policy below should be dropped.
create table if not exists public.orders (
  id          uuid primary key default gen_random_uuid(),
  code        text not null default upper(substr(md5(random()::text), 1, 6)),
  buyer_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  item_id     uuid references public.items (id) on delete set null,
  brand_id    uuid not null references public.brands (id) on delete cascade,
  item_name   text not null check (char_length(item_name) <= 40),
  size        text not null default '' check (char_length(size) <= 12),
  total       integer not null check (total >= 0),
  delivery    text not null check (delivery in ('pickup', 'lagos', 'express')),
  address     text not null default '' check (char_length(address) <= 200),
  phone       text not null default '' check (char_length(phone) <= 24),
  status      text not null default 'Confirmed' check (status in ('Confirmed', 'Shipped', 'Delivered', 'Cancelled')),
  created_at  timestamptz not null default now()
);
create index if not exists orders_brand on public.orders (brand_id, created_at desc);
create index if not exists orders_buyer on public.orders (buyer_id, created_at desc);

alter table public.brands  enable row level security;
alter table public.items   enable row level security;
alter table public.follows enable row level security;
alter table public.orders  enable row level security;

-- brands and pieces: everyone can see them; only the owner changes them
drop policy if exists "brands readable" on public.brands;
drop policy if exists "brands own insert" on public.brands;
drop policy if exists "brands own update" on public.brands;
drop policy if exists "brands own delete" on public.brands;
create policy "brands readable"   on public.brands for select using (true);
create policy "brands own insert" on public.brands for insert with check (auth.uid() = owner_id);
create policy "brands own update" on public.brands for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "brands own delete" on public.brands for delete using (auth.uid() = owner_id);

drop policy if exists "items readable" on public.items;
drop policy if exists "items own insert" on public.items;
drop policy if exists "items own update" on public.items;
drop policy if exists "items own delete" on public.items;
create policy "items readable"   on public.items for select using (true);
create policy "items own insert" on public.items for insert with check (
  auth.uid() = owner_id and exists (select 1 from public.brands b where b.id = brand_id and b.owner_id = auth.uid()));
create policy "items own update" on public.items for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "items own delete" on public.items for delete using (auth.uid() = owner_id);

-- follows: you see your own; a brand sees who follows it
drop policy if exists "follows visible" on public.follows;
drop policy if exists "follows own insert" on public.follows;
drop policy if exists "follows own delete" on public.follows;
create policy "follows visible" on public.follows for select using (
  auth.uid() = user_id or exists (select 1 from public.brands b where b.id = brand_id and b.owner_id = auth.uid()));
create policy "follows own insert" on public.follows for insert with check (auth.uid() = user_id);
create policy "follows own delete" on public.follows for delete using (auth.uid() = user_id);

-- orders: the buyer and the brand that sold it can see it (the brand needs the address to deliver);
-- the brand can update the status
drop policy if exists "orders visible" on public.orders;
drop policy if exists "orders own insert" on public.orders;
drop policy if exists "orders brand update" on public.orders;
create policy "orders visible" on public.orders for select using (
  auth.uid() = buyer_id or exists (select 1 from public.brands b where b.id = brand_id and b.owner_id = auth.uid()));
create policy "orders own insert" on public.orders for insert with check (
  auth.uid() = buyer_id and exists (select 1 from public.items i where i.id = orders.item_id and i.brand_id = orders.brand_id));
create policy "orders brand update" on public.orders for update using (
  exists (select 1 from public.brands b where b.id = brand_id and b.owner_id = auth.uid()));

-- live updates: new brands and pieces appear for everyone; brands hear about orders straight away
do $$ begin alter publication supabase_realtime add table public.brands;  exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.items;   exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.orders;  exception when others then null; end $$;

-- ── Brand files: logos, artwork and .glb 3D models (public; each person uploads into their own folder) ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-files', 'brand-files', true, 10485760,
        array['image/png', 'image/jpeg', 'image/webp', 'model/gltf-binary', 'application/octet-stream'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "brand files readable" on storage.objects;
drop policy if exists "brand files own upload" on storage.objects;
drop policy if exists "brand files own delete" on storage.objects;
create policy "brand files readable" on storage.objects for select
  using (bucket_id = 'brand-files');
create policy "brand files own upload" on storage.objects for insert
  with check (bucket_id = 'brand-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "brand files own delete" on storage.objects for delete
  using (bucket_id = 'brand-files' and (storage.foldername(name))[1] = auth.uid()::text);
