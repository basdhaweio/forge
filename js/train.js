/* Train: session catalogue, quick activity log, history, and the exercise library. */
(() => {
  const { h, icon, toast, sheet, confirmDlg, num, mmss, pill } = F.ui;
  const CATS = [['all', 'All'], ['pt', 'PT'], ['strength', 'Strength'], ['core', 'Core'], ['iso', 'Holds'], ['carry', 'Carries'], ['mobility', 'Mobility'], ['yoga', 'Yoga'], ['krav', 'Krav'], ['conditioning', 'Conditioning'], ['cardio', 'Cardio']];
  const FLAGTXT = { ok: 'fine', caution: 'caution', avoid: 'avoid' };

  // ---------- quick activity log ----------
  F.quickLog = (actId, { date, minutes: preMin, note: preNote, onSaved } = {}) => {
    const P = F.data.prog(), S = F.store.load();
    let act = P.activities.find((a) => a.id === actId) || null;
    const body = h('div');
    const sh = sheet(body);
    function draw() {
      body.innerHTML = '';
      if (!act) {
        body.append(h('h2', { text: 'Log an activity' }), h('p', { class: 'small muted', text: 'Anything you did outside a guided session — it all counts.' }),
          h('div', { class: 'list mt' }, P.activities.map((a) => h('div', { class: 'item', onClick: () => { act = a; draw(); } }, h('span', { class: 'emo', text: a.icon }), h('div', { class: 't' }, h('b', { text: a.label }), h('small', { text: F.data.stat(a.stat).name + (a.tags.length ? ' · counts toward ' + a.tags.filter((t) => t !== 'cardio').join(', ') : '') })), icon('chevron', 16)))));
        return;
      }
      const today = F.ui.today();
      const dateIn = h('input', { type: 'date', value: date || today, max: today });
      const minIn = F.ui.numIn(preMin ? preMin : act.id === 'walk' ? S.settings.walkMin || 30 : act.id === 'krav_class' || act.id === 'pt_visit' ? 60 : 30, { step: 1 });
      const distIn = act.fields.includes('dist') ? F.ui.numIn(null, { placeholder: F.u.du() }) : null;
      const hrIn = act.fields.includes('hr') ? F.ui.numIn(null, { placeholder: 'bpm', step: 1 }) : null;
      const stepsIn = act.fields.includes('steps') ? F.ui.numIn(null, { placeholder: 'steps', step: 1 }) : null;
      const notes = h('textarea', { placeholder: 'Notes (optional)', style: { minHeight: '50px' } });
      if (preNote) notes.value = preNote;
      body.append(
        h('button', { class: 'btn xs ghost mb', onClick: () => { act = null; draw(); } }, icon('back', 14), 'All activities'),
        h('h2', { text: act.icon + ' ' + act.label }),
        h('div', { class: 'fieldrow mt' },
          h('label', { class: 'field' }, h('span', { text: 'Date' }), dateIn),
          h('label', { class: 'field' }, h('span', { text: 'Minutes' }), minIn),
          distIn ? h('label', { class: 'field' }, h('span', { text: 'Distance (' + F.u.du() + ')' }), distIn) : null,
          hrIn ? h('label', { class: 'field' }, h('span', { text: 'Avg heart rate' }), hrIn) : null,
          stepsIn ? h('label', { class: 'field' }, h('span', { text: 'Steps' }), stepsIn) : null),
        notes,
        h('button', { class: 'btn fire big block mt', onClick: saveIt }, icon('check', 18), 'Log it'));
      function saveIt() {
        let minutes = +minIn.value || 0;
        const steps = stepsIn && stepsIn.value ? Math.round(+stepsIn.value) : null;
        if (!minutes && steps) minutes = Math.round(steps / 110);
        if (!minutes) { toast('Add the minutes'); return; }
        const tags = act.tags.slice();
        if (act.z2At && minutes >= act.z2At && !tags.includes('z2')) tags.push('z2');
        const rec = { date: dateIn.value || today, tpl: null, act: act.id, title: act.label, icon: act.icon, tags, stat: act.stat, met: act.met, phase: S.settings.phase, loc: F.store.location(dateIn.value || today),
          minutes, kcal: F.game.kcal(act.met, minutes), dist: distIn && distIn.value ? F.u.dIn(+distIn.value) : null, hr: hrIn && hrIn.value ? +hrIn.value : null, steps,
          mode: act.id === 'bike' ? 'bike' : act.id === 'run' ? 'run' : tags.includes('walk') ? 'walk' : null, entries: [], notes: notes.value.trim() };
        rec.prs = [];
        const x = F.game.sessionXP(rec);
        rec.xp = x.xp; rec.split = x.split;
        F.store.addSession(rec);
        if (onSaved) onSaved(rec);
        sh.close();
        F.ui.xpFloat(rec.xp, F.data.stat(act.stat).icon);
        F.timer.sfx('pop');
        toast(`${act.label} logged · ${F.ui.dur(minutes)}`, 2400, { label: 'Undo', run: () => { F.store.removeSession(rec.id); F.app.render(); } });
        F.game.afterChange();
        F.app.render();
      }
    }
    draw();
  };

  // ---------- quick sets: one exercise, a few sets, logged in one go (no session, no timer) ----------
  const QUICK_MET = { strength: 5, core: 4, iso: 3, carry: 6, pt: 2.5, mobility: 2.5, yoga: 2.5, krav: 7, conditioning: 7 };
  const quickable = (e, c) => !!e && e.log !== 'dt' && !(e.tags || []).includes('avoid') && F.data.allowed(e, c);

  // What to offer first: what you've logged lately, then the strength staples as they'd be built for that day
  // (so they fit the equipment, the phase and the knee/back check-in).
  F.quickPicks = (date = F.ui.today(), { exclude, cats } = {}) => {
    const S = F.store.load(), c = F.data.ctx(date), out = [], seen = new Set(exclude || []);
    const fits = (e) => quickable(e, c) && (!cats || cats.includes(e.cat));
    const add = (id) => { if (!id || out.length >= 12 || seen.has(id)) return; seen.add(id); const e = F.data.ex(id); if (fits(e)) out.push(e); };
    for (let i = S.sessions.length - 1; i >= 0 && out.length < 6; i--) for (const en of S.sessions[i].entries || []) if (cats || !en.kind) add(en.ex);
    if (cats && cats.includes('pt')) for (const x of S.settings.ptRoutine || F.data.prog().ptDefault) add(x.ex);   // your PT routine first
    for (const id of ['strA', 'strB', 'strC']) {
      let plan;
      try { plan = F.data.buildPlan(id, date); } catch (e) { continue; }
      for (const b of plan.blocks) if (b.type === 'sets') for (const it of b.items) if (!it.why) add(it.ex);
    }
    return out;
  };

  // `whole` ({ icon, label, sub, run }) puts a full session above the single exercises.
  F.exercisePicker = ({ date = F.ui.today(), title = 'Pick an exercise', cats, whole, onPick } = {}) => {
    const c = F.data.ctx(date);
    const picks = F.quickPicks(date, { cats });
    const all = F.data.exercises().filter((e) => quickable(e, c) && (!cats || cats.includes(e.cat)));
    const input = h('input', { type: 'search', placeholder: 'Search exercises', autocomplete: 'off' });
    const list = h('div', { class: 'list mt' });
    const row = (e) => h('div', { class: 'item', onClick: () => { sh.close(); onPick(e); } },
      h('span', { class: 'emo', text: F.data.stat(e.stat).icon }), h('div', { class: 't' }, h('b', { text: e.name }), h('small', { text: e.cues[0] || '' })), F.flagsRow(e));
    const top = whole ? h('div', { class: 'item', onClick: () => { sh.close(); whole.run(); } },
      h('span', { class: 'emo', text: whole.icon }), h('div', { class: 't' }, h('b', { text: whole.label }), h('small', { text: whole.sub })), icon('play', 16)) : null;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      list.innerHTML = '';
      if (!q && top) list.append(top);
      if (!q && picks.length) list.append(h('div', { class: 'eyebrow' + (top ? ' mt' : ''), text: 'Recent and familiar' }), picks.map(row), h('div', { class: 'eyebrow mt', text: 'Everything that fits today' }));
      else if (!q && top) list.append(h('div', { class: 'eyebrow mt', text: 'Or one exercise' }));
      const hits = q ? all.filter((e) => e.name.toLowerCase().includes(q) || (e.tags || []).some((t) => t.includes(q))) : all.filter((e) => !picks.includes(e));
      list.append(hits.map(row));
      if (q && !hits.length) list.append(h('div', { class: 'small muted', text: 'Nothing that fits today matches that.' }));
    };
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 100); });
    const sh = sheet(h('div', null, h('h2', { text: title }), input, list));
    draw();
  };

  F.quickSets = (id, { date = F.ui.today() } = {}) => {
    const e = F.data.ex(id);
    if (!e) return;
    const today = F.ui.today();
    const it = { reps: e.log === 'h' || e.log === 'ws' ? null : '8-12', hold: e.log === 'h' ? '20-40' : null, secs: e.log === 'ws' ? '30-40' : null };
    const t = F.data.targetFor(e, it, date), last = F.data.lastSummary(e, date);
    const setsIn = F.ui.numIn(3, { step: 1 });
    const repsIn = e.log === 'wr' || e.log === 'r' ? F.ui.numIn(t.r || 10, { step: 1 }) : null;
    const wIn = e.log === 'wr' || e.log === 'ws' ? F.ui.numIn(F.u.wv(t.w), { placeholder: 'optional' }) : null;
    const sIn = e.log === 'h' || e.log === 'ws' ? F.ui.numIn(t.s || 30, { step: 5 }) : null;
    const field = (label, el) => h('label', { class: 'field', style: { marginBottom: 0 } }, h('span', { text: label }), el);
    const sh = sheet(h('div', { class: 'stack' },
      h('div', null, h('div', { class: 'eyebrow', text: '⚡ Quick sets' + (date === today ? '' : ' · ' + F.ui.fmtDate(date)) }), h('h2', { text: e.name })),
      h('div', { class: 'small muted', text: last ? 'Last time ' + last : e.log === 'wr' ? 'First time: pick a weight you could lift about 14 times.' : 'First time logging this one.' }),
      F.flagsRow(e),
      h('div', { class: 'fieldrow' }, field('Sets', setsIn), repsIn ? field(e.side ? 'Reps / side' : 'Reps', repsIn) : null,
        wIn ? field(F.u.wu() + (e.pair ? ' each' : ''), wIn) : null, sIn ? field(e.side ? 'Seconds / side' : 'Seconds', sIn) : null),
      h('button', { class: 'btn fire big block', onClick: logIt }, icon('check', 18), 'Log it')));
    function logIt() {
      const n = Math.max(1, Math.min(10, Math.round(+setsIn.value || 3)));
      const r = repsIn ? Math.round(+repsIn.value || 0) : null;
      const w = wIn && wIn.value !== '' ? F.u.wIn(+wIn.value) : null;
      const s = sIn ? Math.round(+sIn.value || 0) : null;
      if ((repsIn && !(r > 0)) || (sIn && !(s > 0))) { toast(repsIn ? 'Add the reps' : 'Add the seconds'); return; }
      const c = F.data.ctx(date), met = QUICK_MET[e.cat] || 4;
      const minutes = Math.max(1, Math.round(n * (s ? (s * (e.side ? 2 : 1)) / 60 + 1 : 1.5)));
      const rec = { date, tpl: null, act: 'sets', title: e.name, icon: F.data.stat(e.stat).icon, tags: ['quick'], stat: e.stat, met, phase: c.phase, loc: c.loc,
        minutes, kcal: F.game.kcal(met, minutes), entries: [{ ex: e.id, sets: Array.from({ length: n }, () => ({ w, r, s, done: true })) }] };
      rec.prs = F.game.detectPRs(rec);
      const x = F.game.sessionXP(rec);
      rec.xp = x.xp; rec.split = x.split;
      F.store.addSession(rec);
      sh.close();
      F.ui.xpFloat(rec.xp, F.data.stat(e.stat).icon);
      F.timer.sfx('pop');
      toast(`${e.name} ${n} × ${r ? r : s + ' s'} logged${rec.prs.length ? ' · 🎉 new record' : ''}`, 2800, { label: 'Undo', run: () => { F.store.removeSession(rec.id); F.app.render(); } });
      F.game.afterChange();
      F.app.render();
    }
  };

  // ---------- exercise sheet ----------
  F.exSheet = (id) => {
    const e = F.data.ex(id);
    if (!e) return;
    const c = F.data.ctx();
    const T = F.game.compute().T;
    const why = F.data.blocked(e, c);
    const flag = (label, v) => (v ? h('span', { class: 'flag ' + v, text: `${label}: ${FLAGTXT[v]}` }) : null);
    const body = h('div');
    body.append(h('div', { class: 'eyebrow', text: `${(CATS.find((x) => x[0] === e.cat) || [0, e.cat])[1]} · ${F.data.stat(e.stat).icon} ${F.data.stat(e.stat).name}` }),
      h('h2', { text: e.name }),
      h('div', { class: 'exflags' }, flag('Knee', e.knee), flag('Back', e.back), flag('Shoulder', e.sh), (e.phase || 1) > 1 ? pill('Phase ' + e.phase + '+', 'purple') : null, e.gate === 'run' ? pill('Run Again quest', 'purple') : null),
      h('div', { class: 'small muted mt-s', text: e.equip.length ? 'Needs: ' + e.equip.map((r) => r.split('|').map(F.data.equipLabel).join(' or ')).join(' + ') : 'No equipment' }),
      h('ol', { class: 'cues' }, e.cues.map((cu) => h('li', { text: cu }))),
      e.note ? h('div', { class: 'callout mt small', text: e.note }) : null,
      h('div', { class: 'small mt' }, ['home', 'gym'].map((l) => { const ok = F.data.hasEquip(e, F.data.kit(l)); return h('div', { class: ok ? 'green' : 'muted', text: `${F.data.loc(l).icon} ${F.data.loc(l).label}: ${ok ? 'yes' : 'needs ' + F.data.missingEquip(e, F.data.kit(l)).join(', ')}` }); })),
      why && !/^needs /.test(why) ? h('div', { class: 'small amber mt-s', text: 'Right now: ' + why }) : null);
    const best = [];
    if (T.e1rm[id]) best.push('est. 1RM ' + F.u.w(T.e1rm[id]));
    if (T.maxW[id]) best.push('heaviest ' + F.u.w(T.maxW[id]));
    if (T.repsBest[id]) best.push('most reps ' + T.repsBest[id]);
    if (T.holdBest[id]) best.push('longest hold ' + mmss(T.holdBest[id]));
    if (T.carryMax[id]) best.push('heaviest carry ' + F.u.w(T.carryMax[id]));
    if (best.length) body.append(h('div', { class: 'callout green mt small' }, h('b', { text: 'Your records: ' }), best.join(' · ')));
    if (e.log !== 'dt') body.append(h('div', { class: 'btngroup mt' }, h('button', { class: 'btn fire', onClick: () => { sh.close(); F.quickSets(id); } }, icon('plus', 15), 'Log sets')));
    const hist = F.store.load().sessions.filter((s) => (s.entries || []).some((en) => en.ex === id && !en.kind)).slice(-5).reverse();
    if (hist.length) {
      body.append(h('div', { class: 'eyebrow mt', text: 'Recent' }));
      for (const s of hist) {
        const en = s.entries.find((x) => x.ex === id && !x.kind);
        const txt = en.sets.map((z) => e.log === 'wr' ? `${z.w ? F.u.wv(z.w) + '×' : ''}${z.r || 0}` : e.log === 'h' ? mmss(z.s || 0) : e.log === 'ws' ? `${F.u.wv(z.w)}${F.u.wu()}·${z.s}s` : String(z.r || 0)).join(', ');
        body.append(h('div', { class: 'row between small', style: { padding: '4px 0' } }, h('span', { class: 'muted', text: F.ui.fmtDate(s.date) }), h('span', { text: txt })));
      }
    }
    const slots = Object.entries(F.data.prog().slots).filter(([, sl]) => sl.cands.includes(id)).map(([k, sl]) => [k, sl.name]);
    if (slots.length) {
      const prefs = F.store.load().settings.slotPrefs;
      body.append(h('div', { class: 'eyebrow mt', text: 'Used for' }), h('div', { class: 'chips' }, slots.map(([k, name]) => h('button', { class: 'chip small' + (prefs[k] === id ? ' on' : ''), title: 'Make this my go-to for ' + name, text: (prefs[k] === id ? '★ ' : '') + name, onClick: (ev) => {
        if (prefs[k] === id) delete prefs[k]; else prefs[k] = id;
        F.store.save(); ev.target.classList.toggle('on', prefs[k] === id); ev.target.textContent = (prefs[k] === id ? '★ ' : '') + name;
        toast(prefs[k] === id ? `${e.name} is now your go-to for ${name}` : 'Preference cleared');
      } }))), h('div', { class: 'tiny muted mt-s', text: 'Tap a slot to make this your go-to whenever it fits your equipment and today’s check-in.' }));
    }
    const sh = sheet(body);
  };

  // ---------- views ----------
  F.views.train = (tab = 'sessions') => {
    const wrap = h('div');
    wrap.append(h('div', { class: 'pagehead row between' }, h('div', null, h('h1', { text: 'Train' }), h('div', { class: 'sub', text: 'Sessions, your log and the exercise library' })),
      h('button', { class: 'btn fire', onClick: () => F.quickLog() }, icon('plus', 16), 'Log activity')));
    const tabs = h('div', { class: 'tabs' });
    for (const [k, label] of [['sessions', 'Sessions'], ['history', 'History'], ['library', 'Library']]) tabs.append(h('a', { href: '#/train/' + k, class: tab === k ? 'active' : '', text: label }));
    wrap.append(tabs);
    if (tab === 'history') wrap.append(history());
    else if (tab === 'library') wrap.append(library());
    else wrap.append(sessionsTab());
    return wrap;
  };

  function sessionsTab() {
    const S = F.store.load(), P = F.data.prog();
    const out = h('div');
    out.append(h('p', { class: 'small muted', text: 'Whole sessions, for when you want one. Nothing here is scheduled — your weekly goals on Today count anything you do, even a single exercise.' }));
    const groups = {};
    for (const s of F.data.sessions()) (groups[s.group] || (groups[s.group] = [])).push(s);
    for (const [g, list] of Object.entries(groups)) {
      out.append(h('div', { class: 'section-title' }, h('h2', { text: g })));
      const grid = h('div', { class: 'grid' });
      for (const s of list) {
        const locked = s.gate === 'run' && !S.settings.runUnlocked;
        grid.append(h('div', { class: 'card clickable' + (locked ? ' dim' : ''), style: locked ? { opacity: 0.55 } : null, onClick: () => (locked ? toast('Unlocks at the clearance step of the Run Again quest') : F.previewSession(s.id)) },
          h('div', { class: 'row nowrap' }, h('span', { style: { fontSize: '1.7rem' }, text: s.icon }), h('div', { class: 'grow' }, h('b', { text: s.name }), h('div', { class: 'small muted', text: `${s.sub} · ~${s.est} min` })), locked ? pill('locked') : null)));
      }
      out.append(grid);
    }
    return out;
  }

  function history() {
    const S = F.store.load();
    const out = h('div');
    const list = S.sessions.slice().reverse();
    if (!list.length) { out.append(h('div', { class: 'empty', text: 'Nothing logged yet. Your first rep is waiting on the Today tab.' })); return out; }
    let cur = '';
    let box = null;
    for (const s of list.slice(0, 250)) {
      if (s.date !== cur) {
        cur = s.date;
        out.append(h('div', { class: 'eyebrow mt', text: F.ui.fmtDate(s.date, { weekday: 'long', month: 'short', day: 'numeric' }) + ' · ' + F.ui.relDay(s.date) }));
        box = h('div', { class: 'list' });
        out.append(box);
      }
      box.append(h('div', { class: 'item', onClick: () => detail(s) },
        h('span', { class: 'emo', text: s.icon || '•' }),
        h('div', { class: 't' }, h('b', { text: s.title }), h('small', { text: [F.ui.dur(s.minutes), s.dist ? F.u.d(s.dist) : null, s.rounds ? s.rounds + ' rounds' : null, s.auto ? 'quick tick' : s.quick ? 'marked done' : null].filter(Boolean).join(' · ') })),
        s.prs && s.prs.length ? pill('🎉 ' + s.prs.length + ' PR', 'amber') : null,
        h('span', { class: 'pill xp', text: '+' + num(s.xp || 0) })));
    }
    return out;
  }

  function detail(s) {
    const body = h('div');
    const L = F.data.loc(s.loc);
    body.append(h('div', { class: 'eyebrow', text: F.ui.fmtDate(s.date) + (s.loc ? ' · ' + L.icon + ' ' + L.label : '') }), h('h2', { text: (s.icon || '') + ' ' + s.title }),
      h('div', { class: 'small muted', text: `${F.ui.dur(s.minutes)} · ≈ ${num(s.kcal)} kcal · +${num(s.xp)} XP${s.rpe ? ' · RPE ' + s.rpe : ''}` }));
    for (const en of s.entries || []) {
      const e = F.data.ex(en.ex);
      if (!e) continue;
      const done = en.sets.filter((z) => z.done);
      const txt = en.kind === 'list' ? `${done.length} set${done.length > 1 ? 's' : ''}` : en.kind === 'flow' ? 'done' : en.kind === 'circuit' ? `${done.length} rounds × ${en.sets[0] && en.sets[0].r ? en.sets[0].r : ''}`
        : done.map((z) => e.log === 'wr' ? `${z.w ? F.u.wv(z.w) + '×' : ''}${z.r || 0}` : e.log === 'h' ? mmss(z.s || 0) : e.log === 'ws' ? `${F.u.wv(z.w)}·${z.s}s` : String(z.r || 0)).join(', ');
      body.append(h('div', { class: 'row between small', style: { padding: '5px 0', borderBottom: '1px solid var(--border)' } }, h('span', { text: e.name }), h('span', { class: 'muted', text: txt })));
    }
    if (s.prs && s.prs.length) body.append(h('div', { class: 'callout green small mt' }, s.prs.map((p) => { const t = F.game.prText(p); return h('div', { text: `📈 ${t.name}: ${t.prev} → ${t.now}` }); })));
    if (s.notes) body.append(h('p', { class: 'small mt', text: s.notes }));
    const dateIn = h('input', { type: 'date', value: s.date, max: F.ui.today() });
    const minIn = F.ui.numIn(s.minutes, { step: 1 });
    body.append(h('div', { class: 'fieldrow mt' }, h('label', { class: 'field' }, h('span', { text: 'Date' }), dateIn), h('label', { class: 'field' }, h('span', { text: 'Minutes' }), minIn)));
    const sh = sheet(h('div', null, body, h('div', { class: 'btngroup' },
      h('button', { class: 'btn primary', text: 'Save changes', onClick: () => {
        const minutes = Math.max(1, +minIn.value || s.minutes);
        const patch = { date: dateIn.value || s.date, minutes, kcal: F.game.kcal(s.met, minutes) };
        const x = F.game.sessionXP(Object.assign({}, s, patch));
        F.store.updateSession(s.id, Object.assign(patch, { xp: x.xp, split: x.split }));
        sh.close(); F.game.afterChange(); F.app.render();
      } }),
      h('button', { class: 'btn danger', onClick: async () => { if (await confirmDlg('Delete this session?', { ok: 'Delete', danger: true, sub: 'Its XP and records come off too.' })) { F.store.removeSession(s.id); sh.close(); F.app.render(); } } }, icon('trash', 15), 'Delete'))));
  }

  function library() {
    const out = h('div');
    const S = F.store.load();
    let cat = 'all', q = '', where = 'home', safe = !!(S.profile.injuries.knee || S.profile.injuries.lumbar);
    const homeKit = F.data.kit('home'), gymKit = F.data.kit('gym');
    const input = h('input', { type: 'search', placeholder: 'Search exercises', autocomplete: 'off' });
    const whereSeg = F.ui.seg([{ v: 'home', label: '🏠 At home' }, { v: 'gym', label: '🏋️ Gym only' }, { v: 'all', label: 'All' }], where, (v) => { where = v; run(); }, 'mt-s');
    const chips = h('div', { class: 'chips mt-s' });
    const draw = () => {
      chips.innerHTML = '';
      for (const [k, label] of CATS) chips.append(h('button', { class: 'chip small' + (cat === k ? ' on' : ''), text: label, onClick: () => { cat = k; draw(); } }));
      chips.append(F.ui.chip('Safe for me', safe, (on) => { safe = on; run(); }, 'small'));
      run();
    };
    const results = h('div', { class: 'list exlist mt' });
    const count = h('div', { class: 'small muted mt' });
    function run() {
      const c = F.data.ctx();
      const inj = S.profile.injuries;
      const ql = q.toLowerCase();
      const list = F.data.exercises().filter((e) => {
        if (cat !== 'all' && e.cat !== cat) return false;
        if (ql && !(e.name.toLowerCase().includes(ql) || (e.tags || []).some((t) => t.includes(ql)))) return false;
        const atHome = F.data.hasEquip(e, homeKit);
        if (where === 'home' && !atHome) return false;
        if (where === 'gym' && (atHome || !F.data.hasEquip(e, gymKit))) return false;
        if (safe && ((inj.knee && e.knee !== 'ok') || (inj.lumbar && e.back !== 'ok') || (inj.shoulder && e.sh && e.sh !== 'ok'))) return false;
        return true;
      });
      count.textContent = `${list.length} exercise${list.length === 1 ? '' : 's'}` + (where === 'home' ? ' you can do with your home equipment' : where === 'gym' ? ' that need the gym' : '') + (safe ? ' · only ones flagged fine for your knees/back' : '') + '. Home and gym equipment are set in Settings → Equipment.';
      results.innerHTML = '';
      for (const e of list) results.append(h('div', { class: 'item', onClick: () => F.exSheet(e.id) },
        h('span', { class: 'emo', text: F.data.stat(e.stat).icon }),
        h('div', { class: 't' }, h('b', { text: e.name }), h('small', { text: e.cues[0] })),
        F.flagsRow(e), (e.tags || []).includes('avoid') ? pill('not programmed', 'red') : !F.data.hasEquip(e, homeKit) ? pill(F.data.hasEquip(e, gymKit) ? 'gym' : 'needs gear', F.data.hasEquip(e, gymKit) ? 'sky' : '') : null));
    }
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value.trim(); run(); }, 120); });
    out.append(input, whereSeg, chips, count, results);
    draw();
    return out;
  }
})();

