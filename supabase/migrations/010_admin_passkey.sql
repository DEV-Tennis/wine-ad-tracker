-- An approved passkey counts as two-factor for admins too (same rule is_aal2() already applies to everyone).
-- is_admin() = an active admin profile AND a session that passes is_aal2().
-- is_aal2() never admits "2FA exempt" users as admins (exemption is blocked for role = 'admin'),
-- so password-only sessions still cannot reach admin functions.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and not disabled)
     and public.is_aal2()
$$;
