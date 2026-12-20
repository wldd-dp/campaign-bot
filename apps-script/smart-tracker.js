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

if (typeof module !== 'undefined') module.exports = SMART;
