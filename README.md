# scheduling_app

A small page for picking 2027 trip dates with friends. Each person says when they are busy, and the page ranks the dates where the most people are free.

## Trips

The home page lists every trip and has a form to start a new one. Each trip has its own link (`?e=<id>`); use **Copy invite link** on the trip page and send that to the group. **Rename trip** changes the name for everyone.

**A person's dates are saved once, under their name, and reused by every trip they join.** Joining a second trip is name plus one button; nothing is entered again. Changing your dates in one trip changes them in all of them.

## What friends do

1. Open the trip link and type their name.
2. Either **tap the calendar** (a Saturday or Sunday blocks the whole weekend, a weekday blocks one day) or **paste a list** of PTO and plans in any format, or **import a calendar** file (Google Calendar: Settings → Import & export → Export; any `.ics` or the `.zip` Google gives you). Imported events are listed so they can tick the ones that make them busy; all-day and multi-day events are ticked to start with, and only the dates are saved, never event names. A list left in the paste box is included when they send.
3. Press **Send my availability**.

If they already have saved dates (from this trip or another one), the button reads **Join this trip** or **Update my availability** instead. On the same device their dates are already on the calendar; on another device they type their name and can press **Show my saved dates**. Saved dates are never overwritten by a blank calendar: anything new is added to them, and a day is only removed by tapping it off.

### Pasted lists

There is no required format. One entry per line or comma-separated, with or without notes:

```
Mar 12-20 Japan
6/5 wedding
July 3rd through the 11th
June 8, 15, 22
2027-08-02 to 2027-08-06
between Sep 20 and Sep 24
Memorial Day weekend
week of Oct 4
all of August
```

- A date with no year means 2027. `6/5` is read as June 5 (month first).
- **A weekend is all or nothing**, the same as tapping it. A Saturday also blocks the Sunday, and a Sunday also blocks the Saturday. This applies to single dates and to the first and last day of a range, but not to whole-month entries like `all of August`.
- The page shows what it read before anything is added, and flags lines it found no date in.

## Best dates

The **Best dates** tab has a heat map of the year (green = everyone free, orange = some busy) and a ranked list of trips for the chosen length:

| Option | Days | Runs |
| --- | --- | --- |
| Weekend | 2 | Sat to Sun |
| Long weekend | 4 | Fri to Mon |
| 9 days, 2 weekends | 9 | Sat to the Sunday after next |
| 16 days, 3 weekends | 16 | Sat to Sun |
| 23 days, 4 weekends | 23 | Sat to Sun |
| Custom | 1 to 60 | any start day |

Trips are ranked by fewest people with a clash, then fewest clashing days, then earliest. You can limit the months and tap a name to leave someone out. The options live in `config.js`.

## Setup

### 1. Connect the shared sheet

Until this is done the page runs in preview mode and answers stay in each person's own browser.

1. Create a new Google Sheet (any name).
2. In the sheet: **Extensions → Apps Script**. Delete everything in the editor, paste in the full contents of [`backend/Code.gs`](backend/Code.gs) (open the file and copy all of it, not its name), and save.
3. **Deploy → New deployment → Web app**. Set *Execute as* **Me** and *Who has access* **Anyone**. Deploy and approve the permission prompt.
4. Copy the web app URL (ends in `/exec`) into `apiUrl` in [`config.js`](config.js), commit and push.

Everything lands in the `Responses` tab:

- one row per person: their name, busy date ranges, and in `text` the trips they are in, e.g. `{"events":["k7m2xp"],"note":"..."}`
- one row per trip, named `trip:<id>`, with `text` like `{"name":"Portugal 2027","by":"Nicole"}`

Delete a person's row to remove them everywhere, or a `trip:` row to remove that trip. The `Settings` tab is no longer used.

If `backend/Code.gs` changes later: paste the new contents into the editor, then **Deploy → Manage deployments → pencil icon → Version: New version → Deploy**. That keeps the same URL.

Anyone who has the page link can see all trips, join them, and change answers; there are no logins. That is fine for a friend group, but do not post the link publicly.

### 2. Put the page online

GitHub Pages serves `main` at https://nicolefitzsimmons.github.io/scheduling_app/ (repo **Settings → Pages**). A push to `main` updates it within about a minute.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `styles.css` | the page |
| `config.js` | year, trip lengths, sheet URL |
| `js/parser.js` | free-form date reader |
| `js/app.js` | calendar, saving, ranking |
| `backend/Code.gs` | Google Apps Script for the shared sheet |
| `tests/parser.test.js` | parser checks: `node tests/parser.test.js` |

Run locally with `python3 -m http.server` in this folder, then open http://localhost:8000.

## Connect Google Calendar (optional)

This turns on a **Connect Google Calendar** button in the Import calendar tab, so people can sign in with Google (works on a phone) instead of exporting a file. The app reads the year's events from the calendars they own, in their browser, lists them with checkboxes, and saves only the dates they add. Access is dropped straight after reading.

One-time setup, done by the site owner:

1. Go to <https://console.cloud.google.com/>, create a project (any name).
2. **APIs & Services → Library**: search for **Google Calendar API** and enable it.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform): choose **External**, fill in the app name and your email, and add the scope `.../auth/calendar.readonly`. Then **publish** the app (move it from Testing to In production) so people other than you can sign in.
4. **Credentials → Create credentials → OAuth client ID → Web application**. Under **Authorized JavaScript origins** add the site's origin, for example `https://nicolefitzsimmons.github.io` (no path, no trailing slash).
5. Copy the client ID (ends in `.apps.googleusercontent.com`) into `googleClientId` in [`config.js`](config.js).

Because the app is not verified by Google, friends see a "Google hasn't verified this app" screen and continue through **Advanced**. Unverified apps are limited to 100 people. Sign-in does not work inside in-app browsers (Instagram, Messenger); the link has to be opened in Safari or Chrome.

## Removing people

- **From one trip:** open the trip, **Manage people → Remove**. They leave that trip; their saved dates stay for other trips.
- **Completely:** on the home page, **People → Delete**. This blanks their row in the sheet (the app ignores blank rows).

## Dates without a trip

On the home page, **People → Add my dates** opens a calendar that is not tied to any trip (`?dates`). Dates saved there wait under the person's name and come along when they join a trip. **Edit dates** next to a name opens the same page for that person.
