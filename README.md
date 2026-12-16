# Dabar Study Bible

**The app:** `public/index.html` plus its data files (`bible-web.json`, `bible-kjv.json`, `xrefs.json`, `paras.json`, `map-land.json`, `cm/`, `ow/`, `kw/`, `mh/`). It is served at `/`. Without accounts set up, notes and journal stay in each person's browser. With accounts (below), each person signs up with their email and everything syncs privately to their account.

**Deploy to Vercel:** import this folder as a project (Framework preset: Next.js). No settings are needed for the app itself. The NKJV/NIV route below only works once you add API.Bible keys.

## Accounts, private groups and insights (Supabase)

With this set up, anyone can **read and study for free without an account**. **Journal, Community and Prayer** ask for a free account with **name and email**: people sign in with a **6-digit code** emailed to them (no password). Anything they did before signing up moves into their account. Their journal, notes, highlights and reading tracker then sync to any phone or computer, Discipleship / Small Groups become real and private, and you get an **Insights** page with sign-ups and visits (visitors without an account are counted by an anonymous device number, never by name or email).

**Who can see what** (enforced by the database itself, through Row Level Security in `supabase/schema.sql`):

| Data | Who can see it |
|---|---|
| Journal, verse notes, highlights, reading tracker | Only that person |
| Group reflections, group prayer requests, member list | Only members of that group (joining needs the invite code) |
| A member's email | Only that person (other members see their name only) |
| Insights page | Only emails listed in `ADMIN_EMAILS`. It shows counts and the newest sign-ups (name, email, dates). It never shows journals, notes or group posts |

### Setup (about 20 minutes)

