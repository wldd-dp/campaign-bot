process.env.SRC='/tmp/live.js';process.env.KEY='x';process.env.SCEN='/home/claude/work/js/mscen.js';
const {r,tabs,g}=require('./full2.js');const S=g.S,props={};
g.PropertiesService.getScriptProperties=()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>{if(String(v).length>9000)throw new Error('too large '+k);props[k]=String(v)},deleteProperty:k=>{delete props[k]},getProperties:()=>props});
const log=()=>tabs['Slack log'].slice(1);
// real life: 2 messages never reached the log, one late reply in an old thread, one edit that added the live link
const old=S.add(S.T(24*9),'Dina','Please post this on TIM');log().length;tabs['Slack log'].push(g.row(old));
const m1=S.add(S.T(10),'Esha Jain','Hi, please take this live on TIM today @Shivalika Talukdar');
S.add(S.T(9),'Shivalika Talukdar','https://www.instagram.com/p/DhYYYYYYYYY/',null,m1.ts);
S.add(S.T(5),'Shivalika Talukdar','https://www.instagram.com/p/DhXXXXXXXXX/',null,old.ts);
const e=S.add(S.T(4),'Farid Khan','Please post this meme on TIM, take it live');tabs['Slack log'].push(g.row(e));
const p2=S.add(S.T(3),'Shivalika Talukdar','done',null,e.ts);tabs['Slack log'].push(g.row(p2));p2.text='done https://www.instagram.com/p/DhWWWWWWWWW/';p2.edited={ts:S.T(2)};
const n0=log().length;
const run=()=>{const ok=g.nightlyReread_();let k=0;while(!JSON.parse(props.BACKFILL).done&&k++<9)g.runBackfill_();return ok};
console.log('started',run(),'added',log().length-n0,'expected 4 | night',props.NIGHT_REREAD,'| history',props.HISTORY,'| last backfill',props.LAST_BACKFILL,'| coverage',Object.keys(props).filter(k=>/COVER/.test(k)));
log().slice(n0).forEach(x=>console.log('  +',x[4],'|',x[5],'|',x[11],'| reply',x[10]));
const n1=log().length;console.log('second night adds',(run(),log().length-n1));
props.BACKFILL=JSON.stringify({chans:['x'],done:false,updated:new Date().toISOString()});console.log('while a backfill runs →',g.nightlyReread_());
for(const c of ['DhYYYYYYYYY','DhXXXXXXXXX','DhWWWWWWWWW'])tabs['IG cache'].push([c,'Post','','theindianmemes','','','','','','x','1','','','','','']);
g.D(true).all.filter(o=>/Dina|Esha|Farid/.test(o.from)).forEach(o=>console.log(' ',o.from,o.status,o.live,o.matchedBy));
