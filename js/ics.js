/*
 * Reads a calendar export (.ics, the format Google Calendar, Apple Calendar and Outlook all
 * export) and returns the events that fall in one year.
 *
 *   CalendarFile.parse(text, year) -> [{ summary, allDay, repeats, spans: [[start, end], ...] }]
 *   CalendarFile.readFile(file)    -> Promise<string>   (.ics, or the .zip Google hands out)
 *
 * Dates are 'YYYY-MM-DD' strings, spans are inclusive. A repeating event is one entry with one
 * span per time it happens in the year. Works in the browser (window.CalendarFile) and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalendarFile = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fromDate = (dt) => dt.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fromDate(d); };
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const MAX_STEPS = 6000;

  const unescape = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

  /** '20270312', '20270312T090000' or '20270312T090000Z' -> { date, timed, midnight } */
  function readStamp(value) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(String(value).trim());
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4] == null) return { date: iso(y, mo, d), timed: false, midnight: true };
    let hh = Number(m[4]), mm = Number(m[5]), date = iso(y, mo, d);
    if (m[7]) { // UTC -> this device's local day
      const local = new Date(Date.UTC(y, mo - 1, d, hh, mm));
      date = iso(local.getFullYear(), local.getMonth() + 1, local.getDate());
      hh = local.getHours(); mm = local.getMinutes();
    }
    return { date, timed: true, midnight: hh === 0 && mm === 0 };
  }

  function readRule(text) {
    const r = {};
    for (const part of String(text).split(';')) {
      const i = part.indexOf('=');
      if (i > 0) r[part.slice(0, i).toUpperCase()] = part.slice(i + 1).toUpperCase();
    }
    return r;
  }

  /** nth weekday of a month, e.g. (2027, 5, 1, 2) = second Monday of May; n = -1 is the last. */
  function nthWeekday(y, m, weekday, n) {
    const hits = [];
    for (let d = 1; d <= daysInMonth(y, m); d++) if (toDate(iso(y, m, d)).getUTCDay() === weekday) hits.push(iso(y, m, d));
    return n > 0 ? hits[n - 1] : hits[hits.length + n];
  }

  /** Start dates of every time a repeating event happens, up to `last`. */
  function occurrences(first, rule, last) {
    const freq = rule.FREQ, every = Math.max(1, parseInt(rule.INTERVAL, 10) || 1);
    const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
    const untilStamp = rule.UNTIL ? readStamp(rule.UNTIL) : null;
    const stop = untilStamp && untilStamp.date < last ? untilStamp.date : last;
    const byDay = (rule.BYDAY || '').split(',').filter(Boolean)
      .map((t) => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(t)).filter(Boolean)
      .map((m) => ({ n: m[1] ? parseInt(m[1], 10) : 0, day: DAYS[m[2]] }));
    const out = [];
    const push = (d) => {
      if (!d || d < first || out.length >= count) return true;
      if (d > stop) return false;
      out.push(d);
      return true;
    };
    const [fy, fm, fd] = first.split('-').map(Number);

    if (freq === 'DAILY') {
      for (let i = 0, d = first; i < MAX_STEPS && out.length < count && d <= stop; i++, d = addDays(d, every)) push(d);
    } else if (freq === 'WEEKLY') {
      const days = byDay.length ? byDay.map((b) => b.day).sort((a, b) => a - b) : [toDate(first).getUTCDay()];
      let week = addDays(first, -toDate(first).getUTCDay()); // Sunday of the first week
      for (let i = 0; i < MAX_STEPS && out.length < count && week <= stop; i++, week = addDays(week, 7 * every)) {
        for (const wd of days) push(addDays(week, wd));
      }
    } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
      const step = freq === 'YEARLY' ? 12 * every : every;
      for (let i = 0, y = fy, m = fm; i < MAX_STEPS && out.length < count; i++) {
        if (iso(y, m, 1) > stop) break;
        const nth = byDay.filter((b) => b.n);
        if (nth.length) nth.map((b) => nthWeekday(y, m, b.day, b.n)).filter(Boolean).sort().forEach(push);
        else if (fd <= daysInMonth(y, m)) push(iso(y, m, fd));
        m += step;
        y += Math.floor((m - 1) / 12);
        m = ((m - 1) % 12) + 1;
      }
    } else {
      push(first);
    }
    return out;
  }

  function parse(text, year) {
    const FIRST = iso(year, 1, 1), LAST = iso(year, 12, 31);
    const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const events = [];
    let ev = null, depth = 0;

    for (const line of lines) {
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const head = line.slice(0, colon), value = line.slice(colon + 1);
      const name = head.split(';')[0].toUpperCase();
      if (name === 'BEGIN') {
        if (value.trim().toUpperCase() === 'VEVENT' && !ev) ev = { exdates: new Set() };
        else if (ev) depth++; // an alarm or other block inside the event
        continue;
      }
      if (name === 'END') {
        if (ev && depth) depth--;
        else if (ev && value.trim().toUpperCase() === 'VEVENT') { events.push(ev); ev = null; }
        continue;
      }
      if (!ev || depth) continue;
      if (name === 'SUMMARY') ev.summary = unescape(value);
      else if (name === 'DTSTART') ev.start = readStamp(value);
      else if (name === 'DTEND') ev.end = readStamp(value);
      else if (name === 'DURATION') ev.duration = value.trim();
      else if (name === 'RRULE') ev.rule = readRule(value);
      else if (name === 'STATUS') ev.status = value.trim().toUpperCase();
      else if (name === 'RECURRENCE-ID') ev.moved = true;
      else if (name === 'EXDATE') for (const v of value.split(',')) { const s = readStamp(v); if (s) ev.exdates.add(s.date); }
    }

    const out = [], seen = new Set();
    for (const e of events) {
      if (!e.start || e.status === 'CANCELLED') continue;
      const allDay = !e.start.timed;
      // how many extra days the event runs past its first day
      let extra = 0;
      if (e.end) {
        extra = daysBetween(e.start.date, e.end.date);
        if (extra > 0 && (allDay || e.end.midnight)) extra -= 1; // the end is the moment it stops
      } else if (e.duration) {
        const m = /P(?:(\d+)W)?(?:(\d+)D)?/.exec(e.duration);
        const days = m ? (Number(m[1] || 0) * 7 + Number(m[2] || 0)) : 0;
        extra = Math.max(0, allDay ? days - 1 : days);
      }
      if (extra < 0) extra = 0;

      const starts = e.rule ? occurrences(e.start.date, e.rule, LAST) : [e.start.date];
      const spans = [];
      for (const s of starts) {
        if (e.exdates.has(s)) continue;
        let a = s, b = addDays(s, extra);
        if (b < FIRST || a > LAST) continue;
        if (a < FIRST) a = FIRST;
        if (b > LAST) b = LAST;
        spans.push([a, b]);
      }
      if (!spans.length) continue;
      const summary = e.summary || '(no title)';
      const key = `${summary}|${spans[0][0]}|${spans[0][1]}|${spans.length}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ summary, allDay, repeats: !!e.rule, spans });
    }
    return out.sort((a, b) => (a.spans[0][0] < b.spans[0][0] ? -1 : a.spans[0][0] > b.spans[0][0] ? 1 : a.summary.localeCompare(b.summary)));
  }

  // ---------- reading the file (browser) ----------
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Text of every .ics file inside a .zip, joined together. */
  async function unzip(buf) {
    const view = new DataView(buf), bytes = new Uint8Array(buf), dec = new TextDecoder();
    let end = -1;
    for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 66000; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error('That zip file could not be read.');
    const total = view.getUint16(end + 10, true);
    let p = view.getUint32(end + 16, true);
    const texts = [];
    for (let n = 0; n < total && view.getUint32(p, true) === 0x02014b50; n++) {
      const method = view.getUint16(p + 10, true), size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true), extraLen = view.getUint16(p + 30, true), noteLen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + noteLen;
      if (!/\.ics$/i.test(name)) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method === 0) texts.push(dec.decode(data));
      else if (method === 8) texts.push(dec.decode(await inflate(data)));
    }
    if (!texts.length) throw new Error('There is no calendar file inside that zip.');
    return texts.join('\n');
  }

  async function readFile(file) {
    const buf = await file.arrayBuffer();
    const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (b[0] === 0x50 && b[1] === 0x4b) return unzip(buf); // "PK": a zip
    return new TextDecoder().decode(buf);
  }

  return { parse, readFile, unzip };
});
