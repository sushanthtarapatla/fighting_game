import * as THREE from 'three';
import { makeFighterModel } from './characters.js';
import { OUTFITS } from './outfits.js';
(function(){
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
scene.fog = new THREE.Fog(0x2a1a4a, 18, 46);
var camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);
camera.position.set(0, 2.7, 10);

function resize(){
  var w=window.innerWidth, h=window.innerHeight;
  renderer.setSize(w,h);
  camera.aspect=w/h;
  camera.fov = camera.aspect<0.75 ? 58 : camera.aspect<1.1 ? 50 : 45;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

/* Lights */
scene.add(new THREE.HemisphereLight(0x8fb7ff, 0x3a2545, 0.75));
var key = new THREE.DirectionalLight(0xffe3b3, 2.0);
key.position.set(6,10,7); key.castShadow=true;
key.shadow.mapSize.set(2048,2048);
key.shadow.camera.left=-9; key.shadow.camera.right=9;
key.shadow.camera.top=9; key.shadow.camera.bottom=-6;
key.shadow.camera.far=32; key.shadow.bias=-0.0004;
scene.add(key);
var rim = new THREE.PointLight(0xff7a2f, 60, 30, 1.8); rim.position.set(-7,4.5,-5); scene.add(rim);
var faceKey = new THREE.DirectionalLight(0xfff0de, 1.5); faceKey.position.set(-1.5,4,9); scene.add(faceKey); /* keeps faces readable */
var fill = new THREE.PointLight(0x38bdf8, 34, 26, 1.8); fill.position.set(7,3.5,5); scene.add(fill);

/* Sky dome with sunset gradient */
var sky = new THREE.Mesh(
  new THREE.SphereGeometry(58, 32, 18),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite:false, fog:false,
    uniforms:{},
    vertexShader:'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader:[
      'varying vec3 vP;',
      'void main(){',
      '  float h = normalize(vP).y;',
      '  vec3 top = vec3(0.07,0.05,0.24);',
      '  vec3 mid = vec3(0.36,0.16,0.45);',
      '  vec3 hor = vec3(0.98,0.46,0.22);',
      '  vec3 c = h > 0.22 ? mix(mid, top, smoothstep(0.22,0.75,h)) : mix(hor, mid, smoothstep(-0.04,0.22,h));',
      '  gl_FragColor = vec4(c,1.0);',
      '}'
    ].join('\n')
  })
);
scene.add(sky);

/* Stars */
(function(){
  var n=420, pos=new Float32Array(n*3);
  for(var i=0;i<n;i++){
    var a=rand(0,Math.PI*2), e=rand(0.25,1.35), r=52;
    pos[i*3]=Math.cos(a)*Math.cos(e)*r; pos[i*3+1]=Math.sin(e)*r; pos[i*3+2]=Math.sin(a)*Math.cos(e)*r;
  }
  var g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos,3));
  var m=new THREE.PointsMaterial({color:0xffffff,size:0.16,transparent:true,opacity:0.75,fog:false,depthWrite:false});
  scene.add(new THREE.Points(g,m));
})();

/* Moon */
var moon = new THREE.Mesh(new THREE.CircleGeometry(2.1,40),
  new THREE.MeshBasicMaterial({color:0xfff3cf,fog:false}));
moon.position.set(-15,10.8,-34); moon.lookAt(0,2,10); scene.add(moon);
var moonGlow = new THREE.Mesh(new THREE.CircleGeometry(3.4,40),
  new THREE.MeshBasicMaterial({color:0xffdf9e,transparent:true,opacity:0.22,fog:false,depthWrite:false}));
moonGlow.position.copy(moon.position); moonGlow.position.z-=0.2; moonGlow.lookAt(0,2,10); scene.add(moonGlow);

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

var farGround = new THREE.Mesh(new THREE.CircleGeometry(46,48), std(0x1d1533,1));
farGround.rotation.x=-Math.PI/2; farGround.position.y=-0.42; farGround.receiveShadow=true; scene.add(farGround);

