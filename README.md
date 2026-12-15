# Wine Ad Tracker (multi-user)

Supabase project: `wine-ad-tracker` (ref `jgouyozysujfvhhbsvuh`, us-west-1).

## What exists
- **Database** (applied): shared tables `parent_companies, brands, ads, tags`; per-user tables `user_grades, user_tags, watchlist, saved_views`; `allowed_emails` (invite list) and `profiles`.
- **Security**: row-level security everywhere. Every policy also requires `aal2` (a session that passed 2FA), so the API refuses data to anyone who skipped the authenticator step. Users can only read/write their own rows in per-user tables. The shared library is read-only to users. Signup is blocked unless the email is in `allowed_emails`. Images are in a private bucket and shown through 1-hour signed URLs.
- **App** (`app/`): static desktop-first site (no build step). Email + password, confirmation email, reset link, required TOTP 2FA, add a second device as a backup, library table with filters, detail panel, AI grade next to your own rubric grade (hook/visual/offer/brand + overall stars + note), personal tags, watchlist, saved views, dashboard, keyboard shortcuts. Phones see a "use a computer" message.

## To go live (three steps)
1. **Load data** (needs the service-role key; keep it off the web app):
   ```
   cd "<Meta Ad Library Project folder>"
   python3 export_merged.py . merged.json
   SUPABASE_URL=https://jgouyozysujfvhhbsvuh.supabase.co SUPABASE_SERVICE_KEY=... python3 load_to_supabase.py merged.json . 
   ```
   (`--skip-images` loads rows first; run again without it to upload ~900 MB of creatives.)
2. **Dashboard settings** (Authentication): set Site URL to where the app is hosted; turn OFF "Allow new users to sign up" only if you prefer to invite from the dashboard (the invite-list trigger already blocks uninvited emails); set a custom SMTP (Resend, Postmark) before inviting others, since the built-in mailer is rate-limited; confirm MFA (TOTP) is enabled.
3. **Host `app/`** on any static host (Netlify, Vercel, Cloudflare Pages, GitHub Pages). To invite a user: `insert into allowed_emails (email) values ('them@winery.com');`.

## Lost phone
User with a second enrolled device signs in with it. Otherwise an admin deletes the factor in Dashboard > Authentication > Users, and the user re-enrolls.

## Open items
- **Meta Ad Library terms**: hosting and redistributing creative to paying users is unresolved. Safest fallback is linking to the Ad Library entry instead of storing images.
- Capture still runs in Chrome on your Mac; server-side capture is a later phase.
- Alerts (weekly email), team plans/shared team grades, and billing are not built yet.

## Beta usage tracking
- Migration `supabase/migrations/010_usage_events.sql` adds `usage_events` (testers can only insert their own rows; only admins can read) and the admin-only `usage_summary()` function. **Apply it in the Supabase SQL editor before deploying the app change**; without it the Admin panel shows a hint and nothing else breaks.
- Events logged: session (once per tab per 30 min), ad view, filter, search, grade saved, brand view. No ad copy, search text or personal data is stored (searches record only length).
- Admin tab > Beta usage: one row per beta tester with status, last seen, activation, active days, weekly views / filters / grades, distinct brands, top brands, 14-day sparkline. Targets live in `USAGE_TARGETS` at the top of `app/app.js`.
