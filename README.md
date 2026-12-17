# Heat It Gas Services – job app

Private job app for Heat It Gas Services Ltd, served at **app.heatitgasservicesltd.com**.
Data and logins are in Supabase. The site is hosted on Cloudflare Pages.

## One-time setup

### 1. Supabase (database + login)
1. Go to supabase.com and create a project (region: London).
2. **SQL Editor → New query**: paste `supabase/schema.sql`, check the email in step 2 of that file, then **Run**.
3. Then paste and run `import-existing-data.sql` (sent separately, **not** kept in this repo) to bring over your current customers, jobs, contacts and settings.
4. **Authentication → Users → Add user**: enter your email and a password and tick "Auto confirm".
5. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up".
6. **Authentication → URL Configuration**: set Site URL to `https://app.heatitgasservicesltd.com`.
7. **Project Settings → API**: copy the Project URL and the `anon` public key into `config.js`.

### 2. Cloudflare Pages (hosting)
1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → choose this repo.
2. Framework preset: **None**. Build command: leave empty. Output directory: `/`.
3. After it deploys: **Custom domains → Set up a custom domain** → `app.heatitgasservicesltd.com`.
   Cloudflare tells you the DNS record to add (a CNAME for `app`). If your domain's DNS isn't on Cloudflare,
   add that CNAME wherever the domain is managed (where the main website's records are).

Every push to `main` redeploys automatically.

## What's different from the Claude version
- Sign-in screen; only emails listed in `allowed_users` can see anything.
- Same data on every phone, updating live.
- Photos are stored inside the record (smaller, compressed).
- Not available outside Claude: Google Calendar sync, Gmail drafts, Boiler Bot. These are hidden.

## Adding another engineer
Supabase SQL Editor:
```sql
insert into public.allowed_users (email) values ('name@example.com');
```
then add them under **Authentication → Users**.
