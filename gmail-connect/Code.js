/**
 * Navras Connect for Gmail (Google Apps Script web app, runs as the person who opens it).
 *
 * What it does, and nothing else:
 *  • Every 5 minutes it searches the person's Gmail for bills, statements, receipts, bookings and
 *    order updates (the same search as the Navras filter; OTP / login / password mails excluded).
 *  • Each match is sent, unchanged and as an attachment, to that person's own Navras address
 *    (…@navras.org), where their phone reads it. Nothing is stored here except the Navras address,
 *    the time of the last search and the IDs of mails already sent (so none is sent twice).
 *  • Google Calendar (main calendar, read-only): whenever it changes, the coming events are sent the
 *    same way, as one calendar file, so meetings and birthdays appear in Navras. It never changes
 *    the calendar or answers invites.
 *  • It cannot delete, change or label mail (read-only + send scopes), and it only ever sends to a
 *    @navras.org address.
 *  • Disconnect: open the web app with ?action=disconnect, or remove access at
 *    myaccount.google.com/permissions. Either stops it completely.
 */

var NAVRAS_DOMAIN = 'navras.org';
var APP_URL = 'https://navras.org';
var EVERY_MINUTES = 5;    // Apps Script allows 1, 5, 10, 15 or 30; 5 keeps well inside the 90 min/day trigger quota
var BACKFILL_DAYS = 30;     // first catch-up; promotions/social/forums are never included
var MAX_PER_RUN = 40;
var MAX_RAW_BYTES = 14 * 1024 * 1024;   // the Navras relay accepts 20 MB; base64 adds a third
var KEEP_IDS = 400;
var CAL_PAST_DAYS = 1;          // calendar window sent to Navras: yesterday …
var CAL_AHEAD_DAYS = 120;       // … to four months ahead
var CAL_MAX = 400;
var CAL_RECHECK_MS = 6 * 3600 * 1000;   // the window moves on; also re-check from the timer every 6 h

// Keep in step with app/src/lib/filters.ts (a test checks this).
var QUERIES = [
  '{statement invoice receipt "payment due" "amount due" "due date" renewal subscription "auto-debit" mandate premium EMI booking "e-ticket" itinerary PNR reservation "boarding pass" "tax invoice" "contract note" folio NAV "order confirmation" shipped dispatched shipment "out for delivery" delivered "on its way" "on the way" "order placed" order tracking arriving appointment "lab report" prescription bill} -subject:(OTP OR "one time password" OR "verification code" OR "security code" OR "login code" OR "sign-in" OR "password reset" OR "reset your password" OR "do not share") -category:promotions -category:social -category:forums',
  'has:attachment filename:pdf -subject:(OTP OR "one time password" OR "verification code" OR "security code" OR "login code" OR "sign-in" OR "password reset" OR "reset your password" OR "do not share") -category:promotions -category:social -category:forums',
  '{"out for delivery" delivered shipped dispatched shipment "on its way" "on the way" "order placed" "arriving today" "your order" "your package"} -subject:("sign-in" OR "sign in" OR password OR "verification code" OR "login code" OR "new device") -category:promotions -category:social -category:forums'
];
// Never: mail this account sent, chats, spam, bin, and Navras's own wrappers.
var ALWAYS = ' -in:sent -in:chats -in:spam -in:trash -from:me -to:' + NAVRAS_DOMAIN;

/** A Navras address, and nothing else, may receive mail. */
function validAddress_(to) {
  to = String(to || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{2,63}@navras\.org$/.test(to) ? to : '';
}

// ---------------------------------------------------------------- web app

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action === 'disconnect') return page_(disconnectHtml_());
  var to = validAddress_(p.to);
  if (!to) return page_(card_('This link isn’t complete', '<p>Open Navras and tap <b>Connect Gmail</b> again.</p>' + back_('Back to Navras', APP_URL)));
  return page_(p.mode === 'calendar' ? calendarHtml_(to) : connectHtml_(to));
}

