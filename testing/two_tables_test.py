import json,re,collections,time
# Two tables + matching – TEST ONLY (never run by the bot). See testing/NOTES.md.
# Usage: python3 testing/two_tables_test.py <slack_log.json> [other_channel_sample.json]
#   slack_log.json = the Google Sheets get_values result of 'Slack log'!A1:N (JSON with a "values" list)
import sys
SL=sys.argv[1]
_j=json.load(open(SL)); v=_j['values'] if 'values' in _j else json.loads(_j[0]['text'])['values']
rows=[r+['']*(14-len(r)) for r in v[1:] if r[0].startswith('C0970SVTHS9|') and '|edited|' not in r[0]]
for r in rows:
    r.append(float(r[0].split('|')[1])); r.append(r[9].lstrip("'") if r[10]=='Yes' else r[0].split('|')[1])
rows.sort(key=lambda r:r[14])
# window: --from / --to = unix seconds IST midnight (default: December 2026 onwards). Messages are read up to 20 days after --to
# (late links, follow-ups); only requests asked in the window, or whose link was posted in it, are printed.
def _opt(n,d): return float(sys.argv[sys.argv.index(n)+1]) if n in sys.argv else d
DEC0=_opt('--from',1796063400); END=_opt('--to',9e12); REPORT0=_opt('--report-from',DEC0)
LINK_POSTERS={'Shivalika Talukdar','Ritik Sahu','Pradheeksha Boopathy'}
PAGE_TEAM={'Shivalika Talukdar','Ritik Sahu','Supriya','Aryan'}          # rulebook: page team never requests / never sets status
BOTS={'Ops Assistant','Campaign Desk','Campaign Tracker'}
PAGES={'indianmemes':'theindianmemes','theindianmemes':'theindianmemes','tim':'theindianmemes','sarcaxmic':'sarcaxmic','sarcastic':'sarcastic.ind','tsi':'sarcastic.ind','fim':'freshindianmemes','freshindianmemes':'freshindianmemes','relatablegram':'_relatablegram_','indiansavagetexts':'indiansavagetexts','ist':'indiansavagetexts'}
IG=re.compile(r'instagram\.com/(?:(p|reel|reels|tv)/([\w-]+)|stories/([\w.]+)/(\d+))',re.I)
def links(t):
    o=[]
    for m in IG.finditer(t):
        o.append(('reel' if (m.group(1) or '').lower().startswith('reel') else 'post',m.group(2)) if m.group(2) else ('story',m.group(4)))
    return o
class _Insight:                                     # an insight request; the word "insight" inside a new brief does not count
    rx=re.compile(r'insight|creator\.wldd\.in',re.I); br=re.compile(r'\bnew bri?ei?f\b|content direction|key narratives?',re.I)
    def search(self,t): return None if self.br.search(t) and 'creator.wldd.in' not in t else self.rx.search(t)
INSIGHT=_Insight()
# rulebook "these are requests" + tracker words
ASK=re.compile(r"take (this|it|these)? ?live|take live|go live|kar dena live|live (le ?jaana|lejaana|kardo|krdo|kar do|kara ?do|karwa ?do|kra ?do)|ye kar dena|schedule kar dena|possible to post|post this|please post|pls post|put this on story|on (?:a |the |your |ur )?story|in (?:a |the |your )?story|as a story|upload (?:this|it)\b|repost (?:this|it|that)\b.{0,15}story|story also|reshare|meme dump|new brief|\bbrief\b|\bslot\b|isko bhi|this (?:one )?too|this also|please take|pls take|as reel|post (this|it) as|mandates?|how we can cover|make a post|cut this",re.I)
BRIEF=re.compile(r'content direction|about the campaign|do.?s\b|don.?ts\b|mandatory|objective|narrative|key direction|campaign\s*[:\-–]|brand\s*[-:]',re.I)
STORY=re.compile(r'\bstor(y|ies)\b',re.I)
CHASER=re.compile(r'(any )?updates?\b|is (this|it) (done|live)|live link\??|did this go live|is it live',re.I)
EDIT=re.compile(r'slide \d|slide pe|first slide|aage laao|last slide|caption|tag |hashtags?|approved|gtg|good to go|option \d|works\b|spelling',re.I)
STATUS=[(re.compile(r"\bdrop (it|this)\b|lets drop|let's drop|\bcancel(led)?\b(?!.*\?)|not needed|other direction",re.I),'Cancelled'),
        (re.compile(r'\breplace\b.*\bwith\b',re.I),'Cancelled (moved to another page)'),
        (re.compile(r"(?:don.?t|do not) (?:take|post)\b(?!\s+(?:(?:this|it)\s+)?(?:live\s+)?(?:after|before|till|until|at|as|with|without|in (?:any|a|the))\b)",re.I),'Cancelled'),
        (re.compile(r"\bpause\b|\bon hold\b|please hold|pls hold|skip for now",re.I),'On hold'),
        (re.compile(r'client (has )?reject',re.I),'Rejected by client')]
