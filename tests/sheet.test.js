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
{ const t = empty(), C = 'C0TEST0001', base = 1798200000, day = 86400; const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', code = (x) => { let n = (BigInt(x) * 1000n - 1314220021721n) << 23n, s = ''; while (n > 0n) { s = A[Number(n % 64n)] + s; n /= 64n; } return s; };   // an Instagram code holds its post time
  const L = load(t), D = (k) => L.g.Utilities.formatDate(new Date((base + k) * 1000), '', 'dd-MM-yyyy h:mm a');
  const add = (k, who, text, file, th) => { const ts = base + k + '.000100', p = th === undefined ? ts : base + th + '.000100', l = (text.match(/https:\/\/www\.instagram\.com\/\S+/) || [''])[0]; t['Slack log'].push([C + '|' + ts, D(k), '#theindianmemes-campaign-dp-team', 'theindianmemes', who, text, l, '', file || '', p, th === undefined ? 'No' : 'Yes', 'new', '', '', 'Yes']); };
  add(0, 'Person One', '@Someone please take this live, Zebra Pens campaign', 'zebra.mp4'); const Z = code(base + 3900); t['IG cache'].push([Z, 'Reel', D(3900), 'theindianmemes', D(3900), String(base + 3900), '', '', '', 'Zebra Pens never run dry', '1']); add(4000, L.X.SLACK2.POSTERS.theindianmemes[0], 'https://www.instagram.com/p/' + Z + '/', '', 0);
  add(9000, 'Person Three', '@Someone please take this live, Lemon Soap campaign', 'soap.mp4');
  add(20000, 'Person Four', 'ok thanks');
  const r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa); const rows = t['Smart requests'].slice(1); if (process.env.SHOW) console.log(rows); const s = (x) => rows.filter((y) => y.join(' ').includes(x));
  ok('request + link in its thread = one Live row', s('Person One').length === 1 && s('Person One')[0][5].includes(Z) && s('Person One')[0][8] === 'Live', rows);
  ok('request without a link stays Pending', s('Person Three').length === 1 && s('Person Three')[0][8] === 'Pending' && !s('Person Three')[0][5], rows);
  ok('chatter makes no row', rows.length === 2, rows.length); }

// 3. questions on the website
{ const H = ['ID', 'Written at (IST)', 'Page', 'Campaign', 'Dashboard key', 'Timeline', 'Question', 'Options', 'Status', 'Sent to', 'Answers', 'Used on (IST)'], t = empty();
  const row = (time, page, note) => { const x = Array(21).fill(''); x[0] = time; x[2] = page; x[19] = note; return x; };
  t.Requests.push(row('23-10-2026\n1:39 PM', 'theindianmemes', 'Old note')); t.Doubts = [H, ['D1', '', 'theindianmemes', 'Zebra', 'theindianmemes 23-10-2026 1:39 PM', 'Request', 'Still open?', 'Yes\nNo', 'Sent', '', '', '']];
  const L = load(t); ok('the question is on the list', L.post({ action: 'doubts' }).doubts.length === 1);
  const a = L.post({ action: 'doubtWeb', id: 'D1', choice: 0, text: 'only a note' }); ok('a note without an option is not saved', !a.ok && t.Doubts[1][8] === 'Sent' && !t.Doubts[1][10] && t.Requests[1][19] === 'Old note', a);
  const b = L.post({ action: 'doubtWeb', id: 'D1', choice: 1, text: 'client is thinking' }); ok('with an option it is, and the note goes to the row', b.ok && /Yes/.test(t.Doubts[1][10]) && /^Old note/.test(t.Requests[1][19]) && /client is thinking/.test(t.Requests[1][19]), [b, t.Doubts[1], t.Requests[1][19]]); }

