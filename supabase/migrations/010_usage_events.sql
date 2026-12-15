-- Beta usage tracking. First-party only: events live in this database, tied to the signed-in user.
-- Gate is is_aal2() (which already excludes paused users and enforces 2FA unless exempt), matching the live project.
-- Users can INSERT their own events (never read or change them). Only admins can read, via the usage_summary() function or directly.
-- Event types: session, ad_view, filter, search, grade_save, brand_view.

create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  event text not null check (event in ('session','ad_view','filter','search','grade_save','brand_view')),
  ad_id uuid references public.ads on delete set null,
  brand_id uuid references public.brands on delete set null,
  meta jsonb not null default '{}' check (pg_column_size(meta) < 1000),
  created_at timestamptz not null default now()
);
create index if not exists usage_events_user_time on public.usage_events (user_id, created_at desc);
create index if not exists usage_events_time on public.usage_events (created_at desc);
alter table public.usage_events enable row level security;

drop policy if exists usage_events_insert_own on public.usage_events;
create policy usage_events_insert_own on public.usage_events for insert to authenticated
  with check (user_id = auth.uid() and (select public.is_aal2()));
drop policy if exists usage_events_admin_read on public.usage_events;
create policy usage_events_admin_read on public.usage_events for select to authenticated
  using ((select public.is_admin()));

-- same least-privilege posture as 008
revoke all on public.usage_events from anon, public;
revoke all on public.usage_events from authenticated;
grant insert on public.usage_events to authenticated;
grant select on public.usage_events to authenticated;   -- rows still filtered by the admin-only policy above

-- One row per invited beta tester. Raw counts only; the green/amber/red targets live in app.js (USAGE_TARGETS).
create or replace function public.usage_summary(p_days int default 14)
returns table (
  email text, note text, invited_at timestamptz, signed_up boolean, disabled boolean,
  first_seen timestamptz, last_seen timestamptz,
  active_days int, ad_views int, filters int, grades int, brands int,
  ad_views_7d int, filters_7d int, grades_7d int,
  ad_views_first48h int, top_brands jsonb, daily int[]
)
language sql stable security definer set search_path = '' as $$
  with params as (select greatest(1, least(coalesce(p_days,14), 90)) as d, 'America/Los_Angeles'::text as tz),
  testers as (
    select a.email, a.note, a.created_at as invited_at, p.id as user_id, coalesce(p.disabled,false) as disabled
    from public.allowed_emails a left join public.profiles p on lower(p.email) = a.email
    where a.role = 'beta'
  ),
  ev as (
    select e.*, (e.created_at at time zone (select tz from params))::date as day
    from public.usage_events e join testers t on t.user_id = e.user_id
    where e.created_at >= now() - make_interval(days => (select d from params))
  ),
  allev as (select user_id, min(created_at) as first_seen, max(created_at) as last_seen from public.usage_events group by user_id),
  top as (
    select user_id, jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc) as brands from (
      select user_id, b.name, count(*) as n, row_number() over (partition by user_id order by count(*) desc, b.name) as rk
      from ev join public.brands b on b.id = ev.brand_id where ev.event in ('ad_view','brand_view') group by user_id, b.name
    ) x where rk <= 3 group by user_id
  )
  select t.email, t.note, t.invited_at, t.user_id is not null, t.disabled,
    al.first_seen, al.last_seen,
    coalesce((select count(distinct day) from ev where ev.user_id = t.user_id)::int, 0),
    coalesce((select count(*) from ev where ev.user_id = t.user_id and event = 'ad_view')::int, 0),
    coalesce((select count(*) from ev where ev.user_id = t.user_id and event in ('filter','search'))::int, 0),
    coalesce((select count(*) from ev where ev.user_id = t.user_id and event = 'grade_save')::int, 0),
    coalesce((select count(distinct brand_id) from ev where ev.user_id = t.user_id and event in ('ad_view','brand_view') and brand_id is not null)::int, 0),
    coalesce((select count(*) from ev where ev.user_id = t.user_id and event = 'ad_view' and created_at >= now() - interval '7 days')::int, 0),
    coalesce((select count(*) from ev where ev.user_id = t.user_id and event in ('filter','search') and created_at >= now() - interval '7 days')::int, 0),
    coalesce((select count(*) from ev where ev.user_id = t.user_id and event = 'grade_save' and created_at >= now() - interval '7 days')::int, 0),
    coalesce((select count(*) from public.usage_events u where u.user_id = t.user_id and u.event = 'ad_view' and u.created_at <= t.invited_at + interval '48 hours')::int, 0),
    coalesce(tp.brands, '[]'::jsonb),
    (select array_agg(coalesce(c.n,0)::int order by g.day) from
       generate_series(((now() at time zone (select tz from params))::date - ((select d from params) - 1)),
                       (now() at time zone (select tz from params))::date, interval '1 day') as g(day)
       left join (select day, count(*) as n from ev where ev.user_id = t.user_id group by day) c on c.day = g.day::date)
  from testers t
  left join allev al on al.user_id = t.user_id
  left join top tp on tp.user_id = t.user_id
  where (select public.is_admin())
  order by al.last_seen desc nulls last, t.invited_at
$$;
revoke execute on function public.usage_summary(int) from public, anon;
grant execute on function public.usage_summary(int) to authenticated;
