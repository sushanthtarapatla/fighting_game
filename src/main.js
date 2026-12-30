import * as THREE from 'three';
import { makeFighterModel } from './characters.js';
import { OUTFITS } from './outfits.js';
import { createEnvironment } from './environment.js';
import { createAnimator } from './animation.js';
import { EMOTES, EmoteController, EmoteParticles } from './emotes.js';
import { createFriendRoom } from './friendRoom.js';
import { BITS } from './net.js';
/* resolves once the first frame is on screen */
export const ready=(function(){
"use strict";
var errBox = document.getElementById('errBox');
window.addEventListener('error', function(e){
  errBox.style.display='block';
  errBox.textContent = 'Something went wrong loading the game: ' + (e.message || 'unknown error');
});
if (typeof THREE === 'undefined') {
  errBox.style.display='block';
  errBox.textContent = 'The 3D engine failed to load. Please reopen the game.';
  return;
}
var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
function lerp(a,b,t){ return a+(b-a)*t; }
function damp(cur,target,rate,dt){ return lerp(cur,target,1-Math.exp(-rate*dt)); }
/* e^-x from plain arithmetic: Math.exp may round differently between browsers, which would split an online match */
function decay(x){ var s=1,t=1; for(var i=1;i<16;i++){ t*=-x/i; s+=t; } return s; }
function rand(a,b){ return a+Math.random()*(b-a); }

/* ================= Audio (synthesized) ================= */
var AC=null, masterGain=null, soundOn=true;
function initAudio(){
  if (AC) { if (AC.state==='suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext||window.webkitAudioContext)();
    masterGain = AC.createGain(); masterGain.gain.value = 0.5; masterGain.connect(AC.destination);
  } catch(e){ AC=null; }
}
/* Optional custom voice lines: drop MP3s into public/audio/ named <fighter>_<event>.mp3
   (susu|yogi) x (intro|special|win|ko). Missing files are skipped silently. */
var voiceCache={};
function loadVoice(name){
  if(!AC||name in voiceCache) return;
  voiceCache[name]=null;
  fetch(import.meta.env.BASE_URL+'audio/'+name+'.mp3').then(function(r){
    var ct=r.headers.get('content-type')||'';
    if(!r.ok||ct.indexOf('audio')<0) throw new Error('none');
    return r.arrayBuffer();
  }).then(function(b){ return AC.decodeAudioData(b); })
    .then(function(buf){ voiceCache[name]=buf; }).catch(function(){});
}
function preloadVoices(){
  ['susu','yogi'].forEach(function(id){ ['intro','special','win','ko'].forEach(function(ev){ loadVoice(id+'_'+ev); }); });
}
function playVoice(id,ev){
  var buf=voiceCache[id+'_'+ev];
  if(!AC||!soundOn||!buf) return;
  var src=AC.createBufferSource(); src.buffer=buf;
  var gn=AC.createGain(); gn.gain.value=0.95;
  src.connect(gn); gn.connect(masterGain); src.start();
}
function tone(f0,f1,dur,type,vol){
  if(!AC||!soundOn) return;
  var t=AC.currentTime, o=AC.createOscillator(), g=AC.createGain();
  o.type=type||'sine'; o.frequency.setValueAtTime(f0,t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20,f1),t+dur);
  g.gain.setValueAtTime(vol||0.3,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t+dur+0.02);
}
function noiseBurst(dur,vol,freq){
  if(!AC||!soundOn) return;
  var t=AC.currentTime, len=Math.floor(AC.sampleRate*dur);
  var buf=AC.createBuffer(1,len,AC.sampleRate), d=buf.getChannelData(0);
  for(var i=0;i<len;i++) d[i]=(Math.random()*2-1)*(1-i/len);
  var src=AC.createBufferSource(); src.buffer=buf;
  var f=AC.createBiquadFilter(); f.type='bandpass'; f.frequency.value=freq||900; f.Q.value=0.8;
  var g=AC.createGain(); g.gain.value=vol||0.3;
  src.connect(f); f.connect(g); g.connect(masterGain); src.start(t);
}
var sfx = {
  swing:function(){ noiseBurst(0.12,0.12,1400); },
  punch:function(){ tone(160,55,0.14,'sine',0.55); noiseBurst(0.08,0.25,700); },
  kick:function(){ tone(120,42,0.2,'sine',0.7); noiseBurst(0.1,0.3,500); },
  block:function(){ tone(520,380,0.09,'square',0.14); noiseBurst(0.05,0.12,2400); },
  jump:function(){ tone(300,620,0.16,'sine',0.12); },
  special:function(){ tone(220,1400,0.4,'sawtooth',0.2); noiseBurst(0.35,0.15,1800); },
  blast:function(){ tone(900,120,0.35,'sawtooth',0.35); noiseBurst(0.3,0.35,600); },
  ko:function(){ tone(200,30,0.8,'sine',0.8); noiseBurst(0.5,0.4,300); },
  bell:function(){ tone(1180,1170,0.7,'sine',0.25); tone(1760,1750,0.5,'sine',0.12); },
  select:function(){ tone(660,880,0.09,'triangle',0.18); }
};

/* ================= Renderer / Scene ================= */
var container = document.getElementById('scene');
var renderer = new THREE.WebGLRenderer({ antialias:true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
container.appendChild(renderer.domElement);

var scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x120e12, 16, 48);
var camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);
camera.position.set(0, 2.7, 10);

var environment=null;
function resize(){
  var w=window.innerWidth, h=window.innerHeight;
  renderer.setSize(w,h);
  camera.aspect=w/h;
  camera.fov = camera.aspect<0.75 ? 58 : camera.aspect<1.1 ? 50 : 45;
  camera.updateProjectionMatrix();
  if(environment) environment.resize(camera.aspect,camera.fov);
}
window.addEventListener('resize', resize); resize();

/* Lights: warm tungsten from the shopfront, neutral light on the fighters */
scene.add(new THREE.HemisphereLight(0xffe6c8, 0x2c2430, 0.8));
var key = new THREE.DirectionalLight(0xffe2ba, 2.0);
key.position.set(6,10,7); key.castShadow=true;
key.shadow.mapSize.set(2048,2048);
key.shadow.camera.left=-9; key.shadow.camera.right=9;
key.shadow.camera.top=9; key.shadow.camera.bottom=-6;
key.shadow.camera.far=32; key.shadow.bias=-0.0004; key.shadow.radius=3;
scene.add(key);
var rim = new THREE.PointLight(0xffa552, 60, 30, 1.8); rim.position.set(-4.5,4.2,-3.2); scene.add(rim); /* spill from the shop: separates fighters from the background */
var faceKey = new THREE.DirectionalLight(0xfff0de, 1.5); faceKey.position.set(-1.5,4,9); scene.add(faceKey); /* keeps faces readable */
var fill = new THREE.PointLight(0xffd9a8, 34, 26, 1.8); fill.position.set(5,4.2,-2.6); scene.add(fill);

/* Night sky with a faint city glow */
var sky = new THREE.Mesh(
  new THREE.SphereGeometry(58, 32, 18),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite:false, fog:false,
    vertexShader:'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader:'varying vec3 vP; void main(){ float h=normalize(vP).y; gl_FragColor=vec4(mix(vec3(0.17,0.10,0.07),vec3(0.018,0.016,0.028),smoothstep(-0.02,0.35,h)),1.0); }'
  })
);
scene.add(sky);