def clean(t): return re.sub(r'@[A-Z][\w.]*( [A-Z][\w.]*)?|https?://\S+',' ',t).strip()
def asset(r): return bool(r[8]) or bool(re.search(r'drive\.google|docs\.google|\.pdf',r[5]))
DONT=re.compile(r"\b(?:don.?t|do not) (?:take|post)\b[^.\n]*",re.I)                       # "dont take live after 8" is a timing note, never an ask
POINTER=re.compile(r"(?:go through|check|see|look at) (?:the|this|above) brief",re.I)                # "please go through the brief" points at a brief already sent
RESEND=re.compile(r"shared (?:this |it )?earlier|got missed|sharing (?:this |it )?again|re-?sending",re.I)
APPROVED=re.compile(r'\bgtg\b|good to go|\bapproved\b|take (?:this|it) live',re.I)
SLOT_ONLY=re.compile(r'\bslot\b',re.I)
def near_asset(r):                                 # the asset is in the same batch, or sent later in the thread
    if any(x[4]==r[4] and asset(x) for x in batch_of.get(r[15],[])): return True
    return any(x is not r and x[4]==r[4] and x[14]>=r[14] and asset(x) for x in byth[r[15]])
def asky(r):
    t=r[5]
    if r[4] in PAGE_TEAM or r[4] in LINK_POSTERS and r[4]!='Pradheeksha Boopathy' or r[4] in BOTS: return False
    if INSIGHT.search(t): return False
    if DONT.search(t) and not ASK.search(DONT.sub(' ',t)) and not asset(r): return False
    if POINTER.search(t) and not asset(r) and len(clean(t))<120: return False
    c=clean(t)
    long_brief=len(c)>250 and bool(BRIEF.search(t))
    if CHASER.search(c) and not (STORY.search(c) and ASK.search(c)) and not asset(r) and not long_brief and len(c)<80: return False
    # rulebook: a slot question is a request only WITH an asset ("slot abhi?" + asset); alone it is just a question
    if SLOT_ONLY.search(t) and not ASK.search(SLOT_ONLY.sub(' ',t)) and not asset(r) and not near_asset(r): return False
    if r[10]=='Yes' and EDIT.search(c) and not STORY.search(c): return False      # approval / edit of the thread's request
    return bool(ASK.search(t)) or long_brief or (asset(r) and r[10]!='Yes' and '@Shivalika' in t)
dec=[r for r in rows if DEC0<=r[14]<END+20*86400]
# ---- BATCHES (user, 24 Dec): the same person's consecutive messages (nobody else in between, each within 2 min of the last) are ONE
# message: one request, and all their threads are read together. Split only when they are clearly different campaigns:
#   two messages that each got their own live link, or two messages that are each a full ask on their own (a long brief, or asset + ask).
GAP=120                                            # user, 24 Dec: 10 min is far too long; real gaps are mostly seconds (Mohit 23 Oct: 77 s)
def tagonly(r): return not clean(r[5]) and not asset(r)
def full(r):
    t=r[5]; c=clean(t)
    return (len(c)>250 and bool(BRIEF.search(t))) or (asset(r) and bool(ASK.search(t)))
_rep=collections.defaultdict(list)
for r in rows:
    if r[10]=='Yes': _rep[r[15]].append(r)
def own_link(r): return any(links(x[5]) for x in _rep[r[0].split('|')[1]] if x[4] in LINK_POSTERS)
runs=[]
for r in [r for r in rows if r[10]!='Yes']:
    p=runs[-1][-1] if runs else None
    ins=lambda x: bool(INSIGHT.search(x[5]))
    if p and p[4]==r[4] and r[14]-p[14]<=GAP and not ins(r) and (not any(ins(x) for x in runs[-1]) or tagonly(r)): runs[-1].append(r)
    else: runs.append([r])
batches=[]
for run in runs:
    cur=[run[0]]; first_owner=own_link(run[0])
    for i,r in enumerate(run[1:],1):
        split=False
        if any(own_link(x) for x in cur) and any(own_link(x) for x in run[i:]):       # two links = two campaigns
            split=own_link(r) if first_owner else True
        elif full(r) and any(full(x) for x in cur): split=True
        if split: batches.append(cur); cur=[r]
        else: cur.append(r)
    batches.append(cur)
canon={}
for b in batches:
    for r in b: canon[r[0].split('|')[1]]=b[0][0].split('|')[1]
for r in rows: r[15]=canon.get(r[15],r[15])
batch_of={b[0][0].split('|')[1]:b for b in batches}
byth=collections.defaultdict(list)
for r in rows: byth[r[15]].append(r)
L=[];seen=set()
for r in dec:
    if r[4] not in LINK_POSTERS: continue
    for kind,code in links(r[5]):
        if code not in seen: seen.add(code); L.append(dict(code=code,kind=kind,t=r[14],when=r[1],thread=r[15]))
