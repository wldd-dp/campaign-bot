const fs=require('fs');const run=require('./run.js');const t0=Date.now();
const smp=JSON.parse(fs.readFileSync('/home/claude/campaign-bot/testing/other_channel_sample.json')).map(m=>['CSARC|'+m.t+'.000100','','#sarcaxmic-campaigns-dp-archived','sarcaxmic',m.who,m.text,'','','','','No','backfill','','','']);
const res=run({only:'C0970SVTHS9|',extra:smp});console.log('rows',res.requests.length,'ms',Date.now()-t0,'unsure',res.unsure.length);
const J=res.requests.filter(o=>!o.key.startsWith('CSARC')).map(o=>({t:o.requestTs,who:o.from,story:o.deliverable==='Story',status:o.status,link:(o.live.match(/\/(?:p|reel)\/([\w-]+)|\/(\d{15,})/)||[]).slice(1).find(Boolean)||'',name:o.campaign,note:o.notes,o}));
const S=t=>new Date((t+19800)*1000).toISOString().slice(5,16).replace('T',' ');
let bad=0;for(const [f,a,b] of [['oct_i',1790793000,1793471400],['nov_i',1793471400,1796063400],['dec_i',1796063400,9e12]]){
 const P=JSON.parse(fs.readFileSync('/home/claude/work/'+f+'.json')).R; const nl=new Set(P.flatMap(q=>q.links));
 const mine=J.filter(o=>(o.t>=a&&o.t<b)||nl.has(o.link)); const left=mine.slice(); let same=0;
 console.log('==',f,'python',P.length,'js',mine.length);
 for(const q of P){const l=q.links[0]||'';const i=left.findIndex(o=>Math.abs(o.t-q.t)<1&&o.link===l&&(q.who||'')===o.who&&(!!l||o.story===q.story));
  if(i<0){bad++;console.log('  ONLY PY',S(q.t),q.who,q.status,l,q.story?'story':'',q.name);continue}
  const o=left.splice(i,1)[0]; if(o.status!==q.status||(o.note||'')!==(q.note||'')){bad++;console.log('  DIFF',S(q.t),q.who,l,'|',q.status,'/',o.status,'|',q.note,'|',o.note)} else same++;
  if(process.argv[2]&&o.name!==q.name)console.log('    name',S(q.t),q.name,'→',o.name)}
 left.forEach(o=>{bad++;console.log('  ONLY JS',S(o.t),o.who,o.status,o.link,o.story?'story':'',o.name,'|',o.o.why)});console.log('  same',same)}
console.log('differences',bad);
