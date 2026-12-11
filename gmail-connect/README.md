# Navras Connect for Gmail: one-time deployment (about 5 minutes)

This Google Apps Script is behind the **Connect Gmail** button in Navras. It runs inside each user's
own Google account (as them), searches only for bills, statements, receipts, bookings and order
updates, and sends each match, unchanged, to that user's own `@navras.org` address every 5 minutes.
It also sends the user's main Google Calendar (read-only) whenever it changes, as one .ics file.
Scopes: read Gmail, send Gmail, read Calendar, manage its own timers, see the account's email address.
Users who set up Gmail forwarding by hand can add only the calendar (`?mode=calendar`).

## Deploy

Use the Google account that should own "Navras" (users will see it as the app's developer).

1. Open <https://script.google.com> → **New project**. Rename it **Navras** (top left).
2. **Project Settings** (gear) → tick **Show "appsscript.json" manifest file in editor**.
3. **Editor** (`< >`):
   - Open `appsscript.json` and replace everything with this folder's `appsscript.json` (it switches on the
     Gmail and Calendar advanced services).
   - Open `Code.gs` and replace everything with this folder's `Code.js`.
   - Save (Ctrl/Cmd + S).
4. **Deploy** → **New deployment** → gear next to "Select type" → **Web app**.
   - Description: `Navras Connect`
   - Execute as: **User accessing the web app**
   - Who has access: **Anyone with Google account**
   - **Deploy**, then **Authorize access** and allow it for your own account.
5. Copy the **Web app URL** (ends in `/exec`).
6. Put the URL in `gmail-connect/url.txt` (one line) and redeploy Navras. The **Connect Gmail**
   button appears in Gmail setup.

## Updating the script later

Edit the code, then **Deploy** → **Manage deployments** → pencil → Version: **New version** → **Deploy**.
The URL stays the same, so the app does not need redeploying. Users' timers keep running.

If the update adds a permission (as the Calendar update did), each connected user must open Connect
once more and allow it; until then Google stops their timer with "authorization required".

## Google's review (before going past 100 users)

Gmail read access is a *restricted* scope. Until Google verifies the app:

- users see **"Google hasn't verified this app"** and have to tap **Advanced → Go to Navras (unsafe)**;
- at most **100 users** can grant access in total.

To lift both: in Apps Script **Project Settings → Google Cloud Platform project**, switch to a
standard Google Cloud project, set up the **OAuth consent screen** (app name Navras, homepage
navras.org, privacy policy URL, the four scopes above), and submit for verification. Restricted
scopes also need an annual third-party security assessment (CASA) arranged through Google.

## Limits (consumer Gmail)

- Sending: Gmail's usual daily limit applies. The script sends at most 40 mails per run and the first
  run catches up the last 30 days.
- Mails larger than 14 MB are skipped (the relay accepts 20 MB after encoding).
- Triggers: one 5-minute timer per user; each run takes a few seconds (about 15–25 min of the 90 min/day trigger quota for consumer accounts). Disconnect also revokes the Google permission (`ScriptApp.invalidateAuth`).
