'use strict';
/* ============================================================
   FORME, SÉRIES, ELO (caché, pour les équipes), ASSOCIATIONS
   Tout est calculé à partir de STATE (aucune donnée stockée) et mis en cache
   jusqu'au prochain loadAll().
   ============================================================ */

/* ---------- Écart de buts de chaque joueur sur un Five (pour la différence de buts moyenne) ---------- */
function matchContributions(fiveId){
  return cached('contrib:'+fiveId,()=>{
    const five=getFive(fiveId);
    if(!five || isFutureFive(five) || !goalsForFive(fiveId).length) return [];
    const sc=fiveScore(fiveId);
    return participationsForFive(fiveId).filter(p=>p.teamId==='A'||p.teamId==='B').map(p=>{
      const gd= p.teamId==='A'? sc.a-sc.b : sc.b-sc.a;
      return {playerId:p.playerId, teamId:p.teamId, gd};
    });
  });
}

/* ---------- Résumé par joueur : notes, forme, séries ---------- */
function playerForm(playerId){
  return cached('form:'+playerId,()=>{
    const fs=playerFullStats(playerId);
    const games=fs.perFive.map(pf=>{
      const r=matchContributions(pf.five.id).find(x=>x.playerId===playerId);
      return {five:pf.five, result:pf.result, goals:pf.goals, assists:pf.assists, ga:pf.ga,
              gd:r? r.gd : null};
    });
    const withGd=games.filter(g=>g.gd!==null);

    // Séries (dans l'ordre chronologique). "current" = série en cours à la fin.
    function streak(pred){
      let cur=0,bestS=0;
      games.forEach(g=>{ if(pred(g)) { cur++; bestS=Math.max(bestS,cur); } else cur=0; });
      return {current:cur, best:bestS};
    }
    const withResult=games.filter(g=>g.result);
    function resStreak(pred){
      let cur=0,bestS=0;
      withResult.forEach(g=>{ if(pred(g.result)) { cur++; bestS=Math.max(bestS,cur); } else cur=0; });
      return {current:cur, best:bestS};
    }
    return {
      games,
      last5:withResult.slice(-5),
      plusMinus:withGd.reduce((a,g)=>a+g.gd,0), avgPlusMinus:withGd.length? withGd.reduce((a,g)=>a+g.gd,0)/withGd.length : null,
      winStreak:resStreak(r=>r==='win'), unbeatenStreak:resStreak(r=>r!=='loss'), lossStreak:resStreak(r=>r==='loss'),
      scoringStreak:streak(g=>g.goals>0), gaStreak:streak(g=>g.ga>0)
    };
  });
}
function formChipsHTML(last5){
  if(!last5 || !last5.length) return '<span class="page-sub">-</span>';
  const L={win:'V',draw:'N',loss:'D'};
  return `<span class="form-chips">${last5.map(g=>`<span class="form-chip ${g.result}" title="Five #${pad2(fiveNumber(g.five.id))} · ${fmtDateShort(g.five.date)}">${L[g.result]}</span>`).join('')}</span>`;
}

/* ---------- Elo avec historique ----------
   Même modèle que le générateur d'équipes (ELO_START, ELO_K, eloGoalFactor dans teams.js) :
   moyenne d'équipe vs moyenne d'équipe, bonus selon l'écart de buts. */
