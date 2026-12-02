-- Roles (admin/beta/member), pause-access flag, admin policies, has_access() gate. See ACCESS.md.
alter table public.allowed_emails add column if not exists role text not null default 'beta' check (role in ('admin','beta','member'));
alter table public.allowed_emails add column if not exists note text;
update public.allowed_emails set role = 'admin' where is_admin;
alter table public.profiles add column if not exists role text not null default 'beta';
alter table public.profiles add column if not exists disabled boolean not null default false;
update public.profiles p set role = a.role from public.allowed_emails a where a.email = lower(p.email);
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, is_admin, role)
  select new.id, new.email, a.role = 'admin', a.role from public.allowed_emails a where a.email = lower(new.email);
  return new;
end $$;
create or replace function public.has_access() returns boolean
language sql stable set search_path = '' as $$
  select public.is_aal2() and exists (select 1 from public.profiles where id = auth.uid() and not disabled) $$;
create or replace function public.is_admin() returns boolean
language sql stable set search_path = '' as $$
  select public.is_aal2() and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and not disabled) $$;
revoke execute on function public.has_access(), public.is_admin() from public, anon;
grant execute on function public.has_access(), public.is_admin() to authenticated;
drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid() and public.is_aal2());
create policy profiles_admin_read on public.profiles for select to authenticated using (public.is_admin());
create policy profiles_admin_update on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists allowed_emails_none on public.allowed_emails;
create policy allowed_emails_admin on public.allowed_emails for all to authenticated using (public.is_admin()) with check (public.is_admin());
do $$ declare t text; begin
  foreach t in array array['parent_companies','brands','tags','ads','refresh_log'] loop
    execute format('drop policy %I on public.%I', t||'_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_access()))', t||'_read', t);
  end loop;
  foreach t in array array['user_grades','user_tags','watchlist','saved_views'] loop
    execute format('drop policy %I on public.%I', t||'_own', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = auth.uid() and (select public.has_access())) with check (user_id = auth.uid() and (select public.has_access()))', t||'_own', t);
  end loop;
end $$;
drop policy creatives_read on storage.objects;
create policy creatives_read on storage.objects for select to authenticated using (bucket_id = 'creatives' and (select public.has_access()));
update public.allowed_emails set role='admin', is_admin=true where email in ('brendan.mcveigh@gmail.com','brendan@digitalmarketingwine.com');
update public.profiles set role='admin', is_admin=true where lower(email) in ('brendan.mcveigh@gmail.com','brendan@digitalmarketingwine.com');