/* Soft round sprite texture */
function glowTexture(){
  var c=document.createElement('canvas'); c.width=c.height=64;
  var x=c.getContext('2d'), g=x.createRadialGradient(32,32,2,32,32,30);
  g.addColorStop(0,'rgba(255,255,255,1)'); g.addColorStop(0.4,'rgba(255,255,255,.55)');
  g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle=g; x.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(c);
}
var glowTex = glowTexture();

/* ================= Arena ================= */
function std(color,rough,metal){ return new THREE.MeshStandardMaterial({color:color,roughness:rough==null?0.75:rough,metalness:metal||0}); }

/* Ring platform with painted top */
function ringTexture(){
  var c=document.createElement('canvas'); c.width=c.height=1024;
  var x=c.getContext('2d');
  /* stone pavers with the shop's red and cream painted on top */
  x.fillStyle='#231e1b'; x.fillRect(0,0,1024,1024);
  for(var ty=0;ty<16;ty++) for(var tx=-1;tx<9;tx++){
    var v=58+Math.random()*13|0; x.fillStyle='rgb('+v+','+(v-6)+','+(v-12)+')';
    x.fillRect(tx*128+(ty%2)*64+2,ty*64+2,124,60);
  }
  for(var i=0;i<5200;i++){ x.fillStyle=i%2?'rgba(255,240,215,'+(Math.random()*0.07)+')':'rgba(20,10,5,'+(Math.random()*0.12)+')';
    x.fillRect(Math.random()*1024,Math.random()*1024,3,3); }
  function ring(r,col,w){ x.beginPath(); x.arc(512,512,r,0,Math.PI*2); x.strokeStyle=col; x.lineWidth=w; x.stroke(); }
  ring(478,'rgba(96,18,17,.92)',62); ring(508,'#e8b04a',8); ring(445,'#b3a88f',5);
  ring(300,'rgba(239,227,200,.28)',5); ring(150,'rgba(120,26,20,.85)',10);
  /* restaurant name around the rim */
  x.save(); x.translate(512,512); x.fillStyle='#d9c79f'; x.font='900 40px Georgia,serif'; x.textAlign='center'; x.textBaseline='middle';
  /* once along the far side, once along the near side, both upright from the camera */
  x.rotate(-Math.PI/2); /* the cylinder cap maps canvas-left to the far side */
  var words='SIDDIQUE KABAB CENTRE';
  [-1,1].forEach(function(side){
    for(var wi=0;wi<words.length;wi++){ x.save(); x.rotate(-side*(wi-(words.length-1)/2)*0.125); x.translate(0,side*478); x.fillText(words[wi],0,0); x.restore(); }
    x.beginPath(); x.arc(side*478,0,8,0,Math.PI*2); x.fill();
  });
  /* crossed skewers in the centre */
  [-1,1].forEach(function(s){
    x.save(); x.rotate(s*Math.PI/4); x.globalAlpha=0.62; x.fillStyle='#d9cdb4'; x.fillRect(-128,-4,256,8);
    x.beginPath(); x.moveTo(128,-10); x.lineTo(150,0); x.lineTo(128,10); x.fill();
    for(var k=-3;k<=3;k++){ x.fillStyle=k%2?'#8a351a':'#b07c30'; x.beginPath(); x.ellipse(k*29,0,16,21,0,0,Math.PI*2); x.fill(); }
    x.restore();
  });
  x.restore();
  var t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8; return t;
}
var platform = new THREE.Mesh(
  new THREE.CylinderGeometry(5.3,5.7,0.42,56),
  [ std(0x5a1a17,0.8),
    new THREE.MeshStandardMaterial({map:ringTexture(),roughness:0.62}),
    std(0x2a2422,1) ]
);
platform.position.y=-0.21; platform.receiveShadow=true; scene.add(platform);

var glowRing = new THREE.Mesh(new THREE.TorusGeometry(5.32,0.045,10,90),
  new THREE.MeshStandardMaterial({color:0xffc46a,emissive:0xff9a2e,emissiveIntensity:1.6,roughness:0.4}));
glowRing.rotation.x=Math.PI/2; glowRing.position.y=0.01; scene.add(glowRing);

/* Siddique Kabab Centre: street, shopfront and props */
environment = createEnvironment(scene, renderer, glowTex);
environment.resize(camera.aspect, camera.fov);

/* Drifting dust / embers */
var dustGeo=new THREE.BufferGeometry(), dustN=130, dustPos=new Float32Array(dustN*3);
for(var di=0;di<dustN;di++){ dustPos[di*3]=rand(-8,8); dustPos[di*3+1]=rand(0.2,5); dustPos[di*3+2]=rand(-5,3); }
dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
var dust=new THREE.Points(dustGeo,new THREE.PointsMaterial({map:glowTex,color:0xffb066,size:0.06,
  transparent:true,opacity:0.4,depthWrite:false}));
scene.add(dust);

/* ================= Particles (hit bursts) ================= */
var P_MAX=360, pPos=new Float32Array(P_MAX*3), pCol=new Float32Array(P_MAX*3);
var particles=[];
for(var pi=0;pi<P_MAX;pi++){ particles.push({life:0,x:0,y:-10,z:0,vx:0,vy:0,vz:0}); pPos[pi*3+1]=-10; }
var pGeo=new THREE.BufferGeometry();
pGeo.setAttribute('position',new THREE.BufferAttribute(pPos,3));
pGeo.setAttribute('color',new THREE.BufferAttribute(pCol,3));
var pPoints=new THREE.Points(pGeo,new THREE.PointsMaterial({map:glowTex,size:0.17,vertexColors:true,
  transparent:true,opacity:0.95,depthWrite:false,blending:THREE.AdditiveBlending}));