function eloHistory(){
  return cached('elo',()=>{
    const rating={}, games={}, peak={}, byPlayer={};
    STATE.players.forEach(p=>{ rating[p.id]=ELO_START; games[p.id]=0; peak[p.id]=ELO_START; byPlayer[p.id]=[]; });
    fivesSorted().filter(f=>!isFutureFive(f)).forEach(five=>{
      if(!goalsForFive(five.id).length) return;
      const parts=participationsForFive(five.id);
      const A=parts.filter(p=>p.teamId==='A').map(p=>p.playerId).filter(id=>id in rating);
      const B=parts.filter(p=>p.teamId==='B').map(p=>p.playerId).filter(id=>id in rating);
      if(!A.length||!B.length) return;
      const sc=fiveScore(five.id);
      const mean=(ids)=>ids.reduce((a,id)=>a+rating[id],0)/ids.length;
      const eA=1/(1+Math.pow(10,(mean(B)-mean(A))/400));
      const sA= sc.a>sc.b? 1 : sc.a<sc.b? 0 : 0.5;
      const delta=ELO_K*eloGoalFactor(sc.a-sc.b)*(sA-eA);
      const apply=(id,d)=>{
        const before=rating[id];
        rating[id]+=d; games[id]++; peak[id]=Math.max(peak[id],rating[id]);
        byPlayer[id].push({five, before, after:rating[id], delta:d});
      };
      A.forEach(id=>apply(id,delta));
      B.forEach(id=>apply(id,-delta));
    });
    return {rating, games, peak, byPlayer};
  });
}
/* ---------- Associations : jouer ENSEMBLE dans la même équipe ---------- */
function teammateStats(playerId){
  return cached('mates:'+playerId,()=>{
    const out={};
    STATE.participations.filter(p=>p.playerId===playerId && p.teamId).forEach(my=>{
      const five=getFive(my.fiveId);
      if(!five || isFutureFive(five)) return;
      const result=playerResultInFive(playerId,my.fiveId);
      if(!result) return;
      STATE.participations.filter(p=>p.fiveId===my.fiveId && p.teamId===my.teamId && p.playerId!==playerId).forEach(m=>{
        const o=out[m.playerId]||(out[m.playerId]={mateId:m.playerId,matches:0,wins:0,draws:0,losses:0});
        o.matches++; o[result==='win'?'wins':result==='draw'?'draws':'losses']++;
      });
    });
    return Object.values(out).map(o=>Object.assign(o,{winPct:Math.round(o.wins/o.matches*100), points:o.wins*3+o.draws}));
  });
}
const PAIR_MIN_MATCHES=2;
function bestAndWorstTeammates(playerId){
  const list=teammateStats(playerId).filter(m=>m.matches>=PAIR_MIN_MATCHES);
  if(!list.length) return {best:[], worst:[]};
  const score=m=>m.points/m.matches;
  const hi=Math.max(...list.map(score)), lo=Math.min(...list.map(score));
  return {
    best: list.filter(m=>score(m)===hi).sort((a,b)=>b.matches-a.matches),
    worst: hi===lo? [] : list.filter(m=>score(m)===lo).sort((a,b)=>b.matches-a.matches)
  };
}
function pairTogetherStats(){
  return cached('pairs',()=>{
    const seen={};
    STATE.players.forEach(p=>{
      teammateStats(p.id).forEach(m=>{
        const k=pairKey(p.id,m.mateId);
        if(!seen[k]) seen[k]=Object.assign({a:p.id<m.mateId?p.id:m.mateId, b:p.id<m.mateId?m.mateId:p.id}, m);
      });
    });
    return Object.values(seen).map(({a,b,matches,wins,draws,losses,winPct,points})=>({a,b,matches,wins,draws,losses,winPct,ppm:points/matches}));
  });
}

/* ---------- Classements génériques ---------- */
function withRanks(sortedRows,keyFn){
  let rank=0, prev;
  const k=keyFn||(v=>v);
  return sortedRows.map((r,i)=>{ const v=k(r.value); if(i===0||v!==prev){ rank=i+1; prev=v; } return Object.assign({},r,{rank}); });
}
function playedEnoughForAverages(playerId){
  const r=playerFullStats(playerId).participationRate;
  return r!==null && r>=AVG_MIN_PARTICIPATION*100;
}
function rankByForm(metric,{avgOnly=false,asc=false,round=1}={}){
  const rows=STATE.players
    .filter(p=>playerFullStats(p.id).matches>0 && (!avgOnly || playedEnoughForAverages(p.id)))
    .map(p=>({player:p, value:metric(playerForm(p.id),p)}))
    .filter(r=>r.value!==null && r.value!==undefined);
  rows.sort((a,b)=>asc? a.value-b.value : b.value-a.value);
  const f=Math.pow(10,round);
  return withRanks(rows, v=>Math.round(v*f)/f);
}
function plusMinusRanking(){ return rankByForm(f=>f.avgPlusMinus,{avgOnly:true}); }

/* Joueurs en forme : le plus de buts + passes sur leurs 3 derniers Five (au moins 2 matchs joués),
   départagés par les victoires sur ces matchs. Les ex-aequo sont tous renvoyés. */
function playersInForm(){
  const rows=STATE.players.map(p=>{
    const g=playerForm(p.id).games.slice(-3);
    return {player:p, n:g.length, ga:g.reduce((a,x)=>a+x.ga,0), wins:g.filter(x=>x.result==='win').length};
  }).filter(r=>r.n>=2 && r.ga>0).sort((a,b)=>b.ga-a.ga || b.wins-a.wins);
  return rows.filter(r=>r.ga===rows[0].ga && r.wins===rows[0].wins);
}

