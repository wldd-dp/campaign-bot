process.env.KEY='x';process.env.SCEN='/home/claude/work/js/scen.js';
const fs=require('fs');const {r,calls}=require('./full.js');const cache=new Set(JSON.parse(fs.readFileSync('/home/claude/work/igcache.json')).values.filter(x=>x[9]).map(x=>x[0]));
const S=t=>new Date((t+19800)*1000).toISOString().slice(5,16).replace('T',' ');
const st={right:0,rightCheck:0,wrongSure:0,wrongCheck:0,own:0,none:0},how={},cap={right:0,wrong:0,claude:0},out=[];
for(const f of ['oct_i','nov_i','dec_i'])for(const q of JSON.parse(fs.readFileSync('/home/claude/work/'+f+'.json')).R){const c=q.links[0];if(!c||q.from_portal)continue;
 const o=r.all.find(o=>o.live.includes(c));const ok=o&&o.request&&Math.abs(o.requestTs-q.t)<200&&o.from===q.who;const chk=o&&(o.forClaude||o.sure===false);
 const k=!o?'none':!o.request?'own':ok?(chk?'rightCheck':'right'):(chk?'wrongCheck':'wrongSure');st[k]++;if(o)how[k+' · '+(o.matchedBy||'')]=(how[k+' · '+(o.matchedBy||'')]||0)+1;
 if(cache.has(c))cap[k==='right'?'right':k==='wrongSure'?'wrong':'claude']++;
 if(k==='wrongSure'||k==='none')out.push([k,S(q.t),q.who,c,'→',o&&o.request,o&&o.from,o&&o.matchedBy,o&&o.why.slice(-160)].join(' | '))}
console.log(process.env.MODE||'normal',st);console.log(how);console.log('with caption:',cap);out.forEach(x=>console.log(x));console.log([...new Set(calls.map(c=>c.slice(0,70)))].slice(0,5));
