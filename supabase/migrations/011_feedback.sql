-- Tester feedback. Testers can add feedback tied to their own account (never read or change it).
-- Admins can read all feedback and mark it resolved. Gate is is_aal2(), same as usage_events (010).

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  category text not null default 'other' check (category in ('idea','problem','question','other')),
  page text check (page is null or char_length(page) <= 60),
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists feedback_time on public.feedback (created_at desc);
alter table public.feedback enable row level security;

drop policy if exists feedback_insert_own on public.feedback;
create policy feedback_insert_own on public.feedback for insert to authenticated
  with check (user_id = auth.uid() and resolved = false and (select public.has_access()));
drop policy if exists feedback_admin_read on public.feedback;
create policy feedback_admin_read on public.feedback for select to authenticated
  using ((select public.is_admin()));
drop policy if exists feedback_admin_update on public.feedback;
create policy feedback_admin_update on public.feedback for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- least privilege, same posture as 008/010
revoke all on public.feedback from anon, public;
revoke all on public.feedback from authenticated;
grant insert (message, category, page) on public.feedback to authenticated;
grant select on public.feedback to authenticated;          -- rows still filtered by the admin-only policy
grant update (resolved) on public.feedback to authenticated; -- admin-only via policy
