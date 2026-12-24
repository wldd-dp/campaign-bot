const run=require('./run.js');
const T0=1796500000;let n=0;const R=[];
const m=(ch,chn,page,who,dt,text,o)=>{o=o||{};n++;const ts=(T0+dt).toFixed(0)+'.'+String(100000+n);R.push([ch+'|'+ts,'','#'+chn,page,who,text,(text.match(/https?:\/\/\S*instagram\S+/g)||[]).join('\n'),'',o.file||'',o.th?"'"+o.th:'',o.th?'Yes':'No','new','','','']);return ts};
const L=c=>'https://www.instagram.com/p/'+c+'/';
// sarcaxmic: Aryan (page team) posts, Pradheeksha posts, a random person's link must not count
let a=m('CS','sarcaxmic','sarcaxmic','Asha Rao',0,'@Aryan please take this live',{file:'v.mp4'});m('CS','sarcaxmic','sarcaxmic','Asha Rao',3000,'like this one '+L('DgAAAAAAAAA'),{th:a});m('CS','sarcaxmic','sarcaxmic','aryan naman yadav',9000,L('DgBBBBBBBBB'),{th:a});
let b=m('CS','sarcaxmic','sarcaxmic','Bina',20000,'New brief please post this',{file:'b.pdf'});m('CS','sarcaxmic','sarcaxmic','Pradheeksha Boopathy',26000,L('DgCCCCCCCCC'),{th:b});
// stopped, asked again in same thread
let c=m('CS','sarcaxmic','sarcaxmic','Chetan',40000,'please take this live',{file:'c.jpg'});m('CS','sarcaxmic','sarcaxmic','Chetan',41000,"now don't post it",{th:c});m('CS','sarcaxmic','sarcaxmic','Chetan',60000,'please take this live now',{th:c,file:'c2.jpg'});m('CS','sarcaxmic','sarcaxmic','aryan naman yadav',70000,L('DgDDDDDDDDD'),{th:c});
// live link as a new message
m('CS','sarcaxmic','sarcaxmic','Divya',100000,'pls take this live',{file:'d.jpg'});m('CS','sarcaxmic','sarcaxmic','aryan naman yadav',103000,L('DgEEEEEEEEE'));
// FIM: two pages named
const P='sarcaxmind / tandoorimemes';let f=m('CF','freshindianmemes-campaigns-dp',P,'Esha',5000,'@Kratika New brief: take this live on sarcaxmind and tandoorimemes',{file:'e.mp4'});m('CF','freshindianmemes-campaigns-dp',P,'Kratika Vyas',9000,L('DgFFFFFFFFF')+' '+L('DgGGGGGGGGG'),{th:f});
let g=m('CF','freshindianmemes-campaigns-dp','FIM channel – page not mentioned','Farid',50000,'please post this',{file:'g.jpg'});m('CF','freshindianmemes-campaigns-dp','FIM channel – page not mentioned','Kratika Vyas',52000,L('DgHHHHHHHHH'),{th:g});
m('CF','freshindianmemes-campaigns-dp','freshindianmemes','Gita',70000,'good morning all, hope you are well today');
// TIM: page named in thread, that channel exists with no ask there
let h=m('CT','theindianmemes-campaign-dp-team','theindianmemes','Hari',7000,'@Shivalika please take this live',{file:'h.jpg'});m('CT','theindianmemes-campaign-dp-team','theindianmemes','Hari',7500,'please post this on sarcaxmic too',{th:h});m('CT','theindianmemes-campaign-dp-team','theindianmemes','Supriya',9000,L('DgIIIIIIIII'),{th:h});
// brand's own post posted by the team
m('CT','theindianmemes-campaign-dp-team','theindianmemes','Shivalika Talukdar',9100,'ref '+L('DgJJJJJJJJJ'));
const own={DgFFFFFFFFF:'sarcaxmind',DgGGGGGGGGG:'tandoorimemes',DgHHHHHHHHH:'totalchutzpa',DgJJJJJJJJJ:'cokeindia',DgBBBBBBBBB:'sarcaxmic'};
const fs=require('fs');const r=(()=>{const ctx=run.ctx;return ctx.SLACK2.build(R,{workspace:'w',pageUsers:ctx.PAGE_USERS,fimPages:['freshindianmemes','sarcaxmind','tandoorimemes','totalchutzpa'],words:{},team:[],ownerOf:c=>own[c]||'',portal:{},known:{}})})();
r.requests.forEach(o=>console.log(o.key,'|',o.page,'|',o.from,'|',o.status,'|',o.live.slice(26),'|',o.matchedBy,'|',o.sure,'|',o.notes));console.log('skipped',r.skipped.map(x=>[x.from,x.text.slice(0,40),x.unsure]));
