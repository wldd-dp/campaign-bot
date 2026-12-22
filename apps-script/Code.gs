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
  GEMINI_DAILY: 200,
  WORKER_URL: 'https://campaign-bot.ritiksahu-dbb.workers.dev',   // the bot on Cloudflare (also runs Cloudflare's free DeepSeek AI)                           // stop calling Gemini after this many checks a day (free limit); the rest wait for Claude
  WORKSPACE: 'wldd-world',
  TAB: 'Slack log',
  TZ: 'Asia/Kolkata',
};

// Channel name → page(s). Used only to fill the "Page" column.
// Settings that are not secret (your keys stay in CONFIG above)
CONFIG.GEMINI_DAILY = 500;            // stop after this many AI checks a day; the rest wait for Claude
CONFIG.AI_FROM = '2026-12-21';        // every message from this date on is checked by Gemini / the other models
CONFIG.WORKER_URL = CONFIG.WORKER_URL || 'https://campaign-bot.ritiksahu-dbb.workers.dev';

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
function doPost(e) {
  try { return doPost_(e); } catch (err) { alertUser('doPost', err); return out({ ok: false, error: String(err) }); }
}

// ---------------- error alerts ----------------
// Any crash in a bot run is sent to the user as a Slack DM (at most one per kind of run per hour).
const ALERT_USER = 'U0BARFAHDL5';
function guard(name, fn) {
  try { return fn(); } catch (err) { alertUser(name, err); throw err; }
}
function alertUser(name, err) {
  try {
    const c = CacheService.getScriptCache();
    if (c.get('ALERT_' + name)) return;
    c.put('ALERT_' + name, '1', 3600);
    slack('chat.postMessage', { channel: ALERT_USER, text: ':warning: Campaign Tracker error in *' + name + '*: ' + String(err && err.message || err).slice(0, 300) +
      '\nNew Slack messages may not be saved until this is fixed. Send this to Claude.' });
  } catch (e) { Logger.log('alert failed: ' + e); }
}

function doPost_(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad json' }); }
  if (body.secret !== CONFIG.SHARED_SECRET) return out({ ok: false, error: 'bad secret' });

  if (body.action === 'append') {
    const n = appendRows((body.rows || []).map(r => ({ ...r, source: r.kind || 'new' })));
    return out({ ok: true, added: n });
  }
  if (body.action === 'startBackfill') return out(startBackfill(body.from, body.channels, body.notify, null, body.to));
  if (body.action === 'whatsapp') return out(queueWhatsApp(body));
  if (body.action === 'waPending') {   // range picked in the backfill form; used for the next chat this person uploads
    PropertiesService.getScriptProperties().setProperty('WA_PENDING_' + body.user, (body.from || '') + '|' + (body.to || ''));
    return out({ ok: true });
  }
  if (body.action === 'status') return out({ ok: true, status: historyStatus(), info: syncInfo(), perChannel: perChannelInfo(body.channels || []) });
  return out({ ok: false, error: 'unknown action' });
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------- writing to the tab ----------------
function sheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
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
    raw.forEach(r => {
      const key = rowKey(r);
      if (have.has(key)) return;
      have.add(key);
      rows.push(buildRow(r, key));
    });
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
    if (rows.some(x => x[2] === '#' + FIM_CHANNEL)) fixFimPages(sh);
    if (rows.length) markSmartDirty();
    try { ensureDailyReport(); } catch (e) { Logger.log('daily report trigger: ' + e); }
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
  const text = cleanText(r.text || '');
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
    .replace(/<(https?:\/\/[^|>]+)(\|[^>]+)?>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .slice(0, 5000);
}

// ---------------- Slack API ----------------
function slack(method, params) {
  const qs = Object.keys(params || {}).map(k => k + '=' + encodeURIComponent(params[k])).join('&');
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = UrlFetchApp.fetch(`https://slack.com/api/${method}?${qs}`, {
      headers: { Authorization: 'Bearer ' + CONFIG.SLACK_BOT_TOKEN }, muteHttpExceptions: true,
    });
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
function startBackfill(from, only, notify, queuedHid, to) {
  // One at a time: if a Pages backfill is still running, this one waits in line.
  const props0 = PropertiesService.getScriptProperties();
  const cur = JSON.parse(props0.getProperty('BACKFILL') || '{}');
  const alive = cur.chans && !cur.done && Date.now() - new Date(cur.updated || cur.started).getTime() < 30 * 60 * 1000;
  if (alive && !queuedHid) {
    const q = JSON.parse(props0.getProperty('BF_QUEUE') || '[]');
    const what = only && only.length ? only.map(id => '#' + channelName(id)).join(', ') : 'All pages';
    const hid = addHistory({ kind: 'Pages', what: what, from: from, to: to || '', state: 'queued' });
    q.push({ from, only, notify, hid, to });
    props0.setProperty('BF_QUEUE', JSON.stringify(q));
    return { ok: true, queued: q.length };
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
  // Window = the chosen dates + the 10 days before them, read in full every time (no duplicates are saved).
  const winStart = oldest - 10 * 86400;
  const winEnd = to ? Math.floor(new Date(to + 'T23:59:59+05:30').getTime() / 1000) : Math.floor(Date.now() / 1000);
  const items = chans.map(id => ({ ch: id, a: winStart, b: winEnd }));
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
  return { ok: true, channels: chans.length, missing };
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
    const it = state.items[state.i];
    const ch = it.ch;
    const j = slack('conversations.history', { channel: ch, oldest: it.a, latest: it.b, limit: 100, cursor: state.cursor });
    const rows = [];
    (j.messages || []).forEach(m => {
      if (m.subtype && ['channel_join', 'channel_leave', 'bot_message'].includes(m.subtype)) return;
      rows.push(fromMsg(ch, m));
      // every reply in its thread, whenever it came (late replies included)
      if (m.reply_count) {
        let rc = '';
        do {
          const r = slack('conversations.replies', { channel: ch, ts: m.ts, limit: 200, cursor: rc });
          (r.messages || []).forEach(x => { if (x.ts !== m.ts) rows.push(fromMsg(ch, x)); });
          rc = (r.response_metadata && r.response_metadata.next_cursor) || '';
          Utilities.sleep(1100);
        } while (rc);
      }
    });
    state.added += appendRows(rows);
    state.cursor = (j.response_metadata && j.response_metadata.next_cursor) || '';
    if (!state.cursor) state.i++;
    state.updated = new Date().toISOString();
    props.setProperty('BACKFILL', JSON.stringify(state));
    Utilities.sleep(1100);
  }
  if (state.i >= state.items.length) {
    state.done = true;
    if (state.hid) updateHistory(state.hid, { state: 'done', finished: new Date().toISOString(), result: state.added + ' new messages' });
    state.finished = new Date().toISOString();
    props.setProperty('BACKFILL', JSON.stringify(state));
    props.setProperty('LAST_BACKFILL', JSON.stringify({ from: state.from, finished: state.finished,
      pages: state.all ? 'All pages' : state.names.join(', '), added: state.added }));
    state.chans.forEach(id => addCoverage(id, state.winStart, state.winEnd));   // remember what has been read
    state.chans.forEach(id => props.setProperty('LAST_BF_' + id, JSON.stringify({ from: state.from, finished: state.finished })));
    try { buildSmartTab(); } catch (e) { Logger.log('Smart tab: ' + e); }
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
    const bf = JSON.parse(p.getProperty('LAST_BF_' + id) || 'null');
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
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Daily check');
  const rows = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().map(r => r.map(x => String(x).replace(/^'/, '').trim())) : [];
  const mine = rows.filter(r => r[1].slice(0, 10) === today);
  const done = mine.filter(r => /^done/i.test(r[2])).pop();
  const last = mine.pop();
  const lastDone = rows.filter(r => /^done/i.test(r[2])).pop();
  let text;
  if (done) {
    text = ':white_check_mark: *Daily check done* at ' + (done[1].slice(11) || done[1]) + ' (covered ' + done[0] + ')\n' + done[3].slice(0, 6000) +
      (done[4] && !/^(none|-|nothing)\.?$/i.test(done[4]) ? '\n*Still pending:* ' + done[4].slice(0, 8000) : '');
  } else if (last) {
    text = ':x: *Daily check ran but did not finish* today' + (last[1].slice(11) ? ' (at ' + last[1].slice(11) + ')' : '') + '.\n' + (last[3] || '') + (last[4] ? '\n' + last[4] : '') +
      '\nThe next run will try again and cover today too.';
  } else {
    text = ':warning: *Daily check did not run today.* Your computer was probably off or asleep from 2 PM to 11 PM.\n' +
      'Nothing is lost: Slack is still being logged, and the next run will cover today as well.' +
      (lastDone ? '\nLast completed check: ' + lastDone[1] + '.' : '');
  }
  slack('chat.postMessage', { channel: ALERT_USER, text: text });
}

// ---------------- Pages tab: one list of pages for Slack, WhatsApp and the portal ----------------
// Columns: Page (Instagram username) | Slack channel | Channel ID | Also called (comma-separated) | Added on
// The bot adds a row by itself when it is added to a new channel; the user can fix the page name there.
const PAGES_TAB = 'Pages';
let PAGES_LOADED = false;
function pagesSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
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
      WA.addPage(pg, also ? also.split(',') : []);
    });
  } catch (e) { Logger.log('Pages tab: ' + e); }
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
  try {
    const from = Utilities.formatDate(new Date(Date.now() - 40 * 86400000), CONFIG.TZ, 'yyyy-MM-dd');
    startBackfill(from, add.map(r => r[2]), ALERT_USER);
  } catch (e) { Logger.log('new page backfill: ' + e); }
  const lines = add.map(r => r[0] ? `• ${r[1]} → page *${r[0]}* (from the channel name)` : `• ${r[1]} → page not known yet`);
  slack('chat.postMessage', { channel: ALERT_USER, text: ':new: I was added to a new channel:\n' + lines.join('\n') +
    '\nIt is now tracked for Slack, WhatsApp and the portal. I am backfilling its last 40 days of Slack now; the next daily check adds its last 40 days of campaigns (Slack, WhatsApp, portal) to the dashboard and websites. If a page is wrong or missing, write the Instagram username in column A of the *Pages* tab (bot sheet).' });
}

function setupCheck() {
  const who = slack('auth.test', {});
  sheet();
  Logger.log('Token OK for bot "' + who.user + '" in ' + who.team + '. Tab "' + CONFIG.TAB + '" is ready.');
}


// =====================================================================
// SMART REQUESTS tab: draft campaign request rows made from the Slack log.
// Rebuilt by itself ~2 minutes after new messages arrive, and when a backfill ends.
// You can also run buildSmartTab from the editor at any time.
// =====================================================================
const SMART_TAB = 'Smart requests';
const SMART_HEADERS = ['Request date & time', 'Post date & time', 'Page', 'Campaign / Brand', 'Deliverable', 'Live Link',
  'Type', 'Source', 'Request status', 'Requested by', 'Slack link', 'WhatsApp group', 'Why (how the bot decided)', 'Key', 'Likes', 'Comments', 'Views', 'Checked by',
  'Tracker said', 'Gemini said', 'Difference', 'Gemini feedback', 'Claude feedback'];
// Instagram usernames of our pages.
const PAGE_USERS = ['the.startupjourney', 'theindianmemes', 'sarcastic.ind', 'sarcaxmic', 'indiansavagetexts', '_relatablegram_', 'freshindianmemes', 'sarcaxmind',
  'tandoorimemes', 'totalchutzpa', 'unemployed.graduate_', 'indian.standup', 'thedopeindian', 'news.parody', 'jhalla.wallah', 'theinternet.club', 'reelyflix'];

// ---------- WhatsApp settings ----------
const WA_TAB = 'WhatsApp log';
const WA_HEADERS = ['Key', 'Date & time (IST)', 'Group', 'From', 'Text', 'Instagram links', 'Epoch', 'Logged at', 'Review'];
const WA_START = '2026-11-01';   // messages before this date are saved but not turned into requests
// Type by group; groups not listed: requests from Sid / Pradheeksha = External, others = FOC.
const WA_GROUP_TYPE = { 'Rahul DP Campaign': 'Internal', 'WLDD X DP Handles': 'Internal', "DP Pages x Meme'd": 'Internal',
  'DP (all pages)': 'FOC', 'Campaign Central': 'FOC' };
const WA_EXTERNAL_PEOPLE = /\b(sid|sudarsan|pradheeksha)\b/i;
// Phone numbers → names (WhatsApp exports show numbers for people not saved in the phone).
const WA_NAMES = { '+91 78929 62479': 'Shanu' };

function buildSmartTab(keepClock) {
  const d = draftRows(keepClock);
  const all = d.all, words = d.words, res = { unsure: d.unsure }, slackReqs = d.slack, waReqs = d.wa;
  // Gemini / the other models check everything the rules did; Claude's answers (from the daily check) always win
  try { LEARN.run(all, res.unsure || [], words); } catch (e) { Logger.log('Gemini: ' + e); }
  return writeSmartTab(all, slackReqs, waReqs);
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
  const wsh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WA_TAB);
  const waData = wsh && wsh.getLastRow() > 1 ? wsh.getRange(2, 1, wsh.getLastRow() - 1, WA_HEADERS.length).getValues() : [];
  // instagram.com/share/… links → the real post / story link (looked up once, kept in "IG cache")
  let shares = {};
  try { shares = resolveShares(rows.map(r => r[5] + ' ' + r[6]).concat(waData.map(r => String(r[4])))); } catch (e) { Logger.log('share links: ' + e); }
  rows.forEach(r => { r[5] = applyShares(r[5], shares); r[6] = applyShares(r[6], shares); });
  // which page each recent post belongs to (needed to match live links to requests)
  try { prefetchOwners(rows); } catch (e) { Logger.log('owners: ' + e); }
  const ig = igCache().map;
  const res = SMART.build(rows, { workspace: CONFIG.WORKSPACE, pageUsers: PAGE_USERS, words: words, team: words.team,
    ownerOf: code => (ig[code] && ig[code].user) || '', fimPages: FIM_PAGES.map(x => x[0]) });
  const slackReqs = res.requests.map(o => Object.assign(o, { type: 'Internal', source: 'Slack', group: '' }));
  // WhatsApp
  // One live link = one request: if a link is already a Slack request, the WhatsApp copy is dropped.
  const slackCodes = new Set(slackReqs.map(o => (SMART.igCode(o.live || '') || {}).code).filter(Boolean));
  const waAll = buildWhatsAppRequests(words, shares, waData);
  const waReqs = waAll.filter(o => { const c = SMART.igCode(o.live || ''); return !(c && slackCodes.has(c.code)); });
  const all = slackReqs.concat(waReqs);
  try { enrichFromInstagram(all); } catch (e) { Logger.log('Instagram lookup: ' + e); }
  return { all: all, unsure: (res.unsure || []).concat(waAll.skipped || []), words: words, slack: slackReqs, wa: waReqs };
}

function writeSmartTab(all, slackReqs, waReqs) {
  all.sort((a, b) => a.requestTs - b.requestTs);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SMART_TAB);
  if (!sh) { sh = ss.insertSheet(SMART_TAB); sh.setFrozenRows(1); }
  // dates like the dashboard: date on one line, time below
  const dt = x => x ? String(x).replace(/^(\d\d-\d\d-\d{4}) /, '$1\n') : '';
  const out = all.map(o => [dt(o.request), dt(o.post), o.page, o.campaign, o.deliverable, o.live,
    o.type, o.source, o.status, o.from, o.slack || '', o.group || '', o.why, o.key,
    o.likes === undefined ? '' : o.likes, o.comments === undefined ? '' : o.comments, o.views === undefined ? '' : o.views,
    o.checked || (o.sure === false ? 'Needs check' : 'Rules'), o.trackerSaid || '', o.aiSaid || '', o.diff || '', o.fbGemini || '', o.fbClaude || '']);
  sh.clearContents();
  if (sh.getMaxColumns() < SMART_HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), SMART_HEADERS.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, SMART_HEADERS.length).setValues([SMART_HEADERS]);
  if (out.length) sh.getRange(2, 1, out.length, SMART_HEADERS.length).setValues(out);
  return { total: out.length, slack: slackReqs.length, whatsapp: waReqs };
}

