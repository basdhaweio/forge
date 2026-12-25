# Plan updates, trips ahead, home bases and reminders

## The plan file

A plan is a small JSON file that sets the weekly goals, fast settings, trips, home bases, fixed appointments and
reminder switches in one go. It is **private**: it holds dates and times, so it never goes in this repository. The only
example here is the shape, with placeholders:

```json
{
  "v": 1,
  "rev": 1,
  "goals": { "pt": 1, "lift": 1, "walk": 1, "fast": 1 },
  "fast": { "day": 0, "maxH": 16 },
  "trips": [{ "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "kit": "room" }],
  "bases": [{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "label": "Second home", "kit": ["miniband", "band"] }],
  "fixed": [{ "id": "pt", "at": "YYYY-MM-DDTHH:MM", "tz": "America/New_York", "min": 60 }],
  "reminders": { "week": true, "fastDone": true },
  "links": { "canto": true }
}
```

- `rev` is a whole number that goes up with every new plan. The app remembers the last one applied
  (`settings.plan.rev`) and only offers a higher one.
- Every part is optional; a part that is left out is left alone.
- `goals`: times a week, by weekly-goal id (`data/program.json` → `quotas`). Applied with `F.game.setQuota` from this
  week's Monday, so earlier weeks keep the targets and scores they had.
- `fast.day`: 0 = Sunday … 6. `fast.maxH`: the ceiling (see below).
- `trips`: `kit` is `room` or `hotelgym`. Trips already over are ignored. A planned trip that an earlier plan added
  and a later plan drops is removed; trips entered by hand are never touched.
- `bases`: a home base is matched by its `label`, so a later plan can move its dates. `kit` lists equipment ids
  (`data/program.json` → `equipment`).
- `fixed`: appointments that keep their own time zone (`id` `pt` or `flight`). `at` is the wall-clock time in `tz`;
  the app converts it to the phone's time for display and for reminders.
- `reminders`: `week`, `fastDone`, `fastEve`, `ptLog`, `trip`. `links.canto`: the "Canto: 5 cards" row on Today.

## How a plan reaches the app (js/plan.js)

1. **Settings → Plan → Import plan file** (or Paste a plan). Works with no account; the file never leaves the device.
2. **The sync gist.** With sync on, Forge looks for `forge-plan.json` in the same secret gist on open and on return to
   the app. Saving the sync file never touches it (the gist API changes only the file it names). A secret gist is
   unlisted, not private, so the plan there should be encrypted with the same method as the sync file
   (`js/sync.js`: AES-GCM, key from PBKDF2-SHA256). `tools/plan_push.py` does that on the PC: it asks for the
   passphrase itself, encrypts the plan and puts it in the gist with the GitHub CLI. If the passphrase differs from
   the sync one, the app asks for it once and keeps it on the device.

A plan with a higher `rev` shows a card on Today that lists, in plain words, what it would change, with **Apply** and
**Not now**. Nothing is changed silently. Not now leaves everything as it was; the update waits in Settings → Plan.
Apply keeps what it replaced (`settings.plan.prev`), so **Undo** puts goals, fast settings, trips, home bases and
reminders back; anything logged in between stays.

## Trips ahead and home bases

- A trip can be entered before it starts (Today → Plan a trip, or Settings → Trips & home bases). Travel mode is
  simply "a trip covers this date", so it turns on and off by itself.
- A **home base** (`settings.bases`) is a longer stay with its own equipment list. On its days "home" means that kit,
  and the weekly goals are exactly the home ones — where a trip of the same length would scale them down and switch
  the fast off. A trip on the same day wins.

## The fast ceiling

`settings.fast.maxH` (default 16). The timer offers no target above it, the stage list stops at it, and at the ceiling
the app says "You've reached 16 hours. Time to eat." A fast logged from now on stores the ceiling it was logged under
(`maxH` on the record) and earns no XP for hours past it. Fasts logged before the ceiling existed carry no `maxH` and
keep their points. The three long-fast achievements show only if already earned.

## Reminders (js/remind.js, android/…/Reminders.kt)

The page cannot notify anyone while it is closed, so in the Android app it sends the next 14 days of reminders through
`window.ForgeAndroid.reminders(json)` after each change, and the app keeps one inexact alarm (`AlarmManager.setWindow`,
no exact-alarm permission) for the next one.

| Reminder | When | Skips itself when |
|---|---|---|
| One thing this week | Wed and Sat, 5 PM local | Wed: something is logged this week. Sat: PT, strength and walk are done |
| Ceiling reached, time to eat | When a running fast reaches `maxH` | No fast is running |
| Fast tonight? | 6 PM local, the evening before the fast day | Away, within two days of the clock moving 3 h or more, PT or a trip the next morning, already done this week |
| Log PT? | 15 minutes after a planned PT session | PT is logged that day |
| Travel mode starts tomorrow | 6 PM the evening before a trip | No trip is planned |

- The first two start on, the rest off; each has its own switch and its own Android notification channel, plus one
  switch for all. Notification permission is asked for only when reminders are switched on.
- At most one a day (the fast alert aside), none from 9 PM to 8 AM, "Pause for a week" on the notification, and after
  three in a row with the app never opened they stop until it next is.
- Weekly nudges are wall-clock times in the phone's current zone; appointments are fixed instants. The alarm is set
  again after a restart, an app update, and a clock or time-zone change.
- Fasting and PT wording is hidden on the lock screen.
- The skip rule is checked again when the alarm fires: a reminder whose reason has gone is no longer in the list the
  page last sent.
- Limits: a changed plan reaches the reminders the next time the app is opened, and Android can stop reminders from
  an app that has not been opened for a few months.
