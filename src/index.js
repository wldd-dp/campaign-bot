// Campaign Tracker — Slack logger for the DP campaign channels.
// Slack sends every message from channels the bot is in to /slack/events.
// The bot checks Slack's signature, then hands the message to the Apps Script
// in the Google Sheet, which writes it to the "Slack log" tab.
// The bot never posts in channels. /ctrack replies only to the person who typed it,
// and in a DM with the bot you can type plain English ("backfill from 01/10/2026", "status").

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // The campaigns website's "Bot" panel (user, 23 Dec 2026): status + start backfills. Open to anyone with the site –
    // Slack pages log by themselves, and WhatsApp needs the export in the Drive folder anyway. Only these actions are allowed.
    if (url.pathname === "/control") return control(request, env, ctx);
    if (request.method === "GET") {
      return new Response("Campaign Tracker is running.", { status: 200 });
    }
    if (request.method !== "POST") return new Response("Not allowed", { status: 405 });

    const body = await request.text();
    // The Google Sheet (Apps Script) asks Cloudflare's AI to check an unsure campaign message.
    if (url.pathname === "/ai") return handleAi(body, env);
    if (!(await verifySlack(request, body, env.SLACK_SIGNING_SECRET))) {
      // For /ctrack, tell the person what is wrong instead of failing silently.
      if (url.pathname === "/slack/commands" && request.headers.get("x-slack-signature")) {
        const why = !env.SLACK_SIGNING_SECRET
          ? "SLACK_SIGNING_SECRET is not set in Cloudflare."
          : "SLACK_SIGNING_SECRET in Cloudflare does not match the app's Signing Secret.";
        return reply("Campaign Tracker setup problem: " + why);
      }
      return new Response("Bad signature", { status: 401 });
    }

    if (url.pathname === "/slack/events") return handleEvent(body, request, env, ctx);
    if (url.pathname === "/slack/commands") return handleCommand(body, env, ctx);
    if (url.pathname === "/slack/interactions") return handleInteraction(body, env, ctx);
    return new Response("Not found", { status: 404 });
  },
};

// ---------- website "Bot" panel ----------
const SITE_ORIGINS = /^https:\/\/(([a-z0-9-]+\.)?dpwldd|([a-z0-9-]+\.)?dpmeme(campaigns|posts|insights))\.pages\.dev$/;     // dpwldd = the website; the dpmeme addresses are the old ones and forward to it (user, 27 Dec 2026)
const corsOf = (request) => { const origin = request.headers.get("origin") || ""; return { "access-control-allow-origin": SITE_ORIGINS.test(origin) ? origin : "https://dpwldd.pages.dev",
  "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type", "content-type": "application/json" }; };

// One line per event, always the same form, so it can be searched in Cloudflare → Workers → campaign-bot → Logs (user, 27 Dec 2026).
// id = the number of one website visit; the same number is in the website's report and in the sheet's "Logs" tab.
const log = (level, event, o) => console[level === "error" ? "error" : "log"](JSON.stringify({ t: new Date().toISOString(), level, part: "bot", event, ...o }));

// Everything the website asks goes through here: limit per visitor, a pause when the sheet is down, one log line.
// Limits per minute and per address (an office shares one address, so they are wide): reading 240, saving 30, starting a backfill 20 (10 WhatsApp chats at once).
const HEAVY = ["pages", "whatsapp", "tracker"], LIGHT = ["waUploadProgress", "perf"];
let sheetBad = 0, sheetOff = 0;
async function control(request, env, ctx) {
  if (request.method === "OPTIONS") return handleControl(request, env, ctx);
  const t0 = Date.now(), url = new URL(request.url), cors = corsOf(request), answer = (o, st) => new Response(JSON.stringify(o), { status: st, headers: cors });
  let body = "", b = {};
  if (request.method === "POST") { body = (await request.text()).slice(0, 5000); try { b = JSON.parse(body || "{}") || {}; } catch (e) { return answer({ ok: false, error: "bad request" }, 400); } }
  const kind = request.method === "POST" ? String(b.kind || "").slice(0, 30) : url.searchParams.get("jobs") ? "jobs" : url.searchParams.get("doubts") ? "doubts" : "lists";
  const rid = (/^[a-f0-9]{8}$/.exec(String(b.rid || url.searchParams.get("rid") || "")) || [])[0] || crypto.randomUUID().slice(0, 8);
  const who = request.headers.get("cf-connecting-ip") || "unknown", lim = HEAVY.includes(kind) ? env.LIMIT_HEAVY : request.method === "POST" && !LIGHT.includes(kind) ? env.LIMIT_SAVE : env.LIMIT_READ;
  if (lim) { let ok = true; try { ok = (await lim.limit({ key: who })).success; } catch (e) {} if (!ok) { log("warn", "too many requests", { id: rid, kind }); return answer({ ok: false, error: "Too many tries. Please wait a minute." }, 429); } }
  if (kind === "perf") { ctx.waitUntil(sendToSheet(withId(env, rid), { action: "log", row: perfRow(b) })); return answer({ ok: true }, 200); }
  // reading only: after 3 failures in a row the sheet gets 30 seconds of rest and the website an answer at once. Slack logging never stops.
  if (request.method === "GET" && Date.now() < sheetOff) return answer({ ok: false, error: "The sheet is not answering right now. Please try again in a minute." }, 503);
  const res = await handleControl(request.method === "POST" ? new Request(request.url, { method: "POST", headers: request.headers, body }) : request, withId(env, rid), ctx, url.searchParams.get("fresh") === "1");
  const j = await res.clone().json().catch(() => ({})), ms = Date.now() - t0;
  if (request.method === "GET") { if (j.ok) sheetBad = 0; else if (++sheetBad >= 3) { sheetBad = 0; sheetOff = Date.now() + 30000; } }
  log(j.ok ? (ms > 10000 ? "warn" : "info") : "error", kind, { id: rid, ms, ok: !!j.ok, ...(j.ok ? {} : { error: String(j.error || "").slice(0, 200) }) });
  return res;
}
const withId = (env, rid) => Object.create(env, { RID: { value: rid } });
// only numbers from the website go on (and one short error text)
function perfRow(b) {
  const n = (v, max) => Math.min(Math.max(Math.round(Number(v) || 0), 0), max || 600000);
  return { level: n(b.errs) ? "error" : "info", part: "website", event: "load", ms: n(b.ready), details: ["first paint " + n(b.paint), "sheet " + n(b.sheet), "questions " + n(b.questions), "jump " + Math.min(Math.max(Number(b.shift) || 0, 0), 99).toFixed(3),
    n(b.phone) ? "phone" : "computer", n(b.copy) ? "saved copy" : "first visit", "errors " + n(b.errs, 999), "bot failures " + n(b.botFails, 999)].join(", ") + (b.err ? ", " + String(b.err).replace(/[\r\n]+/g, " ").slice(0, 160) : "") };
}
// The open questions are kept in memory for a minute (up to 5 minutes while a new list is on its way), because the sheet needs 2 to 4 seconds.
// Somebody who has just answered asks with fresh=1 and always gets the newest list.
let doubtsMem = null;
async function doubtsList(env, ctx, fresh) {
  const load = async () => { const r = await sendToSheet(env, { action: "doubts" }); if (r && r.ok) doubtsMem = { at: Date.now(), r }; return r; };
  const age = doubtsMem ? Date.now() - doubtsMem.at : Infinity;
  if (fresh || age > 300000) return load();
  if (age > 60000) ctx.waitUntil(load());
  return doubtsMem.r;
}