/* Ring platform with painted top */
function ringTexture(){
  var c=document.createElement('canvas'); c.width=c.height=1024;
  var x=c.getContext('2d');
  x.fillStyle='#3b2a63'; x.fillRect(0,0,1024,1024);
  for(var i=0;i<2600;i++){ x.fillStyle='rgba(255,255,255,'+(Math.random()*0.05)+')';
    x.fillRect(Math.random()*1024,Math.random()*1024,3,3); }
  function ring(r,col,w){ x.beginPath(); x.arc(512,512,r,0,Math.PI*2); x.strokeStyle=col; x.lineWidth=w; x.stroke(); }
  ring(492,'#ffd23e',14); ring(452,'rgba(255,255,255,.75)',5); ring(300,'rgba(56,189,248,.8)',8);
  ring(150,'rgba(255,122,47,.9)',8);
  x.save(); x.translate(512,512);
  x.fillStyle='rgba(255,210,62,.92)';
  x.beginPath();
  for(var si=0;si<10;si++){
    var ang=-Math.PI/2+si*Math.PI/5, rad=si%2?52:118;
    var px=Math.cos(ang)*rad, py=Math.sin(ang)*rad;
    if(si===0) x.moveTo(px,py); else x.lineTo(px,py);
  }
  x.closePath(); x.fill();
  x.restore();
  var t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
}
var platform = new THREE.Mesh(
  new THREE.CylinderGeometry(5.3,5.7,0.42,56),
  [ std(0x2a1d4e,0.85),
    new THREE.MeshStandardMaterial({map:ringTexture(),roughness:0.8}),
    std(0x1d1533,1) ]
);
platform.position.y=-0.21; platform.receiveShadow=true; scene.add(platform);

var glowRing = new THREE.Mesh(new THREE.TorusGeometry(5.32,0.045,10,90),
  new THREE.MeshStandardMaterial({color:0xffd23e,emissive:0xffaa00,emissiveIntensity:1.6,roughness:0.4}));
glowRing.rotation.x=Math.PI/2; glowRing.position.y=0.01; scene.add(glowRing);

/* Torii-style gate + pillars + lanterns */
var woodMat = std(0x8c2f22,0.7), darkWood = std(0x4a2418,0.85);
function box(w,h,d,mat,x,y,z,parent){
  var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true;
  (parent||scene).add(m); return m;
}
[-3.6,3.6].forEach(function(px){
  var pillar=new THREE.Mesh(new THREE.CylinderGeometry(0.24,0.3,5.4,14),woodMat);
  pillar.position.set(px,2.7,-4.6); pillar.castShadow=true; scene.add(pillar);
  box(1.0,0.28,1.0,darkWood,px,0.14,-4.6);
});
var beam1=box(9.6,0.42,0.5,woodMat,0,5.55,-4.6); beam1.rotation.z=0.0;
box(8.2,0.3,0.4,woodMat,0,4.55,-4.6);
box(0.34,1.0,0.4,woodMat,0,5.05,-4.6);

var lanterns=[];
function lantern(x,y,z,color){
  var g=new THREE.Group(); g.position.set(x,y,z);
  var bulb=new THREE.Mesh(new THREE.SphereGeometry(0.21,18,14),
    new THREE.MeshStandardMaterial({color:color,emissive:color,emissiveIntensity:1.5,roughness:0.5}));
  bulb.scale.y=1.2; g.add(bulb);
  var cap=new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.13,0.09,12),darkWood);
  cap.position.y=0.28; g.add(cap);
  var spr=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:color,transparent:true,opacity:0.55,depthWrite:false}));
  spr.scale.set(1.5,1.5,1); g.add(spr);
  scene.add(g); lanterns.push({g:g,baseY:y,phase:rand(0,6)});
  return g;
}
lantern(-3.6,4.0,-4.35,0xffb020); lantern(3.6,4.0,-4.35,0xffb020);
lantern(-1.8,4.25,-4.35,0xff6b4a); lantern(1.8,4.25,-4.35,0xff6b4a); lantern(0,4.25,-4.35,0xffd23e);
[-5.6,5.6].forEach(function(px){
  var post=new THREE.Mesh(new THREE.CylinderGeometry(0.11,0.14,3.1,10),darkWood);
  post.position.set(px,1.55,-2.4); post.castShadow=true; scene.add(post);
  lantern(px,3.25,-2.4,0x38bdf8);
});