pPoints.frustumCulled=false; scene.add(pPoints);
var pCursor=0, tmpColor=new THREE.Color();
function burst(x,y,z,colorHex,n,speed){
  tmpColor.setHex(colorHex);
  for(var i=0;i<n;i++){
    var p=particles[pCursor]; pCursor=(pCursor+1)%P_MAX;
    var a=rand(0,Math.PI*2), e=rand(-0.7,1.0), s=rand(0.4,1)*speed;
    p.life=rand(0.3,0.65); p.x=x; p.y=y; p.z=z;
    p.vx=Math.cos(a)*s; p.vy=e*s+1.2; p.vz=Math.sin(a)*s*0.6+0.8;
    var idx=particles.indexOf(p);
    pCol[idx*3]=tmpColor.r; pCol[idx*3+1]=tmpColor.g; pCol[idx*3+2]=tmpColor.b;
  }
  pGeo.attributes.color.needsUpdate=true;
}
function updateParticles(dt){
  for(var i=0;i<P_MAX;i++){
    var p=particles[i];
    if(p.life>0){
      p.life-=dt; p.vy-=7*dt; p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt;
      if(p.y<0.03){ p.y=0.03; p.vy*=-0.4; }
      if(p.life<=0) p.y=-10;
    }
    pPos[i*3]=p.x; pPos[i*3+1]=p.y; pPos[i*3+2]=p.z;
  }
  pGeo.attributes.position.needsUpdate=true;
}

/* ================= Fighter models ================= */
function nameSprite(name,colorCss){
  var c=document.createElement('canvas'); c.width=384; c.height=96;
  var x=c.getContext('2d');
  x.font='900 italic 58px Arial'; x.textAlign='center'; x.textBaseline='middle';
  x.lineWidth=10; x.strokeStyle='rgba(10,6,30,.85)';
  x.strokeText(name,192,50); x.fillStyle=colorCss; x.fillText(name,192,50);
  var t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
  var s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));
  s.scale.set(1.55,0.39,1); return s;
}

var emoteFx=new EmoteParticles(scene,glowTex);
/* Emotes belong to the fighter who won, and only once the match is over */
function canEmote(f){ return G.phase==='matchEnd'&&victory.winner===f; }

function buildFighter(cfg){
  var model=makeFighterModel(THREE,cfg);
  var tag=nameSprite(cfg.name,cfg.tagColor);
  tag.position.y=model.height+0.24; model.root.add(tag);
  scene.add(model.root);
  var fighter={
    cfg:cfg, name:cfg.name, root:model.root, joints:model.joints, anim:createAnimator(model), tag:tag, mats:model.mats, face:model.face,
    x:0, y:0, vy:0, vx:0, facing:1, hp:cfg.hp, maxHp:cfg.hp, meter:0, wins:0,
    state:'idle', stateT:0, cooldownUntil:0, hitDone:false, spawned:false,
    combo:0, comboT:0, flash:0, phase:rand(0,6), aiMove:0, aiBlock:false, aiNext:0
  };
  fighter.emoteController=new EmoteController(fighter,emoteFx,cfg,canEmote);
  return fighter;
}

var susu = buildFighter({
  id:'susu', name:'SUSU', width:1.0,
  shirt:OUTFITS.susu.shirt, pants:OUTFITS.susu.pants, shoe:OUTFITS.susu.shoe,
  tagColor:'#7dd3fc', hp:100, speed:3.45, dmgMul:0.92, specialName:'GARDEN KING BLAST', blast:0x4ade80,
  emotes:['flying_kiss','laughing','flex'], defaultEmote:'flying_kiss'
});
var yogi = buildFighter({
  id:'yogi', name:'YOGI', width:1.42,
  shirt:OUTFITS.yogi.shirt, pants:OUTFITS.yogi.pants, shoe:OUTFITS.yogi.shoe,
  tagColor:'#fdba74', hp:118, speed:2.7, dmgMul:1.18, specialName:'BELLY BLAST', blast:0xfb923c,
  emotes:['flying_kiss','laughing','flex'], defaultEmote:'laughing'
});

/* ================= Game state ================= */
var G = {
  phase:'menu', /* menu | intro | fight | roundEnd | matchEnd */
  mode:'cpu', selected:'susu',
  player:susu, opponent:yogi, left:susu, right:yogi,
  round:1, timer:60, phaseT:0, time:0, shake:0, slowT:0, paused:false,
  roundWinner:null
};
var projectiles=[];

var $=function(id){ return document.getElementById(id); };
var bannerEl=$('banner'), bannerSubEl=$('bannerSub'), comboEl=$('combo');
var bannerTimer=null;
function showBanner(text,sub,holdMs){
  bannerEl.textContent=text; bannerEl.classList.add('show');
  bannerSubEl.textContent=sub||''; bannerSubEl.classList.toggle('show',!!sub);
  if(bannerTimer) clearTimeout(bannerTimer);
  if(holdMs) bannerTimer=setTimeout(hideBanner,holdMs);
}
function hideBanner(){ bannerEl.classList.remove('show'); bannerSubEl.classList.remove('show'); }

function floater(worldX,worldY,text,color){
  var v=new THREE.Vector3(worldX,worldY,0).project(camera);
  var el=document.createElement('div');
  el.className='floater'; el.textContent=text; if(color) el.style.color=color;
  el.style.left=((v.x*0.5+0.5)*window.innerWidth)+'px';
  el.style.top=((-v.y*0.5+0.5)*window.innerHeight)+'px';
  document.body.appendChild(el);
  setTimeout(function(){ el.remove(); },850);
}