async function handleControl(request, env, ctx, fresh) {
  const cors = corsOf(request);
  const send = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response("", { headers: cors });
  try {
    if (request.method === "GET" && new URL(request.url).searchParams.get("jobs")) {   // live view: only the job list (fast)
      const r = await sendToSheet(env, { action: "jobs" });
      return send({ ok: !!(r && r.ok), jobs: (r && r.jobs) || [] });
    }
    if (request.method === "GET" && new URL(request.url).searchParams.get("doubts")) {   // the questions under All campaigns ("To check")
      const r = await doubtsList(env, ctx, fresh);
      return send({ ok: !!(r && r.ok), error: (r && r.error) || undefined, doubts: (r && r.doubts) || [], names: !!(r && r.names), status: !!(r && r.status), rename: !!(r && r.rename), foc: !!(r && r.foc) });
    }
    if (request.method === "GET") {
      const list = await botPages(env);
      const [st, wa] = await Promise.all([sendToSheet(env, { action: "status", channels: list.map(([, id]) => id) }), sendToSheet(env, { action: "waGroups" })]);
      const per = (st && st.ok && st.perChannel) || {};
      const pages = list.map(([, id, name]) => ({ id, name: pageLabel(name), category: CATEGORY[id] || (/startup/i.test(name) ? "Marketing" : "Memes"), till: (per[id] && per[id].backfilledTill) || "" }));
      const months = monthOptions().map((o) => ({ label: o.text.text, value: o.value }));
      return send({ ok: true, pages, groups: (wa && wa.ok && wa.groups) || [], months, status: (st && st.status) || "" });
    }
    if (request.method !== "POST") return send({ ok: false, error: "not allowed" }, 405);
    const b = JSON.parse((await request.text()).slice(0, 5000) || "{}");
    // website upload of a WhatsApp export: open a Drive upload slot / tell the bot the upload is done
    if (b.kind === "waUploadStart") {
      const r = await sendToSheet(env, { action: "waUploadStart", group: String(b.group || "").slice(0, 80), fileName: String(b.fileName || "").slice(0, 200), size: Number(b.size) || 0, mime: String(b.mime || "").slice(0, 80) });
      return send(r && r.ok ? { ok: true, uploadUrl: r.uploadUrl, group: r.group, newFolder: r.newFolder, hid: r.hid || "" } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    if (b.kind === "waUploaded") {
      const r = await sendToSheet(env, { action: "waUploaded", group: String(b.group || "").slice(0, 80), hid: String(b.hid || "").slice(0, 40) });
      return send(r && r.ok ? { ok: true, group: r.group || b.group, message: "Uploaded to Drive." } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    if (b.kind === "waUploadProgress") {
      const r = await sendToSheet(env, { action: "waUploadProgress", hid: String(b.hid || "").slice(0, 40), pct: Number(b.pct) || 0, failed: !!b.failed });
      return send({ ok: !!(r && r.ok), cancelled: !!(r && r.cancelled) });
    }
    // one Smart tracker run started by hand (the same as "tracker" in the bot's DM); a second press while one runs only restarts its wait
    if (b.kind === "tracker") {
      const r = await sendToSheet(env, { action: "runTracker", user: "" });
      return send(r && r.ok ? { ok: true, waits: r.waits || "" } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    if (b.kind === "doubtAnswer") {
      doubtsMem = null;
      const r = await sendToSheet(env, { action: "doubtWeb", id: String(b.id || "").slice(0, 40), choice: Number(b.choice) || 0, text: String(b.text || "").slice(0, 600) });
      doubtsMem = null;
      return send(r && r.ok ? { ok: true, answers: r.answers || [], open: !!r.open } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    // "Send to page manager" on a question → a Slack message to the page's manager
    if (b.kind === "doubtSend") {
      doubtsMem = null;
      const r = await sendToSheet(env, { action: "doubtToManager", id: String(b.id || "").slice(0, 40) });
      doubtsMem = null;
      return send(r && r.ok ? { ok: true, sent: r.sent || [] } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    // Pending <-> Cancelled changed in the All campaigns table
    if (b.kind === "requestStatus") {
      const s = (v, n) => String(v || "").slice(0, n); doubtsMem = null;
      const r = await sendToSheet(env, { action: "requestStatus", request: s(b.request, 60), post: s(b.post, 60), page: s(b.page, 80), by: s(b.by, 100), slack: s(b.slack, 300), name: s(b.name, 200), deliverable: s(b.deliverable, 60), from: s(b.from, 20), to: s(b.to, 20) });
      doubtsMem = null;
      return send(r && r.ok ? { ok: true, status: r.status } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    // FOC Yes / No changed in the All campaigns table
    if (b.kind === "requestFoc") {
      const s = (v, n) => String(v || "").slice(0, n);
      const r = await sendToSheet(env, { action: "requestFoc", key: s(b.key, 60), request: s(b.request, 60), post: s(b.post, 60), page: s(b.page, 80), by: s(b.by, 100), slack: s(b.slack, 300), name: s(b.name, 200), deliverable: s(b.deliverable, 60), from: s(b.from, 5), to: s(b.to, 5) });
      return send(r && r.ok ? { ok: true, foc: r.foc, type: r.type } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    // a campaign name typed or changed in the All campaigns table → straight into the dashboard row
    if (b.kind === "campaignName") {
      const s = (v, n) => String(v || "").slice(0, n);
      const r = await sendToSheet(env, { action: "campaignName", key: s(b.key, 60), request: s(b.request, 60), post: s(b.post, 60), page: s(b.page, 80), by: s(b.by, 100), slack: s(b.slack, 300), was: s(b.was, 300), ...(b.deliverable === undefined ? {} : { deliverable: s(b.deliverable, 60) }), name: s(b.name, 120) });
      return send(r && r.ok ? { ok: true, name: r.name } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    // ✕ in Status: stop a waiting or running backfill / upload
    if (b.kind === "cancel") {
      const r = await sendToSheet(env, { action: "cancel", hid: String(b.hid || "").slice(0, 40) });
      return send(r && r.ok ? { ok: true } : { ok: false, error: (r && r.error) || "the sheet did not answer" });
    }
    const months = (b.months || []).filter((v) => /^\d{4}-\d\d-\d\d\|\d{4}-\d\d-\d\d$/.test(v)).slice(0, 3);
    const pick = pickedRanges({ months: { months: { selected_options: months.map((value) => ({ value, text: { text: value } })) } } });
    if (!pick.ranges.length) return send({ ok: false, error: "Tick at least one month." });
    if (b.kind === "pages") {
      const list = await botPages(env), known = list.map(([, id]) => id);
      const ids = (b.ids || []).filter((id) => known.includes(id));
      if (!ids.length) return send({ ok: false, error: "Tick at least one page." });
      const out = [], hids = [];
      for (const [a, z] of pick.ranges) { const r = await sendToSheet(env, { action: "startBackfill", from: a, to: z, channels: ids, notify: "" }); if (r && r.hid) hids.push(r.hid); out.push(`${dmyOf(a)} to ${dmyOf(z)}: ` + backfillMsg(r, dmyOf(a), "Progress shows below.")); }
      return send({ ok: true, message: out.join("\n"), hids });
    }
    if (b.kind === "whatsapp") {
      const groups = (b.groups || []).map(String).slice(0, 10);
      if (!groups.length) return send({ ok: false, error: "Tick at least one group." });
      const from = pick.ranges[0][0], to = pick.ranges[pick.ranges.length - 1][1];
      const r = await sendToSheet(env, { action: "waDrive", groups, from, to, user: "", channel: "", hid: String(b.hid || "").slice(0, 40) });
      if (!r || !r.ok) return send({ ok: false, error: (r && r.error) || "the sheet did not answer" });
      return send({ ok: true, hids: r.hid ? [r.hid] : [], message: (r.already ? `This backfill is already started – see Status.` : `Started reading ${(r.started || []).join(", ") || "nothing"} (+ the 20 days before).`) + ((r.missing || []).length ? ` No export in Drive for: ${r.missing.join(", ")}.` : "") });
    }
    return send({ ok: false, error: "unknown" }, 400);
  } catch (e) { return send({ ok: false, error: String(e && e.message || e).slice(0, 200) }, 500); }
}

// ---------- Slack events ----------
async function handleEvent(body, request, env, ctx) {
  const data = JSON.parse(body);
  if (data.type === "url_verification") {
    return new Response(data.challenge, { headers: { "content-type": "text/plain" } });
  }
  // Slack retries if we were slow; the sheet de-duplicates anyway, so just say OK.
  if (request.headers.get("x-slack-retry-num")) return new Response("ok");

  const ev = data.event || {};
  if (data.type === "event_callback" && ev.type === "message" && ev.channel_type === "im") {
    // A DM to the bot = a command. Ignore the bot's own messages and edits.
    // A WhatsApp export uploaded in the DM → the sheet reads it.
    if (!ev.bot_id && ev.subtype === "file_share" && (ev.files || []).length) {
      ctx.waitUntil(handleUpload(ev, env));
      return new Response("ok");
    }
    // a reply to the "questions waiting" message gets the website link again (the sheet knows whose it is); anything else is a command
    if (!ev.bot_id && !ev.subtype && ev.text) ctx.waitUntil((async () => {
      const thread = ev.thread_ts && ev.thread_ts !== ev.ts ? ev.thread_ts : "";
      const r = await sendToSheet(env, { action: "doubtReply", user: ev.user, channel: ev.channel, thread, text: ev.text });
      if (r && r.ok && r.handled) return;
      if (thread && !(r && r.ok)) return slackApi(env, "chat.postMessage", { channel: ev.channel, thread_ts: thread, text: "Answers are taken on the website: https://dpwldd.pages.dev/?view=campaigns&cat=All&check=all" });
      return handleDm(ev, env);
    })());
    return new Response("ok");
  }
  if (data.type === "event_callback" && ev.type === "message") {
    const row = toRow(ev);
    // live log: try up to 3 times (within the 30 s a worker may keep working) (the sheet can be briefly busy); the sheet skips a message it already has
    if (row) ctx.waitUntil((async () => {
      for (let i = 0; i < 3; i++) {
        const r = await sendToSheet(env, { action: "append", rows: [row] });
        if (r && r.ok) return;
        await new Promise((ok) => setTimeout(ok, [2000, 6000][i] || 0));
      }
    })());
  }
  return new Response("ok");
}

// Turn one Slack message event into a plain record. The Apps Script adds names.
function toRow(ev) {
  const skip = ["channel_join", "channel_leave", "channel_topic", "channel_purpose", "channel_name", "bot_message", "pinned_item"];
  if (skip.includes(ev.subtype)) return null;

  let msg = ev, kind = "new";
  if (ev.subtype === "message_changed") { msg = ev.message || {}; kind = "edited"; }
  if (ev.subtype === "message_deleted") { msg = ev.previous_message || {}; kind = "deleted"; }
  if (!msg.ts) return null;

  return {
    channel: ev.channel,
    ts: msg.ts,
    thread_ts: msg.thread_ts || "",
    user: msg.user || "",
    text: msg.text || "",
    files: (msg.files || []).map((f) => f.name || f.title || "file").join(", "),
    kind,
  };
}

// ---------- /ctrack command ----------
// Slack needs an answer within 3 seconds, so we reply at once and send the
// real result a moment later through Slack's response_url (only the user sees it).
async function handleCommand(body, env, ctx) {
  const p = new URLSearchParams(body);
  const args = (p.get("text") || "").trim().split(/\s+/);
  const sub = (args[0] || "help").toLowerCase();
  const responseUrl = p.get("response_url");

  // /ctrack backfill (form arrives in the bot DM), /ctrack tracker (one Smart tracker run) and /ctrack status.
  if (sub === "backfill") {
    const uid = p.get("user_id");
    ctx.waitUntil(postForm(env, uid, (t) => slackApi(env, "chat.postMessage", { channel: uid, text: t })));
    return reply("Sent you the backfill form in my DM (Apps → Campaign Tracker).");
  }
  if (sub === "status") {
    ctx.waitUntil((async () => {
      const res = await sendToSheet(env, { action: "status" });
      await later(responseUrl, res.ok ? res.status : `Could not read status: ${res.error || "sheet did not answer"}`);
    })());
    return reply("Checking…");
  }
  if (sub === "tracker") {
    ctx.waitUntil(runTracker(env, p.get("user_id"), (t) => later(responseUrl, t)));
    return reply("Starting…");
  }
  return reply("Use `/ctrack backfill`, `/ctrack tracker` or `/ctrack status`.");
}

async function later(responseUrl, text, replace) {
  if (!responseUrl) return;
  await fetch(responseUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(replace ? { replace_original: true, text } : { response_type: "ephemeral", text }),
  });
}

// Accepts DD-MM-YYYY (also DD/MM/YYYY) or YYYY-MM-DD; returns YYYY-MM-DD or null.
function toIsoDate(t) {
  let m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? t : null;
}

function reply(text) {
  return new Response(JSON.stringify({ response_type: "ephemeral", text }), {
    headers: { "content-type": "application/json" },
  });
}



// ---------- backfill form (page multi-select + date picker + Start) ----------
// ---------- recheck pop-up (Slack modal) ----------
// Messages can't hold a reliable multi-page picker, so the form opens as a pop-up.
const pageLabel = (name) => name.replace(/ channel \(.*\)/, " (+Sarcaxmind, Tandoori, Chutzpa)")
  .replace(/^#(.+?)-campaigns?(-dp)?(-team)?(-archived)?$/, "$1").replace(/^#/, "");   // a channel not in PAGES: "#thestartupjourney-campaign-dp" → "thestartupjourney"

function launcher() {
  return [
    { type: "section", text: { type: "mrkdwn", text: "*Recheck campaign channels*" },
      accessory: { type: "button", action_id: "open", style: "primary", text: { type: "plain_text", text: "Choose pages" } } },
  ];
}

// Time frame = tick boxes for the last 3 months (this month runs to today).
function monthOptions() {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const today = now.toISOString().slice(0, 10);
  return [0, 1, 2].map((k) => {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k + 1, 0));
    const name = first.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    return { text: { type: "plain_text", text: name }, value: first.toISOString().slice(0, 10) + "|" + (k ? last.toISOString().slice(0, 10) : today) };
  });
}
function monthsBlocks() {
  return [
    { type: "section", text: { type: "mrkdwn", text: "*Months*" } },
    { type: "actions", block_id: "months", elements: [{ type: "checkboxes", action_id: "months", options: monthOptions() }] },
  ];
}
// Ticked months → date ranges (months next to each other become one range).
function pickedRanges(vals) {
  const sel = ((vals.months && vals.months.months && vals.months.months.selected_options) || []).map((o) => o.value.split("|")).sort();
  const out = [];
  sel.forEach(([a, b]) => {
    const prev = out[out.length - 1];
    const dayAfter = prev && new Date(new Date(prev[1] + "T00:00:00Z").getTime() + 86400000).toISOString().slice(0, 10);
    if (prev && dayAfter === a) prev[1] = b; else out.push([a, b]);
  });
  const names = ((vals.months && vals.months.months && vals.months.months.selected_options) || [])
    .map((o) => [o.value, o.text.text]).sort().map((x) => x[1]);
  return { ranges: out, names };
}
const dmyOf = (d) => d.split("-").reverse().join("-");

function rangeOptions() {
  // Last 1–4 weeks, then this month and last month, each on its own.
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const today = now.toISOString().slice(0, 10);
  const months = [0, 1].map((k) => {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k + 1, 0));
    const name = first.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    const to = k ? last.toISOString().slice(0, 10) : today;
    return { text: { type: "plain_text", text: name }, value: "m" + first.toISOString().slice(0, 10) + "|" + to };
  });
  return [7, 14, 21, 28].map((d) => ({ text: { type: "plain_text", text: `Last ${d / 7} week${d > 7 ? "s" : ""}` }, value: String(d) })).concat(months);
}

function modalView(per, meta, list) {
  list = list || PAGES;
  const short = (t) => (t || "").replace(/ \d{4},/, ",");
  const options = [{ text: { type: "plain_text", text: "All pages" }, value: "ALL" }].concat(list.map(([, id, name]) => {
    const p = per && per[id];
    const tail = per ? ` · last msg ${p && p.latestMessage ? short(p.latestMessage) : "none yet"}` : "";
    return { text: { type: "plain_text", text: (pageLabel(name) + tail).slice(0, 75) }, value: id };
  }));
  const ranges = rangeOptions();
  return {
    type: "modal", callback_id: "recheck", private_metadata: JSON.stringify(meta || {}),
    title: { type: "plain_text", text: "Recheck" },
    submit: { type: "plain_text", text: "Start recheck" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      { type: "input", block_id: "pages", label: { type: "plain_text", text: "Pages" },
        element: { type: "multi_static_select", action_id: "pages", placeholder: { type: "plain_text", text: "Pick one or more" }, options } },
      { type: "input", block_id: "range", label: { type: "plain_text", text: "How far back" },
        element: { type: "static_select", action_id: "range", initial_option: ranges[0], options: ranges } },
    ].concat(per ? [] : [{ type: "context", elements: [{ type: "mrkdwn", text: "_Loading last message dates…_" }] }]),
  };
}

// Open the pop-up at once (Slack allows only 3 s), then fill in each page's last message date.
async function openModal(env, ctx, triggerId, meta) {
  const r = await slackApi(env, "views.open", { trigger_id: triggerId, view: modalView(null, meta) });
  if (!r.ok) return r;
  ctx.waitUntil((async () => {
    const list = await botPages(env);
    const res = await sendToSheet(env, { action: "status", channels: list.map(([, id]) => id) });
    const per = res && res.ok ? res.perChannel || {} : {};
    await slackApi(env, "views.update", { view_id: r.view.id, hash: r.view.hash, view: modalView(per, meta, list) });
  })());
  return r;
}

// "17 Dec 2026, 9:02 PM" → "2026-12-17"
function msgDate(t) {
  const m = /^(\d{1,2}) (\w{3}) (\d{4})/.exec(t || "");
  return m ? `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}

async function handleInteraction(body, env, ctx) {
  const payload = JSON.parse(new URLSearchParams(body).get("payload") || "{}");
  if (payload.type === "block_actions") {
    const act = (payload.actions || [])[0] || {};
    if (act.action_id === "start") {
      const vals = (payload.state && payload.state.values) || {};
      const chosen = Object.values(vals).flatMap((blk) => Object.entries(blk || {}).filter(([k]) => /^pages/.test(k)).flatMap(([, x]) => (x && x.selected_options) || [])).map((o) => o.value);
      const pick = pickedRanges(vals);
      const url = payload.response_url;
      ctx.waitUntil((async () => {
        if (!chosen.length || !pick.ranges.length) return later(url, "Tick at least one page and one month, then press Start again.", false);
        const all = chosen.includes("ALL");
        const list = await botPages(env);
        const ids = all ? list.map(([, id]) => id) : chosen;
        const names = all ? ["All pages"] : list.filter(([, id]) => ids.includes(id)).map(([, , n]) => pageLabel(n));
        const msgs = [];
        for (const [a, b] of pick.ranges) {   // months not next to each other run one after another
          const res = await sendToSheet(env, { action: "startBackfill", from: a, to: b, channels: ids, notify: payload.user && payload.user.id });
          msgs.push(`${dmyOf(a)} to ${dmyOf(b)}: ` + backfillMsg(res, dmyOf(a), "I'll message you when it's done."));
        }
        await later(url, `*${names.join(", ")}* · ${pick.names.join(", ")}\n` + msgs.join("\n"), true);
      })());
      return new Response("");
    }
    if (act.action_id === "kind") {
      const url = payload.response_url;
      const kind = act.selected_option && act.selected_option.value;
      ctx.waitUntil((async () => {
        if (kind === "whatsapp") {
          const blocks = await waGroupBlocks(env);
          return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ replace_original: true, text: "WhatsApp groups", blocks }) });
        }
        const blocks = await slackFormBlocks(env);
        await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ replace_original: true, text: "Pages", blocks }) });
      })());
      return new Response("");
    }
    if (act.action_id === "wa_drive_start") {
      const vals = (payload.state && payload.state.values) || {};
      const groups = Object.values(vals).flatMap((blk) => Object.entries(blk || {}).filter(([k]) => /^groups/.test(k)).flatMap(([, x]) => (x && x.selected_options) || [])).map((o) => o.value);
      const pick = pickedRanges(vals);
      const url = payload.response_url;
      const user = payload.user && payload.user.id;
      const ch = (payload.container && payload.container.channel_id) || (payload.channel && payload.channel.id);
      ctx.waitUntil((async () => {
        if (!groups.length || !pick.ranges.length) return later(url, "Tick at least one group and one month, then press Start again.", false);
        const from = pick.ranges[0][0], to = pick.ranges[pick.ranges.length - 1][1];
        const res = await sendToSheet(env, { action: "waDrive", groups, from, to, user, channel: ch });
        if (!res || !res.ok) return later(url, "Could not start: " + ((res && res.error) || "the sheet did not answer"), true);
        const missing = (res.missing || []).length ? `\nNo export found in Drive for: ${res.missing.join(", ")} – put the export in its folder first.` : "";
        await later(url, `Started reading *${(res.started || groups).join(", ")}* · ${pick.names.join(", ")} (+ the 20 days before).${missing}\nI'll message you when it's done.`, true);
      })());
      return new Response("");
    }
    if (act.action_id === "wa_start") {
      const vals = (payload.state && payload.state.values) || {};
      const pick = pickedRanges(vals);
      const job = JSON.parse(act.value || "{}");
      const url = payload.response_url;
      const user = payload.user && payload.user.id;
      ctx.waitUntil((async () => {
        if (!pick.ranges.length) return later(url, "Tick at least one month, then press Start again.", false);
        const from = pick.ranges[0][0], to = pick.ranges[pick.ranges.length - 1][1];
        await sendToSheet(env, { action: "waPending", user, from, to });
        const res = await sendToSheet(env, { action: "whatsapp", files: job.f || [], user, channel: job.c });
        if (!res || !res.ok) return later(url, "Could not start: " + ((res && res.error) || "the sheet did not answer"), true);
        const names = (job.f || []).map((f) => "*" + f.name.replace(/\.(zip|txt)$/i, "").replace(/^WhatsApp Chat (with|-)\s*/i, "") + "*").join(", ");
        await later(url, `Started reading ${names} · ${pick.names.join(", ")}.\nI'll message you when it's done.`, true);
      })());
      return new Response("");
    }
    if (act.action_id === "open") {
      const ch = (payload.container && payload.container.channel_id) || (payload.channel && payload.channel.id);
      const r = await openModal(env, ctx, payload.trigger_id, { channel: ch });
      if (!r.ok && ch) ctx.waitUntil(slackApi(env, "chat.postMessage", { channel: ch, text: "Could not open the recheck pop-up: " + r.error }));
    }
    return new Response("");
  }
  if (payload.type === "view_submission" && payload.view && payload.view.callback_id === "recheck") {
    const vals = payload.view.state.values;
    const chosen = ((vals.pages && vals.pages.pages.selected_options) || []).map((o) => o.value);
    if (!chosen.length) return json({ response_action: "errors", errors: { pages: "Pick at least one page." } });
    const rv = (vals.range && vals.range.range.selected_option && vals.range.range.selected_option.value) || "7";
    const monthStart = rv.startsWith("m") ? rv.slice(1) : "";
    const days = monthStart ? 0 : Number(rv);
    const iso = monthStart || new Date(Date.now() + 5.5 * 3600 * 1000 - days * 86400000).toISOString().slice(0, 10);
    const meta = JSON.parse(payload.view.private_metadata || "{}");
    ctx.waitUntil((async () => {
      const all = chosen.includes("ALL");
      const list = await botPages(env);
      const ids = all ? list.map(([, id]) => id) : chosen;
      const names = all ? ["All pages"] : list.filter(([, id]) => ids.includes(id)).map(([, , n]) => pageLabel(n));
      const dmy = iso.split("-").reverse().join("-");
      const res = await sendToSheet(env, { action: "startBackfill", from: iso, channels: ids, notify: payload.user && payload.user.id });
      const text = `*${names.join(", ")}* · ${monthStart ? "from the 1st of the month" : `last ${days / 7} week${days > 7 ? "s" : ""}`} (${dmy} till now)\n` + backfillMsg(res, dmy, "I'll message you when it's done.");
      if (meta.response_url) await later(meta.response_url, text, false);
      else if (meta.channel) await slackApi(env, "chat.postMessage", { channel: meta.channel, text });
      else await slackApi(env, "chat.postMessage", { channel: payload.user.id, text });
    })());
    return new Response("");
  }
  return new Response("");
}

function json(obj) {
  return new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } });
}

// ---------- plain-language commands in a DM ----------
// 1) Fixed rules first (free, exact on dates). 2) If they don't understand, Cloudflare AI.
// Anything the AI understood is confirmed first ("Reply yes").
// Page name → its Slack campaign channel. Longest names first so "indian memes" isn't mistaken for "indian standup".
const PAGES = [
  [/\b(the ?indian ?memes|theindianmemes|tim)\b/, "C0970SVTHS9", "The Indian Memes"],
  [/\b(indian ?savage ?texts?|indiansavagetexts|savage ?texts?|ist)\b/, "C0971847X1B", "Indian Savage Texts"],
  [/\b(indian\.? ?stand ?up|standup|stand up)\b/, "C098VJEN4GP", "Indian Standup"],
  [/\b(sarcaxmic)\b/, "C096ZNXCRPG", "Sarcaxmic"],
  [/\b(relat[ea]*blegram)\b/, "C0972EVDQJE", "Relatablegram"],
  [/\b(fresh ?indian ?memes|freshindianmemes|fim|sarcaxmind|tandoori ?memes|tandoorimemes|total ?chutzpa|totalchutzpa|chutzpa)\b/, "C0986E9FH17", "Fresh Indian Memes channel (FIM, Sarcaxmind, Tandoori, Total Chutzpa)"],
  [/\b(unemployed ?graduate_?|unemployed|ug)\b/, "C0989V1B3UJ", "Unemployed Graduate"],
  [/\b(the ?dope ?indian|thedopeindian|dope ?indian|tdi)\b/, "C09H752V9FF", "The Dope Indian"],
  [/\b(news ?parody|newsparody)\b/, "C0BQPGRQKBK", "News Parody"],
  [/\b(jhalla ?wall?ah?|jhalla)\b/, "C0BULB2AUR3", "Jhalla Wallah"],
  [/\b(the ?internet ?club|theinternet\.?club|internet club|tic)\b/, "C0CMV9DQK0E", "The Internet Club"],
];

function findPages(low) {
  const ids = [], names = [];
  for (const [re, id, name] of PAGES) if (re.test(low) && !ids.includes(id)) { ids.push(id); names.push(name); }
  return { ids, names };
}

// Every channel the bot is in, so a channel it was just added to shows up in the forms at once.
// Known campaign channels keep their page names and order; any other channel is listed by its Slack name.
async function botPages(env) {
  const known = PAGES.map(([, id, name]) => [null, id, name]);
  try {
    const seen = new Set(known.map(([, id]) => id));
    let cursor = "";
    for (let i = 0; i < 5; i++) {
      const q = new URLSearchParams({ types: "public_channel,private_channel", exclude_archived: "true", limit: "200" });
      if (cursor) q.set("cursor", cursor);
      const r = await (await fetch("https://slack.com/api/users.conversations?" + q, { headers: { authorization: `Bearer ${env.SLACK_BOT_TOKEN}` } })).json();
      if (!r.ok) break;
      for (const c of r.channels || []) if (!seen.has(c.id)) { seen.add(c.id); known.push([null, c.id, "#" + c.name]); }
      cursor = r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) break;
    }
  } catch (e) {}
  return known;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

async function handleUpload(ev, env) {
  const say = (t) => slackApi(env, "chat.postMessage", { channel: ev.channel, text: t });
  const files = ev.files.filter((f) => /whatsapp|\.txt$|\.zip$|\.json$/i.test(f.name || ""))
    .map((f) => ({ id: f.id, name: f.name, url: f.url_private_download || f.url_private }));
  if (!files.length) return say("I only read WhatsApp chat exports (.json, .zip or .txt). Export the group chat and upload it here.");
  const ranges = rangeOptions();
  const value = JSON.stringify({ f: files, c: ev.channel });
  if (value.length > 2000) return say("That's too many files at once – please upload up to 6 chats at a time.");
  const r = await slackApi(env, "chat.postMessage", { channel: ev.channel, text: "Which months?", blocks: [
    ...monthsBlocks(),
    { type: "actions", block_id: "go", elements: [
      { type: "button", action_id: "wa_start", style: "primary", text: { type: "plain_text", text: "Start" }, value } ] },
  ] });
  if (!r.ok) return say("Could not show the options (Slack said: " + r.error + ").");
}

// The DM understands three words: "backfill" (opens the form), "tracker" (one Smart tracker run) and "status".
async function handleDm(ev, env) {
  const low = ev.text.trim().toLowerCase();
  const say = (t) => slackApi(env, "chat.postMessage", { channel: ev.channel, text: t });
  if (/\bstatus\b/.test(low)) return status(env, say);
  if (/\bbackfill\b|\bback fill\b/.test(low)) return postForm(env, ev.channel, say);
  if (/\btracker\b/.test(low)) return runTracker(env, ev.user, say);
  return say("Type *backfill*, *tracker* or *status*.");
}

// One Smart tracker run, started by hand (also works while the bot is paused).
async function runTracker(env, user, say) {
  const r = await sendToSheet(env, { action: "runTracker", user });
  if (!r || !r.ok) return say("Could not start the Smart tracker: " + ((r && r.error) || "the sheet did not answer"));
  return say(r.waits ? `The Smart tracker starts when this is finished: ${r.waits}. I'll message you when it's done.` : "Smart tracker started. I'll message you when it's done.");
}

// Tick-box form in the DM.
// Step 1 of "backfill": choose Slack pages or a WhatsApp chat.
function chooserBlocks() {
  return [
    { type: "section", text: { type: "mrkdwn", text: "*What do you want to backfill?*" } },
    { type: "actions", block_id: "kind", elements: [
      { type: "radio_buttons", action_id: "kind", options: [
        { text: { type: "plain_text", text: "Pages" }, value: "slack" },
        { text: { type: "plain_text", text: "WhatsApp groups" }, value: "whatsapp" },
      ] },
    ] },
  ];
}

async function postForm(env, channel, say) {
  const r = await slackApi(env, "chat.postMessage", { channel, text: "What do you want to backfill?", blocks: chooserBlocks() });
  if (!r.ok) return say(`Could not show the options (Slack said: ${r.error}).`);
  return r;
}

// Step 2a: Slack pages – tick the pages + how far back.
async function slackFormBlocks(env) {
  const list = await botPages(env);
  const res = await sendToSheet(env, { action: "status", channels: list.map(([, id]) => id) });
  const per = (res && res.ok && res.perChannel) || {};
  const options = [{ text: { type: "plain_text", text: "All pages" }, value: "ALL" }].concat(list.map(([, id, name]) => {
    const p = per[id];
    return { text: { type: "plain_text", text: pageLabel(name).slice(0, 75) },
      description: { type: "plain_text", text: p && p.backfilledTill ? `Backfilled till ${p.backfilledTill}` : "Not backfilled yet" }, value: id };
  }));
  // categories (user, 23 Dec 2026): Memes, OTT / Movies, News, Marketing – every page is Memes except the ones listed here
  const catOf = (id, name) => (CATEGORY[id] || (/startup/i.test(name) ? "Marketing" : "Memes"));
  const cats = ["Memes", "OTT / Movies", "News", "Marketing"];
  const blocks = [{ type: "section", text: { type: "mrkdwn", text: "*Pages* – tick the pages" } },
    { type: "actions", block_id: "pages_all", elements: [{ type: "checkboxes", action_id: "pages_all", options: [options[0]] }] }];
  cats.forEach((cat, ci) => {
    const opts = options.slice(1).filter((o) => { const row = list.find(([, id]) => id === o.value); return row && catOf(row[1], row[2]) === cat; });
    blocks.push({ type: "section", text: { type: "mrkdwn", text: `*${cat}*` + (opts.length ? "" : "  _(no pages yet)_") } });
    if (opts.length) blocks.push({ type: "actions", block_id: "cat" + ci, elements: [0, 1, 2].map((k) => ({ type: "checkboxes", action_id: "pages_" + ci + "_" + k, options: opts.slice(k * 10, k * 10 + 10) })).filter((e) => e.options.length) });
  });
  return [
    ...blocks,
    ...monthsBlocks(),
    { type: "actions", block_id: "go", elements: [
      { type: "button", action_id: "start", style: "primary", text: { type: "plain_text", text: "Start backfill" } },
    ] },
  ];
}

// Page categories: channel id → category. Pages not listed are Memes (a channel with "startup" in its name is Marketing).
const CATEGORY = {};

// Step 2b: WhatsApp groups – the group folders in Drive (Campaign bot – WhatsApp exports), each with its last backfill.
async function waGroupBlocks(env) {
  const res = await sendToSheet(env, { action: "waGroups" });
  const groups = (res && res.ok && res.groups) || [];
  if (!groups.length) return [{ type: "section", text: { type: "mrkdwn", text: "*WhatsApp groups*\nNo group folders found in Drive (Campaign bot – WhatsApp exports)." } }];
  const opts = groups.map((g) => ({ text: { type: "plain_text", text: g.name.slice(0, 75) },
    description: { type: "plain_text", text: (g.last ? "Last backfill: " + g.last : "Not backfilled yet") + (g.waiting ? " · new export waiting" : "") }, value: g.name.slice(0, 75) }));
  return [
    { type: "section", text: { type: "mrkdwn", text: "*WhatsApp groups* – tick the groups (the export must be in the group's Drive folder)" } },
    { type: "actions", block_id: "groups", elements: [0, 1].map((k) => ({ type: "checkboxes", action_id: "groups" + k, options: opts.slice(k * 10, k * 10 + 10) })).filter((e) => e.options.length) },
    ...monthsBlocks(),
    { type: "actions", block_id: "go", elements: [{ type: "button", action_id: "wa_drive_start", style: "primary", text: { type: "plain_text", text: "Start backfill" } }] },
    { type: "context", elements: [{ type: "mrkdwn", text: "You can still upload a chat file here in the DM instead." }] },
  ];
}

// Step 2b (old): WhatsApp chat – how far back, then upload.
function waFormBlocks() {
  const ranges = rangeOptions();
  return [
    { type: "section", text: { type: "mrkdwn", text: "*WhatsApp chat*" } },
    { type: "section", block_id: "range", text: { type: "mrkdwn", text: "*How far back*" },
      accessory: { type: "static_select", action_id: "range", initial_option: ranges[0], options: ranges } },
    { type: "actions", block_id: "go", elements: [
      { type: "button", action_id: "wa_next", style: "primary", text: { type: "plain_text", text: "Next" } },
    ] },
  ];
}

function rangeFrom(rv) {
  const v = String(rv || "7");
  const dmy = (d) => d.split("-").reverse().join("-");
  if (v.startsWith("m")) {
    const [from, to] = v.slice(1).split("|");
    const name = new Date(from + "T00:00:00Z").toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    return { iso: from, to: to || "", label: name, dmy: dmy(from), range: dmy(from) + " to " + dmy(to || from) };
  }
  const days = Number(v);
  const iso = new Date(Date.now() + 5.5 * 3600 * 1000 - days * 86400000).toISOString().slice(0, 10);
  return { iso, to: "", label: `last ${days / 7} week${days > 7 ? "s" : ""}`, dmy: dmy(iso), range: dmy(iso) + " till now" };
}



function ruleParse(low) {
  const wantsStatus = /\b(status|progress|done\??|finished|kitna|kaha tak|how far)\b/.test(low);
  const wantsData = /\b(recheck|re-check|check again|backfill|back fill|fill|read|get|fetch|pull|load|sync|import|bring|data|le aa|la do|nikal|bhar)\b/.test(low);
  const date = findDate(low);
  if (wantsData && !wantsStatus) return { action: "backfill", date };
  if (wantsStatus && !date) return { action: "status" };
  if (date && wantsData) return { action: "backfill", date };
  return {};
}

// Returns DD-MM-YYYY or null. Day always comes first in numeric dates (Indian style).
function findDate(low) {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const fixYear = (d, m, y) => {
    if (!y) { y = now.getUTCFullYear(); if (new Date(Date.UTC(y, m - 1, d)) > now) y -= 1; }
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return `${String(d).padStart(2, "0")}-${String(m).padStart(2, "0")}-${y}`;
  };
  let m = low.match(/\b(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?\b/);
  if (m) return fixYear(+m[1], +m[2], m[3] ? +m[3] : 0);
  m = low.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{4})?/);
  if (m) return fixYear(+m[1], MONTHS[m[2]], m[3] ? +m[3] : 0);
  m = low.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/);
  if (m) return fixYear(+m[2], MONTHS[m[1]], m[3] ? +m[3] : 0);
  return null;
}

async function aiParse(env, text) {
  if (!env.AI) return {};
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  try {
    const r = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
      messages: [
        { role: "system", content: `Today is ${today} (India). The user talks to a Slack logging bot, in English or Hinglish. ` +
          `Reply with ONLY a JSON object: {"action":"backfill"|"status"|"other","date":"DD-MM-YYYY" or null}. ` +
          `"backfill" = they want old messages/data loaded from a start date; work out the start date (e.g. "last week" = 7 days before today, "start of October" = 01-10). ` +
          `"status" = they ask about progress. Otherwise "other".` },
        { role: "user", content: text },
      ],
      max_tokens: 60,
    });
    const j = JSON.parse((r.response || "").match(/\{[\s\S]*\}/)[0]);
    if (j.date && !/^\d{2}-\d{2}-\d{4}$/.test(j.date)) j.date = null;
    return j;
  } catch (e) {
    return {};
  }
}

async function lastPending(env, channel) {
  const h = await slackApi(env, "conversations.history", { channel, limit: 6 });
  for (const m of h.messages || []) {
    if (!m.bot_id) continue;
    const x = (m.text || "").match(/^Backfill from (\d{2}-\d{2}-\d{4}) \([^)]*\)( for (.*))?\? Reply/);
    return x ? { date: x[1], forText: x[3] && x[3] !== "all channels" ? x[3] : "" } : null; // only the bot's latest message counts
  }
  return null;
}

async function startBackfill(env, dmy, say, pages, notify) {
  const iso = toIsoDate(dmy);
  if (!iso) return say("That date doesn't look right. Use DD/MM/YYYY.");
  const forWhat = pages && pages.ids.length ? ` for ${pages.names.join(", ")}` : " for all channels";
  await say(`Starting backfill from ${dmy}${forWhat}…`);
  const res = await sendToSheet(env, { action: "startBackfill", from: iso, channels: pages && pages.ids.length ? pages.ids : undefined, notify });
  return say(backfillMsg(res, dmy, "I'll message you when it's done."));
}

function backfillMsg(res, dmy, tail) {
  if (!res.ok) return `Could not start backfill: ${res.error || "sheet did not answer"}`;
  if (res.already) return `This backfill is already started – see Status.`;
  if (res.nothing) return `Nothing new to read – these dates were already backfilled.`;
  if (res.queued) return `Another backfill is running right now, so this one is in line (#${res.queued}). It starts by itself when that one finishes – I'll message you.`;
  let t = `Backfill from ${dmy} started for ${res.channels} channel(s). ${tail}`;
  if (res.missing && res.missing.length) t += `\nThe bot isn't in these channels yet, so they were skipped: ${res.missing.join(", ")}. Add it with /invite @Campaign Tracker.`;
  return t;
}

async function status(env, say) {
  const res = await sendToSheet(env, { action: "status" });
  return say(res.ok ? res.status : `Could not read status: ${res.error || "sheet did not answer"}`);
}

function pretty(dmy) {
  const [d, m, y] = dmy.split("-").map(Number);
  return `${d} ${Object.keys(MONTHS)[m - 1].replace(/^./, (c) => c.toUpperCase())} ${y}`;
}

async function slackApi(env, method, params) {
  const r = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${env.SLACK_BOT_TOKEN}` },
    body: JSON.stringify(params),
  });
  return r.json();
}

// ---------- helpers ----------
// The sheet gets 85 seconds at most (a question from the website 24), so nothing waits for ever.
async function sendToSheet(env, payload) {
  const t0 = Date.now(), wait = ["jobs", "doubts", "status", "waGroups"].includes(payload.action) ? 24000 : 85000;
  const bad = (error) => { log("error", "sheet", { id: env.RID, action: payload.action, ms: Date.now() - t0, error: String(error).slice(0, 200) }); return { ok: false, error: String(error) }; };
  try {
    const r = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, rid: env.RID, secret: env.SHARED_SECRET }),
      redirect: "follow", signal: AbortSignal.timeout(wait),
    });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return bad(t.slice(0, 200)); }
  } catch (e) {
    return bad(e && e.name === "TimeoutError" ? "the sheet did not answer in " + wait / 1000 + " seconds" : e);
  }
}

async function verifySlack(request, body, secret) {
  const ts = request.headers.get("x-slack-request-timestamp");
  const sig = request.headers.get("x-slack-signature");
  if (!ts || !sig || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v0:${ts}:${body}`));
  const hex = "v0=" + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

// ---------- AI check for the Smart tracker ----------
// Called only by the Apps Script (same SHARED_SECRET). Uses Cloudflare's free daily AI allowance.
const AI_MODELS = ["@cf/deepseek-ai/deepseek-v4-flash-0731", "@cf/deepseek-ai/deepseek-v4-pro-0813"];
async function handleAi(body, env) {
  let j;
  try { j = JSON.parse(body); } catch (e) { return Response.json({ ok: false, error: "bad json" }, { status: 400 }); }
  if (!env.SHARED_SECRET || j.secret !== env.SHARED_SECRET) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  // NVIDIA (Kimi): called from here because the bot can stop waiting after 25 s – Apps Script can't, and NVIDIA's free endpoint
  // sometimes queues a request for 5 minutes and then fails. A slow or failed call returns 503 so the tracker moves to the next AI.
  if (String(j.model || "").startsWith("nv:")) {
    if (!j.nvkey) return Response.json({ ok: false, error: "no NVIDIA key" }, { status: 401 });
    try {
      const r = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(Math.min(Number(j.timeout) || 25, 120) * 1000),
        headers: { "content-type": "application/json", accept: "application/json", authorization: "Bearer " + j.nvkey },
        body: JSON.stringify({ model: j.model.slice(3), messages: [{ role: "user", content: String(j.prompt || "").slice(0, 20000) }],
          max_tokens: Math.min(Number(j.max_tokens) || 2000, 8000), temperature: 0, stream: false, reasoning_effort: "low" }),
      });
      const t = await r.text();
      if (r.status === 401 || r.status === 403 || r.status === 404) return Response.json({ ok: false, error: "nvidia " + r.status }, { status: 404 });
      if (r.status === 402 || (r.status === 429 && /credit|quota/i.test(t))) return Response.json({ ok: false, error: "nvidia limit" }, { status: 429 });
      if (!r.ok) return Response.json({ ok: false, error: "nvidia " + r.status }, { status: 503 });
      let d = {}; try { d = JSON.parse(t); } catch (e) {}
      const text = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || "";
      return Response.json({ ok: true, model: j.model, text, usage: d.usage || null });
    } catch (e) {
      return Response.json({ ok: false, error: "nvidia slow: " + String(e && e.message || e).slice(0, 100) }, { status: 503 });
    }
  }
  if (!env.AI) return Response.json({ ok: false, error: "AI binding missing" }, { status: 500 });
  const model = AI_MODELS.includes(j.model) ? j.model : AI_MODELS[0];
  try {
    const r = await env.AI.run(model, {
      messages: [
        { role: "system", content: "Reply with one JSON object only, no other text." },
        { role: "user", content: String(j.prompt || "").slice(0, 20000) },
      ],
      max_tokens: Math.min(Number(j.max_tokens) || 600, 6000),
      temperature: 0,
    });
    const text = (r && (r.response || (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content))) || "";
    return Response.json({ ok: true, model, text: typeof text === "string" ? text : JSON.stringify(text), usage: (r && r.usage) || null });
  } catch (e) {
    const msg = String(e && e.message || e);
    // free daily allowance used up → 429 so the sheet moves to the next model
    const daily = /neuron|daily|quota|allocation|4006|limit/i.test(msg);
    return Response.json({ ok: false, error: msg.slice(0, 300), daily }, { status: daily ? 429 : 503 });
  }
}