R=[]
NEWBRIEF=re.compile(r'\bnew bri?ei?f\b|docs\.google',re.I)
def urls(t): return set(re.findall(r'(?:folders|d)/([\w-]{20,})',t))
# in a long brief "the emotional story of a father" is no story post: there the word counts only as a deliverable
STORYPOST=re.compile(r'\b(?:on|as|in|to) (?:a |the |your |ur |insta(?:gram)? |ig )*stor(?:y|ies)\b|\bstor(?:y|ies) (?:also|too|bhi|pe|par)\b|\b(?:1|2|one|two|ig|insta(?:gram)?) stor(?:y|ies)\b|(?:reel|post|static|carousel) ?(?:\+|&|and) ?stor(?:y|ies)\b',re.I)
def is_story(t): return bool((STORYPOST if len(clean(t))>250 else STORY).search(t))
def new(r,**k):
    q=dict(id=len(R)+1,t=r[14],when=r[1],who=r[4],text=clean(r[5])[:60],full=r[5],thread=r[15],story=is_story(r[5]),page='theindianmemes',asset=asset(r),links=[],notes=[]); q.update(k); q.setdefault('group',q['id']); R.append(q); return q
byreq=collections.defaultdict(list)
# STOPPED, THEN ASKED AGAIN = TWO ROWS (user, 24 Dec): in a new message (Neha 21/25 Nov) or in the same thread (Rahul 23/24 Oct, Gowardhan Ghee),
# same caption or not. The stopped ask is finished: Cancelled, takes no link, nothing later joins it.
def stopped(a,t):
    m=[x for x in byth[a['thread']] if a['t']<x[14]<min(t,a.get('until',t)) and x[4] not in PAGE_TEAM and x[4] not in BOTS and any(rx.search(x[5]) for rx,s in STATUS if s=='Cancelled')]
    return bool(m) and not any(links(x[5]) for x in byth[a['thread']] if x[4] in LINK_POSTERS and a['t']<x[14]<m[0][14])
PROMISE=re.compile(r"\b(?:bhej(?:ta|ti|unga|ungi|dunga|dungi)|will (?:send|share)|(?:i.?ll|let me) (?:send|share))\b",re.I)      # "updated brief bhejta hu" = the new ask is still to come
def brief(r): return r[4] not in PAGE_TEAM and r[4] not in BOTS and not INSIGHT.search(r[5]) and len(clean(r[5]))>250 and bool(BRIEF.search(r[5]) or ASK.search(r[5]))
main=[r for r in dec if r[10]!='Yes']
for r in dec:
    th=r[15]; ex=byreq[th]
    open_=[x for x in ex if not x.get('until')]
    again=[x for x in open_ if x['who']==r[4] and stopped(x,r[14])] if r[10]=='Yes' else []
    if again and (brief(r) or asky(r) and not (PROMISE.search(r[5]) and not asset(r))):
        for x in again: x['until']=r[14]
        ex.append(new(r,notes=['asked again after it was stopped'])); continue
    if not asky(r): continue
    if ex:
        base=ex[0]
        named=[PAGES[w] for w in re.findall(r'[a-z.]+',r[5].lower()) if w in PAGES and PAGES[w]!=base['page']]
        n_story=sum(x['story'] for x in ex); n_live=sum(1 for x in byth[th] if x[4] in LINK_POSTERS and x[14]<r[14] for kk,_ in links(x[5]) if kk=='story')
        if STORY.search(r[5]) and n_story<=n_live: ex.append(new(r,story=True,group=base['group'],notes=['extra story ask in thread']))
        for p in dict.fromkeys(named):
            if not any(x['page']==p for x in ex): ex.append(new(r,page=p,group=base['group'],notes=['page named in thread']))
        continue
    if r[10]=='Yes' and not STORY.search(r[5]) and not asset(r) and not NEWBRIEF.search(r[5]) and len(clean(r[5]))<80 and byth[th][0][4]==r[4] and byth[th][0][10]!='Yes' and not INSIGHT.search(byth[th][0][5]):
        op=[a for a in R if a['who']==r[4] and not a['story'] and 0<r[14]-a['t']<=3*86400 and not stopped(a,r[14]) and not any(links(x[5]) for x in byth[a['thread']] if x[4] in LINK_POSTERS and x[14]<r[14])]
        if len(op)==1 and not op[0].get('followup'): op[0]['followup']=dict(thread=th,when=r[1]); op[0]['notes'].append('asked again '+r[1]); ex.append(op[0]); continue
    q=new(r); ex.append(q)
    if r[10]!='Yes':
        b=[x for x in batch_of[th] if not tagonly(x)] or [r]
        q['t'],q['when']=b[0][14],b[0][1]                        # time = the first real message of the batch
        q['asset']=any(asset(x) for x in b); q['full']='\n'.join(x[5] for x in b); q['text']=' '.join(clean(x[5]) for x in b)[:60]
        if len(b)>1: q['notes'].append(f'{len(b)} messages in one batch')
    if r[10]=='Yes': q['notes'].append('ask in a reply (thread started without a request)')