/* Name banners */
function bannerMesh(text,bg,fg){
  var c=document.createElement('canvas'); c.width=256; c.height=640;
  var x=c.getContext('2d');
  x.fillStyle=bg; x.fillRect(0,0,256,640);
  x.strokeStyle=fg; x.lineWidth=10; x.strokeRect(14,14,228,612);
  x.fillStyle=fg; x.font='900 italic 92px Arial'; x.textAlign='center';
  var letters=text.split('');
  letters.forEach(function(ch,i){ x.fillText(ch,128,150+i*128); });
  var t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
  var m=new THREE.Mesh(new THREE.PlaneGeometry(0.85,2.15),
    new THREE.MeshStandardMaterial({map:t,roughness:0.85,side:THREE.DoubleSide}));
  m.castShadow=true; return m;
}
var bannerL=bannerMesh('SUSU','#1e3a8a','#7dd3fc'); bannerL.position.set(-4.75,2.6,-3.4); scene.add(bannerL);
var bannerR=bannerMesh('YOGI','#7c2d12','#fdba74'); bannerR.position.set(4.75,2.6,-3.4); scene.add(bannerR);

/* Distant hills + rooftops */
for(var hi=0;hi<7;hi++){
  var hill=new THREE.Mesh(new THREE.ConeGeometry(rand(6,11),rand(3.5,6.5),7),std(0x241647,1));
  hill.position.set(-30+hi*10+rand(-2,2),0.6,-24-rand(0,7)); scene.add(hill);
}
for(var bi=0;bi<16;bi++){
  var bh=rand(1.6,4.6);
  var bld=box(rand(1.4,2.6),bh,1.6,std(0x1b1236,1),-26+bi*3.4+rand(-0.8,0.8),bh/2-0.4,-16.5-rand(0,3));
  bld.castShadow=false;
  for(var wi=0;wi<4;wi++){
    if(Math.random()<0.45) continue;
    var win=new THREE.Mesh(new THREE.PlaneGeometry(0.22,0.3),
      new THREE.MeshBasicMaterial({color:0xffca7a}));
    win.position.set(bld.position.x+rand(-0.6,0.6),rand(0.4,bh-0.6),bld.position.z+0.82);
    scene.add(win);
  }
}

/* Drifting dust / embers */
var dustGeo=new THREE.BufferGeometry(), dustN=130, dustPos=new Float32Array(dustN*3);
for(var di=0;di<dustN;di++){ dustPos[di*3]=rand(-8,8); dustPos[di*3+1]=rand(0.2,5); dustPos[di*3+2]=rand(-5,3); }
dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
var dust=new THREE.Points(dustGeo,new THREE.PointsMaterial({map:glowTex,color:0xffcf9e,size:0.09,
  transparent:true,opacity:0.55,depthWrite:false}));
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

function buildFighter(cfg){
  var model=makeFighterModel(THREE,cfg);
  var tag=nameSprite(cfg.name,cfg.tagColor);
  tag.position.y=model.height+0.24; model.root.add(tag);
  scene.add(model.root);
  return {
    cfg:cfg, name:cfg.name, root:model.root, body:model.body, head:model.head,
    armL:model.armL, armR:model.armR, legL:model.legL, legR:model.legR, tag:tag, mats:model.mats, face:model.face, post:model.post,
    x:0, y:0, vy:0, vx:0, facing:1, hp:cfg.hp, maxHp:cfg.hp, meter:0, wins:0,
    state:'idle', stateT:0, cooldownUntil:0, hitDone:false, spawned:false,
    combo:0, comboT:0, flash:0, phase:rand(0,6), walkCycle:0, aiMove:0, aiBlock:false, aiNext:0
  };
}

