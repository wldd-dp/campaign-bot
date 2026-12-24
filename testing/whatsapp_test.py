"""WhatsApp test (24 Dec 2026): links first, then requests, then match - the Slack rules, written for a WhatsApp group.
Input: JSON of the "Chat Export for WhatsApp" extension (it keeps which message is a reply to which).
python3 whatsapp_test.py <chat.json> --cache igcache.json [--portal dash.json] [--from 2026-12-01 --to 2026-12-31] [--skipped]"""
import json, re, sys, unicodedata, collections, datetime as D
IST = D.timezone(D.timedelta(hours=5.5)); DAY = 86400; GAP = 120; BACK = 20*DAY
OURS = ['theindianmemes','sarcastic.ind','sarcaxmic','indiansavagetexts','_relatablegram_','freshindianmemes','sarcaxmind','tandoorimemes','totalchutzpa',
        'unemployed.graduate_','indian.standup','thedopeindian','news.parody','jhalla.wallah','theinternet.club','reelyflix','the.startupjourney']
PAGES = [('freshindianmemes',r'\bfresh\s*indian\s*memes?\b|\bfim\b'),('theindianmemes',r'(?<!fresh )(?<!fresh)\b(the\s*)?indians?\s*me[mn]e?s\b|\btheindianme[mn]es\b|\btim\b'),
  ('sarcastic.ind',r'\bsarcastic[. ]?\s*ind(ian)?s?\b|\btsi\b'),('sarcaxmic',r'\bsarcaxmic\b'),('indiansavagetexts',r'\bindian\s*savage\s*texts?\b|\bist\b'),
  ('sarcaxmind',r'\bsarcaxmind\b'),('tandoorimemes',r'\btandoori'),('totalchutzpa',r'\bchutzpa\b'),('indian.standup',r'\bindian[. ]?\s*stand\s*-?up\b'),
  ('thedopeindian',r'\bdope\s*indian\b|\btdi\b'),('unemployed.graduate_',r'\bunemployed[. ]?\s*graduate'),('news.parody',r'\bnews[. ]?\s*parody'),('jhalla.wallah',r'\bjhalla'),
  ('theinternet.club',r'\binternet[. ]?\s*club'),('_relatablegram_',r'\brelat[ae]+blegram'),('reelyflix',r'\breelyflix'),('the.startupjourney',r'\bstart\s*-?up\s*journey|\btsj\b')]
# pages of the same people that are not tracked: a request only for these is not ours
OTHERS = r'\binfo?r?mance\b|\bnews?line\b|\bnewline\b|\bgrowth\s*media\b|\bsin\b|\btsv\b|\bsocial\s*village\b|\bgls\b|\bgirls[. ]?life[. ]?stories\b|\bmarketing\s*stories\b|\bnews\s*(and|&)\s*media\s*pages\b'
TEAM = {'shivalika':['theindianmemes','sarcaxmic','jhalla.wallah'],'supriya':['theindianmemes'],'aryan':['sarcaxmic','indian.standup'],'aaditya':['indiansavagetexts'],
  'kratika':['freshindianmemes','sarcaxmind','tandoorimemes','totalchutzpa'],'chanchal':['unemployed.graduate_','thedopeindian'],'priyanka':['news.parody'],'ayush':['theinternet.club'],
  'chanda':['sarcastic.ind'],'yash':['sarcastic.ind'],'pratiksha':['the.startupjourney'],'ritik':['_relatablegram_','reelyflix'],'natasha':[]}
