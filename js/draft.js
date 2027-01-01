'use strict';
/* ============================================================
   LA DRAFT : 2 capitaines, tirage au sort, puis choix 1 / 2-3 / 4-5 / 6-7 / 8.
   Page #/draft = préparation ; la draft se joue en plein écran (#draftStage).
   L'état est gardé dans le navigateur : on peut fermer et reprendre.
   ============================================================ */
const DRAFT_KEY='lefiveyyy-draft', DRAFT_SECONDS=30;
let _dr={present:[], caps:[], first:null, picks:[]};   // caps[0] = équipe A, caps[1] = équipe B ; first = 0 ou 1
let _drRun=0, _drBusy=false, _drSel=null, _drSkip=null;

/* Qui fait le choix n° k (à partir de 0) : premier, second x2, premier x2, second x2... */
function draftTurn(first,k){ return Math.floor((k+1)/2)%2===0? first : 1-first; }
function draftTeam(t){ return [_dr.caps[t], ..._dr.picks.filter((_,k)=>draftTurn(_dr.first,k)===t)]; }
function draftPool(){ return _dr.present.filter(id=>!_dr.caps.includes(id) && !_dr.picks.includes(id)); }
function draftSave(){ try{ localStorage.setItem(DRAFT_KEY,JSON.stringify(_dr)); }catch(e){ /* navigation privée : on joue sans sauvegarde */ } }
function draftLoad(){
  try{
    const d=JSON.parse(localStorage.getItem(DRAFT_KEY)), ok=a=>Array.isArray(a) && a.every(getPlayer);
    if(d && ok(d.present) && ok(d.caps) && ok(d.picks) && [null,0,1].includes(d.first)) _dr=d;
  }catch(e){ /* sauvegarde illisible : on repart de zéro */ }
}
const draftReady=()=>_dr.present.length>=4 && _dr.present.length%2===0 && _dr.caps.length===2;
const drName=id=>esc(playerName(getPlayer(id)));
const drOrd=n=>n===1? '1<sup>er</sup>' : n+'<sup>e</sup>';
const drPhoto=id=>{ const p=getPlayer(id); return p&&p.photo? `<img src="${p.photo}" alt="">` : `<span class="dr-noface">${PLAYER_SILHOUETTE}</span>`; };

