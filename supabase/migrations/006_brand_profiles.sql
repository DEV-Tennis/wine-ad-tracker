-- Brand profile fields: address, structured social handles, and admin editing.
alter table public.brands
  add column if not exists address text,
  add column if not exists instagram text,   -- handle only, no @ or URL
  add column if not exists facebook text,    -- page handle only
  add column if not exists tiktok text;      -- handle only
-- existing columns reused: website, region, meta_page_id, meta_page_name, notes

-- Only admins may edit brand details (everyone signed in with 2FA can still read them).
drop policy if exists brands_admin_write on public.brands;
create policy brands_admin_write on public.brands for all to authenticated
  using (public.is_aal2() and public.is_admin())
  with check (public.is_aal2() and public.is_admin());

-- Prefill websites ONLY where the brand's own ads point to a domain that no other brand uses,
-- on at least 2 ads. Third-party shops/booking/social hosts are excluded. Existing values are never overwritten.
with h as (
  select a.brand_id,
         regexp_replace(lower(regexp_replace(substring(a.landing_url from '^https?://([^/?#]+)'), '^www\.', '')), '^(shop|store|members|order|buy)\.', '') host
  from public.ads a where a.landing_url is not null),
hb as (select host, count(distinct brand_id) nb from h where host is not null group by host),
pick as (
  select distinct on (h.brand_id) h.brand_id, h.host
  from h join hb using (host)
  where hb.nb = 1
    and h.host !~ '(instacart|tock|mikmak|pearcommerce|instagram|facebook|fb\.com|tiktok|youtube|linktr|bit\.ly|google|amazon|vivino|wine\.com|totalwine|drizly|vinoshipper|opentable|eventbrite|stollerwinegroup)'
  group by h.brand_id, h.host
  having count(*) >= 2
  order by h.brand_id, count(*) desc)
update public.brands b set website = 'https://' || p.host
from pick p where p.brand_id = b.id and b.website is null;