1. **Create a Supabase project** at [supabase.com](https://supabase.com) (the free plan is fine). Choose the region closest to your users.
2. **Create the tables:** in Supabase, open **SQL Editor → New query**, paste the whole of `supabase/schema.sql`, and click **Run**. Run it again whenever this file is updated: it is safe to re-run and keeps your data.
3. **Send a code instead of a link:** open **Authentication → Emails → Templates** and edit **both** of these, so new and returning users get a code:
   - **Magic link or OTP**: subject `Your Dabar sign-in code`, body `<h2>Your Dabar code</h2><p>Enter this code in Dabar: <strong>{{ .Token }}</strong></p><p>It expires in 1 hour. If you didn't ask for it, you can ignore this email.</p>`
   - **Confirm sign up**: the same subject and body.
4. **Connect an email provider (required for real users).** Supabase's built-in email only sends to members of your Supabase team and is limited to a few emails an hour, so other people would never get their code. Create an account with an email provider such as Resend or Brevo, verify your sending domain there, then in Supabase open **Authentication → Emails → SMTP Settings**, turn on **custom SMTP** and paste in the provider's SMTP details. Then raise the limit under **Authentication → Rate Limits** if needed.
5. **Copy your keys:** in Supabase open **Project Settings → API** (or the **Connect** button) and copy the **Project URL**, the **anon / publishable** key and the **service_role / secret** key.
6. **Add them in Vercel:** Project → **Settings → Environment Variables**:
   - `SUPABASE_URL` = the Project URL
   - `SUPABASE_ANON_KEY` = the anon / publishable key
   - `SUPABASE_SERVICE_ROLE_KEY` = the service_role / secret key (**server only**: never share it, never put it in chat or code, never prefix it with `NEXT_PUBLIC_`)
   - `ADMIN_EMAILS` = the email(s) that may open Insights, comma-separated
7. **Redeploy** in Vercel (Deployments → ⋯ → Redeploy). Open your site: you should see "Create your free account".
8. **Try it:** sign up with your admin email, check your inbox for the code, then open **Profile & settings → Insights**.

To turn accounts off again, remove `SUPABASE_URL` and `SUPABASE_ANON_KEY` from Vercel and redeploy: the app goes back to on-device mode.

### What's in the code

| File | What it does |
|---|---|
| `supabase/schema.sql` | Tables, privacy rules, the sign-up trigger, and the `create_group` / `join_group` functions |
| `app/api/config/route.ts` | Tells the app the Supabase URL and anon key (both are designed to be public). Returns `accounts:false` until they are set |
| `app/api/admin/stats/route.ts` | The Insights numbers. Checks the signed-in user's email against `ADMIN_EMAILS`, then counts with the server-only key |
| `lib/supabase/admin.ts` | Server-only Supabase client (service role key) |
| `public/vendor/supabase.js` | The official Supabase browser library (v2.120.0, MIT licence) |
| `public/index.html` | The app: sign-up screen, sync, private groups and the Insights page live alongside everything else |

## NKJV and NIV through API.Bible (optional, later)

This is the Next.js (App Router) code that shows **NKJV** and **NIV** inside Dabar, licensed through [API.Bible](https://api.bible). Your API key stays on the server and never reaches the browser.

## What's here

| File | What it does |
|---|---|
| `app/api/bible/[version]/[chapter]/route.ts` | Server route, e.g. `GET /api/bible/nkjv/PRO.1`. Checks the request, calls API.Bible, returns the verses as clean JSON. |
| `lib/bible/apiBible.ts` | Server-only API.Bible client: chapter fetch and verse parsing. |
| `lib/bible/books.ts` | All 66 books with their API.Bible (USFM) IDs and chapter counts. |
| `lib/bible/versions.ts` | The translations offered (NKJV, NIV) and shared types. |
| `lib/bible/fums.ts` + `app/layout.tsx` | API.Bible's required usage tracker (FUMS v3). |
| `components/BibleReader.tsx` | Reader: book/chapter pickers, NKJV/NIV toggle, tappable verses, the required copyright notice. |
| `scripts/find-bible-ids.mjs` | Lists the Bible IDs your key can use. |

## Setup (about 10 minutes)

1. **Create an API.Bible account** at api.bible. Check on api.bible/bibles which plan includes NKJV and NIV: the free Starter plan covers public-domain and Creative Commons Bibles, and copyrighted translations are usually on paid plans.
2. **Add the translations** (NKJV, NIV) to your app in the API.Bible dashboard, once your plan allows them.
3. **Copy your API key** from the dashboard.
4. **Configure locally:**
   ```bash
   cp .env.example .env.local     # paste your key into API_BIBLE_KEY
   npm install
   npm run find-bibles            # copy the NKJV ID (and check the NIV ID)
   npm run dev                    # open http://localhost:3000/bible
   ```
5. **Configure Vercel:** add `API_BIBLE_KEY`, `API_BIBLE_ID_NKJV` and `API_BIBLE_ID_NIV` under Project → Settings → Environment Variables. Never commit them and never prefix them with `NEXT_PUBLIC_`.

## Licensing rules this code follows

- **Attribution:** every chapter shows the translation's copyright notice from API.Bible. On the Starter plan, the app must also show a visible "Scripture provided by API.Bible" link, which the reader includes.
- **FUMS:** web apps must report views. The tracker script loads in `app/layout.tsx`, and each chapter's `fumsToken` is reported.
- **Caching:** server requests use `cache: "no-store"`, so no large stretches of copyrighted text are stored. A chapter is cached only in the reader's own browser, for an hour.
- **Limits:** Starter allows 5,000 API calls a month, and each chapter view is one call. A group of 10 reading daily uses roughly 300–600 a month. Upgrade to Pro before a wider launch.
- **Commercial use:** if Dabar ever earns money (ads, subscriptions, paid features), check the licence terms with API.Bible and the publishers (HarperCollins for NKJV, Biblica for NIV) first.

## Before launch

- Test with your real key. API.Bible's plain-text chapter format is parsed by `parseVerses()` in `lib/bible/apiBible.ts`, so check that a few chapters (including Psalms and chapters with section headings) look right.
- Optionally add rate limiting to the API route (for example with Upstash) so nobody can use up your monthly quota.
- Keep the public-domain WEB/KJV reader from the prototype as an offline fallback if you like.

## Data credits

- Bible text: World English Bible and King James Version (public domain).
- Cross-references: OpenBible.info (CC BY).
- Hebrew/Greek words and lexicon: STEPBible.org, Tyndale House Cambridge (CC BY 4.0).
- KJV word-to-Strong's links (`kw/`): xmlBible.org (GPL-3.0), from the CrossWire KJV2006 text.
- Commentary: Matthew Henry's Concise Commentary on the Whole Bible (1706, public domain; CrossWire SWORD module MHCC) in `mh/`, and the HistoricalChristian.Faith Commentaries Database in `cm/`.

- **Points to Jesus**: key Old Testament verses linked to the New Testament passages that apply them to Jesus, verified against OpenBible.info cross-references (CC BY); notes from Matthew Henry's Concise Commentary and C. H. Spurgeon's Treasury of David (public domain), with links to Spurgeon's sermons on SpurgeonGems.org.

### Email sign-in links and the home-screen app

In Supabase, go to **Authentication → URL Configuration**:

- **Site URL:** your live address, for example `https://dabar-app-tawny.vercel.app`
- **Redirect URLs:** add `https://dabar-app-tawny.vercel.app/**` (the `/**` matters: sign-in links carry a short code after the address)

On iPhone, the home-screen app and Safari keep separate storage, so a link opened in Safari can't sign in the app directly. Dabar handles this with a one-time handoff (`/api/handoff`, table `auth_handoff`): the app that asked for the link picks up the sign-in within a few seconds, even from another browser or device. Each handoff lasts 15 minutes and can be used once.

## Updates: push notifications and emails

Insights now has **Send an update** (notification, email, or both), plus where people are (country and city).

One-time setup:
1. Supabase → SQL Editor: run `supabase/updates.sql`.
2. Push keys: on your computer run `npx web-push generate-vapid-keys`. In Vercel → Settings → Environment Variables add
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret) and `VAPID_SUBJECT` = `mailto:hello@dabarstudybible.com`.
3. Email: Resend → API Keys → create a key with sending access. In Vercel add `RESEND_API_KEY` (secret) and
   `EMAIL_FROM` = `Dabar Study Bible <hello@dabarstudybible.com>`.
4. Redeploy. On iPhone, notifications only work from the Home Screen app (iOS 16.4 or later).

Every update email has an unsubscribe link (`/api/unsubscribe`). People can also switch notifications and update
emails on or off in Profile. Location is approximate (from Vercel), and the IP address is never stored.

## Community feed, likes, comments and group notifications
1. In Supabase, open SQL Editor, paste `supabase/community.sql`, and Run (safe to run more than once).
2. Push notifications use the same VAPID keys as update notifications (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT in Vercel).
3. When someone posts, `/api/group/notify` tells the other members of that group. When someone comments, it tells the post's author.
   Notifications say only who shared and in which group, never what they wrote.
