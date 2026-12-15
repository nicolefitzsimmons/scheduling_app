/*
 * Free-form date parser for PTO / "when I'm busy" lists.
 *
 * There is no required format. It reads things like:
 *   Jan 5            January 5th, 2027     5 Jan          1/5      2027-01-05
 *   Jan 5-9          Jan 5 - Feb 2         3/14-3/21      June 5, 12, 19
 *   March 14th through the 21st            between June 5 and June 9
 *   week of June 14  weekend of March 6    Memorial Day weekend    all of August
 *
 * Rule: a weekend is all or nothing, the same as tapping it on the calendar.
 * An entry that ends on a Saturday also blocks the Sunday, and an entry that
 * starts on a Sunday also blocks the Saturday before it.
 *
 * Works in the browser (window.PlanParser) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlanParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- date helpers (all UTC, dates are 'YYYY-MM-DD' strings) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const toDate = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const fromDate = (dt) => dt.toISOString().slice(0, 10);
  const addDays = (s, n) => {
    const d = toDate(s);
    d.setUTCDate(d.getUTCDate() + n);
    return fromDate(d);
  };
  const dow = (s) => toDate(s).getUTCDay(); // 0 = Sunday ... 6 = Saturday
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const validYMD = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);

  /** Sorted list of dates -> [[start, end], ...] of consecutive runs. */
  function toRanges(dates) {
    const sorted = Array.from(new Set(dates)).sort();
    const out = [];
    for (const d of sorted) {
      const last = out[out.length - 1];
      if (last && addDays(last[1], 1) === d) last[1] = d;
      else out.push([d, d]);
    }
    return out;
  }
  function fromRanges(ranges) {
    const out = [];
    for (const [s, e] of ranges) {
      for (let d = s; d <= e; d = addDays(d, 1)) out.push(d);
    }
    return out;
  }

  // ---------- vocabulary ----------
  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
    jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const RANGE_WORDS = new Set(['to', 'through', 'thru', 'until', 'till', 'til']);
  const FILLERS = new Set([
    'the', 'of', 'on', 'from', 'all', 'entire', 'whole', 'month',
    'mon', 'monday', 'tue', 'tues', 'tuesday', 'wed', 'weds', 'wednesday',
    'thu', 'thur', 'thurs', 'thursday', 'fri', 'friday', 'sat', 'saturday', 'sun', 'sunday',
  ]);
  // "may" is also a verb, so it only counts as a month next to one of these (or a day number).
  const MAY_CUES = new Set([
    'in', 'of', 'all', 'during', 'month', 'entire', 'whole', 'early', 'mid', 'late',
    'through', 'thru', 'to', 'until', 'till', 'til', 'and', 'from', 'between',
  ]);

  // ---------- holidays (US), computed for the trip year ----------
  const nthDow = (y, m, target, n) => {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return iso(y, m, 1 + ((target - first + 7) % 7) + 7 * (n - 1));
  };
  const lastDow = (y, m, target) => {
    const last = daysInMonth(y, m);
    const d = new Date(Date.UTC(y, m - 1, last)).getUTCDay();
    return iso(y, m, last - ((d - target + 7) % 7));
  };
  const easter = (y) => {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return iso(y, month, day);
  };
  const HOLIDAYS = [
    [/\b(new year'?s eve|nye)\b/g, (y) => iso(y, 12, 31)],
    [/\bnew year'?s?( day)?\b/g, (y) => iso(y, 1, 1)],
    [/\b(mlk|martin luther king)( jr\.?)?( day)?\b/g, (y) => nthDow(y, 1, 1, 3)],
    [/\bpresident'?s?'? day\b/g, (y) => nthDow(y, 2, 1, 3)],
    [/\beaster\b/g, (y) => easter(y)],
    [/\bmemorial day\b/g, (y) => lastDow(y, 5, 1)],
    [/\bjuneteenth\b/g, (y) => iso(y, 6, 19)],
    [/\b(independence day|fourth of july)\b/g, (y) => iso(y, 7, 4)],
    [/\blabou?r day\b/g, (y) => nthDow(y, 9, 1, 1)],
    [/\b(indigenous peoples?'? day|columbus day)\b/g, (y) => nthDow(y, 10, 1, 2)],
    [/\bhalloween\b/g, (y) => iso(y, 10, 31)],
    [/\bveteran'?s?'? day\b/g, (y) => iso(y, 11, 11)],
    [/\bthanksgiving\b/g, (y) => nthDow(y, 11, 4, 4)],
    [/\b(christmas|xmas) eve\b/g, (y) => iso(y, 12, 24)],
    [/\b(christmas|xmas)( day)?\b/g, (y) => iso(y, 12, 25)],
  ];

  // ---------- lexer ----------
  const TOKEN_RE = new RegExp(
    [
      '§h(\\d{4})-(\\d{2})-(\\d{2})',                          // 1-3  holiday marker
      '(\\d{4})-(\\d{1,2})-(\\d{1,2})(?!\\d)',                 // 4-6  ISO date
      '(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{4}|\\d{2}))?(?![\\d\\/])', // 7-9 slash date
      '\\d+:\\d+\\s*(?:am|pm)?',                               //      clock time (ignored)
      '(\\d+)(?:st|nd|rd|th)?(?![a-z\\d])',                    // 10   number / ordinal
      '\\d+[a-z]+',                                            //      5pm, 3d ... (ignored)
      "([a-z]+)(?:'[a-z]*)?\\.?",                              // 11   word
      '([-–—]+|→)',                                            // 12   dash
      '([,;&+])',                                              // 13   list separator
    ].join('|'),
    'g'
  );

  function lex(line, year) {
    let s = line.toLowerCase().replace(/[()[\]{}"“”*•·]/g, ' ').replace(/’/g, "'");
    for (const [re, fn] of HOLIDAYS) s = s.replace(re, () => ` §h${fn(year)} `);

    const raw = [];
    let m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(s))) {
      if (m[1]) raw.push({ t: 'date', y: +m[1], m: +m[2], d: +m[3], holiday: true });
      else if (m[4]) raw.push({ t: 'date', y: +m[4], m: +m[5], d: +m[6], yx: true });
      else if (m[7]) {
        let a = +m[7], b = +m[8];
        if (a > 12 && b <= 12) [a, b] = [b, a]; // 25/12 -> Dec 25
        let y = year, yx = false;
        if (m[9]) { y = +m[9]; if (y < 100) y += 2000; yx = true; }
        raw.push({ t: 'date', y, m: a, d: b, yx });
      } else if (m[10]) raw.push({ t: 'num', n: +m[10] });
      else if (m[11]) raw.push({ t: 'word', w: m[11] });
      else if (m[12]) raw.push({ t: 'range' });
      else if (m[13]) raw.push({ t: 'sep' });
      else raw.push({ t: 'noise' });
    }

    const out = [];
    let between = false;
    for (let k = 0; k < raw.length; k++) {
      const r = raw[k];
      if (r.t !== 'word') { out.push(r); continue; }
      const w = r.w, prev = raw[k - 1], next = raw[k + 1];
      if (MONTHS[w]) {
        if (w === 'may') {
          const nearNum = (next && next.t === 'num' && next.n <= 31) || (prev && prev.t === 'num');
          const cue = prev && (prev.t === 'range' || (prev.t === 'word' && MAY_CUES.has(prev.w)));
          const alone = !prev && !next;
          if (!nearNum && !cue && !alone) { out.push({ t: 'noise' }); continue; }
        }
        out.push({ t: 'month', m: MONTHS[w] });
      } else if (RANGE_WORDS.has(w)) out.push({ t: 'range' });
      else if (w === 'and') { out.push({ t: between ? 'range' : 'sep' }); between = false; }
      else if (w === 'between') between = true;
      else if (w === 'week' || w === 'weekend' || w === 'wknd' || w === 'wkend') {
        const kind = w === 'week' ? 'week' : 'weekend';
        if (next && next.t === 'word' && next.w === 'of') { out.push({ t: 'pre', kind }); k++; }
        else out.push({ t: 'post', kind });
      } else if (FILLERS.has(w)) continue;
      else out.push({ t: 'noise' });
    }
    return out;
  }

  // ---------- parser ----------
  function parseLine(line, year) {
    const toks = lex(line, year);
    const isDay = (t) => t && t.t === 'num' && t.n >= 1 && t.n <= 31;

    // Pass 1: turn month + number combinations into dates.
    const els = [];
    let curMonth = null;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], nx = toks[i + 1], nx2 = toks[i + 2];
      if (t.t === 'date') { els.push(t); curMonth = t.m; }
      else if (t.t === 'month') {
        if (isDay(nx)) { els.push({ t: 'date', y: year, m: t.m, d: nx.n }); i++; }
        else els.push({ t: 'month', m: t.m, y: year });
        curMonth = t.m;
      } else if (t.t === 'num') {
        if (t.n >= 2000 && t.n <= 2100) { // a year: attach to the date just before it
          let j = els.length - 1;
          if (j >= 0 && els[j].t === 'sep') j--;
          if (j >= 0 && (els[j].t === 'date' || els[j].t === 'month')) {
            els[j].y = t.n; els[j].yx = true; els.length = j + 1;
          }
        } else if (!isDay(t)) els.push({ t: 'noise' });
        else if (nx && nx.t === 'month' && !isDay(nx2)) { // day first: "5 Jan"
          els.push({ t: 'date', y: year, m: nx.m, d: t.n });
          curMonth = nx.m; i++;
          for (let j = els.length - 2; j >= 0; j--) { // "5 - 9 Jan": give the 5 its month
            if (els[j].t === 'num') els[j] = { t: 'date', y: year, m: nx.m, d: els[j].n };
            else if (els[j].t !== 'range' && els[j].t !== 'sep') break;
          }
        } else {
          const p = els[els.length - 1];
          if (curMonth && p && (p.t === 'range' || p.t === 'sep')) {
            els.push({ t: 'date', y: year, m: curMonth, d: t.n }); // "June 5, 12" / "Jan 5-9"
          } else els.push({ t: 'num', n: t.n });
        }
      } else els.push(t);
    }

    // Pass 2: attach "week of" / "weekend" modifiers to their date.
    const clean = [];
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      if (e.t === 'pre') {
        if (els[i + 1] && els[i + 1].t === 'date') els[i + 1].mod = e.kind;
      } else if (e.t === 'post') {
        const p = clean[clean.length - 1];
        if (p && p.t === 'date' && !p.mod) p.mod = e.kind;
        else clean.push({ t: 'noise' });
      } else clean.push(e);
    }

    const interval = (e) => {
      if (e.t === 'month') return [iso(e.y, e.m, 1), iso(e.y, e.m, daysInMonth(e.y, e.m))];
      if (!validYMD(e.y, e.m, e.d)) return null;
      const d = iso(e.y, e.m, e.d), w = dow(d);
      if (e.mod === 'week') return w === 0 ? [d, addDays(d, 6)] : [addDays(d, 1 - w), addDays(d, 7 - w)];
      if (e.mod === 'weekend') {
        if (e.holiday) { // long weekend around the holiday
          if (w === 1) return [addDays(d, -2), d];           // Mon: Sat-Mon
          if (w === 2) return [addDays(d, -3), d];           // Tue: Sat-Tue
          if (w === 0) return [addDays(d, -1), d];           // Sun: Sat-Sun
          return [d, addDays(d, w === 6 ? 1 : 7 - w)];       // Wed-Sat: through Sunday
        }
        if (w === 0) return [addDays(d, -1), d];
        if (w === 5) return [d, addDays(d, 2)];
        const sat = addDays(d, 6 - w);
        return [sat, addDays(sat, 1)];
      }
      return [d, d];
    };

    // Pass 3: build intervals, joining "A to B".
    const items = [];
    const isPoint = (e) => e && (e.t === 'date' || e.t === 'month');
    for (let i = 0; i < clean.length; i++) {
      const a = clean[i];
      if (!isPoint(a)) continue;
      let iv = interval(a);
      let first = a, last = a;
      if (clean[i + 1] && clean[i + 1].t === 'range' && isPoint(clean[i + 2])) {
        const b = clean[i + 2];
        let ivb = interval(b);
        if (iv && ivb && ivb[1] < iv[0] && !b.yx) { b.y += 1; ivb = interval(b); } // Dec 28 - Jan 3
        if (iv && ivb) iv = ivb[1] >= iv[0] ? [iv[0], ivb[1]] : [ivb[0], iv[1]];
        else iv = iv || ivb;
        if (iv === ivb || (ivb && iv[1] === ivb[1])) last = b;
        if (ivb && iv[0] === ivb[0]) first = b;
        i += 2;
      }
      if (!iv) continue;
      // A Saturday or Sunday at either edge blocks the whole weekend, same as tapping one.
      // Whole-month entries ("all of August") are left exactly as the month.
      let weekend = false;
      if (last.t === 'date' && dow(iv[1]) === 6) { iv = [iv[0], addDays(iv[1], 1)]; weekend = true; }
      if (first.t === 'date' && dow(iv[0]) === 0) { iv = [addDays(iv[0], -1), iv[1]]; weekend = true; }
      items.push({ start: iv[0], end: iv[1], weekend });
    }
    return items;
  }

  /**
   * parse(text, year) -> {
   *   items:   [{start, end, weekend, source}]  within the year, in input order
   *   dates:   sorted unique busy dates within the year
   *   unread:  lines with text we found no date in
   *   outside: lines whose dates all fall outside the year
   * }
   */
  function parse(text, year) {
    const lo = iso(year, 1, 1), hi = iso(year, 12, 31);
    const items = [], unread = [], outside = [];
    for (const rawLine of String(text || '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const found = parseLine(line, year);
      if (!found.length) { if (/[a-z0-9]/i.test(line)) unread.push(line); continue; }
      let kept = 0;
      for (const it of found) {
        const start = it.start < lo ? lo : it.start;
        const end = it.end > hi ? hi : it.end;
        if (start > end) continue;
        items.push({ start, end, weekend: it.weekend, source: line });
        kept++;
      }
      if (!kept) outside.push(line);
    }
    const set = new Set();
    for (const it of items) for (const d of fromRanges([[it.start, it.end]])) set.add(d);
    return { items, dates: Array.from(set).sort(), unread, outside };
  }

  return {
    parse,
    util: { iso, toDate, fromDate, addDays, dow, daysInMonth, daysBetween, toRanges, fromRanges },
  };
});
