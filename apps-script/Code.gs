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
