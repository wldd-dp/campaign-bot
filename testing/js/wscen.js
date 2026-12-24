module.exports=(tabs,g)=>{
 const H=['Request date (dd-mm-yyyy)','Request time','WhatsApp group','Requested by','Page','Campaign / brand','Deliverable','What was asked','Live link','Status','Paid / FOC','Notes','Filled by'];
 const code=t=>{let n=(BigInt(Math.floor(t*1000))-1314220021721n)<<23n;const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';let s='';while(n>0n){s=A[Number(n&63n)]+s;n>>=6n}return s};
 const T=(d,h)=>Date.UTC(2026,11,d,h)/1000-19800;const L=(d,h)=>'https://www.instagram.com/p/'+code(T(d,h))+'/';g.L=L;
 const tim='The Indian Memes Internal',cc='Campaign Central',rd='Rahul DP Campaign',dp='DP (all pages)',dm="DP Pages x Meme'd";
 const R=[['17-12-2026','9:26 PM',tim,'Sid','theindianmemes','Netflix x Success Party 2026','Carousel','Post it with #netflixsuccessparty2026',L(18,12),'Live','Not said','','Ritik'],
 ['','','','','','','Post'],[],
 ['18-12-2026','5:30 PM',cc,'Pradheeksha','TSI','Jio IPO','Post','take live','','Pending','Not said','',''],
 ['18/12/2026','17:35',rd,'Shanu','fresh indian memes page','Social Village','Reel','',L(19,10),'Pending','','',''],
 ['19 Dec','5.30pm',dp,'Sid','sarcaxmic','Boat','Post','','','Cancelled','FOC','Client dropped it',''],
 ['19-12-2026','6 PM',dm,'Sid','sarcaxmind','Zepto','Meme dump slide','',L(20,10),'Live','','',''],
 ['19-12-2026','',tim,'Sid WLDD','TIM','Myntra','Story','','','Live','FOC','',''],
 ['32-12-2026','5 PM','','','xyz page','Swiggy','Post','','https://drive.google.com/x','Live','','',''],
 ['20-12-2026','11:00 AM',tim,'Sid','theindianmemes','Dhurandhar trailer','Reel','post the Dhurandhar reel','','Live','','',''],
 ['20-12-2026','12:00 PM',tim,'Sid','theindianmemes','Dove','Post','',L(20,18),'Live','','',''],
 ['20-12-2026','12:10 PM',tim,'Sid','theindianmemes','','Post','',L(20,18),'Live','','',''],
 ['21-12-2026','3 PM',tim,'Sid','theindianmemes','Late link','Post','',L(20,20),'Live','','',''],
 ['21-12-2026','4 PM',tim,'Sid','theindianmemes','Two links','Post','',L(21,18)+'\n'+L(21,19),'Live','','',''],
 ['21-12-2026','5 PM',tim,'Sid','theindianmemes','Hotstar','Post','hold','','On hold','','',''],
 ['21-12-2026','6 PM',tim,'Sid','theindianmemes','On other account','Post','',L(21,22),'Live','','',''],
 ['','','','','','','','',L(22,10),'','','','']];
 tabs['WAE']=[H].concat(R);
 const names={'Requests':'WAE'};g.byId=(id,ss)=>/^1Jq/.test(id)?{getSheetByName:n=>n==='Requests'?ss.getSheetByName('WAE'):null}:ss;
 tabs['Slack log']=tabs['Slack log'].slice(0,1);tabs['Requests']=[tabs['Requests'][0]];
 const pc=code(T(20,20)+1800);tabs['Portal cards']=[['Link code'],[pc,'','theindianmemes','Dhurandhar x DP Amplification','Approved','','','','','','']];
 const own={};own[L(21,22)]='someoneelse';
 tabs['IG cache']=[['Code']].concat([...new Set(R.flatMap(r=>(r[8]||'').split('\n')).filter(x=>/instagram/.test(x))),'x/p/'+pc].map(u=>{const c=u.split('/p/')[1].replace('/','');return [c,'Carousel','','theindianmemes','','1','','','','','1','','','','','']}));
 const set=(u,o)=>{const c=u.split('/p/')[1].replace('/','');tabs['IG cache'].find(r=>r[0]===c)[3]=o};set(L(19,10),'freshindianmemes');set(L(20,10),'sarcaxmind');set(L(21,22),'someoneelse');set(L(22,10),'indian.standup');
};