ALSO = 'pradheeksha'
MON = {}
ASK = re.compile(r"take (this|it|these)? ?live|go live|kar ?dena live|live (le ?jaana|lejaana|kar ?do|kr ?do|kara ?do|lena|le ?lo|lelo)|ye kar dena|schedule kar|possible to post|(please|pls|plz) (post|upload)|\bpost (this|it|kar|kr)\b|story pe|on (the |your )?story|reshare|re-share|new brief|\bbrief\b|\bslot\b|dal dena|daal dena|\bpage\s*:", re.I)
BRIEF = re.compile(r"content direction|about the campaign|do.?s\b|don.?ts\b|mandator|mandate|objective|narrative|key (direction|messag|points)|campaign\s*[:\-–]|brand\s*[-:]|\bgoal\s*:|\bbrief\b|\btone\s*:", re.I)
CHASE = re.compile(r"updates?\b|\b(is|are) (this|it|these) (done|live)|live link|link (share|bhej|bhi)|share link|ye live hua|kab tak|live jayega|jaldi|follow(ing)? up|please share|pls share|bhej ?do|bhej dena", re.I)
EDIT = re.compile(r"revise|slide|tags? dal|caption (change|me)|mandates? dal|add (the )?(tag|caption|hashtag)|chang(e|ed)|remove|mention", re.I)
OKD = re.compile(r"approved|\bgtg\b|good to go|take (this|it|these) live|please take|pls take", re.I)
STOP = [(re.compile(r"\bdrop (it|this)\b|\bcancel(led)?\b(?!.*\?)|not needed|don.?t (take|post)", re.I),'Cancelled'),(re.compile(r"\bpause\b|\bon hold\b|(pls|please) hold|skip for now", re.I),'On hold'),(re.compile(r"client (has )?reject", re.I),'Rejected by client')]
NOTYET = re.compile(r"\bdedicated\b|client .{0,20}(nai|nahi|nhi|not)|(nai|nahi|nhi) (manega|manenge|agree)", re.I)      # the first post was not what was asked
IASK = re.compile(r"\b(shall|should|can) (i|we) (take|post)\b", re.I)                                            # the posting side asks for the go-ahead
REPOST = re.compile(r"revised|re-?post|re-?upload|taken? (this |it )?down|delete", re.I)
STOPW = set('this that with from have will your page post reel story live link please take campaign brief caption slide meme memes dump india indian just like when what they them their there into only also more most some very been were being about after before today tomorrow https http instagram organic according accordingly mandates mandate hashtags hashtag creative creatives asset assets text video image drive google docs folder folders share view copy same wldd profile sarcastic indians hello everyone need needs each every first second third step format link check these those here have make sure keep only please brand legal goal timeline mention include visible tone core narrative note new series launch latest episode still time official page content'.split())
LINK = re.compile(r"instagram\.com/(?:stories/([\w.]+)/(\d+)|(?:[\w.]+/)?(p|reel|reels|tv)/([\w-]{8,}))", re.I)
A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

# a page added later is tracked only from this day (user: the.startupjourney from 21 Nov)
SINCE = {'the.startupjourney': 1795199400}
def live_time(c):
    n = int(c) if c.isdigit() else 0
    if not c.isdigit():
        for x in c[:11]: n = n*64 + A64.index(x)
    return ((n >> 23) + 1314220021721)/1000
def fmt(t): return D.datetime.fromtimestamp(t, IST).strftime('%d-%m-%Y %I:%M %p')
def norm(n): return re.sub(r'\s*WLDD\s*$','',unicodedata.normalize('NFKC', n or ''), flags=re.I).strip()
def first(n): return norm(n).lower().split(' ')[0] if n else ''
def nourl(t): return re.sub(r'https?://\S+',' ',t or '')
def clean(t): return re.sub(r'\s+',' ',re.sub(r'@\d{6,}|@\w+',' ',nourl(t))).strip()
def pages_in(t):
    t = re.sub(r'https?://(www\.)?instagram\.com/([\w.]+)/?(?=\s|$)', lambda m:' '+m.group(2)+' ', t or ''); t = nourl(t)
    t = re.sub(r'\.(mp4|png|jpe?g|mov|pdf)\b',' ',t,flags=re.I).replace('_',' ') if not re.search(r'_relatablegram_',t) else t
    return [p for p,rx in PAGES if re.search(rx,t,re.I)]
def brand(t):                                                          # brand words: hashtags, @accounts, words with a capital inside a line
    out=set(); t0=t or ''; t=re.sub(r'@\d+',' ',nourl(t0))
    for h in re.findall(r'[#@]([A-Za-z][\w.]{2,})',t):
        for w in re.sub(r'([a-z])([A-Z])',r'\1 \2',h).split(): out.add(w.lower())
    for w in re.findall(r'\b[A-Z][A-Za-z]{3,}',t): out.add(w.lower())
    return {w for w in out if len(w)>=4 and w not in STOPW and not any(re.search(rx,w) for _,rx in PAGES)}
def tags_of(t): return {h.lower() for h in re.findall(r'#(\w{3,})',t or '')}

