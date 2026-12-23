# CLAUDE.md

A private daily check-in for one person, live at kenaa.github.io/ubi-tracker and in use by two people. Every change reaches them.

Plain HTML, CSS and JavaScript with a Supabase backend. No build step, no package manager, no tests. `README.md` covers features and setup.

## This repo is public

Never commit names, emails, health details, entries, passwords, or secret keys (`sb_secret_…`, `service_role`, the private `VAPID_KEYS`). `config.js` holds only the project URL, the publishable key and the public VAPID key. Pull request text is public too.

## Releasing

- Merging to `main` puts it live within minutes. Merge only when Aiham says so.
- Every release that touches a script or style bumps `?v=N` on all the tags in `index.html`, and `CACHE` and `V` in `sw.js`, to the same number. Skipping this once mixed old and new files on the phones and the app wouldn't open.
- New files the app loads go in `SHELL` in `sw.js`, or they won't work offline.

## Code map

- `app.js`: check-in form, sign-in, saving and sync, web push sign-up. The only file that changes entries.
- `cycles.js` (`window.UbiCycles`): cycles, phases, comparisons, charts, Cycles and Year pages, print and share. Reads only.
- `insights.js` (`window.UbiInsights`): heads-up card, luteal alert, Doctor page. Reads only; uses `UbiCycles.use(ctx)`.
- `supabase/`: SQL run by hand in the dashboard, and the `heads-up` function that sends notifications.

## Rules

- One row per day: `entries(day, data)`, everything inside the `data` JSON. Any signed-in account can read and write all rows, so sign-ups must stay off.
- Old entries must keep working. Never rename or reuse a key in `data`; the keys in `LEGACY` in `app.js` are still read for old days.
- The 24 DRSP items and the 1 to 6 scale stay intact. Anything else goes under "Additional categories" and out of the score.
- Escape anything the user typed with `esc()` before it goes into `innerHTML`.
- Dates are local `YYYY-MM-DD` strings. Use `addDays` and `parse`, never `toISOString()`, for a day.
- The luteal notification is 10 days after bleeding ends (`LUTEAL` in `insights.js`), chosen by Aiham. The calendar and reports count back from the next period instead, so the two can differ by days. Don't "fix" either without asking.
- Text in the app says these are patterns, not a diagnosis. Keep it that way.

## Checking a change

Serve the folder (`python3 -m http.server`) and open it in Playwright at phone size, with `vendor/supabase-2.118.0.js` stubbed so no real account or data is touched. Check Day, Cycles, Year and Doctor, in light and dark. Never test against the live database.
