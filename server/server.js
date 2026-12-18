const express=require('express'),http=require('http'),path=require('path'),crypto=require('crypto');
const {Server}=require('socket.io');
const {best,cmp}=require('./poker');
const app=express();
app.use(express.static(path.join(__dirname,'../public')));
const srv=http.createServer(app);
const io=new Server(srv,{maxHttpBufferSize:2e5});
const rooms={};
const rnd=n=>crypto.randomInt(n);
const clamp=(v,a,b,d)=>{v=Math.floor(+v);return isNaN(v)?d:Math.max(a,Math.min(b,v))};
const newCode=()=>{const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let c;do{c=Array.from({length:6},()=>a[rnd(a.length)]).join('')}while(rooms[c]);return c};
const shuffle=()=>{const d=[...Array(52).keys()];for(let i=51;i>0;i--){const j=rnd(i+1);[d[i],d[j]]=[d[j],d[i]]}return d};

const live=r=>r.players.filter(p=>p.inHand&&!p.folded);
const canAct=p=>p.inHand&&!p.folded&&!p.allin;
const nextIdx=(r,from,pred)=>{const n=r.players.length;for(let k=1;k<=n;k++){const i=(from+k)%n;if(pred(r.players[i]))return i}return -1};
const potTotal=r=>r.players.reduce((s,p)=>s+p.total,0);
function chip(p,a){a=Math.min(a,p.stack);p.stack-=a;p.bet+=a;p.total+=a;if(p.stack===0)p.allin=true}

function view(r,p){
  const ca=p.hole.length&&!p.folded?best([...p.hole,...r.board]):null;
  return {
    code:r.code,cfg:r.cfg,phase:r.phase,host:r.host,sb:r.sb,bb:r.bb,board:r.board,pot:potTotal(r),
    cur:r.players[r.cur]?.id,turnEnd:r.turnEnd,turnMs:r.cfg.turn*1000,dealer:r.dealerId,result:r.result,
    me:p.id,curBet:r.currentBet,minRaise:r.minRaise,
    players:r.players.map(q=>({
      id:q.id,name:q.name,avatar:q.avatar,stack:q.stack,bet:q.bet,folded:q.folded,allin:q.allin,
      inHand:q.inHand,status:q.status,rebuys:q.rebuys,connected:q.connected,
      cards:q.id===p.id?q.hole:(r.showdown&&q.inHand&&!q.folded?q.hole:(q.inHand&&!q.folded&&q.hole.length?[-1,-1]:[]))
    })),
    hand:ca?{name:ca.name,ids:ca.ids}:null
  };
}
function push(r){r.players.forEach(p=>io.to(p.id).emit('state',view(r,p)))}

function arm(r){
  clearTimeout(r.timer);
  const p=r.players[r.cur]; if(!p)return;
  r.turnEnd=Date.now()+r.cfg.turn*1000;
  if(p.isBot){r.timer=setTimeout(()=>botAct(r,p),800+rnd(1300));return}
  r.timer=setTimeout(()=>{
    const q=r.players[r.cur]; if(!q||q!==p)return;
    doAct(r,q,r.currentBet-q.bet>0?'fold':'check');
  },p.connected?r.cfg.turn*1000+300:400);
}

