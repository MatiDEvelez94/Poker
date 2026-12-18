const N={14:'As',13:'Rey',12:'Reina',11:'Jota',10:'Diez',9:'Nueve',8:'Ocho',7:'Siete',6:'Seis',5:'Cinco',4:'Cuatro',3:'Tres',2:'Dos'};
const P={14:'Ases',13:'Reyes',12:'Reinas',11:'Jotas',10:'Dieces',9:'Nueves',8:'Ochos',7:'Sietes',6:'Seises',5:'Cincos',4:'Cuatros',3:'Treses',2:'Doses'};
const rk=c=>2+c%13, st=c=>Math.floor(c/13);

// Evalúa hasta 5 cartas (ids 0..51). Devuelve {score:[...], name}
function ev(cs){
  const r=cs.map(rk).sort((a,b)=>b-a);
  const cnt={}; r.forEach(x=>cnt[x]=(cnt[x]||0)+1);
  const g=Object.keys(cnt).map(Number).sort((a,b)=>cnt[b]-cnt[a]||b-a);
  const n=cs.length;
  const fl=n===5&&cs.every(c=>st(c)===st(cs[0]));
  let sh=0;
  if(n===5&&g.length===5){ if(r[0]-r[4]===4)sh=r[0]; else if(r[0]===14&&r[1]===5)sh=5; }
  const c0=cnt[g[0]], c1=g[1]?cnt[g[1]]:0;
  let cat,name,key=g;
  if(sh&&fl){cat=8;key=[sh];name=sh===14?'Escalera real':'Escalera de color al '+N[sh]}
  else if(c0===4){cat=7;name='Póker de '+P[g[0]]}
  else if(c0===3&&c1===2){cat=6;name='Full House: '+P[g[0]]+' y '+P[g[1]]}
  else if(fl){cat=5;key=r;name='Color al '+N[r[0]]}
  else if(sh){cat=4;key=[sh];name='Escalera al '+N[sh]}
  else if(c0===3){cat=3;name='Trío de '+P[g[0]]}
  else if(c0===2&&c1===2){cat=2;name='Doble Par: '+P[g[0]]+' y '+P[g[1]]}
  else if(c0===2){cat=1;name='Par de '+P[g[0]]}
  else {cat=0;name='Carta alta: '+N[r[0]]}
  return {score:[cat,...key],name};
}
function cmp(a,b){
  for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]||0)-(b[i]||0);if(d)return d}
  return 0;
}
function combos(a,k,s=0,cur=[],out=[]){
  if(cur.length===k){out.push(cur.slice());return out}
  for(let i=s;i<a.length;i++){cur.push(a[i]);combos(a,k,i+1,cur,out);cur.pop()}
  return out;
}
// Mejor mano de 2 a 7 cartas. Devuelve {score,name,ids(las 5 que la forman)}
function best(cs){
  if(cs.length<=5){const e=ev(cs);e.ids=cs.slice();return e}
  let b=null;
  for(const c of combos(cs,5)){const e=ev(c);if(!b||cmp(e.score,b.score)>0){b=e;b.ids=c}}
  return b;
}
module.exports={best,cmp};
