# MA INTI PACHALLU / PicklePro: run in VS Code

Needs Node.js 20 or newer (https://nodejs.org) and VS Code.

1. Unzip, then open the folder in VS Code (File > Open Folder).
2. In the terminal (Ctrl+`) run:
   ```
   npm install
   ```
3. Create a file named `.env` in the project root (next to package.json) with these two lines:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://evinazsokefuaxxgrmob.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<your publishable/anon key from Supabase > Project Settings > API>
   ```
   Use only the public anon/publishable key. Never put the service-role key or a Razorpay secret in `.env`.
4. Start the web app:
   ```
   npx expo start --web
   ```
   (or `npm run dev`, served at http://localhost:3000). Restart after editing `.env`.
5. Checks: `npx tsc --noEmit` and `npx tsx --test services/*.test.ts` (one known failure: newTasteMatcher.test.ts needs bun).

## New in this build: Manufacturer <-> Shop Owner Business Chat
- Manufacturer: Business Chat tab > "Shop Owner Conversations" (dashboard, filters, quotations, packing, dispatch, refund).
- Shop Owner: More > Business Chat (quotations, accept/reject, Razorpay Pay Now, confirm receipt).
- Database files (already applied to the Supabase project): `supabase/new_shopbiz_01..04_*.sql`; rolled-back test: `supabase/tests/new_shopbiz_01_workflow_tests.sql`.
- Edge Function `new-shop-payments` (deployed): `supabase/functions/new-shop-payments/`. Razorpay keys live only in Supabase Edge Function secrets.
- Not yet verified: a real Razorpay Test Mode checkout and signed-in role sessions.
