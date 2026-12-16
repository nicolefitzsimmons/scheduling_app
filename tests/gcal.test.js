// node tests/gcal.test.js
const assert = require('assert');
const { toEvents } = require('../js/gcal.js');

let n = 0;
const check = (label, got, want) => { assert.deepStrictEqual(got, want, label); n++; };
const day = (s, e, extra) => Object.assign({ start: { date: s }, end: { date: e } }, extra);
// local times, written without an offset so the checks pass in any time zone
const timed = (s, e, extra) => Object.assign({ start: { dateTime: s }, end: { dateTime: e } }, extra);

check('all-day single', toEvents([day('2027-06-05', '2027-06-06', { summary: 'Wedding' })], 2027),
  [{ summary: 'Wedding', allDay: true, repeats: false, spans: [['2027-06-05', '2027-06-05']] }]);
check('all-day range', toEvents([day('2027-03-12', '2027-03-21')], 2027)[0].spans, [['2027-03-12', '2027-03-20']]);
check('no title', toEvents([day('2027-03-12', '2027-03-13')], 2027)[0].summary, '(no title)');
check('timed same day', toEvents([timed('2027-02-10T09:00:00', '2027-02-10T10:00:00', { summary: 'Dentist' })], 2027),
  [{ summary: 'Dentist', allDay: false, repeats: false, spans: [['2027-02-10', '2027-02-10']] }]);
check('timed multi-day', toEvents([timed('2027-02-10T20:00:00', '2027-02-12T08:00:00')], 2027)[0].spans, [['2027-02-10', '2027-02-12']]);
check('timed ending at midnight', toEvents([timed('2027-02-10T20:00:00', '2027-02-11T00:00:00')], 2027)[0].spans, [['2027-02-10', '2027-02-10']]);
check('cancelled', toEvents([day('2027-03-12', '2027-03-13', { status: 'cancelled' })], 2027), []);
check('declined', toEvents([day('2027-03-12', '2027-03-13', { attendees: [{ self: true, responseStatus: 'declined' }] })], 2027), []);
check('accepted', toEvents([day('2027-03-12', '2027-03-13', { attendees: [{ self: true, responseStatus: 'accepted' }, { responseStatus: 'declined' }] })], 2027).length, 1);
check('other year', toEvents([day('2026-03-12', '2026-03-13')], 2027), []);
check('clipped to year', toEvents([day('2026-12-30', '2027-01-04')], 2027)[0].spans, [['2027-01-01', '2027-01-03']]);
check('repeating grouped into one', toEvents([
  timed('2027-01-11T10:00:00', '2027-01-11T10:30:00', { summary: 'Standup', recurringEventId: 'x' }),
  timed('2027-01-04T10:00:00', '2027-01-04T10:30:00', { summary: 'Standup', recurringEventId: 'x' }),
], 2027), [{ summary: 'Standup', allDay: false, repeats: true, spans: [['2027-01-04', '2027-01-04'], ['2027-01-11', '2027-01-11']] }]);
check('same event on two calendars once', toEvents([day('2027-06-05', '2027-06-06', { summary: 'A' }), day('2027-06-05', '2027-06-06', { summary: 'A' })], 2027).length, 1);
check('date order', toEvents([day('2027-09-01', '2027-09-02', { summary: 'B' }), day('2027-03-01', '2027-03-02', { summary: 'A' })], 2027).map((e) => e.summary), ['A', 'B']);
check('empty', toEvents([], 2027), []);

console.log(`gcal: ${n} checks passed`);