/* ================= Combat ================= */
function opponentOf(f){ return f===G.left?G.right:G.left; }
function canAct(f){
  return G.phase==='fight' && (f.state==='idle'||f.state==='walk'||f.state==='block');
}
function tryAttack(f,kind){
  if(!canAct(f) || G.time<f.cooldownUntil) return false;
  if(kind==='special'){
    if(f.meter<100) { if(f===G.player) floater(f.x,2.3,'METER NOT FULL','#c4b5fd'); return false; }
    f.meter=0;
  }
  f.state=kind; f.stateT=0; f.hitDone=false; f.spawned=false;
  f.cooldownUntil=G.time+(kind==='punch'?0.42:kind==='kick'?0.62:0.8);
  if(kind==='punch'||kind==='kick') sfx.swing();
  if(kind==='special'){ sfx.special(); playVoice(f.cfg.id,'special'); floater(f.x,2.45,f.cfg.specialName+'!',f===susu?'#7dd3fc':'#fdba74'); }
  return true;
}
function tryJump(f){
  if(!canAct(f)||f.y>0.01) return;
  f.vy=7.4; f.state='jump'; f.stateT=0; sfx.jump();
  burst(f.x,0.08,0.2,0xcfd8ff,8,1.4);
}
function applyDamage(att,def,base,heavy){
  if(def.state==='ko'||G.phase!=='fight') return;
  var blocking = def.state==='block' && def.y<0.05;
  var dmg = blocking ? Math.max(1,Math.round(base*0.15)) : Math.round(base);
  def.hp=Math.max(0,def.hp-dmg);
  att.meter=clamp(att.meter+(blocking?4:11),0,100);
  def.meter=clamp(def.meter+(blocking?6:8),0,100);
  var hx=def.x-att.facing*0.35, hy=def.y+1.35;
  if(blocking){
    sfx.block(); burst(hx,hy,0.45,0x93c5fd,12,2.2);
    floater(def.x,def.y+2.1,'BLOCK','#93c5fd');
    def.vx=att.facing*1.4; def.anim.impulse('block');
  } else {
    if(heavy) sfx.kick(); else sfx.punch();
    burst(hx,hy,0.45,heavy?0xffb020:0xffd23e,heavy?26:16,heavy?4.2:3.2);
    floater(def.x,def.y+2.15,'-'+dmg,heavy?'#ffb020':'#ffffff');
    def.vx=att.facing*(heavy?4.4:3.0);
    if(def.y>0.05) def.vy=Math.max(def.vy,2.2);
    def.state='hit'; def.stateT=0; def.flash=1; def.anim.impulse(heavy?'heavy':'hit');
    att.combo++; att.comboT=1.3;
    if(att.combo>=2) showCombo(att);
    if(!reducedMotion) G.shake=Math.min(0.32,G.shake+(heavy?0.2:0.11));
    if(heavy) G.slowT=Math.max(G.slowT,0.07);
  }
  if(G.mode==='practice'){ if(def.hp<=def.maxHp*0.25) def.hp=def.maxHp; att.meter=Math.max(att.meter,Math.min(100,att.meter+6)); }
  else if(def.hp<=0) endRound(att,'KO');
}
function showCombo(att){
  comboEl.innerHTML=att.combo+' HITS<small>'+att.name+' COMBO</small>';
  comboEl.className='show '+(att===G.left?'left':'right');
}
/* Shots are reused and share one light that never leaves the scene: adding a light makes
   three.js rebuild every shader, which froze the first special of a match for seconds */
var blastLight=new THREE.PointLight(0xffffff,0,7,1.8); scene.add(blastLight);
var blastPool=[];
function makeBlast(){
  var mesh=new THREE.Mesh(new THREE.SphereGeometry(0.24,20,16),
    new THREE.MeshStandardMaterial({emissiveIntensity:2.2,roughness:0.3}));
  var spr=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,transparent:true,opacity:0.85,depthWrite:false}));
  spr.scale.set(1.5,1.5,1); mesh.add(spr); mesh.userData.glow=spr;
  mesh.visible=false; scene.add(mesh); return mesh;
}
for(var bi=0;bi<3;bi++) blastPool.push(makeBlast());
function removeBlast(p){ p.mesh.visible=false; blastPool.push(p.mesh); }
function clearBlasts(){ projectiles.forEach(removeBlast); projectiles=[]; blastLight.intensity=0; }
function spawnBlast(f){
  var mesh=blastPool.pop()||makeBlast();
  mesh.material.color.set(f.cfg.blast); mesh.material.emissive.set(f.cfg.blast); mesh.userData.glow.material.color.set(f.cfg.blast);
  mesh.position.set(f.x+f.facing*0.75,f.y+1.35,0.15); mesh.rotation.z=0; mesh.visible=true;
  projectiles.push({mesh:mesh,owner:f,vx:f.facing*7.6,life:1.6});
  burst(mesh.position.x,mesh.position.y,0.3,f.cfg.blast,18,2.6);
}
function updateProjectiles(dt){
  for(var i=projectiles.length-1;i>=0;i--){
    var p=projectiles[i], def=opponentOf(p.owner);
    p.life-=dt; p.mesh.position.x+=p.vx*dt;
    p.mesh.rotation.z-=p.vx*dt*2;
    if(Math.random()<0.75) burst(p.mesh.position.x,p.mesh.position.y,0.2,p.owner.cfg.blast,2,0.7);
    var hit = Math.abs(p.mesh.position.x-def.x)<0.55 &&
              p.mesh.position.y>def.y+0.35 && p.mesh.position.y<def.y+2.05;
    if(hit && G.phase==='fight'){
      sfx.blast(); applyDamage(p.owner,def,17*p.owner.cfg.dmgMul,true);
      burst(p.mesh.position.x,p.mesh.position.y,0.4,p.owner.cfg.blast,30,4.5);
      removeBlast(p); projectiles.splice(i,1); continue;
    }
    if(p.life<=0||Math.abs(p.mesh.position.x)>7.5){ removeBlast(p); projectiles.splice(i,1); }
  }
  var lit=projectiles[projectiles.length-1]; /* the light follows the newest shot */
  blastLight.intensity=lit?26:0;
  if(lit){ blastLight.color.set(lit.owner.cfg.blast); blastLight.position.copy(lit.mesh.position); }
}

/* ================= Round flow ================= */
function placeFighters(){
  G.left.x=-2.25; G.right.x=2.25;
  [G.left,G.right].forEach(function(f){
    f.y=0; f.vy=0; f.vx=0; f.state='idle'; f.stateT=0; f.combo=0; f.flash=0;
    f.anim.reset(); f.tag.visible=true;
  });
  G.left.facing=1; G.right.facing=-1;
}
function startMatch(){
  initAudio(); preloadVoices();
  if(G.mode==='net'){ G.left=net.hostFighter; G.right=G.left===susu?yogi:susu; G.player=net.isHost?G.left:G.right; }
  else if(G.mode==='2p'){ G.player=susu; G.left=susu; G.right=yogi; }
  else if(G.selected==='susu'){ G.player=susu; G.left=susu; G.right=yogi; }
  else { G.player=yogi; G.left=yogi; G.right=susu; }
  G.opponent=opponentOf(G.player);
  susu.wins=0; yogi.wins=0; susu.meter=0; yogi.meter=0;
  G.round=1; G.introPlayed=false; G.paused=false; $('pauseBtn').textContent=G.mode==='net'?'LEAVE':'PAUSE';
  $('menu').classList.add('hidden');
  hideVictory();
  updateHudLabels();
  startRound();
}
function startRound(){
  clearBlasts();
  susu.hp=susu.maxHp; yogi.hp=yogi.maxHp;
  placeFighters();
  G.timer=60; G.phase='intro'; G.phaseT=0; G.roundWinner=null;
  comboEl.className='';
  showBanner('ROUND '+G.round,'FIRST TO WIN 2 ROUNDS');
  sfx.bell();
  updateHud();
}
function endRound(winner,reason){
  if(G.phase!=='fight') return;
  G.phase='roundEnd'; G.phaseT=0; G.roundWinner=winner;
  comboEl.className='';
  if(winner) winner.wins++;
  var loser=winner?opponentOf(winner):null;
  if(reason==='KO'&&loser){
    loser.state='ko'; loser.stateT=0; loser.vx=winner.facing*3.4; loser.vy=3.2;
    sfx.ko(); playVoice(loser.cfg.id,'ko'); playVoice(winner.cfg.id,'win'); if(!reducedMotion) G.shake=0.45; G.slowT=0.55;
    burst(loser.x,1.2,0.4,0xffd23e,42,5.5);
    showBanner('K.O.!',winner.name+' WINS THE ROUND');
  } else if(winner){
    showBanner('TIME UP',winner.name+' WINS THE ROUND');
    sfx.bell();
  } else {
    showBanner('DRAW','NOBODY TAKES THE ROUND');
    sfx.bell();
  }
  updateHud();
}
function endMatch(){
  G.phase='matchEnd'; G.phaseT=0;
  var winner=susu.wins>=2?susu:yogi;
  if(winner.state!=='ko'){ winner.state='win'; winner.stateT=0; }
  var loser=opponentOf(winner);
  $('menuTitle').innerHTML=winner.name+' <span class="vs">WINS!</span>';
  $('menuSub').textContent='Final score: '+susu.name+' '+susu.wins+' — '+yogi.wins+' '+yogi.name+
    (G.mode==='cpu' ? (winner===G.player?'  ·  You take the bragging rights.':'  ·  Rematch?') : '  ·  Great fight, both of you.');
  $('fightBtn').textContent='REMATCH';
  hideBanner();
  showVictory(winner);
  burst(winner.x,2.2,0.3,0xffd23e,50,5);
  burst(loser.x,1.6,0.3,0x93c5fd,24,3.5);
}

