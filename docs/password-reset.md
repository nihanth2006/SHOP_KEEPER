# Password reset

## Why the email link went to localhost (diagnosed 2026-12-28 from live Auth logs)
The app asked Supabase to return to `https://delightful-blancmange-9786b8.netlify.app/reset-password`.
That address is not on the project's allow list, so Supabase used the Site URL, `http://localhost:3000`, instead.
Nothing was listening on localhost on the device that opened the email, hence `ERR_CONNECTION_REFUSED`.
The same day the Netlify site was also still serving a build from before the reset fixes.

## Dashboard settings (Authentication)
URL Configuration
- Site URL: `https://delightful-blancmange-9786b8.netlify.app`
- Redirect URLs:
  - `https://delightful-blancmange-9786b8.netlify.app/**`
  - `http://localhost:8081/**`
  - `http://localhost:3000/**`
  - `picklepro://reset-password`

Emails > Reset password template: the link must be `{{ .ConfirmationURL }}` (not `{{ .SiteURL }}`).
Emails > SMTP: the built-in sender only emails your organisation's team members. Set up custom SMTP before real customers use it.

If the Netlify address ever changes, update both values above.

## Check the settings without sending an email
Open this in a browser, replacing the last part with the address to check:

`https://evinazsokefuaxxgrmob.supabase.co/auth/v1/verify?token=test&type=recovery&redirect_to=https://delightful-blancmange-9786b8.netlify.app/reset-password`

Allowed: you land on that address showing "link expired". Not allowed: you land on the Site URL.

## End-to-end test
1. Deploy, then on the live site choose Forgot password and request a new link (old links work once only).
2. Open the newest email, set a new password.
3. Sign in with the new password; check the old one is refused.
4. Open the same link again; it should say the link cannot be used.

Locally: run `npx expo start --web`, request from that page, and open the email on the same computer while it is running.

## Code
| Part | File |
|---|---|
| Request a link (both forms) | `data/repositories/customerSupabaseRepository.ts`, `app/auth/login.tsx` |
| Reset screen, `updateUser` | `app/reset-password.tsx` |
| Remembers a recovery arrival (tab session storage, no tokens) | `lib/newRecoveryMarker.ts` |
| Link parsing and messages | `services/newPasswordRecoveryRules.ts` |
| Redirecting a link that lands elsewhere | `app/index.tsx`, `app/_layout.tsx` |
| Route | `app/reset-password.tsx` is `/reset-password`; `public/_redirects` lets Netlify load it directly |
| App deep link | scheme `picklepro` in `app.json` |