// ---------- WhatsApp: upload → log → requests ----------
function waSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(WA_TAB);
  if (!sh) { sh = ss.insertSheet(WA_TAB); sh.setFrozenRows(1); }
  if (sh.getRange(1, WA_HEADERS.length).getValue() !== WA_HEADERS[WA_HEADERS.length - 1]) sh.getRange(1, 1, 1, WA_HEADERS.length).setValues([WA_HEADERS]);
  return sh;
}

// ---------- what has already been read (so it is never read twice) ----------
function coverage(key) {
  const p = PropertiesService.getScriptProperties();
  let c = JSON.parse(p.getProperty('COVER_' + key) || 'null');
  if (!c) {   // backfills done before this was added
    const lb = JSON.parse(p.getProperty('LAST_BF_' + key) || 'null');
    c = lb ? [[Math.floor(new Date(lb.from + 'T00:00:00+05:30').getTime() / 1000), Math.floor(new Date(lb.finished).getTime() / 1000)]] : [];
  }
  return c;
}
function addCoverage(key, a, b) {
  const c = coverage(key).concat([[a, b]]).sort((x, y) => x[0] - y[0]);
  const m = [];
  c.forEach(iv => { const l = m[m.length - 1]; if (l && iv[0] <= l[1] + 60) l[1] = Math.max(l[1], iv[1]); else m.push(iv.slice()); });
  PropertiesService.getScriptProperties().setProperty('COVER_' + key, JSON.stringify(m));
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
function saveHistory(h) { PropertiesService.getScriptProperties().setProperty('HISTORY', JSON.stringify(h.slice(-10))); }
function addHistory(e) {
  const h = history(); e.id = String(Date.now()); e.started = new Date().toISOString(); h.push(e); saveHistory(h); return e.id;
}
function updateHistory(id, patch) {
  const h = history(); const e = h.find(x => x.id === id); if (!e) return; Object.assign(e, patch); saveHistory(h);
}
function historyStatus() {
  const fmt = iso => Utilities.formatDate(new Date(iso), CONFIG.TZ, 'd MMM, h:mm a');
  const dmy = d => d ? d.split('-').reverse().join('-') : '';
  const bf = JSON.parse(PropertiesService.getScriptProperties().getProperty('BACKFILL') || '{}');
  const lines = history().slice(-5).reverse().map((e, i) => {
    let st;
    if (e.state === 'done') st = '✅ done ' + fmt(e.finished) + (e.result ? ' – ' + e.result : '');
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
  q.push({ files: body.files || [], user: body.user, channel: body.channel, from: from, to: to });
  p.setProperty('WA_QUEUE', JSON.stringify(q));
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runWhatsApp')) ScriptApp.newTrigger('runWhatsApp').timeBased().after(5 * 1000).create();
  return { ok: true };
}

function runWhatsApp() { return guard('runWhatsApp', runWhatsApp_); }
function runWhatsApp_() {
  loadPages();
  RUN_START = Date.now();
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runWhatsApp') ScriptApp.deleteTrigger(t); });
  const p = PropertiesService.getScriptProperties();
  const q = JSON.parse(p.getProperty('WA_QUEUE') || '[]');
  p.deleteProperty('WA_QUEUE');
  q.forEach(job => {
    const nm = job.files.map(f => f.name.replace(/\.(zip|txt)$/i, '').replace(/^WhatsApp Chat (with|-)\s*/i, '')).join(', ');
    setWaStatus('reading ' + nm);
    const hid = addHistory({ kind: 'WhatsApp', what: nm, from: job.from || '', to: job.to || '', state: 'running' });
    let newMsgs = 0;
    const lines = [];
    const groups = [];
    job.files.forEach(f => {
      try {
        const r = readWhatsAppFile(f, job.from, job.to);
        newMsgs += r.added;
        groups.push(r.group);
        lines.push(r.read ? `*${r.group}*: ${r.read} messages read, ${r.added} new` : `*${r.group}*: already read for these dates – nothing new`);
      } catch (e) { lines.push(`*${f.name}*: could not read it (${e.message})`); }
    });
    let summary = '';
    try {
      const res = buildSmartTab(true);
      groups.forEach(g => {
        const mine = res.whatsapp.filter(o => o.group === g && (o.request || o.post));
        const live = mine.filter(o => o.status === 'Live').length;
        const pend = mine.filter(o => o.status === 'Pending').length;
        const since = job.from || WA_START;
        const endT = job.to ? new Date(job.to + 'T23:59:59+05:30').getTime() / 1000 : Infinity;
        const inRange = mine.filter(o => (o.requestTs || 0) >= new Date(since + 'T00:00:00+05:30').getTime() / 1000 && (o.requestTs || 0) <= endT);
        summary += `\n• ${g}: ${inRange.length} requests ${job.to ? 'from ' + since.split('-').reverse().join('-') + ' to ' + job.to.split('-').reverse().join('-') : 'since ' + since.split('-').reverse().join('-')} (${inRange.filter(o => o.status === 'Live').length} live, ${inRange.filter(o => o.status === 'Pending').length} pending)`;
      });
    } catch (e) { summary = '\nCould not rebuild Smart requests: ' + e.message; }
    if (LINKS_LEFT > 0) {
      summary += `\n⏳ Still checking ${LINKS_LEFT} Instagram link(s) to match live posts – this continues by itself and I'll message you when it's finished.`;
      p.setProperty('NOTIFY_WHEN_CHECKED', job.channel || '');
    }
    setWaStatus(nm + ' finished');
    updateHistory(hid, { state: 'done', finished: new Date().toISOString(),
      result: newMsgs + ' new messages' + (lines.some(l => /could not/.test(l)) ? ' (some files could not be read)' : '') });
    if (job.channel) {
      try { slack('chat.postMessage', { channel: job.channel, text: ':white_check_mark: WhatsApp chat read.\n' + lines.join('\n') + summary + '\nSee the *Smart requests* tab.' }); } catch (e) {}
    }
  });
}

function readWhatsAppFile(f, from, to) {
  const res = UrlFetchApp.fetch(f.url, { headers: { Authorization: 'Bearer ' + CONFIG.SLACK_BOT_TOKEN }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('download failed (' + res.getResponseCode() + ') – does the app have files:read?');
  let blob = res.getBlob();
  let name = f.name || '';
  if (/\.zip$/i.test(name) || blob.getContentType() === 'application/zip') {
    const txt = Utilities.unzip(blob.setContentType('application/zip')).filter(b => /\.txt$/i.test(b.getName()))[0];
    if (!txt) throw new Error('no .txt chat inside the zip');
    blob = txt; name = txt.getName();
  }
  const group = name.replace(/\.(txt|zip)$/i, '').replace(/^WhatsApp Chat (with|-)\s*/i, '').trim();
  // Window = the chosen dates + the 10 days before them, read in full every time (no duplicates are saved).
  const winStart = from ? new Date(from + 'T00:00:00+05:30').getTime() / 1000 - 10 * 86400 : 0;
  const winEnd = to ? new Date(to + 'T23:59:59+05:30').getTime() / 1000 : Math.floor(Date.now() / 1000);
  const todo = [[winStart, winEnd]];
  const msgs = WA.parse(blob.getDataAsString('UTF-8'), group).filter(m => todo.some(g => m.t >= g[0] && m.t <= g[1]));
  const sh = waSheet();
  const last = sh.getLastRow();
  const have = new Set(last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => r[0]) : []);
  const now = "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  const rows = [];
  msgs.forEach(m => {
    const k = WA.keyOf(m);
    if (have.has(k)) return;
    have.add(k);
    rows.push([k, "'" + WA.fmt(m.t), group, m.from, m.text.slice(0, 5000), WA.links(m.text).map(c => c.url).join('\n'), m.t, now,
      reviewFlag(m.text, /https?:|<media omitted>|\.(pdf|mp4|jpe?g|png)\b/i.test(m.text))]);
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, WA_HEADERS.length).setValues(rows);
  addCoverage('WA_' + group, winStart, winEnd);
  return { group, read: msgs.length, added: rows.length };
}

function buildWhatsAppRequests(words, shares, data) {
  words = words || readWords();
  if (!data) {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WA_TAB);
    if (!sh || sh.getLastRow() < 2) return [];
    data = sh.getRange(2, 1, sh.getLastRow() - 1, WA_HEADERS.length).getValues();
  }
  if (!data.length) return [];
  const startT = new Date(WA_START + 'T00:00:00+05:30').getTime() / 1000;
  const byGroup = {};
  data.forEach((r, i) => {
    const m = { key: String(r[0]), t: Number(r[6]), n: i, from: String(r[3]), text: applyShares(String(r[4]), shares || {}), group: String(r[2]) };
    (byGroup[m.group] = byGroup[m.group] || []).push(m);
  });
  // look up the Instagram links once (owner + post time) so links can be matched to pages
  const { sh: csh, map } = igCache();
  const add = [];
  let calls = 0, more = false;
  Object.keys(byGroup).forEach(g => byGroup[g].forEach(m => {
    if (m.t < startT - 10 * 86400) return;
    WA.links(m.text).forEach(c => {
      if (c.kind === 'story' || map[c.code]) return;
      if (!timeLeft()) { more = true; LINKS_LEFT++; return; }
      calls++;
      const info = igLookup(c.url);
      if (info) { map[c.code] = info; add.push(cacheRow(c.code, info)); }
      Utilities.sleep(300);
    });
  }));
  if (add.length) csh.getRange(csh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
  if (more) markSmartDirty(); // more links left – continue in the next run

  const out = [];
  out.skipped = [];
  const aiFrom = new Date(CONFIG.AI_FROM + 'T00:00:00+05:30').getTime() / 1000;
  Object.keys(byGroup).forEach(g => {
    const rows = WA.build(byGroup[g], { group: g, names: WA_NAMES, words: words, team: words.team, ownerOf: code => map[code] ? { user: map[code].user, at: map[code].epoch || 0 } : null });
    rows.forEach(o => {
      if ((o.requestTs || 0) < startT) return;
      const from = String(o.from || '').replace(/\s*WLDD\s*$/i, '');
      o.from = from;
      // Rule: never FOC here. FOC only once a post has been live 10 days with no portal card – Claude's daily check sets that.
      o.type = !/rahul/i.test(g) && WA_EXTERNAL_PEOPLE.test(from) ? 'External' : 'Internal';
      o.source = 'WhatsApp';
      out.push(o);
    });
    waSkipped(byGroup[g], g, rows, words, aiFrom).forEach(x => out.skipped.push(x));
  });
  return out;
}

// WhatsApp messages the rules did NOT turn into a request (page team and plain chatter left out).
// The same person's messages within 20 minutes are one item; the messages around it go along as context.
function waSkipped(msgs, group, rows, words, fromT) {
  const used = '\n' + rows.map(o => String(o.text || '')).join('\n') + '\n';
  const list = msgs.slice().sort((a, b) => a.t - b.t || a.n - b.n);
  const media = t => String(t).replace(/<media omitted>/ig, ' ').trim();
  const blocks = [], last = {};
  list.forEach((m, i) => {
    if (m.t < fromT || WA.isTeam(m.from, words.team)) return;
    const b = last[m.from];
    if (b && m.t - b.lastT <= 20 * 60) { b.msgs.push(m); b.lastT = m.t; b.end = i; return; }
    blocks.push(last[m.from] = { msgs: [m], lastT: m.t, start: i, end: i });
  });
  const pages = WA.pagesIn(group);
  return blocks.filter(b => {
    if (b.msgs.some(m => media(m.text) && used.indexOf(m.text.slice(0, 200)) >= 0)) return false;       // already part of a request row
    return b.msgs.some(m => reviewFlag(media(m.text), WA.links(m.text).length > 0) === 'Yes');
  }).map(b => {
    const m0 = b.msgs[0], text = b.msgs.map(m => m.text).join('\n');
    const named = WA.pagesIn(text);
    return { key: m0.key, requestTs: m0.t, request: WA.fmt(m0.t), page: named[0] || (pages.length === 1 ? pages[0] : ''), from: String(WA_NAMES[m0.from] || m0.from).replace(/\s*WLDD\s*$/i, ''),
      slack: '', group: group, source: 'WhatsApp', text: text.slice(0, 1500), files: '', sureSkip: true, why: 'no request found by the rules', replies: b.msgs.length,
      type: !/rahul/i.test(group) && WA_EXTERNAL_PEOPLE.test(m0.from) ? 'External' : 'Internal',
      thread: list.slice(Math.max(0, b.start - 5), b.end + 7).filter(m => b.msgs.indexOf(m) < 0).map(m => m.from + ': ' + m.text.slice(0, 200)).join('\n') };
  });
}


// ---------- Instagram lookup (ScrapeCreators) ----------
// For every live post/reel link: real type (Carousel / Reel / Post), real post time and the account it is on.
// Each link is looked up once and kept in the "IG cache" tab, so credits are spent only on new links.
const IG_CACHE_TAB = 'IG cache';
// Instagram look-ups stop ~4.5 min into a run (Google stops scripts at 6 min); the rest continue in the next run.
let RUN_START = Date.now();
let LINKS_LEFT = 0;   // Instagram links still to check after this run
function timeLeft() { return Date.now() - RUN_START < 270 * 1000; }

function igCache() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(IG_CACHE_TAB);
  if (!sh) { sh = ss.insertSheet(IG_CACHE_TAB); sh.setFrozenRows(1); }
  sh.getRange(1, 1, 1, 9).setValues([['Code', 'Type', 'Posted at (IST)', 'Account', 'Checked at', 'Posted epoch', 'Likes', 'Comments', 'Views']]);
  const last = sh.getLastRow();
  const map = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 9).getValues().forEach((r, i) => {
    // failed earlier – check again, unless Instagram said the post is gone or age-restricted (404 / 403)
    if (!r[3] && /^(Not found|Check failed)/.test(String(r[1])) && !/\((403|404)\)/.test(String(r[1]))) return;
    map[r[0]] = { type: r[1], at: String(r[2]).replace(/^'/, ''), user: r[3], epoch: Number(r[5]) || 0, likes: r[6], comments: r[7], views: r[8], row: i + 2,
      checked: istEpoch(String(r[4]).replace(/^'/, '')) };
  });
  return { sh, map };
}

// 'dd-MM-yyyy h:mm a' (IST) → unix seconds; 0 if unreadable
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

function igLookup(url) {
  const res = UrlFetchApp.fetch('https://api.scrapecreators.com/v1/instagram/post?url=' + encodeURIComponent(url), {
    headers: { 'x-api-key': CONFIG.SCRAPE_KEY }, muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  const body = res.getContentText();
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
  const user = (m.owner && m.owner.username) || (m.user && m.user.username) || '';
  // counts at the time of the check; '-' = Instagram hides it / not available (so it is not asked for again)
  const num = (...v) => { for (let i = 0; i < v.length; i++) if (typeof v[i] === 'number' && v[i] >= 0) return v[i]; return '-'; };
  const cnt = x => (x && typeof x === 'object') ? x.count : x;
  const likes = num(cnt(m.edge_media_preview_like), cnt(m.edge_liked_by), m.like_count);
  const comments = num(cnt(m.edge_media_to_parent_comment), cnt(m.edge_media_to_comment), m.comment_count);
  let views = isVideo ? num(m.video_play_count, m.video_view_count, m.play_count, m.view_count) : '-';
  // counts are kept only once the post is 7 days old (final numbers); younger posts get them on a later run
  if (ts && Date.now() / 1000 - ts < 7 * 86400) return { type, at, user, epoch: ts, likes: '', comments: '', views: '' };
  return { type, at, user, epoch: ts, likes, comments, views };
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
    const stale = info && info.user && !/\(40[34]\)/.test(String(info.type)) && info.epoch >= 1796063400 &&
      nowS - info.epoch >= 7 * 86400 && (info.likes === '' || (info.checked || 0) < info.epoch + 7 * 86400);
    if ((!info || stale) && !timeLeft()) { moreSlack = true; LINKS_LEFT++; }
    if ((!info || stale) && timeLeft()) {
      calls++;
      const fresh = igLookup(c.url);
      if (!info) { info = fresh; if (info) { map[c.code] = info; add.push(cacheRow(c.code, info)); } }
      else if (fresh && fresh.user) { fresh.row = info.row; map[c.code] = info = fresh; sh.getRange(info.row, 1, 1, 9).setValues([cacheRow(c.code, fresh)]); }
      Utilities.sleep(300);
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
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 9).setValues(add);
  if (moreSlack) markSmartDirty();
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
  const ss = SpreadsheetApp.getActiveSpreadsheet();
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
  const out = { team: [], req: [], not: [], examples: [], checks: {}, gem: {}, rules: {} };
  let sh;
  try { sh = wordsSheet(); } catch (e) { return out; }
  const last = sh.getLastRow();
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, WORDS_HEADERS.length).getValues().forEach((r, i) => {
    const type = String(r[0]).trim().toLowerCase(), text = String(r[1]).trim(), status = String(r[5]);
    if (/^(request|not a request)$/.test(type)) out.rules[text.toLowerCase()] = 1;   // known, whatever its status
    // the AI's latest answer for each message, also when Claude rejected it (shown in "Gemini said", never asked twice)
    if (type === 'check' && text && !/claude/i.test(String(r[4]) + ' ' + status)) {
      try { out.gem[text] = { answer: JSON.parse(String(r[2])), row: i + 2, model: String(r[4]), rejected: /rejected/i.test(status) }; } catch (e) {}
    }
    if (!text || /rejected|suggested/i.test(status)) return;   // "Suggested" rules wait for Claude's OK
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
  if (CONFIG.SCRAPE_KEY && !/PASTE_/.test(CONFIG.SCRAPE_KEY)) {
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

// Look up (once) the posts linked in the last 45 days, so the tracker knows which page each live link is on.
function prefetchOwners(rows) {
  if (!CONFIG.SCRAPE_KEY || /PASTE_/.test(CONFIG.SCRAPE_KEY)) return;
  const since = Date.now() / 1000 - 45 * 86400;
  const { map } = igCache();
  const codes = {};
  rows.forEach(r => {
    if (Number(String(r[0]).split('|')[1]) < since) return;
    String(r[5] + '\n' + r[6]).replace(/https?:\/\/(?:www\.)?instagram\.com\/[^\s|>]+/g, u => { const c = SMART.igCode(u); if (c && c.kind !== 'story' && !map[c.code]) codes[c.code] = c.url; return u; });
  });
  const add = [];
  Object.keys(codes).forEach(code => {
    if (!timeLeft() || add.length >= 40) { LINKS_LEFT++; return; }
    const info = igLookup(codes[code]);
    if (info) add.push(cacheRow(code, info));
    Utilities.sleep(300);
  });
  if (add.length) { const { sh } = igCache(); sh.getRange(sh.getLastRow() + 1, 1, add.length, 9).setValues(add); }
  if (LINKS_LEFT) markSmartDirty();
}

// ===================== GEMINI CHECK =====================
// Step 1: the Smart tracker (rules) makes the draft. Step 2 (here): Gemini or, when it is busy / used up, the next model
// checks EVERYTHING from CONFIG.AI_FROM on: every draft row (also the ones the rules were sure about, also live ones) and the
// messages the rules skipped (only the page team's own messages and plain chatter are left out). Step 3: Claude checks both.
//  - "Tracker said" / "Gemini said" / "Difference" in Smart requests show both answers side by side.
//  - Rules unsure -> the AI's answer is used. Rules sure but the AI disagrees -> the tracker's row stays as it is and
//    "Checked by" says "Disagree - Claude decides".
//  - On a difference Gemini writes feedback for the tracker ("Gemini feedback"); Claude's answer and feedback come from its own
//    check rows ("Claude feedback") and always win. Phrases Gemini suggests against a sure rule are used only after Claude's OK.
//  - Answers are saved in "Tracker words" (type check). A row is checked again only when it changes (goes live, new replies ...).
var LEARN = (function () {
  var PER_RUN = 15;

  function haveKey() { return CONFIG.GEMINI_KEY && !/PASTE_/.test(CONFIG.GEMINI_KEY); }
  function usage() {
    var p = PropertiesService.getScriptProperties();
    var day = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');   // Google's free limit resets at midnight Pacific
    var u = {}; try { u = JSON.parse(p.getProperty('GEMINI_USE') || '{}'); } catch (e) {}
    if (u.day !== day) u = { day: day, n: 0 };
    return u;
  }
  function saveUsage(u) { PropertiesService.getScriptProperties().setProperty('GEMINI_USE', JSON.stringify(u)); }

  // Free models, best first. Each has its own limits (AI Studio → Rate limit): rpm = per minute, rpd = per day.
  // Failed tries count towards the limit too, so a busy model is not retried – the next model is used.
  var MODEL_LIST = [
    { id: 'gemini-3.8-flash', rpm: 5, rpd: 20 },
    { id: 'gemini-3.6-flash', rpm: 5, rpd: 20 },
    { id: 'gemini-3-flash', rpm: 5, rpd: 20 },
    { id: 'cf-deepseek-v4-flash', cf: '@cf/deepseek-ai/deepseek-v4-flash-0731', rpm: 20, rpd: 60 },   // Cloudflare's free AI, through the bot
    { id: 'nvidia', nv: true, rpm: 30, rpd: 300 },            // NVIDIA's free models; used only when NVIDIA_KEY is set (Project Settings → Script properties)
    { id: 'gemini-3.5-flash-lite', rpm: 15, rpd: 500 },
    { id: 'gemini-3.1-flash-lite', rpm: 15, rpd: 500 },
    { id: 'gemma-4-31b-it', rpm: 30, rpd: 14400 },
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

  // NVIDIA (build.nvidia.com): the key is kept in Script properties, so pasting new code never removes it.
  function nvKey() { return PropertiesService.getScriptProperties().getProperty('NVIDIA_KEY') || ''; }
  // best Nemotron model in NVIDIA's own list (or the one in the NVIDIA_MODEL property); looked up once a day
  function nvModel(st) {
    var own = PropertiesService.getScriptProperties().getProperty('NVIDIA_MODEL');
    if (own) return own;
    if (st.nvModel) return st.nvModel;
    var r = UrlFetchApp.fetch('https://integrate.api.nvidia.com/v1/models', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + nvKey() } });
    if (r.getResponseCode() !== 200) return '';
    var ids = (JSON.parse(r.getContentText()).data || []).map(function (x) { return String(x.id); })
      .filter(function (x) { return /nemotron/i.test(x) && !/embed|rerank|reward|guard|safety|vl\b|vision|parse|retriev|ocr|speech|voice/i.test(x); });
    var rank = function (x) { return (/ultra/i.test(x) ? 300 : /super/i.test(x) ? 400 : /nano/i.test(x) ? 100 : 50) + Number((/nemotron-(\d+)(?!\d*b)/i.exec(x) || [0, 0])[1]) * 10; };
    ids.sort(function (x, y) { return rank(y) - rank(x); });
    return (st.nvModel = ids[0] || '');
  }
  function post(url, body, headers) {
    var r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: headers || {}, payload: JSON.stringify(body) });
    return { code: r.getResponseCode(), body: r.getContentText() };
  }

  // Asks the best model that is free right now. only = test just this model (testModels).
  // Every failure is remembered in st.err, so testModels can show why a model was skipped.
  function ask(prompt, only) {
    var st = dayState(), busy = '';
    st.err = st.err || {}; st.until = st.until || {};
    try {
      for (var i = 0; i < MODEL_LIST.length; i++) {
        var m = MODEL_LIST[i];
        if (only && m.id !== only) continue;
        if (m.nv && !nvKey()) { st.err[m.id] = 'no NVIDIA_KEY in Script properties'; continue; }
        if (!only && (st.out[m.id] || (st.used[m.id] || 0) >= m.rpd || (st.until[m.id] || 0) > Date.now())) continue;   // used up today / failed a short while ago
        // stay under the per-minute limit (+1 s spare)
        var gap = Math.ceil(60000 / m.rpm) + 1000, wait = (lastCall[m.id] || 0) + gap - Date.now();
        if (wait > 0) Utilities.sleep(wait);
        lastCall[m.id] = Date.now();
        st.used[m.id] = (st.used[m.id] || 0) + 1;
        var r = null, txt = '', name = m.id;
        var fail = function (why, minutes) { st.err[m.id] = String(why).slice(0, 250); if (minutes) st.until[m.id] = Date.now() + minutes * 60000; };
        try {
          if (m.cf) {
            r = post(CONFIG.WORKER_URL + '/ai', { secret: CONFIG.SHARED_SECRET, model: m.cf, prompt: prompt });
            if (r.code === 401) { fail(/bad signature/i.test(r.body) ? 'the Cloudflare bot is an old version without /ai – deploy it again' : 'SHARED_SECRET in Cloudflare and in Code.gs are different', 60); continue; }
            if (r.code === 429) { st.out[m.id] = 1; fail('free daily limit used: ' + r.body); continue; }
            if (r.code !== 200) { fail(r.code + ': ' + r.body, 15); if (r.code >= 500) busy = m.id + ' busy'; continue; }
            txt = (JSON.parse(r.body) || {}).text;
          } else if (m.nv) {
            var nm = nvModel(st);
            if (!nm) { fail('no Nemotron model found for this key', 60); continue; }
            name = nm;
            r = post('https://integrate.api.nvidia.com/v1/chat/completions', { model: nm, temperature: 0, max_tokens: 3000,
              messages: [{ role: 'system', content: 'Reply with one JSON object only, no other text.' }, { role: 'user', content: prompt }] }, { Authorization: 'Bearer ' + nvKey() });
            if (r.code === 429) { fail('per-minute limit', 2); busy = m.id + ' per-minute limit'; continue; }
            if (r.code !== 200) { fail(r.code + ': ' + r.body, r.code >= 500 ? 15 : 60); if (r.code >= 500) busy = m.id + ' busy'; continue; }
            var ch = (JSON.parse(r.body).choices || [])[0];
            txt = ch && ch.message && ch.message.content || '';
          } else {
            // Google's exact model name can carry "-preview" / "-latest": try the variants once, remember the one that works
            st.idOf = st.idOf || {};
            var names = st.idOf[m.id] ? [st.idOf[m.id]] : [m.id, m.id + '-preview', m.id + '-latest'], none = false;
            for (var v = 0; v < names.length; v++) {
              r = post('https://generativelanguage.googleapis.com/v1beta/models/' + names[v] + ':generateContent?key=' + encodeURIComponent(CONFIG.GEMINI_KEY),
                { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } });
              none = r.code === 404 || (r.code === 400 && /not found|not supported|invalid model/i.test(r.body));
              if (!none) { st.idOf[m.id] = names[v]; break; }
            }
            if (none) { st.used[m.id]--; fail('model name not available on this key', 360); continue; }
            if (r.code === 429) {
              if (/per.?day|PerDay|daily/i.test(r.body)) { st.out[m.id] = 1; fail('free daily limit used (new limit at midnight Pacific = afternoon in India)'); }
              else { busy = m.id + ' per-minute limit'; fail('per-minute limit', 2); }
              continue;
            }
            if (r.code === 503 || r.code === 500) { busy = m.id + ' busy'; fail('Google says the model is overloaded (' + r.code + ')', 5); continue; }
            if (r.code !== 200) { fail(r.code + ': ' + r.body, 60); if (only) continue; throw new Error('Gemini ' + r.code + ' (' + m.id + '): ' + r.body.slice(0, 200)); }
            var j = JSON.parse(r.body);
            txt = j.candidates && j.candidates[0] && j.candidates[0].content && (j.candidates[0].content.parts || []).map(function (x) { return x.text || ''; }).join('');
          }
        } catch (e) {
          if (/^Error: Gemini \d/.test(String(e))) throw e;
          fail('call failed: ' + e, 15); busy = m.id + ' busy'; continue;
        }
        var out = parseJson(txt);
        if (!out) { fail('answer was not JSON: ' + String(txt).slice(0, 120)); busy = m.id + ' busy'; continue; }    // unreadable answer → next model
        delete st.err[m.id]; delete st.until[m.id];
        out._model = name;
        return out;
      }
    } finally { saveDay(st); }
    if (only) return null;
    if (!busy) return { limit: true };          // every model's free daily quota used up
    throw new Error('Gemini busy (' + busy + ') – try again later');
  }
  // one line per model: works / why not
  function testAll() {
    return MODEL_LIST.map(function (m) {
      var t = Date.now(), a = null, e = '';
      try { a = ask('Reply with exactly this JSON: {"is_request": true, "reason": "test"}', m.id); } catch (x) { e = String(x); }
      var st = dayState();
      return [m.id, a ? 'WORKS (' + Math.round((Date.now() - t) / 1000) + ' s)' + (a._model !== m.id ? ' – ' + a._model : '') : 'FAILS – ' + ((st.err || {})[m.id] || e || 'no answer'), (st.used[m.id] || 0) + ' calls today'];
    });
  }

  function prompt(item, words) {
    var ex = words.examples.slice(-30).map(function (e) { return '- Message: ' + e.text.slice(0, 300) + '\n  Right answer: ' + e.answer + (e.why ? ' (' + e.why + ')' : ''); }).join('\n');
    return [
      'You check campaign requests for a group of Indian meme Instagram pages ("DP pages"). Simple rules made a first draft; you decide like a careful person on the campaign team. Reply in JSON only.',
      'Our pages (Instagram usernames): ' + PAGE_USERS.join(', ') + '.',
      'The Slack channel or WhatsApp group decides the page when no page is named. The Fresh Indian Memes channel covers freshindianmemes, sarcaxmind, tandoorimemes and totalchutzpa. A page-specific group (e.g. "The Indian Memes Internal") = that page.',
      'A REQUEST is an ask to post / take live / reshare on one of our pages: a brief, an asset or creative to go live, "take it live", "kar dena live", a story or extra post asked inside a thread. Every page and every story ask is its own request. A clear ask is a request even if it never went live.',
      'A live link of one of our pages is ALWAYS a campaign: a row with a live_link is a request, even if the message is only the link (it answers an earlier ask).',
      'NOT a request: approving a draft ("this one is gtg", "which one is approved"), "please check", "please brief here / X will be your POC" intros, edits to a post already live (move slide, change caption, tag someone, remove something, use this music), chasing a live link ("live link pls"), insight requests, status updates ("not live yet"), the page team talking, a WhatsApp message about a Slack campaign (that is an insight request), a request moved to another channel ("share this in the FIM channel").',
      'Never change facts you are not asked about: the live link, which page a link belongs to and the post time come from Instagram.',
      ex ? 'Past mistakes and their right answers (learn from these):\n' + ex : '',
      'Message to check:\n' + JSON.stringify(item, null, 1),
      'other_rows lists the requests that already have their own row for the same thread. If the only ask in a skipped message already has a row there, answer is_request false. In "missing" list asks of the message or thread that have NO row yet (e.g. "also as a story" with only a post row); empty if none.',
      'Check the draft critically and give your own answer; do not just repeat the draft.',
      'Answer ONLY for this one row and its page (page_by_channel / draft.page), as ONE JSON object – never a list, even if the message names several pages.',
      'Answer with exactly this JSON: {"is_request": true or false, "page": "<instagram username of our page, or empty>", "campaign": "<brand / campaign name, or empty>", "deliverable": "Post|Reel|Carousel|Story|", "status": "Pending|Live|On hold|Cancelled|Rejected by client|", "reason": "<one short sentence>", "missing": "<asks without a row, short, or empty>", "feedback": "<only if the draft is wrong or incomplete: what the rules got wrong, why, and how the rules should decide next time, max 40 words; else empty>", "rule": {"type": "request|not a request|", "phrase": "<2-6 words copied exactly from the message that show the answer, so simple rules can learn it; empty if no clear phrase>"}}',
    ].filter(String).join('\n\n');
  }

  function itemOf(o, isRow) {
    return {
      source: o.source || (String(o.key).indexOf('WA|') === 0 ? 'WhatsApp' : 'Slack'),
      channel_or_group: o.group || (o.slack ? 'Slack channel of page ' + o.page : ''),
      page_by_channel: o.page, from: o.from, time: o.request || o.post,
      message: String(o.text || '').slice(0, 1500), thread_replies: String(o.thread || '').slice(-4000), files: o.files || '', other_rows: o.others || [],
      draft: isRow ? Object.assign({ live_link: o.live || '', why: o.why }, o.draft || { is_request: true, page: o.page, campaign: o.campaign, deliverable: o.deliverable, status: o.status })
        : { is_request: false, why: 'rules skipped it: ' + o.why },
    };
  }

  function apply(o, a, by) {
    if (!a) return;
    var why = (by === 'Claude' ? 'Claude: ' : 'Gemini: ') + String(a.reason || '').slice(0, 120);
    // a live link of our page is always a campaign: only Claude can overrule that
    if (a.is_request === false && (!o.live || by === 'Claude')) { o.status = 'Not a request'; o.why += '; ' + why; o.checked = by; return; }
    if (a.is_request === false) { o.why += '; ' + why + ' (kept: it has a live link)'; o.checked = by; return; }
    if (a.campaign && (!o.campaign || o.campaign === 'Not named' || by === 'Claude')) o.campaign = String(a.campaign).slice(0, 80);
    if ((!o.live || PAGE_USERS.indexOf(o.page) < 0) && a.page && PAGE_USERS.indexOf(a.page) >= 0) o.page = a.page;
    if (!o.live && a.deliverable) o.deliverable = a.deliverable;
    if (!o.live && /^(Pending|On hold|Cancelled|Rejected by client)$/.test(a.status || '')) o.status = a.status;
    o.why += '; ' + why; o.checked = by;
  }
  function rowFrom(c, a, by) {
    return { requestTs: c.requestTs, request: c.request, post: '', page: (a.page && PAGE_USERS.indexOf(a.page) >= 0) ? a.page : (c.page || 'page not mentioned'),
      campaign: a.campaign || 'Not named', deliverable: a.deliverable || '', live: '', status: /^(On hold|Cancelled|Rejected by client)$/.test(a.status || '') ? a.status : 'Pending',
      from: c.from, slack: c.slack, group: c.group || '', key: c.key, type: c.type || 'Internal', source: c.source || 'Slack',
      why: 'missed by the rules (' + c.why + '); ' + (by === 'Claude' ? 'Claude: ' : 'Gemini: ') + String(a.reason || '').slice(0, 120), checked: by, sure: true };
  }

  // ---------- tracker vs AI ----------
  // a phrase with a person's or page's name in it is no general rule
  function hasName(ph, team) {
    var flat = ph.replace(/[^a-z0-9]/g, '');
    return (team || []).some(function (n) { var f = String(n).toLowerCase().split(/\s+/)[0]; return f.length >= 3 && ph.split(/[^a-z0-9]+/).indexOf(f) >= 0; }) ||
      PAGE_USERS.some(function (p) { return flat.indexOf(p.replace(/[^a-z0-9]/g, '')) >= 0; });
  }
  function snap(o) { return { is_request: true, page: o.page || '', campaign: o.campaign || '', deliverable: o.deliverable || '', status: o.status || '' }; }
  // changes when the tracker's draft changes or new replies arrive → the row is checked again
  function print(o) { var d = o.draft; return [d.is_request ? 1 : 0, d.page, d.campaign, d.deliverable, d.status, o.live || '', o.replies || 0].join('~'); }
  function same(a, b) {
    var n = function (x) { return String(x || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, ''); };
    a = n(a); b = n(b);
    return a === b || (a.length > 2 && b.length > 2 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0));
  }
  // list of differences; for a live post the page, type and status come from Instagram, so only request / campaign are compared
  function compare(o, a) {
    var d = o.draft, out = [];
    if (d.is_request !== a.is_request) out.push({ f: 'request', t: 'Request: ' + (d.is_request ? 'yes' : 'no') + ' → ' + (a.is_request ? 'yes' : 'no') });
    else if (a.is_request) {
      if (!o.live && a.page && PAGE_USERS.indexOf(a.page) >= 0 && a.page !== d.page) out.push({ f: 'page', t: 'Page: ' + d.page + ' → ' + a.page });
      if (!o.live && a.deliverable && a.deliverable !== d.deliverable) out.push({ f: 'deliverable', t: 'Deliverable: ' + (d.deliverable || 'blank') + ' → ' + a.deliverable });
      if (!o.live && a.status && a.status !== d.status) out.push({ f: 'status', t: 'Status: ' + d.status + ' → ' + a.status });
      if (!noName(a.campaign) && !same(a.campaign, d.campaign === 'Not named' ? '' : d.campaign)) out.push({ f: 'campaign', t: 'Campaign: ' + (d.campaign || 'Not named') + ' → ' + a.campaign });
    }
    var storyRow = (d.deliverable === 'Story' || (o.others || []).some(function (x) { return x.split(' | ').indexOf('Story') >= 0; })) && /stor(y|ies)/i.test(String(a.missing || ''));
    if (a.missing && !storyRow && !/^(none|no|empty|n\/a|-)\.?$/i.test(String(a.missing).trim())) out.push({ f: 'missing', t: 'AI says a row is missing: ' + String(a.missing).slice(0, 150) });
    return out;
  }
  function noName(x) { return /^\s*(not named|none|n\/a|unknown|-)?\s*$/i.test(String(x || '')); }
  function said(a) { return a.is_request ? ['Request', a.page, a.campaign, a.deliverable, a.status].filter(Boolean).join(' | ') : 'Not a request'; }
  function show(row, o, a, model) {
    var df = compare(o, a);
    row.trackerSaid = o.draft.is_request ? said(o.draft) : 'Not a request (' + o.why0 + ')';
    row.aiSaid = said(a) + (a.reason ? ' – ' + String(a.reason).slice(0, 200) : '') + (model ? ' [' + String(model).replace(/^Gemini \((.*)\)$/, '$1') + ']' : '');
    row.fbGemini = df.length ? String(a.feedback || '').slice(0, 400) : '';
    row.diff = df.length ? df.map(function (x) { return x.t; }).join('; ') : 'Same';
    return df;
  }
  // the AI's answer on a draft row
  function applyAI(o, a, df) {
    var big = df.some(function (x) { return /^(request|page|deliverable|status)$/.test(x.f); });
    if (o.sure !== false && big) {                    // rules were sure: keep the tracker's row, Claude decides
      if (a.is_request && a.campaign && (!o.campaign || o.campaign === 'Not named')) o.campaign = String(a.campaign).slice(0, 80);
      o.checked = 'Disagree – Claude decides';
      return;
    }
    if (o.live && !a.is_request) { apply(o, a, 'Gemini'); o.checked = 'Disagree – Claude decides'; return; }
    apply(o, a, 'Gemini');
    o.checked = o.sure === false ? 'Gemini' : (df.length ? 'Rules + Gemini (see Difference)' : 'Rules + Gemini');
  }

  function run(rows, unsure, words) {
    var checks = words.checks || {}, gem = words.gem || {}, since = new Date(CONFIG.AI_FROM + 'T00:00:00+05:30').getTime() / 1000;
    // the tracker's own answer, kept before anything changes it
    rows.forEach(function (o) { o.draft = snap(o); o.why0 = o.why; });
    unsure.forEach(function (c) { c.draft = { is_request: false, page: c.page || '', campaign: '', deliverable: '', status: '' }; c.why0 = c.why; });
    // rows of the same Slack thread know about each other
    var base = function (o) { var m = /thread_ts=([\d.]+)/.exec(o.slack || ''); var p = String(o.key).split('|'); return p[0] === 'WA' ? p.slice(0, 3).join('|') : p[0] + '|' + (m ? Number(m[1]) : p[1]); };
    var byBase = {};
    rows.forEach(function (o) { var b = base(o); (byBase[b] = byBase[b] || []).push(o); });
    rows.concat(unsure).forEach(function (o) {
      o.others = (byBase[base(o)] || []).filter(function (x) { return x !== o; }).slice(0, 8).map(function (x) { return [x.draft.page, x.draft.deliverable, x.draft.status, x.live || ''].filter(Boolean).join(' | '); });
    });
    var has = {}; rows.forEach(function (o) { has[o.key] = 1; });

    // one item (draft row or skipped message) + the AI's answer → result; Claude's answer always wins
    function settle(t, a, model) {
      var o = t.o, k = checks[o.key], claude = k && k.by === 'Claude' ? k.answer : null;
      if (t.row) {
        var df = a ? show(o, o, a, model) : null;
        if (claude) { apply(o, claude, 'Claude'); o.fbClaude = claude.feedback || claude.reason || ''; }
        else if (a && !t.rejected) applyAI(o, a, df);
        return;
      }
      var use = claude || (a && !t.rejected ? a : null);
      if (!use || use.is_request !== true || has[o.key]) return;
      var r = rowFrom(o, use, claude ? 'Claude' : 'Gemini');
      if (a) show(r, o, a, model); else { r.trackerSaid = 'Not a request (' + o.why0 + ')'; }
      if (claude) r.fbClaude = claude.feedback || claude.reason || '';
      if (!claude && o.sureSkip) r.checked = 'Disagree – Claude decides';
      has[o.key] = 1; rows.push(r);
    }

    var todo = [];
    rows.slice().map(function (o) { return { o: o, row: true }; }).concat(unsure.map(function (c) { return { o: c, row: false }; })).forEach(function (t) {
      var g = gem[t.o.key];
      t.fp = print(t.o);
      // older answers have no fingerprint: they stay valid
      var fresh = g && g.answer && typeof g.answer.is_request === 'boolean' && (!g.answer.fp || g.answer.fp === t.fp);
      t.rejected = !!(g && g.rejected);
      if (fresh || (t.o.requestTs || 0) < since) { settle(t, fresh ? g.answer : null, fresh ? g.model : ''); if (t.row && !t.o.checked && t.o.sure === false) t.o.checked = 'Rules (unsure)'; return; }
      t.old = g; todo.push(t);
    });
    todo.sort(function (a, b) { return b.o.requestTs - a.o.requestTs; });
    var wait = function (t) { settle(t, null, ''); if (t.row && t.o.checked === 'Claude') { t.o.trackerSaid = said(t.o.draft); t.o.diff = 'AI has not checked this yet'; return; } if (t.row) { t.o.checked = 'Needs check'; t.o.trackerSaid = said(t.o.draft); t.o.diff = 'AI has not checked this yet'; } };
    if (!haveKey()) { todo.forEach(wait); return; }

    var more = false, u = usage(), sh = wordsSheet(), add = [], stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
    for (var i = 0; i < todo.length; i++) {
      var t = todo[i];
      if (u.n >= (CONFIG.GEMINI_DAILY || 500)) { wait(t); continue; }      // daily limit: Claude's check covers the rest
      if (i >= PER_RUN || !timeLeft()) { wait(t); more = true; continue; }  // more next run
      var a;
      try { a = ask(prompt(itemOf(t.o, t.row), words)); } catch (e) {
        Logger.log('Gemini: ' + e);
        for (var j = i; j < todo.length; j++) wait(todo[j]);
        more = false;
        if (/busy/.test(String(e))) busyRetry();
        break;
      }
      u.n++;
      if (a && a.limit) { u.n = CONFIG.GEMINI_DAILY || 500; wait(t); continue; }
      a = pickOne(a, t.o.page);
      if (!a || typeof a.is_request !== 'boolean') { wait(t); continue; }
      if (noName(a.campaign)) a.campaign = '';
      t.rejected = false;
      var model = 'Gemini' + (a._model ? ' (' + a._model + ')' : '');
      var df = compare(t.o, a);
      var line = ['check', t.o.key, JSON.stringify({ is_request: a.is_request, page: a.page || '', campaign: a.campaign || '', deliverable: a.deliverable || '', status: a.status || '', reason: a.reason || '', missing: a.missing || '', feedback: a.feedback || '',
        tracker: t.o.draft, difference: df.map(function (x) { return x.t; }).join('; ') || 'Same', fp: t.fp }),
        String(t.o.text || '').slice(0, 300), model, 'New', stamp];
      // checked again → the old answer's row is replaced, so the tab doesn't fill up
      if (t.old && String(sh.getRange(t.old.row, 2).getValue()) === t.o.key) sh.getRange(t.old.row, 1, 1, WORDS_HEADERS.length).setValues([line]);
      else add.push(line);
      settle(t, a, model);
      // the lesson for the rules: a short exact phrase from the message 
      // rules were unsure → used straight away; rules were sure but Gemini disagrees → only a suggestion until Claude sets it to OK
      var r = a.rule || {}, ph = String(r.phrase || '').trim().toLowerCase();
      var smart = /^gemini-3(\.\d)?-flash$|deepseek|nemotron/i.test(a._model || '');      // Flash Lite / Gemma answers are used, but don't teach rules
      var unsureItem = t.row ? t.o.sure === false : !t.o.sureSkip;
      var disagree = df.some(function (x) { return x.f === 'request'; });
      if ((unsureItem || disagree) && smart && /^(request|not a request)$/.test(r.type || '') && ph.length >= 6 && ph.length <= 60 && ph.split(/\s+/).length >= 2 &&
          String(t.o.text || '').toLowerCase().indexOf(ph) >= 0 && !words.rules[ph] && !/@|wldd|https?:/.test(ph) &&
          !hasName(ph, words.team)) {
        words.rules[ph] = 1;
        add.push([r.type, ph, '', 'Gemini, from: ' + String(t.o.text || '').slice(0, 200), 'Gemini', unsureItem ? 'New (Gemini)' : 'Suggested (Claude to approve)', stamp]);
      }
    }
    saveUsage(u);
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, WORDS_HEADERS.length).setValues(add);
    if (more) markSmartDirtyLater();
  }
  function markSmartDirtyLater() { try { markSmartDirty(); } catch (e) {} }
  // Gemini busy: run the tracker again in 5 minutes by itself (at most 24 times a day, so it can't loop forever)
  function busyRetry() {
    try {
      var p = PropertiesService.getScriptProperties();
      var day = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
      var b = {}; try { b = JSON.parse(p.getProperty('GEMINI_BUSY') || '{}'); } catch (e) {}
      if (b.day !== day) b = { day: day, n: 0 };
      if (b.n >= 24) return;
      b.n++; p.setProperty('GEMINI_BUSY', JSON.stringify(b));
      ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'runSmart') ScriptApp.deleteTrigger(t); });
      ScriptApp.newTrigger('runSmart').timeBased().after(5 * 60 * 1000).create();
    } catch (e) {}
  }
  return { run: run, prompt: prompt, itemOf: itemOf, ask: ask, pickOne: pickOne, compare: compare, testAll: testAll };
})();

// Run this from the Apps Script editor to see which AI models work and why the others don't.
// The result goes to the log, to your Slack DM and to "Tracker words" (Type "test"; the tracker ignores those rows).
function testModels() {
  const res = LEARN.testAll(), stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a'), sh = wordsSheet();
  sh.getRange(sh.getLastRow() + 1, 1, res.length, WORDS_HEADERS.length).setValues(res.map(r => ['test', 'model: ' + r[0], r[1], r[2], 'Model test', 'Test', stamp]));
  const msg = ':robot_face: AI models, in order of priority:\n' + res.map((r, i) => (i + 1) + '. ' + r[0] + ' – ' + r[1]).join('\n');
  Logger.log(msg);
  try { slack('chat.postMessage', { channel: ALERT_USER, text: msg }); } catch (e) {}
  return msg;
}

// ONE-TIME TEST (run it from the Apps Script editor): sends the December 2026 messages the rules were unsure about
// to Gemini and saves the answers in "Tracker words" as Type "test" rows (the tracker ignores them),
// so Claude can compare Gemini with the dashboard. Uses about 40–50 Gemini calls. Changes nothing else.
function testGemini() { return guard('testGemini', testGemini_); }
function testGemini_() {
  RUN_START = Date.now();
  const d = draftRows(true);
  const from = Date.UTC(2026, 11, 1) / 1000 - 19800, to = Date.UTC(2026, 11, 21, 14, 0) / 1000 - 19800;
  const items = d.all.filter(o => o.sure === false && o.requestTs >= from && o.requestTs < to).map(o => ({ o: o, row: true }))
    .concat(d.unsure.filter(c => !c.sureSkip && c.requestTs >= from && c.requestTs < to).map(c => ({ o: c, row: false })));
  const sh = wordsSheet(), add = [], stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a');
  // run it again to continue: messages already tested are skipped
  const done = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => { if (r[0] === 'test') done[r[1]] = 1; });
  const already = items.filter(t => done[t.o.key]).length;
  for (let k = items.length - 1; k >= 0; k--) if (done[items[k].o.key]) items.splice(k, 1);
  let n = 0, err = '', busySkips = 0, busyRow = 0;   // 3 busy messages in a row = Gemini is overloaded: stop and try again later
  for (let i = 0; i < items.length && i < 60; i++) {
    if (Date.now() - RUN_START > 300 * 1000) { err = 'stopped at 5 min'; break; }
    const t = items[i];
    let a = null;
    try { a = LEARN.pickOne(LEARN.ask(LEARN.prompt(LEARN.itemOf(t.o, t.row), d.words)), t.o.page); } catch (e) { err = String(e).slice(0, 150); if (/busy/.test(err)) { busySkips++; if (++busyRow >= 3) break; continue; } break; }
    busyRow = 0;
    n++;
    if (a && a.limit) { err = 'Gemini daily limit reached'; break; }
    add.push(['test', t.o.key, JSON.stringify(Object.assign({ model: (a && a._model) || '' }, a || {})), (t.row ? 'draft row: ' + t.o.page + ' | ' + t.o.campaign + ' | ' + t.o.status : 'skipped message') + ' | ' + String(t.o.text || '').slice(0, 150),
      'Gemini test', 'Test', stamp]);
  }
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, WORDS_HEADERS.length).setValues(add);
  const left = items.length - add.length;
  const p = PropertiesService.getScriptProperties();
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'testGemini') ScriptApp.deleteTrigger(t); });
  let runs = Number(p.getProperty('TEST_GEMINI_RUNS') || 0) + 1;
  let again = false;
  if (left > 0 && runs < 20 && !/daily limit/.test(err)) {
    p.setProperty('TEST_GEMINI_RUNS', String(runs));
    ScriptApp.newTrigger('testGemini').timeBased().after((busySkips ? 3 : 1) * 60 * 1000).create();   // continue by itself
    again = true;
  } else p.deleteProperty('TEST_GEMINI_RUNS');
  const msg = ':test_tube: Gemini test: ' + add.length + ' more checked now (' + (already + add.length) + ' of ' + (already + items.length) + ' in all)' +
    (busySkips ? ', ' + busySkips + ' skipped because Gemini was busy' : '') + (err && !busySkips ? ' (' + err + ')' : '') +
    (left > 0 ? (again ? '. Continuing by itself in a few minutes.' : '. Stopped (' + (err || 'too many runs') + ') – run testGemini again later.') : '. All done – tell Claude "gemini test done".');
  // only the first and the last message are sent, so Slack isn't flooded
  if (again && runs > 1) { Logger.log(msg); return msg; }
  try { slack('chat.postMessage', { channel: ALERT_USER, text: msg }); } catch (e) {}
  Logger.log(msg);
  return msg;
}

