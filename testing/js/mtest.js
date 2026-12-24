process.env.SRC='/tmp/live.js';process.env.KEY='x';process.env.SCEN='/home/claude/work/js/mscen.js';
const {r,tabs,g,calls}=require('./full2.js');const S=g.S;
const show=(t,x)=>{console.log('\n## '+t);x.all.forEach(o=>console.log(' ',o.from||'-','|',o.status,'|',o.live||'-','|',o.matchedBy,'|',o.sure,'|',o.notes||''))};
const media=()=>(tabs['Media text']||[]).slice(1).forEach(x=>console.log('   media:',x.slice(3).map(y=>String(y).slice(0,60)).join(' | ')));
show('run 1',r);media();console.log(JSON.stringify(S.n),g.eval?'':'');
for(let i=2;i<=4;i++){S.n={};const x=g.D(true);console.log('run',i,JSON.stringify(S.n));if(i===4){show('run 4',x);media()}}
if(tabs['IG cache'][1])console.log('IG cache O/P:',tabs['IG cache'][1].slice(14));
console.log([...new Set(calls)].filter(c=>!/^FETCH/.test(c)).slice(0,8));