/* ================= Victory presentation ================= */
var victory={winner:null, blend:0, t:0, shown:null};
var emoteBtns={};
function showVictory(winner){
  victory.winner=winner; victory.t=0; victory.shown=null;
  $('victoryTitle').textContent=winner.name+' WINS!';
  $('victoryScore').textContent=susu.name+' '+susu.wins+' — '+yogi.wins+' '+yogi.name;
  var row=$('emoteRow'); row.textContent=''; emoteBtns={};
  winner.emoteController.emotes.forEach(function(id){
    var def=EMOTES[id], b=document.createElement('button');
    b.className='emoteBtn'; b.innerHTML='<kbd></kbd><span class="eic"></span><span class="enm"></span>';
    b.children[0].textContent=def.key; b.children[1].textContent=def.icon; b.children[2].textContent=def.name;
    b.disabled=G.mode==='net'&&winner!==G.player; /* online, only the winner chooses */
    b.addEventListener('click',function(){ b.blur(); playEmote(id); }); /* blur: Enter and Space stay on REMATCH */
    row.appendChild(b); emoteBtns[id]=b;
  });
  $('menuBtn').textContent=G.mode==='net'?'LEAVE ROOM':'MENU';
  document.body.classList.add('victory');
  susu.tag.visible=yogi.tag.visible=false;
  winner.emoteController.start(G.mode==='cpu'&&winner!==G.player); /* a winning CPU keeps showing off */
}
function hideVictory(){
  document.body.classList.remove('victory');
  susu.emoteController.stop(); yogi.emoteController.stop(); emoteFx.clear();
  victory.winner=null; victory.blend=0;
}
function playEmote(id,remote){
  var w=victory.winner; if(!w) return;
  if(G.mode==='net'&&(w===G.player)===!!remote) return;
  w.emoteController.auto=false; /* the player has taken over */
  if(w.emoteController.play(id)){ initAudio(); sfx.select(); if(G.mode==='net'&&!remote) friendRoom.sendEmote(id); }
}
function updateVictory(dt){
  var w=victory.winner; if(!w) return;
  victory.t+=dt;
  w.emoteController.update(dt); emoteFx.update(dt);
  var cur=w.emoteController.current, id=cur?cur.id:'';
  if(id!==victory.shown){
    victory.shown=id;
    for(var k in emoteBtns){ emoteBtns[k].classList.toggle('active',k===id); emoteBtns[k].setAttribute('aria-pressed',k===id); }
  }
}
function rematch(){ if(G.mode==='net') friendRoom.rematch(); else startMatch(); }
$('rematchBtn').addEventListener('click',function(){ $('rematchBtn').blur(); rematch(); });
$('menuBtn').addEventListener('click',function(){ sfx.select(); if(G.mode==='net'){ friendRoom.leave(); return; } hideVictory(); $('menu').classList.remove('hidden'); });
var camPos=new THREE.Vector3(), camLook=new THREE.Vector3(), vicPos=new THREE.Vector3(), vicLook=new THREE.Vector3();
/* Eases from the fight camera to a slow orbit around the winner */
function victoryCamera(aspect,dt){
  var w=victory.winner; if(!w) return;
  victory.blend=Math.min(1,victory.blend+dt/1.5);
  var k=victory.blend, e=k*k*k*(k*(k*6-15)+10), tan=Math.tan(camera.fov*Math.PI/360);
  var dist=Math.max(1.78/tan,1.02/(tan*aspect))-0.18*Math.sin(Math.min(1,victory.t/6)*Math.PI/2);
  var ang=reducedMotion?0.12*w.facing:0.34*Math.sin(victory.t*0.32+0.3*w.facing);
  vicPos.set(w.x+Math.sin(ang)*dist,1.5,Math.cos(ang)*dist); vicLook.set(w.x,0.8,0);
  camPos.lerp(vicPos,e); camLook.lerp(vicLook,e);
}

/* ================= Input ================= */
var keys={}, touch={left:false,right:false,block:false};
function playerInput(){
  var move=0;
  if(keys['KeyA']||touch.left) move-=1;
  if(keys['KeyD']||touch.right) move+=1;
  return {move:move, block:!!(keys['KeyS']||touch.block)};
}
function p2Input(){
  var move=0;
  if(keys['ArrowLeft']) move-=1;
  if(keys['ArrowRight']) move+=1;
  return {move:move, block:!!keys['ArrowDown']};
}
/* One button press by this player: online it is sent to both games, otherwise it acts now */
function press(kind){
  if(G.mode==='net'){ if(G.phase==='fight') friendRoom.press(BITS[kind]); }
  else if(kind==='jump') tryJump(G.player);
  else tryAttack(G.player,kind);
}
window.addEventListener('keydown',function(e){
  if(friendRoom.visible) return; /* typing a room code */
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].indexOf(e.code)>=0) e.preventDefault();
  initAudio();
  if(e.repeat){ keys[e.code]=true; return; }
  keys[e.code]=true;
  if(G.phase==='menu'||G.phase==='matchEnd'){
    if(e.code==='Enter'||e.code==='Space') rematch();
    else if(victory.winner&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
      victory.winner.emoteController.emotes.forEach(function(id){ if(e.code==='Digit'+EMOTES[id].key) playEmote(id); });
    }
    return;
  }
  if(e.code==='KeyP'||e.code==='Escape'){ togglePause(); return; }
  if(G.paused) return;
  if(e.code==='KeyW') press('jump');
  if(e.code==='KeyJ') press('punch');
  if(e.code==='KeyK') press('kick');
  if(e.code==='KeyL') press('special');
  if(G.mode==='2p'){
    var q=yogi;
    if(e.code==='ArrowUp') tryJump(q);
    if(e.code==='Comma'||e.code==='Numpad1') tryAttack(q,'punch');
    if(e.code==='Period'||e.code==='Numpad2') tryAttack(q,'kick');
    if(e.code==='Slash'||e.code==='Numpad3') tryAttack(q,'special');
  }
});
window.addEventListener('keyup',function(e){ keys[e.code]=false; });

