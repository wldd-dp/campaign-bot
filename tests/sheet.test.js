// Tests of apps-script/Code.gs with made-up data.
const load = require('./fake-google.js');
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FAIL  ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); if (!c) bad++; };
const LOG = ['Key', 'Date & time (IST)', 'Channel', 'Page', 'From', 'Text', 'Instagram links', 'Other links', 'Files', 'Thread', 'Is reply', 'Event', 'Slack link', 'Logged at', 'Review'];
const empty = () => ({ 'Slack log': [LOG.slice()], Requests: [Array(21).fill('h')], 'IG cache': [['Code']] });

// 1. words
{ const { X } = load(empty());
  ok('the bot is switched on', X.PRODUCTION_PAUSED === false);
  ok('no key is written in the file', ['SHARED_SECRET', 'SLACK_BOT_TOKEN', 'SCRAPE_KEY', 'GEMINI_KEY', 'NVIDIA_KEY', 'GITHUB_TOKEN'].every((k) => new RegExp(k + ": 'PASTE_").test(require('fs').readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'))));
  ok('"ok done thanks" is chatter', X.reviewFlag('ok done thanks', false) === 'Skip'); ok('a real message is not', X.reviewFlag('please take this live today', false) === 'Yes');
  ok('names: no link, no lone "brief"', X.cleanName('Lemon Soap https://x.co/a') === 'Lemon Soap' && X.cleanName('brief') === 'Not named');
  ok('asking for comments only is not a request', X.repostOnly('please comment on this') === true && X.repostOnly('please post this story') === false);
  ok('P95', X.p95_([...Array(100)].map((_, i) => i + 1)) === 95 && X.p95_([]) === 0 && X.p95_([7]) === 7); }

// 2. tracker: made-up Slack messages
{ const t = empty(), C = 'C0TEST0001', base = Math.floor(Date.now() / 1000) - 500000, day = 86400; const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', code = (x) => { let n = (BigInt(x) * 1000n - 1314220021721n) << 23n, s = ''; while (n > 0n) { s = A[Number(n % 64n)] + s; n /= 64n; } return s; };   // an Instagram code holds its post time
  const L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a');
  const add = (k, who, text, file, th) => { const ts = base + k + '.000100', p = th === undefined ? ts : base + th + '.000100', l = (text.match(/https:\/\/www\.instagram\.com\/\S+/) || [''])[0]; t['Slack log'].push([C + '|' + ts, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, text, l, '', file || '', p, th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
  add(0, 'Person One', '@Someone please take this live, Zebra Pens campaign', 'zebra.mp4'); const Z = code(base + 3900); t['IG cache'].push([Z, 'Reel', D(3900), 'theindianmemes', D(3900), String(base + 3900), '', '', '', 'Zebra Pens never run dry', '1']); add(4000, L.X.SLACK2.POSTERS.theindianmemes[0], 'https://www.instagram.com/p/' + Z + '/', '', 0);
  add(9000, 'Person Three', '@Someone please take this live, Lemon Soap campaign', 'soap.mp4');
  add(20000, 'Person Four', 'ok thanks');
  const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const rows = t['Smart requests'].slice(1); if (process.env.SHOW) console.log(rows); const s = (x) => rows.filter((y) => y.join(' ').includes(x));
  ok('request + link in its thread = one Live row', s('Person One').length === 1 && s('Person One')[0][5].includes(Z) && s('Person One')[0][8] === 'Live', rows);
  ok('request without a link stays Pending', s('Person Three').length === 1 && s('Person Three')[0][8] === 'Pending' && !s('Person Three')[0][5], rows);
  ok('chatter makes no row', rows.length === 2, rows.length); }

// a post link still waiting to be opened in the browser: its post time comes from the link code, never from the time it was shared (29 Dec 2026)
{ const t = empty(), C = 'C0TEST0009', base = Math.floor(Date.now() / 1000) - 500000; const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', code = (x) => { let n = (BigInt(x) * 1000n - 1314220021721n) << 23n, s = ''; while (n > 0n) { s = A[Number(n % 64n)] + s; n /= 64n; } return s; };
  const L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a');
  const add = (k, who, text, file, th) => { const ts = base + k + '.000100', p = th === undefined ? ts : base + th + '.000100', l = (text.match(/https:\/\/www\.instagram\.com\/\S+/) || [''])[0]; t['Slack log'].push([C + '|' + ts, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, text, l, '', file || '', p, th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
  add(0, 'Person Nine', '@Someone please take this live in the meme dump', 'kite.png'); const K = code(base + 10800);
  t['IG cache'].push([K, 'Waiting: open in browser', '', '', D(21000)]); add(21000, L.X.SLACK2.POSTERS.theindianmemes[0], 'https://www.instagram.com/p/' + K + '/', '', 0);
  const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const row = t['Smart requests'].slice(1).find((y) => y[9] === 'Person Nine');
  ok('a waiting post link: post time from the link code, not the time it was shared', row && row[5].includes(K) && row[1].replace(/\n/g, ' ') === D(10800), row && [row[1], D(10800), D(21000)]); }

// a plain reply of the page team under a request without a link: the note never says "no reply"
{ const t = empty(), C = 'C0TEST0002', base = Math.floor(Date.now() / 1000) - 500000; const L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a');
  const add = (k, who, text, th) => { const ts = base + k + '.000100', p = th === undefined ? ts : base + th + '.000100'; t['Slack log'].push([C + '|' + ts, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, text, '', '', '', p, th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
  const P = L.X.SLACK2.POSTERS.theindianmemes[0];
  add(0, 'Person Five', 'hey @' + P + ' new brief - Mango Juice campaign, please take this live'); add(90000, P, '@Person Five we spoke about this yesterday.', 0);
  add(200000, 'Person Six', 'hey @' + P + ' new brief - Kiwi Shoes campaign, please take this live');
  const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const rows = t['Smart requests'].slice(1), s = (x) => rows.filter((y) => y.join(' ').includes(x));
  ok('page team answered in the thread: note says who replied, not "no reply"', s('Person Five').length === 1 && s('Person Five')[0][8] === 'Pending' && /\(page team\) replied on/.test(s('Person Five')[0][18]) && !/No reply/.test(s('Person Five')[0][18]), rows.map((x) => [x[9], x[8], x[18]]));
  ok('no answer at all: still "no reply"', s('Person Six').length === 1 && /No reply from the page team yet/.test(s('Person Six')[0][18]), rows.map((x) => [x[9], x[18]])); }

// (29 Dec 2026) the brand is only in the request's picture, the post is only on the portal: joined when every word of the portal name is in the picture
{ const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', code = (x) => { let n = (BigInt(x) * 1000n - 1314220021721n) << 23n, s = ''; while (n > 0n) { s = A[Number(n % 64n)] + s; n /= 64n; } return s; };
  const go = (pic, twice) => { const now = Math.floor(Date.now() / 1000), t = empty(), C = 'C0TEST0005', base = now - 86400, c = code(base + 14400); const L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a');
    t['Media text'] = [['Source', 'Message key', 'Time (IST)', 'Sent by', 'File name', 'Final creative', 'Text read', 'Drive link', 'Read at']];
    const add = (k, who) => { const id = C + '|' + (base + k) + '.000100'; t['Slack log'].push([id, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, 'heres a creative, no mandates, take it live w relevant caption', '', '', 'pic.jpeg', '', 'No', 'new', '', '', 'Yes']); t['Media text'].push(['Slack', id, D(k), who, 'pic.jpeg', '', pic, '', D(k)]); };
    add(0, 'Person Pic'); if (twice) add(3600, 'Person Pic Two');
    t['Portal cards'] = [Array(11).fill('h'), [c, 'https://www.instagram.com/p/' + c + '/', 'theindianmemes', 'Papaya x Winter Clearance Sale', 'Approved', D(14400), '', '', '', '', D(15000)]];
    const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); return t['Smart requests'].slice(1).filter((x) => /Person Pic/.test(x[9]) && x[5].includes(c)); };
  const a = go('________ Papaya 8 Winter clearance sale Bazaar'); ok('portal name in the request picture: joined, Claude looks once more', a.length === 1 && a[0][8] === 'Live' && a[0][3] === 'Papaya x Winter Clearance Sale' && a[0][17] === 'Needs check', a);
  ok('one word missing in the picture: not joined', go('________ Papaya sale Bazaar').length === 0); ok('two requests with the same picture: not joined', go('Papaya winter clearance sale', true).length === 0); }

// (29 Dec 2026) Pending is never cancelled by silence; one quiet week = the question "still pending?", and again a week after "Still pending"
{ const T0 = Math.floor(Date.UTC(2026, 11, 29, 6, 0) / 1000), H = 3600, W = 7 * 86400, C = 'C0TEST0004', t = empty(), L = load(t), g = L.g; let now = T0; const R = Date;
  g.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(now * 1000); } static now() { return now * 1000; } };
  const D = (e) => g.Utilities.formatDate(new R(e * 1000), '', 'dd-MM-yyyy h:mm a'), DH = ['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)']; t.Doubts = [DH];
  const say = (e, who, text, th) => { const ts = e + '.000100'; t['Slack log'].push([C + '|' + ts, D(e), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, text, '', '', '', th ? th + '.000100' : '', th ? 'Yes' : 'No', 'new', '', '', 'Yes']); };
  const row = (e, who, o) => { const r = Array(21).fill(''); r[0] = D(e).replace(' ', '\n'); r[2] = 'theindianmemes'; r[3] = 'Not named'; r[9] = 'Pending'; r[14] = 'Claude checked'; r[15] = who; if (!(o && o.group)) r[16] = 'https://wldd-world.slack.com/archives/' + C + '/p' + e + '000100'; Object.keys(o || {}).forEach((k) => { r[{ group: 17, link: 5, status: 9, note: 19 }[k]] = o[k]; }); t.Requests.push(r); return r; };
  const ask = () => { delete L.props.FOLLOWUP_DAY; return L.X.DOUBTS.followUps(); }, q = (who) => t.Doubts.slice(1).filter((x) => x[5].includes(who));
  const e = { quiet: T0 - W - H, fresh: T0 - W + H, talks: T0 - W - 5 * H, botted: T0 - W - 9 * H, live: T0 - W - 11 * H, held: T0 - W - 12 * H, oct: Date.UTC(2026, 9, 20, 6) / 1000, batch: T0 - W - 20 * H, wa: T0 - W - 30 * H };
  say(e.quiet, 'Asha Quiet', 'need one slot for today'); row(e.quiet, 'Asha Quiet', { note: 'Draft shared' }); say(e.fresh, 'Bina Fresh', 'need one slot'); row(e.fresh, 'Bina Fresh');
  say(e.talks, 'Chet Talks', 'need one slot'); say(T0 - W + 2 * H, 'Chet Talks', 'client has not approved it yet', e.talks); row(e.talks, 'Chet Talks');
  say(e.botted, 'Dev Botted', 'need one slot'); say(T0 - H, 'Ops Assistant', 'Is it Paid or FOC?', e.botted); row(e.botted, 'Dev Botted');
  say(e.live, 'Esha Live', 'x'); row(e.live, 'Esha Live', { link: 'https://www.instagram.com/p/DzTestLive1/', status: 'Live' }); say(e.held, 'Farid Held', 'x'); row(e.held, 'Farid Held', { status: 'On hold' }); say(e.oct, 'Gita October', 'x'); row(e.oct, 'Gita October');
  say(e.batch, 'Hari Batch', 'here are the mandates'); say(e.batch + 120, 'Hari Batch', 'sample caption'); say(T0 - 2 * 86400, 'Page Person', 'this is with the client', e.batch + 120); row(e.batch, 'Hari Batch');
  t['WhatsApp log'] = [['h'], ['WA|Demo Group|1|a', D(e.wa), 'Demo Group', 'Isha Demo', 'Lemon Soap please on the page', '', String(e.wa), D(T0), '', '', '', 'text']]; row(e.wa, 'Isha', { group: 'Campaign Central + Demo Group' });
  say(e.talks - 90000, 'Jaya Reply', 'old brief'); say(e.talks - 80000, 'Jaya Reply', 'please do another post', e.talks - 90000); say(T0 - 3 * 86400, 'Page Person', 'options for approval', e.talks - 90000); row(e.talks - 80000, 'Jaya Reply');
  const n = ask(); ok('one quiet week: a question, not a cancellation', n === 3 && q('Asha Quiet').length === 1 && t.Requests.slice(1).every((r) => r[9] !== 'Cancelled'), [n, t.Doubts.slice(1).map((x) => x[5].slice(0, 60))]);
  const a = q('Asha Quiet')[0] || []; ok('the question: page, key, options, reason', a[6] === 'Is this request still pending on theindianmemes?' && a[4] === 'theindianmemes ' + D(e.quiet) && a[7] === 'Yes, still pending\nNo, it is cancelled\nIt went live (add the link in the box)' && a[8] === 'New' && /“need one slot for today”/.test(a[5]) && /Open in Slack: https/.test(a[5]) && /Why not sure: No live link and no news since 22 Dec\. Draft shared\./.test(a[5]), a);
  ok('not asked: news in the last week, also under the second message of the request', !q('Bina Fresh').length && !q('Chet Talks').length && !q('Hari Batch').length && !q('Jaya Reply').length); ok('the Ops bot is no news; WhatsApp requests are asked too', q('Dev Botted').length === 1 && q('Isha').length === 1 && /Lemon Soap please/.test(q('Isha')[0][5]));
  ok('not asked: live, on hold, October', !q('Esha').length && !q('Farid').length && !q('Gita').length);
  ok('never twice while it is open', ask() === 0); const line = t.Doubts.findIndex((x) => x === a || (x[5] || '').includes('Asha Quiet'));
  L.X.DOUBTS.web({ id: t.Doubts[line][0], choice: 1, text: '' }); ok('answered, waiting for the Claude check: not asked again', t.Doubts[line][8] === 'Answered' && ask() === 0); t.Doubts[line][11] = D(now);
  now = T0 + 6 * 86400; ask(); ok('6 days after "still pending": not yet', q('Asha Quiet').length === 1); now = T0 + 8 * 86400; ask(); const b = q('Asha Quiet')[1] || [];
  ok('a week after "still pending": asked again, with the last answer', q('Asha Quiet').length === 2 && /Last answer: Yes, still pending \(29 Dec\)/.test(b[5]), b); ok('every question has its own number', new Set(t.Doubts.map((x) => x[0])).size === t.Doubts.length, t.Doubts.map((x) => x[0]));
  ok('only once a day', L.X.DOUBTS.followUps() === 0); now = Date.UTC(2027, 0, 20, 18) / 1000; const len = t.Doubts.length; ask(); ok('not at night (11:30 PM)', t.Doubts.length === len);
  const L2 = load(empty()), old = Math.floor(R.now() / 1000) - 20 * 86400, ts = old + '.000100'; L2.tabs['Slack log'].push([C + '|' + ts, D(old), '#theindianmemes-campaign-dp-team', 'theindianmemes', 'Person Old', 'need one slot for today', '', '', '', '', 'No', 'new', '', '', 'Yes']);
  const r2 = L2.X.draftRows(true); L2.X.writeSmartTab(r2.all, r2.slack, r2.wa); ok('the tracker keeps an old request Pending', L2.tabs['Smart requests'][1][8] === 'Pending', L2.tabs['Smart requests'][1]); }

// (29 Dec 2026) a "2nd deliverable" asked with a picture in the thread of an open brief = one more request
{ const t = empty(), C = 'C0TEST0003', base = Math.floor(Date.now() / 1000) - 500000; const L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a');
  const add = (k, who, text, th, file) => { const ts = base + k + '.000100', p = th === undefined ? ts : base + th + '.000100'; t['Slack log'].push([C + '|' + ts, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, text, '', '', file || '', p, th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
  const P = L.X.SLACK2.POSTERS.theindianmemes[0];
  add(0, 'Person Seven', 'hey @' + P + ' new brief - Plum Soda campaign, please take this live'); add(400000, P, '@Person Seven posting', 0);
  add(400200, 'Person Seven', 'the 2nd delieverable is this pic, could you fit it in?', 0, 'Plum.png'); add(400500, 'Person Seven', 'any meme dump works for it', 0);
  add(401500, 'Person Seven', '2nd post kab live hoga? any update', 0); add(403000, 'Person Seven', 'for the 2nd deliverable pls use this one instead', 0, 'Plum2.png');
  const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const rows = t['Smart requests'].slice(1), s = (x) => rows.filter((y) => y.join(' ').includes(x));
  ok('2nd deliverable asked in the thread: its own Pending row, only once', s('Person Seven').length === 2 && s('Person Seven').every((x) => x[8] === 'Pending' && !x[5]) && s('Person Seven').some((x) => x[0] === D(400200).replace(' ', '\n')), rows.map((x) => [x[0], x[9], x[8]]));
  add(410000, P, 'https://www.instagram.com/p/DzTestPlum1/', 0);
  const r2 = L.X.draftRows(true); L.X.writeSmartTab(r2.all, r2.slack, r2.wa); const rows2 = t['Smart requests'].slice(1).filter((y) => y.join(' ').includes('Person Seven'));
  ok('the first link goes to the first ask, marked for Claude', rows2.length === 2 && rows2.filter((x) => x[5]).length === 1 && rows2.filter((x) => x[5])[0][0] === D(0).replace(' ', '\n') && rows2.filter((x) => x[5])[0][17] === 'Needs check', rows2.map((x) => [x[0], x[5], x[17]])); }

// 3. questions on the website
{ const H = ['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)'], t = empty();
  const row = (time, page, note) => { const x = Array(21).fill(''); x[0] = time; x[2] = page; x[19] = note; return x; };
  t.Requests.push(row('23-10-2026\n1:39 PM', 'theindianmemes', 'Old note')); t.Doubts = [H, ['D1', '', 'theindianmemes', 'Zebra', 'theindianmemes 23-10-2026 1:39 PM', 'Request', 'Still open?', 'Yes\nNo', 'Sent', '', '', '']];
  const L = load(t); ok('the question is on the list', L.post({ action: 'doubts' }).doubts.length === 1);
  const a = L.post({ action: 'doubtWeb', id: 'D1', choice: 0, text: 'only a note' }); ok('a note without an option is not saved', !a.ok && t.Doubts[1][8] === 'Sent' && !t.Doubts[1][10] && t.Requests[1][19] === 'Old note', a);
  const b = L.post({ action: 'doubtWeb', id: 'D1', choice: 1, text: 'client is thinking' }); ok('with an option it is, and the note goes to the row', b.ok && /Yes/.test(t.Doubts[1][10]) && /^Old note/.test(t.Requests[1][19]) && /client is thinking/.test(t.Requests[1][19]), [b, t.Doubts[1], t.Requests[1][19]]);
  t.Doubts[1][11] = '28-12-2026 11:20'; const q = L.post({ action: 'doubts' }).doubts; ok('a used question stays on the list as a past one', q.length === 1 && q[0].used && q[0].answered, q);
  const c = L.post({ action: 'doubtWeb', id: 'D1', choice: 2 }), ls = String(t.Doubts[1][10]).split('\n'); ok('its answer can be changed: both lines are kept, and the next check uses it again', c.ok && ls.length === 2 && /1 = Yes/.test(ls[0]) && /2 = No/.test(ls[1]) && !t.Doubts[1][11] && t.Doubts[1][8] === 'Answered', [c, t.Doubts[1]]); }

// (29 Dec 2026) "Send to page manager" on a question, and Pending <-> Cancelled in the table
{ const H = ['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)'], t = empty(), F = 'Yes, still pending\nNo, it is cancelled\nIt went live (add the link in the box)';
  const row = (time, page, o) => { const x = Array(21).fill(''); x[0] = time; x[2] = page; x[3] = 'Zebra'; x[4] = 'Post'; x[9] = 'Pending'; Object.assign(x, o || {}); return x; }, K = '05-11-2026\n1:39 PM';
  t.Requests.push(row(K, 'theindianmemes', { 19: 'Old note' }), row(K, 'sarcaxmic'), row(K, 'sarcaxmic', { 4: 'Reel' }), row(K, 'thedopeindian', { 9: 'Live', 5: 'https://www.instagram.com/p/DzTestLive1/' }), row(K, 'indian.standup', { 9: 'On hold' }), row(K, 'reelyflix'), row(K, 'reelyflix'));
  const q = (id, page, st, used) => [id, '', page, 'Zebra', page + ' 05-11-2026 1:39 PM', 'Request: 5 Nov, 1:39 PM, by Person Nine (Slack)\nWhy not sure: made-up.', 'Is this request still pending on ' + page + '?', F, st || 'Sent', 'U0BARFAHDL5|D0TEST|1798200000.000100', '', used || ''];
  t.Doubts = [H, q('D-1', 'theindianmemes'), q('D-2', '_relatablegram_'), q('D-3', 'sarcaxmic', 'Answered')]; t.Decisions = [['Date', 'Which', 'Question', 'Decision', 'Why', 'Decided by']];
  let k = 0, msg = ''; const L = load(t, { fetch: (u, o) => (/chat\.postMessage/.test(u) && o && o.payload ? (k++, msg = o.payload, [200, '{"ok":true,"channel":"D0TEST2","ts":"1798200000.000200"}']) : null) });
  const list = L.post({ action: 'doubts' }), d = (id) => list.doubts.find((x) => x.id === id); ok('a question names its page manager; Ritik\'s own page has no button', list.status === true && d('D-1').managers.length === 1 && !d('D-1').managers[0].includes('U0') && !d('D-1').sent.length && !d('D-2').managers.length, list.doubts);
  const n0 = k, a = L.post({ action: 'doubtToManager', id: 'D-1' }); ok('sent to the page manager: one message with the question and its own link', a.ok && a.sent.length === 1 && k === n0 + 1 && /U097Q6S7CSU/.test(msg) && /still pending on theindianmemes/.test(msg) && /check=D-1"/.test(msg) && !/made-up/.test(msg), [a, msg]);
  ok('it stays open and shows who has it', t.Doubts[1][8] === 'Sent' && /U097Q6S7CSU\|/.test(t.Doubts[1][9]) && L.post({ action: 'doubts' }).doubts[0].sent.length === 1, t.Doubts[1]);
  const b = L.post({ action: 'doubtToManager', id: 'D-1' }); ok('pressed twice: not sent twice', b.ok && b.sent.length === 1 && k === n0 + 1); ok('no manager, answered or unknown: nothing is sent', ['D-2', 'D-3', 'D-9'].every((id) => !L.post({ action: 'doubtToManager', id }).ok) && k === n0 + 1);
  const st = (page, from, to, o) => L.post({ action: 'requestStatus', request: K, post: '', page, by: '', slack: '', name: 'Zebra', deliverable: 'Post', from, to, ...o });
  const c = st('theindianmemes', 'Pending', 'Cancelled'), R = t.Requests[1]; ok('Pending → Cancelled in the table: row, note and Decisions', c.ok && R[9] === 'Cancelled' && /^Old note; Website, .*Pending → Cancelled$/.test(R[19]) && t.Decisions[1][3] === 'Cancelled' && t.Decisions[1][5] === 'Website', [c, R, t.Decisions]);
  ok('its open weekly question is answered with it', t.Doubts[1][8] === 'Answered' && /2 = No, it is cancelled/.test(t.Doubts[1][10]), t.Doubts[1]);
  ok('somebody with an old page: nothing changes', !st('theindianmemes', 'Pending', 'Cancelled').error && t.Decisions.length === 2);
  const e = st('theindianmemes', 'Cancelled', 'Pending'); ok('and back to Pending; the newest answer counts', e.ok && R[9] === 'Pending' && /1 = Yes, still pending/.test(String(t.Doubts[1][10]).split('\n')[1]), t.Doubts[1]);
  const f = st('sarcaxmic', 'Pending', 'Cancelled', { deliverable: 'Reel' }); ok('two deliverables of one request: only the chosen one', f.ok && t.Requests[2][9] === 'Pending' && t.Requests[3][9] === 'Cancelled', f);
  ok('live, on hold, two equal rows, other words: refused', !st('thedopeindian', 'Pending', 'Cancelled').ok && !st('indian.standup', 'Pending', 'Cancelled').ok && !st('reelyflix', 'Pending', 'Cancelled').ok && !st('sarcaxmic', 'Pending', 'Live').ok && t.Requests[4][9] === 'Live' && t.Requests[5][9] === 'On hold' && t.Requests[6][9] === 'Pending');
  t.Doubts.splice(1); delete L.props.FOLLOWUP_DAY; const old = Date.UTC(2026, 11, 20, 6), Real = Date; L.g.Date = class extends Real { constructor(...x) { super(...(x.length ? x : [old])); } static now() { return old; } };
  t.Decisions[2][0] = '18-12-2026'; L.X.DOUBTS.followUps(); const asked = t.Doubts.slice(1).map((x) => x[2]); ok('set back to Pending by hand: asked again only a week later', !asked.includes('theindianmemes') && asked.includes('sarcaxmic'), asked); }

// (29 Dec 2026) the same brief in two channels, and the talk goes on in the other one ("Sent on TIM group"): look there before asking
{ const A = 'C0TEST0001', B = 'C0TEST0002', base = Math.floor(Date.now() / 1000) - 20 * 86400;
  const make = (named, stop) => { const t = empty(), L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a'), P = L.X.SLACK2.POSTERS.theindianmemes[0];
    const add = (c, k, who, text, th) => { const ts = base + k + '.000100'; t['Slack log'].push([c + '|' + ts, D(k), c === A ? '#theindianmemes-campaign-dp-team' : '#sarcaxmic-campaigns', c === A ? 'theindianmemes' : 'sarcaxmic', who, text, '', '', '', th === undefined ? ts : base + th + '.000100', th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
    const brief = 'Zebra Cola – Hot Truth | Episode 9 brief\n\nKey pointers: funny reactions, best clips of the episode as a carousel\n\n';
    add(A, 0, 'Person Eight', brief + '@' + P + ' please take this live'); add(B, 30, 'Person Eight', brief + 'GO LIVE TODAY'); add(A, 2000, P, 'Options for TIM' + (named ? ' and sarcaxmic as well' : ''), 0); add(B, 2020, P, 'Sent on TIM group', 30); if (stop) add(A, 80000, 'Person Eight', 'Client rejected it, the image is distorted', 0);
    const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const s = t['Smart requests'].slice(1), row = (p) => s.find((x) => x[2] === p) || []; return { t, L, D, tim: row('theindianmemes'), sx: row('sarcaxmic') }; };
  const a = make(true, true); ok('rejected in the other channel, which names this page: rejected here too, for Claude to look at', a.tim[8] === 'Rejected by client' && a.sx[8] === 'Rejected by client' && a.sx[17] === 'Needs check' && /theindianmemes thread/.test(a.sx[18]), [a.tim, a.sx]);
  ok('"GO LIVE TODAY" is no campaign name; it comes from the same brief', a.sx[3] === a.tim[3] && /Zebra/.test(a.sx[3]), [a.sx[3], a.tim[3]]);
  ok('the other thread does not name this page: stays Pending', make(false, true).sx[8] === 'Pending'); const c = make(true, false); ok('nothing was stopped there: stays Pending', c.sx[8] === 'Pending' && c.tim[8] === 'Pending');
  c.t.Requests = [Array(21).fill('h')]; for (const [p, ch] of [['sarcaxmic', B], ['theindianmemes', A]]) { const x = Array(21).fill(''); x[0] = c.D(p === 'sarcaxmic' ? 30 : 0).replace(' ', '\n'); x[2] = p; x[3] = 'Zebra Cola'; x[9] = 'Pending'; x[15] = 'Person Eight'; x[16] = 'https://x.slack.com/archives/' + ch + '/p' + (base + (p === 'sarcaxmic' ? 30 : 0)) + '000100'; c.t.Requests.push(x); }
  const y = Array(21).fill(''); y[0] = c.D(-300000).replace(' ', '\n'); y[2] = 'reelyflix'; y[3] = 'Lonely Lion'; y[9] = 'Pending'; y[15] = 'Person Nine'; c.t.Requests.push(y);
  c.t.Doubts = [['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)']]; const R = Date, noon = Math.floor((Date.now() + 19800000) / 86400000) * 86400000 + 6.5 * 3600000, g = c.L.g; g.Date = class extends R { constructor(...v) { super(...(v.length ? v : [noon])); } static now() { return noon; } };
  if (base * 1000 > R.UTC(2026, 10, 5)) { c.L.X.DOUBTS.followUps(); const q = c.t.Doubts.slice(1), sx = q.find((x) => x[2] === 'sarcaxmic') || [], lone = q.find((x) => x[2] === 'reelyflix') || [];
    ok('the weekly question about it goes to Claude first, with the other thread in it', sx[8] === 'Claude first' && /Same brief in #theindianmemes/.test(sx[5]) && /Options for TIM/.test(sx[5]) && lone[8] === 'New', q);
    c.L.X.DOUBTS.send(); ok('until then nobody is asked: not on the website, not sent', !c.L.post({ action: 'doubts' }).doubts.some((d) => d.page === 'sarcaxmic') && sx[8] === 'Claude first'); c.L.X.DOUBTS.followUps(); ok('and it is not written twice', c.t.Doubts.filter((x) => x[2] === 'sarcaxmic').length === 1); } }

// (30 Dec 2026) the page manager writes "This on hold": On hold, without a confirmation
{ const A = 'C0TEST0001', base = Math.floor(Date.now() / 1000) - 5 * 86400;
  const status = (...talk) => { const t = empty(), L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a'), P = L.X.SLACK2.POSTERS.theindianmemes[0];
    const add = (k, who, text, th) => { const ts = base + k + '.000100'; t['Slack log'].push([A + '|' + ts, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who || P, text, '', '', '', th === undefined ? ts : base + th + '.000100', th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
    add(0, 'Person Eight', '@' + P + ' please take this live, Zebra Pens campaign'); talk.forEach(([who, text], i) => add(4000 + i * 4000, who, text, 0)); const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const s = t['Smart requests'].slice(1).find((x) => x[2] === 'theindianmemes') || []; return [s[8], s[18]]; };
  const a = status([null, 'This on hold']); ok('"This on hold" from the page manager → On hold, with these words in the note', a[0] === 'On hold' && /This on hold/.test(a[1]), a);
  ok('a question about it changes nothing', ['is this on hold?', 'Is it on hold', 'tell me if this is on hold'].every((x) => status([null, x])[0] === 'Pending')); const b = status([null, 'This on hold'], ['Person Eight', 'please take this live today']); ok('the requester asks again: Pending', b[0] === 'Pending', b); }

// (29 Dec 2026) a page the user starts with in January: no question about it before that
{ const t = empty(), row = (page) => { const x = Array(21).fill(''); x[0] = '05-11-2026\n1:39 PM'; x[2] = page; x[9] = 'Pending'; return x; }, q = (id, page, st) => [id, '', page, 'Zebra', page + ' x', 'Request: x', 'q?', 'Yes\nNo', st, '', '', ''];
  t.Requests.push(row('sarcastic.ind'), row('sarcaxmic')); t.Doubts = [['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)'], q('D-1', 'sarcastic.ind', 'New'), q('D-2', 'sarcastic.ind / sarcaxmic', 'Sent'), q('D-3', 'sarcastic.ind', 'Answered')];
  const L = load(t), Real = Date; let at; L.g.Date = class extends Real { constructor(...x) { super(...(x.length ? x : [at])); } static now() { return at; } }; const ids = () => L.post({ action: 'doubts' }).doubts.map((d) => d.id).join();
  at = Real.UTC(2026, 11, 30, 6); const a = ids(); L.X.DOUBTS.send(); const st = t.Doubts[1][8]; L.X.DOUBTS.followUps(); const asked = t.Doubts.slice(4).map((x) => x[2]).join();
  ok('before its start: its open question is hidden and not sent, no new one; other pages as usual', a === 'D-2,D-3' && st === 'New' && asked === 'sarcaxmic', [a, st, asked]);
  at = Real.UTC(2027, 0, 2, 6); ok('from January on it is there', ids().startsWith('D-1,'), ids()); }

// (29 Dec 2026) FOC: written in the request itself, and Yes / No in the table
{ const L = load(empty()), S = L.X.saysFoc_; ok('FOC in the words of a request', ['need a foc story', 'This is going to be a *FOC Story*', 'reshare this in the story - foc ? Need more numbers'].every(S) && !['Is it Paid or FOC?', 'not FOC', 'No FOC....', 'focus on this', 'foc nahi hai'].some(S));
  const R = (c, ts, who, text, th) => [c + '|' + ts, '', '#x', 'sarcaxmic', who, text, '', '', '', th || ts, th ? 'Yes' : 'No', 'new'], t = empty();
  t['Slack log'].push(R('C1', '100.0001', 'Person One', 'need a foc story'), R('C1', '200.0001', 'Person One', 'foc post please'), R('C1', '300.0001', 'Person One', 'sorry, this is paid', '200.0001'), R('C1', '400.0001', 'Person Two', 'please post this'), R('C1', '500.0001', 'Person Three', 'FOC?', '400.0001'), R('C1', '600.0001', 'Person One', 'foc story'), R('C1', '610.0001', 'Ops Assistant', 'Is it Paid or FOC?', '600.0001'), R('C1', '620.0001', 'Person One', 'Paid', '600.0001'));
  t['Slack log'].forEach((r) => { if (/^C1/.test(r[0])) r[0] = r[0].replace(/\|(\d+)\./, (m, n) => '|' + (1798000000 + +n) + '.'), r[9] = r[9].replace(/^(\d+)\./, (m, n) => (1798000000 + +n) + '.'); });
  const M = load(t), ty = (n) => M.X.slackType_({ slack: 'https://x.slack.com/archives/C1/p' + (1798000000 + n) + '0001' }); ok('FOC in the request = FOC; Paid said later, "FOC?" of another person, or Paid to the Ops bot = Internal', ty(100) === 'FOC' && ty(200) === 'Internal' && ty(400) === 'Internal' && ty(600) === 'Internal', [100, 200, 400, 600].map(ty));
  const u = empty(), row = (o) => { const x = Array(21).fill(''); x[0] = '05-11-2026\n1:39 PM'; x[2] = 'theindianmemes'; x[3] = 'Zebra'; x[7] = 'Internal'; x[9] = 'Pending'; Object.assign(x, o); return x; }; u.Decisions = [['Date', 'Which', 'Question', 'Decision', 'Why', 'Decided by']];
  u.Requests.push(row({ 18: 'DzFoc000001', 9: 'Live' }), row({ 15: 'Person One', 4: 'Post' }), row({ 15: 'Person One', 4: 'Story' }), row({ 2: 'sarcaxmic', 7: 'FOC', 15: 'Sid', 17: 'DP (all pages)' }));
  const N = load(u), Q = u.Requests, set = (o) => N.post({ action: 'requestFoc', request: '05-11-2026\n1:39 PM', post: '', page: 'theindianmemes', by: '', slack: '', name: 'Zebra', deliverable: '', ...o });
  const a = set({ key: 'DzFoc000001', from: 'No', to: 'Yes' }), b = set({ by: 'Person One', deliverable: 'Story', from: 'No', to: 'Yes' }), c = set({ page: 'sarcaxmic', by: 'Sid', from: 'Yes', to: 'No' });
  ok('No → Yes and Yes → No in the table: Type, note and Decisions of the right row', a.ok && b.ok && c.ok && Q[1][7] === 'FOC' && Q[2][7] === 'Internal' && Q[3][7] === 'FOC' && Q[4][7] === 'External' && /FOC No → Yes/.test(Q[1][19]) && u.Decisions.length === 4 && u.Decisions[1][5] === 'Website', [a, b, c, Q]);
  ok('again, or other words: nothing changes', set({ key: 'DzFoc000001', from: 'No', to: 'Yes' }).foc === 'Yes' && u.Decisions.length === 4 && !set({ key: 'DzFoc000001', from: 'Yes', to: 'Maybe' }).ok && !set({ key: 'DzNothing01', from: 'No', to: 'Yes' }).ok); }

// (29 Dec 2026) the campaign name can be changed in the table, but not when the campaign is on the portal
{ const t = empty(), row = (o) => { const x = Array(21).fill(''); x[0] = '05-11-2026\n1:39 PM'; x[2] = 'theindianmemes'; x[8] = 'Slack'; x[9] = 'Live'; Object.assign(x, o); return x; };
  t.Requests.push(row({ 3: 'Zebra', 18: 'DzName00001' }), row({ 3: 'Portal Name', 8: 'Portal + Slack', 13: 'Approved', 18: 'DzName00002' }), row({ 3: 'New Card', 18: 'DzName00003' }), row({ 3: 'Not named', 4: 'Post' }), row({ 3: 'Second', 4: 'Reel' }));
  t['Portal cards'] = [['Link code'], ['DzName00003']]; t.Decisions = [['Date', 'Which', 'Question', 'Decision', 'Why', 'Decided by']]; t.Doubts = [['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)'], ['D-1', '', 'theindianmemes', 'Zebra', 'DzName00001', '', 'q?', 'Yes', 'Sent', '', '', '']];
  const L = load(t), R = t.Requests, set = (o) => L.post({ action: 'campaignName', request: '05-11-2026\n1:39 PM', post: '', page: 'theindianmemes', by: '', slack: '', ...o });
  const a = set({ key: 'DzName00001', was: 'Zebra', name: 'Zebra x Lion' }); ok('a name can be changed: row, Decisions and the open question', a.ok && R[1][3] === 'Zebra x Lion' && /was Zebra/.test(t.Decisions[1][4]) && t.Decisions[1][5] === 'Website' && t.Doubts[1][3] === 'Zebra x Lion', [a, R[1], t.Decisions]);
  ok('on the portal, or a card that is not in the row yet: refused', /portal/.test(set({ key: 'DzName00002', was: 'Portal Name', name: 'Other' }).error) && /portal/.test(set({ key: 'DzName00003', was: 'New Card', name: 'Other' }).error) && R[2][3] === 'Portal Name' && R[3][3] === 'New Card');
  ok('somebody changed it before: refused, and it says the new name', /Zebra x Lion/.test(set({ key: 'DzName00001', was: 'Zebra', name: 'Third' }).error) && R[1][3] === 'Zebra x Lion');
  const b = set({ was: 'Second', deliverable: 'Reel', name: 'Second B' }), c = set({ was: 'Not named', deliverable: 'Post', name: 'First A' }); ok('without a link: the right one of two rows', b.ok && c.ok && R[5][3] === 'Second B' && R[4][3] === 'First A', [b, c]);
  ok('no name, or Not named: refused', !set({ key: 'DzName00001', was: 'Zebra x Lion', name: ' ' }).ok && !set({ key: 'DzName00001', was: 'Zebra x Lion', name: 'not named' }).ok); }

// every link to the questions opens at the questions (?check=…)
{ const L = load(empty()), q = [['D1', '', 'theindianmemes', '', '', '', 'Still open?', '', 'Sent', '', '', '']], P = L.g.PropertiesService.getScriptProperties();
  ok('Slack message for everything: check=all', /cat=All&check=all$/.test(L.X.DOUBTS.text('U0BARFAHDL5', q))); ok('Slack message for a page manager: only the own pages', /&check=theindianmemes/.test(L.X.DOUBTS.text('U097Q6S7CSU', q))); ok('questions go only to Ritik, never to a page manager (user, 28 Dec)', JSON.stringify(L.X.DOUBTS.people('theindianmemes / sarcaxmic')) === '["U0BARFAHDL5"]');
  L.X.fixOldLinks_(P); const n = L.slack.length + L.fetched.length, u = decodeURIComponent(L.slack.join(' ')); L.X.fixOldLinks_(P); ok('old messages get the new link, once', (u.match(/check=all/g) || []).length === 2 && L.slack.length + L.fetched.length === n, L.slack);
  for (const f of ['apps-script/Code.gs', 'src/index.js']) { const t = require('fs').readFileSync(__dirname + '/../' + f, 'utf8').split('\n').filter((l) => /cat=All['"]/.test(l) && !/const SITE = /.test(l)); ok(f + ': no link without check', !t.length, t); } }

// 4. web entry, logs
{ const L = load(empty()); ok('wrong secret is refused', JSON.parse(L.g.doPost({ postData: { contents: '{"secret":"x","action":"jobs"}' } }).getContent()).ok === false);
  L.post({ action: 'log', rid: 'ab12cd34', row: { level: 'info', part: 'website', event: 'load', ms: 1400, details: 'first paint 300, questions 2500, phone' } }); L.post({ action: 'log', rid: 'ab12cd35', row: { level: 'info', part: 'website', event: 'load', ms: 2900, details: '=IMPORTXML(1)' } });
  const r = L.post({ action: 'nonsense', rid: 'ab12cd36' }), g = L.tabs.Logs; ok('visits and errors are in the Logs tab with their ID', !r.ok && g.length === 4 && g[1][4] === 'ab12cd34' && g[3][1] === 'error' && g[3][4] === 'ab12cd36', g);
  ok('speed line of the nightly message', /2 visits, 95 of 100 were ready within 2\.9 s \(questions 2\.5 s\)\. 1 error/.test(L.X.speedText_()), L.X.speedText_());
  for (let i = 0; i < 5010; i++) g.push([new Date(), 'info', 'website', 'load', '', 1, '']); const cut = L.X.trimLogs_(); ok('old log rows are removed', cut === 5013 - 5000 && g.length === 5001, [cut, g.length]); }

// 5b. a link is looked up ONCE, in all runs together (28 Dec 2026: the answers were never saved, 10,000 credits were used up; made-up links)
{ const t = empty(), D = Date.UTC(2026, 11, 7, 6) / 1000, post = JSON.stringify({ success: true, data: { xdt_shortcode_media: { is_video: false, taken_at_timestamp: D, owner: { username: 'theindianmemes' }, edge_media_to_caption: { edges: [{ node: { text: 'a made-up caption' } }] } } } });
  for (let i = 0; i < 3; i++) t['Slack log'].push(['C0TEST0001|' + (D + i * 60) + '.000100', '', '#x', 'theindianmemes', 'Shivalika Talukdar', 'https://www.instagram.com/p/FakeLink' + i + 'aa/', '', '', '', '', 'No', '', '', '', '']);
  const runs = [1, 2, 3].map(() => { delete t['Smart requests']; const L = load(t, { props: { SCRAPE_KEY: 'k' }, fetch: (u) => (/scrapecreators/.test(u) ? [200, post] : null) }); L.g.Utilities.sleep = () => {}; L.X.draftRows(true); return L.fetched.filter((u) => /scrapecreators.*instagram/.test(u)).length; });
  ok('three new links = three look-ups, and none again in the next runs', runs.join() === '3,0,0' && t['IG cache'].filter((r) => /^FakeLink/.test(r[0]) && r[3] === 'theindianmemes').length === 3, [runs, t['IG cache']]);
  const u = empty(); for (let i = 0; i < 8; i++) u['Slack log'].push(['C0TEST0001|' + (D + i * 60) + '.000100', '', '#x', 'theindianmemes', 'Shivalika Talukdar', 'https://www.instagram.com/p/FakeMore' + i + 'aa/', '', '', '', '', 'No', '', '', '', '']);
  const d = new Date(Date.now() + 19800000).toISOString().slice(0, 10), L = load(u, { props: { SCRAPE_KEY: 'k', IG_CALLS: JSON.stringify({ [d]: 197 }) }, fetch: (x) => (/scrapecreators/.test(x) ? [200, post] : null) }); L.g.Utilities.sleep = () => {}; L.X.draftRows(true);
  ok('never more than 200 look-ups a day, and the user is told once', L.fetched.filter((x) => /scrapecreators.*instagram/.test(x)).length === 3 && L.slack.filter((x) => /200/.test(x)).length === 1, [L.fetched, L.slack]); }

// 5c. the one-time count of look-ups from the saved pictures (made-up files, two pages of the list)
{ const t = empty(), F = (n, s) => ({ name: n, createdTime: '2026-12-07T06:00:' + s + 'Z' }), L = load(t, { fetch: (u) => (/drive\/v3\/files\?q=.*pageToken=/.test(u) ? [200, JSON.stringify({ files: [F('FakeA-1.jpg', '30')] })] : /drive\/v3\/files\?q=.*createdTime/.test(u) ? [200, JSON.stringify({ nextPageToken: 'n', files: [F('FakeA-1.jpg', '10'), F('FakeA-2.jpg', '11'), F('Fake-B-1.jpg', '12'), F('FakeA-11.jpg', '13')] })] : /drive/.test(u) ? [200, JSON.stringify({ files: [{ id: 'dir' }] })] : null) });
  L.X.auditLookups(); const a = (t['Look-up audit'] || []).slice(1).map((r) => r[0] + ' ' + r[1]);
  ok('one row per look-up, not per picture', a.join('|') === 'FakeA 2026-12-07 11:30:10|Fake-B 2026-12-07 11:30:12|FakeA 2026-12-07 11:30:30', a); L.X.auditLookups(); ok('counted once only', t['Look-up audit'].length === 4, t['Look-up audit']); }

// 5c2. the same link is not looked up again for its pictures, also when reading them fails; and not for the caption when its row is on the dashboard
{ const t = empty(), D = Date.UTC(2026, 11, 7, 6) / 1000, post = JSON.stringify({ success: true, data: { xdt_shortcode_media: { taken_at_timestamp: D, display_url: 'https://pic.test/a.jpg', owner: { username: 'someone.else' } } } });
  t['IG cache'].push(['FakeText1aa', 'Post', '07-12-2026 11:30 AM', 'someone.else', '07-12-2026 11:40 AM', D]);
  const n = [1, 2, 3].map(() => { const L = load(t, { props: { SCRAPE_KEY: 'k' }, fetch: (u) => (/scrapecreators/.test(u) ? [200, post] : null) }); try { L.X.MEDIA.postText('FakeText1aa', 'https://www.instagram.com/p/FakeText1aa/'); } catch (e) {} return L.fetched.filter((u) => /scrapecreators.*instagram/.test(u)).length; });
  ok('pictures that cannot be read: one look-up in all', n.join() === '1,0,0', n); }

// 5d. work left over waits for 4 fixed times a day, never "again in a minute" for ever (user, 28 Dec 2026)
{ const at = (x) => new Date(x + '+05:30').getTime(), show = (x) => new Date(x + 19800000).toISOString().slice(0, 16), L = load(empty()), N = (x) => show(L.X.nextLeftoverTime_(at(x)));
  ok('the next fixed time', [N('2026-12-07T09:00:00'), N('2026-12-07T10:42:00'), N('2026-12-07T15:00:00'), N('2026-12-07T23:30:00')].join() === '2026-12-07T10:43,2026-12-07T14:43,2026-12-07T18:43,2026-12-08T10:43', N('2026-12-07T10:42:00'));
  L.X.continueLater_(); ok('left over on a normal day: a fixed time', /T(10|14|18|22):43$/.test(show(Number(L.props.SMART_DUE))), show(Number(L.props.SMART_DUE)));
  const props = {}, mins = []; for (let i = 0; i < 12; i++) { const M = load(empty(), { props: i ? { ...props } : {} }); if (!i) M.X.afterBackfill_(); delete M.props.SMART_DUE; M.X.continueLater_(); mins.push(Math.round((Number(M.props.SMART_DUE) - Date.now()) / 60000)); Object.assign(props, M.props); }
  ok('after a backfill straight on, at most 10 times', mins.slice(0, 10).every((x) => x === 1) && mins.slice(10).every((x) => x >= 4), mins); }
// 5e. every error comes to the user in Slack, without keys, and the same one is not sent again within the hour
{ const t = empty(); t['Slack log'].push(['C0TEST0001|1796620000.000100', '', '#x', 'theindianmemes', 'Shivalika Talukdar', 'https://www.instagram.com/p/FakeLink1aa/', '', '', '', '', 'No', '', '', '', '']);
  const L = load(t, { props: { SCRAPE_KEY: 'k' }, fetch: (u) => { if (/scrapecreators/.test(u)) throw new Error('Timeout: https://api.test/x?key=SECRET123&a=1'); return null; } }); L.g.Utilities.sleep = () => { throw new Error('The number of columns does not match'); };
  L.X.draftRows(true); const S = () => L.slack.map(decodeURIComponent), m = S().filter((x) => /number of columns/.test(x));
  ok('an error while saving look-ups is sent to Slack, once', m.length >= 1 && new Set(m).size === m.length, L.slack);
  L.X.problem_('read media abc123', new Error('fetch https://api.test/x?key=SECRET123&a=1 failed')); L.X.problem_('read media xyz789', new Error('fetch https://api.test/x?key=SECRET123&a=1 failed'));
  const r = S().filter((x) => /read media/.test(x)); ok('same error for another file: one message, no key in it', r.length === 1 && !/SECRET/.test(S().join() + JSON.stringify(t.Logs)), r);
  L.post({ action: 'log', row: { level: 'error', part: 'website', event: 'load', ms: 5, details: 'errors 7' } }); ok('website errors too', S().some((x) => /website: load/.test(x)), L.slack); }

// 5f. API paused: no paid call; unknown links from 1 November on wait in "IG cache" for the browser, once; a row filled from the browser is used
{ const t = empty(), al = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const code = (ms) => { let n = BigInt(ms - 1314220021721) << 23n, s = ''; while (n > 0n) { s = al[Number(n & 63n)] + s; n >>= 6n; } return s; }, A = code(Date.UTC(2026, 11, 7)), B = code(Date.UTC(2026, 9, 7)), D = Date.UTC(2026, 11, 7, 6) / 1000;
  [A, B].forEach((c, i) => t['Slack log'].push(['C0TEST0001|' + (D + i * 60) + '.000100', '', '#x', 'theindianmemes', 'Shivalika Talukdar', 'https://www.instagram.com/p/' + c + '/', '', '', '', '', 'No', '', '', '', '']));
  const run = () => { delete t['Smart requests']; const L = load(t, { apiPaused: true, props: { SCRAPE_KEY: 'k' } }); L.g.Utilities.sleep = () => {}; L.X.draftRows(true); return L; };
  const n = run().fetched.concat(run().fetched).filter((u) => /scrapecreators/.test(u)).length, w = t['IG cache'].filter((r) => /^Waiting/.test(r[1]));
  ok('paused: no call, the November/December link waits once', n === 0 && w.length === 1 && w[0][0] === A, [n, w]);
  w[0].splice(1, 4, 'Post', '07-12-2026 5:30 AM', 'theindianmemes', '08-12-2026 5:30 AM'); const L = run(), m = L.X.igCache().map[A];
  ok('filled in from the browser: known, and not waiting again', m && m.user === 'theindianmemes' && !t['IG cache'].some((r) => /^Waiting/.test(r[1])), t['IG cache']); }

// 5g. the independent review of 28 Dec 2026: one test for each problem it found (made-up data)
{ const D = Math.floor(Date.now() / 1000) - 12 * 86400, day = new Date(Date.now() + 19800000).toISOString().slice(0, 10), IGP = /scrapecreators.*instagram/, dec = (L) => L.slack.map(decodeURIComponent), old = '01-12-2026 5:30 AM';
  const post = JSON.stringify({ data: { xdt_shortcode_media: { taken_at_timestamp: D, owner: { username: 'theindianmemes' } } } }), url = (c) => 'https://www.instagram.com/p/' + c + '/';
  const enr = (t, reqs, ans, props) => { const L = load(t, { props: { SCRAPE_KEY: 'k', ...props }, fetch: (u) => (IGP.test(u) ? ans : null) }); L.g.Utilities.sleep = () => {}; L.X.enrichFromInstagram(reqs.map((c) => ({ live: url(c), why: '' }))); return L.fetched.filter((u) => IGP.test(u)).length; };
  // 1. a deleted post is not paid for in every run; two rows with one new link = one call
  const t1 = empty(); t1['IG cache'].push(['FakeGone2aa', 'Reel', old, 'theindianmemes', old, D]);
  ok('review 1: deleted post, 4 runs = 1 call', [1, 2, 3, 4].map(() => enr(t1, ['FakeGone2aa'], [404, 'gone'])).join() === '1,0,0,0', t1['IG cache']);
  const t1b = empty(); t1b['IG cache'].push(['FakeBusy2aa', 'Reel', old, 'theindianmemes', old, D]);
  ok('review 1: a time-out is asked again after a day, not in the next run', [1, 2, 3].map(() => enr(t1b, ['FakeBusy2aa'], [500, 'busy'])).join() === '1,0,0' && t1b['IG cache'][1][3] === 'theindianmemes', t1b['IG cache']);
  ok('review 1: two rows with the same new link = 1 call', enr(empty(), ['FakeTwice1a', 'FakeTwice1a'], [200, post]) === 1);
  // 2. the daily limit cannot be counted = no call
  ok('review 2: broken counter = no call', enr(empty(), ['FakeCap11aa'], [200, post], { IG_CALLS: '{broken' }) === 0);
  // 3. one tracker run at a time
  const R = load(empty(), { props: { SMART_RUNNING: String(Date.now() - 60000) } }); R.X.runSmart();
  ok('review 3: a second run waits 3 minutes', R.triggers.filter((x) => x.fn === 'runSmart' && x.ms === 180000).length === 1 && !R.tabs['Smart requests'], R.triggers);
  const S = load(empty()); S.X.saveIgRow_(S.X.igCache().sh, ['a', 'b']); S.X.saveIgRow_(S.X.igCache().sh, ['c', 'd']); ok('review 3: rows are added under a lock, lock given back', S.tabs['IG cache'].length === 3 && S.g.LockService.getScriptLock().hasLock() === false, S.tabs['IG cache']);
  // 4. a backfill that was cut off starts again, 5 times; then the user is told
  const ago = new Date(Date.now() - 3600000).toISOString(), pr = { BACKFILL: JSON.stringify({ chans: ['C1'], items: [], i: 0, done: false, started: ago, updated: ago, names: ['#x'] }) }, seen = []; let B;
  for (let i = 0; i < 6; i++) { B = load(empty(), { props: { ...pr } }); B.X.restartBackfill_(B.g.PropertiesService.getScriptProperties(), []); seen.push(B.triggers.filter((x) => x.fn === 'runBackfill').length); Object.assign(pr, B.props); }
  ok('review 4: cut-off backfill: 5 new starts, then given up and told', seen.join() === '1,1,1,1,1,0' && JSON.parse(pr.BACKFILL).done === true && dec(B).some((x) => /given up after 5 tries/.test(x)), [seen, dec(B)]);
  const W = load(empty(), { props: { BACKFILL: JSON.stringify({ chans: ['C1'], done: false, started: new Date().toISOString() }) } }); W.X.restartBackfill_(W.g.PropertiesService.getScriptProperties(), []); ok('review 4: a backfill that still works is left alone', W.triggers.length === 0);
  // 5. an error or a run stopped by Google: planned again, and the user is told
  const E = load(empty()); E.g.SpreadsheetApp.getActiveSpreadsheet = E.g.SpreadsheetApp.openById = () => { throw new Error('Service Spreadsheets failed'); }; try { E.X.runSmart(); } catch (e) {}
  ok('review 5: after an error the next run is planned', E.triggers.some((x) => x.fn === 'runSmart') && !E.props.SMART_RUNNING && dec(E).some((x) => /Spreadsheets failed/.test(x)), [E.triggers, dec(E)]);
  const K = load(empty(), { props: { SMART_RUNNING: String(Date.now() - 3600000), LOOKUP_AUDIT: 'done' } }); K.X.hourlyJobs_();
  ok('review 5: a run stopped by Google is noticed within the hour', K.triggers.some((x) => x.fn === 'runSmart') && !K.props.SMART_RUNNING && dec(K).some((x) => /stopped a run/.test(x)), [K.triggers, dec(K)]);
  // 6. an export that does not open: photos stay waiting, tried again later, given up in the end
  const M = load(empty(), { props: { WA_MEDIA_TODO: JSON.stringify({ 'Test group': { hid: '1', driveId: 'x', size: 100 } }) }, fetch: (u) => (/drive/.test(u) ? [503, 'busy'] : null) }); M.X.waMediaWorker_(0);
  ok('review 6: export does not open: again in 5 minutes', M.triggers.some((x) => /^runWaMedia/.test(x.fn) && x.ms === 300000) && JSON.parse(M.props.WA_MEDIA_TODO)['Test group'].fail === 1, [M.triggers, M.props.WA_MEDIA_TODO]);
  const MZ = load(empty(), { props: { WA_MEDIA_TODO: JSON.stringify({ G: { hid: '1', driveId: 'x', size: 100 } }) }, fetch: (u) => (/files\?q=/.test(u) ? [200, '{"files":[{"id":"dir","name":"x"}]}'] : /drive/.test(u) ? [503, 'busy'] : null) }); MZ.X.waMediaWorker_(0);
  ok('review 6: the folder is there but the export does not open: not counted as done', MZ.props.WA_MEDIA_TODO.includes('"fail":1'), [MZ.triggers, MZ.props.WA_MEDIA_TODO]);
  const M2 = load(empty(), { props: { WA_MEDIA_TODO: JSON.stringify({ 'Test group': { hid: '1', driveId: 'x', size: 100, fail: 12 } }) }, fetch: (u) => (/drive/.test(u) ? [503, 'busy'] : null) }); M2.X.waMediaWorker_(0);
  ok('review 6: after 12 tries: stopped and told', !M2.triggers.length && M2.props.WA_MEDIA_TODO === '{}' && dec(M2).some((x) => /given up for Test group/.test(x)), [M2.triggers, dec(M2)]);
  // ---- second look of the reviewer at the fixes
  const likes = JSON.stringify({ data: { xdt_shortcode_media: { taken_at_timestamp: D, owner: { username: 'theindianmemes' }, edge_media_preview_like: { count: 5 } } } });
  ok('review 1: two rows, one new link with likes = 1 call', enr(empty(), ['FakeTwice2a', 'FakeTwice2a'], [200, likes]) === 1);
  const LK = load(empty()), lk = { n: 0 }, real = LK.g.LockService.getScriptLock(); LK.g.LockService.getScriptLock = () => ({ ...real, hasLock: () => false, tryLock: () => { lk.n++; return true; }, releaseLock() { lk.n += 100; } }); LK.X.saveIgRow_(LK.X.igCache().sh, ['a', 'b']); ok('review 3: the lock is really taken and given back', lk.n === 101, lk);
  const HB = load(empty(), { props: { BACKFILL: pr.BACKFILL.replace('"done":true', '"done":false'), LOOKUP_AUDIT: 'done' } }); HB.X.hourlyJobs_(); ok('review 4: the hourly check really looks for it', HB.triggers.some((x) => x.fn === 'runBackfill'), HB.triggers);
  const LB = load(empty()); LB.g.LockService.getScriptLock = () => ({ hasLock: () => false, waitLock() { throw new Error('Lock timeout'); }, tryLock: () => false, releaseLock() {} }); LB.X.runSmart(); ok('review 3: lock busy: the tracker comes back in 3 minutes', LB.triggers.some((x) => x.fn === 'runSmart' && x.ms === 180000), LB.triggers);
  // a link whose post cannot be read gets its decision once; it is not paid for again and takes no other link's turn
  const res = (t, codes, o) => { const L = load(t, { props: { SCRAPE_KEY: 'k' }, fetch: (u) => (IGP.test(u) ? [404, 'gone'] : /drive\/v3\/files\?q=/.test(u) ? [200, '{"files":[{"id":"dir","name":"x"}]}'] : null), ...o }); L.g.Utilities.sleep = () => {}; if (o && o.before) o.before(L);
    const all = codes.map((c) => ({ live: url(c), status: 'Live', page: 'theindianmemes', requestTs: D, why: '' })).concat([{ key: 'C1|1', status: 'Pending', page: 'theindianmemes', request: 'x', requestTs: D - 3600, text: 'made-up brief', campaign: 'Not named', why: '' }]);
    L.X.resolveWithMedia(all, {}); return L.fetched.filter((u) => IGP.test(u)).length; };
  const t7 = empty(); ['FakeLost1aa', 'FakeLost2aa', 'FakeLost3aa'].forEach((c) => t7['IG cache'].push([c, 'Check failed (404): gone', '', '', old]));
  ok('second look 1: unreadable posts are asked once, not in every run', [1, 2, 3].map(() => res(t7, ['FakeLost1aa', 'FakeLost2aa', 'FakeLost3aa'])).join() === '3,0,0' && t7['IG cache'].slice(1).filter((r) => r[14]).length === 3, t7['IG cache']);
  const t8 = empty(), WC = 'DhVvaaaaaaa'; ok('second look 1: paused: a waiting link gets no decision', res(t8, [WC], { apiPaused: true }) === 0 && t8['IG cache'].filter((r) => /^Waiting/.test(r[1])).length === 1 && !t8['IG cache'].slice(1).some((r) => r[14]), t8['IG cache']);
  const tr = empty(); tr['IG cache'].push([WC, 'Check failed (402): limit', '', '', new Date(Date.now() + 19800000).toISOString().slice(0, 10).split('-').reverse().join('-') + ' 0:01 AM']); res(tr, [WC], { apiPaused: true }); ok('paused: a link refused today goes on the browser list at once', tr['IG cache'].some((r) => /^Waiting/.test(r[1])), tr['IG cache']);
  const t9 = empty(); t9['IG cache'].push([WC, 'Check failed (404): not available in the browser', '', '', old]); res(t9, [WC], { apiPaused: true }); ok('second look 4: a removed post does not go back to the browser list', t9['IG cache'].length === 2, t9['IG cache']);
  // two workers: when one has given up, the other one changes nothing any more
  const M3 = load(empty(), { props: { HISTORY: JSON.stringify([{ id: '1', state: 'failed' }]), WA_MEDIA_TODO: JSON.stringify({ G: { hid: '1', driveId: 'x', size: 100, fail: 5 } }) }, fetch: (u) => { if (/drive/.test(u)) { M3.props.WA_MEDIA_TODO = '{}'; return [503, 'busy']; } return null; } }); M3.X.waMediaWorker_(1);
  ok('second look 2: a job given up stays given up', !M3.triggers.length && JSON.parse(M3.props.HISTORY)[0].state === 'failed', [M3.triggers, M3.props.HISTORY]);
  // a message with 3 pictures that was started is finished, and the next message is not started when the time is over
  const KEY = (n) => 'C0TEST0001|17966200' + n + '0.000100', t10 = empty(); let now = Date.now(), pics = 0; [1, 2].forEach((n) => t10['Slack log'].push([KEY(n), '', '#x', 'theindianmemes', 'Muskan', 'please post', '', '', 'a.jpg, b.jpg, c.jpg', '', 'No', '', '', '', '']));
  const P3 = load(t10, { fetch: (u) => { if (/conversations.replies/.test(u)) { const n = /17966200(\d)0/.exec(decodeURIComponent(u))[1]; return [200, JSON.stringify({ ok: true, messages: [{ ts: '17966200' + n + '0.000100', files: ['a', 'b', 'c'].map((x) => ({ id: x, name: x + '.jpg', mimetype: 'image/jpeg', url_private: 'https://files.test/' + n + x })) }] })]; } if (/files\.test/.test(u)) { pics++; now += 280000; return [404, 'x']; } return null; } });
  P3.g.Utilities.sleep = () => {}; P3.X.draftRows(true); pics = 0; now = Date.now(); const RD = P3.g.Date; P3.g.Date = new Proxy(RD, { get: (x, k) => (k === 'now' ? () => now : x[k]) });
  P3.X.MEDIA.requestText({ source: 'Slack', key: KEY(1), msgs: [KEY(1), KEY(2)], from: 'Muskan' }, {}, P3.X.MEDIA.tab(), []); P3.g.Date = RD;
  ok('second look 3: a message that was started is finished, no new one is started', pics === 3, pics);
  // waiting links cost no waiting time and one read of the tab
  const tw = empty(); for (let i = 0; i < 20; i++) tw['Slack log'].push(['C0TEST0001|' + (D + i * 60) + '.000100', '', '#x', 'theindianmemes', 'Shivalika Talukdar', url('DhVv' + String.fromCharCode(97 + i) + 'aaaaaa'), '', '', '', '', 'No', '', '', '', '']);
  const TW = load(tw, { apiPaused: true, props: { SCRAPE_KEY: 'k' } }); let slept = 0; TW.g.Utilities.sleep = (x) => { slept += x; }; TW.X.draftRows(true); ok('review 8: 20 waiting links: listed, no sleeping', slept === 0 && tw['IG cache'].filter((r) => /^Waiting/.test(r[1])).length === 20, [slept, tw['IG cache'].length]);
  const gh = (min, st) => (x) => (/check-runs/.test(x) ? { check_runs: [{ name: 'test', status: st, conclusion: st === 'completed' ? 'success' : null }] } : { commit: { committer: { date: new Date(Date.now() - min * 60000).toISOString() } } }), TT = load(empty());
  ok('review: new code waits until its tests are done', TT.X.testsOf_(gh(20, 'in_progress'), 'main').state === 'wait' && TT.X.testsOf_(gh(20, 'completed'), 'main').state === 'ok');
  const GM = load({}, { props: { GEMDAY_STATE: JSON.stringify({ from: 1, till: 2, tries: 0, day: 'x', runs: 28 }) } }); let g3 = 0; GM.g.SpreadsheetApp.getActiveSpreadsheet = GM.g.SpreadsheetApp.openById = () => { throw new Error('Service Spreadsheets failed'); }; for (let i = 0; i < 4; i++) { GM.triggers.length = 0; try { GM.X.GEMDAY.more(); } catch (e) {} g3 += GM.triggers.length; } ok('second look 6: Gemini stops by itself after 30 runs', GM.triggers.length === 0 && g3 === 2, [g3, GM.props.GEMDAY_STATE]);
  const SL9 = load(empty()); SL9.X.slack('chat.postMessage', { channel: 'U1', text: 'x'.repeat(30000) }); SL9.X.slack('chat.postMessage', { channel: 'U1', text: 'short' });
  ok('a long message (night report) is sent in the body, not in the address', SL9.fetched[0] === 'https://slack.com/api/chat.postMessage' && SL9.slack[0].length > 30000 && /text=short/.test(SL9.fetched[1]), SL9.fetched.map((x) => x.length));
  // 9. small ones
  const F = load(empty()); ok('review 9: a Slack text is never a formula', F.X.buildRow({ channel: 'C1', ts: '1796620000.000100', text: '=IMPORTXML("x")', user: 'U1' }, 'k')[5].startsWith("'="));
  const Z = load(empty()); ok('review 9: an empty request is refused', JSON.parse(Z.g.doPost({ postData: { contents: 'null' } }).getContent()).ok === false && !(Z.tabs.Logs || []).length, Z.tabs.Logs); }

// 6. Instagram look-ups: a refused API key (402) is no try of the link (made-up links)
{ const t = empty(), old = '01-12-2026 10:00 AM', body = '{"success":false,"credits_charged":0,"api_key_credits_used":500,"api_key_credit_limit":500}';
  for (let i = 0; i < 3; i++) { t['IG cache'].push(['FakeCodeAAA1', 'Check failed (402): ' + body, '', '', old]); t['IG cache'].push(['FakeCodeBBB2', 'Check failed (500): oops', '', '', old]); }
  const L = load(t, { fetch: (u) => (/^https:\/\/api\.scrapecreators\.com\//.test(u) ? [402, body] : null) }), m = L.X.igCache().map;
  ok('3 refused-key failures: the link is looked up again', !m.FakeCodeAAA1, m.FakeCodeAAA1); ok('3 real failures: the link is given up', !!m.FakeCodeBBB2);
  L.X.igLookup('https://www.instagram.com/p/FakeCodeAAA1/'); L.X.igLookup('https://www.instagram.com/p/FakeCodeAAA1/');
  ok('a refused key warns the user once a day', L.slack.length === 1 && /limit%20of%20500|limit of 500/.test(L.slack[0]), L.slack); }

// 5. backup
const N0 = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
{ const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', good = (u) => (/export\?format=xlsx/.test(u) ? [200, '', xlsx, 90000] : null);
  const L = load(empty(), { fetch: good, files: ['Dashboard 2020-01-01.xlsx', 'something else.xlsx'] }), a = L.X.dailyBackup_(), left = () => L.files.filter((f) => !f.trashed).map((f) => f.getName());
  ok('both sheets are saved, the one from long ago is removed, other files stay', /Dashboard 88 KB, Bot sheet 88 KB/.test(a) && left().length === 3 && left().includes('something else.xlsx'), [a, left()]);
  { const N = load(empty(), { fetch: good, files: ['Dashboard ' + N0() + '.xlsx'] }); N.X.dailyBackup_(); const names = N.files.filter((f) => !f.trashed).map((f) => f.getName()); ok('a second copy of the same day replaces the first', names.length === 2 && N.files[0].trashed, names); }
  ok('only once a day', L.X.dailyBackup_() === 'done before' && left().length === 3); ok('the nightly message says so', /both sheets saved today/.test(L.X.backupText_()), L.X.backupText_());
  const M = load(empty(), { fetch: (u) => (/export\?format=xlsx/.test(u) ? [500, 'x', 'text/html', 90000] : null) }); [1, 2, 3, 4].forEach(() => M.X.dailyBackup_());
  ok('it tries again, and tells the user once after 3 failures', M.slack.length === 1 && /daily%20backup/.test(M.slack[0]) && /everything%20else%20works/.test(M.slack[0]) && M.tabs.Logs.length === 5 && !M.props.BACKUP_ON, [M.slack, M.tabs.Logs.length]); }

// Status: jobs that wait or run are never dropped from the list
{ const L = load(empty()), h = [...Array(30)].map((_, i) => ({ id: String(1000 + i), kind: 'WhatsApp', what: 'Group ' + i + ' · ' + 'x'.repeat(120), state: i < 3 || (i > 10 && i < 18) ? 'queued' : 'done' })); L.X.saveHistory(h);
  const a = L.X.history(), j = L.X.jobsInfo(); ok('10 waiting chats all stay in Status, and it fits in 9 KB', a.filter((e) => e.state === 'queued').length === 10 && j.filter((e) => e.state === 'queued').length === 10 && L.props.HISTORY.length < 9000, [a.length, j.length, L.props.HISTORY.length]); }

// the tracker runs 30 minutes after a new message; more messages do not push it back
{ const L = load(empty()), now = Date.now, T0 = now(); let t = [], at = T0; Date.now = () => at;
  L.g.ScriptApp.getProjectTriggers = () => t.slice(); L.g.ScriptApp.deleteTrigger = (x) => { t = t.filter((y) => y !== x); };
  L.g.ScriptApp.newTrigger = (f) => ({ timeBased: () => ({ after: (ms) => ({ create: () => t.push({ at: at + ms, getHandlerFunction: () => f }) }) }) });
  const due = () => t.filter((x) => x.getHandlerFunction() === 'runSmart').map((x) => Math.round((x.at - T0) / 60000));
  L.X.markSmartDirty(); const a = due(); at = T0 + 12 * 60000; L.X.markSmartDirty(); const b = due(); at = T0 + 20 * 60000; L.X.markSmartDirty(true); const c = due(); Date.now = now;
  ok('tracker: 30 minutes after a new message, not pushed back by the next one; 1 minute after a chat was read', String(a) === '30' && String(b) === '30' && String(c) === '21', [a, b, c]); }

// the nightly report finds today's checks although Google made real dates of the times, and a brief whose page was found later is not called missing
{ const t = empty(), f = require('./fake-google.js'), L0 = load(empty()), now = new Date(), day = L0.g.Utilities.formatDate(now, '', 'dd-MM-yyyy'), link = 'https://x.slack.com/archives/C0TEST0001/p1798200000000100';
  t['Daily check'] = [['Date covered', 'Checked on', 'Status', 'What was done', 'Still pending'], ['a to b', now, 'Done', 'Tracker: 3 right, 2 fixed', 'None'], ['PORTAL a to b', now, 'Done', '10 cards read', 'None']];
  const row = Array(21).fill(''); row[0] = day + '\n1:51 PM'; row[2] = 'sarcaxmind'; row[9] = 'Pending'; row[14] = 'Claude checked'; row[16] = link; t.Requests.push(row);
  const d = Array(21).fill(''); d[0] = day + '\n1:51 PM'; d[2] = 'FIM channel – page not mentioned'; d[8] = 'Pending'; d[10] = link; t['Smart requests'] = [Array(21).fill('h'), d];
  const L = f(t); L.X.dailyReport_(); const m = decodeURIComponent(L.slack.join(' ')).replace(/\+/g, ' ');
  ok('nightly report: the checks of today are in it', /Checks today: 1 Claude, 1 portal/.test(m) && /10 cards read/.test(m) && /3 right, 2 fixed/.test(m) && !/No Claude check/.test(m), m); ok('nightly report: nothing is called missing', /Every tracked request/.test(m), m); }

// mistakes the tracker made once (27–28 Dec 2026): each one has its made-up copy here, so it can never come back
{ const D = Date.UTC(2026, 11, 7, 6) / 1000, H = 3600, code = (t) => { let n = BigInt(Math.round(t * 1000) - 1314220021721) << 23n, o = ''; const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; while (n) { o = a[Number(n % 64n)] + o; n /= 64n; } return o; }, url = (c) => 'https://www.instagram.com/p/' + c + '/';
  const run = (wa, o = {}) => { const t = empty(); t['WhatsApp log'] = [Array(12).fill('h')]; t['Smart requests'] = undefined; delete t['Smart requests'];
    wa.forEach((m, i) => t['WhatsApp log'].push([m.key || 'WA|' + m.g + '|' + (D + m.t) + '|k' + i, '', m.g, m.who, m.text || '', '', D + m.t, '', '', m.re || '', m.file || '', m.file ? 'image' : 'text']));
    (o.slack || []).forEach((m) => t['Slack log'].push(['C0TEST0001|' + (D + m.t) + '.000100', '', '#x', o.page, m.who, m.text || '', '', '', m.file || '', m.th === undefined ? '' : String(D + m.th) + '.000100', m.th === undefined ? 'No' : 'Yes', '', '', '', '']));
    (o.ig || []).forEach((x) => t['IG cache'].push([x.c, 'Post', '', x.page, '', '', '', '', '', x.cap || '']));
    t['Portal cards'] = [Array(11).fill('h')].concat((o.cards || []).map((x) => [x.c, url(x.c), x.page, x.name, 'Approved', '', '', '', '', '', '']));
    const L = load(t); return L.X.draftRows(true).all; };
  const req = (r, p) => r.filter((x) => x.request && (!p || x.page === p)), HOME = 'Indian Savage text (Main)', ALL = 'Campaign Central', P = 'indiansavagetexts';
  const LEMON = 'LEMON SOAP – Launch Brief\n\nThe overall communication should position Lemon Soap as the freshest thing of the summer. Objective: talk about the nostalgia of old bathrooms, the promotional price and the cast of the new film clip. Build conversations around Zesty and the people who come back home and wash their hands. Keep the tone light, keep it fun and never compare it with another soap.';

  { const r = run([{ g: ALL, t: 0, who: 'Asha Demo', text: 'Hello! there is a Lemon Soap brand campaign, for the pages shared below.\nI will add the page admins there. Please check the brief once they share\ntheindianmemes\nsarcaxmic\ngirls.life.stories' }]); ok('an announcement ("check the brief once they share") is no request', !req(r).length, req(r).map((x) => [x.page, x.deliverable])); }
  { const r = run([{ g: ALL, t: 0, who: 'Asha Demo', text: 'New brief for girls.life.stories and theindianmemes, please share the draft', file: 'lemon.jpg' }]); ok('"girls.life.stories" is a page name, not a story ask', req(r, 'theindianmemes').length === 1 && req(r)[0].deliverable !== 'Story', req(r).map((x) => [x.page, x.deliverable])); }

  { const c = code(D + H), r = run([{ g: ALL, t: 0, who: 'Asha Demo', text: 'https://news.example.com/zesty-pelican-becomes-the-first-astronaut-bird/' }, { g: ALL, t: 20, who: 'Asha Demo', text: 'Needs to be covered on all owned pages' }, { g: ALL, t: 60, who: 'Asha Demo', text: 'Pls allign kardo, need to send live links', key: 'WA|ask' }, { g: ALL, t: H + 60, who: 'Chanda', text: url(c), re: 'WA|ask' }],
      { ig: [{ c, page: 'sarcastic.ind', cap: 'Zesty the pelican is the first astronaut with feathers' }] }), q = req(r, 'sarcastic.ind'); ok('"needs to be covered on all owned pages": a request for the page that answers with its link', q.length === 1 && q[0].live.includes(c) && q[0].from === 'Asha Demo', r.map((x) => [x.request, x.page, x.live])); }
  { const r = run([{ g: ALL, t: 0, who: 'Asha Demo', text: '@all pls update tracker sheet, only reach is missing', file: 'sheet.png' }]); ok('office matters are no request', !req(r).length, req(r)); }

  { const c = code(D + 5 * 86400), r = run([{ g: HOME, t: 0, who: 'Asha Demo', text: LEMON }], { cards: [{ c, page: P, name: 'Blue Scooter x Asset Amp' }], ig: [{ c, page: P, cap: 'nice scooter' }] }), q = req(r, P); ok('a brief never takes the only portal card of the week when the brand is another one', q.length === 1 && !q[0].live, r.map((x) => [x.request, x.live, x.why])); }
  { const c = code(D + 2 * H), r = run([{ g: HOME, t: 0, who: 'Asha Demo', text: LEMON }], { cards: [{ c, page: P, name: 'Blue Scooter Film' }], ig: [{ c, page: P, cap: 'promotional nostalgia: the cast is back home, people talk' }] }); ok('everyday words (nostalgia, cast, back) prove nothing', req(r, P).every((x) => !x.live), r.map((x) => [x.request, x.live, x.why])); }

  { const c = code(D + 30 * H), v = 'WA|v', r = run([{ g: ALL, t: 0, who: 'Asha Demo', text: LEMON }, { g: ALL, t: 60, who: 'Asha Demo', text: 'the same brief for Indian Savage Text' }, { g: HOME, t: 300, who: 'You', text: LEMON }, { g: HOME, t: 28 * H, who: 'Aaditya', file: 'draft.jpg', key: v },
      { g: HOME, t: 29 * H, who: 'Asha Demo', text: '#LemonSoap #Zesty' }, { g: HOME, t: 29 * H + 60, who: 'Asha Demo', text: 'this is approved', re: v }, { g: HOME, t: 29 * H + 70, who: 'Asha Demo', text: 'Please take it live with the above shared mandates', key: 'WA|m' }, { g: HOME, t: 30 * H + 60, who: 'Aaditya', text: url(c), re: 'WA|m' }], { ig: [{ c, page: P, cap: 'so fresh #LemonSoap' }] }), q = req(r, P);
    ok('the same brief in two groups, passed on by the page side, hashtags the next day: ONE request, first sender, first time, with its link', q.length === 1 && q[0].requestTs === D && q[0].from === 'Asha Demo' && q[0].live.includes(c), r.map((x) => [x.request, x.from, x.group, x.live])); }
  { const c = code(D - 20 * 86400), r = run([{ g: HOME, t: 0, who: 'You', text: url(c) }, { g: HOME, t: 20, who: 'You', text: 'ye campaign kis grp mai aya tha? Mil nahi raha' }], { ig: [{ c, page: P }] }); ok('a link somebody only asks about makes no row', !r.length, r.map((x) => [x.request, x.live])); }

  { const c = code(D + H), S = (page, slack, o) => run([], Object.assign({ page, slack }, o)), pg = 'theindianmemes';
    let r = S(pg, [{ t: 0, who: 'Ravi Demo', text: 'Leadership Keynote | Brief (https://docs.google.com/document/d/1abc/edit)' }, { t: 1800, who: 'Shivalika Talukdar', text: 'Caption: the festival is here', file: 'draft.png' }, { t: 2400, th: 1800, who: 'Ravi Demo', text: 'use this caption and go live' }, { t: H + 60, th: 1800, who: 'Shivalika Talukdar', text: url(c) + ' its live' }], { ig: [{ c, page: pg }] });
    ok('the page team shows its draft in a new message, the requester says "go live" there: the link belongs to his request', r.length === 1 && r[0].live.includes(c) && r[0].from === 'Ravi Demo', r.map((x) => [x.request, x.from, x.live, x.why]));
    const sid = String((BigInt(Math.round((D + 3 * H) * 1000) - 1314220021721) << 23n) + 5n), story = (name) => S(pg, [{ t: 0, who: 'Ravi Demo', text: 'please take this live #Zesty', file: 'zesty.png' }, { t: H + 60, th: 0, who: 'Shivalika Talukdar', text: url(c) }, { t: 2 * H, th: 0, who: 'Ravi Demo', text: 'take it live as a story also' }, { t: 3 * H + 60, who: 'Shivalika Talukdar', text: 'https://www.instagram.com/stories/theindianmemes/' + sid + '/' }], { ig: [{ c, page: pg }], cards: [{ c: sid, page: pg, name }] });
    r = story('Zesty Scooter Asset'); ok('a story asked in the thread, its link sent as a new message: joined by the brand on the portal card', r.filter((x) => x.deliverable === 'Story').length === 1 && r.some((x) => x.request && x.live.includes(sid)), r.map((x) => [x.request, x.live, x.why]));
    r = story('Blue Pens Asset'); ok('and not joined when the card has another brand', !r.some((x) => x.request && x.live.includes(sid)), r.map((x) => [x.request, x.live, x.why]));
    r = S(pg, [{ t: 0, who: 'Ravi Demo', text: 'new creative requirement for the page\nCopy: soap is not dead\nAsset: https://drive.google.com/file/d/1abc/view' }]); ok('"new creative requirement" is a request', r.length === 1, r);
    r = S(pg, [{ t: 0, who: 'Ravi Demo', text: 'Lemon Festival 2026 Media & Marketing Brief\n\nCampaign: Lemon Festival 2026\nAnnouncement: record opening\n\nObjective\n\nBuild conversation around the record opening. Key insight: people do not only shop more, they shop differently. Use the numbers of the attached picture and keep the post like a news update, with a strong first line and the source below it.' }]); ok('a brief with the word "insight" in it is still a request', r.length === 1, r); }
}

// Gemini reads the day by itself; the night report compares it with Claude's rows
{ const t = empty(), now = Math.floor(Date.now() / 1000), f0 = load(empty()).g.Utilities, st = (x, f) => f0.formatDate(new Date(x * 1000), '', f || 'dd-MM-yyyy h:mm a'), T = now - 3600 - (now % 60), key = (n) => (T + n) + '.000100';
  const say = (n, who, text, th) => t['Slack log'].push(['C0TEST0001|' + key(n), st(T + n), '#tim', 'theindianmemes', who, text, '', '', '', th === undefined ? '' : key(th), th === undefined ? 'No' : 'Yes', 'new', '', st(T + n), '']);
  say(0, 'Asha Demo', 'new brief for Lemon Soap, take it live please'); say(300, 'Shivalika Talukdar', 'https://www.instagram.com/p/Test01abcde/', 0); say(1200, 'Ravi Demo', 'new brief for Zebra Pens'); say(2700, 'Ravi Demo', 'good morning all');
  const row = (n, who, name, live, status) => { const x = Array(21).fill(''); x[0] = st(T + n, 'dd-MM-yyyy') + '\n' + st(T + n, 'h:mm a'); x[2] = 'theindianmemes'; x[3] = name; x[5] = live; x[9] = status; x[14] = 'Claude checked'; x[15] = who; x[16] = 'https://x.slack.com/archives/C0TEST0001/p' + key(n).replace('.', ''); x[18] = live ? 'Test01abcde' : ''; t.Requests.push(x); };
  row(0, 'Asha Demo', 'Lemon Soap', 'https://www.instagram.com/p/Test01abcde/', 'Live'); row(1200, 'Ravi Demo', 'Zebra Pens', '', 'Pending');
  t['Daily check'] = [['Date covered', 'Checked on', 'Status', 'What was done', 'Still pending'], ['a to b', st(now, 'dd-MM-yyyy HH:mm'), 'Done', 'x', 'None']]; let sent = '';
  const run = (reply) => { const L = load(t, { props: { GEMINI_KEY: 'k', GEMDAY_SET: '1' }, fetch: (u, q) => { if (/generativelanguage/.test(u)) { sent = JSON.parse(q.payload).contents[0].parts[0].text; return reply === null ? [503, 'busy'] : [200, JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] })]; } if (/RULEBOOK/.test(u)) return [200, 'RULE ONE']; if (/GEMINI\.md/.test(u)) return [200, 'GUIDE ONE']; return null; } }); L.g.Utilities.sleep = () => {}; L.X.GEMDAY.start(); return L; };
  let L = run({ requests: [{ msg: 'm1', page: 'theindianmemes', campaign: 'Lemon Soap', status: 'Live' }, { msg: 'm4', page: 'theindianmemes', campaign: '', status: 'Pending' }], links: [{ code: 'Test01abcde', page: 'theindianmemes', request_msg: 'm1' }] }), m = L.X.GEMDAY.text();
  ok('Gemini gets the whole rulebook and the raw messages, not the dashboard or the draft', /RULE ONE/.test(sent) && /Zebra Pens/.test(sent) && !/Claude checked/.test(sent), sent.slice(0, 300));
  ok('compared with Claude: same, missed and extra are counted', /Same as Claude: 2 of 4 \(50%\)/.test(m) && /Requests: 1 of 2 the same, 1 extra\. Live links: 1 of 1/.test(m) && /Missed: theindianmemes, Zebra Pens/.test(m) && /Extra: theindianmemes/.test(m), m);
  ok('nothing on the dashboard is changed by it', t.Requests.length === 3 && t.Requests[2][9] === 'Pending'); L.X.dailyReport_(); ok('it is in the night report', /Gemini(\+|%20| )next/.test(L.slack.join(' ')), L.slack);
  const les = String(t['Gemini check'][1][8]); ok('the night report writes down what Gemini got wrong, with the right answer', /new brief for Zebra Pens.*you saw no request\. Right: a request for theindianmemes, Pending/.test(les) && /good morning all.*Right: no request of its own/.test(les), les);
  t['Gemini check'][1][0] = 'yesterday'; L = run({ requests: [], links: [] }); ok('the next reading gets the guide, then its own mistakes, then the rulebook', sent.indexOf('GUIDE ONE') > 0 && sent.indexOf('GUIDE ONE') < sent.indexOf('you saw no request. Right') && sent.indexOf('you saw no request. Right') < sent.indexOf('RULE ONE'), sent.slice(0, 900));
  { const w = empty(), at = (n) => st(T + n), long = 'LEMON SOAP – talking points. Build the conversation around the soap being fresh, bright and ready for the summer, with the first line about clean hands, the second about the scent and the last about where to buy it.';
    w['WhatsApp log'] = [Array(12).fill('h')]; [['Campaign Central', 0], ['Indian Savage text (Main)', 1800]].forEach(([g, n], i) => w['WhatsApp log'].push(['WA|' + g + '|' + i, at(n), g, 'Asha Demo', long, '', T + n, at(n), '', '', '', 'text']));
    const x = Array(21).fill(''); x[0] = st(T, 'dd-MM-yyyy') + '\n' + st(T, 'h:mm a'); x[2] = 'indiansavagetexts'; x[3] = 'Lemon Soap'; x[9] = 'Pending'; x[14] = 'Claude checked'; x[15] = 'Asha Demo'; x[17] = 'Campaign Central'; w.Requests.push(x);
    w['Daily check'] = t['Daily check']; w['Gemini check'] = [['Day', 'Part', 'Read till (IST)', 'Model', 'New messages', 'Answer', 'Tried', 'Compared with Claude'], ['d1', 1, '', 'g', 2, JSON.stringify({ r: [['WA|Campaign Central|0', 'indiansavagetexts', 'Lemon', 'Pending'], ['WA|Indian Savage text (Main)|1', 'indiansavagetexts', 'Lemon', 'Pending']], l: [] }), 1, '']];
    const k = load(w, { props: { GEMDAY_SET: '1', GEMDAY_STATE: JSON.stringify({ from: now - 86400, till: now, tries: 1, day: 'd1', parts: 1, n: 2, cut: 0 }) } }).X.GEMDAY.text(true); ok('the same brief in two groups counts once in the comparison', /Same as Claude: 1 of 1 \(100%\)/.test(k), k); }
  delete t['Gemini check']; L = run(null); m = L.X.GEMDAY.text(); ok('Gemini busy: the report says so', /could not finish today: Gemini busy/.test(m), m); }

// 6. new code is used only when its tests passed
{ const run = (runs, minutes) => { const saved = [], L = load(empty(), { props: { CODE_SHA: 'old' }, fetch: (u, q) => { const j = (x) => [200, JSON.stringify(x)], c = { sha: 'abcdef1234567', commit: { message: 'x', committer: { date: new Date(Date.now() - minutes * 60000).toISOString() } } };
      if (/check-runs/.test(u)) return runs ? j({ check_runs: runs }) : [403, 'no']; if (/\/commits\?/.test(u)) return j([c]); if (/\/commits\//.test(u)) return j(c); if (/\/contents\//.test(u)) return [200, 'const CONFIG = { new }\nfunction updateFromGitHub_() {}'];
      if (/script\.googleapis/.test(u)) { if (q.method === 'put' && /content$/.test(u)) saved.push(1); return j(/content$/.test(u) ? { files: [{ name: 'Code', type: 'SERVER_JS', source: 'old' }] } : { versionNumber: 5, deployments: [] }); } return null; } }); return [L.X.updateFromGitHub_(false), saved.length, L.slack.length]; };
  const T = (c, s) => [{ name: 'test', status: s || 'completed', conclusion: c }];
  let x = run(T('success'), 1); ok('tests passed: used at once', x[1] === 1, x); x = run(T('failure'), 60); ok('tests failed: not used, user told', x[1] === 0 && x[2] === 1, x);
  x = run(T(null, 'in_progress'), 1); ok('tests running: waits', x[1] === 0 && /still running/.test(x[0]), x); x = run([], 30); ok('no tests known, 30 minutes old: used', x[1] === 1, x); x = run(null, 3); ok('GitHub does not say, 3 minutes old: waits', x[1] === 0, x); }

console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