/* ---------- Page de préparation ---------- */
let _drLoaded=false;
function viewDraft(){
  if(!_drLoaded && STATE.players.length){ _drLoaded=true; draftLoad(); }   // la page peut être dessinée avant l'arrivée des joueurs
  return `${pageHeader('La Draft','Deux capitaines, un tirage au sort, et chacun construit son équipe','','Avant le match')}<div id="draftSetup">${draftSetupHTML()}</div>`;
}
function draftSetupHTML(){
  const all=[...STATE.players].sort((a,b)=>a.name.localeCompare(b.name)), n=_dr.present.length, next=dashboardStats().nextFive, last=dashboardStats().lastFive;
  const tile=(id,on,cls,fn)=>`<button type="button" class="dr-tile ${on?'on':''} ${cls}" aria-pressed="${on}" onclick="${fn}('${id}')"><span class="dr-tile-pic">${drPhoto(id)}</span><b>${drName(id)}</b></button>`;
  const started=_dr.first!==null;
  const fromFive=(f,label)=>f && participationsForFive(f.id).length? `<button type="button" class="btn btn-sm btn-ghost" onclick="draftFromFive('${f.id}')">${ic('calendar')}${label}</button>` : '';
  if(started) return `<div class="card dr-resume"><div><b>Une draft est en cours</b><div class="page-sub">${drName(_dr.caps[0])} contre ${drName(_dr.caps[1])} · ${plural(_dr.picks.length,'joueur choisi','joueurs choisis')}</div></div>
    <div class="dr-resume-act"><button type="button" class="btn btn-primary" onclick="draftOpen()">${ic('play')}${draftPool().length?'Reprendre':'Revoir les équipes'}</button><button type="button" class="btn btn-ghost" onclick="draftReset()">${ic('refresh')}Nouvelle draft</button></div></div>`;
  return `
  <div class="section-title">${ic('users')}<span>1. Les joueurs</span><span class="count">${n} / 10</span></div>
  <div class="dr-quick">${fromFive(next,'Joueurs du prochain match')}${fromFive(last,'Les mêmes que '+(last?fiveTitle(last.id):''))}${n?`<button type="button" class="btn btn-sm btn-ghost" onclick="draftReset()">Tout décocher</button>`:''}</div>
  <div class="dr-tiles">${all.map(p=>tile(p.id,_dr.present.includes(p.id),'','draftToggle')).join('')}</div>
  <div class="section-title">${ic('crown')}<span>2. Les deux capitaines</span><span class="count">${_dr.caps.length} / 2</span></div>
  ${n<4||n%2? `<div class="card page-sub">${n<4?'Choisis d\'abord les joueurs présents.':`Il y a ${n} joueurs : il en faut un nombre pair.`}</div>`
    : `<div class="dr-tiles">${_dr.present.map(id=>tile(id,_dr.caps.includes(id),_dr.caps[0]===id?'cap-a':_dr.caps[1]===id?'cap-b':'','draftCaptain')).join('')}</div>`}
  <div class="dr-launch"><button type="button" class="dr-go" ${draftReady()?'':'disabled'} onclick="draftOpen()"><span>Lancer la draft</span></button>
  <div class="hint">Monte le son : il y a de la musique et un speaker.</div></div>`;
}
function draftRefresh(){ draftSave(); const el=document.getElementById('draftSetup'); if(el) el.innerHTML=draftSetupHTML(); }
function draftToggle(id){
  if(_dr.present.includes(id)){ _dr.present=_dr.present.filter(x=>x!==id); _dr.caps=_dr.caps.filter(x=>x!==id); }
  else if(_dr.present.length>=10){ toast('Déjà 10 joueurs : enlève quelqu\'un d\'abord','error'); return; }
  else _dr.present.push(id);
  draftRefresh();
}
function draftCaptain(id){
  if(_dr.caps.includes(id)) _dr.caps=_dr.caps.filter(x=>x!==id);
  else if(_dr.caps.length<2) _dr.caps.push(id);
  else _dr.caps[1]=id;
  draftRefresh();
}
function draftFromFive(fiveId){ _dr={present:[...new Set(participationsForFive(fiveId).map(p=>p.playerId))].filter(getPlayer).slice(0,10), caps:[], first:null, picks:[]}; draftRefresh(); }
function draftReset(){ _dr={present:[], caps:[], first:null, picks:[]}; draftRefresh(); }

