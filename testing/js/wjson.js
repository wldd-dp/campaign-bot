// whole path: .json file -> readWhatsAppFile -> log -> draft rows; again = nothing twice; phone .txt first, then .json = replies added
const fs=require('fs'),vm=require('vm');process.env.SRC='/tmp/live.js';process.env.SCEN='/home/claude/work/js/wjson.scen.js';
const {tabs,g,calls}=require('./full3.js');const JS=fs.readFileSync('rahul.json','utf8'),j=JSON.parse(JS);
const run=(name,text,from,to)=>{g.UrlFetchApp.fetch=u=>String(u)==='FILE'?{getResponseCode:()=>200,getBlob:()=>({getContentType:()=>'text/plain',getDataAsString:()=>text})}:(()=>{calls.push('FETCH '+String(u).slice(0,80));throw new Error('no network')})();return vm.runInContext('readWhatsAppFile',g)({name,url:'FILE'},from,to)};
const o2=JSON.parse(fs.readFileSync('wa_out2_octnov.json'));o2.dec=JSON.parse(fs.readFileSync('wa_out2.json')).map(r=>[r[0].replace(/ (\d):/,' 0$1:'),r[2],r[4],r[3]]);
const EX=JSON.parse(fs.readFileSync('capx.json'));vm.runInContext('igLookup=function(u){return LK(u)}',Object.assign(g,{LK:u=>{const c=u.split('/').filter(Boolean).pop();calls.push('LOOKUP '+c);return EX[c]?{user:'x',type:'Carousel',epoch:1,media:{caption:EX[c]}}:null}}));
const want=o2.nov.concat(o2.dec);
const check=t=>{vm.runInContext('RUN_START=Date.now();igCache.cached=null;PORTAL_CACHE=null',g);const r=g.D(true),rows=r.wa,used=new Set();let ok=0;const code=o=>((o.live||'').match(/\/(?:p|reel|theindianmemes|[\w.]+)\/([\w-]+)\/$/)||[])[1]||'-';
 want.forEach(w=>{const i=rows.findIndex((x,i)=>!used.has(i)&&x.page===w[1]&&code(x)===w[2]&&(w[2]!=='-'||x.request.slice(0,10)===w[0].slice(0,10)));if(i<0)console.log('  MISSED',w.slice(0,4).join(' | '));else{used.add(i);ok++}});
 rows.forEach((x,i)=>{if(!used.has(i))console.log('  EXTRA',x.request||'(no request)',x.post,x.from,x.page,x.campaign,x.live,x.status)});console.log(t,ok+'/'+want.length,'of',rows.length,'rows');return rows};
const a=run('Rahul DP Campaign - 2026-12-24 (2).json',JS,'2026-11-01','2026-12-24');console.log('json',JSON.stringify(a));const n1=tabs['WhatsApp log'].length;
const rows=check('after json');
if(process.env.V)rows.forEach(o=>console.log([o.request,o.from,o.page,o.campaign,o.deliverable,o.live.replace('https://www.instagram.com',''),o.type,o.sourceFull,o.status,o.forClaude,o.matchedBy,o.checks,o.notes].join(' | ')));
console.log('same file again',JSON.stringify(run('x.json',JS,'2026-11-01','2026-12-24')),'log same size:',tabs['WhatsApp log'].length===n1);
// a phone export of the same chat (Android style): minute only, names for tagged people, no replies
const p=n=>String(n).padStart(2,'0');const txt=j.messages.filter(m=>m.timestamp).map(m=>{const x=new Date(m.timestamp+19800000),h=x.getUTCHours();if(m.type==='deleted')return null;const med=m.media||/^(image|video|document|sticker|audio|unknown)$/.test(m.type),fn=m.media&&m.media.fileName;let t=String(m.text||'');if(fn&&t===fn)t='';
 return `${p(x.getUTCDate())}/${p(x.getUTCMonth()+1)}/${x.getUTCFullYear()}, ${h%12||12}:${p(x.getUTCMinutes())} ${h>=12?'pm':'am'} - ${m.author}: `+(med?'<Media omitted>'+(t?'\n':''):'')+t.replace(/@(\d{8,})/g,'@\u2068Some Name $1x\u2069')}).filter(Boolean).join('\n');
tabs['WhatsApp log']=tabs['WhatsApp log'].slice(0,1);
const b=run('WhatsApp Chat with Rahul DP Campaign.txt',txt,'2026-11-01','2026-12-24');console.log('phone txt',JSON.stringify(b));
const c=run('Rahul DP Campaign.json',JS,'2026-11-01','2026-12-24');console.log('then json',JSON.stringify(c),'rows with reply',tabs['WhatsApp log'].filter(r=>/^WA\|/.test(r[9])).length);check('txt then json');
try{run('a.json','{"x":1}','2026-11-01','2026-12-24');console.log('BAD: accepted')}catch(e){console.log('other json refused:',e.message)}
console.log([...new Set(calls)].slice(0,12));