main=[r for r in dec if r[10]!='Yes']
def closed(a,t):                                    # a request whose link was already posted before time t is finished: nothing later joins it
    return any(links(x[5]) for x in byth[a['thread']] if x[4] in LINK_POSTERS and x[14]<t)
STOPB=set('brief content campaign context direction reel story post live take please share page pages meme memes today tomorrow caption relevant hashtags with this that from indian theindianmemes'.split())
def brand(t): return {w.lower() for w in re.findall(r'[A-Z][a-z]{3,}',re.sub(r'https?://\S+|@\w+( [A-Z]\w+)?',' ',t))}-STOPB
for q in sorted(R,key=lambda q:q['t']):
    if q['story'] or NEWBRIEF.search(re.sub(r'docs\.google','',q['full'])) or BRIEF.search(q['full']): continue
    for a in R:
        if a is q or a.get('dead') or a.get('followup') or a['who']!=q['who'] or a['story'] or not 0<q['t']-a['t']<=5*86400 or not (len(a['full'])>250 and BRIEF.search(a['full'])) or closed(a,q['t']) or stopped(a,q['t']): continue
        if any(APPROVED.search(x[5]) for x in byth[a['thread']] if x[4]==a['who'] and a['t']<x[14]<q['t']): continue      # the brief already has its own approved draft
        if len(brand(a['full'])&brand(q['full']))>=2: q['dead']=True; a['followup']=q; a['notes'].append('asset for this brief came '+q['when']); break
R=[q for q in R if not q.get('dead')]
# the same drive / doc link sent again by the same person with "shared earlier / got missed" and no new brief = the same request
for q in sorted(R,key=lambda q:q['t']):
    b=' '.join(x[5] for x in batch_of.get(q['thread'],[])) or q['full']
    if not RESEND.search(b) or NEWBRIEF.search(re.sub(r'docs\.google','',b)): continue
    for a in R:
        if a is q or a.get('dead') or a['who']!=q['who'] or not 0<q['t']-a['t']<=20*86400 or stopped(a,q['t']): continue
        if urls(b)&urls(' '.join(x[5] for x in batch_of.get(a['thread'],[]))): q['dead']=True; a['notes'].append('sent again '+q['when']); break
R=[q for q in R if not q.get('dead')]
# rulebook follow-up: same person, later short "please take it live" (+asset, no new brief) within 20 days after an announcement with no asset & no link → same request
for q in sorted(R,key=lambda q:q['t']):
    if q.get('dead'): continue
    for a in R:
        if a is q or a.get('dead') or a['who']!=q['who'] or not (0<q['t']-a['t']<=20*86400): continue
        if a['asset'] or any(asset(x) for x in byth[a['thread']] if x[4]==a['who'] and x[14]<q['t']) or closed(a,q['t']) or stopped(a,q['t']): continue
        if not NEWBRIEF.search(q['full']) and len(q['text'])<60 and not BRIEF.search(q['text']) and not q['story'] and not links(q['text']):
            q['dead']=True; a['followup']=q; a['notes'].append('follow-up '+q['when']+' belongs to it'); break
R=[q for q in R if not q.get('dead')]
# MATCH (new simple logic)
REPOST=re.compile(r'revised|re-?post|re-?upload|taken? (this |it )?down|delete',re.I)
AGAIN=re.compile(r'\b(need|make|one more|ek aur|another post)\b',re.I)
for l in sorted(L,key=lambda l:l['t']):
    th=[l['thread']]+([R_.get('followup',{}).get('thread') for R_ in R if R_.get('followup') and R_['followup']['thread']==l['thread']])
    cand=[q for q in R if (q['thread']==l['thread'] or (q.get('followup') and q['followup']['thread']==l['thread'])) and q['t']<=l['t']+1 and not q.get('until') and q['page']=='theindianmemes']
    cand=[q for q in cand if q['story']==(l['kind']=='story') or not any(x['story']==(l['kind']=='story') for x in cand)]
    if not cand and l['kind']!='story':
        root=[x for x in byth[l['thread']] if x[10]!='Yes']
        op=[q for q in R if root and q['who']==root[0][4] and not q['links'] and not q['story'] and not q.get('until') and q['page']=='theindianmemes' and 0<l['t']-q['t']<=20*86400
            and not any(links(x[5]) for x in byth[q['thread']] if x[4] in LINK_POSTERS)]
        if len(op)==1:
            cand=op
            if l['t']-op[0]['t']>86400: op[0]['check']='link is from another thread and over a day later – brand check needed'
            op[0]['notes'].append('link in the next thread of the same person')
    if not cand: l['req']=None; continue
    want=[q for q in cand if q['story']==(l['kind']=='story') and not q['links']]
    if l['kind']=='story' and not want:
        q=dict(cand[0]); q.update(id=len(R)+1,story=True,links=[],notes=['story link, no story ask'],text='(story)'); R.append(q); pick=q
    else: pick=(want or cand)[-1]
    # one live link = one row: a second post in the same thread is its own row (unless the first was taken down / revised and posted again)
    if pick['links']:
        since=[x for x in byth[pick['thread']] if pick['_last']<x[14]<=l['t']]
        if any(REPOST.search(x[5]) for x in since): pick.setdefault('old',[]).extend(pick['links']); pick['links']=[]
        else:
            ask=next((x for x in since if x[4]==pick['who'] and AGAIN.search(x[5])),None)
            q=dict(pick); q.update(id=max(x['id'] for x in R)+1,links=[],notes=['second post in the same thread'])
            if ask: q.update(t=ask[14],when=ask[1],text=clean(ask[5])[:60])
            R.append(q); pick=q
    pick['links'].append(l['code']); pick['_last']=l['t']; l['req']=pick['id']
