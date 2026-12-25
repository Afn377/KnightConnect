# Putting KnightConnect online

One Vercel project serves everything at one address: `vercel.json` sends `/api`, `/admin` and
`/static` to Django and the rest to Next.js. One address matters because students stay signed in
with a cookie, and browsers don't send it between two different `*.vercel.app` addresses.

The data lives in Neon (PostgreSQL), profile pictures in Cloudflare R2, and sign-in codes go
out through an email provider.

**What has been checked:** `vercel dev --local` accepts `vercel.json` and serves the site, the
API, the admin and its styles from one address. **What hasn't:** a real deployment. Vercel
Services, which runs the two apps together, was still in beta in December 2026.

## Before you start

You need someone on the team to own each of these accounts:

| What | Why | Notes |
| --- | --- | --- |
| Vercel | Runs the app | The free plan runs scheduled jobs at most once a day, which is enough |
| Neon | Database | Han already set up `neon.ts` |
| A domain name | Email providers only send from a domain you own | Vercel's own address is fine for the site itself |
| An email provider | Sign-in codes | Nobody can sign in without it. The steps below use Resend |
| Cloudflare R2 | Profile pictures | Optional for a first test; uploads fail without it |

Check the email provider's daily limit against your launch: every sign-in, new request and
accepted request sends email. Resend's free plan allowed 100 a day and 3,000 a month in
December 2026, which is tight for a launch at an event.

## First deployment

### 1. Prepare the database

Use Neon's **direct** connection string (without `-pooler`) for these commands. In `backend/`,
with the virtual environment active:

```bash
export DATABASE_URL='<direct connection string>'
export DJANGO_DEBUG=true   # these commands run on your computer, not in production

python manage.py migrate
python manage.py seed_catalog
python manage.py seed_catalog --event "HackRU Spring 2027" --starts 2027-04-10T10:00:00-04:00 --ends 2027-04-11T14:00:00-04:00
python manage.py createsuperuser

unset DATABASE_URL
```

Replace the example event with the real name and dates. Don't run `seed_showcase` or
`seed_demo` here: they create fake students.

`migrate` has to run before the first deploy. It also creates the table that counts sign-in
attempts, and sign-in fails without it.

### 2. Set up email

Add your domain at the provider, add the DNS records it asks for, wait until it says the
domain is verified, and create an API key.

### 3. Set up picture storage

In Cloudflare R2, create a bucket, allow public access to it (its `r2.dev` address or your own
domain), and create an API token that can read and write that bucket only.

### 4. Create the Vercel project

Import the repository and leave the root directory as the repository root. Add these
environment variables **for Production** before the first deploy:

| Variable | Value |
| --- | --- |
| `DJANGO_SECRET_KEY` | `python -c "import secrets; print(secrets.token_urlsafe(50))"` |
| `DATABASE_URL` | Neon's **pooled** connection string (with `-pooler`) |
| `EMAIL_BACKEND` | `django.core.mail.backends.smtp.EmailBackend` |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS` | For Resend: `smtp.resend.com`, `587`, `true` |
| `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` | For Resend: `resend` and the API key |
| `DEFAULT_FROM_EMAIL` | `KnightConnect <no-reply@your-domain>` |
| `CRON_SECRET` | Another random value, made the same way as the secret key |
| `R2_BUCKET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_DOMAIN` | From step 3. Leave all of them out to skip pictures |

With your own domain on the site, also set `DJANGO_ALLOWED_HOSTS` to that host name,
`FRONTEND_URL` to its full `https://` address, and `DJANGO_CSRF_TRUSTED_ORIGINS` to the same
address. Vercel's own addresses are allowed automatically.

Don't set `DJANGO_DEBUG` or `NEXT_PUBLIC_API_URL`. In Vercel's settings, keep "Automatically
expose System Environment Variables" on.

Keep secrets in Vercel only. Never commit them or paste them into a chat.

### 5. Deploy and check

1. `https://<address>/api/health/` answers `{"status": "ok", "database": "ok"}`.
2. Sign in with a Rutgers address. The code should arrive within a minute; check spam too.
3. Fill in a profile, upload a picture and publish a post.
4. With a second Rutgers address, find the post, send a request, accept it from the first
   account, and check that both see each other's contact details.
5. `https://<address>/admin/` shows a styled sign-in page.
6. The scheduled job answers with counts:
   `curl -H "Authorization: Bearer $CRON_SECRET" https://<address>/api/internal/maintenance/`

Delete the test post and accounts afterwards.

## Later deployments

1. Merge to `main` once CI is green.
2. If the change adds migrations (`git diff --stat <old>..<new> -- '*/migrations/*'`), run
   `migrate` with the direct connection string **before** Vercel finishes deploying. The
   migrations so far keep everything the old version uses, so it goes on working in between.
3. Repeat checks 1 and 2.

Preview deployments (one per pull request) get only the variables you set for Preview. Until
those are set, every preview fails to start because the backend refuses to run without them;
production isn't affected. Don't give previews the production database; make a Neon branch for
them.

## If something goes wrong

- **Bad release:** in Vercel, open the previous deployment and choose Instant Rollback. The
  database doesn't change.
- **Bad data:** restore the Neon branch to a time before the problem. Everything written after
  that time is lost, so tell people first.
- **No codes arriving:** look at the provider's log. The API answers 503 and logs the error
  when the provider refuses a message.
- **"CSRF" errors when signing in:** the address in the browser isn't in
  `DJANGO_CSRF_TRUSTED_ORIGINS`.
- **Error 400 on every page of the API:** the host name isn't in `DJANGO_ALLOWED_HOSTS`.
- **"Too many tries" for many people at once:** raise `THROTTLE_LOGIN_CODE` and
  `THROTTLE_LOGIN_VERIFY`. They count per network address, and campus Wi-Fi can put many
  students behind one.

## Looking after it

- **Reports:** nobody is notified of a new report. Someone should open
  `/admin/safety/report/` daily during the pilot. "Close the reported opportunity" removes a
  post; unticking *Active* on a user locks them out.
- **Pilot numbers:** signed in as staff, open `/api/analytics/pilot/` and
  `/api/analytics/funnel/`.
- **Staff accounts:** `is_staff` users can also reach the admin after signing in with an emailed
  code, so their mailbox protects it as much as their password does.