function bindHold(id,prop){
  var el=$(id);
  function on(e){ e.preventDefault(); initAudio(); touch[prop]=true; el.classList.add('held'); }
  function off(e){ if(e) e.preventDefault(); touch[prop]=false; el.classList.remove('held'); }
  el.addEventListener('pointerdown',on);
  el.addEventListener('pointerup',off);
  el.addEventListener('pointerleave',off);
  el.addEventListener('pointercancel',off);
  el.addEventListener('contextmenu',function(e){ e.preventDefault(); });
}
function bindTap(id,fn){
  var el=$(id);
  el.addEventListener('pointerdown',function(e){ e.preventDefault(); initAudio(); fn(); });
  el.addEventListener('contextmenu',function(e){ e.preventDefault(); });
}
bindHold('btnLeft','left'); bindHold('btnRight','right'); bindHold('btnBlock','block');
bindTap('btnJump',function(){ press('jump'); });
bindTap('btnPunch',function(){ press('punch'); });
bindTap('btnKick',function(){ press('kick'); });
bindTap('btnSpecial',function(){ press('special'); });

function togglePause(){
  if(G.phase==='menu'||G.phase==='matchEnd'||G.mode==='net') return; /* nobody can pause an online match */
  G.paused=!G.paused;
  $('pauseBtn').textContent=G.paused?'RESUME':'PAUSE';
  if(G.paused) showBanner('PAUSED','TAP RESUME TO KEEP FIGHTING');
  else hideBanner();
}
var leaveArm=0;
$('pauseBtn').addEventListener('click',function(){
  initAudio(); $('pauseBtn').blur();
  if(G.mode!=='net'){ togglePause(); return; }
  if(performance.now()-leaveArm<2500){ leaveArm=0; friendRoom.leave(); return; }
  leaveArm=performance.now(); $('pauseBtn').textContent='SURE?';
  setTimeout(function(){ if(G.mode==='net') $('pauseBtn').textContent='LEAVE'; },2500);
});
$('soundBtn').addEventListener('click',function(){
  initAudio(); soundOn=!soundOn;
  $('soundBtn').textContent=soundOn?'SOUND ON':'SOUND OFF';
  if(soundOn) sfx.select();
});

/* Menu wiring */
function selectChar(id){
  G.selected=id; initAudio(); sfx.select();
  $('pickSusu').classList.toggle('sel',id==='susu');
  $('pickYogi').classList.toggle('sel',id==='yogi');
}
function selectMode(mode){
  G.mode=mode; initAudio(); sfx.select();
  $('modeCpu').classList.toggle('sel',mode==='cpu');
  $('mode2p').classList.toggle('sel',mode==='2p');
  $('modePractice').classList.toggle('sel',mode==='practice');
  $('p2Hint').style.display=mode==='2p'?'inline':'none';
}
$('pickSusu').addEventListener('click',function(){ selectChar('susu'); });
$('pickYogi').addEventListener('click',function(){ selectChar('yogi'); });
$('modeCpu').addEventListener('click',function(){ selectMode('cpu'); });
$('mode2p').addEventListener('click',function(){ selectMode('2p'); });
$('modePractice').addEventListener('click',function(){ selectMode('practice'); });
$('fightBtn').addEventListener('click',startMatch);

/* ================= AI ================= */
function updateAI(f,dt){
  var foe=opponentOf(f);
  var dist=Math.abs(foe.x-f.x), dir=foe.x>f.x?1:-1;
  f.aiNext-=dt;
  var aggression=0.55+0.16*(G.round-1)+0.14*G.player.wins; /* ramps up */
  if(f.aiNext<=0){
    f.aiNext=rand(0.16,0.34)/aggression;
    f.aiBlock=false; f.aiMove=0;
    var foeAttacking=(foe.state==='punch'||foe.state==='kick'||foe.state==='special');
    if(foeAttacking&&dist<2.1&&Math.random()<0.38*aggression){ f.aiBlock=true; }
    else if(f.meter>=100&&dist>1.9&&Math.random()<0.8){ tryAttack(f,'special'); }
    else if(dist>1.55){
      f.aiMove=dir;
      if(Math.random()<0.10) tryJump(f);
      else if(dist<2.3&&Math.random()<0.22*aggression) tryAttack(f,'kick');
    } else {
      var r=Math.random();
      if(r<0.42*aggression) tryAttack(f,'punch');
      else if(r<0.42*aggression+0.26) tryAttack(f,'kick');
      else if(r<0.78) f.aiBlock=true;
      else if(r<0.88) f.aiMove=-dir;
      else tryJump(f);
    }
  }
  /* Keep closing the gap between decisions */
  if(!f.aiBlock&&dist>1.5&&f.state!=='hit') f.aiMove=dir;
  return {move:f.aiMove,block:f.aiBlock};
}