for q in R:
    if q['links']: q['status']='Live'; continue
    st=None
    for x in byth[q['thread']]:
        if x[14]<q['t'] or x[14]>=q.get('until',9e12) or x[4] in PAGE_TEAM: continue           # only the requester's side
        hit=False
        for rx,s in STATUS:
            if rx.search(x[5]): st=s; hit=True
        if not hit and st=='On hold' and ASK.search(x[5]): st=None        # hold lifted by a new "take live"
    q['status']=st or ('Pending (its link is in that page\'s channel)' if q['page']!='theindianmemes' else 'Pending')

# ---- FIX 1: a page named inside another page's thread → look in THAT page's channel first (counted once, where asked) ----
OTHER={'sarcaxmic':json.load(open(sys.argv[2]))} if len(sys.argv)>2 and not sys.argv[2].startswith('--') else {}   # stands in for the backfilled sarcaxmic log
STOP=set('the a an and of for to in on is it this that new brief hey please pls take live with can we your our'.split())
def words(t): return {w for w in re.findall(r'[a-z]{4,}',t.lower()) if w not in STOP}
for q in R:
    if q['page']=='theindianmemes': continue
    base=[x for x in R if x['group']==q['group'] and x['page']=='theindianmemes'][0]
    btext=' '.join(x[5] for x in byth[base['thread']] if x[10]!='Yes')
    log=OTHER.get(q['page'])
    if log is None: q['status']='CHECK '+q['page']+' channel (not backfilled)'; q['drop']=True; continue
    hit=[m for m in log if abs(m['t']-base['t'])<=3*86400 and len(words(m['text'])&words(btext))>=2]
    if hit: q['drop']=True; q['notes'].append('asked in '+q['page']+' channel by '+hit[0]['who']+' → counted there, no row here')
R=[q for q in R if not q.get('drop')]
# ---- FIX 2: campaign name: insight request with the same link → brief title / "Campaign:" / "Brand -" line / brief file name ----
NAME={}
for r in rows:
    m=re.search(r'Campaign name\s*[-–:]\s*([^\n/]+?)\s*(?:[-–]\s*https?://|\n|/\s|Post link|$)',r[5])
    if m and INSIGHT.search(r[5]):
        nm=re.sub(r'@[A-Z][\w.]*( [A-Z][\w.]*)?','',m.group(1)).strip(' -–')
        for kind,code in links(r[5]): NAME.setdefault(code,nm)
        NAME.setdefault('thread:'+r[15],nm)          # a request inside an insight thread takes that campaign
