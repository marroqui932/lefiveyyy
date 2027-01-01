'use strict';
/* ============================================================
   SON DE LA DRAFT : musique à suspense et bruitages fabriqués en direct (Web Audio),
   aucun fichier à charger. intensity : 0 = rien, 1 = attente, 2 = draft, 3 = fin du chrono.
   ============================================================ */
const DraftAudio=(()=>{
  let ctx=null, out=null, music=null, lowpass=null, noiseBuf=null, timer=null, step=0, nextT=0, level=0, muted=false, voiceOn=true;
  const STEP=.125, hz=m=>440*Math.pow(2,(m-69)/12);
  // ré mineur, 4 mesures : basse + accord + motif de cordes
  const BARS=[{b:38,c:[57,62,65]},{b:34,c:[58,62,65]},{b:31,c:[58,62,67]},{b:33,c:[57,61,64]}];

  function init(){
    if(!ctx){
      const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return false;
      ctx=new AC();
      const comp=ctx.createDynamicsCompressor(); comp.threshold.value=-14; comp.ratio.value=5;
      out=ctx.createGain(); out.gain.value=muted?0:.8; 
      const soft=ctx.createWaveShaper(), cv=new Float32Array(1025); for(let i=0;i<1025;i++) cv[i]=.92*Math.tanh(1.3*(i/512-1)); soft.curve=cv;   // évite que les gros impacts saturent
      out.connect(comp); comp.connect(soft); soft.connect(ctx.destination);
      lowpass=ctx.createBiquadFilter(); lowpass.type='lowpass'; lowpass.frequency.value=900;
      music=ctx.createGain(); music.gain.value=1.6; lowpass.connect(music); music.connect(out);
      noiseBuf=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
      const d=noiseBuf.getChannelData(0); for(let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    }
    if(ctx.state!=='running') ctx.resume();
    return true;
  }
  /* Une note : montée a, durée d, volume v, glissement éventuel vers f2 */
  function tone(type,f,t,d,v,dest,{a=.005,f2=null,detune=0}={}){
    const o=ctx.createOscillator(), g=ctx.createGain();
    o.type=type; o.frequency.setValueAtTime(f,t); o.detune.value=detune;
    if(f2) o.frequency.exponentialRampToValueAtTime(f2,t+d);
    g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(v,t+a); g.gain.exponentialRampToValueAtTime(.0001,t+Math.max(d,a+.02));
    o.connect(g); g.connect(dest||out); o.start(t); o.stop(t+d+.05);
  }
  function noise(t,d,v,{type='bandpass',f=1000,f2=null,q=1,a=.004,dest=null}={}){
    const s=ctx.createBufferSource(), fl=ctx.createBiquadFilter(), g=ctx.createGain();
    s.buffer=noiseBuf; s.loop=true; fl.type=type; fl.Q.value=q; fl.frequency.setValueAtTime(f,t);
    if(f2) fl.frequency.exponentialRampToValueAtTime(f2,t+d);
    g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(v,t+a); g.gain.exponentialRampToValueAtTime(.0001,t+d);
    s.connect(fl); fl.connect(g); g.connect(dest||out); s.start(t,Math.random()); s.stop(t+d+.05);
  }
  const drum=(t,v)=>{ tone('sine',110,t,.45,v,music,{f2:38}); noise(t,.06,v*.3,{type:'lowpass',f:900,dest:music}); };

  function playStep(t){
    const s=step%16, bar=BARS[Math.floor(step/16)%4];
    if(s===0){
      bar.c.forEach(n=>[-7,7].forEach(dt=>tone('sawtooth',hz(n-12),t,2.15,.028,lowpass,{a:.5,detune:dt})));
      tone('sawtooth',hz(bar.b),t,2.1,.1,lowpass,{a:.03}); tone('sine',hz(bar.b),t,2,.16,music,{a:.03});
    }
    if(level===1){ if(s===0||s===3) drum(t,s?.28:.45); }            // battement de cœur
    else {
      const ost=[0,0,1,0,2,0,1,0,0,0,1,0,2,1,2,1][s], up=level>=3?12:0;
      tone('sawtooth',hz(bar.c[ost]+up),t,.13,s%4===0?.1:.06,lowpass);
      if([0,6,8,14].includes(s)) drum(t,s===0?.6:.38);
    }
    if(s%4===0) noise(t,.03,.05,{type:'highpass',f:6500,dest:music}); // tic-tac
    if(level>=3){ noise(t,.03,s%2?.03:.06,{type:'highpass',f:8000,dest:music}); if(s%2===0) drum(t,.22); }
    step++;
  }
  function loop(){ while(nextT<ctx.currentTime+.25){ if(nextT>ctx.currentTime-.02) playStep(nextT); nextT+=STEP; } }

  return {
    get muted(){ return muted; }, get voiceOn(){ return voiceOn; },
    start(){ return init(); },
    setMuted(m){ muted=m; if(ctx) out.gain.setTargetAtTime(m?0:.8,ctx.currentTime,.03); if(m && window.speechSynthesis) speechSynthesis.cancel(); },
    setVoice(v){ voiceOn=v; if(!v && window.speechSynthesis) speechSynthesis.cancel(); },
    music(l){
      if(!ctx||l===level) return;
      const was=level; level=l;
      if(!l){ clearInterval(timer); timer=null; return; }
      lowpass.frequency.setTargetAtTime([0,900,1900,3600][l],ctx.currentTime,.4);
      if(!was){ step=0; nextT=ctx.currentTime+.06; clearInterval(timer); timer=setInterval(loop,60); loop(); }
    },
    stop(){ this.music(0); if(window.speechSynthesis) speechSynthesis.cancel(); if(ctx) ctx.suspend(); },
    say(txt){
      if(muted||!voiceOn||!window.speechSynthesis) return;
      const u=new SpeechSynthesisUtterance(txt), v=speechSynthesis.getVoices().filter(x=>/^fr/i.test(x.lang));
      u.lang='fr-FR'; u.voice=v.find(x=>/natural|google|premium|enhanced/i.test(x.name))||v.find(x=>/fr.FR/i.test(x.lang))||v[0]||null;
      u.rate=.98; u.pitch=.8; speechSynthesis.cancel(); speechSynthesis.speak(u);
    },
    tick(hard){ if(ctx) tone('square',hard?1500:950,ctx.currentTime,.05,hard?.1:.05); },
    whoosh(){ if(ctx) noise(ctx.currentTime,.5,.35,{f:300,f2:4200,q:.8,a:.2}); },
    boom(){ if(!ctx) return; const t=ctx.currentTime;
      tone('sine',130,t,1.7,.95,out,{f2:27}); tone('triangle',70,t,.9,.5,out,{f2:32}); noise(t,1.1,.5,{type:'lowpass',f:3200,f2:120}); },
    braam(){ if(!ctx) return; const t=ctx.currentTime; [26,38,38.1,45,50].forEach(n=>tone('sawtooth',hz(n),t,1.9,.13,lowpass,{a:.05})); },
    /* Roulement de tambour qui accélère et monte pendant d secondes */
    roll(d){ if(!ctx) return; const t=ctx.currentTime;
      for(let x=0;x<d;){ const k=x/d; noise(t+x,.07,.05+.24*k*k,{f:1700,q:.6}); tone('triangle',180,t+x,.05,.05+.15*k,out,{f2:120}); x+=.085-.045*k; }
      tone('sawtooth',90,t,d,.06,out,{a:d*.9,f2:720}); noise(t,d,.12,{f:400,f2:5200,a:d*.9}); },
    cheer(d=3){ if(!ctx) return; const t=ctx.currentTime;
      noise(t,d,.34,{f:850,f2:1250,q:.5,a:.25}); noise(t,d*.8,.15,{f:2300,q:1.2,a:.4});
      for(let i=0;i<26;i++) noise(t+.2+Math.random()*d*.6,.03,.12,{f:1500+Math.random()*1500,q:1}); },
    whistle(){ if(!ctx) return; const t=ctx.currentTime; [0,.24].forEach((o,i)=>[2750,2860].forEach(f=>tone('square',f,t+o,i?.6:.15,.045,out,{a:.01}))); },
    buzzer(){ if(!ctx) return; const t=ctx.currentTime; [110,116].forEach(f=>tone('sawtooth',f,t,.9,.2,out,{a:.01})); },
    fanfare(){ if(!ctx) return; const t=ctx.currentTime+.05;
      [[0,[62,66,69],.22],[.25,[62,66,69],.12],[.4,[62,66,69],.12],[.55,[67,71,74],.5],[1.1,[69,73,76],.5],[1.65,[74,78,81],2.2]].forEach(([o,ch,d])=>{
        ch.concat(ch[0]-24).forEach(n=>[-6,6].forEach(dt=>tone('sawtooth',hz(n),t+o,d,.05,out,{a:.02,detune:dt}))); drum(t+o,.7); }); }
  };
})();
