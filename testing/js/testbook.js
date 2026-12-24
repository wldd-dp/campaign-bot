// test phase: every write goes to the temporary sheet, the real dashboard is never opened, the real Slack log still gets new messages, only Ritik gets doubts; Yash's link on Slack counts
const fs=require('fs'),vm=require('vm');const TB='1pIWxjgZUvh0QCKp2GDSRMdVjT2mfgQXL2-J-OMmKpAQ',opened=[],books={active:{'Slack log':[['h'],['C1|100.1']]},[TB]:{'Slack log':[['h'],['C1|100.1'],['C1|100.2']],Requests:[['A','B, "x"\ny'],['1',''],['','']]}};
const mk=(b,n)=>({getLastRow:()=>books[b][n].length,getDataRange:()=>({getDisplayValues:()=>books[b][n].map(r=>r.slice())}),getRange:(r,c,h,w)=>({getValue:()=>'Review',getValues:()=>books[b][n].slice(r-1,r-1+(h||1)).map(x=>Array.from({length:w||1},(_,k)=>x[c-1+k]??'')),setValues:v=>v.forEach((x,i)=>books[b][n][r-1+i]=x)})});
const bk=b=>({getSheetByName:n=>books[b][n]?mk(b,n):null});
const g={console,Date,Logger:{log(){}},Utilities:{formatDate:()=>'x',sleep(){}},SpreadsheetApp:{getActiveSpreadsheet:()=>bk('active'),openById:id=>{opened.push(id);return bk(id)}},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null,setProperty(){},getProperties:()=>({})})},CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}};
vm.createContext(g);vm.runInContext(fs.readFileSync(__dirname+'/../../apps-script/Code.gs','utf8')+';this.C=CONFIG;this.S2=SLACK2;this.DB=DOUBTS;this.PU=PAGE_USERS',g);
let bad=0;const ok=(n,c)=>{console.log((c?'ok   ':'FAIL ')+n);if(!c)bad++};
ok('dashboard = temporary sheet',g.C.DASH_ID===TB);g.book_().getSheetByName('Slack log');ok('bot sheet = temporary sheet',opened.join()===TB);
g.mirrorLog_([['C1|100.1'],['C1|100.3']]);ok('real log gets only the new message',books.active['Slack log'].map(r=>r[0]).join()==='h,C1|100.1,C1|100.3');
ok('website tab as csv',JSON.stringify(g.testTab_('Requests').csv)===JSON.stringify('A,"B, ""x""\ny"\n1,'));ok('Slack log is not readable from the website',!g.testTab_('Slack log').ok);
ok('doubts only to Ritik',g.DB.people('sarcastic.ind').join()==='U0BARFAHDL5');
const code=t=>{let n=(BigInt(t*1000)-1314220021721n)<<23n;const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';let s='';while(n>0n){s=A[Number(n&63n)]+s;n>>=6n}return s};
const T=1797900000,run=who=>{const c=code(T+3000),row=(t,f,x,l,th,fl)=>['C0970SVTHS9|'+t+'.000100','x','#theindianmemes-campaign-dp-team','theindianmemes',f,x,l||'','',fl||'',th?"'"+T+'.000100':'',th?'Yes':'No','new','','','Yes'];
 return g.S2.build([row(T,'Asha Rao','Hi @Chanda please take this live on sarcastic.ind','','', 'a.jpg'),row(T+3600,who,'https://www.instagram.com/p/'+c+'/','https://www.instagram.com/p/'+c+'/',1)],{workspace:'w',pageUsers:g.PU,portal:{},known:{},portalNames:{},fimPages:[],ownerOf:()=>'sarcastic.ind'}).requests.map(q=>q.page+' '+q.status+' '+q.from).join(' | ')};
console.log('     Yash:',run('Yash'),'\n     Yash Ghadge:',run('Yash Ghadge'));ok('Yash posts it: live for sarcastic.ind',/sarcastic\.ind Live Asha/.test(run('Yash')));ok('Yash Ghadge posts it: not a live link',!/Live/.test(run('Yash Ghadge')));
console.log(bad?bad+' FAILED':'all passed');
