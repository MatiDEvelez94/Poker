const $=s=>document.querySelector(s), app=$('#app'), sock=io();
const AV=['🦊','🐼','🐯','🦁','🐸','🐙','🦉','🐵','🐲','🦄','🐺','🤖'];
const EM=['😎','😂','🔥','👏','Buena mano','Qué suerte'];
let prof=JSON.parse(localStorage.getItem('prof')||'{"name":"","avatar":"🦊"}');
let S=null,prev=null,muted=false,mode='',sel=0,built=false;
const urlRoom=new URLSearchParams(location.search).get('room');

/* ---------- sonidos (WebAudio) ---------- */
let ac;
function snd(f,d=.1,t='sine',v=.15,slide=0){
  if(muted)return;try{ac=ac||new AudioContext();const o=ac.createOscillator(),g=ac.createGain();
  o.type=t;o.frequency.value=f;if(slide)o.frequency.linearRampToValueAtTime(f+slide,ac.currentTime+d);
  g.gain.value=v;g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+d);o.connect(g);g.connect(ac.destination);o.start();o.stop(ac.currentTime+d)}catch(e){}
}
const sDeal=()=>{snd(300,.06,'triangle');setTimeout(()=>snd(380,.06,'triangle'),70)};
const sChip=()=>{snd(1800,.05,'square',.06);setTimeout(()=>snd(2300,.05,'square',.05),50)};
const sCheck=()=>snd(120,.08,'sine',.3);
const sTurn=()=>{snd(660,.15);setTimeout(()=>snd(880,.2),130)};
const sWin=()=>[523,659,784,1046].forEach((f,i)=>setTimeout(()=>snd(f,.25,'triangle'),i*120));

/* ---------- menús ---------- */
function home(){
  mode='';
  app.innerHTML=`<div class="screen"><div class="logo">♠ POKER<span>♥</span></div>
  <button class="pri" id="c">Crear Mesa</button><button id="j">Unirse a Mesa</button></div>`;
  $('#c').onclick=()=>profile('create');$('#j').onclick=()=>profile('join');
  if(urlRoom)profile('join');
}
function profile(m){
  mode=m;
  app.innerHTML=`<div class="screen"><h2>Tu perfil</h2>
  <label>Apodo / Nombre<input id="nm" maxlength="16" value="${prof.name}"></label>
  <label>Avatar (opcional)</label><div class="avs" id="avs"></div>
  <label>O subí tu foto<input type="file" id="file" accept="image/*"></label>
  <button class="pri" id="ok">Continuar</button><button id="bk">Volver</button></div>`;
  const draw=()=>{$('#avs').innerHTML=AV.map(a=>`<div class="av ${prof.avatar===a?'sel':''}" data-a="${a}">${a}</div>`).join('')+
    (prof.avatar.startsWith('data:')?`<div class="av sel"><img src="${prof.avatar}"></div>`:'');
    document.querySelectorAll('#avs [data-a]').forEach(e=>e.onclick=()=>{prof.avatar=e.dataset.a;draw()})};
  draw();
  $('#file').onchange=e=>{const f=e.target.files[0];if(!f)return;const im=new Image();im.onload=()=>{
    const c=document.createElement('canvas');c.width=c.height=96;const x=c.getContext('2d');
    const s=Math.min(im.width,im.height);x.drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,96,96);
    prof.avatar=c.toDataURL('image/jpeg',.7);draw()};im.src=URL.createObjectURL(f)};
  $('#bk').onclick=home;
  $('#ok').onclick=()=>{prof.name=$('#nm').value.trim();if(!prof.name)return alert('Poné un apodo');
    localStorage.setItem('prof',JSON.stringify(prof));m==='create'?createForm():joinForm()};
}
function createForm(){
  app.innerHTML=`<div class="screen"><h2>Crear mesa</h2>
  <label>Nombre de la mesa (opcional)<input id="n"></label>
  <div class="grid2">
  <label>Jugadores máx. (2-9)<input id="max" type="number" value="6" min="2" max="9"></label>
  <label>Fichas iniciales<input id="stack" type="number" value="1000"></label>
  <label>Ciega pequeña<input id="sb" type="number" value="5"></label>
  <label>Ciega grande<input id="bb" type="number" value="10"></label>
  <label>Subir ciegas cada (min, 0 = no)<input id="up" type="number" value="0"></label>
  <label>Recompras por jugador<input id="rb" type="number" value="2"></label></div>
  <label>Tiempo por turno<select id="turn"><option>15</option><option selected>30</option><option>45</option></select></label>
  <button class="pri" id="go">Crear</button><button id="bk">Volver</button></div>`;
  $('#bk').onclick=home;
  $('#go').onclick=()=>sock.emit('create',{prof,cfg:{name:$('#n').value,max:$('#max').value,stack:$('#stack').value,sb:$('#sb').value,bb:$('#bb').value,up:$('#up').value,rebuys:$('#rb').value,turn:$('#turn').value}});
}
function joinForm(){
  app.innerHTML=`<div class="screen"><h2>Unirse a mesa</h2>
  <label>Código de sala<input id="code" maxlength="6" value="${urlRoom||''}" style="text-transform:uppercase"></label>
  <button class="pri" id="go">Entrar</button><button id="bk">Volver</button></div>`;
  $('#bk').onclick=home;
  $('#go').onclick=()=>sock.emit('join',{code:$('#code').value,prof});
}
sock.on('err',m=>alert(m));