NOURL=lambda t: re.sub(r'https?://\S+',' ',t)
def title(q):
    first=[x for x in byth[q['thread']] if x[10]!='Yes']
    t='\n'.join(x[5] for x in first)+'\n'+'\n'.join(x[5] for x in byth[q['thread']] if abs(x[14]-q['t'])<=600 and x[4]==q['who'])
    for line in t.split('\n'):                     # 1) a title line in capitals
        l=line.strip(' *_')
        if len(l)>8 and l.upper()==l and re.search('[A-Z]{3}',l) and 'HTTP' not in l: return l.title().replace(' Brief','')
    for rx in (r'^\W*Campaign\s*:\s*([^\n]+)',r'^\W*Brand\s*[-:]\s*([^\n]+)',r'_?Brief\s*:\s*([^_\n]+)',r'(Premium Handles Brief\s*[–-]\s*[^\n]+)'):
        m=re.search(rx,t,re.I|re.M)                # 2) "Campaign:" / "Brand -" at a line start, "Brief: X"
        if m and not re.fullmatch(r'premium handles brief',m.group(1).strip(' ._*'),re.I): return m.group(1).strip(' ._*')
    m=re.search(r'^\W*([A-Z][^\n]{5,70}?)\s+brief\W*$',NOURL(t),re.I|re.M)   # "Sprite – Truth & Spice | Episode 6 brief"
    if m and not re.search(r'\b(new|hey|hi|sharing)\b',m.group(1),re.I): return m.group(1).strip(' *_')
    m=re.search(r'for (?:the )?campaign\s*:\s*([^\n]+)',t,re.I)
    if m: return m.group(1).strip(' *_.')
    tags=re.findall(r'#(\w{4,})',NOURL(t))                # 3) the first hashtag (#AvengersDoomsday)
    if tags: return re.sub(r'(?<=[a-z])(?=[A-Z])',' ',tags[0])
    acc=[a for a in re.findall(r'instagram\.com/([\w.]+)/?(?=[\s|>]|$)',t) if a not in ('p','reel','reels','stories','theindianmemes')]
    if acc: return acc[0].split('.')[0].title()  # 4) a brand account to tag (ofbusiness.official)
    f=[x[8] for x in byth[q['thread']] if x[8] and x[4]==q['who'] and re.search(r'brief',x[8],re.I)]
    f=[x for x in f if not re.fullmatch(r'\W*premium handles brief\W*',x,re.I)]        # a generic file name is not a campaign name
    if f: return re.sub(r'\.(pdf|docx?)$|\(\d\)','',f[0].split(',')[0],flags=re.I).strip()
    return ''
for q in R:
    nm=next((NAME[c] for c in q['links'] if c in NAME),'') or (next((NAME[c] for _,c in links(q['full']) if c in NAME),'') if q['story'] else '') or NAME.get('thread:'+q['thread'],'')
    q['name']=nm or title(q) or 'Not named'
    q['name_from']='insight request' if nm else ('brief' if q['name']!='Not named' else '')
for q in R:                                        # post + story of one group share the name
    if q['name']=='Not named':
        g=[x for x in R if x['group']==q['group'] and x['name']!='Not named']
        if g: q['name'],q['name_from']=g[0]['name'],g[0]['name_from']+', same group'
_lt={l['code']:l['t'] for l in L}
R=[q for q in R if REPORT0<=q['t']<END or any(REPORT0<=_lt.get(c,0)<END for c in q['links'])]
L=[l for l in L if REPORT0<=l['t']<END]
_A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
def posted(c):
    n=0
    for x in c: n=n*64+_A.index(x)
    return ((n>>23)+1314220021721)/1000
_used={l['code'] for l in L}
# ---- PORTAL (user, 24 Dec): cards from the dashboard sheet's rows (--portal <Requests tab json>, read only). A request with no link in Slack takes
# the portal card's link when it is the same page, live within 20 days after the ask, and either the brand words match or the requester's own
# insight request has that same link. Cards already matched to a WhatsApp request are left out.
import datetime
PORTAL=None
if '--portal' in sys.argv:
    _p=json.load(open(sys.argv[sys.argv.index('--portal')+1])); _p=_p['values'] if 'values' in _p else json.loads(_p[0]['text'])['values']; PORTAL={}
    for r in _p[1:]:
        r=r+['']*(19-len(r)); c=links(r[5])
        if r[2]=='theindianmemes' and c and (r[13] or 'Portal' in r[8]):
            t=r[1].replace('\n',' ')
            try: t=datetime.datetime.strptime(t,'%d-%m-%Y %I:%M %p').replace(tzinfo=datetime.timezone(datetime.timedelta(hours=5.5))).timestamp()
            except ValueError: t=0
            PORTAL[c[0][1]]=dict(name=r[3],t=t,wa='WhatsApp' in r[8],kind=c[0][0])
ALLDATA=set()                                      # every link in our data: any page, any month (+ WhatsApp log with --wa)
if PORTAL is not None:
    for r in _p[1:]:
        for x in r: ALLDATA|={c for _,c in links(str(x))}
if '--wa' in sys.argv: ALLDATA|={c for _,c in links(open(sys.argv[sys.argv.index('--wa')+1]).read())}
def bw(t): return {w for w in re.findall(r'[a-z0-9]{4,}',t.lower())}-{'campaign','brief','india','indian','memes','amplification','with','premium','handles','named','launch','post','marketing','music','video'}
for q in R:
    if PORTAL is None or q['status'] not in ('Pending','On hold') or q['links']: continue
    ins={code for r in rows if r[4]==q['who'] and INSIGHT.search(r[5]) for kind,code in links(r[5]) if code not in _used}
    hit=[]
    for c,k in PORTAL.items():
        if c in _used or k['wa'] or not 0<k['t']-q['t']<=20*86400 or (k['kind']=='story')!=q['story']: continue
        common=bw(q['name'])&bw(k['name'])
        if (c in ins and k['t']-q['t']<=3*86400) or len(common)>=2: hit.append((c,c in ins))
    if len(hit)==1:
        c,i=hit[0]; q['links']=[c]; q['status']='Live'; q['name']=PORTAL[c]['name']; q['name_from']='portal'; q['from_portal']='insight' if i else 'only'; _used.add(c)
