(function () {
  'use strict';

  // The code is always loaded fresh, but a browser can keep an older copy of the page itself for
  // a few minutes after an update. If the two do not match, starting up fails; reload the page
  // once so the browser fetches the current one, instead of leaving a blank screen.
  let started = false;
  window.addEventListener('error', () => {
    if (started) return;
    try {
      const key = 'scheduler-reloaded', last = Number(sessionStorage.getItem(key) || 0);
      if (Date.now() - last < 60000) return; // already tried, do not loop
      sessionStorage.setItem(key, String(Date.now()));
      location.reload();
    } catch (e) { /* storage blocked: nothing more to try */ }
  });

  const C = window.TRIP_CONFIG;
  const YEAR = C.year;
  const { parse, util } = window.PlanParser;
  const { iso, addDays, dow, daysInMonth, daysBetween, toRanges, fromRanges } = util;
  const FIRST = iso(YEAR, 1, 1), LAST = iso(YEAR, 12, 31);
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const fmtDay = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fmt = (d) => fmtDay.format(util.toDate(d));
  const fmtRange = (s, e) => (s === e ? fmt(s) : `${fmt(s)} – ${fmt(e)}`);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const keyOf = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
  const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const AVATAR_COLORS = ['#8a5a8f', '#2f6f9f', '#b4532a', '#3d7a5a', '#9a6a16', '#5b5fa8', '#a2446a', '#4a7d86'];
  const colorOf = (name) => {
    let h = 0;
    for (const ch of keyOf(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  };
  const avatar = (name, small) => {
    const a = el('span', 'avatar' + (small ? ' sm' : ''), initials(name));
    a.style.background = colorOf(name);
    return a;
  };

  // ---------- storage: shared Google Sheet when configured, this browser otherwise ----------
  const LS_KEY = `whichweekend-responses-${YEAR}`;
  const LS_ME = `whichweekend-me-${YEAR}`;
  // One row per person (name, busy dates, text = {"events": [trip ids], "note": pasted text}) and
  // one row per trip (name = "trip:<id>", text = {"name": ..., "by": ...}). A person's dates are
  // stored once and reused by every trip they join.
  const TRIP_PREFIX = 'trip:';
  const parseMeta = (text) => {
    try { const m = JSON.parse(text); return m && typeof m === 'object' ? m : {}; } catch (e) { return { note: String(text || '') }; }
  };
  const encodeBusy = (dates) => toRanges(dates).map(([s, e]) => `${s}/${e}`).join(',');
  const decodeBusy = (str) => fromRanges(String(str || '').split(',').filter(Boolean).map((r) => r.split('/')))
    .filter((d) => d >= FIRST && d <= LAST);

  const localStore = {
    async list() {
      try { return { responses: JSON.parse(localStorage.getItem(LS_KEY)) || [] }; } catch (e) { return { responses: [] }; }
    },
    async save(r) {
      const all = (await this.list()).responses.filter((x) => keyOf(x.name) !== keyOf(r.name));
      all.push({ ...r, updated: new Date().toISOString() });
      localStorage.setItem(LS_KEY, JSON.stringify(all));
    },
  };
  // The sheet answers in JSON. Anything else (a Google error or sign-in page) means the web app
  // behind apiUrl is not deployed correctly, so say that instead of a raw parsing error.
  async function readJson(res) {
    const body = await res.text();
    try { return JSON.parse(body); } catch (e) {
      throw new Error('the shared sheet is not answering. Refresh the page; if it keeps happening, tell the organizer');
    }
  }
  const remoteStore = {
    async list() {
      const res = await fetch(`${C.apiUrl}?t=${Date.now()}`);
      const data = await readJson(res);
      if (!data.ok) throw new Error(data.error || 'Could not load responses');
      return { responses: data.responses };
    },
    async post(body) {
      // text/plain keeps this a "simple" request, which Apps Script web apps accept cross-origin.
      const res = await fetch(C.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
      });
      const data = await readJson(res);
      if (!data.ok) throw new Error(data.error || 'Could not save');
    },
    save(r) { return this.post({ action: 'save', ...r }); },
  };
  const store = C.apiUrl ? remoteStore : localStore;

  // ---------- state ----------
  const state = {
    eventId: (new URLSearchParams(location.search).get('e') || '').toLowerCase(), // which trip this page is
    solo: false,            // the "my dates" page: saving dates without joining a trip
    events: [],             // every trip: [{id, name, by}]
    people: [],             // everyone with saved dates: [{name, busy: [dates], events: [ids], note}]
    responses: [],          // the people in this trip
    busy: new Set(),        // my busy dates
    text: '',               // what I pasted, kept for reference
    loadedKey: null,        // name key of the response currently loaded into the calendar
    preset: C.defaultTripLength,
    excluded: new Set(),    // name keys left out of the results
    selected: null,         // [start, end] of the highlighted trip
    shown: 6,
  };

  // ---------- calendar ----------
  function buildCalendar(container) {
    const tiles = new Map();
    for (let m = 1; m <= 12; m++) {
      container.appendChild(el('div', 'month-name', `${MONTH_NAMES[m - 1]} ${YEAR}`)).id = `${container.id}-m${m}`;
      const grid = container.appendChild(el('div', 'grid'));
      const lead = dow(iso(YEAR, m, 1)); // Sunday-first
      for (let i = 0; i < lead; i++) grid.appendChild(el('span'));
      for (let d = 1; d <= daysInMonth(YEAR, m); d++) {
        const date = iso(YEAR, m, d);
        const w = dow(date);
        const b = el('button', 'day' + (w === 0 || w === 6 ? ' we' : ''));
        b.type = 'button';
        b.dataset.d = date;
        b.appendChild(el('span', 'num', String(d)));
        grid.appendChild(b);
        tiles.set(date, b);
      }
    }
    return tiles;
  }
  const mineTiles = buildCalendar($('calMine'));
  const groupTiles = buildCalendar($('calGroup'));

  // ---------- my dates ----------
  function renderMine() {
    for (const [date, b] of mineTiles) {
      const on = state.busy.has(date);
      b.classList.toggle('busy', on);
      b.setAttribute('aria-pressed', on);
      b.setAttribute('aria-label', `${fmt(date)}, ${on ? 'busy' : 'free'}`);
    }
    const days = state.busy.size;
    const weekends = new Set();
    for (const d of state.busy) {
      const w = dow(d);
      if (w === 6) weekends.add(d);
      else if (w === 0) weekends.add(addDays(d, -1));
    }
    const sum = $('summary');
    sum.textContent = '';
    if (!days) sum.textContent = 'Nothing marked yet. If you are free all year, just send it as is.';
    else {
      sum.appendChild(el('b', null, plural(days, 'busy day')));
      sum.appendChild(document.createTextNode(` marked, touching ${plural(weekends.size, 'weekend')}.`));
    }
    $('summaryMobile').textContent = days ? `${plural(days, 'busy day')}, ${plural(weekends.size, 'weekend')}` : 'Nothing marked yet';
    $('clearAll').hidden = !days;
  }

  $('calMine').addEventListener('click', (ev) => {
    const b = ev.target.closest('.day');
    if (!b) return;
    const d = b.dataset.d, w = dow(d);
    const turnOn = !state.busy.has(d);
    let group = [d];
    if (w === 6) group = [d, addDays(d, 1)];      // Saturday -> whole weekend
    else if (w === 0) group = [addDays(d, -1), d]; // Sunday -> whole weekend
    for (const g of group) {
      if (g < FIRST || g > LAST) continue;
      if (turnOn) state.busy.add(g); else state.busy.delete(g);
    }
    renderMine();
  });

  $('clearAll').addEventListener('click', () => {
    if (!confirm('Clear every date you have marked?')) return;
    state.busy.clear();
    state.text = '';
    renderMine();
  });

  // tap / paste switch
  function setMode(mode) {
    $('modeTap').setAttribute('aria-pressed', mode === 'tap');
    $('modePaste').setAttribute('aria-pressed', mode === 'paste');
    $('modeFile').setAttribute('aria-pressed', mode === 'file');
    $('panelTap').hidden = mode !== 'tap';
    $('panelPaste').hidden = mode !== 'paste';
    $('panelFile').hidden = mode !== 'file';
    if (mode === 'paste') $('pasteInput').focus();
  }
  $('modeTap').addEventListener('click', () => setMode('tap'));
  $('modePaste').addEventListener('click', () => setMode('paste'));
  $('modeFile').addEventListener('click', () => setMode('file'));

  // paste a list
  let parsed = null;
  function renderPreview() {
    const box = $('pastePreview');
    box.textContent = '';
    const text = $('pasteInput').value;
    parsed = text.trim() ? parse(text, YEAR) : null;
    $('pasteAdd').disabled = !parsed || !parsed.dates.length;
    $('pasteAdd').textContent = parsed && parsed.dates.length ? `Add ${plural(parsed.dates.length, 'day')} to my calendar` : 'Add to my calendar';
    if (!parsed) return;
    if (parsed.items.length) {
      box.appendChild(el('p', 'preview-title', "Here's what we read:"));
      const ul = box.appendChild(el('ul'));
      for (const it of parsed.items) {
        const li = ul.appendChild(el('li'));
        li.appendChild(el('span', null, fmtRange(it.start, it.end)));
        if (it.weekend) li.appendChild(el('span', 'tag', 'whole weekend'));
      }
    }
    const warn = (title, lines) => {
      if (!lines.length) return;
      box.appendChild(el('p', 'preview-title', title));
      const ul = box.appendChild(el('ul'));
      for (const l of lines) ul.appendChild(el('li', 'warn', l));
    };
    warn("Couldn't find a date in:", parsed.unread);
    warn(`Not in ${YEAR}, skipped:`, parsed.outside);
  }
  let previewTimer;
  $('pasteInput').addEventListener('input', () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 150);
  });
  // Move the pasted list onto the calendar. Returns how many days it held.
  function addPasted(quiet) {
    renderPreview();
    if (!parsed || !parsed.dates.length) return 0;
    for (const d of parsed.dates) state.busy.add(d);
    const text = $('pasteInput').value.trim();
    state.text = state.text ? `${state.text}\n${text}` : text;
    const count = parsed.dates.length;
    $('pasteInput').value = '';
    renderPreview();
    renderMine();
    if (quiet) return count;
    toast(`Added ${plural(count, 'day')}. Check the calendar and tap anything that looks wrong.`);
    const first = mineTiles.get(Array.from(state.busy).sort()[0]);
    if (first && window.matchMedia('(max-width: 760px)').matches) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return count;
  }
  $('pasteAdd').addEventListener('click', () => addPasted(false));

  // import a calendar file: list its events, the person ticks the ones that make them busy
  let fileEvents = []; // [{ summary, allDay, repeats, spans, on }]
  const isAway = (e) => !e.repeats && (e.allDay || e.spans[0][0] !== e.spans[0][1]);
  function fileDates() {
    const dates = new Set();
    for (const e of fileEvents) {
      if (!e.on) continue;
      for (let [a, b] of e.spans) {
        if (dow(b) === 6) b = addDays(b, 1);   // same weekend rule as tapping
        if (dow(a) === 0) a = addDays(a, -1);
        for (let d = a; d <= b; d = addDays(d, 1)) if (d >= FIRST && d <= LAST) dates.add(d);
      }
    }
    return dates;
  }
  function renderFileButton() {
    const n = fileDates().size;
    $('fileAdd').hidden = !fileEvents.length;
    $('fileAdd').disabled = !n;
    $('fileAdd').textContent = n ? `Add ${plural(n, 'day')} to my calendar` : 'Tick the events that make you busy';
  }
  function renderFile(message) {
    const box = $('filePreview');
    box.textContent = '';
    if (message) box.appendChild(el('p', 'preview-title', message));
    const row = (e) => {
      const li = el('li');
      const label = li.appendChild(el('label', 'pick'));
      const cb = label.appendChild(el('input'));
      cb.type = 'checkbox';
      cb.checked = e.on;
      cb.addEventListener('change', () => { e.on = cb.checked; renderFileButton(); });
      label.appendChild(el('span', 'what', e.summary));
      label.appendChild(el('span', 'when', e.repeats
        ? `Repeats, ${plural(e.spans.length, 'time')} in ${YEAR}, from ${fmt(e.spans[0][0])}`
        : fmtRange(e.spans[0][0], e.spans[0][1])));
      return li;
    };
    const away = fileEvents.filter(isAway), other = fileEvents.filter((e) => !isAway(e));
    if (away.length) {
      box.appendChild(el('p', 'preview-title', 'All-day and multi-day events. Untick any that leave you free:'));
      const ul = box.appendChild(el('ul', 'scroll'));
      for (const e of away) ul.appendChild(row(e));
    }
    if (other.length) {
      const det = box.appendChild(el('details'));
      det.appendChild(el('summary', null, `${plural(other.length, 'other event')} (appointments and repeating). Tick any that make you busy`));
      const ul = det.appendChild(el('ul', 'scroll'));
      for (const e of other) ul.appendChild(row(e));
    }
    renderFileButton();
  }
  $('fileInput').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = ''; // so the same file can be chosen again
    if (!file) return;
    fileEvents = [];
    try {
      const text = await window.CalendarFile.readFile(file);
      if (!/BEGIN:VCALENDAR/i.test(text)) return renderFile('That does not look like a calendar file. Export one from your calendar and try again.');
      fileEvents = window.CalendarFile.parse(text, YEAR).map((e) => Object.assign(e, { on: isAway(e) }));
      renderFile(fileEvents.length ? '' : `That calendar has nothing in ${YEAR} yet.`);
    } catch (err) {
      renderFile(err && err.message ? err.message : 'That file could not be read.');
    }
  });
  // connect Google Calendar (only offered when a sign-in client ID is configured)
  if (C.googleClientId) {
    $('googleBlock').hidden = false;
    $('fileHint').textContent = 'Or export a file from any calendar (.ics, or the .zip Google gives you) and choose it here.';
    window.GoogleCal.prepare();
    $('googleConnect').addEventListener('click', async () => {
      const btn = $('googleConnect');
      btn.disabled = true;
      btn.textContent = 'Waiting for Google…';
      fileEvents = [];
      try {
        const events = await window.GoogleCal.connect(C.googleClientId, YEAR);
        fileEvents = events.map((e) => Object.assign(e, { on: isAway(e) }));
        renderFile(fileEvents.length ? '' : `Your calendar has nothing in ${YEAR} yet.`);
      } catch (err) {
        renderFile(err && err.message ? err.message : 'Could not read your Google Calendar.');
      }
      btn.disabled = false;
      btn.textContent = 'Connect Google Calendar';
    });
  }

  // Move the ticked events onto the calendar. Returns how many days they covered.
  function addFile(quiet) {
    const dates = fileDates();
    if (!dates.size) return 0;
    for (const d of dates) state.busy.add(d);
    fileEvents = [];
    renderFile('');
    renderMine();
    if (!quiet) toast(`Added ${plural(dates.size, 'day')}. Check the calendar and tap anything that looks wrong.`);
    return dates.size;
  }
  $('fileAdd').addEventListener('click', () => addFile(false));

  // name: edit or add to an earlier answer saved under the same name
  function findResponse(name) {
    const k = keyOf(name);
    return k ? state.people.find((r) => keyOf(r.name) === k) : null;
  }
  const isEditing = () => !!state.loadedKey && state.loadedKey === keyOf($('nameInput').value);
  const inThisTrip = (r) => !!r && r.events.includes(state.eventId);
  function submitLabel() {
    const r = findResponse($('nameInput').value);
    if (state.solo) return r ? 'Update my dates' : 'Save my dates';
    if (!r) return 'Send my availability';
    if (inThisTrip(r)) return 'Update my availability';
    return isEditing() ? 'Join this trip' : 'Join with my saved dates';
  }
  function setNote(text, btnLabel, onClick) {
    const note = $('nameNote');
    note.textContent = '';
    note.hidden = !text;
    if (!text) return;
    note.appendChild(el('span', null, text));
    if (btnLabel) {
      const b = note.appendChild(el('button', null, btnLabel));
      b.type = 'button';
      b.addEventListener('click', onClick);
    }
  }
  // Put someone's saved dates on the calendar, keeping anything already marked there.
  function mergeSaved(r) {
    for (const d of r.busy) state.busy.add(d);
    if (r.note && !state.text.includes(r.note)) state.text = state.text ? `${r.note}\n${state.text}` : r.note;
    state.loadedKey = keyOf(r.name);
  }
  function loadResponse(r) {
    const had = state.busy.size;
    mergeSaved(r);
    renderMine();
    onNameChange();
    if (had) toast(`Added ${r.name}'s saved dates to what you marked.`);
  }
  function onNameChange() {
    const r = findResponse($('nameInput').value);
    const days = r ? plural(r.busy.length, 'busy day') : '';
    if (!r) setNote('');
    else if (state.solo && isEditing()) {
      setNote(`Editing ${r.name}'s saved dates (${days}). A change here applies to every trip they are in.`);
    } else if (state.solo) {
      setNote(`${r.name} already has saved dates (${days}).`, 'Show my saved dates to edit them', () => loadResponse(r));
    } else if (isEditing() && inThisTrip(r)) {
      setNote(`Editing ${r.name}'s saved dates (${days}). They are shared across all your trips, so a change here applies everywhere.`);
    } else if (isEditing()) {
      setNote(`These are ${r.name}'s saved dates (${days}). Press Join to use them for this trip. No need to enter them again.`);
    } else if (inThisTrip(r)) {
      setNote(`${r.name} is already in this trip (${days} saved).`, 'Show my saved dates to edit them', () => loadResponse(r));
    } else {
      setNote(`${r.name} already has saved dates (${days}). Joining uses them here too.`, 'Show my saved dates', () => loadResponse(r));
    }
    $('submitDesk').textContent = $('submitMobile').textContent = submitLabel();
  }
  $('nameInput').addEventListener('input', onNameChange);

  async function submit() {
    const typed = $('nameInput').value.trim().replace(/\s+/g, ' ');
    if (!typed) {
      toast('Add your name first.');
      $('nameInput').focus();
      $('nameInput').scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (typed.toLowerCase().startsWith(TRIP_PREFIX)) return toast('Please use a different name.');
    // A list still sitting in the paste box is included automatically.
    if ($('pasteInput').value.trim() && !addPasted(true)) {
      setMode('paste');
      return toast('We could not find any dates in your pasted list. Fix it or clear the box, then send again.');
    }
    addFile(true); // so are ticked events from an imported calendar

    // Saved dates are never thrown away: if this person already has some and they are not on the
    // calendar yet, they are added to whatever was just marked.
    const existing = findResponse(typed);
    const wasMember = inThisTrip(existing);
    if (existing && state.loadedKey !== keyOf(typed)) { mergeSaved(existing); renderMine(); }
    const name = existing ? existing.name : typed;
    const events = Array.from(new Set([...(existing ? existing.events : []), ...(state.solo ? [] : [state.eventId])]));

    const buttons = [$('submitDesk'), $('submitMobile')];
    buttons.forEach((b) => { b.disabled = true; b.textContent = 'Sending…'; });
    try {
      await store.save({
        name,
        busy: encodeBusy(Array.from(state.busy)),
        text: JSON.stringify({ events, note: state.text.slice(0, 2000) }),
      });
      state.loadedKey = keyOf(name);
      // On the trip-less page someone may be entering a friend's dates, so keep who "me" is.
      try { if (!state.solo || !localStorage.getItem(LS_ME)) localStorage.setItem(LS_ME, name); } catch (e) { /* private mode */ }
      await refresh();
      if (!state.solo) setView('group');
      onNameChange();
      toast(state.solo ? 'Saved. Your dates are ready for any trip you join.' : wasMember ? 'Saved. Your dates are updated in every trip you are in.'
        : existing ? 'You are in. Your saved dates came with you.'
        : 'You are in. Your dates will carry over to any other trip you join.');
    } catch (err) {
      toast(`Could not send: ${err.message}. Please try again.`);
    } finally {
      buttons.forEach((b) => { b.disabled = false; b.textContent = submitLabel(); });
    }
  }
  $('submitDesk').addEventListener('click', submit);
  $('submitMobile').addEventListener('click', submit);

  // ---------- best dates ----------
  const includedPeople = () => state.responses.filter((r) => !state.excluded.has(keyOf(r.name)));

  function currentLength() {
    if (state.preset === 'custom') {
      const days = Math.min(60, Math.max(1, parseInt($('customDays').value, 10) || 1));
      return { days, start: parseInt($('customStart').value, 10) };
    }
    return C.tripLengths[state.preset];
  }

  function findWindows() {
    const { days, start } = currentLength();
    const people = includedPeople().map((r) => ({ name: r.name, set: new Set(r.busy) }));
    const from = iso(YEAR, +$('monthFrom').value, 1);
    const toM = +$('monthTo').value;
    const to = iso(YEAR, toM, daysInMonth(YEAR, toM));
    const out = [];
    for (let s = from; addDays(s, days - 1) <= to; s = addDays(s, 1)) {
      if (start >= 0 && dow(s) !== start) continue;
      const e = addDays(s, days - 1);
      const conflicts = [];
      let total = 0;
      for (const p of people) {
        let n = 0;
        for (let d = s; d <= e; d = addDays(d, 1)) if (p.set.has(d)) n++;
        if (n) { conflicts.push({ name: p.name, n }); total += n; }
      }
      out.push({ s, e, conflicts, total });
    }
    // fewest people with a clash first, then fewest clashing days, then earliest
    out.sort((a, b) => a.conflicts.length - b.conflicts.length || a.total - b.total || (a.s < b.s ? -1 : 1));
    return out;
  }

  function renderChips() {
    const box = $('lengthChips');
    box.textContent = '';
    const add = (id, label, sub) => {
      const b = box.appendChild(el('button', 'chip'));
      b.type = 'button';
      b.setAttribute('aria-pressed', state.preset === id);
      b.appendChild(el('b', null, label));
      b.appendChild(el('small', null, sub));
      b.addEventListener('click', () => {
        state.preset = id; state.selected = null; state.shown = 6;
        renderChips(); renderGroup();
      });
    };
    C.tripLengths.forEach((t, i) => add(i, t.label, t.sub));
    add('custom', 'Custom', 'pick the days');
    $('customRow').hidden = state.preset !== 'custom';
  }

  function renderPeople() {
    const box = $('people');
    box.textContent = '';
    $('respCount').textContent = state.responses.length || '';
    $('whoHint').textContent = state.responses.length > 1 ? 'tap a name to leave them out' : '';
    if (!state.responses.length) {
      box.appendChild(el('p', 'empty', 'No answers yet. Add your dates to get things started.'));
      return;
    }
    for (const r of state.responses) {
      const k = keyOf(r.name);
      const b = box.appendChild(el('button', 'person'));
      b.type = 'button';
      b.setAttribute('aria-pressed', !state.excluded.has(k));
      b.title = `${plural(r.busy.length, 'busy day')}`;
      b.appendChild(avatar(r.name, true));
      b.appendChild(el('span', null, r.name));
      b.addEventListener('click', () => {
        if (state.excluded.has(k)) state.excluded.delete(k); else state.excluded.add(k);
        state.selected = null;
        renderPeople(); renderGroup();
      });
    }
  }

  function renderHeat() {
    const people = includedPeople();
    const total = people.length;
    const counts = new Map();
    for (const p of people) for (const d of p.busy) counts.set(d, (counts.get(d) || 0) + 1);
    for (const [date, b] of groupTiles) {
      const n = counts.get(date) || 0;
      b.className = 'day' + (dow(date) === 0 || dow(date) === 6 ? ' we' : '');
      let label = 'no answers yet';
      if (total) {
        if (n === 0) { b.classList.add('h-free'); label = 'everyone free'; }
        else if (n === total && total > 1) { b.classList.add('h-all'); label = 'everyone busy'; }
        else { b.classList.add(`h-${Math.min(4, Math.max(1, Math.ceil((n / total) * 4)))}`); label = `${n} of ${total} busy`; }
      }
      if (state.selected && date >= state.selected[0] && date <= state.selected[1]) b.classList.add('sel');
      b.setAttribute('aria-label', `${fmt(date)}, ${label}`);
      let badge = b.querySelector('.n');
      if (n && total) {
        if (!badge) badge = b.appendChild(el('span', 'n'));
        badge.textContent = n;
      } else if (badge) badge.remove();
    }
  }

  function renderWindows() {
    const box = $('wins');
    box.textContent = '';
    const people = includedPeople();
    const { days } = currentLength();
    $('bestTitle').textContent = `Best dates for ${plural(days, 'day')}`;
    if (!people.length) {
      box.appendChild(el('p', 'empty', 'Dates will show up here once people answer.'));
      $('moreWins').hidden = true;
      return;
    }
    const wins = findWindows();
    if (!wins.length) {
      box.appendChild(el('p', 'empty', 'No trip of that length fits in those months.'));
      $('moreWins').hidden = true;
      return;
    }
    for (const w of wins.slice(0, state.shown)) {
      const b = box.appendChild(el('button', 'win'));
      b.type = 'button';
      if (state.selected && state.selected[0] === w.s && state.selected[1] === w.e) b.classList.add('on');
      b.appendChild(el('div', 'win-dates', fmtRange(w.s, w.e)));
      const free = people.length - w.conflicts.length;
      if (!w.conflicts.length) b.appendChild(el('span', 'pill ok', people.length === 1 ? `${people[0].name} is free` : `All ${people.length} free`));
      else {
        b.appendChild(el('span', 'pill some', `${free} of ${people.length} free`));
        b.appendChild(el('div', 'win-who', 'Busy: ' + w.conflicts.map((c) => `${c.name} (${plural(c.n, 'day')})`).join(', ')));
      }
      b.addEventListener('click', () => {
        state.selected = [w.s, w.e];
        renderHeat(); renderWindows();
        const tile = groupTiles.get(w.s);
        if (tile) tile.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    }
    $('moreWins').hidden = wins.length <= state.shown;
  }

  function renderGroup() { renderHeat(); renderWindows(); }

  $('moreWins').addEventListener('click', () => { state.shown += 10; renderWindows(); });
  for (const id of ['customDays', 'customStart', 'monthFrom', 'monthTo']) {
    $(id).addEventListener('input', () => { state.selected = null; state.shown = 6; renderGroup(); });
  }
  $('calGroup').addEventListener('click', (ev) => {
    const b = ev.target.closest('.day');
    if (!b) return;
    const d = b.dataset.d;
    const people = includedPeople();
    if (!people.length) return toast('No answers yet.');
    const busy = people.filter((p) => p.busy.includes(d)).map((p) => p.name);
    toast(busy.length ? `${fmt(d)}: ${busy.join(', ')} busy` : `${fmt(d)}: everyone is free`);
  });

  // ---------- shell ----------
  function setView(view) {
    $('viewMine').hidden = view !== 'mine';
    $('viewGroup').hidden = view !== 'group';
    $('tabMine').setAttribute('aria-pressed', view === 'mine');
    $('tabGroup').setAttribute('aria-pressed', view === 'group');
    window.scrollTo(0, 0);
    if (view === 'group') { renderPeople(); renderGroup(); }
  }
  $('tabMine').addEventListener('click', () => setView('mine'));
  $('editMine').addEventListener('click', () => setView('mine'));
  $('tabGroup').addEventListener('click', () => { setView('group'); refresh().catch(() => {}); });

  // ---------- trips ----------
  const currentTrip = () => state.events.find((e) => e.id === state.eventId) || null;
  const tripLink = (id) => `${location.origin}${location.pathname}?e=${id}`;
  const saveTrip = (t) => store.save({ name: TRIP_PREFIX + t.id, busy: '', text: JSON.stringify({ name: t.name, by: t.by || '' }) });
  const cleanName = (v, max) => v.trim().replace(/\s+/g, ' ').slice(0, max);

  function renderTitle() {
    const t = currentTrip();
    for (const id of ['editTitle', 'copyLink', 'managePeople']) $(id).hidden = !t;
    if (!t && state.solo) {
      $('tripTitle').textContent = 'My dates';
      document.title = 'My dates · scheduler';
      $('inviteRow').hidden = true;
    }
    if (!t) return;
    $('tripTitle').textContent = t.name;
    document.title = `${t.name.replace(/[^\w\s'&-]/g, '').trim()} · scheduler`;
    $('inviteRow').hidden = !t.by;
    if (t.by) {
      $('orgName').textContent = t.by;
      $('orgAvatar').textContent = initials(t.by);
      $('orgAvatar').style.background = colorOf(t.by);
    }
  }
  function showTitleForm(show) {
    $('titleForm').hidden = !show;
    document.querySelector('.title-row').hidden = show;
    if (show) { $('titleInput').value = currentTrip().name; $('titleInput').focus(); $('titleInput').select(); }
  }
  $('editTitle').addEventListener('click', () => showTitleForm(true));
  $('titleCancel').addEventListener('click', () => showTitleForm(false));
  $('titleForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = cleanName($('titleInput').value, 60);
    if (!name) return toast('The trip needs a name.');
    $('titleSave').disabled = true;
    try {
      const t = currentTrip();
      await saveTrip({ ...t, name });
      t.name = name;
      renderTitle();
      showTitleForm(false);
      toast('Trip renamed for everyone.');
    } catch (err) {
      toast(`Could not rename: ${err.message}`);
    } finally {
      $('titleSave').disabled = false;
    }
  });
  $('copyLink').addEventListener('click', async () => {
    const link = tripLink(state.eventId);
    try { await navigator.clipboard.writeText(link); toast('Invite link copied. Paste it in the group chat.'); }
    catch (e) { prompt('Copy this link and send it to your friends:', link); }
  });

  // ---------- managing people ----------
  // A person's row keeps their dates; "events" lists the trips they are in. Taking a trip out of
  // that list removes them from the trip and leaves their dates alone.
  const people = (n) => plural(n, 'person').replace('persons', 'people');
  const savePerson = (p, events) => store.save({
    name: p.name, busy: encodeBusy(p.busy), text: JSON.stringify({ events, note: p.note }),
  });
  function manageRow(p, detail, label, onClick, editHref) {
    const row = el('div', 'manage-row');
    row.appendChild(avatar(p.name, true));
    const who = row.appendChild(el('span', 'who'));
    who.appendChild(el('b', null, p.name));
    who.appendChild(el('small', null, detail));
    if (editHref) {
      const a = row.appendChild(el('a', 'edit', 'Edit dates'));
      a.href = editHref;
      a.setAttribute('aria-label', `Edit dates for ${p.name}`);
    }
    const b = row.appendChild(el('button', null, label));
    b.type = 'button';
    b.setAttribute('aria-label', `${label} ${p.name}`);
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { await onClick(); } catch (err) { toast(`Could not do that: ${err.message}. Please try again.`); }
      b.disabled = false;
    });
    return row;
  }
  function renderMembers() {
    const box = $('memberList');
    box.textContent = '';
    if (!state.responses.length) box.appendChild(el('p', 'hint', 'No one has joined this trip yet.'));
    for (const p of state.responses) {
      box.appendChild(manageRow(p, plural(p.busy.length, 'busy day'), 'Remove', async () => {
        if (!confirm(`Remove ${p.name} from ${currentTrip().name}? Their saved dates are kept for other trips.`)) return;
        await refresh(); // work from the latest copy so nothing they just sent is lost
        const fresh = findResponse(p.name);
        if (fresh) await savePerson(fresh, fresh.events.filter((id) => id !== state.eventId));
        state.excluded.delete(keyOf(p.name));
        await refresh();
        onNameChange();
        toast(`${p.name} is out of this trip. Their dates are still saved.`);
      }));
    }
    // people with saved dates who are not in this trip yet
    const others = state.people.filter((p) => !p.events.includes(state.eventId));
    box.appendChild(el('h3', 'manage-sub', 'Add someone'));
    if (!others.length) box.appendChild(el('p', 'hint', 'Everyone with saved dates is already in this trip.'));
    for (const p of others) {
      box.appendChild(manageRow(p, plural(p.busy.length, 'busy day'), 'Add', async () => {
        await refresh(); // work from the latest copy so nothing they just sent is lost
        const fresh = findResponse(p.name);
        if (fresh) await savePerson(fresh, Array.from(new Set([...fresh.events, state.eventId])));
        await refresh();
        onNameChange();
        toast(`${p.name} is in this trip, with their saved dates.`);
      })).classList.add('add');
    }
    const more = box.appendChild(el('p', 'hint manage-new'));
    more.appendChild(document.createTextNode('Someone without saved dates? '));
    more.appendChild(el('a', null, 'Add their dates first')).href = '?dates';
    more.appendChild(document.createTextNode(', then add them here.'));
  }
  $('managePeople').addEventListener('click', () => {
    const open = $('managePanel').hidden;
    $('managePanel').hidden = !open;
    $('managePeople').setAttribute('aria-expanded', open);
    if (open) renderMembers();
  });
  function renderPeopleList() {
    const box = $('peopleList');
    box.textContent = '';
    if (!state.people.length) box.appendChild(el('p', 'hint', 'No one has saved dates yet.'));
    for (const p of state.people) {
      const trips = state.events.filter((t) => p.events.includes(t.id)).map((t) => t.name);
      const detail = `${plural(p.busy.length, 'busy day')} · ${trips.length ? `in ${trips.join(', ')}` : 'not in a trip'}`;
      box.appendChild(manageRow(p, detail, 'Delete', async () => {
        if (!confirm(`Delete ${p.name} and their saved dates from every trip? This cannot be undone.`)) return;
        await store.save({ name: p.name, busy: '', text: '' }); // a blank row is a removed person
        try { if (keyOf(localStorage.getItem(LS_ME) || '') === keyOf(p.name)) localStorage.removeItem(LS_ME); } catch (e) { /* private mode */ }
        await refresh();
        toast(`${p.name} was deleted.`);
      }, `?dates=${encodeURIComponent(p.name)}`));
    }
  }

  function renderHome() {
    renderPeopleList();
    const box = $('tripList');
    box.textContent = '';
    if (!state.events.length) box.appendChild(el('p', 'empty', 'No trips yet. Start the first one below.'));
    for (const t of state.events) {
      const a = box.appendChild(el('a', 'trip'));
      a.href = `?e=${t.id}`;
      a.appendChild(el('b', null, t.name));
      const n = state.people.filter((p) => p.events.includes(t.id)).length;
      a.appendChild(el('small', null, `${n ? people(n) : 'No one yet'}${t.by ? ` · started by ${t.by}` : ''}`));
    }
  }
  $('newTrip').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = cleanName($('newTripName').value, 60);
    const by = cleanName($('newTripBy').value, 40);
    if (!name) return toast('Give the trip a name.');
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    let id = '';
    do { id = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join(''); }
    while (state.events.some((e) => e.id === id));
    $('newTripGo').disabled = true;
    try {
      await saveTrip({ id, name, by });
      if (by) { try { if (!localStorage.getItem(LS_ME)) localStorage.setItem(LS_ME, by); } catch (e) { /* private mode */ } }
      location.href = `?e=${id}`;
    } catch (err) {
      toast(`Could not create the trip: ${err.message}`);
      $('newTripGo').disabled = false;
    }
  });

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
  }

  async function refresh() {
    const { responses: rows } = await store.list();
    const people = [], events = [];
    for (const r of rows) {
      if (!r || !r.name) continue;
      const name = String(r.name), meta = parseMeta(r.text);
      if (name.toLowerCase().startsWith(TRIP_PREFIX)) {
        events.push({ id: name.slice(TRIP_PREFIX.length).toLowerCase(), name: String(meta.name || 'Untitled trip'), by: String(meta.by || '') });
      } else if (r.busy || r.text) { // a fully blank row is a removed person
        people.push({
          name, busy: decodeBusy(r.busy), updated: r.updated,
          events: Array.isArray(meta.events) ? meta.events.map(String) : [],
          note: String(meta.note || ''),
        });
      }
    }
    state.people = people.sort((a, b) => a.name.localeCompare(b.name));
    state.events = events.sort((a, b) => a.name.localeCompare(b.name));
    state.responses = state.people.filter((p) => p.events.includes(state.eventId));

    state.solo = !currentTrip() && new URLSearchParams(location.search).has('dates');
    const onTrip = !!currentTrip();
    $('loading').hidden = true;
    $('viewHome').hidden = onTrip || state.solo;
    $('eventView').hidden = !onTrip && !state.solo;
    $('tabs').hidden = !onTrip;
    if (state.solo) {
      renderTitle();
      $('submitDesk').textContent = $('submitMobile').textContent = submitLabel();
    } else if (onTrip) {
      renderTitle();
      renderPeople();
      if (!$('managePanel').hidden) renderMembers();
      if (!$('viewGroup').hidden) renderGroup();
    } else {
      document.title = 'scheduler';
      renderHome();
    }
  }

  function init() {
    for (const id of ['monthFrom', 'monthTo']) {
      MONTH_NAMES.forEach((m, i) => { const o = $(id).appendChild(el('option', null, m.slice(0, 3))); o.value = i + 1; });
    }
    $('monthTo').value = 12;
    if (!C.apiUrl) {
      $('banner').hidden = false;
      $('banner').textContent = 'Preview mode: answers are only saved in this browser until the shared sheet is connected (see the README).';
    }
    renderChips();
    renderMine();
    refresh().then(() => {
      let saved = '';
      try { saved = localStorage.getItem(LS_ME) || ''; } catch (e) { /* private mode */ }
      if (state.solo) saved = new URLSearchParams(location.search).get('dates') || saved;
      else if (!currentTrip()) {
        if (state.eventId) toast('That trip link was not found. Here are the current trips.');
        if (saved) $('newTripBy').value = saved;
        return;
      }
      onNameChange();
      if (saved) {
        $('nameInput').value = saved;
        const r = findResponse(saved);
        if (r) loadResponse(r); // saved dates show up without re-entering them
      }
    }).catch((err) => {
      // Nothing to show yet, so say so on the page instead of leaving it blank.
      $('loading').hidden = false;
      $('loadingText').textContent = `Could not load: ${err.message}.`;
      $('loadingRetry').hidden = false;
    });
  }
  $('loadingRetry').addEventListener('click', () => location.reload());
  init();
  started = true;
})();
