# Forge

A gamified training, rehab and nutrition tracker. It starts small (a few once-a-week goals, where a single exercise counts), works around injuries and travel, logs everything that counts as exercise (PT included), and turns consistency into XP, levels, streaks, quests and records.

**Live:** https://basdhaweio.github.io/forge/

**Android app** (with a home-screen widget and long-press shortcuts): https://github.com/basdhaweio/forge/releases/download/android-latest/forge.apk. See [android/README.md](android/README.md).

Same stack as Canto: a static PWA, vanilla JS with no build step, installable on a phone, and working offline. Your data stays in the browser, with backup and restore available.

## What it does

- **Today**: a morning check-in (knees, back, energy), this week's goals, what's been done today, 4 daily quests (check-in, PT, stretch, water) and a fuel snapshot.
  - **Weekly goals** start at once a week each: PT, strength, holds, a walk, yoga or stretch, a protein day, a 16 h fast and the treat budget. Krav, the 4×4, Zone 2 and Murph prep are off until you turn them on (Settings → Program → Weekly goals).
  - **Any single thing counts.** Tap a goal (or the PT or Stretch quest) and pick an exercise that fits the day, with recent ones first; three sets of clamshells is a PT day. The whole PT routine, holds or stretch session sits at the top of the list for days you want it.
  - **Nothing is scheduled.** There's no plan for the day to fall behind on. A goal hit three weeks running offers to go up by one from the next Monday (a week a trip took the goal off is skipped, not counted against it, and the fast goal is never raised), at most one offer a week, and earlier weeks keep the targets they had.
- **Catch up on a day you forgot**: the strip above Today shows the last seven days, with what each earned and which were missed. Tap one to open that day, then tick its PT and stretching, check in, log food or a few sets, and mark a session done or fill in its sets and weights. The + button can also log to yesterday or any earlier day.
- **Formal PT days**: one tap on 🩺 "Formal PT today?" logs a clinic or PT Pilates session as PT and covers the home PT routine for the day. Settings → Program can let it cover holds and stretching too.
- **Adapts**:
  - **Home by default, gym when you go**: every day is planned for the home kit (rack, TRX, heavy bag, bands, PT gear). Tap **Gym day** on Today when you get to the gym: exercise picks use the gym's kit (pulldown, cables, machines), and Gym day A or B, whichever is next, is one tap away. The next day goes back to home.
  - **Travel mode** swaps in the hotel-room or hotel-gym kit, makes the 4×4 machine-free and scales the weekly goals to the days away. A trip can be added, moved or removed afterwards from any past day (“Was away”), and each day away keeps its own kit.
  - A **flare-up** check-in filters out anything that loads the joint and offers a recovery session (Knee-calm or Back-care day). Recovery days keep the streak and earn bonus XP.
  - **Low energy** trims optional sets.
- **Train**: 29 guided sessions (strength A/B/C, gym days A/B, TRX, Krav, Norwegian 4×4, Zone 2, yoga flows, mobility, Murph builder, Cindy, Murph, recovery days, travel reset) and a quick log for anything else (Krav class, walks, rides, PT visits, ski days…). There's also a history and a 249-exercise library, filtered to **At home**, **Gym only** or **All**, with knee, back and shoulder flags, cues and notes on every exercise.
- **Quick sets**: tap any exercise (from a goal or quest on Today, the + menu, the Library, or "Add an exercise" inside a session), adjust 3 × 10, log it. No session and no timer; it still earns XP, keeps the streak and can set a record.
- **Player**: the session clock waits for the first thing you log, so opening a session just to read it costs nothing (and it closes again if you leave without logging). It logs sets with targets taken from your history (double progression; holds go up 5 s each time). It also has:
  - Swap for any slot, and the swap is remembered
  - A rest timer
  - A full-screen interval timer with heart-rate zones for the 4×4
  - An isometric hold timer that tracks your personal record
  - A guided yoga/mobility flow
  - A round counter for Murph/Cindy