/* ---------- Scène plein écran ---------- */
/* Attente liée à la partie en cours : si on ferme la scène, la suite ne se joue jamais. */
function drWait(ms){
  const run=_drRun;
  return new Promise(res=>{ const go=()=>{ clearTimeout(t); if(_drSkip===go) _drSkip=null; if(run===_drRun) res(); }; const t=setTimeout(go,REDUCED_MOTION? Math.min(ms,500) : ms); _drSkip=go; });
}
const drScene=()=>document.getElementById('drScene');
function draftOpen(){
  if(!draftReady()) return;
  _drRun++; _drBusy=false; _drSel=null;
  DraftAudio.start();
  document.getElementById('draftStage')?.remove();
  document.body.insertAdjacentHTML('beforeend',`<div id="draftStage" role="dialog" aria-modal="true" aria-label="La draft">
    <div class="dr-beams"><i></i><i></i><i></i><i></i></div><div class="dr-smoke"></div>
    <div id="drScene"></div><canvas id="drFx"></canvas><div id="drFlash"></div>
    <div class="dr-tools"><button type="button" id="drMute" onclick="draftMute()"></button><button type="button" id="drVoice" onclick="draftVoice()"></button><button type="button" onclick="draftClose()" aria-label="Quitter la draft">${ic('x',16)}</button></div></div>`);
  document.body.classList.add('dr-open');
  if(drSoftwareRender()) drLite();
  draftToolLabels(); drFxStart();
  if(_dr.first===null) draftIntro();
  else if(draftPool().length){ DraftAudio.music(2); draftNext(false); }
  else draftFinal();
}
function draftClose(){ _drRun++; clearInterval(_drClock); DraftAudio.stop(); document.getElementById('draftStage')?.remove(); document.body.classList.remove('dr-open'); render(); }
function draftToolLabels(){
  const m=document.getElementById('drMute'), v=document.getElementById('drVoice');
  m.textContent=DraftAudio.muted?'Son coupé':'Son'; m.className=DraftAudio.muted?'off':''; m.setAttribute('aria-pressed',!DraftAudio.muted);
  v.textContent=DraftAudio.voiceOn?'Speaker':'Speaker coupé'; v.className=DraftAudio.voiceOn?'':'off'; v.setAttribute('aria-pressed',DraftAudio.voiceOn);
}
function draftMute(){ DraftAudio.setMuted(!DraftAudio.muted); draftToolLabels(); }
function draftVoice(){ DraftAudio.setVoice(!DraftAudio.voiceOn); draftToolLabels(); }
function drImpact(color){
  DraftAudio.boom();
  const f=document.getElementById('drFlash'), s=drScene();
  f.style.background=color||'#fff';
  if(REDUCED_MOTION) return;
  f.animate([{opacity:.5},{opacity:0}],{duration:450,easing:'ease-out'});
  s.animate([0,-9,8,-6,5,-2,0].map((x,i)=>({transform:`translate(${x}px,${i%2?5:-4}px)`})).concat({transform:'none'}),{duration:420});
}

/* 1. Ouverture : titre puis face-à-face des capitaines */
async function draftIntro(){
  const s=drScene();
  DraftAudio.music(1);
  s.innerHTML=`<div class="dr-title"><span>Place à</span><h1><b>La</b> <b>Draft</b></h1><em>${_dr.present.length} joueurs · 2 capitaines · 1 tirage au sort</em></div>`;
  DraftAudio.say('Mesdames et messieurs, bienvenue à la draft !');
  await drWait(650); drImpact(); DraftAudio.braam();
  await drWait(3000);
  const side=(t)=>`<div class="dr-vs-side ${t?'b':'a'}"><div class="dr-vs-pic">${drPhoto(_dr.caps[t])}</div><div class="dr-vs-name"><span>Capitaine</span>${drName(_dr.caps[t])}</div></div>`;
  DraftAudio.whoosh();
  s.innerHTML=`<div class="dr-vs">${side(0)}${side(1)}<div class="dr-vs-mid">VS</div><button type="button" class="dr-go dr-vs-go" onclick="draftToss()"><span>Tirage au sort</span></button></div>`;
  DraftAudio.say(`${playerName(getPlayer(_dr.caps[0]))}, contre, ${playerName(getPlayer(_dr.caps[1]))}.`);
  await drWait(600); drImpact(); DraftAudio.braam();
}