// every link to the questions opens at the questions (?check=…)
{ const L = load(empty()), q = [['D1', '', 'theindianmemes', '', '', '', 'Still open?', '', 'Sent', '', '', '']], P = L.g.PropertiesService.getScriptProperties();
  ok('Slack message for everything: check=all', /cat=All&check=all$/.test(L.X.DOUBTS.text('U0BARFAHDL5', q))); ok('Slack message for a page manager: only the own pages', /&check=theindianmemes/.test(L.X.DOUBTS.text('U097Q6S7CSU', q)));
  L.X.fixOldLinks_(P); const n = L.slack.length + L.fetched.length, u = decodeURIComponent(L.slack.join(' ')); L.X.fixOldLinks_(P); ok('old messages get the new link, once', (u.match(/check=all/g) || []).length === 2 && L.slack.length + L.fetched.length === n, L.slack);
  for (const f of ['apps-script/Code.gs', 'src/index.js']) { const t = require('fs').readFileSync(__dirname + '/../' + f, 'utf8').split('\n').filter((l) => /cat=All['"]/.test(l) && !/const SITE = /.test(l)); ok(f + ': no link without check', !t.length, t); } }

// 4. web entry, logs
{ const L = load(empty()); ok('wrong secret is refused', JSON.parse(L.g.doPost({ postData: { contents: '{"secret":"x","action":"jobs"}' } }).getContent()).ok === false);
  L.post({ action: 'log', rid: 'ab12cd34', row: { level: 'info', part: 'website', event: 'load', ms: 1400, details: 'first paint 300, questions 2500, phone' } }); L.post({ action: 'log', rid: 'ab12cd35', row: { level: 'info', part: 'website', event: 'load', ms: 2900, details: '=IMPORTXML(1)' } });
  const r = L.post({ action: 'nonsense', rid: 'ab12cd36' }), g = L.tabs.Logs; ok('visits and errors are in the Logs tab with their ID', !r.ok && g.length === 4 && g[1][4] === 'ab12cd34' && g[3][1] === 'error' && g[3][4] === 'ab12cd36', g);
  ok('speed line of the nightly message', /2 visits, 95 of 100 were ready within 2\.9 s \(questions 2\.5 s\)\. 1 error/.test(L.X.speedText_()), L.X.speedText_());
  for (let i = 0; i < 5010; i++) g.push([new Date(), 'info', 'website', 'load', '', 1, '']); const cut = L.X.trimLogs_(); ok('old log rows are removed', cut === 5013 - 5000 && g.length === 5001, [cut, g.length]); }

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

// 6. new code is used only when its tests passed
{ const run = (runs, minutes) => { const saved = [], L = load(empty(), { props: { CODE_SHA: 'old' }, fetch: (u, q) => { const j = (x) => [200, JSON.stringify(x)], c = { sha: 'abcdef1234567', commit: { message: 'x', committer: { date: new Date(Date.now() - minutes * 60000).toISOString() } } };
      if (/check-runs/.test(u)) return runs ? j({ check_runs: runs }) : [403, 'no']; if (/\/commits\?/.test(u)) return j([c]); if (/\/commits\//.test(u)) return j(c); if (/\/contents\//.test(u)) return [200, 'const CONFIG = { new }\nfunction updateFromGitHub_() {}'];
      if (/script\.googleapis/.test(u)) { if (q.method === 'put' && /content$/.test(u)) saved.push(1); return j(/content$/.test(u) ? { files: [{ name: 'Code', type: 'SERVER_JS', source: 'old' }] } : { versionNumber: 5, deployments: [] }); } return null; } }); return [L.X.updateFromGitHub_(false), saved.length, L.slack.length]; };
  const T = (c, s) => [{ name: 'test', status: s || 'completed', conclusion: c }];
  let x = run(T('success'), 1); ok('tests passed: used at once', x[1] === 1, x); x = run(T('failure'), 60); ok('tests failed: not used, user told', x[1] === 0 && x[2] === 1, x);
  x = run(T(null, 'in_progress'), 1); ok('tests running: waits', x[1] === 0 && /still running/.test(x[0]), x); x = run([], 30); ok('no tests known, 30 minutes old: used', x[1] === 1, x); x = run(null, 3); ok('GitHub does not say, 3 minutes old: waits', x[1] === 0, x); }

console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
