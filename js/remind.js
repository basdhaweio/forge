/* Reminders. The page can't notify anyone while it's closed, so in the Android app it hands the app the next 14
   days of reminders after every change (window.ForgeAndroid.reminders) and the app schedules them (Reminders.kt).
   A reminder whose reason has gone — something was logged, the fast ended — simply isn't in the next list, which is
   how the app re-checks the skip rule when the alarm fires. Weekly nudges are wall-clock times in whatever zone the
   phone is in when they fire; appointments (PT) are fixed instants. The app itself enforces the quiet hours, one a
   day, the three-ignored rule and "Pause for a week". Everything is off until it's switched on in Settings. */
window.F = window.F || {};

F.remind = (() => {
  const { h, toast } = F.ui;
  const DAYS = 14, QUIET = [21, 8];          // none from 9 PM to 8 AM
  // type -> [label in Settings, on by default, what Android's notification settings call the channel]
  const TYPES = {
    week: ['One thing this week', true, 'Weekly nudge', 'Wednesday and Saturday at 5 PM, unless the week’s already under way'],
    fastDone: ['Fast ceiling reached — time to eat', true, 'Fast finished', 'When a running fast reaches its ceiling'],
    fastEve: ['Fast tonight?', false, 'Fast evening', 'The evening before your fast day at 6 PM — not while away, jet-lagged, or before a morning PT session or flight'],
    ptLog: ['Log PT?', false, 'PT follow-up', '15 minutes after a PT session in your plan, if it isn’t logged'],
    trip: ['Travel mode starts tomorrow', false, 'Trip tomorrow', '6 PM the evening before a planned trip'],
  };
  const DEFAULTS = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v[1]]));
  const bridge = () => window.ForgeAndroid || null;
  const able = () => { const b = bridge(); return !!(b && typeof b.reminders === 'function'); };
  const cfg = () => F.store.load().settings.reminders || { on: false, types: {} };          // read: nothing is stored
  const own = () => { const S = F.store.load(); return S.settings.reminders || (S.settings.reminders = { on: false, types: {} }); };   // write
  const typeOn = (k) => { const t = cfg().types || {}; return t[k] === undefined ? DEFAULTS[k] : !!t[k]; };
  function setType(k, v) { const c = own(); (c.types || (c.types = {}))[k] = !!v; F.store.save(); }

  const p2 = (n) => String(n).padStart(2, '0');
  const wall = (date, hr, min = 0) => `${date}T${p2(hr)}:${p2(min)}`;
  const wallMs = (w) => new Date(w).getTime();   // no zone in the text, so it reads as the phone's local time

  // The list for the next 14 days. `local` is a wall-clock time in the phone's zone at the time; `at` is an instant.
  function build() {
    const S = F.store.load(), C = F.game.compute(), today = F.ui.today(), now = Date.now();
    const items = [], add = (o) => { if ((o.at || wallMs(o.local)) > now) items.push(o); };
    const fixed = F.plan.fixed(), fmax = F.store.fastMax();
    const weekOf = (d) => { const ws = F.ui.weekStart(d); return C.weeks[ws] || F.game.weekQuotas(ws, C.days, S); };
    const met = (W, id) => { const q = W.list.find((x) => x.id === id); return !q || !q.target || q.met; };
    // Sick: no weekly or fasting nudges on a sick day. A spell with no end yet keeps the coming week quiet too, and
    // no longer, so the nudges come back by themselves if Feeling better is never tapped.
    const open = F.store.sickOn(today), stillSick = !!open && !open.end;
    const sick = (d, i) => !!F.store.sickOn(d) || (stillSick && i < 7);
    for (let i = 0; i < DAYS; i++) {
      const d = F.ui.addDays(today, i), dow = F.ui.dow(d), W = weekOf(d), ws = F.ui.weekStart(d);
      if (typeOn('week') && (dow === 3 || dow === 6) && !sick(d, i)) {
        // Wednesday: only if nothing is logged that week. Saturday: only if PT, strength or the walk is still open.
        const logged = Array.from({ length: 7 }, (_, k) => F.ui.addDays(ws, k)).some((x) => C.days[x] && C.days[x].active);
        const open = ['pt', 'lift', 'walk'].filter((id) => !met(W, id));
        if (dow === 3 ? !logged : open.length) add({ id: 'week-' + d, type: 'week', local: wall(d, 17), title: 'One thing this week', text: dow === 3 ? 'A single exercise counts. Tap to pick one.' : 'One exercise still closes a goal this week.', route: '#/' });
      }
      if (typeOn('fastEve') && F.ui.dow(F.ui.addDays(d, 1)) === S.settings.fast.day) {
        const next = F.ui.addDays(d, 1), fq = W.list.find((x) => x.id === 'fast');
        const early = fixed.some((f) => f.date === next && new Date(f.at).getHours() < 12) || S.trips.some((t) => t.start === next);
        if (fq && fq.target && !fq.met && !S.activeFast && !F.store.isTravel(d) && !F.store.isTravel(next) && !early && !sick(d, i) && !sick(next, i + 1))
          add({ id: 'fastEve-' + d, type: 'fastEve', local: wall(d, 18), title: 'Fast tonight?', text: `Start the timer after dinner — ${fmax} hours takes you to about lunch.`, route: '#/do/fast', jetlag: true, hide: true });
      }
      if (typeOn('trip') && S.trips.some((t) => t.start === F.ui.addDays(d, 1)) && !F.store.isTravel(d))
        add({ id: 'trip-' + d, type: 'trip', local: wall(d, 18), title: 'Travel mode starts tomorrow', text: 'Exercise picks switch to your travel kit and the weekly goals scale to the days away.', route: '#/' });
    }
    if (typeOn('fastDone') && S.activeFast) {
      // Lands at the ceiling; if that falls in the quiet hours it waits for 8 AM.
      let at = S.activeFast.start + fmax * 3.6e6;
      const t = new Date(at), hr = t.getHours();
      if (hr >= QUIET[0] || hr < QUIET[1]) { if (hr >= QUIET[0]) t.setDate(t.getDate() + 1); t.setHours(QUIET[1], 0, 0, 0); at = t.getTime(); }
      add({ id: 'fastDone-' + S.activeFast.start, type: 'fastDone', at, title: `${fmax} hours reached`, text: 'Time to eat.', route: '#/fuel', extra: true, hide: true });
    }
    if (typeOn('ptLog')) for (const f of fixed) {
      if (f.id !== 'pt' || f.end + 15 * 60000 < now || f.at > now + DAYS * 864e5) continue;
      const day = C.days[f.date];
      if (!(day && (day.tags.has('formalpt') || day.tags.has('pt')))) add({ id: 'ptLog-' + f.at, type: 'ptLog', at: f.end + 15 * 60000, title: 'Log PT?', text: 'One tap marks today’s session.', route: '#/do/ptvisit', hide: true });
    }
    return items;
  }
  function payload() {
    const c = cfg();
    return { v: 1, on: !!c.on, quiet: QUIET, channels: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v[2]])), items: c.on ? build() : [] };
  }

  // Sent a moment after things settle, and only when the list would change.
  let timer = null, lastSig = '';
  function push(now) {
    if (!able() || !F.data.prog() || !F.store.load().profile.onboarded) return;
    clearTimeout(timer);
    const send = () => {
      try { const s = JSON.stringify(payload()); if (s === lastSig) return; lastSig = s; bridge().reminders(s); }
      catch (e) { console.warn('reminders', e); }
    };
    if (now) send(); else timer = setTimeout(send, 900);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) push(true); });

  // The app answers the permission prompt through here (MainActivity → window.F.remind.granted).
  function granted(ok) {
    const c = own();
    if (ok) { c.on = true; F.store.save(); push(true); toast('Reminders are on', 2600); }
    else { c.on = false; F.store.save(); toast('Notifications are blocked for Forge — allow them in Android’s settings, then switch this on again', 5200); }
    if (location.hash.startsWith('#/settings')) F.app.render();
  }
  function info() { try { return JSON.parse(bridge().reminderInfo()); } catch (e) { return {}; } }

  // Settings → Reminders
  function settingsBox() {
    const c = own(), box = h('div');
    if (!able()) {
      box.append(h('p', { class: 'small muted', text: bridge()
        ? 'Reminders need the newer version of the Android app. Install it once (the link is in android/README.md on GitHub), then switch them on here.'
        : 'Reminders come from the Android app, which can notify you while Forge is closed. In a browser there’s nothing to switch on.' }));
      return box;
    }
    const st = info();
    const master = h('input', { type: 'checkbox', checked: !!c.on });
    master.addEventListener('change', () => {
      if (!master.checked) { c.on = false; F.store.save(); push(true); F.app.render(); return; }
      master.checked = false;
      bridge().askNotify();            // Android asks once; the answer comes back through granted()
    });
    box.append(h('p', { class: 'small muted', text: 'A few quiet nudges from the app, even when it’s closed. Never between 9 PM and 8 AM, at most one a day (the fast alert aside), and after three in a row go unanswered they stop until you next open Forge.' }),
      h('label', { class: 'toggle' }, master, h('b', { text: 'Reminders' })));
    if (c.on) {
      for (const [k, v] of Object.entries(TYPES)) {
        const cb = h('input', { type: 'checkbox', checked: typeOn(k) });
        cb.addEventListener('change', () => { setType(k, cb.checked); push(true); });
        box.append(h('label', { class: 'toggle' }, cb, h('span', null, v[0], h('div', { class: 'tiny muted', text: v[3] }))));
      }
      const paused = st.pausedUntil > Date.now();
      box.append(
        st.allowed === false ? h('div', { class: 'callout amber small mt', text: 'Notifications are blocked for Forge in Android’s settings, so nothing can arrive.' }) : null,
        paused ? h('div', { class: 'callout small mt', text: `Paused until ${new Date(st.pausedUntil).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}.` }) : null,
        h('div', { class: 'btngroup mt' },
          h('button', { class: 'btn sm', text: paused ? 'Resume now' : 'Pause for a week', onClick: () => { bridge().pauseReminders(paused ? 0 : 7); F.app.render(); } }),
          h('button', { class: 'btn sm', text: 'Test in 1 minute', onClick: () => { bridge().testReminder(60); toast('Close Forge now — a test reminder arrives in about a minute', 4200); } }),
          h('button', { class: 'btn sm', text: 'Test in 15 minutes', onClick: () => { bridge().testReminder(900); toast('A test reminder is set for about 15 minutes from now. It survives a restart.', 4200); } })),
        h('p', { class: 'tiny muted mt', text: 'Times can land a few minutes late: Android delivers them when it next wakes. A changed plan reaches the reminders the next time Forge is opened, and Android may stop reminders from an app that hasn’t been opened for a few months. Fasting and PT reminders hide their wording on the lock screen.' }));
    }
    return box;
  }

  return { TYPES, DEFAULTS, build, payload, push, granted, setType, typeOn, settingsBox, able };
})();
