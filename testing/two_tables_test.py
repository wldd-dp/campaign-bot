import json,re,collections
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
DEC0=1796063400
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
INSIGHT=re.compile(r'insight|creator\.wldd\.in',re.I)
# rulebook "these are requests" + tracker words
ASK=re.compile(r"take (this|it|these)? ?live|take live|go live|kar dena live|live (le ?jaana|lejaana|kardo|krdo|kar do)|ye kar dena|schedule kar dena|possible to post|post this|please post|pls post|put this on story|on story|as a story|story also|reshare|meme dump|new brief|\bbrief\b|\bslot\b|isko bhi|please take|pls take|as reel|post (this|it) as|mandates?|how we can cover|make a post|cut this",re.I)
BRIEF=re.compile(r'content direction|about the campaign|do.?s\b|don.?ts\b|mandatory|objective|narrative|key direction|campaign\s*[:\-–]|brand\s*[-:]',re.I)
STORY=re.compile(r'\bstor(y|ies)\b',re.I)
CHASER=re.compile(r'(any )?updates?\b|is (this|it) (done|live)|live link\??|did this go live|is it live',re.I)
EDIT=re.compile(r'slide \d|slide pe|first slide|aage laao|last slide|caption|tag |hashtags?|approved|gtg|good to go|option \d|works\b|spelling',re.I)
STATUS=[(re.compile(r"\bdrop (it|this)\b|lets drop|let's drop|\bcancel(led)?\b(?!.*\?)|not needed|other direction",re.I),'Cancelled'),
        (re.compile(r'\breplace\b.*\bwith\b',re.I),'Cancelled (moved to another page)'),
        (re.compile(r'\bpause\b|\bon hold\b|please hold|pls hold|skip for now',re.I),'On hold'),
        (re.compile(r'client (has )?reject',re.I),'Rejected by client')]
def clean(t): return re.sub(r'@[A-Z][\w.]*( [A-Z][\w.]*)?|https?://\S+',' ',t).strip()
def asset(r): return bool(r[8]) or bool(re.search(r'drive\.google|docs\.google|\.pdf',r[5]))
def asky(r):
    t=r[5]
    if r[4] in PAGE_TEAM or r[4] in LINK_POSTERS and r[4]!='Pradheeksha Boopathy' or r[4] in BOTS: return False
    if INSIGHT.search(t): return False
    c=clean(t)
    long_brief=len(c)>250 and bool(BRIEF.search(t))
    if CHASER.search(c) and not asset(r) and not long_brief and len(c)<80: return False
    if r[10]=='Yes' and EDIT.search(c) and not STORY.search(c): return False      # approval / edit of the thread's request
    return bool(ASK.search(t)) or long_brief or (asset(r) and r[10]!='Yes' and '@Shivalika' in t)
dec=[r for r in rows if r[14]>=DEC0]
byth=collections.defaultdict(list)
for r in rows: byth[r[15]].append(r)
L=[];seen=set()
for r in dec:
    if r[4] not in LINK_POSTERS: continue
    for kind,code in links(r[5]):
        if code not in seen: seen.add(code); L.append(dict(code=code,kind=kind,t=r[14],when=r[1],thread=r[15]))
R=[]
def new(r,**k):
    q=dict(id=len(R)+1,t=r[14],when=r[1],who=r[4],text=clean(r[5])[:60],thread=r[15],story=bool(STORY.search(r[5])),page='theindianmemes',asset=asset(r),links=[],notes=[]); q.update(k); q.setdefault('group',q['id']); R.append(q); return q
byreq=collections.defaultdict(list)
main=[r for r in dec if r[10]!='Yes']
twin={}
for i,r in enumerate(main):
    for j in (i-1,i+1):
        if 0<=j<len(main) and main[j][4]==r[4] and abs(main[j][14]-r[14])<=600: twin[r[15]]=main[j][15]
