# Sleep and workouts from Health Connect

A ring or watch writes sleep and workouts to Health Connect on the phone. The Android app reads them and the page
shows them on Today, above the week's goals. A web page can't reach Health Connect, so this works only in the Android
app (`android/…/Health.kt`, `js/health.js`); in a browser the Settings section says so and nothing else appears.

## What is read, and where it stays

- Two permissions only: `android.permission.health.READ_SLEEP` and `android.permission.health.READ_EXERCISE`. No
  history or background permission, so reads happen while Forge is open and reach back 30 days at most; the app asks
  for the last 14.
- The app stores nothing and logs nothing. It hands the result to the page, which keeps it in its own localStorage
  key, `forge.health`, outside the Forge state (`forge.v1`). It is therefore never in the sync gist or a backup file.
- A workout enters the Forge log only when **Log it** is tapped. That opens the usual activity sheet with the minutes
  filled in, and what is saved is an ordinary activity.
- No real health data belongs in this repository: no samples, screenshots or logs.

## The bridge

| Page → app (`window.ForgeAndroid`) | |
|---|---|
| `healthAsk(days)` | Settings → Sleep & workouts → Connect. Opens Health Connect's permission screen if needed, then reads. |
| `healthRead(days)` | Reads again: on open, on return to the app (at most every 5 minutes), and from "Read now". |
| `healthRevoke()` | Disconnect: gives the two permissions back. The page also deletes what it had. |

The app answers through `window.F.health.got({ sdk, granted, sleep, workouts, ask, error })`. `sdk` is `ok`,
`update` (Health Connect needs installing or updating) or `none`. Sleep: `{ s, e, st: { awake, light, deep, rem } }`,
times in epoch milliseconds and stage totals in minutes. Workouts: `{ id, s, e, type, title }`, where `type` is
Health Connect's exercise type number; `TYPES` in `js/health.js` maps it to a label and to the Forge activity it
logs as.

## On Today

Sleep belongs to the day it ended on; naps that day are added. Two sources recording the same night count once (the
longer is kept). Time asleep is the session less the time marked awake. Workouts belong to the day they started on.

## Building

`connect-client` is pinned to `1.1.0-beta01`, the newest version that builds with `compileSdk 35` and Android Gradle
plugin 8.7.3. The stable 1.1.0 needs `compileSdk 36` and plugin 8.9.1.