class Chat:
    def __init__(s, path):
        j = json.load(open(path)); s.name = j['chat']['name'].strip(); s.M = []
        for i,m in enumerate(j['messages']):
            who = 'Ritik' if m['author']=='You' else norm(m['author'])
            med = m['media']; txt = m['text'] or ''; fn = (med or {}).get('fileName') or ''
            if fn and txt==fn: txt=''
            s.M.append(dict(i=i,id=m['id'],t=m['timestamp']/1000,who=who,text=txt,raw=m['text'] or '',file=fn,media=bool(med) and m['type'] in('image','video','document'),kind=m['type'],q=m['quoted'],
                links=[dict(code=a[1] or a[3],kind='story' if a[1] else 'post',user=a[0]) for a in LINK.findall(txt)]))
        s.quotes(); s.people()
    def quotes(s):                                                     # the export gives the quoted text, not the message: newest earlier message with that author and text
        for m in s.M:
            m['up']=None; q=m['q']
            if not q: continue
            a='Ritik' if q['author']=='You' else norm(q['author']); qt=(q['text'] or '').strip()
            for x in reversed(s.M[:m['i']]):
                if x['who']!=a: continue
                if (qt and x['raw'].strip()[:80]==qt[:80]) or (not qt and not x['raw'].strip() and x['media']): m['up']=x; break
    def people(s):                                                     # @number -> person, learned from who answers when tagged
        v=collections.defaultdict(collections.Counter)
        for m in s.M:
            u=m['up']
            if u and u['who']!=m['who']:
                tg=set(re.findall(r'@(\d{8,})',u['raw']))
                for g in tg: v[g][m['who']]+= 3 if len(tg)==1 else 1
            tg=set(re.findall(r'@(\d{8,})',m['raw']))
            if len(tg)==1:
                nx=[x for x in s.M[m['i']+1:m['i']+6] if x['who']!=m['who'] and x['t']-m['t']<900]
                if nx: v[list(tg)[0]][nx[0]['who']]+=1
        for m in s.M:
            for g in set(re.findall(r'@(\d{8,})',m['raw'])): v[g][m['who']]-=6          # nobody tags himself
        s.tag={}; used=set()
        # the clearest first: how much better this person fits the number than the next one
        def lead(g,p): r=sorted((c for q,c in v[g].items() if q!=p),reverse=True); return v[g][p]-(max(r[0],0) if r else 0)
        for sc,_,g,p in sorted(((lead(g,p),c,g,p) for g,cc in v.items() for p,c in cc.items() if c>=3),reverse=True):
            if g in s.tag or p in used: continue
            s.tag[g]=p; used.add(p)
        for m in s.M: m['tags']=[s.tag.get(g,'?') for g in re.findall(r'@(\d{8,})',m['raw'])]

