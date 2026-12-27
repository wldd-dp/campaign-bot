// Internal check of a tracker fix: runs today's apps-script/Code.gs on a COPY of real chats. It never touches a sheet, Slack or Instagram.
//   node tests/replay.js run  <tabs.json> <out.json>      the draft rows the tracker makes from these chats
//   node tests/replay.js diff <old.json> <new.json>       what changed between two runs
// tabs.json = { "Slack log": [[header],[row],…], "WhatsApp log": …, "IG cache": …, "Portal cards": …, "Tracker words": …, "Pages": …, "Requests": … }, as read from the sheets; tabs you leave out are empty.
// REAL CHATS NEVER GO INTO THIS REPO, IT IS PUBLIC: keep both files outside of it (for example in /tmp).
const fs = require('fs'), path = require('path'), [, , what, a, b] = process.argv, read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
if (!a || !b || !/^(run|diff)$/.test(what)) { console.log('node tests/replay.js run <tabs.json> <out.json>   |   diff <old.json> <new.json>'); process.exit(1); }
const inRepo = (f) => !path.relative(path.join(__dirname, '..'), path.resolve(f)).startsWith('..');
if (inRepo(a) || inRepo(b)) { console.log('Keep real chats outside this repo, it is public.'); process.exit(1); }
if (what === 'run') {
  const tabs = read(a); delete tabs['Smart requests'];
  ['Slack log', 'Requests', 'IG cache'].forEach((n) => { if (!tabs[n]) tabs[n] = [Array(21).fill('h')]; });
  const L = require('./fake-google.js')(tabs), r = L.X.draftRows(true); L.X.writeSmartTab(r.all, r.slack, r.wa);
  fs.writeFileSync(b, JSON.stringify(tabs['Smart requests'])); console.log((tabs['Smart requests'].length - 1) + ' draft rows');
} else {
  const rows = (f) => { const o = {}; read(f).slice(1).forEach((r) => { o[r[13]] = r.map((x) => String(x === undefined ? '' : x).replace(/\n/g, ' ')); }); return o; }, A = rows(a), B = rows(b);
  const say = (r) => [r[0] || 'no request', r[2], r[3], r[8], r[9], r[5] || 'no link', r[18]].join(' | '), same = [0, 2, 3, 5, 8, 9]; let n = 0;
  Object.keys(A).forEach((k) => { if (!B[k]) { n++; console.log('GONE     ' + say(A[k])); } else if (same.some((i) => A[k][i] !== B[k][i])) { n++; console.log('CHANGED  ' + say(A[k]) + '\n      →  ' + say(B[k])); } });
  Object.keys(B).forEach((k) => { if (!A[k]) { n++; console.log('NEW      ' + say(B[k])); } }); console.log(n + ' differences, ' + Object.keys(A).length + ' rows before, ' + Object.keys(B).length + ' now');
}
