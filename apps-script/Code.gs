/**
 * Campaign Tracker — sheet side.
 * Paste this whole file into the "DP Campaign Tracker – Slack log" sheet: Extensions → Apps Script → Code.gs.
 * Fill the two values in CONFIG, then Deploy → New deployment → Web app
 * (Execute as: Me, Who has access: Anyone). Copy the web app URL into Cloudflare.
 *
 * What it does:
 *  - Receives messages from the Cloudflare bot and writes them to the "Slack log" tab.
 *  - Runs the one-time backfill (old messages + thread replies) in the background.
 * It only writes to the "Slack log" tab. It never touches any other tab.
 */
const CONFIG = {
  SHARED_SECRET: 'PASTE_SHARED_SECRET_HERE',  // same value as SHARED_SECRET in Cloudflare
  SLACK_BOT_TOKEN: 'PASTE_xoxb_TOKEN_HERE',   // Bot User OAuth Token of the Campaign Tracker app
  SCRAPE_KEY: 'PASTE_SCRAPECREATORS_KEY_HERE', // ScrapeCreators API key: real post type, post time and page from Instagram
  GEMINI_KEY: 'PASTE_GEMINI_KEY_HERE',         // Google AI Studio API key (free): Gemini checks the messages the rules are unsure about
  NVIDIA_KEY: 'PASTE_NVIDIA_KEY_HERE',         // build.nvidia.com API key (free): Kimi K3.1 Pro, the first AI the tracker asks
  GITHUB_TOKEN: 'PASTE_GITHUB_TOKEN_HERE',     // read-only GitHub token: the script updates its own code from wldd-dp/campaign-bot
  GEMINI_DAILY: 400,                           // stop calling the AIs after this many checks a day; the rest wait for Claude
  WORKER_URL: 'https://campaign-bot.ritiksahu-dbb.workers.dev',   // the bot on Cloudflare (also runs Cloudflare's free DeepSeek AI)
  DASH_ID: '1iXCD53fOFceeSX900gb61AR-xb6qevmavGafsZjm3sU',         // "Instagram Posting Data" – the dashboard sheet (Requests tab)
  SYNC_FROM: '2026-12-23',                     // the bot adds requests to the dashboard by itself from this date on (older ones were done by Claude)
  WORKSPACE: 'wldd-world',
  TAB: 'Slack log',
  TZ: 'Asia/Kolkata',
};
// LIVE since 25 Dec 2026 (fresh start: all campaign data from 1 Oct 2026 was read again). Campaigns: this sheet + the dashboard, nothing else.
const MEM = 'L1_';     // prefix of "what has been read" (new on 25 Dec, so every page and group can be backfilled from zero)
let BOOK_ = null;
function book_() { return BOOK_ || (BOOK_ = SpreadsheetApp.getActiveSpreadsheet()); }

// Keys live in Script Properties (Project Settings → Script Properties), never in GitHub.
// setup() moves them there once; after that this file can be updated from GitHub as it is.
const SECRET_KEYS = ['SHARED_SECRET', 'SLACK_BOT_TOKEN', 'SCRAPE_KEY', 'GEMINI_KEY', 'NVIDIA_KEY', 'GITHUB_TOKEN'];
(function loadSecrets() {
  try {
    const p = PropertiesService.getScriptProperties().getProperties();
    SECRET_KEYS.forEach(k => { if (p[k] && /PASTE_/.test(CONFIG[k])) CONFIG[k] = p[k]; });
  } catch (e) {}
})();

// Channel name → page(s). Used only to fill the "Page" column.
const PAGE_BY_CHANNEL = {
  'theindianmemes-campaign-dp-team': 'theindianmemes',
  'sarcaxmic-campaigns-dp-archived': 'sarcaxmic',
  'indiansavagetexts-camapaigns-dp': 'indiansavagetexts',
  'relateablegram-campaigns-dp': '_relatablegram_',
  'freshindianmemes-campaigns-dp': 'freshindianmemes / sarcaxmind / tandoorimemes / totalchutzpa',
  'unemployed-graduate-campaigns': 'unemployed.graduate_',
  'indian-standup-campaigns-dp': 'indian.standup',
  'thedopeindian-campaigns': 'thedopeindian',
  'newsparody-campaigns': 'news.parody',
  'jhalla-wallah': 'jhalla.wallah',
  'the-internet-club-campaigns': 'theinternet.club',
  'thestartupjourney-campaign-dp': 'the.startupjourney',
};

// The Fresh Indian Memes channel takes campaigns for 4 pages. The page is worked out from the
// message text or any reply in the same thread; the whole thread gets the page(s) found.
const FIM_CHANNEL = 'freshindianmemes-campaigns-dp';
const FIM_PAGES = [
  ['freshindianmemes', /fresh\s*indian\s*memes|freshindianmemes|\bfim\b/i],
  ['sarcaxmind', /sarca?x?s?mind/i],
  ['tandoorimemes', /tandoori/i],
  ['totalchutzpa', /chutzpa|\btc\b/i],
];

const HEADERS = ['Key', 'Date & time (IST)', 'Channel', 'Page', 'From', 'Text', 'Instagram links',
  'Other links', 'Files', 'Thread', 'Is reply', 'Event', 'Slack link', 'Logged at', 'Review'];

// Review = Yes when Claude's daily check should read the message; Skip for plain chatter (ok / done / thanks / emojis / @mentions only).
const CHATTER = /^(ok|okay|okk|okie|k|done|thanks|thank|thankyou|you|ty|thx|noted|sure|yes|yeah|ya|yup|haan|han|ha|ji|no|nope|great|cool|perfect|nice|super|awesome|got|it|will|do|on|hmm+|np|welcome|alright|fine|sir|maam|bro|guys|all|team|sorted|right|correct|good|gm|morning|hai|here|hey|hi|hii|hello|nopes?|thankyou|thanku|tq)$/;
function reviewFlag(text, hasLink) {
  if (hasLink) return 'Yes';
  const t = String(text || '').replace(/@\S+(\s+[A-Z][a-z]+){0,2}/g, ' ').replace(/[^\p{L}\p{N}\s?]/gu, ' ').trim().toLowerCase();
  if (!t) return 'Skip';
  const w = t.split(/\s+/).map(x => x.replace(/(.)\1{2,}/g, '$1').replace(/(.)\1$/, '$1'));   // yesss → yes, doneee → done, thankss → thanks
  return w.length <= 4 && w.every(x => CHATTER.test(x)) ? 'Skip' : 'Yes';
}

// ---------------- web entry ----------------
let REQ = null;                                  // what the web request being handled is: { action, id }
function doPost(e) {
  const t0 = Date.now();
  let o;
  try { o = doPost_(e); } catch (err) { alertUser('doPost', err); if (REQ) REQ.told = true; o = out({ ok: false, error: String(err) }); }
  try {                                           // errors and slow answers go to the "Logs" tab, with the ID of the website visit
    const ms = Date.now() - t0;
    if (REQ && REQ.action !== 'log') {
      const t = o.getContent().slice(0, 400), bad = /^\{"ok":false/.test(t);
      if (bad || ms > 10000) logRow_(bad ? 'error' : 'slow', 'sheet', REQ.action, REQ.id, ms, bad ? t : '');
      if (bad && !REQ.told) tellProblem_('website or bot answer: ' + REQ.action, t);
    }
  } catch (err) { Logger.log('log: ' + err); }
  return o;
}

// ---------------- Logs tab (user, 27 Dec 2026) ----------------
// One row per error, per slow answer and per website visit (how fast it was). ID = one website visit; Cloudflare's logs show the same ID.
const LOGS_TAB = 'Logs', LOG_KEEP = 5000;
function logRow_(level, part, event, id, ms, details) {
  try {
    const ss = book_();
    let sh = ss.getSheetByName(LOGS_TAB);
    if (!sh) { sh = ss.insertSheet(LOGS_TAB); sh.getRange(1, 1, 1, 7).setValues([['Time (IST)', 'Level', 'Part', 'Event', 'ID', 'Took (ms)', 'Details']]); sh.setFrozenRows(1); }
    const clean = (x, n) => String(x == null ? '' : x).replace(/^[=+\-@]/, "'$&").slice(0, n);
    sh.appendRow([new Date(), clean(level, 10), clean(part, 20), clean(event, 40), id ? "'" + clean(id, 12) : '', Number(ms) || '', clean(details, 400)]);
  } catch (e) { problem_('write to the Logs tab', e, true); }
}
function trimLogs_() {
  const sh = book_().getSheetByName(LOGS_TAB), n = sh ? sh.getLastRow() - 1 : 0;
  if (n > LOG_KEEP) sh.deleteRows(2, n - LOG_KEEP);
  return Math.max(n - LOG_KEEP, 0);
}
// P95 = 95 of 100 visits were at least this fast.
function p95_(a) { a = a.filter(x => x > 0).sort((x, y) => x - y); return a.length ? a[Math.ceil(a.length * 0.95) - 1] : 0; }
function speedText_() {
  const sh = book_().getSheetByName(LOGS_TAB), n = sh ? Math.min(sh.getLastRow() - 1, LOG_KEEP) : 0;
  if (n < 1) return '';
  const day = Date.now() - 24 * 3600 * 1000, sec = ms => (ms / 1000).toFixed(1) + ' s';
  const rows = sh.getRange(sh.getLastRow() - n + 1, 1, n, 7).getValues().filter(r => r[0] instanceof Date && r[0].getTime() > day);
  const web = rows.filter(r => r[2] === 'website'), q = web.map(r => Number((/questions (\d+)/.exec(String(r[6])) || [])[1] || 0)).filter(x => x > 0);
  const bad = rows.filter(r => r[1] === 'error').length;
  return ':bar_chart: *Website, last 24 hours:* ' + (web.length ? web.length + ' visit' + (web.length > 1 ? 's' : '') + ', 95 of 100 were ready within ' + sec(p95_(web.map(r => Number(r[5]) || 0))) +
    (q.length ? ' (questions ' + sec(p95_(q)) + ')' : '') : 'no visits') + '. ' + (bad ? bad + ' error' + (bad > 1 ? 's' : '') + ' (tab "' + LOGS_TAB + '").' : 'No errors.');
}

// ---------------- daily backup (user, 27 Dec 2026) ----------------
// Once a day both sheets are saved as Excel files in the Drive folder "Campaign bot backups". 30 days are kept. The user hears about it only when it fails.
const BACKUP = { FOLDER: 'Campaign bot backups', DAYS: 30 };
function backupFolder_() {
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('BACKUP_FOLDER');
  if (id) try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {}
  const f = DriveApp.createFolder(BACKUP.FOLDER);
  p.setProperty('BACKUP_FOLDER', f.getId());
  return f;
}
function dailyBackup_() {
  const p = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
  if (p.getProperty('BACKUP_ON') === today) return 'done before';
  p.setProperty('BACKUP_ON', today);             // set first, so two runs at the same time never save twice
  try {
    const folder = backupFolder_(), t0 = Date.now(), done = [];
    [['Dashboard', CONFIG.DASH_ID], ['Bot sheet', book_().getId()]].forEach(([name, id]) => {
      const r = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
      const b = r.getBlob(), size = r.getResponseCode() === 200 ? b.getBytes().length : 0;
      if (size < 5000 || !/spreadsheetml/.test(String(b.getContentType()))) throw new Error(name + ' could not be saved (Google answered ' + r.getResponseCode() + ')');
      const file = name + ' ' + today + '.xlsx', it = folder.getFilesByName(file), old = [];
      while (it.hasNext()) old.push(it.next());   // read the list now: Drive looks it up only when it is read, and would show the new file too
      const made = folder.createFile(b.setName(file));
      old.forEach(f => f.setTrashed(true));
      const back = DriveApp.getFileById(made.getId());
      if (back.isTrashed() || back.getSize() < 5000) throw new Error(name + ' is not in the backup folder');
      done.push(name + ' ' + Math.round(size / 1024) + ' KB');
    });
    const limit = Utilities.formatDate(new Date(Date.now() - BACKUP.DAYS * 86400000), CONFIG.TZ, 'yyyy-MM-dd'), it = folder.getFiles(), away = [];
    while (it.hasNext()) { const f = it.next(), m = /^(?:Dashboard|Bot sheet) (\d{4}-\d\d-\d\d)\.xlsx$/.exec(f.getName()); if (m && m[1] < limit) away.push(f); }
    away.forEach(f => f.setTrashed(true));
    p.setProperty('BACKUP_LAST', Utilities.formatDate(new Date(), CONFIG.TZ, 'd MMM, h:mm a') + '|' + today);
    p.deleteProperty('BACKUP_TRY');
    logRow_('info', 'sheet', 'backup', '', Date.now() - t0, done.join(', '));
    return done.join(', ');
  } catch (e) {
    const n = String(p.getProperty('BACKUP_TRY') || '').split('|'), c = n[0] === today ? Number(n[1]) + 1 : 1;
    p.setProperty('BACKUP_TRY', today + '|' + c);
    p.deleteProperty('BACKUP_ON');               // the next hourly run tries again
    logRow_('error', 'sheet', 'backup', '', '', String(e && e.message || e));
    if (c === 3) alertUser('daily backup', e);    // told once a day, after the third try
    return 'failed: ' + e;
  }
}
function backupText_() {
  const a = String(PropertiesService.getScriptProperties().getProperty('BACKUP_LAST') || '').split('|');
  if (!a[1]) return ':warning: *Backup:* none saved yet.';
  return (a[1] === Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd') ? ':floppy_disk: *Backup:* both sheets saved today (' : ':warning: *Backup:* not saved today, last one (') + a[0] + ').';
}

// ---------------- error alerts ----------------
// Any crash in a bot run is sent to the user as a Slack DM (at most one per kind of run per hour).
const ALERT_USER = 'U0BARFAHDL5';
// PAUSED (user, 25 Dec 2026, "pause everything, I will run it myself"): NOTHING runs by itself – no logging of new Slack
// messages, no Smart tracker, no doubt messages, no nightly DM, no nightly second reading, no daily clean-up.
// Still working, only when the user starts it: a backfill (website or Slack) and one Smart tracker run (DM the bot "tracker").
// The hourly look for new code also stays, or the bot could never be started again.
// To start again: set to false. Messages sent during the pause come in with a backfill.
const PRODUCTION_PAUSED = false;                 // switched on again by the user, 27 Dec 2026 ("let's do everything … final system")
// FLOW (user, 24 Dec): Smart tracker drafts 30 minutes after a new message → Claude check (11 AM, 3, 7 and 11 PM) → portal check → dashboard.
// The bot never writes a draft on the dashboard; only Claude's check does. Gemini decides nothing: once a day it reads the log by itself,
// and the night report compares it with Claude (GEMDAY, user, 28 Dec 2026).
const DRAFTS_TO_DASHBOARD = false;
const USE_GEMINI = false;
const PAUSED_JOBS = ['runSmart', 'dailyReport'];
// One Smart tracker run started by hand: it may use several runs in a row (Google stops a run after 6 minutes), 3 hours at most.
function manualRun_() { const t = Number(String(PropertiesService.getScriptProperties().getProperty('SMART_MANUAL') || '').split('|')[0] || 0); return !!t && Date.now() - t < 3 * 3600 * 1000; }
function paused_() { return PRODUCTION_PAUSED && !manualRun_(); }
function startTracker_(user) {
  PropertiesService.getScriptProperties().setProperty('SMART_MANUAL', Date.now() + '|' + String(user || ''));
  const busy = backfillBusy_();
  scheduleSmart_(5 * 1000);
  return { ok: true, waits: busy };
}
function guard(name, fn) {
  if ((name === 'runSmart' ? paused_() : PRODUCTION_PAUSED) && PAUSED_JOBS.indexOf(name) >= 0) { Logger.log(name + ': paused by the user'); return; }
  try { return fn(); } catch (err) { alertUser(name, err); throw err; }
}
// Every error comes to the user in Slack (user, 28 Dec 2026: "I want every message in the Slack bot"); before, small ones were only in
// Google's own log, and a failed save went unseen for 5 days. The same error again within an hour is counted, not sent again.
function problem_(what, err, noLog) {
  const text = noKeys_(err && err.message || err);
  Logger.log(what + ': ' + text);
  const sent = tellProblem_(what, text);
  if (sent && !noLog) logRow_('error', 'sheet', what, REQ && REQ.id, '', text);
}
// keys and tokens never go into a message
function noKeys_(t) { return String(t).replace(/([?&](?:key|token|secret|access_token)=)[^&\s"')]+/gi, '$1…').replace(/\b(?:xox[a-z]-|xapp-|ghp_|github_pat_|AIza|AQ\.)[A-Za-z0-9_.-]+/g, '…').replace(/(Bearer )\S+/gi, '$1…'); }
function tellProblem_(what, text) {
  try {
    text = noKeys_(text);
    const c = CacheService.getScriptCache(), k = (String(what) + '|' + String(text)).replace(/[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*/g, '#').replace(/\s+/g, ' ').slice(0, 150);
    const key = 'PROB_' + Utilities.base64EncodeWebSafe(k, Utilities.Charset.UTF_8).slice(0, 220), again = c.get(key + 'H'), n = Number(c.get(key + 'N') || 0);
    if (again) { c.put(key + 'N', String(n + 1), 21600); return false; }
    c.put(key + 'H', '1', 3600); c.remove(key + 'N');
    slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: *Campaign Tracker error* in “' + noKeys_(what) + '”: ' + String(text).slice(0, 300) + (n ? '\n(It happened ' + n + ' more time' + (n > 1 ? 's' : '') + ' since the last message.)' : '') });
    return true;
  } catch (e) { Logger.log('problem not sent: ' + e); return false; }
}
function alertUser(name, err) {
  try {
    const c = CacheService.getScriptCache();
    if (name !== 'daily backup') logRow_('error', 'sheet', name, REQ && REQ.id, '', String(err && err.message || err));
    if (c.get('ALERT_' + name)) return;
    c.put('ALERT_' + name, '1', 3600);
    slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: Campaign Tracker error in *' + name + '*: ' + noKeys_(err && err.message || err).slice(0, 300) +
      (name === 'daily backup' ? '\nToday\'s backup is missing; everything else works. The bot tries again every hour. Send this to Claude.' : (name === 'doPost' ? '\nNew Slack messages may not be saved until this is fixed.' : '') + '\nSend this to Claude.') });
  } catch (e) { Logger.log('alert failed: ' + e); }
}

function doPost_(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad json' }); }
  if (!body || !CONFIG.SHARED_SECRET || /PASTE_/.test(CONFIG.SHARED_SECRET) || body.secret !== CONFIG.SHARED_SECRET) return out({ ok: false, error: 'bad secret' });
  REQ = { action: String(body.action || ''), id: String(body.rid || '') };

  if (body.action === 'append') {
    if (PRODUCTION_PAUSED) return out({ ok: true, added: 0, paused: true });
    const n = appendRows((body.rows || []).map(r => ({ ...r, source: r.kind || 'new' })));
    return out({ ok: true, added: n });
  }
  if (body.action === 'log') { const r = body.row || {}; logRow_(r.level, r.part, r.event, body.rid, r.ms, r.details); if (r.level === 'error') tellProblem_(r.part + ': ' + r.event, r.details); return out({ ok: true }); }
  if (body.action === 'startBackfill') return out(startBackfill(body.from, body.channels, body.notify, null, body.to));
  if (body.action === 'whatsapp') return out(queueWhatsApp(body));
  if (body.action === 'waPending') {   // range picked in the backfill form; used for the next chat this person uploads
    PropertiesService.getScriptProperties().setProperty('WA_PENDING_' + body.user, (body.from || '') + '|' + (body.to || ''));
    return out({ ok: true });
  }
  if (body.action === 'runTracker') return out(startTracker_(body.user));
  if (body.action === 'jobs') return out({ ok: true, jobs: jobsInfo() });
  if (body.action === 'cancel') return out(cancelJob_(body.hid));
  if (body.action === 'waGroups') return out({ ok: true, groups: WADRIVE.groups() });
  if (body.action === 'waUploadStart') return out(WADRIVE.uploadStart(body.group, body.fileName, body.size, body.mime));
  if (body.action === 'waUploaded') return out(WADRIVE.uploaded(body.group, body.hid));
  if (body.action === 'waUploadProgress') return out(WADRIVE.progress(body.hid, body.pct, body.failed));
  if (body.action === 'waDrive') return out(WADRIVE.queue(body.groups || [], body.from || '', body.to || '', body.channel || '', body.user || '', body.hid || ''));
  if (body.action === 'doubtReply') return out(Object.assign({ ok: true }, DOUBTS.reply({ user: String(body.user || ''), channel: String(body.channel || ''), thread: String(body.thread || ''), text: String(body.text || '') })));
  if (body.action === 'doubts') return out({ ok: true, doubts: DOUBTS.list(), names: true, status: true, rename: true, foc: true });
  if (body.action === 'doubtToManager') return out(DOUBTS.toManager({ id: String(body.id || '') }));
  if (body.action === 'requestStatus') return out(requestStatus_(body));
  if (body.action === 'requestFoc') return out(requestFoc_(body));
  if (body.action === 'campaignName') return out(campaignName_(body));
  if (body.action === 'doubtWeb') return out(DOUBTS.web({ id: String(body.id || ''), choice: body.choice, text: body.text }));
  if (body.action === 'status') return out({ ok: true, status: historyStatus(), info: syncInfo(), perChannel: perChannelInfo(body.channels || []) });
  return out({ ok: false, error: 'unknown action' });
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------- writing to the tab ----------------
function sheet() {
  const ss = book_();
  let sh = ss.getSheetByName(CONFIG.TAB);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.TAB);
    sh.setFrozenRows(1);
  }
  if (sh.getRange(1, HEADERS.length).getValue() !== HEADERS[HEADERS.length - 1]) sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  return sh;
}

function appendRows(raw) {
  if (!raw.length) return 0;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet();
    const last = sh.getLastRow();
    const have = new Set(last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => r[0]) : []);
    loadPages();
    const rows = [];
    // a reply to an OLD thread whose main message is not in the log (older than anything read, e.g. a reply a month later):
    // fetch that main message (and the thread's earlier replies) so the new reply is judged with its thread
    const parents = [];
    raw.forEach(r => {
      if (!r.thread_ts || r.thread_ts === r.ts || have.has(r.channel + '|' + r.thread_ts) || parents.some(x => x.channel === r.channel && x.ts === r.thread_ts)) return;
      if (parents.length >= 10) return;
      try {
        const j = slack('conversations.replies', { channel: r.channel, ts: r.thread_ts, limit: 200 });
        (j.messages || []).forEach(m => { if (m.ts !== r.ts) parents.push(Object.assign(fromMsg(r.channel, m), { source: 'thread-context' })); });
      } catch (e) { problem_('old thread ' + r.thread_ts, e); }
    });
    parents.concat(raw).forEach(r => {
      const key = rowKey(r);
      if (have.has(key)) return;
      have.add(key);
      rows.push(buildRow(r, key));
    });
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
    if (rows.some(x => x[2] === '#' + FIM_CHANNEL)) fixFimPages(sh);
    if (rows.length) markSmartDirty();
    try { ensureDailyReport(); } catch (e) { problem_('daily report trigger', e); }
    const props = PropertiesService.getScriptProperties();
    const maxTs = Math.max(Number(props.getProperty('LATEST_TS') || 0), ...raw.map(r => Number(r.ts) || 0));
    props.setProperty('LATEST_TS', String(maxTs));
    return rows.length;
  } finally {
    lock.releaseLock();
  }
}

function rowKey(r) {
  let k = r.channel + '|' + r.ts;
  if (r.source === 'edited' || r.source === 'deleted') {
    const h = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, r.text || '')
      .map(b => ((b + 256) % 256).toString(16)).join('').slice(0, 8);
    k += '|' + r.source + '|' + h;
  }
  return k;
}

function buildRow(r, key) {
  const chName = channelName(r.channel);
  const when = Utilities.formatDate(new Date(Number(r.ts) * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  const text = cleanText(r.text || '').replace(/^[=+]/, "'$&");   // never a formula in the sheet
  const links = [...new Set(((r.text || '').match(/https?:\/\/[^\s|>]+/g) || []).map(l => l.replace(/&amp;/g, '&')))];
  const ig = [...new Set(links.filter(l => /instagram\.com/.test(l)).map(l => l.split('?')[0]))];
  const other = links.filter(l => !/instagram\.com/.test(l));
  const isReply = r.thread_ts && r.thread_ts !== r.ts;
  let link = `https://${CONFIG.WORKSPACE}.slack.com/archives/${r.channel}/p${String(r.ts).replace('.', '')}`;
  if (isReply) link += `?thread_ts=${r.thread_ts}&cid=${r.channel}`;
  // A leading ' keeps the sheet from turning dates and Slack ids into numbers.
  return [key, "'" + when, '#' + chName, PAGE_BY_CHANNEL[chName] || pageFromChannel(chName), userName(r.user), text,
    ig.join('\n'), other.join('\n'), r.files || '', r.thread_ts ? "'" + r.thread_ts : '', isReply ? 'Yes' : 'No',
    r.source, link, "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a'),
    reviewFlag(text, links.length > 0 || !!r.files)];
}

// A channel not in PAGE_BY_CHANNEL (the bot was just added to it): guess the page from the channel name,
// e.g. "sarcastic-indian-campaigns" → sarcastic.ind. Empty if no page name is in it.
function pageFromChannel(chName) {
  const n = String(chName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const hit = PAGE_USERS.filter(u => { const k = u.replace(/[^a-z0-9]/g, ''); return k.length >= 5 && n.indexOf(k) >= 0; })
    .sort((a, b) => b.length - a.length)[0];
  return hit || '';
}

// Slack writes links and mentions as <url|label> and <@U123>; make them readable.
function cleanText(t) {
  return t
    .replace(/<@([A-Z0-9]+)(\|[^>]+)?>/g, (m, id) => '@' + userName(id))
    .replace(/<#([A-Z0-9]+)(\|([^>]*))?>/g, (m, id, x, nm) => '#' + (nm || channelName(id)))
    // a link with its own title (a doc shown as "PHURR Music Video Amplification…") keeps the title before the link –
    // it is often the only place the campaign name is; a title that is just the address shortened is dropped
    .replace(/<(https?:\/\/[^|>]+)(?:\|([^>]+))?>/g, (m, url, label) => {
      const l = String(label || '').trim();
      if (!l || /^(https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)+(\/|$)/i.test(l) || l.indexOf('…') >= 0 && /\//.test(l)) return url;
      return l + ' (' + url + ')';
    })
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .slice(0, 5000);
}

// ---------------- Slack API ----------------
function slack(method, params) {
  const qs = Object.keys(params || {}).map(k => k + '=' + encodeURIComponent(params[k])).join('&');
  for (let attempt = 0; attempt < 5; attempt++) {
    const o = { headers: { Authorization: 'Bearer ' + CONFIG.SLACK_BOT_TOKEN }, muteHttpExceptions: true }, long = qs.length > 1500;
    if (long) { o.method = 'post'; o.contentType = 'application/x-www-form-urlencoded; charset=utf-8'; o.payload = qs; }   // Google allows only short addresses (28 Dec 2026: the night report was not sent)
    const res = UrlFetchApp.fetch('https://slack.com/api/' + method + (long ? '' : '?' + qs), o);
    if (res.getResponseCode() === 429) {
      const wait = Number(res.getHeaders()['Retry-After'] || 5);
      Utilities.sleep((wait + 1) * 1000);
      continue;
    }
    const j = JSON.parse(res.getContentText());
    if (!j.ok) throw new Error(method + ': ' + j.error);
    return j;
  }
  throw new Error(method + ': rate limited');
}

function userName(id) {
  if (!id) return '';
  const cache = CacheService.getScriptCache();
  const hit = cache.get('u_' + id);
  if (hit) return hit;
  try {
    const u = slack('users.info', { user: id }).user;
    const name = (u.profile && (u.profile.real_name || u.profile.display_name)) || u.name || id;
    cache.put('u_' + id, name, 21600);
    return name;
  } catch (e) { return id; }
}

function channelName(id) {
  if (!id) return '';
  const cache = CacheService.getScriptCache();
  const hit = cache.get('c_' + id);
  if (hit) return hit;
  try {
    const name = slack('conversations.info', { channel: id }).channel.name;
    cache.put('c_' + id, name, 21600);
    return name;
  } catch (e) { return id; }
}

// ---------------- backfill ----------------
// Reads every channel the bot is in, from the start date to now, including all thread replies,
// plus any new replies (on/after the start date) in threads started up to 10 days before it.
// Works in ~4-minute chunks and continues by itself until done, then removes its own timer.
// a job with the same pages/group and the same dates that is waiting or running → its id (so it is not started twice)
function sameJob_(kind, what, from, to) {
  const e = history().filter(x => x.kind === kind && x.what === what && (x.from || '') === (from || '') && (x.to || '') === (to || '') && (x.state === 'queued' || x.state === 'running')).pop();
  return e ? e.id : '';
}
function startBackfill(from, only, notify, queuedHid, to) {
  // One at a time: if a Pages backfill is still running, this one waits in line.
  const props0 = PropertiesService.getScriptProperties();
  if (!queuedHid) {
    const what0 = only && only.length ? only.map(id => '#' + channelName(id)).join(', ') : 'All pages';
    const dup = sameJob_('Pages', what0, from, to || '');
    if (dup) return { ok: true, already: true, hid: dup };
  }
  const cur = JSON.parse(props0.getProperty('BACKFILL') || '{}');
  const alive = cur.chans && !cur.done && Date.now() - new Date(cur.updated || cur.started).getTime() < 30 * 60 * 1000;
  if (alive && !queuedHid) {
    const q = JSON.parse(props0.getProperty('BF_QUEUE') || '[]');
    const what = only && only.length ? only.map(id => '#' + channelName(id)).join(', ') : 'All pages';
    const hid = addHistory({ kind: 'Pages', what: what, from: from, to: to || '', state: 'queued' });
    q.push({ from, only, notify, hid, to });
    props0.setProperty('BF_QUEUE', JSON.stringify(q));
    return { ok: true, queued: q.length, hid: hid };
  }
  const oldest = Math.floor(new Date(from + 'T00:00:00+05:30').getTime() / 1000);
  const member = [];
  let cursor = '';
  do {
    const j = slack('users.conversations', { types: 'public_channel,private_channel', exclude_archived: true, limit: 200, cursor });
    j.channels.forEach(c => member.push(c.id));
    cursor = (j.response_metadata && j.response_metadata.next_cursor) || '';
  } while (cursor);
  // Only some pages asked for? Keep the channels the bot is in; report the others.
  const chans = only && only.length ? only.filter(id => member.includes(id)) : member;
  const missing = only && only.length ? only.filter(id => !member.includes(id)).map(id => '#' + channelName(id)) : [];
  if (!chans.length) return { ok: false, error: 'the bot is not in that channel yet (' + missing.join(', ') + '). Add it with /invite @Campaign Tracker.' };
  // Window = the chosen dates + the whole PREVIOUS month (rulebook: links / follow-ups can belong to last month's requests),
  // read in full every time (no duplicates are saved). Fetch from 1 Dec → reads from 1 Nov by itself.
  const winStart = lookBackStart(oldest);
  const winEnd = to ? Math.floor(new Date(to + 'T23:59:59+05:30').getTime() / 1000) : Math.floor(Date.now() / 1000);
  // only what has not been read yet (+ 1 day of overlap): a repeat backfill continues from where the last one ended.
  // New messages and thread replies after that are logged live by the bot, so nothing is lost by skipping read parts.
  const items = [];
  chans.forEach(id => {
    const cov = coverage(id), lastEnd = cov.length ? Math.max.apply(null, cov.map(iv => iv[1])) : 0;
    gaps(cov.map(iv => [iv[0], iv[1] - 86400]), winStart, winEnd).forEach(g => items.push({ ch: id, a: g[0], b: g[1] }));
    // the already-read part: main messages are not read again, but a thread that got a NEW reply since then
    // (Monday's message, a reply on Friday) has its replies read – Slack tells each message's latest reply time
    if (lastEnd) items.push({ ch: id, a: winStart, b: Math.min(winEnd, lastEnd), threadsOnly: true, since: lastEnd - 86400 });
  });
  const names = chans.map(id => '#' + channelName(id));
  if (!items.length) {
    if (queuedHid) updateHistory(queuedHid, { state: 'done', finished: new Date().toISOString(), result: 'already backfilled – nothing new to read' });
    return { ok: true, nothing: true, channels: chans.length, missing };
  }
  const state = { from, oldest, chans, items, winStart, winEnd, i: 0, cursor: '', added: 0, done: false, started: new Date().toISOString(),
    names: names, all: !(only && only.length), notify: notify || '' };
  if (to) state.latest = winEnd;
  state.hid = queuedHid || addHistory({ kind: 'Pages', what: state.all ? 'All pages' : state.names.join(', '), from: from, to: to || '', state: 'running' });
  if (queuedHid) updateHistory(queuedHid, { state: 'running', started: new Date().toISOString() });
  state.updated = new Date().toISOString();
  PropertiesService.getScriptProperties().setProperty('BACKFILL', JSON.stringify(state));
  scheduleNext(5);
  return { ok: true, channels: chans.length, missing, hid: state.hid };
}

// NIGHTLY SECOND READING (user, 24 Dec): every night the last 2 days of every Slack channel are read again, with replies, and
// new replies in threads of the last 20 days. Only what the log does not have is added. Also catches a missed edit.
// Quiet: no message, not in the backfill history, no effect on "backfilled till". Returns false if a backfill is busy.
const NIGHT_DAYS = 2;
function nightlyReread_() {
  const props = PropertiesService.getScriptProperties();
  const cur = JSON.parse(props.getProperty('BACKFILL') || '{}');
  if ((cur.chans && !cur.done && Date.now() - new Date(cur.updated || cur.started).getTime() < 30 * 60 * 1000) || JSON.parse(props.getProperty('BF_QUEUE') || '[]').length) return false;
  const chans = []; let cursor = '';
  do {
    const j = slack('users.conversations', { types: 'public_channel,private_channel', exclude_archived: true, limit: 200, cursor });
    j.channels.forEach(c => chans.push(c.id));
    cursor = (j.response_metadata && j.response_metadata.next_cursor) || '';
  } while (cursor);
  if (!chans.length) return true;
  const now = Math.floor(Date.now() / 1000), a = now - NIGHT_DAYS * 86400, items = [];
  chans.forEach(ch => { items.push({ ch: ch, a: a, b: now }); items.push({ ch: ch, a: now - LOOKBACK_DAYS * 86400, b: a, threadsOnly: true, since: a }); });
  const day = Utilities.formatDate(new Date(a * 1000), CONFIG.TZ, 'yyyy-MM-dd'), iso = new Date().toISOString();
  props.setProperty('BACKFILL', JSON.stringify({ quiet: true, from: day, oldest: a, chans: chans, items: items, winStart: a, winEnd: now, latest: now, i: 0, cursor: '', added: 0, done: false,
    started: iso, updated: iso, names: ['nightly second reading'], all: true, notify: '' }));
  scheduleNext(5);
  return true;
}

function runBackfill() { return guard('runBackfill', runBackfill_); }
function runBackfill_() {
  loadPages();
  const props = PropertiesService.getScriptProperties();
  const state = JSON.parse(props.getProperty('BACKFILL') || '{}');
  if (!state.chans || state.done) { clearTriggers(); return; }
  const t0 = Date.now();
  while (state.i < state.items.length) {
    if (Date.now() - t0 > 4 * 60 * 1000) break;
    if (state.cancel || isCancelled_(state.hid)) {   // ✕ pressed: stop here, the next one in line starts
      state.done = true; state.finished = new Date().toISOString(); props.setProperty('BACKFILL', JSON.stringify(state));
      clearTriggers(); startNextQueued(); return;
    }
    const it = state.items[state.i];
    const ch = it.ch;
    const j = slack('conversations.history', { channel: ch, oldest: it.a, latest: it.b, limit: 25, cursor: state.cursor });
    // progress: Slack gives newest first, so how far back this page reached = how much of this part is done
    const msgs0 = j.messages || [];
    if (msgs0.length) { const oldestSeen = Number(msgs0[msgs0.length - 1].ts) || it.b; state.frac = Math.max(state.frac || 0, Math.min(1, (it.b - oldestSeen) / Math.max(1, it.b - it.a))); }
    const rows = [];
    // nightly: an edited message is offered once more as an edit; the log skips it if that edit is already there
    const push = m => { rows.push(fromMsg(ch, m)); if (state.quiet && m.edited) rows.push(Object.assign(fromMsg(ch, m), { source: 'edited' })); };
    (j.messages || []).forEach(m => {
      if (m.subtype && ['channel_join', 'channel_leave', 'bot_message'].includes(m.subtype)) return;
      if (it.threadsOnly) {   // old part: only threads with a reply newer than the last read
        if (!m.reply_count || !(Number(m.latest_reply || 0) > it.since)) return;
      } else push(m);
      // every reply in its thread, whenever it came (late replies included)
      if (m.reply_count) {
        let rc = '';
        do {
          const r = slack('conversations.replies', { channel: ch, ts: m.ts, limit: 200, cursor: rc });
          (r.messages || []).forEach(x => { if (x.ts !== m.ts) push(x); });
          rc = (r.response_metadata && r.response_metadata.next_cursor) || '';
          Utilities.sleep(1100);
        } while (rc);
      }
    });
    state.added += appendRows(rows);
    state.cursor = (j.response_metadata && j.response_metadata.next_cursor) || '';
    if (!state.cursor) { state.i++; state.frac = 0; }
    state.pct = Math.min(99, Math.round(100 * (state.i + (state.frac || 0)) / Math.max(1, state.items.length)));
    state.updated = new Date().toISOString();
    props.setProperty('BACKFILL', JSON.stringify(state));
    Utilities.sleep(1100);
  }
  if (state.i >= state.items.length) {
    state.done = true;
    if (state.hid) updateHistory(state.hid, { state: 'done', finished: new Date().toISOString(), result: state.added + ' new messages' });
    state.finished = new Date().toISOString();
    props.setProperty('BACKFILL', JSON.stringify(state));
    if (state.quiet) {
      props.setProperty('NIGHT_REREAD', JSON.stringify({ at: state.finished, added: state.added }));
      clearTriggers(); startNextQueued(); return;
    }
    props.setProperty('LAST_BACKFILL', JSON.stringify({ from: state.from, finished: state.finished,
      pages: state.all ? 'All pages' : state.names.join(', '), added: state.added }));
    state.chans.forEach(id => addCoverage(id, state.winStart, state.winEnd));   // remember what has been read
    state.chans.forEach(id => props.setProperty(MEM + 'LAST_BF_' + id, JSON.stringify({ from: state.from, finished: state.finished })));
    try { afterBackfill_(); } catch (e) { problem_('start the tracker after a backfill', e); }   // the draft is made after every backfill, also when nothing was new
    // Tell the person who started it that it's done.
    if (state.notify) {
      try {
        slack('chat.postMessage', { channel: state.notify,
          text: `:white_check_mark: Backfill done: ${state.names.join(', ')} · ${state.from.split('-').reverse().join('-')} ${state.latest ? 'to ' + Utilities.formatDate(new Date(state.latest * 1000), CONFIG.TZ, 'dd-MM-yyyy') : 'till now'} · ${state.added} new message(s) added.` });
      } catch (e) {}
    }
    clearTriggers();
    startNextQueued();   // the next backfill in line (if someone else started one meanwhile)
  } else {
    scheduleNext(60);
  }
}

function fromMsg(ch, m) {
  return {
    channel: ch, ts: m.ts, thread_ts: m.thread_ts || '', user: m.user || '', text: m.text || '',
    files: (m.files || []).map(f => f.name || f.title || 'file').join(', '), source: 'backfill',
  };
}

function backfillStatus() {
  const s = JSON.parse(PropertiesService.getScriptProperties().getProperty('BACKFILL') || '{}');
  if (!s.chans) return 'No backfill has been started.';
  const which = s.names && s.names.length <= 3 ? ' (' + s.names.join(', ') + ')' : '';
  if (s.done) return `Backfill from ${s.from}${which} finished: ${s.added} messages added from ${s.chans.length} channel(s).`;
  const now = s.names ? ' – now reading ' + s.names[s.i] : '';
  return `Backfill from ${s.from}${which} running: channel ${s.i + 1} of ${s.chans.length}${now}, ${s.added} messages added so far.`;
}

// Shown at the top of the backfill form in Slack.
function syncInfo() {
  const p = PropertiesService.getScriptProperties();
  const fmt = d => Utilities.formatDate(d, CONFIG.TZ, 'd MMM yyyy, h:mm a');
  const last = JSON.parse(p.getProperty('LAST_BACKFILL') || 'null');
  const latest = Number(p.getProperty('LATEST_TS') || 0);
  return {
    lastBackfill: last ? `from ${last.from.split('-').reverse().join('-')} (${last.pages}), finished ${fmt(new Date(last.finished))}` : 'none yet',
    latestMessage: latest ? fmt(new Date(latest * 1000)) : 'none yet',
    latestDate: latest ? Utilities.formatDate(new Date(latest * 1000), CONFIG.TZ, 'yyyy-MM-dd') : '',
  };
}

// Run by itself after new FIM rows arrive. Can also be run once from the editor to fix old rows.
function fixFimPages(sh) {
  sh = sh || sheet();
  const last = sh.getLastRow();
  if (last < 2) return;
  const data = sh.getRange(2, 1, last - 1, 10).getValues(); // A..J
  const groups = {};
  data.forEach((r, i) => {
    if (r[2] !== '#' + FIM_CHANNEL) return;
    const ts = String(r[0]).split('|')[1];
    const thread = String(r[9]).replace(/^'/, '') || ts;
    (groups[thread] = groups[thread] || []).push(i);
  });
  const changes = [];
  Object.values(groups).forEach(idx => {
    const found = FIM_PAGES.filter(([, re]) => idx.some(i => re.test(String(data[i][5])))).map(([n]) => n);
    const page = found.length ? found.join(' / ') : 'FIM channel – page not mentioned';
    idx.forEach(i => { if (data[i][3] !== page) changes.push([i, page]); });
  });
  changes.forEach(([i, page]) => sh.getRange(i + 2, 4).setValue(page));
}

// Per page: when it was last backfilled, and the newest message the log has for it.
function perChannelInfo(ids) {
  if (!ids.length) return {};
  const p = PropertiesService.getScriptProperties();
  const fmt = d => Utilities.formatDate(d, CONFIG.TZ, 'd MMM yyyy, h:mm a');
  const sh = sheet();
  const last = sh.getLastRow();
  const latest = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(r => {
    const [ch, ts] = String(r[0]).split('|');
    if (ts && (!latest[ch] || Number(ts) > latest[ch])) latest[ch] = Number(ts);
  });
  const res = {};
  ids.forEach(id => {
    const bf = JSON.parse(p.getProperty(MEM + 'LAST_BF_' + id) || 'null');
    res[id] = {
      lastBackfill: bf ? `from ${bf.from.split('-').reverse().join('-')}, done ${fmt(new Date(bf.finished))}` : '',
      latestMessage: latest[id] ? fmt(new Date(latest[id] * 1000)) : '',
      backfilledTill: bf ? Utilities.formatDate(new Date(bf.finished), CONFIG.TZ, 'd MMM, h:mm a') : '',
      latestDate: latest[id] ? Utilities.formatDate(new Date(latest[id] * 1000), CONFIG.TZ, 'yyyy-MM-dd') : '',
    };
  });
  return res;
}

function scheduleNext(seconds) {
  clearTriggers();
  ScriptApp.newTrigger('runBackfill').timeBased().after(seconds * 1000).create();
}

function clearTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runBackfill') ScriptApp.deleteTrigger(t); });
}

// Run this once from the editor (select "setupCheck" → Run) to grant permissions and test the token.
// ---------------- daily check report ----------------
// Every night (~11:45 PM IST) the bot DMs the user whether Claude's daily check ran today, and what it did.
// Runs in Google's cloud, so the message comes even when the user's laptop was off.
function ensureDailyReport() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('DAILY_REPORT_SET') === '2') return;
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'dailyReport') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyReport').timeBased().everyDays(1).atHour(23).nearMinute(45).inTimezone(CONFIG.TZ).create();
  p.setProperty('DAILY_REPORT_SET', '2');
}

function dailyReport() { return guard('dailyReport', dailyReport_); }
function dailyReport_() {
  const today = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy');
  const sh = book_().getSheetByName('Daily check');
  // as shown in the sheet: Google turns "27-12-2026 23:30" into a real date, which reads as "Sun Dec 27 2026…" (28 Dec: the report said "No Claude check" although 5 were done)
  const rows = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 5).getDisplayValues().map(r => r.map(x => String(x).replace(/^'/, '').trim())) : [];
  const mine = rows.filter(r => r[1].slice(0, 10) === today);
  const done = mine.filter(r => /^done/i.test(r[2])).pop();
  const last = mine[mine.length - 1];      // not pop(): that took the last check of the day out of the report
  const lastDone = rows.filter(r => /^done/i.test(r[2])).pop();
  const dones = mine.filter(r => /^done/i.test(r[2]));
  let text;
  if (done) {
    const portal = dones.filter(d => /^PORTAL/i.test(d[0])).length;
    text = ':white_check_mark: *Checks today: ' + (dones.length - portal) + ' Claude, ' + portal + ' portal*\n' + dones.map(d => '*' + (d[1].slice(11) || d[1]) + '* (covered ' + d[0] + ')\n' + d[3].slice(0, 5000) +
      (d[4] && !/^(none|-|nothing)\.?$/i.test(d[4]) ? '\n*Still pending:* ' + d[4].slice(0, 6000) : '')).join('\n\n');
  } else if (last) {
    text = ':x: *Daily check ran but did not finish* today' + (last[1].slice(11) ? ' (at ' + last[1].slice(11) + ')' : '') + '.\n' + (last[3] || '') + (last[4] ? '\n' + last[4] : '') +
      '\nThe next run will try again and cover today too.';
  } else {
    text = ':warning: *No Claude check finished today.*\n' +
      'Nothing is lost: Slack is still being logged, and the next run will cover today as well.' +
      (lastDone ? '\nLast completed check: ' + lastDone[1] + '.' : '');
  }
  try { const nr = JSON.parse(PropertiesService.getScriptProperties().getProperty('NIGHT_REREAD') || 'null'); if (nr && nr.added) text += '\n:mag: Last night\'s second reading of Slack found ' + nr.added + ' message(s) the bot had missed. They are in the log now.'; } catch (e) {}
  try { text += '\n\n' + GEMDAY.text(true); } catch (e) { text += '\n\n:sparkles: *Gemini next to Claude*\nThe comparison failed: ' + e; }
  try { text = DASH.report() + '\n\n' + text; } catch (e) { text = ':warning: Dashboard check failed: ' + e + '\n\n' + text; }
  let tail = '';
  try { tail = '\n\n' + [speedText_(), backupText_()].filter(Boolean).join('\n'); } catch (e) { problem_('speed text', e); }
  slack('chat.postMessage', { channel: ALERT_USER, text: text.slice(0, 37000) + tail });
}

// ---------------- Pages tab: one list of pages for Slack, WhatsApp and the portal ----------------
// Columns: Page (Instagram username) | Slack channel | Channel ID | Also called (comma-separated) | Added on
// The bot adds a row by itself when it is added to a new channel; the user can fix the page name there.
const PAGES_TAB = 'Pages';
let PAGES_LOADED = false;
function pagesSheet() {
  const ss = book_();
  let sh = ss.getSheetByName(PAGES_TAB);
  if (!sh) {
    sh = ss.insertSheet(PAGES_TAB);
    sh.getRange(1, 1, 1, 5).setValues([['Page (Instagram)', 'Slack channel', 'Channel ID', 'Also called', 'Added on']]);
    sh.setFrozenRows(1);
    const rows = [];
    Object.keys(PAGE_BY_CHANNEL).forEach(ch => PAGE_BY_CHANNEL[ch].split(/\s*\/\s*/).forEach(pg => rows.push([pg, '#' + ch, '', '', 'start'])));
    PAGE_USERS.filter(u => !rows.some(r => r[0] === u)).forEach(u => rows.push([u, '', '', '', 'start']));
    sh.getRange(2, 1, rows.length, 5).setValues(rows);
  }
  return sh;
}
function readPages() {
  const c = CacheService.getScriptCache();
  const hit = c.get('PAGES_TAB');
  if (hit) return JSON.parse(hit);
  const sh = pagesSheet();
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().map(r => r.map(x => String(x).trim())) : [];
  c.put('PAGES_TAB', JSON.stringify(rows), 600);
  return rows;
}
// Adds pages / channels from the Pages tab to the bot's built-in lists (once per run).
function loadPages() {
  if (PAGES_LOADED) return;
  PAGES_LOADED = true;
  try {
    readPages().forEach(([page, ch, , also]) => {
      const pg = page.replace(/^@/, '');
      if (!pg) return;
      if (!PAGE_USERS.includes(pg)) PAGE_USERS.push(pg);
      const name = ch.replace(/^#/, '');
      if (name && !PAGE_BY_CHANNEL[name]) PAGE_BY_CHANNEL[name] = pg;
      WA.addPage(pg, also ? also.split(',') : []); WACHAT.addPage(pg, also ? also.split(',') : []);
    });
  } catch (e) { problem_('Pages tab', e); }
}
// Every ~30 min: any channel the bot is in but not on the Pages tab → add it and tell the user.
function syncPages() {
  const p = PropertiesService.getScriptProperties();
  if (Date.now() - Number(p.getProperty('PAGES_SYNCED') || 0) < 30 * 60 * 1000) return;
  p.setProperty('PAGES_SYNCED', String(Date.now()));
  const sh = pagesSheet();
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().map(r => r.map(String)) : [];
  const knownIds = new Set(rows.map(r => r[2]).filter(Boolean));
  const knownNames = new Set(rows.map(r => r[1].replace(/^#/, '')).filter(Boolean).concat(Object.keys(PAGE_BY_CHANNEL)));
  let cursor = '';
  const add = [];
  do {
    const j = slack('users.conversations', { types: 'public_channel,private_channel', exclude_archived: true, limit: 200, cursor });
    (j.channels || []).forEach(c => {
      if (knownIds.has(c.id) || knownNames.has(c.name)) return;
      add.push([pageFromChannel(c.name), '#' + c.name, c.id, '', Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy')]);
    });
    cursor = (j.response_metadata && j.response_metadata.next_cursor) || '';
  } while (cursor);
  if (!add.length) return;
  sh.getRange(sh.getLastRow() + 1, 1, add.length, 5).setValues(add);
  CacheService.getScriptCache().remove('PAGES_TAB');
  // New page = catch up on its last 40 days of Slack messages right away (the daily check then reviews them).
  if (!PRODUCTION_PAUSED) try {
    const from = Utilities.formatDate(new Date(Date.now() - 40 * 86400000), CONFIG.TZ, 'yyyy-MM-dd');
    startBackfill(from, add.map(r => r[2]), ALERT_USER);
  } catch (e) { problem_('new page backfill', e); }
  const lines = add.map(r => r[0] ? `• ${r[1]} → page *${r[0]}* (from the channel name)` : `• ${r[1]} → page not known yet`);
  slack('chat.postMessage', { channel: ALERT_USER, text: ':new: I was added to a new channel:\n' + lines.join('\n') +
    (PRODUCTION_PAUSED ? '\nThe bot is paused, so nothing was read. Start a backfill for it when you want.' : '\nIt is now tracked for Slack, WhatsApp and the portal. I am backfilling its last 40 days of Slack now; the next daily check adds its last 40 days of campaigns (Slack, WhatsApp, portal) to the dashboard and websites. If a page is wrong or missing, write the Instagram username in column A of the *Pages* tab (bot sheet).') });
}

function setupCheck() {
  const who = slack('auth.test', {});
  sheet();
  Logger.log('Token OK for bot "' + who.user + '" in ' + who.team + '. Tab "' + CONFIG.TAB + '" is ready.');
}


// =====================================================================
// SMART REQUESTS tab: draft campaign request rows made from the Slack log.
// Rebuilt by itself 30 minutes after a new message, and when a backfill ends.
// You can also run buildSmartTab from the editor at any time.
// =====================================================================
const SMART_TAB = 'Smart requests';
const SMART_HEADERS = ['Request date & time', 'Post date & time', 'Page', 'Campaign / Brand', 'Deliverable', 'Live Link',
  'Type', 'Source', 'Request status', 'Requested by', 'Slack link', 'WhatsApp group', 'Why (how the bot decided)', 'Key', 'Likes', 'Comments', 'Views', 'Checked by', 'Notes', 'Old link', 'Matched by / checks'];
// Instagram usernames of our pages.
const PAGE_USERS = ['the.startupjourney', 'theindianmemes', 'sarcastic.ind', 'sarcaxmic', 'indiansavagetexts', '_relatablegram_', 'freshindianmemes', 'sarcaxmind',
  'tandoorimemes', 'totalchutzpa', 'unemployed.graduate_', 'indian.standup', 'thedopeindian', 'news.parody', 'jhalla.wallah', 'theinternet.club', 'reelyflix'];

// ---------- WhatsApp settings ----------
const WA_TAB = 'WhatsApp log';
const WA_HEADERS = ['Key', 'Date & time (IST)', 'Group', 'From', 'Text', 'Instagram links', 'Epoch', 'Logged at', 'Review', 'Reply to (key)', 'File', 'Kind'];   // J–L only from the JSON export
const WA_EXTERNAL_PEOPLE = /\b(sid|sudarsan|sudarshan|pradheeksha)\b/i;
// Type of a WhatsApp request:
//   DP (all pages) and DP Pages x Meme'd → always FOC, whoever asks (24 Dec). No other group is FOC;
//   there is no 15-day / portal-card rule any more. (Slack: see slackType_ below.)
//   Rahul DP Campaign, WLDD X DP Handles → always Internal, whoever asks.
//   Every other group – the page groups (The Indian Memes, The Sarcastic Indian, …) and Campaign Central →
//   External when Sid / Pradheeksha ask, Internal for anyone else.
const WA_FOC_GROUPS = /^\W*dp\s*\(?\s*all\s*pages|dp\s*pages\s*x\s*meme/i;
const WA_INTERNAL_GROUPS = /rahul|wldd\s*x\s*dp\s*handles/i;
// one brief sent in two groups: the dashboard shows both, "Campaign Central + The Indian Memes Internal" (user, 29 Dec 2026)
function groupsOf_(v) { return String(v || '').split(/\s+\+\s+/).map(x => x.trim()).filter(Boolean); }
function waType_(group, from) {
  if (WA_FOC_GROUPS.test(String(group || ''))) return 'FOC';
  if (WA_INTERNAL_GROUPS.test(String(group || ''))) return 'Internal';
  return WA_EXTERNAL_PEOPLE.test(String(from || '')) ? 'External' : 'Internal';
}
// Type of a Slack request (24 Dec): the Ops bot asks "Is it Paid or FOC?" in the request's thread. Someone answers FOC → FOC.
// Answer Paid, or no answer → Internal. The last clear answer wins.
const OPS_ASKS = /paid\s+or\s+foc/i;
let SLACK_FOC = null;          // 'channel|thread time' → true
function opsAnswer_(text) {    // 'FOC', 'Paid' or '' (not a clear answer)
  const t = String(text || '').replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, ' ').replace(/\bpaid\s+(?:or|ya)\s+foc\b|\bfoc\s+(?:or|ya)\s+paid\b/gi, ' ').replace(/\b(?:not|no|nahi|nhi)\s+foc\b|\bfoc\s+(?:nahi|nhi|nahin)\b/gi, ' paid ');
  const foc = /\bfoc\b(?!\s*\?)/i.test(t), paid = /\bpaid\b(?!\s*\?)/i.test(t);
  return foc === paid ? '' : foc ? 'FOC' : 'Paid';
}
// (user, 29 Dec 2026) the requester writes FOC in the request itself ("need a foc story") → FOC. "Not FOC", "Paid or FOC?" and somebody else's "FOC?" do not count.
function saysFoc_(text) { return /\bfoc\b/i.test(String(text || '').replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, ' ').replace(/\bpaid\s+(?:or|ya)\s+foc\b|\bfoc\s+(?:or|ya)\s+paid\b|\b(?:not|no|non|nahi|nhi|isn.?t|don.?t do(?: any)?)\s+(?:an?\s+)?foc\b|\bfoc\s+(?:nahi|nhi|nahin|mat)\b/gi, ' ')); }
let SLACK_SAID = null;         // 'channel|message time' → { foc, who, thread, paid: the requester said Paid later in that thread }
function slackSaid_(rows) {
  const out = {}, at = r => Number(String(r[0]).split('|')[1]) || 0, ch = r => String(r[0]).split('|')[0], th = r => ch(r) + '|' + (r[10] === 'Yes' ? Number(String(r[9] || '').replace(/^'/, '')) || at(r) : at(r)), paid = {};
  rows.forEach(r => { if (r[10] === 'Yes' && opsAnswer_(r[5]) === 'Paid') { out['paid ' + th(r)] = true; const k = th(r) + '|' + r[4]; paid[k] = Math.max(paid[k] || 0, at(r)); } });
  rows.forEach(r => { if (/\bfoc\b/i.test(String(r[5])) && saysFoc_(r[5]) && !/\|(edited|deleted)\b/.test(r[0]) && !/ops/i.test(String(r[4]))) out[ch(r) + '|' + at(r)] = (paid[th(r) + '|' + r[4]] || 0) <= at(r); });
  return out;
}
function slackFoc_(rows) {     // rows of the "Slack log" tab
  const at = r => Number(String(r[0]).split('|')[1]) || 0, key = r => String(r[0]).split('|')[0] + '|' + (Number(String(r[9] || '').replace(/^'/, '')) || at(r));
  const asked = {}, out = {};
  rows.filter(r => OPS_ASKS.test(String(r[5])) && /ops/i.test(String(r[4]))).forEach(r => { const k = key(r); if (!asked[k] || at(r) < asked[k]) asked[k] = at(r); });
  rows.filter(r => asked[key(r)] && at(r) > asked[key(r)] && !/ops/i.test(String(r[4]))).sort((a, b) => at(a) - at(b))
    .forEach(r => { const a = opsAnswer_(r[5]); if (a) out[key(r)] = a === 'FOC'; });
  return out;
}
function slackType_(o) {
  if (!SLACK_FOC) { const l = sheet(), n = l.getLastRow(), v = n > 1 ? l.getRange(2, 1, n - 1, 12).getValues() : []; SLACK_FOC = slackFoc_(v); SLACK_SAID = slackSaid_(v); }
  const m = /archives\/(\w+)\/p(\d{10})(\d*)(?:\?thread_ts=([\d.]+))?/.exec(String(o.slack || ''));
  if (!m) return 'Internal';
  const ops = SLACK_FOC[m[1] + '|' + Number(m[4] || m[2] + '.' + (m[3] || '0'))];      // an answer to the Ops bot wins: true = FOC, false = Paid
  const own = m[1] + '|' + Number(m[2] + '.' + (m[3] || '0')), said = SLACK_SAID || {};
  // o.text = all messages of the ask ("Hii @name", "need a foc story", the link)
  return (ops === undefined ? said[own] || (saysFoc_(o.text) && !said['paid ' + own]) : ops) ? 'FOC' : 'Internal';
}
// Phone numbers → names (WhatsApp exports show numbers for people not saved in the phone).
const WA_NAMES_BASE = {};                         // the names are in the script's own settings (WA_ALIASES), never in this public code
// + names learned automatically when the same message shows a phone number in one export and a name in another
var WA_NAMES = (function () { try { return Object.assign({}, WA_NAMES_BASE, JSON.parse(PropertiesService.getScriptProperties().getProperty('WA_ALIASES') || '{}')); } catch (e) { return WA_NAMES_BASE; } })();

function buildSmartTab(keepClock) {
  const d = draftRows(keepClock);
  const all = d.all, words = d.words, res = { unsure: d.unsure }, slackReqs = d.slack, waReqs = d.wa;
  // Gemini checks what the rules were unsure about; Claude's answers (from the daily check) always win
  if (!PRODUCTION_PAUSED && USE_GEMINI) try { LEARN.run(all, res.unsure || [], words); } catch (e) { problem_('Gemini', e); }
  const out = writeSmartTab(all, slackReqs, waReqs);
  if (!PRODUCTION_PAUSED && DRAFTS_TO_DASHBOARD) try { out.dash = DASH.sync(all); } catch (e) { Logger.log('dashboard sync: ' + e); alertUser('dashboard sync', e); }
  return out;
}

// The rules' draft (no Gemini): Slack + WhatsApp requests with Instagram facts filled in.
function draftRows(keepClock) {
  loadPages();
  if (!keepClock) RUN_START = Date.now();
  LINKS_LEFT = 0;
  const words = readWords();                 // "Tracker words": page team, request / not-a-request phrases, examples, answers
  // Slack
  const log = sheet();
  const last = log.getLastRow();
  const rows = last > 1 ? log.getRange(2, 1, last - 1, 12).getValues().map(r => r.map(String)) : [];
  const wsh = book_().getSheetByName(WA_TAB);
  const waData = wsh && wsh.getLastRow() > 1 ? wsh.getRange(2, 1, wsh.getLastRow() - 1, WA_HEADERS.length).getValues() : [];
  // instagram.com/share/… links → the real post / story link (looked up once, kept in "IG cache")
  let shares = {};
  try { shares = resolveShares(rows.map(r => r[5] + ' ' + r[6]).concat(waData.map(r => String(r[4])))); } catch (e) { problem_('share links', e); }
  rows.forEach(r => { r[5] = applyShares(r[5], shares); r[6] = applyShares(r[6], shares); });
  // which page each recent post belongs to (needed to match live links to requests)
  try { prefetchOwners(rows); } catch (e) { problem_('look up which page a link belongs to', e); }
  const ig = igCache().map;
  try { LINK_NAMES = SMART.insightNames(rows); } catch (e) { LINK_NAMES = {}; }
  // Portal cards (the daily portal check writes them to the dashboard): their campaign names are the best names,
  // and they help match a link to the right request (brand check). Free – already in the dashboard sheet.
  let PORTAL = {};
  try { PORTAL = portalCards(); } catch (e) { problem_('portal cards', e); }
  Object.keys(PORTAL).forEach(c => { if (PORTAL[c].name) LINK_NAMES[c] = PORTAL[c].name; });
  SLACK_FOC = slackFoc_(rows); SLACK_SAID = slackSaid_(rows);
  const bopts = { workspace: CONFIG.WORKSPACE, pageUsers: PAGE_USERS, words: words, team: words.team, portalNames: LINK_NAMES,
    ownerOf: code => (ig[code] && ig[code].user) || '', fimPages: FIM_PAGES.map(x => x[0]) };
  let res;
  try { res = SLACK2.build(rows, Object.assign({ portal: PORTAL, known: knownLinks_(waData) }, bopts)); }                      // final rulebook, 24 Dec
  catch (e) { Logger.log('new Slack matching: ' + e); alertUser('new Slack matching (old one used instead)', e); res = SMART.build(rows, bopts); }
  const slackReqs = res.requests.map(o => Object.assign(o, { type: slackType_(o), source: 'Slack', group: '' }));
  // WhatsApp
  // One live link = one request: if a link is already a Slack request, the WhatsApp copy is dropped.
  const slackCodes = new Set(slackReqs.map(o => (SMART.igCode(o.live || '') || {}).code).filter(Boolean));
  const notOnSlack = o => { const c = SMART.igCode(o.live || ''); return !(c && slackCodes.has(c.code)); };
  const waReqs = buildWhatsAppRequests(words, shares, waData, PORTAL, slackReqs).filter(notOnSlack);
  const all = slackReqs.concat(waReqs);
  try { enrichFromInstagram(all); } catch (e) { problem_('Instagram lookup', e); }
  LOWER_WORDS = everydayWords_(all);
  all.forEach(o => {
    o.campaign = cleanName(o.campaign);
    const lc = SMART.igCode(o.live || '');
    const card = lc && PORTAL[lc.code];
    if (card) {
      if (card.name) o.campaign = card.name;                       // portal name first, always
      if (card.page && card.page !== o.page && PAGE_USERS.includes(card.page)) o.why = String(o.why || '') + '; portal card says page ' + card.page;
      o.why = String(o.why || '') + '; portal card: ' + (card.name || 'no name') + (card.status ? ' (' + card.status + ')' : '');
    } else if (o.campaign === 'Not named' && lc && LINK_NAMES[lc.code]) o.campaign = LINK_NAMES[lc.code];
    // a story's post time is read from the story id, not the time the link was shared
    const sc = String(o.live || '').match(/instagram\.com\/stories\/[^\/]+\/(\d{15,})/);
    if (sc) { try { const t = Math.floor((Number(BigInt(sc[1]) >> BigInt(23)) + 1314220021721) / 1000); if (t > 1.6e9) o.post = Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a'); } catch (e) {} }
    // a post's or reel's live time is in its link code too: never the time the link was shared (29 Dec 2026: a link still
    // waiting to be opened in the browser got the share time, 5:33 PM, although it went live at 2:30 PM). Instagram's own time,
    // once known, is written over it later.
    else if (lc && lc.kind !== 'story' && o.post && !(ig[lc.code] && ig[lc.code].at)) { const t = shortcodeTime(lc.code); if (t > 1.6e9) o.post = Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a'); }
  });
  try { sameCaption_(all, PORTAL); } catch (e) { problem_('compare captions', e); }
  try { reconcileTables(all, PORTAL); } catch (e) { problem_('match links to requests', e); }
  markMatchedBy(all);
  // pictures sent with Slack requests: read now, link or no link, so their text is ready when the link comes
  SLACK_ROWS_BY_TS = {}; rows.forEach(r => { SLACK_ROWS_BY_TS[r[0]] = r; });
  NEW_MEDIA_LEFT = 0;
  if (!paused_()) try { NEW_MEDIA_LEFT = MEDIA.readNew(all).left; } catch (e) { problem_('read new pictures', e); }
  // OCR for every link we are not 100% sure about (rulebook Step C) – not only leftovers
  try { resolveWithMedia(all, PORTAL); } catch (e) { problem_('check with pictures', e); }
  try { verifyWithOCR(all); } catch (e) { problem_('OCR verify', e); }
  markMatchedBy(all);
  try { addChecks(all, PORTAL); } catch (e) { problem_('final checks of the rows', e); }
  hardRule_(all, PORTAL);                                                  // no proof = no join (never in a try: a draft without this rule must not be written)
  wrongCampaign_(all, PORTAL);
  try { pictureName_(all, PORTAL); } catch (e) { problem_('compare portal names with request pictures', e); }
  try { elsewhere_(all, rows); } catch (e) { problem_('same brief in another channel', e); }
  all.forEach(o => { const c = SMART.igCode(o.live || ''); o.sourceFull = o.sourceHint === 'Portal' ? 'Portal' : (o.sourceHint || (c && PORTAL[c.code])) ? 'Portal + ' + o.source : o.source; });
  return { all: all, unsure: res.unsure || [], words: words, slack: slackReqs, wa: waReqs };
}

// (29 Dec 2026) The same brief is often sent to several pages' channels, and the talk about all of them goes on in only one of these threads
// ("Sent on TIM group"). twins_: the other channels' copies of a message = same person, same beginning, at most 15 minutes apart.
const ELSEWHERE = /\b(sent|shared|posted|given|put|dropped|uploaded|replied)\b[^\n?]{0,30}\b(group|grp|channel|chat|dm|whatsapp)\b/i;
function twins_(rows, r) {
  const at = x => Number(String(x[0]).split('|')[1]) || 0, ch = x => String(x[0]).split('|')[0], head = x => String(x[5] || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60), h = head(r);
  return h.length < 20 ? [] : rows.filter(x => x[10] !== 'Yes' && x[4] === r[4] && ch(x) !== ch(r) && Math.abs(at(x) - at(r)) <= 900 && head(x) === h && !/\|(edited|deleted)\b/.test(x[0]));
}
// The page's own thread says that the content is in another channel, the copy of the brief there was stopped, and that thread names this page too
// ("Options for TIM and sarcaxmic as well" … "Client rejected it"): this page's request was stopped with it. Claude looks at it once.
function elsewhere_(all, rows) {
  const at = k => Number(String(k).split('|')[1]) || 0, ch = k => String(k).split('|')[0], byKey = {}, talk = {}, plain = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  rows.forEach(r => { byKey[r[0]] = r; if (r[10] === 'Yes') { const k = ch(r[0]) + '|' + Number(String(r[9]).replace(/^'/, '')); (talk[k] = talk[k] || []).push(r); } });
  const said = r => talk[ch(r[0]) + '|' + at(r[0])] || [];
  all.forEach(o => {
    const r = byKey[o.key]; if (!r || o.source !== 'Slack' || !o.request) return;
    const two = twins_(rows, r); if (!two.length) return;
    const reqOf = t => all.filter(x => x !== o && x.source === 'Slack' && x.request && ch(x.key) === ch(t[0]) && x.from === o.from && Math.abs(at(x.key) - at(t[0])) <= 120);
    if (/^not named$/i.test(o.campaign)) { const n = two.reduce((a, t) => a.concat(reqOf(t).map(x => x.campaign)), []).filter((x, i, a) => !/^not named$/i.test(x) && a.indexOf(x) === i); if (n.length === 1) { o.campaign = n[0]; o.why = String(o.why || '') + '; name from the same brief in another channel'; } }
    if (o.live || o.status !== 'Pending' || !said(r).some(x => ELSEWHERE.test(x[5]))) return;
    const me = plain(o.page), hit = two.map(t => ({ t: t, q: reqOf(t) })).filter(x => x.q.length === 1 && /^(Rejected by client|Cancelled|On hold)$/.test(x.q[0].status) && me.length > 5 && said(x.t).some(y => plain(y[5]).indexOf(me) >= 0));
    if (hit.length !== 1) return;
    const q = hit[0].q[0]; o.status = q.status; o.forClaude = 'To check'; o.notes = 'The talk went on in the ' + q.page + ' thread. ' + (q.notes || ''); o.why = String(o.why || '') + '; same brief in ' + hit[0].t[2] + ': ' + q.status;
  });
}

// (29 Dec 2026) A post known only from its portal card, and an open request that names no brand in words: when EVERY word of the card's
// name is written in the request's own picture (same page, post after the request), it is that request. Made for "heres a creative, take it
// live" with the brand only in the picture. Exactly one request and one card, else nothing. Claude still looks at it once.
function pictureName_(all, PORTAL) {
  const used = {}, have = MEDIA.known(), hits = [], pageOf = o => String(o.page).split(/\s*\/\s*/);
  all.forEach(o => { const c = SMART.igCode(o.live || ''); if (c) used[c.code] = 1; });
  const wordsOf = t => (String(t).toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w, i, a) => a.indexOf(w) === i && !/^(the|and|for|with|tbd|wldd)$/.test(w));
  const open = all.filter(o => o.source === 'Slack' && o.request && !o.live && o.status === 'Pending' && !/story/i.test(o.deliverable || '')).map(o => ({ o: o, w: wordsOf(MEDIA.savedText(o, have)) })).filter(x => x.w.length);
  Object.keys(PORTAL || {}).forEach(c => {
    const k = PORTAL[c], n = wordsOf(k.name), t = /^\d+$/.test(c) ? 0 : SLACK2.liveTime(c);
    if (used[c] || !t || n.length < 2 || SHARED_PORTAL_NAME.test(k.name) || !/^approved$/i.test(k.status || '')) return;
    open.filter(x => pageOf(x.o).indexOf(k.page) >= 0 && t > x.o.requestTs && t - x.o.requestTs <= 7 * 86400 && n.every(w => x.w.indexOf(w) >= 0)).forEach(x => hits.push({ o: x.o, c: c, t: t, k: k }));
  });
  hits.forEach(h => {
    if (hits.filter(x => x.o === h.o || x.c === h.c).length !== 1) return;
    const o = h.o; o.live = 'https://www.instagram.com/p/' + h.c + '/'; o.post = Utilities.formatDate(new Date(h.t * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a'); o.page = h.k.page; o.status = 'Live'; o.campaign = h.k.name;
    o.sourceHint = 'Portal + Slack'; o.matchedBy = 'Portal name in the request picture'; o.sure = false; o.forClaude = 'To check';
    o.notes = 'Link found on portal, not on Slack; the campaign name is in the request’s picture'; o.why = String(o.why || '') + '; portal card “' + h.k.name + '”: all its words are in the request picture';
  });
}

// (user, 25 Dec 2026) every link gets the free checks – account, caption, portal name, picture text – also in the right thread.
// When they clearly point to ANOTHER request of the page, the link is not kept: the request goes back to Pending, the link gets no
// row of its own, and the question "is this link right or wrong?" goes to the page manager. Words that are only missing are no
// sign of a wrong link (captions are often general: "Random meme dump"). Clear = a hashtag of the other request, or its name on the portal card:
// plain words gave 14 false alarms on the October to December data.
function wrongCampaign_(all, PORTAL) {
  const { sh, map } = igCache();
  const txt = r => String(r.text || '') + ' ' + String(r.campaign || '').replace(/^Not named$/, '');
  all.forEach(o => {
    if (!o.live || !o.request || o.status !== 'Live') return;
    const c = SMART.igCode(o.live || ''); if (!c || c.kind === 'story' || /Same caption|Image check/.test(String(o.matchedBy || '') + String(o.why || ''))) return;
    let hint = (/OCR MISMATCH: the meme matches the (.*?) request \((.*?)\)/.exec(String(o.why || '').replace(/\n/g, ' ')) || []).slice(1);
    if (!hint.length) {
      const card = (PORTAL[c.code] && PORTAL[c.code].name) || '', post = linkText(sh, map, c.code) + ' ' + (SHARED_PORTAL_NAME.test(card) ? '' : card);
      if (!post.trim() || mediaScore(String(o.text || '') + ' ' + String(o.thread || ''), post).score) return;
      const pt = istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || o.requestTs, back = pt - LOOKBACK_DAYS * 86400;
      const v = all.filter(r => r !== o && r.request && !r.live && String(r.page).split(/\s*\/\s*/).indexOf(o.page) >= 0 && (r.requestTs || 0) <= pt + 3600 && (r.requestTs || 0) >= back)
        .map(r => ({ r: r, s: mediaScore(txt(r), post) })).filter(x => x.s.tags.length || (card && !SHARED_PORTAL_NAME.test(card) && strong_(mediaScore(txt(x.r), card), x.r) && mediaScore(txt(x.r), card).score >= 2)).sort((a, b) => b.s.score - a.s.score)[0];
      if (!v) return;
      hint = [String(v.r.request).replace(/\n/g, ' '), v.r.from || '?'];
    }
    o.notes = 'Link in the thread looks like another campaign (request of ' + hint[1] + ', ' + hint[0] + '): ' + o.live + ' – right or wrong?';
    o.why = String(o.why || '') + '; link not kept, it looks like another campaign – Claude to ask';
    o.live = ''; o.post = ''; o.status = 'Pending'; o.sure = false; o.forClaude = 'To check'; o.matchedBy = 'No link yet';
    ['likes', 'comments', 'views'].forEach(k => { delete o[k]; });
  });
}

function writeSmartTab(all, slackReqs, waReqs) {
  all.sort((a, b) => a.requestTs - b.requestTs);
  const ss = book_();
  let sh = ss.getSheetByName(SMART_TAB);
  if (!sh) { sh = ss.insertSheet(SMART_TAB); sh.setFrozenRows(1); }
  // dates like the dashboard: date on one line, time below
  const dt = x => x ? String(x).replace(/^(\d\d-\d\d-\d{4}) /, '$1\n') : '';
  const out = all.map(o => [dt(o.request), dt(o.post), o.page, o.campaign, o.deliverable, o.live,
    o.type, o.sourceFull || o.source, o.status, o.from, o.slack || '', o.group || '', o.why, o.key,
    o.likes === undefined ? '' : o.likes, o.comments === undefined ? '' : o.comments, o.views === undefined ? '' : o.views,
    o.checked || (o.forClaude || o.sure === false ? 'Needs check' : 'Rules'), o.notes || '', o.old || '', [o.matchedBy, o.checks].filter(Boolean).join(' · ')]);
  sh.clearContents();
  sh.getRange(1, 1, 1, SMART_HEADERS.length).setValues([SMART_HEADERS]);
  if (out.length) sh.getRange(2, 1, out.length, SMART_HEADERS.length).setValues(out);
  return { total: out.length, slack: slackReqs.length, whatsapp: waReqs };
}

// ---------- WhatsApp: upload → log → requests ----------
function waSheet() {
  const ss = book_();
  let sh = ss.getSheetByName(WA_TAB);
  if (!sh) { sh = ss.insertSheet(WA_TAB); sh.setFrozenRows(1); }
  if (sh.getRange(1, WA_HEADERS.length).getValue() !== WA_HEADERS[WA_HEADERS.length - 1]) sh.getRange(1, 1, 1, WA_HEADERS.length).setValues([WA_HEADERS]);
  return sh;
}

// ---------- what has already been read (so it is never read twice) ----------
function coverage(key) {
  const p = PropertiesService.getScriptProperties();
  let c = JSON.parse(p.getProperty(MEM + 'COVER_' + key) || 'null');
  if (!c) {   // backfills done before this was added
    const lb = JSON.parse(p.getProperty(MEM + 'LAST_BF_' + key) || 'null');
    c = lb ? [[Math.floor(new Date(lb.from + 'T00:00:00+05:30').getTime() / 1000), Math.floor(new Date(lb.finished).getTime() / 1000)]] : [];
  }
  return c;
}
// Look-back (user, 23 Dec 2026): 20 days. The longest request → live gap seen on the dashboard (Sep–Dec) was 14.2 days.
// A follow-up that comes after 20 days counts as a new request. Every fetch reads 20 days before the chosen date too.
const LOOKBACK_DAYS = 20;
function lookBackStart(t) {
  return t - LOOKBACK_DAYS * 86400;
}
function addCoverage(key, a, b) {
  const c = coverage(key).concat([[a, b]]).sort((x, y) => x[0] - y[0]);
  const m = [];
  c.forEach(iv => { const l = m[m.length - 1]; if (l && iv[0] <= l[1] + 60) l[1] = Math.max(l[1], iv[1]); else m.push(iv.slice()); });
  PropertiesService.getScriptProperties().setProperty(MEM + 'COVER_' + key, JSON.stringify(m));
}
// parts of [a, b] not in the covered list
function gaps(cov, a, b) {
  const out = [];
  let cur = a;
  cov.slice().sort((x, y) => x[0] - y[0]).forEach(iv => {
    if (iv[1] < cur || iv[0] > b) return;
    if (iv[0] > cur) out.push([cur, Math.min(iv[0], b)]);
    cur = Math.max(cur, iv[1]);
  });
  if (cur < b) out.push([cur, b]);
  return out.filter(g => g[1] - g[0] > 60);
}

function startNextQueued() {
  const p = PropertiesService.getScriptProperties();
  const q = JSON.parse(p.getProperty('BF_QUEUE') || '[]');
  const next = q.shift();
  p.setProperty('BF_QUEUE', JSON.stringify(q));
  if (!next) return;
  try {
    const r = startBackfill(next.from, next.only, next.notify, next.hid, next.to);
    if (!r.ok) { updateHistory(next.hid, { state: 'failed', result: r.error }); startNextQueued(); return; }
    if (next.notify) slack('chat.postMessage', { channel: next.notify, text: 'Your queued backfill from ' + next.from.split('-').reverse().join('-') + ' has started.' });
  } catch (e) { updateHistory(next.hid, { state: 'failed', result: e.message }); }
}

// ---------- backfill history (what "status" shows: the last 5) ----------
function history() { return JSON.parse(PropertiesService.getScriptProperties().getProperty('HISTORY') || '[]'); }
// The last 12, and every one that still waits or runs (10 chats can be uploaded at once). Google keeps 9 KB here: when it gets too long, the oldest finished ones go first.
const liveJob_ = e => e.state === 'queued' || e.state === 'running';
function saveHistory(h) {
  h = h.filter((e, i) => i >= h.length - 12 || liveJob_(e));
  while (h.length > 1 && JSON.stringify(h).length > 8000) { const i = h.findIndex(e => !liveJob_(e)); h.splice(i < 0 ? 0 : i, 1); }
  PropertiesService.getScriptProperties().setProperty('HISTORY', JSON.stringify(h));
}
function withLock_(fn) {
  const l = LockService.getScriptLock(), had = l.hasLock();
  if (!had) l.waitLock(20000);
  try { return fn(); } finally { if (!had) l.releaseLock(); }
}
function addHistory(e) {
  return withLock_(() => { const h = history(); e.id = String(Date.now()) + String(Math.floor(Math.random() * 10)); e.started = new Date().toISOString(); h.push(e); saveHistory(h); return e.id; });
}
function updateHistory(id, patch) {
  withLock_(() => { const h = history(); const e = h.find(x => x.id === id); if (!e || e.state === 'cancelled') return; Object.assign(e, patch); saveHistory(h); });
}
function isCancelled_(id) { const e = history().find(x => x.id === String(id || '')); return !!(e && e.state === 'cancelled'); }
// ✕ on the website: stop a waiting or running job. What was already saved stays; nothing more is added.
function cancelJob_(hid) {
  hid = String(hid || '');
  return withLock_(() => {
    const p = PropertiesService.getScriptProperties(), h = history(), e = h.find(x => x.id === hid);
    if (!e) return { ok: false, error: 'not found' };
    if (e.state !== 'queued' && e.state !== 'running') return { ok: true, already: true };
    p.setProperty('BF_QUEUE', JSON.stringify(JSON.parse(p.getProperty('BF_QUEUE') || '[]').filter(x => x.hid !== hid)));
    p.setProperty('WA_QUEUE', JSON.stringify(JSON.parse(p.getProperty('WA_QUEUE') || '[]').filter(x => x.hid !== hid)));
    const todo = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}'); Object.keys(todo).forEach(g => { if (String(todo[g].hid) === hid) delete todo[g]; }); p.setProperty('WA_MEDIA_TODO', JSON.stringify(todo));
    const bf = JSON.parse(p.getProperty('BACKFILL') || '{}'); if (bf.hid === hid && !bf.done) { bf.cancel = true; p.setProperty('BACKFILL', JSON.stringify(bf)); }
    let pct = e.pct; if (bf.hid === hid && bf.pct != null) pct = bf.pct;
    const wa = JSON.parse(p.getProperty('WA_PROGRESS') || '{}'); if (wa.hid === hid) { pct = wa.pct; p.deleteProperty('WA_PROGRESS'); }
    Object.assign(e, { state: 'cancelled', finished: new Date().toISOString(), result: 'stopped' + (pct != null && e.state === 'running' ? ' at ' + pct + '%' : ' before it started') + ' – what was read until then is kept' });
    saveHistory(h);
    return { ok: true };
  });
}
// Jobs for the website's live view: newest first, with % for the running one and the place in line for waiting ones.
function jobsInfo() {
  const p = PropertiesService.getScriptProperties();
  const bf = JSON.parse(p.getProperty('BACKFILL') || '{}'), wa = JSON.parse(p.getProperty('WA_PROGRESS') || '{}');
  const bq = JSON.parse(p.getProperty('BF_QUEUE') || '[]').map(x => x.hid), wq = JSON.parse(p.getProperty('WA_QUEUE') || '[]').map(x => x.hid);
  const fmt = iso => iso ? Utilities.formatDate(new Date(iso), CONFIG.TZ, 'd MMM, h:mm a') : '';
  return history().filter((e, i, a) => i >= a.length - 10 || liveJob_(e)).reverse().map(e => {
    const o = { id: e.id, kind: e.kind, what: e.what, from: e.from || '', to: e.to || '', state: e.state, result: e.result || '', finished: fmt(e.finished), started: fmt(e.started) };
    if (e.state === 'running' && e.kind === 'Pages' && bf.hid === e.id && !bf.done) { o.pct = bf.pct || 0; o.detail = 'part ' + (bf.i + 1) + ' of ' + (bf.items || bf.chans).length + ' · ' + (bf.added || 0) + ' messages so far'; }
    if (e.state === 'running' && /^WhatsApp( media)?$/.test(e.kind)) {
      if (wa.hid === e.id) { o.pct = wa.pct || 0; o.detail = wa.detail || ''; }
      else { o.pct = e.pct || 50; o.detail = e.detail || 'copying photos & videos to Drive'; }
      o.kind = 'WhatsApp';
    }
    if (e.state === 'running' && e.kind === 'WhatsApp upload') {
      // the uploading browser reports every 20 s; 90 s of silence = the upload stopped (tab closed, connection lost) –
      // saved as failed, so it shows the same after a refresh and for everyone
      if (Date.now() - new Date(e.seen || e.started).getTime() > 90 * 1000) {
        o.state = 'failed'; o.result = 'upload stopped at ' + (e.pct || 0) + '% – choose the same file and press Upload again; it continues from there';
        try { updateHistory(e.id, { state: 'failed', result: o.result, finished: new Date().toISOString() }); } catch (x) {}
      }
      else { o.pct = e.pct || 0; o.detail = 'uploading from a browser'; }
    }
    if (e.state === 'queued') { const i = (e.kind === 'Pages' ? bq : wq).indexOf(e.id); o.place = i >= 0 ? i + 1 : 1; }
    return o;
  });
}
function historyStatus() {
  const fmt = iso => Utilities.formatDate(new Date(iso), CONFIG.TZ, 'd MMM, h:mm a');
  const dmy = d => d ? d.split('-').reverse().join('-') : '';
  const bf = JSON.parse(PropertiesService.getScriptProperties().getProperty('BACKFILL') || '{}');
  const lines = history().slice(-10).reverse().map((e, i) => {
    let st;
    if (e.state === 'done') st = '✅ done ' + fmt(e.finished) + (e.result ? ' – ' + e.result : '');
    else if (e.state === 'cancelled') st = '⏹ stopped ' + fmt(e.finished);
    else if (e.state === 'failed') st = '❌ failed – ' + (e.result || '');
    else if (e.state === 'queued') st = '🕒 waiting – starts when the one before it finishes';
    else if (e.kind === 'Pages' && bf.hid === e.id && !bf.done) st = '⏳ running – part ' + (bf.i + 1) + ' of ' + (bf.items || bf.chans).length + ', ' + bf.added + ' messages so far';
    else st = '⏳ running (started ' + fmt(e.started) + ')';
    return (i + 1) + '. *' + e.kind + '* · ' + e.what + (e.from ? ' · ' + dmy(e.from) + (e.to ? ' to ' + dmy(e.to) : ' till now') : '') + '\n     ' + st;
  });
  const q = JSON.parse(PropertiesService.getScriptProperties().getProperty('WA_QUEUE') || '[]');
  if (q.length) lines.unshift('• WhatsApp chat waiting to start (within a minute)');
  return lines.length ? '*Last backfills*\n' + lines.join('\n') : 'No backfills yet.';
}

function setWaStatus(t) { PropertiesService.getScriptProperties().setProperty('WA_STATUS', t); }
function waStatus() {
  const p = PropertiesService.getScriptProperties();
  const q = JSON.parse(p.getProperty('WA_QUEUE') || '[]');
  if (q.length) return 'WhatsApp: ' + q.map(j => j.files.map(f => f.name.replace(/\.(zip|txt)$/i, '').replace(/^WhatsApp Chat (with|-)\s*/i, '')).join(', ')).join(', ') + ' – waiting to start (starts within a minute).';
  return 'WhatsApp: ' + (p.getProperty('WA_STATUS') || 'no chat uploaded yet.');
}

function queueWhatsApp(body) {
  const p = PropertiesService.getScriptProperties();
  const q = JSON.parse(p.getProperty('WA_QUEUE') || '[]');
  const pend = p.getProperty('WA_PENDING_' + body.user) || '';
  if (pend) p.deleteProperty('WA_PENDING_' + body.user);
  const from = pend.split('|')[0], to = pend.split('|')[1] || '';
  const nm0 = (body.files || []).map(f => String(f.name || '').replace(/\.(zip|txt)$/i, '').replace(/^WhatsApp Chat (with|-)\s*/i, '')).join(', ');
  const hid0 = addHistory({ kind: 'WhatsApp', what: nm0, from: from || '', to: to || '', state: 'queued' });
  q.push({ files: body.files || [], user: body.user, channel: body.channel, from: from, to: to, hid: hid0 });
  p.setProperty('WA_QUEUE', JSON.stringify(q));
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runWhatsApp')) ScriptApp.newTrigger('runWhatsApp').timeBased().after(5 * 1000).create();
  return { ok: true };
}

function runWhatsApp() { return guard('runWhatsApp', runWhatsApp_); }
// copying a WhatsApp export's photos/videos to Drive, a few minutes per run until all are copied
// Removes everything the bot has for one WhatsApp group: its rows in the WhatsApp log and Media text tab, what it
// remembers (dates read, waiting work), its uploaded exports (folder + Done) and its saved photos/previews/videos.
// The group's folder itself stays, so the group still shows on the website. Run only on the user's request.
function clearWhatsAppGroup_(group) {
  const p = PropertiesService.getScriptProperties();
  withLock_(() => {
    const todo = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}'); delete todo[group]; p.setProperty('WA_MEDIA_TODO', JSON.stringify(todo));
    p.setProperty('WA_QUEUE', JSON.stringify(JSON.parse(p.getProperty('WA_QUEUE') || '[]').filter(j => !(j.files || []).some(f => f.group === group))));
    p.deleteProperty(MEM + 'COVER_WA_' + group); p.deleteProperty(MEM + 'LAST_BF_WA_' + group); p.deleteProperty('WA_EXPORT_START');
    saveHistory(history().filter(e => !(/^WhatsApp/.test(e.kind) && String(e.what || '').indexOf(group) >= 0)));
  });
  if (!Object.keys(JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}')).length)
    ScriptApp.getProjectTriggers().forEach(t => { if (/^runWaMedia/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  // sheet rows, bottom up so the row numbers stay right
  const delRows = (sh, col, val) => {
    const n = sh.getLastRow(); if (n < 2) return 0;
    const v = sh.getRange(2, col, n - 1, 1).getValues(); let k = 0;
    // Google refuses to delete every row under a frozen header – add one empty row at the bottom first
    if (v.every(x => String(x[0]) === val)) sh.insertRowsAfter(n, 1);
    for (let i = v.length - 1; i >= 0; i--) { if (String(v[i][0]) !== val) continue; let j = i; while (j - 1 >= 0 && String(v[j - 1][0]) === val) j--; sh.deleteRows(j + 2, i - j + 1); k += i - j + 1; i = j; }
    return k;
  };
  // each part on its own: one failing part no longer skips the rest
  let a = 0, b = 0;
  try { a = withLock_(() => delRows(waSheet(), 3, group)); } catch (e) { problem_('clear chat rows', e); a = 'error: ' + e.message; }
  try { b = withLock_(() => delRows(MEDIA.tab(), 1, 'WhatsApp: ' + group)); } catch (e) { problem_('clear media rows', e); b = 'error: ' + e.message; }
  // Drive: the uploaded exports and the saved photos of this group
  const tok = ScriptApp.getOAuthToken(), H = { headers: { Authorization: 'Bearer ' + tok }, muteHttpExceptions: true };
  const list = q => JSON.parse(UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(id,name,mimeType)&pageSize=1000', H).getContentText()).files || [];
  const del = id => UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id, Object.assign({ method: 'delete' }, H));
  let c = 0;
  try {
  const gf = list("'" + WA_DRIVE_ROOT + "' in parents and mimeType = 'application/vnd.google-apps.folder' and name = '" + group.replace(/'/g, "\\'") + "' and trashed = false")[0];
  if (gf) list("'" + gf.id + "' in parents and trashed = false").forEach(f => {
    if (f.mimeType === 'application/vnd.google-apps.folder') { if (f.name === 'Done') list("'" + f.id + "' in parents and trashed = false").forEach(x => { del(x.id); c++; }); }
    else { del(f.id); c++; }
  });
  } catch (e) { problem_('clear exports', e); c = 'error: ' + e.message; }
  // Drive "Campaign bot media/WhatsApp/<group>" (photos, previews, videos of this group)
  let m = 0, parent = 'root';
  try {
  ['Campaign bot media', 'WhatsApp', group.replace(/[\/\\]/g, '-')].every(name => {
    const f = list("'" + parent + "' in parents and mimeType = 'application/vnd.google-apps.folder' and name = '" + name.replace(/'/g, "\\'") + "' and trashed = false")[0];
    if (!f) { parent = ''; return false; } parent = f.id; return true;
  });
  if (parent && parent !== 'root') list("'" + parent + "' in parents and trashed = false").forEach(x => { del(x.id); m++; });
  } catch (e) { problem_('clear photos', e); m = 'error: ' + e.message; }
  const note = 'Cleared ' + group + ': ' + a + ' chat rows, ' + b + ' media rows, ' + c + ' export files, ' + m + ' saved photos/videos';
  Logger.log(note);
  try { addHistory({ kind: 'WhatsApp', what: 'cleared ' + group, from: '', to: '', state: 'done', finished: new Date().toISOString(), result: note }); } catch (e) {}
  return { chat: a, media: b, exports: c, photos: m };
}
function runWaMedia() { return guard('runWaMedia', runWaMedia_); }
// photos of an export are read by WA_WORKERS runs at the same time; each takes its own fixed share (row 1, 5, 9… / 2, 6, 10…)
const WA_WORKERS = 4;
function runWaMediaW0() { return guard('runWaMedia', () => waMediaWorker_(0)); }
function runWaMediaW1() { return guard('runWaMedia', () => waMediaWorker_(1)); }
function runWaMediaW2() { return guard('runWaMedia', () => waMediaWorker_(2)); }
function runWaMediaW3() { return guard('runWaMedia', () => waMediaWorker_(3)); }
function waMediaCounts_(g) {
  const sh = MEDIA.tab(), n = sh.getLastRow(), rows = n > 1 ? sh.getRange(2, 1, n - 1, 8).getValues().filter(x => x[0] === 'WhatsApp: ' + g) : [];
  return { total: rows.length, done: rows.filter(x => x[7]).length };
}
const WA_FAIL_MAX = 12;                          // failed tries of all workers together, 5 minutes apart
function waMediaWorker_(i) {
  RUN_START = Date.now();
  const me = 'runWaMediaW' + i;
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === me) ScriptApp.deleteTrigger(t); });
  const p = PropertiesService.getScriptProperties();
  const todo = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}'), g = Object.keys(todo)[0];
  if (!g) return;
  const t = todo[g], hid = String(t.hid);
  let lastTold = 0;
  const tell = () => { if (Date.now() - lastTold < 15000) return; lastTold = Date.now(); const c = waMediaCounts_(g);
    updateHistory(hid, { state: 'running', pct: Math.min(99, 50 + Math.round(50 * c.done / Math.max(c.total, 1))), detail: 'photos & videos: ' + c.done + ' of ' + c.total + ' read (' + WA_WORKERS + ' at once)' }); };
  let r;
  let lastCheck = 0, stopped = false;
  const stop = () => { if (stopped) return true; if (Date.now() - lastCheck < 5000) return false; lastCheck = Date.now();
    stopped = isCancelled_(hid) || !JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}')[g]; return stopped; };
  try { r = MEDIA.continueWhatsApp(g, t.srcs || [{ driveId: t.driveId, size: t.size }], tell, { i: i, n: WA_WORKERS, stop: stop }); }
  catch (e) {
    problem_('read WhatsApp photos', e); r = { left: 1, wait: 1 };
    const n = withLock_(() => { const now = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}'); if (!now[g]) return 0; now[g].fail = (now[g].fail || 0) + 1; if (now[g].fail > WA_FAIL_MAX) delete now[g]; p.setProperty('WA_MEDIA_TODO', JSON.stringify(now)); return now[g] ? now[g].fail : -1; });
    if (!n) return;                             // another worker has given up already
    if (n < 0) { updateHistory(hid, { state: 'failed', finished: new Date().toISOString(), result: 'the chat was read, but its photos could not be opened – please upload the file again' }); problem_('read WhatsApp photos', 'given up for ' + g + '. Please upload the file again.'); return; }
  }
  if (stopped) return;   // ✕ pressed: this run ends, no next run
  if (r.left) { ScriptApp.newTrigger(me).timeBased().after(r.wait ? 5 * 60 * 1000 : 10 * 1000).create(); tell(); return; }
  // my share is done – the last one to finish closes the job
  withLock_(() => {
    const now = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}');
    if (!now[g]) return;
    const c = waMediaCounts_(g);
    if (c.done < c.total) return;   // others still working
    delete now[g]; p.setProperty('WA_MEDIA_TODO', JSON.stringify(now));
    const was = (history().find(x => x.id === hid) || {}).result || '';
    updateHistory(hid, { state: 'done', pct: 100, finished: new Date().toISOString(), result: (was ? was + ' · ' : '') + c.total + ' photos/videos read' });
    try { WADRIVE.keepLatest(g); } catch (e) { problem_('keep latest export', e); }
    try { afterBackfill_(); } catch (e) { problem_('start the tracker after photos', e); }   // photos read → Smart tracker checks again with their text
    if (Object.keys(now).length) ScriptApp.newTrigger('runWaMedia').timeBased().after(10 * 1000).create();   // next group
  });
}
function runWaMedia_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runWaMedia') ScriptApp.deleteTrigger(t); });
  const p = PropertiesService.getScriptProperties();
  if (!Object.keys(JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}')).length) return;
  const have = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  for (let i = 0; i < WA_WORKERS; i++) if (have.indexOf('runWaMediaW' + i) < 0) ScriptApp.newTrigger('runWaMediaW' + i).timeBased().after((5 + i * 3) * 1000).create();
}
// (before 24 Dec: one run did all photos – kept only for reference, not used)
function runWaMediaSingle_() {
  RUN_START = Date.now();
  const p = PropertiesService.getScriptProperties();
  const busy = Number(p.getProperty('WA_RUNNING') || 0);
  if (busy && Date.now() - busy < 6.5 * 60 * 1000) return;
  p.setProperty('WA_RUNNING', String(Date.now()));
  let todo = {};
  try {
    todo = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}');
    const g = Object.keys(todo)[0]; if (!g) return;
    const t = todo[g];
    try {
      // copied so far (all runs) → % while this run is still going
      const sh = MEDIA.tab(), n = sh.getLastRow(), rows = n > 1 ? sh.getRange(2, 1, n - 1, 8).getValues().filter(x => x[0] === 'WhatsApp: ' + g) : [];
      const total = rows.length, before = rows.filter(x => x[7]).length;
      updateHistory(String(t.hid), { state: 'running', pct: 50 + Math.round(50 * before / Math.max(total, 1)), detail: 'photos & videos: ' + before + ' of ' + total + ' copied to Drive' });
      const r = MEDIA.continueWhatsApp(g, t.srcs || [{ driveId: t.driveId, size: t.size }], d => updateHistory(String(t.hid), { pct: Math.min(99, 50 + Math.round(50 * (before + d) / Math.max(total, 1))), detail: 'photos & videos: ' + (before + d) + ' of ' + total + ' copied to Drive' }));
      const pct = 50 + (r.total ? Math.round(50 * (r.total - r.left) / r.total) : 50);
      const was = (history().find(x => x.id === String(t.hid)) || {}).result || '';
      if (r.left) updateHistory(String(t.hid), { state: 'running', pct: Math.min(pct, 99), detail: 'photos & videos: ' + (r.total - r.left) + ' of ' + r.total + ' copied to Drive' });
      else { delete todo[g]; p.setProperty('WA_MEDIA_TODO', JSON.stringify(todo)); updateHistory(String(t.hid), { state: 'done', pct: 100, finished: new Date().toISOString(), result: (was ? was + ' · ' : '') + r.total + ' photos/videos in Drive' });
        try { WADRIVE.keepLatest(g); } catch (e) { problem_('keep latest export', e); } }
    } catch (e) { delete todo[g]; updateHistory(String(t.hid), { state: 'failed', result: 'photos/videos not copied: ' + String(e.message || e).slice(0, 120) }); }
    p.setProperty('WA_MEDIA_TODO', JSON.stringify(todo));
  } finally {
    p.deleteProperty('WA_RUNNING');
  }
}
function runWhatsApp_() {
  loadPages();
  RUN_START = Date.now();
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runWhatsApp') ScriptApp.deleteTrigger(t); });
  const p = PropertiesService.getScriptProperties();
  // one WhatsApp job at a time: if another run is still busy, wait in line and try again in a minute
  const busy = Number(p.getProperty('WA_RUNNING') || 0);
  if (busy && Date.now() - busy < 6.5 * 60 * 1000) { ScriptApp.newTrigger('runWhatsApp').timeBased().after(60 * 1000).create(); return; }
  p.setProperty('WA_RUNNING', String(Date.now()));
  try { runWhatsAppJobs_(p); } finally {
    p.deleteProperty('WA_RUNNING');
    if (JSON.parse(p.getProperty('WA_QUEUE') || '[]').length && !ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runWhatsApp'))
      ScriptApp.newTrigger('runWhatsApp').timeBased().after(5 * 1000).create();   // the next one in line
  }
}
function runWhatsAppJobs_(p) {
  const all = JSON.parse(p.getProperty('WA_QUEUE') || '[]');
  if (!all.length) return;
  // the job stays first in line until it has finished, so a run that is cut off is tried again (3 tries at most)
  all[0].tries = (all[0].tries || 0) + 1;
  p.setProperty('WA_QUEUE', JSON.stringify(all));
  const q = [all[0]];
  const finished = () => { const now = JSON.parse(p.getProperty('WA_QUEUE') || '[]'); if (now.length && now[0].hid === q[0].hid) now.shift(); p.setProperty('WA_QUEUE', JSON.stringify(now)); };
  if (q[0].tries > 3) { finished(); if (q[0].hid) updateHistory(String(q[0].hid), { state: 'failed', result: 'stopped 3 times before finishing – the export is still in its folder; start the backfill again' }); return; }
  if (q[0].hid && isCancelled_(q[0].hid)) { finished(); return; }
  q.forEach(job => {
    const nm = job.files.map(f => f.name.replace(/\.(zip|txt)$/i, '').replace(/^WhatsApp Chat (with|-)\s*/i, '')).join(', ');
    setWaStatus('reading ' + nm);
    const hid = job.hid || addHistory({ kind: 'WhatsApp', what: nm, from: job.from || '', to: job.to || '', state: 'running' });
    if (job.hid) updateHistory(hid, { state: 'running', started: new Date().toISOString() });
    const prog = (pct, detail) => { try { p.setProperty('WA_PROGRESS', JSON.stringify({ hid: hid, pct: pct, detail: detail })); } catch (e) {} };
    prog(5, 'opening the export');
    let newMsgs = 0;
    const lines = [];
    const groups = [];
    job.files.forEach(f => {
      try {
        prog(10, 'reading the chat');
        WA_JOB_HID = hid;
        const r = readWhatsAppFile(f, job.from, job.to);
        prog(45, 'saving the messages');
        newMsgs += r.added;
        groups.push(r.group);
        lines.push((r.read ? `*${r.group}*: ${r.read} messages read, ${r.added} new` : `*${r.group}*: already read for these dates – nothing new`) + (r.media ? ` (${r.media})` : ''));
      } catch (e) { lines.push(`*${f.name}*: could not read it (${e.message})`); }
    });
    // (24 Dec) a backfill only reads and saves the chat (messages + photos). Matching requests to links is the Smart
    // tracker's job, in its own run – not done here (it also used Instagram lookups = credits).
    let summary = '';
    setWaStatus(nm + ' finished');
    p.deleteProperty('WA_PROGRESS');
    const mediaErr = lines.filter(l => /media not saved/.test(l)).length;
    const res0 = newMsgs + ' new messages' + (lines.some(l => /could not/.test(l)) ? ' (some files could not be read)' : '') + (mediaErr ? ' – photos/videos NOT saved (error, see the Slack DM)' : '');
    const mediaLeft = Object.keys(JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}')).some(g => JSON.parse(p.getProperty('WA_MEDIA_TODO'))[g].hid === hid);
    // photos/videos still to copy → the same job stays running (50–100%) until they are in Drive
    if (mediaLeft) updateHistory(hid, { state: 'running', result: res0, pct: 50, detail: 'chat read – copying photos & videos to Drive' });
    else updateHistory(hid, { state: 'done', finished: new Date().toISOString(), pct: 100, result: res0 });
    WA_JOB_HID = '';
    finished();
    groups.forEach(g => { try { WADRIVE.keepLatest(g); } catch (e) { problem_('keep latest export', e); } });
    if (newMsgs) try { afterBackfill_(); } catch (e) { problem_('start the tracker after a WhatsApp chat', e); }   // chat is in → Smart tracker can run (it waits only while a backfill is queued/running)
    if (job.channel) {
      try { slack('chat.postMessage', { channel: job.channel, text: ':white_check_mark: WhatsApp chat read.\n' + lines.join('\n') + summary }); } catch (e) {}
    }
  });
}

// ===================== ZIP IN PIECES =====================
// A zip has a table of contents at its end. Reading only that + the parts we need lets the bot handle any size
// (Google scripts can download ~50 MB at a time). Each part is rebuilt as a one-file zip and opened with Utilities.unzip.
var ZIPR = (function () {
  function u16(b, i) { return (b[i] & 255) | ((b[i + 1] & 255) << 8); }
  function u32(b, i) { return ((b[i] & 255) | ((b[i + 1] & 255) << 8) | ((b[i + 2] & 255) << 16)) + (b[i + 3] & 255) * 16777216; }
  function w16(b, i, v) { b[i] = v & 255; b[i + 1] = (v >>> 8) & 255; }
  function w32(b, i, v) { b[i] = v & 255; b[i + 1] = (v >>> 8) & 255; b[i + 2] = (v >>> 16) & 255; b[i + 3] = (v >>> 24) & 255; }
  function sb(arr) { return arr.map(x => (x > 127 ? x - 256 : x)); }
  function driveRange(id) {
    return function (a, b) {
      const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + a + '-' + b }, muteHttpExceptions: true });
      if (r.getResponseCode() !== 206 && r.getResponseCode() !== 200) throw new Error('Drive read failed (' + r.getResponseCode() + ')');
      return r.getContent();
    };
  }
  function open(get, size) {
    const tl = Math.min(size, 70000), tail = get(size - tl, size - 1);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if ((tail[i] & 255) === 0x50 && (tail[i + 1] & 255) === 0x4b && (tail[i + 2] & 255) === 5 && (tail[i + 3] & 255) === 6) { e = i; break; }
    if (e < 0) throw new Error('not a zip file');
    const n = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOff = u32(tail, e + 16);
    const cd = cdOff >= size - tl ? tail.slice(cdOff - (size - tl), cdOff - (size - tl) + cdSize) : get(cdOff, cdOff + cdSize - 1);
    const entries = [];
    for (let i = 0, k = 0; k < n && i + 46 <= cd.length; k++) {
      const nl = u16(cd, i + 28), xl = u16(cd, i + 30), cl = u16(cd, i + 32);
      entries.push({ name: Utilities.newBlob(cd.slice(i + 46, i + 46 + nl)).getDataAsString('UTF-8'), method: u16(cd, i + 10), crc: u32(cd, i + 16),
        comp: u32(cd, i + 20), size: u32(cd, i + 24), off: u32(cd, i + 42), cen: cd.slice(i, i + 46 + nl) });
      i += 46 + nl + xl + cl;
    }
    function extract(en) {
      const h = get(en.off, en.off + 29), ln = u16(h, 26), lx = u16(h, 28);
      const loc = get(en.off, en.off + 30 + ln + lx + en.comp - 1).map(x => x & 255);
      w16(loc, 6, u16(loc, 6) & ~8); w32(loc, 14, en.crc); w32(loc, 18, en.comp); w32(loc, 22, en.size);   // sizes into the local header
      const cen = en.cen.map(x => x & 255); w16(cen, 8, u16(cen, 8) & ~8); w16(cen, 30, 0); w16(cen, 32, 0); w32(cen, 42, 0);
      const end = new Array(22).fill(0); end[0] = 0x50; end[1] = 0x4b; end[2] = 5; end[3] = 6;
      w16(end, 8, 1); w16(end, 10, 1); w32(end, 12, cen.length); w32(end, 16, loc.length);
      const zip = Utilities.newBlob(sb(loc.concat(cen, end)), 'application/zip', 'one.zip');
      return Utilities.unzip(zip)[0];
    }
    return { entries: entries, extract: extract };
  }
  return { open: open, driveRange: driveRange };
})();

// ===================== WHATSAPP EXPORTS FROM DRIVE =====================
// Drive "Campaign bot – WhatsApp exports": one folder per group. Put the export (zip with media, or txt) in the group's
// folder; the bot reads it (Slack backfill form → WhatsApp groups, or by itself every hour) and moves it to the
// folder's "Done" subfolder. The group name is the folder's name.
const WA_DRIVE_ROOT = '1Zne32-otKgqhHcK4j4VL8o9csgNCgfex';
var WADRIVE = (function () {
  function api(url, method, payload) {
    const o = { method: method || 'get', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
    if (payload) { o.payload = JSON.stringify(payload); o.contentType = 'application/json'; }
    const r = UrlFetchApp.fetch(url, o);
    if (r.getResponseCode() >= 300) throw new Error('Drive ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 120));
    return r.getContentText() ? JSON.parse(r.getContentText()) : {};
  }
  function list(q, fields) { return api('https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(' + (fields || 'id,name,createdTime') + ')&orderBy=createdTime desc&pageSize=100').files || []; }
  const FOLDER = "mimeType = 'application/vnd.google-apps.folder'";
  function folders() { return list("'" + WA_DRIVE_ROOT + "' in parents and " + FOLDER + " and trashed = false"); }
  function done(folderId) {
    const f = list("'" + folderId + "' in parents and " + FOLDER + " and name = 'Done' and trashed = false");
    return f.length ? f[0].id : api('https://www.googleapis.com/drive/v3/files?fields=id', 'post', { name: 'Done', mimeType: 'application/vnd.google-apps.folder', parents: [folderId] }).id;
  }
  function exportsIn(folderId) { return list("'" + folderId + "' in parents and not " + FOLDER + " and trashed = false"); }
  function lastRead(name) { const c = coverage('WA_' + name); const end = c.length ? Math.max.apply(null, c.map(x => x[1])) : 0; return end; }
  // each group: dates already read ("11-11-2026 to 23-12-2026", several parts if there are gaps) and whether an export is there
  function groups() {
    const f = t => Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'dd-MM-yyyy');
    return folders().map(g => {
      const t = lastRead(g.name), cov = coverage('WA_' + g.name);
      const waiting = exportsIn(g.id).length > 0;
      const d = list("'" + g.id + "' in parents and " + FOLDER + " and name = 'Done' and trashed = false")[0];
      const kept = !!(d && exportsIn(d.id).length);
      return { name: g.name, last: t ? f(t) : '', read: cov.map(iv => f(iv[0]) + ' to ' + f(iv[1])), waiting: waiting, hasExport: waiting || kept };
    });
  }
  function queue(names, from, to, channel, user, reuseHid) {
    const fs = folders(), files = [], started = [], missing = [];
    names.forEach(n => {
      const g = fs.filter(x => x.name.slice(0, 75) === n)[0];
      if (!g) { missing.push(n); return; }
      let fs2 = exportsIn(g.id).slice().reverse(), fromDone = false;   // all waiting exports, oldest first
      if (!fs2.length) { fs2 = exportsIn(done(g.id)).slice(0, 1); fromDone = true; }     // nothing new: read the last export again for those dates
      if (!fs2.length) { missing.push(n); return; }
      fs2.forEach(f => files.push({ driveId: f.id, name: f.name, group: g.name, folderId: g.id, fromDone: fromDone })); started.push(g.name);
    });
    if (files.length) {
      const dup = sameJob_('WhatsApp', started.join(', '), from || '', to || '');
      if (dup) return { ok: true, already: true, started: started, missing: missing, hid: dup };
      const p = PropertiesService.getScriptProperties(), q = JSON.parse(p.getProperty('WA_QUEUE') || '[]');
      let hid = '';
      if (reuseHid && history().some(e => e.id === String(reuseHid))) {   // the same Status line as the upload that came first
        hid = String(reuseHid);
        withLock_(() => { const h = history(), e = h.find(x => x.id === hid); Object.assign(e, { kind: 'WhatsApp', what: started.join(', '), from: from || '', to: to || '', state: 'queued', pct: 0, result: '', detail: '', finished: '' }); saveHistory(h); });
      } else hid = addHistory({ kind: 'WhatsApp', what: started.join(', '), from: from || '', to: to || '', state: 'queued' });
      q.push({ files: files, user: user, channel: channel || ALERT_USER, from: from, to: to, hid: hid });
      p.setProperty('WA_QUEUE', JSON.stringify(q));
      // always a fresh start in ~5 s: an older start that Google delays (or that never fires) must not keep the job waiting
      // (a run that is already busy is safe: the new one sees WA_RUNNING and waits its turn)
      try { ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runWhatsApp') ScriptApp.deleteTrigger(t); });
        ScriptApp.newTrigger('runWhatsApp').timeBased().after(5 * 1000).create(); } catch (e) { problem_('start WhatsApp run', e); }
      return { ok: true, started: started, missing: missing, hid: hid };
    }
    return { ok: true, started: started, missing: missing };
  }
  // every hour: a new export in a group folder is read by itself – from where that group was last read (minus the 20-day overlap)
  function autoPickup() {
    return;   // off (user, 24 Dec): an export is read only when a backfill is started on the website
    const p = PropertiesService.getScriptProperties();
    if (JSON.parse(p.getProperty('WA_QUEUE') || '[]').length) return;
    folders().forEach(g => {
      if (!exportsIn(g.id).length) return;
      const t = lastRead(g.name);
      const d = new Date(Date.now() + 19800000);
      const from = t ? Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'yyyy-MM-dd') : Utilities.formatDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)), 'UTC', 'yyyy-MM-dd');
      queue([g.name.slice(0, 75)], from, '', ALERT_USER, '');
    });
  }
  function toDone(fileId, folderId) { api('https://www.googleapis.com/drive/v3/files/' + fileId + '?addParents=' + done(folderId) + '&removeParents=' + folderId + '&fields=id', 'patch', {}); }
  // once a group's newer export is read (and its photos copied), the older ones in Done are deleted – everything
  // from them is already in the bot's data, and the newest export holds the whole chat (user, 24 Dec)
  function keepLatest(groupName) {
    // (24 Dec) switched off: the website now uploads only the chosen days' photos, so a newer export can hold the whole
    // chat text but far fewer photos than an older one – deleting the older one lost photos. Exports go after 45 days (cleanup).
    return 0;
    const p = PropertiesService.getScriptProperties();
    if (JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}')[groupName]) return 0;   // photos still being copied from them
    const g = folders().filter(x => x.name === groupName)[0]; if (!g) return 0;
    const d = list("'" + g.id + "' in parents and " + FOLDER + " and name = 'Done' and trashed = false")[0]; if (!d) return 0;
    let n = 0;
    const st = JSON.parse(p.getProperty('WA_EXPORT_START') || '{}'), all = exportsIn(d.id);   // newest first → keep [0]
    const newestStart = all.length ? st[all[0].id] : undefined;
    if (newestStart === undefined) return 0;   // not sure what the newest one covers → delete nothing
    all.slice(1).forEach(x => {
      // keep an older export whose chat starts earlier (e.g. the newer one is from a phone that joined later) or that was never read
      if (st[x.id] === undefined || st[x.id] < newestStart - 86400) return;
      try { api('https://www.googleapis.com/drive/v3/files/' + x.id, 'delete'); n++; } catch (e) {}
    });
    return n;
  }
  // processed exports are deleted 45 days after they were read (user, 23 Dec)
  function cleanup() {
    const cut = new Date(Date.now() - 45 * 86400000).toISOString(); let n = 0;
    folders().forEach(g => { const d = list("'" + g.id + "' in parents and " + FOLDER + " and name = 'Done' and trashed = false")[0]; if (!d) return;
      list("'" + d.id + "' in parents and modifiedTime < '" + cut + "' and trashed = false", 'id').forEach(x => { try { api('https://www.googleapis.com/drive/v3/files/' + x.id, 'delete'); n++; } catch (e) {} }); });
    return n;
  }
  // Website upload: the folder is the group (made if it is not there yet – group names are the same on every phone),
  // and the browser sends the file straight to Drive through a one-time upload address made here.
  const SITE = 'https://dpwldd.pages.dev';
  function folderFor(name) {
    const n = String(name || '').replace(/[\/\\]/g, '-').trim().slice(0, 80);
    if (!n) throw new Error('no group name');
    const f = folders().filter(x => x.name.trim().toLowerCase() === n.toLowerCase())[0];
    if (f) return { id: f.id, name: f.name, made: false };
    const made = api('https://www.googleapis.com/drive/v3/files?fields=id,name', 'post', { name: n, mimeType: 'application/vnd.google-apps.folder', parents: [WA_DRIVE_ROOT] });
    return { id: made.id, name: made.name, made: true };
  }
  function uploadStart(group, fileName, size, mime) {
    if (!/\.(zip|txt|json)$/i.test(fileName || '')) return { ok: false, error: 'Only WhatsApp exports (.json, .zip or .txt) can be uploaded.' };
    if (!(Number(size) > 0) || Number(size) > 2e9) return { ok: false, error: 'File size not allowed.' };
    const f = folderFor(group);
    const r = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name', {
      method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime || 'application/zip', 'X-Upload-Content-Length': String(size), Origin: SITE },
      payload: JSON.stringify({ name: fileName, parents: [f.id] }) });
    const loc = r.getHeaders()['Location'] || r.getHeaders()['location'];
    if (r.getResponseCode() !== 200 || !loc) return { ok: false, error: 'Drive did not open an upload (' + r.getResponseCode() + ')' };
    const hid = addHistory({ kind: 'WhatsApp upload', what: f.name + ' · ' + fileName, from: '', to: '', state: 'running', pct: 0 });
    return { ok: true, uploadUrl: loc, group: f.name, newFolder: f.made, hid: hid };
  }
  // after the upload: read that group now (from where it was last read, minus the 20-day overlap)
  function progress(hid, pct, failed) {
    if (!hid) return { ok: false };
    if (isCancelled_(hid)) return { ok: true, cancelled: true };
    if (failed) updateHistory(String(hid), { state: 'failed', finished: new Date().toISOString(), result: 'upload stopped at ' + (Number(pct) || 0) + '% – choose the same file and press Upload again; it continues from there' });
    else withLock_(() => { const h = history(), e = h.find(x => x.id === String(hid)); if (!e || e.state === 'cancelled') return;
      Object.assign(e, { state: 'running', result: '', finished: '', pct: Math.max(0, Math.min(100, Number(pct) || 0)), seen: new Date().toISOString() }); saveHistory(h); });
    return { ok: true };
  }
  function uploaded(group, upHid) {
    if (upHid) updateHistory(String(upHid), { state: 'done', pct: 100, finished: new Date().toISOString(), result: 'uploaded to Drive' });
    const g = folders().filter(x => x.name.trim().toLowerCase() === String(group || '').trim().toLowerCase())[0];
    if (!g) return { ok: false, error: 'folder not found' };
    // upload is only an upload (user, 24 Dec): reading starts when someone picks months and presses Start backfill
    return { ok: true, group: g.name };
  }
  function unchanged(id, was) { try { return !was || api('https://www.googleapis.com/drive/v3/files/' + id + '?fields=modifiedTime').modifiedTime === was; } catch (e) { return true; } }
  return { groups: groups, queue: queue, autoPickup: autoPickup, toDone: toDone, cleanup: cleanup, unchanged: unchanged, uploadStart: uploadStart, uploaded: uploaded, progress: progress, keepLatest: keepLatest };
})();

// the group's name inside a JSON export (the file name also has the date)
function jsonGroup_(text) { try { return String(JSON.parse(text).chat.name || '').trim(); } catch (e) { return ''; } }
function readWhatsAppFile(f, from, to) {
  let text = '', name = f.name || '';
  if (f.driveId) {
    // export in a Drive group folder: a big zip is read in pieces (only the chat text + the images needed), never whole
    const meta = JSON.parse(UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + f.driveId + '?fields=name,size,mimeType,modifiedTime', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } }).getContentText());
    name = meta.name || name;
    f.modifiedAt = meta.modifiedTime || '';
    const size = Number(meta.size || 0);
    if (/\.zip$/i.test(name) || /zip/.test(meta.mimeType || '')) {
      const z = ZIPR.open(ZIPR.driveRange(f.driveId), size);
      const txt = z.entries.filter(en => /\.txt$/i.test(en.name))[0];
      if (!txt) throw new Error('no .txt chat inside the zip');
      text = z.extract(txt).getDataAsString('UTF-8');
      WA_ZIP_MEDIA = z.entries.filter(en => new RegExp('\\.(' + WA_MEDIA_EXT + ')$', 'i').test(en.name)).map(en => ({ getName: () => en.name.split('/').pop() }));
      WA_ZIP_SRC = { driveId: f.driveId, size: size, hid: WA_JOB_HID };
    } else text = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + f.driveId + '?alt=media', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } }).getContentText('UTF-8');
  } else {
    const res = UrlFetchApp.fetch(f.url, { headers: { Authorization: 'Bearer ' + CONFIG.SLACK_BOT_TOKEN }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('download failed (' + res.getResponseCode() + ') – too big? Put the export in the group\'s Drive folder instead (big files are fine there).');
    let blob = res.getBlob();
    if (/\.zip$/i.test(name) || blob.getContentType() === 'application/zip') {
      const parts = Utilities.unzip(blob.setContentType('application/zip'));
      const txt = parts.filter(b => /\.txt$/i.test(b.getName()))[0];
      if (!txt) throw new Error('no .txt chat inside the zip');
      blob = txt; name = txt.getName();
      WA_ZIP_MEDIA = parts.filter(b => new RegExp('\\.(' + WA_MEDIA_EXT + ')$', 'i').test(b.getName()));   // exported "with media": saved below
    }
    text = blob.getDataAsString('UTF-8');
  }
  const isJson = /\.json$/i.test(name) || /^\s*\{/.test(text.slice(0, 20));
  const group = f.group || (isJson && jsonGroup_(text)) || name.replace(/\.(txt|zip|json)$/i, '').replace(/^WhatsApp Chat (with|-)\s*/i, '').trim();
  // Window = the chosen dates + the 20 days before them (rulebook look-back); no duplicates are saved
  const winStart = from ? lookBackStart(new Date(from + 'T00:00:00+05:30').getTime() / 1000) : 0;
  const winEnd = to ? new Date(to + 'T23:59:59+05:30').getTime() / 1000 : Math.floor(Date.now() / 1000);
  let allMsgs = isJson ? WACHAT.parseJson(text, group) : WA.parse(text, group);
  // remember where this export's chat starts (an older export that starts earlier is never deleted for a newer one)
  if (f.driveId && allMsgs.length) try { const p0 = PropertiesService.getScriptProperties(), st0 = JSON.parse(p0.getProperty('WA_EXPORT_START') || '{}');
    st0[f.driveId] = allMsgs[0].t; const ks = Object.keys(st0); if (ks.length > 200) ks.slice(0, ks.length - 200).forEach(k => delete st0[k]);
    p0.setProperty('WA_EXPORT_START', JSON.stringify(st0)); } catch (e) {}
  // what is already saved for this group (key → sender, and the time span)
  const sh0 = waSheet(), n0 = sh0.getLastRow();
  const saved = {}; let minT = Infinity, maxT = 0;
  if (n0 > 1) sh0.getRange(2, 1, n0 - 1, 7).getValues().forEach(r => { if (String(r[2]) !== group) return; saved[String(r[0])] = String(r[3]); const t = Number(r[6]) || 0; if (t) { minT = Math.min(minT, t); maxT = Math.max(maxT, t); } });
  // fingerprint: the overlap with what is saved must match (same chat), else nothing is added
  const nSaved = Object.keys(saved).length;
  if (nSaved >= 20) {
    const rate = shift => { const ov = allMsgs.filter(m => m.t + shift >= minT && m.t + shift <= maxT); if (ov.length < 20) return 1; return ov.filter(m => saved.hasOwnProperty(WA.keyOf(Object.assign({}, m, { t: m.t + shift })))).length / ov.length; };
    let best = rate(0), shift = 0;
    if (best < 0.6) for (let h = -24; h <= 24; h++) { if (!h) continue; const r = rate(h * 1800); if (r > best) { best = r; shift = h * 1800; } }   // phone set to another time zone?
    if (best < 0.6) {
      try { slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: WhatsApp export for *' + group + '* does not match the saved chat of that group (only ' + Math.round(best * 100) + '% of the overlapping messages match). Nothing was added. Is it the same group? (A renamed group or a wrong folder can cause this.)' }); } catch (e) {}
      throw new Error('does not match the saved chat of this group (' + Math.round(best * 100) + '% overlap) – nothing added, you got a DM');
    }
    if (shift) allMsgs.forEach(m => { m.t += shift; if (m.ts) m.ts += shift; });
    // learn senders: the same message with a phone number in one export and a name in another = the same person
    const aliases = JSON.parse(PropertiesService.getScriptProperties().getProperty('WA_ALIASES') || '{}'); let learned = 0;
    const isNum = x => /^\+?\d[\d\s-]{7,}$/.test(String(x).trim());
    allMsgs.forEach(m => { const k = WA.keyOf(m); if (!saved.hasOwnProperty(k)) return; const old = saved[k]; if (!old || old === m.from) return;
      if (isNum(old) && !isNum(m.from) && !aliases[old]) { aliases[old] = m.from; learned++; }
      else if (!isNum(old) && !aliases[m.from]) { aliases[m.from] = old; learned++; } });
    if (learned) { PropertiesService.getScriptProperties().setProperty('WA_ALIASES', JSON.stringify(aliases)); Object.assign(WA_NAMES, aliases); }
    allMsgs.forEach(m => { if (aliases[m.from] && !isNum(aliases[m.from])) m.from = aliases[m.from]; });
  }
  // same as Slack: only the part of the window not read yet for this group (+1 day overlap); the rest is skipped
  // whole chosen period every time (another phone's export can hold messages/photos the earlier one missed);
  // messages already saved are skipped by their key, so nothing is added twice
  const msgs = allMsgs.filter(m => m.t >= winStart && m.t <= winEnd);
  const sh = waSheet();
  const last = sh.getLastRow();
  const have = new Set(last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => r[0]) : []);
  const now = "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  const rows = [], better = {};
  const extra = m => [m.replyTo ? WA.keyOf(m.replyTo) : '', m.file || '', m.kind || ''];
  msgs.forEach(m => {
    const k = WA.keyOf(m);
    if (have.has(k)) { if (m.ts) better[k] = m; return; }
    have.add(k);
    rows.push([k, "'" + WA.fmt(m.t), group, m.from, m.text.slice(0, 5000), WA.links(m.text).map(c => c.url).join('\n'), m.ts || m.t, now,
      reviewFlag(m.text, /https?:|<media omitted>|\.(pdf|mp4|jpe?g|png)\b/i.test(m.text))].concat(extra(m)));
  });
  // the same chat was read before from the phone's export: the JSON adds what that one did not have (exact time, reply, file name)
  if (Object.keys(better).length && last > 1) {
    const rg = sh.getRange(2, 1, last - 1, WA_HEADERS.length), v = rg.getValues(); let ch = 0;
    v.forEach(r => { const m = better[r[0]]; if (!m || r[11]) return; r[1] = "'" + String(r[1]).replace(/^'/, ''); if (!waMediaNames(r[4]).length) r[4] = m.text; r[6] = m.ts; r[7] = "'" + String(r[7]).replace(/^'/, ''); extra(m).forEach((x, i) => { r[9 + i] = x; }); ch++; });
    if (ch) rg.setValues(v);
  }
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, WA_HEADERS.length).setValues(rows);
  // media of this window (chat exported with media): saved to Drive "Campaign bot media/WhatsApp/<group>", read later only if needed
  let mediaNote = '';
  if (WA_ZIP_MEDIA && WA_ZIP_MEDIA.length) {
    try {
      const want = {}; msgs.forEach(m => waMediaNames(m.text).forEach(n => { want[n] = m; }));
      const r = MEDIA.saveWhatsAppMedia(group, WA_ZIP_MEDIA.filter(b => want[b.getName()]), want, WA_ZIP_SRC);
      mediaNote = r.total ? r.total + ' media files' + (r.left ? ' – being copied to Drive, continues by itself' : ' saved') : '';
    } catch (e) { mediaNote = 'media not saved (' + String(e.message || e).slice(0, 80) + ')'; }
    WA_ZIP_MEDIA = null; WA_ZIP_SRC = null;
  }
  addCoverage('WA_' + group, winStart, winEnd);
  // replaced while being read (new version of the same file)? → leave it in the folder; the next hourly check reads it again
  if (f.driveId && f.folderId && !f.fromDone) try { if (WADRIVE.unchanged(f.driveId, f.modifiedAt)) WADRIVE.toDone(f.driveId, f.folderId); } catch (e) { problem_('move to Done', e); }
  return { group, read: msgs.length, added: rows.length, media: mediaNote };
}

function buildWhatsAppRequests(words, shares, data, PORTAL, slackReqs) {
  words = words || readWords();
  if (!data) {
    const sh = book_().getSheetByName(WA_TAB);
    if (!sh || sh.getLastRow() < 2) return [];
    data = sh.getRange(2, 1, sh.getLastRow() - 1, WA_HEADERS.length).getValues();
  }
  if (!data.length) return [];
  const byGroup = {};
  data.forEach((r, i) => {
    const m = { t: Number(r[6]), n: i, from: String(r[3]), text: applyShares(String(r[4]), shares || {}), group: String(r[2]), key: String(r[0]), reply: String(r[9] || ''), file: String(r[10] || ''), kind: String(r[11] || '') };
    (byGroup[m.group] = byGroup[m.group] || []).push(m);
  });
  // look up the Instagram links once (owner + post time) so links can be matched to pages
  const { sh: csh, map } = igCache();
  const add = [];
  let calls = 0, more = false;
  Object.keys(byGroup).forEach(g => byGroup[g].forEach(m => {
    WA.links(m.text).forEach(c => {
      if (c.kind === 'story' || map[c.code]) return;
      if (!timeLeft()) { more = true; LINKS_LEFT++; return; }
      calls++;
      const info = igLookup(c.url);
      if (info) { info.caption = String((info.media && info.media.caption) || ''); map[c.code] = info; saveIgRow_(csh, cacheRow10(c.code, info)); }
      if (!IG_API_PAUSED) Utilities.sleep(300);
    });
  }));
  if (more) continueLater_(); // more links left

  const out = [], used = {}, inGroup = {};                 // inGroup: which chats a link was posted in – a link posted in one group is never taken "from the portal" by another
  Object.keys(byGroup).forEach(g => byGroup[g].forEach(m => WA.links(m.text).forEach(c => { (inGroup[c.code] = inGroup[c.code] || {})[g] = 1; })));
  (slackReqs || []).forEach(o => { const c = SMART.igCode(o.live || ''); if (c) used[c.code] = 1; });
  const askers = WACHAT.askers([].concat.apply([], Object.keys(byGroup).map(g => byGroup[g])));
  Object.keys(byGroup).forEach(g => {
    let rows = null;
    try { const elsewhere = {}; Object.keys(inGroup).forEach(c => { if (!inGroup[c][g]) elsewhere[c] = 1; });
      rows = waChatRows_(g, byGroup[g], map, csh, PORTAL || {}, used, elsewhere, askers); }                                     // final rules, 24 Dec (rulebook "WhatsApp: reading a chat")
    catch (e) { Logger.log('new WhatsApp matching: ' + e); alertUser('new WhatsApp matching (old one used instead)', e); }
    if (!rows) rows = WA.build(byGroup[g], { group: g, names: WA_NAMES, words: words, team: words.team, linkNames: LINK_NAMES, ownerOf: code => map[code] ? { user: map[code].user, at: map[code].epoch || 0 } : null,
      captionOf: code => captionFor(csh, map, code) });
    rows.forEach(o => {
      const from = String(o.from || '').replace(/\s*WLDD\s*$/i, '');
      o.from = from;
      o.type = waType_(g, from);
      o.source = 'WhatsApp';
      out.push(o);
      const c = SMART.igCode(o.live || ''); if (c) used[c.code] = 1;
    });
  });
  return sameBrief_(out);
}
// The same brief for the same page in two groups ("Campaign Central" and the page's own group) within 2 days = one request.
// The row of the page's own group stays (the link is posted there). Was it only passed on there by the page side, the first sender and his time count.
function sameBrief_(rows) {
  const norm = o => String(o.text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 300), drop = new Set();
  const own = o => WACHAT.pagesIn(o.group).length === 1;
  rows.forEach(a => {
    if (!a.request || !own(a) || drop.has(a)) return; const k = norm(a); if (k.length < 150) return;
    rows.forEach(b => {
      if (b === a || drop.has(b) || !b.request || own(b) || b.group === a.group || b.page !== a.page || Math.abs(a.requestTs - b.requestTs) > 2 * 86400 || (b.live && a.live && b.live !== a.live) || norm(b).indexOf(k.slice(0, 150)) < 0) return;
      drop.add(b);
      if (a.passed) ['requestTs', 'request', 'from', 'key', 'group', 'type'].forEach(x => { a[x] = b[x]; });
      if (!a.live && b.live) ['live', 'post', 'status', 'matchedBy', 'why', 'sure', 'weak', 'campaign', 'deliverable', 'sourceHint', 'notes'].forEach(x => { a[x] = b[x]; });
    });
  });
  return rows.filter(o => !drop.has(o));
}
// one group through WACHAT, as rows for the Smart tab
function waChatRows_(g, list, map, csh, PORTAL, used, elsewhere, askers) {
  const raw = {}, tried = {}, att = new RegExp('[^\\n:\\t/\\\\]+?\\.(' + WA_MEDIA_EXT + ')\\s*\\(file attached\\)|<attached:\\s*[^>]+>', 'ig'), gone = /<media omitted>|\b(image|video|audio|sticker|gif|document) omitted\b/ig;
  const msgs = list.map(m => { raw[m.key] = m.text; const names = waMediaNames(m.text), omitted = /<media omitted>|\b(image|video|gif|document) omitted\b/i.test(m.text);
    return { t: m.t, from: m.from, key: m.key, reply: m.reply, kind: m.kind || (/^<media>$/.test(WA.normText(m.text)) && /^STK-/i.test(names[0] || '') ? 'sticker' : 'text'),
      file: m.file || names[0] || '', media: m.kind ? /^(image|video|document)$/.test(m.kind) : omitted || names.some(n => !/^STK-/i.test(n)), text: m.text.replace(att, ' ').replace(gone, ' ').replace(/<this message was edited>/ig, '').trim() }; });
  const res = WACHAT.build(msgs, { group: g, pageUsers: PAGE_USERS, teamByPage: SLACK2.TEAM_BY_PAGE, portal: PORTAL, used: used, elsewhere: elsewhere, askers: askers,
    ownerOf: l => (map[l.code] && map[l.code].user) || '', captionOf: l => { if (l.kind === 'story') return '';
      const miss = CacheService.getScriptCache();
      if (!map[l.code] && !tried[l.code] && timeLeft() && !miss.get('noinfo:' + l.code)) { tried[l.code] = 1;                                       // a portal card's post that was never in a chat: looked up once
        const info = igLookup('https://www.instagram.com/p/' + l.code + '/');
        if (info) { info.caption = String((info.media && info.media.caption) || ''); map[l.code] = info; const row = cacheRow10(l.code, info); csh.getRange(csh.getLastRow() + 1, 1, 1, row.length).setValues([row]); }
        else miss.put('noinfo:' + l.code, '1', 21600); }                                                          // did not open: asked again after 6 hours, not every 10 minutes
      return captionFor(csh, map, l.code); } });
  const url = l => l.kind === 'story' ? 'https://www.instagram.com/stories/' + (l.user || l.page) + '/' + l.code + '/' : 'https://www.instagram.com/' + (l.kind === 'reel' ? 'reel' : 'p') + '/' + l.code + '/';
  const deliv = (story, l, t) => (l ? l.kind === 'story' : story) ? 'Story' : l && l.kind === 'reel' ? 'Reel' : /carousel|meme ?dump/i.test(t) ? 'Carousel' : l ? 'Post' : /\breel|video\b/i.test(t) ? 'Reel' : '';
  const rows = res.requests.map(q => ({ requestTs: q.t, request: WA.fmt(q.t), post: q.link ? WA.fmt(q.link.lt) : '', page: q.page, campaign: q.campaign, deliverable: deliv(q.story, q.link, q.text), live: q.link ? url(q.link) : '', status: q.status, from: q.from, passed: q.passed, group: g,
    key: q.key, why: q.link ? (q.how === 'Reply to the request' ? 'live link is a reply to the request' : q.how === 'Portal + caption' ? 'link taken from the portal card' : 'live link matched: ' + q.how.toLowerCase()) + (q.sure ? '' : ' (not certain – Claude to check)') : q.status === 'Pending' ? 'no live link yet' : q.status.toLowerCase(),
    sure: q.sure, weak: q.link && !q.sure, matchedBy: q.link ? q.how : 'No link yet', notes: q.notes.join('; '), old: q.old.map(url).join('\n'), sourceHint: q.portal ? 'Portal + WhatsApp' : '', text: (q.msgKeys.map(k => raw[k] || '').join('\n') || q.text).slice(0, 1500), capText: (q.msgKeys.map(k => raw[k] || '').join('\n') || q.text).slice(0, 12000), thread: q.thread }));
  res.left.forEach(l => { if (l.page) rows.push({ requestTs: l.lt, request: '', post: WA.fmt(l.lt), page: l.page, campaign: 'Not named', deliverable: deliv(false, l, ''), live: url(l), status: 'Live', from: '', group: g, key: l.m.key + '|live' + l.code,
    why: 'live link posted by ' + l.by + '; no request it surely belongs to', sure: false, matchedBy: 'No request found', notes: 'No request found for this link yet', old: '', text: String(l.m.text).slice(0, 500), thread: '' }); });
  return rows;
}


// ---------- Instagram lookup (ScrapeCreators) ----------
// For every live post/reel link: real type (Carousel / Reel / Post), real post time and the account it is on.
// Each link is looked up once and kept in the "IG cache" tab, so credits are spent only on new links.
const IG_CACHE_TAB = 'IG cache';
// Instagram look-ups stop ~4.5 min into a run (Google stops scripts at 6 min); the rest continue in the next run.
let RUN_START = Date.now();
let LINK_NAMES = {};
const WA_MEDIA_EXT = 'jpe?g|png|webp|gif|heic|mp4|mov|3gp|m4v|webm|pdf';   // photos, videos, GIFs and PDFs from a WhatsApp export
// file names of the photos/videos in a WhatsApp message – Android "IMG-….jpg (file attached)", iPhone "<attached: ….jpg>"
function waMediaNames(text) {
  const t = String(text || ''), out = [];
  // Android: the file name is the whole line before "(file attached)" – names can have spaces ("Slide 1.jpeg",
  // "Adobe Scan 20 Nov 2026.pdf"); only the last part after a ": " or tab is taken in case text comes before it
  const fa = new RegExp('([^\\n:\\t/\\\\]+?\\.(' + WA_MEDIA_EXT + '))\\s*\\(file attached\\)', 'ig');
  let f; while ((f = fa.exec(t))) out.push(f[1].trim());
  let m; const re = new RegExp('<attached:\\s*([^>]+?\\.(' + WA_MEDIA_EXT + '))\\s*>', 'ig');
  while ((m = re.exec(t))) out.push(m[1].trim());
  return out;
}
let WA_ZIP_MEDIA = null, WA_ZIP_SRC = null, WA_JOB_HID = '';   // images / videos inside an uploaded WhatsApp zip (export with media)   // campaign name per Instagram code, from insight requests ("Campaign name – X Post link – …")
let LINKS_LEFT = 0;   // Instagram links still to check after this run
function timeLeft() { return Date.now() - RUN_START < 270 * 1000; }

// Portal cards already in the dashboard (Requests tab: Source has "Portal" or a Portal card status):
// { code: { name, page, status } }. Read once per run.
let PORTAL_CACHE = null;
// "Portal cards" tab (bot sheet): filled only by the portal check on the user's laptop, one row per link, newest state.
const PORTAL_TAB = 'Portal cards';
const PORTAL_HEADERS = ['Link code', 'Live link', 'Page', 'Campaign name', 'Portal card status', 'Went live (IST)', 'Added on portal (IST)', 'Likes', 'Comments', 'Views', 'Read at (IST)'];
// every Instagram link that is already in our data, any page and any month (dashboard + WhatsApp log)
function knownLinks_(waData) {
  const out = {}, sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 6, last - 1, 2).getValues().forEach(r => r.forEach(x => SLACK2.links(x).forEach(l => { out[l.code] = 1; })));
  (waData || []).forEach(r => SLACK2.links(String(r[4]) + ' ' + String(r[5])).forEach(l => { out[l.code] = 1; }));
  return out;
}
function portalCards() {
  if (PORTAL_CACHE) return PORTAL_CACHE;
  const sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests');
  const out = {};
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 14).getValues().forEach(r => {
    const src = String(r[8] || ''), st = String(r[13] || '').trim();
    if (!/portal/i.test(src) && !st) return;
    const c = SMART.igCode(String(r[5] || ''));
    if (!c) return;
    out[c.code] = { name: String(r[3] || '').trim().replace(/^Not named$/i, ''), page: String(r[2] || '').trim(), status: st, wa: /WhatsApp/i.test(src), sl: /Slack/i.test(src),
      counts: [r[10], r[11], r[12]].some(x => x !== '' && x !== '-' && x !== 0 && x !== 'Hidden') };   // portal numbers already on the dashboard
  });
  // + the cards the portal check has read since the last Claude check (tab "Portal cards" in the bot sheet, if it is there).
  // Approved beats Rejected; a Rejected card alone never gives a link to a request.
  const ps = book_().getSheetByName(PORTAL_TAB);
  if (ps && ps.getLastRow() > 1) ps.getRange(2, 1, ps.getLastRow() - 1, PORTAL_HEADERS.length).getValues().forEach(r => {
    const code = String(r[0] || '').replace(/^'/, '').trim(), st = String(r[4] || '').trim(), old = out[code];
    if (!code || (old && old.status === 'Approved' && st !== 'Approved') || (!old && !/^Approved$/i.test(st))) return;
    out[code] = { name: String(r[3] || '').trim().replace(/^Not named$/i, '') || (old && old.name) || '', page: String(r[2] || '').trim(), status: st, wa: !!(old && old.wa), sl: !!(old && old.sl),
      counts: !!(old && old.counts) || [r[7], r[8], r[9]].some(x => x !== '' && x !== '-' && x !== 0 && x !== 'Hidden') };
  });
  return (PORTAL_CACHE = out);
}

function igCache() {
  const ss = book_();
  let sh = ss.getSheetByName(IG_CACHE_TAB);
  if (!sh) { sh = ss.insertSheet(IG_CACHE_TAB); sh.setFrozenRows(1); }
  sh.getRange(1, 1, 1, 16).setValues([['Code', 'Type', 'Posted at (IST)', 'Account', 'Checked at', 'Posted epoch', 'Likes', 'Comments', 'Views', 'Caption', 'Slides', 'Slide captions', 'Slide text', 'Image fingerprints', 'OCR decision', 'OCR extra check']]);
  const last = sh.getLastRow();
  const map = {}, failed = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 14).getValues().forEach((r, i) => {
    if (r[1] === IG_WAIT) return;                // not known yet: waits for the browser
    // failed earlier – check again, unless Instagram said the post is gone or age-restricted (404 / 403)
    if (!r[3] && /^(Not found|Check failed)/.test(String(r[1])) && !/\((403|404)\)/.test(String(r[1]))) {
      // no needless API calls (user, 25 Dec): asked again only after a day, and 3 times at most
      // a refused key (402 / 429: the API key's own limit is used up) says nothing about the link: it waits a day, but is no try,
      // so the link is not given up after 3 days of a full key (28 Dec 2026: 189 links failed with 402 in one run)
      const f = failed[r[0]] = failed[r[0]] || { n: 0, at: 0, type: '' }; if (!IG_KEY_REFUSED.test(String(r[1]))) f.n++; f.type = String(r[1]); f.at = Math.max(f.at, istEpoch(String(r[4]).replace(/^'/, ''))); return;
    }
    map[r[0]] = { type: r[1], at: String(r[2]).replace(/^'/, ''), user: r[3], epoch: Number(r[5]) || shortcodeTime(r[0]), likes: r[6], comments: r[7], views: r[8], caption: String(r[9] || ''), slideCaps: String(r[11] || ''), slidesN: String(r[10] === undefined ? '' : r[10]), fps: String(r[13] || ''), slideText: String(r[12] || '').replace(/^–$/, ''), textRead: String(r[12] || '') !== '', row: i + 2,
      checked: istEpoch(String(r[4]).replace(/^'/, '')) };
  });
  Object.keys(failed).forEach(c => { const f = failed[c]; if (IG_API_PAUSED && IG_KEY_REFUSED.test(f.type)) return;   // refused key: with the API paused the browser opens it, no waiting
    if (!map[c] && (f.n >= 3 || Date.now() / 1000 - f.at < 86400))
    map[c] = { type: f.type, at: '', user: '', epoch: shortcodeTime(c), likes: '', comments: '', views: '', caption: '', slideCaps: '', slidesN: '0', checked: f.at }; });
  return { sh, map };
}

// 'dd-MM-yyyy h:mm a' (IST) → unix seconds; 0 if unreadable
// A post's live time is hidden in its link code (like a story id): code → media id → ((id >> 23) + 1314220021721) ms.
// Free backup when the Instagram lookup fails or the post was deleted.
function shortcodeTime(code) {
  try {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let id = BigInt(0);
    for (const ch of String(code).slice(0, 11)) { const v = A.indexOf(ch); if (v < 0) return 0; id = id * BigInt(64) + BigInt(v); }
    const t = Math.floor((Number(id >> BigInt(23)) + 1314220021721) / 1000);
    return t > 1.5e9 && t < 2.2e9 ? t : 0;
  } catch (e) { return 0; }
}

function istEpoch(s) {
  const m = String(s || '').match(/^(\d\d)-(\d\d)-(\d{4}) (\d{1,2}):(\d\d) ?([AP]M)$/i);
  if (!m) return 0;
  let h = Number(m[4]) % 12; if (/pm/i.test(m[6])) h += 12;
  return Date.UTC(+m[3], +m[2] - 1, +m[1], h, +m[5]) / 1000 - 19800;
}

function cacheRow(code, info) {
  return [code, info.type, "'" + info.at, info.user, "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a'), info.epoch || '',
    info.likes === undefined ? '' : info.likes, info.comments === undefined ? '' : info.comments, info.views === undefined ? '' : info.views];
}

// a new IG cache row with the post caption too (col J) – used to check a request's brand against the post
// LINK TABLE (IG cache): every live link with page, type, post time + caption (J), slide count (K), slide captions (L).
// Comes free with the one lookup the bot already makes per link.
function slideCapsOf(info) { const sl = (info && info.media && info.media.slides) || []; return sl.map((x, i) => x.caption ? 'slide ' + (i + 1) + ': ' + x.caption : '').filter(String).join(' | ').slice(0, 4000); }
function saveLinkImages(code, info) {
  try { if (info && info.user && PAGE_USERS.indexOf(info.user) >= 0 && timeLeft()) MEDIA.saveImages(code, info); } catch (e) { problem_('save images ' + code, e); }
}
function cacheRow10(code, info) { saveLinkImages(code, info); const m = info && info.media; return cacheRow(code, info).concat([String((m && m.caption) || '').slice(0, 2000), m && m.slides ? m.slides.length : '', slideCapsOf(info)]); }

// The caption of a post, for brand checks when two asks could fit one link. Read from the IG cache, only what the first look-up saved: a known link is never looked up again for its caption (user: the API is not used again for the same links)
function captionFor(sh, map, code) { return (map[code] && map[code].caption) || ''; }
// caption + every slide's own caption of a link (no OCR)
function linkText(sh, map, code) { const cap = captionFor(sh, map, code); const i = map[code] || {}; return (cap + ' ' + (i.slideCaps || '')).trim(); }

// Every answer is saved the moment it comes, never "at the end of the run": one failed save once threw the answers of a whole run away,
// and the next run asked (and paid) for the same links again, all day long (23 to 28 Dec 2026: 10,000 credits).
function saveIgRow_(sh, row) {
  const l = LockService.getScriptLock(), had = l.hasLock(), got = had || l.tryLock(20000);   // two runs at once must not write into the same row
  try { const n = sh.getLastRow() + 1; sh.getRange(n, 1, 1, row.length).setValues([row]); SpreadsheetApp.flush(); return n; } finally { if (got && !had) l.releaseLock(); }
}
// Safety stop: a normal day needs 10 to 30 look-ups, a big backfill a few hundred.
const IG_DAILY_MAX = 200;   // user, 28 Dec 2026 (before: 500)
function igDayFull_() {
  try { const p = PropertiesService.getScriptProperties(), d = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
    if ((JSON.parse(p.getProperty('IG_CALLS') || '{}')[d] || 0) < IG_DAILY_MAX) return false;
    if (p.getProperty('IG_FULL_WARNED') !== d) { p.setProperty('IG_FULL_WARNED', d); slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: The bot stopped looking up Instagram links for today: ' + IG_DAILY_MAX + ' look-ups are its own daily limit, so a mistake can never use up the credits. The other links follow tomorrow.' }); }
    return true; } catch (e) { problem_('read the daily API limit (no call was made)', e); return true; }
}
// true = counted. A call that cannot be counted is not made.
function countIgCall_() {
  try { return withLock_(() => { const p = PropertiesService.getScriptProperties(), d = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
    const c = JSON.parse(p.getProperty('IG_CALLS') || '{}'); c[d] = (c[d] || 0) + 1; Object.keys(c).sort().slice(0, -60).forEach(k => delete c[k]); p.setProperty('IG_CALLS', JSON.stringify(c)); return true; }); } catch (e) { problem_('count the API calls (no call was made)', e); return false; }
}
// ScrapeCreators refused the key itself (402 = the key's credit limit is used up, 429 = too many calls). The account balance can still be
// high (the key has its own limit), so the daily low-credit warning does not see it: the user is told once a day from here.
const IG_KEY_REFUSED = /^Check failed \((402|429)\)/;
function igKeyRefused_(code, body) {
  try { const p = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
    if (p.getProperty('IG_KEY_WARNED') === today) return; p.setProperty('IG_KEY_WARNED', today);
    const lim = /api_key_credit_limit"?\s*:\s*(\d+)/.exec(String(body || ''));
    slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: ScrapeCreators refuses the bot\'s API key (' + code + ')' + (lim ? ': the key\'s own limit of ' + lim[1] + ' credits is used up' : '') +
      '. Until it is raised (or a new key is set) the bot cannot tell which page a link belongs to. Raise the key limit at app.scrapecreators.com; the links are looked up again by themselves.' });
  } catch (e) { problem_('key refused', e); }
}
// PAUSED (user, 28 Dec 2026): the bot makes no paid call at all. A link it does not know is written into the tab "IG cache" as
// "Waiting: open in browser"; the portal check opens it on Instagram and fills the row in. To switch the API on again: false.
const IG_API_PAUSED = true, IG_WAIT = 'Waiting: open in browser', IG_WAIT_FROM = Date.UTC(2026, 9, 31, 18, 30) / 1000;   // posts from 1 Nov 2026
let IG_WAITING = null, IG_WAIT_SH = null;
function noteWaiting_(url) {
  const c = SMART.igCode(url), t = c && c.kind !== 'story' ? shortcodeTime(c.code) : 0; if (!t || t < IG_WAIT_FROM) return;
  if (!IG_WAITING) { const sh = IG_WAIT_SH = igCache().sh, n = sh.getLastRow() - 1; IG_WAITING = {}; if (n > 0) sh.getRange(2, 1, n, 4).getValues().forEach(r => { if (r[1] === IG_WAIT || r[3] || /\((403|404)\)/.test(String(r[1]))) IG_WAITING[r[0]] = 1; }); }   // listed already, known, or removed from Instagram
  if (IG_WAITING[c.code]) return; IG_WAITING[c.code] = 1;
  saveIgRow_(IG_WAIT_SH, [c.code, IG_WAIT, '', '', "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a')]);
}
function igLookup(url) {
  if (IG_API_PAUSED) { try { noteWaiting_(url); } catch (e) { problem_('note a waiting link', e); } return null; }
  if (igDayFull_() || !countIgCall_()) return null;
  let res;   // one failed lookup must not stop the caption check of all the other links
  try { res = UrlFetchApp.fetch('https://api.scrapecreators.com/v1/instagram/post?url=' + encodeURIComponent(url), { headers: { 'x-api-key': CONFIG.SCRAPE_KEY }, muteHttpExceptions: true }); }
  catch (e) { return { type: 'Check failed: ' + String(e.message || e).slice(0, 120), at: '', user: '', retry: true }; }
  const code = res.getResponseCode();
  const body = res.getContentText();
  if (code === 402 || code === 429) igKeyRefused_(code, body);
  if (code !== 200) return { type: 'Check failed (' + code + '): ' + body.slice(0, 150), at: '', user: '', retry: true };
  let j; try { j = JSON.parse(body); } catch (e) { return { type: 'Check failed: ' + body.slice(0, 150), at: '', user: '', retry: true }; }
  // The answer can come in a few shapes; take the first one that has the post.
  const d = j.data || j;
  const m = d.xdt_shortcode_media || d.shortcode_media || (d.items && d.items[0]) || (j.items && j.items[0]) || (d.graphql && d.graphql.shortcode_media) || null;
  if (!m) return { type: 'Not found: ' + body.slice(0, 150), at: '', user: '', retry: !/not.?found|private|deleted/i.test(body) };
  const kids = (m.edge_sidecar_to_children && m.edge_sidecar_to_children.edges) || m.carousel_media;
  const isVideo = m.is_video || m.video_url || m.product_type === 'clips' || m.media_type === 2 || (m.video_versions && m.video_versions.length);
  const type = (kids && kids.length) || m.media_type === 8 ? 'Carousel' : (isVideo ? 'Reel' : 'Post');
  const ts = m.taken_at_timestamp || m.taken_at || 0;
  const at = ts ? Utilities.formatDate(new Date(ts * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a') : '';
  let user = (m.owner && m.owner.username) || (m.user && m.user.username) || '';
  // collab post: the brand can be the owner with our page as a collaborator → it is our page's post
  const collabs = [].concat(m.coauthor_producers || [], m.invited_coauthor_producers || []).map(x => x && (x.username || (x.user && x.user.username))).filter(Boolean);
  if (PAGE_USERS.indexOf(user) < 0) { const ours = collabs.filter(u => PAGE_USERS.indexOf(u) >= 0)[0]; if (ours) user = ours; }
  // counts at the time of the check; '-' = Instagram hides it / not available (so it is not asked for again)
  const num = (...v) => { for (let i = 0; i < v.length; i++) if (typeof v[i] === 'number' && v[i] >= 0) return v[i]; return '-'; };
  const cnt = x => (x && typeof x === 'object') ? x.count : x;
  const likes = num(cnt(m.edge_media_preview_like), cnt(m.edge_liked_by), m.like_count);
  const comments = num(cnt(m.edge_media_to_parent_comment), cnt(m.edge_media_to_comment), m.comment_count);
  let views = isVideo ? num(m.video_play_count, m.video_view_count, m.play_count, m.view_count) : '-';
  // counts are kept only once the post is 7 days old (final numbers); younger posts get them on a later run
  // caption, and every slide's image + its own caption (Instagram allows a caption per slide since June 2026)
  const capOf = x => { if (!x) return ''; if (typeof x.caption === 'string') return x.caption; if (x.caption && x.caption.text) return x.caption.text;
    const e = x.edge_media_to_caption && x.edge_media_to_caption.edges; return e && e[0] && e[0].node ? e[0].node.text || '' : (x.carousel_caption || x.slide_caption || ''); };
  const imgOf = x => x.display_url || x.thumbnail_src || (x.image_versions2 && x.image_versions2.candidates && x.image_versions2.candidates[0] && x.image_versions2.candidates[0].url) || '';
  const list = kids && kids.length ? kids.map(k => k.node || k) : [m];
  const slides = list.map(k => ({ img: imgOf(k), caption: kids && kids.length ? capOf(k) : '', alt: k.accessibility_caption || '' }));
  const media = { caption: capOf(m), slides: slides };
  if (ts && Date.now() / 1000 - ts < 7 * 86400) return { type, at, user, epoch: ts, likes: '', comments: '', views: '', media };
  return { type, at, user, epoch: ts, likes, comments, views, media };
}

function enrichFromInstagram(requests) {
  if (!CONFIG.SCRAPE_KEY || /PASTE_/.test(CONFIG.SCRAPE_KEY)) return;
  const { sh, map } = igCache();
  const add = [];
  let calls = 0, moreSlack = false;
  requests.forEach(o => {
    const c = SMART.igCode(o.live || '');
    if (!c || c.kind === 'story') return;
    let info = map[c.code];
    // counts are taken once the post is 7 days old: re-check once when the last check was before day 7
    // (only posts from December 2026 on; older months are left as they are)
    const nowS = Date.now() / 1000;
    const portalHas = (() => { try { const pc = portalCards()[c.code]; return !!(pc && pc.counts); } catch (e) { return false; } })();   // portal card already has the numbers → no day-7 recheck
    const stale = !portalHas && info && info.user && !/\(40[34]\)/.test(String(info.type)) && info.epoch >= 1796063400 &&
      nowS - info.epoch >= 7 * 86400 && nowS - (info.checked || 0) >= 86400 && (info.likes === '' || ((info.checked || 0) < info.epoch + 7 * 86400 && info.likes !== '-'));
    if ((!info || stale) && !timeLeft()) { moreSlack = true; LINKS_LEFT++; }
    if ((!info || stale) && timeLeft()) {
      calls++;
      const fresh = igLookup(c.url);
      if (!info) { info = fresh; if (info) { map[c.code] = info; info.row = saveIgRow_(sh, cacheRow10(c.code, info)); info.checked = nowS; } }
      else if (fresh && !fresh.user) {   // no answer: the try is saved too, so it is not asked again in the next run
        info.checked = nowS; if (info.row) sh.getRange(info.row, 5).setValue("'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a'));
        if (/\(40[34]\)|^Not found/.test(String(fresh.type))) { info.likes = info.comments = info.views = '-'; if (info.row) sh.getRange(info.row, 7, 1, 3).setValues([['-', '-', '-']]); } }
      else if (fresh) { fresh.checked = nowS; fresh.row = info.row; map[c.code] = info = fresh; sh.getRange(info.row, 1, 1, 9).setValues([cacheRow(c.code, fresh)]); }
      if (!IG_API_PAUSED) Utilities.sleep(300);
    }
    if (!info || !info.user) { if (info) o.why += '; Instagram check: ' + String(info.type).slice(0, 80); return; }
    o.deliverable = info.type;
    o.likes = info.likes; o.comments = info.comments; o.views = info.views;
    if (info.at) o.post = info.at;
    o.why += '; type + post time from Instagram';
    const pages = String(o.page || '').split(/\s*\/\s*/);
    if (info.user && (!pages.includes(info.user) || pages.length > 1)) {
      if (PAGE_USERS.includes(info.user)) {
        // Live on one of our pages: Instagram is right, so the page is corrected to where it actually went live.
        if (!pages.includes(info.user)) o.why += '; page set to ' + info.user + ' from Instagram (Slack said ' + (o.page || 'nothing') + ')';
        else o.why += '; page ' + info.user + ' (from the live link)';
        o.page = info.user;
      } else {
        o.why += '; ⚠ live on @' + info.user + ' (not one of our pages)';
      }
    }
  });
  if (moreSlack) continueLater_();
}

// ===================== TRACKER WORDS (what the tracker has learned) =====================
// One tab, read on every run. Rows:
//   team          – a person on the page team (their messages are never requests)
//   request       – a phrase that means "this is a campaign request"
//   not a request – a phrase that means "this is not a request" (approvals, "please brief here", edits, chasers…)
//   example       – a past mistake + the right answer (Gemini reads these, so it doesn't repeat the mistake)
//   check         – Gemini's / Claude's answer for one message (Text = the message key, Answer = JSON)
// Status: blank / OK = in use · New (Gemini) = rule Gemini suggested, in use until Claude rejects it · Rejected = ignored.
// Claude's daily check approves / rejects Gemini's rules and adds "check" rows (Added by "Claude") for its own corrections.
const WORDS_TAB = 'Tracker words';
const WORDS_HEADERS = ['Type', 'Text / message key', 'Answer', 'Why', 'Added by', 'Status', 'Added on'];
const WORDS_SEED = [
  ['team', 'Shivalika Talukdar'], ['team', 'Ritik Sahu'], ['team', 'Chanchal Sarda'], ['team', 'aryan naman yadav'],
  ['team', 'Kratika'], ['team', 'Aaditya'], ['team', 'Ayush'], ['team', 'Chanda Kumari'],
  ['request', 'kar dena na live'], ['request', 'kar do live'], ['request', 'live kar do'], ['request', 'take it live'],
  ['request', 'take this live'], ['request', 'please take it live'], ['request', 'live in your next meme dump'],
  ['request', 'reshare this in story'], ['request', 'this is approved, please take it live'],
  ['not a request', 'please brief here'], ['not a request', 'brief here'], ['not a request', 'will be your poc'],
  ['not a request', 'pls check'], ['not a request', 'which one is good'], ['not a request', 'which one is approved'],
  ['not a request', 'lmk which'], ['not a request', 'is gtg'], ['not a request', 'this one is gtg'],
  ['not a request', 'remove the comment'], ['not a request', 'asked to remove'], ['not a request', 'use this music'],
  ['not a request', 'try keeping in first slide'], ['not a request', 'not live yet'], ['not a request', "didn't get the ping"],
  ['not a request', 'campaign and engagement metrics'], ['not a request', 'live link pl'], ['not a request', 'link bhej'],
  ['not a request', 'send the live link'], ['not a request', 'share the live link'], ['not a request', 'second pe daal'],
];

function wordsSheet() {
  const ss = book_();
  let sh = ss.getSheetByName(WORDS_TAB);
  if (!sh) {
    sh = ss.insertSheet(WORDS_TAB);
    sh.getRange(1, 1, 1, WORDS_HEADERS.length).setValues([WORDS_HEADERS]);
    sh.setFrozenRows(1);
    const today = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy');
    const rows = WORDS_SEED.map(x => [x[0], x[1], '', 'from the 21 Dec 2026 review of December', 'Claude', 'OK', today]);
    sh.getRange(2, 1, rows.length, WORDS_HEADERS.length).setValues(rows);
  }
  return sh;
}

function readWords() {
  const out = { team: [], req: [], not: [], examples: [], checks: {}, rules: {} };
  let sh;
  try { sh = wordsSheet(); } catch (e) { return out; }
  const last = sh.getLastRow();
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, WORDS_HEADERS.length).getValues().forEach(r => {
    const type = String(r[0]).trim().toLowerCase(), text = String(r[1]).trim(), status = String(r[5]);
    if (!text || /rejected/i.test(status)) return;
    if (type === 'team') out.team.push(text);
    else if (type === 'request') { out.req.push(text); out.rules[text.toLowerCase()] = 1; }
    else if (type === 'not a request') { out.not.push(text); out.rules[text.toLowerCase()] = 1; }
    else if (type === 'example') out.examples.push({ text: text, answer: String(r[2]), why: String(r[3]) });
    else if (type === 'check') {
      let a = null; try { a = JSON.parse(String(r[2])); } catch (e) {}
      if (!a) return;
      const by = /claude/i.test(String(r[4]) + ' ' + status) ? 'Claude' : 'Gemini';
      const prev = out.checks[text];
      if (!prev || by === 'Claude' || prev.by !== 'Claude') out.checks[text] = { answer: a, by: by };
    }
  });
  return out;
}

// ---------- instagram.com/share/… links ----------
// A share link hides which post it is. Opened once (no login) to find the real link, then kept in "IG cache" as share:<id>.
const SHARE_RE = /https?:\/\/(?:www\.)?instagram\.com\/share\/(?:[a-z]+\/)?([A-Za-z0-9_-]+)\/?[^\s|>]*/g;
function applyShares(text, map) {
  return String(text || '').replace(SHARE_RE, (u, id) => (map && map[id]) || u);
}
function resolveShares(texts) {
  const ids = {};
  texts.forEach(t => String(t || '').replace(SHARE_RE, (u, id) => { ids[id] = 1; return u; }));
  const { sh, map } = igCache();
  const out = {}, add = [];
  let tried = 0;
  const now = Date.now() / 1000, stamp = () => "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  Object.keys(ids).forEach(id => {
    const hit = map['share:' + id];
    if (hit) {
      const m = /→\s*(https?:\/\/\S+)/.exec(String(hit.type));
      if (m) { out[id] = m[1]; return; }
      // could not be opened before: try again after 12 h, 3 times in all
      const n = Number((/try (\d)/.exec(String(hit.type)) || [])[1] || 1);
      if (n >= 3 || now - (hit.checked || 0) < 12 * 3600 || !timeLeft() || tried >= 15) return;
      tried++;
      const again = resolveShare('https://www.instagram.com/share/' + id + '/');
      sh.getRange(hit.row, 1, 1, 9).setValues([['share:' + id, again ? '→ ' + again : 'Share failed (try ' + (n + 1) + ')', '', '', stamp(), '', '', '', '']]);
      if (again) out[id] = again;
      return;
    }
    if (!timeLeft() || tried >= 15) return;
    tried++;
    const real = resolveShare('https://www.instagram.com/share/' + id + '/');
    add.push(['share:' + id, real ? '→ ' + real : 'Share failed (try 1)', '', '', stamp(), '', '', '', '']);
    if (real) out[id] = real;
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 9).setValues(add);
  return out;
}
function resolveShare(url) {
  const ok = u => /instagram\.com\/(?:[^\/]+\/)?(p|reel|tv)\/[A-Za-z0-9_-]+|instagram\.com\/stories\/[^\/]+\/\d+/.test(u || '');
  let u = url;
  for (let i = 0; i < 4; i++) {          // follow the redirects ourselves, without logging in
    let res;
    try { res = UrlFetchApp.fetch(u, { followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }); } catch (e) { break; }
    const h = res.getHeaders();
    const loc = h.Location || h.location;
    if (!loc) break;
    u = /^https?:/.test(loc) ? loc : 'https://www.instagram.com' + loc;
    if (ok(u)) return u.split('?')[0];
  }
  // fallback: ScrapeCreators reads the share link and tells us the post code
  if (CONFIG.SCRAPE_KEY && !/PASTE_/.test(CONFIG.SCRAPE_KEY) && !IG_API_PAUSED && !igDayFull_() && countIgCall_()) {
    try {
      const r = UrlFetchApp.fetch('https://api.scrapecreators.com/v1/instagram/post?url=' + encodeURIComponent(url), { headers: { 'x-api-key': CONFIG.SCRAPE_KEY }, muteHttpExceptions: true });
      if (r.getResponseCode() === 200) {
        const j = JSON.parse(r.getContentText()); const d = j.data || j;
        const m = d.xdt_shortcode_media || d.shortcode_media || (d.items && d.items[0]) || (j.items && j.items[0]) || null;
        const code = m && (m.shortcode || m.code);
        if (code) return 'https://www.instagram.com/p/' + code + '/';
      }
    } catch (e) {}
  }
  return '';
}

// Look up (once) every linked post, however old (user, 25 Dec: no date limit – every fetched month makes requests), so the tracker knows which page each live link is on.
function prefetchOwners(rows) {
  if (!CONFIG.SCRAPE_KEY || /PASTE_/.test(CONFIG.SCRAPE_KEY)) return;
  const { map } = igCache();
  const codes = {};
  rows.forEach(r => {
    String(r[5] + '\n' + r[6]).replace(/https?:\/\/(?:www\.)?instagram\.com\/[^\s|>]+/g, u => { const c = SMART.igCode(u); if (c && c.kind !== 'story' && !map[c.code]) codes[c.code] = c.url; return u; });
  });
  let n = 0; const { sh } = igCache();
  Object.keys(codes).forEach(code => {
    if (!timeLeft() || n >= 40) { LINKS_LEFT++; return; }
    const info = igLookup(codes[code]);
    if (info) { saveIgRow_(sh, cacheRow10(code, info)); n++; }
    if (!IG_API_PAUSED) Utilities.sleep(300);
  });
  if (LINKS_LEFT) continueLater_();
}

// ===================== GEMINI CHECK =====================
// The rules mark each draft row "sure" or "unsure". Only unsure rows (and skipped messages that might be requests)
// go to Gemini, newest first, at most 8 per run and CONFIG.GEMINI_DAILY per day. Each answer is saved in
// "Tracker words" (type check) so a message is never sent twice. When Gemini sees a clear phrase, it also
// suggests a rule; the rule is used straight away, so next time the tracker is sure on its own and Gemini isn't needed.
var LEARN = (function () {
  var PER_RUN = 20, DAYS_BACK = 4;
  var BATCH = 12, BATCH_HOURS = 2, MAX_BATCHES = 4;   // up to 12 items per AI call, at most every 2 h (sooner if 12 are waiting), 4 calls per run

  function okKey(k) { return k && !/PASTE_/.test(k); }
  function haveKey() { return okKey(CONFIG.GEMINI_KEY) || okKey(CONFIG.NVIDIA_KEY); }
  function usage() {
    var p = PropertiesService.getScriptProperties();
    var day = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');   // Google's free limit resets at midnight Pacific
    var u = {}; try { u = JSON.parse(p.getProperty('GEMINI_USE') || '{}'); } catch (e) {}
    if (u.day !== day) u = { day: day, n: 0 };
    return u;
  }
  function saveUsage(u) { PropertiesService.getScriptProperties().setProperty('GEMINI_USE', JSON.stringify(u)); }

  // Gemini only (user's choice, 23 Dec 2026): the 3 Flash models only (20 a day each); past that, rows wait for Claude ("Needs check").
  // Free models, best first. Each has its own limits (AI Studio → Rate limit): rpm = per minute, rpd = per day.
  // Failed tries count towards the limit too, so a busy model is not retried – the next model is used.
  var MODEL_LIST = [
    { id: 'gemini-3.8-flash', rpm: 5, rpd: 20 },
    { id: 'gemini-3.6-flash', rpm: 5, rpd: 20 },
    { id: 'gemini-3-flash', rpm: 5, rpd: 20 },
  ];
  var lastCall = {};
  function dayState() {
    var p = PropertiesService.getScriptProperties();
    var day = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');   // Google's limits reset at midnight Pacific
    var st = {}; try { st = JSON.parse(p.getProperty('GEMINI_MODELS') || '{}'); } catch (e) {}
    if (st.day !== day) st = { day: day, used: {}, out: {}, gone: {} };
    return st;
  }
  // the JSON object in a model's reply (some models add thinking or ``` fences around it)
  function parseJson(txt) {
    var t = String(txt || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(json)?/g, '');
    try { return JSON.parse(t.trim()); } catch (e) {}
    var m = t.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }
  // a model that answered with a list (one answer per page) → take the answer for this row's page
  function pickOne(a, page) {
    if (!a || typeof a.is_request === 'boolean') return a;
    var vals = Object.keys(a).filter(function (k) { return /^\d+$/.test(k); }).map(function (k) { return a[k]; }).filter(function (x) { return x && typeof x.is_request === 'boolean'; });
    var hit = vals.filter(function (x) { return x.page === page; })[0] || (vals.length === 1 ? vals[0] : null);
    if (hit) hit._model = a._model;
    return hit || a;
  }
  function saveDay(st) { PropertiesService.getScriptProperties().setProperty('GEMINI_MODELS', JSON.stringify(st)); }

  function ask(prompt, avoid) {
    var st = dayState(), busy = '';
    try {
      for (var i = 0; i < MODEL_LIST.length; i++) {
        var m = MODEL_LIST[i];
        if (avoid && avoid.indexOf(m.id) >= 0) continue;                                  // second opinion: a different model
        if (m.nv && !okKey(CONFIG.NVIDIA_KEY)) continue;
        if (!m.nv && !m.cf && !okKey(CONFIG.GEMINI_KEY)) continue;
        if (st.out[m.id] || st.gone[m.id] || (st.used[m.id] || 0) >= m.rpd) continue;   // used up today / not available
        // stay under the per-minute limit (+1 s spare)
        var gap = Math.ceil(60000 / m.rpm) + 1000, wait = (lastCall[m.id] || 0) + gap - Date.now();
        if (wait > 0) Utilities.sleep(wait);
        lastCall[m.id] = Date.now();
        st.used[m.id] = (st.used[m.id] || 0) + 1;
        var res, code, body;
        if (m.nv) {
          st.pause = st.pause || {};
          if ((st.pause[m.id] || 0) > Date.now()) { st.used[m.id]--; continue; }      // slow / failed recently: skip it for a while
          res = UrlFetchApp.fetch(CONFIG.WORKER_URL + '/ai', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
            payload: JSON.stringify({ secret: CONFIG.SHARED_SECRET, model: 'nv:' + m.nv, nvkey: CONFIG.NVIDIA_KEY, prompt: prompt }) });
          code = res.getResponseCode(); body = res.getContentText();
          if (code === 401 || code === 404) { st.gone[m.id] = 1; continue; }          // bad key / model removed / bot not updated yet
          if (code === 429) { st.out[m.id] = 1; continue; }
          if (code !== 200) { st.pause[m.id] = Date.now() + 60 * 60 * 1000; busy = m.id + ' busy'; continue; }   // slow: skip Kimi for 1 hour
          var nj = {}; try { nj = JSON.parse(body); } catch (e) {}
          var nout = parseJson(nj.text);
          if (nout) nout._model = m.id;
          return nout;
        }
        if (m.cf) {
          res = UrlFetchApp.fetch(CONFIG.WORKER_URL + '/ai', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
            payload: JSON.stringify({ secret: CONFIG.SHARED_SECRET, model: m.cf, prompt: prompt }) });
          code = res.getResponseCode(); body = res.getContentText();
        } else {
          // Google's exact model name can carry "-preview" / "-latest": try the variants once, remember the one that works
          st.idOf = st.idOf || {};
          var names = st.idOf[m.id] ? [st.idOf[m.id]] : [m.id, m.id + '-preview', m.id + '-latest'];
          for (var v = 0; v < names.length; v++) {
            try { res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + names[v] + ':generateContent?key=' + encodeURIComponent(CONFIG.GEMINI_KEY), {
              method: 'post', contentType: 'application/json', muteHttpExceptions: true,
              payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
            }); } catch (e) { res = null; break; }                                       // no answer in time: the next model is asked
            code = res.getResponseCode(); body = res.getContentText();
            if (!(code === 404 || (code === 400 && /not found|not supported|invalid model/i.test(body)))) { st.idOf[m.id] = names[v]; break; }
          }
          if (!res) { busy = m.id + ' did not answer in time'; continue; }
        }
        if (m.cf) {
          if (code === 401 || code === 404) { st.gone[m.id] = 1; continue; }            // bot not updated yet / secret mismatch
          if (code === 429) { st.out[m.id] = 1; continue; }                             // Cloudflare's free daily allowance used up
          if (code !== 200) { busy = m.id + ' busy'; continue; }
          var cj = {}; try { cj = JSON.parse(body); } catch (e) {}
          var cout = parseJson(cj.text);
          if (cout) cout._model = m.id;
          return cout;
        }
        if (code === 404 || (code === 400 && /not found|not supported|invalid model/i.test(body))) { st.gone[m.id] = 1; st.used[m.id]--; continue; }   // name not available
        if (code === 429) { if (/per.?day|PerDay|daily/i.test(body)) st.out[m.id] = 1; else busy = m.id + ' per-minute limit'; continue; }
        if (code === 503 || code === 500) { busy = m.id + ' busy'; continue; }
        if (code !== 200) throw new Error('Gemini ' + code + ' (' + m.id + '): ' + body.slice(0, 200));
        var j = JSON.parse(body);
        var txt = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts.map(function (x) { return x.text || ''; }).join('');
        var out = parseJson(txt);
        if (out) out._model = m.id;
        return out;
      }
    } finally { saveDay(st); }
    if (!busy) return { limit: true };          // every model's free daily quota used up
    throw new Error('Gemini busy (' + busy + ') – try again later');
  }

  function prompt(item, words) {
    var ex = words.examples.slice(-30).map(function (e) { return '- Message: ' + e.text.slice(0, 300) + '\n  Right answer: ' + e.answer + (e.why ? ' (' + e.why + ')' : ''); }).join('\n');
    return [
      'You check campaign requests for a group of Indian meme Instagram pages ("DP pages"). Simple rules made a first draft; you decide like a careful person on the campaign team. Reply in JSON only.',
      'Our pages (Instagram usernames): ' + PAGE_USERS.join(', ') + '.',
      'The Slack channel or WhatsApp group decides the page when no page is named. The Fresh Indian Memes channel covers freshindianmemes, sarcaxmind, tandoorimemes and totalchutzpa. A page-specific group (e.g. "The Indian Memes Internal") = that page.',
      'A REQUEST is an ask to post / take live / reshare on one of our pages: a brief, an asset or creative to go live, "take it live", "kar dena live", a story or extra post asked inside a thread. Every page and every story ask is its own request. A clear ask is a request even if it never went live.',
      'NOT a request: approving a draft ("this one is gtg", "which one is approved"), "please check", "please brief here / X will be your POC" intros, edits to a post already live (move slide, change caption, tag someone, remove something, use this music), chasing a live link ("live link pls"), insight requests, status updates ("not live yet"), the page team talking, a WhatsApp message about a Slack campaign (that is an insight request), a request moved to another channel ("share this in the FIM channel").',
      'Never change facts you are not asked about: the live link, which page a link belongs to and the post time come from Instagram.',
      (function () { var rb = rulebook(); return rb ? 'THE RULEBOOK (follow it; it wins over anything above):\n' + rb : ''; })(),
      ex ? 'Past mistakes and their right answers (learn from these):\n' + ex : '',
      'Message to check:\n' + JSON.stringify(item, null, 1),
      'Answer ONLY for this one row and its page (page_by_channel / draft.page), as ONE JSON object – never a list, even if the message names several pages.',
      'Answer with exactly this JSON: {"is_request": true or false, "page": "<instagram username of our page, or empty>", "campaign": "<brand / campaign name, or empty>", "deliverable": "Post|Reel|Carousel|Story|", "status": "Pending|Live|On hold|Cancelled|Rejected by client|", "reason": "<one short sentence>", "rule": {"type": "request|not a request|", "phrase": "<2-6 words copied exactly from the message that show the answer, so simple rules can learn it; empty if no clear phrase>"}}',
    ].filter(String).join('\n\n');
  }

  // One call for many items: same instructions as prompt(), answers come back by id.
  function batchPrompt(items, words) {
    var one = prompt({ note: 'see the list below' }, words).split('\n\nMessage to check:')[0];
    return [one,
      'Messages to check (' + items.length + '), each with an "id":\n' + JSON.stringify(items, null, 1),
      'Answer for EVERY id, each only for its own row and page. Reply with exactly this JSON: {"answers": [{"id": 1, "is_request": true or false, "page": "<instagram username of our page, or empty>", "campaign": "<brand / campaign name, or empty>", "deliverable": "Post|Reel|Carousel|Story|", "status": "Pending|Live|On hold|Cancelled|Rejected by client|", "reason": "<one short sentence>", "rule": {"type": "request|not a request|", "phrase": "<2-6 words copied exactly from the message, or empty>"}}]}',
    ].join('\n\n');
  }

  function itemOf(o, isRow) {
    return {
      source: o.source || (String(o.key).indexOf('WA|') === 0 ? 'WhatsApp' : 'Slack'),
      channel_or_group: o.group || (o.slack ? 'Slack channel of page ' + o.page : ''),
      page_by_channel: o.page, from: o.from, time: o.request || o.post,
      message: String(o.text || '').slice(0, 1500), thread_replies: String(o.thread || '').slice(0, 2500), files: o.files || '',
      draft: isRow ? { is_request: true, page: o.page, campaign: o.campaign, deliverable: o.deliverable, status: o.status, live_link: o.live || '', why: o.why }
        : { is_request: false, why: 'rules skipped it: ' + o.why },
    };
  }

  // Rules said "request" (this row exists). AI agrees → "Rules + AI agree"; AI says no → the row stays (a missing request is worse
  // than an extra one) and is marked "Disagree – Claude decides". Only Claude can turn a row into "Not a request".
  function apply(o, a, by) {
    if (!a) return;
    var claude = by === 'Claude';
    var why = (claude ? 'Claude: ' : 'AI: ') + String(a.reason || '').slice(0, 120);
    if (a.is_request === false && claude) { o.status = 'Not a request'; o.why += '; ' + why; o.checked = 'Claude'; return; }
    if (a.is_request === false) { o.why += '; ' + why + (o.live ? ' (kept: it has a live link)' : ' (kept: rules said request)'); o.checked = o.live ? 'Rules + live link' : 'Disagree – Claude decides'; return; }
    if (a.campaign && (!o.campaign || o.campaign === 'Not named' || by === 'Claude')) o.campaign = String(a.campaign).slice(0, 80);
    if (!o.live && a.page && PAGE_USERS.indexOf(a.page) >= 0) o.page = a.page;
    if (!o.live && a.deliverable) o.deliverable = a.deliverable;
    if (!o.live && /^(Pending|On hold|Cancelled|Rejected by client)$/.test(a.status || '')) o.status = a.status;
    o.why += '; ' + why; o.checked = claude ? 'Claude' : 'Rules + AI agree';
  }
  function rowFrom(c, a, by) {
    return { requestTs: c.requestTs, request: c.request, post: '', page: (a.page && PAGE_USERS.indexOf(a.page) >= 0) ? a.page : c.page,
      campaign: a.campaign || 'Not named', deliverable: a.deliverable || '', live: '', status: /^(On hold|Cancelled|Rejected by client)$/.test(a.status || '') ? a.status : 'Pending',
      from: c.from, slack: c.slack, group: '', key: c.key, type: slackType_(c), source: 'Slack',
      why: 'missed by the rules (' + c.why + '); ' + (by === 'Claude' ? 'Claude: ' : 'AI: ') + String(a.reason || '').slice(0, 120),
      checked: by === 'Claude' ? 'Claude' : 'Disagree – Claude decides', sure: true };
  }

  function run(rows, unsure, words) {
    var checks = words.checks || {};
    // 1) saved answers (Claude's win over Gemini's)
    rows.forEach(function (o) { var c = checks[o.key]; if (c) apply(o, c.answer, /^Claude/.test(c.by) ? 'Claude' : 'AI'); });
    unsure.forEach(function (c) { var k = checks[c.key]; if (k && k.answer && k.answer.is_request === true && !rows.some(function (o) { return o.key === c.key; })) rows.push(rowFrom(c, k.answer, k.by)); });
    // 2) new things to check, newest first
    var since = Date.now() / 1000 - DAYS_BACK * 86400;
    var todo = rows.filter(function (o) { return !o.live && o.status !== 'Not a request' && !checks[o.key] && (o.requestTs || 0) >= since; }).map(function (o) { return { o: o, row: true }; })
      .concat(unsure.filter(function (c) { return !checks[c.key] && c.requestTs >= since; }).map(function (c) { return { o: c, row: false }; }))
      .sort(function (a, b) { return b.o.requestTs - a.o.requestTs; });
    rows.forEach(function (o) { if (!o.checked) o.checked = o.sure === false ? 'Rules (unsure)' : 'Rules'; });
    if (!haveKey()) { todo.forEach(function (t) { if (t.row) t.o.checked = 'Needs check'; }); return; }
    // Batches (rulebook "How the tracker works"): the AI gets up to BATCH items in ONE call, and runs at most every
    // BATCH_HOURS unless a full batch is waiting – so Gemini Flash's 60 calls a day are never the limit.
    var more = false, u = usage(), sh = wordsSheet(), add = [], stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
    var props = PropertiesService.getScriptProperties(), lastBatch = Number(props.getProperty('AI_LAST_BATCH') || 0);
    if (todo.length && todo.length < BATCH && Date.now() - lastBatch < BATCH_HOURS * 3600 * 1000) {
      todo.forEach(function (t) { if (t.row && !t.o.checked) t.o.checked = 'Rules (AI batch later)'; });
      return;
    }
    var calls = 0;
    for (var i = 0; i < todo.length; i += BATCH) {
      var chunk = todo.slice(i, i + BATCH);
      if (calls >= MAX_BATCHES || !timeLeft()) { chunk.forEach(function (t) { if (t.row) t.o.checked = 'Needs check'; }); more = true; continue; }
      var a;
      try { a = ask(batchPrompt(chunk.map(function (t, n) { var it = itemOf(t.o, t.row); it.id = n + 1; return it; }), words)); } catch (e) {
        Logger.log('Gemini: ' + e);
        for (var j2 = i; j2 < todo.length; j2++) if (todo[j2].row) todo[j2].o.checked = 'Needs check';
        if (/busy/.test(String(e))) busyRetry();
        break;
      }
      calls++; u.n++;
      props.setProperty('AI_LAST_BATCH', String(Date.now()));
      if (a && a.limit) { for (var j3 = i; j3 < todo.length; j3++) if (todo[j3].row) todo[j3].o.checked = 'Needs check'; break; }
      var list = a && (a.answers || (Array.isArray(a) ? a : null)) || [];
      chunk.forEach(function (t, n) {
        var x = list.filter(function (y) { return y && Number(y.id) === n + 1; })[0];
        if (!x || typeof x.is_request !== 'boolean') { if (t.row) t.o.checked = 'Needs check'; return; }
        x._model = a._model;
        add.push(['check', t.o.key, JSON.stringify({ is_request: x.is_request, page: x.page || '', campaign: x.campaign || '', deliverable: x.deliverable || '', status: x.status || '', reason: x.reason || '' }),
          String(t.o.text || '').slice(0, 300), 'Gemini' + (a._model ? ' (' + a._model + ')' : ''), 'New', stamp]);
        if (t.row) apply(t.o, x, 'AI');
        else if (x.is_request) rows.push(rowFrom(t.o, x, 'AI'));
        // the lesson for the rules: a short exact phrase from the message
        var r = x.rule || {}, ph = String(r.phrase || '').trim().toLowerCase();
        if (/^(request|not a request)$/.test(r.type || '') && ph.length >= 6 && ph.length <= 60 && ph.split(/\s+/).length >= 2 &&
            String(t.o.text || '').toLowerCase().indexOf(ph) >= 0 && !words.rules[ph] && !/@|wldd|https?:/.test(ph) &&
            !words.team.concat(PAGE_USERS).some(function (nn) { return ph.indexOf(String(nn).toLowerCase().split(/[ ._]/)[0]) >= 0; })) {
          words.rules[ph] = 1;
          add.push([r.type, ph, '', 'Gemini, from: ' + String(t.o.text || '').slice(0, 200), 'Gemini', 'New (Gemini)', stamp]);
        }
      });
    }
    saveUsage(u);
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, WORDS_HEADERS.length).setValues(add);
    if (more) continueLater_();
  }
  // Gemini busy: the rest waits for the next fixed time
  function busyRetry() { continueLater_(); }
  return { run: run, prompt: prompt, itemOf: itemOf, ask: ask, pickOne: pickOne, apply: apply, rowFrom: rowFrom };
})();

// The Smart tracker runs 30 minutes after a new message (user, 28 Dec 2026; before: 10): the first new message starts the
// 30 minutes, later ones do not push it back. soon = true (chat or photos just read): in 1 minute.
const SMART_EVERY_MIN = 30;
function markSmartDirty(soon) { smartAt_(Date.now() + (soon ? 60 * 1000 : SMART_EVERY_MIN * 60 * 1000)); }
// Work left at the end of a run (links, pictures) waits for the next of 4 fixed times a day, 30 minutes before each Claude check
// (user, 28 Dec 2026; before: again after 1 minute, which became an endless loop). Only after a backfill the bot goes straight on, at most 10 runs.
const LEFTOVER_TIMES = ['10:43', '14:43', '18:43', '22:43'], CHAIN_MAX = 10;
let LEFTOVER_ASKED = false;
function afterBackfill_() { PropertiesService.getScriptProperties().setProperty('SMART_CHAIN', String(CHAIN_MAX)); markSmartDirty(true); }
function nextLeftoverTime_(now) {
  const day = d => Utilities.formatDate(new Date(d), CONFIG.TZ, 'yyyy-MM-dd');
  const all = [now, now + 86400000].reduce((a, d) => a.concat(LEFTOVER_TIMES.map(t => new Date(day(d) + 'T' + t + ':00+05:30').getTime())), []);
  return all.filter(t => t > now + 5 * 60 * 1000)[0];
}
function continueLater_() {
  if (LEFTOVER_ASKED) return; LEFTOVER_ASKED = true;
  const p = PropertiesService.getScriptProperties(), n = Number(p.getProperty('SMART_CHAIN') || 0);
  if (n > 0) { p.setProperty('SMART_CHAIN', String(n - 1)); markSmartDirty(true); return; }
  smartAt_(nextLeftoverTime_(Date.now()));
}
function smartAt_(want) {
  if (paused_()) return;
  const p = PropertiesService.getScriptProperties(), now = Date.now();
  let due = Number(p.getProperty('SMART_DUE') || 0);
  if (now - due > 5 * 60 * 1000) due = 0;                                  // an old one that never ran
  if (due && due <= want && ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runSmart')) return;   // already coming (or about to start)
  scheduleSmart_(due && due < want ? Math.max(5 * 1000, due - now) : want - now);
}
function scheduleSmart_(ms) {
  PropertiesService.getScriptProperties().setProperty('SMART_DUE', String(Date.now() + ms));
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runSmart') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('runSmart').timeBased().after(ms).create();
}

// (user, 24 Dec) the Smart tracker never runs while a backfill is waiting or running – Slack pages or WhatsApp (chat or
// photos). Live logging of new messages goes on as usual; the tracker runs a few minutes after the backfills are done.
function backfillBusy_() {
  const p = PropertiesService.getScriptProperties();
  const bf = JSON.parse(p.getProperty('BACKFILL') || '{}');
  if (bf.chans && !bf.done && Date.now() - new Date(bf.updated || bf.started).getTime() < 30 * 60 * 1000) return 'Instagram pages backfill';
  if (JSON.parse(p.getProperty('BF_QUEUE') || '[]').length) return 'Instagram pages backfill waiting';
  if (JSON.parse(p.getProperty('WA_QUEUE') || '[]').length) return 'WhatsApp backfill';
  // (24 Dec) photos/videos being read no longer hold it back: it runs once the chat is in, and again when the photos are done
  const r = Number(p.getProperty('WA_RUNNING') || 0); if (r && Date.now() - r < 6.5 * 60 * 1000) return 'WhatsApp backfill';
  return '';
}
function runSmart() { return guard('runSmart', runSmart_); }
function runSmart_() {
  const busy = backfillBusy_();
  if (busy) { Logger.log('Smart tracker waits: ' + busy + ' still running');
    scheduleSmart_(5 * 60 * 1000); return; }
  // one run at a time; the marker is also how the hourly check notices a run that Google stopped
  let free = false;
  try { free = withLock_(() => { if (smartRunning_()) return false; PropertiesService.getScriptProperties().setProperty('SMART_RUNNING', String(Date.now())); return true; }); } catch (e) { Logger.log('tracker: busy, in 3 minutes: ' + e); }
  if (!free) { scheduleSmart_(3 * 60 * 1000); return; }
  let ok = false;
  try { runSmartNow_(); ok = true; }
  finally {
    PropertiesService.getScriptProperties().deleteProperty('SMART_RUNNING');
    if (!ok) try { LEFTOVER_ASKED = false; PropertiesService.getScriptProperties().deleteProperty('SMART_CHAIN'); continueLater_(); } catch (e) { problem_('plan the next tracker run', e); }   // an error: again at the next fixed time
  }
}
function smartRunning_() { const r = Number(PropertiesService.getScriptProperties().getProperty('SMART_RUNNING') || 0); return !!r && Date.now() - r < 7 * 60 * 1000; }
function runSmartNow_() {
  try { syncPages(); } catch (e) { problem_('update the list of pages', e); }
  PropertiesService.getScriptProperties().deleteProperty('SMART_DUE');
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runSmart') ScriptApp.deleteTrigger(t); });
  const res = buildSmartTab();
  sendDoubts_();
  if (DOUBT_LEFT || NEW_MEDIA_LEFT || VERIFY_LEFT) continueLater_();
  if (!LEFTOVER_ASKED) PropertiesService.getScriptProperties().deleteProperty('SMART_CHAIN');   // all done
  const p = PropertiesService.getScriptProperties();
  const by = p.getProperty('SMART_MANUAL');
  if (by && !ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runSmart')) {   // started by hand, and nothing left to do
    p.deleteProperty('SMART_MANUAL');
    try { slack('chat.postMessage', { channel: by.split('|')[1] || ALERT_USER, text: ':white_check_mark: Smart tracker is done. The list is in the *Smart requests* tab.' }); } catch (e) {}
  }
  const ch = p.getProperty('NOTIFY_WHEN_CHECKED');
  if (ch && LINKS_LEFT === 0) {
    p.deleteProperty('NOTIFY_WHEN_CHECKED');
    const wa = res.whatsapp || [];
    try { slack('chat.postMessage', { channel: ch, text: `:white_check_mark: All Instagram links checked. WhatsApp requests now: ${wa.filter(o => o.status === 'Live').length} live, ${wa.filter(o => o.status === 'Pending').length} pending. See the *Smart requests* tab.` }); } catch (e) {}
  }
}

// ===================== DASHBOARD SYNC =====================
// The bot adds every tracked request to the dashboard ("Instagram Posting Data" → Requests) by itself, so nothing waits
// for Claude to copy it. One link = one row. Existing rows are never overwritten: only empty cells are filled
// (post time, live link, Pending → Live). Column O ("Match", sheet only) says who checked a bot row:
//   "Bot" = rules + AI agree (or a live link)   "To check" = unsure / disagreement – Claude's check decides and writes "Claude checked".
// Column S (Key) is a formula and is never written.
var DASH = (function () {
  var COLS = 18;   // A–R
  function epochOf(s) { return istEpoch(String(s || '').replace(/^'/, '').replace(/\n/, ' ').trim()); }
  function tsOf(u) { var m = /\/p(\d{10})(\d{6})/.exec(String(u || '')); return m ? m[1] + m[2] : ''; }
  function isStory(d) { return /story/i.test(String(d || '')); }
  function norm(x) { return String(x || '').replace(/[’']/g, "'").trim().toLowerCase(); }
  function typeOf(o) {
    if (o.source !== 'WhatsApp') return slackType_(o);
    return waType_(o.group, o.from);
  }
  function okByCheck(o) {
    if (PAGE_USERS.indexOf(o.page) < 0) return false;          // page not clear yet
    return !!o.live || /^(Rules \+ AI agree|Claude|Rules \+ live link)$/.test(o.checked || '');
  }
  function keyOf(r) {                                            // column S, or the code from the live link if S is not filled yet
    var k = String(r[18] || '').trim(); if (k) return k;
    var c = SMART.igCode(String(r[5] || '')); return c ? c.code : '';
  }
  function sheet() { return SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'); }
  function stats(patch) {
    var p = PropertiesService.getScriptProperties(), day = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd'), st = {};
    try { st = JSON.parse(p.getProperty('DASH_STATS') || '{}'); } catch (e) {}
    if (st.day !== day) st = { day: day, added: 0, filled: 0, list: [] };
    if (patch) { st.added += patch.added || 0; st.filled += patch.filled || 0; st.list = st.list.concat(patch.list || []).slice(-40); p.setProperty('DASH_STATS', JSON.stringify(st)); }
    return st;
  }

  function sync(all) {
    var from = Date.parse(CONFIG.SYNC_FROM + 'T00:00:00+05:30') / 1000;
    // requests before SYNC_FROM are never added, but a dashboard row with the same live link still gets its empty cells filled
    var todo = all.filter(function (o) {
      if (o.status === 'Not a request') return false;
      var t = Math.max(o.requestTs || 0, epochOf(o.post));
      o._old = t < from;
      return !o._old || !!SMART.igCode(o.live || '');
    });
    if (!todo.length) return { added: 0, filled: 0 };
    var sh = sheet(), last = sh.getLastRow();
    var data = last > 1 ? sh.getRange(2, 1, last - 1, 19).getValues() : [];
    var byKey = {}, rowsInfo = [];
    data.forEach(function (r, i) {
      var key = keyOf(r);
      if (key) byKey[key] = i;
      rowsInfo.push({ i: i, page: String(r[2]), ts: tsOf(r[16]), story: isStory(r[4]), group: norm(r[17]), t: epochOf(r[0]), key: key });
    });
    var add = [], fills = [], list = [], dt = function (x) { return x ? String(x).replace(/^(\d\d-\d\d-\d{4}) /, '$1\n') : ''; };
    todo.forEach(function (o) {
      var c = SMART.igCode(o.live || ''), code = c ? c.code : '';
      var idx = code && byKey[code] !== undefined ? byKey[code] : -1;
      if (idx < 0) {
        var ts = tsOf(o.slack), story = isStory(o.deliverable);
        var cands = rowsInfo.filter(function (x) {
          if (x.page !== o.page) return false;
          if (code && x.key && x.key !== code) return false;            // that row already has another link
          if (ts) return x.ts === ts && x.story === story;
          return o.source === 'WhatsApp' && groupsOf_(x.group).indexOf(norm(o.group)) >= 0 && Math.abs(x.t - (o.requestTs || 0)) <= 300 && x.story === story;
        });
        if (cands.length) idx = cands[0].i;
      }
      if (o._old && !(code && byKey[code] === idx)) return;   // older request: only fill the row with the same link
      if (idx >= 0) {
        // existing row: fill only what is empty
        var r = data[idx], ch = false;
        if (!r[1] && o.post) { r[1] = dt(o.post); ch = true; }
        if (!r[5] && o.live) { r[5] = c ? c.url : o.live; ch = true; if (!r[14]) r[14] = 'Link'; if (code) byKey[code] = idx; }
        if (o.status === 'Live' && o.live && (!r[9] || r[9] === 'Pending')) { r[9] = 'Live'; ch = true; }
        if (!r[0] && o.request) { r[0] = dt(o.request); ch = true; }
        if (!r[15] && o.from) { r[15] = "'" + o.from; ch = true; }
        if (o.source === 'Slack' && r[7] === 'Internal' && typeOf(o) === 'FOC') { r[7] = 'FOC'; ch = true; }   // the FOC answer to the Ops bot came after the row was added
        if (!r[16] && o.slack) { r[16] = o.slack; ch = true; }
        if (!r[17] && o.group) { r[17] = o.group; ch = true; }
        if ((!r[3] || r[3] === 'Not named') && o.campaign && o.campaign !== 'Not named') { r[3] = o.campaign; ch = true; }
        if (ch) { fills.push(idx); list.push('filled: ' + o.page + ' ' + (code || o.campaign)); }
        return;
      }
      var row = [dt(o.request), dt(o.post), o.page, o.campaign || 'Not named', o.deliverable || '—', c ? c.url : (o.live || ''), '',
        typeOf(o), o.source || 'Slack', o.status || 'Pending', '', '', '', '', okByCheck(o) ? 'Bot' : 'To check',
        o.from ? "'" + o.from : '', o.slack || '', o.group || ''];
      add.push(row);
      var ni = data.length + add.length - 1;
      if (code) byKey[code] = ni;
      rowsInfo.push({ i: ni, page: o.page, ts: tsOf(o.slack), story: isStory(o.deliverable), group: norm(o.group), t: o.requestTs || 0, key: code });
      list.push('added: ' + o.page + ' ' + (o.campaign || 'Not named') + (code ? ' ' + code : ' (no link yet)') + (row[14] === 'To check' ? ' – to check' : ''));
    });
    fills.forEach(function (i) { sh.getRange(i + 2, 1, 1, COLS).setValues([data[i].slice(0, COLS)]); });
    if (add.length) sh.getRange(last + 1, 1, add.length, COLS).setValues(add);
    stats({ added: add.length, filled: fills.length, list: list });
    return { added: add.length, filled: fills.length };
  }

  // Nightly check by code (no AI): what the bot added today, rows still "To check" (Claude has not reviewed them),
  // and anything in the tracker that is still not on the dashboard.
  function report() {
    var st = stats();
    var from = Date.parse(CONFIG.SYNC_FROM + 'T00:00:00+05:30') / 1000, now = Date.now() / 1000;
    var sh = sheet(), last = sh.getLastRow();
    var data = last > 1 ? sh.getRange(2, 1, last - 1, 19).getValues() : [];
    var keys = {}, tss = {};
    data.forEach(function (r) { var k = keyOf(r); if (k) keys[k] = 1; var t = tsOf(r[16]); if (t) { tss[t + '|' + r[2]] = 1; tss[t] = 1; } });
    var stale = data.filter(function (r) { return String(r[14]) === 'To check' && now - epochOf(r[0] || r[1]) > 86400; });
    var smart = book_().getSheetByName(SMART_TAB);
    var srows = smart && smart.getLastRow() > 1 ? smart.getRange(2, 1, smart.getLastRow() - 1, SMART_HEADERS.length).getValues() : [];
    var missing = srows.filter(function (r) {
      if (String(r[8]) === 'Not a request') return false;
      if (Math.max(epochOf(r[0]), epochOf(r[1])) < from) return false;
      var c = SMART.igCode(String(r[5] || ''));
      if (c && keys[c.code]) return false;
      var t = tsOf(r[10]);
      if (!c && t && (tss[t + '|' + r[2]] || (/page not mentioned/i.test(String(r[2])) && tss[t]))) return false;   // the page was found later
      return !c && !t ? false : true;       // WhatsApp rows with no link are matched by page + time inside sync
    });
    var lines = [];
    lines.push('*Bot → dashboard today:* ' + st.added + ' rows added, ' + st.filled + ' rows updated.');
    if (st.list.length) lines.push(st.list.slice(-15).map(function (x) { return '• ' + x; }).join('\n'));
    lines.push(missing.length ? ':rotating_light: *Still not on the dashboard (' + missing.length + '):* ' + missing.slice(0, 10).map(function (r) { return r[2] + ' ' + (r[5] || r[10]); }).join(' | ')
      : ':white_check_mark: Every tracked request and live link is on the dashboard.');
    if (stale.length) lines.push(':eyes: *Claude missed – still "To check" after 24 h (' + stale.length + '):* ' + stale.slice(0, 10).map(function (r) { return r[2] + ' ' + r[3]; }).join(' | '));
    return lines.join('\n');
  }
  return { sync: sync, report: report };
})();

// ===================== SMART TRACKER =====================
// Turns the raw "Slack log" rows into draft campaign request rows.
// Input rows: [Key, Date & time, Channel, Page, From, Text, IG links, Other links, Files, Thread, Is reply, ...]
// Plain JS (no ?. / ??) so it runs in Google Apps Script too.

var SMART = (function () {
  // People who make the content / post it (their messages are never requests).
  var PAGE_TEAM = ['Shivalika Talukdar', 'Ritik Sahu', 'aryan naman yadav', 'Supriya', 'Kratika Vyas', 'Priyanka', 'Ayush', 'Chanda Kumari'];

  var GROUP_MINUTES = 10;        // same person, top-level, within 10 min = one request message
  var FOLLOWUP_HOURS = 24;       // a short note from the same person within 24 h = follow-up of their last request

  var RE = {
    insight: /insight/i,
    newBrief: /\b(new\s*bri?e?f|brief\b|campaign\b|take (this|it) live|go live|post (this|it|on)|please post|pls post|meme dump|carousel|reel|story|caption)/i,
    slotAsk: /\bslot\b/i,
    storyAsk: /(\b(re-?share|share|post|put|add|upload)\b[^.\n]{0,40}\bstor(y|ies)\b|\bstor(y|ies)\b[^.\n]{0,25}\b(bhi|too|also|pe|par|on)\b)/i,
    extraPostAsk: /\b(one more|another|ek aur|1 more)\s+(post|reel|carousel|static|meme dump)\b/i,
    cancel: /(don'?t|dont|do not|mat)\s+(take|post|put)[^.\n]{0,20}(live)?|\bcancel(l?ed)?\b|\bnot going live\b|\bskip(ping)?\b|\bdrop (it|this)\b/i,
    hold: /\b(please |pls )?hold\b/i,
    rejected: /\b(client )?reject(ed)?\b/i,
    ask: /\b(take (this|it|these)? ?live|go live|please post|pls post|kindly post|post (this|it)\b|re-?share|can (you|we) (please )?(post|take|do|share)|(live|post) (kar|kr) ?(do|dena|dijiye)|meme dump|new\s*bri?e?f)\b/i,
    wrongLink: /\b(wrong|galat|incorrect) link\b|\bnot (this|the right) link\b/i,
    ig: /https?:\/\/(?:www\.)?instagram\.com\/[^\s|>]+/g,
  };

  function ts(r) { return Number(String(r[0]).split('|')[1]); }
  function chan(r) { return String(r[0]).split('|')[0]; }
  function isReply(r) { return r[10] === 'Yes'; }
  function threadOf(r) { return String(r[9] || '').replace(/^'/, '') || String(ts(r)); }
  function clean(t) { return String(t || '').replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function words(t) { var c = clean(t); return c ? c.split(' ').length : 0; }
  var CHAT_WORD = /^(ok|okay|okk|okie|k|done|thanks|thank|thankyou|you|ty|thx|noted|sure|yes|yeah|ya|yup|haan|han|ha|ji|no|great|cool|perfect|nice|super|awesome|got|it|will|do|on|hmm+|np|welcome|alright|fine|sir|maam|bro|sorted|right|correct|good|hai|here|hey|hi|hii|hello|tq|boss|please|pls)$/;
  function CHATTER_ONLY(t) { var w = clean(t).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean); return !w.length || w.every(function (x) { return CHAT_WORD.test(x); }); }
  var OPT = {};   // set by build(): words, team, ownerOf, pageUsers, fimPages
  function lc(x) { return String(x || '').toLowerCase().trim(); }
  function isTeam(name) {
    var n = lc(name);
    return PAGE_TEAM.some(function (t) { return lc(t) === n; }) || (OPT.team || []).some(function (t) { return lc(t) === n; });
  }
  // phrases from the "Tracker words" tab (lower-case text contains the phrase)
  function hasPhrase(text, list) {
    var t = lc(String(text || '').replace(/https?:\/\/\S+/g, ' '));
    for (var i = 0; i < (list || []).length; i++) if (list[i] && t.indexOf(lc(list[i])) >= 0) return list[i];
    return '';
  }
  // which of our pages a link belongs to ('' if unknown)
  function ownerOf(c) {
    if (!c) return '';
    if (c.kind === 'story') return c.user || '';
    var o = OPT.ownerOf ? OPT.ownerOf(c.code) : '';
    return o || '';
  }
  function isOurs(user) { return !!user && (OPT.pageUsers || []).indexOf(user) >= 0; }
  // a request's page (can be "a / b" or the FIM channel) accepts a live link from this account?
  function pageOk(page, owner) {
    if (!owner || !isOurs(owner)) return true;          // unknown owner: can't tell, allow
    var pg = String(page || '');
    if (pg.split(/\s*\/\s*/).indexOf(owner) >= 0) return true;
    if (/page not mentioned/i.test(pg) && (OPT.fimPages || []).indexOf(owner) >= 0) return true;
    return false;
  }

  // Instagram post / reel / story id from a link. Story links keep their numeric id.
  function igCode(u) {
    var m = /instagram\.com\/(?:[^\/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/.exec(u);
    if (m && m[1] !== 'reels') return { code: m[2], kind: m[1] === 'p' ? 'post' : 'reel', url: 'https://www.instagram.com/' + (m[1] === 'p' ? 'p' : 'reel') + '/' + m[2] + '/', carousel: /img_index=/.test(u) };
    var s = /instagram\.com\/stories\/([^\/]+)\/(\d+)/.exec(u);
    if (s) return { code: s[2], kind: 'story', user: s[1], url: 'https://www.instagram.com/stories/' + s[1] + '/' + s[2] + '/' };
    return null;
  }
  function igLinks(r) {
    var out = [];
    (String(r[5] || '') + '\n' + String(r[6] || '')).replace(RE.ig, function (u) { var c = igCode(u); if (c && !out.some(function (x) { return x.code === c.code; })) out.push(c); return u; });
    return out;
  }

  // Campaign name from an insight request: "Campaign name - X  Post link - <link>"
  function insightNames(rows) {
    var map = {};
    rows.forEach(function (r) {
      var t = String(r[5] || '');
      if (!RE.insight.test(t)) return;
      var m = /campaign name\s*[-:–]\s*([^\n]+)/i.exec(t);
      if (!m) return;
      var nm = cleanName(m[1].replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, ''));
      if (nm === 'Not named') return;
      igLinks(r).forEach(function (c) { if (!map[c.code]) map[c.code] = nm; });
    });
    return map;
  }

  function nameFromText(texts, files) {
    var all = texts.join('\n');
    var pats = [
      /^\W*campaign\s*(?:brief|name)?\s*[:\-–]\s*([^\n]+)/im,
      /^\W*_?brand:?_?\s*[:\-–]?\s*([^\n]+)/im,
      /\*?brief\s*[:|]\s*([^\n*]+)\*?/i,
      /^_?brief\s*\|\s*([^\n_]+)_?/im,
      /^([^\n]{3,80}?)\s*\|\s*[^\n]*brief/im,
      /for campaign\s*:?\s*([^\n]+)/i,
    ];
    for (var i = 0; i < pats.length; i++) {
      var m = pats[i].exec(all);
      if (m) {
        var n = m[1].replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, '').replace(/@[\w.]+(\s+[a-z][\w.]*){0,2}/g, '').replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
        if (n.length >= 3 && !/^(take|please|pls|hey|hi)\b/i.test(n)) return n.slice(0, 80);
      }
    }
    var first = (texts.filter(function (t) { return clean(t); })[0] || '').split('\n')[0].replace(/[*_]/g, '').trim();
    if (/\s(x|X|×|–)\s/.test(first) && first.length <= 90 && !/@/.test(first)) return first;
    var f = (files || []).filter(function (x) { return /brief|campaign|amplification| x /i.test(x); })[0];
    if (f) return f.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/\s*\[[^\]]*\]/, '').replace(/(\s*\(\d+\))+$/, '').replace(/\s_\s/g, ' – ').trim().slice(0, 80);
    return '';
  }

  // ctx = all text in the request + its thread; files = brief files + drafts the page team sent
  function deliverable(kind, ctx, link, files) {
    var t = ctx.join(' ').toLowerCase();
    if (kind === 'story' || (link && link.kind === 'story')) return 'Story';
    if (link && link.kind === 'reel') return 'Reel';
    if ((link && link.carousel) || /meme ?dump|carousel|\bslides?\b|static dump/.test(t)) return 'Carousel';
    var vid = (files || []).some(function (f) { return /\.(mp4|mov|m4v)$/i.test(f); });
    if (/\breel\b/.test(t) || vid) return 'Reel';
    if (link || /\b(static|post|image)\b/.test(t) || (files || []).some(function (f) { return /\.(jpe?g|png|webp)$/i.test(f); })) return 'Post';
    return '';
  }

  function fmt(sec, tz) {
    var d = new Date(sec * 1000);
    if (typeof Utilities !== 'undefined') return Utilities.formatDate(d, tz || 'Asia/Kolkata', 'dd-MM-yyyy h:mm a');
    var x = new Date(d.getTime() + 5.5 * 3600000), h = x.getUTCHours(), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(x.getUTCDate()) + '-' + p(x.getUTCMonth() + 1) + '-' + x.getUTCFullYear() + ' ' + h + ':' + p(x.getUTCMinutes()) + ' ' + ap;
  }

  function slackLink(workspace, r) {
    return 'https://' + workspace + '.slack.com/archives/' + chan(r) + '/p' + String(ts(r)).replace('.', '') ;
  }

  // ------------------------------------------------------------------
  function build(rowsIn, opts) {
    opts = opts || {};
    var ws = opts.workspace || 'wldd-world';
    OPT = { words: opts.words || {}, team: opts.team || [], ownerOf: opts.ownerOf, pageUsers: opts.pageUsers || [], fimPages: opts.fimPages || [] };
    var W_REQ = (OPT.words.req || []), W_NOT = (OPT.words.not || []);
    var rows = rowsIn.filter(function (r) { return r && r[0] && String(r[11] || 'new') !== 'deleted'; })
      .slice().sort(function (a, b) { return ts(a) - ts(b); });
    var names = insightNames(rows);
    Object.keys(opts.portalNames || {}).forEach(function (c) { names[c] = opts.portalNames[c]; });   // the portal's name wins (rulebook: names)
    // where each live link was posted first (a link belongs to the place it was posted first)
    var firstSeen = {};
    rows.forEach(function (r) {
      var where = isReply(r) ? 'thr|' + chan(r) + '|' + threadOf(r) : 'top|' + chan(r) + '|' + String(ts(r));
      igLinks(r).forEach(function (c) { if (!firstSeen[c.code] || ts(r) < firstSeen[c.code].ts) firstSeen[c.code] = { ts: ts(r), where: where }; });
    });

    // thread replies by channel|thread
    var replies = {};
    rows.forEach(function (r) { if (isReply(r)) { var k = chan(r) + '|' + threadOf(r); (replies[k] = replies[k] || []).push(r); } });

    // 1) group top-level messages: same person, same channel, within GROUP_MINUTES
    var groups = [];
    var lastByKey = {};
    rows.forEach(function (r) {
      if (isReply(r)) return;
      var k = chan(r) + '|' + r[4];
      var g = lastByKey[k];
      if (g && ts(r) - ts(g.msgs[g.msgs.length - 1]) <= GROUP_MINUTES * 60) { g.msgs.push(r); return; }
      g = { msgs: [r], channel: chan(r), page: r[3], from: r[4] };
      lastByKey[k] = g; groups.push(g);
    });

    // 2) decide what each group is
    var requests = [];
    var openByPerson = {}; // channel|person -> last request
    var skipped = [];
    var liveMsgs = [];
    groups.forEach(function (g) {
      var texts = g.msgs.map(function (m) { return String(m[5] || ''); });
      var all = texts.join('\n');
      var files = []; g.msgs.forEach(function (m) { if (m[8]) String(m[8]).split(/,\s*/).forEach(function (f) { files.push(f); }); });
      var links = []; g.msgs.forEach(function (m) { links = links.concat(igLinks(m)); });
      var otherLinks = g.msgs.some(function (m) { return m[7]; });
      var w = words(all);
      var key = g.channel + '|' + g.from;
      var prev = openByPerson[key];
      var t0 = ts(g.msgs[0]);
      var recent = prev && t0 - prev.lastTs <= FOLLOWUP_HOURS * 3600;

      var reqPhrase = hasPhrase(all, W_REQ);
      var askNow = RE.ask.test(all) || RE.storyAsk.test(all) || RE.extraPostAsk.test(all) || !!reqPhrase;
      // a message that is only a live link of our page ("post is live" + link) is not a new request:
      // it is the answer to an earlier ask in this channel (matched in step 3b)
      var ourLive = links.filter(function (c) { var o = ownerOf(c); return isOurs(o) || (!o && isTeam(g.from) && c.kind !== 'story'); });
      if (ourLive.length && !askNow && !files.length && !RE.insight.test(all)) { liveMsgs.push({ g: g, links: ourLive }); return; }
      if (isTeam(g.from)) { skipped.push([g, 'page team message', true]); return; }
      if (RE.insight.test(all)) { skipped.push([g, 'insight request', true]); return; }
      if (repostOnly(all)) { skipped.push([g, 'Instagram repost / comment ask (not a post)', true]); return; }
      var notPhrase = hasPhrase(all, W_NOT);
      if (notPhrase && !reqPhrase && !RE.ask.test(all)) { skipped.push([g, 'not a request ("' + notPhrase + '" – Tracker words)', true]); return; }
      var hasAsset = files.length > 0 || otherLinks || links.length > 0;
      var briefWords = RE.newBrief.test(all) || !!reqPhrase;
      var explicitNew = /\bnew\s*bri?e?f\b/i.test(all);

      // follow-up of the same person's recent request
      if (recent && !explicitNew && (!hasAsset || (files.length && w <= 3 && !briefWords))) {
        prev.msgs = prev.msgs.concat(g.msgs); prev.extraThreads.push(g); prev.lastTs = ts(g.msgs[g.msgs.length - 1]);
        prev.why.push('follow-up message on ' + fmt(t0) + ' merged');
        return;
      }
      // follow-up of an announcement: the same person announced a campaign with no asset ("assets tomorrow") and now sends
      // the asset with a short "take it live" and no new brief → the same request (rulebook: a follow-up is not a new request)
      if (prev && !prev.files.length && !prev.hadLink && t0 - prev.lastTs <= 5 * 86400 && !explicitNew && w <= 10 && (files.length || otherLinks) &&
          !/\bbrief\b|campaign\s*(name|brief)?\s*[:\-–]/i.test(all)) {
        prev.msgs = prev.msgs.concat(g.msgs); prev.extraThreads.push(g); prev.lastTs = ts(g.msgs[g.msgs.length - 1]);
        prev.files = prev.files.concat(files); prev.why.push('asset + "take it live" on ' + fmt(t0) + ' = follow-up of this request (no new brief)');
        return;
      }
      if (!hasAsset && RE.slotAsk.test(all) && w <= 15) { skipped.push([g, 'slot ask, no asset', w < 6]); return; }
      if (!hasAsset && !briefWords && w < 5) { skipped.push([g, 'tag / short message', w < 3 || CHATTER_ONLY(all)]); return; }
      // An older-thread style reshare: the only link is one of our own pages' posts + "story" ask
      var req = { channel: g.channel, page: g.page, from: g.from, msgs: g.msgs.slice(), files: files, extraThreads: [g], first: g.msgs[0], lastTs: ts(g.msgs[g.msgs.length - 1]), why: [], hadLink: links.length > 0 || otherLinks };
      req.why.push(files.length ? 'asset shared' : (briefWords ? 'brief / ask words' : 'message with link'));
      if (reqPhrase) req.why.push('"' + reqPhrase + '" – Tracker words');
      // sure = clear ask (asset + ask words, or a known request phrase); the rest is checked by Gemini
      req.sure = !!reqPhrase || (files.length > 0 && (askNow || briefWords)) || (askNow && w >= 4);
      var otherPage = (OPT.pageUsers || []).filter(function (u) { return String(g.page).split(/\s*\/\s*/).indexOf(u) < 0 && new RegExp('\\b' + u.replace(/[._]/g, '\\W?') + '\\b', 'i').test(all); });
      if (otherPage.length) { req.sure = false; req.why.push('names another page (' + otherPage.join(', ') + ')'); }
      if (/\?\s*$/.test(clean(all)) && !files.length) req.sure = false;   // a question
      requests.push(req);
      openByPerson[key] = req;
    });

    // 3) for each request, read its threads → live links, status, extra asks
    var out = [];
    var taken = {};   // a live link belongs to one request only (the first one it was posted for)
    requests.forEach(function (req) {
      var thr = [];
      req.extraThreads.forEach(function (g) { g.msgs.forEach(function (m) { thr = thr.concat(replies[g.channel + '|' + String(ts(m))] || []); }); });
      thr.sort(function (a, b) { return ts(a) - ts(b); });
      var briefCodes = {}; req.msgs.forEach(function (m) { igLinks(m).forEach(function (c) { briefCodes[c.code] = c; }); });
      var texts = req.msgs.map(function (m) { return String(m[5] || ''); });
      var name = '';
      // reference / reshare link in the brief that is one of our page's own posts → name from insights
      Object.keys(briefCodes).forEach(function (c) { if (!name && names[c]) name = names[c]; });

      var ctx = texts.concat(thr.map(function (m) { return String(m[5] || ''); }));
      var draftFiles = req.files.slice();
      thr.forEach(function (m) { if (m[8]) String(m[8]).split(/,\s*/).forEach(function (f) { draftFiles.push(f); }); });
      var items = [{ kind: 'main', ask: req.first, texts: texts, links: [], why: req.why.slice() }];
      var status = '', statusWhy = '';
      thr.forEach(function (m) {
        var t = String(m[5] || '');
        var team = isTeam(m[4]);
        if (!team && RE.insight.test(t)) return;
        if (!team && (RE.storyAsk.test(t) || RE.extraPostAsk.test(t))) {
          items.push({ kind: RE.storyAsk.test(t) ? 'story' : 'extra', ask: m, texts: [t], links: [], why: ['extra ask in thread: "' + clean(t).slice(0, 60) + '"'] });
          return;
        }
        if (team || m[4] !== req.from) {
          // "wrong link" said right after this message → its links don't count here
          var here = 'thr|' + chan(m) + '|' + threadOf(m);
          var wrong = thr.some(function (x) { return ts(x) > ts(m) && ts(x) - ts(m) <= 20 * 60 && !isTeam(x[4]) && RE.wrongLink.test(String(x[5] || '')); });
          igLinks(m).forEach(function (c) {
            if (briefCodes[c.code] || taken[c.code]) return;
            if (c.kind === 'story' && c.user && opts.pageUsers && opts.pageUsers.indexOf(c.user) < 0) return;
            if (wrong) return;
            // the link was posted earlier somewhere else (e.g. in its own request's thread) → it belongs there
            var fs = firstSeen[c.code];
            if (fs && fs.where !== here && fs.ts < ts(m)) return;
            // a link of another of our pages can't be the live link of this page's request
            var own = ownerOf(c);
            if (own && !isOurs(own) && c.kind !== 'story') return;   // not one of our pages (reference / client's post)
            if (!pageOk(req.page, own)) return;
            // give the link to the latest open item of the right kind
            var target = null;
            for (var i = items.length - 1; i >= 0; i--) {
              var it = items[i];
              if (it.links.length) continue;
              if ((c.kind === 'story') === (it.kind === 'story') || i === 0) { target = it; break; }
            }
            if (!target) { target = { kind: c.kind === 'story' ? 'story' : 'extra', ask: m, texts: [], links: [], why: ['another live link in the same thread'] }; items.push(target); }
            if (!target.links.some(function (x) { return x.code === c.code; })) { target.links.push(c); target.liveAt = ts(m); taken[c.code] = true; }
          });
        }
        if (!team) {
          if (RE.rejected.test(t)) { status = 'Rejected by client'; statusWhy = clean(t).slice(0, 60); }
          else if (RE.cancel.test(t)) { status = 'Cancelled'; statusWhy = clean(t).slice(0, 60); }
          else if (RE.hold.test(t)) { status = 'On hold'; statusWhy = clean(t).slice(0, 60); }
        }
      });
      if (!name) name = nameFromText(texts, req.files);

      items.forEach(function (it, idx) {
        var link = it.links[0] || null;
        var nm = name;
        if (link && names[link.code]) nm = names[link.code];
        var st = link ? 'Live' : (idx === 0 && status ? status : 'Pending');
        var why = it.why.slice();
        if (link) why.push('live link in thread');
        else if (st !== 'Pending') why.push(st.toLowerCase() + ': "' + statusWhy + '"');
        else why.push('no live link yet');
        out.push({
          requestTs: ts(it.ask),
          request: fmt(ts(it.ask)),
          post: it.liveAt ? fmt(it.liveAt) : '',
          page: req.page,
          campaign: nm || 'Not named',
          deliverable: deliverable(it.kind, idx === 0 ? ctx : it.texts, link, idx === 0 ? draftFiles : []),
          live: link ? link.url : '',
          status: st,
          from: isTeam(it.ask[4]) ? req.from : (it.ask[4] || req.from),
          slack: slackLink(ws, it.ask) + (isReply(it.ask) ? '?thread_ts=' + threadOf(it.ask) + '&cid=' + chan(it.ask) : ''),
          key: chan(it.ask) + '|' + ts(it.ask) + (idx ? '|' + idx : ''),
          why: why.join('; '),
          sure: !!link || idx > 0 || !!req.sure,
          text: texts.join('\n').slice(0, 1500),
          thread: thr.slice(0, 25).map(function (x) { return x[4] + ': ' + String(x[5] || '').slice(0, 200); }).join('\n'),
        });
      });
    });

    // 3b) live links posted as a NEW message in the channel (not as a reply in the request's thread). Rulebook:
    //     Step A (usual cases): an open request among the last 5 messages of the channel before the link,
    //       or the only open request of that page and kind in the last 72 h.
    //     Step B (leftovers): an open request from this month or the previous month whose brand / campaign name
    //       matches the link – only when exactly one request matches. Otherwise the link gets its own row
    //       ("To check") with the possible requests named, so Claude decides. A wrong pair is worse than none.
    function monthBack(sec) { return sec - LOOKBACK_DAYS * 86400; }   // 20-day look-back
    var STOP = /^(the|and|for|with|campaign|post|reel|story|carousel|live|link|brief|page|dvc|wldd|india|indian|memes?|collab|static|video|new|this|that|from|launch)$/i;
    function brandTokens(n) { return String(n || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 4 && !STOP.test(w); }); }
    var topsByCh = {};
    rows.forEach(function (r) { if (!isReply(r)) (topsByCh[chan(r)] = topsByCh[chan(r)] || []).push(ts(r)); });
    Object.keys(topsByCh).forEach(function (k) { topsByCh[k].sort(function (a, b) { return a - b; }); });
    liveMsgs.sort(function (a, b) { return ts(a.g.msgs[0]) - ts(b.g.msgs[0]); }).forEach(function (lm) {
      var m0 = lm.g.msgs[0], t = ts(m0);
      lm.links.forEach(function (c) {
        if (taken[c.code]) return;
        var fs = firstSeen[c.code];
        if (fs && fs.where.indexOf('top|') !== 0 && fs.ts < t) return;   // already given in a thread earlier
        var owner = ownerOf(c);
        var from = monthBack(t);
        var open = out.filter(function (o) {
          return !o.live && (o.status === 'Pending' || o.status === 'On hold') && o.key.split('|')[0] === lm.g.channel &&
            o.requestTs <= t && o.requestTs >= from && pageOk(o.page, owner);
        });
        var kindOk = function (o) { return (c.kind === 'story') === (o.deliverable === 'Story'); };
        var same = open.filter(kindOk);
        var pick = null, how = '';
        // Step A
        var tops = (topsByCh[lm.g.channel] || []).filter(function (x) { return x < t; }).slice(-5);
        var near = same.filter(function (o) { return tops.indexOf(o.requestTs) >= 0; });
        if (near.length) { pick = near[near.length - 1]; how = 'posted within the next few messages after the request'; }
        else {
          var recent = same.filter(function (o) { return t - o.requestTs <= 72 * 3600; });
          if (recent.length === 1) { pick = recent[0]; how = 'the only open request of this page in the 72 h before'; }
        }
        // Step B
        if (!pick) {
          var tok = brandTokens(names[c.code]);
          var byBrand = tok.length ? same.filter(function (o) { var tx = (o.text + ' ' + o.campaign).toLowerCase(); return tok.some(function (w) { return tx.indexOf(w) >= 0; }); }) : [];
          if (byBrand.length === 1) { pick = byBrand[0]; how = 'brand "' + names[c.code] + '" matches the request (paired later)'; }
        }
        // time alone never decides: a request over a day older than the link needs a matching brand
        if (pick && t - pick.requestTs > 86400) {
          var tk = brandTokens(names[c.code]);
          if (tk.length) {
            var tx = (pick.text + ' ' + pick.campaign).toLowerCase();
            if (!tk.some(function (w) { return tx.indexOf(w) >= 0; })) { pick = null; how = ''; }
          } else how += ' (request over a day old, brand not confirmed – Claude to check)';
        }
        taken[c.code] = true;
        if (pick) {
          pick.live = c.url; pick.status = 'Live'; pick.post = fmt(t); pick.sure = !/Claude to check/.test(how);
          if (!pick.deliverable || pick.deliverable === 'Post') pick.deliverable = deliverable(c.kind === 'story' ? 'story' : '', [], c, []);
          pick.why = pick.why.replace('; no live link yet', '') + '; live link posted as a new message by ' + lm.g.from + ' on ' + fmt(t) + ' – ' + how;
        } else {
          var maybe = same.slice(-3).map(function (o) { return o.request + ' ' + (o.campaign || ''); }).join(' / ');
          out.push({
            requestTs: t, request: '', post: fmt(t), page: owner && isOurs(owner) ? owner : lm.g.page, campaign: names[c.code] || 'Not named',
            deliverable: deliverable('', [], c, []), live: c.url, status: 'Live', from: '',
            slack: slackLink(ws, m0), key: chan(m0) + '|' + ts(m0) + '|live',
            why: 'live link posted as a new message by ' + lm.g.from + '; no request it surely belongs to' + (maybe ? ' (possible: ' + maybe + ')' : ''),
            sure: false, text: String(m0[5] || '').slice(0, 500), thread: '',
          });
        }
      });
    });
    // 4) threads whose first message is older than the log (request made before the backfill start),
    //    or whose first message the rules skipped ("slot abhi?" + asset in the thread):
    //    if the page team posted a live link of our page there, it is still a request.
    var topTs = {}; rows.forEach(function (r) { if (!isReply(r)) topTs[chan(r) + '|' + String(ts(r))] = r; });
    var covered = {}; requests.forEach(function (q) { q.extraThreads.forEach(function (g) { g.msgs.forEach(function (m) { covered[g.channel + '|' + String(ts(m))] = true; }); }); });
    var usedCodes = taken;
    Object.keys(replies).forEach(function (k) {
      if (covered[k]) return;
      var top = topTs[k];
      if (top && isTeam(top[4])) return;
      var thrAll = replies[k];
      // an insight-request thread counts only if someone asks for a story / post inside it ("reshare this in the story")
      var askIn = null;
      if ((top && RE.insight.test(String(top[5] || ''))) || thrAll.some(function (m) { return !isTeam(m[4]) && RE.insight.test(String(m[5] || '')); })) {
        askIn = thrAll.filter(function (m) { var t = String(m[5] || ''); return !isTeam(m[4]) && !RE.insight.test(t) && (RE.storyAsk.test(t) || RE.extraPostAsk.test(t) || RE.ask.test(t)); })[0];
        if (!askIn) return;
      }
      var thr = replies[k];
      if (thr.every(function (m) { return isTeam(m[4]); })) return;
      var asker = askIn || top || thr.filter(function (m) { return !isTeam(m[4]); })[0];
      thr.forEach(function (m) {
        if (!isTeam(m[4])) return;
        igLinks(m).forEach(function (c) {
          if (usedCodes[c.code]) return;
          if (c.kind === 'story' && c.user && opts.pageUsers && opts.pageUsers.indexOf(c.user) < 0) return;
          var own = ownerOf(c);
          if (own && !isOurs(own) && c.kind !== 'story') return;
          var fs = firstSeen[c.code];
          if (fs && fs.where !== 'thr|' + k && fs.ts < ts(m)) return;
          if (askIn && ts(m) < ts(askIn)) return;            // only links posted after the ask
          usedCodes[c.code] = true;
          var tts = askIn ? ts(askIn) : Number(k.split('|')[1]);
          var ctx = (top ? [String(top[5] || '')] : []).concat(thr.map(function (x) { return String(x[5] || ''); }));
          var fl = []; thr.forEach(function (x) { if (x[8]) String(x[8]).split(/,\s*/).forEach(function (f) { fl.push(f); }); });
          out.push({
            requestTs: tts, request: fmt(tts), post: fmt(ts(m)), page: m[3],
            campaign: names[c.code] || nameFromText(ctx, fl) || 'Not named',
            deliverable: askIn && RE.storyAsk.test(String(askIn[5] || '')) ? 'Story' : deliverable('', ctx, c, fl), live: c.url, status: 'Live', from: asker[4],
            slack: 'https://' + ws + '.slack.com/archives/' + k.split('|')[0] + '/p' + String(tts).replace('.', '') + (askIn ? '?thread_ts=' + k.split('|')[1] + '&cid=' + k.split('|')[0] : ''),
            key: k + '|old', why: askIn ? 'story / post asked inside an insight thread ("' + clean(String(askIn[5] || '')).slice(0, 50) + '"); live link in the thread' : top ? 'live link in the thread of a message the rules skipped (' + clean(String(top[5] || '')).slice(0, 40) + ')' : 'request is older than the log start; live link found in its thread',
            sure: !!top ? false : true, text: top ? String(top[5] || '').slice(0, 800) : '', thread: thr.slice(0, 25).map(function (x) { return x[4] + ': ' + String(x[5] || '').slice(0, 200); }).join('\n'),
          });
        });
      });
    });

    // 5) live link only in a later insight request from the same person → fill their pending request
    var insights = rows.filter(function (r) { return !isTeam(r[4]) && RE.insight.test(String(r[5] || '')); });
    insights.forEach(function (r) {
      var m = /campaign name\s*[-:–]\s*([^\n]+)/i.exec(String(r[5] || ''));
      igLinks(r).forEach(function (c) {
        if (usedCodes[c.code] || c.kind === 'story') return;
        var cand = out.filter(function (o) { return o.status === 'Pending' && !o.live && o.from === r[4] && o.key.split('|')[0] === chan(r) && o.requestTs < ts(r) && ts(r) - o.requestTs <= 21 * 86400; });
        if (cand.length !== 1) return;          // only when it's clear which request it belongs to
        var o = cand[0];
        usedCodes[c.code] = true;
        o.live = c.url; o.status = 'Live'; if (m && (o.campaign === 'Not named' || !o.campaign)) o.campaign = m[1].trim();
        else if (m) o.campaign = m[1].trim();
        if (!o.deliverable) o.deliverable = c.kind === 'reel' ? 'Reel' : 'Post';
        o.why = o.why.replace('; no live link yet', '') + '; live link not posted in the thread – taken from ' + r[4] + "'s insight request on " + fmt(ts(r));
      });
    });

    out.sort(function (a, b) { return a.requestTs - b.requestTs; });
    // skipped messages the rules were not sure about (Gemini checks whether they were really requests)
    var unsure = skipped.filter(function (x) { return !x[2]; }).map(function (x) {
      var g = x[0], m0 = g.msgs[0];
      var thr = replies[g.channel + '|' + String(ts(m0))] || [];
      return {
        key: chan(m0) + '|' + ts(m0), requestTs: ts(m0), request: fmt(ts(m0)), page: g.page, from: g.from,
        slack: slackLink(ws, m0), text: g.msgs.map(function (m) { return String(m[5] || ''); }).join('\n').slice(0, 1500),
        thread: thr.slice(0, 25).map(function (y) { return y[4] + ': ' + String(y[5] || '').slice(0, 200); }).join('\n'),
        files: g.msgs.map(function (m) { return m[8] || ''; }).filter(String).join(', '), why: x[1],
      };
    });
    return { requests: out, skipped: skipped, unsure: unsure };
  }

  // helpers for SLACK2 (below)
  var helpers = {
    isTeam: function (n, opts) { n = lc(n); return PAGE_TEAM.concat((opts && opts.team) || []).some(function (t) { return lc(t) === n; }); },
    isTeamTag: function (tag, opts) { var w = lc(tag).split(' '); return PAGE_TEAM.concat((opts && opts.team) || []).some(function (t) { var x = lc(t).split(' '); return x[0] === w[0] && (!w[1] || !x[1] || x[1] === w[1]); }); },
    repostOnly: function (t) { return repostOnly(t); }, chatter: CHATTER_ONLY, fmt: fmt, slackLink: function (ws, r) { return slackLink(ws || 'wldd-world', r); },
    deliverable: deliverable, nameFromText: nameFromText,
  };
  return { build: build, igCode: igCode, PAGE_TEAM: PAGE_TEAM, insightNames: insightNames, helpers: helpers };
})();

// ===================== SLACK MATCHING (final rulebook, 24 Dec 2026) =====================
// Links first, then requests, then match. Same rules as testing/two_tables_test.py (checked on TIM, Oct–Dec), written for every
// channel. Used by draftRows(); the older SMART.build is kept only as the fallback if this one ever crashes.
// Input: "Slack log" rows [Key, Date & time, Channel, Page, From, Text, IG links, Other links, Files, Thread, Is reply, Event, …].
var SLACK2 = (function () {
  var DAY = 86400, GAP = 120;            // the same person's messages within 2 minutes, nobody in between = one message
  // Whose link is a live link (user, 24 Dec): the page's manager, Ritik on every page, Pradheeksha on every page; on sarcaxmic Aryan too.
  var ALSO_POSTS = 'pradheeksha boopathy';
  var POSTERS = { 'theindianmemes': ['shivalika talukdar'], 'sarcaxmic': ['shivalika talukdar', 'aryan naman yadav'], 'jhalla.wallah': ['shivalika talukdar'], 'indiansavagetexts': ['aaditya'], '_relatablegram_': [], 'reelyflix': [],
    'freshindianmemes': ['kratika'], 'sarcaxmind': ['kratika'], 'tandoorimemes': ['kratika'], 'totalchutzpa': ['kratika'], 'indian.standup': ['aryan naman yadav'], 'theinternet.club': ['ayush'], 'the.startupjourney': [],
    'unemployed.graduate_': ['chanchal sarda'], 'thedopeindian': ['chanchal sarda'], 'news.parody': ['priyanka'], 'sarcastic.ind': ['chanda', 'yash'] };                                    // on Slack "Yash" only: Yash Ghadge is on the campaign side
  function named(list, n) { n = lc(n); return list.some(function (t) { return t === 'yash' ? n === t : t === (t.indexOf(' ') > 0 ? n : n.split(' ')[0]); }); }
  Object.keys(POSTERS).forEach(function (p) { POSTERS[p].push('ritik sahu', ALSO_POSTS); });
  // page team per page (rulebook): first name, or the full name where a requester has the same first name
  var TEAM_BY_PAGE = { 'theindianmemes': ['supriya', 'shivalika'], 'sarcaxmic': ['shivalika', 'aryan'], '_relatablegram_': ['ritik'], 'indiansavagetexts': ['aaditya'], 'freshindianmemes': ['kratika'],
    'unemployed.graduate_': ['khushi chanchal'], 'thedopeindian': ['khushi chanchal'], 'indian.standup': ['aryan'], 'news.parody': ['priyanka'], 'jhalla.wallah': ['shivalika'], 'theinternet.club': ['ayush'],
    'sarcastic.ind': ['chanda', 'yash'], 'reelyflix': ['ritik'], 'the.startupjourney': ['pratiksha'] };
  var ALIAS = { tim: 'theindianmemes', indianmemes: 'theindianmemes', tsi: 'sarcastic.ind', sarcastic: 'sarcastic.ind', fim: 'freshindianmemes', relatablegram: '_relatablegram_' };

  var ASK = /take (this|it|these)? ?live|take live|go live|kar dena live|live (le ?jaana|lejaana|kardo|krdo|kar do|kara ?do|karwa ?do|kra ?do)|ye kar dena|schedule kar dena|possible to post|post this|please post|pls post|put this on story|on (?:a |the |your |ur )?story|in (?:a |the |your )?story|as a story|upload (?:this|it)\b|repost (?:this|it|that)\b.{0,15}story|story also|reshare|meme dump|new brief|(?:creative|content|new) requirement|\bbrief\b|\bslot\b|isko bhi|this (?:one )?too|this also|please take|pls take|as reel|post (this|it) as|mandates?|how we can cover|make a post|cut this|align (?:this|it|these|the post)\b|sharing (?:you |the |u )*contents? below|need (?:this|it) live|share (?:the )?creatives|(?:get|need|do|activate|have) (?:a|an|the|one)? ?(?:foc )?story/i;
  var BRIEF = /content direction|about the campaign|do.?s\b|don.?ts\b|mandatory|objective|narrative|key direction|campaign\s*[:\-–]|brand\s*[-:]/i;
  var STORY = /\bstor(y|ies)\b/i;
  var STORYPOST = /\b(?:on|as|in|to) (?:a |the |your |ur |insta(?:gram)? |ig )*stor(?:y|ies)\b|\bstor(?:y|ies) (?:also|too|bhi|pe|par)\b|\b(?:1|2|one|two|ig|insta(?:gram)?) stor(?:y|ies)\b|(?:reel|post|static|carousel) ?(?:\+|&|and) ?stor(?:y|ies)\b/i;
  var CHASER = /(any )?updates?\b|is (this|it) (done|live)|live link\??|did this go live|is it live/i;
  var EDIT = /slide \d|slide pe|first slide|aage laao|last slide|caption|tag |hashtags?|approved|gtg|good to go|option \d|works\b|spelling/i;
  var MOVED = /^(?!.*\b(?:images?|photos?|pics?|pictures?|slides?|videos?|clips?|cop(?:y|ies)|captions?|audio|song|logo|text|words?|lines?|emojis?)\b)[\s\S]*\breplace\b.*\bwith\b/i;      // a page with a page; a new picture or copy is only an edit
  var STATUS = [[/\bdrop (it|this)\b(?!\s+(?:in|into|below|here|on)\b)|lets drop|let's drop|\bcancel(led)?\b(?!.*\?)|not needed|other direction/i, 'Cancelled'], [MOVED, 'Cancelled'],
    [/(?:don.?t|do not) (?:take|post)\b(?!\s+(?:(?:this|it)\s+)?down\b)(?!\s+(?:(?:this|it)\s+)?(?:live\s+)?(?:after|before|till|until|at|as|with|without|in (?:any|a|the))\b)/i, 'Cancelled'],
    [/\bpause\b|\bon hold\b|please hold|pls hold|skip for now/i, 'On hold'], [/client (has )?reject/i, 'Rejected by client']];
  function teamHold(t) { return /\bon hold\b/i.test(t) && !/\?|\bnot on hold\b|\b(?:is|are) (?:this|it|that|these)\b.*\bon hold\b|\bif\b.*\bon hold\b/i.test(t); }
  var DONT = /\b(?:don.?t|do not) (?:take|post)\b[^.\n]*/i;                          // "dont take live after 8" is a timing note, never an ask
  var INVITE = /\b(?:you can|please|pls|kindly|can you)\s+(?:now\s+)?(?:share (?:the )?)?brief\b.{0,40}\bhere\b|\bbrief (?:for .{1,40} )?here\b|use this channel|going forward/i;   // Pradheeksha opens a channel for somebody: not a request
  var SAMPLE = /\b(?:for ex(?:ample)?|e\.?g\.?|example|reference|like this|something like)\b/i;                            // a link shown as a sample is not a live link
  var MORE = /\b(?:today|tomorrow|kal|aaj)\b.{0,12}\b(?:as well|also|too|bhi)\b|\b(?:another|one more|ek aur) (?:post|meme ?dump|content|reel)\b/i;       // the same campaign asked once more for another day
  var ANOTHER = /\b(?:do|need|want|make|have to do|chahiye) (?:another|one more|ek aur) (?:post|meme ?dump|reel)\b/i;
  // (29 Dec 2026) a "2nd deliverable" asked with a picture or ask words in the thread of an open brief: one more post asked
  var NTH = /\b(2nd|second|dusr[aie]|3rd|third|teesr[aie]|4th|fourth)\s+(?:del[ie]{1,2}ve?ra?bl?es?|posts?|meme ?dumps?|reels?|carousels?|statics?|creatives?)\b/i;
  var NTH_NO = { second: '2nd', dusra: '2nd', dusri: '2nd', dusre: '2nd', third: '3rd', teesra: '3rd', teesri: '3rd', teesre: '3rd', fourth: '4th' };
  function nth(t) { var x = NTH.exec(t); return x ? (NTH_NO[x[1].toLowerCase()] || x[1].toLowerCase()) : ''; }
  var POINTER = /(?:go through|check|see|look at) (?:the|this|above) brief/i;          // points at a brief already sent
  var RESEND = /shared (?:this |it )?earlier|got missed|sharing (?:this |it )?again|re-?sending/i;
  var APPROVED = /\bgtg\b|good to go|\bapproved\b|take (?:this|it) live/i;
  var LIVEWORD = /\bgo live\b|take (?:this|it) live|\bgtg\b|good to go|\bapproved\b/i;
  var MORE_OF = /^\W*(?:(?:and|also|plus)\s+)?(?:(?:the|this is the|here(?:[’';]?s| is| are)(?: the)?|sharing(?: the)?)\s+)?(?:sample|suggested|mandatory|reference|ref|final)?\s*(?:captions?|cop(?:y|ies)|audio|song|music|mandates?|hashtags?|assets?|creatives?)\b/i;
  var NOSLOTS = /\bno slots?\b|slots? (?:are |is )?(?:full|filled|over|nahi|nhi)/i, SLOT = /\bslots?\b/i, NEWBRIEF = /\bnew bri?ei?f\b|docs\.google/i, NEWBRIEF0 = /\bnew bri?ei?f\b/i;
  var PROMISE = /\b(?:bhej(?:ta|ti|unga|ungi|dunga|dungi)|will (?:send|share)|(?:i.?ll|let me) (?:send|share))\b/i;   // "updated brief bhejta hu" = still to come
  var REPOST = /revised|re-?post|re-?upload|taken? (this |it )?down|delete/i, AGAIN = /\b(need|make|one more|ek aur|another post)\b/i;
  var INS = /insight|creator\.wldd\.in/i, INS_NOT = /\bnew bri?ei?f\b|content direction|key narratives?/i;

  function lc(x) { return String(x || '').toLowerCase().trim(); }
  function insight(t) { return (INS_NOT.test(t) || (/^\W*(?:campaign|brand|objective)\b\s*:?/im.test(t) && /\bobjective\b/i.test(t) && t.length > 250)) && t.indexOf('creator.wldd.in') < 0 ? false : INS.test(t); }
  function clean(t) { return String(t || '').replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?|https?:\/\/\S+/g, ' ').trim(); }
  function noUrl(t) { return String(t || '').replace(/https?:\/\/\S+/g, ' '); }
  function links(t) {
    var out = [], re = /instagram\.com\/(?:stories\/([\w.]+)\/(\d+)|(?:(?!stories\/)[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{8,}))/gi, m;
    while ((m = re.exec(String(t || '')))) out.push(m[2] ? { kind: 'story', code: m[2], user: m[1] } : { kind: /^reel/i.test(m[3]) ? 'reel' : 'post', code: m[4] });
    return out;
  }
  function urlOf(l) { return l.kind === 'story' ? 'https://www.instagram.com/stories/' + (l.user || '') + '/' + l.code + '/' : 'https://www.instagram.com/' + (l.kind === 'reel' ? 'reel' : 'p') + '/' + l.code + '/'; }
  function liveTime(code) { return /^\d+$/.test(code) ? Math.floor((Number(BigInt(code) >> BigInt(23)) + 1314220021721) / 1000) : shortcodeTime(code); }
  function set(a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return o; }
  function common(a, b) { return Object.keys(a).filter(function (k) { return b[k]; }).length; }
  var STOPB = set('brief content campaign context direction reel story post live take please share page pages meme memes today tomorrow caption relevant hashtags with this that from indian theindianmemes'.split(' '));
  function brand(t) { var o = {}; (String(t).replace(/https?:\/\/\S+|@\w+( [A-Z]\w+)?/g, ' ').match(/[A-Z][a-z]{3,}/g) || []).forEach(function (w) { w = w.toLowerCase(); if (!STOPB[w]) o[w] = 1; }); return o; }
  var STOPP = set('campaign brief india indian memes amplification with premium handles named launch post marketing music video'.split(' '));
  function bw(t) { var o = {}; (lc(t).match(/[a-z0-9]{4,}/g) || []).forEach(function (w) { if (!STOPP[w]) o[w] = 1; }); return o; }
  var STOPW = set('the a an and of for to in on is it this that new brief hey please pls take live with can we your our'.split(' '));
  function words(t) { var o = {}; (lc(t).match(/[a-z]{4,}/g) || []).forEach(function (w) { if (!STOPW[w]) o[w] = 1; }); return o; }
  function driveIds(t) { var o = {}; String(t).replace(/(?:folders|d)\/([\w-]{20,})/g, function (m, id) { o[id] = 1; return m; }); return o; }
  function hasPhrase(t, list) { t = lc(noUrl(t)); return (list || []).some(function (p) { return p && t.indexOf(lc(p)) >= 0; }); }
  function day(t) { var d = new Date((t + 19800) * 1000); return d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; }
  function first(n) { return String(n || '').split(' ')[0]; }

  function build(rowsIn, opts) {
    opts = opts || {};
    var H = SMART.helpers, out = [], skipped = [], byChan = {}, all = [];
    // an edited message counts with its newest text (a live link or a page name is sometimes added by editing)
    var edits = {};
    rowsIn.forEach(function (r) { var e = r && r[0] ? String(r[0]).split('|') : []; if (e.length > 2 && String(r[11]) === 'edited') edits[e[0] + '|' + e[1]] = r; });
    rowsIn.forEach(function (r) {
      if (!r || !r[0] || String(r[0]).split('|').length > 2 || String(r[11] || '') === 'deleted') return;   // edited / deleted copies
      var k = String(r[0]).split('|'), ed = edits[r[0]];
      if (ed && String(ed[5]).trim() && String(ed[5]).trim() !== String(r[5]).trim()) { r = r.slice(); r[5] = ed[5]; r[6] = ed[6]; r[8] = ed[8] || r[8]; }
      var m = { r: r, chan: k[0], id: String(Number(k[1])), t: Number(k[1]), who: String(r[4] || ''), text: String(r[5] || ''), file: String(r[8] || ''), reply: r[10] === 'Yes', page: String(r[3] || '') };
      m.th = m.reply ? String(Number(String(r[9] || '').replace(/^'/, ''))) : m.id;
      m.links = links(m.text + (/instagram\.com/.test(m.text) ? '' : ' ' + String(r[6] || '')));
      (byChan[m.chan] = byChan[m.chan] || []).push(m); all.push(m);
    });
    var names = {};
    all.forEach(function (m) {                      // campaign name from an insight request, for the link and for the whole thread
      if (!insight(m.text)) return;
      var x = /Campaign name\s*[-–:]\s*([^\n\/]+?)\s*(?:[-–]\s*https?:\/\/|\n|\/\s|Post link|$)/.exec(m.text); if (!x) return;
      var nm = x[1].replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, '').replace(/^[\s\-–]+|[\s\-–]+$/g, ''); if (!nm) return;
      m.links.forEach(function (l) { if (!names[l.code]) names[l.code] = nm; });
      if (!names['thread:' + m.chan + '|' + m.th]) names['thread:' + m.chan + '|' + m.th] = nm;
    });
    Object.keys(opts.portalNames || {}).forEach(function (c) { names[c] = opts.portalNames[c]; });      // the portal's name wins
    var ctx = { opts: opts, names: names, byChan: byChan, all: all, used: {}, H: H, out: out, skipped: skipped };
    Object.keys(byChan).forEach(function (c) { channel(ctx, c, byChan[c].sort(function (a, b) { return a.t - b.t; })); });
    out.sort(function (a, b) { return a.requestTs - b.requestTs; });
    skipped = ctx.skipped;
    return { requests: out, skipped: skipped, unsure: skipped.filter(function (x) { return x.unsure; }) };
  }

  function channel(ctx, chan, rows) {
    var opts = ctx.opts, H = ctx.H, names = ctx.names, W = opts.words || {};
    var pageUsers = opts.pageUsers || [], fim = opts.fimPages || [];
    var chanPages = {}; rows.forEach(function (m) { m.page.split(/\s*\/\s*/).forEach(function (p) { if (p) chanPages[p] = 1; }); });
    var isFim = rows.some(function (m) { return /page not mentioned/i.test(m.page); }) || fim.some(function (p) { return chanPages[p]; });
    if (isFim) fim.forEach(function (p) { chanPages[p] = 1; });
    var home = pageUsers.filter(function (p) { return chanPages[p]; })[0] || '';
    var posters = POSTERS[home];
    var mine = TEAM_BY_PAGE[isFim ? 'freshindianmemes' : home] || [];
    if (home === 'the.startupjourney') mine = mine.concat(['pradheeksha boopathy', 'namitha']);     // she runs this page; only here: in the other groups Pradheeksha asks for campaigns
    function team(n) { var x = lc(n); return H.isTeam(n, opts) || mine.some(function (t) { return t.indexOf(' ') > 0 ? t === x : t === x.split(' ')[0]; }); }
    function poster(n) { n = lc(n); return posters ? named(posters, n) : team(n) || n === ALSO_POSTS; }
    function bot(n) { return /^(ops assistant|campaign desk|campaign tracker)$/i.test(n); }
    function side(n) { return team(n) || bot(n); }                    // not the requester's side
    function owner(l) { return l.kind === 'story' ? l.user || '' : (opts.ownerOf ? opts.ownerOf(l.code) : '') || ''; }
    function ours(u) { return pageUsers.indexOf(u) >= 0; }
    function asset(m) { return !!m.file || /drive\.google|docs\.google|\.pdf/.test(m.text); }
    function tagonly(m) { return !clean(m.text) && !asset(m); }
    function full(m) { var c = clean(m.text); return (c.length > 250 && BRIEF.test(m.text)) || (asset(m) && ASK.test(m.text)); }
    function isStory(t) { return (clean(t).length > 250 ? STORYPOST : STORY).test(t); }
    var PAGEWORD = {}; pageUsers.forEach(function (p) { PAGEWORD[p] = p; PAGEWORD[p.replace(/[^a-z.]/g, '')] = p; PAGEWORD[p.replace(/[^a-z]/g, '')] = p; });
    Object.keys(ALIAS).forEach(function (k) { if (ours(ALIAS[k])) PAGEWORD[k] = ALIAS[k]; });

    // ---- 1) batches: the same person's messages in a row are one message, and their threads are read together ----
    var rep = {}; rows.forEach(function (m) { if (m.reply) (rep[m.th] = rep[m.th] || []).push(m); });
    function ownLink(m) { return (rep[m.id] || []).some(function (x) { return poster(x.who) && x.links.length; }); }
    var runs = [];
    rows.forEach(function (m) {
      if (m.reply) return;
      var run = runs[runs.length - 1], p = run && run[run.length - 1];
      if (p && p.who === m.who && m.t - p.t <= GAP && !insight(m.text) && (!run.some(function (x) { return insight(x.text); }) || tagonly(m))) { run.push(m); return; }
      // (user, 25 Dec 2026) "sample caption…", "mandatory audio…", "here's the asset" from the SAME person belongs to that person's message
      // above it, also some minutes or messages later: one request. From anybody else it is not joined.
      if (MORE_OF.test(clean(m.text)) && !insight(m.text) && !ASK.test(m.text) && !full(m) && !NEWBRIEF0.test(m.text)) {
        var up = runs.slice(-5).filter(function (r) { var l = r[r.length - 1]; return r[0].who === m.who && m.t - l.t <= DAY && !r.some(function (x) { return insight(x.text); }); }).pop();
        if (up) { up.push(m); return; }
      }
      runs.push([m]);
    });
    var batches = [];
    runs.forEach(function (run) {
      var cur = [run[0]], firstOwner = ownLink(run[0]);
      for (var i = 1; i < run.length; i++) {
        var m = run[i], split = false;
        if (cur.some(ownLink) && run.slice(i).some(ownLink)) split = firstOwner ? ownLink(m) : true;     // two links = two campaigns
        else if (full(m) && cur.some(full)) split = true;                                                  // two full asks
        if (split) { batches.push(cur); cur = [m]; } else cur.push(m);
      }
      batches.push(cur);
    });
    var canon = {}, batchOf = {}, byth = {};
    batches.forEach(function (b) { b.forEach(function (m) { canon[m.id] = b[0].id; }); batchOf[b[0].id] = b; });
    rows.forEach(function (m) { m.th = canon[m.th] || m.th; (byth[m.th] = byth[m.th] || []).push(m); });

    // ---- 2) Table 1: live links (only from the people who post) ----
    var L = [], seen = {};
    rows.forEach(function (m) {
      if (SAMPLE.test(m.text) && poster(m.who)) return;
      m.links.forEach(function (l) {
        if (seen[l.code]) { var z = seen[l.code]; if (z !== 1 && m.reply && z.th !== m.th && poster(m.who)) z.again = m.th; return; }
        if (ctx.used[l.code]) return;
        var o = owner(l);
        if (!poster(m.who) && !(POSTERS[o] && named(POSTERS[o], m.who))) return;      // or the manager of the link's own page, in another page's channel
        if (o && !ours(o)) return;                                    // a brand's or client's own post
        ctx.used[l.code] = 1;
        L.push(seen[l.code] = { code: l.code, kind: l.kind, user: l.user, t: m.t, th: m.th, page: o, by: m.who, m: m });
      });
    });

    // ---- 3) Table 2: requests ----
    function nearAsset(m) { return (batchOf[m.th] || []).some(function (x) { return x.who === m.who && asset(x); }) || byth[m.th].some(function (x) { return x !== m && x.who === m.who && x.t >= m.t && asset(x); }); }
    function slotOnly(m) { return SLOT.test(m.text) && !ASK.test(m.text.replace(/\bslots?\b/gi, ' ')) && !asset(m) && !nearAsset(m) && !NOSLOTS.test(m.text); }
    function tagsTeam(t) { return (String(t).match(/@[A-Z][\w.]*(?: [A-Z][\w.]*)?/g) || []).some(function (x) { return H.isTeamTag(x.slice(1), opts); }); }
    function asky(m) {
      var t = m.text, c = clean(t);
      if (team(m.who) || bot(m.who) || (posters && poster(m.who) && lc(m.who) !== ALSO_POSTS)) return false;
      if (insight(t)) return false;
      if (lc(m.who) === ALSO_POSTS && INVITE.test(t) && !asset(m)) return false;
      if (m.reply && !asset(m) && !STORY.test(t) && byth[m.th][0] && !byth[m.th][0].reply && insight(byth[m.th][0].text)) return false;      // "please upload it asap" under an insight request
      if (H.repostOnly(t)) return false;                              // Instagram repost / comment asks are not posts
      if (hasPhrase(t, W.not) && !hasPhrase(t, W.req) && !ASK.test(t)) return false;
      if (DONT.test(t) && !ASK.test(t.replace(new RegExp(DONT.source, 'gi'), ' ')) && !asset(m)) return false;
      if (POINTER.test(t) && !asset(m) && c.length < 120) return false;
      var long = c.length > 250 && BRIEF.test(t);
      if (CHASER.test(c) && !(STORY.test(c) && ASK.test(c)) && !asset(m) && !long && c.length < 80) return false;
      if (slotOnly(m)) return true;                                     // (user, 25 Dec 2026) asking for a slot, or asking if there is one, is a request too
      if (m.reply && EDIT.test(c) && !STORY.test(c)) return false;     // approval / edit of the thread's request
      return ASK.test(t) || long || hasPhrase(t, W.req) || (asset(m) && !m.reply && tagsTeam(t));
    }
    function hasStop(t) { return STATUS.some(function (s) { return s[1] === 'Cancelled' && s[0].test(t); }); }
    function stopped(a, t) {                                           // the stopped ask is finished: Cancelled, nothing later joins it
      var end = Math.min(t, a.until || t);
      var m = byth[a.th].filter(function (x) { return x.t > a.t && x.t < end && !side(x.who) && hasStop(x.text); });
      return m.length > 0 && !byth[a.th].some(function (x) { return poster(x.who) && x.t > a.t && x.t < m[0].t && x.links.length; });
    }
    function brief(m) { return !side(m.who) && !insight(m.text) && clean(m.text).length > 250 && (BRIEF.test(m.text) || ASK.test(m.text)); }
    function closed(a, t) { return byth[a.th].some(function (x) { return poster(x.who) && x.t < t && x.links.length; }); }
    var R = [], byreq = {}, n = 0;
    function make(m, k) {
      var q = { id: ++n, m: m, t: m.t, who: m.who, text: clean(m.text).slice(0, 60), full: m.text, th: m.th, story: isStory(m.text), page: m.page, asset: asset(m), links: [], notes: [], group: n };
      Object.keys(k || {}).forEach(function (x) { q[x] = k[x]; }); R.push(q); return q;
    }
    rows.forEach(function (m) {
      var ex = byreq[m.th] = byreq[m.th] || [];
      var again = m.reply ? ex.filter(function (x) { return !x.until && x.who === m.who && stopped(x, m.t); }) : [];
      if (again.length && (brief(m) || (asky(m) && !(PROMISE.test(m.text) && !asset(m))))) {
        again.forEach(function (x) { x.until = m.t; });
        ex.push(make(m, { notes: ['asked again after it was stopped'] })); return;
      }
      if (!m.reply && batchOf[m.id] && asset(m) && /\bslide ?\d/i.test(m.text) && !ASK.test(m.text) && clean(m.text).length < 80 && !NEWBRIEF.test(m.text)) {      // "slide 2 yeh video hain" some minutes later = more of the same request
        var last = R.filter(function (x) { return x.who === m.who && !x.story && m.t - x.t > 0 && m.t - x.t <= 900; }).pop();
        if (last) { (last.also = last.also || []).push(m.th); ex.push(last); return; }
      }
      // the page team shows its draft in a NEW message and the requester answers there ("use this caption and go live"): his one open request
      if (m.reply && !ex.length && !side(m.who) && LIVEWORD.test(m.text) && byth[m.th][0] && !byth[m.th][0].reply && side(byth[m.th][0].who) && !insight(byth[m.th][0].text)) {
        var hisOpen = R.filter(function (a) { return a.who === m.who && !a.story && m.t - a.t > 0 && m.t - a.t <= 3 * DAY && !stopped(a, m.t) && !closed(a, m.t); });
        if (hisOpen.length === 1) { (hisOpen[0].also = hisOpen[0].also || []).push(m.th); ex.push(hisOpen[0]); return; }
      }
      var nthAsk = m.reply && ex.length && !side(m.who) && !team(m.who) && !STORY.test(m.text) && nth(m.text) && !CHASER.test(clean(m.text)) && (asset(m) || ASK.test(m.text) || /\b(?:can|could|pls|please)\s+(?:u|you|ya)?\b/i.test(m.text));
      if (nthAsk) {                                                    // its own row, once for each "2nd", "3rd"… of the thread
        var no = nth(m.text);
        if (!ex.some(function (x) { return x.nth === no; })) ex.push(make(m, { group: ex[0].group, page: ex[0].page, nth: no, notes: ['one more post asked in thread'] }));
        return;
      }
      if (!asky(m) && !(m.reply && ex.length && !side(m.who) && ANOTHER.test(m.text))) {
        if (!m.reply && !side(m.who) && !insight(m.text) && !tagonly(m) && batchOf[m.id]) skip(m);
        return;
      }
      if (ex.length) {
        var base = ex[0], homeOf = base.page.split(/\s*\/\s*/);
        var named = (m.text.toLowerCase().match(/[a-z.]+/g) || []).map(function (w) { return PAGEWORD[w]; }).filter(function (p) { return p && homeOf.indexOf(p) < 0 && !(isFim && chanPages[p]); });
        var nStory = ex.filter(function (x) { return x.story; }).length, nLive = 0;
        byth[m.th].forEach(function (x) { if (poster(x.who) && x.t < m.t) x.links.forEach(function (l) { if (l.kind === 'story') nLive++; }); });
        if (!STORY.test(m.text) && MORE.test(m.text) && !team(m.who) && ex.every(function (x) { return m.t - x.t > DAY / 2; })) { ex.push(make(m, { group: base.group, page: base.page, notes: ['one more post asked in thread'] })); return; }
        if (STORY.test(m.text) && nStory <= nLive) ex.push(make(m, { story: true, group: base.group, page: base.page, notes: ['extra story ask in thread'] }));
        named.filter(function (p, i) { return named.indexOf(p) === i; }).forEach(function (p) { if (!ex.some(function (x) { return x.page === p; })) ex.push(make(m, { page: p, away: true, group: base.group, notes: ['page named in thread'] })); });
        return;
      }
      var top = byth[m.th][0];
      if (m.reply && !STORY.test(m.text) && !asset(m) && !NEWBRIEF.test(m.text) && clean(m.text).length < 80 && top.who === m.who && !top.reply && !insight(top.text)) {
        var op = R.filter(function (a) { return a.who === m.who && !a.story && m.t - a.t > 0 && m.t - a.t <= 3 * DAY && !stopped(a, m.t) && !closed(a, m.t); });
        if (op.length === 1 && !op[0].followup) { op[0].followup = { th: m.th }; op[0].notes.push('asked again'); ex.push(op[0]); return; }
      }
      // the ask came in a reply, but the brief or the asset is above it in the same thread: that message is the request
      if (m.reply && !STORY.test(m.text)) {
        var up = byth[m.th].filter(function (x) { return x.t < m.t && !side(x.who) && !(posters && poster(x.who)) && !insight(x.text) && !tagonly(x) && (asset(x) || clean(x.text).length > 250); })[0];
        if (up && (up.who === m.who || !up.reply) && !hasStop(up.text)) { ex.push(make(up, { page: m.page })); return; }
        if (top && !top.reply && side(top.who)) {                      // "@Aditi taking this live, is it okay?" from the page team = about her open request
          var mineOpen = R.filter(function (a) { return a.who === m.who && !a.story && m.t - a.t > 0 && m.t - a.t <= 3 * DAY && !stopped(a, m.t) && !closed(a, m.t); });
          if (mineOpen.length === 1) { (mineOpen[0].also = mineOpen[0].also || []).push(m.th); ex.push(mineOpen[0]); return; }
        }
      }
      var q = make(m); ex.push(q);
      if (!m.reply && !q.asset && !batchOf[m.th].some(asset) && clean(m.text).length < 80) {
        var k0 = batches.indexOf(batchOf[m.th]), pb = null;
        for (var kk = k0 - 1; kk >= 0 && m.t - batches[kk][batches[kk].length - 1].t <= 900; kk--) if (batches[kk][0].who === m.who) { pb = batches[kk]; break; }
        if (pb && pb.some(asset) && !(byreq[pb[0].id] || []).length && !pb.some(function (x) { return insight(x.text); })) { q.also = [m.th]; q.th = pb[0].id; (byreq[q.th] = byreq[q.th] || []).push(q); }
      }
      if (!m.reply) {
        var b = batchOf[q.th].filter(function (x) { return !tagonly(x); }); if (!b.length) b = [m];
        q.m = b[0]; q.t = b[0].t;                                      // time = the first real message of the batch
        q.asset = b.some(asset); q.full = b.map(function (x) { return x.text; }).join('\n'); q.text = b.map(function (x) { return clean(x.text); }).join(' ').slice(0, 60);
      }
    });
    // page said only in the file name (freshindianmemes.jpeg), or another page of ours: "take it live on sarcaxmind" in this channel
    R.forEach(function (q) {
      var b = batchOf[q.th] || [q.m], hit = function (t) { var o = []; (String(t).toLowerCase().match(/[a-z._]+/g) || []).forEach(function (w) { var p = PAGEWORD[w.replace(/\.(jpe?g|png|mp4|mov|pdf)$/, '').replace(/[.]+$/, '')]; if (p && o.indexOf(p) < 0) o.push(p); }); return o; };
      if (/page not mentioned/i.test(q.page)) { var f = hit(b.map(function (x) { return x.file; }).join(' ')).filter(function (p) { return fim.indexOf(p) >= 0; }); if (f.length === 1) q.page = f[0]; return; }
      if (q.m.reply || q.away || isFim) return;
      var o = /\b(?:live|post|this)\s+(?:it\s+|this\s+)?(?:on|for)\s+@?([a-z._]+)/i.exec(q.full), p = o && PAGEWORD[o[1].toLowerCase().replace(/[.]+$/, '')];
      if (p && !chanPages[p]) q.page = p;
    });
    function skip(m) {
      var b = batchOf[m.id]; if (b[0] !== m && !(tagonly(b[0]) && b.filter(function (x) { return !tagonly(x); })[0] === m)) return;
      var text = b.map(function (x) { return x.text; }).join('\n'), thr = byth[m.th].filter(function (x) { return x.reply; });
      var w = clean(text).split(/\s+/).filter(Boolean).length;
      ctx.skipped.push({ _th: chan + '|' + m.th, unsure: !(w < 3 && !b.some(asset)) && !H.chatter(text) && !H.repostOnly(text), key: String(m.r[0]), requestTs: m.t, request: H.fmt(m.t), page: m.page, from: m.who, slack: H.slackLink(opts.workspace, m.r), text: text.slice(0, 1500),
        thread: thr.slice(0, 25).map(function (y) { return y.who + ': ' + y.text.slice(0, 200); }).join('\n'), files: b.map(function (x) { return x.file; }).filter(String).join(', '), why: 'no clear ask' });
    }
    ctx.skipped = ctx.skipped.filter(function (x) { return !(x._th.indexOf(chan + '|') === 0 && (byreq[x._th.slice(chan.length + 1)] || []).length); });
    function live(q) { return !q.dead; }
    function byT() { return R.slice().sort(function (a, b) { return a.t - b.t || a.id - b.id; }); }
    // the asset for an open brief joins that brief (same person, two brand words in common)
    byT().forEach(function (q) {
      if (q.story || q.nth || NEWBRIEF0.test(q.full) || BRIEF.test(q.full)) return;     // a "2nd deliverable" ask is one more post, never the same one
      R.some(function (a) {
        if (a === q || a.dead || a.followup || a.who !== q.who || a.story || !(q.t - a.t > 0 && q.t - a.t <= 5 * DAY) || !(a.full.length > 250 && BRIEF.test(a.full)) || closed(a, q.t) || stopped(a, q.t)) return false;
        if (byth[a.th].some(function (x) { return x.who === a.who && x.t > a.t && x.t < q.t && APPROVED.test(x.text); })) return false;       // it already has its own approved draft
        if (common(brand(a.full), brand(q.full)) < 2) return false;
        q.dead = true; a.followup = { th: q.th }; a.notes.push('asset came later'); return true;
      });
    });
    R = R.filter(live);
    function batchText(q) { return (batchOf[q.th] || []).map(function (x) { return x.text; }).join(' '); }
    // the same drive / doc link again with "shared earlier / got missed" = the same request
    byT().forEach(function (q) {
      var b = batchText(q) || q.full; if (!RESEND.test(b) || NEWBRIEF0.test(b)) return;
      R.some(function (a) {
        if (a === q || a.dead || a.who !== q.who || !(q.t - a.t > 0 && q.t - a.t <= 20 * DAY) || stopped(a, q.t) || !common(driveIds(b), driveIds(batchText(a)))) return false;
        q.dead = true; a.notes.push('sent again'); return true;
      });
    });
    R = R.filter(live);
    // a short "please take it live" with no new brief, after an announcement that had no asset and no link = the same request
    byT().forEach(function (q) {
      if (q.dead || q.nth) return;
      R.some(function (a) {
        if (a === q || a.dead || a.who !== q.who || !(q.t - a.t > 0 && q.t - a.t <= 20 * DAY)) return false;
        // a slot ask is its own request (user, 25 Dec 2026). Only what the same person sends within a day after it can be its content, and Claude looks at that
        if (slotOnly(q.m) || (slotOnly(a.m) && q.t - a.t > DAY)) return false;
        var bare = !q.asset && q.t - a.t <= 3 * DAY && !links(q.full).length && !/https?:/.test(q.full) && R.filter(function (x) { return x !== q && !x.dead && x.who === q.who && !x.story && x.t < q.t && q.t - x.t <= 3 * DAY && !closed(x, q.t) && !stopped(x, q.t); }).length === 1;
        if (!bare && (a.asset || byth[a.th].some(function (x) { return x.who === a.who && x.t < q.t && asset(x); }))) return false;
        if (closed(a, q.t) || stopped(a, q.t)) return false;
        if (NEWBRIEF.test(q.full) || (bare ? clean(q.full).length >= 110 : q.text.length >= 60) || BRIEF.test(q.text) || q.story || links(q.text).length) return false;
        if (slotOnly(a.m)) a.slotThen = q.t;
        q.dead = true; a.followup = { th: q.th }; a.notes.push('follow-up'); return true;
      });
    });
    R = R.filter(live);
    // one request per page when the message names several pages of this channel (Fresh Indian Memes)
    R.slice().forEach(function (q) {
      var pg = q.page.split(/\s*\/\s*/).filter(ours); if (pg.length < 2) return;
      q.page = pg[0];
      pg.slice(1).forEach(function (p) { var c = {}; Object.keys(q).forEach(function (k) { c[k] = q[k]; }); c.id = ++n; c.page = p; c.links = []; c.notes = q.notes.slice(); R.push(c); });
    });

    L.forEach(function (l) {                                          // sent under the wrong request first, then again under the right one (same person asked both)
      if (!l.again) return; var a = R.filter(function (q) { return q.th === l.th; })[0], b = R.filter(function (q) { return q.th === l.again; })[0];
      if (a && b && a !== b && a.who === b.who && b.t < l.t && !L.some(function (x) { return x !== l && x.th === l.again; })) l.th = l.again;
    });
    // ---- 4) match every link to its request ----
    function pageOk(q, l) {
      if (!l.page) return !q.away;
      return q.page === l.page || (/page not mentioned/i.test(q.page) && fim.indexOf(l.page) >= 0);
    }
    // asked in this channel for another page of ours, and that page's link came in the same thread: the request belongs to that page
    L.forEach(function (l) {
      if (!l.page) return;
      var own = R.filter(function (q) { return q.th === l.th && q.t <= l.t + 1 && !q.until; }); if (!own.length || own.some(function (q) { return pageOk(q, l); })) return;
      var q = own.filter(function (q) { return (String(q.full).toLowerCase().match(/[a-z.]+/g) || []).some(function (w) { return PAGEWORD[w.replace(/\.+$/, '')] === l.page; }); })[0];
      if (q && !L.some(function (x) { return x.th === q.th && pageOk(q, x); })) q.page = l.page;
    });
    L.forEach(function (l) {
      if (!l.m.reply || R.some(function (q) { return (q.th === l.th || (q.followup && q.followup.th === l.th) || (q.also && q.also.indexOf(l.th) >= 0)) && q.t <= l.t; })) return;
      var root = byth[l.th][0]; if (!root || root.reply || side(root.who) || (posters && poster(root.who)) || insight(root.text)) return;
      var own = (batchOf[root.id] || [root]), as = own.concat(byth[l.th].filter(function (x) { return x.who === root.who && x.t < l.t; }));
      if (!as.some(function (x) { return asset(x) || ASK.test(x.text) || /\blive\b/i.test(x.text); }) || own.some(function (x) { return CHASER.test(clean(x.text)); })) return;
      if (R.some(function (q) { return q.who === root.who && !q.story && root.t - q.t > 0 && root.t - q.t <= DAY && !closed(q, l.t); })) return;      // more pictures for the request just before
      make(own[0], { asset: true, notes: ['asked with a picture only'] });
    });
    L.sort(function (a, b) { return a.t - b.t; }).forEach(function (l) {
      var st = l.kind === 'story';
      var cand = R.filter(function (q) { return (q.th === l.th || (q.followup && q.followup.th === l.th) || (q.also && q.also.indexOf(l.th) >= 0)) && q.t <= l.t + 1 && !q.until && pageOk(q, l); });
      if (!cand.length && isFim && l.page && l.m.reply) {                // four pages in one channel: the link in the request's own thread belongs to it, even if another of the four posted it
        cand = R.filter(function (q) { return q.th === l.th && q.t <= l.t + 1 && !q.until && !q.links.length && !q.away && fim.indexOf(q.page) >= 0; }); if (cand.length !== 1) cand = [];
      }
      if (cand.some(function (x) { return x.story === st; })) cand = cand.filter(function (q) { return q.story === st; });
      var how = 'Same thread';
      if (!cand.length && !st) {                                       // the link sits under a later message of the same person
        var root = byth[l.th].filter(function (x) { return !x.reply; })[0];
        var op = root ? R.filter(function (q) { return q.who === root.who && !q.links.length && !q.story && !q.until && !q.away && pageOk(q, l) && l.t - q.t > 0 && l.t - q.t <= 20 * DAY && !byth[q.th].some(function (x) { return poster(x.who) && x.links.length; }); }) : [];
        if (op.length === 1) { cand = op; how = 'Conversation flow'; op[0].notes.push('link in the next thread of the same person'); if (l.t - op[0].t > DAY) op[0].doubt = true; }
      }
      // the link was posted as a new message, not in a thread: joined only when ONE request of the last 72 hours is open, and still
      // checked with the caption / OCR. Several open ones → no guess here: caption, portal name and OCR decide, else "To check".
      if (!cand.length && !l.m.reply) {
        var open = R.filter(function (q) { return !q.links.length && !q.until && !q.away && q.story === st && pageOk(q, l) && l.t - q.t > 0 && l.t - q.t <= 72 * 3600 && !stopped(q, l.t); });
        var nm = names[l.code] ? bw(names[l.code]) : null;
        // asked inside a thread ("as a story also"): the brand is in the thread, not in that message
        if (open.length === 1 && !(nm && Object.keys(nm).length && !common(nm, bw(open[0].m.reply ? byth[open[0].th].filter(function (x) { return x.t <= l.t && !side(x.who); }).map(function (x) { return x.text; }).join(' ') : open[0].full)))) { cand = open; how = 'Conversation flow'; open[0].notes.push('link as a new message'); open[0].doubt = true; }
        else l.maybe = open.sort(function (a, b) { return a.t - b.t; }).slice(-3);
      }
      if (!cand.length) return;
      var want = cand.filter(function (q) { return q.story === st && !q.links.length; }), pick;
      function copy(q, k) { var c = {}; Object.keys(q).forEach(function (x) { c[x] = q[x]; }); c.id = ++n; c.links = []; delete c.old; Object.keys(k).forEach(function (x) { c[x] = k[x]; }); R.push(c); return c; }
      if (st && !want.length) pick = copy(cand[0], { story: true, notes: ['story link, no story ask'] });
      else pick = (want.length ? want : cand).slice(-1)[0];
      if (want.length > 1 && want.some(function (q) { return q.nth; })) { pick = want[0]; pick.doubt = true; }   // "2nd deliverable" open in the same thread: the first link goes to the first ask, and Claude checks it

      if (pick.links.length) {                                         // one live link = one row
        var since = byth[pick.th].filter(function (x) { return x.t > pick.last && x.t <= l.t; });
        if (since.some(function (x) { return REPOST.test(x.text); })) { pick.old = (pick.old || []).concat(pick.links); pick.links = []; }
        else {
          var ask = since.filter(function (x) { return x.who === pick.who && AGAIN.test(x.text); })[0];
          pick = copy(pick, ask ? { notes: ['second post in the same thread'], t: ask.t, m: ask, text: clean(ask.text).slice(0, 60) } : { notes: ['second post in the same thread'] });
        }
      }
      pick.links.push(l); pick.last = l.t; pick.how = pick.how || how; l.req = pick;
      if (l.page) pick.page = l.page;
    });

    // (user, 25 Dec 2026) a link of ANOTHER page of ours in the request's own thread: not joined and no row of its own here.
    // The request stays Pending and the question goes to the page manager: is this link right or wrong?
    L.forEach(function (l) {
      if (l.req || !l.page || !l.m.reply || isFim) return;
      var q = R.filter(function (x) { return x.th === l.th && x.t <= l.t + 1 && !x.until && !x.away && (l.kind === 'story') === !!x.story && ours(x.page) && x.page !== l.page; }).sort(function (x, y) { return y.links.length - x.links.length; }).pop();   // the one with no link yet first
      if (!q) return;
      l.req = q; (q.wrong = q.wrong || []).push(l); delete ctx.used[l.code];         // that page's own channel may still use the link
    });
    // ---- 5) status, from the requester's side; "on hold" also from the page team ----
    R.forEach(function (q) {
      if (q.links.length) { q.status = 'Live'; return; }
      var st = '';
      byth[q.th].forEach(function (x) {
        if (x.t < q.t || (q.until && x.t >= q.until)) return;
        // (user, 30 Dec 2026) the page team SAYS it is on hold ("This on hold") → On hold. A question ("is this on hold?") changes nothing.
        if (team(x.who)) { if (teamHold(x.text)) st = 'On hold'; return; }
        var hit = false; STATUS.forEach(function (s) { if (s[0].test(x.text)) { st = s[1]; hit = true; } });
        if (!hit && st === 'On hold' && ASK.test(x.text)) st = '';      // hold lifted by a new "take it live"
      });
      q.status = st || 'Pending';
    });
    // a page named inside another page's thread: look in THAT page's channel first; asked there → counted there, no row here
    R = R.filter(function (q) {
      if (!q.away) return true;
      var base = R.filter(function (x) { return x.group === q.group && !x.away; })[0]; if (!base) return true;
      var bt = words(byth[base.th].filter(function (x) { return !x.reply; }).map(function (x) { return x.text; }).join(' '));
      return !ctx.all.some(function (m) { return m.chan !== chan && !m.reply && m.page.split(/\s*\/\s*/).indexOf(q.page) >= 0 && Math.abs(m.t - base.t) <= 3 * DAY && common(words(m.text), bt) >= 2; });
    });

    // ---- 6) portal: a request with no link takes the portal card's link; links only in an insight request ----
    var portal = opts.portal || {};
    var insightRows = rows.filter(function (m) { return insight(m.text); });
    R.forEach(function (q) { q.name = nameOf(q); });
    R.forEach(function (q) { if (q.name === 'Not named') { var g = R.filter(function (x) { return x.group === q.group && x.name !== 'Not named'; })[0]; if (g) q.name = g.name; } });
    R.forEach(function (q) {
      if (!/^(Pending|On hold)$/.test(q.status) || q.links.length || q.until) return;
      var ins = {}; insightRows.forEach(function (m) { if (m.who === q.who) m.links.forEach(function (l) { if (!ctx.used[l.code]) ins[l.code] = l; }); });
      var qw = bw(q.name), hit = Object.keys(portal).filter(function (c) {
        var k = portal[c], t = liveTime(c);
        if (ctx.used[c] || k.wa || (k.page && k.page !== q.page) || !(t - q.t > 0 && t - q.t <= 20 * DAY) || (/^\d+$/.test(c) !== !!q.story)) return false;
        return (ins[c] && t - q.t <= 3 * DAY) || common(qw, bw(k.name)) >= 2;
      });
      if (hit.length !== 1) return;
      var c = hit[0], l = ins[c] || { kind: /^\d+$/.test(c) ? 'story' : 'post', code: c, user: q.page };
      q.links = [{ code: c, kind: l.kind, user: l.user, t: liveTime(c) }]; q.status = 'Live'; q.how = 'Portal name'; q.name = portal[c].name || q.name; q.fromPortal = ins[c] ? 'insight' : 'only'; ctx.used[c] = 1;
    });
    // the requester's own insight request has a post that went live within 3 days of the ask → a doubt for Claude, never a sure match
    R.forEach(function (q) {
      if (!/^(Pending|On hold)$/.test(q.status) || q.story || q.links.length) return;
      var c = {}; insightRows.forEach(function (m) { if (m.who === q.who) m.links.forEach(function (l) { var d = liveTime(l.code) - q.t; if (l.kind !== 'story' && !ctx.used[l.code] && d > 0 && d <= 3 * DAY) c[l.code] = 1; }); });
      c = Object.keys(c); if (c.length === 1) q.maybe = c[0];
    });
    var inlog = {}; ctx.all.forEach(function (m) { if (m.chan === chan ? poster(m.who) : team(m.who) || lc(m.who) === ALSO_POSTS) m.links.forEach(function (l) { inlog[l.code] = 1; }); });
    if (opts.known) insightRows.forEach(function (m) {                 // in no month's data at all → its own row, Source Portal
      if (poster(m.who) || byth[m.th].some(function (x) { return /\bwrong\b.{0,12}\blink|no post submission/i.test(x.text); })) return;
      links(m.text.replace(/\S*stories\/highlights\S*/g, '')).forEach(function (l) {
        var t = liveTime(l.code), o = owner(l) || (isFim ? '' : home);
        if (ctx.used[l.code] || inlog[l.code] || opts.known[l.code] || !t || !(m.t - t > 0 && m.t - t <= 60 * DAY) || (o && !ours(o))) return;
        ctx.used[l.code] = 1;
        R.push({ id: ++n, m: m, t: t, who: '', text: '', full: '', th: m.th, story: l.kind === 'story', page: o, links: [{ code: l.code, kind: l.kind, user: l.user, t: t }], notes: [], group: -n, name: names[l.code] || 'Not named', status: 'Live', fromPortal: 'insight-only', how: 'Insight request', asked: m });
      });
    });

    // ---- 7) names, notes and the rows ----
    function nameOf(q) {
      var nm = ''; q.links.forEach(function (l) { nm = nm || names[l.code] || ''; });
      if (!nm && q.story) links(q.full).forEach(function (l) { nm = nm || names[l.code] || ''; });
      nm = nm || names['thread:' + chan + '|' + q.th] || title(q);
      if (nm) return nm;
      var b = (batchOf[q.th] || [q.m]);
      nm = H.nameFromText(b.map(function (x) { return x.text; }), b.map(function (x) { return x.file; }).join(', ').split(/,\s*/).filter(Boolean));
      return !nm || /^\W*premium handles brief\W*$/i.test(nm) ? 'Not named' : nm;
    }
    function title(q) {
      var th = byth[q.th], t = th.filter(function (x) { return !x.reply; }).concat(th.filter(function (x) { return Math.abs(x.t - q.t) <= 600 && x.who === q.who; })).map(function (x) { return x.text; }).join('\n');
      var ls = t.split('\n'), i, m;
      for (i = 0; i < ls.length; i++) { var s = ls[i].replace(/^[ *_]+|[ *_]+$/g, ''); if (s.length > 8 && s.toUpperCase() === s && /[A-Z]{3}/.test(s) && s.indexOf('HTTP') < 0) return s.toLowerCase().replace(/(^|[^a-z'’])([a-z])/g, function (x, a, b) { return a + b.toUpperCase(); }).replace(' Brief', ''); }
      var rx = [/^\W*Campaign\s*:\s*([^\n]+)/im, /^\W*Brand\s*[-:]\s*([^\n]+)/im, /_?Brief\s*:\s*([^_\n]+)/im, /(Premium Handles Brief\s*[–-]\s*[^\n]+)/im];
      function trim(x) { return x.replace(/^[ ._*]+|[ ._*]+$/g, ''); }
      for (i = 0; i < rx.length; i++) { m = rx[i].exec(t); if (m && !/^premium handles brief$/i.test(trim(m[1])) && !/^https?:/i.test(trim(m[1]))) return trim(m[1]); }
      m = /^\W*([A-Z][^\n]{5,70}?)\s+brief\W*$/im.exec(noUrl(t)); if (m && !/\b(new|hey|hi|sharing)\b/i.test(m[1])) return trim(m[1]);
      m = /for (?:the )?campaign\s*:\s*([^\n]+)/i.exec(t); if (m) return trim(m[1]);
      m = /#(\w{4,})/.exec(noUrl(t)); if (m) return m[1].replace(/([a-z])(?=[A-Z])/g, '$1 ');
      var acc = null, re = /instagram\.com\/([\w.]+)\/?(?=[\s|>]|$)/g;
      while ((m = re.exec(t))) if (!/^(p|reel|reels|stories)$/.test(m[1]) && !ours(m[1])) { acc = m[1]; break; }
      if (acc) { acc = acc.split('.')[0]; return acc.charAt(0).toUpperCase() + acc.slice(1).toLowerCase(); }
      var f = th.filter(function (x) { return x.who === q.who && /brief/i.test(x.file) && !/^\W*premium handles brief\W*$/i.test(x.file); })[0];
      return f ? f.file.split(',')[0].replace(/\.(pdf|docx?)$|\(\d\)/gi, '').trim() : '';
    }
    function quote(x) { var t = clean(x.text.replace(/:[a-z_\-]+(?:::[a-z\-0-9]+)?:/g, '')).replace(/\s+/g, ' ').replace(/^[ .@]+|[ .@]+$/g, ''); return first(x.who) + ': "' + (t.length > 118 ? t.slice(0, 117).replace(/\s\S*$/, '') + '…' : t) + '"'; }
    var A1 = /\bgtg\b|good to go|\bgo live\b|take (this|it) live|\bapproved\b|\bany ?one (?:in|of|from|works|is fine|will do)\b|\b(?:either|both) (?:works?|is fine|are fine)\b/i, NOSLOT = /not possible|no slots?\b|too many|can.?t guarantee|slot issue|nopes/i;
    var STILL = /cancelled right|still active|is (it|this) cancelled/i, FWD = /shar(ing|ed) (it )?ahead|awaiting feedback|getting back|^checking|^sharing/i, REFUSE = /won.?t work|not relevant|can.?t take this/i;
    function whyPending(q, th) {
      var st = '';
      th.forEach(function (x) {
        if (x.t <= q.t || bot(x.who)) return;
        var pg = team(x.who), t = clean(x.text), d = day(x.t), file = !!x.file || /slack\.com\/files|\bF0[A-Z0-9]{8,}/.test(x.text);
        if (STILL.test(t)) st = first(x.who) + ' asked on ' + d + ' if it is still on, no reply yet';
        else if (pg && /\bon hold\b/i.test(t)) st = first(x.who) + ' (page team) wrote it is on hold on ' + d + ', requester has not confirmed';
        else if (pg && NOSLOT.test(t)) st = (/^Approved/.test(st) ? 'Approved, but no slot' : 'No slot') + ' on ' + d;
        else if (pg && file) st = 'Draft shared on ' + d + ', waiting for approval';
        else if (!pg && A1.test(t)) st = 'Approved on ' + d + ', not posted yet';
        else if (!pg && /^Draft/.test(st) && FWD.test(t)) st = 'Draft is with the client since ' + d;
        else if (!pg && /^Draft/.test(st) && t.length > 12 && !CHASER.test(t)) st = 'Changes asked on ' + d + ', new draft pending';
        else if (pg && t && (!st || / \(page team\) replied on /.test(st))) st = first(x.who) + ' (page team) replied on ' + d + ', not posted yet';   // any other reply of the page team: never "no reply"
      });
      return st || 'No reply from the page team yet';
    }
    function notes(q) {
      if (q.fromPortal === 'insight-only') { var d = new Date((q.asked.t + 19800) * 1000), z = function (x) { return ('0' + x).slice(-2); }; return 'Added from the insight request of ' + first(q.asked.who) + ' (' + z(d.getUTCDate()) + '-' + z(d.getUTCMonth() + 1) + '); no request found on Slack or WhatsApp'; }
      // one request can be several messages (brief, then the sample caption some minutes later): a reply can sit under any of them
      var more = q.m.reply || q.links.length ? [] : rows.filter(function (x) { return !x.reply && x.who === q.who && x.t > q.t && x.t - q.t <= 900 && x.th !== q.th && !insight(x.text) && !(byreq[x.th] || []).length; }).map(function (x) { return x.th; });
      var a = [], th = byth[q.th].concat(more.filter(function (x, i) { return more.indexOf(x) === i; }).reduce(function (o, x) { return o.concat(byth[x]); }, [])).sort(function (x, y) { return x.t - y.t; }).filter(function (x) { return x.t >= q.t && !(q.until && x.t >= q.until); });
      if (q.fromPortal === 'only') a.push('Link found on portal, not on Slack'); else if (q.fromPortal === 'insight') a.push('Link found on portal; on Slack only in the insight request');
      if (q.status === 'Pending') a.push(whyPending(q, th));
      else if (q.status !== 'Live') {
        var mv = th.filter(function (x) { return !team(x.who) && MOVED.test(x.text); }).pop(), later = mv && th.some(function (x) { return x.t > mv.t && !team(x.who) && STATUS.some(function (s) { return s[0].test(x.text); }); });
        if (q.status === 'Cancelled' && mv && !later) {
          var to = /\breplace\b.*?\bwith\s+@?([\w.]+(?: [A-Z][\w.]*)?)/i.exec(mv.text); a.push(to ? 'Page changed: shifted to ' + to[1] : 'Page changed');
          var no = th.filter(function (x) { return team(x.who) && REFUSE.test(x.text); })[0]; if (no) a.push(quote(no));
        } else {
          var hit = th.filter(function (x) { return !team(x.who) && STATUS.some(function (s) { return s[1] === q.status && s[0].test(x.text); }); }).pop();
          var held = q.status === 'On hold' && th.filter(function (x) { return team(x.who) && teamHold(x.text); }).pop();
          if (held && !(hit && hit.t > held.t)) a.push(quote(held));
          else if (hit) {
            var rest = clean(hit.text); STATUS.forEach(function (s) { rest = rest.replace(s[0], ' '); }); rest = rest.replace(/\b(please|pls|live|this|it)\b/gi, ' ');
            var nx = th[th.indexOf(hit) + 1]; if (!(nx && nx.who === hit.who && nx.t - hit.t <= GAP && clean(nx.text).length > 8)) nx = null;
            a.push((rest.match(/\w{3,}/g) || []).length >= 2 ? quote(hit) : nx ? quote(nx) : first(hit.who) + ' asked to stop it on ' + day(hit.t) + ', no reason given');
          }
        }
      }
      if (q.old) a.push('Reposted: old link ' + q.old.map(function (l) { return l.code; }).join(', '));
      if (q.notes.indexOf('second post in the same thread') >= 0) a.push('Second post from the same thread');
      if (q.notes.indexOf('extra story ask in thread') >= 0) a.push('Story asked inside the thread');
      if (q.notes.indexOf('link in the next thread of the same person') >= 0) a.push("Link was posted under a later message, not in the request's thread");
      if (q.notes.indexOf('link as a new message') >= 0) a.push("Link was posted as a new message, not in the request's thread");
      if (q.links.length && !q.fromPortal && q.last - q.t > 5 * DAY) a.push('Link came ' + Math.floor((q.last - q.t) / DAY) + ' days after the request');
      return a.join('; ');
    }
    // HARD RULE 2 (user, 25 Dec 2026): a new main message is never read alone. The 5 main messages above it are looked at too:
    // is one of them an open request it could belong to? It is never joined on this alone – the row only goes to Claude.
    function above(q) {
      if (!q.m || q.m.reply || q.fromPortal === 'insight-only' || (q.links.length && q.how === 'Same thread')) return null;   // a link in its own thread is 100% sure
      var up = rows.filter(function (x) { return !x.reply && !bot(x.who) && x.t < q.t && canon[x.id] !== q.th; }).slice(-5).map(function (x) { return x.th; });
      var nm = String(q.name || '').toLowerCase(), words = !q.asset && clean(q.full).length <= 250;
      return R.filter(function (a) {
        if (a === q || up.indexOf(a.th) < 0 || a.page !== q.page || a.story !== q.story || a.t >= q.t || stopped(a, q.t) || a.links.some(function (l) { return l.t < q.t; })) return false;
        return ((words || slotOnly(a.m)) && a.who === q.who) || (nm && nm !== 'not named' && nm === String(a.name || '').toLowerCase());
      }).pop() || null;
    }
    var usedKey = {};
    R.sort(function (a, b) { return a.t - b.t || a.id - b.id; }).forEach(function (q) {
      if (q.links.length && q.links[0].kind !== 'story') q.story = false;         // the live link decides: a post is no story
      var l = q.links[0] || null, b = batchOf[q.th] || [], io = q.fromPortal === 'insight-only', th = byth[q.th] || [], thr = th.filter(function (x) { return x.reply; });
      if (l && names[l.code]) q.name = names[l.code];
      var own = q.m && !q.m.reply, texts = own && b.length ? b.map(function (x) { return x.text; }) : [q.full];
      var ctxt = own ? texts.concat(thr.map(function (x) { return x.text; })) : texts, files = [];
      (own ? b.concat(thr) : [q.m]).forEach(function (x) { if (x && x.file) x.file.split(/,\s*/).forEach(function (f) { files.push(f); }); });
      var key = io ? chan + '|insight' + l.code : String(q.m.r[0]); while (usedKey[key]) key += '|' + (usedKey[key.split('|').slice(0, 2).join('|')]++);
      usedKey[key] = 1;
      var why = [io ? 'link only in an insight request' : q.m.reply ? 'asked in a thread' : b.length > 1 ? b.length + ' messages in one batch' : q.asset ? 'asset shared' : 'brief / ask words'];
      if (q.m && slotOnly(q.m)) why[0] = 'slot asked, no brief yet';
      if (l) why.push(q.how === 'Same thread' ? 'live link in thread' : q.how === 'Portal name' ? 'link taken from the portal card' : io ? '' : (q.notes.indexOf('link as a new message') >= 0 ? 'live link posted as a new message' : 'live link under a later message of the same person') + (q.doubt ? ' (not certain – Claude to check)' : ''));
      else why.push(q.status === 'Pending' ? 'no live link yet' : q.status.toLowerCase());
      if (q.maybe) why.push('maybe live: ' + q.maybe + ' is in ' + first(q.who) + "'s insight request – Claude to check");
      if (q.away) why.push('page named in another page\'s thread');
      var bad = q.wrong && q.wrong[q.wrong.length - 1];
      if (bad) why.push((l ? 'another' : 'the') + ' link in the thread is from ' + bad.page + ' – Claude to ask');
      if (q.slotThen) why.push('content came in a new message (' + H.fmt(q.slotThen) + ') after the slot ask – Claude to check');
      var up = above(q); if (up) why.push('may belong to the request just above (' + H.fmt(up.t) + ', ' + first(up.who) + ') – Claude to check');
      ctx.out.push({
        requestTs: io ? l.t : q.t, request: io ? '' : H.fmt(q.t), post: l ? H.fmt(l.t) : '', page: q.page, campaign: q.name || 'Not named',
        deliverable: H.deliverable(q.story ? 'story' : '', ctxt, l, files), live: l ? urlOf(l) : '', status: q.status, from: q.who, slack: H.slackLink(opts.workspace, q.m.r) + (q.m.reply ? '?thread_ts=' + String(q.m.r[9]).replace(/^'/, '') + '&cid=' + chan : ''),
        key: key, why: why.filter(Boolean).join('; '), sure: up || q.slotThen || bad ? false : l ? !q.doubt : !q.maybe && !q.away && (q.asset || q.full.length > 250 || q.status !== 'Pending'), matchedBy: l ? q.how : 'No link yet', notes: bad ? (l ? 'Another link in the thread is from ' : 'Link in the thread is from ') + bad.page + ', not ' + q.page + ': ' + urlOf(bad) + ' – right or wrong?' : notes(q), old: (q.old || []).map(urlOf).join('\n'),
        rootText: q.m.reply && th[0] && !th[0].reply ? th[0].text.slice(0, 600) : '',
        msgs: io ? [] : (own ? b : [q.m]).map(function (x) { return String(x.r[0]); }), sourceHint: io ? 'Portal' : q.fromPortal ? 'Portal + Slack' : '', text: texts.join('\n').slice(0, 1500), files: files.join(', '), capText: texts.concat(thr.map(function (x) { return x.text; }), q.also ? [].concat.apply([], q.also.map(function (h) { return (byth[h] || []).map(function (x) { return x.text; }); })) : []).join('\n').slice(0, 12000),
        thread: thr.slice(0, 25).map(function (x) { return x.who + ': ' + x.text.slice(0, 200); }).join('\n'),
      });
    });
    // links with no request found: their own row, then the caption check / OCR / Claude look for the request
    L.forEach(function (l) {
      if (l.req) return;
      var pg = l.page || (isFim ? l.m.page : home);
      ctx.out.push({ requestTs: l.t, request: '', post: H.fmt(l.t), page: pg, campaign: names[l.code] || 'Not named', deliverable: H.deliverable(l.kind === 'story' ? 'story' : '', [], l, []), live: urlOf(l), status: 'Live', from: '',
        slack: H.slackLink(opts.workspace, l.m.r), key: String(l.m.r[0]) + '|live' + l.code, why: 'live link posted by ' + l.by + '; no request it surely belongs to' + (l.maybe && l.maybe.length ? ' (possible: ' + l.maybe.map(function (q) { return H.fmt(q.t) + ' ' + q.who; }).join(' / ') + ')' : ''), sure: false, matchedBy: 'No request found', notes: 'No request found for this link yet', old: '', text: l.m.text.slice(0, 500), thread: '', files: '' });
    });
  }
  return { build: build, links: links, liveTime: liveTime, TEAM_BY_PAGE: TEAM_BY_PAGE, POSTERS: POSTERS };
})();


// ===================== WHATSAPP TRACKER =====================
// Reads a WhatsApp chat export (.txt) and makes draft campaign request rows from it.
// Plain JS (no ?. / ??) so it runs in Google Apps Script too.

var WA = (function () {
  // Our pages: words people use for them in chats → Instagram username.
  var PAGE_ALIASES = [
    ['theindianmemes', /\b(the\s*)?indians?\s*me[mn]es\b|\btheindianme[mn]es\b|\bTIM\b/i],
    ['sarcastic.ind', /\bsarcastic\.?\s*ind(ian)?\b|\bTSI\b/i],
    ['sarcaxmic', /\bsarcaxmic\b/i],
    ['indiansavagetexts', /\bindian\s*savage\s*texts?\b|\bindiansavagetexts\b|\bIST\b|\bsavage\s*texts?\b/i],
    ['freshindianmemes', /\bfresh\s*indian\s*memes\b|\bfreshindianmemes\b|\bFIM\b/i],
    ['sarcaxmind', /\bsarca?x?s?mind\b/i],
    ['tandoorimemes', /\btandoori\b/i],
    ['totalchutzpa', /\b(total\s*)?chutzpa\b/i],
    ['indian.standup', /\bindian\.?\s*stand\s*-?up\b/i],
    ['thedopeindian', /\b(the\s*)?dope\s*indian\b|\bthedopeindian\b|\bTDI\b/i],
    ['unemployed.graduate_', /\bunemployed\.?\s*graduate\b|\bUG\b/i],
    ['news.parody', /\bnews\.?\s*parody\b/i],
    ['jhalla.wallah', /\bjhalla\b/i],
    ['theinternet.club', /\b(the\s*)?internet\.?\s*club\b/i],
    ['_relatablegram_', /\brelat[ae]+blegram\b/i],
    ['reelyflix', /\breelyflix\b/i],
    ['the.startupjourney', /\b(the\s*)?start\s*-?up\s*journey\b|\bTSJ\b/i],
  ];
  var PAGE_USERS = PAGE_ALIASES.map(function (a) { return a[0]; });

  // People who make / post the content (never the requester).
  var TEAM = /shivalika|chanda|ऋतिक|ritik|natasha|aaditya wldd|rushii|yash\b|aryan|chanchal|kratika|krutika|ayush|supriya|priyanka|pratiksha|prateeksha/i;
  var ASK_HI = /\b(take (this|it)? ?live|please take it live|post (this|it|on)|please post|pls post|(live|post) ?(kar|kr) ?(do|dena|dijiye|denge)|kar (do|dena)( na)? live|ye kar (do|dena)|approved[^.\n]{0,40}live|live (karo|kar do|lelo|le lo)|story (pe|par|on)|re-?share|upload|daal do|dal do|brief|go live)\b/i;
  var LIVE_ASK = /\b(take (this|it)? ?live|please take it live|(live|post) ?(kar|kr) ?(do|dena|dijiye|denge)|kar (do|dena)( na)? live|ye kar (do|dena)|approved[^.\n]{0,40}live|live (karo|kar do|lelo|le lo)|please post (this|it)|pls post (this|it))\b/i;
  function lcw(x) { return String(x || '').toLowerCase(); }
  function phrase(text, list) { var t = lcw(String(text || '').replace(/https?:\/\/\S+/g, ' ')); for (var i = 0; i < (list || []).length; i++) if (list[i] && t.indexOf(lcw(list[i])) >= 0) return list[i]; return ''; }

  var MATCH_DAYS = 7;    // Step A: a live link goes to the latest open request of the same page from the last 7 days (WhatsApp links often come 4–5 days later)
  var GROUP_MIN = 20;    // same person's messages within 20 min = one request message
  // an asset / clip plus an edit instruction is an ask even without "take it live" (rulebook: "Isme Amol wala part katna hai")
  var EDIT_ASK = /\b(isme|is ?me|isko|iska)\b[^\n]{0,40}\b(katna|kaatna|kaat|cut|nikal|bana|banana|use)\b|\b(cut|trim|clip) (this|the|out|that)\b[^\n]{0,40}\b(part|clip|scene|portion)\b|\b(make|create|bana ?(do|dena)?) (a )?(post|reel|carousel|meme|static)\b|\bkatna hai\b|\btime ?stamp\b/i;
  var HOLD_WA = /\b(hold|pause|skip( for)?( today| now| this)?|don'?t take|do not take|mat (lena|karna|daalna)|cancel(led)?|drop (it|this)|not needed)\b/i;

  // ---------- parsing ----------
  var LINE = /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?[\s\u202f]*([ap]\.?\s?m\.?)?\]?\s+[-–]?\s*([^:]{1,60}?):\s([\s\S]*)$/i;

  // a line that starts with the date/time but has no "Name: " = a WhatsApp system line ("X added Y", "You changed…")
  var STAMP = /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?[\s\u202f]*([ap]\.?\s?m\.?)?\]?\s+[-–]?/i;
  function parse(text, group) {
    var out = [];
    var cur = null;
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    // a tagged person is "@name" here and "@number" in the JSON export: left out of the key (kt), so one message has one key
    var tagged = lines.map(function (l) { return l.replace(/@\u2068[^\u2069]*\u2069/g, '@').replace(/[\u200e\u200f\u2068\u2069]/g, ''); });
    lines = lines.map(function (line) { return line.replace(/[\u200e\u200f\u2068\u2069]/g, ''); });
    // day first (India) unless the file shows a "month" above 12 in the second place only → month first (US phone)
    var dayFirst = true, a12 = false, b12 = false;
    lines.forEach(function (l) { var s0 = STAMP.exec(l); if (s0) { if (Number(s0[1]) > 12) a12 = true; if (Number(s0[2]) > 12) b12 = true; } });
    if (b12 && !a12) dayFirst = false;
    lines.forEach(function (l, li) {
      var m = LINE.exec(l), k0 = tagged[li];
      if (!m && STAMP.test(l)) { cur = null; return; }   // system line: skipped, never added to the message before it
      if (m) {
        var d = Number(dayFirst ? m[1] : m[2]), mo = Number(dayFirst ? m[2] : m[1]), y = Number(m[3]); if (y < 100) y += 2000;
        var h = Number(m[4]) % 12, mi = Number(m[5]);
        if (m[6] && /p/i.test(m[6])) h += 12;
        if (!m[6]) h = Number(m[4]);
        var t = Date.UTC(y, mo - 1, d, h, mi) / 1000 - 5.5 * 3600; // IST → epoch seconds
        cur = { t: t, from: m[7].trim(), text: m[8], group: group, kt: (LINE.exec(k0) || m)[8] };
        out.push(cur);
      } else if (cur) {
        cur.text += '\n' + l; cur.kt += '\n' + k0;
      }
    });
    // stable order number inside the same minute
    var seen = {}, same = {};
    out.forEach(function (m) {
      var k = m.t; seen[k] = (seen[k] || 0) + 1; m.n = seen[k];
      var s = m.t + '|' + normText(m.kt); same[s] = (same[s] || 0) + 1; m.dup = same[s];   // e.g. several "<Media omitted>" in one minute
    });
    return out.filter(function (m) { return !/^this message was deleted$/i.test(m.text.trim()); });
  }

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return (h >>> 0).toString(36); }
  // The same message exported from two phones must get the same key: the sender's name differs per phone (contacts),
  // and media lines differ by export type, so the key is group + minute + text only (media lines made the same).
  function normText(t) {
    return String(t || '').replace(/\S+\.(jpe?g|png|webp|mp4|mov|opus|pdf|gif|vcf|heic|3gp|m4v|webm)\s*\(file attached\)/ig, '<media>')
      .replace(/<attached:\s*[^>]+>/ig, '<media>')
      .replace(/<media omitted>|\b(image|video|audio|sticker|gif|document) omitted\b/ig, '<media>').replace(/<this message was edited>/ig, '')
      .replace(/@\d{8,}/g, '@').replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
  }
  function keyOf(m) { return 'WA|' + m.group + '|' + m.t + '|' + hash(normText(m.kt === undefined ? m.text : m.kt)) + (m.dup > 1 ? '|' + m.dup : ''); }

  // ---------- helpers ----------
  function igCode(u) {
    var m = /instagram\.com\/(?:[^\/\s]+\/)?(p|reel|tv)\/([A-Za-z0-9_-]+)/.exec(u);
    if (m) return { code: m[2], kind: m[1] === 'p' ? 'post' : 'reel', url: 'https://www.instagram.com/' + (m[1] === 'p' ? 'p' : 'reel') + '/' + m[2] + '/', carousel: /img_index=/.test(u) };
    var s = /instagram\.com\/stories\/([^\/\s?]+)\/(\d+)/.exec(u);
    if (s) return { code: s[2], kind: 'story', user: s[1], url: 'https://www.instagram.com/stories/' + s[1] + '/' + s[2] + '/' };
    return null;
  }
  function links(text) {
    var out = [];
    String(text || '').replace(/https?:\/\/(?:www\.)?instagram\.com\/[^\s|>]+/g, function (u) { var c = igCode(u); if (c && !out.some(function (x) { return x.code === c.code; })) out.push(c); return u; });
    return out;
  }
  // Page profile links in the text (instagram.com/sarcastic.ind) also name a page.
  function pagesIn(text) {
    var t = String(text || '');
    var found = [];
    PAGE_ALIASES.forEach(function (a) { if (a[1].test(t)) found.push(a[0]); });
    t.replace(/instagram\.com\/([A-Za-z0-9._]+)\/?(?=[\s?]|$)/g, function (u, user) { if (PAGE_USERS.indexOf(user) >= 0 && found.indexOf(user) < 0) found.push(user); return u; });
    return found;
  }
  // Story ids carry their own time: ((id >> 23) + 1314220021721) ms
  function storyTime(id) { try { return Math.floor((Number(BigInt(id) >> BigInt(23)) + 1314220021721) / 1000); } catch (e) { return 0; } }
  function clean(t) { return String(t || '').replace(/@\S+(\s\S+)?/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/<media omitted>/ig, ' ').replace(/\s+/g, ' ').trim(); }
  function fmt(sec) {
    var x = new Date(sec * 1000 + 5.5 * 3600000), h = x.getUTCHours(), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(x.getUTCDate()) + '-' + p(x.getUTCMonth() + 1) + '-' + x.getUTCFullYear() + ' ' + h + ':' + p(x.getUTCMinutes()) + ' ' + ap;
  }
  function nameFromText(texts) {
    var all = texts.join('\n');
    var pats = [/^\W*campaign\s*(?:brief|name)?\s*[:\-–]\s*([^\n]+)/im, /^\W*brand\s*[:\-–]\s*([^\n]+)/im,
      /brief\s*(?:note)?\s*[:\-–]?\s*\n+\s*([A-Z][^\n.]{3,60}?)\s+(?:is|are|has|launch)/,
      /\b([A-Z][A-Za-z0-9&]+(?:\s*(?:&|x|X)\s*[A-Z][A-Za-z0-9]+)?)\s+(?:is launching|launches|presents|is back|recognises)/];
    for (var i = 0; i < pats.length; i++) { var m = pats[i].exec(all); if (m) { var n = m[1].replace(/[*_]/g, '').trim(); if (n.length >= 2) return n.slice(0, 80); } }
    var tag = /#([A-Z][A-Za-z]{1,20})\b(?![A-Za-z])/.exec(all);
    return tag ? tag[1] : '';
  }

  // ---------- requests ----------
  // msgs: parsed messages of one group (any order). opts.ownerOf(code) → instagram username or '' ; opts.names: {phone: name}
  function build(msgsIn, opts) {
    opts = opts || {};
    var names = opts.names || {};
    var group = opts.group || (msgsIn[0] && msgsIn[0].group) || '';
    var msgs = msgsIn.slice().sort(function (a, b) { return a.t - b.t || a.n - b.n; });
    var who = function (f) { return names[f] || f; };
    var teamLc = (opts.team || []).map(lcw);
    var isTeam = function (f) { var x = lcw(f).replace(/\s*wldd\s*$/, ''); return TEAM.test(f) || teamLc.indexOf(x) >= 0; };
    var W_REQ = (opts.words && opts.words.req) || [], W_NOT = (opts.words && opts.words.not) || [];
    var ownerUser = function (c) { if (c.kind === 'story') return c.user; var o = opts.ownerOf ? opts.ownerOf(c.code, c.url) : null; return o && o.user || ''; };
    var groupPages = pagesIn(group);   // a page-specific group ("The Indian Memes Internal") → asks without a page name are for that page

    // 1) request messages: someone outside the page team names one of our pages
    var reqs = [];
    var unnamed = [];
    msgs.forEach(function (m, i) {
      if (isTeam(m.from)) return;
      var rp = phrase(m.text, W_REQ), np = phrase(m.text, W_NOT);
      if (np && !rp && !ASK_HI.test(m.text)) return;                       // known "not a request" wording (Tracker words)
      if (repostOnly(m.text)) return;                                        // Instagram repost / comment ask: not a post on our page
      var editAsk = EDIT_ASK.test(m.text);
      // a message that is just a live link of our page (+ the page name) is the answer to an ask, not a new ask
      var own = links(m.text).filter(function (c) { return PAGE_USERS.indexOf(ownerUser(c)) >= 0; });
      if (own.length && clean(m.text.replace(/https?:\/\/\S+/g, ' ')).replace(/\b[\w.]*(memes|ind|standup|texts|mic|mind|journey|graduate_?|club|gram_?)\b/gi, ' ').trim().split(/\s+/).filter(Boolean).length <= 4 && !rp) return;
      var pg = pagesIn(m.text.replace(/https?:\/\/\S*instagram\.com\S*/gi, ' '));   // a page name inside a shared Instagram link is not an ask
      // a link to one of our pages' PROFILES ("instagram.com/theindianmemes") names that page
      (m.text.match(/instagram\.com\/([A-Za-z0-9._]+)\/?(?=[\s?]|$)/g) || []).forEach(function (u) { var n = u.replace(/^instagram\.com\//, '').replace(/\/$/, ''); if (PAGE_USERS.indexOf(n) >= 0 && pg.indexOf(n) < 0) pg.push(n); });
      var fromGroup = false;
      if (!pg.length && groupPages.length === 1 && (/^\W*brief\b|\bbrief\s*[:\-–]|\bnew\s*bri?e?f\b|\b(take (this|it) live|please post (this|it)|pls post (this|it)|go live (is )?(today|tomorrow|tonight))\b/i.test(m.text) || LIVE_ASK.test(m.text) || rp || editAsk)) { pg = groupPages; fromGroup = true; }   // page-specific group: an ask = that page
      if (!pg.length) {
        // an ask with no page name ("ye kar dena na live please", "this is approved, please take it live", "For TSV") –
        // kept aside: a live link of our page posted soon after is matched to it
        var prevAsset = i > 0 && msgs[i - 1].from === m.from && /<media omitted>|drive\.google|https?:/i.test(msgs[i - 1].text);
        // whose page: the admin tagged in the ask (or right around it), else the first page-team person who answers within an hour
        var near = msgs.filter(function (x) { return x.from === m.from && Math.abs(x.t - m.t) <= 3 * 60; });   // the same person's messages in the 3 minutes around
        var nearText = near.map(function (x) { return x.text; }).join('\n');
        var tagged = nearText.match(/@[~\w.\u0900-\u097F ]{2,30}/g) || [];
        var forPages = [];
        tagged.forEach(function (tg) { adminPages(tg).forEach(function (p) { if (forPages.indexOf(p) < 0) forPages.push(p); }); });
        if (!forPages.length) for (var q = i + 1; q < msgs.length && msgs[q].t - m.t <= 3600; q++) if (isTeam(msgs[q].from) && msgs[q].from !== m.from) { forPages = adminPages(msgs[q].from); if (forPages.length) break; }
        var schedAsk = /\bschedule (kar|kr) ?(do|dena|dijiye)\b/i.test(m.text) && /mandates?\b|#\w+/i.test(nearText) && tagged.length > 0 && /<media omitted>|drive\.google|https?:\/\//i.test(nearText);
        if (LIVE_ASK.test(m.text) || rp || schedAsk || (/\b(?:[Ff]or|[Oo]n|pe|par)\s+[A-Z]{2,5}\b/.test(m.text) && prevAsset))
          unnamed.push({ from: m.from, t: m.t, texts: schedAsk ? [nearText] : (prevAsset ? [msgs[i - 1].text] : []).concat([m.text]), text: schedAsk ? nearText : m.text, page: groupPages.length === 1 ? groupPages[0] : '', pages: forPages,
            // a short "approved / take it live" with no brief, hashtag or mandates of its own – can be a follow-up of an earlier brief
            short: !schedAsk && !/#\w|mandates?\b|\bbrief\b/i.test(m.text) && clean(m.text).split(' ').length <= 15 });
        return;
      }
      var c = clean(m.text);
      if (/\?\s*$/.test(c) && !/\b(take|post|reshare|daal|dal|upload|put|go live|possible for|can (you|we) (do|post|take|put))\b/i.test(c) || /\badmin\b/i.test(c)) return;   // questions / chasers
      if (c.split(' ').length <= 12 && /\b(live (hua|ho gay|ho gaya)|is (this|it) live|share (the )?(live )?link|live\s*\?)/i.test(c)) return;   // chasers
      if (/\b(move|shift) (the |this )?slide|\bslide (to )?(1|one|first)\b|\btag \w+ (in|on) the post|\bchange (the )?caption/i.test(c)) return;   // edits to a post already live
      // context: the same person's messages in the 20 minutes before (assets, brief)
      var ctx = [];
      for (var j = i; j >= 0 && m.t - msgs[j].t <= GROUP_MIN * 60; j--) if (msgs[j].from === m.from) ctx.unshift(msgs[j].text);
      // the asset can also come right after the ask ("Possible on TIM today?" → video)
      for (var k = i + 1; k < msgs.length && msgs[k].t - m.t <= 10 * 60; k++) if (msgs[k].from === m.from) ctx.push(msgs[k].text);
      var story = /\bstor(y|ies)\b/i.test(m.text);
      var ctxText = ctx.join('\n');
      var hasAsset = /<media omitted>|drive\.google|docs\.google|https?:\/\/|\.(pdf|mp4|jpe?g|png)\b/i.test(ctxText) || clean(ctxText).split(' ').length >= 25;
      var askWords = ASK_HI.test(ctxText) || !!rp || (editAsk && /https?:|<media omitted>/i.test(ctxText));
      if (!askWords && phrase(ctxText, W_NOT)) return;   // part of a "not a request" message (Tracker words)
      if (!hasAsset && !askWords) return;          // only talking about the page
      var broadcast = pg.length >= 4;              // a list of many pages: rows only for pages that go live
      pg.forEach(function (p) {
        // same person + same page within 20 min → same request
        var prev = reqs.filter(function (r) { return r.page === p && r.from === m.from && m.t - r.lastT <= GROUP_MIN * 60; })[0];
        // the same person talking about the same ask later that day, with no new asset or brief ("1st whitelist then will take live") = same request
        if (!prev && !/<media omitted>|https?:\/\/|\bbrief\b/i.test(m.text) && !editAsk)
          prev = reqs.filter(function (r) { return r.page === p && r.from === m.from && !r.link && m.t - r.lastT <= 6 * 3600; }).pop();
        if (prev) { prev.lastT = m.t; prev.texts.push(m.text); if (story) prev.story = true; return; }   // request time stays the first message of the ask
        reqs.push({ page: p, from: m.from, t: m.t, lastT: m.t, texts: ctx.slice(), story: story, links: [], why: (fromGroup ? ['no page named; page from the group name'] : []).concat(rp ? ['"' + rp + '" – Tracker words'] : []), broadcast: broadcast,
          sure: !fromGroup && !broadcast && (askWords || !!rp) && !/\?\s*$/.test(clean(m.text)) }); 
      });
    });

    // 1b) hold / skip / cancel from the requester's side (rulebook "Status": same in WhatsApp as in Slack).
    //     In the page's own group the page need not be named; elsewhere the message must name the page.
    reqs.forEach(function (r) {
      msgs.forEach(function (m) {
        if (m.t <= r.lastT || m.t - r.t > 3 * 86400 || isTeam(m.from)) return;
        if (m.from !== r.from && pagesIn(m.text).indexOf(r.page) < 0) return;
        var t = m.text;
        if (!HOLD_WA.test(t)) return;
        if (pagesIn(t).indexOf(r.page) < 0 && !/meme pages/i.test(t) && !(groupPages.length === 1 && groupPages[0] === r.page && m.from === r.from)) return;
        if (r.statusAt && r.statusAt > m.t) return;
        r.status = /\b(cancel|drop|not needed|don'?t take|do not take|mat )/i.test(t) ? 'Cancelled' : 'On hold'; r.statusAt = m.t;
        r.why.push(r.status.toLowerCase() + ' by ' + who(m.from) + ': "' + clean(t).slice(0, 60) + '"');
      });
    });
    var linkNames = opts.linkNames || {};
    var BRAND_STOP = /^(campaign|amplification|post|reel|story|wldd|india|indian|memes|launch|brand|please|pls|take|live|today|tomorrow|morning|schedule|mandates?|caption|this|that|with|from|page|pages|carousel|approved|kar|dena|karna|hai)$/;
    var capCache = {};
    var captionOf = function (c) { if (!(c.code in capCache)) capCache[c.code] = opts.captionOf ? String(opts.captionOf(c.code) || '').toLowerCase() : ''; return capCache[c.code]; };
    // Brand check of an ask against a post: a hashtag or brand word of the ask appears in the post's caption or campaign name
    // → score > 0. Returns -1 when the post's caption and name are both unknown.
    var brandScore = function (texts, c) {
      var post = (captionOf(c) + ' ' + String(linkNames[c.code] || '').toLowerCase());
      if (!post.trim()) return -1;
      var tx = texts.join(' '), score = 0;
      (tx.match(/#[A-Za-z0-9_]{3,}/g) || []).forEach(function (h) { if (post.indexOf(h.toLowerCase()) >= 0) score += 3; });
      (tx.replace(/https?:\/\/\S+/g, ' ').replace(/@\S+/g, ' ').match(/[A-Za-z][A-Za-z0-9]{3,}/g) || []).forEach(function (w) {
        var lw = w.toLowerCase(); if (!BRAND_STOP.test(lw) && /[A-Z]/.test(w[0]) && new RegExp('\\b' + lw + '\\b').test(post)) score += 1; });
      return score;
    };
    var brandOk = function (r, c) {
      var nm = String(linkNames[c.code] || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 4 && !/^(campaign|amplification|post|reel|story|wldd|india|indian|memes|launch|brand)$/.test(w); });
      if (!nm.length) { var sc = brandScore(r.texts, c); return sc < 0 ? null : sc >= 2 ? true : sc === 0 && captionOf(c) && (r.texts.join(' ').match(/#\w{3,}/g) || []).length ? false : null; }   // name unknown → caption check
      var tx = r.texts.join(' ').toLowerCase();
      return nm.some(function (w) { return tx.indexOf(w) >= 0; });
    };

    // 2) live links of our pages → earliest open request of that page
    var REF_ASK = /\b(will (this|it) work|would (this|it) work|does (this|it) work|(is|was) (this|it) (ok|okay|fine|good|right)|(this|it|ye|yeh) (chalega|chalegi|theek|thik)|kaisa (hai|laga|lag raha)|example|for ref(erence)?|reference|something like (this|it)|like this one|sample|inspo|inspiration)\b/i;
    var out = [];
    var done = {};
    msgs.forEach(function (m) {
      links(m.text).forEach(function (c) {
        if (done[c.code]) return;
        var inf = c.kind === 'story' ? { user: c.user, at: storyTime(c.code) } : (opts.ownerOf ? opts.ownerOf(c.code, c.url) : null) || {};
        var owner = inf.user;
        if (!owner || PAGE_USERS.indexOf(owner) < 0) return;      // not one of our pages (reference, client's own page…)
        // a link shared as an example / to ask an opinion ("will this work?", "something like this") is not a live link –
        // leave it unpaired, so the same link posted later as live still counts
        if (REF_ASK.test(clean(m.text))) return;
        var shared_late = inf.at && m.t - inf.at > 3 * 86400;     // link shared days after it went live (insights, a reminder…)
        done[c.code] = true;
        var wantStory = c.kind === 'story';
        var postT = inf.at || m.t;
        // a request of that page made before the post went live (up to 14 days before)
        var fits = function (r) { return r.page === owner && !r.link && r.t <= postT + 3600 && postT - r.t <= MATCH_DAYS * 86400; };
        var open = reqs.filter(function (r) { return fits(r) && (!!r.story === wantStory || !wantStory && !r.story); });
        if (!open.length) open = reqs.filter(function (r) { return fits(r) && postT - r.t <= 86400; });   // other kind (story ↔ post) only for an ask from the last day
        // the most recent open request made before the post; one made just after it (≤1 h) only if there is none before
        var before = open.filter(function (x) { return x.t <= postT; });
        var r = before.length ? before[before.length - 1] : open[open.length - 1];
        // time alone never decides: a request over a day older than the post must match its brand
        if (r && postT - r.t > 86400) {
          var ok = brandOk(r, c);
          if (ok === false) {
            var alt = open.filter(function (x) { return x !== r && brandOk(x, c) === true; });
            r = alt.length ? alt[alt.length - 1] : null;
            if (!r) { out.push({ page: owner, from: '', t: 0, liveAt: postT, link: c, texts: [], why: ['live link of our page; the open request before it is for a different brand – Claude to check'], orphan: true, poster: m.from }); return; }
          } else if (ok === null) { r.sure = false; r.why.push('request over a day older than the link, brand not confirmed – Claude to check'); }
        }
        // Step B: nothing in 7 days → an open request of that page from this month or the previous month,
        // only when exactly one fits; marked for Claude to check
        if (!r) {
          var from = postT - LOOKBACK_DAYS * 86400;   // 20-day look-back
          var old = reqs.filter(function (x) { return x.page === owner && !x.link && x.t <= postT && x.t >= from && (!!x.story === wantStory); });
          // an ask without a page name whose brand matches the post beats an old request whose brand is not confirmed
          var brandAsk = unnamed.some(function (x) { return !x.used && x.t <= m.t && m.t - x.t <= 2 * 86400 && (!x.page || x.page === owner) && (!x.pages || !x.pages.length || x.pages.indexOf(owner) >= 0) && brandScore(x.texts, c) > 0; });
          if (old.length === 1 && brandOk(old[0], c) !== false && !(brandAsk && brandOk(old[0], c) !== true)) { r = old[0]; r.sure = false; r.why.push('paired with an older open request (only one of this page since last month) – Claude to check'); }
        }
        if (!r) {
          var cands = unnamed.filter(function (x) { return !x.used && x.t <= m.t && m.t - x.t <= 2 * 86400 && (!x.page || x.page === owner) && (!x.pages || !x.pages.length || x.pages.indexOf(owner) >= 0); });
          var postedFor = adminPages(m.from);   // the admin who posted the link narrows it too
          if (postedFor.length) { var narrowed = cands.filter(function (x) { return !x.pages || !x.pages.length || x.pages.some(function (p) { return postedFor.indexOf(p) >= 0; }); }); if (narrowed.length) cands = narrowed; }
          var first = lcw(m.from).replace(/\s*wldd\s*$/, '').split(/\s+/)[0];
          var how = 'by time';
          if (cands.length > 1) {
            // Step C – brand check: the ask whose hashtag / brand words are in the post's caption or campaign name
            var scored = cands.map(function (x) { return { x: x, s: brandScore(x.texts, c) }; });
            var best = Math.max.apply(null, scored.map(function (y) { return y.s; }));
            if (best > 0) { cands = scored.filter(function (y) { return y.s === best; }).map(function (y) { return y.x; }); how = 'by brand (caption / name)'; }
          }
          var tagd = cands.filter(function (x) { return first && lcw(x.text).indexOf('@' + first) >= 0; });
          var u = tagd.length ? tagd[tagd.length - 1] : cands[cands.length - 1];   // still a tie → the ask closest before the link
          if (u) { u.used = true; r = { page: owner, from: u.from, t: u.t, lastT: u.t, texts: u.texts, links: [], why: ['ask without a page name ("' + clean(u.text).slice(0, 50) + '"), matched to this live link ' + how], sure: false, fromUnnamed: true }; reqs.push(r); }
        }
        if (r) {
          r.link = c; r.liveAt = postT; r.why.push('live link posted by ' + who(m.from) + (shared_late ? ' (shared later)' : ''));
          // Fix A – a follow-up is not a new request: the same person's short "approved / take it live" asks between the brief
          // and this link (no brief or hashtag of their own) belonged to this request; close them so no other link takes them
          if (r.t && !r.fromUnnamed) unnamed.forEach(function (x) {
            if (x.used || !x.short || x.from !== r.from || x.t <= r.t || x.t > m.t || postT - x.t > 3 * 86400) return;
            if (x.page && x.page !== owner) return;
            if (x.pages && x.pages.length && x.pages.indexOf(owner) < 0) return;
            x.used = true; r.why.push('"' + clean(x.text).slice(0, 40) + '" on ' + fmt(x.t) + ' = follow-up of this request');
          });
        }
        else if (!shared_late) out.push({ page: owner, from: '', t: 0, liveAt: postT, link: c, texts: [], why: ['live link of our page in the group; no request message found before it'], orphan: true, poster: m.from });
      });
    });

    // 3) cancelled / skipped (requester side, within 3 days, naming the page or "meme pages")
    reqs.forEach(function (r) {
      if (r.link) return;
      msgs.forEach(function (m) {
        if (m.t < r.t || m.t - r.t > 3 * 86400 || isTeam(m.from)) return;
        var t = m.text;
        if (!r.status && /\b(skip(ping)?|cancel(led)?|drop|don'?t take|hold)\b/i.test(t) && (pagesIn(t).indexOf(r.page) >= 0 || /meme pages/i.test(t))) {
          r.status = /hold/i.test(t) ? 'On hold' : 'Cancelled'; r.why.push(r.status.toLowerCase() + ': "' + clean(t).slice(0, 60) + '"');
        }
      });
    });

    reqs = reqs.filter(function (r) { return r.link || !r.broadcast; });
    reqs.concat(out).forEach(function (r) {
      var link = r.link;
      var deliv = r.story || (link && link.kind === 'story') ? 'Story' : link ? (link.kind === 'reel' ? 'Reel' : (link.carousel || /carousel|meme ?dump/i.test(r.texts.join(' ')) ? 'Carousel' : 'Post')) : (/carousel|meme ?dump/i.test(r.texts.join(' ')) ? 'Carousel' : /\breel|video\b/i.test(r.texts.join(' ')) ? 'Reel' : '');
      r.row = {
        requestTs: r.t || r.liveAt,
        request: r.t ? fmt(r.t) : '',
        post: r.liveAt ? fmt(r.liveAt) : '',
        page: r.page,
        campaign: cleanName(nameFromText(r.texts) || (r.link && linkNames[r.link.code]) || ''),
        deliverable: deliv,
        live: link ? link.url : '',
        status: link ? 'Live' : (r.status || 'Pending'),
        from: r.orphan ? '' : who(r.from),
        group: group,
        key: 'WA|' + group + '|' + (r.t || r.liveAt) + '|' + r.page + (link ? '|' + link.code : ''),
        why: (r.orphan ? [] : ['request in WhatsApp naming ' + r.page]).concat(r.why).concat(link ? [] : r.status ? [] : ['no live link in the chat yet']).join('; '),
        sure: !r.orphan && (!!r.sure || (!!link && r.sure !== false)),
        text: (r.texts || []).join('\n').slice(0, 1500),
        thread: '',
      };
    });
    return reqs.concat(out).map(function (r) { return r.row; }).sort(function (a, b) { return a.requestTs - b.requestTs; });
  }

  // New pages from the "Pages" tab: page username + optional extra names people use for it.
  function addPage(user, extra) {
    if (!user || PAGE_USERS.indexOf(user) >= 0) return;
    var names = [user.replace(/[._]/g, '\\W*')].concat((extra || []).map(function (x) { return x.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).filter(Boolean));
    PAGE_ALIASES.push([user, new RegExp('\\b(' + names.join('|') + ')\\b', 'i')]);
    PAGE_USERS.push(user);
  }
  return { parse: parse, build: build, keyOf: keyOf, links: links, igCode: igCode, PAGE_USERS: PAGE_USERS, fmt: fmt, addPage: addPage, normText: normText, pagesIn: pagesIn };
})();


// ===================== WHATSAPP MATCHING (24 Dec 2026) =====================
// Links first, then requests, then match - the Slack rules for a WhatsApp chat, where a reply stands in for a thread.
// Same rules as testing/whatsapp_test.py (rulebook "WhatsApp: reading a chat"). Used by buildWhatsAppRequests(); WA.build is the fallback.
var WACHAT = (function () {
  var DAY = 86400, GAP = 120, BACK = 20 * DAY, ALSO = 'pradheeksha';
  var SINCE = { 'the.startupjourney': 1795199400 };                              // a page added later counts from this day (21 Nov)
  var SELF = 'Ritik';                                                           // "You" in the export = the person who exported it
  var W = '[\\p{L}\\p{N}_]';
  var PAGES = [['freshindianmemes', /\bfresh\s*indian\s*memes?\b|\bfim\b/i], ['theindianmemes', /(^|[^a-z])(the\s*)?indians?\s*me[mn]e?s\b|\btheindianme[mn]es\b|\btim\b/i], ['sarcastic.ind', /\bsarcastic[. ]?\s*ind(ian)?s?\b|\btsi\b/i], ['sarcaxmic', /\bsarcaxmic\b/i],
    ['indiansavagetexts', /\bindian\s*savage\s*texts?\b|\bist\b/i], ['sarcaxmind', /\bsarcaxmind\b/i], ['tandoorimemes', /\btandoori/i], ['totalchutzpa', /\bchutzpa\b/i], ['indian.standup', /\bindian[. ]?\s*stand\s*-?up\b/i], ['thedopeindian', /\bdope\s*indian\b|\btdi\b/i],
    ['unemployed.graduate_', /\bunemployed[. ]?\s*graduate/i], ['news.parody', /\bnews[. ]?\s*parody/i], ['jhalla.wallah', /\bjhalla/i], ['theinternet.club', /\binternet[. ]?\s*club/i], ['_relatablegram_', /\brelat[ae]+blegram/i], ['reelyflix', /\breelyflix/i], ['the.startupjourney', /\bstart\s*-?up\s*journey|\btsj\b/i]];
  // pages the same people post for that we do not track: a request only for these is not ours
  var OTHERS = /\binfo?r?mance\b|\bnews?line\b|\bnewline\b|\bgrowth\s*media\b|\bsin\b|\btsv\b|\bsocial\s*village\b|\bgls\b|\bgirls[. ]?life[. ]?stories\b|\bmarketing\s*stories\b|\bnews\s*(and|&)\s*media\s*pages\b/i;
  var ASK = /take (this|it|these)? ?live|go live|kar ?dena live|live (le ?jaana|lejaana|kar ?do|kr ?do|kara ?do|lena|le ?lo|lelo)|ye kar dena|schedule kar|possible to post|(please|pls|plz) (post|upload)|\bpost (this|it|kar|kr)\b|story pe|on (the |your )?story|reshare|re-share|\bas (?:a )?story|pages for story|story (?:bhi|too|also)\b|story (?:laga|dal|daal)|new brief|\bbrief\b|\bslot\b|dal dena|daal dena|\bpage\s*:/i;
  var BRIEF = /content direction|about the campaign|do.?s\b|don.?ts\b|mandator|mandate|objective|narrative|key (direction|messag|points)|campaign\s*[:\-–]|brand\s*[-:]|\bgoal\s*:|\bbrief\b|\btone\s*:/i;
  var REALBRIEF = /narrative|key (messag|points|direction)|objective|\bbrief\b|deliverable/i;
  // asks inside a page's own group: there "need creative", "share the draft", "new campaign", "isme … katna hai" is a request too (first run, 25 Dec)
  var ASKH = /\bneed (?:a |the |\d |some )?(?:suitable |new )?(?:creatives?|contents?|static|reel|post|meme)\b|share (?:the |your |me )?(?:creatives?|contents?|drafts?|options)|sharing drafts|\bnew (?:brief|campaign)\b|here'?s the brief|bana(?:ke|kar)? ?(?:do|dena|wake)|\bkatna hai|karna hai\b|possible ?\?|\btweak\b|\bamplify\b|can (?:you|we) (?:make|do)\b.{0,60}(?:creative|sample|brief|post|reel)|\bdeliverables?\s*:/i;
  // "approved / gtg / take this live" with the final picture = the answer to an earlier request, not a new one
  var FINAL = /\bapproved\b|\bgtg\b|good to go|take (?:this|it|these) live|pls go live|please go live|live le ?l/i;
  var NOSLOTW = /\bno slots?\b|\bnot possible\b|can'?t (?:go ahead|take|do)|\bnopes?\b/i, SLOTQ = /\bslots?\b/i, NOSLOTQ = /\bno slots?\b|slots? (?:are |is |have been )?(?:full|filled|over|nahi|nhi)|next slot/i;
  var COPIES = /every ?day|daily|per day|roz\b|\btotally \d+|\b\d+ posts\b/i;                      // one ask, several posts
  var ALLP = /@all\b|@everyone|all pages|align (?:the |your )?pages|(?:all|every) (?:the |our |of our )?(?:owned |own |dp |meme )*(?:pages|handles)|relevant pages|your pages|suitable pages|pages available/i;   // asked for whichever pages fit
  var CHASE = /updates?\b|\b(is|are) (this|it|these) (done|live)|live link|link (share|bhej|bhi)|share link|ye live hua|kab tak|live jayega|jaldi|follow(ing)? up|please share|pls share|bhej ?do|bhej dena/i;
  // "I will add the page admins there, please check the brief once they share" = the brief is still to come, nothing is asked yet
  var TOCOME = /\bbrief\b[^.\n]{0,40}\b(?:once|when|after|jab)\b[^.\n]{0,30}\b(?:shares?|shared|sends?|sent|bhej\w*)\b|\b(?:once|when|after)\b[^.\n]{0,30}\b(?:shares?|sends?|get|receive)\b[^.\n]{0,20}\bbrief\b|\b(?:i.?ll|will|we.?ll) (?:be )?(?:share|sharing|send|sending)\b[^.\n]{0,20}\bbrief\b/i;
  var OFFICE = /\bstipends?\b|\bsalar(?:y|ies)\b|\bpayroll\b|\btracker\b.{0,12}\bsheet\b|\bupdate (?:the )?(?:tracker|sheet)\b|\breach is missing\b/i;      // office matters between the same people, never a campaign
  var ASKED = /\b(?:kis|kaun ?se|kon ?se|which)\s+(?:gro?u?p|grp|chat)\b|\bmil nahi raha\b/i;      // a link somebody asks about, not a new live link
  var COVER = /\b(?:needs?|has|have|hai|want) to be (?:covered|posted|live)\b|\bneed (?:to send |to share )?(?:the )?live links?\b|\ball?ign (?:kar|kr)/i;
  var EDIT = /revise|slide|tags? dal|caption (change|me)|mandates? dal|add (the )?(tag|caption|hashtag)|chang(e|ed)|remove|mention/i;
  var OKD = /approved|\bgtg\b|good to go|take (this|it|these) live|please take|pls take/i;
  var STOP = [[/\bdrop (it|this)\b(?!\s+(?:in|into|below|here|on)\b)|\bcancel(led)?\b(?!.*\?)|not needed|don.?t (take|post)/i, 'Cancelled'], [/\bpause\b|\bon hold\b|(pls|please) hold|skip for now/i, 'On hold'], [/client (has )?reject/i, 'Rejected by client']];
  var NOTYET = /\bdedicated\b|client .{0,20}(nai|nahi|nhi|not)|(nai|nahi|nhi) (manega|manenge|agree)/i;     // the first post was not what was asked
  var IASK = /\b(shall|should|can) (i|we) (take|post)\b/i;                       // the posting side asks for the go-ahead
  var REPOST = /revised|re-?post|re-?upload|taken? (this |it )?down|delete/i;
  var FILEEND = /[-_.]\d*\.(mp4|png|jpe?g|mov)$|\.(mp4|png|jpe?g|mov)$/i;
  var STOPW = new Set(('this that with from have will your page post reel story live link please take campaign brief caption slide meme memes dump india indian just like when what they them their there into only also more most some very been were being about after before today tomorrow https http instagram organic according accordingly mandates mandate hashtags hashtag creative creatives asset assets text video image drive google docs folder folders share view copy same wldd profile sarcastic indians hello everyone ' +
    'need needs each every first second third step format link check these those here have make sure keep only please brand legal goal timeline mention include visible tone core narrative note new series launch latest episode still time official page content').split(' '));

  function norm(n) { return String(n || '').normalize('NFKC').replace(/\s*WLDD\s*$/i, '').trim(); }
  function first(n) { return norm(n).toLowerCase().split(' ')[0] || ''; }
  function nourl(t) { return String(t || '').replace(/https?:\/\/\S+/g, ' '); }
  function clean(t) { return nourl(t).replace(new RegExp('@' + W + '+', 'gu'), ' ').replace(/\s+/g, ' ').trim(); }
  function saysStory(t) { return /\bstor(y|ies)\b/i.test(nourl(t).replace(/\b(?:girls?|marketing)[ ._]?(?:life)?[ ._]?stories\b|[\w]+[._][\w.]*/gi, ' ')); }      // "girls.life.stories" is a page, not a story ask
  function pagesIn(t) {
    t = nourl(String(t || '').replace(/https?:\/\/(?:www\.)?instagram\.com\/([\w.]+)\/?(?=\s|$)/g, ' $1 '));
    if (!/_relatablegram_/.test(t)) t = t.replace(/\.(mp4|png|jpe?g|mov|pdf)\b/gi, ' ').replace(/_/g, ' ');
    var f = PAGES.concat(EXTRA).filter(function (p) { return p[1].test(t); }).map(function (p) { return p[0]; });
    // "fresh indian memes" is not theindianmemes
    if (f.indexOf('freshindianmemes') >= 0 && !PAGES[1][1].test(t.replace(/\bfresh\s*indian\s*memes?\b/gi, ' '))) f = f.filter(function (p) { return p !== 'theindianmemes'; });
    return f;
  }
  var EXTRA = [];
  function addPage(user, extra) { if (PAGES.some(function (p) { return p[0] === user; }) || EXTRA.some(function (p) { return p[0] === user; })) return;
    EXTRA.push([user, new RegExp('\\b(' + [user].concat(extra || []).map(function (x) { return String(x).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ _]+/g, '\\s*'); }).filter(Boolean).join('|') + ')\\b', 'i')]); }
  // the words of an article's address ("…/samay-raina-becomes-the-first-creator/") say what the campaign is when the message itself does not
  function slug(t) { var o = new Set(); (String(t || '').match(/https?:\/\/\S+/g) || []).forEach(function (u) { (u.match(/[a-z]+(?:-[a-z0-9]+){3,}/g) || []).forEach(function (x) { x.split('-').forEach(function (w) { if (w.length >= 5 && !STOPW.has(w)) o.add(w); }); }); }); return o; }
  function tagsOf(t) { var o = new Set(); String(t || '').replace(new RegExp('#(' + W + '{3,})', 'gu'), function (m, h) { o.add(h.toLowerCase()); return m; }); return o; }
  function brand(t) {                                                            // brand words: hashtags, @accounts, words with a capital
    var out = new Set(); t = nourl(t).replace(/@\d+/g, ' ');
    t.replace(/[#@]([A-Za-z][\w.]{2,})/g, function (m, h) { h.replace(/([a-z])([A-Z])/g, '$1 $2').split(/\s+/).forEach(function (w) { out.add(w.toLowerCase()); }); return m; });
    t.replace(/\b[A-Z][A-Za-z]{3,}/g, function (w) { out.add(w.toLowerCase()); return w; });
    return new Set(Array.from(out).filter(function (w) { return w.length >= 4 && !STOPW.has(w) && !PAGES.some(function (p) { return p[1].test(w); }); }));
  }
  function and(a, b) { return Array.from(a).filter(function (x) { return b.has(x); }); }
  function or(a, b) { var o = new Set(a); b.forEach(function (x) { o.add(x); }); return o; }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  // the campaign's name when it is said in words: "new campaign for Call me Bae", "quick brief for the District Weekend Drops"
  function saidName(t) { var m = /\b(?:campaign|brief|release of the movie|launch) (?:for |of |is )?(?:the )?([A-Z][^\n.,:|]{4,40})/.exec(nourl(t)); return m && !pagesIn(m[1]).length ? m[1].replace(/\s+(?:here|on|please|pls|carousel|post|reel)\b.*$/i, '').trim().toLowerCase() : ''; }
  function links(t) { return SLACK2.links(t); }
  function liveTime(c) { return SLACK2.liveTime(c); }

  // msgs: { t, from, text, file, media, kind, key, reply (key of the message it replies to), q ({author, text}) }
  function prepare(msgs) {
    var M = msgs.map(function (m, i) { var o = { i: i, t: m.t, who: m.from === 'You' ? SELF : norm(m.from), text: String(m.text || ''), file: String(m.file || ''), media: !!m.media, kind: m.kind || 'text', key: m.key, up: null, tags: [] }; o.links = links(o.text); return o; });
    var by = {}; M.forEach(function (m) { if (m.key) by[m.key] = m; });
    M.forEach(function (m, i) { var r = msgs[i].reply; if (r && by[r] && by[r].i < i) m.up = by[r]; });
    people(M);
    return M;
  }
  // "@number" -> person, learned from who answers when tagged; "@Name" (phone export) -> the person of that name
  function people(M) {
    var v = {}, add = function (g, p, n) { v[g] = v[g] || {}; v[g][p] = (v[g][p] || 0) + n; }, nums = function (t) { return uniq((String(t).match(/@(\d{8,})/g) || []).map(function (x) { return x.slice(1); })); };
    M.forEach(function (m) {
      if (m.up && m.up.who !== m.who) { var tg = nums(m.up.text); tg.forEach(function (g) { add(g, m.who, tg.length === 1 ? 3 : 1); }); }
      var t2 = nums(m.text); if (t2.length !== 1) return;
      var nx = M.slice(m.i + 1, m.i + 6).filter(function (x) { return x.who !== m.who && x.t - m.t < 900; })[0]; if (nx) add(t2[0], nx.who, 1);
    });
    M.forEach(function (m) { nums(m.text).forEach(function (g) { add(g, m.who, -6); }); });      // nobody tags himself
    function lead(g, p) { var r = Object.keys(v[g]).filter(function (q) { return q !== p; }).map(function (q) { return v[g][q]; }); return v[g][p] - (r.length ? Math.max(Math.max.apply(null, r), 0) : 0); }
    var all = []; Object.keys(v).forEach(function (g) { Object.keys(v[g]).forEach(function (p) { if (v[g][p] >= 3) all.push([lead(g, p), v[g][p], g, p]); }); });
    all.sort(function (a, b) { return b[0] - a[0] || b[1] - a[1] || (a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : a[3] < b[3] ? 1 : -1); });
    var tag = {}, used = {}; all.forEach(function (x) { if (tag[x[2]] || used[x[3]]) return; tag[x[2]] = x[3]; used[x[3]] = 1; });
    var names = uniq(M.map(function (m) { return m.who; })).filter(function (n) { return n.length > 2; }).sort(function (a, b) { return b.length - a.length; });
    M.forEach(function (m) {
      m.tags = (m.text.match(/@(\d{8,})/g) || []).map(function (x) { return tag[x.slice(1)] || '?'; });
      var t = m.text.normalize('NFKC').toLowerCase();
      names.forEach(function (n) { var k = '@' + n.toLowerCase(); if (t.indexOf(k) >= 0) { m.tags.push(n); t = t.split(k).join(' '); } });
    });
  }

  function build(msgs, opts) {
    var M = prepare(msgs), portal = opts.portal || {}, OURS = opts.pageUsers, owner = function (l) { return l.user || (opts.ownerOf && opts.ownerOf(l)) || ''; }, caption = function (l) { return String((opts.captionOf && opts.captionOf(l)) || ''); };
    var home = pagesIn(opts.group || '');                                         // a page's own group ("The Indian Memes Internal"): asks with no page name are for it
    var TEAM = { natasha: [] }, tp = opts.teamByPage || {};
    Object.keys(tp).forEach(function (p) { tp[p].forEach(function (n) { n.split(' ').forEach(function (f) { TEAM[f] = TEAM[f] || []; (p === 'freshindianmemes' ? ['freshindianmemes', 'sarcaxmind', 'tandoorimemes', 'totalchutzpa'] : [p]).forEach(function (x) { if (TEAM[f].indexOf(x) < 0) TEAM[f].push(x); }); }); }); });
    var briefs = {}, posted = {}, oc = {}, uk = {}, inc = function (o, k) { o[k] = (o[k] || 0) + 1; };
    function ours(u) { return OURS.indexOf(u) >= 0; }
    M.forEach(function (m) { if (clean(m.text).length > 250 && REALBRIEF.test(m.text)) inc(briefs, m.who); if (m.links.some(function (l) { return ours(owner(l)); })) inc(posted, m.who); });
    function team(n) { return TEAM.hasOwnProperty(first(n)) && !(briefs[n] && !posted[n]); }       // same first name on the campaign side = not the page team
    function also(n) { return first(n) === ALSO; }
    function poster(n) { return team(n) || also(n); }
    function dual(n) { return team(n) && briefs[n] > 0; }                         // two people with one name: may post and may ask; a tag says nothing about the page
    function pagesof(n) { return team(n) && !dual(n) ? TEAM[first(n)] : []; }
    // ---- 1) links ----
    var L = [], seen = {}, notours = [];
    // "Will this work?" / "for example" beside a link = shown as a sample, not a live link
    function sample(m) { return M.slice(Math.max(0, m.i - 2), m.i + 3).some(function (x) { return x.who === m.who && Math.abs(x.t - m.t) <= 180 && (/will this work|like this|for ex(ample)?\b|\breference\b|already posted/i.test(x.text) || ASKED.test(x.text)); }); }
    M.forEach(function (m) { if (!poster(m.who) || (m.links.length && sample(m))) return; m.links.forEach(function (l) {
      if (seen[l.code]) return; var o = owner(l); 
      if (SLACK2.POSTERS[o] && !SLACK2.POSTERS[o].some(function (n) { return n.split(' ')[0] === first(m.who); })) return;      // not one of the people who post for that page
      seen[l.code] = 1;
      if (o && (!ours(o) || liveTime(l.code) < (SINCE[o] || 0))) { notours.push(l.code); return; }
      L.push({ code: l.code, kind: l.kind, user: l.user, t: m.t, page: o, by: m.who, m: m, lt: liveTime(l.code) }); }); });
    // people who post for pages that are not ours answer briefs, they never ask
    M.forEach(function (m) { m.links.forEach(function (l) { var o = owner(l); if (o && !ours(o)) inc(oc, m.who); if (l.kind !== 'story' && !o) inc(uk, m.who); }); });
    var asks = {}; M.forEach(function (m) { if (m.tags.some(function (n) { return team(n); }) || home.length === 1) if (ASKH.test(m.text) || FINAL.test(m.text)) inc(asks, m.who); });       // somebody who keeps asking the page team is a requester, whatever links he shares
    var otherteam = {}; Object.keys(oc).concat(Object.keys(uk)).forEach(function (n) { if (!poster(n) && !briefs[n] && !(asks[n] >= 3) && !(opts.askers && opts.askers[n]) && (oc[n] || uk[n] >= 2)) otherteam[n] = 1; });
    // ---- 2) blocks: one person's messages in a row ----
    var B = [], of = {}, usual = {};
    M.forEach(function (m) {
      if (m.kind === 'deleted' || (m.kind === 'sticker' && !m.up)) return;
      var b = B[B.length - 1], p = b && b.m[b.m.length - 1];
      if (b && b.who === m.who && m.t - p.t <= GAP && p.i >= m.i - 2) b.m.push(m); else B.push(b = { who: m.who, m: [m], reqs: [] });
      of[m.i] = b;
    });
    B.forEach(function (b, k) {
      b.k = k; b.t = b.m[0].t; b.text = b.m.map(function (m) { return m.text; }).join('\n'); b.tags = [].concat.apply([], b.m.map(function (m) { return m.tags; }));
      b.asset = b.m.some(function (m) { return m.media || /drive\.google|docs\.google/.test(m.text); });
      b.pages = uniq([].concat.apply([], b.m.map(function (m) { return pagesIn(m.text); }))); b.other = OTHERS.test(nourl(b.text));
      if (!b.pages.length && !b.other) {                                          // page only in the file name ("theindianmemes.mp4")
        b.pages = uniq([].concat.apply([], b.m.map(function (m) { return pagesIn(m.file.replace(FILEEND, '')); })));
        b.other = b.m.some(function (m) { return OTHERS.test(m.file.replace(/[._-]/g, ' ')) || /thesocialvillage/i.test(m.file); });
      }
      if (!poster(b.who) || also(b.who)) { var u = usual[b.who] = usual[b.who] || { ours: 0, other: 0 }; u.ours += b.pages.length; if (b.other && !b.pages.length) u.other++; }
      b.brand = brand(b.text); b.tagsin = tagsOf(b.text);
    });
    // a brief with no page: the same person's next message (within 10 minutes) says for whom it is
    B.forEach(function (b, k) {
      if (clean(b.text).length <= 250 || b.pages.length || b.other || !BRIEF.test(b.text)) return;
      B.slice(k + 1, k + 5).some(function (x) {
        if (x.who !== b.who || x.t - b.t > 600 || x.asset) return false;
        b.tags = b.tags.concat(x.tags); b.other = b.other || x.other; if (!b.pages.length) b.pages = x.pages.slice();
        return x.pages.length || x.other || x.tags.length;
      });
    });
    B.forEach(function (b) { var e = b.pages.filter(function (p) { return b.t < (SINCE[p] || 0); }); if (e.length) { b.pages = b.pages.filter(function (p) { return e.indexOf(p) < 0; }); b.other = b.other || !b.pages.length; } });
    var R = [], skipped = [];
    function has(a, x) { return a.indexOf(x) >= 0; }
    function linkedby(q, t) {                                                     // its live link is already in the chat at time t
      return L.some(function (l) {
        if (l.t >= t || l.t < q.t || l.lt < q.t - 3600 || (l.page && !has(q.cand, l.page))) return false;
        var u = l.m.up; if (u && of[u.i] && has(of[u.i].reqs, q)) return true;
        return q.brand.size && l.page && and(or(brand(caption(l)), tagsOf(caption(l))), q.brand).length >= 2;
      });
    }
    function openr(who, t, back) { return R.filter(function (q) { return q.who === who && t - q.t > 0 && t - q.t <= (back || BACK) && !linkedby(q, t); }); }
    function push(a, xs) { xs.forEach(function (x) { if (!has(a, x)) a.push(x); }); return a; }
    B.forEach(function (b, k) {
      var who = b.who, txt = b.text, c = clean(txt), ups = b.m.filter(function (m) { return m.up; }).map(function (m) { return m.up; }), parents = [];
      ups.forEach(function (u) { var pb = of[u.i]; if (pb && pb !== b) push(parents, pb.reqs.concat(pb.adopt ? pb.adopt.reqs : [])); });
      var prev = B[k - 1];
      if (!ups.length && !parents.length && team(who) && prev && b.t - prev.m[prev.m.length - 1].t <= 600) { b.m[0].up = prev.m[prev.m.length - 1]; parents = prev.reqs.slice(); }    // the page team answers at once without using reply
      parents.forEach(function (q) { q.msgs.push(b); });
      ups.forEach(function (u) {                                                  // "this is approved, take it live" on one's own picture sent just before
        var pb = of[u.i]; if (pb && pb !== b && pb.who === who && pb.loose && !pb.adopt && ASK.test(txt)) { b.asset = true; b.brand = or(b.brand, pb.brand); pb.adopt = b; } });
      if ((poster(who) && !also(who) && !dual(who)) || otherteam[who]) { b.reqs = parents; return; }                                       // the page team never asks
      b.m.forEach(function (m) { var pb = m.up && of[m.up.i]; if (!pb || pb === b || team(who)) return;
        STOP.forEach(function (s) { if (!s[0].test(m.text)) return; var pg = pagesIn(m.up.text); pb.reqs.forEach(function (q) { if (!pg.length || pg.some(function (p) { return has(q.cand, p); })) q.stop = s[1]; }); }); });
      var long = c.length > 250 && (BRIEF.test(txt) || (home.length === 1 && c.length > 300 && /\bidea\b|campaign|conversation|overall|launch|offer|\bfocus|copy zone/i.test(txt) && !/caption/i.test(txt.slice(0, 60)))), okd = OKD.test(txt), ask = ASK.test(txt) || okd || COVER.test(txt), chase = CHASE.test(c) && c.length < 120, edit = EDIT.test(c) && !b.asset && c.length < 120;
      var tagPages = uniq([].concat.apply([], b.tags.map(pagesof)));
      var inHome = home.length === 1, urls = /https?:\/\//.test(txt), newWord = /\bnew (?:brief|campaign)\b|one more|another/i.test(txt), multi = !inHome && !b.pages.length && ALLP.test(txt) && (ask || long);
      function newReq(cand, t0, o) {
        var q = { who: who, t: t0, cand: cand.slice(), page: cand.length === 1 ? cand[0] : '', named: !!b.pages.length, brand: new Set(b.brand), more: new Set(), tagset: tagsOf(txt), b: b, msgs: [b], links: [], story: saysStory(txt), stop: '', notes: [], text: txt, how: '', sure: true, old: [], many: COPIES.test(txt) };
        Object.keys(o || {}).forEach(function (x) { q[x] = o[x]; }); R.push(q); b.reqs = b.reqs.concat([q]); return q;
      }
      // a brief that the page side only passed on ("You" = Ritik): the campaign person who follows it up is the requester, and what he sends later is the same request
      if (inHome && !team(who) && first(who) !== first(SELF)) R.forEach(function (q) { if (!q.passed || b.t - q.t <= 0 || b.t - q.t > 5 * DAY || !has(q.cand, home[0]) || !(and(or(q.brand, q.more), b.brand).length || ups.some(function (u) { return of[u.i] === q.b; }))) return; q.passed = false; q.who = who; if (!has(q.msgs, b)) q.msgs.push(b); });
      if (inHome && !long) {
        var mineO = openr(who, b.t).filter(function (q) { return !b.pages.length || q.cand.some(function (p) { return has(b.pages, p); }); });
        // the final answer to an earlier request: the one with the same brand, else the newest one the page team has sent a draft for
        if (!parents.length && !newWord && ((!b.asset && /\btake (?:it |this )?(?:post )?down\b|\btaken down\b|\bdelete\b/i.test(txt)) || (EDIT.test(c) && !FINAL.test(txt) && ups.some(function (u) { return team(u.who) && (u.media || u.links.length); })))) {      // a change to a draft or to the live post, not a new request
          var ch = mineO.filter(function (q) { return and(or(q.brand, q.more), b.brand).length; }); ch = ch.length ? ch.slice(-1) : mineO.slice(-1); ch.forEach(function (q) { q.msgs.push(b); }); b.reqs = ch; return;
        }
        if (FINAL.test(txt) && !newWord && !parents.length && mineO.length) {
          var sb = mineO.filter(function (q) { return and(or(q.brand, q.more), b.brand).length; }), dr = mineO.filter(function (q) { return B.slice(q.b.k + 1, k).some(function (x) { return team(x.who) && x.m.some(function (m) { return m.media; }); }); });
          var tg = sb.length ? sb.slice(-1)[0] : dr.length ? dr.slice(-1)[0] : mineO.length === 1 ? mineO[0] : null;
          if (tg && !sb.length && b.t - tg.t > 2 * DAY) tg = null;                    // too long ago to be sure
          if (tg && !(b.brand.size && tg.brand.size && !sb.length && b.asset && b.tagsin.size)) { tg.msgs.push(b); tg.more = or(tg.more, b.brand); tg.tagset = or(tg.tagset, tagsOf(txt)); b.reqs = b.reqs.concat([tg]); return; }
        }
        // "GTG" under the page team's draft, and the request itself never came in this chat: this is the first message on it
        if (FINAL.test(txt) && !parents.length && !mineO.length && ups.some(function (u) { return team(u.who) && u.media; })) { newReq(b.pages.length === 1 ? b.pages : home, b.t); return; }
        // the same thing for one more page: "one for sarcastic.ind", "Sarcaxmic too"
        var others = b.pages.filter(function (p) { return p !== home[0]; }), lastQ = R.filter(function (q) { return q.who === who && b.t - q.t >= 0 && b.t - q.t <= 3 * DAY; }).slice(-1)[0];
        // moved to another page (Swiggy, 25 Dec 2026): no slot here, then "take it live on Sarcaxmic", "change the handle to Sarcaxmic" = a request
        // for the new page, and this page's request is Cancelled: page changed. Without "no slot" / "instead" / "change the handle" both stay.
        var homeQ = others.length === 1 && b.pages.length === 1 && ask && !/\bif\b|whether|i.?ll (?:see|check|ask)/i.test(txt) && !newWord && !SLOTQ.test(txt) && !b.asset && !urls ? openr(who, b.t, 2 * DAY).filter(function (q) { return has(q.cand, home[0]) && !q.story && !q.stop; }).slice(-1)[0] : null;
        if (homeQ && !R.some(function (q) { return q.who === who && has(q.cand, others[0]) && b.t - q.t <= 2 * DAY; })) {
          var gone = /\binstead\b|change (?:the )?(?:handle|page) to/i.test(txt) || B.slice(homeQ.b.k + 1, k).some(function (x) { return team(x.who) && NOSLOTW.test(x.text); });
          newReq(others, b.t, { brand: or(homeQ.brand, homeQ.more), tagset: new Set(homeQ.tagset), named: true });
          if (gone) { homeQ.stop = 'Cancelled'; homeQ.moved = others[0]; homeQ.notes.push('Page changed: shifted to ' + others[0]); }
          return;
        }
        if (!b.asset && !urls && others.length === 1 && lastQ && c.length < 160 && !SLOTQ.test(txt) && /\b(?:one for|too|also|bhi|format)\b/i.test(c) && !R.some(function (q) { return q.who === who && has(q.cand, others[0]) && b.t - q.t <= 3 * DAY && b.t >= q.t; })) {
          newReq(others, b.t, { brand: or(lastQ.brand, lastQ.more), tagset: new Set(lastQ.tagset), named: true, story: lastQ.story }); return; }
        if (!b.asset && !urls && !/\bstor(y|ies)\b/i.test(txt) && (SLOTQ.test(txt) || !(others.length && !mineO.length))) {               // words only: a slot question, a reminder or a change – about what is already asked
          if (SLOTQ.test(txt) && !NOSLOTQ.test(txt) && !parents.length && !mineO.length && !also(who)) {      // (user, 25 Dec 2026) asking for a slot, or asking if there is one, is a request too
            (b.pages.length ? b.pages : home).forEach(function (p) { newReq([p], b.t, { slotAsk: true, sure: false }); }); return;
          }
          if (SLOTQ.test(txt) || !(ASKH.test(txt) || (ask && newWord)) || (mineO.length && !newWord)) {
            var shared = mineO.filter(function (q) { return and(or(q.brand, q.more), b.brand).length; }), on = parents.length ? parents : shared.length ? shared.slice(-1) : mineO.slice(-1); on.forEach(function (q) { if (!has(q.msgs, b)) q.msgs.push(b); q.more = or(q.more, b.brand); q.tagset = or(q.tagset, tagsOf(txt)); }); b.reqs = on.slice(); return; }
        }
        if (ASKH.test(txt) && (b.asset || urls || b.tags.length)) ask = true;
      }
      if (!(b.asset || long || (ask && inHome && urls) || multi || (ask && (b.pages.length || b.tags.length || home.length === 1) && !chase && !edit))) {
        if (b.pages.length && !parents.length) {
          b.pages.forEach(function (p) { parents = parents.concat(R.filter(function (x) { return x.who === who && has(x.cand, p) && b.t - x.t > 0 && b.t - x.t <= BACK; }).slice(-1)); });
          parents.forEach(function (q) { q.msgs.push(b); });
        }
        b.reqs = parents;
        if (b.brand.size) parents.forEach(function (q) { q.more = or(q.more, b.brand); });
        if (!parents.length || b.tags.length) tagPages.forEach(function (p) {     // mandates for the one open request of the tagged person
          var o = openr(who, b.t, 5 * DAY).filter(function (q) { return q.cand.length === 1 && q.cand[0] === p && !has(b.reqs, q); });
          if (o.length === 1 && b.brand.size) { o[0].more = or(o[0].more, b.brand); o[0].tagset = or(o[0].tagset, tagsOf(txt)); b.reqs = b.reqs.concat(o); o[0].msgs.push(b); } });
        return;
      }
      if (!b.pages.length && OFFICE.test(c)) { b.reqs = parents; skipped.push([b, 'office matter, no campaign']); return; }
      if (!b.asset && TOCOME.test(c)) { b.reqs = parents; skipped.push([b, 'only an announcement, the brief is still to come']); return; }
      if (inHome && long && (team(who) || first(who) === first(SELF))) { newReq(b.pages.length ? b.pages.slice(0, 1) : home, b.t, { passed: true, fwd: true }); return; }
      if (multi) { newReq([], b.t, { multi: true, slug: slug(txt) }); return; }
      if (also(who) && !((ask || (long && inHome)) && (b.pages.length || tagPages.length || home.length === 1))) { b.reqs = parents; return; }
      if (IASK.test(txt) && !b.pages.length) { b.reqs = parents; return; }
      if (!b.pages.length && (uniq(b.tags).filter(function (n) { return otherteam[n]; }).length >= 2 || (b.tags.length && !tagPages.length && b.tags.some(function (n) { return otherteam[n]; })))) { b.reqs = parents; skipped.push([b, 'for other pages (person tagged)']); return; }
      if (!b.pages.length && !long && EDIT.test(c) && c.length < 160 && !b.tagsin.size) { b.reqs = parents; return; }                       // feedback with a picture
      if (!b.asset && !b.pages.length && !long && b.brand.size) {                 // the brand of a recent request again, no new asset, no page
        var rec = R.filter(function (q) { return q.who === who && b.t - q.t > 0 && b.t - q.t <= 5 * DAY && and(or(q.brand, q.more), b.brand).length; });
        if (rec.length) {
          openr(who, b.t, 5 * DAY).forEach(function (q) { if (!has(rec, q) && q.cand.length === 1 && has(tagPages, q.cand[0]) && !and(q.brand, brand('#' + Array.from(q.tagset).join(' #'))).length) rec.push(q); });
          rec.forEach(function (q) { q.msgs.push(b); q.more = or(q.more, b.brand); q.tagset = or(q.tagset, tagsOf(txt)); });
          b.reqs = push(parents.slice(), rec); return;
        }
      }
      if (parents.length && !b.pages.length && !long && ups.some(function (u) { return of[u.i] !== b; }) && !(b.asset && ask && b.brand.size && !parents.some(function (q) { return q.brand.size && and(b.brand, or(q.brand, q.more)).length; }))) { b.reqs = parents; return; }
      var groups;
      if (b.pages.length) groups = b.pages.map(function (p) { return [p]; });
      else if (b.other) { b.reqs = parents; skipped.push([b, 'other pages']); return; }
      else if (home.length === 1) groups = [home.slice()];
      else if (tagPages.length) groups = [tagPages];
      else {
        var us = usual[who] || { ours: 0, other: 0 }; if (us.other > us.ours) { skipped.push([b, 'other pages (this person only asks for those)']); return; }
        var nxt = B.slice(k + 1, k + 4).filter(function (x) { return x.who !== who && x.t - b.t < 1800 && pagesof(x.who).length; })[0];
        if ((long || ask) && nxt) groups = [pagesof(nxt.who)];
        else if (long || (b.asset && ask)) groups = [[]];
        else { b.loose = true; skipped.push([b, 'asset without ask / page']); return; }
      }
      // a picture without any ask words in a page's own group is chat, unless it names the page
      if (home.length === 1 && !b.pages.length && !ask && !long) { b.loose = true; b.reqs = parents; skipped.push([b, 'asset without ask / page']); return; }
      groups.forEach(function (cand) {
        var o = openr(who, b.t).filter(function (q) { return !cand.length || q.cand.some(function (p) { return has(cand, p); }); }), join = [];
        var fresh = inHome && (newWord && /\bnew (?:brief|campaign)/i.test(txt) || /\bbrief\b/i.test(txt) && urls && b.asset) || (inHome && c.length > 250 && b.asset && !FINAL.test(txt));      // a new brief of its own never joins an older open request
        if (o.length && !long && !fresh) {
          var same = o.filter(function (q) { var x = and(or(q.brand, q.more), b.brand); if (x.length >= 2) return true;
            var hw = new Set(); (txt + ' ' + q.text).replace(new RegExp('#(' + W + '+)', 'gu'), function (m, h) { brand('#' + h).forEach(function (w) { hw.add(w); }); return m; }); return x.some(function (w) { return hw.has(w); }); });
          if (same.length) join = cand.length === 1 ? same.slice(-1) : same;
          else if (!b.brand.size && !b.pages.length) join = o.filter(function (q) { return b.t - q.t <= (okd || ask ? BACK : 5 * DAY); });     // one of the open ones, the link decides which
        }
        if (join.length) { join.forEach(function (q) { q.msgs.push(b); q.more = or(q.more, b.brand); q.tagset = or(q.tagset, tagsOf(txt)); }); push(b.reqs, join); return; }
        var t0 = b.t;
        if (!long && b.pages.length > 1 && cand.length === 1) {                   // several pages in one block: each page's part starts at its own first picture
          var seg = []; b.m.some(function (m) { seg.push(m); var pg = pagesIn(m.text); if (pg.length === 1 && pg[0] === cand[0]) { t0 = (seg.filter(function (x) { return x.media || /drive\.google/.test(x.text); })[0] || m).t; return true; } if (pg.length) seg = []; return false; });
        }
        newReq(cand, t0);
      });
    });
    // a brief without a page right before "Page : X" messages of the same person = the brief of those requests
    R.slice().forEach(function (q) {
      if (q.cand.length && q.named) return;
      var kids = R.filter(function (x) { return x !== q && x.who === q.who && x.named && x.t - q.t >= 0 && x.t - q.t <= 600; });
      if (!kids.length || clean(q.text).length <= 250) return;
      kids.forEach(function (x) { x.t = q.t; x.brand = or(x.brand, q.brand); x.text = q.text + '\n' + x.text; x.msgs = x.msgs.concat(q.msgs); });
      B.forEach(function (b) { if (has(b.reqs, q)) b.reqs = push(b.reqs.filter(function (y) { return y !== q; }), kids); });
      R.splice(R.indexOf(q), 1);
    });
    R.forEach(function (q) { q.msgs.forEach(function (b) { if (team(b.who) && /caption/i.test(b.text)) q.more = or(q.more, brand(b.text.replace(/caption options?/gi, ''))); }); });
    // ---- 3) match ----
    function chain(m) {
      var out = [], u = m.up;
      while (u && out.length < 14) { out.push(u); var v = u.up; if (!v && of[u.i]) v = of[u.i].m.slice().reverse().filter(function (x) { return x.up && x.i < u.i && !has(out, x.up); }).map(function (x) { return x.up; })[0]; u = v; }
      return out;
    }
    function score(q, l) { var cp = caption(l), cw = or(brand(cp), tagsOf(cp)); (cp.toLowerCase().match(/[a-z]{4,}/g) || []).forEach(function (w) { cw.add(w); }); var w = or(q.brand, q.more), n = and(w, cw).length + 3 * and(q.tagset, tagsOf(cp)).length + (q.said === undefined ? (q.said = saidName(q.text), 0) : 0) + (q.said && q.said.length > 5 && cp.toLowerCase().replace(/\s+/g, ' ').indexOf(q.said) >= 0 ? 3 : 0); return n || (w.size && cp ? -1 : 0); }
    function best(c, l) { var r = c.map(function (q) { return [score(q, l), q.t, q]; }).filter(function (x) { return x[0] > 0; }).sort(function (a, b) { return b[0] - a[0] || b[1] - a[1]; }); return r.length && (r.length === 1 || r[0][0] >= 2 * r[1][0]) ? [r[0][2]] : r.map(function (x) { return x[2]; }); }
    L.sort(function (a, b) { return a.t - b.t || a.m.i - b.m.i; });
    [1, 2].forEach(function (pass) { L.forEach(function (l) {                      // replies and hashtags first, so a mere hint never takes a request away from its real link
      if (l.req) return;
      var st = l.kind === 'story', pick = null, how = '', free, direct = false;
      // the person named with the link ("https://… @Sid") is the one who asked for it
      var after = []; M.slice(l.m.i + 1, l.m.i + 4).some(function (x) { if (x.links.length) return true; after.push(x); return false; });
      var told = uniq(l.m.tags.concat.apply(l.m.tags, after.filter(function (x) { return x.who === l.by && x.t - l.m.t <= 120 && !x.links.length && clean(x.text).length < 25; }).map(function (x) { return x.tags; })).filter(function (n) { return n !== '?' && n !== l.by; }));
      if (!told.some(function (n) { return R.some(function (q) { return q.who === n && q.t <= l.t; }); })) told = [];
      function ok(q) { return (!told.length || has(told, q.who)) && q.t <= l.lt + 3600 && l.t - q.t <= BACK && (!l.page || !q.cand.length || has(q.cand, l.page)); }
      var lb = of[l.m.i], start = chain(l.m);
      if (!start.length) lb.m.forEach(function (m) { start = start.concat(chain(m)); });
      if (!start.length) for (var i = lb.m[0].i - 1; i >= Math.max(0, l.m.i - 12); i--) {        // not a reply: right after a message that tags this person, or his own answer to it
        var x = M[i]; if (l.t - x.t > 3600) break;
        if (has(x.tags, l.by) || (x.who === l.by && x.up) || (x.up && x.up.who === l.by)) { start = [x].concat(chain(x)); break; } }
      start.some(function (u) {
        var c = (of[u.i] ? of[u.i].reqs : []).filter(ok); free = c.filter(function (q) { return !q.links.length; }); if (!free.length) free = c;
        if (free.length > 1) { var bb = best(free, l); if (bb.length) free = bb; }
        if (!free.length) return false;
        pick = free[free.length - 1]; how = 'Reply to the request'; pick.sure = pick.sure && (free.length === 1 || score(pick, l) > 0); direct = true; return true;
      });
      if (!pick) {                                                                // asked for whichever pages fit, or for a post every day: the hashtag or the campaign's name on the card says it belongs
        var pn = portal[l.code] && !SHARED_PORTAL_NAME.test(portal[l.code].name) ? brand(portal[l.code].name) : new Set(), all1 = R.filter(function (q) { return (q.multi || q.many) && ok(q) && q.t <= l.t && (q.story === st) && (and(q.tagset, tagsOf(caption(l))).length || and(or(q.brand, q.more), pn).length || (q.slug && and(q.slug, new Set(caption(l).toLowerCase().match(/[a-z]{5,}/g) || [])).length >= 3)); });
        if (all1.length) { pick = all1[all1.length - 1]; how = 'Caption / hashtag'; }
      }
      if (!pick) {
        var c = R.filter(function (q) { return ok(q) && !q.links.length && q.story === st && (!l.page || has(q.cand, l.page)); }), tg = l.m.tags.filter(function (n) { return n !== '?'; });
        if (tg.length && c.some(function (q) { return has(tg, q.who); })) c = c.filter(function (q) { return has(tg, q.who); });
        var good = best(c, l), r = c.slice().sort(function (a, b) { return b.t - a.t; });
        if (good.length === 1) { pick = good[0]; how = 'Caption / hashtag'; }
        else if (good.length) { pick = good[good.length - 1]; how = 'Caption / hashtag'; pick.sure = false; }
        else if (c.length === 1 && l.t - c[0].t <= 5 * DAY) { pick = c[0]; how = 'Only open request of the page'; pick.sure = false; }
        else if (c.length > 1 && l.t - r[0].t <= DAY && r[0].t - r[1].t >= 3 * DAY) { pick = r[0]; how = 'Newest open request of the page'; pick.sure = false; }
      }
      if (!pick || (pass === 1 && !(direct || (how === 'Caption / hashtag' && pick.sure)))) return;
      if (pick.multi || (pick.many && pick.links.length)) {
        var mo = pick; pick = {}; Object.keys(mo).forEach(function (x) { pick[x] = mo[x]; }); pick.links = []; pick.old = []; pick.notes = mo.multi ? ['Asked for all pages that fit'] : ['Daily post of the same campaign']; pick.multi = false; mo.taken = true; if (l.page) { pick.page = l.page; pick.cand = [l.page]; } R.push(pick);
      }
      if (pick.links.length) {
        var from = pick.links[pick.links.length - 1].t, since = [].concat.apply([], pick.msgs.map(function (b) { return b.m; })).filter(function (m) { return m.t > from && m.t <= l.t; });
        if (since.some(function (m) { return REPOST.test(m.text) || (NOTYET.test(m.text) && m.who === pick.who); })) { pick.old = pick.old.concat(pick.links); pick.links = []; pick.notes.push('Posted again, the first link is in Old link'); }
        else { var cp = {}; Object.keys(pick).forEach(function (x) { cp[x] = pick[x]; }); cp.links = []; cp.old = []; cp.notes = ['Second post for the same request']; cp.sure = false; pick = cp; R.push(pick); }
      }
      pick.links.push(l); pick.how = how; l.req = pick;
      var other = direct && score(pick, l) < 0 ? best(R.filter(function (q) { return q !== pick && ok(q) && !q.links.length && score(q, l) >= 2; }), l) : [];
      if (score(pick, l) < 0 && !(direct && !other.length)) { pick.sure = false; pick.notes.push('Caption does not mention the campaign'); }
      if (l.page) pick.page = l.page;
      if (how !== 'Reply to the request') pick.notes.push('Link was not a reply to the request');
    }); });
    // asked for "all pages": the pages named in an answer ("TDI UG, TIM, IST") are requests too; nothing named and no link in answer = no row
    R.slice().forEach(function (q) {
      if (!q.multi) return; var pg = [];
      M.forEach(function (m) { if (!m.up || !has(of[m.up.i] ? of[m.up.i].reqs : [], q) || !team(m.who) || m.links.length) return; pagesIn(m.text).forEach(function (p) { if (!has(pg, p)) pg.push(p); }); });
      pg.forEach(function (p) { if (R.some(function (x) { return x !== q && x.b === q.b && x.page === p; })) return; var c = {}; Object.keys(q).forEach(function (x) { c[x] = q[x]; }); c.multi = false; c.cand = [p]; c.page = p; c.links = []; c.old = []; c.notes = []; R.push(c); });
      if (pg.length || q.taken || !(q.tagset.size || (q.b.asset && clean(q.text).length > 250)) || q.story) R.splice(R.indexOf(q), 1);
    });
    // ---- 4) portal: a request with no link takes an approved card of that page: a hashtag or two campaign words, and only one ----
    var used = {}; L.forEach(function (l) { used[l.code] = 1; }); Object.keys(opts.used || {}).forEach(function (c) { used[c] = 1; });
    function card(c, pg, q, days, any) { var k = portal[c], lt; if (used[c] || (!any && opts.elsewhere && opts.elsewhere[c]) || k.sl || k.page !== pg || k.status !== 'Approved' || /^\d+$/.test(c) !== q.story) return null; lt = liveTime(c); return lt - q.t > 0 && lt - q.t <= days * DAY ? { code: c, kind: q.story ? 'story' : 'post', page: pg, user: q.story ? pg : '', lt: lt, t: lt } : null; }
    R.forEach(function (q) {
      if (q.links.length || (q.cand.length !== 1 && !q.page)) return;
      var pg = q.page || q.cand[0], hit = [];
      Object.keys(portal).forEach(function (c) { var l = card(c, pg, q, 20); if (!l) return; var w = or(q.brand, q.more), nm = brand(caption(l)); (portal[c].name.toLowerCase().match(/[a-z0-9]{4,}/g) || []).forEach(function (x) { if (!STOPW.has(x)) nm.add(x); });
        if (and(q.tagset, tagsOf(caption(l))).length || and(w, nm).length >= 2) hit.push(l); });
      // (28 Dec 2026) no "only card of the page that week" any more: nothing in common = no join, it once gave a film brief the card of another brand.
      // Only a card without a real campaign name ("TBD x …") is still told to Claude, as a hint in the notes.
      if (!hit.length) { var free = Object.keys(portal).map(function (c) { return SHARED_PORTAL_NAME.test(portal[c].name) ? card(c, pg, q, 7, true) : null; }).filter(Boolean);
        if (free.length === 1) q.notes.push('Not joined, no proof: possible link https://www.instagram.com/p/' + free[0].code + '/ (only portal card of the page that week)'); }
      if (hit.length === 1) { q.links = hit; q.how = 'Portal + caption'; q.page = pg; q.portal = true; used[hit[0].code] = 1; q.notes.push('Link found on portal, not in the chat'); }
    });
    // ---- 5) rows ----
    var out = [], keys = {};
    R.sort(function (a, b) { return a.t - b.t; }).forEach(function (q) {
      var l = q.links[0], pg = q.page || (q.cand.length === 1 ? q.cand[0] : q.cand.join(' / ')) || 'Page not named';
      if (l && l.lt - q.t > 5 * DAY) q.notes.push('Link came ' + Math.floor((l.lt - q.t) / DAY) + ' days after the request');
      var nm = l && portal[l.code] ? portal[l.code].name : '';
      if (!nm || /^first thought/i.test(nm)) {
        var tgs = []; q.msgs.forEach(function (b) { if (b.who === q.who) b.text.replace(/#([A-Za-z]\w{2,})/g, function (m, h) { if (!/^(ad|android)$/i.test(h)) tgs.push(h); return m; }); });
        var ti = /^\W*Brief for[^(\n]*\(([^)\n]+)\)|^\W*(?:Campaign|Brand)\s*[:\-]\s*([^\n]+)/im.exec(q.text), br = /\b([A-Z][a-z]\w+(?: ?(?:&|x) ?[A-Z]\w+)*) (?:is|are) launching/.exec(q.text);
        nm = ti ? (ti[1] || ti[2]).trim() : br ? br[1] : tgs.length ? tgs[0].replace(/([a-z])([A-Z])/g, '$1 $2') : 'Not named';
      }
      var key = q.b.m[0].key + '|' + pg.split(' ')[0]; while (keys[key]) key += '+'; keys[key] = 1;
      out.push({ requestTs: q.t, t: q.t, page: pg, campaign: nm, link: l || null, old: q.old, status: l ? 'Live' : q.stop || 'Pending', from: q.who, passed: !!q.fwd, story: q.story, how: q.how, sure: q.sure, notes: uniq(q.notes), key: key, text: q.text, msgKeys: q.b.m.map(function (m) { return m.key; }), portal: !!q.portal,
        files: [].concat.apply([], q.b.m.map(function (m) { return m.file ? [m.file] : []; })), thread: q.msgs.slice(1, 25).map(function (b) { return b.who + ': ' + b.text.slice(0, 200); }).join('\n') });
    });
    return { requests: out, left: L.filter(function (l) { return !l.req; }), skipped: skipped.map(function (x) { return { t: x[0].t, from: x[0].who, why: x[1], text: clean(x[0].text).slice(0, 200) }; }), links: L, notours: notours };
  }

  // JSON of the Chrome extension "Chat Export for WhatsApp" -> messages in the same shape as WA.parse(), with the reply and the file name
  function parseJson(text, group) {
    var j = JSON.parse(text); if (!j || !Array.isArray(j.messages) || !/^chat-export/.test(String(j.schema || ''))) throw new Error('this .json is not a WhatsApp chat export');
    var out = [], same = {};
    j.messages.forEach(function (m) {
      if (m.type === 'deleted' || !m.timestamp) return;
      var ts = Math.floor(m.timestamp / 1000), med = m.media, fn = String((med && med.fileName) || ''), txt = String(m.text || ''); if (fn && txt === fn) txt = '';
      var isMedia = !!med || /^(image|video|document|sticker|audio|unknown)$/.test(m.type);
      var o = { t: ts - ts % 60, ts: ts, from: String(m.author || ''), group: group, file: fn, kind: m.type, media: !!med && /^(image|video|document)$/.test(m.type), body: txt, raw: String(m.text || ''), q: m.quoted, text: (isMedia ? '<Media omitted>' + (txt ? '\n' : '') : '') + txt };
      var s = o.t + '|' + WA.normText(o.text); same[s] = (same[s] || 0) + 1; o.dup = same[s]; out.push(o);
    });
    // the export gives the quoted text, not the message: the newest earlier message with that author and text
    out.forEach(function (m, i) {
      if (!m.q) return; var a = m.q.author, qt = String(m.q.text || '').trim();
      for (var k = i - 1; k >= 0; k--) { var x = out[k]; if (x.from !== a) continue; if ((qt && x.raw.trim().slice(0, 80) === qt.slice(0, 80)) || (!qt && !x.raw.trim() && x.media)) { m.replyTo = x; break; } }
    });
    return out;
  }
  // who asks for campaigns, seen over ALL groups: such a person is never taken for "the team of other pages" in a group where he only shared some links (28 Dec 2026)
  function askers(msgs) {
    var br = {}, as = {}, out = {};
    msgs.forEach(function (m) { var n = m.from === 'You' ? SELF : norm(m.from), t = String(m.text || ''); if (clean(t).length > 250 && REALBRIEF.test(t)) br[n] = (br[n] || 0) + 1; if (ASKH.test(t) || FINAL.test(t)) as[n] = (as[n] || 0) + 1; });
    Object.keys(as).concat(Object.keys(br)).forEach(function (n) { if ((br[n] || 0) + (as[n] || 0) >= 8) out[n] = 1; });
    return out;
  }
  return { build: build, askers: askers, parseJson: parseJson, addPage: addPage, pagesIn: pagesIn };
})();


// ===================== DOUBTS → PAGE MANAGERS (24 Dec 2026) =====================
// Claude's check writes a row in the "Doubts" tab when chat, portal and post do not settle something. The website shows it under All campaigns
// ("To check") and takes the answer there. On Slack the page's manager and always Ritik only get the count and the link (user, 25 Dec 2026).
// Claude uses the answer in its next check. No answer = the row stays "To check". Managers chosen by the user, 24 Dec.
const DOUBT_TAB = 'Doubts';
const DOUBT_HEADERS = ['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)'];
const DOUBT_ALWAYS = 'U0BARFAHDL5';                       // Ritik: every doubt of every page
// Pages the user starts with later (29 Dec 2026: sarcastic.ind from January): no question about them is written, shown or sent before that day. The rows stay as they are.
const PAGE_STARTS = { 'sarcastic.ind': '01-01-2027 12:00 AM' };
function notYet_(page) { const p = String(page || '').split(/\s*[\/,]\s*/).map(x => x.trim().replace(/^@/, '')).filter(Boolean); return p.length > 0 && p.every(x => PAGE_STARTS[x] && Date.now() / 1000 < istEpoch(PAGE_STARTS[x])); }
const FOLLOWUP_DAYS = 7, FOLLOWUP_FROM = '01-11-2026 12:00 AM';
const FOLLOWUP_OPTIONS = ['Yes, still pending', 'No, it is cancelled', 'It went live (add the link in the box)'];
const DOUBTS_TO_MANAGERS = false;                         // user, 28 Dec 2026: "page managers ko mat bhej, mujhe hi bheja kar" – only Ritik gets the Slack message
const PAGE_MANAGERS = {
  'theindianmemes': ['U097Q6S7CSU'], 'sarcaxmic': ['U097Q6S7CSU'], 'jhalla.wallah': ['U097Q6S7CSU'],                                    // Shivalika
  'indiansavagetexts': ['U097BD1ND9S'],                                                                                                 // Aaditya
  '_relatablegram_': ['U0BARFAHDL5'], 'reelyflix': ['U0BARFAHDL5'],                                                                     // Ritik
  'freshindianmemes': ['U0C7VLB8BDZ'], 'sarcaxmind': ['U0C7VLB8BDZ'], 'tandoorimemes': ['U0C7VLB8BDZ'], 'totalchutzpa': ['U0C7VLB8BDZ'],   // Kratika
  'indian.standup': ['U0BSK2M9610'],                                                                                                    // Aryan
  'theinternet.club': ['U0CN01HSXBL'],                                                                                                  // Ayush
  'the.startupjourney': ['U097KL6U5JL'],                                                                                                // Pradheeksha
  'unemployed.graduate_': ['U0C6VA52FEZ'], 'thedopeindian': ['U0C6VA52FEZ'],                                                            // Chanchal
  'news.parody': ['U095CE2NJG2'],                                                                                                       // Priyanka
  'sarcastic.ind': ['U096UH1VANS'],                                                                                                     // Chanda. Yash (U0B4J9VLEQL) posts links but gets no doubts (user)
};
var DOUBTS = (function () {
  const C = {}; DOUBT_HEADERS.forEach((h, i) => { C[h.split(' (')[0]] = i; });
  const stamp = () => Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  function tab() { return book_().getSheetByName(DOUBT_TAB); }
  function rows(sh) { return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, DOUBT_HEADERS.length).getValues().map((r, i) => ({ n: i + 2, r: r.map(x => String(x === null || x === undefined ? '' : x)) })) : []; }
  function people(page) {
    if (!DOUBTS_TO_MANAGERS) return [DOUBT_ALWAYS];
    const out = []; String(page || '').split(/\s*[\/,]\s*/).forEach(p => (PAGE_MANAGERS[p.trim().replace(/^@/, '')] || []).forEach(u => { if (out.indexOf(u) < 0) out.push(u); }));
    if (out.indexOf(DOUBT_ALWAYS) < 0) out.push(DOUBT_ALWAYS); return out;
  }
  const lines = t => String(t || '').split('\n').map(x => x.trim().replace(/^(?:[•*-]|\d+[.)])\s+/, '')).filter(Boolean);
  const SITE = 'https://dpwldd.pages.dev/?view=campaigns&cat=All';
  const isLink = r => /same campaign/i.test(r[C['Question']]);                 // "Check if these two are the same campaign" = a link to check, anything else = a question
  const pagesOf = u => u === DOUBT_ALWAYS ? [] : Object.keys(PAGE_MANAGERS).filter(p => PAGE_MANAGERS[p].indexOf(u) >= 0);
  const url = u => { const p = pagesOf(u); return SITE + '&check=' + (p.length ? encodeURIComponent(p.join(',')) : 'all'); };        // opens at the questions, on this person's pages (Ritik: all)
  function text(u, open) {
    const l = open.filter(isLink).length, q = open.length - l, a = q ? q + (q === 1 ? ' question' : ' questions') + ' waiting for you' : '', b = l ? l + (l === 1 ? ' link' : ' links') + (q ? '' : ' waiting for you') + ' to check' : '';
    return 'There ' + ((q || l) === 1 ? 'is ' : 'are ') + [a, b].filter(Boolean).join(' and ') + '.\nPlease answer here: ' + url(u);
  }
  // long texts do not fit in a web address, so this one is sent as a body
  function post(channel, t, thread) {
    const res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', { method: 'post', contentType: 'application/json; charset=utf-8', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + CONFIG.SLACK_BOT_TOKEN },
      payload: JSON.stringify(Object.assign({ channel: channel, text: t, unfurl_links: false, unfurl_media: false }, thread ? { thread_ts: thread } : {})) });
    const j = JSON.parse(res.getContentText()); if (!j.ok) throw new Error('chat.postMessage: ' + j.error); return j;
  }
  // "Claude first" = the talk may have gone on somewhere else: the Claude check looks there, and only asks the user when it finds nothing (user, 29 Dec 2026)
  const first_ = x => /^claude first$/i.test(x.r[C['Status']].trim());
  // "Sent to" cell: one line per person = user|DM channel|message time
  function sentOf(r) { return lines(r[C['Sent to']]).map(x => x.split('|')).filter(x => x.length >= 3 && x[2]); }
  function locked(fn) { const l = LockService.getScriptLock(); l.waitLock(30000); try { return fn(); } finally { l.releaseLock(); } }

  function send() {
    if (PRODUCTION_PAUSED) return 0;
    const hour = Number(Utilities.formatDate(new Date(), CONFIG.TZ, 'H')); if (hour < 10 || hour >= 21) return 0;            // no DM to people at night: goes out from 10 AM
    if (!tab()) return 0;
    return locked(() => {
      const sh = tab(), all = rows(sh).filter(x => !notYet_(x.r[C['Page']]) && !first_(x) && x.r[C['ID']].trim() && x.r[C['Question']].trim() && !/^answered$/i.test(x.r[C['Status']].trim()) && !x.r[C['Used on']].trim());
      const fresh = all.filter(x => /^(new|sending)$/i.test(x.r[C['Status']].trim())).map(x => ({ x: x, done: sentOf(x.r), who: people(x.r[C['Page']]), bad: 0 }));
      const users = []; fresh.forEach(f => f.who.forEach(u => { if (users.indexOf(u) < 0 && !f.done.some(d => d[0] === u)) users.push(u); }));
      let n = 0;
      users.forEach(u => {                                                     // one message per person, however many are new
        const his = fresh.filter(f => f.who.indexOf(u) >= 0 && !f.done.some(d => d[0] === u));
        try {
          const j = post(u, text(u, all.filter(x => people(x.r[C['Page']]).indexOf(u) >= 0).map(x => x.r))); n++;
          his.forEach(f => { f.done.push([u, j.channel, j.ts]); sh.getRange(f.x.n, C['Sent to'] + 1).setValue(f.done.map(d => d.join('|')).join('\n')); }); SpreadsheetApp.flush();     // saved after every person: a crash never sends it twice
        } catch (e) { his.forEach(f => { f.bad++; }); Logger.log('doubt to ' + u + ': ' + e); alertUser('doubt DM to ' + u, e); }
      });
      fresh.forEach(f => sh.getRange(f.x.n, C['Status'] + 1).setValue(f.bad ? 'Sending' : 'Sent'));
      return n;
    });
  }
  // a DM to the bot: is it a reply to that message? Answers are taken on the website only, so it just gets the link again. { user, channel, thread, text } → { handled }
  function reply(m) {
    if (!tab()) return { handled: false };
    const t = String(m.text || '').trim(), mine = rows(tab()).map(x => ({ r: x.r, s: sentOf(x.r).filter(d => d[0] === m.user && d[1] === m.channel)[0] })).filter(y => y.s);
    if (m.thread ? !mine.some(y => y.s[2] === m.thread) : (m.user === DOUBT_ALWAYS || !mine.some(y => /^(sent|sending)$/i.test(y.r[C['Status']].trim())) || /\b(status|back ?fill)\b|^(run )?(smart )?tracker$/i.test(t))) return { handled: false };
    post(m.channel, 'Please answer on the website, so it is saved: ' + url(m.user), m.thread);
    return { handled: true };
  }
  // The website shows the same questions under All campaigns ("To check") and takes the answer there (user, 25 Dec 2026).
  // Used ones are sent too (the newest 300): the website keeps them under "Past questions", where an answer can still be changed (user, 28 Dec 2026).
  function list() {
    const all = rows(tab()).filter(x => x.r[C['ID']].trim() && x.r[C['Question']].trim() && !first_(x) && (x.r[C['Used on']].trim() || /^answered$/i.test(x.r[C['Status']].trim()) || !notYet_(x.r[C['Page']]))), used = x => !!x.r[C['Used on']].trim(), old = all.filter(used).slice(-300);
    return all.filter(x => !used(x) || old.indexOf(x) >= 0).map(x => ({ used: used(x), id: x.r[C['ID']].trim(), page: x.r[C['Page']].trim(), campaign: x.r[C['Campaign']].trim(),
      timeline: lines(x.r[C['Timeline']]), question: x.r[C['Question']].trim(), options: lines(x.r[C['Options']]), answers: lines(x.r[C['Answers']]), answered: used(x) || /^answered$/i.test(x.r[C['Status']].trim()),
      managers: used(x) ? [] : managersOf(x.r[C['Page']]).map(first), sent: managersGot(x) }));
  }
  // "Send to page manager" on a question (user, 29 Dec 2026): questions still go to Ritik only; one goes to the page's manager when it is sent from the website.
  // The question stays open and shows who has it.
  const first = u => { const n = String(userName(u) || '').trim().split(/\s+/)[0]; return !n || n === u ? 'the page manager' : n; };
  const managersOf = page => { const out = []; String(page || '').split(/\s*[\/,]\s*/).forEach(p => (PAGE_MANAGERS[p.trim().replace(/^@/, '')] || []).forEach(u => { if (u !== DOUBT_ALWAYS && out.indexOf(u) < 0) out.push(u); })); return out; };
  const managersGot = x => sentOf(x.r).filter(d => d[0] !== DOUBT_ALWAYS).map(d => ({ name: first(d[0]), at: Utilities.formatDate(new Date(Number(d[2]) * 1000), CONFIG.TZ, 'd MMM, h:mm a') }));
  function toManager(m) {
    if (!tab()) return { ok: false, error: 'No questions found.' };
    return locked(() => {
      const sh = tab(), hit = rows(sh).filter(x => x.r[C['ID']].trim() === m.id)[0];
      if (!hit) return { ok: false, error: 'This question was not found. Please reload the page.' };
      if (hit.r[C['Used on']].trim() || /^answered$/i.test(hit.r[C['Status']].trim())) return { ok: false, error: 'This question is already answered. Please reload the page.' };
      const who = managersOf(hit.r[C['Page']]), done = sentOf(hit.r); if (!who.length) return { ok: false, error: 'No page manager is saved for this page.' };
      const tl = lines(hit.r[C['Timeline']]).filter(l => !/^Why not sure:/.test(l)).slice(0, 3), name = hit.r[C['Campaign']].trim();
      const t = 'A question for you about ' + hit.r[C['Page']].trim() + (name && !/^not named$/i.test(name) ? ' (' + name + ')' : '') + ':\n*' + hit.r[C['Question']].trim() + '*\n' + tl.join('\n') + '\nPlease answer here: ' + SITE + '&check=' + encodeURIComponent(m.id);
      who.filter(u => !done.some(d => d[0] === u)).forEach(u => {              // a second press never sends it twice
        const j = post(u, t); done.push([u, j.channel, j.ts]); sh.getRange(hit.n, C['Sent to'] + 1).setValue(done.map(d => d.join('|')).join('\n')); SpreadsheetApp.flush();
      });
      hit.r[C['Sent to']] = done.map(d => d.join('|')).join('\n');
      return { ok: true, sent: managersGot(hit) };
    });
  }
  // Pending <-> Cancelled was changed in the table: the weekly question about that request is answered with it (called while the lock is held)
  function settle(key, status) {
    if (!tab()) return 0; const sh = tab(), one = v => String(v || '').replace(/\s+/g, ' ').trim(), k = status === 'Cancelled' ? 2 : 1;
    const mine = rows(sh).filter(x => one(x.r[C['Dashboard key']]) === key && !x.r[C['Used on']].trim() && lines(x.r[C['Options']]).join('|') === FOLLOWUP_OPTIONS.join('|'));
    mine.forEach(x => { const old = x.r[C['Answers']]; sh.getRange(x.n, C['Answers'] + 1).setValue((old ? old + '\n' : '') + 'Website (' + stamp() + '): ' + k + ' = ' + FOLLOWUP_OPTIONS[k - 1] + ' – changed in the table'); sh.getRange(x.n, C['Status'] + 1).setValue('Answered'); });
    return mine.length;
  }
  // an answer from the website: { id, choice (1..n), text } → { ok, answers }
  function web(m) {
    if (!tab()) return { ok: false, error: 'No questions found.' };
    return locked(() => {
      const sh = tab(), hit = rows(sh).filter(x => x.r[C['ID']].trim() === m.id)[0], one = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
      if (!hit) return { ok: false, error: 'This question was not found. Please reload the page.' };
      const o = lines(hit.r[C['Options']]), k = Number(m.choice) || 0, txt = one(m.text, 500);
      if (k && !(k >= 1 && k <= o.length)) return { ok: false, error: 'Please pick one of the answers.' };
      if (!k) return { ok: false, error: 'Please select an option.' };                       // a note alone is not saved (user, 27 Dec 2026)
      const line = 'Website (' + stamp() + '): ' + [k ? k + ' = ' + o[k - 1] : '', txt].filter(Boolean).join(' – '), old = hit.r[C['Answers']];
      const all = (old ? old + '\n' : '') + line;
      sh.getRange(hit.n, C['Answers'] + 1).setValue(all);
      const dunno = !txt && /don.?t know/i.test(o[k - 1]);                 // "I don't know" settles nothing: the question stays open for somebody else
      let noted = false; if (txt) try { noted = noteToRow_(hit.r[C['Dashboard key']], hit.r[C['Page']], txt); } catch (e) { problem_('save a note', e); }      // the text goes into the row's Notes
      if (hit.r[C['Used on']].trim()) sh.getRange(hit.n, C['Used on'] + 1).setValue('');      // changed after it was used: the next Claude check uses the new one
      if (!dunno) sh.getRange(hit.n, C['Status'] + 1).setValue('Answered');          // an answered question is not counted in the Slack message any more
      return { ok: true, answers: lines(all), open: !!dunno, noted: noted };
    });
  }
  // (user, 29 Dec 2026) Nothing is cancelled just because no news came: a page manager may have forgotten to send the link. The row stays Pending
  // and, one week after the last news about it, a question asks what happened. "Still pending" = asked again a week later, until it is live or cancelled.
  // Once a day, from 10 AM. Requests from 1 Nov 2026 on (user, 29 Dec: no questions for October). One open question per request, never two.
  function followUps() {
    const p = PropertiesService.getScriptProperties(), now = new Date(), day = Utilities.formatDate(now, CONFIG.TZ, 'yyyy-MM-dd'), hour = Number(Utilities.formatDate(now, CONFIG.TZ, 'H'));
    if (PRODUCTION_PAUSED || hour < 10 || hour >= 21 || p.getProperty('FOLLOWUP_DAY') === day || !tab()) return 0;
    const one = v => String(v === null || v === undefined ? '' : v).replace(/^'/, '').replace(/\s+/g, ' ').trim(), cut = (t, n) => { t = one(t); return t.length > n ? t.slice(0, n).replace(/\s\S*$/, '') + '…' : t; };
    const at = r => Number(String(r[0]).split('|')[1]) || 0, nice = t => Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'd MMM, h:mm a'), nowS = now.getTime() / 1000, WEEK = FOLLOWUP_DAYS * 86400;
    const read = (s, w, show) => { const n = s ? s.getLastRow() : 0; if (n < 2) return []; const g = s.getRange(2, 1, n - 1, w); return show ? g.getDisplayValues() : g.getValues().map(r => r.map(String)); };
    const dash = read(SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), 20, true).filter(r => one(r[9]) === 'Pending' && !one(r[5]) && !notYet_(one(r[2])) && istEpoch(one(r[0])) >= istEpoch(FOLLOWUP_FROM));
    if (!dash.length) { p.setProperty('FOLLOWUP_DAY', day); return 0; }
    const log = read(sheet(), 12), wa = read(book_().getSheetByName(WA_TAB), 10), threads = {}, byId = {};
    const root = r => String(r[0]).split('|')[0] + '|' + (Number(String(r[9] || '').replace(/^'/, '')) || at(r));
    log.forEach(r => { if (/\|(edited|deleted)\b/.test(r[0])) return; byId[String(r[0]).split('|')[0] + '|' + at(r)] = r; (threads[root(r)] = threads[root(r)] || []).push(r); });
    const dec = read(book_().getSheetByName('Decisions'), 6, true).filter(d => d[2] === 'Status' && d[5] === 'Website' && d[3] === 'Pending');      // set back to Pending in the table: the week starts again
    return locked(() => {
      const sh = tab(), old = rows(sh), pre = 'D-' + Utilities.formatDate(now, CONFIG.TZ, 'ddMM') + Utilities.formatDate(now, CONFIG.TZ, 'yyyy').slice(2) + '-', done = {}, add = [];
      let no = old.filter(x => x.r[C['ID']].indexOf(pre) === 0).reduce((m, x) => Math.max(m, Number(x.r[C['ID']].slice(pre.length)) || 0), 0);
      dash.forEach(r => {
        const page = one(r[2]), t0 = istEpoch(one(r[0])), key = page + ' ' + one(r[0]); if (done[key]) return; done[key] = 1;
        const mine = old.filter(x => one(x.r[C['Dashboard key']]) === key);
        if (mine.some(x => !x.r[C['Used on']].trim())) return;                                    // still open, or answered and waiting for the next Claude check
        let news = t0, asked = 0, ans = '';
        mine.forEach(x => lines(x.r[C['Answers']]).forEach(a => { const m = /\((\d\d-\d\d-\d{4} \d{1,2}:\d\d [AP]M)\): \d+ = ([^–]+)/i.exec(a), t = m ? istEpoch(m[1]) : 0; if (t > asked) { asked = t; ans = m[2].trim(); } }));
        dec.forEach(d => { if (one(d[1]) === key) news = Math.max(news, istEpoch(one(d[0]) + ' 12:00 AM') || 0); });
        const m = /archives\/(\w+)\/p(\d{10})(\d*)(?:\?thread_ts=([\d.]+))?/.exec(one(r[16])), tl = [], more = []; let last = [], till = 0, look = false;
        if (m) {
          const id = m[1] + '|' + Number(m[2] + '.' + (m[3] || '0')), msg = byId[id], who = msg ? msg[4] : '';
          // the answer can sit under any of the messages the request was sent in (brief, then the sample caption)
          const near = who ? log.filter(x => String(x[0]).split('|')[0] === m[1] && x[4] === who && x[10] !== 'Yes' && Math.abs(at(x) - at(msg)) <= 120) : [];
          const body = msg && one(msg[5]).length < 40 ? near.concat([msg]).sort((a, b) => b[5].length - a[5].length)[0] : msg;       // "new brief" in one message, the brief itself in the next one
          const keys = [msg ? root(msg) : m[1] + '|' + Number(m[4] || m[2] + '.' + (m[3] || '0'))].concat(who && !m[4] ? log.filter(x => String(x[0]).split('|')[0] === m[1] && x[4] === who && x[10] !== 'Yes' && at(x) > at(msg) && at(x) - at(msg) <= 900).map(root) : []);
          last = keys.filter((k, i) => keys.indexOf(k) === i).reduce((a, k) => a.concat(threads[k] || []), []).filter(x => !/^ops assistant$/i.test(one(x[4])) && at(x) > (msg ? at(msg) : t0 + 59)).sort((a, b) => at(a) - at(b));
          last.forEach(x => { news = Math.max(news, at(x)); }); look = last.some(x => ELSEWHERE.test(x[5]));
          (body ? twins_(log, body) : []).forEach(t => {                                          // the same brief in another page's channel: is the talk there?
            const th = (threads[root(t)] || []).filter(x => at(x) > at(t)).sort((a, b) => at(a) - at(b)); if (!th.length) return;
            look = true; th.forEach(x => { news = Math.max(news, at(x)); });
            more.push('Same brief in ' + one(t[2]) + ':', 'Open that thread: https://' + CONFIG.WORKSPACE + '.slack.com/archives/' + String(t[0]).split('|')[0] + '/p' + String(t[0]).split('|')[1].replace('.', '')); th.slice(-4).forEach(x => more.push(nice(at(x)) + ', ' + one(x[4]) + ': “' + (cut(x[5], 150) || 'a file') + '”'));
          });
          tl.push('Request: ' + nice(t0) + ', by ' + one(r[15]) + ' (Slack' + (msg ? ', ' + one(msg[2]) : '') + ')'); if (body && one(body[5])) tl.push('“' + cut(body[5], 170) + '”');
          tl.push('Open in Slack: ' + one(r[16]));
          if (last.length) { tl.push('Last messages in this thread:'); last.slice(-2).forEach(x => tl.push(nice(at(x)) + ', ' + one(x[4]) + ': “' + (cut(x[5], 150) || 'a file') + '”')); }
          else tl.push('No replies in this thread.');
          more.forEach(x => tl.push(x));
        } else {
          const g = one(r[17]), gs = groupsOf_(g), inG = x => gs.indexOf(String(x[2]).trim()) >= 0, nm = one(r[3]).toLowerCase(), f = one(r[15]).split(' ')[0].toLowerCase(), wt = x => Number(x[6]) || istEpoch(one(x[1]));
          const msg = wa.filter(x => inG(x) && Math.abs((wt(x) || 0) - t0) <= 90 && one(x[3]).split(' ')[0].toLowerCase() === f).sort((a, b) => b[4].length - a[4].length)[0];
          gs.forEach(n => { let e = 0; wa.forEach(x => { if (String(x[2]).trim() === n) e = Math.max(e, wt(x) || 0); }); till = till ? Math.min(till, e) : e; });
          wa.forEach(x => { if (inG(x) && ((msg && x[9] === msg[0]) || (nm.length > 3 && nm !== 'not named' && x[4].toLowerCase().indexOf(nm) >= 0))) news = Math.max(news, wt(x) || 0); });
          tl.push('Request: ' + nice(t0) + ', by ' + one(r[15]) + ' (WhatsApp, group ' + g + ')'); if (msg && one(msg[4])) tl.push('“' + cut(msg[4], 170) + '”');
        }
        if (nowS - Math.max(news, asked) < WEEK) return;
        // the campaign's name in another chat, from 2 days before to 4 days after the request
        const nm2 = one(r[3]).toLowerCase(), here = m ? m[1] : '', near2 = (t, x) => t >= t0 - 2 * 86400 && t <= t0 + 4 * 86400 && String(x).toLowerCase().indexOf(nm2) >= 0;
        if (!look && nm2.length > 4 && nm2 !== 'not named') look = log.some(x => String(x[0]).split('|')[0] !== here && near2(at(x), x[5])) || wa.some(x => (m || groupsOf_(one(r[17])).indexOf(String(x[2]).trim()) < 0) && near2(Number(x[6]) || istEpoch(one(x[1])) || 0, x[4]));
        if (ans) tl.push('Last answer: ' + ans + ' (' + nice(asked).split(',')[0] + ')');
        const nt = one(r[19]).replace(/\.$/, '');
        tl.push('Why not sure: No live link and no news since ' + nice(news).split(',')[0] + '.' + (till && nowS - till > 86400 ? ' The uploaded WhatsApp chat ends on ' + nice(till).split(',')[0] + '.' : '') + (nt ? ' ' + nt + '.' : ''));
        no++; add.push([pre + ('0' + no).slice(-2), stamp(), page, one(r[3]) || 'Not named', key, tl.join('\n'), 'Is this request still pending on ' + page + '?', FOLLOWUP_OPTIONS.join('\n'), look ? 'Claude first' : 'New', '', '', '']);
      });
      if (add.length) { const n = sh.getLastRow() + 1; if (sh.getMaxRows() < n + add.length) sh.insertRowsAfter(sh.getMaxRows(), add.length + 20); sh.getRange(n, 1, add.length, DOUBT_HEADERS.length).setNumberFormat('@').setValues(add); SpreadsheetApp.flush(); }
      p.setProperty('FOLLOWUP_DAY', day);
      return add.length;
    });
  }
  // the campaign got another name in the table: its open questions show the new one
  function rename(keys, name) {
    if (!tab()) return; const sh = tab(), one = v => String(v || '').replace(/\s+/g, ' ').trim();
    rows(sh).filter(x => !x.r[C['Used on']].trim() && keys.indexOf(one(x.r[C['Dashboard key']])) >= 0).forEach(x => sh.getRange(x.n, C['Campaign'] + 1).setValue(name));
  }
  return { send: send, reply: reply, text: text, people: people, list: list, web: web, followUps: followUps, toManager: toManager, settle: settle, rename: rename };
})();
// "Anything to add" on the website → Notes of the question's dashboard row, after what is there already (user, 27 Dec 2026).
// key = the live link's code, or "<page> <request date & time>". Not exactly one row = nothing is written; the text stays in the Doubts tab.
function noteToRow_(key, page, txt) {
  const one = v => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim(), sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), last = sh.getLastRow();
  const k = one(key), at = /(\d\d-\d\d-\d{4} \d{1,2}:\d\d [AP]M)$/i.exec(k), pg = one(page).replace(/^@/, ''), t = one(txt).slice(0, 500); if (!k || !t || last < 2) return false;
  const rows = sh.getRange(2, 1, last - 1, 20).getDisplayValues().map((r, i) => ({ r: r, n: i + 2 }));
  const hit = rows.filter(x => at ? one(x.r[0]) === at[1] && x.r[2] === pg && !one(x.r[5]) : one(x.r[18]) === k);
  if (hit.length !== 1) return false;
  const old = String(hit[0].r[19] || '').trim(), add = 'Website, ' + Utilities.formatDate(new Date(), CONFIG.TZ, 'd MMM') + ': ' + t;
  if (old.indexOf(add) >= 0) return true;
  sh.getRange(hit[0].n, 20).setNumberFormat('@').setValue(old ? old + '; ' + add : add); SpreadsheetApp.flush(); return true;
}
// The campaign name can be changed in the All campaigns table (user, 25 and 29 Dec 2026). It goes straight into the dashboard row.
// Not when the campaign is on the portal: then the portal's own name is final. Every change is noted in Decisions ("Website"), so the Claude check keeps it.
// m: { key, request, post, page, by, slack, deliverable, was, name }. was = the name on the person's screen; the row has another one by now = nothing is written.
function campaignName_(m) {
  const one = (v, n) => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n), name = one(m.name, 80).replace(/^[=+\-@']+/, '').trim();
  if (name.length < 2 || /^not named$/i.test(name)) return { ok: false, error: 'Please write the campaign name.' };
  const l = LockService.getScriptLock(); l.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), last = sh.getLastRow(), key = one(m.key, 60), plain = v => { const x = one(v, 300); return /^not named$/i.test(x) ? '' : x; }, was = plain(m.was);
    const rows = last > 1 ? sh.getRange(2, 1, last - 1, 19).getDisplayValues() : [], id = [one(m.request, 40), one(m.post, 40), one(m.page, 60), one(m.by, 80), one(m.slack, 200)];
    if (!key && !id[0]) return { ok: false, error: 'This row was not found. Please reload the page.' };
    let hit = rows.map((r, i) => ({ r: r, n: i + 2 })).filter(x => key ? one(x.r[18], 60) === key : !one(x.r[18], 60) && [0, 1, 2, 15, 16].every((c, i) => one(x.r[c], 200) === id[i]));
    if (hit.length > 1) hit = hit.filter(x => plain(x.r[3]) === was && (m.deliverable === undefined || one(x.r[4], 60) === one(m.deliverable, 60)));
    if (hit.length !== 1) return { ok: false, error: hit.length ? 'Two rows look the same, so nothing was changed.' : 'This row was not found. Please reload the page.' };
    const x = hit[0], now = plain(x.r[3]), code = one(x.r[18], 60), cards = book_().getSheetByName('Portal cards');
    if (/portal/i.test(x.r[8]) || one(x.r[13], 60) || (code && cards && cards.getLastRow() > 1 && cards.getRange(2, 1, cards.getLastRow() - 1, 1).getDisplayValues().some(c => one(c[0], 60) === code))) return { ok: false, error: 'This campaign is on the portal, so its name comes from there.' };
    if (now === name) return { ok: true, name: name };
    if (now !== was) return { ok: false, error: 'The name is “' + (now || 'Not named') + '” now. Please reload the page.' };
    sh.getRange(x.n, 4).setNumberFormat('@').setValue(name); SpreadsheetApp.flush();
    const at = one(x.r[2], 60) + ' ' + one(x.r[0], 40), dec = book_().getSheetByName('Decisions');
    if (dec) dec.appendRow([Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy'), code || [one(x.r[2], 60), one(x.r[0], 40), one(x.r[15], 80)].filter(String).join(' | '), 'Campaign name', name, now ? 'Changed on the website (was ' + now + ')' : 'Typed on the website', 'Website']);
    try { DOUBTS.rename([code, at].filter(String), name); } catch (e) { problem_('new campaign name in the open question', e); }
    return { ok: true, name: name };
  } finally { l.releaseLock(); }
}
// FOC Yes / No in the All campaigns table (user, 29 Dec 2026): everyone can change it there. FOC = Type "FOC" in the dashboard, so there is one place for it.
// No = the Type the request has without FOC: External for Sid / Pradheeksha on WhatsApp, else Internal.
// m: { key, request, post, page, by, slack, name, deliverable, from: 'Yes'|'No', to }
function requestFoc_(m) {
  const one = v => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim(), from = one(m.from), to = one(m.to), yes = t => (/^foc$/i.test(one(t)) ? 'Yes' : 'No');
  if (['Yes', 'No'].indexOf(from) < 0 || ['Yes', 'No'].indexOf(to) < 0 || from === to) return { ok: false, error: 'FOC can only be Yes or No.' };
  const l = LockService.getScriptLock(); l.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), last = sh.getLastRow(), key = one(m.key), id = [m.request, m.post, m.page, m.by, m.slack].map(one);
    if (!key && (!id[0] || !id[2])) return { ok: false, error: 'This row was not found. Please reload the page.' };
    let hit = (last > 1 ? sh.getRange(2, 1, last - 1, 20).getDisplayValues() : []).map((r, i) => ({ r: r, n: i + 2 })).filter(x => key ? one(x.r[18]) === key : !one(x.r[18]) && [0, 1, 2, 15, 16].every((c, i) => one(x.r[c]) === id[i]));
    if (hit.length > 1) hit = hit.filter(x => one(x.r[3]) === one(m.name) && one(x.r[4]) === one(m.deliverable));
    if (hit.length !== 1) return { ok: false, error: hit.length ? 'Two rows look the same, so nothing was changed.' : 'This row was not found. Please reload the page.' };
    const x = hit[0], now = yes(x.r[7]); if (now === to) return { ok: true, foc: to, type: one(x.r[7]) };
    const type = to === 'Yes' ? 'FOC' : one(x.r[17]) && WA_EXTERNAL_PEOPLE.test(one(x.r[15])) ? 'External' : 'Internal', old = String(x.r[19] || '').trim(), day = new Date();
    sh.getRange(x.n, 8).setValue(type); sh.getRange(x.n, 20).setNumberFormat('@').setValue((old ? old + '; ' : '') + 'Website, ' + Utilities.formatDate(day, CONFIG.TZ, 'd MMM') + ': FOC ' + from + ' → ' + to); SpreadsheetApp.flush();
    const dec = book_().getSheetByName('Decisions'); if (dec) dec.appendRow([Utilities.formatDate(day, CONFIG.TZ, 'dd-MM-yyyy'), one(x.r[18]) || one(x.r[2]) + ' ' + one(x.r[0]), 'Type', type, 'FOC changed on the website: ' + from + ' → ' + to, 'Website']);
    return { ok: true, foc: to, type: type };
  } finally { l.releaseLock(); }
}
// Pending <-> Cancelled in the All campaigns table (user, 29 Dec 2026): anyone can change it there and press Save. Only these two, only rows without a live link.
// m: { request, post, page, by, slack, name, deliverable, from, to }. Not exactly one row, or changed in the meantime = nothing is written.
function requestStatus_(m) {
  const one = v => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim(), two = ['Pending', 'Cancelled'], from = one(m.from), to = one(m.to);
  if (two.indexOf(from) < 0 || two.indexOf(to) < 0 || from === to) return { ok: false, error: 'Only Pending and Cancelled can be changed here.' };
  const l = LockService.getScriptLock(); l.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), last = sh.getLastRow(), id = [m.request, m.post, m.page, m.by, m.slack].map(one);
    if (!id[0] || !id[2]) return { ok: false, error: 'This row was not found. Please reload the page.' };
    let hit = (last > 1 ? sh.getRange(2, 1, last - 1, 20).getDisplayValues() : []).map((r, i) => ({ r: r, n: i + 2 })).filter(x => [0, 1, 2, 15, 16].every((c, i) => one(x.r[c]) === id[i]));
    if (hit.length > 1) hit = hit.filter(x => one(x.r[3]) === one(m.name) && one(x.r[4]) === one(m.deliverable));
    if (hit.length !== 1) return { ok: false, error: hit.length ? 'Two rows look the same, so nothing was changed.' : 'This row was not found. Please reload the page.' };
    const x = hit[0], now = one(x.r[9]); if (one(x.r[5])) return { ok: false, error: 'This campaign has a live link now. Please reload the page.' };
    if (now === to) return { ok: true, status: to };
    if (now !== from) return { ok: false, error: 'The status is ' + now + ' now. Please reload the page.' };
    const key = id[2] + ' ' + id[0], old = String(x.r[19] || '').trim(), day = new Date();
    sh.getRange(x.n, 10).setValue(to); sh.getRange(x.n, 20).setNumberFormat('@').setValue((old ? old + '; ' : '') + 'Website, ' + Utilities.formatDate(day, CONFIG.TZ, 'd MMM') + ': ' + from + ' → ' + to); SpreadsheetApp.flush();
    const dec = book_().getSheetByName('Decisions'); if (dec) dec.appendRow([Utilities.formatDate(day, CONFIG.TZ, 'dd-MM-yyyy'), key, 'Status', to, 'Changed in the table on the website (was ' + from + ')', 'Website']);
    try { DOUBTS.settle(key, to); } catch (e) { problem_('answer the weekly question after a change in the table', e); }
    return { ok: true, status: to };
  } finally { l.releaseLock(); }
}
function sendDoubts_() { try { return DOUBTS.send(); } catch (e) { Logger.log('doubts: ' + e); alertUser('doubt DMs', e); return 0; } }


// ---------------- self-update from GitHub ----------------
// Every hour the script checks GitHub. When apps-script/Code.gs has a new commit, it saves that file
// over this one (Apps Script API), points the web app at the new version (same /exec URL) and DMs the user.
// Code with a syntax error is refused by Google, so a bad push can never replace working code.
const UPDATE = { REPO: 'wldd-dp/campaign-bot', BRANCH: 'main', PATH: 'apps-script/Code.gs' };

// The campaign tracking rulebook (same text as the Claude Doc), kept in GitHub as apps-script/RULEBOOK.md.
// The AI gets it with every question. Cached for 6 hours; Claude updates the file when the doc changes.
function rulebook() { return githubDoc_('RULEBOOK'); }
// Gemini's own guide (user, 28 Dec 2026): apps-script/GEMINI.md
function geminiGuide_() { return githubDoc_('GEMINI'); }
function githubDoc_(name) {
  const c = CacheService.getScriptCache();
  const hit = c.get(name);
  if (hit) return hit;
  try {
    const r = UrlFetchApp.fetch('https://api.github.com/repos/' + UPDATE.REPO + '/contents/apps-script/' + name + '.md?ref=' + UPDATE.BRANCH, { muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + CONFIG.GITHUB_TOKEN, Accept: 'application/vnd.github.raw', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (r.getResponseCode() !== 200) return '';
    const t = r.getContentText().replace(/\n{3,}/g, '\n\n').slice(0, 120000);      // the whole file: 60,000 letters once cut off its end
    try { c.put(name, t, 3600); } catch (e) {}   // 1 h, so rulebook changes reach the AI quickly
    return t;
  } catch (e) { return ''; }
}

// Run once from the editor: select "setup" → Run, and allow the permissions.
function setup() {
  const p = PropertiesService.getScriptProperties();
  const saved = [];
  SECRET_KEYS.forEach(k => { if (CONFIG[k] && !/PASTE_/.test(CONFIG[k])) { p.setProperty(k, CONFIG[k]); saved.push(k); } });
  const missing = SECRET_KEYS.filter(k => !p.getProperty(k));
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'updateFromGitHub') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('updateFromGitHub').timeBased().everyHours(1).create();
  Logger.log('Saved to Script Properties: ' + (saved.join(', ') || 'nothing new') + (missing.length ? ' · MISSING: ' + missing.join(', ') : ''));
  Logger.log(updateFromGitHub_(true));
}

function updateFromGitHub() {
  try { guard('hourlyJobs', hourlyJobs_); } catch (e) {}   // guard has already sent it
  return guard('updateFromGitHub', () => updateFromGitHub_(false));
}
// Tests on GitHub (.github/workflows/test.yml): new code is used only after they passed. When GitHub says nothing about them
// (e.g. right after an automatic undo), the code must be 10 minutes old – by then a failed push has been undone.
function testsOf_(gh, branch) {
  let runs = [], age = 99;
  try { age = (Date.now() - new Date(gh('/commits/' + branch).commit.committer.date).getTime()) / 60000; } catch (e) { problem_('look for new code', e); }
  try { runs = (gh('/commits/' + branch + '/check-runs').check_runs || []).filter(r => r.name === 'test'); } catch (e) { problem_('look for new code', e); }
  const r = runs[0];
  if (r && r.status === 'completed') return { state: /^(success|skipped|neutral)$/.test(r.conclusion) ? 'ok' : 'failed' };
  if (r && age < 60) return { state: 'wait', min: 2 };       // the tests are still running: never use the code before they are done
  if (age < 10) return { state: 'wait', min: r ? 2 : Math.ceil(10 - age) };
  return { state: 'ok' };
}
function updateFromGitHub_(force) {
  const p = PropertiesService.getScriptProperties();
  const token = CONFIG.GITHUB_TOKEN;
  if (!token || /PASTE_/.test(token)) throw new Error('GITHUB_TOKEN is missing in Script Properties');
  const gh = (path, raw) => {
    const r = UrlFetchApp.fetch('https://api.github.com/repos/' + UPDATE.REPO + path, { muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (r.getResponseCode() !== 200) throw new Error('GitHub ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
    return raw ? r.getContentText() : JSON.parse(r.getContentText());
  };
  const last = gh('/commits?sha=' + UPDATE.BRANCH + '&path=' + encodeURIComponent(UPDATE.PATH) + '&per_page=1')[0];
  if (!last) return 'No commits found';
  if (!force && p.getProperty('CODE_SHA') === last.sha) return 'Already up to date (' + last.sha.slice(0, 7) + ')';
  const t = testsOf_(gh, UPDATE.BRANCH);
  if (t.state === 'failed') {
    if (p.getProperty('SKIPPED_SHA') !== last.sha) { p.setProperty('SKIPPED_SHA', last.sha); try { slack('chat.postMessage', { channel: ALERT_USER, text: ':no_entry: *New code was not used* (' + last.sha.slice(0, 7) + '): its automatic tests failed. The bot keeps running on the old code. Send this to Claude.' }); } catch (e) {} }
    return 'Not updated: the tests of ' + last.sha.slice(0, 7) + ' failed';
  }
  if (t.state === 'wait') return 'Not updated yet: the tests of the new code are still running. Try again in ' + t.min + ' min.';
  const code = gh('/contents/' + UPDATE.PATH + '?ref=' + last.sha, true);
  if (!/const CONFIG = \{/.test(code) || !/function updateFromGitHub_/.test(code)) throw new Error('GitHub file does not look like this script; not updating');

  const id = ScriptApp.getScriptId();
  const api = (method, path, body) => {
    const r = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + id + path, { method: method, muteHttpExceptions: true,
      contentType: 'application/json', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, payload: body ? JSON.stringify(body) : undefined });
    const t = r.getContentText();
    if (r.getResponseCode() !== 200) throw new Error('Apps Script API ' + r.getResponseCode() + ': ' + t.slice(0, 300));
    return t ? JSON.parse(t) : {};
  };
  const files = api('get', '/content').files || [];
  let mine = files.find(f => f.type === 'SERVER_JS' && f.name === 'Code') || files.find(f => f.type === 'SERVER_JS' && /const CONFIG = \{/.test(f.source));
  if (!mine) throw new Error('Could not find Code.gs in the project');
  const msg = String(last.commit && last.commit.message || '').split('\n')[0].slice(0, 150);
  if (mine.source === code) { p.setProperty('CODE_SHA', last.sha); return 'Code already matches GitHub (' + last.sha.slice(0, 7) + ')'; }
  mine.source = code;
  api('put', '/content', { files: files.map(f => ({ name: f.name, type: f.type, source: f.source })) });   // refused by Google if the code has a syntax error

  // Move the web app (the /exec URL the Cloudflare bot calls) to the new code, keeping the same URL.
  let webNote = '';
  try {
    const v = api('post', '/versions', { description: 'GitHub ' + last.sha.slice(0, 7) + ': ' + msg });
    const deps = (api('get', '/deployments').deployments || []).filter(d => d.deploymentConfig && d.deploymentConfig.versionNumber &&
      (d.entryPoints || []).some(e => e.entryPointType === 'WEB_APP'));
    deps.forEach(d => api('put', '/deployments/' + d.deploymentId, { deploymentConfig: { versionNumber: v.versionNumber,
      manifestFileName: 'appsscript', description: 'GitHub ' + last.sha.slice(0, 7) } }));
    webNote = deps.length ? ' Web app moved to version ' + v.versionNumber + '.' : ' (no web app deployment found)';
    if (v.versionNumber >= 180) webNote += ' :warning: ' + v.versionNumber + ' of 200 Apps Script versions used.';
  } catch (e) { webNote = ' :warning: Web app not moved: ' + String(e.message || e).slice(0, 200); }

  p.setProperty('CODE_SHA', last.sha);
  // run one-time jobs of the new code a minute from now (this execution still runs the old code)
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'afterUpdate') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('afterUpdate').timeBased().after(60 * 1000).create();
  const text = ':arrows_counterclockwise: *Code updated from GitHub* (' + last.sha.slice(0, 7) + '): ' + msg + '.' + webNote;
  try { slack('chat.postMessage', { channel: ALERT_USER, text: text }); } catch (e) {}
  return text;
}

// Page team (rulebook "Deciding the page"): who usually answers for which page (99% of the time, not a hard rule).
// Ritik is on every page, so his name never decides the page.
const PAGE_ADMINS = [
  [/shivalika/i, ['theindianmemes', 'sarcaxmic', 'jhalla.wallah']],
  [/supriya/i, ['theindianmemes']],
  [/aryan/i, ['sarcaxmic', 'indian.standup']],
  [/aaditya/i, ['indiansavagetexts']],
  [/kratika|krutika/i, ['freshindianmemes', 'sarcaxmind', 'tandoorimemes', 'totalchutzpa']],
  [/chanchal|khushi\s*chanchal/i, ['unemployed.graduate_', 'thedopeindian']],
  [/priyanka/i, ['news.parody']],
  [/ayush/i, ['theinternet.club']],
  [/chanda/i, ['sarcastic.ind']],
  [/\byash\b/i, ['sarcastic.ind']],
  [/pratiksha|prateeksha|pratiksh/i, ['the.startupjourney']],
];
function adminPages(name) { const out = []; PAGE_ADMINS.forEach(a => { if (a[0].test(String(name || ''))) a[1].forEach(p => { if (out.indexOf(p) < 0) out.push(p); }); }); return out; }

// Campaign names (rulebook "Filling each field"): no links, no "Post link …" tails, no generic words alone.
function cleanName(n) {
  let x = String(n || '').replace(/\s*[-–:]?\s*post link\b[\s\S]*$/i, '').replace(/https?:\/\/\S+/g, ' ').replace(/[*_]/g, '').replace(/\s+/g, ' ').replace(/[\s\-–:|]+$/, '').trim();
  if (!x || /^(ad|ads|brief|new brief|campaign|post|reel|story|carousel|not named|na|n\/a)$/i.test(x) || x.length < 2) return 'Not named';
  if (/^(please |pls )?(go(ing)?|take (it|this)|make (it|this)|needs? to go) live( (today|now|asap|tomorrow|tonight|please|pls))*$/i.test(x)) return 'Not named';      // an instruction, not a name (29 Dec 2026: "GO LIVE TODAY")
  return x.slice(0, 90);
}
// Rulebook "What counts as a request": asking for Instagram's own Repost button or for comments is not a post on our page.
// Judged on the whole message: a story / post / take-live ask in the same message still makes it a request.
const REPOST_ONLY = /\b(re-?post(ing)?|comment(s)?\s+(on|karo|kar ?do|karke|from)|please comment|pls comment)\b/i;
const REAL_ASK = /\b(stor(y|ies)|take (this|it)? ?live|post (this|it)\b|please post|pls post|kar ?(do|dena) live|reshare|re-share|meme dump|carousel|reel\b)/i;
function repostOnly(t) { t = String(t || ''); return REPOST_ONLY.test(t) && !REAL_ASK.test(t.replace(/re-?post/ig, ' ')); }

function afterUpdate() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'afterUpdate') ScriptApp.deleteTrigger(t); });
  return guard('afterUpdate', () => { hourlyJobs_(); });
}

// A Slack backfill that was cut off (error, or stopped by Google) starts again by itself, at most 5 times; then the next one in line gets its turn.
function restartBackfill_(p, trig) {
  if (trig.indexOf('runBackfill') >= 0) return;
  const bf = JSON.parse(p.getProperty('BACKFILL') || '{}');
  if (bf.chans && !bf.done) {
    if (Date.now() - new Date(bf.updated || bf.started).getTime() < 7 * 60 * 1000) return;     // still working
    const id = String(bf.started), old = JSON.parse(p.getProperty('BF_RESTARTS') || '{}'), n = old.id === id ? old.n + 1 : 1;
    if (n <= 5) { p.setProperty('BF_RESTARTS', JSON.stringify({ id: id, n: n })); problem_('Slack backfill', 'it was cut off and starts again by itself (try ' + n + ' of 5)'); scheduleNext(5); return; }
    bf.done = true; bf.finished = new Date().toISOString(); p.setProperty('BACKFILL', JSON.stringify(bf));
    if (bf.hid) updateHistory(bf.hid, { state: 'failed', finished: bf.finished, result: 'cut off 5 times – please start it again' });
    problem_('Slack backfill', 'given up after 5 tries: ' + (bf.names || []).join(', ') + '. Please start it again on the website.');
  }
  if (JSON.parse(p.getProperty('BF_QUEUE') || '[]').length) startNextQueued();
}
// Jobs that run every hour (with the look for new code) and once after every update.
function hourlyJobs_() {
  const p = PropertiesService.getScriptProperties();
  freshStart_(p);
  dailyBackup_();                                 // first thing after midnight
  // once: list the links that wait for the browser
  if (IG_API_PAUSED && p.getProperty('IG_PAUSE_LISTED') !== '2' && !paused_()) { p.setProperty('IG_PAUSE_LISTED', '2'); markSmartDirty(true); }
  if (p.getProperty('LOOKUP_AUDIT') !== 'done') try { try { readCredits_(); logLookups_(); } catch (e) {} ScriptApp.newTrigger('auditLookups').timeBased().after(5 * 1000).create(); } catch (e) { problem_('count the API calls', e); }
  try { GEMDAY.ensure(); } catch (e) { problem_('Gemini day', e); }
  try { fixOldLinks_(p); } catch (e) { problem_('repair old links', e); }
  if (!PRODUCTION_PAUSED) try { dailyHousekeeping_(); } catch (e) { problem_('daily housekeeping', e); }
  try { DOUBTS.followUps(); } catch (e) { problem_('weekly follow-up of Pending requests', e); }
  sendDoubts_();                                  // Claude's open questions → page managers (tab "Doubts"), every hour and with every tracker run
  try { WADRIVE.autoPickup(); } catch (e) { problem_('WhatsApp Drive pickup', e); }
  // safety net: work waiting in line but nothing set to run it (e.g. a run that was cut off) → start it again
  try {
    const trig = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
    restartBackfill_(p, trig);
    const r = Number(p.getProperty('SMART_RUNNING') || 0);
    if (r && !smartRunning_()) { p.deleteProperty('SMART_RUNNING'); p.deleteProperty('SMART_CHAIN'); problem_('Smart tracker', 'Google stopped a run before it was finished; it runs again at the next fixed time'); if (trig.indexOf('runSmart') < 0) { LEFTOVER_ASKED = false; continueLater_(); } }
    if (JSON.parse(p.getProperty('WA_QUEUE') || '[]').length && trig.indexOf('runWhatsApp') < 0) ScriptApp.newTrigger('runWhatsApp').timeBased().after(5 * 1000).create();
    if (Object.keys(JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}')).length && !trig.some(h => /^runWaMedia/.test(h))) ScriptApp.newTrigger('runWaMedia').timeBased().after(60 * 1000).create();
  } catch (e) { problem_('restart waiting work', e); }
}
// One time (user, 27 Dec 2026): two messages to Ritik were sent with a link that opens the top of the page. The link in them is
// replaced by the one that opens at the questions; the text stays.
function fixOldLinks_(p) {
  if (p.getProperty('OLD_LINKS_FIXED') === '1') return;
  [['1798362973.911689', 'There are 2 questions waiting for you.'], ['1798364877.565549', 'There are 3 questions waiting for you.']].forEach(([ts, t]) => {
    slack('chat.update', { channel: 'D0CTQSNJJP8', ts: ts, text: t + '\nPlease answer here: https://dpwldd.pages.dev/?view=campaigns&cat=All&check=all' });
  });
  p.setProperty('OLD_LINKS_FIXED', '1');
}
// One time (user, 25 Dec 2026, "fresh start"): forget what was read before and the leftovers of the old tests.
// Keys, link look-ups (IG cache tab) and the credit history stay. Finished entries of the backfill history go, running ones stay.
function freshStart_(p) {
  if (p.getProperty('FRESH_START') === '1') return;
  Object.keys(p.getProperties()).forEach(k => {
    if (SECRET_KEYS.indexOf(k) >= 0) return;   // the keys always stay
    if (/^(COVER_|LAST_BF_|T1_|TEST|WA_TIM_|STOP_0|SAMPLE_|WA_ENTRY_|WA_PENDING_|GEMINI_|TEST3_)|^(LOG_WIPE_RESET|WA_STATUS|WA_EXPORT_START|LAST_BACKFILL|DASH_STATS|MEDIA_DECISIONS|AI_LAST_BATCH|NOTIFY_WHEN_CHECKED)$/.test(k)) p.deleteProperty(k);
  });
  saveHistory(history().filter(e => e.state === 'running' || e.state === 'queued'));
  ScriptApp.getProjectTriggers().forEach(t => { if (/^(testGemini|testOutput1Next|sampleRun|threeWay)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  p.setProperty('FRESH_START', '1');
  try { slack('chat.postMessage', { channel: ALERT_USER, text: ':white_check_mark: *Campaign Tracker is live with a fresh start.* You can start the backfill on the website now (1 October to today).' }); } catch (e) {}
}

// ===================== GEMINI NEXT TO CLAUDE (user, 28 Dec 2026) =====================
// Once a day (~11:05 PM) Gemini reads the whole rulebook and the messages of that day by itself: only the raw messages, never the tracker's
// draft, the dashboard or Claude's answers. What it says is kept in the tab "Gemini check" and compared with Claude's rows in the night report.
// It changes nothing: no row, no status, no question.
const GEMDAY_TAB = 'Gemini check';
const GEMDAY_HEADERS = ['Day', 'Part', 'Read till (IST)', 'Model', 'New messages', 'Answer', 'Tried', 'Compared with Claude', 'Lessons for Gemini'];
var GEMDAY = (function () {
  const PER_PART = 45, MAX_PARTS = 8, MAX_TRIES = 8, DAY = 86400, CLOSE = 900;
  const P = () => PropertiesService.getScriptProperties();
  const secs = v => v instanceof Date ? Math.floor(v.getTime() / 1000) : istEpoch(String(v || '').replace(/^'/, '').replace(/\s+/g, ' ').trim()) || 0;
  const stamp = t => Utilities.formatDate(new Date(t * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  const first = n => String(n || '').replace(/^You$/, 'Ritik').trim().toLowerCase().split(/\s+/)[0] || '';
  function tab() { const ss = book_(); let sh = ss.getSheetByName(GEMDAY_TAB); if (!sh) { sh = ss.insertSheet(GEMDAY_TAB); sh.getRange(1, 1, 1, GEMDAY_HEADERS.length).setValues([GEMDAY_HEADERS]); sh.setFrozenRows(1); } else if (!String(sh.getRange(1, 9).getValue())) sh.getRange(1, 9).setValue(GEMDAY_HEADERS[8]); return sh; }
  function state() { try { return JSON.parse(P().getProperty('GEMDAY_STATE') || 'null'); } catch (e) { return null; } }

  // every message of both logs, oldest first: { key, t, at (logged), where, page, from, text, file, parent (key) }
  function messages() {
    const out = [], get = (n, w) => { const sh = book_().getSheetByName(n); return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues() : []; };
    const edited = {}, slackRows = get(CONFIG.TAB, 15);
    slackRows.forEach(r => { const k = String(r[0]).split('|'); if (k.length > 2 && String(r[11]) === 'edited') edited[k[0] + '|' + k[1]] = String(r[5]); });
    const real = {}; slackRows.forEach(r => { const k = String(r[0]).split('|'); if (k.length === 2) real[k[0] + '|' + Number(k[1])] = String(r[0]); });      // the time code of a thread can lose its last zeros
    slackRows.forEach(r => { const k = String(r[0]).split('|'); if (k.length !== 2 || String(r[11]) === 'deleted') return;
      out.push({ key: String(r[0]), t: Number(k[1]), at: secs(r[13]), where: String(r[2]), page: String(r[3]), from: String(r[4]), text: edited[r[0]] || String(r[5]), file: String(r[8] || ''), parent: r[10] === 'Yes' ? real[k[0] + '|' + Number(String(r[9]).replace(/^'/, ''))] || '' : '', slack: true }); });
    get(WA_TAB, 12).forEach(r => out.push({ key: String(r[0]), t: Number(r[6]), at: secs(r[7]), where: String(r[2]), page: '', from: String(r[3]), text: String(r[4]), file: String(r[10] || ''), parent: String(r[9] || '') }));
    let sh = {}; try { sh = resolveShares(out.map(m => m.text)); } catch (e) { problem_('share links', e); }      // instagram.com/share/… → the real post
    out.forEach(m => { m.text = applyShares(m.text, sh); });
    return out.filter(m => m.t).sort((a, b) => a.t - b.t);
  }
  const isNew = (m, s) => m.at > s.from && m.at <= s.till && m.at - m.t <= 7 * DAY;       // an old chat that is uploaded is not "that day"
  // new messages by channel / group, at most PER_PART in one question
  function parts(all, s) {
    const by = {}; all.forEach(m => { if (isNew(m, s)) (by[m.where] = by[m.where] || []).push(m); });
    const out = []; let cur = [];
    Object.keys(by).sort().forEach(w => { for (let i = 0; i < by[w].length; i += PER_PART) { const x = by[w].slice(i, i + PER_PART); if (cur.length && cur.length + x.length > PER_PART) { out.push(cur); cur = []; } cur = cur.concat(x); } });
    if (cur.length) out.push(cur); return out;
  }
  // what a careful reader opens too: the whole thread, the 5 messages above, in WhatsApp the 60 messages before
  function around(all, list) {
    const want = {}, by = {}; all.forEach(m => { (by[m.where] = by[m.where] || []).push(m); });
    list.forEach(m => { want[m.key] = 1; const w = by[m.where], i = w.indexOf(m), root = m.parent || m.key;
      if (m.slack) { w.forEach(x => { if (x.key === root || x.parent === root) want[x.key] = 1; }); if (!m.parent) w.slice(0, i).filter(x => !x.parent).slice(-5).forEach(x => { want[x.key] = 1; w.forEach(y => { if (y.parent === x.key) want[y.key] = 1; }); }); }
      else { w.slice(Math.max(0, i - 60), i).forEach(x => { want[x.key] = 1; }); if (m.parent) want[m.parent] = 1; } });
    return all.filter(m => want[m.key]).slice(-400);
  }
  function question(all, list) {
    const ctx = around(all, list), id = {}; ctx.forEach((m, i) => { id[m.key] = 'm' + (i + 1); });
    const fresh = {}; list.forEach(m => { fresh[m.key] = 1; });
    const ig = igCache().map, cards = {}, pics = {}, facts = {};
    const ps = book_().getSheetByName(PORTAL_TAB); if (ps && ps.getLastRow() > 1) ps.getRange(2, 1, ps.getLastRow() - 1, 5).getValues().forEach(r => { cards[String(r[0]).replace(/^'/, '')] = String(r[3]); });
    const md = book_().getSheetByName('Media text'); if (md && md.getLastRow() > 1) md.getRange(2, 1, md.getLastRow() - 1, 7).getValues().forEach(r => { if (String(r[6]).length > 3) pics[r[1]] = ((pics[r[1]] || '') + ' ' + r[6]).slice(0, 400); });
    const msgs = ctx.map(m => { const o = { id: id[m.key], where: m.where, time: stamp(m.t), from: m.from, text: m.text.slice(0, 1500) };
      if (fresh[m.key]) o.new = true; if (m.page) o.page_of_channel = m.page; if (m.parent) o[m.slack ? 'in_thread_of' : 'reply_to'] = id[m.parent] || 'older message'; if (m.file) o.file = m.file.slice(0, 200); if (pics[m.key]) o.text_in_picture = pics[m.key];
      SLACK2.links(m.text).forEach(l => { const i = ig[l.code] || {}; facts[l.code] = { account: i.user || l.user || '', caption: String(i.caption || '').slice(0, 400), portal_campaign: cards[l.code] || '' }; }); return o; });
    const prompt = ['You check campaign messages for a group of Indian meme Instagram pages. Work alone: first read your guide, then the mistakes you made before, then the rulebook, then the messages. Decide by them only. Reply in JSON only.',
      'YOUR GUIDE:\n' + geminiGuide_(), 'MISTAKES YOU MADE BEFORE, with the right answer:\n' + (lessons() || 'None yet.'),
      'Our pages (Instagram usernames): ' + PAGE_USERS.join(', ') + '.', 'THE RULEBOOK:\n' + rulebook(),
      'WHAT IS KNOWN ABOUT THE INSTAGRAM LINKS (code: account, caption, campaign name on the portal):\n' + JSON.stringify(facts),
      'MESSAGES, oldest first. The ones with "new": true came today, the others are only there to understand them:\n' + JSON.stringify(msgs),
      'YOUR TASK, for the new messages only:\n1. "requests": every request that STARTS in a new message, one entry per page (and one for each story). "msg" = the id of its first message. "page" = the username of our page, or "" when it is not said. "status" = how it stands after the last message.\n2. "links": every Instagram link in a new message that is the live link of a post or story on one of our pages. "request_msg" = the id of the first message of the request it belongs to, also when that is an older message; "" when you are not 100% sure or there is none.',
      'Reply with exactly this JSON: {"requests": [{"msg": "m1", "page": "", "campaign": "", "status": "Pending|Live|On hold|Cancelled|Rejected by client"}], "links": [{"code": "<link code>", "page": "", "request_msg": ""}]}. Nothing found = empty lists.'].join('\n\n');
    return { prompt: prompt, keys: ctx.map(m => m.key) };
  }
  // Gemini learns from its own mistakes without any Claude usage: the night report writes them down, the next reading gets the newest 40
  function lessons() {
    const sh = tab(); if (sh.getLastRow() < 2) return ''; const out = [];
    sh.getRange(2, 9, sh.getLastRow() - 1, 1).getValues().forEach(r => String(r[0] || '').split('\n').forEach(x => { if (x.trim()) out.push('- ' + x.trim()); }));
    return out.filter((x, i) => out.indexOf(x) === i).slice(-40).join('\n');
  }
  function later(min) { ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'geminiDayMore') ScriptApp.deleteTrigger(t); }); if (min) ScriptApp.newTrigger('geminiDayMore').timeBased().after(min * 60000).create(); }

  function start() {
    const now = Math.floor(Date.now() / 1000), old = state(), from = old && old.till && now - old.till < 3 * DAY ? old.till : now - DAY;
    P().setProperty('GEMDAY_STATE', JSON.stringify({ from: from, till: now, tries: 0, day: Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy HH:mm') })); return more();
  }
  function more() {
    later(8);                                                    // Google stops a run after 6 minutes: then this one goes on by itself
    const s = state(); if (!s) { later(0); return; }
    s.runs = (s.runs || 0) + 1; P().setProperty('GEMDAY_STATE', JSON.stringify(s)); if (s.runs > 30) { later(0); return 'stopped after 30 runs'; }
    const t0 = Date.now(), all = messages(), list = parts(all, s), sh = tab();
    const have = {}; rows(sh, s.day).forEach(r => { if (r[5]) have[r[1]] = 1; });
    if (!list.length) { later(0); s.none = true; P().setProperty('GEMDAY_STATE', JSON.stringify(s)); return 'nothing new'; }
    s.parts = Math.min(list.length, MAX_PARTS); s.n = list.reduce((a, x) => a + x.length, 0); s.cut = Math.max(0, list.length - MAX_PARTS); s.tries++; s.err = '';
    for (let i = 0; i < s.parts; i++) {
      if (have[i + 1]) continue;
      if (Date.now() - t0 > 140000) { P().setProperty('GEMDAY_STATE', JSON.stringify(s)); later(1); return 'goes on in a minute'; }
      const q = question(all, list[i]); let a = null;
      try { a = LEARN.ask(q.prompt); if (a && a.limit) { s.err = 'the free limit of today is used up'; a = null; } else if (!a || !Array.isArray(a.requests) || !Array.isArray(a.links)) { s.err = 'its answer could not be read'; a = null; } }
      catch (e) { s.err = String(e && e.message || e).replace(/key=[^&\s]+/g, 'key=…').slice(0, 200); }
      if (!a) break;
      const key = x => q.keys[Number(String(x || '').replace(/\D/g, '')) - 1] || '';
      const ans = { r: a.requests.map(x => [key(x.msg), String(x.page || ''), String(x.campaign || '').slice(0, 60), String(x.status || '')]).filter(x => x[0]), l: a.links.map(x => [String(x.code || ''), String(x.page || ''), key(x.request_msg)]).filter(x => x[0]) };
      sh.appendRow(["'" + s.day, i + 1, "'" + stamp(s.till), a._model || '', list[i].length, JSON.stringify(ans).slice(0, 49000), s.tries, '']);
    }
    P().setProperty('GEMDAY_STATE', JSON.stringify(s));
    if (s.err) { later(s.tries < MAX_TRIES ? 4 : 0); logRow_('info', 'sheet', 'Gemini', '', Date.now() - t0, s.err); return s.err; }
    later(0); const txt = text(), last = rows(sh, s.day).pop(); if (last) sh.getRange(last.n, 8).setValue(txt.slice(0, 49000)); return txt;
  }
  function rows(sh, day) { return sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, GEMDAY_HEADERS.length).getDisplayValues().map((r, i) => Object.assign(r, { n: i + 2 })).filter(r => r[0].replace(/^'/, '') === day); }

  // until when Claude has read today: newer messages are not compared, he could not have a row for them yet
  function claudeTill() {
    const sh = book_().getSheetByName('Daily check'); if (!sh || sh.getLastRow() < 2) return 0;
    const l = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues().filter(r => /^done/i.test(r[2]) && !/^'?PORTAL/i.test(r[0])).pop(), m = l && /(\d\d)-(\d\d)-(\d{4}) (\d{1,2}):(\d\d)(?::\d\d)?(?: ?([AP])M)?/i.exec(l[1]); if (!m) return 0;
    const h = m[6] ? Number(m[4]) % 12 + (/p/i.test(m[6]) ? 12 : 0) : Number(m[4]); return Date.UTC(+m[3], +m[2] - 1, +m[1], h, +m[5]) / 1000 - 19800;
  }
  // Claude's rows on the dashboard are the measure (they also hold the answers of the page managers)
  function text(learn) {
    const s = state(), head = ':sparkles: *Gemini next to Claude*'; if (!s || Date.now() / 1000 - s.till > 20 * 3600) return head + '\nGemini did not run today.';
    if (s.none) return head + '\nNo new message since yesterday, nothing to compare.';
    const got = rows(tab(), s.day).filter(r => r[5]); if (!got.length) return head + '\nGemini could not finish today' + (s.err ? ': ' + s.err : '') + '.';
    const all = messages(), by = {}; all.forEach(m => { by[m.key] = m; }); const news = {}, till = claudeTill(); let late = 0; parts(all, s).slice(0, s.parts).forEach((p, i) => { if (got.some(r => Number(r[1]) === i + 1)) p.forEach(m => { if (till && m.at > till) late++; else news[m.key] = m; }); });
    const G = { r: [], l: [] }; got.forEach(r => { const a = JSON.parse(r[5]); G.r = G.r.concat(a.r); G.l = G.l.concat(a.l); });
    G.r = G.r.filter(x => news[x[0]]).map(x => ({ m: by[x[0]], page: x[1], name: x[2], status: x[3] }));
    const flat = v => String(v || '').replace(/\s+/g, ' ').trim(), near = (a, b) => !!a && !!b && a.where === b.where && Math.abs(a.t - b.t) <= CLOSE && first(a.from) === first(b.from);
    const pageOk = (a, b) => a === b || (/page not mentioned/i.test(b) && (!a || /page not mentioned/i.test(a) || FIM_PAGES.some(x => x[0] === a)));
    const sh = SpreadsheetApp.openById(CONFIG.DASH_ID).getSheetByName('Requests'), D = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, 20).getDisplayValues();
    // the message a dashboard row starts with
    const byWa = {}; all.forEach(m => { if (!m.slack) (byWa[m.where] = byWa[m.where] || []).push(m); });
    const startOf = r => { const l = /archives\/(\w+)\/p(\d{10})(\d{6})/.exec(r[16]); if (l) return by[l[1] + '|' + l[2] + '.' + l[3]] || null; const t = istEpoch(flat(r[0])); if (!t || !r[17]) return null; const here = groupsOf_(r[17]).reduce((a, g) => a.concat(byWa[g] || []), []); return here.filter(m => Math.abs(m.t - t) < 60 && first(m.from) === first(r[15]))[0] || here.filter(m => Math.abs(m.t - t) < 60)[0] || null; };
    // the same brief sent in two groups is one request: the longest message of that person in those 3 minutes is compared
    const brief = m => { if (m.brief === undefined) m.brief = all.filter(x => x.where === m.where && first(x.from) === first(m.from) && Math.abs(x.t - m.t) <= 180).map(x => x.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 150)).filter(x => x.length >= 120); return m.brief; };
    const same = (a, b) => near(a, b) || (!!a && !!b && a.where !== b.where && Math.abs(a.t - b.t) <= 2 * DAY && brief(a).some(x => brief(b).indexOf(x) >= 0));
    const les = [], quote = m => '"' + flat(m.text || m.file).slice(0, 160) + '" (' + flat(m.from) + ', ' + m.where + ')', sure = r => /^claude checked$/i.test(r[14]);
    const nm = (page, name) => (page || 'page not named') + (name && !/^not named$/i.test(name) ? ', ' + name : ''), say = m => m ? flat(m.from) + ', ' + stamp(m.t).slice(11) : '';
    const diff = []; let reqN = 0, reqOk = 0, linkN = 0, linkOk = 0, extra = 0;
    const used = [];
    D.forEach(r => { if (!flat(r[0])) return; const m = startOf(r); if (!m || !news[m.key]) return; reqN++;
      const g = G.r.filter(x => used.indexOf(x) < 0 && same(x.m, m) && pageOk(x.page, r[2])).sort((a, b) => (b.status === r[9]) - (a.status === r[9]) || Math.abs(a.m.t - m.t) - Math.abs(b.m.t - m.t))[0];
      if (!g) { diff.push('Missed: ' + nm(r[2], r[3]) + ' (' + say(m) + ')'); if (sure(r)) les.push(quote(m) + ': you saw no request. Right: a request for ' + r[2] + ', ' + r[9] + '.'); return; } used.push(g);
      if (g.status !== r[9]) { diff.push('Other status: ' + nm(r[2], r[3]) + ' (' + say(m) + '): Gemini ' + (g.status || '–') + ', Claude ' + r[9]); if (sure(r)) les.push(quote(m) + ', ' + r[2] + ': you said ' + (g.status || 'nothing') + '. Right: ' + r[9] + (flat(r[19]) ? ' (' + flat(r[19]).slice(0, 140) + ')' : '') + '.'); return; } reqOk++; });
    const starts = D.filter(r => { const t = istEpoch(flat(r[0])); return t && s.till - t < 10 * DAY; }).map(r => [r, startOf(r)]).filter(x => x[1]);
    G.r.forEach(x => { if (used.indexOf(x) < 0 && !starts.some(y => pageOk(x.page, y[0][2]) && same(x.m, y[1]))) { extra++; les.push(quote(x.m) + ': you made a request for ' + (x.page || 'no page') + '. Right: no request of its own.'); diff.push('Extra: ' + nm(x.page, x.name) + ' (' + say(x.m) + '), Claude has no such request'); } });
    const codes = {}; const seen = {}; all.forEach(m => SLACK2.links(m.text).forEach(l => { if (seen[l.code]) return; seen[l.code] = 1; if (news[m.key] && !/insight|creator\.wldd\.in/i.test(m.text)) codes[l.code] = 1; }));      // shared today for the first time, and not only to ask for its insights
    D.forEach(r => { const c = SMART.igCode(String(r[5] || '')); if (!c || !codes[c.code]) return; linkN++;
      const g = G.l.filter(x => x[0].indexOf(c.code) >= 0 || (x[0].length >= 7 && c.code.indexOf(x[0]) >= 0))[0], m = flat(r[0]) ? startOf(r) : null, gm = g && by[g[2]];
      if (g && (m ? same(gm, m) : !gm)) { linkOk++; return; }
      if (sure(r)) les.push('Link ' + c.code + ' on ' + r[2] + ': you ' + (!g ? 'did not see it as a live link' : gm ? 'gave it to ' + quote(gm) : 'found no request') + '. Right: ' + (m ? 'the request ' + quote(m) : 'a live link without a request') + '.');
      diff.push('Link ' + c.code + ' (' + nm(r[2], r[3]) + '): ' + (!g ? 'Gemini did not see it as a live link' : !gm ? 'Gemini found no request, Claude: ' + say(m) : 'Gemini: request of ' + say(gm) + ', Claude: ' + (m ? say(m) : 'no request'))); });
    if (learn) { const z = rows(tab(), s.day).pop(); if (z) tab().getRange(z.n, 9).setValue(les.map(x => x.replace(/\n/g, ' ')).slice(0, 40).join('\n').slice(0, 20000)); }
    const n = reqN + linkN + extra, ok = reqOk + linkOk, model = Array.from(new Set(got.map(r => r[3]).filter(String))).join(', '), read = got.reduce((a, r) => a + Number(r[4]), 0);
    const miss = s.parts - got.length || s.cut ? '\nNot everything was read (' + read + ' of ' + s.n + ' new messages)' + (s.err ? ': ' + s.err : '') + '.' : '', newer = late ? '\n' + late + (late === 1 ? ' message' : ' messages') + ' came after Claude\'s last check, not compared.' : '';
    if (!n) return head + ' (' + model + ')\n' + read + ' new messages read, no request and no live link in them. Claude found none either.' + miss + newer;
    return head + ' (' + model + ')\n*Same as Claude: ' + ok + ' of ' + n + ' (' + Math.round(100 * ok / n) + '%)*, ' + read + ' new messages read\nRequests: ' + reqOk + ' of ' + reqN + ' the same' + (extra ? ', ' + extra + ' extra' : '') + '. Live links: ' + linkOk + ' of ' + linkN + ' the same.' + miss + newer +
      (diff.length ? '\nWhere they differ:\n' + diff.slice(0, 15).map(x => '• ' + x).join('\n') + (diff.length > 15 ? '\n• and ' + (diff.length - 15) + ' more (tab "' + GEMDAY_TAB + '")' : '') : '\nNo difference.');
  }
  function ensure() {
    const p = P(); if (p.getProperty('GEMDAY_SET') === '1') return;
    ScriptApp.getProjectTriggers().forEach(t => { if (/^geminiDay/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('geminiDay').timeBased().everyDays(1).atHour(23).nearMinute(5).inTimezone(CONFIG.TZ).create();
    p.setProperty('GEMDAY_SET', '1'); start0(p);
  }
  // the first run comes right away, so it is known at once if the key still works
  function start0(p) { const now = Math.floor(Date.now() / 1000); p.setProperty('GEMDAY_STATE', JSON.stringify({ from: now - DAY, till: now, tries: 0, day: Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy HH:mm') })); later(1); }
  return { start: start, more: more, text: text, ensure: ensure };
})();
function geminiDay() { return guard('geminiDay', GEMDAY.start); }
function geminiDayMore() { return guard('geminiDayMore', GEMDAY.more); }

// ===================== MEDIA CHECK =====================
// Rulebook "Matching live links": used ONLY when a live link has no request it surely belongs to.
// Reads the text of the request's images (final creative = an image the campaign team approved: "approved", "gtg",
// "good to go", "take this live") and the live post's caption, per-slide captions and the text on every slide,
// then pairs the link with the open request whose text clearly matches. Text is read with Google Drive (free OCR).
// Images are kept in Drive "Campaign bot media"; what was read goes in the "Media text" tab and in IG cache (J–M).

// ===================== IMAGE FINGERPRINT + SMALL PREVIEW =====================
// A photo's text is read once (OCR) and the full photo is not kept. What is kept: a small preview (~200 px, ~10–20 KB,
// kept for good so Claude can still look at it) and a visual fingerprint – 16 characters describing the picture's light
// and dark areas. The same creative posted on Instagram (resized / compressed) gives nearly the same fingerprint.
// JPEG reading/writing: jpeg-js 0.4.4 (Eugene Ware; decoder from pdf.js, Apache-2.0; encoder by Andreas Ritter, BSD) –
// Copyright (c) 2014, Eugene Ware
// All rights reserved.
//   
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are met:  
// 
// 1. Redistributions of source code must retain the above copyright
//    notice, this list of conditions and the following disclaimer.  
// 2. Redistributions in binary form must reproduce the above copyright
//    notice, this list of conditions and the following disclaimer in the
//    documentation and/or other materials provided with the distribution.  
// 3. Neither the name of Eugene Ware nor the names of its contributors
//    may be used to endorse or promote products derived from this software
//    without specific prior written permission.  
//   
// THIS SOFTWARE IS PROVIDED BY EUGENE WARE ''AS IS'' AND ANY
// EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
// WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL EUGENE WARE BE LIABLE FOR ANY
// DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
// (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
// LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
// ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
// (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
// SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
var JPEGLIB = (function () {
  var window = {};
/* -*- tab-width: 2; indent-tabs-mode: nil; c-basic-offset: 2 -*- /
/* vim: set shiftwidth=2 tabstop=2 autoindent cindent expandtab: */
/*
   Copyright 2011 notmasteryet

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/

// - The JPEG specification can be found in the ITU CCITT Recommendation T.81
//   (www.w3.org/Graphics/JPEG/itu-t81.pdf)
// - The JFIF specification can be found in the JPEG File Interchange Format
//   (www.w3.org/Graphics/JPEG/jfif3.pdf)
// - The Adobe Application-Specific JPEG markers in the Supporting the DCT Filters
//   in PostScript Level 2, Technical Note #5116
//   (partners.adobe.com/public/developer/en/ps/sdk/5116.DCT_Filter.pdf)

var JpegImage = (function jpegImage() {
  "use strict";
  var dctZigZag = new Int32Array([
     0,
     1,  8,
    16,  9,  2,
     3, 10, 17, 24,
    32, 25, 18, 11, 4,
     5, 12, 19, 26, 33, 40,
    48, 41, 34, 27, 20, 13,  6,
     7, 14, 21, 28, 35, 42, 49, 56,
    57, 50, 43, 36, 29, 22, 15,
    23, 30, 37, 44, 51, 58,
    59, 52, 45, 38, 31,
    39, 46, 53, 60,
    61, 54, 47,
    55, 62,
    63
  ]);

  var dctCos1  =  4017   // cos(pi/16)
  var dctSin1  =   799   // sin(pi/16)
  var dctCos3  =  3406   // cos(3*pi/16)
  var dctSin3  =  2276   // sin(3*pi/16)
  var dctCos6  =  1567   // cos(6*pi/16)
  var dctSin6  =  3784   // sin(6*pi/16)
  var dctSqrt2 =  5793   // sqrt(2)
  var dctSqrt1d2 = 2896  // sqrt(2) / 2

  function constructor() {
  }

  function buildHuffmanTable(codeLengths, values) {
    var k = 0, code = [], i, j, length = 16;
    while (length > 0 && !codeLengths[length - 1])
      length--;
    code.push({children: [], index: 0});
    var p = code[0], q;
    for (i = 0; i < length; i++) {
      for (j = 0; j < codeLengths[i]; j++) {
        p = code.pop();
        p.children[p.index] = values[k];
        while (p.index > 0) {
          if (code.length === 0)
            throw new Error('Could not recreate Huffman Table');
          p = code.pop();
        }
        p.index++;
        code.push(p);
        while (code.length <= i) {
          code.push(q = {children: [], index: 0});
          p.children[p.index] = q.children;
          p = q;
        }
        k++;
      }
      if (i + 1 < length) {
        // p here points to last code
        code.push(q = {children: [], index: 0});
        p.children[p.index] = q.children;
        p = q;
      }
    }
    return code[0].children;
  }

  function decodeScan(data, offset,
                      frame, components, resetInterval,
                      spectralStart, spectralEnd,
                      successivePrev, successive, opts) {
    var precision = frame.precision;
    var samplesPerLine = frame.samplesPerLine;
    var scanLines = frame.scanLines;
    var mcusPerLine = frame.mcusPerLine;
    var progressive = frame.progressive;
    var maxH = frame.maxH, maxV = frame.maxV;

    var startOffset = offset, bitsData = 0, bitsCount = 0;
    function readBit() {
      if (bitsCount > 0) {
        bitsCount--;
        return (bitsData >> bitsCount) & 1;
      }
      bitsData = data[offset++];
      if (bitsData == 0xFF) {
        var nextByte = data[offset++];
        if (nextByte) {
          throw new Error("unexpected marker: " + ((bitsData << 8) | nextByte).toString(16));
        }
        // unstuff 0
      }
      bitsCount = 7;
      return bitsData >>> 7;
    }
    function decodeHuffman(tree) {
      var node = tree, bit;
      while ((bit = readBit()) !== null) {
        node = node[bit];
        if (typeof node === 'number')
          return node;
        if (typeof node !== 'object')
          throw new Error("invalid huffman sequence");
      }
      return null;
    }
    function receive(length) {
      var n = 0;
      while (length > 0) {
        var bit = readBit();
        if (bit === null) return;
        n = (n << 1) | bit;
        length--;
      }
      return n;
    }
    function receiveAndExtend(length) {
      var n = receive(length);
      if (n >= 1 << (length - 1))
        return n;
      return n + (-1 << length) + 1;
    }
    function decodeBaseline(component, zz) {
      var t = decodeHuffman(component.huffmanTableDC);
      var diff = t === 0 ? 0 : receiveAndExtend(t);
      zz[0]= (component.pred += diff);
      var k = 1;
      while (k < 64) {
        var rs = decodeHuffman(component.huffmanTableAC);
        var s = rs & 15, r = rs >> 4;
        if (s === 0) {
          if (r < 15)
            break;
          k += 16;
          continue;
        }
        k += r;
        var z = dctZigZag[k];
        zz[z] = receiveAndExtend(s);
        k++;
      }
    }
    function decodeDCFirst(component, zz) {
      var t = decodeHuffman(component.huffmanTableDC);
      var diff = t === 0 ? 0 : (receiveAndExtend(t) << successive);
      zz[0] = (component.pred += diff);
    }
    function decodeDCSuccessive(component, zz) {
      zz[0] |= readBit() << successive;
    }
    var eobrun = 0;
    function decodeACFirst(component, zz) {
      if (eobrun > 0) {
        eobrun--;
        return;
      }
      var k = spectralStart, e = spectralEnd;
      while (k <= e) {
        var rs = decodeHuffman(component.huffmanTableAC);
        var s = rs & 15, r = rs >> 4;
        if (s === 0) {
          if (r < 15) {
            eobrun = receive(r) + (1 << r) - 1;
            break;
          }
          k += 16;
          continue;
        }
        k += r;
        var z = dctZigZag[k];
        zz[z] = receiveAndExtend(s) * (1 << successive);
        k++;
      }
    }
    var successiveACState = 0, successiveACNextValue;
    function decodeACSuccessive(component, zz) {
      var k = spectralStart, e = spectralEnd, r = 0;
      while (k <= e) {
        var z = dctZigZag[k];
        var direction = zz[z] < 0 ? -1 : 1;
        switch (successiveACState) {
        case 0: // initial state
          var rs = decodeHuffman(component.huffmanTableAC);
          var s = rs & 15, r = rs >> 4;
          if (s === 0) {
            if (r < 15) {
              eobrun = receive(r) + (1 << r);
              successiveACState = 4;
            } else {
              r = 16;
              successiveACState = 1;
            }
          } else {
            if (s !== 1)
              throw new Error("invalid ACn encoding");
            successiveACNextValue = receiveAndExtend(s);
            successiveACState = r ? 2 : 3;
          }
          continue;
        case 1: // skipping r zero items
        case 2:
          if (zz[z])
            zz[z] += (readBit() << successive) * direction;
          else {
            r--;
            if (r === 0)
              successiveACState = successiveACState == 2 ? 3 : 0;
          }
          break;
        case 3: // set value for a zero item
          if (zz[z])
            zz[z] += (readBit() << successive) * direction;
          else {
            zz[z] = successiveACNextValue << successive;
            successiveACState = 0;
          }
          break;
        case 4: // eob
          if (zz[z])
            zz[z] += (readBit() << successive) * direction;
          break;
        }
        k++;
      }
      if (successiveACState === 4) {
        eobrun--;
        if (eobrun === 0)
          successiveACState = 0;
      }
    }
    function decodeMcu(component, decode, mcu, row, col) {
      var mcuRow = (mcu / mcusPerLine) | 0;
      var mcuCol = mcu % mcusPerLine;
      var blockRow = mcuRow * component.v + row;
      var blockCol = mcuCol * component.h + col;
      // If the block is missing and we're in tolerant mode, just skip it.
      if (component.blocks[blockRow] === undefined && opts.tolerantDecoding)
        return;
      decode(component, component.blocks[blockRow][blockCol]);
    }
    function decodeBlock(component, decode, mcu) {
      var blockRow = (mcu / component.blocksPerLine) | 0;
      var blockCol = mcu % component.blocksPerLine;
      // If the block is missing and we're in tolerant mode, just skip it.
      if (component.blocks[blockRow] === undefined && opts.tolerantDecoding)
        return;
      decode(component, component.blocks[blockRow][blockCol]);
    }

    var componentsLength = components.length;
    var component, i, j, k, n;
    var decodeFn;
    if (progressive) {
      if (spectralStart === 0)
        decodeFn = successivePrev === 0 ? decodeDCFirst : decodeDCSuccessive;
      else
        decodeFn = successivePrev === 0 ? decodeACFirst : decodeACSuccessive;
    } else {
      decodeFn = decodeBaseline;
    }

    var mcu = 0, marker;
    var mcuExpected;
    if (componentsLength == 1) {
      mcuExpected = components[0].blocksPerLine * components[0].blocksPerColumn;
    } else {
      mcuExpected = mcusPerLine * frame.mcusPerColumn;
    }
    if (!resetInterval) resetInterval = mcuExpected;

    var h, v;
    while (mcu < mcuExpected) {
      // reset interval stuff
      for (i = 0; i < componentsLength; i++)
        components[i].pred = 0;
      eobrun = 0;

      if (componentsLength == 1) {
        component = components[0];
        for (n = 0; n < resetInterval; n++) {
          decodeBlock(component, decodeFn, mcu);
          mcu++;
        }
      } else {
        for (n = 0; n < resetInterval; n++) {
          for (i = 0; i < componentsLength; i++) {
            component = components[i];
            h = component.h;
            v = component.v;
            for (j = 0; j < v; j++) {
              for (k = 0; k < h; k++) {
                decodeMcu(component, decodeFn, mcu, j, k);
              }
            }
          }
          mcu++;

          // If we've reached our expected MCU's, stop decoding
          if (mcu === mcuExpected) break;
        }
      }

      if (mcu === mcuExpected) {
        // Skip trailing bytes at the end of the scan - until we reach the next marker
        do {
          if (data[offset] === 0xFF) {
            if (data[offset + 1] !== 0x00) {
              break;
            }
          }
          offset += 1;
        } while (offset < data.length - 2);
      }

      // find marker
      bitsCount = 0;
      marker = (data[offset] << 8) | data[offset + 1];
      if (marker < 0xFF00) {
        throw new Error("marker was not found");
      }

      if (marker >= 0xFFD0 && marker <= 0xFFD7) { // RSTx
        offset += 2;
      }
      else
        break;
    }

    return offset - startOffset;
  }

  function buildComponentData(frame, component) {
    var lines = [];
    var blocksPerLine = component.blocksPerLine;
    var blocksPerColumn = component.blocksPerColumn;
    var samplesPerLine = blocksPerLine << 3;
    // Only 1 used per invocation of this function and garbage collected after invocation, so no need to account for its memory footprint.
    var R = new Int32Array(64), r = new Uint8Array(64);

    // A port of poppler's IDCT method which in turn is taken from:
    //   Christoph Loeffler, Adriaan Ligtenberg, George S. Moschytz,
    //   "Practical Fast 1-D DCT Algorithms with 11 Multiplications",
    //   IEEE Intl. Conf. on Acoustics, Speech & Signal Processing, 1989,
    //   988-991.
    function quantizeAndInverse(zz, dataOut, dataIn) {
      var qt = component.quantizationTable;
      var v0, v1, v2, v3, v4, v5, v6, v7, t;
      var p = dataIn;
      var i;

      // dequant
      for (i = 0; i < 64; i++)
        p[i] = zz[i] * qt[i];

      // inverse DCT on rows
      for (i = 0; i < 8; ++i) {
        var row = 8 * i;

        // check for all-zero AC coefficients
        if (p[1 + row] == 0 && p[2 + row] == 0 && p[3 + row] == 0 &&
            p[4 + row] == 0 && p[5 + row] == 0 && p[6 + row] == 0 &&
            p[7 + row] == 0) {
          t = (dctSqrt2 * p[0 + row] + 512) >> 10;
          p[0 + row] = t;
          p[1 + row] = t;
          p[2 + row] = t;
          p[3 + row] = t;
          p[4 + row] = t;
          p[5 + row] = t;
          p[6 + row] = t;
          p[7 + row] = t;
          continue;
        }

        // stage 4
        v0 = (dctSqrt2 * p[0 + row] + 128) >> 8;
        v1 = (dctSqrt2 * p[4 + row] + 128) >> 8;
        v2 = p[2 + row];
        v3 = p[6 + row];
        v4 = (dctSqrt1d2 * (p[1 + row] - p[7 + row]) + 128) >> 8;
        v7 = (dctSqrt1d2 * (p[1 + row] + p[7 + row]) + 128) >> 8;
        v5 = p[3 + row] << 4;
        v6 = p[5 + row] << 4;

        // stage 3
        t = (v0 - v1+ 1) >> 1;
        v0 = (v0 + v1 + 1) >> 1;
        v1 = t;
        t = (v2 * dctSin6 + v3 * dctCos6 + 128) >> 8;
        v2 = (v2 * dctCos6 - v3 * dctSin6 + 128) >> 8;
        v3 = t;
        t = (v4 - v6 + 1) >> 1;
        v4 = (v4 + v6 + 1) >> 1;
        v6 = t;
        t = (v7 + v5 + 1) >> 1;
        v5 = (v7 - v5 + 1) >> 1;
        v7 = t;

        // stage 2
        t = (v0 - v3 + 1) >> 1;
        v0 = (v0 + v3 + 1) >> 1;
        v3 = t;
        t = (v1 - v2 + 1) >> 1;
        v1 = (v1 + v2 + 1) >> 1;
        v2 = t;
        t = (v4 * dctSin3 + v7 * dctCos3 + 2048) >> 12;
        v4 = (v4 * dctCos3 - v7 * dctSin3 + 2048) >> 12;
        v7 = t;
        t = (v5 * dctSin1 + v6 * dctCos1 + 2048) >> 12;
        v5 = (v5 * dctCos1 - v6 * dctSin1 + 2048) >> 12;
        v6 = t;

        // stage 1
        p[0 + row] = v0 + v7;
        p[7 + row] = v0 - v7;
        p[1 + row] = v1 + v6;
        p[6 + row] = v1 - v6;
        p[2 + row] = v2 + v5;
        p[5 + row] = v2 - v5;
        p[3 + row] = v3 + v4;
        p[4 + row] = v3 - v4;
      }

      // inverse DCT on columns
      for (i = 0; i < 8; ++i) {
        var col = i;

        // check for all-zero AC coefficients
        if (p[1*8 + col] == 0 && p[2*8 + col] == 0 && p[3*8 + col] == 0 &&
            p[4*8 + col] == 0 && p[5*8 + col] == 0 && p[6*8 + col] == 0 &&
            p[7*8 + col] == 0) {
          t = (dctSqrt2 * dataIn[i+0] + 8192) >> 14;
          p[0*8 + col] = t;
          p[1*8 + col] = t;
          p[2*8 + col] = t;
          p[3*8 + col] = t;
          p[4*8 + col] = t;
          p[5*8 + col] = t;
          p[6*8 + col] = t;
          p[7*8 + col] = t;
          continue;
        }

        // stage 4
        v0 = (dctSqrt2 * p[0*8 + col] + 2048) >> 12;
        v1 = (dctSqrt2 * p[4*8 + col] + 2048) >> 12;
        v2 = p[2*8 + col];
        v3 = p[6*8 + col];
        v4 = (dctSqrt1d2 * (p[1*8 + col] - p[7*8 + col]) + 2048) >> 12;
        v7 = (dctSqrt1d2 * (p[1*8 + col] + p[7*8 + col]) + 2048) >> 12;
        v5 = p[3*8 + col];
        v6 = p[5*8 + col];

        // stage 3
        t = (v0 - v1 + 1) >> 1;
        v0 = (v0 + v1 + 1) >> 1;
        v1 = t;
        t = (v2 * dctSin6 + v3 * dctCos6 + 2048) >> 12;
        v2 = (v2 * dctCos6 - v3 * dctSin6 + 2048) >> 12;
        v3 = t;
        t = (v4 - v6 + 1) >> 1;
        v4 = (v4 + v6 + 1) >> 1;
        v6 = t;
        t = (v7 + v5 + 1) >> 1;
        v5 = (v7 - v5 + 1) >> 1;
        v7 = t;

        // stage 2
        t = (v0 - v3 + 1) >> 1;
        v0 = (v0 + v3 + 1) >> 1;
        v3 = t;
        t = (v1 - v2 + 1) >> 1;
        v1 = (v1 + v2 + 1) >> 1;
        v2 = t;
        t = (v4 * dctSin3 + v7 * dctCos3 + 2048) >> 12;
        v4 = (v4 * dctCos3 - v7 * dctSin3 + 2048) >> 12;
        v7 = t;
        t = (v5 * dctSin1 + v6 * dctCos1 + 2048) >> 12;
        v5 = (v5 * dctCos1 - v6 * dctSin1 + 2048) >> 12;
        v6 = t;

        // stage 1
        p[0*8 + col] = v0 + v7;
        p[7*8 + col] = v0 - v7;
        p[1*8 + col] = v1 + v6;
        p[6*8 + col] = v1 - v6;
        p[2*8 + col] = v2 + v5;
        p[5*8 + col] = v2 - v5;
        p[3*8 + col] = v3 + v4;
        p[4*8 + col] = v3 - v4;
      }

      // convert to 8-bit integers
      for (i = 0; i < 64; ++i) {
        var sample = 128 + ((p[i] + 8) >> 4);
        dataOut[i] = sample < 0 ? 0 : sample > 0xFF ? 0xFF : sample;
      }
    }

    requestMemoryAllocation(samplesPerLine * blocksPerColumn * 8);

    var i, j;
    for (var blockRow = 0; blockRow < blocksPerColumn; blockRow++) {
      var scanLine = blockRow << 3;
      for (i = 0; i < 8; i++)
        lines.push(new Uint8Array(samplesPerLine));
      for (var blockCol = 0; blockCol < blocksPerLine; blockCol++) {
        quantizeAndInverse(component.blocks[blockRow][blockCol], r, R);

        var offset = 0, sample = blockCol << 3;
        for (j = 0; j < 8; j++) {
          var line = lines[scanLine + j];
          for (i = 0; i < 8; i++)
            line[sample + i] = r[offset++];
        }
      }
    }
    return lines;
  }

  function clampTo8bit(a) {
    return a < 0 ? 0 : a > 255 ? 255 : a;
  }

  constructor.prototype = {
    load: function load(path) {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", path, true);
      xhr.responseType = "arraybuffer";
      xhr.onload = (function() {
        // TODO catch parse error
        var data = new Uint8Array(xhr.response || xhr.mozResponseArrayBuffer);
        this.parse(data);
        if (this.onload)
          this.onload();
      }).bind(this);
      xhr.send(null);
    },
    parse: function parse(data) {
      var maxResolutionInPixels = this.opts.maxResolutionInMP * 1000 * 1000;
      var offset = 0, length = data.length;
      function readUint16() {
        var value = (data[offset] << 8) | data[offset + 1];
        offset += 2;
        return value;
      }
      function readDataBlock() {
        var length = readUint16();
        var array = data.subarray(offset, offset + length - 2);
        offset += array.length;
        return array;
      }
      function prepareComponents(frame) {
        // According to the JPEG standard, the sampling factor must be between 1 and 4
        // See https://github.com/libjpeg-turbo/libjpeg-turbo/blob/9abeff46d87bd201a952e276f3e4339556a403a3/libjpeg.txt#L1138-L1146
        var maxH = 1, maxV = 1;
        var component, componentId;
        for (componentId in frame.components) {
          if (frame.components.hasOwnProperty(componentId)) {
            component = frame.components[componentId];
            if (maxH < component.h) maxH = component.h;
            if (maxV < component.v) maxV = component.v;
          }
        }
        var mcusPerLine = Math.ceil(frame.samplesPerLine / 8 / maxH);
        var mcusPerColumn = Math.ceil(frame.scanLines / 8 / maxV);
        for (componentId in frame.components) {
          if (frame.components.hasOwnProperty(componentId)) {
            component = frame.components[componentId];
            var blocksPerLine = Math.ceil(Math.ceil(frame.samplesPerLine / 8) * component.h / maxH);
            var blocksPerColumn = Math.ceil(Math.ceil(frame.scanLines  / 8) * component.v / maxV);
            var blocksPerLineForMcu = mcusPerLine * component.h;
            var blocksPerColumnForMcu = mcusPerColumn * component.v;
            var blocksToAllocate = blocksPerColumnForMcu * blocksPerLineForMcu;
            var blocks = [];

            // Each block is a Int32Array of length 64 (4 x 64 = 256 bytes)
            requestMemoryAllocation(blocksToAllocate * 256);

            for (var i = 0; i < blocksPerColumnForMcu; i++) {
              var row = [];
              for (var j = 0; j < blocksPerLineForMcu; j++)
                row.push(new Int32Array(64));
              blocks.push(row);
            }
            component.blocksPerLine = blocksPerLine;
            component.blocksPerColumn = blocksPerColumn;
            component.blocks = blocks;
          }
        }
        frame.maxH = maxH;
        frame.maxV = maxV;
        frame.mcusPerLine = mcusPerLine;
        frame.mcusPerColumn = mcusPerColumn;
      }
      var jfif = null;
      var adobe = null;
      var pixels = null;
      var frame, resetInterval;
      var quantizationTables = [], frames = [];
      var huffmanTablesAC = [], huffmanTablesDC = [];
      var fileMarker = readUint16();
      var malformedDataOffset = -1;
      this.comments = [];
      if (fileMarker != 0xFFD8) { // SOI (Start of Image)
        throw new Error("SOI not found");
      }

      fileMarker = readUint16();
      while (fileMarker != 0xFFD9) { // EOI (End of image)
        var i, j, l;
        switch(fileMarker) {
          case 0xFF00: break;
          case 0xFFE0: // APP0 (Application Specific)
          case 0xFFE1: // APP1
          case 0xFFE2: // APP2
          case 0xFFE3: // APP3
          case 0xFFE4: // APP4
          case 0xFFE5: // APP5
          case 0xFFE6: // APP6
          case 0xFFE7: // APP7
          case 0xFFE8: // APP8
          case 0xFFE9: // APP9
          case 0xFFEA: // APP10
          case 0xFFEB: // APP11
          case 0xFFEC: // APP12
          case 0xFFED: // APP13
          case 0xFFEE: // APP14
          case 0xFFEF: // APP15
          case 0xFFFE: // COM (Comment)
            var appData = readDataBlock();

            if (fileMarker === 0xFFFE) {
              var comment = String.fromCharCode.apply(null, appData);
              this.comments.push(comment);
            }

            if (fileMarker === 0xFFE0) {
              if (appData[0] === 0x4A && appData[1] === 0x46 && appData[2] === 0x49 &&
                appData[3] === 0x46 && appData[4] === 0) { // 'JFIF\x00'
                jfif = {
                  version: { major: appData[5], minor: appData[6] },
                  densityUnits: appData[7],
                  xDensity: (appData[8] << 8) | appData[9],
                  yDensity: (appData[10] << 8) | appData[11],
                  thumbWidth: appData[12],
                  thumbHeight: appData[13],
                  thumbData: appData.subarray(14, 14 + 3 * appData[12] * appData[13])
                };
              }
            }
            // TODO APP1 - Exif
            if (fileMarker === 0xFFE1) {
              if (appData[0] === 0x45 &&
                appData[1] === 0x78 &&
                appData[2] === 0x69 &&
                appData[3] === 0x66 &&
                appData[4] === 0) { // 'EXIF\x00'
                this.exifBuffer = appData.subarray(5, appData.length);
              }
            }

            if (fileMarker === 0xFFEE) {
              if (appData[0] === 0x41 && appData[1] === 0x64 && appData[2] === 0x6F &&
                appData[3] === 0x62 && appData[4] === 0x65 && appData[5] === 0) { // 'Adobe\x00'
                adobe = {
                  version: appData[6],
                  flags0: (appData[7] << 8) | appData[8],
                  flags1: (appData[9] << 8) | appData[10],
                  transformCode: appData[11]
                };
              }
            }
            break;

          case 0xFFDB: // DQT (Define Quantization Tables)
            var quantizationTablesLength = readUint16();
            var quantizationTablesEnd = quantizationTablesLength + offset - 2;
            while (offset < quantizationTablesEnd) {
              var quantizationTableSpec = data[offset++];
              requestMemoryAllocation(64 * 4);
              var tableData = new Int32Array(64);
              if ((quantizationTableSpec >> 4) === 0) { // 8 bit values
                for (j = 0; j < 64; j++) {
                  var z = dctZigZag[j];
                  tableData[z] = data[offset++];
                }
              } else if ((quantizationTableSpec >> 4) === 1) { //16 bit
                for (j = 0; j < 64; j++) {
                  var z = dctZigZag[j];
                  tableData[z] = readUint16();
                }
              } else
                throw new Error("DQT: invalid table spec");
              quantizationTables[quantizationTableSpec & 15] = tableData;
            }
            break;

          case 0xFFC0: // SOF0 (Start of Frame, Baseline DCT)
          case 0xFFC1: // SOF1 (Start of Frame, Extended DCT)
          case 0xFFC2: // SOF2 (Start of Frame, Progressive DCT)
            readUint16(); // skip data length
            frame = {};
            frame.extended = (fileMarker === 0xFFC1);
            frame.progressive = (fileMarker === 0xFFC2);
            frame.precision = data[offset++];
            frame.scanLines = readUint16();
            frame.samplesPerLine = readUint16();
            frame.components = {};
            frame.componentsOrder = [];

            var pixelsInFrame = frame.scanLines * frame.samplesPerLine;
            if (pixelsInFrame > maxResolutionInPixels) {
              var exceededAmount = Math.ceil((pixelsInFrame - maxResolutionInPixels) / 1e6);
              throw new Error(`maxResolutionInMP limit exceeded by ${exceededAmount}MP`);
            }

            var componentsCount = data[offset++], componentId;
            var maxH = 0, maxV = 0;
            for (i = 0; i < componentsCount; i++) {
              componentId = data[offset];
              var h = data[offset + 1] >> 4;
              var v = data[offset + 1] & 15;
              var qId = data[offset + 2];

              if ( h <= 0 || v <= 0 ) {
                throw new Error('Invalid sampling factor, expected values above 0');
              }

              frame.componentsOrder.push(componentId);
              frame.components[componentId] = {
                h: h,
                v: v,
                quantizationIdx: qId
              };
              offset += 3;
            }
            prepareComponents(frame);
            frames.push(frame);
            break;

          case 0xFFC4: // DHT (Define Huffman Tables)
            var huffmanLength = readUint16();
            for (i = 2; i < huffmanLength;) {
              var huffmanTableSpec = data[offset++];
              var codeLengths = new Uint8Array(16);
              var codeLengthSum = 0;
              for (j = 0; j < 16; j++, offset++) {
                codeLengthSum += (codeLengths[j] = data[offset]);
              }
              requestMemoryAllocation(16 + codeLengthSum);
              var huffmanValues = new Uint8Array(codeLengthSum);
              for (j = 0; j < codeLengthSum; j++, offset++)
                huffmanValues[j] = data[offset];
              i += 17 + codeLengthSum;

              ((huffmanTableSpec >> 4) === 0 ?
                huffmanTablesDC : huffmanTablesAC)[huffmanTableSpec & 15] =
                buildHuffmanTable(codeLengths, huffmanValues);
            }
            break;

          case 0xFFDD: // DRI (Define Restart Interval)
            readUint16(); // skip data length
            resetInterval = readUint16();
            break;

          case 0xFFDC: // Number of Lines marker
            readUint16() // skip data length
            readUint16() // Ignore this data since it represents the image height
            break;
            
          case 0xFFDA: // SOS (Start of Scan)
            var scanLength = readUint16();
            var selectorsCount = data[offset++];
            var components = [], component;
            for (i = 0; i < selectorsCount; i++) {
              component = frame.components[data[offset++]];
              var tableSpec = data[offset++];
              component.huffmanTableDC = huffmanTablesDC[tableSpec >> 4];
              component.huffmanTableAC = huffmanTablesAC[tableSpec & 15];
              components.push(component);
            }
            var spectralStart = data[offset++];
            var spectralEnd = data[offset++];
            var successiveApproximation = data[offset++];
            var processed = decodeScan(data, offset,
              frame, components, resetInterval,
              spectralStart, spectralEnd,
              successiveApproximation >> 4, successiveApproximation & 15, this.opts);
            offset += processed;
            break;

          case 0xFFFF: // Fill bytes
            if (data[offset] !== 0xFF) { // Avoid skipping a valid marker.
              offset--;
            }
            break;
          default:
            if (data[offset - 3] == 0xFF &&
                data[offset - 2] >= 0xC0 && data[offset - 2] <= 0xFE) {
              // could be incorrect encoding -- last 0xFF byte of the previous
              // block was eaten by the encoder
              offset -= 3;
              break;
            }
            else if (fileMarker === 0xE0 || fileMarker == 0xE1) {
              // Recover from malformed APP1 markers popular in some phone models.
              // See https://github.com/eugeneware/jpeg-js/issues/82
              if (malformedDataOffset !== -1) {
                throw new Error(`first unknown JPEG marker at offset ${malformedDataOffset.toString(16)}, second unknown JPEG marker ${fileMarker.toString(16)} at offset ${(offset - 1).toString(16)}`);
              }
              malformedDataOffset = offset - 1;
              const nextOffset = readUint16();
              if (data[offset + nextOffset - 2] === 0xFF) {
                offset += nextOffset - 2;
                break;
              }
            }
            throw new Error("unknown JPEG marker " + fileMarker.toString(16));
        }
        fileMarker = readUint16();
      }
      if (frames.length != 1)
        throw new Error("only single frame JPEGs supported");

      // set each frame's components quantization table
      for (var i = 0; i < frames.length; i++) {
        var cp = frames[i].components;
        for (var j in cp) {
          cp[j].quantizationTable = quantizationTables[cp[j].quantizationIdx];
          delete cp[j].quantizationIdx;
        }
      }

      this.width = frame.samplesPerLine;
      this.height = frame.scanLines;
      this.jfif = jfif;
      this.adobe = adobe;
      this.components = [];
      for (var i = 0; i < frame.componentsOrder.length; i++) {
        var component = frame.components[frame.componentsOrder[i]];
        this.components.push({
          lines: buildComponentData(frame, component),
          scaleX: component.h / frame.maxH,
          scaleY: component.v / frame.maxV
        });
      }
    },
    getData: function getData(width, height) {
      var scaleX = this.width / width, scaleY = this.height / height;

      var component1, component2, component3, component4;
      var component1Line, component2Line, component3Line, component4Line;
      var x, y;
      var offset = 0;
      var Y, Cb, Cr, K, C, M, Ye, R, G, B;
      var colorTransform;
      var dataLength = width * height * this.components.length;
      requestMemoryAllocation(dataLength);
      var data = new Uint8Array(dataLength);
      switch (this.components.length) {
        case 1:
          component1 = this.components[0];
          for (y = 0; y < height; y++) {
            component1Line = component1.lines[0 | (y * component1.scaleY * scaleY)];
            for (x = 0; x < width; x++) {
              Y = component1Line[0 | (x * component1.scaleX * scaleX)];

              data[offset++] = Y;
            }
          }
          break;
        case 2:
          // PDF might compress two component data in custom colorspace
          component1 = this.components[0];
          component2 = this.components[1];
          for (y = 0; y < height; y++) {
            component1Line = component1.lines[0 | (y * component1.scaleY * scaleY)];
            component2Line = component2.lines[0 | (y * component2.scaleY * scaleY)];
            for (x = 0; x < width; x++) {
              Y = component1Line[0 | (x * component1.scaleX * scaleX)];
              data[offset++] = Y;
              Y = component2Line[0 | (x * component2.scaleX * scaleX)];
              data[offset++] = Y;
            }
          }
          break;
        case 3:
          // The default transform for three components is true
          colorTransform = true;
          // The adobe transform marker overrides any previous setting
          if (this.adobe && this.adobe.transformCode)
            colorTransform = true;
          else if (typeof this.opts.colorTransform !== 'undefined')
            colorTransform = !!this.opts.colorTransform;

          component1 = this.components[0];
          component2 = this.components[1];
          component3 = this.components[2];
          for (y = 0; y < height; y++) {
            component1Line = component1.lines[0 | (y * component1.scaleY * scaleY)];
            component2Line = component2.lines[0 | (y * component2.scaleY * scaleY)];
            component3Line = component3.lines[0 | (y * component3.scaleY * scaleY)];
            for (x = 0; x < width; x++) {
              if (!colorTransform) {
                R = component1Line[0 | (x * component1.scaleX * scaleX)];
                G = component2Line[0 | (x * component2.scaleX * scaleX)];
                B = component3Line[0 | (x * component3.scaleX * scaleX)];
              } else {
                Y = component1Line[0 | (x * component1.scaleX * scaleX)];
                Cb = component2Line[0 | (x * component2.scaleX * scaleX)];
                Cr = component3Line[0 | (x * component3.scaleX * scaleX)];

                R = clampTo8bit(Y + 1.402 * (Cr - 128));
                G = clampTo8bit(Y - 0.3441363 * (Cb - 128) - 0.71413636 * (Cr - 128));
                B = clampTo8bit(Y + 1.772 * (Cb - 128));
              }

              data[offset++] = R;
              data[offset++] = G;
              data[offset++] = B;
            }
          }
          break;
        case 4:
          if (!this.adobe)
            throw new Error('Unsupported color mode (4 components)');
          // The default transform for four components is false
          colorTransform = false;
          // The adobe transform marker overrides any previous setting
          if (this.adobe && this.adobe.transformCode)
            colorTransform = true;
          else if (typeof this.opts.colorTransform !== 'undefined')
            colorTransform = !!this.opts.colorTransform;

          component1 = this.components[0];
          component2 = this.components[1];
          component3 = this.components[2];
          component4 = this.components[3];
          for (y = 0; y < height; y++) {
            component1Line = component1.lines[0 | (y * component1.scaleY * scaleY)];
            component2Line = component2.lines[0 | (y * component2.scaleY * scaleY)];
            component3Line = component3.lines[0 | (y * component3.scaleY * scaleY)];
            component4Line = component4.lines[0 | (y * component4.scaleY * scaleY)];
            for (x = 0; x < width; x++) {
              if (!colorTransform) {
                C = component1Line[0 | (x * component1.scaleX * scaleX)];
                M = component2Line[0 | (x * component2.scaleX * scaleX)];
                Ye = component3Line[0 | (x * component3.scaleX * scaleX)];
                K = component4Line[0 | (x * component4.scaleX * scaleX)];
              } else {
                Y = component1Line[0 | (x * component1.scaleX * scaleX)];
                Cb = component2Line[0 | (x * component2.scaleX * scaleX)];
                Cr = component3Line[0 | (x * component3.scaleX * scaleX)];
                K = component4Line[0 | (x * component4.scaleX * scaleX)];

                C = 255 - clampTo8bit(Y + 1.402 * (Cr - 128));
                M = 255 - clampTo8bit(Y - 0.3441363 * (Cb - 128) - 0.71413636 * (Cr - 128));
                Ye = 255 - clampTo8bit(Y + 1.772 * (Cb - 128));
              }
              data[offset++] = 255-C;
              data[offset++] = 255-M;
              data[offset++] = 255-Ye;
              data[offset++] = 255-K;
            }
          }
          break;
        default:
          throw new Error('Unsupported color mode');
      }
      return data;
    },
    copyToImageData: function copyToImageData(imageData, formatAsRGBA) {
      var width = imageData.width, height = imageData.height;
      var imageDataArray = imageData.data;
      var data = this.getData(width, height);
      var i = 0, j = 0, x, y;
      var Y, K, C, M, R, G, B;
      switch (this.components.length) {
        case 1:
          for (y = 0; y < height; y++) {
            for (x = 0; x < width; x++) {
              Y = data[i++];

              imageDataArray[j++] = Y;
              imageDataArray[j++] = Y;
              imageDataArray[j++] = Y;
              if (formatAsRGBA) {
                imageDataArray[j++] = 255;
              }
            }
          }
          break;
        case 3:
          for (y = 0; y < height; y++) {
            for (x = 0; x < width; x++) {
              R = data[i++];
              G = data[i++];
              B = data[i++];

              imageDataArray[j++] = R;
              imageDataArray[j++] = G;
              imageDataArray[j++] = B;
              if (formatAsRGBA) {
                imageDataArray[j++] = 255;
              }
            }
          }
          break;
        case 4:
          for (y = 0; y < height; y++) {
            for (x = 0; x < width; x++) {
              C = data[i++];
              M = data[i++];
              Y = data[i++];
              K = data[i++];

              R = 255 - clampTo8bit(C * (1 - K / 255) + K);
              G = 255 - clampTo8bit(M * (1 - K / 255) + K);
              B = 255 - clampTo8bit(Y * (1 - K / 255) + K);

              imageDataArray[j++] = R;
              imageDataArray[j++] = G;
              imageDataArray[j++] = B;
              if (formatAsRGBA) {
                imageDataArray[j++] = 255;
              }
            }
          }
          break;
        default:
          throw new Error('Unsupported color mode');
      }
    }
  };


  // We cap the amount of memory used by jpeg-js to avoid unexpected OOMs from untrusted content.
  var totalBytesAllocated = 0;
  var maxMemoryUsageBytes = 0;
  function requestMemoryAllocation(increaseAmount = 0) {
    var totalMemoryImpactBytes = totalBytesAllocated + increaseAmount;
    if (totalMemoryImpactBytes > maxMemoryUsageBytes) {
      var exceededAmount = Math.ceil((totalMemoryImpactBytes - maxMemoryUsageBytes) / 1024 / 1024);
      throw new Error(`maxMemoryUsageInMB limit exceeded by at least ${exceededAmount}MB`);
    }

    totalBytesAllocated = totalMemoryImpactBytes;
  }

  constructor.resetMaxMemoryUsage = function (maxMemoryUsageBytes_) {
    totalBytesAllocated = 0;
    maxMemoryUsageBytes = maxMemoryUsageBytes_;
  };

  constructor.getBytesAllocated = function () {
    return totalBytesAllocated;
  };

  constructor.requestMemoryAllocation = requestMemoryAllocation;

  return constructor;
})();

if (typeof module !== 'undefined') {
	module.exports = decode;
} else if (typeof window !== 'undefined') {
	window['jpeg-js'] = window['jpeg-js'] || {};
	window['jpeg-js'].decode = decode;
}

function decode(jpegData, userOpts = {}) {
  var defaultOpts = {
    // "undefined" means "Choose whether to transform colors based on the image’s color model."
    colorTransform: undefined,
    useTArray: false,
    formatAsRGBA: true,
    tolerantDecoding: true,
    maxResolutionInMP: 100, // Don't decode more than 100 megapixels
    maxMemoryUsageInMB: 512, // Don't decode if memory footprint is more than 512MB
  };

  var opts = {...defaultOpts, ...userOpts};
  var arr = new Uint8Array(jpegData);
  var decoder = new JpegImage();
  decoder.opts = opts;
  // If this constructor ever supports async decoding this will need to be done differently.
  // Until then, treating as singleton limit is fine.
  JpegImage.resetMaxMemoryUsage(opts.maxMemoryUsageInMB * 1024 * 1024);
  decoder.parse(arr);

  var channels = (opts.formatAsRGBA) ? 4 : 3;
  var bytesNeeded = decoder.width * decoder.height * channels;
  try {
    JpegImage.requestMemoryAllocation(bytesNeeded);
    var image = {
      width: decoder.width,
      height: decoder.height,
      exifBuffer: decoder.exifBuffer,
      data: opts.useTArray ?
        new Uint8Array(bytesNeeded) :
        Buffer.alloc(bytesNeeded)
    };
    if(decoder.comments.length > 0) {
      image["comments"] = decoder.comments;
    }
  } catch (err) {
    if (err instanceof RangeError) {
      throw new Error("Could not allocate enough memory for the image. " +
                      "Required: " + bytesNeeded);
    } 
    
    if (err instanceof ReferenceError) {
      if (err.message === "Buffer is not defined") {
        throw new Error("Buffer is not globally defined in this environment. " +
                        "Consider setting useTArray to true");
      }
    }
    throw err;
  }

  decoder.copyToImageData(image, opts.formatAsRGBA);

  return image;
}

/*
  Copyright (c) 2008, Adobe Systems Incorporated
  All rights reserved.

  Redistribution and use in source and binary forms, with or without 
  modification, are permitted provided that the following conditions are
  met:

  * Redistributions of source code must retain the above copyright notice, 
    this list of conditions and the following disclaimer.
  
  * Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the 
    documentation and/or other materials provided with the distribution.
  
  * Neither the name of Adobe Systems Incorporated nor the names of its 
    contributors may be used to endorse or promote products derived from 
    this software without specific prior written permission.

  THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
  IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
  THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
  PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR 
  CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
  EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
  PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
  PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
  LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
  NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
  SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/
/*
JPEG encoder ported to JavaScript and optimized by Andreas Ritter, www.bytestrom.eu, 11/2009

Basic GUI blocking jpeg encoder
*/

var btoa = btoa || function(buf) {
  return Buffer.from(buf).toString('base64');
};

function JPEGEncoder(quality) {
  var self = this;
	var fround = Math.round;
	var ffloor = Math.floor;
	var YTable = new Array(64);
	var UVTable = new Array(64);
	var fdtbl_Y = new Array(64);
	var fdtbl_UV = new Array(64);
	var YDC_HT;
	var UVDC_HT;
	var YAC_HT;
	var UVAC_HT;
	
	var bitcode = new Array(65535);
	var category = new Array(65535);
	var outputfDCTQuant = new Array(64);
	var DU = new Array(64);
	var byteout = [];
	var bytenew = 0;
	var bytepos = 7;
	
	var YDU = new Array(64);
	var UDU = new Array(64);
	var VDU = new Array(64);
	var clt = new Array(256);
	var RGB_YUV_TABLE = new Array(2048);
	var currentQuality;
	
	var ZigZag = [
			 0, 1, 5, 6,14,15,27,28,
			 2, 4, 7,13,16,26,29,42,
			 3, 8,12,17,25,30,41,43,
			 9,11,18,24,31,40,44,53,
			10,19,23,32,39,45,52,54,
			20,22,33,38,46,51,55,60,
			21,34,37,47,50,56,59,61,
			35,36,48,49,57,58,62,63
		];
	
	var std_dc_luminance_nrcodes = [0,0,1,5,1,1,1,1,1,1,0,0,0,0,0,0,0];
	var std_dc_luminance_values = [0,1,2,3,4,5,6,7,8,9,10,11];
	var std_ac_luminance_nrcodes = [0,0,2,1,3,3,2,4,3,5,5,4,4,0,0,1,0x7d];
	var std_ac_luminance_values = [
			0x01,0x02,0x03,0x00,0x04,0x11,0x05,0x12,
			0x21,0x31,0x41,0x06,0x13,0x51,0x61,0x07,
			0x22,0x71,0x14,0x32,0x81,0x91,0xa1,0x08,
			0x23,0x42,0xb1,0xc1,0x15,0x52,0xd1,0xf0,
			0x24,0x33,0x62,0x72,0x82,0x09,0x0a,0x16,
			0x17,0x18,0x19,0x1a,0x25,0x26,0x27,0x28,
			0x29,0x2a,0x34,0x35,0x36,0x37,0x38,0x39,
			0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,
			0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,
			0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,
			0x6a,0x73,0x74,0x75,0x76,0x77,0x78,0x79,
			0x7a,0x83,0x84,0x85,0x86,0x87,0x88,0x89,
			0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,
			0x99,0x9a,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,
			0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,
			0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,
			0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,0xd4,
			0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe1,0xe2,
			0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,
			0xf1,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,
			0xf9,0xfa
		];
	
	var std_dc_chrominance_nrcodes = [0,0,3,1,1,1,1,1,1,1,1,1,0,0,0,0,0];
	var std_dc_chrominance_values = [0,1,2,3,4,5,6,7,8,9,10,11];
	var std_ac_chrominance_nrcodes = [0,0,2,1,2,4,4,3,4,7,5,4,4,0,1,2,0x77];
	var std_ac_chrominance_values = [
			0x00,0x01,0x02,0x03,0x11,0x04,0x05,0x21,
			0x31,0x06,0x12,0x41,0x51,0x07,0x61,0x71,
			0x13,0x22,0x32,0x81,0x08,0x14,0x42,0x91,
			0xa1,0xb1,0xc1,0x09,0x23,0x33,0x52,0xf0,
			0x15,0x62,0x72,0xd1,0x0a,0x16,0x24,0x34,
			0xe1,0x25,0xf1,0x17,0x18,0x19,0x1a,0x26,
			0x27,0x28,0x29,0x2a,0x35,0x36,0x37,0x38,
			0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,
			0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,
			0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,
			0x69,0x6a,0x73,0x74,0x75,0x76,0x77,0x78,
			0x79,0x7a,0x82,0x83,0x84,0x85,0x86,0x87,
			0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,
			0x97,0x98,0x99,0x9a,0xa2,0xa3,0xa4,0xa5,
			0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,
			0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,
			0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,0xd2,
			0xd3,0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,
			0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,
			0xea,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,
			0xf9,0xfa
		];
	
	function initQuantTables(sf){
			var YQT = [
				16, 11, 10, 16, 24, 40, 51, 61,
				12, 12, 14, 19, 26, 58, 60, 55,
				14, 13, 16, 24, 40, 57, 69, 56,
				14, 17, 22, 29, 51, 87, 80, 62,
				18, 22, 37, 56, 68,109,103, 77,
				24, 35, 55, 64, 81,104,113, 92,
				49, 64, 78, 87,103,121,120,101,
				72, 92, 95, 98,112,100,103, 99
			];
			
			for (var i = 0; i < 64; i++) {
				var t = ffloor((YQT[i]*sf+50)/100);
				if (t < 1) {
					t = 1;
				} else if (t > 255) {
					t = 255;
				}
				YTable[ZigZag[i]] = t;
			}
			var UVQT = [
				17, 18, 24, 47, 99, 99, 99, 99,
				18, 21, 26, 66, 99, 99, 99, 99,
				24, 26, 56, 99, 99, 99, 99, 99,
				47, 66, 99, 99, 99, 99, 99, 99,
				99, 99, 99, 99, 99, 99, 99, 99,
				99, 99, 99, 99, 99, 99, 99, 99,
				99, 99, 99, 99, 99, 99, 99, 99,
				99, 99, 99, 99, 99, 99, 99, 99
			];
			for (var j = 0; j < 64; j++) {
				var u = ffloor((UVQT[j]*sf+50)/100);
				if (u < 1) {
					u = 1;
				} else if (u > 255) {
					u = 255;
				}
				UVTable[ZigZag[j]] = u;
			}
			var aasf = [
				1.0, 1.387039845, 1.306562965, 1.175875602,
				1.0, 0.785694958, 0.541196100, 0.275899379
			];
			var k = 0;
			for (var row = 0; row < 8; row++)
			{
				for (var col = 0; col < 8; col++)
				{
					fdtbl_Y[k]  = (1.0 / (YTable [ZigZag[k]] * aasf[row] * aasf[col] * 8.0));
					fdtbl_UV[k] = (1.0 / (UVTable[ZigZag[k]] * aasf[row] * aasf[col] * 8.0));
					k++;
				}
			}
		}
		
		function computeHuffmanTbl(nrcodes, std_table){
			var codevalue = 0;
			var pos_in_table = 0;
			var HT = new Array();
			for (var k = 1; k <= 16; k++) {
				for (var j = 1; j <= nrcodes[k]; j++) {
					HT[std_table[pos_in_table]] = [];
					HT[std_table[pos_in_table]][0] = codevalue;
					HT[std_table[pos_in_table]][1] = k;
					pos_in_table++;
					codevalue++;
				}
				codevalue*=2;
			}
			return HT;
		}
		
		function initHuffmanTbl()
		{
			YDC_HT = computeHuffmanTbl(std_dc_luminance_nrcodes,std_dc_luminance_values);
			UVDC_HT = computeHuffmanTbl(std_dc_chrominance_nrcodes,std_dc_chrominance_values);
			YAC_HT = computeHuffmanTbl(std_ac_luminance_nrcodes,std_ac_luminance_values);
			UVAC_HT = computeHuffmanTbl(std_ac_chrominance_nrcodes,std_ac_chrominance_values);
		}
	
		function initCategoryNumber()
		{
			var nrlower = 1;
			var nrupper = 2;
			for (var cat = 1; cat <= 15; cat++) {
				//Positive numbers
				for (var nr = nrlower; nr<nrupper; nr++) {
					category[32767+nr] = cat;
					bitcode[32767+nr] = [];
					bitcode[32767+nr][1] = cat;
					bitcode[32767+nr][0] = nr;
				}
				//Negative numbers
				for (var nrneg =-(nrupper-1); nrneg<=-nrlower; nrneg++) {
					category[32767+nrneg] = cat;
					bitcode[32767+nrneg] = [];
					bitcode[32767+nrneg][1] = cat;
					bitcode[32767+nrneg][0] = nrupper-1+nrneg;
				}
				nrlower <<= 1;
				nrupper <<= 1;
			}
		}
		
		function initRGBYUVTable() {
			for(var i = 0; i < 256;i++) {
				RGB_YUV_TABLE[i]      		=  19595 * i;
				RGB_YUV_TABLE[(i+ 256)>>0] 	=  38470 * i;
				RGB_YUV_TABLE[(i+ 512)>>0] 	=   7471 * i + 0x8000;
				RGB_YUV_TABLE[(i+ 768)>>0] 	= -11059 * i;
				RGB_YUV_TABLE[(i+1024)>>0] 	= -21709 * i;
				RGB_YUV_TABLE[(i+1280)>>0] 	=  32768 * i + 0x807FFF;
				RGB_YUV_TABLE[(i+1536)>>0] 	= -27439 * i;
				RGB_YUV_TABLE[(i+1792)>>0] 	= - 5329 * i;
			}
		}
		
		// IO functions
		function writeBits(bs)
		{
			var value = bs[0];
			var posval = bs[1]-1;
			while ( posval >= 0 ) {
				if (value & (1 << posval) ) {
					bytenew |= (1 << bytepos);
				}
				posval--;
				bytepos--;
				if (bytepos < 0) {
					if (bytenew == 0xFF) {
						writeByte(0xFF);
						writeByte(0);
					}
					else {
						writeByte(bytenew);
					}
					bytepos=7;
					bytenew=0;
				}
			}
		}
	
		function writeByte(value)
		{
			//byteout.push(clt[value]); // write char directly instead of converting later
      byteout.push(value);
		}
	
		function writeWord(value)
		{
			writeByte((value>>8)&0xFF);
			writeByte((value   )&0xFF);
		}
		
		// DCT & quantization core
		function fDCTQuant(data, fdtbl)
		{
			var d0, d1, d2, d3, d4, d5, d6, d7;
			/* Pass 1: process rows. */
			var dataOff=0;
			var i;
			var I8 = 8;
			var I64 = 64;
			for (i=0; i<I8; ++i)
			{
				d0 = data[dataOff];
				d1 = data[dataOff+1];
				d2 = data[dataOff+2];
				d3 = data[dataOff+3];
				d4 = data[dataOff+4];
				d5 = data[dataOff+5];
				d6 = data[dataOff+6];
				d7 = data[dataOff+7];
				
				var tmp0 = d0 + d7;
				var tmp7 = d0 - d7;
				var tmp1 = d1 + d6;
				var tmp6 = d1 - d6;
				var tmp2 = d2 + d5;
				var tmp5 = d2 - d5;
				var tmp3 = d3 + d4;
				var tmp4 = d3 - d4;
	
				/* Even part */
				var tmp10 = tmp0 + tmp3;	/* phase 2 */
				var tmp13 = tmp0 - tmp3;
				var tmp11 = tmp1 + tmp2;
				var tmp12 = tmp1 - tmp2;
	
				data[dataOff] = tmp10 + tmp11; /* phase 3 */
				data[dataOff+4] = tmp10 - tmp11;
	
				var z1 = (tmp12 + tmp13) * 0.707106781; /* c4 */
				data[dataOff+2] = tmp13 + z1; /* phase 5 */
				data[dataOff+6] = tmp13 - z1;
	
				/* Odd part */
				tmp10 = tmp4 + tmp5; /* phase 2 */
				tmp11 = tmp5 + tmp6;
				tmp12 = tmp6 + tmp7;
	
				/* The rotator is modified from fig 4-8 to avoid extra negations. */
				var z5 = (tmp10 - tmp12) * 0.382683433; /* c6 */
				var z2 = 0.541196100 * tmp10 + z5; /* c2-c6 */
				var z4 = 1.306562965 * tmp12 + z5; /* c2+c6 */
				var z3 = tmp11 * 0.707106781; /* c4 */
	
				var z11 = tmp7 + z3;	/* phase 5 */
				var z13 = tmp7 - z3;
	
				data[dataOff+5] = z13 + z2;	/* phase 6 */
				data[dataOff+3] = z13 - z2;
				data[dataOff+1] = z11 + z4;
				data[dataOff+7] = z11 - z4;
	
				dataOff += 8; /* advance pointer to next row */
			}
	
			/* Pass 2: process columns. */
			dataOff = 0;
			for (i=0; i<I8; ++i)
			{
				d0 = data[dataOff];
				d1 = data[dataOff + 8];
				d2 = data[dataOff + 16];
				d3 = data[dataOff + 24];
				d4 = data[dataOff + 32];
				d5 = data[dataOff + 40];
				d6 = data[dataOff + 48];
				d7 = data[dataOff + 56];
				
				var tmp0p2 = d0 + d7;
				var tmp7p2 = d0 - d7;
				var tmp1p2 = d1 + d6;
				var tmp6p2 = d1 - d6;
				var tmp2p2 = d2 + d5;
				var tmp5p2 = d2 - d5;
				var tmp3p2 = d3 + d4;
				var tmp4p2 = d3 - d4;
	
				/* Even part */
				var tmp10p2 = tmp0p2 + tmp3p2;	/* phase 2 */
				var tmp13p2 = tmp0p2 - tmp3p2;
				var tmp11p2 = tmp1p2 + tmp2p2;
				var tmp12p2 = tmp1p2 - tmp2p2;
	
				data[dataOff] = tmp10p2 + tmp11p2; /* phase 3 */
				data[dataOff+32] = tmp10p2 - tmp11p2;
	
				var z1p2 = (tmp12p2 + tmp13p2) * 0.707106781; /* c4 */
				data[dataOff+16] = tmp13p2 + z1p2; /* phase 5 */
				data[dataOff+48] = tmp13p2 - z1p2;
	
				/* Odd part */
				tmp10p2 = tmp4p2 + tmp5p2; /* phase 2 */
				tmp11p2 = tmp5p2 + tmp6p2;
				tmp12p2 = tmp6p2 + tmp7p2;
	
				/* The rotator is modified from fig 4-8 to avoid extra negations. */
				var z5p2 = (tmp10p2 - tmp12p2) * 0.382683433; /* c6 */
				var z2p2 = 0.541196100 * tmp10p2 + z5p2; /* c2-c6 */
				var z4p2 = 1.306562965 * tmp12p2 + z5p2; /* c2+c6 */
				var z3p2 = tmp11p2 * 0.707106781; /* c4 */
	
				var z11p2 = tmp7p2 + z3p2;	/* phase 5 */
				var z13p2 = tmp7p2 - z3p2;
	
				data[dataOff+40] = z13p2 + z2p2; /* phase 6 */
				data[dataOff+24] = z13p2 - z2p2;
				data[dataOff+ 8] = z11p2 + z4p2;
				data[dataOff+56] = z11p2 - z4p2;
	
				dataOff++; /* advance pointer to next column */
			}
	
			// Quantize/descale the coefficients
			var fDCTQuant;
			for (i=0; i<I64; ++i)
			{
				// Apply the quantization and scaling factor & Round to nearest integer
				fDCTQuant = data[i]*fdtbl[i];
				outputfDCTQuant[i] = (fDCTQuant > 0.0) ? ((fDCTQuant + 0.5)|0) : ((fDCTQuant - 0.5)|0);
				//outputfDCTQuant[i] = fround(fDCTQuant);

			}
			return outputfDCTQuant;
		}
		
		function writeAPP0()
		{
			writeWord(0xFFE0); // marker
			writeWord(16); // length
			writeByte(0x4A); // J
			writeByte(0x46); // F
			writeByte(0x49); // I
			writeByte(0x46); // F
			writeByte(0); // = "JFIF",'\0'
			writeByte(1); // versionhi
			writeByte(1); // versionlo
			writeByte(0); // xyunits
			writeWord(1); // xdensity
			writeWord(1); // ydensity
			writeByte(0); // thumbnwidth
			writeByte(0); // thumbnheight
		}

		function writeAPP1(exifBuffer) {
			if (!exifBuffer) return;

			writeWord(0xFFE1); // APP1 marker

			if (exifBuffer[0] === 0x45 &&
					exifBuffer[1] === 0x78 &&
					exifBuffer[2] === 0x69 &&
					exifBuffer[3] === 0x66) {
				// Buffer already starts with EXIF, just use it directly
				writeWord(exifBuffer.length + 2); // length is buffer + length itself!
			} else {
				// Buffer doesn't start with EXIF, write it for them
				writeWord(exifBuffer.length + 5 + 2); // length is buffer + EXIF\0 + length itself!
				writeByte(0x45); // E
				writeByte(0x78); // X
				writeByte(0x69); // I
				writeByte(0x66); // F
				writeByte(0); // = "EXIF",'\0'
			}

			for (var i = 0; i < exifBuffer.length; i++) {
				writeByte(exifBuffer[i]);
			}
		}

		function writeSOF0(width, height)
		{
			writeWord(0xFFC0); // marker
			writeWord(17);   // length, truecolor YUV JPG
			writeByte(8);    // precision
			writeWord(height);
			writeWord(width);
			writeByte(3);    // nrofcomponents
			writeByte(1);    // IdY
			writeByte(0x11); // HVY
			writeByte(0);    // QTY
			writeByte(2);    // IdU
			writeByte(0x11); // HVU
			writeByte(1);    // QTU
			writeByte(3);    // IdV
			writeByte(0x11); // HVV
			writeByte(1);    // QTV
		}
	
		function writeDQT()
		{
			writeWord(0xFFDB); // marker
			writeWord(132);	   // length
			writeByte(0);
			for (var i=0; i<64; i++) {
				writeByte(YTable[i]);
			}
			writeByte(1);
			for (var j=0; j<64; j++) {
				writeByte(UVTable[j]);
			}
		}
	
		function writeDHT()
		{
			writeWord(0xFFC4); // marker
			writeWord(0x01A2); // length
	
			writeByte(0); // HTYDCinfo
			for (var i=0; i<16; i++) {
				writeByte(std_dc_luminance_nrcodes[i+1]);
			}
			for (var j=0; j<=11; j++) {
				writeByte(std_dc_luminance_values[j]);
			}
	
			writeByte(0x10); // HTYACinfo
			for (var k=0; k<16; k++) {
				writeByte(std_ac_luminance_nrcodes[k+1]);
			}
			for (var l=0; l<=161; l++) {
				writeByte(std_ac_luminance_values[l]);
			}
	
			writeByte(1); // HTUDCinfo
			for (var m=0; m<16; m++) {
				writeByte(std_dc_chrominance_nrcodes[m+1]);
			}
			for (var n=0; n<=11; n++) {
				writeByte(std_dc_chrominance_values[n]);
			}
	
			writeByte(0x11); // HTUACinfo
			for (var o=0; o<16; o++) {
				writeByte(std_ac_chrominance_nrcodes[o+1]);
			}
			for (var p=0; p<=161; p++) {
				writeByte(std_ac_chrominance_values[p]);
			}
		}
		
		function writeCOM(comments)
		{
			if (typeof comments === "undefined" || comments.constructor !== Array) return;
			comments.forEach(e => {
				if (typeof e !== "string") return;
				writeWord(0xFFFE); // marker
				var l = e.length;
				writeWord(l + 2); // length itself as well
				var i;
				for (i = 0; i < l; i++)
					writeByte(e.charCodeAt(i));
			});
		}
	
		function writeSOS()
		{
			writeWord(0xFFDA); // marker
			writeWord(12); // length
			writeByte(3); // nrofcomponents
			writeByte(1); // IdY
			writeByte(0); // HTY
			writeByte(2); // IdU
			writeByte(0x11); // HTU
			writeByte(3); // IdV
			writeByte(0x11); // HTV
			writeByte(0); // Ss
			writeByte(0x3f); // Se
			writeByte(0); // Bf
		}
		
		function processDU(CDU, fdtbl, DC, HTDC, HTAC){
			var EOB = HTAC[0x00];
			var M16zeroes = HTAC[0xF0];
			var pos;
			var I16 = 16;
			var I63 = 63;
			var I64 = 64;
			var DU_DCT = fDCTQuant(CDU, fdtbl);
			//ZigZag reorder
			for (var j=0;j<I64;++j) {
				DU[ZigZag[j]]=DU_DCT[j];
			}
			var Diff = DU[0] - DC; DC = DU[0];
			//Encode DC
			if (Diff==0) {
				writeBits(HTDC[0]); // Diff might be 0
			} else {
				pos = 32767+Diff;
				writeBits(HTDC[category[pos]]);
				writeBits(bitcode[pos]);
			}
			//Encode ACs
			var end0pos = 63; // was const... which is crazy
			for (; (end0pos>0)&&(DU[end0pos]==0); end0pos--) {};
			//end0pos = first element in reverse order !=0
			if ( end0pos == 0) {
				writeBits(EOB);
				return DC;
			}
			var i = 1;
			var lng;
			while ( i <= end0pos ) {
				var startpos = i;
				for (; (DU[i]==0) && (i<=end0pos); ++i) {}
				var nrzeroes = i-startpos;
				if ( nrzeroes >= I16 ) {
					lng = nrzeroes>>4;
					for (var nrmarker=1; nrmarker <= lng; ++nrmarker)
						writeBits(M16zeroes);
					nrzeroes = nrzeroes&0xF;
				}
				pos = 32767+DU[i];
				writeBits(HTAC[(nrzeroes<<4)+category[pos]]);
				writeBits(bitcode[pos]);
				i++;
			}
			if ( end0pos != I63 ) {
				writeBits(EOB);
			}
			return DC;
		}

		function initCharLookupTable(){
			var sfcc = String.fromCharCode;
			for(var i=0; i < 256; i++){ ///// ACHTUNG // 255
				clt[i] = sfcc(i);
			}
		}
		
		this.encode = function(image,quality) // image data object
		{
			var time_start = new Date().getTime();
			
			if(quality) setQuality(quality);
			
			// Initialize bit writer
			byteout = new Array();
			bytenew=0;
			bytepos=7;
	
			// Add JPEG headers
			writeWord(0xFFD8); // SOI
			writeAPP0();
			writeCOM(image.comments);
			writeAPP1(image.exifBuffer);
			writeDQT();
			writeSOF0(image.width,image.height);
			writeDHT();
			writeSOS();

	
			// Encode 8x8 macroblocks
			var DCY=0;
			var DCU=0;
			var DCV=0;
			
			bytenew=0;
			bytepos=7;
			
			
			this.encode.displayName = "_encode_";

			var imageData = image.data;
			var width = image.width;
			var height = image.height;

			var quadWidth = width*4;
			var tripleWidth = width*3;
			
			var x, y = 0;
			var r, g, b;
			var start,p, col,row,pos;
			while(y < height){
				x = 0;
				while(x < quadWidth){
				start = quadWidth * y + x;
				p = start;
				col = -1;
				row = 0;
				
				for(pos=0; pos < 64; pos++){
					row = pos >> 3;// /8
					col = ( pos & 7 ) * 4; // %8
					p = start + ( row * quadWidth ) + col;		
					
					if(y+row >= height){ // padding bottom
						p-= (quadWidth*(y+1+row-height));
					}

					if(x+col >= quadWidth){ // padding right	
						p-= ((x+col) - quadWidth +4)
					}
					
					r = imageData[ p++ ];
					g = imageData[ p++ ];
					b = imageData[ p++ ];
					
					
					/* // calculate YUV values dynamically
					YDU[pos]=((( 0.29900)*r+( 0.58700)*g+( 0.11400)*b))-128; //-0x80
					UDU[pos]=(((-0.16874)*r+(-0.33126)*g+( 0.50000)*b));
					VDU[pos]=((( 0.50000)*r+(-0.41869)*g+(-0.08131)*b));
					*/
					
					// use lookup table (slightly faster)
					YDU[pos] = ((RGB_YUV_TABLE[r]             + RGB_YUV_TABLE[(g +  256)>>0] + RGB_YUV_TABLE[(b +  512)>>0]) >> 16)-128;
					UDU[pos] = ((RGB_YUV_TABLE[(r +  768)>>0] + RGB_YUV_TABLE[(g + 1024)>>0] + RGB_YUV_TABLE[(b + 1280)>>0]) >> 16)-128;
					VDU[pos] = ((RGB_YUV_TABLE[(r + 1280)>>0] + RGB_YUV_TABLE[(g + 1536)>>0] + RGB_YUV_TABLE[(b + 1792)>>0]) >> 16)-128;

				}
				
				DCY = processDU(YDU, fdtbl_Y, DCY, YDC_HT, YAC_HT);
				DCU = processDU(UDU, fdtbl_UV, DCU, UVDC_HT, UVAC_HT);
				DCV = processDU(VDU, fdtbl_UV, DCV, UVDC_HT, UVAC_HT);
				x+=32;
				}
				y+=8;
			}
			
			
			////////////////////////////////////////////////////////////////
	
			// Do the bit alignment of the EOI marker
			if ( bytepos >= 0 ) {
				var fillbits = [];
				fillbits[1] = bytepos+1;
				fillbits[0] = (1<<(bytepos+1))-1;
				writeBits(fillbits);
			}
	
			writeWord(0xFFD9); //EOI

			if (typeof module === 'undefined') return new Uint8Array(byteout);
      return Buffer.from(byteout);

			var jpegDataUri = 'data:image/jpeg;base64,' + btoa(byteout.join(''));
			
			byteout = [];
			
			// benchmarking
			var duration = new Date().getTime() - time_start;
    		//console.log('Encoding time: '+ duration + 'ms');
    		//
			
			return jpegDataUri			
	}
	
	function setQuality(quality){
		if (quality <= 0) {
			quality = 1;
		}
		if (quality > 100) {
			quality = 100;
		}
		
		if(currentQuality == quality) return // don't recalc if unchanged
		
		var sf = 0;
		if (quality < 50) {
			sf = Math.floor(5000 / quality);
		} else {
			sf = Math.floor(200 - quality*2);
		}
		
		initQuantTables(sf);
		currentQuality = quality;
		//console.log('Quality set to: '+quality +'%');
	}
	
	function init(){
		var time_start = new Date().getTime();
		if(!quality) quality = 50;
		// Create tables
		initCharLookupTable()
		initHuffmanTbl();
		initCategoryNumber();
		initRGBYUVTable();
		
		setQuality(quality);
		var duration = new Date().getTime() - time_start;
    	//console.log('Initialization '+ duration + 'ms');
	}
	
	init();
	
};

if (typeof module !== 'undefined') {
	module.exports = encode;
} else if (typeof window !== 'undefined') {
	window['jpeg-js'] = window['jpeg-js'] || {};
	window['jpeg-js'].encode = encode;
}

function encode(imgData, qu) {
  if (typeof qu === 'undefined') qu = 50;
  var encoder = new JPEGEncoder(qu);
	var data = encoder.encode(imgData, qu);
  return {
    data: data,
    width: imgData.width,
    height: imgData.height,
  };
}

// helper function to get the imageData of an existing image on the current page.
function getImageDataFromImage(idOrElement){
	var theImg = (typeof(idOrElement)=='string')? document.getElementById(idOrElement):idOrElement;
	var cvs = document.createElement('canvas');
	cvs.width = theImg.width;
	cvs.height = theImg.height;
	var ctx = cvs.getContext("2d");
	ctx.drawImage(theImg,0,0);
	
	return (ctx.getImageData(0, 0, cvs.width, cvs.height));
}

  return window['jpeg-js'];
})();

var IMGFP = (function () {
  function u8(bytes) { const u = new Uint8Array(bytes.length); for (let i = 0; i < bytes.length; i++) u[i] = bytes[i] & 255; return u; }
  function isJpeg(bytes) { return bytes.length > 3 && (bytes[0] & 255) === 0xFF && (bytes[1] & 255) === 0xD8; }
  // average grey (or colour) of each cell of a W×H grid over the image
  // reg = the part of the picture to use, as fractions { x0, y0, x1, y1 } (default: all of it)
  function grid(img, W, H, rgb, reg) {
    reg = reg || { x0: 0, y0: 0, x1: 1, y1: 1 };
    const X0 = Math.floor(reg.x0 * img.width), X1 = Math.ceil(reg.x1 * img.width), Y0 = Math.floor(reg.y0 * img.height), Y1 = Math.ceil(reg.y1 * img.height);
    const RW = X1 - X0, RH = Y1 - Y0;
    const ch = img.data.length / (img.width * img.height), out = new Float64Array(W * H * (rgb ? 3 : 1)), cnt = new Float64Array(W * H);
    const sx = Math.max(1, Math.floor(RW / (W * 8))), sy = Math.max(1, Math.floor(RH / (H * 8)));   // skip pixels on big photos (speed)
    for (let y = Y0; y < Y1; y += sy) {
      const gy = Math.min(H - 1, Math.floor((y - Y0) * H / RH));
      for (let x = X0; x < X1; x += sx) {
        const gx = Math.min(W - 1, Math.floor((x - X0) * W / RW)), i = (y * img.width + x) * ch, c = gy * W + gx;
        const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
        if (rgb) { out[c * 3] += r; out[c * 3 + 1] += g; out[c * 3 + 2] += b; } else out[c] += 0.299 * r + 0.587 * g + 0.114 * b;
        cnt[c]++;
      }
    }
    for (let c = 0; c < W * H; c++) { const n = cnt[c] || 1; if (rgb) { out[c * 3] /= n; out[c * 3 + 1] /= n; out[c * 3 + 2] /= n; } else out[c] /= n; }
    return out;
  }
  // difference hash: 8 rows × 8 "is the next cell brighter?" = 64 bits = 16 hex characters
  function dhash(img, reg) {
    const g = grid(img, 9, 8, false, reg); let hex = '';
    // a nearly plain area (white page with a little text, one flat colour) says nothing about the picture → no fingerprint
    let lo = 255, hi = 0; for (let i = 0; i < g.length; i++) { lo = Math.min(lo, g[i]); hi = Math.max(hi, g[i]); }
    if (hi - lo < 24) return '';
    let ones = 0;
    for (let y = 0; y < 8; y++) { let v = 0; for (let x = 0; x < 8; x++) { const b = g[y * 9 + x] < g[y * 9 + x + 1] ? 1 : 0; ones += b; v = (v << 1) | b; } hex += ('0' + v.toString(16)).slice(-2); }
    return ones <= 8 || ones >= 56 ? '' : hex;   // almost all the same way = a plain gradient, not a picture
  }
  function previewBytes(img, max) {
    const k = Math.min(1, max / Math.max(img.width, img.height)), W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k));
    const g = grid(img, W, H, true), data = new Uint8Array(W * H * 4);
    for (let c = 0; c < W * H; c++) { data[c * 4] = g[c * 3]; data[c * 4 + 1] = g[c * 3 + 1]; data[c * 4 + 2] = g[c * 3 + 2]; data[c * 4 + 3] = 255; }
    const out = JPEGLIB.encode({ data: data, width: W, height: H }, 70).data, signed = new Array(out.length);
    for (let i = 0; i < out.length; i++) signed[i] = out[i] > 127 ? out[i] - 256 : out[i];
    return signed;
  }
  // bytes of a JPEG → { fp, preview (bytes) } – null for other formats or a broken file
  function make(bytes, noPreview) {
    if (!isJpeg(bytes)) return null;
    let img; try { img = JPEGLIB.decode(u8(bytes), { useTArray: true, formatAsRGBA: false, maxResolutionInMP: 40, maxMemoryUsageInMB: 300 }); } catch (e) { return null; }
    if (!img || !img.width || !img.height) return null;
    // several fingerprints, so a cropped post still matches: the whole picture, a slightly trimmed one, the 4:5 and the
    // square middle part (Instagram shapes), and – for a meme with a caption band on top or bottom – the parts below / above it
    const ar = img.width / img.height, fit = t => t < ar ? { x0: (1 - t / ar) / 2, y0: 0, x1: 1 - (1 - t / ar) / 2, y1: 1 } : { x0: 0, y0: (1 - ar / t) / 2, x1: 1, y1: 1 - (1 - ar / t) / 2 };
    const regs = [null, { x0: .04, y0: .04, x1: .96, y1: .96 }, fit(0.8), fit(1), { x0: 0, y0: .2, x1: 1, y1: 1 }, { x0: 0, y0: .25, x1: 1, y1: 1 }, { x0: 0, y0: .3, x1: 1, y1: 1 }, { x0: 0, y0: 0, x1: 1, y1: .8 }];
    const fps = []; regs.forEach(r => { const f = dhash(img, r); if (f && fps.indexOf(f) < 0) fps.push(f); });
    return { fp: fps.join(' '), preview: noPreview ? null : previewBytes(img, 200) };
  }
  function distance(a, b) {
    if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
    let d = 0; for (let i = 0; i < 16; i += 2) { let x = parseInt(a.substr(i, 2), 16) ^ parseInt(b.substr(i, 2), 16); while (x) { d += x & 1; x >>= 1; } }
    return d;
  }
  // same creative: any photo of the request within 10 of 64 bits of any image of the post
  function same(reqFps, postFps) {
    const split = l => [].concat.apply([], (l || []).map(x => String(x || '').split(/\s+/))).filter(x => x.length === 16);
    const A = split(reqFps), B = split(postFps);
    return A.some(a => B.some(b => distance(a, b) <= 8));
  }
  return { make: make, distance: distance, same: same };
})();

const MEDIA_TAB = 'Media text';
const MEDIA_HEADERS = ['Source', 'Message key', 'Time (IST)', 'Sent by', 'File name', 'Final creative', 'Text read', 'Drive link', 'Read at', 'Image fingerprint'];
const NO_TEXT = '–';   // "Text read" for a photo that was read and has no text (so it is not read again)
const MEDIA_PER_RUN = 3;    // new links read with OCR per run (each takes ~1 min); the rest continue in the next run

var MEDIA = (function () {
  function tok() { return ScriptApp.getOAuthToken(); }
  function api(method, url, payload, contentType) {
    const o = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok() } };
    if (payload !== undefined) { o.payload = payload; if (contentType) o.contentType = contentType; }
    const r = UrlFetchApp.fetch(url, o);
    if (r.getResponseCode() >= 300) throw new Error('Drive ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 160));
    return r;
  }
  function folder(path) {                       // "Campaign bot media/WhatsApp/<group>" → folder id (made once, then remembered)
    const p = PropertiesService.getScriptProperties(), key = 'MEDIA_DIR_' + Utilities.base64EncodeWebSafe(path).slice(0, 80);
    const hit = p.getProperty(key); if (hit) return hit;
    let parent = 'root', id = '';
    path.split('/').forEach(name => {
      const q = "name = '" + name.replace(/'/g, "\\'") + "' and mimeType = 'application/vnd.google-apps.folder' and '" + parent + "' in parents and trashed = false";
      const f = JSON.parse(api('get', 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(id)').getContentText()).files || [];
      id = f.length ? f[0].id : JSON.parse(api('post', 'https://www.googleapis.com/drive/v3/files?fields=id', JSON.stringify({ name: name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }), 'application/json').getContentText()).id;
      parent = id;
    });
    p.setProperty(key, id);
    return id;
  }
  function upload(blob, name, dir, tag) {
    const meta = { name: name, parents: [dir], appProperties: { campaignbot: tag || '1' } }, bd = 'mediab' + Date.now();
    const body = Utilities.newBlob('--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\nContent-Type: ' + (blob.getContentType() || 'application/octet-stream') + '\r\n\r\n').getBytes()
      .concat(blob.getBytes()).concat(Utilities.newBlob('\r\n--' + bd + '--').getBytes());
    return JSON.parse(api('post', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', body, 'multipart/related; boundary=' + bd).getContentText());
  }
  function find(name, dir) {
    const q = "name = '" + String(name).replace(/'/g, "\\'") + "' and '" + dir + "' in parents and trashed = false";
    const f = JSON.parse(api('get', 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(id,webViewLink,mimeType,thumbnailLink)').getContentText()).files || [];
    return f[0] || null;
  }
  // text in an image (or a video's thumbnail) kept in Drive: copy it as a Google Doc with OCR, read the text, delete the copy
  function ocrFile(id, mime) {
    if (/video/i.test(mime || '')) {
      const f = JSON.parse(api('get', 'https://www.googleapis.com/drive/v3/files/' + id + '?fields=thumbnailLink').getContentText());
      if (!f.thumbnailLink) return '';
      const thumb = UrlFetchApp.fetch(f.thumbnailLink.replace(/=s\d+$/, '=s1000'), { headers: { Authorization: 'Bearer ' + tok() }, muteHttpExceptions: true });
      if (thumb.getResponseCode() !== 200) return '';
      const t = upload(thumb.getBlob().setName('thumb.jpg'), 'thumb-' + id + '.jpg', folder('Campaign bot media/tmp'));
      id = t.id;
    }
    const doc = JSON.parse(api('post', 'https://www.googleapis.com/drive/v3/files/' + id + '/copy?ocrLanguage=hi&fields=id', JSON.stringify({ mimeType: 'application/vnd.google-apps.document', parents: [folder('Campaign bot media/tmp')] }), 'application/json').getContentText());
    const text = api('get', 'https://www.googleapis.com/drive/v3/files/' + doc.id + '/export?mimeType=text/plain').getContentText();
    try { api('delete', 'https://www.googleapis.com/drive/v3/files/' + doc.id); } catch (e) {}
    return String(text || '').replace(/\uFEFF/g, '').replace(/\s+/g, ' ').trim().slice(0, 3000);
  }
  function ocrBlob(blob, name, dir) { const f = upload(blob, name, dir); return { text: ocrFile(f.id, blob.getContentType()), link: f.webViewLink || '' }; }
  function mimeOf(name) { const e = String(name).toLowerCase().split('.').pop(); return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', pdf: 'application/pdf' }[e] || 'application/octet-stream'; }
  // a photo (or PDF): read its text, make its fingerprint and a small preview (kept), and do not keep the full photo
  function processImage(blob, name, dir) {
    const out = { text: '', link: '', fp: '' };
    blob = blob.setContentType(mimeOf(name)).setName(name);
    try {
      const r = IMGFP.make(blob.getBytes());
      if (r) {
        out.fp = r.fp;
        const pn = 'preview-' + String(name).replace(/\.\w+$/, '') + '.jpg';
        out.link = upload(Utilities.newBlob(r.preview, 'image/jpeg', pn), pn, dir, 'keep').webViewLink || '';
      }
    } catch (e) { problem_('fingerprint ' + name, e); }
    const tmp = upload(blob, name, folder('Campaign bot media/tmp'));
    try { out.text = ocrFile(tmp.id, blob.getContentType()); } finally { try { api('delete', 'https://www.googleapis.com/drive/v3/files/' + tmp.id); } catch (e) {} }
    return out;
  }
  // every slide image (a video's cover) saved at the first lookup, so OCR never needs a second Instagram call
  function saveImages(code, info) {
    const sl = (info && info.media && info.media.slides) || [];
    if (!sl.length) return 0;
    const dir = folder('Campaign bot media/Posts');
    let n = 0;
    sl.slice(0, 20).forEach((x, i) => {
      if (!x.img || !timeLeft()) return;
      try { const r = UrlFetchApp.fetch(x.img, { muteHttpExceptions: true }); if (r.getResponseCode() === 200) { upload(r.getBlob(), code + '-' + (i + 1) + '.jpg', dir); n++; } } catch (e) { problem_('save a picture of a post', e); }
    });
    return n;
  }
  function savedImages(code) {
    const dir = folder('Campaign bot media/Posts');
    const q = "name contains '" + code + "-' and '" + dir + "' in parents and trashed = false";
    const f = JSON.parse(api('get', 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(id,name,mimeType)&pageSize=1000').getContentText()).files || [], seen = {};
    // each picture once: some links have hundreds of copies from 25 to 28 Dec 2026 (looked up again and again)
    return f.filter(x => x.name.indexOf(code + '-') === 0 && !seen[x.name] && (seen[x.name] = 1)).sort((a, b) => parseInt(a.name.slice(code.length + 1)) - parseInt(b.name.slice(code.length + 1)));
  }
  function listPosts(token) {
    const q = "'" + folder('Campaign bot media/Posts') + "' in parents and trashed = false";
    return JSON.parse(api('get', 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=nextPageToken,files(name,createdTime)&pageSize=1000' + (token ? '&pageToken=' + encodeURIComponent(token) : '')).getContentText());
  }
  // delete our saved images older than 30 days (only files this bot made – tagged campaignbot=1)
  function cleanup() {
    const cut = new Date(Date.now() - 30 * 86400000).toISOString();   // 20-day look-back + 10 days spare
    const q = "appProperties has { key='campaignbot' and value='1' } and createdTime < '" + cut + "' and trashed = false";
    const f = JSON.parse(api('get', 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(id)&pageSize=200').getContentText()).files || [];
    f.forEach(x => { try { api('delete', 'https://www.googleapis.com/drive/v3/files/' + x.id); } catch (e) {} });
    return f.length;
  }

  function tab() {
    const ss = book_();
    let sh = ss.getSheetByName(MEDIA_TAB);
    if (!sh) { sh = ss.insertSheet(MEDIA_TAB); sh.setFrozenRows(1); sh.getRange(1, 1, 1, MEDIA_HEADERS.length).setValues([MEDIA_HEADERS]); }
    else if (sh.getRange(1, MEDIA_HEADERS.length).getValue() !== MEDIA_HEADERS[MEDIA_HEADERS.length - 1]) sh.getRange(1, MEDIA_HEADERS.length).setValue(MEDIA_HEADERS[MEDIA_HEADERS.length - 1]);
    return sh;
  }
  function known() {                             // message key|file name → row already read
    const sh = tab(), n = sh.getLastRow(), m = {};
    if (n > 1) sh.getRange(2, 1, n - 1, MEDIA_HEADERS.length).getValues().forEach((r, i) => { m[r[1] + '|' + r[4]] = { r: r, row: i + 2 }; });
    return m;
  }
  function stamp() { return "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a'); }

  // WhatsApp zip "with media": keep the window's files in Drive (text is read later, only when needed)
  // No limit on how many: every file of the window is listed in the Media text tab first (Drive link empty = still to
  // copy), then copied – here for an export read in one piece, and for a Drive export in the next runs, a minute apart.
  function saveWhatsAppMedia(group, blobs, byName, src) {
    blobs = blobs.filter(b => !/^STK-/i.test(b.getName()));   // WhatsApp stickers – never campaign content
    if (!blobs.length) return { total: 0, left: 0 };
    const sh = tab(), have = known(), add = [];
    // the same photo from another phone has another file name (each phone numbers its own files) → match by message, not name
    const haveMsg = {}; Object.keys(have).forEach(k => { haveMsg[k.split('|').slice(0, -1).join('|')] = 1; });
    blobs.forEach(b => {
      const m = byName[b.getName()], key = WA.keyOf(m);
      if (have[key + '|' + b.getName()] || haveMsg[key]) return;
      add.push(['WhatsApp: ' + group, key, "'" + WA.fmt(m.t), m.from, b.getName(), '', '', '', '', '']);
    });
    add.forEach(a => { while (a.length < MEDIA_HEADERS.length) a.push(''); });   // always as many cells as the table has columns
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, MEDIA_HEADERS.length).setValues(add);
    if (src && src.hid && isCancelled_(src.hid)) return { total: blobs.length, left: 0 };   // stopped: no photos
    if (src && src.driveId) {     // big export in Drive: copy in the next runs (the chat reading is not slowed down)
      const p = PropertiesService.getScriptProperties(), todo = JSON.parse(p.getProperty('WA_MEDIA_TODO') || '{}');
      const hid = src.hid || (todo[group] && todo[group].hid) || addHistory({ kind: 'WhatsApp', what: group, from: '', to: '', state: 'running', pct: 50 });
      const srcs = ((todo[group] && (todo[group].srcs || (todo[group].driveId ? [{ driveId: todo[group].driveId, size: todo[group].size }] : []))) || []).filter(x => x.driveId !== src.driveId);
      srcs.push({ driveId: src.driveId, size: src.size });
      todo[group] = { srcs: srcs, hid: hid };
      p.setProperty('WA_MEDIA_TODO', JSON.stringify(todo));
      if (!ScriptApp.getProjectTriggers().some(t => /^runWaMedia/.test(t.getHandlerFunction()))) ScriptApp.newTrigger('runWaMedia').timeBased().after(10 * 1000).create();
      return { total: blobs.length, left: blobs.length };
    }
    const byN = {}; blobs.forEach(b => { byN[b.getName()] = b; });
    const r = copyPending(group, name => byN[name] || null);
    return { total: blobs.length, left: r.left };
  }
  // copy the listed files of a group that have no Drive link yet; getBlob(name) → the file, or null if it is not there
  // write a row's result only if that row is still the same file (rows can move: deleted, sorted…); else find it again
  function writeRow(sh, i, r, vals) {
    const cur = sh.getRange(i + 2, 1, 1, 5).getValues()[0];
    let row = i + 2;
    if (cur[0] !== r[0] || cur[1] !== r[1] || cur[4] !== r[4]) {
      const n = sh.getLastRow(); row = 0;
      if (n > 1) sh.getRange(2, 1, n - 1, 5).getValues().some((x, j) => { if (x[0] === r[0] && x[1] === r[1] && x[4] === r[4]) { row = j + 2; return true; } return false; });
      if (!row) return false;   // the row is gone (e.g. the group was cleared) – nothing written
    }
    sh.getRange(row, 7, 1, 4).setValues([vals]);
    return true;
  }
  // slice { i, n }: only this run's share of the group's files (several runs work at the same time)
  function copyPending(group, getBlob, tooBig, onProgress, slice) {
    const dir = folder('Campaign bot media/WhatsApp/' + group.replace(/[\/\\]/g, '-')), sh = tab(), n = sh.getLastRow();
    if (n < 2) return { done: 0, left: 0, total: 0 };
    const rows = sh.getRange(2, 1, n - 1, MEDIA_HEADERS.length).getValues();
    let done = 0, left = 0, total = 0, j = -1;
    rows.forEach((r, i) => {
      if (r[0] !== 'WhatsApp: ' + group) return;
      j++;
      if (slice && j % slice.n !== slice.i) return;
      total++;
      if (r[7]) return;
      if (!timeLeft() || (slice && slice.stop && slice.stop())) { left++; return; }
      let link = '', text = r[6], fp = r[9] || '';
      const isVideo = /\.(mp4|mov|3gp|m4v|webm)$/i.test(r[4]);
      // (24 Dec) stickers are skipped and videos are not copied – copying videos was most of the time; a video stays in
      // the export zip in Drive (kept 45 days) if it is ever needed
      if (/^STK-/i.test(r[4]) || isVideo) {
        writeRow(sh, i, r, [r[6] || '', /^STK-/i.test(r[4]) ? 'sticker – skipped' : 'video – not copied (in the export zip)', stamp(), r[9] || '']); done++;
        return;
      }
      try {
        const old = find(r[4], dir);
        if (old) link = old.webViewLink || 'saved';
        else if (tooBig && tooBig(r[4])) link = 'not copied – bigger than 45 MB (Google limit)';
        else {
          const b = getBlob(r[4]);
          if (!b) link = 'not in this export';
          else if (isVideo) link = upload(b.setName(r[4]), r[4], dir).webViewLink || 'saved';   // video: kept 30 days (its cover is read when needed)
          else { const x = processImage(b, r[4], dir); text = x.text || NO_TEXT; fp = x.fp; link = x.link || 'text read – photo not kept'; }
        }
      } catch (e) {
        // Google said "too busy" or similar: try again in a later run (3 tries), then give up on this file
        const tries = (/^try (\d)/.exec(String(r[8])) || [0, 0])[1] * 1 + 1;
        if (tries < 3) { writeRow(sh, i, r, [r[6], '', 'try ' + tries + ' – ' + String(e.message || e).slice(0, 40), r[9] || '']); left++; return; }
        link = 'could not copy (' + String(e.message || e).slice(0, 60) + ')';
      }
      writeRow(sh, i, r, [text, link, text !== r[6] ? stamp() : r[8], fp]); done++;
      if (onProgress && done % 3 === 0) try { onProgress(done); } catch (e) {}   // the website's % moves while copying
    });
    return { done: done, left: left, total: total };
  }
  // next run of the copying for one group (Drive export read in pieces – only the files needed are taken out)
  function continueWhatsApp(group, srcs, onProgress, slice) {
    const by = {};   // file name → its place in one of the group's exports (only the contents lists are read here)
    srcs.forEach(x => { try { const z = ZIPR.open(ZIPR.driveRange(x.driveId), x.size); z.entries.forEach(en => { by[en.name.split('/').pop()] = { z: z, en: en }; }); } catch (e) { throw new Error('the WhatsApp export could not be opened, tried again: ' + (e.message || e)); } });
    return copyPending(group, name => by[name] ? by[name].z.extract(by[name].en) : null, name => by[name] && by[name].en.comp >= 45e6, onProgress, slice);
  }

  // Which messages of a Slack request carry its media: its own messages (all of a 2-minute batch) + files in its thread that
  // the same person sent, or that were approved within 6 hours ("approved", "gtg", "take this live" …) = the final creative.
  const APPROVED = /\b(approved|gtg|good to go|take (this|it) live|go ahead|works|go live)\b/i;
  const IMG_EXT = /\.(jpe?g|png|webp|gif|heic|heif|mp4|mov|m4v|webm)\b/i;
  function wanted(o) {
    const out = {}, k = String(o.key || '').split('|'), idx = threadIndex();
    (o.msgs && o.msgs.length ? o.msgs : [k[0] + '|' + k[1]]).forEach(id => {
      const own = SLACK_ROWS_BY_TS[id]; if (!own) return;
      if (IMG_EXT.test(own[8])) out[id] = false;
      const th = k[0] + '|' + (String(own[9] || '').replace(/^'/, '') || id.split('|')[1]), list = idx[th] || [];
      list.forEach((r, i) => {
        if (r[10] !== 'Yes' || !IMG_EXT.test(r[8]) || r[0] === id) return;
        const t = Number(String(r[0]).split('|')[1]);
        const ok = list.slice(i + 1).some(x => Number(String(x[0]).split('|')[1]) - t <= 6 * 3600 && APPROVED.test(x[5]));
        if (ok) out[r[0]] = true; else if (r[4] === o.from && String(own[10]) !== 'Yes') out[r[0]] = out[r[0]] || false;
      });
    });
    return out;     // message key → is it the approved creative?
  }
  function threadIndex() {
    if (threadIndex.of === SLACK_ROWS_BY_TS) return threadIndex.idx;
    const idx = {};
    Object.keys(SLACK_ROWS_BY_TS).forEach(id => { const r = SLACK_ROWS_BY_TS[id], k = id.split('|'); if (k.length > 2) return;
      const th = k[0] + '|' + (String(r[9] || '').replace(/^'/, '') || k[1]); (idx[th] = idx[th] || []).push(r); });
    Object.keys(idx).forEach(t => idx[t].sort((a, b) => (Number(String(a[0]).split('|')[1]) - Number(String(b[0]).split('|')[1]))));
    threadIndex.of = SLACK_ROWS_BY_TS; threadIndex.idx = idx; return idx;
  }
  // rows of the Media text tab by message; a message is done when it has rows and none of them is waiting for another try
  function byMessage(have) {
    const m = {};
    Object.keys(have).forEach(k => { const r = have[k].r, x = m[r[1]] = m[r[1]] || { rows: [], done: true }; x.rows.push(r); if (!r[6] && /^try /.test(String(r[8]))) x.done = false; });
    return m;
  }
  // text already read for a request (nothing is read here): used by the caption check, free
  function savedText(o, have) {
    if (o.source !== 'Slack') return '';
    const m = byMessage.of === have ? byMessage.idx : (byMessage.of = have, byMessage.idx = byMessage(have));
    return Object.keys(wanted(o)).map(id => (m[id] ? m[id].rows : []).map(r => r[6] === NO_TEXT ? '' : r[6]).join(' ')).join(' ').trim();
  }
  // Every photo / video cover sent with a Slack request is read in the next tracker run, link or no link (user, 24 Dec).
  // Newest first; open requests of the last 20 days, others of the last 3 days. At most 8 messages or 100 seconds a run.
  function readNew(all) {
    const now = Date.now() / 1000, t0 = Date.now(), have = known(), m = byMessage(have), sh = tab(), cache = CacheService.getScriptCache();
    let read = 0, left = 0;
    all.filter(o => o.source === 'Slack' && o.request && now - o.requestTs <= (o.live || o.status !== 'Pending' ? 3 : LOOKBACK_DAYS) * 86400)
      .sort((a, b) => b.requestTs - a.requestTs).forEach(o => {
        const want = wanted(o), todo = Object.keys(want).filter(id => !(m[id] && m[id].done) && !cache.get('MEDIA_FAIL_' + id));
        if (!todo.length) return;
        if (read >= 8 || Date.now() - t0 > 100 * 1000 || !timeLeft()) { left += todo.length; return; }
        try { requestText(o, have, sh, []); } catch (e) { problem_('read media ' + o.key, e); }
        const after = byMessage(have);
        todo.forEach(id => { if (after[id] && after[id].done) m[id] = after[id]; else if (!after[id] && timeLeft()) cache.put('MEDIA_FAIL_' + id, '1', 21600); else left++; });   // could not be opened: again in 6 hours
        read += todo.length;
      });
    return { read: read, left: left };
  }

  // the images of a Slack request, with their addresses (asked from Slack only for messages not read yet)
  function slackImages(o, have) {
    const want = wanted(o), m = byMessage(have || {}), out = [], byThread = {};
    Object.keys(want).forEach(id => {
      if (m[id] && m[id].done) { m[id].rows.forEach(r => out.push({ row: { r: r }, name: r[4], key: id, final: want[id] })); return; }
      const r = SLACK_ROWS_BY_TS[id], k = id.split('|'), th = (r && String(r[9] || '').replace(/^'/, '')) || k[1];
      (byThread[k[0] + '|' + th] = byThread[k[0] + '|' + th] || []).push(id);
    });
    Object.keys(byThread).forEach(t => {
      const k = t.split('|'); let msgs = [];
      try { msgs = slack('conversations.replies', { channel: k[0], ts: k[1], limit: 200 }).messages || []; } catch (e) { return; }
      msgs.forEach(x => {
        const id = k[0] + '|' + x.ts; if (byThread[t].indexOf(id) < 0) return;
        const by = (SLACK_ROWS_BY_TS[id] || [])[4] || '', files = (x.files || []).filter(f => /^(image|video)\//.test(f.mimetype || ''));
        files.slice(0, 10).forEach((f, i) => {
          const video = /^video\//.test(f.mimetype), same = files.slice(0, i).some(y => y.name === f.name);   // two files called image.png in one message
          out.push({ url: (video && f.thumb_video) || f.url_private_download || f.url_private, cover: !!(video && f.thumb_video), name: (same ? (i + 1) + '-' : '') + (f.name || f.id), mime: f.mimetype, by: by, ts: x.ts, final: want[id], key: id });
        });
        if (!files.length) out.push({ none: true, name: 'no picture', by: by, key: id, ts: x.ts });
      });
    });
    return out.slice(0, 20);
  }
  function waImages(o, have) {
    const names = waMediaNames(o.text);
    if (!names.length || !o.group) return [];
    const dir = folder('Campaign bot media/WhatsApp/' + String(o.group).replace(/[\/\\]/g, '-'));
    const src = 'WhatsApp: ' + o.group, byName = {};
    Object.keys(have || {}).forEach(k => { const h = have[k]; if (h.r[0] === src) byName[h.r[4]] = h; });
    return names.slice(0, 6).map(n => {
      if (byName[n] && byName[n].r[6]) return { row: byName[n], name: n, final: true, key: byName[n].r[1] };
      const f = find(n, dir); return f ? { drive: f, name: n, mime: f.mimeType, final: true, key: o.key } : null;
    }).filter(Boolean);
  }
  // text of a request's media (read once, then taken from the Media text tab)
  // fpsOut (optional array): the request photos' fingerprints are added to it
  function requestText(o, have, sh, fpsOut, textsOut) {
    const imgs = o.source === 'WhatsApp' ? waImages(o, have) : slackImages(o, have);
    let txt = '', lastKey = '';
    const clean = t => t === NO_TEXT ? '' : String(t || '');
    imgs.forEach(im => {
      if (!timeLeft() && im.key !== lastKey) return;   // no time left: no new message is started (one that was started is finished, else its other pictures would be lost)
      lastKey = im.key;
      const k = im.key + '|' + im.name, hit = im.row || have[k];
      if (hit && hit.r[6]) { txt += ' ' + clean(hit.r[6]); if (textsOut && clean(hit.r[6])) textsOut.push(clean(hit.r[6])); if (fpsOut && hit.r[9]) fpsOut.push(hit.r[9]); return; }
      let r = { text: '', link: '', fp: '' };
      if (im.drive) {   // a video (or a photo saved before 24 Dec): read from its copy in Drive
        r = { text: ocrFile(im.drive.id, im.mime), link: im.drive.webViewLink || '', fp: '' };
        if (/^image\//.test(im.mime || '')) try { const x = IMGFP.make(api('get', 'https://www.googleapis.com/drive/v3/files/' + im.drive.id + '?alt=media').getBlob().getBytes(), true); if (x) r.fp = x.fp; } catch (e) {}
      } else if (im.none) { r.link = 'no picture in this message';
      } else try {
        const dl = UrlFetchApp.fetch(im.url, { headers: { Authorization: 'Bearer ' + CONFIG.SLACK_BOT_TOKEN }, muteHttpExceptions: true });
        if (dl.getResponseCode() !== 200) throw new Error('Slack file ' + dl.getResponseCode());
        if (im.cover) r = processImage(dl.getBlob(), im.name.replace(/\.\w+$/, '') + '-cover.jpg', folder('Campaign bot media/Slack'));   // a video: its cover, straight from Slack
        else if (/^video\//.test(im.mime || '')) { const f = upload(dl.getBlob().setName(im.name), im.name, folder('Campaign bot media/Slack')); r = { text: ocrFile(f.id, im.mime), link: f.webViewLink || '', fp: '' }; }
        else r = processImage(dl.getBlob(), im.name, folder('Campaign bot media/Slack'));
      } catch (e) {      // busy or not opening: 3 tries, then marked as not readable
        const n = (hit && /^try (\d)/.exec(String(hit.r[8])) || [0, 0])[1] * 1 + 1;
        if (n < 3) r.wait = 'try ' + n + ' – ' + String(e.message || e).slice(0, 60); else r.link = 'could not read (' + String(e.message || e).slice(0, 60) + ')';
      }
      const line = [o.source === 'WhatsApp' ? 'WhatsApp: ' + o.group : 'Slack', im.key, "'" + (im.ts ? Utilities.formatDate(new Date(Number(im.ts) * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a') : o.request || ''), im.by || o.from || '', im.name, im.final ? 'yes' : '', r.wait ? '' : r.text || NO_TEXT, r.link, r.wait || stamp(), r.fp || ''];
      if (have[k] && have[k].row) { line[7] = line[7] || have[k].r[7]; sh.getRange(have[k].row, 1, 1, MEDIA_HEADERS.length).setValues([line]); have[k].r = line; }
      else { sh.appendRow(line); have[k] = { r: line, row: sh.getLastRow() }; }
      txt += ' ' + r.text; if (textsOut && r.text) textsOut.push(r.text);
      if (fpsOut && r.fp) fpsOut.push(r.fp);
    });
    return txt;
  }
  // fingerprints of the live post's saved images (made once, kept in IG cache column N)
  function postFps(code) {
    const c = igCache(), ci = c.map[code];
    if (ci && ci.fps) return [ci.fps];
    const out = [];
    try { savedImages(code).slice(0, 10).forEach(f => { if (!timeLeft()) return; try { const x = IMGFP.make(api('get', 'https://www.googleapis.com/drive/v3/files/' + f.id + '?alt=media').getBlob().getBytes(), true); if (x && x.fp) out.push(x.fp); } catch (e) {} }); } catch (e) {}
    if (ci && ci.row && out.length) try { c.sh.getRange(ci.row, 14).setValue(out.join(' ')); } catch (e) {}
    return out;
  }
  // text of the live post: caption + each slide's caption + the text on every slide (fresh lookup: image links expire)
  function postText(code, url, savedOnly) {
    // read before → the text is in IG cache
    try { const ci = igCache().map[code]; if (ci && ci.textRead) return { text: [ci.caption, ci.slideCaps, ci.slideText].join(' '), caption: ci.caption, slides: ci.slideText }; } catch (e) {}
    // saved at the first lookup → read those (no Instagram call); caption + slide captions from IG cache
    try {
      const saved = savedImages(code);
      if (saved.length) {
        const c0 = igCache(), ci = c0.map[code] || {};
        const slideText = []; let cut = false;
        saved.forEach((f, i) => { if (!timeLeft()) { cut = true; return; } try { const t = ocrFile(f.id, f.mimeType); if (t) slideText.push('slide ' + (i + 1) + ': ' + t); } catch (e) {} });
        if (cut && savedOnly) return { text: '', caption: '', cut: true };
        if (ci.row && !cut) try { c0.sh.getRange(ci.row, 13).setValue(slideText.join(' | ').slice(0, 20000) || NO_TEXT); } catch (e) { problem_('save the text of a post', e); }
        return { text: [ci.caption || '', ci.slideCaps || '', slideText.join(' ')].join(' '), caption: ci.caption || '', slides: slideText.join(' ') };
      }
    } catch (e) { if (savedOnly) return { text: '', caption: '', cut: true }; }
    if (savedOnly) return { text: '', caption: '', none: true };
    const info = igLookup(url);
    if (!info || !info.media) return { text: '', caption: '', unread: !info };   // unread: not asked at all (API paused or daily limit)
    const sl = info.media.slides || [];
    const slideCaps = sl.map((x, i) => x.caption ? 'slide ' + (i + 1) + ': ' + x.caption : '').filter(String).join(' | ');
    const slideText = [];
    // saved before the pictures are read: whatever goes wrong after this, the link is never looked up a second time
    let c = igCache(); if (!(c.map[code] && c.map[code].row)) { saveIgRow_(c.sh, cacheRow10(code, info)); c = igCache(); }
    const row = c.map[code] && c.map[code].row, keep = t => { if (row) c.sh.getRange(row, 10, 1, 4).setValues([[String(info.media.caption || '').slice(0, 2000), sl.length, slideCaps.slice(0, 4000), t.slice(0, 20000) || NO_TEXT]]); };
    keep('');
    const dir = folder('Campaign bot media/Posts');
    sl.slice(0, 20).forEach((x, i) => {
      if (!x.img || !timeLeft()) return;              // stop before Google's 6-minute limit
      try {
        const r = UrlFetchApp.fetch(x.img, { muteHttpExceptions: true });
        if (r.getResponseCode() !== 200) return;
        const t = ocrBlob(r.getBlob().setName(code + '-' + (i + 1) + '.jpg'), code + '-' + (i + 1) + '.jpg', dir).text;
        if (t || x.alt) slideText.push('slide ' + (i + 1) + ': ' + (t || '') + (x.alt ? ' [' + x.alt + ']' : ''));
      } catch (e) { problem_('read the text on a slide', e); }
    });
    try {
      if (slideText.length) keep(slideText.join(' | '));
    } catch (e) { problem_('save the text of a post', e); }
    return { text: [info.media.caption, slideCaps, slideText.join(' ')].join(' '), caption: info.media.caption || '', slides: slideText.join(' ') };
  }
  return { saveWhatsAppMedia: saveWhatsAppMedia, continueWhatsApp: continueWhatsApp, postFps: postFps, requestText: requestText, readNew: readNew, savedText: savedText, postText: postText, known: known, tab: tab, saveImages: saveImages, listPosts: listPosts, cleanup: cleanup };
})();

let SLACK_ROWS_BY_TS = {};
let MEDIA_LEFT = 0;   // links still waiting for the OCR check (continue next run)
let NEW_MEDIA_LEFT = 0;   // request pictures not read yet (continue a minute later)
let DOUBT_LEFT = 0;   // … of these, the links we are not 100% sure about: these are read first, a minute later
const MEDIA_STOP = /^(this|that|with|from|have|will|your|page|post|reel|story|live|link|please|take|campaign|brief|caption|slide|meme|dump|wldd|india|indian|memes|just|like|when|what|they|them|their|there|then|than|into|only|also|more|most|some|very|been|were|being|about|after|before|today|tomorrow|https|http|instagram|www|com)$/;
function mediaTokens(t) {
  const s = String(t || '').toLowerCase();
  const tags = (s.match(/#[a-z0-9_]{3,}/g) || []);
  const words = s.replace(/https?:\/\/\S+/g, ' ').replace(/#[a-z0-9_]+/g, ' ').split(/[^a-z0-9\u0900-\u097F]+/).filter(w => w.length >= 4 && !MEDIA_STOP.test(w));
  return { tags: Array.from(new Set(tags)), words: Array.from(new Set(words)) };
}
function mediaScore(a, b) {
  const A = mediaTokens(a), B = mediaTokens(b);
  const tags = A.tags.filter(x => B.tags.indexOf(x) >= 0), words = A.words.filter(x => B.words.indexOf(x) >= 0);
  return { score: tags.length * 3 + words.length, tags: tags, words: words };
}
// (24 Dec) everyday words ("music", "share", "moment") are never enough to connect a link: a hashtag, or a NAME from the request
// (brand, product, person: a capital letter inside a sentence, an @account, the campaign name) must be in the post too.
function requestNames_(r) {
  const t = String(r.text || '').replace(/https?:\/\/\S+/g, ' '), out = {};
  const add = w => { w = String(w).toLowerCase(); if (w.length >= 4 && !MEDIA_STOP.test(w)) out[w] = 1; };
  t.replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, ' ').replace(/[a-z0-9,&'’x×-][ ]+([A-Z][A-Za-z0-9]{3,})/g, (m, w) => { add(w); return m; });
  t.replace(/@([a-z][\w.]{3,})/g, (m, w) => { w.split(/[._]/).forEach(add); return m; });
  String(r.campaign || '').replace(/^Not named$/, '').split(/[^A-Za-z0-9\u0900-\u097F]+/).forEach(add);
  return out;
}
function strong_(s, r) { if (s.tags.length) return true; const n = requestNames_(r); return s.words.some(w => n[w] && !LOWER_WORDS[w]); }
// Everyday words ("cast", "nostalgia", "back") never prove that a link belongs to a request, even when a brief writes them with a capital.
// Learned from the messages themselves: a word that is written small in 3 or more different requests, and in at least a third of them, is no name.
let LOWER_WORDS = {};
function everydayWords_(all) {
  const seen = {}, small = {}, total = {}, out = {};
  all.forEach(o => {
    const t = String(o.text || '').replace(/https?:\/\/\S+|[#@][\w.]+/g, ' '), k = t.slice(0, 120); if (!o.request || seen[k]) return; seen[k] = 1;
    const a = {}, b = {}; (t.match(/[A-Za-z]{4,}/g) || []).forEach(w => { const l = w.toLowerCase(); b[l] = 1; if (w === l) a[l] = 1; });
    Object.keys(b).forEach(w => { total[w] = (total[w] || 0) + 1; if (a[w]) small[w] = (small[w] || 0) + 1; });
  });
  Object.keys(small).forEach(w => { if (small[w] >= 3 && small[w] * 3 >= total[w]) out[w] = 1; });
  return out;
}
const CARD_WORDS = /^(amplification|amplify|trailer|teaser|release|launch|event|movie|film|song|music|video|asset|assets|marketing|handles|premium|phase|party|show|season|episode|2025|2026|2027)$/;
function nameProof_(text, card) { const s = mediaScore(String(text).replace(/#/g, ' '), card);      // "#Ather" names the brand too
  return s.tags.length > 0 || s.words.some(w => !CARD_WORDS.test(w) && !LOWER_WORDS[w]); }
// connected by words only (no hashtag, no portal / campaign name) = the best guess, never certain → Claude checks it
// the request's picture and the live slide carry the same text = the same creative (5+ shared words, at least 60% of the picture's words)
function sameText_(texts, slides) {
  const B = mediaTokens(slides).words;
  return (texts || []).some(t => { const A = mediaTokens(t).words, n = A.filter(w => B.indexOf(w) >= 0).length; return n >= 5 && n >= 0.6 * A.length; });
}
function weak_(s, r, postNames) { return !s.tags.length && !(String(postNames || '').trim() && mediaScore(String(r.text || '') + ' ' + String(r.campaign || '').replace(/^Not named$/, ''), postNames).score >= 2); }

// ===================== TWO TABLES: requests ↔ links =====================
// Rulebook "Matching": after Step A (same thread / conversation flow, done while building the rows), the leftovers are
// connected from BOTH sides: every live link with no request and every request with no link (same page, this month or the
// previous one, link after the request, same kind) are scored on what they share – hashtags (3 points each) and brand words
// (1 each) from the request's text vs the post's caption, slide captions, portal name and insight name. No OCR here.
// A pair is made only when it clearly wins for BOTH the link and the request; anything else goes on to the OCR step / Claude.
function noteMoved_(r, o, by) {
  if (r.notes === undefined) return;
  r.notes = 'Link was not in the request\'s thread, matched by ' + by;
  if (o.sourceHint === 'Portal') { r.sourceHint = 'Portal + Slack'; r.notes += ' (link found only in an insight request)'; }
}
// The caption (or a slide's line) somebody sent in the request's own talk is on the live post word for word = the same post.
// At least 5 words in a row, and no other open request of that page has them. This is proof (rulebook "Proof in Notes").
function capWords_(t) { return String(t || '').normalize('NFKC').toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || []; }
function capRun_(post, req) {                                       // the longest run of words both have
  const at = {}; post.forEach((w, i) => { (at[w] = at[w] || []).push(i); });
  let best = 0, end = 0, prev = {};
  req.forEach((w, j) => { const cur = {}; (Object.prototype.hasOwnProperty.call(at, w) ? at[w] : []).forEach(i => { const n = (prev[i - 1] || 0) + 1; cur[i] = n; if (n > best) { best = n; end = i; } }); prev = cur; });
  return { n: best, words: post.slice(end - best + 1, end + 1) };
}
function sameCaption_(all, PORTAL) {
  const { sh, map } = igCache(), notOpen = /^(Not a request|Cancelled|Rejected by client)$/, W = new Map();
  const wordsOf = r => { if (!W.has(r)) W.set(r, capWords_(r.capText || r.text)); return W.get(r); };
  const postTOf = o => istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || o.requestTs || 0;
  all.filter(o => o.live && o.status === 'Live').forEach(o => {
    if (all.indexOf(o) < 0 || (o.request && proven_(Object.assign({ checks: '' }, o), PORTAL))) return;
    const c = SMART.igCode(o.live || ''); if (!c || c.kind === 'story') return;
    const cap = capWords_(linkText(sh, map, c.code)); if (cap.length < 4) return;
    const pt = postTOf(o), back = pt - LOOKBACK_DAYS * 86400;
    const cands = all.filter(r => r.request && (r === o || (!r.live && !notOpen.test(String(r.status || '')))) && String(r.page).split(/\s*\/\s*/).indexOf(o.page) >= 0 && (r.requestTs || 0) <= pt + 3600 && (r.requestTs || 0) >= back)
      .map(r => ({ r: r, x: capRun_(cap, wordsOf(r)) })).sort((a, b) => b.x.n - a.x.n);
    const b = cands[0], n = cands[1];
    if (!b || !(b.x.n >= 5 || (b.x.n >= 4 && b.x.n === cap.length)) || b.x.words.join('').length < 16 || (n && n.x.n * 2 > b.x.n)) return;
    const why = 'Same caption: "' + b.x.words.slice(0, 12).join(' ') + '" was sent for this request', r = b.r;
    if (r !== o) {
      r.live = o.live; r.post = o.post; r.status = 'Live'; if (o.deliverable) r.deliverable = o.deliverable;
      ['likes', 'comments', 'views'].forEach(k => { if (o[k] !== undefined) r[k] = o[k]; });
      if ((!r.campaign || r.campaign === 'Not named') && o.campaign) r.campaign = o.campaign;
      noteMoved_(r, o, 'the caption that was sent for it');
      if (o.request) { o.live = ''; o.post = ''; o.status = 'Pending'; o.matchedBy = 'No link yet'; o.notes = 'Its link belonged to another request'; ['likes', 'comments', 'views'].forEach(k => { delete o[k]; }); }
      else all.splice(all.indexOf(o), 1);
    }
    r.sure = true; r.weak = false; r.matchedBy = 'Same caption'; r.why = String(r.why || '').replace('; no live link yet', '').replace('; no live link in the chat yet', '') + '; ' + why;
  });
}
function reconcileTables(all, PORTAL) {
  const { sh, map } = igCache();
  const notOpen = /^(Not a request|Cancelled|Rejected by client)$/;
  const links = all.filter(o => o.live && !o.request && o.status === 'Live');
  const reqs = all.filter(r => !r.live && r.request && !notOpen.test(String(r.status || '')));
  if (!links.length || !reqs.length) return;
  const postTOf = o => istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || o.requestTs || 0;
  const pairs = [];
  links.forEach(o => {
    const c = SMART.igCode(o.live || ''); if (!c) return;
    const postT = postTOf(o);
    const back = postT - LOOKBACK_DAYS * 86400;
    const cands = reqs.filter(r => String(r.page).split(/\s*\/\s*/).indexOf(o.page) >= 0 && (r.requestTs || 0) <= postT + 3600 && (r.requestTs || 0) >= back &&
      (!r.deliverable || (r.deliverable === 'Story') === (c.kind === 'story')));
    if (!cands.length) return;
    const portal = (PORTAL[c.code] && PORTAL[c.code].name) || '', insight = LINK_NAMES[c.code] || '';
    const txt = (c.kind === 'story' ? '' : linkText(sh, map, c.code)) + ' ' + portal + ' ' + insight;
    if (!txt.trim()) return;
    cands.forEach(r => {
      const s = mediaScore(String(r.text || '') + ' ' + String(r.campaign || '').replace(/^Not named$/, ''), txt);
      if (s.score > 0) pairs.push({ o: o, r: r, s: s, weak: weak_(s, r, portal + ' ' + insight), portal: portal && mediaScore(String(r.text || ''), portal).score > 0 });
    });
  });
  pairs.sort((a, b) => b.s.score - a.s.score);
  const usedO = new Set(), usedR = new Set();
  pairs.forEach(p => {
    if (usedO.has(p.o) || usedR.has(p.r) || p.s.score < 3 || !strong_(p.s, p.r)) return;
    const rivals = pairs.filter(q => q !== p && !usedO.has(q.o) && !usedR.has(q.r) && (q.o === p.o || q.r === p.r));
    if (rivals.some(q => q.s.score * 2 > p.s.score)) return;      // not a clear winner → leave for OCR / Claude
    usedO.add(p.o); usedR.add(p.r);
    const by = p.s.tags.length ? 'Hashtag ' + p.s.tags.slice(0, 2).join(' ') : p.portal ? 'Portal name' : 'Brand words: ' + p.s.words.slice(0, 4).join(', ');
    const r = p.r, o = p.o;
    r.live = o.live; r.post = o.post; r.status = 'Live'; r.sure = true; r.matchedBy = by; r.weak = p.weak; noteMoved_(r, o, 'caption / campaign name');
    if (o.deliverable) r.deliverable = o.deliverable;
    ['likes', 'comments', 'views'].forEach(k => { if (o[k] !== undefined) r[k] = o[k]; });
    if ((!r.campaign || r.campaign === 'Not named') && o.campaign) r.campaign = o.campaign;
    r.why = String(r.why || '').replace('; no live link yet', '').replace('; no live link in the chat yet', '') + '; link and request connected: ' + by + ' (request text vs post caption / slide captions / portal name)';
    const i = all.indexOf(o); if (i >= 0) all.splice(i, 1);
  });
}

// "Matched by" for every row + whether Claude must look at it
function markMatchedBy(all) {
  all.forEach(o => {
    const w = String(o.why || '');
    if (!o.matchedBy) {
      if (!o.live) o.matchedBy = o.request ? 'No link yet' : '';
      else if (!o.request) o.matchedBy = 'No request found';
      else if (/media check/i.test(w)) o.matchedBy = 'OCR (text on the images)';
      else if (/by brand|brand ".*" matches/i.test(w)) o.matchedBy = 'Brand / portal name';
      else if (/thread|reply/i.test(w)) o.matchedBy = 'Same thread';
      else if (/older open request|Step B|paired later/i.test(w)) o.matchedBy = 'Only open request of the page';
      else o.matchedBy = 'Conversation flow';
    }
    if (o.live && o.request) o.forClaude = /OCR MISMATCH/.test(w) ? 'To check (OCR mismatch)' : o.weak && !/Image check/.test(w) ? 'To check' : sure100(o) || /confirmed$|^Caption|^OCR/.test(o.matchedBy) ? '' : 'To check';
    else if (o.live) o.forClaude = 'To check';
    else o.forClaude = o.sure === false ? 'To check' : '';
  });
}

// Extra check for links we ARE sure about (same thread, hashtag…): OCR their saved images too and note whether the
// request and the meme share words. Never moves a sure link – it only adds evidence (or a note for Claude). Doubtful
// links always go first (resolveWithMedia); this uses what time is left, a few links per run.
// (user, 25 Dec 2026) every link, newest first, as many as fit in one run (about 5 minutes). Links of the last 3 days that did not
// fit get one more run right after it; older ones wait for the next run. Only pictures saved at the first lookup are read: no
// second ScrapeCreators call for the same link.
const OCR_VERIFY_PER_RUN = 12;
let VERIFY_LEFT = 0;
function verifyWithOCR(all) {
  const mem = ocrMemory_(), done = mem.done;
  let budget = OCR_VERIFY_PER_RUN, have = null, sh = null;
  VERIFY_LEFT = 0;
  const when = o => istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || o.requestTs || 0;
  const later = o => { MEDIA_LEFT++; if (Date.now() / 1000 - when(o) < 3 * 86400) VERIFY_LEFT++; };
  all.slice().sort((a, b) => when(b) - when(a)).forEach(o => {
    if (!o.live || !o.request || o.status !== 'Live') return;
    const c = SMART.igCode(o.live || ''); if (!c || c.kind === 'story') return;
    if (/OCR check/.test(String(o.why || ''))) return;                 // already read by the doubt check
    const k = 'v:' + c.code;
    if (done[k]) { o.why = String(o.why || '') + '; ' + done[k]; return; }
    if (budget <= 0 || !timeLeft()) { later(o); return; }
    budget--;
    if (!have) { have = MEDIA.known(); sh = MEDIA.tab(); }
    let post; try { post = MEDIA.postText(c.code, o.live, true); } catch (e) { return; }
    if (post.none) { budget++; done[k] = 'picture text not read: no saved pictures'; mem.save(k); o.why = String(o.why || '') + '; ' + done[k]; return; }
    if (post.cut) { later(o); return; }                                // Google's time ran out in the middle: read again next run
    let t = String(o.text || '') + ' ' + String(o.campaign || '').replace(/^Not named$/, '');
    const fps = [];
    try { t += ' ' + MEDIA.requestText(o, have, sh, fps); } catch (e) { problem_('read a request picture', e); }
    if (!timeLeft()) { VERIFY_LEFT++; return; }
    const sc = mediaScore(t, post.text);
    let pfps = []; try { pfps = MEDIA.postFps(c.code); } catch (e) { problem_('compare pictures', e); }
    if (fps.length && pfps.length && IMGFP.same(fps, pfps)) {
      const why = 'Image check: the live post is the same picture as the request\'s photo';
      done[k] = why; mem.save(k); o.why = String(o.why || '') + '; ' + why; return;
    }
    // does the meme match ANOTHER request of this page clearly better? → keep the link, but Claude rechecks
    const postT = istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || 0;
    const back = postT - LOOKBACK_DAYS * 86400;
    const others = all.filter(r => r !== o && r.request && String(r.page).split(/\s*\/\s*/).indexOf(o.page) >= 0 && (r.requestTs || 0) <= postT + 3600 && (r.requestTs || 0) >= back)
      .map(r => ({ r: r, s: mediaScore(String(r.text || '') + ' ' + String(r.campaign || '').replace(/^Not named$/, ''), post.text) })).sort((a, b) => b.s.score - a.s.score);
    const rival = others[0];
    // plain words gave many false alarms: only a hashtag, or three names of the other request with nothing of its own, is a clear sign
    const rn = rival ? requestNames_(rival.r) : {};
    if (rival && rival.s.score >= 3 && rival.s.score >= 2 * Math.max(1, sc.score) && (rival.s.tags.length || (!sc.score && rival.s.words.filter(w => rn[w]).length >= 3))) {
      const why = 'OCR MISMATCH: the meme matches the ' + (rival.r.request || '') + ' request (' + (rival.r.from || '') + ') better – words "' + rival.s.tags.concat(rival.s.words).slice(0, 5).join(', ') + '" – Claude to check';
      done[k] = why; mem.save(k); o.why = String(o.why || '') + '; ' + why; return;
    }
    const why = sc.score >= 2 ? 'OCR check: ' + (sc.tags.length ? 'hashtags ' + sc.tags.slice(0, 3).join(' ') + (sc.words.length ? ' + ' : '') : '') + (sc.words.length ? 'words "' + sc.words.slice(0, 5).join(', ') + '"' : '') + ' in the request and the meme'
      : 'OCR extra check: request and meme share no words (kept – it is ' + (o.matchedBy || 'matched') + ')';
    done[k] = why; mem.save(k);
    o.why = String(o.why || '') + '; ' + why;
  });
}

// One-time count (user, 28 Dec 2026: "how many API calls did we really make?"). Every look-up of a link of our pages saved its pictures
// in Drive with the exact time, "<link code>-1.jpg" first, so one such file = one paid look-up. Tab "Look-up audit": code + time, one row each.
function auditLookups() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'auditLookups') ScriptApp.deleteTrigger(t); });
  const p = PropertiesService.getScriptProperties(), t0 = Date.now(); if (p.getProperty('LOOKUP_AUDIT') === 'done') return;
  const ss = book_(); let sh = ss.getSheetByName('Look-up audit');
  if (!sh) { sh = ss.insertSheet('Look-up audit'); sh.getRange(1, 1, 1, 3).setValues([['Link code', 'Looked up at (IST)', 'All picture files up to here']]); sh.setFrozenRows(1); }
  let st = JSON.parse(p.getProperty('LOOKUP_AUDIT') || '{"token":"","files":0}');
  do {
    const j = MEDIA.listPosts(st.token), add = [];
    st = { token: j.nextPageToken || '', files: st.files + (j.files || []).length };
    (j.files || []).forEach(f => { const m = String(f.name).match(/^(.+)-1\.jpg$/); if (m) add.push(["'" + m[1], "'" + Utilities.formatDate(new Date(f.createdTime), CONFIG.TZ, 'yyyy-MM-dd HH:mm:ss'), st.files]); });
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 3).setValues(add);
    p.setProperty('LOOKUP_AUDIT', st.token ? JSON.stringify(st) : 'done');
  } while (st.token && Date.now() - t0 < 200000);
  if (st.token) ScriptApp.newTrigger('auditLookups').timeBased().after(20 * 1000).create();
  else logRow_('info', 'sheet', 'Look-up audit', '', Date.now() - t0, 'done: ' + st.files + ' picture files, ' + (sh.getLastRow() - 1) + ' look-ups');
}
// how many Instagram links the bot looked up per day, and the account's balance per day (tab "Logs", once a day)
function logLookups_() { const p = PropertiesService.getScriptProperties(); logRow_('info', 'sheet', 'Instagram look-ups', '', 0, 'per day ' + (p.getProperty('IG_CALLS') || '{}')); logRow_('info', 'sheet', 'API balance', '', 0, 'per day ' + (p.getProperty('CREDIT_HISTORY') || '{}')); p.setProperty('LOOKUPS_LOGGED', '1'); }
// Once a day (from the hourly hook): delete saved images older than 45 days, and warn when ScrapeCreators credits are low.
const LOW_CREDITS = 2000;
function dailyHousekeeping_() {
  const p = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
  if (p.getProperty('LOOKUPS_LOGGED') !== '1') try { logLookups_(); } catch (e) { problem_('note the API calls', e); }
  if (p.getProperty('NIGHT_REREAD_DAY') !== today && nightlyReread_()) p.setProperty('NIGHT_REREAD_DAY', today);   // first hourly run after midnight; busy → next hour
  if (p.getProperty('HOUSEKEEPING_DAY') === today) return;
  p.setProperty('HOUSEKEEPING_DAY', today);
  try { logLookups_(); } catch (e) { problem_('note the API calls', e); }
  try { trimLogs_(); } catch (e) { problem_('clean up the Logs tab', e); }
  try { const n = MEDIA.cleanup(); if (n) Logger.log('deleted ' + n + ' old images'); } catch (e) { problem_('delete old pictures', e); }
  try { const n = WADRIVE.cleanup(); if (n) Logger.log('deleted ' + n + ' old WhatsApp exports'); } catch (e) { problem_('delete old WhatsApp exports', e); }
  try {
    const left = readCredits_(new Date().getHours() < 3); const m = left == null ? null : [0, String(left)];
    if (m) { if (Number(m[1]) < LOW_CREDITS) slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: ScrapeCreators credits are low: ' + m[1] + ' left. Without credits the bot cannot tell which page a link belongs to. Top up at app.scrapecreators.com.' }); }
  } catch (e) { problem_('read the API balance', e); }
}

// Every check a connected link passes, listed together (more checks = more certain):
// Same thread / Conversation flow, Hashtag, Caption words, Portal name, OCR.
function addChecks(all, PORTAL) {
  const { sh, map } = igCache.cached || (igCache.cached = igCache());
  all.forEach(o => {
    if (!o.live || !o.request) { o.checks = ''; return; }
    const ch = [], m = String(o.matchedBy || ''), w = String(o.why || '');
    if (/^Same thread/.test(m)) ch.push('Same thread'); else if (/^Same caption/.test(m)) ch.push('Same caption'); else if (/^Reply to/.test(m)) ch.push('Reply'); else if (/^Conversation flow/.test(m)) ch.push('Conversation flow');
    const c = SMART.igCode(o.live || '');
    if (c && c.kind === 'story') {      // a story has no caption: the brand on its portal card, named in the request or its thread
      const pn = (PORTAL[c.code] && PORTAL[c.code].name) || '';
      if (pn && !SHARED_PORTAL_NAME.test(pn) && nameProof_(String(o.text || '') + ' ' + String(o.ownName || '') + ' ' + String(o.rootText || '') + ' ' + String(o.thread || ''), pn)) ch.push('Portal name');
    }
    if (c && c.kind !== 'story') {
      const rt = String(o.text || '');
      const sc = mediaScore(rt, linkText(sh, map, c.code));
      if (!sc.tags.length) sc.tags = mediaScore(String(o.thread || ''), linkText(sh, map, c.code)).tags;      // the hashtags sent later in the same thread
      if (sc.tags.length) ch.push('Hashtag ' + sc.tags.slice(0, 2).join(' '));
      if (sc.words.length >= 2) ch.push('Caption words (' + sc.words.slice(0, 3).join(', ') + ')');
      const pn = (PORTAL[c.code] && PORTAL[c.code].name) || '';
      // the row's campaign name is taken FROM the card, so only the words of the request and its thread can prove it (28 Dec 2026)
      if (pn && !SHARED_PORTAL_NAME.test(pn) && nameProof_(rt + ' ' + String(o.ownName || '') + ' ' + String(o.thread || ''), pn)) ch.push('Portal name');
    }
    if (/OCR check: (hashtags|words)/.test(w)) ch.push('OCR');
    if (/Image check: /.test(w)) ch.push('Same picture');
    o.checks = ch.join(' + ');
  });
}

// 100% sure (no OCR needed): the link is in the request's own thread; or its hashtag / portal name matches the request;
// or (Slack) it came in the same conversation flow within a day. Anything else – days apart, an ask without a page name,
// the only open request of the page, WhatsApp with several talks going on, brand words only – gets the OCR check.
function sure100(o) {
  if (!o.live || !o.request) return false;
  const m = String(o.matchedBy || '');
  if (/^(Same thread|Same caption|Hashtag|Portal name|Filled by hand)/.test(m)) return true;
  if (m === 'Reply to the request') return o.sure !== false;                       // WhatsApp: a reply stands in for a thread
  if (m === 'Conversation flow' && o.source === 'Slack' && o.sure !== false) {
    const postT = istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' '));
    return !!postT && postT - (o.requestTs || 0) <= 86400;
  }
  return false;
}

// HARD RULE (user, 25 Dec 2026): UNLESS IT IS 100% SURE, A LINK IS NOT JOINED TO A REQUEST. NO MATTER WHAT.
// 100% = in the request's own Slack thread, a clear WhatsApp reply to the request, or proof: hashtag, portal name, OCR text or the same picture.
// Same person, same day, the next message, the only open request, everyday caption words: hints only. Then the request and the link stay
// two rows, both "To check", with the possible match in Notes → Claude checks → still open: the page manager is asked.
const SHARED_PORTAL_NAME = /^\s*(TBD x )?DP (Amplification|Pages)\b|^\s*TBD x DP\b|First Thought Company x DP/i;   // one card name for many campaigns: proves nothing
function proven_(o, PORTAL) {
  const m = String(o.matchedBy || ''), k = String(o.checks || ''), c = SMART.igCode(o.live || '');
  if (/^Same (thread|caption)/.test(m)) return true;
  if (m === 'Reply to the request' && o.sure !== false) return true;
  if (/^Conversation flow \+ caption confirmed/.test(m) && !o.weak) return true;                 // under the same person's next message AND the campaign's words are in the caption
  const shared = SHARED_PORTAL_NAME.test((c && PORTAL && PORTAL[c.code] && PORTAL[c.code].name) || '');
  return /Hashtag #|\bOCR\b|Same picture/.test(k) || (/Portal name/.test(k) && !shared);
}
function hardRule_(all, PORTAL) {
  const add = [];
  all.forEach(o => {
    if (!o.live || !o.request || proven_(o, PORTAL)) return;
    const c = SMART.igCode(o.live || ''), card = (c && PORTAL && PORTAL[c.code]) || null, how = String(o.matchedBy || 'time only');
    const link = Object.assign({}, o, { request: '', from: '', slack: '', campaign: (card && card.name) || (c && LINK_NAMES[c.code]) || 'Not named', key: String(o.key || '') + '|live' + ((c && c.code) || ''),
      requestTs: istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || o.requestTs, sure: false, matchedBy: 'No request found', checks: '', forClaude: 'To check',
      notes: 'Not joined, no proof: may belong to the request of ' + (o.from || '?') + ', ' + String(o.request).replace(/\n/, ' '), why: 'hard rule: ' + how + ' is only a hint' });
    add.push(link);
    o.notes = [o.notes, 'Not joined, no proof: possible link ' + o.live + ' (' + how + ')'].filter(Boolean).join('; ');
    o.why = String(o.why || '') + '; hard rule: link not joined (' + how + ' is only a hint)';
    o.live = ''; o.post = ''; o.old = ''; o.status = 'Pending'; o.sure = false; o.matchedBy = 'No link yet'; o.checks = ''; o.forClaude = 'To check'; o.likes = o.comments = o.views = '';
  });
  add.forEach(x => all.push(x));
}

// Live links with no request (and only those): try the media check, at most MEDIA_PER_RUN new links per run.
// Decisions are remembered (Script Properties), so later runs apply them without reading anything again.
// What the OCR checks decided per link, kept in IG cache columns O (doubtful links, JSON) and P (extra check), so nothing is read twice.
// (Before 24 Dec it was one script property, which Google cuts at 9 KB – about 45 links.)
function ocrMemory_() {
  const { sh } = igCache(), done = {}, at = {};
  const n = sh.getLastRow(), v = n > 1 ? sh.getRange(2, 1, n - 1, 16).getValues() : [];
  v.forEach((x, i) => { const c = String(x[0]); at[c] = i + 2;
    if (x[14]) try { done[c] = JSON.parse(x[14]); } catch (e) {}
    if (x[15]) done['v:' + c] = String(x[15]); });
  return { done: done, save: k => {
    const extra = k.indexOf('v:') === 0, c = extra ? k.slice(2) : k, row = at[c];
    if (row) sh.getRange(row, extra ? 16 : 15).setValue(extra ? done[k] : JSON.stringify(done[k]));
  } };
}

function resolveWithMedia(all, PORTAL) {
  PORTAL = PORTAL || {};
  if (!CONFIG.SCRAPE_KEY || /PASTE_/.test(CONFIG.SCRAPE_KEY)) return;
  const mem = ocrMemory_(), done = mem.done;
  // links with no request, and links connected but not 100% sure
  const work = all.filter(o => o.live && o.status === 'Live' && (!o.request || !sure100(o)) && !/^Hashtag|^Portal name/.test(o.matchedBy || ''));
  if (!work.length) return;
  let budget = MEDIA_PER_RUN, have = null, sh = null;
  const saved = MEDIA.known();                   // text of request pictures that is already read
  const notOpen = /^(Not a request|Cancelled|Rejected by client)$/;
  work.forEach(o => {
    if (all.indexOf(o) < 0) return;
    const c = SMART.igCode(o.live || ''); if (!c || c.kind === 'story') return;
    const postT = istEpoch(String(o.post || '').replace(/^'/, '').replace(/\n/, ' ')) || o.requestTs || 0;
    const back = postT - LOOKBACK_DAYS * 86400;
    // candidates: open requests with no link of that page (+ the request it is connected to now, if any)
    const cands = all.filter(r => r !== o && !r.live && r.request && !notOpen.test(String(r.status || '')) &&
      String(r.page).split(/\s*\/\s*/).indexOf(o.page) >= 0 && (r.requestTs || 0) <= postT + 3600 && (r.requestTs || 0) >= back);
    if (o.request) cands.unshift(o);
    const moveTo = (r, why) => {                 // the link goes to request r
      if (r === o) { o.sure = true; o.matchedBy = (o.matchedBy || 'Conversation flow') + ' + OCR confirmed'; o.why = String(o.why || '') + '; ' + why; return; }
      r.live = o.live; r.post = o.post; r.status = 'Live'; r.sure = true; r.matchedBy = 'OCR (text on the images)'; noteMoved_(r, o, /^Image check/.test(why) ? 'the same picture' : /^caption/.test(why) ? 'the caption' : 'the text on the images');
      if (o.deliverable) r.deliverable = o.deliverable;
      ['likes', 'comments', 'views'].forEach(k => { if (o[k] !== undefined) r[k] = o[k]; });
      r.why = String(r.why || '').replace('; no live link yet', '').replace('; no live link in the chat yet', '') + '; ' + why;
      if (o.request) {                             // the request it was wrongly connected to goes back to having no link
        o.live = ''; o.post = ''; o.status = 'Pending'; o.matchedBy = 'No link yet'; o.notes = 'Its link belonged to another request';
        ['likes', 'comments', 'views'].forEach(k => { delete o[k]; });
        o.why = String(o.why || '') + '; its link was moved to the ' + (r.request || '') + ' request by the OCR check';
      } else { const i = all.indexOf(o); if (i >= 0) all.splice(i, 1); }
    };
    if (!cands.length) return;
    // Check 1 – caption, slide captions, hashtags, portal / insight name (already in hand from the one lookup; no OCR, fast)
    const { sh: csh, map: cmap } = igCache.cached || (igCache.cached = igCache());
    const ltxt = linkText(csh, cmap, c.code) + ' ' + ((PORTAL[c.code] && PORTAL[c.code].name) || '') + ' ' + (LINK_NAMES[c.code] || '');
    if (ltxt.trim()) {
      const s1 = cands.map(r => ({ r: r, s: mediaScore(String(r.text || '') + ' ' + String(r.campaign || '').replace(/^Not named$/, '') + ' ' + MEDIA.savedText(r, saved), ltxt) })).sort((a, b) => b.s.score - a.s.score);
      const b1 = s1[0], n1 = s1[1];
      if (b1 && (b1.s.tags.length || b1.s.score >= 3) && strong_(b1.s, b1.r) && (!n1 || b1.s.score >= 2 * n1.s.score)) {
        const why = 'caption check: ' + (b1.s.tags.length ? 'hashtags ' + b1.s.tags.slice(0, 3).join(' ') + (b1.s.words.length ? ' + ' : '') : '') + (b1.s.words.length ? 'words "' + b1.s.words.slice(0, 5).join(', ') + '"' : '') + ' in the request and the post caption';
        b1.r.weak = weak_(b1.s, b1.r, ((PORTAL[c.code] && PORTAL[c.code].name) || '') + ' ' + (LINK_NAMES[c.code] || ''));
        if (b1.r === o) { o.sure = true; o.matchedBy = (o.matchedBy || 'Conversation flow') + ' + caption confirmed'; o.why = String(o.why || '') + '; ' + why; }
        else { moveTo(b1.r, why); b1.r.matchedBy = 'Caption / hashtag'; }
        return;
      }
    }
    // Check 2 – OCR (text on the slides / video thumbnail), only when the caption did not settle it
    const picText = h => cands.reduce((n, r) => n + MEDIA.savedText(r, h).length, 0);
    let prev = done[c.code];
    if (prev && !prev.key && picText(saved) > (prev.pics || 0)) prev = null;    // new picture text since then → look again
    if (prev) {
      if (prev.key) { const r = cands.filter(x => x.key === prev.key)[0]; if (r) { r.weak = !!prev.weak; moveTo(r, prev.why); } }
      else o.why = String(o.why || '') + '; ' + prev.why;
      return;
    }
    if (IG_API_PAUSED && !cmap[c.code]) { noteWaiting_('https://www.instagram.com/p/' + c.code + '/'); MEDIA_LEFT++; return; }   // waits for the browser
    if (budget <= 0 || !timeLeft()) { MEDIA_LEFT++; DOUBT_LEFT++; return; }
    budget--;
    if (!have) { have = MEDIA.known(); sh = MEDIA.tab(); }
    let post;
    try { post = MEDIA.postText(c.code, o.live); } catch (e) { o.why += '; media check failed (' + String(e.message || e).slice(0, 60) + ')'; return; }
    if (post.unread) { MEDIA_LEFT++; budget++; return; }        // waits for the browser: no decision, and it takes no other link's turn
    let pfps = []; try { pfps = MEDIA.postFps(c.code); } catch (e) { problem_('compare pictures', e); }
    const scored = cands.map(r => {
      let t = String(r.text || '') + ' ' + String(r.campaign || '').replace(/^Not named$/, '');
      const fps = [], texts = [];
      try { t += ' ' + MEDIA.requestText(r, have, sh, fps, texts); } catch (e) { problem_('read a request picture', e); }
      return { r: r, s: mediaScore(t, post.text), img: pfps.length && IMGFP.same(fps, pfps), txt: sameText_(texts, post.slides) };
    }).sort((a, b) => b.s.score - a.s.score);
    if (!timeLeft()) { MEDIA_LEFT++; DOUBT_LEFT++; return; }   // stopped in the middle: no decision is saved
    // Image check: exactly one request sent the same picture that went live → that request
    const imgHits = scored.filter(x => x.img);
    if (imgHits.length === 1) {
      const why = 'Image check: the live post is the same picture as the photo sent with this request (visual fingerprint)';
      done[c.code] = { key: imgHits[0].r.key, why: why }; mem.save(c.code);
      moveTo(imgHits[0].r, why);
      return;
    }
    // Same text: exactly one request sent a picture with the text that is on the live slides → that request
    const txtHits = scored.filter(x => x.txt);
    if (!imgHits.length && txtHits.length === 1) {
      const why = 'OCR check: the text on the request\'s picture is on the live post';
      done[c.code] = { key: txtHits[0].r.key, why: why }; mem.save(c.code);
      txtHits[0].r.weak = false; moveTo(txtHits[0].r, why);
      return;
    }
    const best = scored[0], second = scored[1];
    const words = x => (x.s.tags.length ? 'hashtags ' + x.s.tags.slice(0, 3).join(' ') + (x.s.words.length ? ' + ' : '') : '') + (x.s.words.length ? 'words "' + x.s.words.slice(0, 5).join(', ') + '"' : '');
    if (best && best.s.score >= 3 && strong_(best.s, best.r) && (!second || best.s.score >= 2 * second.s.score)) {
      const why = 'OCR check: ' + words(best) + ' in the request and the live post (caption, slide captions, text on the slides)';
      best.r.weak = !best.s.tags.length && best.s.score < 5;         // a few words read from an image are not proof
      done[c.code] = { key: best.r.key, why: why, weak: best.r.weak }; mem.save(c.code);
      moveTo(best.r, why);
    } else {
      const why = 'OCR check: no request clearly matches' + (best ? ' (best: ' + (best.r.request || '') + ', score ' + best.s.score + ')' : '') + ' – Claude to check';
      done[c.code] = { key: '', why: why, pics: picText(MEDIA.known()) }; mem.save(c.code);
      o.why = String(o.why || '') + '; ' + why;
    }
  });
}


// Run from the editor: credits left now + credits used per day (from the daily readings) + the bot's own lookups per day.
function creditBalance() {
  const left = readCredits_();
  if (left == null) return;
  const h = JSON.parse(PropertiesService.getScriptProperties().getProperty('CREDIT_HISTORY') || '{}');
  const calls = JSON.parse(PropertiesService.getScriptProperties().getProperty('IG_CALLS') || '{}');
  const days = Object.keys(h).sort();
  const lines = ['ScrapeCreators credits left now: ' + left.toLocaleString('en-IN'), '', 'Date | credits used | bot lookups (Instagram)'];
  days.forEach((d, i) => {
    if (!i) { lines.push(d.split('-').reverse().join('-') + ' | first reading (' + h[d].toLocaleString('en-IN') + ' left) | ' + (calls[d] || 0)); return; }
    lines.push(d.split('-').reverse().join('-') + ' | ' + (h[days[i - 1]] - h[d]).toLocaleString('en-IN') + ' | ' + (calls[d] || 0));
  });
  if (days.length > 1) lines.push('', 'Total used since ' + days[0].split('-').reverse().join('-') + ': ' + (h[days[0]] - h[days[days.length - 1]]).toLocaleString('en-IN'));
  else lines.push('', 'Used per day shows from tomorrow (it needs two readings).');
  Logger.log(lines.join('\n'));
}
// reads the balance and keeps the day's last reading (60 days)
function readCredits_(endOfYesterday) {
  const r = UrlFetchApp.fetch('https://api.scrapecreators.com/v1/credit-balance', { headers: { 'x-api-key': CONFIG.SCRAPE_KEY }, muteHttpExceptions: true });
  const m = r.getContentText().match(/"(?:creditCount|credits?|credit_count|balance|remaining)"\s*:\s*(\d+)/i);
  if (!m) { Logger.log('Could not read the balance: ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); return null; }
  // the nightly reading (just after midnight) is the balance at the END of yesterday
  const p = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(Date.now() - (endOfYesterday ? 3 * 3600000 : 0)), CONFIG.TZ, 'yyyy-MM-dd');
  const h = JSON.parse(p.getProperty('CREDIT_HISTORY') || '{}'); if (!(endOfYesterday && h[today] != null && h[today] < Number(m[1]))) h[today] = Number(m[1]);
  Object.keys(h).sort().slice(0, -60).forEach(k => delete h[k]);
  p.setProperty('CREDIT_HISTORY', JSON.stringify(h)); p.setProperty('SCRAPE_CREDITS', m[1]);
  return Number(m[1]);
}
