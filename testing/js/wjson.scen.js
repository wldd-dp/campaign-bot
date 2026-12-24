module.exports=(tabs,g,load)=>{tabs['Slack log']=tabs['Slack log'].slice(0,1);const extra=JSON.parse(require('fs').readFileSync('/home/claude/work/capx.json'));
 const c=load('/home/claude/work/igcache2.json').map(r=>{r=r.slice();while(r.length<16)r.push('');if(extra[r[0]])r[9]=extra[r[0]];return r});tabs['IG cache']=[['Code']].concat(c.filter(r=>r[0]!=='Code'));tabs['WhatsApp log']=[];};