function markSmartDirty() {
  // Always one fresh "rebuild in 1 minute" (an old trigger that already fired can stay listed and block a new one).
  // Each new message pushes it back, but never beyond 3 minutes after the first unprocessed message.
  const p = PropertiesService.getScriptProperties();
  const now = Date.now();
  let since = Number(p.getProperty('SMART_DIRTY_SINCE') || 0);
  if (!since || now - since > 10 * 60 * 1000) { since = now; p.setProperty('SMART_DIRTY_SINCE', String(now)); }
  const wait = Math.max(5 * 1000, Math.min(60 * 1000, since + 180 * 1000 - now));
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runSmart') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('runSmart').timeBased().after(wait).create();
}

function runSmart() { return guard('runSmart', runSmart_); }
function runSmart_() {
  try { syncPages(); } catch (e) { Logger.log('syncPages: ' + e); }
  PropertiesService.getScriptProperties().deleteProperty('SMART_DIRTY_SINCE');
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runSmart') ScriptApp.deleteTrigger(t); });
  const res = buildSmartTab();
  const p = PropertiesService.getScriptProperties();
  const ch = p.getProperty('NOTIFY_WHEN_CHECKED');
  if (ch && LINKS_LEFT === 0) {
    p.deleteProperty('NOTIFY_WHEN_CHECKED');
    const wa = res.whatsapp || [];
    try { slack('chat.postMessage', { channel: ch, text: `:white_check_mark: All Instagram links checked. WhatsApp requests now: ${wa.filter(o => o.status === 'Live').length} live, ${wa.filter(o => o.status === 'Pending').length} pending. See the *Smart requests* tab.` }); } catch (e) {}
  }
}