/* ================= Fighter update + posing ================= */
var ATTACKS={
  punch:{dur:0.38,hitAt:0.13,range:1.32,dmg:6.5,heavy:false},
  kick:{dur:0.56,hitAt:0.22,range:1.55,dmg:10.5,heavy:true}
};
function updateFighter(f,input,dt){
  var foe=opponentOf(f);
  f.stateT+=dt;
  if(f.comboT>0){ f.comboT-=dt; if(f.comboT<=0){ f.combo=0; if(f===G.left||f===G.right) comboEl.className=''; } }
  if(f.flash>0) f.flash=Math.max(0,f.flash-dt*5);

  /* Facing */
  if(f.state!=='ko'&&G.phase!=='menu') f.facing=foe.x>=f.x?1:-1;

  /* Attack hit checks */
  if((f.state==='punch'||f.state==='kick')&&!f.hitDone){
    var atk=ATTACKS[f.state];
    if(f.stateT>=atk.hitAt){
      f.hitDone=true;
      var dx=Math.abs(foe.x-f.x), dy=Math.abs(foe.y-f.y);
      if(dx<atk.range+foe.cfg.width*0.22&&dy<1.15&&G.phase==='fight'){
        applyDamage(f,foe,atk.dmg*f.cfg.dmgMul,atk.heavy);
      }
    }
  }
  if(f.state==='special'&&!f.spawned&&f.stateT>=0.24){
    f.spawned=true; spawnBlast(f);
  }

  /* State exits */
  if(f.state==='punch'&&f.stateT>=ATTACKS.punch.dur) f.state='idle';
  else if(f.state==='kick'&&f.stateT>=ATTACKS.kick.dur) f.state='idle';
  else if(f.state==='special'&&f.stateT>=0.55) f.state='idle';
  else if(f.state==='hit'&&f.stateT>=0.30) f.state='idle';

  /* Movement */
  var moving=0;
  if(G.phase==='fight'&&(f.state==='idle'||f.state==='walk'||f.state==='block')){
    if(input.block&&f.y<0.05){ f.state='block'; }
    else{
      if(f.state==='block') f.state='idle';
      moving=input.move;
      if(moving!==0){ f.state='walk'; f.x+=moving*f.cfg.speed*dt; }
      else if(f.state==='walk') f.state='idle';
    }
  }
  /* Air control */
  if(f.y>0.02&&(f.state==='jump'||f.state==='punch'||f.state==='kick')){
    f.x+=input.move*f.cfg.speed*0.72*dt;
  }
  /* Knockback + gravity */
  f.x+=f.vx*dt; f.vx*=decay(7*dt);
  if(f.y>0||f.vy>0){
    f.y+=f.vy*dt; f.vy-=19*dt;
    if(f.y<=0){
      f.y=0; f.vy=0;
      if(f.state==='jump') f.state='idle';
      if(f.state!=='ko') burst(f.x,0.06,0.25,0xbfa88a,9,1.2); /* once, on touchdown */
    }
  }
  f.x=clamp(f.x,-4.55,4.55);
  poseFighter(f,dt);
}

var animCtx={time:0,phase:'menu',phaseT:0,roundWinner:null};
function poseFighter(f,dt){
  animCtx.time=G.time; animCtx.phase=G.phase; animCtx.phaseT=G.phaseT; animCtx.roundWinner=G.roundWinner;
  f.anim.update(f,dt,animCtx);
  if(f.state==='ko'){
    if(f.stateT>=0.55&&!f.landed){ f.landed=true; burst(f.x,0.15,0.3,0xcfd8ff,20,2.6); }
  } else f.landed=false;
  f.face.setState(f.state==='win'?f.emoteController.face:f.state); f.face.update(dt);

  /* Hit flash */
  for(var i=0;i<f.mats.length;i++){
    f.mats[i].emissive.setScalar((f.mats[i].userData.eb||0)+f.flash*0.7);
  }
  f.tag.material.opacity=f.state==='ko'?0.35:1;
}

/* ================= HUD ================= */
function updateHudLabels(){
  var rival=G.mode==='net'?'FRIEND':'CPU';
  $('nameL').innerHTML=G.left.name+' <span class="tag">'+(G.mode==='2p'?'P1':(G.left===G.player?'YOU':rival))+'</span>';
  $('nameR').innerHTML=G.right.name+' <span class="tag">'+(G.mode==='2p'?'P2':(G.right===G.player?'YOU':rival))+'</span>';
  $('keyHints').innerHTML = G.mode==='2p'
    ? 'P1: <b>A/D</b> move <b>W</b> jump <b>S</b> block <b>J</b> punch <b>K</b> kick <b>L</b> special &nbsp;·&nbsp; P2: <b>Arrows</b> + <b>, . /</b>'
    : 'Move <b>A / D</b> &nbsp; Jump <b>W</b> &nbsp; Block <b>S</b> &nbsp; Punch <b>J</b> &nbsp; Kick <b>K</b> &nbsp; Special <b>L</b>';
}
function setBar(el,f){
  var pct=clamp(f.hp/f.maxHp*100,0,100);
  el.style.width=pct+'%';
  el.className='barFill'+(pct<=22?' crit':pct<=48?' low':'');
}
function updateHud(){
  setBar($('hpL'),G.left); setBar($('hpR'),G.right);
  var ml=$('meterL'),mr=$('meterR');
  ml.style.width=G.left.meter+'%'; mr.style.width=G.right.meter+'%';
  ml.className='meterFill'+(G.left.meter>=100?' full':'');
  mr.className='meterFill'+(G.right.meter>=100?' full':'');
  $('timer').textContent=Math.max(0,Math.ceil(G.timer));
  $('timer').style.color=G.timer<=10&&G.phase==='fight'?'#ff6b4a':'#fff';
  $('roundLabel').textContent='ROUND '+G.round;
  [['pipsL',G.left],['pipsR',G.right]].forEach(function(pair){
    var pips=$(pair[0]).children;
    for(var i=0;i<pips.length;i++) pips[i].className='pip'+(i<pair[1].wins?' won':'');
  });
  $('btnSpecial').classList.toggle('ready',G.player.meter>=100&&G.phase==='fight');
}

/* ================= Main loop ================= */
placeFighters();
updateHudLabels(); updateHud();
var lastNow=performance.now();
var camX=0, slowAvg=0.012;
/* Advances the whole game by one frame. netIn: both players' held buttons during an online match */
function simStep(rawDt,netIn){
  var scale=1;
  if(G.slowT>0){ G.slowT-=rawDt; scale=0.35; }
  var dt=G.paused?0:rawDt*scale;
  G.time+=dt;

  if(dt>0){
    /* Phase logic */
    if(G.phase==='intro'){
      G.phaseT+=dt;
      if(G.phaseT>1.05&&G.phaseT<1.15) { showBanner('FIGHT!','',650); if(G.round===1&&!G.introPlayed){ G.introPlayed=true; playVoice(G.left.cfg.id,'intro'); } }
      if(G.phaseT>=1.25){ G.phase='fight'; }
    } else if(G.phase==='fight'){
      if(G.mode!=='practice') G.timer-=dt;
      if(G.timer<=0){
        G.timer=0;
        if(G.left.hp===G.right.hp) endRound(null,'TIME');
        else endRound(G.left.hp>G.right.hp?G.left:G.right,'TIME');
      }
    } else if(G.phase==='roundEnd'){
      G.phaseT+=dt;
      if(G.phaseT>=2.3){
        if(susu.wins>=2||yogi.wins>=2) endMatch();
        else { G.round++; startRound(); }
      }
    }

    /* Inputs */
    var inL={move:0,block:false}, inR={move:0,block:false};
    if(G.phase==='fight'){
      if(netIn){ inL=netIn[0]; inR=netIn[1]; }
      else if(G.mode==='2p'){ inL=playerInput(); inR=p2Input(); }
      else{
        var pin=playerInput(), ain=G.mode==='practice'?{move:0,block:false}:updateAI(G.opponent,dt);
        if(G.player===G.left){ inL=pin; inR=ain; } else { inR=pin; inL=ain; }
      }
    }
    updateFighter(G.left,inL,dt);
    updateFighter(G.right,inR,dt);
    updateVictory(dt);

    /* Body separation */
    var dx=G.right.x-G.left.x, minGap=0.78+(G.left.cfg.width+G.right.cfg.width)*0.14;
    if(Math.abs(dx)<minGap&&Math.abs(G.left.y-G.right.y)<1.2&&
       G.left.state!=='ko'&&G.right.state!=='ko'){
      var push=(minGap-Math.abs(dx))/2*(dx>=0?1:-1);
      G.left.x=clamp(G.left.x-push,-4.55,4.55);
      G.right.x=clamp(G.right.x+push,-4.55,4.55);
    }
    updateProjectiles(dt);
    updateParticles(dt);
    updateHud();
  }
}