for q in R:
    if q['status'] not in ('Pending','On hold') or q['story']: continue
    c={code for r in rows if r[4]==q['who'] and INSIGHT.search(r[5]) for kind,code in links(r[5]) if kind!='story' and code not in _used and 0<posted(code)-q['t']<=3*86400}
    if len(c)==1: c=c.pop(); q['check']=f"probably live: {c} ({NAME.get(c,'?')}) – link only in {q['who']}'s insight request"
# ---- INSIGHT-ONLY LINKS (user, 24 Dec): an Instagram link in a Slack insight request that is in no month's data (Slack, WhatsApp, portal, any page) =
# a campaign of its own in the month it went LIVE (time read from the link), Source Portal. Not when someone says "wrong link" there, not a highlight.
def _lt0(c): return ((int(c)>>23)+1314220021721)/1000 if c.isdigit() else posted(c)
_inlog={c for r in rows if r[4] in LINK_POSTERS for _,c in links(r[5])}
for r in rows:
    if PORTAL is None or r[4] in LINK_POSTERS or not INSIGHT.search(r[5]): continue
    if any(re.search(r'\bwrong\b.{0,12}\blink|no post submission',x[5],re.I) for x in byth[r[15]]): continue
    for kind,c in links(re.sub(r'\S*stories/highlights\S*','',r[5])):
        t=_lt0(c)
        if c in _used or c in _inlog or c in ALLDATA or not REPORT0<=t<END or not 0<r[14]-t<=60*86400: continue
        _used.add(c); w=time.strftime('%d-%m-%Y %H:%M',time.gmtime(t+19800))
        R.append(dict(id=max([x['id'] for x in R]+[0])+1,t=t,when=w,who='',text='',full='',thread='insight:'+c,story=kind=='story',page='theindianmemes',asset=False,links=[c],notes=[],group=0,
            name=NAME.get(c,'Not named'),name_from='insight request',status='Live',from_portal='insight-only',asked=(r[4],r[1])))
for q in R:
    if q['links'] and not q['links'][0].isdigit(): q['story']=False              # the live link decides: a post is no story
# ---- NOTES (user, 24 Dec): the REASON behind a row, never its status (Pending / Cancelled is already in the status column) ----
APPROVE=re.compile(r"\bgtg\b|good to go|\bgo live\b|take (this|it) live|\bapproved\b",re.I)
NOSLOT=re.compile(r"not possible|no slots?\b|too many|can.?t guarantee|slot issue|nopes",re.I)
ASKED=re.compile(r"cancelled right|still active|is (it|this) cancelled",re.I)
FORWARD=re.compile(r"shar(ing|ed) (it )?ahead|awaiting feedback|getting back|^checking|^sharing",re.I)
REFUSE=re.compile(r"won.?t work|not relevant|can.?t take this",re.I)
def day(x): d=x[1].split()[0].split('-'); return f"{int(d[0])} {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][int(d[1])-1]}"
def quote(x):
    t=re.sub(r':[a-z_\-]+(?:::[a-z\-0-9]+)?:','',clean(x[5])); t=re.sub(r'\s+',' ',t).strip(' .@')
    return f'{x[4].split()[0]}: "{t[:117].rsplit(" ",1)[0]+"…" if len(t)>118 else t}"'
def why_pending(q,th):
    st=None
    for x in th:
        if x[14]<=q['t'] or x[4] in BOTS: continue
        page=x[4] in PAGE_TEAM; t=clean(x[5]); d=day(x)
        file=bool(x[8]) or bool(re.search(r'slack\.com/files|\bF0[A-Z0-9]{8,}',x[5]))
        if ASKED.search(t): st=f"{x[4].split()[0]} asked on {d} if it is still on, no reply yet"
        elif page and re.search(r'\bon hold\b',t,re.I): st=f"{x[4].split()[0]} (page team) wrote it is on hold on {d}, requester has not confirmed"
        elif page and NOSLOT.search(t): st=f"{'Approved, but no slot' if st and st.startswith('Approved') else 'No slot'} on {d}"
        elif page and file: st=f"Draft shared on {d}, waiting for approval"
        elif not page and APPROVE.search(t): st=f"Approved on {d}, not posted yet"
        elif not page and st and st.startswith('Draft') and FORWARD.search(t): st=f"Draft is with the client since {d}"
        elif not page and st and st.startswith('Draft') and len(t)>12 and not CHASER.search(t): st=f"Changes asked on {d}, new draft pending"
    return st or 'No reply from the page team yet'