// The buttons on these pages submit a normal form to the web app itself (a full page load, not a call
// from inside Google's sandboxed frame), so they work in Safari, in-app browsers and with several Google
// accounts signed in. A one-time token stops another site from submitting it on the person's behalf.
function token_(action, to) {
  var t = Utilities.getUuid();
  CacheService.getUserCache().put('tok:' + t, action + '|' + (to || ''), 1800);
  return t;
}
function checkToken_(t, action, to) {
  var cache = CacheService.getUserCache();
  var v = t && cache.get('tok:' + t);
  if (v) cache.remove('tok:' + t);
  return v === action + '|' + (to || '');
}
function form_(action, to, label) {
  return '<form method="post" target="_top" action="' + esc_(ScriptApp.getService().getUrl()) + '" onsubmit="var b=this.querySelector(\'button\');b.disabled=true;b.textContent=\'Please wait…\'">' +
    '<input type="hidden" name="action" value="' + action + '"><input type="hidden" name="to" value="' + esc_(to || '') + '">' +
    '<input type="hidden" name="token" value="' + token_(action, to) + '"><button type="submit">' + label + '</button></form>';
}

function doPost(e) {
  var p = (e && e.parameter) || {};
  var to = validAddress_(p.to);
  var again = function (msg) { return page_(card_('Please try again', '<p>' + msg + '</p>' + back_('Back to Navras', APP_URL))); };
  if (p.action === 'disconnect') {
    if (!checkToken_(p.token, 'disconnect', '')) return again('This page expired. Open it again from Navras.');
    disconnect();
    return page_(card_('Disconnected', '<div class="box"><div class="v ok">✓ Nothing more will be sent, and Navras no longer has access to this Google account.</div></div>' + back_('Back to Navras', APP_URL + '/?gmail=disconnected')));
  }
  if (!to || (p.action !== 'connect' && p.action !== 'calendar')) return again('This link isn’t complete. Open Navras and tap Connect again.');
  if (!checkToken_(p.token, p.action, to)) return again('This page expired. Open it again from Navras.');
  var r = connect(to, p.action === 'calendar' ? 'calendar' : '');
  if (p.action === 'calendar') {
    return page_(card_(r.calendar ? 'Calendar added' : 'Calendar not allowed',
      r.calendar ? '<div class="box"><div class="v ok">✓ Your events arrive in Navras in a minute or two.</div></div>' + back_('Back to Navras', APP_URL + '/?gmail=calendar&to=' + encodeURIComponent(to))
        : '<p>Google was not given calendar access. Open this page again from Navras and allow Calendar.</p>' + back_('Back to Navras', APP_URL)));
  }
  return page_(card_('Connected', '<div class="box"><div class="v ok">✓ Connected</div><p style="margin:6px 0 0">Your recent bills and receipts arrive in Navras in a minute or two, and new ones every 5 minutes.' +
    (r.calendar ? ' Your calendar is on its way too.' : ' Calendar was not allowed, so only email is sent.') + '</p></div>' + back_('Back to Navras', APP_URL + '/?gmail=connected&to=' + encodeURIComponent(to))));
}

/** Called from the Connect button. */
function connect(to, mode) {
  to = validAddress_(to);
  if (!to) throw new Error('Not a Navras address');
  var props = PropertiesService.getUserProperties();
  // "calendar": Gmail already forwards by itself (set up by hand), so only the calendar is sent.
  // A full connect later switches mail on; a calendar-only connect never switches it off.
  if (mode !== 'calendar') props.setProperty('mail', 'on');
  else if (!props.getProperty('mail')) props.setProperty('mail', 'off');
  var lock = LockService.getUserLock();
  lock.waitLock(20000);
  try {
    var changed = props.getProperty('to') !== to;
    props.setProperty('to', to);
    if (changed || !props.getProperty('since')) {
      props.setProperty('since', String(Math.floor(Date.now() / 1000) - BACKFILL_DAYS * 86400));
      props.setProperty('done', '[]');
    }
    stopTriggers_();
    startTrigger_();
  } finally { lock.releaseLock(); }
  var calendar = startCalendar_();
  // The catch-up (last 30 days, first calendar send) runs in the background straight after, so this
  // page answers at once even on a slow phone connection.
  ScriptApp.newTrigger('firstRun').timeBased().after(20 * 1000).create();
  return { sent: 0, calendar: calendar, account: Session.getEffectiveUser().getEmail(), to: to };
}

