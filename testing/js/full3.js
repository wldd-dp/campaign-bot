// runs the bot's own draftRows() end to end with fake Google services: caption check, portal, notes, source – on the real TIM log
const fs=require('fs'),vm=require('vm');
const load=f=>{const j=JSON.parse(fs.readFileSync(f));return j.values||(Array.isArray(j)&&Array.isArray(j[0])?j:JSON.parse(j[0].text).values)};
const log=load('/home/claude/work/log2.json').map(r=>{r=r.slice();while(r.length<15)r.push('');return r}),dash=load('/home/claude/work/dash.json').map(r=>{r=r.slice();while(r.length<19)r.push('');return r});
const CAP=process.env.CAP?JSON.parse(process.env.CAP):{};const tabs={'Slack log':log,'Requests':dash};const props={};const calls=[];
if(process.env.DROP)tabs['Slack log']=log.map(r=>r);
const mk=n=>({getName:()=>n,getLastRow:()=>(tabs[n]||[]).length,getLastColumn:()=>20,appendRow(row){(tabs[n]=tabs[n]||[]).push(row.slice())},setFrozenRows(){},clearContents(){tabs[n]=[]},getSheetId:()=>1,
 getRange:(r,c,h,w)=>({getDisplayValues(){return this.getValues().map(r=>r.map(String))},getValue:()=>((tabs[n]||[])[r-1]||[])[c-1]||'',getValues:()=>Array.from({length:h||1},(_,i)=>Array.from({length:w||1},(_,k)=>{const v=((tabs[n]||[])[r-1+i]||[])[c-1+k];return v===undefined?'':v})),
  setValues:v=>{const t=tabs[n]=tabs[n]||[];v.forEach((row,i)=>{const x=t[r-1+i]=t[r-1+i]||[];row.forEach((y,k)=>x[c-1+k]=y)})},setValue(v){this.setValues([[v]])},setNumberFormat(){return this},setFontWeight(){return this},setWrap(){return this}})});
const ss={getSheetByName:n=>tabs[n]?mk(n):null,insertSheet:n=>{tabs[n]=[];return mk(n)},getSheets:()=>Object.keys(tabs).map(mk)};
const fmtD=(d,z,f)=>{const x=new Date(d.getTime()+19800000),p=n=>String(n).padStart(2,'0'),h=x.getUTCHours();const dd=p(x.getUTCDate())+'-'+p(x.getUTCMonth()+1)+'-'+x.getUTCFullYear();return f==='yyyy-MM-dd'?x.toISOString().slice(0,10):dd+' '+(h%12||12)+':'+p(x.getUTCMinutes())+' '+(h>=12?'PM':'AM')};
const g={console,BigInt,Date,Logger:{log:m=>calls.push(String(m).slice(0,200))},Utilities:{formatDate:fmtD,sleep(){},base64Encode:x=>x},SpreadsheetApp:{getActiveSpreadsheet:()=>ss,openById:id=>g.byId?g.byId(id,ss):ss,flush(){}},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>{props[k]=String(v)},deleteProperty:k=>{delete props[k]},getProperties:()=>({}),setProperties(){} })},
 CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},LockService:{getScriptLock:()=>({waitLock(){},tryLock:()=>true,releaseLock(){}})},ScriptApp:{getProjectTriggers:()=>[],deleteTrigger(){},newTrigger:()=>({timeBased:()=>({after:()=>({create(){}})})})},
 UrlFetchApp:{fetch:u=>{calls.push('FETCH '+String(u).slice(0,90));throw new Error('no network in test')}},ContentService:{},DriveApp:{}};
vm.createContext(g);let src=fs.readFileSync(process.env.SRC||'/home/claude/campaign-bot/apps-script/Code.gs','utf8');
vm.runInContext(src+`;this.D=draftRows;this.W=writeSmartTab;this.CONFIG=CONFIG;this.IGT=IG_CACHE_TAB;this.setCache=c=>{igCache.cached=null};this.SLACK2X=SLACK2.links;`,g);
g.CONFIG.SCRAPE_KEY=process.env.KEY||'';
if(process.env.SCEN)require(process.env.SCEN)(tabs,g,load);
const r=g.D(true);const w=g.W(r.all,r.slack,r.wa);
module.exports={r,tabs,calls,g};
if(require.main===module){console.log('draft rows',w.total,'| log lines',[...new Set(calls)].slice(0,12));const t=tabs['Smart requests'];console.log(t[0].join(' | '));t.slice(-6).forEach(x=>console.log(x.map(y=>String(y).replace(/\n/g,' ').slice(0,46)).join(' | ')))}
