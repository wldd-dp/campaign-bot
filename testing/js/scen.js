// puts the real IG cache in, and (MODE=detach) turns every live link into a new channel message instead of a thread reply
module.exports=(tabs,g,load)=>{
 const fs=require('fs');const c=load('/home/claude/work/igcache.json').map(r=>{r=r.slice();while(r.length<14)r.push('');return r});const have=new Set(c.map(r=>r[0]));
 const byP=new Set();const P=['Shivalika Talukdar','Ritik Sahu','Pradheeksha Boopathy'];
 tabs['Slack log'].slice(1).forEach(r=>{if(P.includes(r[4])&&r[0].startsWith('C0970'))g.SLACK2X(r[5]).forEach(l=>byP.add(l.code))});
 tabs['Slack log'].slice(1).forEach(r=>g.SLACK2X(r[5]).forEach(l=>{if(l.kind!=='story'&&!have.has(l.code)){have.add(l.code);c.push([l.code,l.kind==='reel'?'Reel':'Post','','','','','','','','','1','','',''].map((x,i)=>i===3?(byP.has(l.code)?'theindianmemes':'someoneelse'):x))}}));
 tabs['IG cache']=c;
 if(process.env.MODE==='detach'){const only=process.env.CODES?new Set(process.env.CODES.split(',')):null;const add=[];
  tabs['Slack log']=tabs['Slack log'].map(r=>{if(!(r[0].startsWith('C0970')&&P.includes(r[4])&&r[10]==='Yes'))return r;const L=g.SLACK2X(r[5]);if(!L.length||(only&&!L.some(l=>only.has(l.code))))return r;const x=r.slice();x[9]='';x[10]='No';return x})}
};
