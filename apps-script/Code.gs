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
  WORKSPACE: 'wldd-world',
  TAB: 'Slack log',
  TZ: 'Asia/Kolkata',
};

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
  'Other links', 'Files', 'Thread', 'Is reply', 'Event', 'Slack link', 'Logged at'];

// ---------------- web entry ----------------
function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad json' }); }
  if (body.secret !== CONFIG.SHARED_SECRET) return out({ ok: false, error: 'bad secret' });

  if (body.action === 'append') {
    const n = appendRows((body.rows || []).map(r => ({ ...r, source: r.kind || 'new' })));
    return out({ ok: true, added: n });
  }
  if (body.action === 'startBackfill') return out(startBackfill(body.from, body.channels, body.notify));
  if (body.action === 'status') return out({ ok: true, status: backfillStatus(), info: syncInfo(), perChannel: perChannelInfo(body.channels || []) });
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
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sh.setFrozenRows(1);
  }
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
  return [key, "'" + when, '#' + chName, PAGE_BY_CHANNEL[chName] || '', userName(r.user), text,
    ig.join('\n'), other.join('\n'), r.files || '', r.thread_ts ? "'" + r.thread_ts : '', isReply ? 'Yes' : 'No',
    r.source, link, "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a')];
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
function startBackfill(from, only, notify) {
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
  // Also look at threads started up to 10 days earlier: people often reply late in old threads.
  const scanFrom = oldest - 10 * 86400;
  const state = { from, oldest, scanFrom, chans, i: 0, cursor: '', added: 0, done: false, started: new Date().toISOString(),
    names: chans.map(id => '#' + channelName(id)), all: !(only && only.length), notify: notify || '' };
  PropertiesService.getScriptProperties().setProperty('BACKFILL', JSON.stringify(state));
  scheduleNext(5);
  return { ok: true, channels: chans.length, missing };
}

function runBackfill() {
  const props = PropertiesService.getScriptProperties();
  const state = JSON.parse(props.getProperty('BACKFILL') || '{}');
  if (!state.chans || state.done) { clearTriggers(); return; }
  const t0 = Date.now();
  while (state.i < state.chans.length) {
    if (Date.now() - t0 > 4 * 60 * 1000) break;
    const ch = state.chans[state.i];
    const from = state.scanFrom || state.oldest;
    const j = slack('conversations.history', { channel: ch, oldest: from, limit: 100, cursor: state.cursor });
    const rows = [];
    (j.messages || []).forEach(m => {
      if (m.subtype && ['channel_join', 'channel_leave', 'bot_message'].includes(m.subtype)) return;
      const isNew = Number(m.ts) >= state.oldest;
      if (isNew) rows.push(fromMsg(ch, m));
      // Older thread: only worth opening if it has a reply on/after the start date.
      if (m.reply_count && (isNew || Number(m.latest_reply || 0) >= state.oldest)) {
        let rc = '';
        do {
          const r = slack('conversations.replies', { channel: ch, ts: m.ts, limit: 200, cursor: rc });
          (r.messages || []).forEach(x => { if (x.ts !== m.ts && Number(x.ts) >= state.oldest) rows.push(fromMsg(ch, x)); });
          rc = (r.response_metadata && r.response_metadata.next_cursor) || '';
          Utilities.sleep(1100);
        } while (rc);
      }
    });
    state.added += appendRows(rows);
    state.cursor = (j.response_metadata && j.response_metadata.next_cursor) || '';
    if (!state.cursor) state.i++;
    props.setProperty('BACKFILL', JSON.stringify(state));
    Utilities.sleep(1100);
  }
  if (state.i >= state.chans.length) {
    state.done = true;
    state.finished = new Date().toISOString();
    props.setProperty('BACKFILL', JSON.stringify(state));
    props.setProperty('LAST_BACKFILL', JSON.stringify({ from: state.from, finished: state.finished,
      pages: state.all ? 'All pages' : state.names.join(', '), added: state.added }));
    state.chans.forEach(id => props.setProperty('LAST_BF_' + id, JSON.stringify({ from: state.from, finished: state.finished })));
    try { buildSmartTab(); } catch (e) { Logger.log('Smart tab: ' + e); }
    // Tell the person who started it that it's done.
    if (state.notify) {
      try {
        slack('chat.postMessage', { channel: state.notify,
          text: `:white_check_mark: Backfill done: ${state.names.join(', ')} · from ${state.from.split('-').reverse().join('-')} till now · ${state.added} new message(s) added.` });
      } catch (e) {}
    }
    clearTriggers();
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
  'Request status', 'Requested by', 'Slack link', 'Why (how the bot decided)', 'Key'];
// Instagram usernames of our pages (story links from other accounts are not our live links).
const PAGE_USERS = ['theindianmemes', 'sarcaxmic', 'indiansavagetexts', '_relatablegram_', 'freshindianmemes', 'sarcaxmind',
  'tandoorimemes', 'totalchutzpa', 'unemployed.graduate_', 'indian.standup', 'thedopeindian', 'news.parody', 'jhalla.wallah', 'theinternet.club'];

function buildSmartTab() {
  const log = sheet();
  const last = log.getLastRow();
  const rows = last > 1 ? log.getRange(2, 1, last - 1, 12).getValues().map(r => r.map(String)) : [];
  const res = SMART.build(rows, { workspace: CONFIG.WORKSPACE, pageUsers: PAGE_USERS });
  try { enrichFromInstagram(res.requests); } catch (e) { Logger.log('Instagram lookup: ' + e); }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SMART_TAB);
  if (!sh) { sh = ss.insertSheet(SMART_TAB); sh.setFrozenRows(1); }
  const out = res.requests.map(o => ["'" + o.request, o.post ? "'" + o.post : '', o.page, o.campaign, o.deliverable, o.live,
    o.status, o.from, o.slack, o.why, o.key]);
  sh.clearContents();
  sh.getRange(1, 1, 1, SMART_HEADERS.length).setValues([SMART_HEADERS]);
  if (out.length) sh.getRange(2, 1, out.length, SMART_HEADERS.length).setValues(out);
  return out.length;
}

// ---------- Instagram lookup (ScrapeCreators) ----------
// For every live post/reel link: real type (Carousel / Reel / Post), real post time and the account it is on.
// Each link is looked up once and kept in the "IG cache" tab, so credits are spent only on new links.
const IG_CACHE_TAB = 'IG cache';
const IG_MAX_LOOKUPS = 60; // per run (time limit); the rest are done on the next run

function igCache() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(IG_CACHE_TAB);
  if (!sh) { sh = ss.insertSheet(IG_CACHE_TAB); sh.getRange(1, 1, 1, 5).setValues([['Code', 'Type', 'Posted at (IST)', 'Account', 'Checked at']]); sh.setFrozenRows(1); }
  const last = sh.getLastRow();
  const map = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 4).getValues().forEach(r => { map[r[0]] = { type: r[1], at: String(r[2]).replace(/^'/, ''), user: r[3] }; });
  return { sh, map };
}

function igLookup(url) {
  const res = UrlFetchApp.fetch('https://api.scrapecreators.com/v1/instagram/post?trim=true&url=' + encodeURIComponent(url), {
    headers: { 'x-api-key': CONFIG.SCRAPE_KEY }, muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) return null;
  const j = JSON.parse(res.getContentText());
  const m = j && j.data && j.data.xdt_shortcode_media;
  if (!m) return { type: 'Not found', at: '', user: '' };
  const kids = m.edge_sidecar_to_children && m.edge_sidecar_to_children.edges;
  const type = kids && kids.length ? 'Carousel' : (m.is_video || m.video_url || m.product_type === 'clips' ? 'Reel' : 'Post');
  const at = m.taken_at_timestamp ? Utilities.formatDate(new Date(m.taken_at_timestamp * 1000), CONFIG.TZ, 'dd-MM-yyyy h:mm a') : '';
  return { type, at, user: (m.owner && m.owner.username) || '' };
}

function enrichFromInstagram(requests) {
  if (!CONFIG.SCRAPE_KEY || /PASTE_/.test(CONFIG.SCRAPE_KEY)) return;
  const { sh, map } = igCache();
  const add = [];
  let calls = 0;
  requests.forEach(o => {
    const c = SMART.igCode(o.live || '');
    if (!c || c.kind === 'story') return;
    let info = map[c.code];
    if (!info && calls < IG_MAX_LOOKUPS) {
      calls++;
      info = igLookup(c.url);
      if (info) { map[c.code] = info; add.push([c.code, info.type, "'" + info.at, info.user, "'" + Utilities.formatDate(new Date(), CONFIG.TZ, 'dd-MM-yyyy h:mm a')]); }
      Utilities.sleep(300);
    }
    if (!info || info.type === 'Not found') { if (info) o.why += '; Instagram: post not found (deleted or private?)'; return; }
    o.deliverable = info.type;
    if (info.at) o.post = info.at;
    o.why += '; type + post time from Instagram';
    const pages = String(o.page || '').split(/\s*\/\s*/);
    if (info.user && !pages.includes(info.user)) {
      if (PAGE_USERS.includes(info.user)) {
        // Live on one of our pages: Instagram is right, so the page is corrected to where it actually went live.
        o.why += '; page set to ' + info.user + ' from Instagram (Slack said ' + (o.page || 'nothing') + ')';
        o.page = info.user;
      } else {
        o.why += '; ⚠ live on @' + info.user + ' (not one of our pages)';
      }
    }
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 5).setValues(add);
}

function markSmartDirty() {
  if (ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'runSmart')) return;
  ScriptApp.newTrigger('runSmart').timeBased().after(120 * 1000).create();
}

function runSmart() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'runSmart') ScriptApp.deleteTrigger(t); });
  buildSmartTab();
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
    hold: /\b(please |pls )?hold\b/i,
    rejected: /\b(client )?reject(ed)?\b/i,
    ig: /https?:\/\/(?:www\.)?instagram\.com\/[^\s|>]+/g,
  };

  function ts(r) { return Number(String(r[0]).split('|')[1]); }
  function chan(r) { return String(r[0]).split('|')[0]; }
  function isReply(r) { return r[10] === 'Yes'; }
  function threadOf(r) { return String(r[9] || '').replace(/^'/, '') || String(ts(r)); }
  function clean(t) { return String(t || '').replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function words(t) { var c = clean(t); return c ? c.split(' ').length : 0; }
  function isTeam(name) { return PAGE_TEAM.indexOf(name) >= 0; }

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
        var n = m[1].replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, '').replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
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
    var rows = rowsIn.filter(function (r) { return r && r[0] && String(r[11] || 'new') !== 'deleted'; })
      .slice().sort(function (a, b) { return ts(a) - ts(b); });
    var names = insightNames(rows);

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

      if (isTeam(g.from)) { skipped.push([g, 'page team message']); return; }
      if (RE.insight.test(all)) { skipped.push([g, 'insight request']); return; }
      var hasAsset = files.length > 0 || otherLinks || links.length > 0;
      var briefWords = RE.newBrief.test(all);
      var explicitNew = /\bnew\s*bri?e?f\b/i.test(all);

      // follow-up of the same person's recent request
      if (recent && !explicitNew && (!hasAsset || (files.length && w <= 3 && !briefWords))) {
        prev.msgs = prev.msgs.concat(g.msgs); prev.extraThreads.push(g); prev.lastTs = ts(g.msgs[g.msgs.length - 1]);
        prev.why.push('follow-up message on ' + fmt(t0) + ' merged');
        return;
      }
      if (!hasAsset && RE.slotAsk.test(all) && w <= 15) { skipped.push([g, 'slot ask, no asset']); return; }
      if (!hasAsset && !briefWords && w < 5) { skipped.push([g, 'tag / short message']); return; }
      // An older-thread style reshare: the only link is one of our own pages' posts + "story" ask
      var req = { channel: g.channel, page: g.page, from: g.from, msgs: g.msgs.slice(), files: files, extraThreads: [g], first: g.msgs[0], lastTs: ts(g.msgs[g.msgs.length - 1]), why: [] };
      req.why.push(files.length ? 'asset shared' : (briefWords ? 'brief / ask words' : 'message with link'));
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
          igLinks(m).forEach(function (c) {
            if (briefCodes[c.code] || taken[c.code]) return;
            if (c.kind === 'story' && c.user && opts.pageUsers && opts.pageUsers.indexOf(c.user) < 0) return;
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
        });
      });
    });
    // 4) threads whose first message is older than the log (request made before the backfill start):
    //    if the page team posted a live link there, it is still a request.
    var topTs = {}; rows.forEach(function (r) { if (!isReply(r)) topTs[chan(r) + '|' + String(ts(r))] = true; });
    var usedCodes = taken;
    Object.keys(replies).forEach(function (k) {
      if (topTs[k]) return;
      var thr = replies[k];
      if (thr.every(function (m) { return isTeam(m[4]); })) return;
      if (thr.some(function (m) { return !isTeam(m[4]) && RE.insight.test(String(m[5] || '')); })) return;
      var asker = thr.filter(function (m) { return !isTeam(m[4]); })[0];
      thr.forEach(function (m) {
        if (!isTeam(m[4])) return;
        igLinks(m).forEach(function (c) {
          if (usedCodes[c.code]) return;
          if (c.kind === 'story' && c.user && opts.pageUsers && opts.pageUsers.indexOf(c.user) < 0) return;
          usedCodes[c.code] = true;
          var tts = Number(k.split('|')[1]);
          var ctx = thr.map(function (x) { return String(x[5] || ''); });
          var fl = []; thr.forEach(function (x) { if (x[8]) String(x[8]).split(/,\s*/).forEach(function (f) { fl.push(f); }); });
          out.push({
            requestTs: tts, request: fmt(tts), post: fmt(ts(m)), page: m[3],
            campaign: names[c.code] || nameFromText(ctx, fl) || 'Not named',
            deliverable: deliverable('', ctx, c, fl), live: c.url, status: 'Live', from: asker[4],
            slack: 'https://' + ws + '.slack.com/archives/' + k.split('|')[0] + '/p' + String(tts).replace('.', ''),
            key: k + '|old', why: 'request is older than the log start; live link found in its thread',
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
    return { requests: out, skipped: skipped };
  }

  return { build: build, igCode: igCode, PAGE_TEAM: PAGE_TEAM };
})();