function firstRun() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'firstRun') ScriptApp.deleteTrigger(t); });
  var props = PropertiesService.getUserProperties();
  if (props.getProperty('mail') !== 'off') forwardNew();
  if (props.getProperty('cal') === 'on') syncCalendar_(true);
}

/** Google Calendar, read-only: a trigger on calendar changes, and a first full send. false if the
 *  person didn't allow calendar access (Google lets them untick it). */
function startCalendar_() {
  var props = PropertiesService.getUserProperties();
  try {
    Calendar.Events.list('primary', { maxResults: 1, timeMin: new Date().toISOString() });
  } catch (e) { props.setProperty('cal', 'off'); return false; }
  props.setProperty('cal', 'on');
  props.deleteProperty('calHash');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'calendarChanged') ScriptApp.deleteTrigger(t); });
  try { ScriptApp.newTrigger('calendarChanged').forUserCalendar(Session.getEffectiveUser().getEmail()).onEventUpdated().create(); } catch (e) { /* the 5-minute timer still re-checks every 6 h */ }
  return true;
}

/** Runs when anything in the calendar changes (Google calls it within a minute or so). */
function calendarChanged() { syncCalendar_(false); }

function disconnect() {
  stopTriggers_();
  PropertiesService.getUserProperties().deleteAllProperties();
  // Also take back the Google permission itself, so Navras no longer appears under
  // "Third-party apps with account access". Connecting again asks for permission afresh.
  try { ScriptApp.invalidateAuth(); } catch (e) { /* already revoked */ }
  return true;
}

function startTrigger_() {
  var props = PropertiesService.getUserProperties();
  // Calendar only: a 6-hourly re-check is enough (calendar changes arrive through their own trigger).
  if (props.getProperty('mail') === 'off') ScriptApp.newTrigger('forwardNew').timeBased().everyHours(6).create();
  else ScriptApp.newTrigger('forwardNew').timeBased().everyMinutes(EVERY_MINUTES).create();
  props.setProperty('every', every_());
}
function every_() { return PropertiesService.getUserProperties().getProperty('mail') === 'off' ? 'h6' : String(EVERY_MINUTES); }

function stopMailTimer_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'forwardNew') ScriptApp.deleteTrigger(t); });
}

function stopTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['forwardNew', 'calendarChanged', 'firstRun'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
}

// ---------------------------------------------------------------- the 5-minute job

function forwardNew() {
  var props = PropertiesService.getUserProperties();
  var to = validAddress_(props.getProperty('to'));
  if (!to) { stopTriggers_(); return 0; }
  var lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) return 0;
  // Users connected under an older interval move to the current one on their next run.
  if (props.getProperty('every') !== every_()) { stopMailTimer_(); startTrigger_(); }
  if (props.getProperty('mail') === 'off') { lock.releaseLock(); if (props.getProperty('cal') === 'on') syncCalendar_(false); return 0; }
  var sent = 0;
  try {
    var since = Number(props.getProperty('since')) || Math.floor(Date.now() / 1000) - 86400;
    var startedAt = Math.floor(Date.now() / 1000);
    var done = JSON.parse(props.getProperty('done') || '[]');
    var seen = {};
    done.forEach(function (id) { seen[id] = true; });
    // Oldest first, so a long backlog goes in order across runs.
    var ids = [];
    QUERIES.forEach(function (q) {
      var pageToken;
      do {
        var res = Gmail.Users.Messages.list('me', { q: q + ALWAYS + ' after:' + (since - 3600), maxResults: 100, pageToken: pageToken });
        (res.messages || []).forEach(function (m) { if (!seen[m.id] && ids.indexOf(m.id) < 0) ids.push(m.id); });
        pageToken = res.nextPageToken;
      } while (pageToken && ids.length < 300);
    });
    ids.reverse();
    var finished = true;
    for (var i = 0; i < ids.length; i++) {
      if (sent >= MAX_PER_RUN) { finished = false; break; }
      var id = ids[i];
      var msg = Gmail.Users.Messages.get('me', id, { format: 'raw' });
      var bytes = typeof msg.raw === 'string' ? Utilities.base64DecodeWebSafe(msg.raw) : msg.raw;
      if (bytes && bytes.length <= MAX_RAW_BYTES) {
        var wrapper = buildWrapper_(to, Utilities.base64Encode(bytes), id);
        Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(Utilities.newBlob(wrapper).getBytes()) }, 'me');
        sent++;
      }
      done.push(id);
    }
    props.setProperty('done', JSON.stringify(done.slice(-KEEP_IDS)));
    // Move the window forward only once everything up to now has gone; overlap is covered by "done".
    if (finished) props.setProperty('since', String(startedAt - 600));
    props.setProperty('lastRun', String(startedAt));
  } finally { lock.releaseLock(); }
  if (props.getProperty('cal') === 'on' && Date.now() - Number(props.getProperty('calAt') || 0) > CAL_RECHECK_MS) syncCalendar_(false);
  return sent;
}

