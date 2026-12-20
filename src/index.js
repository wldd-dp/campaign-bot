// Campaign Tracker — Slack logger for the DP campaign channels.
// Slack sends every message from channels the bot is in to /slack/events.
// The bot checks Slack's signature, then hands the message to the Apps Script
// in the Google Sheet, which writes it to the "Slack log" tab.
// The bot never posts in channels. /ctrack replies only to the person who typed it,
// and in a DM with the bot you can type plain English ("backfill from 01/10/2026", "status").

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET") {
      return new Response("Campaign Tracker is running.", { status: 200 });
    }
    if (request.method !== "POST") return new Response("Not allowed", { status: 405 });

    const body = await request.text();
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
    if (!ev.bot_id && !ev.subtype && ev.text) ctx.waitUntil(handleDm(ev, env));
    return new Response("ok");
  }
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
// Slack needs an answer within 3 seconds, so we reply at once and send the
// real result a moment later through Slack's response_url (only the user sees it).
async function handleCommand(body, env, ctx) {
  const p = new URLSearchParams(body);
  const args = (p.get("text") || "").trim().split(/\s+/);
  const sub = (args[0] || "help").toLowerCase();
  const responseUrl = p.get("response_url");

  if (["backfill", "fill", "read", "recheck", "check"].includes(sub) && !args[1]) {
    // Send the page list to the person's DM with the bot; they reply there with numbers.
    const uid = p.get("user_id");
    ctx.waitUntil(postForm(env, uid, (t) => slackApi(env, "chat.postMessage", { channel: uid, text: t })));
    return reply("I've sent you the page list in my DM (Apps → Campaign Tracker). Reply there with the page numbers.");
  }
  if (sub === "backfill") {
    const shown = args[1];
    const from = toIsoDate(shown);
    if (!from) return reply("Use: /ctrack backfill DD-MM-YYYY  (e.g. /ctrack backfill 01-10-2026)");
    const pages = findPages(args.slice(2).join(" ").toLowerCase());
    ctx.waitUntil((async () => {
      const res = await sendToSheet(env, { action: "startBackfill", from, channels: pages.ids.length ? pages.ids : undefined, notify: p.get("user_id") });
      await later(responseUrl, backfillMsg(res, shown, "It runs in the background; check with /ctrack status."));
    })());
    return reply(`Starting backfill from ${shown}${pages.ids.length ? " for " + pages.names.join(", ") : " for all channels"}…`);
  }
  if (sub === "status") {
    ctx.waitUntil((async () => {
      const res = await sendToSheet(env, { action: "status" });
      await later(responseUrl, res.ok ? res.status : `Could not read status: ${res.error || "sheet did not answer"}`);
    })());
    return reply("Checking…");
  }
  // Anything else: understand it as plain language (rules first, then Cloudflare AI).
  const text = (p.get("text") || "").trim();
  if (!text || sub === "help") return reply("Try: `/ctrack get data from 01/10/2026` or `/ctrack status`");
  ctx.waitUntil((async () => {
    const rule = ruleParse(text.toLowerCase());
    if (rule.action === "status") {
      const res = await sendToSheet(env, { action: "status" });
      return later(responseUrl, res.ok ? res.status : `Could not read status: ${res.error || "sheet did not answer"}`);
    }
    const pages = findPages(text.toLowerCase());
    if (rule.action === "backfill" && rule.date) {
      const res = await sendToSheet(env, { action: "startBackfill", from: toIsoDate(rule.date), channels: pages.ids.length ? pages.ids : undefined, notify: p.get("user_id") });
      return later(responseUrl, (pages.ids.length ? `(${pages.names.join(", ")}) ` : "") + backfillMsg(res, rule.date, "Check with /ctrack status."));
    }
    const ai = await aiParse(env, text);
    if (ai.action === "status") {
      const res = await sendToSheet(env, { action: "status" });
      return later(responseUrl, res.ok ? res.status : `Could not read status: ${res.error || "sheet did not answer"}`);
    }
    if (ai.action === "backfill" && ai.date) {
      const pg = pages.ids.length ? " " + text.toLowerCase().match(PAGES.find(([re, id]) => id === pages.ids[0])[0])[0] : "";
      return later(responseUrl, `I understood: backfill from ${ai.date} (${pretty(ai.date)})${pages.ids.length ? " for " + pages.names.join(", ") : ""}. To start, type: /ctrack backfill ${ai.date}${pg}`);
    }
    return later(responseUrl, "Sorry, I didn't get that. Try: `/ctrack get data from 01/10/2026` or `/ctrack status`");
  })());
  return reply("Got it…");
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
const pageLabel = (name) => name.replace(/ channel \(.*\)/, " (+Sarcaxmind, Tandoori, Chutzpa)");

function launcher() {
  return [
    { type: "section", text: { type: "mrkdwn", text: "*Recheck campaign channels*" },
      accessory: { type: "button", action_id: "open", style: "primary", text: { type: "plain_text", text: "Choose pages" } } },
  ];
}

function rangeOptions() {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const months = [0, 1].map((k) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    const name = d.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    const label = k ? `${name} + ${now.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} (1 ${name.slice(0, 3)} – today)` : `${name} (1 ${name.slice(0, 3)} – today)`;
    return { text: { type: "plain_text", text: label }, value: "m" + d.toISOString().slice(0, 10) };
  });
  return [7, 14, 21, 28].map((d) => ({ text: { type: "plain_text", text: `Last ${d / 7} week${d > 7 ? "s" : ""}` }, value: String(d) })).concat(months);
}

