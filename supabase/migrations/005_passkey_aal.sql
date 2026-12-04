-- Passkey sign-in counts as two-factor, but only for passkeys that were registered from an
-- already-verified (aal2) session. Supabase issues passkey sessions at aal1 with amr method "passkey",
-- so is_aal2() has to recognise them. Passwords alone still need the authenticator code.
create table if not exists public.approved_passkeys (
  passkey_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.approved_passkeys enable row level security;
revoke all on public.approved_passkeys from anon, public;
grant select, insert, delete on public.approved_passkeys to authenticated;

create or replace function public.is_aal2() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where id = auth.uid() and disabled)
    and (
      coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or (
        jsonb_path_exists(auth.jwt(), '$.amr[*] ? (@.method == "passkey")')
        -- the passkey used most recently must be one that was approved from a 2FA-verified session
        and exists (
          select 1
          from (select id from auth.webauthn_credentials where user_id = auth.uid()
                order by last_used_at desc nulls last limit 1) c
          join public.approved_passkeys a on a.passkey_id = c.id and a.user_id = auth.uid()
        )
      )
    )
$$;

drop policy if exists approved_passkeys_select on public.approved_passkeys;
drop policy if exists approved_passkeys_insert on public.approved_passkeys;
drop policy if exists approved_passkeys_delete on public.approved_passkeys;
create policy approved_passkeys_select on public.approved_passkeys for select to authenticated using (user_id = auth.uid() and public.is_aal2());
create policy approved_passkeys_insert on public.approved_passkeys for insert to authenticated with check (user_id = auth.uid() and public.is_aal2());
create policy approved_passkeys_delete on public.approved_passkeys for delete to authenticated using (user_id = auth.uid() and public.is_aal2());
