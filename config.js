// App settings. Edit these, commit, and the site updates.
// Trips themselves (names, who is in them) are created from the page and live in the sheet.
window.TRIP_CONFIG = {
  year: 2027,

  // Paste the Google Apps Script web app URL here (see README, "Connect the shared sheet").
  // While this is empty the app runs in preview mode: responses stay in your own browser.
  apiUrl: 'https://script.google.com/macros/s/AKfycbyUQpd0JDdSdZJpTLBysuNhJZXx9e69atJiR9yX3BiClXBFFzVor4s5maMQdAvwWPtF-Q/exec',

  // Optional: a Google sign-in client ID turns on the "Connect Google Calendar" button
  // (see README, "Connect Google Calendar"). Leave empty to offer file import only.
  googleClientId: '614999553029-tfln47bvnvjtdpostnj9039svf788o4q.apps.googleusercontent.com',

  // Trip lengths offered on the results page. start: 6 = Saturday, 5 = Friday.
  tripLengths: [
    { label: 'Weekend', sub: '2 days', days: 2, start: 6 },
    { label: 'Long weekend', sub: '4 days, Fri to Mon', days: 4, start: 5 },
    { label: '9 days', sub: '2 weekends', days: 9, start: 6 },
    { label: '16 days', sub: '3 weekends', days: 16, start: 6 },
    { label: '23 days', sub: '4 weekends', days: 23, start: 6 },
  ],
  defaultTripLength: 2, // index into tripLengths
};