/* A printable summary of the current plan — for showing a physical therapist. */
(() => {
  const { h, pill } = F.ui;
  F.views.plan = () => {
    const S = F.store.load(), P = F.data.prog(), today = F.ui.today();
    const loc = 'home';
    const c = F.data.ctx(today, { loc, knee: 0, back: 0 });
    const inj = S.profile.injuries;
    const flag = (label, v) => (v && v !== 'ok' ? h('span', { class: 'flag ' + v, text: `${label} ${v}` }) : null);
    const wrap = h('div', { class: 'planpage' });
    wrap.append(h('div', { class: 'row between noprint mb' }, h('a', { class: 'btn sm ghost', href: '#/settings/program', text: '← Settings' }), h('button', { class: 'btn sm primary', text: 'Print / save PDF', onClick: () => window.print() })),
      h('h1', { text: 'Training plan' + (S.profile.name ? ' — ' + S.profile.name : '') }),
      h('p', { class: 'muted', text: `${F.ui.fmtDate(today, { month: 'long', day: 'numeric', year: 'numeric' })} · Phase ${S.settings.phase} (${P.phases[S.settings.phase - 1].name}) · equipment: ${F.data.loc(loc).label.toLowerCase()}` }),
      h('p', { class: 'small', text: 'Programmed around: ' + ([inj.knee ? 'knees (meniscus/cartilage)' : '', inj.lumbar ? 'lower back (disc)' : '', inj.shoulder ? 'shoulder' : ''].filter(Boolean).join(', ') || 'no injuries flagged') + '. Flags show exercises marked caution for those; anything marked avoid is never programmed. Every exercise can be swapped.' }));
    const goals = P.quotas.map((q) => ({ q, n: ((S.settings.quotas || {})[q.id] || {}).home ?? q.home })).filter((x) => x.n > 0);
    const week = h('table', { class: 'table mt' }, h('tbody', null, goals.map(({ q, n }) => h('tr', null, h('td', { text: q.icon + ' ' + q.label }),
      h('td', { text: q.kind === 'sugar' ? `at most ${F.ui.num(F.game.treatBudget(), 1)} treats` : n + '× a week' })))));
    wrap.append(h('h2', { class: 'mt', text: 'Weekly goals' }), week, h('p', { class: 'small muted', text: 'Nothing is scheduled: any single exercise of the kind counts toward a goal, and a goal hit three weeks running offers to go up by one. Daily: ' + F.game.dailyTasksOn(today).map((t) => t.label).join(', ') + '.' }));
    // every session the program can offer, from its default week
    const sched = P.schedule;
    const ids = ['pt', 'holds'].concat([...new Set([1, 2, 3, 4, 5, 6, 0].flatMap((d) => sched[String(d)] || []))], ['gymA', 'gymB']);
    for (const id of ids) {
      let plan;
      const tplLoc = (F.data.session(id) || {}).loc;
      try { plan = F.data.buildPlan(id, today, { loc: tplLoc || loc, knee: 0, back: 0 }); } catch (e) { continue; }
      const sec = h('div', { class: 'card mt' }, h('h3', { text: plan.title + (id === 'holds' ? ' (today’s rotation)' : '') + (tplLoc ? ' — at the gym' : '') }));
      for (const b of plan.blocks) {
        const rows = b.items.filter((it) => it.ex && !it.why).map((it) => {
          const e = F.data.ex(it.ex);
          const dose = it.sets && it.sets.length ? `${it.sets.length} × ${e.log === 'h' ? (it.hold || '') + ' s' : e.log === 'ws' ? (it.secs || '30-40') + ' s' : it.reps || ''}` : it.secs ? it.secs + ' s' : it.dose || it.reps || '';
          return h('tr', null, h('td', { text: e.name }), h('td', { class: 'small muted', text: dose }), h('td', null, inj.knee ? flag('knee', e.knee) : null, ' ', inj.lumbar ? flag('back', e.back) : null));
        });
        if (b.timer) rows.unshift(h('tr', null, h('td', { colspan: 3, class: 'small', text: b.timer.label || b.timer.workLabel || '' })));
        if (rows.length) sec.append(plan.blocks.length > 1 ? h('div', { class: 'eyebrow mt-s', text: b.name }) : null, h('table', { class: 'table' }, h('tbody', null, rows)));
      }
      wrap.append(sec);
    }
    wrap.append(h('h2', { class: 'mt', text: 'Rules the app follows' }), h('ul', { class: 'cues small' },
      h('li', { text: 'Squats go to a box at pain-free depth, no deeper than about 90° of knee bend until cleared; deep loaded knee flexion, twisting on a planted knee, jumping and deep kneeling are avoided.' }),
      h('li', { text: 'No loaded spinal flexion (crunches, sit-ups, twists); neutral-spine hinges from an elevated start; chest-supported rows; McGill Big 3 core.' }),
      h('li', { text: 'Progression: reps to the top of the range, then +5 lb (upper) / +10 lb (lower). Holds: best + 5 s.' }),
      h('li', { text: 'Barbell lifts unlock in phases only after the user confirms PT/doctor clearance.' }),
      h('li', { text: 'Daily check-in: a “flared” knee or back filters out anything not marked fine for that joint for the day, and offers a recovery session instead.' }),
      h('li', { text: 'Sick days: tap 🤒 Sick on Today. Until you tap Feeling better, the PT and stretch quests are off, the streak waits without spending a freeze, the week’s goals shrink with the days off, and the weekly and fasting reminders stay quiet.' }),
      P.safety.pain.map((x) => h('li', { text: `Pain ${x.level}: ${x.text}` }))));
    return wrap;
  };
})();
