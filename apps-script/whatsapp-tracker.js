// ===================== WHATSAPP TRACKER =====================
// Reads a WhatsApp chat export (.txt) and makes draft campaign request rows from it.
// Plain JS (no ?. / ??) so it runs in Google Apps Script too.

var WA = (function () {
  // Our pages: words people use for them in chats → Instagram username.
  var PAGE_ALIASES = [
    ['theindianmemes', /\b(the\s*)?indians?\s*me[mn]es\b|\btheindianme[mn]es\b|\bTIM\b/i],
    ['sarcastic.ind', /\bsarcastic\.?\s*ind(ian)?\b|\bTSI\b/i],
    ['sarcaxmic', /\bsarcaxmic\b/i],
    ['indiansavagetexts', /\bindian\s*savage\s*texts?\b|\bindiansavagetexts\b|\bIST\b|\bsavage\s*texts?\b/i],
    ['freshindianmemes', /\bfresh\s*indian\s*memes\b|\bfreshindianmemes\b|\bFIM\b/i],
    ['sarcaxmind', /\bsarca?x?s?mind\b/i],
    ['tandoorimemes', /\btandoori\b/i],
    ['totalchutzpa', /\b(total\s*)?chutzpa\b/i],
    ['indian.standup', /\bindian\.?\s*stand\s*-?up\b/i],
    ['thedopeindian', /\b(the\s*)?dope\s*indian\b|\bthedopeindian\b|\bTDI\b/i],
    ['unemployed.graduate_', /\bunemployed\.?\s*graduate\b|\bUG\b/i],
    ['news.parody', /\bnews\.?\s*parody\b/i],
    ['jhalla.wallah', /\bjhalla\b/i],
    ['theinternet.club', /\b(the\s*)?internet\.?\s*club\b/i],
    ['_relatablegram_', /\brelat[ae]+blegram\b/i],
    ['reelyflix', /\breelyflix\b/i],
  ];
  var PAGE_USERS = PAGE_ALIASES.map(function (a) { return a[0]; });

  // People who make / post the content (never the requester).
  var TEAM = /shivalika|chanda|ऋतिक|ritik|natasha|aaditya wldd|rushii|yash\b/i;

  var MATCH_DAYS = 14;   // a live link is matched to an open request of the same page made in the last 14 days
  var GROUP_MIN = 20;    // same person's messages within 20 min = one request message

  // ---------- parsing ----------
  var LINE = /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?[\s\u202f]*([ap]\.?\s?m\.?)?\]?\s+[-–]?\s*([^:]{1,60}?):\s([\s\S]*)$/i;

  function parse(text, group) {
    var out = [];
    var cur = null;
    String(text || '').replace(/\r/g, '').split('\n').forEach(function (line) {
      var l = line.replace(/[\u200e\u200f\u2068\u2069]/g, '');
      var m = LINE.exec(l);
      if (m) {
        var d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]); if (y < 100) y += 2000;
        var h = Number(m[4]) % 12, mi = Number(m[5]);
        if (m[6] && /p/i.test(m[6])) h += 12;
        if (!m[6]) h = Number(m[4]);
        var t = Date.UTC(y, mo - 1, d, h, mi) / 1000 - 5.5 * 3600; // IST → epoch seconds
        cur = { t: t, from: m[7].trim(), text: m[8], group: group };
        out.push(cur);
      } else if (cur) {
        cur.text += '\n' + l;
      }
    });
    // stable order number inside the same minute
    var seen = {}, same = {};
    out.forEach(function (m) {
      var k = m.t; seen[k] = (seen[k] || 0) + 1; m.n = seen[k];
      var s = m.t + '|' + m.from + '|' + m.text; same[s] = (same[s] || 0) + 1; m.dup = same[s];   // e.g. several "<Media omitted>" in one minute
    });
    return out.filter(function (m) { return !/^this message was deleted$/i.test(m.text.trim()); });
  }

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return (h >>> 0).toString(36); }
  function keyOf(m) { return 'WA|' + m.group + '|' + m.t + '|' + hash(m.from + '|' + m.text) + (m.dup > 1 ? '|' + m.dup : ''); }

  // ---------- helpers ----------
  function igCode(u) {
    var m = /instagram\.com\/(?:[^\/\s]+\/)?(p|reel|tv)\/([A-Za-z0-9_-]+)/.exec(u);
    if (m) return { code: m[2], kind: m[1] === 'p' ? 'post' : 'reel', url: 'https://www.instagram.com/' + (m[1] === 'p' ? 'p' : 'reel') + '/' + m[2] + '/', carousel: /img_index=/.test(u) };
    var s = /instagram\.com\/stories\/([^\/\s?]+)\/(\d+)/.exec(u);
    if (s) return { code: s[2], kind: 'story', user: s[1], url: 'https://www.instagram.com/stories/' + s[1] + '/' + s[2] + '/' };
    return null;
  }
  function links(text) {
    var out = [];
    String(text || '').replace(/https?:\/\/(?:www\.)?instagram\.com\/[^\s|>]+/g, function (u) { var c = igCode(u); if (c && !out.some(function (x) { return x.code === c.code; })) out.push(c); return u; });
    return out;
  }
  // Page profile links in the text (instagram.com/sarcastic.ind) also name a page.
  function pagesIn(text) {
    var t = String(text || '');
    var found = [];
    PAGE_ALIASES.forEach(function (a) { if (a[1].test(t)) found.push(a[0]); });
    t.replace(/instagram\.com\/([A-Za-z0-9._]+)\/?(?=[\s?]|$)/g, function (u, user) { if (PAGE_USERS.indexOf(user) >= 0 && found.indexOf(user) < 0) found.push(user); return u; });
    return found;
  }
  // Story ids carry their own time: ((id >> 23) + 1314220021721) ms
  function storyTime(id) { try { return Math.floor((Number(BigInt(id) >> BigInt(23)) + 1314220021721) / 1000); } catch (e) { return 0; } }
  function clean(t) { return String(t || '').replace(/@\S+(\s\S+)?/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/<media omitted>/ig, ' ').replace(/\s+/g, ' ').trim(); }
  function fmt(sec) {
    var x = new Date(sec * 1000 + 5.5 * 3600000), h = x.getUTCHours(), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(x.getUTCDate()) + '-' + p(x.getUTCMonth() + 1) + '-' + x.getUTCFullYear() + ' ' + h + ':' + p(x.getUTCMinutes()) + ' ' + ap;
  }
  function nameFromText(texts) {
    var all = texts.join('\n');
    var pats = [/^\W*campaign\s*(?:brief|name)?\s*[:\-–]\s*([^\n]+)/im, /^\W*brand\s*[:\-–]\s*([^\n]+)/im,
      /brief\s*(?:note)?\s*[:\-–]?\s*\n+\s*([A-Z][^\n.]{3,60}?)\s+(?:is|are|has|launch)/,
      /\b([A-Z][A-Za-z0-9&]+(?:\s*(?:&|x|X)\s*[A-Z][A-Za-z0-9]+)?)\s+(?:is launching|launches|presents|is back|recognises)/];
    for (var i = 0; i < pats.length; i++) { var m = pats[i].exec(all); if (m) { var n = m[1].replace(/[*_]/g, '').trim(); if (n.length >= 2) return n.slice(0, 80); } }
    var tag = /#([A-Z][A-Za-z]{1,20})\b(?![A-Za-z])/.exec(all);
    return tag ? tag[1] : '';
  }

  // ---------- requests ----------
  // msgs: parsed messages of one group (any order). opts.ownerOf(code) → instagram username or '' ; opts.names: {phone: name}
  function build(msgsIn, opts) {
    opts = opts || {};
    var names = opts.names || {};
    var group = opts.group || (msgsIn[0] && msgsIn[0].group) || '';
    var msgs = msgsIn.slice().sort(function (a, b) { return a.t - b.t || a.n - b.n; });
    var who = function (f) { return names[f] || f; };
    var isTeam = function (f) { return TEAM.test(f) || (opts.team && opts.team.indexOf(f) >= 0); };

    // 1) request messages: someone outside the page team names one of our pages
    var reqs = [];
    var unnamed = [];
    msgs.forEach(function (m, i) {
      if (isTeam(m.from)) return;
      var pg = pagesIn(m.text.replace(/https?:\/\/\S*instagram\.com\S*/gi, ' '));   // a page name inside a shared Instagram link is not an ask
      if (!pg.length) {
        // an ask with an asset but a page name we don't recognise ("For TSV") – kept aside for unmatched live links
        if (/\b(?:[Ff]or|[Oo]n|pe|par)\s+[A-Z]{2,5}\b|\b(take|post) (this|it) live\b/.test(m.text) && i > 0 && msgs[i - 1].from === m.from && /<media omitted>|drive\.google|https?:/i.test(msgs[i - 1].text))
          unnamed.push({ from: m.from, t: m.t, texts: [msgs[i - 1].text, m.text] });
        return;
      }
      var c = clean(m.text);
      if (/\?\s*$/.test(c) && !/\b(take|post|reshare|daal|dal|upload|put|go live|possible for|can (you|we) (do|post|take|put))\b/i.test(c) || /\badmin\b/i.test(c)) return;   // questions / chasers
      if (c.split(' ').length <= 12 && /\b(live (hua|ho gay|ho gaya)|is (this|it) live|share (the )?(live )?link|live\s*\?)/i.test(c)) return;   // chasers
      if (/\b(move|shift) (the |this )?slide|\bslide (to )?(1|one|first)\b|\btag \w+ (in|on) the post|\bchange (the )?caption/i.test(c)) return;   // edits to a post already live
      // context: the same person's messages in the 20 minutes before (assets, brief)
      var ctx = [];
      for (var j = i; j >= 0 && m.t - msgs[j].t <= GROUP_MIN * 60; j--) if (msgs[j].from === m.from) ctx.unshift(msgs[j].text);
      // the asset can also come right after the ask ("Possible on TIM today?" → video)
      for (var k = i + 1; k < msgs.length && msgs[k].t - m.t <= 10 * 60; k++) if (msgs[k].from === m.from) ctx.push(msgs[k].text);
      var story = /\bstor(y|ies)\b/i.test(m.text);
      var ctxText = ctx.join('\n');
      var hasAsset = /<media omitted>|drive\.google|docs\.google|https?:\/\/|\.(pdf|mp4|jpe?g|png)\b/i.test(ctxText) || clean(ctxText).split(' ').length >= 25;
      var askWords = /\b(take (this|it)? ?live|post (this|it|on)|please post|pls post|live (karo|kar do|lelo|le lo)|story (pe|par|on)|re-?share|upload|daal do|dal do|brief|go live)\b/i.test(ctxText);
      if (!hasAsset && !askWords) return;          // only talking about the page
      var broadcast = pg.length >= 4;              // a list of many pages: rows only for pages that go live
      pg.forEach(function (p) {
        // same person + same page within 20 min → same request
        var prev = reqs.filter(function (r) { return r.page === p && r.from === m.from && m.t - r.lastT <= GROUP_MIN * 60; })[0];
        if (prev) { prev.lastT = m.t; prev.t = m.t; prev.texts.push(m.text); if (story) prev.story = true; return; }
        reqs.push({ page: p, from: m.from, t: m.t, lastT: m.t, texts: ctx.slice(), story: story, links: [], why: [], broadcast: broadcast });
      });
    });

    // 2) live links of our pages → earliest open request of that page
    var out = [];
    var done = {};
    msgs.forEach(function (m) {
      links(m.text).forEach(function (c) {
        if (done[c.code]) return;
        var inf = c.kind === 'story' ? { user: c.user, at: storyTime(c.code) } : (opts.ownerOf ? opts.ownerOf(c.code, c.url) : null) || {};
        var owner = inf.user;
        if (!owner || PAGE_USERS.indexOf(owner) < 0) return;      // not one of our pages (reference, client's own page…)
        var shared_late = inf.at && m.t - inf.at > 3 * 86400;     // link shared days after it went live (insights, a reminder…)
        done[c.code] = true;
        var wantStory = c.kind === 'story';
        var postT = inf.at || m.t;
        // a request of that page made before the post went live (up to 14 days before)
        var fits = function (r) { return r.page === owner && !r.link && r.t <= postT + 3600 && postT - r.t <= MATCH_DAYS * 86400; };
        var open = reqs.filter(function (r) { return fits(r) && (!!r.story === wantStory || !wantStory && !r.story); });
        if (!open.length) open = reqs.filter(fits);
        // the most recent open request made before the post; one made just after it (≤1 h) only if there is none before
        var before = open.filter(function (x) { return x.t <= postT; });
        var r = before.length ? before[before.length - 1] : open[open.length - 1];
        if (!r) {
          var u = unnamed.filter(function (x) { return !x.used && x.t <= m.t && m.t - x.t <= 2 * 86400; }).pop();
          if (u) { u.used = true; r = { page: owner, from: u.from, t: u.t, lastT: u.t, texts: u.texts, links: [], why: ['page name in the ask not recognised, matched by time'] }; reqs.push(r); }
        }
        if (r) { r.link = c; r.liveAt = postT; r.why.push('live link posted by ' + who(m.from) + (shared_late ? ' (shared later)' : '')); }
        else if (!shared_late) out.push({ page: owner, from: '', t: 0, liveAt: postT, link: c, texts: [], why: ['live link of our page in the group; no request message found before it'], orphan: true, poster: m.from });
      });
    });

    // 3) cancelled / skipped (requester side, within 3 days, naming the page or "meme pages")
    reqs.forEach(function (r) {
      if (r.link) return;
      msgs.forEach(function (m) {
        if (m.t < r.t || m.t - r.t > 3 * 86400 || isTeam(m.from)) return;
        var t = m.text;
        if (/\b(skip(ping)?|cancel(led)?|drop|don'?t take|hold)\b/i.test(t) && (pagesIn(t).indexOf(r.page) >= 0 || /meme pages/i.test(t))) {
          r.status = /hold/i.test(t) ? 'On hold' : 'Cancelled'; r.why.push(r.status.toLowerCase() + ': "' + clean(t).slice(0, 60) + '"');
        }
      });
    });

    reqs = reqs.filter(function (r) { return r.link || !r.broadcast; });
    reqs.concat(out).forEach(function (r) {
      var link = r.link;
      var deliv = r.story || (link && link.kind === 'story') ? 'Story' : link ? (link.kind === 'reel' ? 'Reel' : (link.carousel || /carousel|meme ?dump/i.test(r.texts.join(' ')) ? 'Carousel' : 'Post')) : (/carousel|meme ?dump/i.test(r.texts.join(' ')) ? 'Carousel' : /\breel|video\b/i.test(r.texts.join(' ')) ? 'Reel' : '');
      r.row = {
        requestTs: r.t || r.liveAt,
        request: r.t ? fmt(r.t) : '',
        post: r.liveAt ? fmt(r.liveAt) : '',
        page: r.page,
        campaign: nameFromText(r.texts) || 'Not named',
        deliverable: deliv,
        live: link ? link.url : '',
        status: link ? 'Live' : (r.status || 'Pending'),
        from: r.orphan ? '' : who(r.from),
        group: group,
        key: 'WA|' + group + '|' + (r.t || r.liveAt) + '|' + r.page + (link ? '|' + link.code : ''),
        why: (r.orphan ? [] : ['request in WhatsApp naming ' + r.page]).concat(r.why).concat(link ? [] : r.status ? [] : ['no live link in the chat yet']).join('; '),
      };
    });
    return reqs.concat(out).map(function (r) { return r.row; }).sort(function (a, b) { return a.requestTs - b.requestTs; });
  }

  return { parse: parse, build: build, keyOf: keyOf, links: links, igCode: igCode, PAGE_USERS: PAGE_USERS, fmt: fmt };
})();

if (typeof module !== 'undefined') module.exports = WA;