function modalView(per, meta) {
  const short = (t) => (t || "").replace(/ \d{4},/, ",");
  const options = [{ text: { type: "plain_text", text: "All pages" }, value: "ALL" }].concat(PAGES.map(([, id, name]) => {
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
    const res = await sendToSheet(env, { action: "status", channels: PAGES.map(([, id]) => id) });
    const per = res && res.ok ? res.perChannel || {} : null;
    if (per) await slackApi(env, "views.update", { view_id: r.view.id, hash: r.view.hash, view: modalView(per, meta) });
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
      const pv = vals.pages || {};
      const chosen = [pv.pages1, pv.pages2].flatMap((x) => (x && x.selected_options) || []).map((o) => o.value);
      const rv = (vals.range && vals.range.range && vals.range.range.selected_option && vals.range.range.selected_option.value) || "7";
      const url = payload.response_url;
      ctx.waitUntil((async () => {
        if (!chosen.length) return later(url, "Tick at least one page (or All pages), then press Start again.", false);
        const monthStart = rv.startsWith("m") ? rv.slice(1) : "";
        const days = monthStart ? 0 : Number(rv);
        const iso = monthStart || new Date(Date.now() + 5.5 * 3600 * 1000 - days * 86400000).toISOString().slice(0, 10);
        const all = chosen.includes("ALL");
        const ids = all ? PAGES.map(([, id]) => id) : chosen;
        const names = all ? ["All pages"] : PAGES.filter(([, id]) => ids.includes(id)).map(([, , n]) => pageLabel(n));
        const dmy = iso.split("-").reverse().join("-");
        const res = await sendToSheet(env, { action: "startBackfill", from: iso, channels: ids, notify: payload.user && payload.user.id });
        await later(url, `*${names.join(", ")}* · ${monthStart ? "from the 1st of the month" : `last ${days / 7} week${days > 7 ? "s" : ""}`} (${dmy} till now)\n` + backfillMsg(res, dmy, "I'll message you when it's done."), true);
      })());
      return new Response("");
    }
    if (act.action_id === "kind") {
      const url = payload.response_url;
      const kind = act.selected_option && act.selected_option.value;
      ctx.waitUntil((async () => {
        const blocks = kind === "whatsapp" ? waFormBlocks() : await slackFormBlocks(env);
        await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ replace_original: true, text: kind === "whatsapp" ? "WhatsApp chat" : "Slack pages", blocks }) });
      })());
      return new Response("");
    }
    if (act.action_id === "wa_next") {
      const vals = (payload.state && payload.state.values) || {};
      const rv = (vals.range && vals.range.range && vals.range.range.selected_option && vals.range.range.selected_option.value) || "7";
      const r = rangeFrom(rv);
      const url = payload.response_url;
      ctx.waitUntil((async () => {
        const res = await sendToSheet(env, { action: "waPending", user: payload.user && payload.user.id, from: r.iso });
        if (!res || !res.ok) return later(url, "Could not save the choice: " + ((res && res.error) || "the sheet did not answer"), false);
        await later(url, `*WhatsApp chat* · ${r.label} (${r.dmy} till now)\nNow upload the chat export here – in WhatsApp: group ⋮ → More → Export chat → *Without media*, then drop the .zip in this DM.`, true);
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
      const ids = all ? PAGES.map(([, id]) => id) : chosen;
      const names = all ? ["All pages"] : PAGES.filter(([, id]) => ids.includes(id)).map(([, , n]) => pageLabel(n));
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

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

async function handleUpload(ev, env) {
  const say = (t) => slackApi(env, "chat.postMessage", { channel: ev.channel, text: t });
  const files = ev.files.filter((f) => /whatsapp|\.txt$|\.zip$/i.test(f.name || ""))
    .map((f) => ({ id: f.id, name: f.name, url: f.url_private_download || f.url_private }));
  if (!files.length) return say("I only read WhatsApp chat exports (.zip or .txt). Export the group chat *without media* and upload it here.");
  const res = await sendToSheet(env, { action: "whatsapp", files, user: ev.user, channel: ev.channel });
  if (!res || !res.ok) return say("Could not start reading the chat: " + ((res && res.error) || "the sheet did not answer"));
  return say(`Got it – reading ${files.map((f) => "*" + f.name.replace(/\.(zip|txt)$/i, "") + "*").join(", ")}. I'll message you when it's done.`);
}

async function handleDm(ev, env) {
  const text = ev.text.trim();
  const low = text.toLowerCase();
  const say = (t) => slackApi(env, "chat.postMessage", { channel: ev.channel, text: t });

  if (/^(yes|y|yep|haan|ha|ok|okay|confirm|go|do it|kar do|start)\b/.test(low)) {
    const pending = await lastPending(env, ev.channel);
    if (!pending) return say("Nothing to confirm. Try: `backfill from 01/10/2026` or `status`.");
    return startBackfill(env, pending.date, say, findPages(pending.forText.toLowerCase()), ev.user);
  }
  if (/^(no|nahi|cancel|stop)\b/.test(low)) return say("Okay, not starting.");


  const rule = ruleParse(low);
  const pages = findPages(low);
  if (rule.action === "status") return status(env, say);
  if (rule.action === "backfill" && rule.date) return startBackfill(env, rule.date, say, pages, ev.user);
  // Just "backfill" / "recheck" / "fill" with no date → show the form straight away (no AI guess).
  if (rule.action === "backfill" || /\b(recheck|re-check|fill|read|account)\b/.test(low)) return postForm(env, ev.channel, say);

  const ai = await aiParse(env, text);
  if (ai.action === "status") return status(env, say);
  if (ai.action === "backfill" && ai.date) {
    const forWhat = pages.ids.length ? ` for ${pages.names.join(", ")}` : " for all channels";
    return say(`Backfill from ${ai.date} (${pretty(ai.date)})${forWhat}? Reply *yes* to start.`);
  }
  if (rule.action === "backfill" || ai.action === "backfill" || /\b(recheck|re-check|fill|read|account)\b/.test(low)) {
    return postForm(env, ev.channel, say);
  }
  return say("I can do two things:\n• `backfill from 01/10/2026` – load old messages from that date (add a page name for just that page, e.g. `get TIM data from 01/10/2026`)\n• `status` – how far the backfill has got");
}

// Tick-box form in the DM.
// Step 1 of "backfill": choose Slack pages or a WhatsApp chat.
function chooserBlocks() {
  return [
    { type: "section", text: { type: "mrkdwn", text: "*What do you want to backfill?*" } },
    { type: "actions", block_id: "kind", elements: [
      { type: "radio_buttons", action_id: "kind", options: [
        { text: { type: "plain_text", text: "Slack pages" }, value: "slack" },
        { text: { type: "plain_text", text: "WhatsApp chat" }, value: "whatsapp" },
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
  const res = await sendToSheet(env, { action: "status", channels: PAGES.map(([, id]) => id) });
  const per = (res && res.ok && res.perChannel) || {};
  const options = [{ text: { type: "plain_text", text: "All pages" }, value: "ALL" }].concat(PAGES.map(([, id, name]) => {
    const p = per[id];
    return { text: { type: "plain_text", text: pageLabel(name).slice(0, 75) },
      description: { type: "plain_text", text: p && p.backfilledTill ? `Backfilled till ${p.backfilledTill}` : "Not backfilled yet" }, value: id };
  }));
  const ranges = rangeOptions();
  return [
    { type: "section", text: { type: "mrkdwn", text: "*Slack pages* – tick the pages" } },
    { type: "actions", block_id: "pages", elements: [
      { type: "checkboxes", action_id: "pages1", options: options.slice(0, 6) },
      { type: "checkboxes", action_id: "pages2", options: options.slice(6) },
    ] },
    { type: "section", block_id: "range", text: { type: "mrkdwn", text: "*How far back*" },
      accessory: { type: "static_select", action_id: "range", initial_option: ranges[0], options: ranges } },
    { type: "actions", block_id: "go", elements: [
      { type: "button", action_id: "start", style: "primary", text: { type: "plain_text", text: "Start backfill" } },
    ] },
  ];
}

// Step 2b: WhatsApp chat – how far back, then upload.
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
  const monthStart = String(rv).startsWith("m") ? String(rv).slice(1) : "";
  const days = monthStart ? 0 : Number(rv || 7);
  const iso = monthStart || new Date(Date.now() + 5.5 * 3600 * 1000 - days * 86400000).toISOString().slice(0, 10);
  const label = monthStart ? "from the 1st of the month" : `last ${days / 7} week${days > 7 ? "s" : ""}`;
  return { iso, label, dmy: iso.split("-").reverse().join("-") };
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
