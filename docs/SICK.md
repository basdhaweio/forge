# Sick days

Tap **🤒 Sick** on Today (next to Home / Gym day / Travelling). It stays on until **Feeling better**. A past day's page
has **🤒 Was sick**, and **Change dates** on the sick card moves the start or end. Sick days can't be set ahead.

Stored as `settings.sick`: `[{start, end|null}]`, sorted and merged like trips (`F.store.sickOn`, `startSick`,
`endSick`, `setSick`, `removeSick`). It sits inside `settings`, so it syncs with the rest of the preferences. A spell
with no end covers every day up to today and no further.

What a sick day changes (`F.game.sickDay(date)`):

| | |
|---|---|
| Daily quests | The exercise quests (PT, stretch) are off. Check-in and water stay. One that was done anyway still shows and still earns. |
| Streak | The day neither breaks the streak nor spends a freeze: the streak waits (`streak.sick`). |
| Weekly goals | Every goal but the treat budget is scaled by the well days: `round(target × (7 − sick days) / 7)`. At once a week that is zero from four sick days. |
| Goal offers | A week with sick days that missed a goal is skipped rather than breaking the three-week run. Nothing is offered on a sick day. |
| Reminders | No "One thing this week" or "Fast tonight?" on a sick day. A spell with no end keeps the next seven days quiet, then the nudges return by themselves. |

Anything logged on a sick day counts as usual. The exercise filters and session content don't change.
