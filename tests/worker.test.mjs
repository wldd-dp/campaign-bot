// Tests of the Cloudflare bot (src/index.js) with a pretend sheet.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { pathToFileURL } from 'node:url'; import { createHmac } from 'node:crypto';
const here = path.dirname(new URL(import.meta.url).pathname), src = fs.readFileSync(path.join(here, '..', 'src', 'index.js'), 'utf8');
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FAIL  ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); if (!c) bad++; };
const lines = [], keep = { log: console.log }; let sheet = () => ({ ok: true }), calls = [], quiet = true;
globalThis.fetch = async (u, q) => { const b = q && q.body ? JSON.parse(q.body) : {}; calls.push(b); const r = await sheet(b, q); return new Response(typeof r === 'string' ? r : JSON.stringify(r)); };
console.error = (x) => lines.push(x); const show = console.log; console.log = (x) => (/^\{"t"/.test(String(x)) ? lines.push(x) : show(x));
let n = 0; const fresh = async () => { const f = path.join(os.tmpdir(), 'bot-' + process.pid + '-' + ++n + '.mjs'); fs.writeFileSync(f, src); const m = await import(pathToFileURL(f)); fs.unlinkSync(f); calls = []; lines.length = 0; return m.default; };
const count = (max) => { const m = {}; return { limit: async ({ key }) => ({ success: (m[key] = (m[key] || 0) + 1) <= max }) }; };
const env = (o) => ({ APPS_SCRIPT_URL: 'https://sheet.test/', SHARED_SECRET: 's', SLACK_SIGNING_SECRET: 'sig', LIMIT_READ: count(240), LIMIT_SAVE: count(30), LIMIT_HEAVY: count(6), ...o });
const waits = [], ctx = { waitUntil: (p) => waits.push(p) }, B = 'https://bot.test';
const get = async (bot, e, q) => { const r = await bot.fetch(new Request(B + '/control' + q, { headers: { 'cf-connecting-ip': '1.1.1.1', origin: 'https://dpmemecampaigns.pages.dev' } }), e, ctx); return { s: r.status, h: r.headers, j: await r.json() }; };
const post = async (bot, e, b, ip) => { const r = await bot.fetch(new Request(B + '/control', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip || '1.1.1.1' }, body: typeof b === 'string' ? b : JSON.stringify(b) }), e, ctx); return { s: r.status, j: await r.json() }; };
const D = [{ id: 'D1', page: 'theindianmemes', question: 'q?', options: ['Yes', 'No'], answers: [] }];

{ const bot = await fresh(), e = env(); sheet = (b) => (b.action === 'doubts' ? { ok: true, doubts: D } : { ok: true, answers: ['x'] });
  const a = await get(bot, e, '?doubts=1&rid=ab12cd34'); ok('questions are answered', a.s === 200 && a.j.ok && a.j.doubts.length === 1, a); ok('the visit ID reaches the sheet and the log', calls[0].rid === 'ab12cd34' && lines.some((l) => { const j = JSON.parse(l); return j.id === 'ab12cd34' && j.event === 'doubts' && j.ok && j.ms >= 0; }), lines);
  ok('only our websites may read', a.h.get('access-control-allow-origin') === 'https://dpmemecampaigns.pages.dev');
  await get(bot, e, '?doubts=1'); ok('second time from memory', calls.length === 1); await get(bot, e, '?doubts=1&fresh=1'); ok('fresh=1 asks the sheet', calls.length === 2);
  await post(bot, e, { kind: 'doubtAnswer', id: 'D1', choice: 1 }); await get(bot, e, '?doubts=1'); ok('after an answer the list is new', calls.filter((c) => c.action === 'doubts').length === 3, calls.map((c) => c.action)); }
{ const bot = await fresh(), e = env(); let last; for (let i = 0; i < 7; i++) last = await post(bot, e, { kind: 'tracker' }); ok('7th backfill in a minute is refused', last.s === 429 && /Too many tries/.test(last.j.error), last);
  ok('another visitor is not', (await post(bot, e, { kind: 'cancel', hid: 'x' }, '2.2.2.2')).s !== 429); for (let i = 0; i < 31; i++) last = await post(bot, e, { kind: 'cancel', hid: 'x' }, '3.3.3.3'); ok('31st save in a minute is refused', last.s === 429);
  ok('when the counter itself fails, people get through', (await post(bot, env({ LIMIT_SAVE: { limit: async () => { throw new Error('x'); } } }), { kind: 'cancel', hid: 'x' })).s !== 429); ok('broken text is refused', (await post(bot, e, '{', '4.4.4.4')).s === 400); }
{ const bot = await fresh(), e = env(); sheet = () => 'Google error page'; for (let i = 0; i < 3; i++) { const r = await get(bot, e, '?doubts=1'); ok('sheet down, try ' + (i + 1) + ': says so', r.j.ok === false, r); }
  const c = calls.length, r = await get(bot, e, '?doubts=1'); ok('then it rests: answers at once without asking the sheet', r.s === 503 && calls.length === c, r); ok('errors are logged', lines.filter((l) => JSON.parse(l).level === 'error').length >= 3); sheet = () => ({ ok: true }); await post(bot, e, { kind: 'cancel', hid: 'x' }); ok('saving is not stopped by the rest', calls.length === c + 1); }
{ const bot = await fresh(), e = env(); const r = await post(bot, e, { kind: 'perf', rid: 'ab12cd34', ready: 1234.5, paint: 300, sheet: 900, questions: 2100, shift: 0.0012, phone: 1, errs: 1, err: '=x\nboom', ttfb: 'zzz' }); await Promise.all(waits);
  const w = calls[0]; ok('speed of a visit goes to the Logs tab', r.j.ok && w.action === 'log' && w.rid === 'ab12cd34' && w.row.ms === 1235 && w.row.level === 'error' && /first paint 300, sheet 900, questions 2100, jump 0\.001, phone, first visit, errors 1/.test(w.row.details) && !/\n/.test(w.row.details), w); }
{ const bot = await fresh(), e = env({ LIMIT_READ: count(0), LIMIT_SAVE: count(0) }), body = JSON.stringify({ type: 'event_callback', event: { type: 'message', channel: 'C0TEST0001', ts: '1798200000.000100', user: 'U1', text: 'please take this live' } }), ts = String(Math.floor(Date.now() / 1000));
  const send = (sig) => bot.fetch(new Request(B + '/slack/events', { method: 'POST', headers: { 'x-slack-request-timestamp': ts, 'x-slack-signature': sig }, body }), e, ctx); waits.length = 0;
  const r = await send('v0=' + createHmac('sha256', 'sig').update('v0:' + ts + ':' + body).digest('hex')); await Promise.all(waits); ok('Slack messages are always logged (no limit)', r.status === 200 && calls.some((c) => c.action === 'append' && c.rows[0].text === 'please take this live'), calls);
  ok('a wrong Slack signature is refused', (await send('v0=00')).status === 401); }
show(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
