// runs WACHAT (bot code) on an exported chat, compares with Claude's saved lists
const fs=require('fs'),vm=require('vm');const g={console,Logger:{log(){}},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null,setProperty(){},deleteProperty(){}})},Utilities:{formatDate:(d)=>d.toISOString()}};vm.createContext(g);
let src=fs.readFileSync('/home/claude/campaign-bot/apps-script/Code.gs','utf8');if(!/var WACHAT/.test(src))src+='\n'+fs.readFileSync('/home/claude/work/js/wachat.js','utf8');
vm.runInContext(src+';this.X={WACHAT,SLACK2,WA,PAGE_USERS};',g);const X=g.X;
const load=f=>{const j=JSON.parse(fs.readFileSync(f));return j.values||(Array.isArray(j[0])?j:JSON.parse(j[0].text).values)};
const cache={};load('igcache2.json').forEach(r=>cache[r[0]]=r);const extra=JSON.parse(fs.readFileSync('capx.json'));
const TB={'theindianmemes':['supriya','shivalika'],'sarcaxmic':['shivalika','aryan'],'_relatablegram_':['ritik'],'indiansavagetexts':['aaditya'],'freshindianmemes':['kratika'],'unemployed.graduate_':['khushi chanchal'],'thedopeindian':['khushi chanchal'],'indian.standup':['aryan'],'news.parody':['priyanka'],'jhalla.wallah':['shivalika'],'theinternet.club':['ayush'],'sarcastic.ind':['chanda','yash'],'reelyflix':['ritik'],'the.startupjourney':['pratiksha']};
const portal={};load('dash.json').slice(1).forEach(r=>{const l=X.SLACK2.links(r[5]||'')[0];if(l&&r[13])portal[l.code]={page:r[2],name:r[3],status:r[13],sl:/Slack/.test(r[8])}});
const F=t=>{const x=new Date((t+19800)*1000),p=n=>String(n).padStart(2,'0'),h=x.getUTCHours();return p(x.getUTCDate())+'-'+p(x.getUTCMonth()+1)+'-'+x.getUTCFullYear()+' '+p(h%12||12)+':'+p(x.getUTCMinutes())+' '+(h>=12?'PM':'AM')};
module.exports={X,F,cache,portal,TB,load,extra};
const opt=(gr,used)=>({group:gr,pageUsers:X.PAGE_USERS,teamByPage:TB,portal,used:used||{},ownerOf:l=>(cache[l.code]||[])[3]||'',captionOf:l=>extra[l.code]||(cache[l.code]||[])[9]||''});module.exports.opt=opt;
if(require.main===module){
 const P=X.WACHAT.parseJson(fs.readFileSync(process.argv[2]||'rahul.json','utf8'),'Rahul DP Campaign');const seen=new Map();P.forEach(m=>{m.key=X.WA.keyOf(m)});
 console.log('messages',P.length,'unique keys',new Set(P.map(m=>m.key)).size,'replies found',P.filter(m=>m.replyTo).length,'of',P.filter(m=>m.q).length);
 const res=X.WACHAT.build(P.map(m=>({t:m.ts,from:m.from,text:m.body,file:m.file,media:m.media,kind:m.kind,key:m.key,reply:m.replyTo&&m.replyTo.key})),opt('Rahul DP Campaign'));
 const o2=JSON.parse(fs.readFileSync('wa_out2_octnov.json'));o2.dec=JSON.parse(fs.readFileSync('wa_out2.json')).map(r=>[r[0].replace(/ (\d):/,' 0$1:'),r[2],r[4],r[3]]);
 const per={oct:[1792089000,1793471400],nov:[1793471400,1796063400],dec:[1796063400,1798741800]};
 for(const k in per){const rows=res.requests.filter(q=>{const t=q.link?q.link.lt:q.t;return t>=per[k][0]&&t<per[k][1]}),used=new Set();let ok=0;
  o2[k].forEach(r=>{const i=rows.findIndex((x,i)=>!used.has(i)&&x.page===r[1]&&(x.link?x.link.code:'-')===r[2]&&(r[2]!=='-'||F(x.t).slice(0,10)===r[0].slice(0,10)));if(i<0)return console.log(k,'MISSED',r.slice(0,4).join(' | '));used.add(i);ok++;if(F(rows[i].t)!==r[0])console.log(k,'time differs',F(rows[i].t),r[0]);if(process.env.V)console.log(k,F(rows[i].t),rows[i].page,'|',rows[i].campaign,'|',rows[i].link&&rows[i].link.code,'|',rows[i].how,'|',rows[i].sure?'':'CHECK','|',rows[i].notes.join('; '))});
  rows.forEach((x,i)=>{if(!used.has(i))console.log(k,'EXTRA',F(x.t),x.from,x.page,x.campaign,x.link&&x.link.code,x.status)});
  res.left.filter(l=>l.lt>=per[k][0]&&l.lt<per[k][1]).forEach(l=>console.log(k,'LINK WITHOUT REQUEST',l.code,l.page,l.by));console.log(k,ok+'/'+o2[k].length)}
}
