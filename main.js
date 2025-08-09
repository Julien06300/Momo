// Mimi Runner — v52 (stable)
//
// - Start overlay fiable (bouton inline + API globale startGame)
// - Timer 30s, tombe 1.5s
// - Os classiques + or (10% = +5), hitboxes serrées
// - Trous: <=1 visible, écart > largeur écran
// - Chat: préparé à chaque trou, caché hors-écran; s'active quand Mimi entre sur la plateforme,
//         puis collé au bord droit réel de la plateforme (avant le trou suivant).
// - Saut Mimi légèrement réduit

// ---- DOM ----
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const hud = document.getElementById('hud');
const timerEl = document.getElementById('timer');
const startOverlay = document.getElementById('startOverlay');
const bigScoreEl = document.getElementById('bigScore');
const L = document.getElementById('left');
const R = document.getElementById('right');
const J = document.getElementById('jump');

function resize(){
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  baseGroundY = canvas.height - 96;
}
let baseGroundY = 0;
resize(); window.addEventListener('resize', resize);

// ---- IMAGES (casse exacte .PNG) ----
const bg        = new Image(); bg.src        = 'paris.PNG';
const mimiImg   = new Image(); mimiImg.src   = 'Mimi.PNG';
const boneImg   = new Image(); boneImg.src   = 'bone.PNG';
const goldImg   = new Image(); goldImg.src   = 'goldbone.PNG';
const catImg    = new Image(); catImg.src    = 'cat.PNG';
const tombImg   = new Image(); tombImg.src   = 'tomb.PNG';

// ---- Joueur ----
const GRAV = 0.55;
const player = { x: 140, y: 0, w: 56, h: 56, vy: 0, onGround:false, speed: 4 };
player.y = baseGroundY - player.h;

// ---- Monde ----
let camX = 0, moveL=false, moveR=false;
let score = 0;
let timeLeft = 30, lastTs = 0;
let gameActive = false;
let overlayTimeout = null;

// Objets
let bones = [];     // {x,y,w,h,isGold,pts}
let holes = [];     // {x,w}
let nextHoleX = null;
let lastHoleEnd = -1e9;
let holeCount = 0;

// Chat (unique)
let cat = null;            // {x,y,w,h,vx,vy,hidden,active}
let pendingCat = false;

// Constantes gameplay
const HOLE_MIN_W=60, HOLE_MAX_W=120, HOLE_GAP_MARGIN=160;
const BONE_MAX=300;
const CAT_W=64, CAT_H=48, CAT_SPEED=-0.9;
const ENTRY_MARGIN=10;

// ---- Utils ----
function overlap(ax,ay,aw,ah,bx,by,bw,bh){
  return ax < bx+bw && ax+aw > bx && ay < by+bh && ay+ah > by;
}

// Plateforme autour d'un worldX (début = fin du trou derrière; fin = début du trou devant)
function getPlatformEdges(worldX){
  let start=0, end=Number.POSITIVE_INFINITY;
  for(const h of holes){
    if (h.x + h.w <= worldX){ if (h.x + h.w > start) start = h.x + h.w; }
    else if (h.x > worldX){ if (h.x < end) end = h.x; }
  }
  if (!isFinite(end) && typeof nextHoleX==='number' && nextHoleX!==null) end = nextHoleX;
  return {start,end};
}

// ---- Spawns ----
function spawnBone(){
  if(!gameActive) return;
  const gap = 180 + Math.random()*120;
  const x = camX + canvas.width + gap;
  const y = baseGroundY - (40 + Math.floor(Math.random()*70));
  const isGold = Math.random() < 0.10;
  const w=28,h=22, pts=isGold?5:1;
  bones.push({x,y,w,h,isGold,pts});
}
setInterval(()=>{ spawnBone(); if(bones.length>BONE_MAX) bones.splice(0,bones.length-BONE_MAX); }, 500);

function countVisibleHoles(){
  const L=camX, R=camX+canvas.width;
  let c=0; for(const h of holes){ if (h.x+h.w>=L && h.x<=R) c++; } return c;
}

function scheduleHoleIfNeeded(){
  if(!gameActive) return;
  if (countVisibleHoles()===0 && nextHoleX===null){
    const dist = canvas.width + HOLE_GAP_MARGIN;
    nextHoleX = Math.max(camX+canvas.width+dist, lastHoleEnd+dist);
  }
  if (nextHoleX!==null && (nextHoleX-camX) < canvas.width+8){
    const w = Math.floor(HOLE_MIN_W + Math.random()*(HOLE_MAX_W - HOLE_MIN_W));
    const platformStart = lastHoleEnd;
    const platformEnd = nextHoleX;
    holes.push({x: nextHoleX, w});
    lastHoleEnd = nextHoleX + w;
    holeCount++;
    prepareCatForPlatform(platformStart, platformEnd);
    nextHoleX = null;
  }
}

