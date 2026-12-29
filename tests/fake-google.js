// Pretend Google services, so apps-script/Code.gs can run on a normal computer. Everything in this folder is MADE UP – this repo is public.
const fs = require('fs'), vm = require('vm'), path = require('path');
const two = (n) => String(n).padStart(2, '0');
function formatDate(d, z, f) {
  const x = new Date(new Date(d).getTime() + 19800000), h = x.getUTCHours(), mon = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[x.getUTCMonth()];
  const v = { yyyy: x.getUTCFullYear(), MMM: mon, MM: two(x.getUTCMonth() + 1), dd: two(x.getUTCDate()), d: x.getUTCDate(), HH: two(h), h: h % 12 || 12, mm: two(x.getUTCMinutes()), ss: two(x.getUTCSeconds()), a: h >= 12 ? 'PM' : 'AM' };
  return f.replace(/yyyy|MMM|MM|dd|d|HH|h|mm|ss|a/g, (k) => v[k]);
}
module.exports = function load(tabs, o = {}) {
  const props = Object.assign({ SHARED_SECRET: 's3cret', SLACK_BOT_TOKEN: 'x', GITHUB_TOKEN: 'x', FRESH_START: '1' }, o.props), slack = [], files = [], cache = {}, fetched = [];
  const unq = (v) => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : v);
  const mk = (n) => ({
    getName: () => n, getSheetId: () => 1, getLastRow: () => (tabs[n] || []).length, getMaxRows: () => 5000, getLastColumn: () => Math.max(0, ...(tabs[n] || []).map((r) => r.length)),
    appendRow(r) { (tabs[n] = tabs[n] || []).push(r.map(unq)); }, deleteRows(a, c) { tabs[n].splice(a - 1, c); }, deleteRow(a) { tabs[n].splice(a - 1, 1); }, setFrozenRows() {}, clearContents() { tabs[n] = []; }, setColumnWidth() {}, autoResizeColumns() {},
    getDataRange() { return this.getRange(1, 1, this.getLastRow(), this.getLastColumn()); },
    getRange: (r, c, h, w) => { const g = {
      getValues: () => Array.from({ length: h || 1 }, (_, i) => Array.from({ length: w || 1 }, (_, k) => { const v = ((tabs[n] || [])[r - 1 + i] || [])[c - 1 + k]; return v === undefined ? '' : v; })),
      getDisplayValues() { return g.getValues().map((x) => x.map((y) => (y instanceof Date ? formatDate(y, '', 'dd-MM-yyyy HH:mm') : String(y)))); }, getValue: () => g.getValues()[0][0], getDisplayValue: () => String(g.getValues()[0][0]),
      setValues(v) { if (v.some((x) => x.length !== v[0].length) || (w !== undefined && v[0].length !== w) || (h !== undefined && v.length !== h)) throw new Error('The number of columns in the data does not match the number of columns in the range (' + n + ')'); const t = (tabs[n] = tabs[n] || []); v.forEach((row, i) => { const x = (t[r - 1 + i] = t[r - 1 + i] || []); row.forEach((y, k) => { x[c - 1 + k] = unq(y); }); }); return g; }, setValue: (v) => g.setValues([[v]]) };
      ['setNumberFormat', 'setFontWeight', 'setWrap', 'clearContent', 'setBackground', 'setNote', 'sort'].forEach((k) => { g[k] = () => g; }); return g; },
  });
  const ss = { getId: () => 'BOTSHEET', getSheetByName: (n) => (tabs[n] ? mk(n) : null), insertSheet: (n) => { tabs[n] = []; return mk(n); }, getSheets: () => Object.keys(tabs).map(mk) };
  const it = (a) => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const file = (name) => { const f = { getName: () => name, trashed: false, isTrashed: () => f.trashed, getSize: () => 90000, getId: () => name, setTrashed(v) { f.trashed = v; } }; files.push(f); return f; };
  (o.files || []).forEach(file);
  // like the real Drive: a list is only looked up when it is read, so it also shows files made after it was asked for
  const lazy = (fn) => { let i = null; const go = () => i || (i = it(fn())); return { hasNext: () => go().hasNext(), next: () => go().next() }; };
  const folder = { getId: () => 'FOLDER', isTrashed: () => false, getFiles: () => lazy(() => files.filter((f) => !f.trashed)), getFilesByName: (n) => lazy(() => files.filter((f) => !f.trashed && f.getName() === n)), createFile: (b) => file(b.name) };
  // triggers like the real ones: a list, with the time each one is set for
  const triggers = o.triggers || [], trigger = (fn) => { const t = { fn, ms: 0, getHandlerFunction: () => fn }; const b = new Proxy({}, { get: (x, k) => (k === 'create' ? () => { triggers.push(t); return t; } : k === 'after' ? (ms) => { t.ms = ms; return b; } : () => b) }); return b; };
  let locked = !!o.locked;
  const answer = (code, text, type, size) => ({ getResponseCode: () => code, getContentText: () => text, getHeaders: () => ({}), getAllHeaders: () => ({}), getBlob: () => { const b = { getBytes: () => ({ length: size || 0 }), getContentType: () => type || '', setName(n) { b.name = n; return b; } }; return b; } });
  const fetch = (u, q) => { fetched.push(u); const a = o.fetch && o.fetch(u, q); if (a) return answer(...a);
    if (/slack\.com/.test(u)) { slack.push(q && q.payload ? String(typeof q.payload === 'string' ? q.payload : JSON.stringify(q.payload)) : u); return answer(200, '{"ok":true,"messages":[],"channel":{"name":"test"},"user":{"real_name":"Person"}}'); }
    throw new Error('no network in tests'); };
  const g = { console, Date, BigInt, Logger: { log() {} }, Utilities: { formatDate, sleep() {}, base64Encode: (x) => x, base64EncodeWebSafe: (x) => x, computeDigest: () => [1, 2, 3, 4], DigestAlgorithm: {}, Charset: {}, getUuid: () => 'uuid' },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; }, getProperties: () => ({ ...props }) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) }, LockService: { getScriptLock: () => ({ hasLock: () => locked, waitLock() { locked = true; }, tryLock: () => (locked = true), releaseLock() { locked = false; } }) },
    ScriptApp: { getProjectTriggers: () => triggers.slice(), deleteTrigger(t) { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); }, newTrigger: trigger, getOAuthToken: () => 'x', getScriptId: () => 'x' }, UrlFetchApp: { fetch },
    ContentService: { MimeType: {}, createTextOutput: (t) => ({ setMimeType() { return this; }, getContent: () => t }) }, DriveApp: { createFolder: () => folder, getFolderById: () => folder, getFileById: (n) => files.filter((f) => f.getName() === n).pop(), getFoldersByName: () => it([folder]) } };
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8').replace('IG_API_PAUSED = true', 'IG_API_PAUSED = ' + !!o.apiPaused) + ';this.X={saysFoc_,slackType_,resolveWithMedia,slack,runSmart,runBackfill,restartBackfill_,hourlyJobs_,enrichFromInstagram,saveIgRow_,smartRunning_,buildRow,waMediaWorker_,GEMDAY,MEDIA,problem_,continueLater_,nextLeftoverTime_,afterBackfill_,auditLookups,igCache,igLookup,markSmartDirty,dailyReport_,DASH,DOUBTS,SLACK2,draftRows,writeSmartTab,dailyBackup_,fixOldLinks_,saveHistory,history,jobsInfo,speedText_,backupText_,trimLogs_,testsOf_,updateFromGitHub_,p95_,CONFIG,reviewFlag,cleanName,repostOnly,logRow_,PRODUCTION_PAUSED};', g);
  const post = (body) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify({ secret: 's3cret', ...body }) } }).getContent());
  return { g, X: g.X, tabs, props, slack, files, fetched, triggers, post };
};