// ---------------------------------------------------------------- Google Calendar (read-only)

function syncCalendar_(force) {
  var props = PropertiesService.getUserProperties();
  var to = validAddress_(props.getProperty('to'));
  if (!to || props.getProperty('cal') !== 'on') return 0;
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) return 0;
  try {
    var now = Date.now();
    var from = new Date(now - CAL_PAST_DAYS * 86400000), until = new Date(now + CAL_AHEAD_DAYS * 86400000);
    var items = [], pageToken, res;
    do {
      res = Calendar.Events.list('primary', { timeMin: from.toISOString(), timeMax: until.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken: pageToken });
      items = items.concat(res.items || []);
      pageToken = res.nextPageToken;
    } while (pageToken && items.length < CAL_MAX);
    var defaults = ((res && res.defaultReminders) || []).filter(function (r) { return r.method === 'popup'; });
    var ics = calendarIcs_(items.slice(0, CAL_MAX), ymd_(from), ymd_(until), defaults.length ? defaults[0].minutes : null);
    props.setProperty('calAt', String(now));
    var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ics, Utilities.Charset.UTF_8));
    if (!force && hash === props.getProperty('calHash')) return 0;
    // Ping the phone only when something in the next 36 hours is new or changed; otherwise quiet.
    var soon = soonSignature_(items, now);
    var urgent = force || soon !== props.getProperty('calSoon');
    var mail = calendarMail_(to, ics, !urgent);
    Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(Utilities.newBlob(mail).getBytes()) }, 'me');
    props.setProperty('calHash', hash);
    props.setProperty('calSoon', soon);
    return 1;
  } finally { lock.releaseLock(); }
}

function ymd_(d) { return Utilities.formatDate(d, 'Etc/UTC', 'yyyy-MM-dd'); }

function soonSignature_(items, now) {
  return items.filter(function (e) {
    var s = Date.parse((e.start && (e.start.dateTime || e.start.date)) || '');
    return s && s - now < 36 * 3600000;
  }).map(function (e) { return [e.id, e.updated, e.status].join('/'); }).join('|');
}