/* ---------- cartas ---------- */
const RK=['2','3','4','5','6','7','8','9','10','J','Q','K','A'],SU=['♠','♥','♦','♣'];
function card(id,hl,dim){
  if(id<0)return'<div class="card back">.</div>';
  const s=Math.floor(id/13);
  return`<div class="card ${s===1||s===2?'r':''} ${hl?'hl':''} ${dim?'dim':''}"><span>${RK[id%13]}</span><span>${SU[s]}</span></div>`;
}

/* ---------- mesa ---------- */
function build(){
  built=true;
  app.innerHTML=`<div id="top"><span id="info"></span><span><button id="mute">🔊</button> <button id="help">?</button></span></div>
  <div id="felt"><div id="oval"></div><div id="center"><div id="board"></div><div id="potTxt"></div><div id="msg"></div></div><div id="seats"></div></div>
  <div id="bottom"><div id="hand"></div><div id="mine"></div><div id="ctrl"></div><div id="emo">${EM.map(e=>`<button data-e="${e}">${e}</button>`).join('')}</div></div>`;
  $('#btnChat').style.display='block';
  $('#mute').onclick=e=>{muted=!muted;e.target.textContent=muted?'🔇':'🔊'};
  $('#help').onclick=()=>$('#modal').classList.remove('hide');
  document.querySelectorAll('#emo [data-e]').forEach(b=>b.onclick=()=>sock.emit('emote',b.dataset.e));
}
function avHtml(a){return a.startsWith('data:')?`<img src="${a}">`:a}
function render(){
  if(!built)build();
  const me=S.players.find(p=>p.id===S.me), n=S.players.length, mi=S.players.indexOf(me);
  const url=location.origin+'/?room='+S.code;
  $('#info').innerHTML=`<b>${S.cfg.name}</b> · Código <b>${S.code}</b> · Ciegas ${S.sb}/${S.bb} <button id="cp" style="padding:4px 8px">Copiar link</button>`;
  $('#cp').onclick=()=>{navigator.clipboard?.writeText(url);$('#cp').textContent='¡Copiado!'};

  const hl=new Set([...(S.hand?S.hand.ids:[]),...(S.result?S.result.ids:[])]);
  $('#board').innerHTML=S.board.map(c=>card(c,hl.has(c))).join('');
  $('#potTxt').textContent=S.pot?'Bote: '+S.pot:'';
  let msg='';
  if(S.phase==='lobby')msg=S.host===S.me?`<button class="pri" id="st">Iniciar partida (${n} jug.)</button><div style="margin-top:8px"><button id="ab">➕ Bot</button> <button id="rmb">➖ Bot</button></div>`:'Esperando que el anfitrión inicie...';
  if(S.result)msg=S.result.winners.map(w=>`🏆 ${w.name} +${w.amt} (${w.desc})`).join('<br>');
  $('#msg').innerHTML=msg;if($('#st'))$('#st').onclick=()=>sock.emit('start');
  if($('#ab')){$('#ab').onclick=()=>sock.emit('addBot');$('#rmb').onclick=()=>sock.emit('removeBot')}

  $('#seats').innerHTML=S.players.map((p,i)=>{
    const a=(90+((i-mi+n)%n)*360/n)*Math.PI/180;
    const x=50+44*Math.cos(a),y=50+42*Math.sin(a);
    return`<div class="seat ${p.folded&&p.inHand?'fold':''}" data-id="${p.id}" style="left:${x}%;top:${y}%">
    <div class="ring ${S.cur===p.id?'on':''}" data-r="${p.id}"><div class="av">${avHtml(p.avatar)}</div></div>
    <div class="nm">${p.name}${S.dealer===p.id?'<span class="dlr">D</span>':''}${p.connected?'':' 📴'}</div>
    <div class="stk">${p.stack}</div>
    ${p.id!==S.me?`<div class="sc">${p.cards.map(c=>card(c,hl.has(c))).join('')}</div>`:''}
    <div class="bet">${p.bet?p.bet:''}</div><div class="st">${p.allin&&p.status!=='All-in'?'All-in':p.status}</div></div>`}).join('');

  $('#hand').textContent=S.hand?S.hand.name:'';
  $('#mine').innerHTML=me.cards.map(c=>card(c,hl.has(c),me.folded)).join('');
  controls(me);

  // sonidos por diferencias de estado
  if(prev){
    if(S.board.length>prev.board.length||(S.phase==='hand'&&prev.phase!=='hand'))sDeal();
    if(S.pot>prev.pot)sChip();
    if(S.cur===S.me&&prev.cur!==S.me)sTurn();
    if(S.result&&!prev.result&&S.result.winners.some(w=>w.id===S.me))sWin();
  }
  prev=S;
}
function controls(me){
  const c=$('#ctrl');
  if(me.stack===0&&S.phase!=='lobby'||(me.stack===0&&S.phase==='lobby')){
    const left=S.cfg.rebuys-me.rebuys;
    c.innerHTML=left>0?`<button class="pri" id="rb">Recomprar (${left} disponibles)</button>`:'<div style="text-align:center;color:#8b8f98">Sin recompras: modo espectador</div>';
    if($('#rb'))$('#rb').onclick=()=>sock.emit('rebuy');return;
  }
  if(S.cur!==S.me||S.phase!=='hand'){c.innerHTML='';return}
  const toCall=Math.min(S.curBet-me.bet,me.stack), max=me.bet+me.stack;
  const min=Math.min(S.curBet+S.minRaise,max);
  const pot=S.pot, half=S.curBet+Math.floor((pot+(S.curBet-me.bet))/2), full=S.curBet+pot+(S.curBet-me.bet);
  if(!sel||sel<min||sel>max)sel=min;
  c.innerHTML=`<div class="row"><button class="danger" id="f">Fold</button>
  <button id="k">${toCall>0?'Call '+toCall:'Check'}</button></div>
  ${max>S.curBet?`<div class="row"><button id="h">½ Bote</button><button id="p">Bote</button><button id="a">All-in</button></div>
  <input type="range" id="sl" min="${min}" max="${max}" value="${sel}">
  <button class="pri" id="r">${S.curBet?'Subir a':'Apostar'} <span id="v">${sel}</span></button>`:''}`;
  $('#f').onclick=()=>sock.emit('act',{type:'fold'});
  $('#k').onclick=()=>{sock.emit('act',{type:toCall>0?'call':'check'});if(!toCall)sCheck()};
  if($('#sl')){
    const set=v=>{sel=Math.max(min,Math.min(max,v));$('#sl').value=sel;$('#v').textContent=sel};
    $('#sl').oninput=e=>set(+e.target.value);
    $('#h').onclick=()=>set(half);$('#p').onclick=()=>set(full);$('#a').onclick=()=>set(max);
    $('#r').onclick=()=>{sock.emit('act',{type:'raise',amount:sel});sel=0};
  }
}
sock.on('state',s=>{S=s;render()});