/* ============================================================
   NOTE DU MATCH SUR 10, CONSTRUITE COMME CELLE DE SOFASCORE (adaptée au five)
   Principes Sofascore repris : départ 6,5, échelle 3 à 10 ; chaque action vaut ce qu'elle change aux chances
   de marquer ou d'encaisser (passes, conduites, défense), selon son contexte ; positif ou négatif ; même calcul
   pour tous (sauf gardiens) ; le résultat de l'équipe ne compte pas ; « erreur menant à un but » pénalisée.
   Tout est d'abord mesuré dans UNE seule unité, la « part de victoire » (1 = une victoire, 0,5 = un nul) :
   - buts : moitié ce que le but ajoute à la probabilité de gagner (modèle mesuré sur nos fives : rythme de buts,
     score, minutes restantes), moitié une valeur fixe (la moyenne de tous nos buts, comme Sofascore qui ne regarde
     pas le score). Égaliser à la fin d'un match serré vaut beaucoup plus, mais un but à 11-5 compte quand même.
     Passe décisive : 40 % de la valeur du but (le buteur garde 60 %) ; CSC : la valeur donnée à l'adversaire, en négatif ;
   - actions vidéo (action_values.py) : variation des chances de marquer/encaisser, mesurée sur nos matchs selon
     l'endroit du terrain, ajustée à la possession adverse ; corrigée du ballon non vu, ramenée au match entier,
     prudence n/(n+20), par rapport au match ; convertie en part de victoire au prix moyen d'un but dans CE match ;
   - course : km parcourus (ramenés au match entier) par rapport à la moyenne du match, RATING_CFG.km but par km,
     au même prix qu'un but de ce match (le repli et les erreurs menant à un but ont été retirés : trop fragiles) ;
   - gardiens : pas de partie « actions » (relances faussées) ; +0,3 puis -0,05 par but encaissé.
   Étalonnage : note = 6,5 + K x (total), avec K choisi pour que l'écart-type de toutes nos notes soit celui
   choisi à 1,2 : environ le double de Sofascore (0,54, étude 2025), parce qu’au five chaque joueur pèse bien plus
   sur le match qu’au foot à 11 (choix de la ligue). K est recalculé à chaque nouveau five.
   Anciens fichiers (sans valeur des actions) : passe réussie +0,025, perdue -0,035, récupération +0,035,
   duel gagné +0,02, perdu -0,02, km +0,25 (en points, centrés sur le match), convertis dans la même unité.
   Seuls les fives qui ont des stats vidéo (IA) sont notés. Calculée à chaque affichage.
   ============================================================ */