// Chat préparé hors-écran, caché; s'activera quand Mimi entre
function prepareCatForPlatform(platformStart, platformEnd){
  if (cat){ pendingCat = true; return; }
  let x = platformEnd - CAT_W - 6;
  // doit être hors-écran
  if ((x - camX) <= canvas.width + 2){
    const rightEdge = camX + canvas.width + 120;
    if (rightEdge < platformEnd - 6) x = rightEdge - CAT_W;
    else { pendingCat = true; return; }
  }
  cat = {x, y: baseGroundY - CAT_H, w: CAT_W, h: CAT_H, vx:0, vy:0, hidden:true, active:false};
}

// ---- Contrôles ----
document.addEventListener('keydown', e=>{
  if(e.code==='ArrowLeft')  moveL=true;
  if(e.code==='ArrowRight') moveR=true;
  if(e.code==='Space' || e.code==='ArrowUp') jump();
});
document.addEventListener('keyup', e=>{
  if(e.code==='ArrowLeft')  moveL=false;
  if(e.code==='ArrowRight') moveR=false;
});
['touchstart','mousedown'].forEach(ev=>{
  L && L.addEventListener(ev,e=>{e.preventDefault();moveL=true},{passive:false});
  R && R.addEventListener(ev,e=>{e.preventDefault();moveR=true},{passive:false});
  J && J.addEventListener(ev,e=>{e.preventDefault();jump()},{passive:false});
});
['touchend','touchcancel','mouseup','mouseleave'].forEach(ev=>{
  L && L.addEventListener(ev,()=>moveL=false);
  R && R.addEventListener(ev,()=>moveR=false);
});
function jump(){ if(gameActive && player.onGround){ player.vy=-9.2; player.onGround=false; } }

// ---- Cycle de vie ----
function showEndWithScore(){
  bigScoreEl.textContent = `Score : ${score} os`;
  bigScoreEl.style.display = 'block';
  timerEl.textContent = '30s';
  startOverlay.style.display = 'flex';
  document.body.classList.add('overlay-active');
}
function die(){
  gameActive = false;
  if (overlayTimeout) clearTimeout(overlayTimeout);
  overlayTimeout = setTimeout(showEndWithScore, 1500);
}
function endByTimer(){ gameActive=false; showEndWithScore(); }

function startGame(){
  // ferme overlay tout de suite (anti-bug iPhone)
  try{ startOverlay.style.display='none'; document.body.classList.remove('overlay-active'); }catch(e){}
  gameActive=false;
  moveL=moveR=false;
  score=0; hud.textContent='Os: 0';
  timeLeft=30; timerEl.textContent='30s'; lastTs=0;
  camX=0;
  bones.length=0; holes.length=0; nextHoleX=null; lastHoleEnd=-1e9; holeCount=0;
  cat=null; pendingCat=false;
  player.x=140; player.y=baseGroundY-player.h; player.vy=0; player.onGround=true;
  for(let i=0;i<12;i++) spawnBone();
  scheduleHoleIfNeeded(); scheduleHoleIfNeeded();
  bigScoreEl.style.display='none';
  gameActive=true;
}
window.startGame = startGame;

