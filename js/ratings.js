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
   NOTE DU MATCH SUR 10 (inspirée de Sofascore) ET HOMME DU MATCH
   Chaque joueur part de 6,5 et chaque action fait monter ou descendre la note (3,0 à 10,0).
   - buts +0,45, passes décisives +0,30, CSC -0,40, multipliés selon ce que le but change au match
     (écart avant le but, vu de l'équipe qui en profite) : donne l'avantage x1,4, égalise x1,3,
     +2 x1,0, revient à -1 x0,85, +3 x0,8, au-delà (ou réduit un gros retard) x0,6 ;
     x1,2 en plus si le match est serré (écart de 1 ou moins) dans le dernier 20 % du match ;
   - pas de bonus ou malus selon le résultat : la note juge le joueur, pas son équipe ;
   - actions vidéo (fichiers v3, action_values.py) : chaque conduite, passe, perte et récupération vaut ce
     qu'elle change aux chances de marquer et d'encaisser dans les 12 s, mesuré sur NOS matchs selon l'endroit
     du terrain (rien n'est choisi à la main). Récupérations ajustées à la possession adverse (comme Opta).
     Converti en points comme un but (1 but d'écart attendu = 0,45), corrigé pour le ballon non vu, ramené au
     match entier, rapproché de 0 quand il y a peu d'actions (prudence), puis compté par rapport au match.
     Les gardiens n'ont pas cette partie (ils ont la leur, plus bas) ;
   - repli : sur les buts encaissés, être entre le ballon et son but 2 s avant le tir, par rapport à ses
     coéquipiers (la moitié de la valeur d'un but encaissé est répartie ainsi) ;
   - anciens fichiers (sans valeur des actions) : passe réussie +0,025, perdue -0,035, récupération +0,035,
     duel gagné +0,02, perdu -0,02, km +0,25, par rapport au match ;
   - total des actions adouci au-delà de ±1,5 ;
   - gardien (repéré par l'IA) : +0,3, puis -0,05 par but encaissé.
   Seuls les fives qui ont des stats vidéo (IA) sont notés.
   Calculée à chaque affichage : changer la formule ne demande aucune nouvelle saisie.
   ============================================================ */
const RATING_BASE=6.5;
const RATING_ACTIONS={passesOk:.025, passesLost:-.035, interceptions:.035, duelsWon:.02, duelsLost:-.02, distanceKm:.25};
const softCap=(v,c)=>c*Math.tanh(v/c);
/* Poids d'un but selon l'écart AVANT le but, vu de l'équipe qui en profite */
const goalImpactMult=d=> d<=-3? .6 : d===-2? .85 : d===-1? 1.3 : d===0? 1.4 : d===1? 1 : d===2? .8 : .6;
function goalImpactPoints(fiveId){
  return cached('gimpact:'+fiveId,()=>{
    const gs=fiveGoalsWithScore(fiveId), last=Math.max(1,...gs.map(g=>g.minute||0)), v={};
    const add=(id,x)=>{ if(id) v[id]=(v[id]||0)+x; };
    gs.forEach(g=>{ if(!g.team) return;
      const mine= g.team==='A'? g.before.a : g.before.b, theirs= g.team==='A'? g.before.b : g.before.a, d=mine-theirs;
      let m=goalImpactMult(d); if(Math.abs(d)<=1 && (g.minute||0)>=.8*last) m*=1.2;
      if(g.isOwnGoal) add(g.scorerId,-.4*m); else { add(g.scorerId,.45*m); add(g.assisterId,.3*m); } });
    return v;
  });
}
function aiStatsForFive(fiveId){ return (STATE.aiStats||{})[fiveId] || null; }
function aiPlayerStats(fiveId,playerId){
  const s=aiStatsForFive(fiveId);
  return s? (s.players||[]).find(p=>p.playerId===playerId) || null : null;
}
const RATING_GOAL=.45;          // valeur d'un but : sert aussi à convertir la valeur des actions en points
const RATING_SHRINK_N=20;       // prudence : avec n actions, on garde n/(n+20) de la valeur mesurée
function matchRatings(fiveId){
  return cached('ratings:'+fiveId,()=>{
    const five=getFive(fiveId);
    if(!five || isFutureFive(five) || !goalsForFive(fiveId).length || !aiStatsForFive(fiveId)) return null;
    const sc=fiveScore(fiveId);
    const parts=participationsForFive(fiveId).filter(p=>p.teamId==='A'||p.teamId==='B');
    const ai=aiStatsForFive(fiveId), L=ai.analysedMinutes||60, seen=Math.max(.3,(ai.ballSeenPct||100)/100);
    const S=id=>aiPlayerStats(fiveId,id);
    const hasVA=parts.some(p=>S(p.playerId)&&S(p.playerId).actionValue);
    const act={}, cover={};
    if(hasVA){
      // valeur des actions (en buts d'écart attendus), joueurs de champ seulement
      const va={};
      parts.forEach(p=>{ const s=S(p.playerId); if(!s||!s.actionValue||s.goalkeeper) return;
        const n=s.actionValue.actions||0;
        va[p.playerId]=s.actionValue.value_added*(L/Math.max(s.minutes||0,20))*(n/(n+RATING_SHRINK_N))/seen; });
      const ids=Object.keys(va), mu=ids.length? ids.reduce((a,id)=>a+va[id],0)/ids.length : 0;
      if(ids.length>=4) ids.forEach(id=>{ act[id]=RATING_GOAL*(va[id]-mu); });
      // repli : par équipe, taux « entre le ballon et son but » sur les buts encaissés, comparé aux coéquipiers
      ['A','B'].forEach(t=>{
        const conceded= t==='A'? sc.b : sc.a;
        const ps=parts.filter(p=>p.teamId===t).map(p=>({id:p.playerId,s:S(p.playerId)}))
          .filter(x=>x.s&&x.s.cover&&x.s.cover.conceded>0&&!x.s.goalkeeper);
        if(ps.length<2) return;
        const rate=x=>x.s.cover.behind/x.s.cover.conceded, m=ps.reduce((a,x)=>a+rate(x),0)/ps.length;
        ps.forEach(x=>{ cover[x.id]=.5*RATING_GOAL*conceded*(rate(x)-m)/ps.length; });
      });
    } else {
      // anciens fichiers : valeur fixe par action, ramenée au match entier, par rapport à la moyenne du match
      const x={};
      parts.forEach(p=>{ const s=S(p.playerId); if(!s) return;
        const f=L/Math.max(s.minutes||0,20); x[p.playerId]={};
        Object.keys(RATING_ACTIONS).forEach(k=>{ x[p.playerId][k]=(s[k]||0)*f; }); });
      const ids=Object.keys(x), mu={};
      Object.keys(RATING_ACTIONS).forEach(k=>{ mu[k]=ids.length? ids.reduce((a,id)=>a+x[id][k],0)/ids.length : 0; });
      if(ids.length>=4) ids.forEach(id=>{ act[id]=Object.entries(RATING_ACTIONS).reduce((a,[k,w])=>a+w*(x[id][k]-mu[k]),0); });
    }
    const out={};
    parts.forEach(p=>{
      const mine= p.teamId==='A'? sc.a : sc.b, theirs= p.teamId==='A'? sc.b : sc.a, gd=mine-theirs;
      const result=0;   // la note juge le joueur, pas le résultat de son équipe
      const ga=goalImpactPoints(fiveId)[p.playerId]||0;
      const aiPart=softCap((act[p.playerId]||0)+(cover[p.playerId]||0),1.5);
      const s=S(p.playerId);
      const gk= s&&s.goalkeeper? .3-.05*theirs : 0;
      const r=Math.max(3,Math.min(10,RATING_BASE+result+ga+aiPart+gk));
      out[p.playerId]={rating:Math.round(r*10)/10, teamId:p.teamId,
        parts:{base:RATING_BASE,result,ga,ai:aiPart,actions:act[p.playerId]||0,cover:cover[p.playerId]||0,gk}, hasAi:!!s};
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