/* 2. Tirage au sort : une vraie pièce équitable, qui hésite sur la tranche */
async function draftToss(){
  if(_drBusy) return; _drBusy=true;
  const first=crypto.getRandomValues(new Uint8Array(1))[0]&1, s=drScene();
  s.innerHTML=`<div class="dr-toss"><div class="dr-kicker">Qui choisit en premier ?</div>
    <div class="dr-coin-wrap"><div class="dr-coin" id="drCoin">${Array.from({length:9},(_,i)=>`<i style="transform:translateZ(${i*2-8}px)"></i>`).join('')}
      <div class="dr-face a">${drPhoto(_dr.caps[0])}</div><div class="dr-face b">${drPhoto(_dr.caps[1])}</div></div></div>
    <div class="dr-toss-res" id="drTossRes" aria-live="assertive"></div></div>`;
  const coin=document.getElementById('drCoin'), end=360*7+(first?180:0), rot=(d,y=0)=>({transform:`translateY(${y}px) rotateY(${d}deg)`});
  DraftAudio.music(0); DraftAudio.whistle();
  await drWait(700);
  DraftAudio.roll(5.4);
  if(!REDUCED_MOTION) coin.animate([
    {...rot(0),easing:'cubic-bezier(.15,.6,.4,1)'},{...rot(1300,-120),offset:.3,easing:'cubic-bezier(.5,0,.5,1)'},{...rot(2050,0),offset:.55,easing:'cubic-bezier(.1,.5,.4,1)'},
    {...rot(end-90),offset:.8,easing:'ease-in-out'},{...rot(end-101),offset:.86,easing:'ease-in-out'},{...rot(end-80),offset:.91,easing:'ease-in-out'},{...rot(end-94),offset:.96,easing:'ease-in'},rot(end)],{duration:5600});
  coin.style.transform=rot(end).transform;
  await drWait(5600);
  _dr.first=first; draftSave();
  drImpact(); DraftAudio.cheer(3.5); drConfetti(first,120);
  coin.classList.add('won');
  document.getElementById('drTossRes').innerHTML=`<b class="${first?'b':'a'}">${drName(_dr.caps[first])}</b><span>commence la draft !</span>`;
  DraftAudio.say(`${playerName(getPlayer(_dr.caps[first]))} commence la draft !`);
  await drWait(3600);
  _drBusy=false; DraftAudio.music(2); draftNext(true);
}

