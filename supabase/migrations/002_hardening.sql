alter function public.is_aal2() set search_path = '';
revoke execute on function public.enforce_invite() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.enforce_invite() to supabase_auth_admin;
grant execute on function public.handle_new_user() to supabase_auth_admin;
create policy allowed_emails_none on public.allowed_emails for select to authenticated using (false);
