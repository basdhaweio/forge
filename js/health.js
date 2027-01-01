/* Sleep, workouts, heart rate variability and steps from Health Connect (the Android app only: android/…/Health.kt).
   A ring or watch writes them to Health Connect on the phone; the app reads the last two weeks — those four kinds of
   record, nothing else — and hands them to the page, which shows them on Today beside the week's goals.
   What is read stays on this phone: it lives in its own localStorage key, outside the Forge state, so it is never in
   the sync gist or a backup file. A workout becomes part of the Forge log only when "Log it" is tapped, and then it
   is an ordinary activity like one typed in by hand. */
window.F = window.F || {};

F.health = (() => {
  const { h, toast } = F.ui;
  const KEY = 'forge.health', DAYS = 14, EVERY = 5 * 60000;
  const bridge = () => window.ForgeAndroid || null;
  const able = () => { const b = bridge(); return !!(b && typeof b.healthRead === 'function'); };

  let data = null;
  function load() {
    if (data) return data;
    try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { data = {}; }
    data.sleep = data.sleep || []; data.workouts = data.workouts || []; data.hrv = data.hrv || []; data.steps = data.steps || []; data.logged = data.logged || {};
    return data;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(load())); } catch (e) {} };
  const on = () => able() && !!load().on;

  // Health Connect's exercise types (ExerciseSessionRecord.EXERCISE_TYPE_*) -> [label, icon, the Forge activity it logs as]
  const TYPES = {
    79: ['Walk', '🚶', 'walk'], 37: ['Hike', '🥾', 'brisk_walk'], 56: ['Run', '🏃', 'run'], 57: ['Treadmill run', '🏃', 'run'],
    8: ['Ride', '🚴', 'bike'], 9: ['Stationary bike', '🚴', 'bike'],
    70: ['Strength training', '🏋️', 'lift'], 81: ['Weightlifting', '🏋️', 'lift'], 13: ['Calisthenics', '🤸', 'trx'],
    83: ['Yoga', '🧘', 'yoga_class'], 48: ['Pilates', '🧘', 'stretch'], 71: ['Stretching', '🧘', 'stretch'],
    44: ['Martial arts', '🥋', 'krav_class'], 11: ['Boxing', '🥊', 'krav_class'],
    36: ['HIIT', '🔥', 'cardio_other'], 25: ['Elliptical', '🔥', 'cardio_other'], 54: ['Rowing machine', '🚣', 'cardio_other'], 53: ['Rowing', '🚣', 'cardio_other'],
    68: ['Stair climbing', '🔥', 'cardio_other'], 69: ['Stair machine', '🔥', 'cardio_other'],
    73: ['Open-water swim', '🏊', 'cardio_other'], 74: ['Pool swim', '🏊', 'cardio_other'],
    61: ['Skiing', '⛷️', 'ski'], 62: ['Snowboarding', '🏂', 'ski'],
  };
  const typeOf = (w) => TYPES[w.type] || [w.title || 'Workout', '💪', null];

  const clock = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const dayOf = (ms) => F.ui.ymd(new Date(ms));
  const mins = (x) => Math.max(0, Math.round((x.e - x.s) / 60000));

  // The night that ended on this date, plus any nap that ended on it. Two sources writing the same night (they
  // overlap) count once: the longer one is kept.
  function sleepOn(date) {
    const out = [];
    for (const s of load().sleep.filter((x) => dayOf(x.e) === date).sort((a, b) => mins(b) - mins(a))) {
      if (!out.some((o) => s.s < o.e && s.e > o.s)) out.push(s);
    }
    return out.sort((a, b) => a.s - b.s);
  }
  const workoutsOn = (date) => load().workouts.filter((x) => dayOf(x.s) === date).sort((a, b) => a.s - b.s);
  // Time asleep: the session less the time marked awake, when the source gives stages.
  const asleep = (s) => Math.max(0, mins(s) - ((s.st && s.st.awake) || 0));
  // Heart rate variability (RMSSD, ms) for a day: the average of the samples taken during that night's main sleep,
  // which is when a ring measures it. With no sleep to go by, the samples of the early hours (midnight to 10 AM).
  function hrvOn(date) {
    const nights = sleepOn(date), all = load().hrv;
    let a, b;
    if (nights.length) { const main = nights.reduce((x, s) => (mins(s) > mins(x) ? s : x)); a = main.s; b = main.e; }
    else { a = F.ui.parse(date).getTime(); b = a + 10 * 3.6e6; }
    const v = all.filter((x) => x.t >= a && x.t <= b).map((x) => +x.v).filter((x) => x > 0);
    return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null;
  }
  // The usual level: the average of the other nights on hand, once there are at least three.
  function hrvUsual(date) {
    const days = new Set(load().hrv.map((x) => dayOf(x.t))); days.delete(date);
    const v = [...days].map(hrvOn).filter((x) => x !== null);
    return v.length >= 3 ? v.reduce((p, c) => p + c, 0) / v.length : null;
  }
  const stepsOn = (date) => { const x = load().steps.find((s) => s.d === date); return x ? +x.n || 0 : null; };
  // Kinds the app can read that haven't been allowed yet (an app build that doesn't report this has none to offer)
  const KINDS = { sleep: 'sleep', exercise: 'workouts', hrv: 'heart rate variability', steps: 'steps' };
  const missing = () => { const has = load().has; return has ? Object.keys(KINDS).filter((k) => has[k] === false).map((k) => KINDS[k]) : []; };
  const listOf = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || '');

  // ---- talking to the app ----
  let asked = 0;
  function refresh(force) {
    if (!on() || (!force && Date.now() - asked < EVERY)) return;
    asked = Date.now();
    try { bridge().healthRead(DAYS); } catch (e) { console.warn('health', e); }
  }
  function connect() { try { bridge().healthAsk(DAYS); } catch (e) { toast('Couldn’t open Health Connect', 3000); } }
  function disconnect() {
    try { if (typeof bridge().healthRevoke === 'function') bridge().healthRevoke(); } catch (e) {}
    data = { on: false, sleep: [], workouts: [], hrv: [], steps: [], logged: {} };
    save(); F.app.render();
    toast('Disconnected. What was read is gone from Forge.', 3200);
  }
  // The app answers here (MainActivity → window.F.health.got): { sdk: ok|update|none, granted, sleep, workouts, ask }
  function got(r) {
    const d = load(), was = !!d.on;
    d.sdk = r.sdk;
    if (r.sdk !== 'ok') { d.on = false; save(); if (r.ask) toast(r.sdk === 'update' ? 'Health Connect needs an update from the Play Store first' : 'Health Connect isn’t on this phone', 4200); redraw(); return; }
    if (!r.granted) {
      d.on = false; d.sleep = []; d.workouts = []; d.hrv = []; d.steps = []; d.has = r.has || null; save();
      if (r.ask) toast('Forge wasn’t given access. You can allow it for Forge in Health Connect’s settings.', 5200);
      redraw(); return;
    }
    d.on = true; d.at = Date.now();
    if (Array.isArray(r.sleep)) d.sleep = r.sleep;
    if (Array.isArray(r.workouts)) d.workouts = r.workouts;
    if (Array.isArray(r.hrv)) d.hrv = r.hrv;
    if (Array.isArray(r.steps)) d.steps = r.steps;
    d.has = r.has || null;
    // a kind that is no longer allowed: what was read of it goes
    if (d.has) { if (d.has.sleep === false) d.sleep = []; if (d.has.exercise === false) d.workouts = []; if (d.has.hrv === false) d.hrv = []; if (d.has.steps === false) d.steps = []; }
    if (r.error) d.error = String(r.error); else delete d.error;
    // forget "logged" marks for workouts that have dropped out of the window
    const ids = new Set(d.workouts.map((w) => w.id));
    for (const k of Object.keys(d.logged)) if (!ids.has(k)) delete d.logged[k];
    save();
    if (!was && r.ask) toast('Health Connect is connected', 2600);
    redraw();
  }
  function redraw() {
    const hsh = location.hash || '#/';
    if (hsh === '#/' || hsh === '#' || hsh.startsWith('#/day') || hsh.startsWith('#/settings')) F.app.render();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

  // ---- Today: what the ring recorded for this day ----
  function logIt(w, date) {
    const [label, , actId] = typeOf(w);
    F.quickLog(actId, { date, minutes: mins(w), note: actId ? '' : label, onSaved: () => { load().logged[w.id] = 1; save(); } });
  }
  function card(date) {
    if (!on()) return null;
    const d = load(), nights = sleepOn(date), works = workoutsOn(date), today = date === F.ui.today();
    const hrv = hrvOn(date), steps = stepsOn(date), miss = missing();
    if (!nights.length && !works.length && hrv === null && steps === null && !today) return null;
    const box = h('div', { class: 'card tight hc' });
    const ago = d.at ? Math.round((Date.now() - d.at) / 60000) : null;
    box.append(h('div', { class: 'row between' }, h('div', { class: 'eyebrow', text: 'From your ring · Health Connect' }),
      today ? h('button', { class: 'btn xs ghost', text: ago === null ? 'Read' : ago < 1 ? 'Just read' : ago < 60 ? `Read ${ago} min ago` : 'Read again', onClick: () => { refresh(true); toast('Reading Health Connect…', 1600); } }) : null));
    if (nights.length) {
      const total = nights.reduce((a, s) => a + asleep(s), 0), main = nights.reduce((a, s) => (mins(s) > mins(a) ? s : a));
      const st = main.st || {}, bits = [['deep', 'deep'], ['rem', 'REM'], ['light', 'light'], ['awake', 'awake']].filter(([k]) => st[k] > 0).map(([k, l]) => `${l} ${F.ui.dur(st[k])}`);
      box.append(h('div', { class: 'hc-row' }, h('span', { class: 'emo', text: '😴' }),
        h('div', { class: 't' }, h('b', { text: `Slept ${F.ui.dur(total)}` }),
          h('small', { text: `${clock(main.s)} – ${clock(main.e)}${nights.length > 1 ? ` · plus ${nights.length - 1} nap${nights.length > 2 ? 's' : ''}` : ''}${bits.length ? ' · ' + bits.join(' · ') : ''}` }))));
    } else if (!d.has || d.has.sleep !== false) box.append(h('div', { class: 'small muted', text: today ? 'No sleep from last night yet. The ring’s app may not have synced this morning.' : 'No sleep recorded for this night.' }));
    if (hrv !== null) {
      const usual = hrvUsual(date);
      box.append(h('div', { class: 'hc-row' }, h('span', { class: 'emo', text: '💓' }),
        h('div', { class: 't' }, h('b', { text: `HRV ${Math.round(hrv)} ms` }),
          h('small', { text: (nights.length ? 'Average while asleep' : 'Average overnight') + (usual !== null ? ` · your usual is ${Math.round(usual)} ms` : '') }))));
    }
    if (steps !== null) box.append(h('div', { class: 'hc-row' }, h('span', { class: 'emo', text: '👣' }),
      h('div', { class: 't' }, h('b', { text: `${F.ui.num(steps)} steps` }), h('small', { text: today ? 'So far today' : 'That day' }))));
    for (const w of works) {
      const [label, emo] = typeOf(w), done = !!d.logged[w.id];
      box.append(h('div', { class: 'hc-row' }, h('span', { class: 'emo', text: emo }),
        h('div', { class: 't' }, h('b', { text: `${label} · ${F.ui.dur(mins(w))}` }), h('small', { text: clock(w.s) + (w.title && w.title !== label ? ' · ' + w.title : '') })),
        done ? h('span', { class: 'pill green', text: 'logged' }) : h('button', { class: 'btn xs', text: 'Log it', onClick: () => logIt(w, date) })));
    }
    if (works.some((w) => !d.logged[w.id])) box.append(h('div', { class: 'tiny muted mt-s', text: 'Log it adds the workout to Forge so it counts toward the week. Everything else here stays on this phone.' }));
    if (today && miss.length) box.append(h('div', { class: 'callout sky small mt-s row between' }, h('span', { text: `Forge can also show ${listOf(miss)}.` }), h('button', { class: 'btn xs', text: 'Allow', onClick: connect })));
    return box;
  }

  // ---- Settings → Sleep & workouts ----
  function settingsBox() {
    const box = h('div'), d = load();
    if (!able()) {
      box.append(h('p', { class: 'small muted', text: bridge()
        ? 'This needs the newer version of the Android app. Install the update, then connect here.'
        : 'Sleep and workouts come from Health Connect through the Android app. In a browser there’s nothing to connect.' }));
      return box;
    }
    box.append(h('p', { class: 'small muted', text: 'Shows last night’s sleep, overnight heart rate variability, the day’s steps and workouts from your ring or watch on Today. Forge asks Health Connect for four things only, to read sleep, exercise, heart rate variability and steps, and what it reads stays on this phone: it is left out of sync and backups.' }));
    if (!d.on) {
      box.append(h('button', { class: 'btn primary', text: 'Connect Health Connect', onClick: connect }),
        d.sdk === 'update' ? h('div', { class: 'callout amber small mt', text: 'Health Connect needs an update from the Play Store before Forge can read it.' }) : null,
        d.sdk === 'none' ? h('div', { class: 'callout amber small mt', text: 'Health Connect isn’t available on this phone.' }) : null);
      return box;
    }
    const nights = new Set(d.sleep.map((s) => dayOf(s.e))).size, miss = missing();
    const hrvNights = [...new Set(d.sleep.map((s) => dayOf(s.e)))].filter((x) => hrvOn(x) !== null).length;
    box.append(h('div', { class: 'callout green small', text: `Connected. Last ${DAYS} days: ${nights} night${nights === 1 ? '' : 's'} of sleep, ${d.workouts.length} workout${d.workouts.length === 1 ? '' : 's'}, heart rate variability on ${hrvNights} night${hrvNights === 1 ? '' : 's'}, steps on ${d.steps.length} day${d.steps.length === 1 ? '' : 's'}.${d.at ? ' Read ' + new Date(d.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + '.' : ''}` }),
      d.error ? h('div', { class: 'callout amber small mt', text: 'The last read had a problem: ' + d.error }) : null,
      miss.length ? h('div', { class: 'callout sky small mt row between' }, h('span', { text: `Not allowed yet: ${listOf(miss)}.` }), h('button', { class: 'btn xs', text: 'Allow', onClick: connect })) : null,
      !d.sleep.length && !d.workouts.length && !d.hrv.length && !d.steps.length ? h('p', { class: 'small muted mt', text: 'Nothing came back. In the ring’s own app, check that sharing to Health Connect is switched on.' }) : null,
      h('div', { class: 'btngroup mt' },
        h('button', { class: 'btn sm', text: 'Read now', onClick: () => { refresh(true); toast('Reading Health Connect…', 1600); } }),
        h('button', { class: 'btn sm danger', text: 'Disconnect', onClick: disconnect })));
    return box;
  }

  return { able, on, load, refresh, got, card, settingsBox, sleepOn, workoutsOn, hrvOn, stepsOn, TYPES };
})();
