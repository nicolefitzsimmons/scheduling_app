/**
 * Shared storage for the trip scheduler: a Google Sheet behind a tiny web app.
 *
 * Setup (once, about two minutes) is in the README under "Connect the shared sheet".
 * Each friend is one row in the "Responses" tab: key | name | busy | text | updated.
 *   busy = comma-separated date ranges, e.g. 2027-06-05/2027-06-06,2027-07-12/2027-07-16
 * To remove someone's answer, delete their row in the sheet.
 * The trip name set from the page is kept in a "Settings" tab.
 *
 * The next line limits the script's permission to the one sheet it is attached to.
 * @OnlyCurrentDoc
 */
var SHEET_NAME = 'Responses';
var MAX_PEOPLE = 200;
var BUSY_RE = /^(\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2})(,\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2})*$/;

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange('A:E').setNumberFormat('@'); // plain text, so Sheets never reformats dates or names
    sh.appendRow(['key', 'name', 'busy', 'text', 'updated']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function settingsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Settings');
  if (!sh) {
    sh = ss.insertSheet('Settings');
    sh.getRange('A:B').setNumberFormat('@');
    sh.getRange(1, 1, 1, 2).setValues([['tripName', '']]);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function keyOf_(name) {
  return String(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

function doGet() {
  try {
    var rows = sheet_().getDataRange().getDisplayValues().slice(1);
    var responses = rows
      .filter(function (r) { return r[0]; })
      .map(function (r) { return { name: r[1], busy: r[2], text: r[3], updated: r[4] }; });
    var tripName = settingsSheet_().getRange(1, 2).getDisplayValue();
    return json_({ ok: true, responses: responses, settings: { tripName: tripName } });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse(e.postData.contents);
    if (body.action === 'settings') {
      var trip = String(body.tripName || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!trip) return json_({ ok: false, error: 'Trip name is required' });
      settingsSheet_().getRange(1, 2).setNumberFormat('@').setValue(trip);
      return json_({ ok: true });
    }
    if (body.action !== 'save') return json_({ ok: false, error: 'Unknown action' });

    var name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    var busy = String(body.busy || '');
    var text = String(body.text || '').slice(0, 4000);
    if (!name) return json_({ ok: false, error: 'Name is required' });
    if (busy && (busy.length > 20000 || !BUSY_RE.test(busy))) return json_({ ok: false, error: 'Bad date list' });

    var sh = sheet_();
    var key = keyOf_(name);
    var keys = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues().map(function (r) { return r[0]; });
    var row = keys.indexOf(key) + 1; // 0 when not found
    if (!row) {
      if (keys.length - 1 >= MAX_PEOPLE) return json_({ ok: false, error: 'This trip is full' });
      row = sh.getLastRow() + 1;
    }
    sh.getRange(row, 1, 1, 5).setNumberFormat('@').setValues([[key, name, busy, text, new Date().toISOString()]]);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}