// ---- Boucle ----
function loop(ts){
  if (gameActive){
    if(!lastTs) lastTs = ts;
    const dt = (ts-lastTs)/1000; lastTs = ts;
    timeLeft -= dt; if (timeLeft<=0){ timeLeft=0; endByTimer(); }
    timerEl.textContent = `${Math.ceil(timeLeft)}s`;

    // Physics joueur
    const worldX = camX + player.x;
    const overHole = holes.some(h => worldX + player.w*0.5 > h.x && worldX + player.w*0.5 < h.x + h.w);
    const gY = overHole ? canvas.height + 1000 : baseGroundY;
    player.y += player.vy;
    if (player.y + player.h < gY){ player.vy += GRAV; player.onGround=false; }
    else { player.vy = 0; player.y = gY - player.h; player.onGround=true; }
    if (player.y > canvas.height) die();
    if (moveR) camX += player.speed;
    if (moveL) camX = Math.max(0, camX - player.speed);

    // Activer chat quand Mimi entre sur la plateforme
    if (cat && !cat.active){
      const edges = getPlatformEdges(worldX);
      if (worldX > edges.start + ENTRY_MARGIN){
        // coller à droite de la plateforme réelle
        if (isFinite(edges.end)) cat.x = edges.end - cat.w - 6;
        cat.hidden=false; cat.active=true; cat.vx=CAT_SPEED;
      }
    }
  } else {
    lastTs = ts;
  }

  // Rendu
  ctx.clearRect(0,0,canvas.width,canvas.height);
  drawBackground();
  scheduleHoleIfNeeded();
  drawGround();
  drawBones();
  drawMimi();
  updateAndDrawCat();

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---- Dessins ----
function drawBackground(){
  if(!bg.complete) { ctx.fillStyle='#87c7ff'; ctx.fillRect(0,0,canvas.width,canvas.height); return; }
  const w=bg.width, h=bg.height;
  const scale = Math.max(canvas.height/h, 1);
  const dw=w*scale, dh=h*scale;
  const shift = (camX*0.5) % dw;
  for(let x=-shift; x<=canvas.width; x+=dw) ctx.drawImage(bg, x, 0, dw, dh);
}

function drawGround(){
  // Calculer segments visibles (sol hors-trous)
  const vis = holes.map(h=>({sx:h.x-camX, ex:h.x-camX+h.w})).filter(h=>h.ex>0 && h.sx<canvas.width).sort((a,b)=>a.sx-b.sx);
  const segments=[]; let from=0;
  for(const h of vis){ const a=Math.max(0,h.sx), b=Math.min(canvas.width,h.ex); if(a>from) segments.push([from,a]); from=Math.max(from,b); }
  if (from<canvas.width) segments.push([from,canvas.width]);

  // Sous-sol
  ctx.fillStyle='#3b2a1d';
  for(const [a,b] of segments) ctx.fillRect(a,baseGroundY,b-a,canvas.height-baseGroundY);

  // Dalles
  const tw=48, th=20;
  for(const [a,b] of segments){
    let x=a - ((camX*0.8)%tw);
    for(; x<b; x+=tw){
      const xx=Math.max(x,a); const w=Math.min(tw-2,b-xx); if(w<=0) continue;
      ctx.fillStyle='#b8743b'; ctx.fillRect(xx,baseGroundY-20,w,th);
      ctx.strokeStyle='#8b5a2b'; ctx.strokeRect(xx+0.5,baseGroundY-20.5,w-1,th-1);
    }
  }
}

function drawMimi(){
  if (mimiImg.complete) ctx.drawImage(mimiImg, player.x, player.y, player.w, player.h);
  ctx.font='16px system-ui,-apple-system'; ctx.fillStyle='#fff'; ctx.textAlign='center';
  ctx.fillText('Mimi', player.x+player.w/2, player.y-10);
}

function drawBones(){
  for(let i=bones.length-1;i>=0;i--){
    const b = bones[i];
    b.x -= (gameActive && moveR ? player.speed : 0);
    b.x += (gameActive && moveL ? player.speed : 0);
    const sx = b.x - camX;
    const img = b.isGold ? goldImg : boneImg;
    if (img.complete) ctx.drawImage(img, sx, b.y, b.w, b.h);

    // hitbox serrée
    const padX=b.w*0.45, padY=b.h*0.50;
    const bx=sx+padX, by=b.y+padY, bw=b.w-padX*2, bh=b.h-padY*2;
    if (gameActive && overlap(player.x,player.y,player.w,player.h,bx,by,bw,bh)){
      bones.splice(i,1); score += (b.pts||1); hud.textContent='Os: '+score;
    }
  }
}

function updateAndDrawCat(){
  if (!cat) return;

  if (gameActive){
    if (cat.active){
      // sol / gravité
      const cx = cat.x + cat.w*0.5;
      const overHole = holes.some(h => cx>h.x && cx<h.x+h.w);
      const gY = overHole ? canvas.height+1000 : baseGroundY;
      if (cat.y + cat.h < gY){ cat.vy += GRAV; cat.y += cat.vy; } else { cat.vy=0; cat.y=gY-cat.h; }
      cat.x += cat.vx;
    } else {
      // caché: reste hors-écran, collé au sol
      cat.y = baseGroundY - cat.h;
      const minX = camX + canvas.width + 4;
      if (cat.x - camX <= canvas.width) cat.x = minX;
    }
    // caméra
    cat.x -= (moveR?player.speed:0);
    cat.x += (moveL?player.speed:0);

    // sortie à gauche
    if ((cat.x - camX) < -400 || cat.y > canvas.height){
      cat = null;
      if (pendingCat && typeof nextHoleX==='number'){ prepareCatForPlatform(lastHoleEnd, nextHoleX); pendingCat=false; }
      return;
    }
  }

  if (!cat.hidden && catImg.complete){
    const sx = cat.x - camX;
    ctx.drawImage(catImg, sx, cat.y, cat.w, cat.h);
    // hitbox serrée
    const px = cat.w*0.45, py=cat.h*0.50;
    const hx = sx+px, hy=cat.y+py, hw=cat.w-px*2, hh=cat.h-py*2;
    if (gameActive && overlap(player.x,player.y,player.w,player.h,hx,hy,hw,hh)) die();
  }
}
