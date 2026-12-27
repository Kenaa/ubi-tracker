# Ubi's check-in

A private daily tracker for PMS, PMDD, PME and mood. One quick check-in a day on the phone, synced between the people who have an account.

- **What it tracks:** the full DRSP (Daily Record of Severity of Problems: 21 symptoms and 3 impact questions, each rated 1 to 6, matching the DSM-5 PMDD criteria) and period flow. Under "Additional categories", outside the DRSP score: stress (pick causes, rate each 1 to 6), daily habits (exercise, meals; smoking, drinking, diet, caffeine), one-tap medication and supplements (with a list you can add to), notes and an optional self-harm check that shows support contacts.
- **Sign-in:** email and password. Only accounts you add by hand in Supabase exist; sign-ups are switched off.
- **Data:** a Supabase database that only signed-in accounts can read or write. Each day is cached on the phone, so logging works offline and syncs when back online.
- **Phone:** installs to the home screen like an app.

No build step: it is plain HTML, CSS and JavaScript.

## One-time setup (about 10 minutes)

### 1. Create the database (Supabase, free)

1. Sign up at [supabase.com](https://supabase.com) and create a new project. Pick the region closest to you (Singapore or Mumbai for the Maldives).
2. Open **SQL Editor > New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.
3. Open **Authentication > Sign In / Providers**:
   - Turn **off** "Allow new users to sign up". This is what keeps everyone else out.
   - Under Email, turn **off** "Confirm email".
4. Open **Authentication > Users > Add user > Create new user** once for each person, with their email and a strong password. Tick "Auto confirm user". Every account you add here can see all the entries.
   Then, for an extra lock, run [`supabase/lock-down.sql`](supabase/lock-down.sql) the same way. It limits the entries to the accounts that exist at that moment, so a stray new account would see nothing.
5. Open **Project Settings > API** and copy the **Project URL** and the **anon public** key.

### 2. Fill in `config.js`

Put the Project URL and the publishable (or anon) key into [`config.js`](config.js) and commit it. The anon key is meant to be public; the database rules are what protect the data. Never put the `service_role` key anywhere in this repo.

### 3. Host it (GitHub Pages, free)

This repo is public so GitHub Pages is free. That is safe: the code holds no data and no secrets. The site shows only a sign-in screen to anyone else, and the database refuses every request that isn't signed in with one of your accounts. Emails and passwords are never stored in this repo.

Repo **Settings > Pages > Build and deployment**: Source "Deploy from a branch", branch `main`, folder `/ (root)`. The site appears at `https://<your-username>.github.io/ubi-tracker/` within a minute or two, and every push to `main` updates it.

Alternatives that also work: **Netlify:** Add new site > Import an existing project > GitHub > pick `ubi-tracker`. Leave the build command empty and set the publish directory to `/`. Deploy.

**Cloudflare Pages:** Workers & Pages > Create > Pages > Connect to Git > pick `ubi-tracker`. Framework preset: None, build command empty, output directory `/`. Deploy.

Every push to `main` redeploys automatically.

### 4. Put it on both phones

Open the site address on each phone and sign in with that person's email and password.

- **iPhone (Safari):** Share button > Add to Home Screen.
- **Android (Chrome):** menu > Add to Home screen (or Install app).

It stays signed in, so each person only signs in once per phone.

## Day to day

- Tap a number to rate, tap it again to clear. Everything saves as you go.
- Use the arrows, the date, or the 4-week strip to fill in a missed day.
- The cycle day counts from the first day of light, medium or heavy flow.
- **Cycle phase** (under Period) is optional: tap menstrual, follicular, ovulation or luteal if she knows the phase that day. The hint shows the phase estimated from period dates. A logged phase replaces the estimate for that day in the calendar (dot with a centre), the charts' phase shading and the day table (marked ✓). Cycles themselves are still split by period flow, and the before/after comparison still uses period dates.
- **Year** (top of the screen) shows trends across a year: cycle-by-cycle scores before vs after the period, cycle lengths, monthly averages, medication started and how scores changed after, how regularly each medication was taken, top stress causes and possible causes, plus a month-by-month table. It also prints.
- **Cycles** (top of the screen) starts with a month calendar (dot colour = cycle phase: period red, follicular blue, ovulation green, luteal yellow; tap a day to open it), then splits the log into menstrual cycles and shows the last three: a summary of patterns and possible causes, the DRSP score 7 days before the period vs follicular days 4–10, charts by cycle day with phases shaded (as long as the longest cycle shown), and a day-by-day table. Tap a chart to list the days behind that point and open one, or double-tap to open it straight away (on an averaged line with more than one cycle, pick from the list). **Print / PDF** gives a clean copy for a doctor. Phases: menstrual = bleeding days, luteal = the last 12 days before the next period, ovulation = the 3 days before that, follicular = the rest; the current cycle uses her average length.
- **Heads-up** (top of the Day screen) warns before the days that tend to be harder. It looks at the 14 days before and 4 days after each of the last 6 period starts; a day counts as hard when its DRSP score is at least 1 point above her usual (median) score, and the days that were hard in at least half of those cycles make her personal "hard stretch". The next period is expected from her average cycle length. With fewer than two rated cycles it uses the 7 days before the expected period. It also names the symptoms that usually rise most then. "How this is worked out" under the card shows the numbers. The card also shows when the luteal phase starts: 10 days after the period ends (last bleeding day logged; while still bleeding it assumes her usual period length, and for the next cycle it uses her average cycle length). **Notify me when the luteal phase starts** turns on a phone notification on that day at 9 AM local time; this needs the one-time setup below. To change the rule, edit `LUTEAL` in `insights.js`.
- **Doctor** (top of the screen) compares symptoms before and after the period across the last 3, 6 or 12 complete cycles: a summary, cycle-by-cycle averages, a chart lined up on the first day of the period, and every DRSP item after (days 4–10) vs before (7 days before the next period), with how many cycles each was clearly worse before (average at least 3 and 30% higher). It also lists medication and any self-harm thoughts logged. **Print / PDF** and **Save / share** work as on the other reports.
- **Download backup** saves everything as a JSON file.

## Heads-up notifications (optional, one-time, about 10 minutes)

The heads-up card works without this. Notifications when the app is closed need a small scheduled job in Supabase. Each phone that taps **Notify me** stores its push address and its next alerts (dates and text, no ratings) in a `push_subs` table; a function runs every 15 minutes and sends the ones due. iPhone needs iOS 16.4 or later and the app opened from the Home Screen.

1. **Table:** SQL Editor > New query > paste [`supabase/push.sql`](supabase/push.sql) > Run.
2. **Function:** Edge Functions > Deploy a new function > Via Editor. Name it `heads-up`, replace the code with [`supabase/functions/heads-up/index.ts`](supabase/functions/heads-up/index.ts) and deploy. Then open the function's **Details** and turn **off** JWT verification ("Verify JWT"; the function checks the secret key itself).
3. **Key:** Edge Functions > Secrets > add `VAPID_KEYS` with the private key pair (a JSON text starting `{"publicKey":`). Its public half is `VAPID_PUBLIC_KEY` in `config.js`; the two must be a pair. To make a new pair, run `deno run https://raw.githubusercontent.com/negrel/webpush/master/cmd/generate-vapid-keys.ts`, put the JSON in the secret and the printed application server key in `config.js`.
4. **Schedule:** copy [`supabase/push-cron.sql`](supabase/push-cron.sql), replace `YOUR_SECRET_KEY` with the secret key named `default` (Project Settings > API Keys), and run it in the SQL Editor. Don't commit the key.

Then open the app on the phone, tap **Notify me before hard days** and allow notifications. A "Heads-up notifications are on" note arrives within 15 minutes, which confirms it works. To check runs: Edge Functions > heads-up > Logs.

## Changing a password

Supabase dashboard > Authentication > Users > the user > Send password recovery, or delete and re-add the user. Then sign in again on that phone.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The app |
| `config.js` | Your Supabase settings |
| `supabase/schema.sql` | Database table and access rules |
| `supabase/lock-down.sql` | Optional: limit entries to the listed accounts only |
| `insights.js` | Heads-up before likely hard days, and the Doctor report |
| `supabase/push.sql`, `supabase/push-cron.sql`, `supabase/functions/heads-up/` | Optional heads-up notifications (table, schedule, sending function) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and home-screen install |
| `vendor/supabase-2.118.0.js` | Supabase client library (MIT licence), kept in the repo so the app loads offline |
| `_headers` | Extra privacy headers on Netlify or Cloudflare Pages (GitHub Pages ignores it; the page itself also asks search engines not to index it) |

## Roadmap

- Insights: which symptoms cluster in which phase.
