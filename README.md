# scheduling_app

A small page for picking 2027 trip dates with friends. Each person says when they are busy, and the page ranks the trips where the most people are free.

## What friends do

1. Type their name.
2. Either **tap the calendar** (a Saturday or Sunday blocks the whole weekend, a weekday blocks one day) or **paste a list** of PTO and plans in any format.
3. Press **Send my availability**.

To edit or add later, they open the link again. On the same device their answer is already loaded; on another device they type their name and press **Load my saved dates to edit them**. Then they tap or paste more dates and press **Update my availability**.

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

Answers land in a `Responses` tab, one row per person. Delete a row to remove someone. The trip name lives in a `Settings` tab and can be changed from the page with **Rename trip**.

If `backend/Code.gs` changes later: paste the new contents into the editor, then **Deploy → Manage deployments → pencil icon → Version: New version → Deploy**. That keeps the same URL.

Anyone who has the page link can add or overwrite an answer; there are no logins. That is fine for a friend group, but do not post the link publicly.

### 2. Put the page online

Repo **Settings → Pages → Deploy from a branch → `main` / root**. The page is then at `https://nicolefitzsimmons.github.io/scheduling_app/`.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `styles.css` | the page |
| `config.js` | trip name, year, trip lengths, sheet URL |
| `js/parser.js` | free-form date reader |
| `js/app.js` | calendar, saving, ranking |
| `backend/Code.gs` | Google Apps Script for the shared sheet |
| `tests/parser.test.js` | parser checks: `node tests/parser.test.js` |

Run locally with `python3 -m http.server` in this folder, then open http://localhost:8000.