def build(chat, owner, caption, portal):
    M=chat.M; oth=re.compile(OTHERS,re.I)
    briefs=collections.Counter(m['who'] for m in M if len(clean(m['text']))>250 and re.search(r'narrative|key (messag|points|direction)|objective|\bbrief\b|deliverable',m['text'],re.I)); posted=collections.Counter(m['who'] for m in M if any(owner(l) in OURS for l in m['links']))
    def team(n): return first(n) in TEAM and not (briefs[n] and not posted[n])      # same first name on the campaign side (Yash) = not the page team
    def poster(n): return team(n) or first(n)==ALSO
    def dual(n): return team(n) and briefs[n]>0                          # two people with the same name (Yash of TSI, Yash of the campaign side): may post links and may ask; a tag says nothing about the page
    def pagesof(n): return TEAM.get(first(n),[]) if team(n) and not dual(n) else []
    # 1) links
    L=[]; seen={}; notours=[]
    for m in M:
        if not poster(m['who']): continue
        for l in m['links']:
            if l['code'] in seen: continue
            o=owner(l); seen[l['code']]=1
            if o and (o not in OURS or live_time(l['code'])<SINCE.get(o,0)): notours.append((l['code'],o,m)); continue
            L.append(dict(l,t=m['t'],page=o,by=m['who'],m=m,lt=live_time(l['code'])))
    # people who post for pages that are not ours (Neha, Vijay ...) answer briefs, they never ask
    oc=collections.Counter(m['who'] for m in M for l in m['links'] if owner(l) and owner(l) not in OURS)
    uk=collections.Counter(m['who'] for m in M for l in m['links'] if l['kind']=='post' and not owner(l))
    otherteam={n for n in set(oc)|set(uk) if not poster(n) and briefs[n]==0 and (oc[n] or uk[n]>=2)}
    # 2) blocks: one person's messages in a row
    B=[]
    for m in M:
        if m['kind']=='deleted' or (m['kind']=='sticker' and not m['up']): continue
        b=B[-1] if B else None
        if b and b['who']==m['who'] and m['t']-b['m'][-1]['t']<=GAP and b['m'][-1]['i']>=m['i']-2: b['m'].append(m)
        else: B.append(dict(who=m['who'],m=[m],reqs=[]))
    R=[]; of={}
    usual=collections.defaultdict(collections.Counter)
    for b in B:
        for m in b['m']: of[m['i']]=b
        b['t']=b['m'][0]['t']; b['text']='\n'.join(m['text'] for m in b['m']); b['tags']=[x for m in b['m'] for x in m['tags']]
        b['asset']=any(m['media'] or re.search(r'drive\.google|docs\.google',m['text']) for m in b['m'])
        b['pages']=[p for m in b['m'] for p in pages_in(m['text'])]; b['pages']=list(dict.fromkeys(b['pages'])); b['other']=bool(oth.search(nourl(b['text'])))
        if not b['pages'] and not b['other']:                          # page only in the file name ("theindianmemes.mp4")
            b['pages']=list(dict.fromkeys(p for m in b['m'] for p in pages_in(re.sub(r'[-_.]\d*\.(mp4|png|jpe?g|mov)$|\.(mp4|png|jpe?g|mov)$','',m['file'])))); b['other']=any(oth.search(re.sub(r'[._-]',' ',m['file'])) or 'thesocialvillage' in m['file'].lower() for m in b['m'])
        if not poster(b['who']) or first(b['who'])==ALSO:
            for p in b['pages']: usual[b['who']]['ours']+=1
            if b['other'] and not b['pages']: usual[b['who']]['other']+=1
        b['brand']=brand(b['text']); b['tagsin']=tags_of(b['text'])
    # a brief with no page: the same person's next message (within 10 minutes) says for whom it is
    for k,b in enumerate(B):
        if len(clean(b['text']))<=250 or b['pages'] or b['other'] or not BRIEF.search(b['text']): continue
        for x in B[k+1:k+5]:
            if x['who']!=b['who'] or x['t']-b['t']>600 or x['asset']: continue
            b['tags']=b['tags']+x['tags']; b['other']=b['other'] or x['other']; b['pages']=b['pages'] or list(x['pages'])
            if x['pages'] or x['other'] or x['tags']: break
    for b in B:
        early=[p for p in b['pages'] if b['t']<SINCE.get(p,0)]
        if early: b['pages']=[p for p in b['pages'] if p not in early]; b['other']=b['other'] or not b['pages']
    def linked(q): return bool(q['links'])
    def openr(who,t,back=BACK): return [q for q in R if q['who']==who and 0<t-q['t']<=back and not linkedby(q,t) and q['status0']!='Cancelled']
    def linkedby(q,t):                                                 # its live link is already in the chat at time t (seen by reply, or by page + brand)
        for l in L:
            if l['t']>=t or l['t']<q['t'] or (l['page'] and l['page'] not in q['cand']): continue
            u=l['m']['up']
            if u and u['i'] in of and q in of[u['i']]['reqs']: return True
            if q['brand'] and l['page'] and len((brand(caption(l))|tags_of(caption(l)))&q['brand'])>=2: return True
        return False
    skipped=[]
    for b in B:
        who=b['who']; txt=b['text']; c=clean(txt)
        ups=[m['up'] for m in b['m'] if m['up']]; parents=[]
        for u in ups:
            pb=of.get(u['i'])
            if pb and pb is not b: parents+= [q for q in pb['reqs']+(pb['adopt']['reqs'] if pb.get('adopt') else []) if q not in parents]
        own=[u for u in ups if of.get(u['i']) is not b]
        k=B.index(b)
        if not ups and not parents and team(who) and k and b['t']-B[k-1]['m'][-1]['t']<=600: b['m'][0]['up']=B[k-1]['m'][-1]; parents=list(B[k-1]['reqs'])   # the page team answers at once without using reply
        for q in parents:
            q['msgs'].append(b)
        for u in ups:                                                  # "this is approved, take it live" as a reply to one's own picture sent just before
            pb=of.get(u['i'])
            if pb and pb is not b and pb['who']==who and pb.get('loose') and not pb.get('adopt') and ASK.search(txt): b['asset']=True; b['brand']|=pb['brand']; pb['adopt']=b
        if (poster(who) and first(who)!=ALSO and not dual(who)) or who in otherteam: b['reqs']=parents; continue           # the page team never asks
        for m in b['m']:
            pb=of.get(m['up']['i']) if m['up'] else None
            for rx,st in STOP:
                if rx.search(m['text']) and pb and pb is not b and not team(who):
                    pg=pages_in(m['up']['text']); 
                    for q in pb['reqs']:
                        if not pg or set(pg)&set(q['cand']): q['stop']=(st,b['t'],who)
        long_=len(c)>250 and bool(BRIEF.search(txt)); ask=bool(ASK.search(txt)) or bool(OKD.search(txt))
        chase=bool(CHASE.search(c)) and len(c)<120; edit=bool(EDIT.search(c)) and not b['asset'] and len(c)<120
        if not (b['asset'] or long_ or (ask and (b['pages'] or b['tags']) and not chase and not edit)) :
            if b['pages'] and not parents:
                parents=[q for p in b['pages'] for q in [x for x in R if x['who']==who and p in x['cand'] and 0<b['t']-x['t']<=BACK][-1:]]
                for q in parents: q['msgs'].append(b)
            b['reqs']=parents
            if parents and b['brand']:
                for q in parents: q['more']|=b['brand']
            # mandates / a tag with no asset for someone who has one open request: the name of that request
            if not parents or b['tags']:
                for p in {x for n in b['tags'] for x in pagesof(n)}:
                    o=[q for q in openr(who,b['t'],5*DAY) if q['cand']==[p] and q not in b['reqs']]
                    if len(o)==1 and b['brand']: o[0]['more']|=b['brand']; o[0]['tagset']|=tags_of(txt); b['reqs']=b['reqs']+o; o[0]['msgs'].append(b)
            elif not parents and ask and len(c)>15: skipped.append((b,'ask words, no asset / page'))
            continue
        if first(who)==ALSO and not (ask and (b['pages'] or [x for n in b['tags'] for x in pagesof(n)])): b['reqs']=parents; continue
        if IASK.search(txt) and not b['pages']: b['reqs']=parents; continue
        if not b['pages'] and (sum(n in otherteam for n in set(b['tags']))>=2 or b['tags'] and not any(pagesof(n) for n in b['tags']) and any(n in otherteam for n in b['tags'])): b['reqs']=parents; skipped.append((b,'for other pages (person tagged)')); continue
        # feedback with a picture ("logo cut rha, ratio revise kar dena, rest gtg") is no new request
        if not b['pages'] and not long_ and EDIT.search(c) and len(c)<160 and not b['tagsin']: b['reqs']=parents; continue
        # brand of a recent request again, no new asset and no page = mandates / a reminder for it, also for the open request of the tagged person
        if not b['asset'] and not b['pages'] and not long_ and b['brand']:
            rec=[q for q in R if q['who']==who and 0<b['t']-q['t']<=5*DAY and (q['brand']|q['more'])&b['brand']]
            if rec:
                tp0={x for n in b['tags'] for x in pagesof(n)}
                rec+= [q for q in openr(who,b['t'],5*DAY) if q not in rec and len(q['cand'])==1 and q['cand'][0] in tp0 and not (q['brand']&brand('#'+' #'.join(q['tagset'])))]
                for q in rec: q['msgs'].append(b); q['more']|=b['brand']; q['tagset']|=tags_of(txt)
                b['reqs']=parents+[q for q in rec if q not in parents]; continue
        # story reshare / comment asks with a page are requests; a chat reply with a picture inside an existing request is not
        if parents and not b['pages'] and not long_ and any(of.get(u['i']) is not b for u in ups) and not (b['asset'] and ask and b['brand'] and not any(b['brand']&(q['brand']|q['more']) for q in parents if q['brand'])):
            b['reqs']=parents; continue
        tp=[x for n in b['tags'] for x in pagesof(n)]; tp=list(dict.fromkeys(tp))
        if b['pages']: groups=[[p] for p in b['pages']]
        elif b['other']: b['reqs']=parents; skipped.append((b,'other pages')); continue
        elif tp: groups=[tp]
        else:
            nxt=next((x for x in B[B.index(b)+1:B.index(b)+4] if x['who']!=who and x['who'] and x['t']-b['t']<1800 and pagesof(x['who'])),None)
            if usual[who]['other']>usual[who]['ours']: skipped.append((b,'other pages (this person only asks for those)')); continue
            if not (long_ or ask) or not nxt: 
                prev=[q for q in openr(who,b['t'],DAY)]
                if long_ or (b['asset'] and ask): groups=[[]]
                else: b['loose']=True; skipped.append((b,'asset without ask / page')); continue
            else: groups=[pagesof(nxt['who'])]
        # a brief block followed at once by "Page : X" blocks of the same person belongs to those pages
        for cand in groups:
            o=[q for q in openr(who,b['t']) if (not cand or set(q['cand'])&set(cand))]
            join=[]
            if o and not long_:
                same=[q for q in o if len((q['brand']|q['more'])&b['brand'])>=2 or (q['brand']|q['more'])&b['brand']&{w for h in re.findall(r'#(\w+)',txt+' '+q['text']) for w in brand('#'+h)}]
                if same: join=same[-1:] if len(cand)==1 else same
                elif not b['brand'] and not b['pages']: join=[q for q in o if b['t']-q['t']<=(BACK if OKD.search(txt) or ask else 5*DAY)]    # "this is approved, take it live": one of the open ones, the link decides which
            if join:
                for q in join: q['msgs'].append(b); q['more']|=b['brand']; q['tagset']|=tags_of(txt)
                b['reqs']=b['reqs']+[q for q in join if q not in b['reqs']]; continue
            story=bool(re.search(r'\bstor(y|ies)\b',txt,re.I))
            t0=b['t']
            if not long_ and len(b['pages'])>1 and len(cand)==1:
                seg=[]
                for m in b['m']:
                    seg.append(m); pg=pages_in(m['text'])
                    if pg==[cand[0]]: t0=next((x['t'] for x in seg if x['media'] or 'drive.google' in x['text']),m['t']); break
                    if pg: seg=[] 
            q=dict(who=who,t=t0,cand=list(cand),page=cand[0] if len(cand)==1 else '',named=bool(b['pages']),brand=set(b['brand']),more=set(),tagset=tags_of(txt),b=b,msgs=[b],links=[],story=story,status0='',stop=None,notes=[],text=txt,how='',sure=True)
            R.append(q); b['reqs']=b['reqs']+[q]
    # a brief without a page right before "Page : X" blocks of the same person (within 10 minutes) = the brief of those requests
    for q in R[:]:
        if q['cand'] and q['named']: continue
        kids=[x for x in R if x is not q and x['who']==q['who'] and x['named'] and 0<=x['t']-q['t']<=600]
        if kids and len(clean(q['text']))>250:
            for x in kids: x['t']=q['t']; x['brand']|=q['brand']; x['text']=q['text']+'\n'+x['text']; x['msgs']+=q['msgs']
            for b in B:
                if q in b['reqs']: b['reqs']=[y for y in b['reqs'] if y is not q]+[k for k in kids if k not in b['reqs']]
            R.remove(q)
    for q in R:
        for b in q['msgs']:
            if team(b['who']) and re.search(r'caption',b['text'],re.I): q['more']|=brand(re.sub(r'(?i)caption options?','',b['text']))
    # 3) match
    def chain(m):                                                      # the reply and what it replies to, upwards
        out=[]; u=m['up']
        while u and len(out)<14:
            out.append(u); v=u['up']
            if not v: v=next((x['up'] for x in reversed(of[u['i']]['m'] if u['i'] in of else []) if x['up'] and x['i']<u['i'] and x['up'] not in out),None)
            u=v
        return out
    def cap_ok(q,l):
        cw=brand(caption(l))|tags_of(caption(l))|{w for w in re.findall(r'[a-z]{4,}',caption(l).lower())}; w=(q['brand']|q['more'])
        n=len(w&cw)+3*len(q['tagset']&tags_of(caption(l)))
        return n if n else (-1 if w and caption(l) else 0)
    def best(c,l):                                                     # the request that fits the caption clearly better than the others
        r=sorted(((cap_ok(q,l),q['t'],q) for q in c),key=lambda x:(-x[0],-x[1])); r=[x for x in r if x[0]>0]
        return [r[0][2]] if r and (len(r)==1 or r[0][0]>=2*r[1][0]) else [x[2] for x in r]
    for l in sorted(L,key=lambda x:x['t']):
        st=l['kind']=='story'; pick=None; how=''
        ok=lambda q: q['t']<=l['lt']+3600 and l['t']-q['t']<=BACK and (not l['page'] or not q['cand'] or l['page'] in q['cand'])
        lb=of[l['m']['i']]; start=chain(l['m'])
        if not start:
            for m in lb['m']: start+=chain(m)
        if not start:                                                  # unquoted link right after a message that tags this person, or his own answer to it
            for x in reversed(M[max(0,l['m']['i']-12):lb['m'][0]['i']]):
                if l['t']-x['t']>3600: break
                if l['by'] in x['tags'] or (x['who']==l['by'] and x['up']) or (x['up'] and x['up']['who']==l['by']): start=[x]+chain(x); break
        for u in start:
            c=[q for q in (of[u['i']]['reqs'] if u['i'] in of else []) if ok(q)]
            free=[q for q in c if not q['links']] or c
            if len(free)>1: free=best(free,l) or free
            if free: pick=free[-1] if len(free)>1 else free[0]; how='Reply to the request'; pick['sure']=pick['sure'] and (len(free)==1 or cap_ok(pick,l)>0); break
        if not pick:
            c=[q for q in R if ok(q) and not q['links'] and q['story']==st and (l['page'] in q['cand'] if l['page'] else True)]
            tg=[n for n in l['m']['tags'] if n!='?']
            if tg and any(q['who'] in tg for q in c): c=[q for q in c if q['who'] in tg]
            good=best(c,l); mid=[q for q in c if cap_ok(q,l)==0]
            if len(good)==1: pick=good[0]; how='Caption / hashtag'
            elif good: pick=good[-1]; how='Caption / hashtag'; pick['sure']=False
            elif len(c)==1 and l['t']-c[0]['t']<=5*DAY: pick=c[0]; how='Only open request of the page'; pick['sure']=False
            elif len(c)>1:                                             # the newest ask is hours old, every other open one is days older
                r=sorted(c,key=lambda q:-q['t'])
                if l['t']-r[0]['t']<=DAY and r[0]['t']-r[1]['t']>=3*DAY: pick=r[0]; how='Newest open request of the page'; pick['sure']=False
        if not pick: continue
        if pick['links']:
            since=[m for b in pick['msgs'] for m in b['m'] if pick['links'][-1]['t']<m['t']<=l['t']]
            if any(REPOST.search(m['text']) or (NOTYET.search(m['text']) and m['who']==pick['who']) for m in since): pick['old']=pick.get('old',[])+pick['links']; pick['links']=[]; pick['notes'].append('Posted again, earlier link '+pick['old'][-1]['code'])
            else:
                pick=dict(pick,links=[],notes=['Second post for the same request'],msgs=list(pick['msgs']),sure=False); R.append(pick)
        pick['links'].append(l); pick['how']=how; l['req']=pick
        if cap_ok(pick,l)<0: pick['sure']=False; pick['notes'].append('Caption does not mention the campaign')
        if l['page']: pick['page']=l['page']
        if how!='Reply to the request': pick['notes'].append('Link was not a reply to the request')
    # 4) portal: request with no link -> an approved card of that page whose caption / name fits, only one
    used={l['code'] for l in L}
    for q in R:
        if q['links'] or len(q['cand'])!=1 and not q['page']: continue
        pg=q['page'] or q['cand'][0]; hit=[]
        for code,(p,name,status) in portal.items():
            if code in used or p!=pg or status!='Approved' or code.isdigit()!=q['story']: continue
            lt=live_time(code)
            if not 0<lt-q['t']<=BACK: continue
            l=dict(code=code,kind='post',page=p,lt=lt,t=lt)
            w=q['brand']|q['more']; nm={x for x in re.findall(r'[a-z0-9]{4,}',name.lower())}-STOPW
            if q['tagset']&tags_of(caption(l)) or len(w&(brand(caption(l))|nm))>=2: hit.append(l)       # a hashtag or two campaign words, never one everyday word
        if not hit:                                                    # nothing to compare, but only one card of that page and only one open request fit: a guess, marked
            free=[c for c,(p,n,st) in portal.items() if c not in used and p==pg and st=='Approved' and c.isdigit()==q['story'] and 0<live_time(c)-q['t']<=7*DAY]
            if len(free)==1 and not q['tagset'] and not re.search(r'launching|campaign\s*:|brand\s*:',q['text'],re.I) and sum(1 for x in R if not x['links'] and x['cand']==q['cand'] and abs(x['t']-q['t'])<=7*DAY)==1:
                hit=[dict(code=free[0],kind='post',page=pg,lt=live_time(free[0]),t=live_time(free[0]))]; q['sure']=False
        if len(hit)==1: q['links']=hit; q['how']='Portal + caption'; q['page']=pg; used.add(hit[0]['code']); q['notes'].append('Link found on portal, not in the chat')
    for q in R:
        q['status']='Live' if q['links'] else (q['stop'][0] if q['stop'] else 'Pending')
        if not q['page']: q['page']=q['cand'][0] if len(q['cand'])==1 else ' / '.join(q['cand']) or 'Page not named'
        if q['links'] and q['links'][0]['lt']-q['t']>5*DAY: q['notes'].append('Link came %d days after the request'%((q['links'][0]['lt']-q['t'])/DAY))
        w=q['more']|q['brand']; q['name']=portal.get(q['links'][0]['code'],('','',''))[1] if q['links'] else ''
        if not q['name'] or q['name'].lower().startswith('first thought'):
            tg=[h for b in q['msgs'] if b['who']==q['who'] for h in re.findall(r'#([A-Za-z]\w{2,})',b['text']) if h.lower() not in('ad','android')]
            ti=re.search(r'^\W*Brief for[^(\n]*\(([^)\n]+)\)|^\W*(?:Campaign|Brand)\s*[:\-]\s*([^\n]+)',q['text'],re.I|re.M)
            br=re.search(r'\b([A-Z][a-z]\w+(?: ?(?:&|x) ?[A-Z]\w+)*) (?:is|are) launching',q['text'])
            q['name']=br.group(1) if br and not ti else (ti.group(1) or ti.group(2)).strip() if ti else re.sub(r'([a-z])([A-Z])',r'\1 \2',tg[0]) if tg else 'Not named'
    return R,[l for l in L if 'req' not in l],skipped,L,notours