/* ---------- bots ---------- */
function strength(r,p){
  if(!r.board.length){
    const a=p.hole[0]%13+2,b=p.hole[1]%13+2,hi=Math.max(a,b),lo=Math.min(a,b);
    if(a===b)return .5+a/14*.45;
    const suited=Math.floor(p.hole[0]/13)===Math.floor(p.hole[1]/13);
    return Math.min(.9,(hi+lo)/28*.6+(suited?.06:0)+(hi-lo<=2?.05:0));
  }
  const b=best([...p.hole,...r.board]),c=b.score[0];
  if(c===0)return .12+b.score[1]/14*.1;
  if(c===1)return .35+b.score[1]/14*.25;
  return [0,0,.65,.75,.85,.88,.93,.97,1][c];
}
function botAct(r,p){
  if(r.phase!=='hand'||r.players[r.cur]!==p)return;
  const s=strength(r,p)+(Math.random()-.5)*.16;
  const toCall=Math.min(r.currentBet-p.bet,p.stack),pot=potTotal(r),max=p.bet+p.stack;
  const raiseTo=f=>{let t=r.currentBet+Math.max(r.minRaise,Math.round(pot*f));t=Math.min(t,max);return t>=max*.7?max:t};
  if(toCall<=0){
    if(s>.62||Math.random()<.07)return doAct(r,p,'raise',raiseTo(.4+Math.random()*.4));
    return doAct(r,p,'check');
  }
  const need=toCall/(pot+toCall);
  if(s>.85&&Math.random()<.6)return doAct(r,p,'raise',raiseTo(.7+Math.random()*.5));
  if(s>=need+.12||(toCall<=r.bb&&s>.2)||Math.random()<.05)return doAct(r,p,'call');
  doAct(r,p,'fold');
}

function startHand(r){
  clearTimeout(r.nextT);
  r.players=r.players.filter(p=>p.connected);
  if(!r.players.length){delete rooms[r.code];return}
  if(!r.players.some(p=>!p.isBot)){clearTimeout(r.timer);delete rooms[r.code];return}
  if(!r.players.some(p=>p.id===r.host))r.host=r.players.find(p=>!p.isBot).id;
  r.players.forEach(p=>{
    if((p.pending||p.isBot)&&p.stack===0&&p.rebuys<r.cfg.rebuys){p.stack=r.cfg.stack;p.rebuys++}
    p.pending=false;
  });
  r.players=r.players.filter(p=>!(p.isBot&&p.stack===0));
  if(r.cfg.up&&Date.now()-r.lastUp>=r.cfg.up*60000){r.sb*=2;r.bb*=2;r.lastUp=Date.now()}
  const act=r.players.filter(p=>p.stack>0);
  if(act.length<2){r.phase='lobby';r.result=null;r.showdown=false;r.cur=-1;r.board=[];r.players.forEach(p=>{p.hole=[];p.inHand=false;p.bet=0;p.status=''});return push(r)}
  r.players.forEach(p=>{p.hole=[];p.bet=0;p.total=0;p.allin=false;p.acted=false;p.status='';p.inHand=p.stack>0;p.folded=!p.inHand});
  const di=r.players.findIndex(p=>p.id===r.dealerId);
  r.dealer=nextIdx(r,di,p=>p.inHand);
  r.dealerId=r.players[r.dealer].id;
  const sbI=act.length===2?r.dealer:nextIdx(r,r.dealer,p=>p.inHand);
  const bbI=nextIdx(r,sbI,p=>p.inHand);
  chip(r.players[sbI],r.sb);chip(r.players[bbI],r.bb);
  r.players[sbI].status='SB';r.players[bbI].status='BB';
  r.deck=shuffle();r.board=[];r.result=null;r.showdown=false;r.phase='hand';
  r.players.forEach(p=>{if(p.inHand)p.hole=[r.deck.pop(),r.deck.pop()]});
  r.currentBet=r.bb;r.minRaise=r.bb;r.cur=bbI;
  advance(r);
}

function advance(r){
  const lv=live(r);
  if(lv.length===1)return finish(r);
  const ca=lv.filter(canAct);
  const need=ca.filter(p=>!p.acted||p.bet<r.currentBet);
  const done=!need.length||(ca.length<=1&&ca.every(p=>p.bet>=r.currentBet));
  if(!done){r.cur=nextIdx(r,r.cur,p=>need.includes(p));arm(r);return push(r)}
  if(r.board.length===5)return showdown(r);
  nextStreet(r);
}
function nextStreet(r){
  r.players.forEach(p=>{p.bet=0;p.acted=false;if(!p.folded&&!p.allin)p.status=''});
  r.currentBet=0;r.minRaise=r.bb;
  const n=r.board.length===0?3:1;
  for(let i=0;i<n;i++)r.board.push(r.deck.pop());
  clearTimeout(r.timer);
  const ca=live(r).filter(canAct);
  if(ca.length>=2){r.cur=nextIdx(r,r.dealer,canAct);arm(r);push(r)}
  else{r.cur=-1;push(r);r.nextT=setTimeout(()=>{if(r.phase==='hand')advance(r)},1300)}
}

