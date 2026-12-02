-- Wine Ad Tracker (multi-user). Shared library + per-user layer, all gated on MFA (aal2).

-- ---------- helper: is this session MFA-verified? ----------
create or replace function public.is_aal2() returns boolean
language sql stable as $$ select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' $$;

-- ---------- invite-only signup ----------
create table public.allowed_emails (
  email text primary key check (email = lower(email)),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.allowed_emails enable row level security;  -- no policies: only service role / SQL editor

create or replace function public.enforce_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.allowed_emails where email = lower(new.email)) then
    raise exception 'Signups are invite-only';
  end if;
  return new;
end $$;
create trigger enforce_invite before insert on auth.users for each row execute function public.enforce_invite();

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid() and public.is_aal2());

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, is_admin)
  select new.id, new.email, a.is_admin from public.allowed_emails a where a.email = lower(new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- shared library (read-only for users) ----------
create table public.parent_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  hq text, website text, notes text,
  created_at timestamptz not null default now()
);
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  parent_id uuid references public.parent_companies on delete set null,
  meta_page_name text, meta_page_id text, region text, website text, notes text,
  created_at timestamptz not null default now()
);
create index on public.brands(parent_id);

create table public.tags (          -- controlled taxonomy (35 tags)
  name text primary key,
  category text,
  sort int default 0
);

create table public.ads (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands on delete restrict,
  source text not null default 'meta_ad_library',
  paid_status text not null default 'Paid' check (paid_status in ('Paid','Organic','Unknown')),
  status text check (status in ('Active','Inactive')),
  library_id text unique,
  library_url text,
  seen_dates date[] not null default '{}',
  start_date date, end_date date,
  platforms text[] not null default '{}',
  format text,
  ad_types text[] not null default '{}',     -- brand | tasting | ecom
  tags text[] not null default '{}',
  headline text, body text, cta text,
  landing_url text, landing_page_type text,
  variants int, offer text, wine_sku text,
  notes text,
  creative_paths text[] not null default '{}',   -- keys in Storage bucket "creatives"
  -- AI first-pass grade (rubric 1-5: hook, visual, offer, brand; stars = banded mean)
  ai_hook smallint, ai_visual smallint, ai_offer smallint, ai_brand smallint, ai_stars smallint,
  ai_reason text, ai_graded_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.ads(brand_id);
create index on public.ads using gin(ad_types);
create index on public.ads using gin(tags);
create index on public.ads using gin(seen_dates);
create index on public.ads(ai_stars);

create table public.refresh_log (
  id uuid primary key default gen_random_uuid(),
  run_date date not null, new_ads int, stopped_ads int, notes text
);

do $$ declare t text; begin
  foreach t in array array['parent_companies','brands','tags','ads','refresh_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_aal2())', t||'_read', t);
  end loop;
end $$;

-- ---------- per-user layer ----------
create table public.user_grades (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  ad_id uuid not null references public.ads on delete cascade,
  hook smallint check (hook between 1 and 5),
  visual smallint check (visual between 1 and 5),
  offer smallint check (offer between 1 and 5),
  brand smallint check (brand between 1 and 5),
  stars smallint check (stars between 1 and 5),   -- overall; app derives from rubric mean unless set manually
  note text,
  updated_at timestamptz not null default now(),
  primary key (user_id, ad_id)
);
create table public.user_tags (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  ad_id uuid not null references public.ads on delete cascade,
  tag text not null,
  primary key (user_id, ad_id, tag)
);
create table public.watchlist (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  brand_id uuid not null references public.brands on delete cascade,
  is_own_brand boolean not null default false,
  primary key (user_id, brand_id)
);
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  filters jsonb not null default '{}',
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['user_grades','user_tags','watchlist','saved_views'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = auth.uid() and public.is_aal2()) with check (user_id = auth.uid() and public.is_aal2())', t||'_own', t);
    execute format('create index on public.%I(user_id)', t);
  end loop;
end $$;

-- ---------- private image bucket ----------
insert into storage.buckets (id, name, public) values ('creatives', 'creatives', false) on conflict do nothing;
create policy creatives_read on storage.objects for select to authenticated
  using (bucket_id = 'creatives' and public.is_aal2());

-- Applied afterwards as 002/003 (hardening):
-- alter function public.is_aal2() set search_path = '';
-- revoke execute on function public.enforce_invite(), public.handle_new_user() from public, anon, authenticated;
-- grant execute on function public.enforce_invite(), public.handle_new_user() to supabase_auth_admin;
-- create policy allowed_emails_none on public.allowed_emails for select to authenticated using (false);
-- insert into public.allowed_emails (email, is_admin) values ('<your email>', true);