for r in dec:
    if not asky(r): continue
    th=r[15]; ex=byreq[th]
    if r[10]=='Yes' and not ex and th in twin and byreq[twin[th]]: ex=byreq[th]=byreq[twin[th]]
    if r[10]=='Yes' and ex:
        base=ex[0]
        named=[PAGES[w] for w in re.findall(r'[a-z.]+',r[5].lower()) if w in PAGES and PAGES[w]!=base['page']]
        if STORY.search(r[5]) and not any(x['story'] for x in ex): ex.append(new(r,story=True,group=base['group'],notes=['extra story ask in thread']))
        for p in dict.fromkeys(named):
            if not any(x['page']==p for x in ex): ex.append(new(r,page=p,group=base['group'],notes=['page named in thread']))
        continue
    q=new(r); ex.append(q)
    if r[10]=='Yes': q['notes'].append('ask in a reply (thread started without a request)')
# same person, neighbouring main messages: one has the ask, the other the asset/brief → one request (rulebook: same message)
main=[r for r in dec if r[10]!='Yes']
pos={r[14]:i for i,r in enumerate(main)}
for q in list(R):
    if q.get('dead') or q['t'] not in pos: continue
    i=pos[q['t']]
    for j in (i-1,i+1):
        if not 0<=j<len(main): continue
        r=main[j]
        if r[4]!=q['who'] or abs(r[14]-q['t'])>600: continue          # tracker: same person within 10 min
        o=[x for x in R if not x.get('dead') and x['t']==r[14]]
        keep=max([q]+o,key=lambda x:len(byth[x['thread']]))
        for x in [q]+o:
            if x is not keep: x['dead']=True; keep['notes'].append('joined with '+x['when'])
        if not o: keep['notes'].append('joined with '+r[1]); keep['thread']=max([q['thread'],r[15]],key=lambda t:len(byth[t]))
R=[q for q in R if not q.get('dead')]
# rulebook follow-up: same person, later short "please take it live" (+asset, no new brief) within 20 days after an announcement with no asset & no link → same request
for q in sorted(R,key=lambda q:q['t']):
    if q.get('dead'): continue
    for a in R:
        if a is q or a.get('dead') or a['who']!=q['who'] or not (0<q['t']-a['t']<=20*86400): continue
        if a['asset'] or byth[a['thread']] and any(links(x[5]) for x in byth[a['thread']] if x[4] in LINK_POSTERS): continue
        if len(q['text'])<60 and not BRIEF.search(q['text']) and not q['story'] and not links(q['text']):
            q['dead']=True; a['followup']=q; a['notes'].append('follow-up '+q['when']+' belongs to it'); break
R=[q for q in R if not q.get('dead')]
# MATCH (new simple logic)
for l in L:
    th=[l['thread']]+([R_.get('followup',{}).get('thread') for R_ in R if R_.get('followup') and R_['followup']['thread']==l['thread']])
    cand=[q for q in R if (q['thread']==l['thread'] or (q.get('followup') and q['followup']['thread']==l['thread'])) and q['t']<=l['t']+1 and q['page']=='theindianmemes']
    cand=[q for q in cand if q['story']==(l['kind']=='story') or not any(x['story']==(l['kind']=='story') for x in cand)]
    if not cand: l['req']=None; continue
    want=[q for q in cand if q['story']==(l['kind']=='story') and not q['links']]
    if l['kind']=='story' and not want:
        q=dict(cand[0]); q.update(id=len(R)+1,story=True,links=[],notes=['story link, no story ask'],text='(story)'); R.append(q); pick=q
    else: pick=(want or cand)[-1]
    pick['links'].append(l['code']); l['req']=pick['id']
for q in R:
    if q['links']: q['status']='Live'; continue
    st=None
    for x in byth[q['thread']]:
        if x[14]<q['t'] or x[4] in PAGE_TEAM: continue           # only the requester's side
        hit=False
        for rx,s in STATUS:
            if rx.search(x[5]): st=s; hit=True
        if not hit and st=='On hold' and ASK.search(x[5]): st=None        # hold lifted by a new "take live"
    q['status']=st or ('Pending (its link is in that page\'s channel)' if q['page']!='theindianmemes' else 'Pending')

