/*
 * "Connect Google Calendar": the person signs in with Google in a pop-up and the app reads the
 * year's events from the calendars they own. Nothing is kept: the access is used once, in the
 * browser, and thrown away.
 *
 *   GoogleCal.connect(clientId, year) -> Promise<[{ summary, allDay, repeats, spans }]>
 *   GoogleCal.toEvents(items, year)   -> the same list, from raw Google Calendar API items
 *
 * Same shape as CalendarFile.parse, so the page lists them the same way.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GoogleCal = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const root = globalThis;
  const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
  const API = 'https://www.googleapis.com/calendar/v3';
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const addDays = (s, n) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };

  /** A Google start/end ({date} for all-day, {dateTime} otherwise) -> { date, midnight } on this device. */
  function readPoint(p) {
    if (!p) return null;
    if (p.date) return { date: p.date, midnight: true };
    const t = new Date(p.dateTime);
    if (isNaN(t)) return null;
    return { date: iso(t.getFullYear(), t.getMonth() + 1, t.getDate()), midnight: t.getHours() === 0 && t.getMinutes() === 0 };
  }

  function toEvents(items, year) {
    const FIRST = iso(year, 1, 1), LAST = iso(year, 12, 31);
    const byKey = new Map();
    for (const it of items || []) {
      if (!it || it.status === 'cancelled' || !it.start) continue;
      if ((it.attendees || []).some((a) => a.self && a.responseStatus === 'declined')) continue;
      const allDay = !!it.start.date;
      const s = readPoint(it.start), e = readPoint(it.end) || s;
      if (!s) continue;
      let a = s.date, b = e.date;
      if (b > a && e.midnight) b = addDays(b, -1); // the end is the moment it stops
      if (b < a) b = a;
      if (b < FIRST || a > LAST) continue;
      if (a < FIRST) a = FIRST;
      if (b > LAST) b = LAST;
      const summary = it.summary || '(no title)';
      const key = it.recurringEventId ? `r:${it.recurringEventId}` : `s:${summary}|${a}|${b}`;
      if (!byKey.has(key)) byKey.set(key, { summary, allDay, repeats: !!it.recurringEventId, spans: [] });
      const ev = byKey.get(key);
      if (!ev.spans.some((sp) => sp[0] === a && sp[1] === b)) ev.spans.push([a, b]);
    }
    const out = Array.from(byKey.values());
    for (const ev of out) ev.spans.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    return out.sort((x, y) => (x.spans[0][0] < y.spans[0][0] ? -1 : x.spans[0][0] > y.spans[0][0] ? 1 : x.summary.localeCompare(y.summary)));
  }

  // ---------- browser only ----------
  let scriptLoading = null;
  function loadGoogle() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (!scriptLoading) {
      scriptLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.onload = resolve;
        s.onerror = () => { scriptLoading = null; reject(new Error('Could not reach Google. Check your connection and try again.')); };
        document.head.appendChild(s);
      });
    }
    return scriptLoading;
  }

  /** Call this on page load so the sign-in pop-up can open straight from the tap. */
  const prepare = () => loadGoogle().catch(() => {});

  function getToken(clientId) {
    return new Promise((resolve, reject) => {
      const client = root.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (r) => {
          if (r && r.access_token && (!r.scope || r.scope.includes(SCOPE))) resolve(r.access_token);
          else if (r && r.access_token) reject(new Error('Calendar access was not ticked. Try again and allow it.'));
          else reject(new Error('Google sign-in did not finish.'));
        },
        error_callback: (e) => reject(new Error(e && e.type === 'popup_failed_to_open'
          ? 'The sign-in window was blocked. Allow pop-ups for this page, or open the link in Safari or Chrome.'
          : 'Google sign-in was closed before it finished.')),
      });
      client.requestAccessToken();
    });
  }

  async function getJson(url, token) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Google Calendar did not answer. Please try again.');
    return res.json();
  }

  async function connect(clientId, year) {
    await loadGoogle();
    const token = await getToken(clientId);
    try {
      const list = await getJson(`${API}/users/me/calendarList?minAccessRole=owner&maxResults=250`, token);
      const calendars = (list.items || []).filter((c) => !/#(holiday|contacts|weeknum)@/.test(c.id));
      const from = new Date(year, 0, 1).toISOString(), to = new Date(year + 1, 0, 1).toISOString();
      const items = [];
      for (const cal of calendars) {
        let page = '';
        for (let i = 0; i < 20; i++) {
          const q = new URLSearchParams({
            timeMin: from, timeMax: to, singleEvents: 'true', maxResults: '2500',
            fields: 'nextPageToken,items(summary,status,start,end,recurringEventId,attendees(self,responseStatus))',
          });
          if (page) q.set('pageToken', page);
          const data = await getJson(`${API}/calendars/${encodeURIComponent(cal.id)}/events?${q}`, token);
          items.push(...(data.items || []));
          page = data.nextPageToken;
          if (!page) break;
        }
      }
      return toEvents(items, year);
    } finally {
      try { root.google.accounts.oauth2.revoke(token, () => {}); } catch (e) { /* access expires by itself within the hour */ }
    }
  }

  return { connect, prepare, toEvents };
});