var susu = buildFighter({
  id:'susu', name:'SUSU', width:1.0,
  shirt:OUTFITS.susu.shirt, pants:OUTFITS.susu.pants, shoe:OUTFITS.susu.shoe,
  tagColor:'#7dd3fc', hp:100, speed:3.45, dmgMul:0.92, specialName:'GARDEN KING BLAST', blast:0x4ade80
});
var yogi = buildFighter({
  id:'yogi', name:'YOGI', width:1.42,
  shirt:OUTFITS.yogi.shirt, pants:OUTFITS.yogi.pants, shoe:OUTFITS.yogi.shoe,
  tagColor:'#fdba74', hp:118, speed:2.7, dmgMul:1.18, specialName:'BELLY BLAST', blast:0xfb923c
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
    def.vx=att.facing*1.4;
  } else {
    if(heavy) sfx.kick(); else sfx.punch();
    burst(hx,hy,0.45,heavy?0xffb020:0xffd23e,heavy?26:16,heavy?4.2:3.2);
    floater(def.x,def.y+2.15,'-'+dmg,heavy?'#ffb020':'#ffffff');
    def.vx=att.facing*(heavy?4.4:3.0);
    if(def.y>0.05) def.vy=Math.max(def.vy,2.2);
    def.state='hit'; def.stateT=0; def.flash=1;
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
function spawnBlast(f){
  var mesh=new THREE.Mesh(new THREE.SphereGeometry(0.24,20,16),
    new THREE.MeshStandardMaterial({color:f.cfg.blast,emissive:f.cfg.blast,emissiveIntensity:2.2,roughness:0.3}));
  mesh.position.set(f.x+f.facing*0.75,f.y+1.35,0.15); scene.add(mesh);
  var spr=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:f.cfg.blast,transparent:true,opacity:0.85,depthWrite:false}));
  spr.scale.set(1.5,1.5,1); mesh.add(spr);
  var light=new THREE.PointLight(f.cfg.blast,26,7,1.8); mesh.add(light);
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
      scene.remove(p.mesh); projectiles.splice(i,1); continue;
    }
    if(p.life<=0||Math.abs(p.mesh.position.x)>7.5){ scene.remove(p.mesh); projectiles.splice(i,1); }
  }
}

/* ================= Round flow ================= */
function placeFighters(){
  G.left.x=-2.25; G.right.x=2.25;
  [G.left,G.right].forEach(function(f){
    f.y=0; f.vy=0; f.vx=0; f.state='idle'; f.stateT=0; f.combo=0; f.flash=0;
    f.root.rotation.set(0,0,0); f.body.rotation.set(0,0,0); f.tag.visible=true;
  });
  G.left.facing=1; G.right.facing=-1;
}
function startMatch(){
  initAudio(); preloadVoices();
  if(G.mode==='2p'){ G.player=susu; G.left=susu; G.right=yogi; }
  else if(G.selected==='susu'){ G.player=susu; G.left=susu; G.right=yogi; }
  else { G.player=yogi; G.left=yogi; G.right=susu; }
  G.opponent=opponentOf(G.player);
  susu.wins=0; yogi.wins=0; susu.meter=0; yogi.meter=0;
  G.round=1; G.introPlayed=false; G.paused=false; $('pauseBtn').textContent='PAUSE';
  $('menu').classList.add('hidden');
  updateHudLabels();
  startRound();
}
function startRound(){
  projectiles.forEach(function(p){ scene.remove(p.mesh); }); projectiles=[];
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
  $('menu').classList.remove('hidden');
  hideBanner();
  burst(winner.x,2.2,0.3,0xffd23e,50,5);
  burst(loser.x,1.6,0.3,0x93c5fd,24,3.5);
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
window.addEventListener('keydown',function(e){
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].indexOf(e.code)>=0) e.preventDefault();
  initAudio();
  if(e.repeat){ keys[e.code]=true; return; }
  keys[e.code]=true;
  if(G.phase==='menu'||G.phase==='matchEnd'){
    if(e.code==='Enter'||e.code==='Space') startMatch();
    return;
  }
  if(e.code==='KeyP'||e.code==='Escape'){ togglePause(); return; }
  if(G.paused) return;
  var p=G.player;
  if(e.code==='KeyW') tryJump(p);
  if(e.code==='KeyJ') tryAttack(p,'punch');
  if(e.code==='KeyK') tryAttack(p,'kick');
  if(e.code==='KeyL') tryAttack(p,'special');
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
bindTap('btnJump',function(){ tryJump(G.player); });
bindTap('btnPunch',function(){ tryAttack(G.player,'punch'); });
bindTap('btnKick',function(){ tryAttack(G.player,'kick'); });
bindTap('btnSpecial',function(){ tryAttack(G.player,'special'); });

function togglePause(){
  if(G.phase==='menu'||G.phase==='matchEnd') return;
  G.paused=!G.paused;
  $('pauseBtn').textContent=G.paused?'RESUME':'PAUSE';
  if(G.paused) showBanner('PAUSED','TAP RESUME TO KEEP FIGHTING');
  else hideBanner();
}
$('pauseBtn').addEventListener('click',function(){ initAudio(); togglePause(); });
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
      if(moving!==0){ f.state='walk'; f.x+=moving*f.cfg.speed*dt; f.walkCycle+=dt*11; }
      else if(f.state==='walk') f.state='idle';
    }
  }
  /* Air control */
  if(f.y>0.02&&(f.state==='jump'||f.state==='punch'||f.state==='kick')){
    f.x+=input.move*f.cfg.speed*0.72*dt;
  }
  /* Knockback + gravity */
  f.x+=f.vx*dt; f.vx=damp(f.vx,0,7,dt);
  if(f.y>0||f.vy>0){
    f.y+=f.vy*dt; f.vy-=19*dt;
    if(f.y<=0){
      f.y=0; f.vy=0;
      if(f.state==='jump') f.state='idle';
      if(f.state!=='ko') burst(f.x,0.06,0.25,0xcfd8ff,7,1.3);
    }
  }
  f.x=clamp(f.x,-4.55,4.55);
  poseFighter(f,dt,moving);
}

