-- Hardening: RLS already protects every table, this removes the unneeded table privileges as a second layer.
-- Applied to the live project 2026-12-14.
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
-- shared library is written only by the service role (loader script)
revoke insert, update, delete on public.ads, public.tags, public.parent_companies, public.refresh_log from authenticated;
-- anon never needs the session helper
revoke execute on function public.is_aal2() from anon, public;
grant execute on function public.is_aal2() to authenticated;  -- RLS policies call it as the signed-in role
alter default privileges in schema public revoke all on tables from anon;
-- Bucket: images only, 5 MB max
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'creatives';
