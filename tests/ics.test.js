// node tests/ics.test.js
const assert = require('assert');
const { parse } = require('../js/ics.js');

const wrap = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const ev = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const one = (...lines) => parse(wrap(ev(...lines)), 2027);
let n = 0;
const check = (label, got, want) => { assert.deepStrictEqual(got, want, label); n++; };

// all-day: the end date is the day after the last day
check('all-day single', one('DTSTART;VALUE=DATE:20270605', 'DTEND;VALUE=DATE:20270606', 'SUMMARY:Wedding'),
  [{ summary: 'Wedding', allDay: true, repeats: false, spans: [['2027-06-05', '2027-06-05']] }]);
check('all-day range', one('DTSTART;VALUE=DATE:20270312', 'DTEND;VALUE=DATE:20270321', 'SUMMARY:Japan')[0].spans,
  [['2027-03-12', '2027-03-20']]);
check('all-day no end', one('DTSTART;VALUE=DATE:20270704')[0].spans, [['2027-07-04', '2027-07-04']]);
check('no title', one('DTSTART;VALUE=DATE:20270704')[0].summary, '(no title)');

// timed
check('timed same day', one('DTSTART;TZID=America/New_York:20270210T090000', 'DTEND;TZID=America/New_York:20270210T100000', 'SUMMARY:Dentist'),
  [{ summary: 'Dentist', allDay: false, repeats: false, spans: [['2027-02-10', '2027-02-10']] }]);
check('timed overnight', one('DTSTART;TZID=America/New_York:20270210T200000', 'DTEND;TZID=America/New_York:20270212T080000')[0].spans,
  [['2027-02-10', '2027-02-12']]);
check('timed ending at midnight', one('DTSTART;TZID=America/New_York:20270210T200000', 'DTEND;TZID=America/New_York:20270211T000000')[0].spans,
  [['2027-02-10', '2027-02-10']]);

// folded lines, escaped text, nested alarm
check('folded + escaped', one('DTSTART;VALUE=DATE:20270501', 'SUMMARY:Mack\\, Kelly\\; and', '  friends', 'BEGIN:VALARM', 'TRIGGER:-PT10M', 'SUMMARY:alarm', 'END:VALARM')[0].summary,
  'Mack, Kelly; and friends');

// skipped
check('cancelled', one('DTSTART;VALUE=DATE:20270501', 'STATUS:CANCELLED'), []);
check('other year', one('DTSTART;VALUE=DATE:20260501', 'DTEND;VALUE=DATE:20260504'), []);
check('clipped to year', one('DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270104')[0].spans, [['2027-01-01', '2027-01-03']]);

// repeating
check('weekly count', one('DTSTART;VALUE=DATE:20270104', 'RRULE:FREQ=WEEKLY;COUNT=3')[0],
  { summary: '(no title)', allDay: true, repeats: true, spans: [['2027-01-04', '2027-01-04'], ['2027-01-11', '2027-01-11'], ['2027-01-18', '2027-01-18']] });
check('weekly byday until', one('DTSTART;VALUE=DATE:20270105', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270114')[0].spans.map((s) => s[0]),
  ['2027-01-05', '2027-01-07', '2027-01-12', '2027-01-14']);
check('every other week', one('DTSTART;VALUE=DATE:20270104', 'RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3')[0].spans.map((s) => s[0]),
  ['2027-01-04', '2027-01-18', '2027-02-01']);
check('yearly from an earlier year', one('DTSTART;VALUE=DATE:20200815', 'RRULE:FREQ=YEARLY', 'SUMMARY:Birthday')[0].spans, [['2027-08-15', '2027-08-15']]);
check('monthly', one('DTSTART;VALUE=DATE:20271015', 'RRULE:FREQ=MONTHLY')[0].spans.map((s) => s[0]), ['2027-10-15', '2027-11-15', '2027-12-15']);
check('monthly 31st skips short months', one('DTSTART;VALUE=DATE:20270131', 'RRULE:FREQ=MONTHLY;COUNT=3')[0].spans.map((s) => s[0]), ['2027-01-31', '2027-03-31', '2027-05-31']);
check('second Tuesday', one('DTSTART;VALUE=DATE:20270112', 'RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=3')[0].spans.map((s) => s[0]), ['2027-01-12', '2027-02-09', '2027-03-09']);
check('daily with a skipped day', one('DTSTART;VALUE=DATE:20270301', 'RRULE:FREQ=DAILY;COUNT=4', 'EXDATE;VALUE=DATE:20270302')[0].spans.map((s) => s[0]),
  ['2027-03-01', '2027-03-03', '2027-03-04']);
check('repeat ended before the year', one('DTSTART;VALUE=DATE:20250301', 'RRULE:FREQ=WEEKLY;UNTIL=20251231'), []);

// several events come back in date order, duplicates removed
const many = parse(wrap(
  ev('DTSTART;VALUE=DATE:20270901', 'SUMMARY:B'),
  ev('DTSTART;VALUE=DATE:20270301', 'SUMMARY:A'),
  ev('DTSTART;VALUE=DATE:20270301', 'SUMMARY:A'),
), 2027);
check('sorted + deduped', many.map((e) => e.summary), ['A', 'B']);
check('empty file', parse('', 2027), []);
check('not a calendar', parse('hello\nworld: yes', 2027), []);

console.log(`ics: ${n} checks passed`);