/* 3. Le plateau */
function drCardHTML(id,big){
  const st=playerFullStats(id), r=playerRatingSummary(id).avg, t=(l,v)=>`<div><b>${v}</b><span>${l}</span></div>`;
  return `<div class="dr-card ${r!==null&&r>=8.5?'elite':''} ${big?'big':''}"><div class="dr-card-in">
    <div class="dr-card-note"><b>${r===null?'–':fmtDec(r,1)}</b><span>${st.matches?'note':'nouveau'}</span></div>
    <div class="dr-card-pic">${drPhoto(id)}</div><div class="dr-card-name">${drName(id)}</div>
    <div class="dr-card-stats">${t('buts',st.goals)}${t('passes',st.assists)}${t('fives',st.matches)}</div></div></div>`;
}
function draftBoard(newId){
  const k=_dr.picks.length, pool=draftPool(), t=pool.length? draftTurn(_dr.first,k) : null, size=_dr.present.length/2;
  const team=(x)=>{ const ids=draftTeam(x); return `<section class="dr-team ${x?'b':'a'} ${t===x?'active':''}"><h3>Team ${drName(_dr.caps[x])}</h3>
    ${Array.from({length:size},(_,i)=>ids[i]? `<div class="dr-slot full ${ids[i]===newId?'landed':''}"><span class="dr-slot-pic">${drPhoto(ids[i])}</span><b>${drName(ids[i])}</b><i>${i? 'n°'+(_dr.picks.indexOf(ids[i])+1) : ic('crown',14)}</i></div>`
      : `<div class="dr-slot"><span class="dr-slot-pic"></span><b></b></div>`).join('')}</section>`; };
  const order=Array.from({length:_dr.present.length-2},(_,i)=>`<i class="${draftTurn(_dr.first,i)?'b':'a'} ${i<k?'done':i===k?'now':''}">${i+1}</i>`).join('');
  drScene().innerHTML=`<div class="dr-board ${t===null?'':t?'turn-b':'turn-a'}">
    <header class="dr-clockbar"><div class="dr-order">${order}</div>
      <div class="dr-onclock">${t===null?'':`<div><span>Choix n°${k+1}</span><b>À ${drName(_dr.caps[t])} de jouer</b></div><div class="dr-clock" id="drClock">${DRAFT_SECONDS}</div>`}</div></header>
    ${team(0)}
    <div class="dr-pool n${pool.length}">${pool.map((id,i)=>`<button type="button" class="dr-pick" id="drp-${id}" style="--i:${i}" onclick="draftSelect('${id}')" aria-label="Choisir ${drName(id)}">${drCardHTML(id)}</button>`).join('')}</div>
    ${team(1)}
    <footer class="dr-actions"><button type="button" class="dr-undo" ${k?'':'disabled'} onclick="draftUndo()">Annuler le dernier choix</button>
      <button type="button" class="dr-go" id="drConfirm" disabled onclick="draftConfirm()"><span>Choisis un joueur</span></button></footer></div>`;
}
let _drClock=null;
function draftStartClock(){
  clearInterval(_drClock);
  const end=Date.now()+DRAFT_SECONDS*1000, run=_drRun; let shown=DRAFT_SECONDS;
  _drClock=setInterval(()=>{
    const el=document.getElementById('drClock'), left=Math.max(0,Math.ceil((end-Date.now())/1000));
    if(run!==_drRun||!el){ clearInterval(_drClock); return; }
    el.style.setProperty('--p',Math.max(0,(end-Date.now())/(DRAFT_SECONDS*1000)));
    if(left===shown) return; shown=left; el.textContent=left;
    if(left===10){ DraftAudio.music(3); el.classList.add('hot'); }
    if(left<=10 && left>0) DraftAudio.tick(left<=3);
    // Le chrono met la pression mais ne choisit jamais à la place du capitaine
    if(!left){ clearInterval(_drClock); el.textContent='!'; DraftAudio.buzzer(); DraftAudio.say('Temps écoulé. Il faut choisir !'); }
  },100);
}
/* Prépare le choix suivant ; announce = bandeau quand la main change */
async function draftNext(announce,newId){
  const k=_dr.picks.length, pool=draftPool();
  _drSel=null; draftBoard(newId);
  if(!pool.length){ _drBusy=true; await drWait(1300); _drBusy=false; return draftFinal(); }
  const t=draftTurn(_dr.first,k), last=pool.length===1, same=k>0 && draftTurn(_dr.first,k-1)===t, twice=!last && !same && k+1<_dr.present.length-2 && draftTurn(_dr.first,k+1)===t;
  if((announce&&!same)||last){
    _drBusy=true;
    drScene().insertAdjacentHTML('beforeend',`<div class="dr-banner ${t?'b':'a'}"><div><span>${last?'Le dernier joueur va chez':'La parole est à'}</span><b>${drName(_dr.caps[t])}</b><em>${last?'Plus le choix !':twice?'2 choix d\'affilée':'1 choix'}</em></div></div>`);
    DraftAudio.whoosh(); DraftAudio.braam();
    if(!last) DraftAudio.say(`À ${playerName(getPlayer(_dr.caps[t]))} de choisir.${twice?' Deux joueurs.':''}`);
    await drWait(1900);
    document.querySelector('.dr-banner')?.remove(); _drBusy=false;
    if(last) return draftReveal(pool[0]);
  }
  DraftAudio.music(2); draftStartClock();
}
function draftSelect(id){
  if(_drBusy) return;
  _drSel=id; DraftAudio.tick(true);
  document.querySelectorAll('.dr-pick').forEach(b=>b.classList.toggle('sel',b.id==='drp-'+id));
  const c=document.getElementById('drConfirm'); c.disabled=false; c.innerHTML=`<span>Je prends ${drName(id)}</span>`;
}
function draftConfirm(){ if(_drSel && !_drBusy) draftReveal(_drSel); }
function draftUndo(){ if(_drBusy||!_dr.picks.length) return; _dr.picks.pop();
  if(draftPool().length===1) _dr.picks.pop();   // le dernier joueur est attribué tout seul : on revient au vrai choix d'avant
  draftSave(); draftNext(true); }

