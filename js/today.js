/* Today: where you are, how the knees and back feel, this week's goals, the daily quests, fuel at a glance.
   The same page opens for a past day (#/day/2026-09-29) to catch up on anything that wasn't logged at the time. */
(() => {
  const { h, icon, toast, sheet, num, pill, progress } = F.ui;
  const LONG = { weekday: 'long', month: 'long', day: 'numeric' };
  const SHORT = { weekday: 'short', month: 'short', day: 'numeric' };
  const MD = { month: 'short', day: 'numeric' };
  const PLANE = String.fromCharCode(0x2708, 0xFE0E);   // the plane as a text glyph, so it takes the label's colour
  const forDay = (date) => (date === F.ui.today() ? '' : ' · ' + F.ui.fmtDate(date, SHORT));
  const tripText = (t) => (!t.end ? 'since ' + F.ui.fmtDate(t.start, MD) : t.start === t.end ? F.ui.fmtDate(t.start, MD) : F.ui.fmtDate(t.start, MD) + ' – ' + F.ui.fmtDate(t.end, MD));

  // Logging something another way supersedes the same session sitting open with nothing ticked — but only one for
  // that day, or a live one abandoned on an earlier day. Never today's session from a past day's page, or the reverse.
  function closeIdleActive(src, date) {
    const S = F.store.load(), A = S.active;
    if (!A || A.src !== src || F.activeProgress(A)) return;
    if (A.plan.date === date || (!A.backfill && A.plan.date < date)) { S.active = null; F.timer.stopRest(); F.store.save(); }
  }
  function quickComplete(task, date) {
    closeIdleActive(task.session, date);
    const tpl = F.data.templateFor(task.session, date);
    const c = F.data.ctx(date);
    const entries = task.session === 'pt'
      ? (F.store.load().settings.ptRoutine || F.data.prog().ptDefault).map((x) => ({ ex: x.ex, kind: 'list', sets: Array.from({ length: x.sets || 1 }, () => ({ done: true })) }))
      : [];
    const rec = { date, tpl: tpl.id, src: task.session, title: tpl.name, icon: tpl.icon, tags: tpl.tags, stat: tpl.stat, met: tpl.met, phase: c.phase, loc: c.loc,
      minutes: task.min || tpl.est, kcal: F.game.kcal(tpl.met, task.min || tpl.est), entries, auto: true, taskId: task.id };
    const x = F.game.sessionXP(rec);
    rec.xp = x.xp; rec.split = x.split;
    F.store.addSession(rec);
    F.ui.xpFloat(rec.xp + task.xp, F.data.stat(task.stat).icon);
    F.timer.sfx('pop');
    toast(`${task.label} logged${forDay(date)}`, 2600, { label: 'Undo', run: () => { F.store.removeSession(rec.id); F.app.render(); } });
    F.game.afterChange();
  }
  // One tap from outside the page (the Android widget's PT button): the same as ticking the quest on Today.
  F.tickTask = (id, date = F.ui.today()) => {
    const t = F.game.tasksFor(date).find((x) => x.id === id && x.kind === 'session');
    if (!t) return;
    const day = F.game.compute().days[date];
    if (day && day.tasks && day.tasks.has(id)) { toast(`${t.label} is already done today`, 2400); return; }
    quickComplete(t, date);
    F.app.render();
  };
  function undoTask(task, date) {
    const S = F.store.load();
    const autos = S.sessions.filter((x) => x.date === date && x.auto && x.taskId === task.id);
    if (!autos.length) { toast('Logged from a full session — edit it in Train → History', 3000); return false; }
    autos.forEach((x) => F.store.removeSession(x.id));
    return true;
  }

  // Formal PT (a clinic or PT Pilates session) counts as PT: it satisfies the PT-routine daily and logs as exercise.
  // Settings → Program can let it cover the daily holds and roll & stretch too.
  const isFormal = (x) => x.act === 'pt_visit' || (x.tags || []).includes('formalpt');
  const formalOn = (date) => F.store.sessionsOn(date).find(isFormal) || null;
  function formalMinutes() {
    const ss = F.store.load().sessions;
    for (let i = ss.length - 1; i >= 0; i--) if (isFormal(ss[i])) return ss[i].minutes || 60;
    return 60;
  }
  function logFormal(date) {
    closeIdleActive('pt', date);
    const P = F.data.prog(), S = F.store.load();
    const act = P.activities.find((a) => a.id === 'pt_visit');
    const minutes = formalMinutes();
    const rec = { date, tpl: null, act: act.id, title: act.label, icon: act.icon, tags: act.tags.slice(), stat: act.stat, met: act.met, phase: S.settings.phase,
      loc: F.store.location(date), minutes, kcal: F.game.kcal(act.met, minutes), entries: [], prs: [] };
    const x = F.game.sessionXP(rec);
    rec.xp = x.xp; rec.split = x.split;
    F.store.addSession(rec);
    const ptTask = P.dailyTasks.find((t) => t.id === 'pt');
    F.ui.xpFloat(rec.xp + (ptTask ? ptTask.xp : 0), '🛡️');
    F.timer.sfx('pop');
    toast(`Formal PT logged${forDay(date)} · ${minutes} min — PT routine covered`, 3200, { label: 'Edit', run: () => F.formalSheet(date) });
    F.game.afterChange();
    F.app.render();
  }
  // From the "Log PT?" reminder: one tap logs the visit, unless it's there already.
  F.logFormalOnce = (date) => { if (formalOn(date)) toast('Formal PT is already logged today', 2400); else logFormal(date); };
  // forge://do/ptpick: straight to the PT exercise picker — one exercise counts.
  F.pickPT = (date) => { const q = F.data.prog().quotas.find((x) => x.id === 'pt') || {}; F.exercisePicker({ date, title: q.label || 'PT', cats: q.cats || ['pt'], onPick: (e) => F.quickSets(e.id, { date }) }); };
  F.formalSheet = (date) => {
    const rec = formalOn(date);
    if (!rec) return;
    const minIn = F.ui.numIn(rec.minutes, { step: 5 });
    const notes = h('textarea', { placeholder: 'Notes (optional)', style: { minHeight: '50px' } });
    notes.value = rec.notes || '';
    const sh = sheet(h('div', { class: 'stack' },
      h('h2', { text: '🩺 Formal PT' }),
      h('p', { class: 'small muted', text: 'Counts as your PT for the day, so the home PT routine is covered.' }),
      h('label', { class: 'field' }, h('span', { text: 'Minutes' }), minIn), notes,
      h('div', { class: 'btngroup' },
        h('button', { class: 'btn primary', text: 'Save', onClick: () => {
          const minutes = Math.max(5, +minIn.value || rec.minutes);
          const patch = { minutes, kcal: F.game.kcal(rec.met, minutes), notes: notes.value.trim() };
          const x = F.game.sessionXP(Object.assign({}, rec, patch));
          F.store.updateSession(rec.id, Object.assign(patch, { xp: x.xp, split: x.split }));
          sh.close(); F.game.afterChange(); F.app.render();
        } }),
        h('button', { class: 'btn danger', text: 'Not a PT day', onClick: () => { F.store.removeSession(rec.id); sh.close(); F.app.render(); } }))));
  };

  // When travel mode was on: add a trip after the fact, or change or remove one. Days away use the travel kit and
  // scale that week's quests, exactly as if travel mode had been on at the time.
  F.tripSheet = ({ trip = null, date } = {}) => {
    const today = F.ui.today();
    date = date || today;
    // A trip can be set ahead of time: travel mode then turns on and off by itself on those dates.
    const ahead = !trip && date > today;
    const startIn = h('input', { type: 'date', value: trip ? trip.start : date });
    const endIn = h('input', { type: 'date', value: trip ? trip.end || (trip.start > today ? trip.start : today) : date });
    const still = h('input', { type: 'checkbox', checked: trip ? !trip.end : date === today });
    let kit = (trip && trip.kit) || F.store.load().settings.travelLoc || 'room';
    const kitRow = h('div', { class: 'field' }, h('span', { class: 'small muted', text: 'Where you’ll train' }),
      F.ui.seg(['room', 'hotelgym'].map((l) => ({ v: l, label: F.data.loc(l).icon + ' ' + F.data.loc(l).label })), kit, (v) => { kit = v; }));
    const endField = h('label', { class: 'field' }, h('span', { text: 'Last day away' }), endIn);
    const note = h('div', { class: 'callout small' });
    const read = () => ({ a: F.ui.isDate(startIn.value) ? startIn.value : null, b: still.checked ? null : F.ui.isDate(endIn.value) ? endIn.value : '' });
    const problem = ({ a, b }) => (!a || b === '' ? 'Set the dates.'
      : b && b < a ? 'The last day away has to be on or after the first.' : '');
    const paint = () => {
      endField.hidden = still.checked;
      const r = read(), bad = problem(r);
      const future = !bad && r.a > today, open = !bad && !r.b;
      kitRow.hidden = !!bad || !(open || r.b >= today);   // a trip that's over keeps the kit picked on its days
      const n = bad ? 0 : F.ui.daysBetween(r.a, r.b || (future ? r.a : today)) + 1;
      note.className = 'callout small' + (bad ? ' amber' : ' sky');
      note.textContent = bad || (future
        ? `Travel mode turns on by itself on ${F.ui.fmtDate(r.a, MD)}${open ? ' and stays on until you tap Back home' : ` and off after ${F.ui.fmtDate(r.b, MD)} — ${n} day${n === 1 ? '' : 's'}`}. Exercise picks for those days use your travel kit, and the weekly goals scale to the days away.`
        : `${n} day${n === 1 ? '' : 's'} in travel mode${open ? ' so far, and it stays on until you tap Back home' : ''}. Exercise picks for those days use your travel kit, and the weekly goals scale to the days away.`);
    };
    for (const el of [startIn, endIn, still]) { el.addEventListener('input', paint); el.addEventListener('change', paint); }
    const done = (msg) => { sh.close(); toast(msg, 2600); F.game.afterChange(); F.app.render(); };
    const sh = sheet(h('div', { class: 'stack' },
      h('h2', { text: trip ? '✈️ Trip dates' : ahead ? '✈️ Plan a trip' : '✈️ When were you away?' }),
      h('p', { class: 'small muted', text: trip ? 'Change when this trip starts or ends, or remove it.' : ahead ? 'Set the days you’ll be away. Nothing changes until the first day.' : 'Travel mode wasn’t on at the time? Set the days you were away.' }),
      h('div', { class: 'fieldrow' }, h('label', { class: 'field' }, h('span', { text: 'First day away' }), startIn), endField),
      h('label', { class: 'toggle' }, still, 'No end date yet'),
      kitRow,
      note,
      h('div', { class: 'btngroup' },
        h('button', { class: 'btn primary', text: 'Save', onClick: () => {
          const r = read(), bad = problem(r);
          if (bad) { toast(bad, 2600); return; }
          F.store.setTrip(trip, r.a, r.b, kitRow.hidden ? null : kit);
          done('Travel mode set: ' + tripText({ start: r.a, end: r.b }));
        } }),
        trip ? h('button', { class: 'btn danger', text: trip && trip.start > today ? 'Remove this trip' : 'Wasn’t away — remove', onClick: () => { F.store.removeTrip(trip); done('Trip removed'); } }) : null)));
    paint();
  };

  // Sick days: add a spell after the fact, or change or remove one. Tapping 🤒 Sick on Today starts one with no end.
  F.sickSheet = ({ spell = null, date } = {}) => {
    const today = F.ui.today();
    date = date || today;
    const startIn = h('input', { type: 'date', max: today, value: spell ? spell.start : date });
    const endIn = h('input', { type: 'date', max: today, value: spell ? spell.end || today : date });
    const still = h('input', { type: 'checkbox', checked: spell ? !spell.end : date === today });
    const endField = h('label', { class: 'field' }, h('span', { text: 'Last sick day' }), endIn);
    const note = h('div', { class: 'callout small' });
    const read = () => ({ a: F.ui.isDate(startIn.value) ? startIn.value : null, b: still.checked ? null : F.ui.isDate(endIn.value) ? endIn.value : '' });
    const problem = ({ a, b }) => (!a || b === '' ? 'Set the dates.' : a > today || (b && b > today) ? 'Sick days can’t be set ahead.'
      : b && b < a ? 'The last sick day has to be on or after the first.' : '');
    const paint = () => {
      endField.hidden = still.checked;
      const r = read(), bad = problem(r);
      const n = bad ? 0 : F.ui.daysBetween(r.a, r.b || today) + 1;
      note.className = 'callout small' + (bad ? ' amber' : ' purple');
      note.textContent = bad || `${n} sick day${n === 1 ? '' : 's'}${r.b ? '' : ' so far, and it stays on until you tap Feeling better'}. On those days the PT and stretch quests are off, the streak waits, and that week’s goals shrink with the days off.`;
    };
    for (const el of [startIn, endIn, still]) { el.addEventListener('input', paint); el.addEventListener('change', paint); }
    const done = (msg) => { sh.close(); toast(msg, 2600); F.game.afterChange(); F.app.render(); };
    const sh = sheet(h('div', { class: 'stack' },
      h('h2', { text: spell ? '🤒 Sick days' : '🤒 When were you sick?' }),
      h('p', { class: 'small muted', text: spell ? 'Change when this started or ended, or remove it.' : 'Set the days you were ill. Anything you logged on them still counts.' }),
      h('div', { class: 'fieldrow' }, h('label', { class: 'field' }, h('span', { text: 'First sick day' }), startIn), endField),
      h('label', { class: 'toggle' }, still, 'Still sick'),
      note,
      h('div', { class: 'btngroup' },
        h('button', { class: 'btn primary', text: 'Save', onClick: () => {
          const r = read(), bad = problem(r);
          if (bad) { toast(bad, 2600); return; }
          F.store.setSick(spell, r.a, r.b);
          done('Sick days set: ' + tripText({ start: r.a, end: r.b }));
        } }),
        spell ? h('button', { class: 'btn danger', text: 'Wasn’t sick — remove', onClick: () => { F.store.removeSick(spell); done('Sick days removed'); } }) : null)));
    paint();
  };

  // The + button. It logs for the day on screen, and can be pointed at yesterday or any earlier day.
  F.quickMenu = () => {
    const S = F.store.load(), today = F.ui.today(), yest = F.ui.addDays(today, -1);
    let date = F.app.viewDate();
    const body = h('div');
    const sh = sheet(body);
    const item = (emo, title, sub, fn) => h('div', { class: 'item', onClick: () => { sh.close(); fn(); } }, h('span', { class: 'emo', text: emo }), h('div', { class: 't' }, h('b', { text: title }), h('small', { text: sub })));
    function draw() {
      const past = date !== today, other = past && date !== yest;
      const dateIn = h('input', { type: 'date', class: 'dayjump', value: date, max: today, 'aria-label': 'Day to log for' });
      dateIn.addEventListener('change', () => { date = F.ui.dayArg(dateIn.value); draw(); });
      body.innerHTML = '';
      body.append(h('h2', { text: 'Log something' }),
        h('div', { class: 'row', style: { gap: '8px' } },
          F.ui.seg([{ v: today, label: 'Today' }, { v: yest, label: 'Yesterday' }, { v: 'other', label: 'Another day' }], other ? 'other' : date,
            (v) => { date = v !== 'other' ? v : other ? date : F.ui.addDays(today, -2); draw(); }),
          other ? dateIn : null),
        past ? h('div', { class: 'small muted mt-s', text: `Saves to ${F.ui.fmtDate(date, LONG)}.` }) : null,
        h('div', { class: 'list mt' },
          item('⚡', 'Quick sets', 'A few sets of any exercise — no session, no timer', () => F.exercisePicker({ date, title: 'Quick sets', onPick: (e) => F.quickSets(e.id, { date }) })),
          item('🥋', 'Activity', 'Krav class, walk, ride, run, PT visit, anything', () => F.quickLog(null, { date })),
          item('🚶', 'Walk', 'Minutes, distance or steps', () => F.quickLog('walk', { date })),
          item('🍗', 'Food', 'Meals, protein, treats', () => F.foodSheet(date)),
          item('💧', 'Water', 'A glass, a bottle, any amount', () => F.waterSheet(date)),
          S.activeFast
            ? item('⏳', 'Fast in progress', 'Stages, end it, or fix when it started', () => { location.hash = '#/fuel'; })
            : item('⏳', 'Start a fast', 'From now, or from when you last ate', () => F.fastSheet()),
          item('📏', 'Measurements', 'Monthly tape check-in', () => F.measureSheet(null, { date })),
          past ? item('📅', 'Open ' + F.ui.fmtDate(date, SHORT), 'Tick that day’s PT, holds, check-in and sessions', () => { location.hash = '#/day/' + date; }) : null));
    }
    draw();
  };

  // Seven days at a glance: what each earned, which were missed or covered by a freeze. Tap one to open it.
  function dayStrip(date, C) {
    const today = F.ui.today();
    const end = F.ui.daysBetween(date, today) <= 6 ? today : F.ui.addDays(date, 3);
    const strip = h('nav', { class: 'daystrip', 'aria-label': 'Pick a day' });
    const empty = [];
    for (let i = 6; i >= 0; i--) {
      const d = F.ui.addDays(end, -i), rec = C.days[d];
      const state = rec && rec.active ? 'done' : F.game.sickDay(d) ? 'sick' : C.streak.frozen.has(d) ? 'frozen' : d === today ? 'open' : d < C.firstDay ? 'pre' : 'miss';
      if (state === 'miss' || state === 'frozen') empty.push(d);
      const xp = rec ? Math.round(rec.xp) : 0;
      const mark = state === 'sick' ? '🤒' : state === 'frozen' ? '❄️' : xp ? '+' + F.ui.compact(xp) : state === 'pre' ? '' : '○';
      const says = { done: `${num(xp)} XP`, frozen: 'covered by a streak freeze', sick: 'sick day, streak paused', open: 'no activity logged yet', pre: 'before you started', miss: 'no activity logged' }[state];
      const away = F.store.isTravel(d);   // a small plane marks the days travel mode covers
      strip.append(h('a', { class: `ds-day ${state}${d === date ? ' sel' : ''}${d === today ? ' today' : ''}${away ? ' trip' : ''}`, href: d === today ? '#/' : '#/day/' + d,
        'aria-label': `${F.ui.fmtDate(d, LONG)}: ${says}${away ? ', travel day' : ''}`, 'aria-current': d === date ? 'date' : null },
        h('small', { text: d === today ? 'Today' : (away ? PLANE : '') + F.ui.DAYS[F.ui.dow(d)].slice(0, 3) }), h('b', { text: String(F.ui.parse(d).getDate()) }), h('i', { text: mark })));
    }
    return { strip, empty };
  }

  F.views.today = (dateArg) => {
    const S = F.store.load(), P = F.data.prog(), C = F.game.compute();
    const today = F.ui.today();
    const date = F.ui.dayArg(dateArg), past = date !== today;
    // The day an action lands on: this page's day for a past day, otherwise today as of the tap — a Today page
    // left open past midnight must not log to yesterday.
    const D = () => (past ? date : F.ui.today());
    const start = (id) => (past ? F.startSession(id, { date }) : F.startSession(id));
    const wrap = h('div', { class: 'stack', style: { gap: '14px' } });
    const inj = S.profile.injuries || {};

    // ----- the week, and the way back to a day that wasn't logged -----
    const ds = dayStrip(date, C);
    const names = ds.empty.filter((d) => F.ui.daysBetween(d, today) <= 3).map((d) => F.ui.DAYS[F.ui.dow(d)].slice(0, 3));
    wrap.append(h('div', null, ds.strip,
      !past && names.length ? h('div', { class: 'small muted mt-s', text: `No activity logged on ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]} — if you did something, tap the day to fill it in.` }) : null));

    // ----- resume banner -----
    if (S.active && (!past || S.active.plan.date === date)) {
      const A = S.active;
      const fill = A.backfill || past;
      const mins = Math.round(F.activeMs(A) / 60000);
      const discard = async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (!(await F.ui.confirmDlg(`Discard ${A.plan.title}?`, { ok: 'Discard', danger: true, sub: 'Nothing from it gets logged.' }))) return;
        S.active = null; F.timer.stopRest(); F.store.saveNow(); F.app.render();
      };
      wrap.append(h('a', { class: 'card glow row nowrap', href: '#/play', style: { color: 'inherit' }, onClick: past ? (ev) => { ev.preventDefault(); F.startSession(A.src, { date }); } : null },
        h('span', { style: { fontSize: '1.6rem' }, text: A.plan.icon }),
        h('div', { class: 'grow' }, h('b', { text: (fill ? 'Finish logging ' : 'Resume ') + A.plan.title }),
          h('div', { class: 'small muted', text: fill ? `For ${F.ui.fmtDate(A.plan.date, SHORT)} — not saved until you finish` : A.fresh ? 'Open · nothing logged yet, the clock hasn’t started' : `${A.pausedAt ? 'Paused · ' : ''}${F.ui.dur(mins)} on the clock · opened ${F.ui.relDay(A.plan.date)}` })),
        h('button', { class: 'btn sm ghost', 'aria-label': 'Discard this session', title: 'Discard', onClick: discard }, icon('x', 14)),
        h('span', { class: 'btn sm primary' }, icon('play', 14), 'Resume')));
    }

    // ----- hero -----
    const travel = F.store.isTravel(date);
    const trip = travel ? F.store.tripOn(date) : null;
    const locbar = h('div', { class: 'locbar' });
    const setLoc = (fn) => { fn(); F.store.save(); F.app.render(); };
    const todayLoc = F.store.location(date);
    const base = F.store.baseOn(date);                       // a second home base: full home goals, its own kit
    const coming = past || travel ? null : F.store.nextTrip(date);
    const planLine = past || travel ? null : h('div', { class: 'small muted mt-s' },
      coming ? `✈️ Trip ${tripText(coming).replace(/^since /, 'from ')}: travel mode turns on by itself. ` : null,
      coming ? h('button', { class: 'btn xs ghost', text: 'Change', onClick: () => F.tripSheet({ trip: coming }) }) : null,
      h('button', { class: 'btn xs ghost', text: coming ? 'Another trip' : 'Plan a trip', onClick: () => F.tripSheet({ date: F.ui.addDays(F.ui.today(), 1) }) }));
    const baseLine = base && !travel ? h('div', { class: 'small muted mt-s' }, `🏡 At ${base.label}: exercise picks use the equipment you listed for it, and the weekly goals stay as they are at home. `,
      h('a', { class: 'btn xs ghost', href: '#/settings/places', text: 'Edit' })) : null;
    if (!travel) {
      for (const l of ['home', 'gym']) {
        const L = F.data.loc(l);
        locbar.append(h('button', { class: todayLoc === l ? 'on' : '', onClick: () => { F.store.setLocation(D(), l); F.app.render(); } }, l === 'gym' ? L.icon + ' Gym day' : base ? '🏡 ' + base.label : L.icon + ' ' + L.label));
      }
      locbar.append(past
        ? h('button', { class: 'trip', onClick: () => F.tripSheet({ date }) }, '✈️ Was away')
        : h('button', { class: 'trip', onClick: () => setLoc(() => {
          F.store.startTrip(D());
          toast('Travel mode on — exercise picks use your travel kit and weekly goals scale down.', 4500, { label: 'Left earlier?', run: () => F.tripSheet({ trip: F.store.tripOn(F.ui.today()) }) });
        }) }, '✈️ Travelling'));
    } else {
      // The kit is kept per day, so a past day can differ; on Today it also becomes the default for the rest of the trip.
      for (const l of ['room', 'hotelgym']) {
        const L = F.data.loc(l);
        locbar.append(h('button', { class: 'trip ' + (todayLoc === l ? 'on' : ''), onClick: () => setLoc(() => { if (!past) { S.settings.travelLoc = l; if (trip) trip.kit = l; } F.store.setLocation(D(), l); }) }, L.icon + ' ' + L.label));
      }
      locbar.append(past
        ? h('button', { onClick: () => F.tripSheet({ trip, date }) }, '✈️ Away ' + tripText(trip), icon('edit', 13))
        : h('button', { onClick: () => setLoc(() => { F.store.endTrip(D()); toast('Welcome home.'); }) }, '🏠 Back home'));
    }
    // Sick: one tap on Today starts a spell that lasts until Feeling better; a past day opens the dates.
    const spell = F.store.sickOn(date);
    if (!spell) locbar.append(past
      ? h('button', { class: 'sick', onClick: () => F.sickSheet({ date }) }, '🤒 Was sick')
      : h('button', { class: 'sick', onClick: () => {
        F.store.startSick(D());
        toast('Sick day on — rest. Nothing is owed until you tap Feeling better.', 4500, { label: 'Started earlier?', run: () => F.sickSheet({ spell: F.store.sickOn(F.ui.today()) }) });
        F.game.afterChange(); F.app.render();
      } }, '🤒 Sick'));
    const sickDays = spell ? F.ui.daysBetween(spell.start, spell.end || today) + 1 : 0;
    const sickCard = !spell ? null : h('div', { class: 'callout purple' },
      h('b', { text: past ? `🤒 Sick day · ${tripText(spell)}` : `🤒 Sick ${tripText(spell)}${sickDays > 1 ? ` · day ${F.ui.daysBetween(spell.start, today) + 1}` : ''}` }),
      h('div', { class: 'small mt-s', text: past
        ? 'The PT and stretch quests were off, the streak waited, and that week’s goals shrank with the days off. Anything logged here still counts.'
        : 'Rest comes first. The PT and stretch quests are off, the streak waits without spending a freeze, this week’s goals shrink with each day off, and the weekly and fasting reminders stay quiet. Water still counts.' }),
      h('div', { class: 'btngroup mt-s' },
        past ? null : h('button', { class: 'btn sm primary', text: 'Feeling better', onClick: () => { F.store.endSick(D()); toast('Welcome back. Ease in — one easy thing counts.', 3200); F.game.afterChange(); F.app.render(); } }),
        h('button', { class: 'btn sm ghost', text: 'Change dates', onClick: () => F.sickSheet({ spell: F.store.sickOn(date) || spell, date }) })));
    // Gym day: exercise picks use the gym's kit, and the next gym session (A or B) is a tap away until one is logged —
    // or the recovery session, if the knees or back flared.
    const gymHint = () => {
      const id = F.data.nextGym(date), r = id && F.data.resolveSession(id, F.data.ctx(date)), g = r && (r.flare ? r.flare.tpl : r.tpl);
      return h('div', { class: 'small muted mt-s' }, `Gym day: exercise picks use the gym’s kit (cables, pulldown, machines).${past ? '' : ' Tomorrow goes back to home.'} `,
        g ? h('button', { class: 'btn xs ghost', text: g.icon + ' ' + g.name, onClick: () => F.previewSession(g.id, { date: D() }) }) : null);
    };
    if (past) {
      const rec = C.days[date];
      const next = F.ui.addDays(date, 1);
      const dateIn = h('input', { type: 'date', class: 'dayjump', value: date, max: today, 'aria-label': 'Jump to a date' });
      dateIn.addEventListener('change', () => { const d = F.ui.dayArg(dateIn.value); location.hash = d === today ? '#/' : '#/day/' + d; });
      const status = rec && rec.active
        ? h('div', { class: 'small green mt-s', text: `Logged so far: ${F.ui.dur(rec.min)} · +${num(rec.xp)} XP` })
        : spell ? null
        : C.streak.frozen.has(date)
          ? h('div', { class: 'small mt-s', text: '❄️ A streak freeze covered this day. Log what you did and the freeze comes back.' })
          : h('div', { class: 'small muted mt-s', text: 'No activity logged for this day yet. A session, PT or a walk here counts toward your streak and that week’s quests.' });
      wrap.append(h('div', { class: 'hero past' },
        h('div', { class: 'greet', text: 'Catching up · ' + F.ui.relDay(date) }),
        h('h1', { text: F.ui.fmtDate(date, { weekday: 'long', month: 'short', day: 'numeric' }) }),
        h('div', { class: 'small muted', text: 'Anything you tick or log on this page is saved to this day.' }),
        h('div', { class: 'row mt', style: { gap: '8px' } },
          h('a', { class: 'btn sm', href: '#/day/' + F.ui.addDays(date, -1) }, icon('back', 14), 'Day before'),
          next === today ? null : h('a', { class: 'btn sm', href: '#/day/' + next }, 'Day after', icon('chevron', 14)),
          h('a', { class: 'btn sm primary', href: '#/' }, 'Back to today'),
          dateIn),
        locbar,
        travel ? h('div', { class: 'small muted mt-s', text: 'Travel day: exercise picks use the travel kit picked here, and that week’s goals scale to the days away.' })
          : todayLoc === 'gym' ? gymHint() : baseLine,
        status));
    } else {
      const hr = new Date().getHours();
      const greet = (hr < 5 ? 'Late night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening') + (S.profile.name ? ', ' + S.profile.name : '');
      wrap.append(h('div', { class: 'hero' },
        h('div', { class: 'greet', text: greet + ' · ' + F.ui.fmtDate(date, LONG) }),
        h('h1', { text: C.streak.current >= 2 ? `Day ${C.streak.current} of the streak` : C.streak.activeToday ? 'On the board today' : spell ? 'Rest up' : 'Let’s get a rep in' }),
        h('div', { class: 'row small muted' }, h('span', { text: `Level ${C.level.level} ${C.level.title}` }), h('span', { text: '·' }), h('span', { text: `${num(C.level.need - C.level.into)} XP to level ${C.level.level + 1}` }),
          C.streak.freezes ? h('span', { title: 'Streak freezes banked — a missed day spends one instead of breaking the streak', text: '· ' + '❄️'.repeat(C.streak.freezes) }) : null),
        h('div', { class: 'mt-s' }, h('div', { class: 'xpbar', style: { height: '8px' } }, h('i', { style: { width: C.level.pct * 100 + '%' } }))),
        locbar,
        travel ? h('div', { class: 'small muted mt-s' }, `Travel mode ${tripText(trip)}: exercise picks and sessions use your travel kit, and the weekly goals scale to the days away. `,
          h('button', { class: 'btn xs ghost', text: 'Change dates', onClick: () => F.tripSheet({ trip: F.store.tripOn(F.ui.today()) }) }))
          : todayLoc === 'gym' ? gymHint() : baseLine,
        planLine));
    }

    if (sickCard) wrap.append(sickCard);

    // ----- a plan update that's waiting, and any fixed appointment that day -----
    const planCard = past ? null : F.plan.card();
    if (planCard) wrap.append(planCard);
    const fixedLine = F.plan.dayLine(date);
    if (fixedLine) wrap.append(h('div', { class: 'card tight' }, fixedLine));

    // ----- check-in -----
    const ci = F.store.checkin(date);
    const ciCard = h('div', { class: 'card' });
    const drawCheckin = (editing) => {
      ciCard.innerHTML = '';
      const cur = Object.assign({ knee: 0, back: 0, energy: 1 }, F.store.checkin(date) || {});
      if (F.store.checkin(date) && !editing) {
        const face = (v) => ['🙂', '😐', '😣'][v];
        const bits = [];
        if (inj.knee) bits.push('Knees ' + face(cur.knee));
        if (inj.lumbar) bits.push('Back ' + face(cur.back));
        bits.push('Energy ' + ['😴', '🙂', '⚡'][cur.energy]);
        ciCard.append(h('div', { class: 'row between' }, h('div', null, h('div', { class: 'eyebrow', text: 'Checked in' }), h('div', { text: bits.join('   ') })), h('button', { class: 'btn xs ghost', text: 'Edit', onClick: () => drawCheckin(true) })));
        if (cur.knee >= 2 || cur.back >= 2) {
          const knee = cur.knee >= 2, rec = F.data.session(knee ? 'flare_knee' : 'flare_back');
          ciCard.append(h('div', { class: 'callout red small mt-s' }, `${knee ? 'Knees' : 'Back'} flared — anything that loads ${knee ? 'them' : 'it'} is filtered out ${past ? 'for this day' : 'today'}. A recovery session keeps the streak and earns bonus XP. `,
            rec ? h('button', { class: 'btn xs', text: rec.icon + ' ' + rec.name, onClick: () => F.previewSession(rec.id, { date: D() }) }) : null));
        }
        else if (cur.knee === 1 || cur.back === 1) ciCard.append(h('div', { class: 'callout amber small mt-s', text: past ? 'Grumpy that day — gentler exercise options are picked first.' : 'Grumpy today — gentler exercise options are picked first. Stop anything sharp.' }));
        if (cur.energy === 0) ciCard.append(h('div', { class: 'callout sky small mt-s', text: 'Low energy: optional sets are trimmed. Showing up counts — full credit.' }));
        return;
      }
      const vals = Object.assign({}, cur);
      const row = (key, label, opts) => {
        const box = h('div', { class: 'ci-opts' });
        opts.forEach(([v, emo, txt, tone]) => box.append(h('button', { class: (vals[key] === v ? 'on ' : '') + tone, onClick: () => { vals[key] = v; box.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === opts.findIndex((o) => o[0] === v))); } }, h('b', { text: emo }), txt)));
        return h('div', { class: 'ci-row' }, h('span', { text: label }), box);
      };
      const body = h('div', { class: 'checkin' });
      const pain = [[0, '🙂', 'Good', 'g'], [1, '😐', 'Grumpy', 'a'], [2, '😣', 'Flared', 'r']];
      if (inj.knee) body.append(row('knee', 'Knees', pain));
      if (inj.lumbar) body.append(row('back', 'Back', pain));
      body.append(row('energy', 'Energy', [[0, '😴', 'Low', 'a'], [1, '🙂', 'OK', 'g'], [2, '⚡', 'High', 'g']]));
      ciCard.append(h('div', { class: 'eyebrow', text: past ? 'Check-in · how that day felt' : 'Morning check-in' }), body,
        h('button', { class: 'btn primary block mt', text: 'Save check-in', onClick: () => {
          F.store.setCheckin(D(), vals);
          F.ui.xpFloat(10, '📋');
          F.game.afterChange();
          F.app.render();
        } }));
    };
    drawCheckin(false);
    wrap.append(ciCard);

    // ----- sleep and workouts the ring recorded (Health Connect, Android app only) -----
    const hc = F.health.card(date);
    if (hc) wrap.append(hc);

    // ----- this week: the goals, each once a week to start; any single thing of that kind counts -----
    const ws = F.ui.weekStart(date), thisWeek = ws === F.ui.weekStart(today);
    const wk = C.weeks[ws] || F.game.weekQuotas(ws, C.days, S);
    const fuelHref = past ? '#/fuel/' + date : '#/fuel';
    const budget = F.game.treatBudget();
    // The whole session behind a goal or quest (the PT routine, the day's holds or stretch), on top of the picker.
    const whole = (sid) => { const tpl = F.data.templateFor(sid, D()); return { icon: tpl.icon, label: tpl.name, sub: past ? 'Fill in the whole session' : 'The whole session, in the player', run: () => start(sid) }; };
    const pickOne = (title, cats, sid) => F.exercisePicker({ date: D(), title, cats, whole: sid ? whole(sid) : null, onPick: (e) => F.quickSets(e.id, { date: D() }) });
    // Tapping a goal goes straight to logging one thing of that kind.
    const goalAct = (q) => {
      const def = P.quotas.find((x) => x.id === q.id) || {};
      if (def.cats && def.cats.length) pickOne(q.label, def.cats, def.whole);
      else if (def.log) F.quickLog(def.log, { date: D() });
      else if (def.session) {
        // a flared knee or back swaps it for the recovery session
        const r = F.data.resolveSession(def.session, F.data.ctx(D()));
        if (r && r.flare) toast(`${r.flare.why} — ${r.flare.tpl.name} instead`, 2600);
        F.previewSession(r ? (r.flare ? r.flare.id : r.id) : def.session, { date: D() });
      }
      else if (q.kind === 'fast') { if (S.activeFast) location.hash = '#/fuel'; else F.fastSheet(); }
      else location.hash = fuelHref;
    };
    // #/do/goal/<id>: a weekly-goal tile on the Android widget does what tapping the goal here does.
    F.goalAct = (id) => { const q = wk && wk.list.find((x) => x.id === id && x.target); if (q) goalAct(q); };
    if (wk) {
      const grid = h('div', { class: 'wq' });
      for (const q of wk.list) {
        if (!q.target) continue;
        let val, pct;
        if (q.kind === 'sugar') { val = h('div', { class: 'val', text: num(q.extra ? q.extra.used : 0, 1) }, h('small', { text: ` / ${num(budget, 1)} treats` })); pct = q.extra && budget ? Math.min(1, q.extra.used / budget) : 0; }
        else { val = h('div', { class: 'val', text: num(q.done) }, h('small', { text: ' / ' + q.target })); pct = q.done / q.target; }
        grid.append(h('button', { class: 'w' + (q.met ? ' met' : ''), onClick: () => goalAct(q), 'aria-label': `${q.label}: ${q.met ? 'done' : 'log one'}` },
          h('div', { class: 'top' }, h('span', { text: q.icon + ' ' + q.label }), h('span', { text: q.met ? '✓' : '＋' })), val,
          progress(pct, q.kind === 'sugar' ? (pct > 1 ? 'red' : 'green') : q.met ? 'green' : '')));
      }
      const offer = !past && F.game.rampOffer();
      const met = wk.list.filter((q) => q.target && q.met).length, tot = wk.list.filter((q) => q.target).length;
      wrap.append(h('div', null, h('div', { class: 'section-title' }, h('h2', { text: thisWeek ? 'This week' : 'Week of ' + F.ui.fmtDate(ws, { month: 'short', day: 'numeric' }) }), h('span', { class: 'small muted', text: `${met} / ${tot} · all of them +${P.perfectXP} XP` })),
        offer ? h('div', { class: 'callout green mb row between' }, h('span', { text: `${offer.icon} ${offer.label}: done three weeks in a row. Make it ${offer.target + 1}× a week from Monday?` }),
          h('div', { class: 'row', style: { gap: '6px' } },
            h('button', { class: 'btn xs primary', text: `${offer.target + 1}× a week`, onClick: () => { F.game.raiseGoal(offer.id); toast(`${offer.label}: ${offer.target + 1}× a week from Monday`, 2600); F.app.render(); } }),
            h('button', { class: 'btn xs ghost', text: 'Not yet', onClick: () => { F.game.snoozeRamp(offer.id); F.app.render(); } }))) : null,
        grid,
        h('div', { class: 'small muted mt-s', text: 'Tap a goal to log one thing of that kind — a single exercise counts.' }),
        wk.sickDays ? h('div', { class: 'small muted mt-s', text: `🤒 ${wk.sickDays} sick day${wk.sickDays > 1 ? 's' : ''} ${thisWeek ? 'this' : 'that'} week — targets scaled, and a goal missed ${thisWeek ? 'this' : 'that'} week doesn’t count against you.` }) : null,
        wk.travelDays ? h('div', { class: 'small muted mt-s', text: `${wk.travelDays} travel day${wk.travelDays > 1 ? 's' : ''} ${thisWeek ? 'this' : 'that'} week — targets scaled.` }) : null));
    }

    // ----- what was logged that day; quick sets of one exercise share a row ("3×10, 3×12") -----
    const doneToday = F.store.sessionsOn(date).filter((x) => !x.auto);
    if (doneToday.length) {
      const logged = h('div', { class: 'stack', style: { gap: '8px' } });
      const doneRow = (emo, title, sub) => logged.append(h('div', { class: 'card tight row nowrap' }, h('span', { text: emo || '✅' }), h('div', { class: 'grow' }, h('b', { text: title }), h('div', { class: 'small muted', text: sub })), pill('done', 'green')));
      const quickDone = {};
      for (const x of doneToday) {
        if (x.act === 'sets') { (quickDone[x.title] || (quickDone[x.title] = [])).push(x); continue; }
        doneRow(x.icon, x.title, `${F.ui.dur(x.minutes)} · +${num(x.xp)} XP`);
      }
      const setsText = (x) => { const z = ((x.entries[0] || {}).sets || []); return z.length + '×' + (z[0] ? (z[0].r ? z[0].r : (z[0].s || 0) + ' s') : ''); };
      for (const [title, list] of Object.entries(quickDone)) doneRow(list[0].icon, title, `${list.map(setsText).join(', ')} · +${num(list.reduce((a, x) => a + (x.xp || 0), 0))} XP`);
      wrap.append(h('div', null, h('div', { class: 'section-title' }, h('h2', { text: past ? 'Logged that day' : 'Done today' })), logged));
    }

    // ----- daily quests -----
    // On a fast day the protein and food-log quests are off.
    const dayRec = C.days[date] || {};
    const tdone = dayRec.tasks || new Set();
    const fastToday = F.game.fastDay(date), tasks = F.game.dailyTasksOn(date, tdone);
    const ql = h('div', { class: 'card tight quests' });
    const protein = dayRec.protein || 0, pT = F.game.proteinTarget(), walked = dayRec.walkMin || 0, walkT = S.settings.walkMin || 30;
    const water = dayRec.water || 0, waterT = F.game.waterTarget(), cup = F.waterCup();
    const formal = formalOn(date);
    const cover = S.settings.formalPtCovers || {};
    const covered = new Set(formal ? ['pt'].concat(['holds', 'mobility'].filter((k) => cover[k])) : []);
    const coverText = ['your PT routine', covered.has('holds') ? 'daily holds' : '', covered.has('mobility') ? 'roll & stretch' : ''].filter(Boolean).join(', ');
    const fpt = formal
      ? h('div', { class: 'fpt on', onClick: () => F.formalSheet(D()) },
        h('span', { class: 'emo', text: '🩺' }),
        h('div', { class: 't' }, h('b', { text: 'Formal PT day' }), h('small', { text: `${F.ui.dur(formal.minutes)}${formal.notes ? ' · ' + formal.notes : ''} · covers ${coverText}` })),
        h('span', { class: 'pill purple', text: 'Edit' }))
      : h('button', { class: 'fpt', onClick: () => logFormal(D()) },
        h('span', { class: 'emo', text: '🩺' }),
        h('div', { class: 't' }, h('b', { text: past ? 'Formal PT that day?' : 'Formal PT today?' }), h('small', { text: past ? 'Tap if you had PT or PT Pilates — it counts as your PT routine' : 'Tap after PT or PT Pilates — it counts as your PT routine' })),
        icon('plus', 18));
    const holdsTpl = F.data.templateFor('holds', date), c = F.data.ctx(date);
    const holdNames = holdsTpl.blocks[0].items.map((it) => { const r = F.data.resolveSlot(it.slot, c); return r.ex ? r.ex.name : null; }).filter(Boolean).join(' + ');
    const subs = {
      checkin: ci ? 'done' : 'knees · back · energy',
      pt: (S.settings.ptRoutine || P.ptDefault).map((x) => (F.data.ex(x.ex) || {}).name).filter(Boolean).slice(0, 3).join(', ') + '…',
      holds: holdNames || '2 isometric holds',
      mobility: F.data.templateFor('mobility', date).name.replace('Roll & stretch: ', ''),
      walk: `${walked} / ${walkT} min`,
      protein: `${num(protein)} / ${pT} g`,
      water: `${F.u.volN(water)} / ${F.u.volN(waterT)} ${F.u.vu()}`,
      food: `${(S.food[date] || []).length} items${past ? '' : ' today'}`,
    };
    for (const t of tasks) {
      const done = tdone.has(t.id);
      const cov = covered.has(t.id);
      const openTask = () => {
        if (cov) F.formalSheet(D());
        else if (t.kind === 'session' && t.cats) pickOne(t.label, t.cats, t.session);
        else if (t.kind === 'session') start(t.session);
        else if (t.kind === 'walk') F.quickLog('walk', { date: D() });
        else if (t.kind === 'protein' || t.kind === 'food') location.hash = fuelHref;
        else if (t.kind === 'water') F.waterSheet(D());
        else if (t.kind === 'checkin') { drawCheckin(true); ciCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      };
      const tick = h('button', { class: 'tick' + (done ? ' on' : ''), 'aria-label': done ? 'Undo' : 'Mark done', onClick: (ev) => {
        ev.stopPropagation();
        if (cov) F.formalSheet(D());
        else if (t.kind === 'session') { if (done) { if (undoTask(t, D())) F.app.render(); } else { quickComplete(t, D()); F.app.render(); } }
        else openTask();
      } }, icon('check', 16));
      ql.append(h('div', { class: 'qrow' + (done ? ' done' : '') + (cov ? ' covered' : ''), onClick: openTask },
        h('span', { class: 'emo', text: t.icon }),
        h('div', { class: 't' }, h('b', { text: t.label === 'Walk' ? `Walk ${walkT} min` : t.label }), h('small', { text: cov ? 'Covered by formal PT 🩺' : done ? 'done' : t.sub || subs[t.id] || '' })),
        h('span', { class: 'pill xp', text: '+' + t.xp }), tick));
    }
    const nDone = tasks.filter((t) => tdone.has(t.id)).length;
    wrap.append(h('div', null, h('div', { class: 'section-title' }, h('h2', { text: 'Daily quests' }), h('span', { class: 'small muted', text: `${nDone} / ${tasks.length}` })), fpt, ql,
      spell ? h('div', { class: 'small muted mt-s', text: `🤒 Sick day: the PT and stretch quests are off ${past ? 'for this day' : 'today'}. Water still counts.` }) : null,
      fastToday ? h('div', { class: 'small muted mt-s', text: `⏳ Fast day: Hit protein and Log food are off ${past ? 'for this day' : 'today'}. Water still counts.` }) : null));

    // ----- fuel snapshot -----
    const treatQ = wk && wk.list.find((q) => q.id === 'sugar');
    const used = treatQ && treatQ.extra ? treatQ.extra.used : 0;
    const fuel = h('div', { class: 'card' });
    const fs = h('div', { class: 'fuelsnap' },
      F.ui.ring(protein / pT, { size: 92, stroke: 9, label: num(protein), sub: fastToday ? 'fast day' : `/ ${pT} g`, color: fastToday ? 'var(--purple)' : undefined }),
      h('div', { class: 'stack', style: { gap: '6px' } },
        h('div', null, h('div', { class: 'row between small' }, h('span', { text: thisWeek ? '🍪 Treats this week' : '🍪 Treats that week' }), h('b', { text: `${num(used, 1)} / ${num(budget, 1)}` })), progress(budget ? used / budget : 1, used > budget ? 'red' : used > budget * 0.8 ? 'amber' : 'green')),
        h('div', null, h('div', { class: 'row between small' }, h('span', { text: '💧 Water' }), h('b', { text: `${F.u.volN(water)} / ${F.u.volN(waterT)} ${F.u.vu()}` })), progress(water / waterT, F.game.waterMet(water, waterT) ? 'green' : 'sky')),
        h('div', { class: 'small muted', text: `${past ? 'This day' : 'Today'}: ${F.fmtTreats(dayRec.treats || 0)}${S.settings.nutrition.trackKcal ? ` · ≈ ${num(dayRec.kcalIn || 0)} kcal eaten` : ''} · ≈ ${num(dayRec.kcal || 0)} kcal burned` }),
        h('div', { class: 'btngroup' }, h('button', { class: 'btn sm', onClick: () => F.foodSheet(D()) }, icon('plus', 14), 'Food'),
          h('button', { class: 'btn sm', onClick: () => F.logWater(D(), cup, () => F.app.render()) }, '💧 +' + F.u.vol(cup)),
          h('a', { class: 'btn sm ghost', href: fuelHref }, 'Fuel', icon('chevron', 14)))));
    fuel.append(h('div', { class: 'eyebrow', text: 'Fuel' }), fs);
    const fastMini = past ? null : F.fastMini(date);
    if (fastMini) fuel.append(h('div', { class: 'divider' }), fastMini);
    wrap.append(fuel);

    if (past) return wrap;

    // ----- nudges -----
    const nudges = h('div', { class: 'stack' });
    const lastM = S.measurements[S.measurements.length - 1];
    const daysSinceM = lastM ? F.ui.daysBetween(lastM.date, date) : null;
    if (!lastM || daysSinceM >= 28) nudges.append(h('div', { class: 'callout sky row between' }, h('span', { text: lastM ? `📏 Monthly measurements are due (${daysSinceM} days since the last).` : '📏 Log baseline measurements — the numbers you’ll beat.' }), h('button', { class: 'btn sm', text: 'Measure', onClick: () => F.measureSheet() })));
    const real = S.sessions.filter((x) => !x.auto).length;
    if (real >= 8 && !F.sync.connected() && (!S.backupAt || F.ui.daysBetween(S.backupAt, date) >= 14)) nudges.append(h('div', { class: 'callout row between' }, h('span', { text: '💾 Your progress lives only on this device. Turn on sync or save a backup.' }), h('a', { class: 'btn sm', href: '#/settings/sync', text: 'Sync' })));
    if (nudges.childNodes.length) wrap.append(nudges);

    const iv = setInterval(() => { const el = document.querySelector('[data-fastmini]'); if (el && S.activeFast) el.replaceWith(F.fastMini(date)); }, 30000);
    wrap._cleanup = () => clearInterval(iv);
    return wrap;
  };

})();