/* Right-arm poses for the win kiss, solved per build so the fingertips land on the lips and
   the hand stays below the eyes. [shoulder x, y, z, elbow x, wrist x, wrist y] */
var KISS={
  susu:{lips:[-0.94,-0.57,-0.25,-2.29,0,2.7],   blow:[-1.12,-0.10,-0.04,-1.31,0.58,3.08]},
  yogi:{lips:[-1.06,-0.70,0.55,-2.24,0.12,3.32], blow:[-1.03,-0.72,0.44,-1.33,0.55,3.86]}
};

function poseFighter(f,dt,moving){
  var t=G.time+f.phase;
  /* targets */
  var bodyY=0.92, lean=0.06, crouch=0;
  var shL={x:-0.85,z:0.28}, shR={x:-0.65,z:-0.28}, elL=-1.55, elR=-1.75;
  var hipL={x:-0.28,z:0.06}, hipR={x:0.30,z:-0.06}, kneeL=0.38, kneeR=0.22;
  var headX=0.05, headZ=0, sway=0, twist=0, wristR=null;

  if(f.state==='idle'||f.state==='block'&&false){
    var bt=t*4.2, sw=Math.sin(bt*0.5);
    bodyY+=Math.sin(bt)*0.045-0.03;
    shL.x+=Math.sin(bt)*0.14; shR.x+=Math.cos(bt)*0.14;
    elL+=Math.max(0,Math.sin(bt))*-0.35; elR+=Math.max(0,Math.cos(bt))*-0.35;
    shL.z+=sw*0.08; shR.z+=sw*0.08;
    kneeL=0.5+Math.max(0,sw)*0.18; kneeR=0.4+Math.max(0,-sw)*0.18;
    hipL.x=-0.34; hipR.x=0.36;
    sway=sw*0.07; twist=sw*0.12; headZ=-sw*0.06; headX=0.05+Math.sin(bt)*0.04;
  } else if(f.state==='walk'){
    var s=Math.sin(f.walkCycle);
    bodyY+=Math.abs(Math.cos(f.walkCycle))*0.05;
    hipL.x=s*0.62; hipR.x=-s*0.62;
    kneeL=Math.max(0.08,-s*0.7); kneeR=Math.max(0.08,s*0.7);
    shL.x+=s*0.25; shR.x-=s*0.25; lean=0.14;
  } else if(f.state==='block'){
    crouch=0.10; lean=0.16;
    shL={x:-1.05,z:0.05}; shR={x:-0.95,z:-0.05}; elL=-2.15; elR=-2.3; headX=0.22;
    hipL.x=-0.4; hipR.x=0.42; kneeL=0.55; kneeR=0.4;
  } else if(f.state==='punch'){
    var p=Math.sin(Math.PI*clamp(f.stateT/ATTACKS.punch.dur,0,1));
    shL={x:lerp(-0.85,-1.58,p),z:lerp(0.28,0.02,p)}; elL=lerp(-1.55,-0.04,p);
    shR.x=-0.45; lean=0.06+0.24*p; crouch=0.03*p;
    hipL.x=-0.28-0.25*p; hipR.x=0.30+0.3*p;
  } else if(f.state==='kick'){
    var k=Math.sin(Math.PI*clamp(f.stateT/ATTACKS.kick.dur,0,1));
    hipL={x:lerp(-0.28,-1.52,k),z:0.06}; kneeL=lerp(0.38,0.05,k);
    hipR.x=0.30+0.15*k; kneeR=0.3;
    lean=0.06-0.34*k; shL.z=0.28+0.85*k; shR.z=-0.28-0.6*k;
    shL.x=-0.5; shR.x=-0.4; bodyY+=0.05*k;
  } else if(f.state==='special'){
    var sp=Math.sin(Math.PI*clamp(f.stateT/0.55,0,1));
    shL={x:lerp(-0.85,-1.5,sp),z:lerp(0.28,0.10,sp)};
    shR={x:lerp(-0.65,-1.5,sp),z:lerp(-0.28,-0.10,sp)};
    elL=lerp(-1.55,-0.15,sp); elR=lerp(-1.75,-0.15,sp);
    lean=0.06+0.3*sp; crouch=0.12*(1-sp); headX=0.05+0.25*sp; twist=-0.12*sp;
  } else if(f.state==='jump'||f.y>0.02){
    hipL.x=-0.75; kneeL=1.15; hipR.x=0.35; kneeR=0.85;
    shL={x:-1.5,z:0.7}; shR={x:-0.3,z:-0.8}; elL=-0.7; elR=-1.2; lean=0.12;
  } else if(f.state==='hit'){
    var hp2=Math.sin(Math.PI*clamp(f.stateT/0.30,0,1));
    lean=0.06-0.42*hp2; headX=-0.35*hp2;
    shL={x:-0.3,z:0.9*hp2+0.28}; shR={x:-0.2,z:-0.9*hp2-0.28};
    elL=-0.6; elR=-0.6; crouch=0.05*hp2;
  } else if(f.state==='ko'){
    var kp=clamp(f.stateT/0.55,0,1), ke=1-Math.pow(1-kp,3);
    lean=lerp(0.06,-0.05,ke);
    shL={x:-0.4,z:1.25}; shR={x:-0.4,z:-1.25}; elL=-0.25; elR=-0.25;
    hipL.x=-0.12; hipR.x=0.16; kneeL=0.18; kneeR=0.3; headX=-0.3;
    if(kp>=1&&!f.landed){ f.landed=true; burst(f.x,0.15,0.3,0xcfd8ff,20,2.6); }
  } else if(f.state==='win'){
    var wc=(f.stateT%3.6)/3.6;
    bodyY+=Math.abs(Math.sin(t*5.5))*0.05;
    hipL.x=-0.15; hipR.x=0.15; kneeL=0.2; kneeR=0.2; lean=-0.04; headX=-0.1;
    if(wc<0.67){            /* fingertips to the lips, then blow the kiss off an open palm */
      var kiss=KISS[f.cfg.id], th=clamp((wc-0.36)/0.16,0,1); th=th*th*(3-2*th);
      var kp6=kiss.lips.map(function(v,n){ return lerp(v,kiss.blow[n],th); });
      shR={x:kp6[0],y:kp6[1],z:kp6[2]}; elR=kp6[3]; wristR=[kp6[4],kp6[5]];
      shL={x:-0.2,z:0.25}; elL=-0.4; headX=0; lean=lerp(-0.02,0.05,th);
    } else {                /* point at the camera, grinning */
      shL={x:-1.55,z:0.18}; elL=-0.12; shR={x:-0.2,z:0.25}; elR=-0.5; headZ=0.08; lean=0.1;
    }
    sway=Math.sin(t*3)*0.05;
  }
  if(f.state!=='ko') f.landed=false;

  var rate=f.state==='punch'||f.state==='kick'?26:15;
  f.root.position.set(f.x,f.y,0);
  f.face.setState(f.y>0.05&&f.state==='idle'?'idle':f.state); f.face.update(dt);
  var targetRotY=f.facing>0?(Math.PI/2-0.38):(-Math.PI/2+0.38);
  if(G.phase==='menu') targetRotY=f.facing>0?0.55:-0.55;
  if(f.state==='win') targetRotY=f.facing>0?0.3:-0.3; /* winner plays to the camera */
  f.wristR=wristR;
  f.handPose=f.state==='win'&&(f.stateT%3.6)/3.6>=0.67?'point':'';
  f.root.rotation.y=damp(f.root.rotation.y,targetRotY,10,dt);
  f.body.position.y=damp(f.body.position.y,bodyY-crouch,rate,dt);
  f.body.rotation.x=damp(f.body.rotation.x,lean,rate,dt);
  f.head.rotation.x=damp(f.head.rotation.x,headX,rate,dt);
  f.head.rotation.z=damp(f.head.rotation.z,headZ,rate,dt);
  f.body.rotation.z=damp(f.body.rotation.z,sway,rate,dt);
  f.body.rotation.y=damp(f.body.rotation.y,twist,rate,dt);
  f.armL.shoulder.rotation.x=damp(f.armL.shoulder.rotation.x,shL.x,rate,dt);
  f.armL.shoulder.rotation.z=damp(f.armL.shoulder.rotation.z,shL.z,rate,dt);
  f.armR.shoulder.rotation.x=damp(f.armR.shoulder.rotation.x,shR.x,rate,dt);
  f.armR.shoulder.rotation.y=damp(f.armR.shoulder.rotation.y,shR.y||0,rate,dt);
  f.armR.shoulder.rotation.z=damp(f.armR.shoulder.rotation.z,shR.z,rate,dt);
  f.armL.elbow.rotation.x=damp(f.armL.elbow.rotation.x,elL,rate,dt);
  f.armR.elbow.rotation.x=damp(f.armR.elbow.rotation.x,elR,rate,dt);
  f.legL.hip.rotation.x=damp(f.legL.hip.rotation.x,hipL.x,rate,dt);
  f.legL.hip.rotation.z=damp(f.legL.hip.rotation.z,hipL.z,rate,dt);
  f.legR.hip.rotation.x=damp(f.legR.hip.rotation.x,hipR.x,rate,dt);
  f.legR.hip.rotation.z=damp(f.legR.hip.rotation.z,hipR.z,rate,dt);
  f.legL.knee.rotation.x=damp(f.legL.knee.rotation.x,kneeL,rate,dt);
  f.legR.knee.rotation.x=damp(f.legR.knee.rotation.x,kneeR,rate,dt);

  f.post(f,dt);

  /* Hit flash */
  for(var i=0;i<f.mats.length;i++){
    f.mats[i].emissive.setScalar((f.mats[i].userData.eb||0)+f.flash*0.7);
  }
  f.tag.material.opacity=f.state==='ko'?0.35:1;
}