// anillo de tiempo
setInterval(()=>{if(!S||!S.cur)return;const el=document.querySelector(`[data-r="${S.cur}"]`);
  if(el)el.style.setProperty('--p',Math.max(0,Math.min(100,(S.turnEnd-Date.now())/S.turnMs*100)))},100);

/* ---------- chat y emotes ---------- */
$('#btnChat').onclick=()=>$('#chat').classList.toggle('hide');
const send=()=>{const v=$('#chatIn').value.trim();if(v)sock.emit('chat',v);$('#chatIn').value=''};
$('#chatSend').onclick=send;$('#chatIn').onkeydown=e=>{if(e.key==='Enter')send()};
sock.on('chat',m=>{const d=document.createElement('div');d.innerHTML=`<b></b> <span></span>`;
  d.children[0].textContent=m.name+':';d.children[1].textContent=m.text;$('#msgs').append(d);$('#msgs').scrollTop=1e9});
sock.on('emote',({id,e})=>{const s=document.querySelector(`.seat[data-id="${id}"]`);if(!s)return;
  const d=document.createElement('div');d.className='emo';d.textContent=e;if(e.length>2)d.style.fontSize='13px';s.append(d);setTimeout(()=>d.remove(),2000)});
$('#closeModal').onclick=()=>$('#modal').classList.add('hide');
home();
