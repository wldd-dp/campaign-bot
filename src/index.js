// Campaign Tracker — Slack logger for the DP campaign channels.
// Slack sends every message from channels the bot is in to /slack/events.
// The bot checks Slack's signature, then hands the message to the Apps Script
// in the Google Sheet, which writes it to the "Slack log" tab.
// The bot never posts in channels. /ctrack replies only to the person who typed it.

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET") {
      return new Response("Campaign Tracker is running.", { status: 200 });
    }
    if (request.method !== "POST") return new Response("Not allowed", { status: 405 });

    const body = await request.text();
    if (!(await verifySlack(request, body, env.SLACK_SIGNING_SECRET))) {
      return new Response("Bad signature", { status: 401 });
    }

    if (url.pathname === "/slack/events") return handleEvent(body, request, env, ctx);
    if (url.pathname === "/slack/commands") return handleCommand(body, env, ctx);
    return new Response("Not found", { status: 404 });
  },
};

// ---------- Slack events ----------
async function handleEvent(body, request, env, ctx) {
  const data = JSON.parse(body);
  if (data.type === "url_verification") {
    return new Response(data.challenge, { headers: { "content-type": "text/plain" } });
  }
  // Slack retries if we were slow; the sheet de-duplicates anyway, so just say OK.
  if (request.headers.get("x-slack-retry-num")) return new Response("ok");

  const ev = data.event || {};
  if (data.type === "event_callback" && ev.type === "message") {
    const row = toRow(ev);
    if (row) ctx.waitUntil(sendToSheet(env, { action: "append", rows: [row] }));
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
async function handleCommand(body, env, ctx) {
  const p = new URLSearchParams(body);
  const args = (p.get("text") || "").trim().split(/\s+/);
  const sub = (args[0] || "help").toLowerCase();

  if (sub === "backfill") {
    const from = toIsoDate(args[1] || "01-10-2026");
    if (!from) return reply("Use: /ctrack backfill DD-MM-YYYY  (e.g. /ctrack backfill 01-10-2026)");
    const res = await sendToSheet(env, { action: "startBackfill", from });
    return reply(res.ok ? `Backfill from ${args[1] || "01-10-2026"} started. It runs in the background in the sheet; check with /ctrack status.` : `Could not start: ${res.error || "sheet did not answer"}`);
  }
  if (sub === "status") {
    const res = await sendToSheet(env, { action: "status" });
    return reply(res.ok ? res.status : `Could not read status: ${res.error || "sheet did not answer"}`);
  }
  return reply("Commands: /ctrack backfill DD-MM-YYYY · /ctrack status");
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

// ---------- helpers ----------
async function sendToSheet(env, payload) {
  try {
    const r = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, secret: env.SHARED_SECRET }),
      redirect: "follow",
    });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { ok: false, error: t.slice(0, 200) }; }
  } catch (e) {
    return { ok: false, error: String(e) };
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