function doAct(r,p,type,amt){
  const toCall=r.currentBet-p.bet;
  if(type==='check'&&toCall>0)return;
  if(type==='raise'){
    const max=p.bet+p.stack;amt=Math.min(Math.floor(amt)||0,max);
    if(amt<=r.currentBet)type='call';
    else if(amt<r.currentBet+r.minRaise&&amt<max)return;
  }
  clearTimeout(r.timer);
  if(type==='fold'){p.folded=true;p.status='Fold'}
  else if(type==='check'){p.status='Check'}
  else if(type==='call'){chip(p,toCall);p.status=p.allin?'All-in':'Call'}
  else if(type==='raise'){
    chip(p,amt-p.bet);
    const inc=p.bet-r.currentBet;
    if(inc>=r.minRaise){r.minRaise=inc;r.players.forEach(q=>{if(q!==p&&canAct(q))q.acted=false})}
    r.currentBet=p.bet;p.status=p.allin?'All-in':(r.currentBet>0?'Raise':'Bet');
  } else return;
  p.acted=true;
  advance(r);
}

function pots(r){
  const lv=[...new Set(r.players.filter(p=>p.inHand&&!p.folded).map(p=>p.total))].sort((a,b)=>a-b);
  let prev=0;const out=[];
  lv.forEach(L=>{
    let amt=0;r.players.forEach(p=>{amt+=Math.max(0,Math.min(p.total,L)-prev)});
    const el=r.players.filter(p=>p.inHand&&!p.folded&&p.total>=L);
    if(amt>0&&el.length)out.push({amt,el});prev=L;
  });
  const left=potTotal(r)-out.reduce((s,x)=>s+x.amt,0);
  if(left>0&&out.length)out[out.length-1].amt+=left;
  return out;
}
function showdown(r){
  r.showdown=true;
  const sc={};live(r).forEach(p=>sc[p.id]=best([...p.hole,...r.board]));
  const win={};
  pots(r).forEach(({amt,el})=>{
    let w=[],b=null;
    el.forEach(p=>{const c=b?cmp(sc[p.id].score,b):1;if(c>0){b=sc[p.id].score;w=[p]}else if(c===0)w.push(p)});
    const s=Math.floor(amt/w.length);
    w.forEach((p,i)=>{const a=s+(i===0?amt-s*w.length:0);p.stack+=a;win[p.id]=(win[p.id]||0)+a});
  });
  const ws=Object.keys(win).map(id=>{const p=r.players.find(x=>x.id===id);return{id,name:p.name,amt:win[id],desc:sc[id].name}});
  r.result={winners:ws,ids:sc[ws[0].id].ids};
  end(r);
}
function finish(r){
  const w=live(r)[0];const amt=potTotal(r);w.stack+=amt;
  r.result={winners:[{id:w.id,name:w.name,amt,desc:'Todos se retiraron'}],ids:[]};
  end(r);
}
function end(r){
  clearTimeout(r.timer);r.phase='between';r.cur=-1;
  r.players.forEach(p=>{p.bet=0});
  push(r);
  r.nextT=setTimeout(()=>startHand(r),6500);
}

function addPlayer(r,sock,prof){
  const p={id:sock.id,name:String(prof.name||'Jugador').slice(0,16),avatar:String(prof.avatar||'🙂').slice(0,60000),
    stack:r.cfg.stack,rebuys:0,hole:[],bet:0,total:0,folded:true,allin:false,acted:false,inHand:false,status:'',connected:true,pending:false};
  r.players.push(p);sock.join(r.code);sock.room=r.code;
}

