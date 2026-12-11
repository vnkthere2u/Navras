/**
 * Navras Connect for Gmail (Google Apps Script web app, runs as the person who opens it).
 *
 * What it does, and nothing else:
 *  • Every 5 minutes it searches the person's Gmail for bills, statements, receipts, bookings and
 *    order updates (the same search as the Navras filter; OTP / login / password mails excluded).
 *  • Each match is sent, unchanged and as an attachment, to that person's own Navras address
 *    (…@navras.org), where their phone reads it. Nothing is stored here except the Navras address,
 *    the time of the last search and the IDs of mails already sent (so none is sent twice).
 *  • It cannot delete, change or label mail (read-only + send scopes), and it only ever sends to a
 *    @navras.org address.
 *  • Disconnect: open the web app with ?action=disconnect, or remove access at
 *    myaccount.google.com/permissions. Either stops it completely.
 */

var NAVRAS_DOMAIN = 'navras.org';
var APP_URL = 'https://navras.org';
var EVERY_MINUTES = 5;    // Apps Script allows 1, 5, 10, 15 or 30; 5 keeps well inside the 90 min/day trigger quota
var BACKFILL_DAYS = 30;
var MAX_PER_RUN = 40;
var MAX_RAW_BYTES = 14 * 1024 * 1024;   // the Navras relay accepts 20 MB; base64 adds a third
var KEEP_IDS = 400;

// Keep in step with app/src/lib/filters.ts (a test checks this).
var QUERIES = [
  '{statement invoice receipt "payment due" "amount due" "due date" renewal subscription "auto-debit" mandate premium EMI booking "e-ticket" itinerary PNR reservation "boarding pass" "tax invoice" "contract note" folio NAV "order confirmation" shipped dispatched shipment "out for delivery" delivered "on its way" "on the way" "order placed" order tracking arriving appointment "lab report" prescription bill} -subject:(OTP OR "one time password" OR "verification code" OR "security code" OR "login code" OR "sign-in" OR "password reset" OR "reset your password" OR "do not share")',
  'has:attachment filename:pdf -subject:(OTP OR "one time password" OR "verification code" OR "security code" OR "login code" OR "sign-in" OR "password reset" OR "reset your password" OR "do not share")',
  '{"out for delivery" delivered shipped dispatched shipment "on its way" "on the way" "order placed" "arriving today" "your order" "your package"} -subject:("sign-in" OR "sign in" OR password OR "verification code" OR "login code" OR "new device")'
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
  return page_(connectHtml_(to));
}

/** Called from the Connect button. */
function connect(to) {
  to = validAddress_(to);
  if (!to) throw new Error('Not a Navras address');
  var props = PropertiesService.getUserProperties();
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
  var sent = forwardNew();
  return { sent: sent, account: Session.getEffectiveUser().getEmail(), to: to };
}

function disconnect() {
  stopTriggers_();
  PropertiesService.getUserProperties().deleteAllProperties();
  // Also take back the Google permission itself, so Navras no longer appears under
  // "Third-party apps with account access". Connecting again asks for permission afresh.
  try { ScriptApp.invalidateAuth(); } catch (e) { /* already revoked */ }
  return true;
}

function startTrigger_() {
  ScriptApp.newTrigger('forwardNew').timeBased().everyMinutes(EVERY_MINUTES).create();
  PropertiesService.getUserProperties().setProperty('every', String(EVERY_MINUTES));
}

function stopTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'forwardNew') ScriptApp.deleteTrigger(t);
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
  if (props.getProperty('every') !== String(EVERY_MINUTES)) { stopTriggers_(); startTrigger_(); }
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
  return sent;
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
  var appBack = APP_URL + '/?gmail=connected&to=' + encodeURIComponent(to);
  return card_('Connect Gmail to Navras',
    '<div class="box"><div class="k">Gmail account</div><div class="v">' + esc_(account) + '</div>' +
    '<div class="k" style="margin-top:10px">Sends to your Navras address</div><div class="v">' + esc_(to) + '</div>' +
    '<p style="margin:8px 0 0;font-size:12.5px">Check that this is the address shown in <b>your</b> Navras app. Never connect an address someone else gave you.</p></div>' +
    (current && current !== to ? '<p class="err">This Gmail currently sends to ' + esc_(current) + '. Connecting switches it to the address above.</p>' : '') +
    '<p><b>What happens:</b></p><ul>' +
    '<li>Every 5 minutes, bills, statements, receipts, bookings and order updates are sent to your Navras address. The last ' + BACKFILL_DAYS + ' days go now.</li>' +
    '<li>OTP, login and password emails are never sent.</li>' +
    '<li>Nothing in your Gmail is deleted or changed.</li>' +
    '<li>You can disconnect at any time from Navras.</li></ul>' +
    '<div id="out"></div><button id="go" onclick="go()">Connect</button>' +
    '<script>function go(){var b=document.getElementById("go");b.disabled=true;b.textContent="Connecting…";' +
    'google.script.run.withSuccessHandler(function(r){document.getElementById("out").innerHTML=' +
    '"<div class=\\"box\\"><div class=\\"v ok\\">✓ Connected</div><p style=\\"margin:6px 0 0\\">"+(r.sent?r.sent+" recent email"+(r.sent>1?"s":"")+" sent to Navras. ":"")+"New ones follow every 5 minutes.</p></div>";' +
    'b.outerHTML=' + JSON.stringify(back_('Back to Navras', appBack)) + ';})' +
    '.withFailureHandler(function(e){b.disabled=false;b.textContent="Try again";document.getElementById("out").innerHTML="<p class=\\"err\\">"+String(e&&e.message||e).replace(/</g,"&lt;")+"</p>";})' +
    '.connect(' + JSON.stringify(to) + ');}</script>');
}

function disconnectHtml_() {
  var to = validAddress_(PropertiesService.getUserProperties().getProperty('to'));
  if (!to) return card_('Not connected', '<p>This Gmail account isn’t sending anything to Navras.</p>' + back_('Back to Navras', APP_URL));
  return card_('Disconnect Gmail',
    '<div class="box"><div class="k">Gmail account</div><div class="v">' + esc_(Session.getEffectiveUser().getEmail()) + '</div>' +
    '<div class="k" style="margin-top:10px">Currently sends to</div><div class="v">' + esc_(to) + '</div></div>' +
    '<div id="out"></div><button id="go" onclick="go()">Disconnect</button>' +
    '<p style="font-size:12.5px">To remove the permission too: myaccount.google.com → Security → Your connections to third-party apps → Navras → Delete.</p>' +
    '<script>function go(){var b=document.getElementById("go");b.disabled=true;google.script.run.withSuccessHandler(function(){' +
    'document.getElementById("out").innerHTML="<div class=\\"box\\"><div class=\\"v ok\\">✓ Disconnected. Nothing more will be sent.</div></div>";b.outerHTML=' + JSON.stringify(back_('Back to Navras', APP_URL + '/?gmail=disconnected')) + ';}).disconnect();}</script>');
}