function icsText_(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsUtc_(iso) { return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }

/** Calendar API events → one .ics (METHOD:PUBLISH) that Navras reads like an invite, plus the
 *  window it covers (X-NAVRAS-SYNC), so events no longer listed are removed in Navras. */
function calendarIcs_(items, fromDay, toDay, defaultMins) {
  var out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Navras//Connect//EN', 'METHOD:PUBLISH', 'X-NAVRAS-SYNC:' + fromDay + '/' + toDay, 'X-NAVRAS-ORIGIN:google'];
  items.forEach(function (e) {
    if (!e || e.status === 'cancelled' || e.eventType === 'workingLocation') return;
    var self = (e.attendees || []).filter(function (a) { return a.self; })[0];
    if (self && self.responseStatus === 'declined') return;
    out.push('BEGIN:VEVENT', 'UID:' + (e.iCalUID || e.id), 'X-NAVRAS-KEY:' + e.id, 'SUMMARY:' + icsText_(e.summary || '(No title)'));
    if (e.start && e.start.date) {
      out.push('DTSTART;VALUE=DATE:' + e.start.date.replace(/-/g, ''));
      if (e.end && e.end.date) out.push('DTEND;VALUE=DATE:' + e.end.date.replace(/-/g, ''));
    } else if (e.start && e.start.dateTime) {
      out.push('DTSTART:' + icsUtc_(e.start.dateTime));
      if (e.end && e.end.dateTime) out.push('DTEND:' + icsUtc_(e.end.dateTime));
    }
    if (e.location) out.push('LOCATION:' + icsText_(e.location));
    if (e.description) out.push('DESCRIPTION:' + icsText_(String(e.description).replace(/<[^>]+>/g, ' ').slice(0, 1500)));
    var video = e.hangoutLink || ((e.conferenceData && e.conferenceData.entryPoints) || []).filter(function (p) { return p.entryPointType === 'video'; }).map(function (p) { return p.uri; })[0];
    if (video) out.push('URL:' + video);
    if (e.organizer && !e.organizer.self) out.push('ORGANIZER;CN=' + icsText_(e.organizer.displayName || e.organizer.email) + ':mailto:' + e.organizer.email);
    out.push('X-NAVRAS-RESPONSE:' + (self ? self.responseStatus : 'accepted'));
    if (e.eventType && e.eventType !== 'default') out.push('X-NAVRAS-TYPE:' + e.eventType);
    out.push('STATUS:' + (e.status === 'tentative' ? 'TENTATIVE' : 'CONFIRMED'));
    var rem = e.reminders || {};
    var popup = rem.useDefault ? defaultMins : ((rem.overrides || []).filter(function (r) { return r.method === 'popup'; }).map(function (r) { return r.minutes; })[0]);
    if (popup != null) out.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT' + popup + 'M', 'END:VALARM');
    out.push('END:VEVENT');
  });
  out.push('END:VCALENDAR');
  return out.join('\r\n') + '\r\n';
}

function calendarMail_(to, ics, quiet) {
  var b = 'navras-cal-' + Date.now();
  var body = Utilities.base64Encode(ics, Utilities.Charset.UTF_8).match(/.{1,76}/g) || [];
  return [
    'To: ' + to,
    'Subject: Navras calendar sync',
    'MIME-Version: 1.0',
    'X-Navras-Connect: calendar',
  ].concat(quiet ? ['X-Navras-Quiet: 1'] : []).concat([
    'Content-Type: multipart/mixed; boundary="' + b + '"',
    '',
    '--' + b,
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Your Google Calendar for Navras (read-only).',
    '--' + b,
    'Content-Type: text/calendar; charset=UTF-8; method=PUBLISH; name="navras-calendar.ics"',
    'Content-Disposition: attachment; filename="navras-calendar.ics"',
    'Content-Transfer-Encoding: base64',
    '',
    body.join('\r\n'),
    '--' + b + '--',
    ''
  ]).join('\r\n');
}

/** The original mail, byte for byte, as an .eml attachment: Navras reads the real sender,
 *  subject, attachments and message ID from it. The short note keeps the wrapper itself unread. */
function buildWrapper_(to, rawBase64, id) {
  var b = 'navras-' + id + '-' + Date.now();
  var lines = rawBase64.match(/.{1,76}/g) || [];
  return [
    'To: ' + to,
    'Subject: Navras Connect ' + id,
    'MIME-Version: 1.0',
    'X-Navras-Connect: 1',
    'Content-Type: multipart/mixed; boundary="' + b + '"',
    '',
    '--' + b,
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Sent by Navras Connect.',
    '--' + b,
    'Content-Type: application/octet-stream; name="original.eml"',
    'Content-Disposition: attachment; filename="original.eml"',
    'Content-Transfer-Encoding: base64',
    '',
    lines.join('\r\n'),
    '--' + b + '--',
    ''
  ].join('\r\n');
}

// ---------------------------------------------------------------- pages

function page_(body) {
  return HtmlService.createHtmlOutput('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + CSS_ + '</style></head><body>' + body + '</body></html>')
    .setTitle('Navras · Connect Gmail')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

var CSS_ = 'body{margin:0;background:#F6F1EC;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#191714}' +
  '.c{max-width:420px;margin:0 auto;padding:28px 20px}.h{font-size:24px;font-weight:800;letter-spacing:-.02em;margin:14px 0 6px}' +
  'p,li{font-size:14px;line-height:1.5;color:#3d352f}.box{background:#fff;border-radius:18px;padding:14px 16px;margin:14px 0;box-shadow:0 10px 30px -24px rgba(60,40,20,.6)}' +
  '.k{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:#8A7F70}.v{font-size:15px;font-weight:700;word-break:break-all}' +
  'button,a.b{display:block;width:100%;box-sizing:border-box;text-align:center;border:0;border-radius:16px;padding:15px;font-size:16px;font-weight:700;background:#191714;color:#fff;text-decoration:none;margin-top:10px;cursor:pointer}' +
  'button.s,a.s{background:#fff;color:#191714;border:1px solid #e3dbd0}.ok{color:#2F6B2A}.err{color:#B4441C}ul{padding-left:18px;margin:6px 0}' +
  '.pill{display:inline-block;background:#E3EFE0;color:#2F6B2A;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700}';

function esc_(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function card_(title, inner) { return '<div class="c"><span class="pill">Navras</span><div class="h">' + title + '</div>' + inner + '</div>'; }
function back_(label, url) { return '<a class="b" target="_top" href="' + esc_(url) + '">' + label + '</a>'; }

function connectHtml_(to) {
  var account = Session.getEffectiveUser().getEmail();
  var current = validAddress_(PropertiesService.getUserProperties().getProperty('to'));
  return card_('Connect Gmail to Navras',
    '<div class="box"><div class="k">Gmail account</div><div class="v">' + esc_(account) + '</div>' +
    '<div class="k" style="margin-top:10px">Sends to your Navras address</div><div class="v">' + esc_(to) + '</div>' +
    '<p style="margin:8px 0 0;font-size:12.5px">Check that this is the address shown in <b>your</b> Navras app. Never connect an address someone else gave you.</p></div>' +
    (current && current !== to ? '<p class="err">This Gmail currently sends to ' + esc_(current) + '. Connecting switches it to the address above.</p>' : '') +
    '<p><b>What happens:</b></p><ul>' +
    '<li>Every 5 minutes, bills, statements, receipts, bookings and order updates are sent to your Navras address. The last ' + BACKFILL_DAYS + ' days go straight away.</li>' +
    '<li>Your Google Calendar (main calendar, read-only): meetings and birthdays appear in Navras, updated within minutes of a change. Navras never changes your calendar or answers invites.</li>' +
    '<li>OTP, login and password emails are never sent.</li>' +
    '<li>Nothing in your Gmail is deleted or changed.</li>' +
    '<li>You can disconnect at any time from Navras.</li></ul>' +
    form_('connect', to, 'Connect'));
}

function calendarHtml_(to) {
  var account = Session.getEffectiveUser().getEmail();
  return card_('Add Google Calendar to Navras',
    '<div class="box"><div class="k">Google account</div><div class="v">' + esc_(account) + '</div>' +
    '<div class="k" style="margin-top:10px">Sends to your Navras address</div><div class="v">' + esc_(to) + '</div>' +
    '<p style="margin:8px 0 0;font-size:12.5px">Use the same Gmail account you linked in Navras. Check that the address is the one shown in <b>your</b> Navras app.</p></div>' +
    '<ul><li>Your main calendar, read-only: meetings and birthdays appear in Navras, updated within minutes of a change.</li>' +
    '<li>Navras never changes your calendar or answers invites.</li>' +
    '<li>Your email keeps arriving the way you set it up; nothing extra is sent.</li>' +
    '<li>You can stop it any time from Navras.</li></ul>' +
    form_('calendar', to, 'Add calendar'));
}

function disconnectHtml_() {
  var to = validAddress_(PropertiesService.getUserProperties().getProperty('to'));
  if (!to) return card_('Not connected', '<p>This Gmail account isn’t sending anything to Navras.</p>' + back_('Back to Navras', APP_URL));
  return card_('Disconnect Gmail',
    '<div class="box"><div class="k">Gmail account</div><div class="v">' + esc_(Session.getEffectiveUser().getEmail()) + '</div>' +
    '<div class="k" style="margin-top:10px">Currently sends to</div><div class="v">' + esc_(to) + '</div></div>' +
    form_('disconnect', '', 'Disconnect') +
    '<p style="font-size:12.5px">This also removes Navras’s access to this Google account.</p>');
}