/* 4. L'annonce du choix : roulement de tambour, carte qui se retourne, explosion */
async function draftReveal(id){
  _drBusy=true; clearInterval(_drClock);
  const k=_dr.picks.length, t=draftTurn(_dr.first,k), cap=playerName(getPlayer(_dr.caps[t])), name=playerName(getPlayer(id));
  _dr.picks.push(id); draftSave();
  DraftAudio.music(0); DraftAudio.whoosh();
  drScene().insertAdjacentHTML('beforeend',`<div class="dr-reveal ${t?'b':'a'}" onclick="_drSkip&&_drSkip()"><div class="dr-reveal-top"><b>${drOrd(k+1)} choix</b><span>Team ${esc(cap)} sélectionne…</span></div>
    <div class="dr-flip" id="drFlip"><div class="dr-flip-in"><div class="dr-back"><img src="favicon.svg" alt=""><span>?</span></div>${drCardHTML(id,true)}</div></div>
    <div class="dr-reveal-name" id="drRevName" aria-live="assertive"></div></div>`);
  DraftAudio.roll(2.9);
  DraftAudio.say(`Avec le ${k? (k+1)+'ème' : 'premier'} choix, la team ${cap} sélectionne…`);
  await drWait(3000);
  document.getElementById('drFlip').classList.add('open');
  document.getElementById('drRevName').innerHTML=[...name].map((c,i)=>`<i style="--i:${i}">${c===' '?'&nbsp;':esc(c)}</i>`).join('');
  drImpact(t?'#f97316':'#3b82f6'); DraftAudio.cheer(3); DraftAudio.braam(); drConfetti(t,150);
  DraftAudio.say(name+' !');
  await drWait(2900);
  _drBusy=false; draftNext(true,id);
}

/* 5. Les équipes définitives */
function draftWinPct(){
  const {rating}=computeEloRatings(), avg=t=>{ const ids=draftTeam(t); return ids.reduce((a,id)=>a+rating[id],0)/ids.length; };
  return Math.round(100/(1+Math.pow(10,(avg(1)-avg(0))/400)));
}
async function draftFinal(){
  _drBusy=true; clearInterval(_drClock);
  const pa=draftWinPct(), next=dashboardStats().nextFive;
  const team=t=>`<section class="dr-fteam ${t?'b':'a'}"><h2><span>Team</span>${drName(_dr.caps[t])}</h2><div>${draftTeam(t).map((id,i)=>`<div class="dr-fp" style="--i:${i*2+t}"><span>${drPhoto(id)}</span><b>${drName(id)}</b>${i?'':`<i>${ic('crown',16)}</i>`}</div>`).join('')}</div></section>`;
  DraftAudio.music(0); _drParts=[];
  drScene().innerHTML=`<div class="dr-final"><div class="dr-kicker">Les équipes sont faites</div><div class="dr-final-teams">${team(0)}<div class="dr-final-vs">VS</div>${team(1)}</div>
    <div class="dr-odds"><b class="a">${pa} %</b><div><i style="--w:${pa}%"></i></div><b class="b">${100-pa} %</b><span>Chances de victoire d'après vos anciens matchs</span></div>
    <div class="dr-final-act"><button type="button" class="dr-go" id="drCopy" onclick="draftCopy()"><span>Copier les équipes</span></button>
      ${isAdmin()? `<button type="button" class="dr-undo" onclick="draftToFive()">${next?'Mettre dans '+fiveTitle(next.id):'Créer le five'}</button>`:''}
      <button type="button" class="dr-undo" onclick="draftUndo()">Annuler le dernier choix</button><button type="button" class="dr-undo" onclick="draftReset();draftClose()">Nouvelle draft</button></div></div>`;
  drImpact(); DraftAudio.fanfare(); DraftAudio.cheer(5); drConfetti(0,130); drConfetti(1,130);
  DraftAudio.say('Les équipes sont faites. Que le meilleur gagne !');
  _drBusy=false;
  await drWait(3800); DraftAudio.music(1);
}
async function draftCopy(){
  const line=t=>`${t?'🟠':'🔵'} Team ${playerName(getPlayer(_dr.caps[t]))} : ${draftTeam(t).map(id=>playerName(getPlayer(id))).join(', ')}`;
  const b=document.querySelector('#drCopy span');
  try{ await navigator.clipboard.writeText(`⚽ LA DRAFT\n${line(0)}\n${line(1)}`); b.textContent='Copié !'; }catch(e){ b.textContent='Copie impossible'; }
}
function draftToFive(){
  const next=dashboardStats().nextFive, preset={teamA:draftTeam(0), teamB:draftTeam(1)};
  draftClose(); openFiveForm(next? next.id : null, preset);
}

