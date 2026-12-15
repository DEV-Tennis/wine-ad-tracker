# Giving people access (accounts, beta testers)

## Invite someone
1. Sign in as an admin and open **Admin** in the top bar.
2. Enter their email, pick a role, add a note (company, why), click **Add invite**.
   - **admin**: manages invites and access
   - **beta**: tester
   - **member**: regular customer
3. Tell them to go to https://tracker.digitalmarketingwine.com (the sign-up steps and FAQ are on the **help page** linked from the sign-in screen, `app/help.html`), click **Create account** with that exact email, then scan the 2FA QR code with Google Authenticator, 1Password or Authy.
Uninvited emails are refused at signup.

## Beta testers without 2FA
In **Admin**, set the **2FA** column to **Not required** for a beta tester (or pick "No 2FA" when inviting). They sign in with email and password only. Admins always need 2FA. To require it for everyone again, run in the SQL editor: `update public.profiles set mfa_exempt = false; update public.allowed_emails set mfa_exempt = false;`. Needs migration `009_beta_no_2fa.sql`.

## Pause or remove
- **Pause access**: cuts off all data right away but keeps the account and their grades. **Restore access** undoes it.
- **Remove**: deletes the invite. An existing account keeps working until you pause it, so pause first.

## Lost phone
Ask them to sign in with a second enrolled device if they added one (Account > Add another device). Otherwise: Supabase dashboard > Authentication > Users > the user > delete their authenticator factor. They sign in and enroll again.

## Before inviting people other than yourself
1. **Custom email sender.** Supabase's built-in email is limited to a few messages per hour, so signups will fail once a few testers arrive. Create a free account at Resend (or Postmark), verify your sending domain (digitalmarketingwine.com), then in Supabase go to Authentication > Emails > SMTP Settings, turn on custom SMTP and enter the Resend SMTP details. Use a sender like `no-reply@digitalmarketingwine.com`.
2. Authentication > Sign In / Providers > Email: "Confirm email" is off by choice (small invite list). Check the Admin tab after each invite that the invitee shows Active.
3. Authentication > URL Configuration: Site URL `https://wine-ad-tracker.vercel.app`.
4. Meta Ad Library terms on showing creative to other users are still unresolved. Keep the beta small and private until you've read them.

## Tester feedback
Testers use **Send feedback** (top bar and footer). It saves to the `feedback` table with their account. Admins read it in **Admin > Feedback** and click **Mark done**. Needs migration `011_feedback.sql`.