// ===================== SMART TRACKER =====================
// Turns the raw "Slack log" rows into draft campaign request rows.
// Input rows: [Key, Date & time, Channel, Page, From, Text, IG links, Other links, Files, Thread, Is reply, ...]
// Plain JS (no ?. / ??) so it runs in Google Apps Script too.

var SMART = (function () {
  // People who make the content / post it (their messages are never requests).
  var PAGE_TEAM = ['Shivalika Talukdar', 'Ritik Sahu'];

  var GROUP_MINUTES = 10;        // same person, top-level, within 10 min = one request message
  var FOLLOWUP_HOURS = 24;       // a short note from the same person within 24 h = follow-up of their last request

  var RE = {
    insight: /insight/i,
    newBrief: /\b(new\s*bri?e?f|brief\b|campaign\b|take (this|it) live|go live|post (this|it|on)|please post|pls post|meme dump|carousel|reel|story|caption)/i,
    slotAsk: /\bslot\b/i,
    storyAsk: /(\b(re-?share|share|post|put|add|upload)\b[^.\n]{0,40}\bstor(y|ies)\b|\bstor(y|ies)\b[^.\n]{0,25}\b(bhi|too|also|pe|par|on)\b)/i,
    extraPostAsk: /\b(one more|another|ek aur|1 more)\s+(post|reel|carousel|static|meme dump)\b/i,
    cancel: /(don'?t|dont|do not|mat)\s+(take|post|put)[^.\n]{0,20}(live)?|\bcancel(l?ed)?\b|\bnot going live\b|\bskip(ping)?\b|\bdrop (it|this)\b/i,
    hold: /\b(please |pls )?hold\b|\bpaused?\b/i,
    rejected: /\b(client )?reject(ed)?\b/i,
    ask: /\b(take (this|it|these)? ?live|go live|please post|pls post|kindly post|post (this|it)\b|re-?share|can (you|we) (please )?(post|take|do|share)|(live|post) (kar|kr) ?(do|dena|dijiye)|meme dump|new\s*bri?e?f)\b/i,
    // "take this live ... and also as a story" = a post AND a story
    alsoStory: /\b(and|also|plus)\s+(also\s+)?((as|on|in|to)\s+)?(a\s+|the\s+)?stor(y|ies)\b|\bas (a )?(post|reel|carousel) (and|&) (a )?story\b|\bstor(y|ies)\s+(bhi|too|also|as well)\b/i,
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
  // "please replace Indian Memes for this campaign with Newsline" → cancelled for Indian Memes
  function movedAway(t, page) {
    var m = /\breplace\b([^\n]{2,60}?)\bwith\b/i.exec(String(t || ''));
    if (!m) return false;
    var flat = function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]/g, ''); };
    return String(page || '').split(/\s*\/\s*/).some(function (p) { var n = flat(p).replace(/^the/, ''); return n.length >= 5 && flat(m[1]).indexOf(n) >= 0; });
  }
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
      var nm = m[1].replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, '').replace(/\s+/g, ' ').trim();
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
    // last resort: the brand hashtags of the ask ("#Ather #Rizta" → "Ather Rizta")
    var tags = [];
    all.replace(/(?:^|\s)#([A-Za-z][A-Za-z0-9]{2,30})(?![\w-])/g, function (x, h) {
      if (!/^(ad|ads|collab|paid|meme|memes|viral|trending|reel|reels|story|post|live|today|india|explore|fyp|foryou|instagram|partnership|sponsored|promo)$/i.test(h) && tags.indexOf(h) < 0) tags.push(h);
      return x;
    });
    if (tags.length) return tags.slice(0, 2).join(' ');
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
      if (!hasAsset && RE.slotAsk.test(all) && w <= 15) { skipped.push([g, 'slot ask, no asset', w < 6]); return; }
      if (!hasAsset && !briefWords && w < 5) { skipped.push([g, 'tag / short message', w < 3 || CHATTER_ONLY(all)]); return; }
      // An older-thread style reshare: the only link is one of our own pages' posts + "story" ask
      var req = { channel: g.channel, page: g.page, from: g.from, msgs: g.msgs.slice(), files: files, extraThreads: [g], first: g.msgs[0], lastTs: ts(g.msgs[g.msgs.length - 1]), why: [] };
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
      if (RE.alsoStory.test(texts.join('\n')) && RE.ask.test(texts.join('\n').replace(RE.alsoStory, ' ')))
        items.push({ kind: 'story', ask: req.first, texts: texts, links: [], implied: true, why: ['the same message also asks for a story'] });
      var status = '', statusWhy = '';
      thr.forEach(function (m) {
        var t = String(m[5] || '');
        var team = isTeam(m[4]);
        if (!team && RE.insight.test(t)) return;
        if (!team && (RE.storyAsk.test(t) || RE.extraPostAsk.test(t))) {
          var again = RE.storyAsk.test(t) && items.filter(function (x) { return x.kind === 'story' && !x.links.length && x.ask[4] === m[4] && (x.implied || (/\?\s*$/.test(t.trim()) && words(t) <= 5)); })[0];
          if (again) { again.why.push('asked again: "' + clean(t).slice(0, 40) + '"'); return; }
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
        if (movedAway(t, req.page)) { status = 'Cancelled'; statusWhy = clean(t).slice(0, 60); }
        else if (!team) {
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
          text: (idx ? '[ask in thread] ' + it.texts.join('\n') + '\n[first message] ' : '') + texts.join('\n').slice(0, 1500),
          files: draftFiles.join(', ').slice(0, 300), replies: thr.length,
          thread: thr.slice(-25).map(function (x) { return x[4] + ': ' + String(x[5] || '').slice(0, 200); }).join('\n'),
        });
      });
    });

    // 3a) threads started by the page team ("@Aditi taking this live, is it okay?"): a story / extra ask inside is a request,
    //     and a live link inside answers the open request of that page (matched in 3b)
    rows.forEach(function (top) {
      if (isReply(top) || !isTeam(top[4])) return;
      (replies[chan(top) + '|' + String(ts(top))] || []).forEach(function (m) {
        var t = String(m[5] || '');
        if (!isTeam(m[4])) {
          if (RE.insight.test(t) || !(RE.storyAsk.test(t) || RE.extraPostAsk.test(t))) return;
          var story = RE.storyAsk.test(t);
          if (/\?\s*$/.test(t.trim()) || out.some(function (o) { return story && o.deliverable === 'Story' && !o.live && o.inThread === String(ts(top)); })) return;
          out.push({ requestTs: ts(m), request: fmt(ts(m)), post: '', page: m[3], campaign: 'Not named', deliverable: story ? 'Story' : 'Post', live: '', status: 'Pending', from: m[4],
            slack: slackLink(ws, m) + '?thread_ts=' + threadOf(m) + '&cid=' + chan(m), key: chan(m) + '|' + ts(m) + '|1', inThread: String(ts(top)),
            why: 'ask in a thread the page team started: "' + clean(t).slice(0, 60) + '"; no live link yet', sure: false, text: t.slice(0, 800), replies: 0,
            thread: [top].concat(replies[chan(top) + '|' + String(ts(top))]).slice(-25).map(function (x) { return x[4] + ': ' + String(x[5] || '').slice(0, 200); }).join('\n') });
          return;
        }
        var ls = igLinks(m).filter(function (c) { return !taken[c.code] && (isOurs(ownerOf(c)) || (!ownerOf(c) && c.kind !== 'story')); });
        if (ls.length) liveMsgs.push({ g: { msgs: [m], channel: chan(m), from: m[4], page: m[3] }, links: ls });
      });
    });

    // 3b) live links posted as a NEW message in the channel (not as a reply in the request's thread):
    //     give each link to the oldest open request of that page in the same channel from the last 48 h
    //     (a story link prefers an open story ask). No open request → a live row of its own.
    liveMsgs.sort(function (a, b) { return ts(a.g.msgs[0]) - ts(b.g.msgs[0]); }).forEach(function (lm) {
      var m0 = lm.g.msgs[0], t = ts(m0);
      lm.links.forEach(function (c) {
        if (taken[c.code]) return;
        var fs = firstSeen[c.code];
        if (fs && fs.where.indexOf('top|') !== 0 && fs.ts < t) return;   // already given in a thread earlier
        var owner = ownerOf(c);
        var open = out.filter(function (o) {
          return !o.live && o.status === 'Pending' && o.key.split('|')[0] === lm.g.channel && o.requestTs <= t && t - o.requestTs <= 48 * 3600 && pageOk(o.page, owner);
        });
        var pick = open.filter(function (o) { return (c.kind === 'story') === (o.deliverable === 'Story'); })[0] || (c.kind === 'story' ? null : open.filter(function (o) { return o.deliverable !== 'Story'; })[0]) || null;
        taken[c.code] = true;
        if (pick) {
          pick.live = c.url; pick.status = 'Live'; pick.post = fmt(t); pick.sure = true;
          if (!pick.deliverable || pick.deliverable === 'Post') pick.deliverable = deliverable(c.kind === 'story' ? 'story' : '', [], c, []);
          pick.why = pick.why.replace('; no live link yet', '') + '; live link posted as a new message by ' + lm.g.from + ' on ' + fmt(t);
        } else {
          out.push({
            requestTs: t, request: '', post: fmt(t), page: owner && isOurs(owner) ? owner : lm.g.page, campaign: names[c.code] || 'Not named',
            deliverable: deliverable('', [], c, []), live: c.url, status: 'Live', from: '',
            slack: slackLink(ws, m0), key: chan(m0) + '|' + ts(m0) + '|live',
            why: 'live link posted as a new message by ' + lm.g.from + '; no open request of this page in the last 48 h',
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
    var unsure = skipped.filter(function (x) { return !x[2] || !/^(page team message|tag \/ short message|slot ask, no asset)$/.test(x[1]); }).map(function (x) {
      var g = x[0], m0 = g.msgs[0];
      var thr = replies[g.channel + '|' + String(ts(m0))] || [];
      return {
        key: chan(m0) + '|' + ts(m0), requestTs: ts(m0), request: fmt(ts(m0)), page: g.page, from: g.from,
        slack: slackLink(ws, m0), text: g.msgs.map(function (m) { return String(m[5] || ''); }).join('\n').slice(0, 1500),
        thread: thr.slice(0, 25).map(function (y) { return y[4] + ': ' + String(y[5] || '').slice(0, 200); }).join('\n'),
        files: g.msgs.map(function (m) { return m[8] || ''; }).filter(String).join(', '), why: x[1], sureSkip: !!x[2], replies: thr.length,
      };
    });
    return { requests: out, skipped: skipped, unsure: unsure };
  }

  return { build: build, igCode: igCode, PAGE_TEAM: PAGE_TEAM };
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
  var TEAM = /shivalika|chanda|ऋतिक|ritik|natasha|aaditya wldd|rushii|yash\b|aryan|chanchal|kratika|ayush/i;
  var ASK_HI = /\b(take (this|it)? ?live|please take it live|post (this|it|on)|please post|pls post|(live|post) ?(kar|kr) ?(do|dena|dijiye|denge)|kar (do|dena)( na)? live|ye kar (do|dena)|approved[^.\n]{0,40}live|live (karo|kar do|lelo|le lo)|story (pe|par|on)|re-?share|upload|daal do|dal do|brief|go live)\b/i;
  var LIVE_ASK = /\b(take (this|it)? ?live|please take it live|(live|post) ?(kar|kr) ?(do|dena|dijiye|denge)|kar (do|dena)( na)? live|ye kar (do|dena)|approved[^.\n]{0,40}live|live (karo|kar do|lelo|le lo)|please post (this|it)|pls post (this|it))\b/i;
  function lcw(x) { return String(x || '').toLowerCase(); }
  function phrase(text, list) { var t = lcw(String(text || '').replace(/https?:\/\/\S+/g, ' ')); for (var i = 0; i < (list || []).length; i++) if (list[i] && t.indexOf(lcw(list[i])) >= 0) return list[i]; return ''; }

  var MATCH_DAYS = 14;   // a live link is matched to an open request of the same page made in the last 14 days
  var GROUP_MIN = 20;    // same person's messages within 20 min = one request message

  // ---------- parsing ----------
  var LINE = /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?[\s\u202f]*([ap]\.?\s?m\.?)?\]?\s+[-–]?\s*([^:]{1,60}?):\s([\s\S]*)$/i;

  function parse(text, group) {
    var out = [];
    var cur = null;
    String(text || '').replace(/\r/g, '').split('\n').forEach(function (line) {
      var l = line.replace(/[\u200e\u200f\u2068\u2069]/g, '');
      var m = LINE.exec(l);
      if (m) {
        var d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]); if (y < 100) y += 2000;
        var h = Number(m[4]) % 12, mi = Number(m[5]);
        if (m[6] && /p/i.test(m[6])) h += 12;
        if (!m[6]) h = Number(m[4]);
        var t = Date.UTC(y, mo - 1, d, h, mi) / 1000 - 5.5 * 3600; // IST → epoch seconds
        cur = { t: t, from: m[7].trim(), text: m[8], group: group };
        out.push(cur);
      } else if (cur) {
        cur.text += '\n' + l;
      }
    });
    // stable order number inside the same minute
    var seen = {}, same = {};
    out.forEach(function (m) {
      var k = m.t; seen[k] = (seen[k] || 0) + 1; m.n = seen[k];
      var s = m.t + '|' + m.from + '|' + m.text; same[s] = (same[s] || 0) + 1; m.dup = same[s];   // e.g. several "<Media omitted>" in one minute
    });
    return out.filter(function (m) { return !/^this message was deleted$/i.test(m.text.trim()); });
  }

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return (h >>> 0).toString(36); }
  function keyOf(m) { return 'WA|' + m.group + '|' + m.t + '|' + hash(m.from + '|' + m.text) + (m.dup > 1 ? '|' + m.dup : ''); }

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
      // a message that is just a live link of our page (+ the page name) is the answer to an ask, not a new ask
      var own = links(m.text).filter(function (c) { return PAGE_USERS.indexOf(ownerUser(c)) >= 0; });
      if (own.length && clean(m.text.replace(/https?:\/\/\S+/g, ' ')).replace(/\b[\w.]*(memes|ind|standup|texts|mic|mind|journey|graduate_?|club|gram_?)\b/gi, ' ').trim().split(/\s+/).filter(Boolean).length <= 4 && !rp) return;
      var pg = pagesIn(m.text.replace(/https?:\/\/\S*instagram\.com\S*/gi, ' '));   // a page name inside a shared Instagram link is not an ask
      var fromGroup = false;
      if (!pg.length && groupPages.length === 1 && (/^\W*brief\b|\bbrief\s*[:\-–]|\b(take (this|it) live|please post (this|it)|pls post (this|it)|go live (today|tomorrow|tonight))\b/i.test(m.text) || LIVE_ASK.test(m.text) || rp)) { pg = groupPages; fromGroup = true; }   // page-specific group: an ask = that page
      if (!pg.length) {
        // an ask with no page name ("ye kar dena na live please", "this is approved, please take it live", "For TSV") –
        // kept aside: a live link of our page posted soon after is matched to it
        var prevAsset = i > 0 && msgs[i - 1].from === m.from && /<media omitted>|drive\.google|https?:/i.test(msgs[i - 1].text);
        if (LIVE_ASK.test(m.text) || rp || (/\b(?:[Ff]or|[Oo]n|pe|par)\s+[A-Z]{2,5}\b/.test(m.text) && prevAsset))
          unnamed.push({ from: m.from, t: m.t, texts: (prevAsset ? [msgs[i - 1].text] : []).concat([m.text]), text: m.text, page: groupPages.length === 1 ? groupPages[0] : '' });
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
      var askWords = ASK_HI.test(ctxText) || !!rp;
      if (!askWords && phrase(ctxText, W_NOT)) return;   // part of a "not a request" message (Tracker words)
      if (!hasAsset && !askWords) return;          // only talking about the page
      var broadcast = pg.length >= 4;              // a list of many pages: rows only for pages that go live
      pg.forEach(function (p) {
        // same person + same page within 20 min → same request
        var prev = reqs.filter(function (r) { return r.page === p && r.from === m.from && m.t - r.lastT <= GROUP_MIN * 60; })[0];
        if (prev) { prev.lastT = m.t; prev.t = m.t; prev.texts.push(m.text); if (story) prev.story = true; return; }
        reqs.push({ page: p, from: m.from, t: m.t, lastT: m.t, texts: ctx.slice(), story: story, links: [], why: (fromGroup ? ['no page named; page from the group name'] : []).concat(rp ? ['"' + rp + '" – Tracker words'] : []), broadcast: broadcast,
          sure: !fromGroup && !broadcast && (askWords || !!rp) && !/\?\s*$/.test(clean(m.text)) }); 
      });
    });

    // 2) live links of our pages → earliest open request of that page
    var out = [];
    var done = {};
    msgs.forEach(function (m) {
      links(m.text).forEach(function (c) {
        if (done[c.code]) return;
        var inf = c.kind === 'story' ? { user: c.user, at: storyTime(c.code) } : (opts.ownerOf ? opts.ownerOf(c.code, c.url) : null) || {};
        var owner = inf.user;
        if (!owner || PAGE_USERS.indexOf(owner) < 0) return;      // not one of our pages (reference, client's own page…)
        var shared_late = inf.at && m.t - inf.at > 3 * 86400;     // link shared days after it went live (insights, a reminder…)
        done[c.code] = true;
        var wantStory = c.kind === 'story';
        var postT = inf.at || m.t;
        // a request of that page made before the post went live (up to 14 days before)
        var fits = function (r) { return r.page === owner && !r.link && r.t <= postT + 3600 && postT - r.t <= MATCH_DAYS * 86400; };
        var open = reqs.filter(function (r) { return fits(r) && (!!r.story === wantStory || !wantStory && !r.story); });
        if (!open.length) open = reqs.filter(fits);
        // the most recent open request made before the post; one made just after it (≤1 h) only if there is none before
        var before = open.filter(function (x) { return x.t <= postT; });
        var r = before.length ? before[before.length - 1] : open[open.length - 1];
        if (!r) {
          var cands = unnamed.filter(function (x) { return !x.used && x.t <= m.t && m.t - x.t <= 2 * 86400 && (!x.page || x.page === owner); });
          var first = lcw(m.from).replace(/\s*wldd\s*$/, '').split(/\s+/)[0];
          var u = cands.filter(function (x) { return first && lcw(x.text).indexOf('@' + first) >= 0; })[0] || cands[0];
          if (u) { u.used = true; r = { page: owner, from: u.from, t: u.t, lastT: u.t, texts: u.texts, links: [], why: ['ask without a page name ("' + clean(u.text).slice(0, 50) + '"), matched to this live link by time'], sure: false }; reqs.push(r); }
        }
        if (r) { r.link = c; r.liveAt = postT; r.why.push('live link posted by ' + who(m.from) + (shared_late ? ' (shared later)' : '')); }
        else if (!shared_late) out.push({ page: owner, from: '', t: 0, liveAt: postT, link: c, texts: [], why: ['live link of our page in the group; no request message found before it'], orphan: true, poster: m.from });
      });
    });

    // 3) cancelled / skipped (requester side, within 3 days, naming the page or "meme pages")
    reqs.forEach(function (r) {
      if (r.link) return;
      msgs.forEach(function (m) {
        if (m.t < r.t || m.t - r.t > 3 * 86400 || isTeam(m.from)) return;
        var t = m.text;
        if (/\b(skip(ping)?|cancel(led)?|drop|don'?t take|hold)\b/i.test(t) && (pagesIn(t).indexOf(r.page) >= 0 || /meme pages/i.test(t))) {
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
        campaign: nameFromText(r.texts) || 'Not named',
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
  return { parse: parse, build: build, keyOf: keyOf, links: links, igCode: igCode, PAGE_USERS: PAGE_USERS, fmt: fmt, addPage: addPage, pagesIn: pagesIn,
    isTeam: function (f, team) { return TEAM.test(f) || (team || []).map(lcw).indexOf(lcw(f).replace(/\s*wldd\s*$/, '')) >= 0; } };
})();

