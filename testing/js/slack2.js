// ===================== SLACK MATCHING (final rulebook, 24 Dec 2026) =====================
// Links first, then requests, then match. Same rules as testing/two_tables_test.py (checked on TIM, Oct–Dec), written for every
// channel. Used by draftRows(); the older SMART.build is kept only as the fallback if this one ever crashes.
// Input: "Slack log" rows [Key, Date & time, Channel, Page, From, Text, IG links, Other links, Files, Thread, Is reply, Event, …].
var SLACK2 = (function () {
  var DAY = 86400, GAP = 120;            // the same person's messages within 2 minutes, nobody in between = one message
  // Whose link is a live link. TIM: only these three (user). Other pages: the page team + Pradheeksha (to be confirmed by the user).
  var POSTERS = { 'theindianmemes': ['shivalika talukdar', 'ritik sahu', 'pradheeksha boopathy'] };
  var ALSO_POSTS = 'pradheeksha boopathy';
  // page team per page (rulebook): first name, or the full name where a requester has the same first name
  var TEAM_BY_PAGE = { 'theindianmemes': ['supriya', 'shivalika'], 'sarcaxmic': ['shivalika', 'aryan'], '_relatablegram_': ['ritik'], 'indiansavagetexts': ['aaditya'], 'freshindianmemes': ['kratika'],
    'unemployed.graduate_': ['khushi chanchal'], 'thedopeindian': ['khushi chanchal'], 'indian.standup': ['aryan'], 'news.parody': ['priyanka'], 'jhalla.wallah': ['shivalika'], 'theinternet.club': ['ayush'],
    'sarcastic.ind': ['chanda', 'yash'], 'reelyflix': ['ritik'], 'the.startupjourney': ['pratiksha'] };
  var ALIAS = { tim: 'theindianmemes', indianmemes: 'theindianmemes', tsi: 'sarcastic.ind', sarcastic: 'sarcastic.ind', fim: 'freshindianmemes', relatablegram: '_relatablegram_' };

  var ASK = /take (this|it|these)? ?live|take live|go live|kar dena live|live (le ?jaana|lejaana|kardo|krdo|kar do|kara ?do|karwa ?do|kra ?do)|ye kar dena|schedule kar dena|possible to post|post this|please post|pls post|put this on story|on (?:a |the |your |ur )?story|in (?:a |the |your )?story|as a story|upload (?:this|it)\b|repost (?:this|it|that)\b.{0,15}story|story also|reshare|meme dump|new brief|\bbrief\b|\bslot\b|isko bhi|this (?:one )?too|this also|please take|pls take|as reel|post (this|it) as|mandates?|how we can cover|make a post|cut this/i;
  var BRIEF = /content direction|about the campaign|do.?s\b|don.?ts\b|mandatory|objective|narrative|key direction|campaign\s*[:\-–]|brand\s*[-:]/i;
  var STORY = /\bstor(y|ies)\b/i;
  var STORYPOST = /\b(?:on|as|in|to) (?:a |the |your |ur |insta(?:gram)? |ig )*stor(?:y|ies)\b|\bstor(?:y|ies) (?:also|too|bhi|pe|par)\b|\b(?:1|2|one|two|ig|insta(?:gram)?) stor(?:y|ies)\b|(?:reel|post|static|carousel) ?(?:\+|&|and) ?stor(?:y|ies)\b/i;
  var CHASER = /(any )?updates?\b|is (this|it) (done|live)|live link\??|did this go live|is it live/i;
  var EDIT = /slide \d|slide pe|first slide|aage laao|last slide|caption|tag |hashtags?|approved|gtg|good to go|option \d|works\b|spelling/i;
  var MOVED = /\breplace\b.*\bwith\b/i;
  var STATUS = [[/\bdrop (it|this)\b|lets drop|let's drop|\bcancel(led)?\b(?!.*\?)|not needed|other direction/i, 'Cancelled'], [MOVED, 'Cancelled'],
    [/(?:don.?t|do not) (?:take|post)\b(?!\s+(?:(?:this|it)\s+)?(?:live\s+)?(?:after|before|till|until|at|as|with|without|in (?:any|a|the))\b)/i, 'Cancelled'],
    [/\bpause\b|\bon hold\b|please hold|pls hold|skip for now/i, 'On hold'], [/client (has )?reject/i, 'Rejected by client']];
  var DONT = /\b(?:don.?t|do not) (?:take|post)\b[^.\n]*/i;                          // "dont take live after 8" is a timing note, never an ask
  var POINTER = /(?:go through|check|see|look at) (?:the|this|above) brief/i;          // points at a brief already sent
  var RESEND = /shared (?:this |it )?earlier|got missed|sharing (?:this |it )?again|re-?sending/i;
  var APPROVED = /\bgtg\b|good to go|\bapproved\b|take (?:this|it) live/i;
  var SLOT = /\bslot\b/i, NEWBRIEF = /\bnew bri?ei?f\b|docs\.google/i, NEWBRIEF0 = /\bnew bri?ei?f\b/i;
  var PROMISE = /\b(?:bhej(?:ta|ti|unga|ungi|dunga|dungi)|will (?:send|share)|(?:i.?ll|let me) (?:send|share))\b/i;   // "updated brief bhejta hu" = still to come
  var REPOST = /revised|re-?post|re-?upload|taken? (this |it )?down|delete/i, AGAIN = /\b(need|make|one more|ek aur|another post)\b/i;
  var INS = /insight|creator\.wldd\.in/i, INS_NOT = /\bnew bri?ei?f\b|content direction|key narratives?/i;

  function lc(x) { return String(x || '').toLowerCase().trim(); }
  function insight(t) { return INS_NOT.test(t) && t.indexOf('creator.wldd.in') < 0 ? false : INS.test(t); }
  function clean(t) { return String(t || '').replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?|https?:\/\/\S+/g, ' ').trim(); }
  function noUrl(t) { return String(t || '').replace(/https?:\/\/\S+/g, ' '); }
  function links(t) {
    var out = [], re = /instagram\.com\/(?:stories\/([\w.]+)\/(\d+)|(?:(?!stories\/)[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{8,}))/gi, m;
    while ((m = re.exec(String(t || '')))) out.push(m[2] ? { kind: 'story', code: m[2], user: m[1] } : { kind: /^reel/i.test(m[3]) ? 'reel' : 'post', code: m[4] });
    return out;
  }
  function urlOf(l) { return l.kind === 'story' ? 'https://www.instagram.com/stories/' + (l.user || '') + '/' + l.code + '/' : 'https://www.instagram.com/' + (l.kind === 'reel' ? 'reel' : 'p') + '/' + l.code + '/'; }
  function liveTime(code) { return /^\d+$/.test(code) ? Math.floor((Number(BigInt(code) >> BigInt(23)) + 1314220021721) / 1000) : shortcodeTime(code); }
  function set(a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return o; }
  function common(a, b) { return Object.keys(a).filter(function (k) { return b[k]; }).length; }
  var STOPB = set('brief content campaign context direction reel story post live take please share page pages meme memes today tomorrow caption relevant hashtags with this that from indian theindianmemes'.split(' '));
  function brand(t) { var o = {}; (String(t).replace(/https?:\/\/\S+|@\w+( [A-Z]\w+)?/g, ' ').match(/[A-Z][a-z]{3,}/g) || []).forEach(function (w) { w = w.toLowerCase(); if (!STOPB[w]) o[w] = 1; }); return o; }
  var STOPP = set('campaign brief india indian memes amplification with premium handles named launch post marketing music video'.split(' '));
  function bw(t) { var o = {}; (lc(t).match(/[a-z0-9]{4,}/g) || []).forEach(function (w) { if (!STOPP[w]) o[w] = 1; }); return o; }
  var STOPW = set('the a an and of for to in on is it this that new brief hey please pls take live with can we your our'.split(' '));
  function words(t) { var o = {}; (lc(t).match(/[a-z]{4,}/g) || []).forEach(function (w) { if (!STOPW[w]) o[w] = 1; }); return o; }
  function driveIds(t) { var o = {}; String(t).replace(/(?:folders|d)\/([\w-]{20,})/g, function (m, id) { o[id] = 1; return m; }); return o; }
  function hasPhrase(t, list) { t = lc(noUrl(t)); return (list || []).some(function (p) { return p && t.indexOf(lc(p)) >= 0; }); }
  function day(t) { var d = new Date((t + 19800) * 1000); return d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; }
  function first(n) { return String(n || '').split(' ')[0]; }

  function build(rowsIn, opts) {
    opts = opts || {};
    var H = SMART.helpers, out = [], skipped = [], byChan = {}, all = [];
    // an edited message counts with its newest text (a live link or a page name is sometimes added by editing)
    var edits = {};
    rowsIn.forEach(function (r) { var e = r && r[0] ? String(r[0]).split('|') : []; if (e.length > 2 && String(r[11]) === 'edited') edits[e[0] + '|' + e[1]] = r; });
    rowsIn.forEach(function (r) {
      if (!r || !r[0] || String(r[0]).split('|').length > 2 || String(r[11] || '') === 'deleted') return;   // edited / deleted copies
      var k = String(r[0]).split('|'), ed = edits[r[0]];
      if (ed && String(ed[5]).trim() && String(ed[5]).trim() !== String(r[5]).trim()) { r = r.slice(); r[5] = ed[5]; r[6] = ed[6]; r[8] = ed[8] || r[8]; }
      var m = { r: r, chan: k[0], id: String(Number(k[1])), t: Number(k[1]), who: String(r[4] || ''), text: String(r[5] || ''), file: String(r[8] || ''), reply: r[10] === 'Yes', page: String(r[3] || '') };
      m.th = m.reply ? String(Number(String(r[9] || '').replace(/^'/, ''))) : m.id;
      m.links = links(m.text + (/instagram\.com/.test(m.text) ? '' : ' ' + String(r[6] || '')));
      (byChan[m.chan] = byChan[m.chan] || []).push(m); all.push(m);
    });
    var names = {};
    all.forEach(function (m) {                      // campaign name from an insight request, for the link and for the whole thread
      if (!insight(m.text)) return;
      var x = /Campaign name\s*[-–:]\s*([^\n\/]+?)\s*(?:[-–]\s*https?:\/\/|\n|\/\s|Post link|$)/.exec(m.text); if (!x) return;
      var nm = x[1].replace(/@[A-Z][\w.]*( [A-Z][\w.]*)?/g, '').replace(/^[\s\-–]+|[\s\-–]+$/g, ''); if (!nm) return;
      m.links.forEach(function (l) { if (!names[l.code]) names[l.code] = nm; });
      if (!names['thread:' + m.chan + '|' + m.th]) names['thread:' + m.chan + '|' + m.th] = nm;
    });
    Object.keys(opts.portalNames || {}).forEach(function (c) { names[c] = opts.portalNames[c]; });      // the portal's name wins
    var ctx = { opts: opts, names: names, byChan: byChan, all: all, used: {}, H: H, out: out, skipped: skipped };
    Object.keys(byChan).forEach(function (c) { channel(ctx, c, byChan[c].sort(function (a, b) { return a.t - b.t; })); });
    out.sort(function (a, b) { return a.requestTs - b.requestTs; });
    skipped = ctx.skipped;
    return { requests: out, skipped: skipped, unsure: skipped.filter(function (x) { return x.unsure; }) };
  }

  function channel(ctx, chan, rows) {
    var opts = ctx.opts, H = ctx.H, names = ctx.names, W = opts.words || {};
    var pageUsers = opts.pageUsers || [], fim = opts.fimPages || [];
    var chanPages = {}; rows.forEach(function (m) { m.page.split(/\s*\/\s*/).forEach(function (p) { if (p) chanPages[p] = 1; }); });
    var isFim = rows.some(function (m) { return /page not mentioned/i.test(m.page); }) || fim.some(function (p) { return chanPages[p]; });
    if (isFim) fim.forEach(function (p) { chanPages[p] = 1; });
    var home = pageUsers.filter(function (p) { return chanPages[p]; })[0] || '';
    var posters = POSTERS[home];
    var mine = TEAM_BY_PAGE[isFim ? 'freshindianmemes' : home] || [];
    function team(n) { var x = lc(n); return H.isTeam(n, opts) || mine.some(function (t) { return t.indexOf(' ') > 0 ? t === x : t === x.split(' ')[0]; }); }
    function poster(n) { n = lc(n); return posters ? posters.indexOf(n) >= 0 : team(n) || n === ALSO_POSTS; }
    function bot(n) { return /^(ops assistant|campaign desk|campaign tracker)$/i.test(n); }
    function side(n) { return team(n) || bot(n); }                    // not the requester's side
    function owner(l) { return l.kind === 'story' ? l.user || '' : (opts.ownerOf ? opts.ownerOf(l.code) : '') || ''; }
    function ours(u) { return pageUsers.indexOf(u) >= 0; }
    function asset(m) { return !!m.file || /drive\.google|docs\.google|\.pdf/.test(m.text); }
    function tagonly(m) { return !clean(m.text) && !asset(m); }
    function full(m) { var c = clean(m.text); return (c.length > 250 && BRIEF.test(m.text)) || (asset(m) && ASK.test(m.text)); }
    function isStory(t) { return (clean(t).length > 250 ? STORYPOST : STORY).test(t); }
    var PAGEWORD = {}; pageUsers.forEach(function (p) { PAGEWORD[p] = p; PAGEWORD[p.replace(/[^a-z.]/g, '')] = p; PAGEWORD[p.replace(/[^a-z]/g, '')] = p; });
    Object.keys(ALIAS).forEach(function (k) { if (ours(ALIAS[k])) PAGEWORD[k] = ALIAS[k]; });

    // ---- 1) batches: the same person's messages in a row are one message, and their threads are read together ----
    var rep = {}; rows.forEach(function (m) { if (m.reply) (rep[m.th] = rep[m.th] || []).push(m); });
    function ownLink(m) { return (rep[m.id] || []).some(function (x) { return poster(x.who) && x.links.length; }); }
    var runs = [];
    rows.forEach(function (m) {
      if (m.reply) return;
      var run = runs[runs.length - 1], p = run && run[run.length - 1];
      if (p && p.who === m.who && m.t - p.t <= GAP && !insight(m.text) && (!run.some(function (x) { return insight(x.text); }) || tagonly(m))) run.push(m); else runs.push([m]);
    });
    var batches = [];
    runs.forEach(function (run) {
      var cur = [run[0]], firstOwner = ownLink(run[0]);
      for (var i = 1; i < run.length; i++) {
        var m = run[i], split = false;
        if (cur.some(ownLink) && run.slice(i).some(ownLink)) split = firstOwner ? ownLink(m) : true;     // two links = two campaigns
        else if (full(m) && cur.some(full)) split = true;                                                  // two full asks
        if (split) { batches.push(cur); cur = [m]; } else cur.push(m);
      }
      batches.push(cur);
    });
    var canon = {}, batchOf = {}, byth = {};
    batches.forEach(function (b) { b.forEach(function (m) { canon[m.id] = b[0].id; }); batchOf[b[0].id] = b; });
    rows.forEach(function (m) { m.th = canon[m.th] || m.th; (byth[m.th] = byth[m.th] || []).push(m); });

    // ---- 2) Table 1: live links (only from the people who post) ----
    var L = [], seen = {};
    rows.forEach(function (m) {
      if (!poster(m.who)) return;
      m.links.forEach(function (l) {
        if (seen[l.code] || ctx.used[l.code]) return;
        var o = owner(l);
        if (o && !ours(o)) return;                                    // a brand's or client's own post
        seen[l.code] = 1; ctx.used[l.code] = 1;
        L.push({ code: l.code, kind: l.kind, user: l.user, t: m.t, th: m.th, page: o, by: m.who, m: m });
      });
    });

    // ---- 3) Table 2: requests ----
    function nearAsset(m) { return (batchOf[m.th] || []).some(function (x) { return x.who === m.who && asset(x); }) || byth[m.th].some(function (x) { return x !== m && x.who === m.who && x.t >= m.t && asset(x); }); }
    function tagsTeam(t) { return (String(t).match(/@[A-Z][\w.]*(?: [A-Z][\w.]*)?/g) || []).some(function (x) { return H.isTeamTag(x.slice(1), opts); }); }
    function asky(m) {
      var t = m.text, c = clean(t);
      if (team(m.who) || bot(m.who) || (posters && poster(m.who) && lc(m.who) !== ALSO_POSTS)) return false;
      if (insight(t)) return false;
      if (H.repostOnly(t)) return false;                              // Instagram repost / comment asks are not posts
      if (hasPhrase(t, W.not) && !hasPhrase(t, W.req) && !ASK.test(t)) return false;
      if (DONT.test(t) && !ASK.test(t.replace(new RegExp(DONT.source, 'gi'), ' ')) && !asset(m)) return false;
      if (POINTER.test(t) && !asset(m) && c.length < 120) return false;
      var long = c.length > 250 && BRIEF.test(t);
      if (CHASER.test(c) && !(STORY.test(c) && ASK.test(c)) && !asset(m) && !long && c.length < 80) return false;
      if (SLOT.test(t) && !ASK.test(t.replace(/\bslot\b/gi, ' ')) && !asset(m) && !nearAsset(m)) return false;   // a slot question counts only with an asset
      if (m.reply && EDIT.test(c) && !STORY.test(c)) return false;     // approval / edit of the thread's request
      return ASK.test(t) || long || hasPhrase(t, W.req) || (asset(m) && !m.reply && tagsTeam(t));
    }
    function hasStop(t) { return STATUS.some(function (s) { return s[1] === 'Cancelled' && s[0].test(t); }); }
    function stopped(a, t) {                                           // the stopped ask is finished: Cancelled, nothing later joins it
      var end = Math.min(t, a.until || t);
      var m = byth[a.th].filter(function (x) { return x.t > a.t && x.t < end && !side(x.who) && hasStop(x.text); });
      return m.length > 0 && !byth[a.th].some(function (x) { return poster(x.who) && x.t > a.t && x.t < m[0].t && x.links.length; });
    }
    function brief(m) { return !side(m.who) && !insight(m.text) && clean(m.text).length > 250 && (BRIEF.test(m.text) || ASK.test(m.text)); }
    function closed(a, t) { return byth[a.th].some(function (x) { return poster(x.who) && x.t < t && x.links.length; }); }
    var R = [], byreq = {}, n = 0;
    function make(m, k) {
      var q = { id: ++n, m: m, t: m.t, who: m.who, text: clean(m.text).slice(0, 60), full: m.text, th: m.th, story: isStory(m.text), page: m.page, asset: asset(m), links: [], notes: [], group: n };
      Object.keys(k || {}).forEach(function (x) { q[x] = k[x]; }); R.push(q); return q;
    }
    rows.forEach(function (m) {
      var ex = byreq[m.th] = byreq[m.th] || [];
      var again = m.reply ? ex.filter(function (x) { return !x.until && x.who === m.who && stopped(x, m.t); }) : [];
      if (again.length && (brief(m) || (asky(m) && !(PROMISE.test(m.text) && !asset(m))))) {
        again.forEach(function (x) { x.until = m.t; });
        ex.push(make(m, { notes: ['asked again after it was stopped'] })); return;
      }
      if (!asky(m)) {
        if (!m.reply && !side(m.who) && !insight(m.text) && !tagonly(m) && batchOf[m.id]) skip(m);
        return;
      }
      if (ex.length) {
        var base = ex[0], homeOf = base.page.split(/\s*\/\s*/);
        var named = (m.text.toLowerCase().match(/[a-z.]+/g) || []).map(function (w) { return PAGEWORD[w]; }).filter(function (p) { return p && homeOf.indexOf(p) < 0 && !(isFim && chanPages[p]); });
        var nStory = ex.filter(function (x) { return x.story; }).length, nLive = 0;
        byth[m.th].forEach(function (x) { if (poster(x.who) && x.t < m.t) x.links.forEach(function (l) { if (l.kind === 'story') nLive++; }); });
        if (STORY.test(m.text) && nStory <= nLive) ex.push(make(m, { story: true, group: base.group, page: base.page, notes: ['extra story ask in thread'] }));
        named.filter(function (p, i) { return named.indexOf(p) === i; }).forEach(function (p) { if (!ex.some(function (x) { return x.page === p; })) ex.push(make(m, { page: p, away: true, group: base.group, notes: ['page named in thread'] })); });
        return;
      }
      var top = byth[m.th][0];
      if (m.reply && !STORY.test(m.text) && !asset(m) && !NEWBRIEF.test(m.text) && clean(m.text).length < 80 && top.who === m.who && !top.reply && !insight(top.text)) {
        var op = R.filter(function (a) { return a.who === m.who && !a.story && m.t - a.t > 0 && m.t - a.t <= 3 * DAY && !stopped(a, m.t) && !closed(a, m.t); });
        if (op.length === 1 && !op[0].followup) { op[0].followup = { th: m.th }; op[0].notes.push('asked again'); ex.push(op[0]); return; }
      }
      var q = make(m); ex.push(q);
      if (!m.reply) {
        var b = batchOf[m.th].filter(function (x) { return !tagonly(x); }); if (!b.length) b = [m];
        q.m = b[0]; q.t = b[0].t;                                      // time = the first real message of the batch
        q.asset = b.some(asset); q.full = b.map(function (x) { return x.text; }).join('\n'); q.text = b.map(function (x) { return clean(x.text); }).join(' ').slice(0, 60);
      }
    });
    function skip(m) {
      var b = batchOf[m.id]; if (b[0] !== m && !(tagonly(b[0]) && b.filter(function (x) { return !tagonly(x); })[0] === m)) return;
      var text = b.map(function (x) { return x.text; }).join('\n'), thr = byth[m.th].filter(function (x) { return x.reply; });
      var w = clean(text).split(/\s+/).filter(Boolean).length;
      ctx.skipped.push({ _th: chan + '|' + m.th, unsure: !(w < 3 && !b.some(asset)) && !H.chatter(text) && !H.repostOnly(text), key: String(m.r[0]), requestTs: m.t, request: H.fmt(m.t), page: m.page, from: m.who, slack: H.slackLink(opts.workspace, m.r), text: text.slice(0, 1500),
        thread: thr.slice(0, 25).map(function (y) { return y.who + ': ' + y.text.slice(0, 200); }).join('\n'), files: b.map(function (x) { return x.file; }).filter(String).join(', '), why: 'no clear ask' });
    }
    ctx.skipped = ctx.skipped.filter(function (x) { return !(x._th.indexOf(chan + '|') === 0 && (byreq[x._th.slice(chan.length + 1)] || []).length); });
    function live(q) { return !q.dead; }
    function byT() { return R.slice().sort(function (a, b) { return a.t - b.t || a.id - b.id; }); }
    // the asset for an open brief joins that brief (same person, two brand words in common)
    byT().forEach(function (q) {
      if (q.story || NEWBRIEF0.test(q.full) || BRIEF.test(q.full)) return;
      R.some(function (a) {
        if (a === q || a.dead || a.followup || a.who !== q.who || a.story || !(q.t - a.t > 0 && q.t - a.t <= 5 * DAY) || !(a.full.length > 250 && BRIEF.test(a.full)) || closed(a, q.t) || stopped(a, q.t)) return false;
        if (byth[a.th].some(function (x) { return x.who === a.who && x.t > a.t && x.t < q.t && APPROVED.test(x.text); })) return false;       // it already has its own approved draft
        if (common(brand(a.full), brand(q.full)) < 2) return false;
        q.dead = true; a.followup = { th: q.th }; a.notes.push('asset came later'); return true;
      });
    });
    R = R.filter(live);
    function batchText(q) { return (batchOf[q.th] || []).map(function (x) { return x.text; }).join(' '); }
    // the same drive / doc link again with "shared earlier / got missed" = the same request
    byT().forEach(function (q) {
      var b = batchText(q) || q.full; if (!RESEND.test(b) || NEWBRIEF0.test(b)) return;
      R.some(function (a) {
        if (a === q || a.dead || a.who !== q.who || !(q.t - a.t > 0 && q.t - a.t <= 20 * DAY) || stopped(a, q.t) || !common(driveIds(b), driveIds(batchText(a)))) return false;
        q.dead = true; a.notes.push('sent again'); return true;
      });
    });
    R = R.filter(live);
    // a short "please take it live" with no new brief, after an announcement that had no asset and no link = the same request
    byT().forEach(function (q) {
      if (q.dead) return;
      R.some(function (a) {
        if (a === q || a.dead || a.who !== q.who || !(q.t - a.t > 0 && q.t - a.t <= 20 * DAY)) return false;
        if (a.asset || byth[a.th].some(function (x) { return x.who === a.who && x.t < q.t && asset(x); }) || closed(a, q.t) || stopped(a, q.t)) return false;
        if (NEWBRIEF.test(q.full) || q.text.length >= 60 || BRIEF.test(q.text) || q.story || links(q.text).length) return false;
        q.dead = true; a.followup = { th: q.th }; a.notes.push('follow-up'); return true;
      });
    });
    R = R.filter(live);
    // one request per page when the message names several pages of this channel (Fresh Indian Memes)
    R.slice().forEach(function (q) {
      var pg = q.page.split(/\s*\/\s*/).filter(ours); if (pg.length < 2) return;
      q.page = pg[0];
      pg.slice(1).forEach(function (p) { var c = {}; Object.keys(q).forEach(function (k) { c[k] = q[k]; }); c.id = ++n; c.page = p; c.links = []; c.notes = q.notes.slice(); R.push(c); });
    });

    // ---- 4) match every link to its request ----
    function pageOk(q, l) {
      if (!l.page) return !q.away;
      return q.page === l.page || (/page not mentioned/i.test(q.page) && fim.indexOf(l.page) >= 0);
    }
    L.sort(function (a, b) { return a.t - b.t; }).forEach(function (l) {
      var st = l.kind === 'story';
      var cand = R.filter(function (q) { return (q.th === l.th || (q.followup && q.followup.th === l.th)) && q.t <= l.t + 1 && !q.until && pageOk(q, l); });
      if (cand.some(function (x) { return x.story === st; })) cand = cand.filter(function (q) { return q.story === st; });
      var how = 'Same thread';
      if (!cand.length && !st) {                                       // the link sits under a later message of the same person
        var root = byth[l.th].filter(function (x) { return !x.reply; })[0];
        var op = root ? R.filter(function (q) { return q.who === root.who && !q.links.length && !q.story && !q.until && !q.away && pageOk(q, l) && l.t - q.t > 0 && l.t - q.t <= 20 * DAY && !byth[q.th].some(function (x) { return poster(x.who) && x.links.length; }); }) : [];
        if (op.length === 1) { cand = op; how = 'Conversation flow'; op[0].notes.push('link in the next thread of the same person'); if (l.t - op[0].t > DAY) op[0].doubt = true; }
      }
      // the link was posted as a new message, not in a thread: joined only when ONE request of the last 72 hours is open, and still
      // checked with the caption / OCR. Several open ones → no guess here: caption, portal name and OCR decide, else "To check".
      if (!cand.length && !l.m.reply) {
        var open = R.filter(function (q) { return !q.links.length && !q.until && !q.away && q.story === st && pageOk(q, l) && l.t - q.t > 0 && l.t - q.t <= 72 * 3600 && !stopped(q, l.t); });
        var nm = names[l.code] ? bw(names[l.code]) : null;
        if (open.length === 1 && !(nm && Object.keys(nm).length && !common(nm, bw(open[0].full)))) { cand = open; how = 'Conversation flow'; open[0].notes.push('link as a new message'); open[0].doubt = true; }
        else l.maybe = open.sort(function (a, b) { return a.t - b.t; }).slice(-3);
      }
      if (!cand.length) return;
      var want = cand.filter(function (q) { return q.story === st && !q.links.length; }), pick;
      function copy(q, k) { var c = {}; Object.keys(q).forEach(function (x) { c[x] = q[x]; }); c.id = ++n; c.links = []; delete c.old; Object.keys(k).forEach(function (x) { c[x] = k[x]; }); R.push(c); return c; }
      if (st && !want.length) pick = copy(cand[0], { story: true, notes: ['story link, no story ask'] });
      else pick = (want.length ? want : cand).slice(-1)[0];
      if (pick.links.length) {                                         // one live link = one row
        var since = byth[pick.th].filter(function (x) { return x.t > pick.last && x.t <= l.t; });
        if (since.some(function (x) { return REPOST.test(x.text); })) { pick.old = (pick.old || []).concat(pick.links); pick.links = []; }
        else {
          var ask = since.filter(function (x) { return x.who === pick.who && AGAIN.test(x.text); })[0];
          pick = copy(pick, ask ? { notes: ['second post in the same thread'], t: ask.t, m: ask, text: clean(ask.text).slice(0, 60) } : { notes: ['second post in the same thread'] });
        }
      }
      pick.links.push(l); pick.last = l.t; pick.how = pick.how || how; l.req = pick;
      if (l.page) pick.page = l.page;
    });

    // ---- 5) status, only from the requester's side ----
    R.forEach(function (q) {
      if (q.links.length) { q.status = 'Live'; return; }
      var st = '';
      byth[q.th].forEach(function (x) {
        if (x.t < q.t || (q.until && x.t >= q.until) || team(x.who)) return;
        var hit = false; STATUS.forEach(function (s) { if (s[0].test(x.text)) { st = s[1]; hit = true; } });
        if (!hit && st === 'On hold' && ASK.test(x.text)) st = '';      // hold lifted by a new "take it live"
      });
      q.status = st || 'Pending';
    });
    // a page named inside another page's thread: look in THAT page's channel first; asked there → counted there, no row here
    R = R.filter(function (q) {
      if (!q.away) return true;
      var base = R.filter(function (x) { return x.group === q.group && !x.away; })[0]; if (!base) return true;
      var bt = words(byth[base.th].filter(function (x) { return !x.reply; }).map(function (x) { return x.text; }).join(' '));
      return !ctx.all.some(function (m) { return m.chan !== chan && !m.reply && m.page.split(/\s*\/\s*/).indexOf(q.page) >= 0 && Math.abs(m.t - base.t) <= 3 * DAY && common(words(m.text), bt) >= 2; });
    });

    // ---- 6) portal: a request with no link takes the portal card's link; links only in an insight request ----
    var portal = opts.portal || {};
    var insightRows = rows.filter(function (m) { return insight(m.text); });
    R.forEach(function (q) { q.name = nameOf(q); });
    R.forEach(function (q) { if (q.name === 'Not named') { var g = R.filter(function (x) { return x.group === q.group && x.name !== 'Not named'; })[0]; if (g) q.name = g.name; } });
    R.forEach(function (q) {
      if (!/^(Pending|On hold)$/.test(q.status) || q.links.length || q.until) return;
      var ins = {}; insightRows.forEach(function (m) { if (m.who === q.who) m.links.forEach(function (l) { if (!ctx.used[l.code]) ins[l.code] = l; }); });
      var qw = bw(q.name), hit = Object.keys(portal).filter(function (c) {
        var k = portal[c], t = liveTime(c);
        if (ctx.used[c] || k.wa || (k.page && k.page !== q.page) || !(t - q.t > 0 && t - q.t <= 20 * DAY) || (/^\d+$/.test(c) !== !!q.story)) return false;
        return (ins[c] && t - q.t <= 3 * DAY) || common(qw, bw(k.name)) >= 2;
      });
      if (hit.length !== 1) return;
      var c = hit[0], l = ins[c] || { kind: /^\d+$/.test(c) ? 'story' : 'post', code: c, user: q.page };
      q.links = [{ code: c, kind: l.kind, user: l.user, t: liveTime(c) }]; q.status = 'Live'; q.how = 'Portal name'; q.name = portal[c].name || q.name; q.fromPortal = ins[c] ? 'insight' : 'only'; ctx.used[c] = 1;
    });
    // the requester's own insight request has a post that went live within 3 days of the ask → a doubt for Claude, never a sure match
    R.forEach(function (q) {
      if (!/^(Pending|On hold)$/.test(q.status) || q.story || q.links.length) return;
      var c = {}; insightRows.forEach(function (m) { if (m.who === q.who) m.links.forEach(function (l) { var d = liveTime(l.code) - q.t; if (l.kind !== 'story' && !ctx.used[l.code] && d > 0 && d <= 3 * DAY) c[l.code] = 1; }); });
      c = Object.keys(c); if (c.length === 1) q.maybe = c[0];
    });
    var inlog = {}; ctx.all.forEach(function (m) { if (m.chan === chan ? poster(m.who) : team(m.who) || lc(m.who) === ALSO_POSTS) m.links.forEach(function (l) { inlog[l.code] = 1; }); });
    if (opts.known) insightRows.forEach(function (m) {                 // in no month's data at all → its own row, Source Portal
      if (poster(m.who) || byth[m.th].some(function (x) { return /\bwrong\b.{0,12}\blink|no post submission/i.test(x.text); })) return;
      links(m.text.replace(/\S*stories\/highlights\S*/g, '')).forEach(function (l) {
        var t = liveTime(l.code), o = owner(l) || (isFim ? '' : home);
        if (ctx.used[l.code] || inlog[l.code] || opts.known[l.code] || !t || !(m.t - t > 0 && m.t - t <= 60 * DAY) || (o && !ours(o))) return;
        ctx.used[l.code] = 1;
        R.push({ id: ++n, m: m, t: t, who: '', text: '', full: '', th: m.th, story: l.kind === 'story', page: o, links: [{ code: l.code, kind: l.kind, user: l.user, t: t }], notes: [], group: -n, name: names[l.code] || 'Not named', status: 'Live', fromPortal: 'insight-only', how: 'Insight request', asked: m });
      });
    });

    // ---- 7) names, notes and the rows ----
    function nameOf(q) {
      var nm = ''; q.links.forEach(function (l) { nm = nm || names[l.code] || ''; });
      if (!nm && q.story) links(q.full).forEach(function (l) { nm = nm || names[l.code] || ''; });
      nm = nm || names['thread:' + chan + '|' + q.th] || title(q);
      if (nm) return nm;
      var b = (batchOf[q.th] || [q.m]);
      nm = H.nameFromText(b.map(function (x) { return x.text; }), b.map(function (x) { return x.file; }).join(', ').split(/,\s*/).filter(Boolean));
      return !nm || /^\W*premium handles brief\W*$/i.test(nm) ? 'Not named' : nm;
    }
    function title(q) {
      var th = byth[q.th], t = th.filter(function (x) { return !x.reply; }).concat(th.filter(function (x) { return Math.abs(x.t - q.t) <= 600 && x.who === q.who; })).map(function (x) { return x.text; }).join('\n');
      var ls = t.split('\n'), i, m;
      for (i = 0; i < ls.length; i++) { var s = ls[i].replace(/^[ *_]+|[ *_]+$/g, ''); if (s.length > 8 && s.toUpperCase() === s && /[A-Z]{3}/.test(s) && s.indexOf('HTTP') < 0) return s.toLowerCase().replace(/(^|[^a-z'’])([a-z])/g, function (x, a, b) { return a + b.toUpperCase(); }).replace(' Brief', ''); }
      var rx = [/^\W*Campaign\s*:\s*([^\n]+)/im, /^\W*Brand\s*[-:]\s*([^\n]+)/im, /_?Brief\s*:\s*([^_\n]+)/im, /(Premium Handles Brief\s*[–-]\s*[^\n]+)/im];
      function trim(x) { return x.replace(/^[ ._*]+|[ ._*]+$/g, ''); }
      for (i = 0; i < rx.length; i++) { m = rx[i].exec(t); if (m && !/^premium handles brief$/i.test(trim(m[1])) && !/^https?:/i.test(trim(m[1]))) return trim(m[1]); }
      m = /^\W*([A-Z][^\n]{5,70}?)\s+brief\W*$/im.exec(noUrl(t)); if (m && !/\b(new|hey|hi|sharing)\b/i.test(m[1])) return trim(m[1]);
      m = /for (?:the )?campaign\s*:\s*([^\n]+)/i.exec(t); if (m) return trim(m[1]);
      m = /#(\w{4,})/.exec(noUrl(t)); if (m) return m[1].replace(/([a-z])(?=[A-Z])/g, '$1 ');
      var acc = null, re = /instagram\.com\/([\w.]+)\/?(?=[\s|>]|$)/g;
      while ((m = re.exec(t))) if (!/^(p|reel|reels|stories)$/.test(m[1]) && !ours(m[1])) { acc = m[1]; break; }
      if (acc) { acc = acc.split('.')[0]; return acc.charAt(0).toUpperCase() + acc.slice(1).toLowerCase(); }
      var f = th.filter(function (x) { return x.who === q.who && /brief/i.test(x.file) && !/^\W*premium handles brief\W*$/i.test(x.file); })[0];
      return f ? f.file.split(',')[0].replace(/\.(pdf|docx?)$|\(\d\)/gi, '').trim() : '';
    }
    function quote(x) { var t = clean(x.text.replace(/:[a-z_\-]+(?:::[a-z\-0-9]+)?:/g, '')).replace(/\s+/g, ' ').replace(/^[ .@]+|[ .@]+$/g, ''); return first(x.who) + ': "' + (t.length > 118 ? t.slice(0, 117).replace(/\s\S*$/, '') + '…' : t) + '"'; }
    var A1 = /\bgtg\b|good to go|\bgo live\b|take (this|it) live|\bapproved\b/i, NOSLOT = /not possible|no slots?\b|too many|can.?t guarantee|slot issue|nopes/i;
    var STILL = /cancelled right|still active|is (it|this) cancelled/i, FWD = /shar(ing|ed) (it )?ahead|awaiting feedback|getting back|^checking|^sharing/i, REFUSE = /won.?t work|not relevant|can.?t take this/i;
    function whyPending(q, th) {
      var st = '';
      th.forEach(function (x) {
        if (x.t <= q.t || bot(x.who)) return;
        var pg = team(x.who), t = clean(x.text), d = day(x.t), file = !!x.file || /slack\.com\/files|\bF0[A-Z0-9]{8,}/.test(x.text);
        if (STILL.test(t)) st = first(x.who) + ' asked on ' + d + ' if it is still on, no reply yet';
        else if (pg && /\bon hold\b/i.test(t)) st = first(x.who) + ' (page team) wrote it is on hold on ' + d + ', requester has not confirmed';
        else if (pg && NOSLOT.test(t)) st = (/^Approved/.test(st) ? 'Approved, but no slot' : 'No slot') + ' on ' + d;
        else if (pg && file) st = 'Draft shared on ' + d + ', waiting for approval';
        else if (!pg && A1.test(t)) st = 'Approved on ' + d + ', not posted yet';
        else if (!pg && /^Draft/.test(st) && FWD.test(t)) st = 'Draft is with the client since ' + d;
        else if (!pg && /^Draft/.test(st) && t.length > 12 && !CHASER.test(t)) st = 'Changes asked on ' + d + ', new draft pending';
      });
      return st || 'No reply from the page team yet';
    }
    function notes(q) {
      if (q.fromPortal === 'insight-only') { var d = new Date((q.asked.t + 19800) * 1000), z = function (x) { return ('0' + x).slice(-2); }; return 'Added from the insight request of ' + first(q.asked.who) + ' (' + z(d.getUTCDate()) + '-' + z(d.getUTCMonth() + 1) + '); no request found on Slack or WhatsApp'; }
      var a = [], th = byth[q.th].filter(function (x) { return x.t >= q.t && !(q.until && x.t >= q.until); });
      if (q.fromPortal === 'only') a.push('Link found on portal, not on Slack'); else if (q.fromPortal === 'insight') a.push('Link found on portal; on Slack only in the insight request');
      if (q.status === 'Pending') a.push(whyPending(q, th));
      else if (q.status !== 'Live') {
        var mv = th.filter(function (x) { return !team(x.who) && MOVED.test(x.text); }).pop(), later = mv && th.some(function (x) { return x.t > mv.t && !team(x.who) && STATUS.some(function (s) { return s[0].test(x.text); }); });
        if (q.status === 'Cancelled' && mv && !later) {
          var to = /\breplace\b.*?\bwith\s+@?([\w.]+(?: [A-Z][\w.]*)?)/i.exec(mv.text); a.push(to ? 'Page changed: shifted to ' + to[1] : 'Page changed');
          var no = th.filter(function (x) { return team(x.who) && REFUSE.test(x.text); })[0]; if (no) a.push(quote(no));
        } else {
          var hit = th.filter(function (x) { return !team(x.who) && STATUS.some(function (s) { return s[1] === q.status && s[0].test(x.text); }); }).pop();
          if (hit) {
            var rest = clean(hit.text); STATUS.forEach(function (s) { rest = rest.replace(s[0], ' '); }); rest = rest.replace(/\b(please|pls|live|this|it)\b/gi, ' ');
            var nx = th[th.indexOf(hit) + 1]; if (!(nx && nx.who === hit.who && nx.t - hit.t <= GAP && clean(nx.text).length > 8)) nx = null;
            a.push((rest.match(/\w{3,}/g) || []).length >= 2 ? quote(hit) : nx ? quote(nx) : first(hit.who) + ' asked to stop it on ' + day(hit.t) + ', no reason given');
          }
        }
      }
      if (q.old) a.push('Reposted: old link ' + q.old.map(function (l) { return l.code; }).join(', '));
      if (q.notes.indexOf('second post in the same thread') >= 0) a.push('Second post from the same thread');
      if (q.notes.indexOf('extra story ask in thread') >= 0) a.push('Story asked inside the thread');
      if (q.notes.indexOf('link in the next thread of the same person') >= 0) a.push("Link was posted under a later message, not in the request's thread");
      if (q.notes.indexOf('link as a new message') >= 0) a.push("Link was posted as a new message, not in the request's thread");
      if (q.links.length && !q.fromPortal && q.last - q.t > 5 * DAY) a.push('Link came ' + Math.floor((q.last - q.t) / DAY) + ' days after the request');
      return a.join('; ');
    }
    var usedKey = {};
    R.sort(function (a, b) { return a.t - b.t || a.id - b.id; }).forEach(function (q) {
      if (q.links.length && q.links[0].kind !== 'story') q.story = false;         // the live link decides: a post is no story
      var l = q.links[0] || null, b = batchOf[q.th] || [], io = q.fromPortal === 'insight-only', th = byth[q.th] || [], thr = th.filter(function (x) { return x.reply; });
      if (l && names[l.code]) q.name = names[l.code];
      var own = q.m && !q.m.reply, texts = own && b.length ? b.map(function (x) { return x.text; }) : [q.full];
      var ctxt = own ? texts.concat(thr.map(function (x) { return x.text; })) : texts, files = [];
      (own ? b.concat(thr) : [q.m]).forEach(function (x) { if (x && x.file) x.file.split(/,\s*/).forEach(function (f) { files.push(f); }); });
      var key = io ? chan + '|insight' + l.code : String(q.m.r[0]); while (usedKey[key]) key += '|' + (usedKey[key.split('|').slice(0, 2).join('|')]++);
      usedKey[key] = 1;
      var why = [io ? 'link only in an insight request' : q.m.reply ? 'asked in a thread' : b.length > 1 ? b.length + ' messages in one batch' : q.asset ? 'asset shared' : 'brief / ask words'];
      if (l) why.push(q.how === 'Same thread' ? 'live link in thread' : q.how === 'Portal name' ? 'link taken from the portal card' : io ? '' : (q.notes.indexOf('link as a new message') >= 0 ? 'live link posted as a new message' : 'live link under a later message of the same person') + (q.doubt ? ' (not certain – Claude to check)' : ''));
      else why.push(q.status === 'Pending' ? 'no live link yet' : q.status.toLowerCase());
      if (q.maybe) why.push('maybe live: ' + q.maybe + ' is in ' + first(q.who) + "'s insight request – Claude to check");
      if (q.away) why.push('page named in another page\'s thread');
      ctx.out.push({
        requestTs: io ? l.t : q.t, request: io ? '' : H.fmt(q.t), post: l ? H.fmt(l.t) : '', page: q.page, campaign: q.name || 'Not named',
        deliverable: H.deliverable(q.story ? 'story' : '', ctxt, l, files), live: l ? urlOf(l) : '', status: q.status, from: q.who, slack: H.slackLink(opts.workspace, q.m.r) + (q.m.reply ? '?thread_ts=' + String(q.m.r[9]).replace(/^'/, '') + '&cid=' + chan : ''),
        key: key, why: why.filter(Boolean).join('; '), sure: l ? !q.doubt : !q.maybe && !q.away && (q.asset || q.full.length > 250 || q.status !== 'Pending'), matchedBy: l ? q.how : 'No link yet', notes: notes(q), old: (q.old || []).map(urlOf).join('\n'),
        msgs: io ? [] : (own ? b : [q.m]).map(function (x) { return String(x.r[0]); }), sourceHint: io ? 'Portal' : q.fromPortal ? 'Portal + Slack' : '', text: texts.join('\n').slice(0, 1500), files: files.join(', '),
        thread: thr.slice(0, 25).map(function (x) { return x.who + ': ' + x.text.slice(0, 200); }).join('\n'),
      });
    });
    // links with no request found: their own row, then the caption check / OCR / Claude look for the request
    L.forEach(function (l) {
      if (l.req) return;
      var pg = l.page || (isFim ? l.m.page : home);
      ctx.out.push({ requestTs: l.t, request: '', post: H.fmt(l.t), page: pg, campaign: names[l.code] || 'Not named', deliverable: H.deliverable(l.kind === 'story' ? 'story' : '', [], l, []), live: urlOf(l), status: 'Live', from: '',
        slack: H.slackLink(opts.workspace, l.m.r), key: String(l.m.r[0]) + '|live' + l.code, why: 'live link posted by ' + l.by + '; no request it surely belongs to' + (l.maybe && l.maybe.length ? ' (possible: ' + l.maybe.map(function (q) { return H.fmt(q.t) + ' ' + q.who; }).join(' / ') + ')' : ''), sure: false, matchedBy: 'No request found', notes: 'No request found for this link yet', old: '', text: l.m.text.slice(0, 500), thread: '', files: '' });
    });
  }
  return { build: build, links: links, liveTime: liveTime };
})();