const RATING_BASE=6.5;
const RATING_SD=1.2;            // écart-type visé des notes (Sofascore : 0,54 ; élargi pour le five)
const RATING_SHRINK_N=20;       // prudence : avec n actions, on garde n/(n+20) de la valeur mesurée
const RATING_ASSIST_SHARE=.4;   // part du but attribuée au passeur
const RATING_CFG={km:.25};      // valeur d'1 km de plus que la moyenne du match, en buts
const RATING_ACTIONS={passesOk:.025, passesLost:-.035, interceptions:.035, duelsWon:.02, duelsLost:-.02, distanceKm:.25};
function aiStatsForFive(fiveId){ return (STATE.aiStats||{})[fiveId] || null; }
function aiPlayerStats(fiveId,playerId){
  const s=aiStatsForFive(fiveId);
  return s? (s.players||[]).find(p=>p.playerId===playerId) || null : null;
}
function ratedFive(fiveId){ const f=getFive(fiveId); return !!(f && !isFutureFive(f) && goalsForFive(fiveId).length && aiStatsForFive(fiveId)); }
function fiveLengthMin(fiveId){
  const ai=aiStatsForFive(fiveId), last=Math.max(0,...goalsForFive(fiveId).map(g=>g.minute||0));
  return Math.max(last+1, ai&&ai.analysedMinutes||0, 40);
}
/* Rythme de buts mesuré : buts par minute et par équipe, sur tous les fives notés */
function goalRatePerTeamMin(){
  return cached('grate',()=>{ let g=0,m=0; fivesSorted().filter(f=>ratedFive(f.id)).forEach(f=>{ g+=goalsForFive(f.id).length; m+=2*fiveLengthMin(f.id); });
    return m? g/m : .1; });
}
function poissonPmf(mu,n){ const out=[Math.exp(-mu)]; for(let k=1;k<=n;k++) out.push(out[k-1]*mu/k); return out; }
/* Probabilité de gagner (victoire 1, nul 0,5) avec d buts d'avance et r minutes à jouer */
function winShare(d,r){
  if(r<=0) return d>0? 1 : d<0? 0 : .5;
  const mu=goalRatePerTeamMin()*r, N=Math.ceil(mu+8*Math.sqrt(mu)+10), p=poissonPmf(mu,N);
  let win=0, draw=0;
  for(let x=0;x<=N;x++) for(let y=0;y<=N;y++){ const f=d+x-y, q=p[x]*p[y]; if(f>0) win+=q; else if(f===0) draw+=q; }
  return win+.5*draw;
}
/* Part de victoire ajoutée par chaque but d'un five (dans l'ordre) */
function goalWPAList(fiveId){
  return cached('gwpa:'+fiveId,()=>{
    const R=fiveLengthMin(fiveId);
    return fiveGoalsWithScore(fiveId).filter(g=>g.team).map(g=>{
      const mine= g.team==='A'? g.before.a : g.before.b, theirs= g.team==='A'? g.before.b : g.before.a, r=Math.max(0,R-(g.minute||0));
      return {g, wpa:winShare(mine-theirs+1,r)-winShare(mine-theirs,r)}; });
  });
}
/* Valeur fixe d'un but (comme Sofascore) : la moyenne de tous les buts de tous nos fives notés */
function goalFixedValue(){
  return cached('gfix',()=>{ const all=[]; fivesSorted().filter(f=>ratedFive(f.id)).forEach(f=>goalWPAList(f.id).forEach(x=>all.push(x.wpa)));
    return all.length? all.reduce((a,b)=>a+b,0)/all.length : .1; });
}
const RATING_GOAL_CONTEXT=.5;   // moitié selon ce que le but change au match, moitié valeur fixe (comme Sofascore)
/* Valeur de chaque but (part de victoire) et crédit par joueur */
function goalWinValues(fiveId){
  return cached('gwv:'+fiveId,()=>{
    const v={}, per=[], C=goalFixedValue();
    const add=(id,x)=>{ if(id) v[id]=(v[id]||0)+x; };
    goalWPAList(fiveId).forEach(({g,wpa})=>{
      const w=RATING_GOAL_CONTEXT*wpa+(1-RATING_GOAL_CONTEXT)*C; per.push(w);
      if(g.isOwnGoal) add(g.scorerId,-w);
      else if(g.assisterId){ add(g.scorerId,(1-RATING_ASSIST_SHARE)*w); add(g.assisterId,RATING_ASSIST_SHARE*w); }
      else add(g.scorerId,w); });
    const mean=per.length? per.reduce((a,b)=>a+b,0)/per.length : 0;
    return {byPlayer:v, meanGoal:mean};
  });
}
/* Total de chaque joueur, en part de victoire (avant étalonnage) */
function matchRawContrib(fiveId){
  return cached('rawc:'+fiveId,()=>{
    if(!ratedFive(fiveId)) return null;
    const sc=fiveScore(fiveId), gv=goalWinValues(fiveId), G=gv.meanGoal||.05;
    const parts=participationsForFive(fiveId).filter(p=>p.teamId==='A'||p.teamId==='B');
    const ai=aiStatsForFive(fiveId), L=ai.analysedMinutes||60, seen=Math.max(.3,(ai.ballSeenPct||100)/100);
    const S=id=>aiPlayerStats(fiveId,id);
    const hasVA=parts.some(p=>S(p.playerId)&&S(p.playerId).actionValue);
    const act={}, run={};
    if(hasVA){
      const va={};
      parts.forEach(p=>{ const s=S(p.playerId); if(!s||!s.actionValue||s.goalkeeper) return;
        const n=s.actionValue.actions||0;
        va[p.playerId]=s.actionValue.value_added*(L/Math.max(s.minutes||0,20))*(n/(n+RATING_SHRINK_N))/seen; });
      const ids=Object.keys(va), mu=ids.length? ids.reduce((a,id)=>a+va[id],0)/ids.length : 0;
      if(ids.length>=4) ids.forEach(id=>{ act[id]=G*(va[id]-mu); });
    } else {
      const x={};
      parts.forEach(p=>{ const s=S(p.playerId); if(!s) return;
        const f=L/Math.max(s.minutes||0,20); x[p.playerId]={};
        Object.keys(RATING_ACTIONS).forEach(k=>{ x[p.playerId][k]=(s[k]||0)*f; }); });
      const ids=Object.keys(x), mu={};
      Object.keys(RATING_ACTIONS).forEach(k=>{ mu[k]=ids.length? ids.reduce((a,id)=>a+x[id][k],0)/ids.length : 0; });
      // en points (ancienne échelle : 1 but = 0,45) -> même unité que le reste
      if(ids.length>=4) ids.forEach(id=>{ act[id]=G/.45*Object.entries(RATING_ACTIONS).reduce((a,[k,w])=>a+w*(x[id][k]-mu[k]),0); });
    }
    // course : km ramenés au match entier, par rapport à la moyenne des joueurs de champ du match
    if(hasVA && RATING_CFG.km){
      const km={}; parts.forEach(p=>{ const s=S(p.playerId); if(!s||s.goalkeeper||s.distanceKm==null) return; km[p.playerId]=s.distanceKm*(L/Math.max(s.minutes||0,20)); });
      const ids=Object.keys(km), mu=ids.length? ids.reduce((a,id)=>a+km[id],0)/ids.length : 0;
      if(ids.length>=4) ids.forEach(id=>{ run[id]=G*RATING_CFG.km*(km[id]-mu); });
    }
    const out={};
    parts.forEach(p=>{ const id=p.playerId;
      out[id]={teamId:p.teamId, goals:gv.byPlayer[id]||0, actions:act[id]||0, run:run[id]||0, hasAi:!!S(id),
        gk:!!(S(id)&&S(id).goalkeeper), conceded:p.teamId==='A'? sc.b : sc.a}; });
    return out;
  });
}
/* Étalonnage : K tel que l'écart-type de toutes nos notes = celui de Sofascore */
function ratingScale(){
  return cached('rscale',()=>{
    const v=[]; fivesSorted().forEach(f=>{ const r=matchRawContrib(f.id); if(r) Object.values(r).forEach(x=>v.push(x.goals+x.actions+x.run)); });
    if(v.length<6) return 10;
    const m=v.reduce((a,b)=>a+b,0)/v.length, sd=Math.sqrt(v.reduce((a,b)=>a+(b-m)*(b-m),0)/v.length);
    return sd>1e-6? RATING_SD/sd : 10;
  });
}
function matchRatings(fiveId){
  return cached('ratings:'+fiveId,()=>{
    const raw=matchRawContrib(fiveId); if(!raw) return null;
    const K=ratingScale(), out={};
    Object.entries(raw).forEach(([id,x])=>{
      const gk= x.gk? .3-.05*x.conceded : 0;
      const parts={base:RATING_BASE, result:0, ga:K*x.goals, actions:K*x.actions, run:K*x.run, gk};
      parts.ai=parts.actions+parts.run;
      const r=Math.max(3,Math.min(10,RATING_BASE+parts.ga+parts.ai+gk));
      out[id]={rating:Math.round(r*10)/10, teamId:x.teamId, parts, hasAi:x.hasAi};
    });
    return out;
  });
}
/* Homme du match : la meilleure note (tous les ex-aequo) */
function manOfTheMatch(fiveId){
  const r=matchRatings(fiveId); if(!r) return [];
  const best=Math.max(...Object.values(r).map(x=>x.rating));
  return Object.keys(r).filter(id=>r[id].rating===best);
}
function teamAvgRating(fiveId,team){
  const r=matchRatings(fiveId); if(!r) return null;
  const v=Object.values(r).filter(x=>x.teamId===team).map(x=>x.rating);
  return v.length? Math.round(v.reduce((a,b)=>a+b,0)/v.length*100)/100 : null;
}
/* Note moyenne d'un joueur sur tous ses fives notés + nombre de fois homme du match */
function playerRatingSummary(playerId){
  return cached('rsum:'+playerId,()=>{
    const games=[];
    fivesSorted().forEach(f=>{ const r=matchRatings(f.id); if(r && r[playerId]) games.push({five:f, rating:r[playerId].rating, motm:manOfTheMatch(f.id).includes(playerId), hasAi:r[playerId].hasAi}); });
    const avg=games.length? games.reduce((a,g)=>a+g.rating,0)/games.length : null;
    return {games, avg:avg===null? null : Math.round(avg*100)/100, motm:games.filter(g=>g.motm).length};
  });
}
/* Couleur de la note (mêmes paliers que Sofascore) */
function ratingClass(r){
  if(r===null||r===undefined) return 'r-none';
  return r>=9? 'r-9' : r>=8? 'r-8' : r>=7? 'r-7' : r>=6.5? 'r-65' : r>=6? 'r-6' : 'r-3';
}
function ratingPill(r,cls,dec){ return `<span class="rating ${ratingClass(r)} ${cls||''}">${r===null||r===undefined? '–' : r.toFixed(dec||1)}</span>`; }