/* ================= HUD ================= */
function updateHudLabels(){
  $('nameL').innerHTML=G.left.name+' <span class="tag">'+(G.mode==='2p'?'P1':(G.left===G.player?'YOU':'CPU'))+'</span>';
  $('nameR').innerHTML=G.right.name+' <span class="tag">'+(G.mode==='2p'?'P2':(G.right===G.player?'YOU':'CPU'))+'</span>';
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
var camX=0;
function animate(){
  requestAnimationFrame(animate);
  try{
    var nowMs=performance.now();
    var rawDt=Math.min((nowMs-lastNow)/1000,0.08); lastNow=nowMs;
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
        if(G.mode==='2p'){ inL=playerInput(); inR=p2Input(); }
        else{
          var pin=playerInput(), ain=G.mode==='practice'?{move:0,block:false}:updateAI(G.opponent,dt);
          if(G.player===G.left){ inL=pin; inR=ain; } else { inR=pin; inL=ain; }
        }
      }
      updateFighter(G.left,inL,dt);
      updateFighter(G.right,inR,dt);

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

    /* Ambient motion (runs even in menu) */
    var at=performance.now()*0.001;
    lanterns.forEach(function(l){
      l.g.position.y=l.baseY+Math.sin(at*1.6+l.phase)*0.05;
      l.g.rotation.z=Math.sin(at*1.3+l.phase)*0.06;
    });
    bannerL.rotation.y=Math.sin(at*1.1)*0.16;
    bannerR.rotation.y=Math.sin(at*1.1+1.4)*0.16;
    glowRing.material.emissiveIntensity=1.35+Math.sin(at*2.4)*0.45;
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
    camera.position.set(camX+shx,2.15+shy,dist);
    camera.lookAt(camX*1.15,1.42,0);
    if(import.meta.env.DEV&&window.__cam){ camera.position.set.apply(camera.position,window.__cam.p); camera.lookAt.apply(camera,window.__cam.l); }

    renderer.render(scene,camera);
  }catch(err){
    errBox.style.display='block';
    errBox.textContent='Game error: '+(err&&err.message?err.message:err);
  }
}
if(import.meta.env.DEV) window.__game={THREE:THREE,scene:scene,camera:camera,susu:susu,yogi:yogi,G:G};
animate();
})();
