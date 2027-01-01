/* The Android app (android/): Forge running in the app's WebView, where window.ForgeAndroid exists. Here the page
   hands the home-screen widget a small summary after every change, saves backups through the app (a WebView can't
   download a file), tells the app its theme, and runs the widget's and shortcuts' actions (#/do/water and so on).
   In a browser none of this does anything except the #/do/ actions, which work there too. */
F.native = (() => {
  const bridge = () => window.ForgeAndroid || null;
  const on = () => !!bridge();

  // What the widget draws (ForgeWidget.kt). Plain numbers and display strings only: no injuries, food or history.
  function summary() {
    const S = F.store.load(), C = F.game.compute(), today = F.ui.today();
    const d = C.days[today] || {}, done = d.tasks || new Set(), tasks = F.game.dailyTasksOn(today, done);
    const week = (C.thisWeek ? C.thisWeek.list : []).filter((q) => q.target);
    const water = d.water || 0, waterT = F.game.waterTarget(), unit = F.u.vu();
    const ws = F.ui.weekStart(today), weekDays = [0, 1, 2, 3, 4, 5, 6].map((i) => F.ui.addDays(ws, i));
    const xpOn = (x) => (C.days[x] && C.days[x].xp) || 0, soFar = weekDays.filter((x) => x <= today);
    const xpNow = soFar.reduce((a, x) => a + xpOn(x), 0), xpLast = soFar.reduce((a, x) => a + xpOn(F.ui.addDays(x, -7)), 0);
    return {
      v: 1, date: today, at: Date.now(),
      streak: C.streak.current, freezes: C.streak.freezes, activeToday: C.streak.activeToday,
      level: C.level.level, title: C.level.title, pct: Math.round(C.level.pct * 1000) / 1000,
      quests: { done: tasks.filter((t) => done.has(t.id)).length, total: tasks.length },
      mission: `${week.filter((q) => q.met).length}/${week.length} weekly goals`,
      week: { met: week.filter((q) => q.met).length, total: week.length },
      protein: { g: Math.round(d.protein || 0), target: F.game.proteinTarget(), off: F.game.fastDay(today) },
      water: { text: `${F.u.volN(water)} / ${F.u.volN(waterT)} ${unit}`, empty: `0 / ${F.u.volN(waterT)} ${unit}`, pct: waterT ? Math.min(1, water / waterT) : 0, cup: '+' + F.u.vol(F.waterCup()) },
      fast: S.activeFast ? { start: S.activeFast.start, targetH: S.activeFast.targetH } : null,
      // One tile per daily quest (today's list, so a sick day's are already off). "text" replaces the label on the
      // two that count up; "empty" is what to show once the day has turned and nothing is logged yet.
      tasks: tasks.slice(0, 8).map((t) => {
        const o = { id: t.id, kind: t.kind, icon: t.icon, label: t.label, done: done.has(t.id) };
        if (t.kind === 'water') Object.assign(o, { text: `${F.u.volN(water)} / ${F.u.volN(waterT)} ${unit}`, empty: `0 / ${F.u.volN(waterT)} ${unit}`, pct: waterT ? Math.min(1, water / waterT) : 0 });
        if (t.kind === 'protein') { const pT = F.game.proteinTarget(), g = Math.round(d.protein || 0); Object.assign(o, { text: `${g} / ${pT} g`, empty: `0 / ${pT} g`, pct: pT ? Math.min(1, g / pT) : 0 }); }
        return o;
      }),
      // ...and one per weekly goal: "1/2", and "0/2" once the week has turned (after weekEnd). The treat budget
      // counts down rather than up, so it is never "met" here.
      weekEnd: F.ui.addDays(F.ui.weekStart(today), 6),
      // The week as a bar per day (XP, Monday first), and how the week so far compares with last week up to the
      // same weekday: +0.18 is 18% up. null when last week had nothing to compare with.
      bars: weekDays.map((x) => (x <= today && C.days[x] ? Math.round(C.days[x].xp || 0) : 0)),
      trend: xpLast > 0 ? Math.round((xpNow / xpLast - 1) * 100) / 100 : null,
      goals: week.slice(0, 8).map((q) => {
        const sugar = q.kind === 'sugar', budget = F.game.treatBudget();
        const used = q.extra ? q.extra.used : 0;
        return { id: q.id, icon: q.icon, label: q.label, met: !sugar && !!q.met,
          pct: Math.min(1, sugar ? (budget ? used / budget : 0) : q.done / q.target),   // how far round its ring goes
          text: sugar ? `${F.ui.num(q.extra ? q.extra.used : 0, 1)}/${F.ui.num(budget, 1)}` : `${F.ui.num(q.done)}/${q.target}`,
          empty: sugar ? `0/${F.ui.num(budget, 1)}` : `0/${q.target}` };
      }),
    };
  }

  // Sent a moment after things settle, and only when something on the widget would change.
  let timer = null, lastSig = '';
  function push(now) {
    if (!on() || !F.data.prog() || !F.store.load().profile.onboarded) return;
    clearTimeout(timer);
    const send = () => {
      try {
        const s = summary(), sig = JSON.stringify(Object.assign({}, s, { at: 0 }));
        if (sig === lastSig) return;
        lastSig = sig;
        bridge().widget(JSON.stringify(s));
      } catch (e) { console.warn('widget', e); }
    };
    if (now) send(); else timer = setTimeout(send, 800);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) push(true); });

  function saveFile(name, text) {
    if (!on()) return false;
    try { bridge().saveFile(name, text); return true; } catch (e) { return false; }
  }
  function theme(dark) { if (on()) try { bridge().theme(!!dark); } catch (e) {} }

  // #/do/<what>: one tap from the widget or a long-press shortcut. Lands on Today, then does the thing there.
  function act(what, arg) {
    if (!F.store.load().profile.onboarded) { location.replace('#/welcome'); return; }
    location.replace('#/');
    setTimeout(() => {
      const today = F.ui.today();
      if (what === 'water') F.logWater(today, +arg > 0 ? F.u.vIn(+arg) : F.waterCup(), () => F.app.render());
      else if (what === 'pt') F.tickTask('pt', today);
      else if (what === 'ptvisit') F.logFormalOnce(today);          // the "Log PT?" reminder
      else if (what === 'ptpick') F.pickPT(today);                  // forge://do/ptpick: straight to the PT exercise picker
      else if (what === 'fast') { if (F.store.load().activeFast) location.hash = '#/fuel'; else F.fastSheet(); }
      else if (what === 'log') F.quickMenu();
      else if (what === 'task') task(arg, today);
      else if (what === 'goal') { if (F.goalAct) F.goalAct(arg); }
    }, 80);
  }

  // #/do/task/<id>: a tile on the widget. The quests you tick are ticked, water gets your usual cup, a walk asks how
  // long, protein and food open Fuel, and the check-in is on Today already.
  function task(id, today) {
    const t = F.game.tasksFor(today).find((x) => x.id === id);
    if (!t) return;
    if (t.kind === 'session') F.tickTask(t.id, today);
    else if (t.kind === 'water') F.logWater(today, F.waterCup(), () => F.app.render());
    else if (t.kind === 'walk') F.quickLog('walk', { date: today });
    else if (t.kind === 'protein' || t.kind === 'food') location.hash = '#/fuel';
  }

  return { on, summary, push, saveFile, theme, act };
})();