- **Plan, trips and reminders** (docs/PLAN.md): a private plan file can set goals, fast settings, trips, home bases and appointments, and shows what it would change before anything is applied. Trips can be set ahead, a second home base keeps full home goals with its own kit, fasts stop at a 16-hour ceiling, and the Android app can send a few reminders while closed.
- **Fuel**:
  - A protein target (0.6 g/lb by default while training is light; set your own in Settings when lifting picks up)
  - **Water** by the glass or bottle against a daily target (half your bodyweight in ounces to start), with a one-tap button on Today
  - **Treats counted, not weighed**: small ½, regular 1, big 2, against a weekly budget (5 by default), so a baking day evens out
  - **Meals**: build a meal from ingredients once (it totals the protein and calories), then log it with one tap; a chocolate protein smoothie is included
  - Protein by portion ("palm of chicken, meat or fish" ≈ 30 g), so no weighing
  - Optional calories
  - A **fasting timer** (16 h, the ceiling unless a plan raises it) that walks through what the body is doing hour by hour. It can be started from when you last ate (“last night 8 PM”), have its start fixed, be ended at the time you actually ate, or take a fast you never timed
- **Body**: monthly tape measurements with trends, the V-taper ratio and waist-to-height ratio.
- **Sync** (Settings → Sync): keeps your phone and laptop in step through a secret gist on your GitHub account, optionally encrypted with a passphrase.
- **Plan for your PT** (Settings → Program): a printable page with the weekly goals, every exercise the plan uses at home, their knee and back flags, and the rules the app follows.
- **Hero**:
  - Level and title
  - 7 stats (Strength, Engine, Agility, Mobility, Grit, Armor, Fuel)
  - A streak with freezes
  - 7 epic quests: Iron Return, Over the Threshold, Slopes Ready, Run Again, Murph, OCR Ready, Photo Day
  - 49 achievements, personal records, lifetime totals and an activity heatmap

## Layout

```
index.html, css/, js/       the app (vanilla JS, no build step)
data/exercises.json         exercise library (flags, cues, notes)
data/program.json           slots, sessions, schedule, quests, achievements, fasting, foods, safety
docs/PROGRAM.md             how the training is structured — share with your PT
docs/CONTENT-SCHEMA.md      JSON reference for editing content
docs/ROADMAP.md             what's deferred
android/                    the Android app: a WebView shell on the live site, the widget, shortcuts (CI builds the APK)
tools/validate.py           checks the content + that every slot resolves at home/hotel/gym, per phase, on flare days
tools/serve.py              local dev server with caching off
tools/make_icons.py         renders the icons (standard library only)
```

## Run locally

```bash
python tools/serve.py
```

Then open http://localhost:8777/. The service worker is skipped on localhost unless you add `?sw` to the URL.

## Editing content

Edit the JSON in `data/`, then run `python tools/validate.py`. It should report 0 errors. Exercise ids are stable keys for history, so rename by adding a new id rather than changing an existing one. When you change shell files, bump `VERSION` in `sw.js` so installed copies update.

## Privacy and sync

Injuries, goals, measurements and logs live in the browser's localStorage on each device. None of it goes into this repo.

**Sync (Settings → Sync)** copies that data to a secret gist on your own GitHub account:
- You create a GitHub token with only the `gist` scope.
- A secret gist is unlisted, not private, so an optional passphrase encrypts the data in the browser (AES-GCM with a PBKDF2-derived key) before upload.
- The token and passphrase stay in each browser under a separate key and never go into the gist or backups.

How syncing works:
- The app pulls when it opens and when you return to it, and pushes a few seconds after you log something.
- Records carry timestamps and deletions leave tombstones, so edits and deletes sync correctly.
- Settings travel as one block, so the latest change wins.

Without sync, **Settings → Your data** downloads a backup and imports it with the same merge.
