process.env.SRC='/tmp/live.js';process.env.KEY='x';process.env.SCEN='/home/claude/work/js/wscen.js';
const {r,g,calls}=require('./full3.js');
r.all.forEach(o=>console.log([(o.request||'(no date)').padEnd(19),o.from,o.page,o.campaign,o.deliverable,(o.live||'-').replace('https://www.instagram.com',''),o.type,o.sourceFull,o.status,o.sure===false||o.forClaude?'CHECK':'ok',o.matchedBy,'▸ '+o.notes].join(' | ')));
console.log('smart rows',r.all.length,[...new Set(calls)].slice(0,5));
const W=require('vm').runInContext('WAENTRY',g);
for(const t of ['5:30 PM','5.30pm','5 pm','17:30','12:05 AM','12 PM','25:00','5','05:30:00 pm','p'])process.stdout.write(t+'='+W.clock(t)+'  ');console.log();
for(const t of ['24-12-2026','24/12/26','24 Dec','24th December 2026','2026-12-24','31-11-2026','28 Dec','Dec 24',''])process.stdout.write(t+'='+JSON.stringify(W.day(t))+'  ');console.log();