io.on('connection',sock=>{
  sock.on('create',({cfg,prof})=>{
    const c={
      name:String(cfg.name||'Mesa').slice(0,24),max:clamp(cfg.max,2,9,6),stack:clamp(cfg.stack,100,1e7,1000),
      sb:clamp(cfg.sb,1,1e6,5),bb:0,up:clamp(cfg.up,0,120,0),rebuys:clamp(cfg.rebuys,0,20,2),turn:clamp(cfg.turn,10,120,30)
    };
    c.bb=clamp(cfg.bb,c.sb,1e6,c.sb*2);
    const r={code:newCode(),cfg:c,players:[],host:sock.id,phase:'lobby',sb:c.sb,bb:c.bb,board:[],dealerId:null,dealer:-1,cur:-1,lastUp:Date.now(),showdown:false};
    rooms[r.code]=r;addPlayer(r,sock,prof);push(r);
  });
  sock.on('join',({code,prof})=>{
    const r=rooms[String(code||'').toUpperCase().trim()];
    if(!r)return sock.emit('err','No existe esa mesa');
    if(r.players.length>=r.cfg.max)return sock.emit('err','La mesa está llena');
    addPlayer(r,sock,prof);push(r);
  });
  sock.on('addBot',()=>{
    const r=rooms[sock.room];if(!r||r.host!==sock.id||r.players.length>=r.cfg.max)return;
    const BN=['Lucho','Tati','Chino','Fede','Nacho','Maru','Pipo','Gordo','Vale'];
    r.players.push({id:'bot-'+crypto.randomBytes(4).toString('hex'),isBot:true,name:'Bot '+BN[rnd(BN.length)],avatar:'🤖',
      stack:r.cfg.stack,rebuys:0,hole:[],bet:0,total:0,folded:true,allin:false,acted:false,inHand:false,status:'',connected:true,pending:false});
    push(r);
  });
  sock.on('removeBot',()=>{
    const r=rooms[sock.room];if(!r||r.host!==sock.id||r.phase==='hand')return;
    const i=r.players.map(p=>p.isBot).lastIndexOf(true);if(i<0)return;
    r.players.splice(i,1);push(r);
  });
  sock.on('start',()=>{
    const r=rooms[sock.room];
    if(r&&r.phase==='lobby'&&r.host===sock.id&&r.players.filter(p=>p.stack>0).length>=2)startHand(r);
  });
  sock.on('act',({type,amount})=>{
    const r=rooms[sock.room];if(!r||r.phase!=='hand')return;
    const p=r.players[r.cur];if(!p||p.id!==sock.id)return;
    doAct(r,p,type,+amount);
  });
  sock.on('rebuy',()=>{
    const r=rooms[sock.room];if(!r)return;
    const p=r.players.find(x=>x.id===sock.id);
    if(!p||p.stack>0||p.rebuys>=r.cfg.rebuys)return;
    if(r.phase==='hand'&&p.inHand){p.pending=true}else{p.stack=r.cfg.stack;p.rebuys++}
    push(r);
  });
  sock.on('chat',t=>{if(sock.room){const r=rooms[sock.room];const p=r?.players.find(x=>x.id===sock.id);if(p)io.to(sock.room).emit('chat',{name:p.name,text:String(t).slice(0,200)})}});
  sock.on('emote',e=>{if(sock.room)io.to(sock.room).emit('emote',{id:sock.id,e:String(e).slice(0,20)})});
  sock.on('disconnect',()=>{
    const r=rooms[sock.room];if(!r)return;
    const p=r.players.find(x=>x.id===sock.id);if(!p)return;
    p.connected=false;
    if(r.phase==='hand'&&r.players[r.cur]===p)doAct(r,p,r.currentBet-p.bet>0?'fold':'check');
    else if(r.phase!=='hand'){r.players=r.players.filter(x=>x.connected);if(!r.players.some(x=>!x.isBot))return delete rooms[r.code];if(r.host===sock.id)r.host=r.players.find(x=>!x.isBot).id;push(r)}
  });
});
srv.listen(process.env.PORT||3000,()=>console.log('Póker en http://localhost:'+(process.env.PORT||3000)));