def notes(q):
    n=[]; th=[x for x in byth[q['thread']] if q['t']<=x[14]<q.get('until',9e12)]
    if q.get('from_portal')=='insight-only': return f"Added from the insight request of {q['asked'][0].split()[0]} ({int(q['asked'][1][:2])}-{q['asked'][1][3:5]}); no request found on Slack or WhatsApp"
    if q.get('from_portal')=='only': n.append('Link found on portal, not on Slack')
    elif q.get('from_portal')=='insight': n.append('Link found on portal; on Slack only in the insight request')
    if q['status']=='Pending': n.append(why_pending(q,th))
    elif q['status']!='Live':
        if 'moved to another page' in q['status']:
            m=[re.search(r'\breplace\b.*?\bwith\s+@?([\w.]+(?: [A-Z][\w.]*)?)',x[5],re.I) for x in th]; m=[x for x in m if x]
            n.append('Page changed: shifted to '+m[-1].group(1) if m else 'Page changed')
            no=[x for x in th if x[4] in PAGE_TEAM and REFUSE.search(x[5])]
            if no: n.append(quote(no[0]))
            q['status']='Cancelled'
        else:
            hit=[x for x in th if x[4] not in PAGE_TEAM and any(rx.search(x[5]) and v==q['status'] for rx,v in STATUS)]
            if hit:
                rest=clean(hit[-1][5]); 
                for rx,v in STATUS: rest=rx.sub(' ',rest)
                rest=re.sub(r'\b(please|pls|live|this|it)\b',' ',rest,flags=re.I)
                i=th.index(hit[-1]); nx=th[i+1] if i+1<len(th) and th[i+1][4]==hit[-1][4] and th[i+1][14]-hit[-1][14]<=GAP and len(clean(th[i+1][5]))>8 else None      # the reason is often the very next message
                n.append(quote(hit[-1]) if len(re.findall(r'\w{3,}',rest))>=2 else quote(nx) if nx else f"{hit[-1][4].split()[0]} asked to stop it on {day(hit[-1])}, no reason given")
    if q.get('old'): n.append('Reposted: old link '+', '.join(q['old']))
    if 'second post in the same thread' in q['notes']: n.append('Second post from the same thread')
    if 'extra story ask in thread' in q['notes']: n.append('Story asked inside the thread')
    if 'link in the next thread of the same person' in q['notes']: n.append('Link was posted under a later message, not in the request\'s thread')
    if q['links'] and not q.get('from_portal') and '_last' in q and q['_last']-q['t']>5*86400: n.append(f"Link came {int((q['_last']-q['t'])//86400)} days after the request")
    return '; '.join(n)
# ---- TYPE (user, 24 Dec): WhatsApp groups DP (all pages) and DP Pages x Meme'd = FOC. Slack: someone answers "FOC" to the Ops bot's
# "Paid or FOC?" in the request's thread = FOC; Paid or no answer = Internal. The last clear answer wins. ----
def ops_answer(t):
    t=re.sub(r'\bpaid\s+(?:or|ya)\s+foc\b|\bfoc\s+(?:or|ya)\s+paid\b',' ',t,flags=re.I)      # the question itself
    t=re.sub(r'\b(?:not|no|nahi|nhi)\s+foc\b|\bfoc\s+(?:nahi|nhi|nahin)\b',' paid ',clean(t),flags=re.I)
    foc,paid=bool(re.search(r'\bfoc\b(?!\s*\?)',t,re.I)),bool(re.search(r'\bpaid\b(?!\s*\?)',t,re.I))
    return '' if foc==paid else 'FOC' if foc else 'Paid'
def slack_type(q):
    th=sorted(byth[q['thread']],key=lambda x:x[14]); ask=[x[14] for x in th if x[4]=='Ops Assistant' and re.search(r'paid\s+or\s+foc',x[5],re.I)]
    a=[ops_answer(x[5]) for x in th if ask and x[14]>ask[0] and x[4]!='Ops Assistant']; a=[x for x in a if x]
    return 'FOC' if a and a[-1]=='FOC' else 'Internal'
for q in R:
    q['note']=notes(q); q['type']=slack_type(q)
    q['source']='Portal' if q.get('from_portal')=='insight-only' else ('Portal + Slack' if PORTAL and any(c in PORTAL for c in q['links']) else 'Slack')
json.dump(dict(L=L,R=R),open('/tmp/two_tables_out.json','w'),default=str)
print('links',len(L),'requests',len(R))
for q in sorted(R,key=lambda q:q['t']):
    print(f"#{q['id']:>2} {q['when'][:16]:<16} {q['who'][:14]:<14} {'STORY ' if q['story'] else ''}{q['status'][:12]:<12} {q['type']:<8} {','.join(q['links'])[:19]:<19} {q['name'][:44]:<44} ({q.get('name_from','')})"+('  << TO CHECK: '+q['check'] if q.get('check') and not q.get('from_portal') else '')+('  | NOTE: '+q['note'] if q.get('note') else ''))
print('UNMATCHED LINKS:',[(l['code'],l['when']) for l in L if not l['req']])