/* ---------- Mode léger : navigateur sans accélération matérielle (ex. partage Discord) ---------- */
function drSoftwareRender(){
  try{
    const g=document.createElement('canvas').getContext('webgl'); if(!g) return true;
    const x=g.getExtension('WEBGL_debug_renderer_info');
    return /basic render|swiftshader|llvmpipe|software/i.test(g.getParameter(x? x.UNMASKED_RENDERER_WEBGL : g.RENDERER));
  }catch(e){ return true; }
}
function drLite(){ document.getElementById('draftStage')?.classList.add('lite'); }

/* ---------- Confettis et braises ---------- */
let _drParts=[];
function drConfetti(t,n){
  if(REDUCED_MOTION) return;
  const c=document.getElementById('drFx'), col=t?['#f97316','#ffb07a','#fff','#f5c542']:['#3b82f6','#8db8ff','#fff','#f5c542'];
  const lite=document.getElementById('draftStage').classList.contains('lite');
  n*=Math.min(1,.35+innerWidth/1600)*(lite? .5 : 1);
  for(let i=0;i<n;i++){ const left=i%2, a=(left? -60 : -120)*Math.PI/180+(Math.random()-.5)*.8, v=(9+Math.random()*13)*Math.max(.7,innerHeight/900);
    _drParts.push({x:left?0:innerWidth,y:innerHeight*.8,vx:Math.cos(a)*v,vy:Math.sin(a)*v,r:3+Math.random()*5,a:Math.random()*6,s:(Math.random()-.5)*.3,c:col[i%4],life:1}); }
}
function drFxStart(){
  const c=document.getElementById('drFx'), g=c.getContext('2d'), run=_drRun; _drParts=[];
  const stage=document.getElementById('draftStage'); let slow=0, seen=0;
  const fit=()=>{ const k=stage.classList.contains('lite')? .5 : 1, W=Math.round(innerWidth*k), H=Math.round(innerHeight*k); if(c.width!==W||c.height!==H){ c.width=W; c.height=H; } };
  const embers=REDUCED_MOTION? [] : Array.from({length:36},()=>({x:Math.random(),y:Math.random(),v:.0006+Math.random()*.0014,r:.6+Math.random()*1.8,p:Math.random()*6}));
  let last=performance.now();
  (function frame(now){
    if(run!==_drRun) return;
    const dt=Math.min(3,Math.max(0,(now||last)-last)/16.7); last=now||last;
    const lite=stage.classList.contains('lite');
    // Images trop lentes pendant la première seconde et demie : on passe aussi en mode léger
    if(!lite && !document.hidden && seen<60 && ++seen>10 && dt>2) { if(++slow>12) drLite(); }
    c.style.display= lite && !_drParts.length? 'none' : '';
    if(lite && !_drParts.length){ requestAnimationFrame(frame); return; }
    fit(); g.clearRect(0,0,c.width,c.height);
    if(!lite) embers.forEach(e=>{ e.y-=e.v*dt; if(e.y<0){ e.y=1; e.x=Math.random(); } g.globalAlpha=.25+.25*Math.sin(e.p+=.04*dt); g.fillStyle='#ffd9a0'; g.beginPath(); g.arc((e.x+Math.sin(e.y*9+e.p*.1)*.01)*c.width,e.y*c.height,e.r,0,7); g.fill(); });
    _drParts=_drParts.filter(p=>p.life>0 && p.y<innerHeight+30);
    _drParts.forEach(p=>{ p.vy+=.24*dt; p.vx*=Math.pow(.985,dt); p.x+=p.vx*dt; p.y+=p.vy*dt; p.a+=p.s*dt; p.life-=.0045*dt; g.globalAlpha=Math.max(0,Math.min(1,p.life*3)); g.fillStyle=p.c; g.save(); if(lite) g.scale(.5,.5); g.translate(p.x,p.y); g.rotate(p.a); g.scale(1,Math.abs(Math.cos(p.a*2))+.15); g.fillRect(-p.r,-p.r*.6,p.r*2,p.r*1.2); g.restore(); });
    g.globalAlpha=1; requestAnimationFrame(frame);
  })();
}