def load(p):
    v=json.load(open(p)); v=v.get('values',v) if isinstance(v,dict) else v
    return v if isinstance(v[0],list) else json.loads(v[0]['text'])['values']
if __name__=='__main__':
    a=sys.argv; opt=lambda k,d=None: a[a.index(k)+1] if k in a else d
    ch=Chat(a[1]); cache={r[0]:r for r in load(opt('--cache'))}; extra=json.load(open(opt('--captions'))) if opt('--captions') else {}
    own=lambda l: l.get('user') or (cache.get(l['code'],['','','',''])+['']*4)[3]
    cap=lambda l: extra.get(l['code']) or (cache.get(l['code'],[])+['']*12)[9]
    port={}
    if opt('--portal'):
        for r in load(opt('--portal'))[1:]:
            r=r+['']*(19-len(r)); m=LINK.search(r[5])
            if m and r[13] and 'Slack' not in r[8]: port[m.group(2) or m.group(4)]=(r[2],r[3],r[13])
    R,left,sk,L,no=build(ch,own,cap,port)
    ts=lambda s: D.datetime.strptime(s,'%Y-%m-%d').replace(tzinfo=IST).timestamp()
    f,t=ts(opt('--from','2026-12-01')),ts(opt('--to','2026-12-31'))+DAY
    inm=lambda q: f<=(q['links'][0]['lt'] if q['links'] else q['t'])<t
    print('people:',ch.tag); print('links of our pages %d (in the period %d) | other pages %d (in the period %d)'%(len(L),sum(f<=l['lt']<t for l in L),len(no),sum(f<=live_time(x[0])<t for x in no)))
    for q in sorted(R,key=lambda q:q['t']):
        if inm(q): print(fmt(q['t']),'|',q['who'],'|',q['page'],'|',q['name'],'|',q['status'],'|',(q['links'][0]['code'] if q['links'] else '-'),'|',q['how'],'|','' if q['sure'] else 'TO CHECK','|','; '.join(dict.fromkeys(q['notes'])))
    for l in left:
        if f<=l['lt']<t: print('LINK WITHOUT REQUEST',l['code'],l['page'],fmt(l['lt']),l['by'])
    if '--skipped' in a:
        for b,w in sk:
            if f<=b['t']<t: print('skipped',fmt(b['t']),b['who'],w,'|',clean(b['text'])[:110])