# ---- FIX 1: a page named inside another page's thread → look in THAT page's channel first (counted once, where asked) ----
OTHER={'sarcaxmic':json.load(open(sys.argv[2]))} if len(sys.argv)>2 else {}   # stands in for the backfilled sarcaxmic log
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
def title(q):
    first=[x for x in byth[q['thread']] if x[10]!='Yes']
    t=(first[0][5] if first else '')+'\n'+'\n'.join(x[5] for x in byth[q['thread']] if abs(x[14]-q['t'])<=600 and x[4]==q['who'])
    for line in t.split('\n'):                     # 1) a title line in capitals
        l=line.strip(' *_')
        if len(l)>8 and l.upper()==l and re.search('[A-Z]{3}',l) and 'HTTP' not in l: return l.title().replace(' Brief','')
    for rx in (r'^\W*Campaign\s*:\s*([^\n]+)',r'^\W*Brand\s*[-:]\s*([^\n]+)',r'_?Brief\s*:\s*([^_\n]+)',r'(Premium Handles Brief\s*[–-]\s*[^\n]+)'):
        m=re.search(rx,t,re.I|re.M)                # 2) "Campaign:" / "Brand -" at a line start, "Brief: X"
        if m: return m.group(1).strip(' ._')
    tags=re.findall(r'#(\w{4,})',t)                # 3) the first hashtag (#AvengersDoomsday)
    if tags: return re.sub(r'(?<=[a-z])(?=[A-Z])',' ',tags[0])
    acc=[a for a in re.findall(r'instagram\.com/([\w.]+)/?(?=[\s|>]|$)',t) if a not in ('p','reel','reels','stories','theindianmemes')]
    if acc: return acc[0].split('.')[0].title()  # 4) a brand account to tag (ofbusiness.official)
    f=[x[8] for x in byth[q['thread']] if x[8] and x[4]==q['who'] and re.search(r'brief',x[8],re.I)]
    if f: return re.sub(r'\.(pdf|docx?)$|\(\d\)','',f[0].split(',')[0],flags=re.I).strip()
    return ''
for q in R:
    nm=next((NAME[c] for c in q['links'] if c in NAME),'') or NAME.get('thread:'+q['thread'],'')
    q['name']=nm or title(q) or 'Not named'
    q['name_from']='insight request' if nm else ('brief' if q['name']!='Not named' else '')
for q in R:                                        # post + story of one group share the name
    if q['name']=='Not named':
        g=[x for x in R if x['group']==q['group'] and x['name']!='Not named']
        if g: q['name'],q['name_from']=g[0]['name'],g[0]['name_from']+', same group'
# ---- FIX 3: Paid / FOC and DMS from the Ops Assistant's question + the requester's answer ----
for q in R:
    th=byth[q['thread']]
    if not any(x[4]=='Ops Assistant' and re.search(r'Paid or FOC',x[5]) for x in th): continue
    ans=[x for x in th if x[4]==q['who'] and x[10]=='Yes' and re.search(r'\b(paid|foc)\b',x[5],re.I)]
    if ans:
        a=ans[0][5].lower(); q['paid']=('FOC' if re.search(r'\bfoc\b',a) else 'Paid')+(' · on DMS' if re.search(r'\byes\b',a) else '')
json.dump(dict(L=L,R=R),open('/tmp/two_tables_out.json','w'),default=str)
print('links',len(L),'requests',len(R))
for q in sorted(R,key=lambda q:q['t']):
    print(f"#{q['id']:>2} {q['when'][:16]:<16} {q['who'][:14]:<14} {'STORY ' if q['story'] else ''}{q['status'][:12]:<12} {','.join(q['links'])[:19]:<19} {q.get('paid',''):<14} {q['name'][:44]:<44} ({q.get('name_from','')})")
print('UNMATCHED LINKS:',[(l['code'],l['when']) for l in L if not l['req']])