/* ================= Friend Room (online) ================= */
var net={hostFighter:susu,isHost:false};
function applyBits(f,b){
  if(b&BITS.jump) tryJump(f);
  if(b&BITS.punch) tryAttack(f,'punch');
  if(b&BITS.kick) tryAttack(f,'kick');
  if(b&BITS.special) tryAttack(f,'special');
  return {move:(b&BITS.right?1:0)-(b&BITS.left?1:0),block:!!(b&BITS.block)};
}
var friendRoom=createFriendRoom({
  start:function(id,isHost){
    G.mode='net'; net.hostFighter=id==='susu'?susu:yogi; net.isHost=isHost; leaveArm=0;
    /* both browsers must begin from exactly the same state */
    G.time=0; G.slowT=0; G.shake=0;
    [susu,yogi].forEach(function(f){ f.cooldownUntil=0; f.comboT=0; f.hitDone=f.spawned=f.landed=false; });
    startMatch();
  },
  step:function(l,r){ var a=applyBits(G.left,l), b=applyBits(G.right,r); simStep(1/60,[a,b]); },
  hash:function(){
    var s=[G.phase,G.round,G.timer,G.slowT,projectiles.length].join(), h=5381;
    [G.left,G.right].forEach(function(f){ s+=[f.x,f.y,f.vx,f.vy,f.hp,f.meter,f.state,f.stateT,f.wins].join(); });
    for(var i=0;i<s.length;i++) h=(h*33^s.charCodeAt(i))>>>0;
    return h;
  },
  done:function(){ return G.phase==='matchEnd'; },
  readInput:function(){
    if(G.phase!=='fight') return 0;
    var p=playerInput(); return (p.move<0?BITS.left:0)|(p.move>0?BITS.right:0)|(p.block?BITS.block:0);
  },
  emote:function(id){ if(Object.prototype.hasOwnProperty.call(EMOTES,id)) playEmote(id,true); },
  quit:function(){
    hideVictory(); hideBanner(); selectMode('cpu'); G.phase='menu'; G.slowT=0; keys={}; $('pauseBtn').textContent='PAUSE';
    clearBlasts(); comboEl.className='';
    susu.hp=susu.maxHp; yogi.hp=yogi.maxHp; placeFighters(); updateHudLabels(); updateHud();
    $('menuTitle').innerHTML='SUSU <span class="vs">vs</span> YOGI'; $('menuSub').textContent='Two friends. One ring. Best of three rounds.'; $('fightBtn').textContent='FIGHT!';
  }
});

function animate(){
  requestAnimationFrame(animate);
  try{
    var nowMs=performance.now();
    var rawFrame=(nowMs-lastNow)/1000, rawDt=Math.min(rawFrame,0.08); lastNow=nowMs;
    if(friendRoom.active&&G.phase!=='matchEnd') friendRoom.frame(rawFrame);
    else simStep(rawDt);

    /* Drop the render resolution a step when frames are slow (never for one-off stalls or hidden tabs) */
    if(rawFrame<0.25){
      slowAvg=lerp(slowAvg,rawFrame,0.03);
      if(slowAvg>0.0205&&renderer.getPixelRatio()>1){ renderer.setPixelRatio(Math.max(1,renderer.getPixelRatio()-0.25)); slowAvg=0.012; }
    }

    /* Ambient motion (runs even in menu) */
    var at=performance.now()*0.001;
    environment.update(at,reducedMotion);
    glowRing.material.emissiveIntensity=1.0+Math.sin(at*2.4)*0.25;
    dust.rotation.y=at*0.012;
    dust.position.y=Math.sin(at*0.4)*0.15;

    /* Camera */
    var midX=(G.left.x+G.right.x)/2;
    camX=damp(camX,midX*0.55,4,rawDt);
    var sep=Math.abs(G.right.x-G.left.x);
    var aspect=window.innerWidth/Math.max(1,window.innerHeight);
    var dist=aspect<0.75?12.4:aspect<1.1?6.8:4.9;
    dist+=clamp(sep-3.4,0,3.4)*(aspect<0.75?0.9:0.55);
    if(G.phase==='menu') dist+=0.7;
    G.shake=Math.max(0,G.shake-rawDt*1.6);
    var shx=reducedMotion?0:(Math.random()-0.5)*G.shake*0.5;
    var shy=reducedMotion?0:(Math.random()-0.5)*G.shake*0.4;
    camPos.set(camX,2.15,dist); camLook.set(camX*1.15,1.42,0);
    victoryCamera(aspect,rawDt);
    camera.position.set(camPos.x+shx,camPos.y+shy,camPos.z);
    camera.lookAt(camLook);
    if(import.meta.env.DEV&&window.__cam){ camera.position.set.apply(camera.position,window.__cam.p); camera.lookAt.apply(camera,window.__cam.l); }

    renderer.render(scene,camera);
  }catch(err){
    errBox.style.display='block';
    errBox.textContent='Game error: '+(err&&err.message?err.message:err);
  }
}
if(import.meta.env.DEV) window.__game={THREE:THREE,renderer:renderer,scene:scene,camera:camera,susu:susu,yogi:yogi,G:G,victory:victory,emoteFx:emoteFx,EMOTES:EMOTES,friendRoom:friendRoom};
/* Prepare every shader first, in the background where the browser can, so nothing is built mid-fight */
return renderer.compileAsync(scene,camera).catch(function(e){ console.warn('Shader warm-up skipped:',e); }).then(animate);
})();
