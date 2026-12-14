-- Per-user 2FA exemption for beta testers. Default is still "2FA required" for everyone.
-- Admins can never be exempt (enforced by check constraints AND inside is_aal2()/is_admin()).
-- Users cannot change the flag themselves: profiles has no self-update policy, only admins can write it.
-- To require 2FA for everyone again:  update public.profiles set mfa_exempt = false;  update public.allowed_emails set mfa_exempt = false;

alter table public.allowed_emails add column if not exists mfa_exempt boolean not null default false;
alter table public.profiles       add column if not exists mfa_exempt boolean not null default false;
alter table public.allowed_emails drop constraint if exists allowed_emails_admin_needs_2fa;
alter table public.allowed_emails add constraint allowed_emails_admin_needs_2fa check (not (mfa_exempt and role = 'admin'));
alter table public.profiles drop constraint if exists profiles_admin_needs_2fa;
alter table public.profiles add constraint profiles_admin_needs_2fa check (not (mfa_exempt and role = 'admin'));

-- new accounts inherit the invite's flag (admins never)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, is_admin, role, mfa_exempt)
  select new.id, new.email, a.role = 'admin', a.role, a.mfa_exempt and a.role <> 'admin'
  from public.allowed_emails a where a.email = lower(new.email);
  return new;
end $$;

-- "session ok": not paused AND (2FA session, OR approved passkey, OR the user is a non-admin flagged as 2FA-exempt)
create or replace function public.is_aal2() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where id = auth.uid() and disabled)
    and (
      coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or exists (select 1 from public.profiles where id = auth.uid() and mfa_exempt and role <> 'admin')
      or (
        jsonb_path_exists(auth.jwt(), '$.amr[*] ? (@.method == "passkey")')
        and exists (
          select 1
          from (select id from auth.webauthn_credentials where user_id = auth.uid()
                order by last_used_at desc nulls last limit 1) c
          join public.approved_passkeys a on a.passkey_id = c.id and a.user_id = auth.uid()
        )
      )
    )
$$;
-- (is_admin() is unchanged: it still requires a real aal2 session, so exempt users can never act as admin.)

-- let an exempt (password-only) user read their own profile row so the app can load
drop policy if exists profiles_self_exempt on public.profiles;
create policy profiles_self_exempt on public.profiles for select to authenticated
  using (id = auth.uid() and mfa_exempt and role <> 'admin');
