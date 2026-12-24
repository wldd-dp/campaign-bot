const crypto=require('crypto');
module.exports=(tabs,g)=>{
 const C='C0970SVTHS9',now=Math.floor(Date.now()/1000);const H=tabs['Slack log'][0].concat(['Review']).slice(0,15);
 const T=h=>(now-Math.round(h*3600))+'.100019';const F=t=>g.Utilities.formatDate(new Date(Number(t)*1000),'','dd-MM-yyyy h:mm a');
 const S=g.S={C,T,msgs:[],text:{},fail:{},n:{}};
 const add=(ts,who,text,files,th,extra)=>{const m=Object.assign({ts,user:who,text,thread_ts:th||'',files:(files||[]).map(f=>Object.assign({name:f[0],mimetype:f[1],url_private_download:'slackfile/'+f[2]},f[3]?{thumb_video:'slackfile/'+f[3]}:{}))},extra||{});S.msgs.push(m);return m};S.add=add;
 g.row=m=>[C+'|'+m.ts,"'"+F(m.ts),'#theindianmemes-campaign-dp-team','theindianmemes',m.user,m.text,(m.text.match(/https:\/\/www\.instagram\.com\/\S+/g)||[]).join('\n'),'',m.files.map(f=>f.name).join(', '),m.thread_ts?"'"+m.thread_ts:'',m.thread_ts&&m.thread_ts!==m.ts?'Yes':'No','new','x','',''];
 S.text={brandA:'ZEPTO festival sale lowest prices delivery minutes groceries everything',brandA2:'final creative Zepto groceries ten minutes',vid:'Boat headphones cover text',one:'first image words',two:'second image words'};
 const a=T(30),b=T(29.995),c=T(26),d=T(20);
 add(a,'Asha Rao','Hi team, please take this live on the page today');            // picture comes in the 2nd message of the batch
 add(b,'Asha Rao','',[['a.jpg','image/jpeg','brandA']]);
 add(T(29),'Shivalika Talukdar','draft',[['draft.jpg','image/jpeg','brandA2']],a);add(T(28.5),'Asha Rao','approved, go live',null,a);
 add(c,'Bina Shah','Please post this reel on TIM today',[['v.mp4','video/mp4','x','vid']]);
 add(d,'Chetan Das','Please take this live @Shivalika Talukdar',[['image.png','image/png','one'],['image.png','image/png','two'],['bad.png','image/png','BAD']]);
 if(process.env.LINK)add(T(2),'Shivalika Talukdar','https://www.instagram.com/p/DhZZZZZZZZZ/');
 tabs['Slack log']=[H].concat(S.msgs.map(g.row));
 tabs['IG cache']=[['Code'],['DhZZZZZZZZZ','Post',"'"+F(T(2)),'theindianmemes',"'"+F(T(1)),now-7200,'','','','when your order comes early 😂','1','','','','','']];
 if(process.env.SLIDE)tabs['IG cache'][1][12]='slide 1: '+S.text[process.env.SLIDE];
 tabs['Requests']=[tabs['Requests'][0]];tabs['Media text']=undefined;delete tabs['Media text'];
 const files={};let id=0;const count=k=>S.n[k]=(S.n[k]||0)+1;
 g.Utilities.newBlob=(x,t,n)=>blob(typeof x==='string'?x:'',t,n);g.Utilities.base64EncodeWebSafe=x=>Buffer.from(x).toString('base64');g.Utilities.DigestAlgorithm={};g.Utilities.computeDigest=(a,t)=>[...crypto.createHash('md5').update(t).digest()].map(x=>x>127?x-256:x);
 function blob(txt,type,name){const b={txt,type,name,getBytes:()=>[...Buffer.from(b.txt)],getContentType:()=>b.type,setContentType(t){b.type=t;return b},setName(n){b.name=n;return b},getName:()=>b.name};return b}
 const R=(code,o)=>({getResponseCode:()=>code,getContentText:()=>typeof o==='string'?o:JSON.stringify(o),getHeaders:()=>({}),getBlob:()=>blob(o,'image/jpeg','f')});
 g.ScriptApp.getOAuthToken=()=>'t';
 g.UrlFetchApp.fetch=(u,o)=>{u=String(u);const q=k=>{const m=new RegExp('[?&]'+k+'=([^&]*)').exec(u);return m?decodeURIComponent(m[1]):''};
  if(/conversations\.replies/.test(u)){count('replies');const ts=q('ts');return R(200,{ok:true,messages:S.msgs.filter(m=>m.ts===ts||m.thread_ts===ts)})}
  if(/conversations\.history/.test(u)){count('history');const x=S.msgs.filter(m=>!m.thread_ts||m.thread_ts===m.ts).filter(m=>+m.ts>=+q('oldest')&&+m.ts<=+q('latest')).map(m=>{const r=S.msgs.filter(y=>y.thread_ts===m.ts&&y.ts!==m.ts);return Object.assign({},m,r.length?{reply_count:r.length,latest_reply:r[r.length-1].ts}:{})});return R(200,{ok:true,messages:x.reverse()})}
  if(/users\.conversations/.test(u))return R(200,{ok:true,channels:[{id:C}]});
  if(/users\.info/.test(u))return R(200,{ok:true,user:{real_name:q('user'),profile:{real_name:q('user')}}});
  if(/conversations\.info/.test(u))return R(200,{ok:true,channel:{name:'theindianmemes-campaign-dp-team'}});
  if(/slack\.com\/api/.test(u))return R(200,{ok:true});
  if(/^slackfile\//.test(u)){count('download');const k=u.slice(10);if(k==='BAD')return R(500,'');return R(200,S.text[k]||'?')}
  if(/upload\/drive/.test(u)){const body=Buffer.from((o.payload||[]).map?o.payload.map(x=>x&255):[]).toString();const i='u'+(++id);files[i]=body.split('\r\n\r\n').pop().split('\r\n--')[0];return R(200,{id:i,webViewLink:'drive/'+i})}
  let m;if((m=/files\/(\w+)\/copy/.exec(u))){count('ocr');const i='d'+(++id);files[i]=files[m[1]];return R(200,{id:i})}
  if((m=/files\/(\w+)\/export/.exec(u)))return R(200,files[m[1]]||'');
  if(/drive\/v3\/files\?q=/.test(u))return R(200,{files:[]});
  if(/drive\/v3\/files\?fields=id/.test(u))return R(200,{id:'dir'+(++id)});
  if(/drive\/v3/.test(u))return R(200,'');
  count('other');throw new Error('no net '+u.slice(0,60))};
};
