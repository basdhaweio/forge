/* Plan updates. A plan is a small private JSON file — weekly goals, fast settings, trips, home bases, fixed
   appointments, reminder switches — written outside the app and offered to it. It is never part of this (public)
   site: it arrives through Settings → Plan → Import, or as forge-plan.json in the secret sync gist (encrypted the
   same way as the sync file). Nothing changes until Apply is tapped: a newer plan (higher `rev`) shows a card that
   lists what it would change. What it replaced is kept, so the last plan can be undone. See docs/PLAN.md. */
window.F = window.F || {};

F.plan = (() => {
  const { h, toast, sheet } = F.ui;
  const KEY = 'forge.plan';            // this device only: a plan that is waiting, and its passphrase if it has its own
  const FILE = 'forge-plan.json';
  const MD = { month: 'short', day: 'numeric' };
  const REMINDERS = { week: 'one thing this week', fastDone: 'fast ceiling reached', fastEve: 'fast tonight?', ptLog: 'log PT?', trip: 'travel mode starts tomorrow' };

  let local = read();
  function read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(local)); } catch (e) { /* storage full or blocked */ } }
  const applied = () => F.store.load().settings.plan || null;
  const appliedRev = () => (applied() || {}).rev || 0;

  // ---------- time zones ----------
  // A fixed appointment keeps its own zone: "2027-01-05T09:00" in America/New_York is one instant wherever the phone is.
  function tzOffset(ms, tz) {
    const p = {};
    for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms))) p[x.type] = +x.value;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
  }
  function instant(at, tz) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(at || '');
    if (!m) return null;
    const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    if (!tz) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    try { let t = wall - tzOffset(wall, tz); t = wall - tzOffset(t, tz); return t; } catch (e) { return null; }
  }
  const timeText = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  // Fixed appointments from the applied plan, as instants: [{id, at (ms), end (ms), date (local day)}], soonest first.
  function fixed() {
    return ((applied() || {}).fixed || []).map((f) => { const at = instant(f.at, f.tz); return at === null ? null : { id: f.id, at, end: at + (f.min || 60) * 60000, date: F.ui.ymd(new Date(at)) }; })
      .filter(Boolean).sort((a, b) => a.at - b.at);
  }

  // ---------- reading a plan ----------
  // Returns the plan tidied to what the app understands, or throws with what is wrong in plain words.
  function check(p) {
    const P = F.data.prog(), bad = (m) => { throw new Error(m); };
    if (!p || typeof p !== 'object' || Array.isArray(p)) bad('That isn’t a plan file.');
    if (p.v !== 1) bad('This plan file is a version this app doesn’t know (v ' + p.v + ').');
    if (!Number.isInteger(p.rev) || p.rev < 1) bad('The plan has no revision number (rev).');
    const out = { v: 1, rev: p.rev };
    const date = (d, what) => (F.ui.isDate(d) ? d : bad(`${what}: “${d}” isn’t a date (YYYY-MM-DD).`));
    if (p.goals) {
      out.goals = {};
      for (const [id, n] of Object.entries(p.goals)) {
        if (!P.quotas.some((q) => q.id === id)) bad(`Unknown goal “${id}”.`);
        if (!Number.isInteger(n) || n < 0 || n > 14) bad(`Goal ${id}: ${n} isn’t a number of times a week.`);
        out.goals[id] = n;
      }
    }
    if (p.fast) {
      out.fast = {};
      if (p.fast.day !== undefined) { if (!Number.isInteger(p.fast.day) || p.fast.day < 0 || p.fast.day > 6) bad('Fast day has to be 0 (Sunday) to 6.'); out.fast.day = p.fast.day; }
      if (p.fast.maxH !== undefined) { if (!(p.fast.maxH >= 12 && p.fast.maxH <= 36)) bad('The longest fast has to be between 12 and 36 hours.'); out.fast.maxH = +p.fast.maxH; }
    }
    if (p.trips) out.trips = p.trips.map((t) => {
      const a = date(t.start, 'Trip'), b = t.end ? date(t.end, 'Trip') : null;
      if (b && b < a) bad('A trip ends before it starts.');
      return Object.assign({ start: a, end: b }, t.kit === 'room' || t.kit === 'hotelgym' ? { kit: t.kit } : {});
    });
    if (p.bases) out.bases = p.bases.map((b) => {
      const from = date(b.from, 'Home base'), to = b.to ? date(b.to, 'Home base') : null;
      if (to && to < from) bad('A home base ends before it starts.');
      const kit = (b.kit || []).filter((id) => P.equipment.some((q) => q.id === id));
      const unknown = (b.kit || []).filter((id) => !kit.includes(id));
      if (unknown.length) bad(`Home base equipment the app doesn’t know: ${unknown.join(', ')}.`);
      return { from, to, label: String(b.label || 'Second home').slice(0, 40), kit };
    });
    if (p.fixed) out.fixed = p.fixed.map((f) => {
      if (instant(f.at, f.tz) === null) bad(`Appointment “${f.at}” needs a time like 2027-01-05T09:00 and a time zone.`);
      return { id: String(f.id || 'pt'), at: f.at, tz: f.tz || null, min: f.min > 0 ? +f.min : 60 };
    });
    if (p.reminders) { out.reminders = {}; for (const [k, v] of Object.entries(p.reminders)) if (k in REMINDERS) out.reminders[k] = !!v; }
    if (p.links) out.links = { canto: !!p.links.canto };
    return out;
  }

  // ---------- what a plan would change ----------
  const tripKey = (t) => t.start + '/' + (t.end || '');
  const tripText = (t) => (!t.end ? 'from ' + F.ui.fmtDate(t.start, MD) : t.start === t.end ? F.ui.fmtDate(t.start, MD) : F.ui.fmtDate(t.start, MD) + ' – ' + F.ui.fmtDate(t.end, MD));
  const baseId = (b) => 'p_' + b.label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const baseText = (b) => `${b.label}, ${b.to ? F.ui.fmtDate(b.from, MD) + ' – ' + F.ui.fmtDate(b.to, MD) : 'from ' + F.ui.fmtDate(b.from, MD)} (${b.kit.length ? b.kit.map(F.data.equipLabel).join(', ') : 'no equipment'})`;
  const fixKey = (f) => [f.id, f.at, f.tz, f.min].join('|');
  const fixName = (f) => (f.id === 'pt' ? 'PT session' : f.id === 'flight' ? 'Flight' : 'Appointment');
  // Every step a plan would take, each with the line shown on the card and the function that does it.
  function steps(p) {
    const S = F.store.load(), P = F.data.prog(), today = F.ui.today(), ws = F.ui.weekStart(today), was = applied() || {};
    const out = [], add = (text, run) => out.push({ text, run });
    for (const [id, n] of Object.entries(p.goals || {})) {
      const q = P.quotas.find((x) => x.id === id), cur = F.game.quotaAt(S, id, ws).home ?? q.home;
      if (cur !== n) add(`${q.icon} ${q.label}: ${n ? n + '× a week' : 'off'} (was ${cur ? cur + '×' : 'off'}), from this week. Earlier weeks keep their targets.`, () => F.game.setQuota(id, { home: n }, ws));
    }
    const f = p.fast || {};
    if (f.day !== undefined && f.day !== S.settings.fast.day) add(`⏳ Fast day: ${F.ui.DAYS[f.day]} (was ${F.ui.DAYS[S.settings.fast.day]}).`, () => { S.settings.fast.day = f.day; });
    if (f.maxH !== undefined && f.maxH !== F.store.fastMax()) add(`⏳ Longest fast: ${f.maxH} hours (was ${F.store.fastMax()}).`, () => {
      S.settings.fast.maxH = f.maxH;
      if (S.settings.fast.targetH > f.maxH) S.settings.fast.targetH = f.maxH;
      if (S.activeFast && S.activeFast.targetH > f.maxH) S.activeFast.targetH = f.maxH;
    });
    // Trips: ones still ahead (or under way) are added; a planned trip the last plan added and this one drops goes.
    if (p.trips) {
      const want = p.trips.filter((t) => !t.end || t.end >= today), have = new Set(S.trips.map(tripKey));
      for (const t of want) if (!have.has(tripKey(t))) add(`✈️ Trip ${tripText(t)}: travel mode turns on and off by itself.`, () => F.store.setTrip(null, t.start, t.end, t.kit));
      const keep = new Set(want.map(tripKey));
      for (const k of was.trips || []) {
        const t = S.trips.find((x) => tripKey(x) === k);
        if (t && t.start > today && !keep.has(k)) add(`✈️ Remove the trip ${tripText(t)}.`, () => F.store.removeTrip(t));
      }
    }
    if (p.bases) {
      const mine = S.settings.bases || [];
      for (const b of p.bases) {
        const id = baseId(b), cur = mine.find((x) => x.id === id);
        if (!cur || cur.from !== b.from || (cur.to || null) !== b.to || cur.label !== b.label || cur.kit.slice().sort().join() !== b.kit.slice().sort().join())
          add(`🏡 Home base ${baseText(b)}. Weekly goals stay as they are at home.`, () => F.store.setBase(Object.assign({ id }, b)));
      }
      const keep = new Set(p.bases.map(baseId));
      for (const id of was.bases || []) { const cur = mine.find((x) => x.id === id); if (cur && !keep.has(id)) add(`🏡 Remove the home base ${cur.label}.`, () => F.store.removeBase(id)); }
    }
    if (p.fixed) {
      const old = new Set((was.fixed || []).map(fixKey)), now = Date.now();
      for (const x of p.fixed) if (!old.has(fixKey(x)) && instant(x.at, x.tz) + x.min * 60000 > now) add(`🗓️ ${fixName(x)}: ${timeText(instant(x.at, x.tz))} your time.`, null);
      const keep = new Set(p.fixed.map(fixKey));
      for (const x of was.fixed || []) if (!keep.has(fixKey(x)) && instant(x.at, x.tz) > now) add(`🗓️ ${fixName(x)} on ${timeText(instant(x.at, x.tz))} is off the plan.`, null);
    }
    const R = (S.settings.reminders || {}).types || {};
    for (const [k, v] of Object.entries(p.reminders || {})) if (!!R[k] !== v && !(R[k] === undefined && v === F.remind.DEFAULTS[k])) add(`🔔 Reminder “${REMINDERS[k]}”: ${v ? 'on' : 'off'}.`, () => F.remind.setType(k, v));
    if (p.links && !!(S.settings.links || {}).canto !== p.links.canto) add(`🀄 “Canto: 5 cards” row on Today: ${p.links.canto ? 'shown' : 'hidden'}.`, () => { (S.settings.links || (S.settings.links = {})).canto = p.links.canto; });
    return out;
  }
  const changes = (p) => steps(p).map((s) => s.text);

  // ---------- applying and undoing ----------
  const KEEP = ['quotas', 'fast', 'bases', 'reminders', 'links', 'rampFrom'];
  function apply(p) {
    const S = F.store.load(), was = applied();
    const prev = { settings: {}, trips: JSON.parse(JSON.stringify(S.trips)), plan: was ? Object.assign({}, was, { prev: undefined }) : null };
    for (const k of KEEP) prev.settings[k] = S.settings[k] === undefined ? null : JSON.parse(JSON.stringify(S.settings[k]));
    for (const s of steps(p)) if (s.run) s.run();
    const today = F.ui.today();
    S.settings.plan = {
      rev: p.rev, at: Date.now(),
      fixed: p.fixed || (was || {}).fixed || [],
      trips: p.trips ? p.trips.filter((t) => !t.end || t.end >= today).map(tripKey) : (was || {}).trips || [],
      bases: p.bases ? p.bases.map(baseId) : (was || {}).bases || [],
      prev,
    };
    local.last = p; local.pending = null; local.locked = null; local.snoozed = null; persist();
    F.store.save();
    F.game.afterChange();
    F.remind.push();
  }
  function canUndo() { const a = applied(); return !!(a && a.prev); }
  // Back to how things were before the last plan was applied. Anything logged since stays; so do the week scores,
  // because the goal targets go back to exactly the dated versions they were.
  function undo() {
    const S = F.store.load(), a = applied();
    if (!a || !a.prev) return false;
    for (const k of KEEP) { if (a.prev.settings[k] === null) delete S.settings[k]; else S.settings[k] = a.prev.settings[k]; }
    S.trips = a.prev.trips;
    local.snoozed = a.rev;                      // the plan that was undone doesn't pop straight back up on Today,
    if (local.last && local.last.rev === a.rev) local.pending = local.last;   // but it waits in Settings → Plan
    persist();
    if (a.prev.plan) S.settings.plan = a.prev.plan; else delete S.settings.plan;
    const fmax = F.store.fastMax();
    if (S.settings.fast.targetH > fmax) S.settings.fast.targetH = fmax;
    F.store.save();
    F.game.afterChange();
    F.remind.push();
    return true;
  }

  // ---------- offering a plan ----------
  // Returns a line to tell the user. A plan no newer than the one in use is put aside.
  function offer(obj, src) {
    const p = check(obj);
    if (p.rev <= appliedRev()) return p.rev === appliedRev() ? `That plan (revision ${p.rev}) is the one already in use.` : `That plan (revision ${p.rev}) is older than the one in use (${appliedRev()}).`;
    if (local.pending && local.pending.rev > p.rev) return `A newer plan (revision ${local.pending.rev}) is already waiting.`;
    const fresh = !local.pending || local.pending.rev !== p.rev || JSON.stringify(local.pending) !== JSON.stringify(p);
    local.pending = p; local.src = src; local.locked = null;
    if (fresh && src === 'file') local.snoozed = null;
    persist();
    return `Plan revision ${p.rev} is ready — nothing changes until you tap Apply.`;
  }
  const pending = () => (local.pending && local.pending.rev > appliedRev() ? local.pending : null);
  // Text of a plan file: plain JSON, or encrypted like the sync file (then a passphrase is needed).
  async function readText(text, pass) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error('That isn’t a plan file (it isn’t JSON).'); }
    if (o && o.forgeEncrypted) {
      const tries = [pass, local.pass, F.sync.passphrase()].filter(Boolean);
      if (!tries.length) { const e = new Error('This plan is encrypted — enter its passphrase.'); e.needPass = true; throw e; }
      let err = null;
      for (const t of tries) { try { o = await F.sync._codec.decode(text, t); if (t !== F.sync.passphrase()) { local.pass = t; persist(); } err = null; break; } catch (e) { err = e; } }
      if (err) { err.needPass = true; throw err; }
    }
    return o;
  }
  // forge-plan.json found in the sync gist (js/sync.js hands its text over after each sync).
  async function fromGist(text) {
    if (!text) return;
    try {
      const o = await readText(text);
      if (!(o && o.rev > appliedRev())) return;
      const had = pending() ? pending().rev : 0;
      offer(o, 'gist');
      if (pending() && pending().rev !== had) refresh();
    } catch (e) {
      if (e.needPass) { if (local.locked !== text) { local.locked = text; persist(); refresh(); } }
      else console.warn('plan', e);
    }
  }
  function refresh() { const seg = location.hash.replace(/^#\/?/, '').split('/')[0]; if (!seg || seg === 'settings') { if (!document.querySelector('.sheet-back, .tmr') && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) F.app.render(); } }

  // ---------- UI ----------
  function doApply(p) {
    apply(p);
    toast(`Plan revision ${p.rev} applied`, 6000, { label: 'Undo', run: () => { undo(); F.app.render(); toast('Back to how it was'); } });
    F.app.render();
  }
  function list(p) {
    const lines = changes(p);
    return lines.length ? h('ul', { class: 'cues' }, lines.map((t) => h('li', { class: 'small', text: t }))) : h('div', { class: 'small muted', text: 'It matches what’s already set, so applying it changes nothing.' });
  }
  function unlockBox() {
    const inp = h('input', { type: 'password', placeholder: 'Plan passphrase', autocomplete: 'off' });
    return h('div', { class: 'row mt-s', style: { gap: '8px' } }, h('div', { class: 'grow' }, inp),
      h('button', { class: 'btn sm primary', text: 'Unlock', onClick: async () => {
        try { toast(offer(await readText(local.locked, inp.value), 'gist'), 3200); F.app.render(); }
        catch (e) { toast(e.message, 3500); }
      } }));
  }
  // The card on Today: shown while a newer plan is waiting and hasn't been put aside with "Not now".
  function card() {
    if (local.locked && !pending()) return local.lockSnooze === local.locked ? null : h('div', { class: 'card' }, h('div', { class: 'eyebrow', text: '📋 Plan update' }),
      h('div', { class: 'small', text: 'A plan update is waiting in your sync gist, but it’s locked with a passphrase this device doesn’t have.' }), unlockBox(),
      h('button', { class: 'btn xs ghost mt-s', text: 'Not now', onClick: () => { local.lockSnooze = local.locked; persist(); F.app.render(); } }));
    const p = pending();
    if (!p || local.snoozed === p.rev) return null;
    return h('div', { class: 'card' }, h('div', { class: 'eyebrow', text: `📋 Plan update · revision ${p.rev}` }),
      h('div', { class: 'small muted mb', text: 'Nothing has changed yet. Applying it would do this:' }), list(p),
      h('div', { class: 'btngroup mt' },
        h('button', { class: 'btn primary', text: 'Apply', onClick: () => doApply(p) }),
        h('button', { class: 'btn ghost', text: 'Not now', onClick: () => { local.snoozed = p.rev; persist(); F.app.render(); toast('Left as it was — the update waits in Settings → Plan', 3200); } })));
  }
  // A fixed appointment on the day being shown, in the phone's own time.
  function dayLine(date) {
    const mine = fixed().filter((f) => f.date === date);
    if (!mine.length) return null;
    return h('div', { class: 'small muted mt-s', text: mine.map((f) => `🗓️ ${f.id === 'pt' ? 'PT' : f.id === 'flight' ? 'Flight' : 'Appointment'} at ${new Date(f.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`).join(' · ') });
  }
  async function take(text) {
    try { toast(offer(await readText(text), 'file'), 3600); F.app.render(); }
    catch (e) {
      if (!e.needPass) { toast(e.message, 4200); return; }
      const inp = h('input', { type: 'password', placeholder: 'Passphrase', autocomplete: 'off' });
      const sh = sheet(h('div', { class: 'stack' }, h('h2', { text: 'This plan is encrypted' }), h('p', { class: 'small muted', text: 'Enter the passphrase it was locked with. It stays on this device.' }), inp,
        h('button', { class: 'btn primary block', text: 'Open', onClick: async () => {
          try { const msg = offer(await readText(text, inp.value), 'file'); sh.close(); toast(msg, 3600); F.app.render(); }
          catch (err) { toast(err.message, 3500); }
        } })));
    }
  }
  // Settings → Plan
  function settingsBox() {
    const a = applied(), p = pending(), box = h('div');
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    fileIn.addEventListener('change', async () => { const f = fileIn.files[0]; if (f) await take(await f.text()); fileIn.value = ''; });
    const paste = () => {
      const ta = h('textarea', { placeholder: '{ "v": 1, "rev": 2, … }', style: { minHeight: '140px', fontFamily: 'monospace', fontSize: '0.8rem' } });
      const sh = sheet(h('div', { class: 'stack' }, h('h2', { text: 'Paste a plan' }), h('p', { class: 'small muted', text: 'Paste the text of a plan file. Nothing changes until you tap Apply on the card that follows.' }), ta,
        h('button', { class: 'btn primary block', text: 'Read it', onClick: async () => { if (!ta.value.trim()) return; sh.close(); await take(ta.value.trim()); } })));
    };
    const next = fixed().filter((f) => f.end > Date.now()).slice(0, 4);
    box.append(
      h('p', { class: 'small muted', text: 'A plan is a small private file that sets your weekly goals, fast settings, trips, home bases, appointments and reminders in one go. A newer one shows what it would change first, and nothing changes until you tap Apply.' }),
      h('div', { class: 'small', text: a ? `In use: revision ${a.rev}, applied ${F.ui.fmtDate(F.ui.ymd(new Date(a.at)))}.` : 'No plan applied yet.' }),
      next.length ? h('div', { class: 'small muted mt-s', text: 'Coming up: ' + next.map((f) => (f.id === 'pt' ? 'PT ' : '') + timeText(f.at)).join(' · ') }) : null,
      local.locked && !p ? h('div', { class: 'callout amber small mt' }, 'A plan update in your sync gist is locked with a passphrase this device doesn’t have.', unlockBox()) : null,
      p ? h('div', { class: 'callout sky mt' }, h('b', { text: `Revision ${p.rev} is waiting` }), list(p),
        h('div', { class: 'btngroup mt-s' }, h('button', { class: 'btn sm primary', text: 'Apply', onClick: () => doApply(p) }),
          h('button', { class: 'btn sm ghost', text: 'Discard it', onClick: () => { local.pending = null; persist(); F.app.render(); } }))) : null,
      h('div', { class: 'btngroup mt' },
        h('button', { class: 'btn', onClick: () => fileIn.click() }, F.ui.icon('upload', 16), 'Import plan file'),
        h('button', { class: 'btn', text: 'Paste a plan', onClick: paste }),
        canUndo() ? h('button', { class: 'btn ghost', text: `Undo revision ${a.rev}`, onClick: async () => { if (await F.ui.confirmDlg(`Undo plan revision ${a.rev}?`, { ok: 'Undo it', sub: 'Goals, fast settings, trips, home bases and reminders go back to how they were before it. Everything you logged stays.' })) { undo(); F.app.render(); toast('Back to how it was'); } } }) : null,
        fileIn),
      h('p', { class: 'tiny muted mt', text: F.sync.connected() ? `With sync on, Forge also looks for ${FILE} in your sync gist when it opens and when you come back to it.` : `With sync on (below), Forge also picks up ${FILE} from your sync gist by itself.` }));
    return box;
  }

  return { check, changes, apply, undo, canUndo, offer, pending, applied, fixed, instant, fromGist, readText, card, dayLine, settingsBox, FILE, REMINDERS };
})();
