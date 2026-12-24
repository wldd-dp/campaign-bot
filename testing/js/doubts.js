// doubt DMs with a fake Slack: who gets them, the text, answers by thread / number / own words, nothing twice, nothing while paused or at night
const fs=require('fs'),vm=require('vm');
function world(src,hour,fail){const posts=[],tabs={},logs=[];
 const mk=n=>({getLastRow:()=>tabs[n].length,getRange:(r,c,h,w)=>({getValues:()=>Array.from({length:h||1},(_,i)=>Array.from({length:w||1},(_,k)=>((tabs[n][r-1+i]||[])[c-1+k])??'')),setValue(v){(tabs[n][r-1]=tabs[n][r-1]||[])[c-1]=v}})});
 const g={console,Date,Logger:{log:m=>logs.push(String(m))},Utilities:{formatDate:(d,z,f)=>f==='H'?String(hour):'24-12-2026 3:10 PM',sleep(){}},SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:n=>tabs[n]?mk(n):null}),flush(){}},
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},CacheService:{getScriptCache:()=>({get:k=>({u_U097Q6S7CSU:'Shivalika Talukdar',u_U0BARFAHDL5:'Ritik Sahu'})[k]||null,put(){}})},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null,setProperty(){}})},
  UrlFetchApp:{fetch:(u,o)=>{if(!o.payload)return{getResponseCode:()=>200,getContentText:()=>'{"ok":true}'};const b=JSON.parse(o.payload);if(fail&&fail[b.channel]-->0)return{getContentText:()=>'{"ok":false,"error":"x"}'};posts.push(b);return{getContentText:()=>JSON.stringify({ok:true,channel:'D'+b.channel.replace(/^D/,''),ts:'17.'+posts.length})}}}};
 vm.createContext(g);vm.runInContext(fs.readFileSync(src,'utf8')+';this.X=DOUBTS;this.H=DOUBT_HEADERS;this.PU=PAGE_USERS;this.PM=PAGE_MANAGERS',g);return{g,posts,tabs,logs}}
const row=(id,pg,o)=>[id,'','%'.replace('%',pg),'Tyohaar Maxxing','k','16 Oct, 4:12 PM, Shanu: "Tyohaar maxxing, dedicated carousel" @channel\n16 Oct, 5:59 PM, Chanda: link 1\n17 Oct, 12:11 PM, Shanu: "Dedicated carousel post tha"\n17 Oct, 2:03 PM, Chanda: link 2','Which link is the final one?',o??'https://www.instagram.com/p/AAA/\nhttps://www.instagram.com/p/BBB/','New','','',''];
let bad=0;const ok=(n,c)=>{console.log((c?'ok   ':'FAIL ')+n);if(!c)bad++};
let w=world('/tmp/live.js',15);ok('no tab: nothing happens',w.g.X.send()===0&&!w.g.X.reply({user:'U1',channel:'D1',text:'1'}).handled);
w.tabs.Doubts=[w.g.H,row('1','theindianmemes'),row('2','sarcastic.ind'),row('3','_relatablegram_'),row('4','sarcaxmic / theindianmemes'),row('5','unknown.page','')];
w.g.X.send();const to=w.posts.map(p=>p.channel);console.log('\n'+w.posts[0].text+'\n');
ok('manager + Ritik, Ritik once: '+to.join(' '),to.join()==='U097Q6S7CSU,U0BARFAHDL5,U096UH1VANS,U0BARFAHDL5,U0BARFAHDL5,U097Q6S7CSU,U0BARFAHDL5,U0BARFAHDL5');
ok('nobody pinged by quoted text',!w.posts.some(p=>/@channel/.test(p.text)));ok('second run sends nothing',w.g.X.send()===0);
const T=w.tabs.Doubts,A=n=>[T[n][8],T[n][10]].join(' | ');
ok('several open, no thread: asked to use the thread',w.g.X.reply({user:'U097Q6S7CSU',channel:'DU097Q6S7CSU',text:'2'}).handled&&!T[1][10]&&/open questions/.test(w.posts.at(-1).text));
w.g.X.reply({user:'U097Q6S7CSU',channel:'DU097Q6S7CSU',thread:'17.1',text:'2'});ok('thread + number: '+A(1),/^Answered \| Shivalika Talukdar .*: 2 = https.*BBB/.test(A(1)));
T[1][11]='x';w.g.X.reply({user:'U0BARFAHDL5',channel:'DU0BARFAHDL5',thread:'17.2',text:'both are final\nkeep the first'});ok('second person, own words: '+T[1][10].split('\n')[1],/Ritik Sahu.*both are final \/ keep/.test(T[1][10])&&T[1][11]==='');
w.g.X.reply({user:'U0BARFAHDL5',channel:'DU0BARFAHDL5',thread:'17.4',text:'7'});ok('number that is no option: asked again',!T[2][10]&&/1 to 2/.test(w.posts.at(-1).text));
ok('Ritik typing a command is still a command',!w.g.X.reply({user:'U0BARFAHDL5',channel:'DU0BARFAHDL5',text:'status'}).handled&&!w.g.X.reply({user:'U0BARFAHDL5',channel:'DU0BARFAHDL5',text:'backfill'}).handled);
ok('one open, no thread, own words',w.g.X.reply({user:'U096UH1VANS',channel:'DU096UH1VANS',text:'the second one'}).handled&&/the second one/.test(T[2][10]));
ok('stranger is not an answer',!w.g.X.reply({user:'U9',channel:'DU9',text:'1'}).handled);
w=world('/tmp/live.js',15,{U0BARFAHDL5:1});w.tabs.Doubts=[w.g.H,row('1','theindianmemes')];w.g.X.send();const s1=w.tabs.Doubts[1][8];w.g.X.send();ok('one failed: only that one is sent again ('+s1+' → '+w.tabs.Doubts[1][8]+')',s1==='Sending'&&w.tabs.Doubts[1][8]==='Sent'&&w.posts.filter(p=>p.channel==='U097Q6S7CSU').length===1&&w.posts.filter(p=>p.channel==='U0BARFAHDL5').length===1);
w=world('/tmp/live.js',23);w.tabs.Doubts=[w.g.H,row('1','theindianmemes')];ok('11 PM: waits',w.g.X.send()===0&&!w.posts.length);
w=world(process.argv[2]||'/home/claude/campaign-bot/apps-script/Code.gs',15);w.tabs.Doubts=[w.g.H,row('1','theindianmemes')];ok('paused (as it is now): nobody gets anything',w.g.X.send()===0&&!w.posts.length);
ok('every page has a manager: '+w.g.PU.filter(p=>!w.g.PM[p]),w.g.PU.every(p=>w.g.PM[p]));
console.log(bad?bad+' FAILED':'all passed');
