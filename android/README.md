# Forge — Android app

A native shell around the published site (https://basdhaweio.github.io/forge/) plus a **home-screen widget** and
**long-press shortcuts**. Same pattern as the Library app: the app loads the live site, so pushes reach it without an
APK update, and CI builds the APK.

## Install / update

Newest build, always at the same URL (open it on the phone, allow installs from that source once):

https://github.com/basdhaweio/forge/releases/download/android-latest/forge.apk

Debug builds are signed with the committed `app/debug.keystore` (the standard well-known debug key, the same file as the
Library app), so a newer APK installs over an older one. Native changes (widget layout, shortcuts) need a new APK;
changes to the site do not.

## Updates

Every time the app comes to the front (at most once in ten minutes) it checks `latest.json` in the same rolling release;
CI writes it beside the APK with the build number. If a newer build exists it shows **Update available** with
Install and Later. Install downloads the APK and opens Android's installer, which asks before installing (and, the
first time, asks you to allow this app to install updates). Later keeps quiet about that build for a day.
**Check for app update** in Settings → About asks right away and always says what it found, including the installed
build number. The build that first has this still has to be installed by hand.

## Your data

Forge keeps everything in the page's own storage, and the app's WebView is a separate store from Chrome's. Moving over
once: in the browser version, **Settings → Your data → Download backup**; in the app, the welcome screen's **restore a
backup file** (or Settings → Your data → Restore). Or connect sync on both. `allowBackup=false` keeps the sync token out
of Android cloud backups, so sync or a backup file is the way to keep a copy.

## What the shell does

- WebView on the live site; off-site links (the GitHub token page) open in the browser; back walks the page's history.
- `window.ForgeAndroid` (MainActivity.Bridge):
  - `widget(json)`: the page's summary for the widget, sent after every change (js/native.js).
  - `saveFile(name, text)`: "Download backup" opens Android's save dialog.
  - `theme(dark)`: the system bars take the page's background.
  - `reminders(json)`, `askNotify()`, `testReminder(seconds)`, `pauseReminders(days)`, `reminderInfo()`: reminders that
    arrive with the app closed (`Reminders.kt`; rules in docs/PLAN.md). Notification permission is asked for only when
    reminders are switched on in Settings.
- `forge://<route>` opens the app on that page route (for example `forge://do/ptpick`); a `canto://` link in the page opens the Canto app, or its site if the app isn't installed.
- File inputs (Import / Restore) open Android's file picker.
- Opens on an action URL from the widget or a shortcut — `#/do/water`, `#/do/pt`, `#/do/fast`, `#/do/log`, `#/do/task/<id>`, `#/do/goal/<id>` — and the
  page does the logging (js/native.js `act`). If the app is already open, only the hash moves.

## The widget (`ForgeWidget`)

Drawn from the last summary the page sent, so it needs no network. From the top:

- a header: the streak, "2 of 4 today", Log — and a running fast's live clock, which opens Fuel;
- a glass that fills with today's water (tap: the usual cup), the week as a bar per day of XP with an arrow against
  last week up to the same weekday (`bars`, `trend`), and the day's other quests as round icons (`tasks`; a sick
  day's exercise quests are already off), orange with a tick once done;
- a ring per weekly goal that closes as the goal is met (`goals[].pct`), gold when it is.

The glass, bars and rings are bitmaps drawn in `ForgeWidget` (a widget can only show views and bitmaps), so they
jump to a new level rather than animate. A summary from yesterday shows as a fresh day, and the bars and rings start
again once `weekEnd` has passed; the system's 30-minute refresh takes care of midnight.

A quest icon opens the app on `#/do/task/<id>` and the page does it (js/native.js `task`): PT and stretch are ticked,
check-in lands on Today. A ring opens `#/do/goal/<id>`, which does what tapping that goal on Today does
(`F.goalAct`). One that is done just opens Today. Nothing is written from the widget itself, and nothing from Health
Connect is shown on it.

## Building locally

```sh
cd android
./gradlew assembleDebug     # needs ANDROID_HOME or android/local.properties
# → app/build/outputs/apk/debug/app-debug.apk
```
