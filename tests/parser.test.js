// Run with: node tests/parser.test.js
const assert = require('assert');
const { parse } = require('../js/parser.js');

const Y = 2027;
const spans = (text) => parse(text, Y).items.map((i) => `${i.start}..${i.end}`);
let n = 0;
const check = (text, expected, msg) => {
  assert.deepStrictEqual(spans(text), expected, msg || text);
  n++;
};

// 2027 reference: Jan 1 is a Friday; Jun 5 is a Saturday; Jun 7 is a Monday.

// --- single dates, many spellings ---
check('June 8', ['2027-06-08..2027-06-08']);
check('june 8th', ['2027-06-08..2027-06-08']);
check('Jun. 8, 2027', ['2027-06-08..2027-06-08']);
check('8 June', ['2027-06-08..2027-06-08']);
check('8th of June', ['2027-06-08..2027-06-08']);
check('6/8', ['2027-06-08..2027-06-08']);
check('6/8/27', ['2027-06-08..2027-06-08']);
check('06/08/2027', ['2027-06-08..2027-06-08']);
check('2027-06-08', ['2027-06-08..2027-06-08']);
check('25/12', ['2027-12-25..2027-12-26'], 'day-first slash date, and Dec 25 2027 is a Saturday');
check('Tuesday June 8 - dentist at 5pm', ['2027-06-08..2027-06-08']);

// --- Saturday means the whole weekend ---
check('June 5', ['2027-06-05..2027-06-06'], 'lone Saturday -> Sat+Sun');
check('6/5', ['2027-06-05..2027-06-06']);
check('June 6', ['2027-06-05..2027-06-06'], 'lone Sunday -> Sat+Sun');
check('6/6 brunch', ['2027-06-05..2027-06-06']);
check('June 6 - June 9', ['2027-06-05..2027-06-09'], 'range starting Sunday gets the Saturday before');
check('June 6-12', ['2027-06-05..2027-06-13'], 'Sunday to Saturday blocks both weekends');
check('Easter', ['2027-03-27..2027-03-28'], 'Easter 2027 is a Sunday');
check('Jan 3', ['2027-01-02..2027-01-03']);
check('June 3-5', ['2027-06-03..2027-06-06'], 'range ending Saturday gets Sunday');
check('June 5 - June 9', ['2027-06-05..2027-06-09'], 'range starting Saturday is unchanged');
check('June 7 - June 11', ['2027-06-07..2027-06-11'], 'Monday to Friday is unchanged');
assert.strictEqual(parse('June 5', Y).items[0].weekend, true);
assert.strictEqual(parse('June 8', Y).items[0].weekend, false);

// --- ranges ---
check('Jan 5-9', ['2027-01-05..2027-01-10'], 'Jan 9 2027 is a Saturday');
check('Jan 4 - 8', ['2027-01-04..2027-01-08']);
check('Jan 4 – Jan 8', ['2027-01-04..2027-01-08']);
check('January 4 to February 2', ['2027-01-04..2027-02-02']);
check('March 15th through the 19th', ['2027-03-15..2027-03-19']);
check('3/15-3/19', ['2027-03-15..2027-03-19']);
check('3/15 - 19', ['2027-03-15..2027-03-19']);
check('June 28-July 2', ['2027-06-28..2027-07-02']);
check('4 - 8 Jan', ['2027-01-04..2027-01-08']);
check('4 Jan - 8 Jan', ['2027-01-04..2027-01-08']);
check('from Aug 2 until Aug 6', ['2027-08-02..2027-08-06']);
check('between Aug 2 and Aug 6', ['2027-08-02..2027-08-06']);
check('2027-08-02 to 2027-08-06', ['2027-08-02..2027-08-06']);
check('Aug 2, 2027 - Aug 6, 2027', ['2027-08-02..2027-08-06']);
check('Dec 27 - Jan 3', ['2027-12-27..2027-12-31'], 'runs past year end, clipped');

// --- lists ---
check('June 8, 15, 22', ['2027-06-08..2027-06-08', '2027-06-15..2027-06-15', '2027-06-22..2027-06-22']);
check('Jan 4-8, 14, 20-22', ['2027-01-04..2027-01-08', '2027-01-14..2027-01-14', '2027-01-20..2027-01-22']);
check('4 Jan, 9 Feb', ['2027-01-04..2027-01-04', '2027-02-09..2027-02-09']);
check('March 3 and April 7', ['2027-03-03..2027-03-03', '2027-04-07..2027-04-07']);
check('6/8; 6/15 & 7/1', ['2027-06-08..2027-06-08', '2027-06-15..2027-06-15', '2027-07-01..2027-07-01']);
check('Wedding June 8\nBeach trip: July 12-16\n\n9/1', [
  '2027-06-08..2027-06-08', '2027-07-12..2027-07-16', '2027-09-01..2027-09-01',
]);

// --- weeks, weekends, months, holidays ---
check('week of June 9', ['2027-06-07..2027-06-13'], 'Mon-Sun week containing the date');
check('weekend of March 3', ['2027-03-06..2027-03-07'], 'next weekend after a Wednesday');
check('weekend of June 5', ['2027-06-05..2027-06-06']);
check('all of August', ['2027-08-01..2027-08-31'], 'Aug 1 is a Sunday, but a whole month stays the month');
check('all of July', ['2027-07-01..2027-07-31'], 'Jul 31 is a Saturday, same');
check('August', ['2027-08-01..2027-08-31']);
check('July through August', ['2027-07-01..2027-08-31']);
check('Thanksgiving', ['2027-11-25..2027-11-25']);
check('Memorial Day weekend', ['2027-05-29..2027-05-31']);
check('Labor Day', ['2027-09-06..2027-09-06']);
check('4th of July weekend', ['2027-07-03..2027-07-04']);
check('Christmas', ['2027-12-25..2027-12-26']);

// --- things that must not turn into dates ---
check('I may be busy June 8', ['2027-06-08..2027-06-08'], '"may" the verb is not the month');
check('May 10', ['2027-05-10..2027-05-10']);
check('in May', ['2027-05-01..2027-05-31']);
check('June 8 for 3 days with 12 people', ['2027-06-08..2027-06-08']);
check('Feb 30', []);

// --- reporting ---
let r = parse('no idea yet\nJune 8\nMarch 3 2026', Y);
assert.deepStrictEqual(r.unread, ['no idea yet']);
assert.deepStrictEqual(r.outside, ['March 3 2026']);
assert.deepStrictEqual(r.dates, ['2027-06-08']);
r = parse('June 4-5\nJune 5', Y);
assert.deepStrictEqual(r.dates, ['2027-06-04', '2027-06-05', '2027-06-06'], 'dates are de-duplicated');

console.log(`parser: ${n} format checks passed`);
