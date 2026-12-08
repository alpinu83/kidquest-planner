// Pet World 2.5 — Land & Water 월드 + 13종 전설 펫 고유 액션 (Canvas 렌더러)
// · Land(육지·하늘) / Water(바닷속) 월드 전환
// · 펫별 고유 액션 드롭다운(불지르기·고기잡기·장미·씨앗 먹기·달 떡찧기·책읽기·훈수·이글루·플랑크톤·물고리·보물 등)
// · 탭: 반응 · 3번 연속 탭: 전설 스킬 · 끌어서 들어 올리기 · 빈 곳 탭: 달려옴 · 공 놀이 · 모두 모여 · 낮/밤
import { html, useState, useEffect, useRef, Icon, celebrate } from './core.js';
import * as M from '../model.js';
import { MAX_PET_XP } from '../../data/pets.js';
import { SPRITES, PET_ACTIONS, TERRAIN, WORLD_BG, onGround, inPond } from '../../data/world.js';
import { E, sfx, vibrate, shortDate, dateKey } from '../util.js';
import * as db from '../store.js';
import { toast } from './core.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const G = 1900; // 중력 (px/s²)

const imgCache = new Map();
function loadImg(src) {
  if (imgCache.has(src)) return imgCache.get(src);
  const p = new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  imgCache.set(src, p);
  return p;
}
function isNightNow() { const h = new Date().getHours(); return h >= 19 || h < 6; }

// ---------------------------------------------------------------- 엔진
class WorldEngine {
  constructor(canvas, overlay, opts) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.ov = overlay; this.opts = opts;
    this.biome = opts.biome || 'land';
    this.ents = []; this.parts = []; this.ball = null; this.t = 0; this.nightMix = opts.night ? 1 : 0; this.night = opts.night;
    this.shake = 0; this.flash = null; this.trails = []; this.bolts = []; this.auroraT = 0; this.markers = [];
    this.ambient = []; this.birds = []; this.grass = [];
    // 인터랙티브 월드 소품·효과
    this.seeds = []; this.meats = []; this.roses = []; this.fires = [];
    this.waves = []; this.planktons = []; this.waterRings = [];
    this.igloo = null; this.arctic = null; this.moon = null; this.treasure = null;
    this.seaweed = []; this.bgFish = [];
    this.imgs = {}; this.ready = false; this.dead = false;
    this.resize();
    for (let i = 0; i < 70; i++) this.grass.push({ x: Math.random(), h: rand(16, 34), w: rand(3, 6), ph: Math.random() * 6, c: pick(['#4E9F4A', '#5FB45A', '#6CC163', '#3F8E40']) });
    for (let i = 0; i < 18; i++) this.seaweed.push({ x: rand(40, 984), h: rand(95, 195), w: rand(12, 22), ph: rand(0, 6.28), c: pick(['#0F766E', '#14B8A6', '#0D9488', '#115E59']) });
    for (let i = 0; i < 9; i++) this.bgFish.push({ x: rand(60, 960), y: rand(180, 760), vx: (Math.random() < 0.5 ? 1 : -1) * rand(22, 48), s: rand(14, 24), ph: rand(0, 6.28), c: pick(['#FDBA74', '#FDE047', '#F9A8D4', '#7DD3FC', '#A5F3FC']) });
  }
  async load(pets) {
    const [day, night, coin, heart, star, ball, crownImg, petal] = await Promise.all([
      loadImg(WORLD_BG.day), loadImg(WORLD_BG.night), loadImg(E('Coin')), loadImg(E('Red heart')), loadImg(E('Glowing star')), loadImg(E('Soccer ball')), loadImg(E('Crown')), loadImg(E('Cherry blossom'))
    ]);
    Object.assign(this.imgs, { day, night, coin, heart, star, ball, crown: crownImg, petal });
    const extra = ['Sparkles', 'Sparkling heart', 'Musical notes', 'Party popper', 'Fire', 'Snowflake', 'High voltage', 'Magic wand', 'Rainbow', 'Crescent moon', 'Bubbles', 'Trophy', 'Smiling face with hearts', 'Glowing star', 'Red heart', 'Meat on bone', 'Open book', 'Chestnut', 'Seedling', 'Gem stone', 'Water wave', 'Collision', 'Speech balloon', 'Snowman'];
    for (const e of extra) loadImg(E(e)).then((im) => { this.imgs[e] = im; });
    const sheets = await Promise.all(pets.map((p) => loadImg(`assets/world/${p.species.id}.webp`)));
    this.ents = pets.map((p, i) => this.makeEnt(p, sheets[i], i, pets.length)).filter(Boolean);
    this.ready = true;
  }
  makeEnt(pet, sheet, i, n) {
    const sp = SPRITES[pet.species.id];
    if (!sp || !sheet) return null;
    const e = { id: pet.id, pet, sp, sheet, mode: sp.mode, x: 0, y: 0, z: 0, vz: 0, vx: 0, vy: 0, face: 1, dir: 1,
      tx: 0, ty: 0, state: 'idle', timer: rand(0.5, 2), frameT: Math.random() * 4, sq: 0, sqv: 0, rot: 0, spin: 0, spinV: 0,
      held: false, act: null, taps: [], sleep: false, hopT: 0, speedMul: 1, lastStep: 0, bubble: null, bubbleT: 0, hiddenInIgloo: false };
    const p = this.randPoint(e.mode, (i + 0.5) / n);
    e.x = e.tx = p.x; e.y = e.ty = p.y;
    const b = document.createElement('div');
    b.className = 'pw-bubble';
    this.ov.appendChild(b);
    e.bubbleEl = b;
    return e;
  }
  destroy() { this.dead = true; this.ents.forEach((e) => e.bubbleEl && e.bubbleEl.remove()); }

  // ---------- 카메라 (배경을 화면에 꽉 차게) ----------
  resize() {
    const r = this.cv.getBoundingClientRect();
    this.W = Math.max(10, r.width); this.H = Math.max(10, r.height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = Math.round(this.W * this.dpr); this.cv.height = Math.round(this.H * this.dpr);
    const N = WORLD_BG.size;
    this.s = Math.max(this.W / N, this.H / N);
    const portrait = this.W / this.H < 0.9;
    const fx = portrait ? (this.biome === 'water' ? 0.5 : 0.3) : 0.5, fy = 0.6;
    this.ox = (this.W - N * this.s) * fx; this.oy = (this.H - N * this.s) * fy;
    this.phone = this.W < 560;
    const bottomUi = this.phone ? 150 : 112, topUi = 64;
    this.vis = { x0: -this.ox / this.s, x1: (this.W - this.ox) / this.s, y0: (topUi - this.oy) / this.s, y1: (this.H - bottomUi - this.oy) / this.s };
  }
  toWorld(cx, cy) { return { x: (cx - this.ox) / this.s, y: (cy - this.oy) / this.s }; }
  toScreen(x, y) { return { x: x * this.s + this.ox, y: y * this.s + this.oy }; }
  depth(e) {
    if (e.mode === 'fly') return 1;
    if (this.biome === 'water') {
      const w = TERRAIN.water;
      return 0.88 + 0.24 * clamp((e.y - w.y0) / (w.y1 - w.y0), 0, 1);
    }
    if (e.held && e.heldDepth) return e.heldDepth;
    const g = TERRAIN.ground;
    return 0.72 + 0.42 * clamp((e.y - g.y0) / (g.y1 - g.y0), 0, 1);
  }
  sizeOf(e) {
    const k = this.depth(e) * (e.mode === 'swim' && this.biome === 'land' ? 0.95 : 1) * (this.phone ? 1.12 : 1);
    const h = e.sp.h * k;
    return { h, w: h * (e.sp.fw / e.sp.fh) };
  }
  randPoint(mode, u = Math.random()) {
    const v = this.vis, m = 70;
    if (mode === 'fly') {
      const s = TERRAIN.sky;
      const x0 = Math.max(s.x0, v.x0 + 95), x1 = Math.min(s.x1, v.x1 - 95);
      const y0 = Math.max(s.y0, v.y0 + 110), y1 = Math.min(s.y1, v.y1 - 40);
      return { x: lerp(x0, x1, u * 0.9 + Math.random() * 0.1), y: rand(y0, Math.max(y0 + 1, y1)) };
    }
    if (mode === 'swim') {
      if (this.biome === 'water') {
        const w = TERRAIN.water;
        const x0 = Math.max(w.x0, v.x0 + 90), x1 = Math.min(w.x1, v.x1 - 90);
        const y0 = Math.max(w.y0, v.y0 + 110), y1 = Math.min(w.y1, v.y1 - 60);
        return { x: lerp(x0, x1, clamp(u * 0.85 + Math.random() * 0.15, 0.08, 0.92)), y: rand(y0, Math.max(y0 + 1, y1)) };
      }
      const p = TERRAIN.pond;
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 0.8;
        const x = p.cx + Math.cos(a) * p.rx * r, y = p.cy + Math.sin(a) * p.ry * r;
        if (x > v.x0 + 40) return { x, y };
      }
      return { x: Math.max(p.cx, v.x0 + 60), y: p.cy };
    }
    const g = TERRAIN.ground;
    const x0 = Math.max(g.x0, v.x0 + m), x1 = Math.min(g.x1, v.x1 - m), y1 = Math.min(g.y1, v.y1);
    for (let i = 0; i < 60; i++) {
      const x = i < 30 ? lerp(x0, x1, clamp(u + rand(-0.15, 0.15), 0, 1)) : rand(x0, x1), y = rand(g.y0, y1);
      if (onGround(x, y)) return { x, y };
    }
    return { x: (x0 + x1) / 2, y: Math.min(y1, 720) };
  }
  clampTo(mode, x, y) {
    const v = this.vis;
    if (mode === 'fly') {
      const s = TERRAIN.sky;
      return { x: clamp(x, Math.max(s.x0, v.x0 + 95), Math.min(s.x1, v.x1 - 95)), y: clamp(y, Math.max(s.y0, v.y0 + 100), Math.min(s.y1, v.y1 - 40)) };
    }
    if (mode === 'swim') {
      if (this.biome === 'water') {
        const w = TERRAIN.water;
        return { x: clamp(x, Math.max(w.x0, v.x0 + 85), Math.min(w.x1, v.x1 - 85)), y: clamp(y, Math.max(w.y0, v.y0 + 95), Math.min(w.y1, v.y1 - 45)) };
      }
      const p = TERRAIN.pond;
      let dx = (x - p.cx) / p.rx, dy = (y - p.cy) / p.ry;
      const d = Math.hypot(dx, dy);
      if (d > 0.85) { dx = dx / d * 0.85; dy = dy / d * 0.85; }
      return { x: Math.max(p.cx + dx * p.rx, v.x0 + 50), y: p.cy + dy * p.ry };
    }
    const g = TERRAIN.ground;
    let px = clamp(x, Math.max(g.x0, v.x0 + 60), Math.min(g.x1, v.x1 - 60)), py = clamp(y, g.y0, Math.min(g.y1, v.y1));
    if (!onGround(px, py)) {
      let best = null, bd = 1e9;
      for (let i = 0; i < 50; i++) { const q = this.randPoint('walk'); const d = Math.hypot(q.x - px, q.y - py); if (d < bd) { bd = d; best = q; } }
      if (best) { px = best.x; py = best.y; }
    }
    return { x: px, y: py };
  }

  // ---------- 루프 ----------
  step(dt) {
    if (!this.ready) return;
    this.t += dt;
    const t = this.t;
    this.nightMix = lerp(this.nightMix, this.night ? 1 : 0, Math.min(1, dt * 2.2));
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 30);

    for (const e of this.ents) this.updateEnt(e, dt, t);
    this.separate(dt);
    this.updateBall(dt);
    this.updateProps(dt);
    this.updateParts(dt);
    this.updateAmbient(dt);
    this.draw(t);
  }

  freePoint(e, mode) {
    let best = null, bestD = -1;
    for (let i = 0; i < 8; i++) {
      const p = this.randPoint(mode);
      let dmin = 1e9;
      for (const o of this.ents) if (o !== e && (o.mode === 'fly') === (mode === 'fly')) dmin = Math.min(dmin, Math.hypot(o.tx - p.x, (o.ty - p.y) * 1.6), Math.hypot(o.x - p.x, (o.y - p.y) * 1.6));
      if (dmin > bestD) { bestD = dmin; best = p; }
      if (dmin > 170) break;
    }
    return best;
  }
  separate(dt) {
    const L = this.ents;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      if (a.held || b.held || a.hiddenInIgloo || b.hiddenInIgloo || (a.mode === 'fly') !== (b.mode === 'fly')) continue;
      if (this.biome === 'land' && (a.mode === 'swim' || b.mode === 'swim')) continue;
      const fy = a.mode === 'fly' || this.biome === 'water' ? 1.1 : 1.8;
      const dx = b.x - a.x, dy = (b.y - a.y) * fy, d = Math.hypot(dx, dy) || 1;
      const min = (this.sizeOf(a).w + this.sizeOf(b).w) * (a.mode === 'fly' || this.biome === 'water' ? 0.46 : 0.36);
      if (d < min) {
        const push = (min - d) * 0.5 * Math.min(1, dt * 4);
        const ux = dx / d, uy = dy / d / fy;
        const ok = (m, x, y) => m === 'fly' || this.biome === 'water' ? (x > this.vis.x0 + 60 && x < this.vis.x1 - 60 && y > this.vis.y0 + 70 && y < this.vis.y1 - 40) : onGround(x, y) && x > this.vis.x0 + 50 && x < this.vis.x1 - 50 && y < this.vis.y1;
        const ax = a.x - ux * push, ay = a.y - uy * push, bx = b.x + ux * push, by = b.y + uy * push;
        if (ok(a.mode, ax, ay)) { a.x = ax; a.y = ay; }
        if (ok(b.mode, bx, by)) { b.x = bx; b.y = by; }
      }
    }
  }
  updateEnt(e, dt, t) {
    e.sqv += (-140 * e.sq - 10 * e.sqv) * dt; e.sq += e.sqv * dt;
    e.face = lerp(e.face, e.dir, Math.min(1, dt * 9));
    if (e.spinV) { e.spin += e.spinV * dt; if (e.spin >= Math.PI * 2) { e.spin = 0; e.spinV = 0; } }
    if (e.bubbleT > 0) { e.bubbleT -= dt; if (e.bubbleT <= 0) e.bubbleEl.classList.remove('show'); }

    if (e.held) {
      const vx = (e.hx - e.x) / Math.max(dt, 0.001);
      e.x = lerp(e.x, e.hx, Math.min(1, dt * 18)); e.y = lerp(e.y, e.hy, Math.min(1, dt * 18));
      e.rot = lerp(e.rot, clamp(-vx * 0.0006, -0.5, 0.5), Math.min(1, dt * 8));
      e.frameT += dt * 14;
      return;
    }
    if (e.z > 0 || e.vz !== 0) {
      if (!(e.act && e.act.noGravity)) {
        e.vz -= G * dt; e.z += e.vz * dt;
        if (e.z <= 0) {
          e.z = 0;
          const impact = -e.vz;
          e.vz = impact > 520 ? impact * 0.28 : 0;
          if (impact > 160) { e.sqv += Math.min(9, impact / 90); this.dust(e, impact > 500 ? 9 : 5); if (e.mode === 'swim') this.splash(e.x, e.y, 14); }
        }
      }
    }
    if (e.act) { this.updateAct(e, dt, t); }
    const sleepy = this.night && !e.act;

    if (e.mode === 'fly') {
      if (!e.act || e.act.free) {
        if (e.state === 'idle') { e.timer -= dt; if (e.timer <= 0) { const p = this.freePoint(e, 'fly'); e.tx = p.x; e.ty = p.y; e.state = 'go'; e.speedMul = 1; } }
        const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
        const max = 120 * e.speedMul * (sleepy ? 0.6 : 1);
        const want = e.state === 'go' ? Math.min(max, d * 1.6) : 0;
        const dvx = d > 1 ? dx / d * want : 0, dvy = d > 1 ? dy / d * want : 0;
        e.vx = lerp(e.vx, dvx, Math.min(1, dt * 2.2)); e.vy = lerp(e.vy, dvy, Math.min(1, dt * 2.2));
        e.x += e.vx * dt; e.y += e.vy * dt;
        if (Math.abs(e.vx) > 8) e.dir = e.vx < 0 ? -1 : 1;
        if (e.state === 'go' && d < 6) { e.state = 'idle'; e.timer = rand(0.6, 2.6) * (sleepy ? 2 : 1); }
      }
      e.rot = lerp(e.rot, clamp(e.vx / 120, -1, 1) * 0.16 + clamp(e.vy / 120, -1, 1) * 0.08 * e.dir, Math.min(1, dt * 4));
      e.frameT += dt * e.sp.fps * (1 + Math.min(1, Math.hypot(e.vx, e.vy) / 120) * 0.5) * (sleepy ? 0.6 : 1);
      if (e.pet.xp >= MAX_PET_XP && Math.random() < dt * 6) this.spawn({ k: 'spark', x: e.x - e.dir * rand(10, 40), y: e.y - rand(10, 60), vx: -e.vx * 0.2, vy: rand(-10, 10), life: 0.9, size: rand(3, 6), col: e.pet.species.color });
      return;
    }

    if (e.mode === 'swim') {
      if (!e.act || e.act.free) {
        if (e.state === 'idle') {
          e.timer -= dt;
          if (e.timer <= 0) {
            if (this.biome === 'land' && Math.random() < 0.22 && e.z === 0) { this.leap(e); }
            else { const p = this.randPoint('swim'); e.tx = p.x; e.ty = p.y; e.state = 'go'; }
          }
        } else {
          const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
          const baseSp = this.biome === 'water' ? 78 : 38;
          const sp = baseSp * e.speedMul * dt;
          if (d <= sp) { e.state = 'idle'; e.timer = rand(1, 3.2); e.speedMul = 1; }
          else { e.x += dx / d * sp; e.y += dy / d * sp; if (Math.abs(dx) > 1) e.dir = dx < 0 ? -1 : 1; }
        }
      }
      e.rot = e.z > 0 ? clamp(-e.vz / 900, -0.6, 0.6) * e.dir : Math.sin(t * 1.6 + e.x * 0.01) * 0.06;
      e.frameT += dt * e.sp.fps * (e.state === 'go' || e.act ? 1.5 : 0.85);
      if (this.biome === 'water') {
        if (Math.random() < dt * 2.2) this.spawn({ k: 'bubble', x: e.x + rand(-25, 25), y: e.y - rand(10, 35), vx: rand(-10, 10), vy: rand(-55, -28), life: rand(1.6, 2.8), size: rand(3, 7) });
      } else {
        if (Math.random() < dt * 1.3 && e.z === 0) this.spawn({ k: 'ring', x: e.x + rand(-20, 20), y: e.y + 2, life: 1.6, size: rand(18, 30) });
        if (e.pet.species.id === 'whale' && Math.random() < dt * 0.25 && e.z === 0) this.spout(e, 10);
      }
      return;
    }

    // 땅 위 (walk / hop / waddle)
    if (!e.act || e.act.free) {
      if (e.state === 'idle') {
        e.timer -= dt;
        if (e.timer <= 0) {
          const r = Math.random();
          if (sleepy && r < 0.55) { e.timer = rand(3, 6); e.sleep = true; }
          else if (r < 0.62) { const p = this.freePoint(e, 'walk'); e.tx = p.x; e.ty = p.y; e.state = 'go'; e.speedMul = 1; e.sleep = false; }
          else if (r < 0.75) { e.dir = -e.dir; e.timer = rand(0.8, 1.8); }
          else if (r < 0.87) { this.jump(e, 360); e.timer = rand(1, 2); }
          else { e.timer = rand(2, 4); e.sqv += 2.5; }
        }
      }
      if (e.state === 'go') {
        const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
        if (Math.abs(dx) > 2) e.dir = dx < 0 ? -1 : 1;
        if (e.mode === 'hop') {
          if (e.z === 0 && e.vz === 0) {
            if (d < 8) { e.state = 'idle'; e.timer = rand(1, 3); e.speedMul = 1; }
            else { e.hopT += dt; if (e.hopT > 0.12) { e.hopT = 0; e.vz = 520; e.hopVx = dx / d * Math.min(d, 85) / 0.55 * e.speedMul; e.hopVy = dy / d * Math.min(d, 85) / 0.55 * e.speedMul; e.sqv -= 3; } else if (e.hopT < 0.02) e.sqv += 3; }
          } else { e.x += (e.hopVx || 0) * dt; e.y += (e.hopVy || 0) * dt; }
        } else {
          const base = e.mode === 'waddle' ? 46 : 74;
          const sp = base * this.depth(e) * e.speedMul * dt;
          if (d <= sp) { e.x = e.tx; e.y = e.ty; e.state = 'idle'; e.timer = rand(0.8, 3.2); e.speedMul = 1; }
          else { e.x += dx / d * sp; e.y += dy / d * sp; }
          e.frameT += dt * e.sp.fps * e.speedMul;
          const fi = Math.floor(e.frameT);
          if (fi !== e.lastStep && fi % 2 === 0) { e.lastStep = fi; this.dust(e, 2, 0.5); }
        }
      }
    }
    const moving = e.state === 'go' && !e.act;
    e.rot = lerp(e.rot, moving ? e.dir * (e.mode === 'waddle' ? Math.sin(e.frameT * Math.PI) * 0.08 : 0.035) : 0, Math.min(1, dt * 6));
    if (e.sleep && Math.random() < dt * 0.6) this.spawn({ k: 'z', x: e.x + 20, y: e.y - this.sizeOf(e).h * 0.85, vx: 8, vy: -18, life: 2.2, size: 15 });
  }

  updateAct(e, dt, t) {
    const a = e.act;
    a.t += dt;
    if (a.type === 'dash') {
      const u = a.t / a.dur;
      e.x = a.cx + Math.cos(a.a0 + u * Math.PI * 2 * a.sgn) * a.rx;
      e.y = a.cy + Math.sin(a.a0 + u * Math.PI * 2 * a.sgn) * a.ry;
      const nx = a.cx + Math.cos(a.a0 + (u + 0.01) * Math.PI * 2 * a.sgn) * a.rx;
      e.dir = nx < e.x ? -1 : 1; e.vx = (nx - e.x) * 60;
      const k = this.sizeOf(e);
      const hx = a.horn ? e.x + e.dir * k.w * 0.36 : e.x;
      const hy = a.horn ? e.y - k.h * 0.28 : e.y;
      this.trails.push({ x: hx, y: hy, life: 1.35, horn: !!a.horn });
      if (a.horn && Math.random() < 0.45) this.spawn({ k: 'spark', x: hx + rand(-8, 8), y: hy + rand(-8, 8), vx: rand(-30, 30), vy: rand(-30, 30), life: 0.7, size: rand(4, 7) });
      if (u >= 1) { e.act = null; e.tx = e.x; e.ty = e.y; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'breath') {
      const k = this.sizeOf(e);
      if (a.t < a.dur && Math.random() < 0.95) {
        const mx = e.x + e.dir * k.w * 0.42, my = e.y - e.z - k.h * 0.62 + (e.mode === 'fly' ? k.h * 0.5 : 0);
        for (let i = 0; i < 3; i++) this.spawn({ k: 'flame', x: mx, y: my, vx: e.dir * rand(260, 440), vy: rand(-65, 65), life: rand(0.5, 0.85), size: rand(11, 20) });
      }
      if (a.t >= a.dur) e.act = null;
      return;
    }
    if (a.type === 'scorch') {
      // 황금태양룡: 주변을 돌며 바닥에 불을 지름
      const u = a.t / a.dur;
      e.x = a.cx + Math.cos(a.a0 + u * Math.PI * 2) * 190;
      e.y = a.cy + Math.sin(a.a0 + u * Math.PI * 2) * 75;
      e.dir = Math.sin(a.a0 + u * Math.PI * 2) > 0 ? -1 : 1;
      a.cd = (a.cd || 0) - dt;
      const k = this.sizeOf(e);
      this.spawn({ k: 'flame', x: e.x + e.dir * k.w * 0.35, y: e.y + 10, vx: rand(-40, 40), vy: rand(140, 240), life: 0.65, size: rand(12, 18) });
      if (a.cd <= 0) {
        a.cd = 0.28;
        const fp = this.clampTo('walk', e.x + rand(-40, 40), rand(650, 860));
        this.fires.push({ x: fp.x, y: fp.y, life: 7.5, maxLife: 7.5, size: rand(24, 36) });
      }
      if (u >= 1) { e.act = null; e.tx = e.x; e.ty = e.y; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'bloomRoses') {
      // 꽃나비 요정: 날아다니며 장미 꽃 피우기
      const u = a.t / a.dur;
      e.x = a.cx + Math.cos(u * Math.PI * 2) * 160;
      e.y = a.cy + Math.sin(u * Math.PI * 4) * 55;
      e.dir = -Math.sin(u * Math.PI * 2) >= 0 ? 1 : -1;
      a.cd = (a.cd || 0) - dt;
      if (a.cd <= 0) {
        a.cd = 0.22;
        const rp = this.clampTo('walk', e.x + rand(-70, 70), rand(640, 890));
        this.roses.push({ x: rp.x, y: rp.y, life: 13, maxLife: 13, size: rand(16, 24), hue: pick(['#E11D48', '#F43F5E', '#BE123C', '#FB7185']) });
        this.spawn({ k: 'petal', x: e.x, y: e.y, vx: rand(-50, 50), vy: rand(20, 70), life: 2.5, size: rand(10, 16), rot: rand(0, 6), vr: rand(-3, 3), ph: rand(0, 6) });
      }
      if (u >= 1) { e.act = null; e.tx = e.x; e.ty = e.y; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'fierceFlight') {
      // 하늘독수리: 매섭게 급강하·고속 선회
      const u = a.t / a.dur;
      const w = this.vis;
      const x0 = Math.max(140, w.x0 + 80), x1 = Math.min(890, w.x1 - 80);
      const px = e.x, py = e.y;
      e.x = lerp(x0, x1, 0.5 + 0.48 * Math.sin(u * Math.PI * 3));
      e.y = 260 + Math.sin(u * Math.PI * 6) * 140;
      e.vx = (e.x - px) / Math.max(dt, 0.001);
      e.vy = (e.y - py) / Math.max(dt, 0.001);
      if (Math.abs(e.vx) > 5) e.dir = e.vx < 0 ? -1 : 1;
      if (Math.random() < 0.7) this.spawn({ k: 'wind', x: e.x - e.dir * 35, y: e.y + rand(-18, 18), vx: -e.vx * 0.25, vy: -e.vy * 0.2, life: 0.45, size: rand(18, 34), dir: e.dir });
      if (u >= 1) { e.act = null; e.tx = e.x; e.ty = e.y; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'eatSeeds') {
      // 하늘독수리 / 지혜의 부엉이: 생명의 나무 씨앗 주워 먹기
      const alive = this.seeds.filter((s) => !s.eaten);
      if (!alive.length || a.t > 9) {
        e.act = null;
        const p = this.randPoint('fly'); e.tx = p.x; e.ty = p.y; e.state = 'go'; e.speedMul = 1.4;
        return;
      }
      // 가장 가까운 씨앗 선택
      let best = alive[0], bd = 1e9;
      for (const s of alive) { const d = Math.hypot(s.x - e.x, s.y - e.y); if (d < bd) { bd = d; best = s; } }
      const tx = best.x, ty = best.y - 38;
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      const sp = 290;
      if (d > 14) {
        e.vx = dx / d * sp; e.vy = dy / d * sp;
        e.x += e.vx * dt; e.y += e.vy * dt;
        if (Math.abs(dx) > 2) e.dir = dx < 0 ? -1 : 1;
      } else {
        best.eaten = true;
        e.sqv += 4;
        this.emoji('Sparkles', best.x, best.y - 20, 4, 90);
        sfx('coin');
        a.eaten = (a.eaten || 0) + 1;
        this.say(e, a.eaten === 1 ? '생명의 나무 씨앗 맛있다!' : '냠냠~ 또 하나!', 1.4);
      }
      return;
    }
    if (a.type === 'huntMeat') {
      // 정글의 왕 / 달빛늑대: 던져진 고기 잡기
      const alive = this.meats.filter((m) => !m.eaten);
      if (!alive.length || a.t > 7) { e.act = null; e.state = 'idle'; e.timer = 1; return; }
      const m = alive[0];
      const dx = m.x - e.x, dy = m.y - e.y, d = Math.hypot(dx, dy);
      if (Math.abs(dx) > 2) e.dir = dx < 0 ? -1 : 1;
      const sp = 210 * this.depth(e) * dt;
      if (d > 38) {
        e.x += dx / d * sp; e.y += dy / d * sp;
        e.frameT += dt * e.sp.fps * 2.2;
        if (Math.random() < dt * 8) this.dust(e, 1, 0.7);
      } else if (m.z < 55) {
        m.eaten = true;
        this.jump(e, 460);
        this.emoji('Red heart', m.x, m.y - 45, 6, 120);
        this.emoji('Sparkles', m.x, m.y - 30, 4, 100);
        sfx('good');
        this.say(e, pick(['고기 잡았다! 냠냠!', '꿀맛이야~ 고마워!', '크앙~ 맛있다!']), 2.2);
        e.act = null; e.state = 'idle'; e.timer = 1.4;
      }
      return;
    }
    if (a.type === 'moonMochi') {
      // 달토끼: 달에 올라가 떡 찧기
      const u = a.t / a.dur;
      if (u < 0.18) {
        const k = u / 0.18;
        e.x = lerp(a.sx, a.mx, k);
        e.y = lerp(a.sy, a.my + 26, k);
        e.z = Math.sin(k * Math.PI) * 90;
      } else if (u < 0.85) {
        e.x = a.mx; e.y = a.my + 26; e.z = Math.abs(Math.sin(a.t * 7)) * 18;
        a.cd = (a.cd || 0) - dt;
        if (a.cd <= 0) {
          a.cd = 0.45;
          e.sqv += 5;
          this.spawn({ k: 'mochi', x: a.mx + 22, y: a.my + 20, vx: rand(-45, 55), vy: rand(-90, -40), life: 0.9, size: rand(7, 12) });
          this.spawn({ k: 'spark', x: a.mx + rand(-40, 40), y: a.my + rand(-30, 30), vx: rand(-20, 20), vy: rand(-20, 20), life: 0.8, size: rand(4, 7) });
          sfx('tap');
        }
      } else {
        const k = (u - 0.85) / 0.15;
        e.x = lerp(a.mx, a.sx, k);
        e.y = lerp(a.my + 26, a.sy, k);
        e.z = Math.sin(k * Math.PI) * 60;
      }
      if (u >= 1) { e.x = a.sx; e.y = a.sy; e.z = 0; e.vz = 0; e.act = null; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'readBook') {
      // 지혜의 부엉이: 낮에 책 읽고 있기
      const tx = a.tx, ty = a.ty;
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      if (d > 8) { e.x += dx * Math.min(1, dt * 4); e.y += dy * Math.min(1, dt * 4); }
      e.vx = 0; e.vy = 0;
      if (Math.random() < dt * 2.5) this.spawn({ k: 'spark', x: e.x + rand(-25, 25), y: e.y - 25, vx: rand(-12, 12), vy: rand(-25, -10), life: 1.1, size: rand(4, 6) });
      if (a.t >= a.dur) { e.act = null; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'backseat') {
      // 지혜의 부엉이: 다른 펫들 주위를 날아다니며 훈수두기
      const targets = a.targets;
      if (!targets.length || a.idx >= targets.length) { e.act = null; e.state = 'idle'; e.timer = 1; return; }
      const target = targets[a.idx];
      const tx = target.x, ty = clamp(target.y - 140, 160, 520);
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      if (d > 28) {
        e.vx = dx / d * 240; e.vy = dy / d * 240;
        e.x += e.vx * dt; e.y += e.vy * dt;
        if (Math.abs(dx) > 2) e.dir = dx < 0 ? -1 : 1;
      } else {
        a.hold = (a.hold || 0) + dt;
        if (!a.said) {
          a.said = true;
          const tips = ['거기선 오른쪽으로!', '더 높이 뛰어 봐!', '자세가 아주 좋아!', '내 말대로 해 봐~', '거기 조심해!'];
          this.say(e, pick(tips), 1.8);
          this.emoji('Speech balloon', e.x, e.y - 50, 2, 50);
          sfx('tap');
        }
        if (a.hold > 1.7) { a.idx++; a.hold = 0; a.said = false; }
      }
      return;
    }
    if (a.type === 'buildIgloo') {
      // 북극 탐험대: 이글루를 짓고 안에 들어갔다 나오기
      if (a.t < 1.2) {
        e.sqv += Math.sin(a.t * 14) * 0.4;
        if (Math.random() < dt * 12 && this.igloo) this.spawn({ k: 'flake', x: this.igloo.x + rand(-55, 55), y: this.igloo.y - rand(10, 70), vx: rand(-30, 30), vy: rand(-40, 10), life: 0.9, size: rand(3, 6), ph: rand(0, 6) });
      } else if (a.t < 2.2 && this.igloo) {
        // 이글루 입구로 걸어 들어감
        const dx = this.igloo.x - e.x, dy = this.igloo.y - e.y, d = Math.hypot(dx, dy);
        if (d > 8) { e.x += dx / d * 120 * dt; e.y += dy / d * 120 * dt; e.dir = dx < 0 ? -1 : 1; e.frameT += dt * e.sp.fps * 1.6; }
        else { e.hiddenInIgloo = true; this.igloo.insideId = e.id; if (!a.entered) { a.entered = true; this.say(e, '이글루 안이 아늑해~!', 2.5); sfx('good'); } }
      } else if (a.t >= a.dur) {
        e.hiddenInIgloo = false;
        if (this.igloo && this.igloo.insideId === e.id) this.igloo.insideId = null;
        e.x += 75; e.tx = e.x; e.ty = e.y;
        this.jump(e, 380);
        this.say(e, '짜잔~ 나왔다!', 1.8);
        e.act = null; e.state = 'idle'; e.timer = 1.2;
      }
      return;
    }
    if (a.type === 'eatPlankton') {
      // 바다 수호자: 플랑크톤 먹으러 헤엄
      const alive = this.planktons.filter((p) => !p.eaten);
      if (!alive.length || a.t > 9) { e.act = null; e.state = 'idle'; e.timer = 1; return; }
      let best = alive[0], bd = 1e9;
      for (const p of alive) { const d = Math.hypot(p.x - e.x, p.y - e.y); if (d < bd) { bd = d; best = p; } }
      const dx = best.x - e.x, dy = best.y - e.y, d = Math.hypot(dx, dy);
      if (d > 28) {
        e.x += dx / d * 175 * dt; e.y += dy / d * 175 * dt;
        if (Math.abs(dx) > 2) e.dir = dx < 0 ? -1 : 1;
      } else {
        best.eaten = true;
        e.sqv += 3;
        this.spawn({ k: 'bubble', x: best.x, y: best.y, vx: rand(-20, 20), vy: rand(-70, -35), life: 1.1, size: rand(5, 9) });
        if (Math.random() < 0.45) sfx('coin');
      }
      return;
    }
    if (a.type === 'waterSpout') {
      // 바다 수호자: 수면 근처로 올라가 물 숨쉬며 뿜기
      const targetY = Math.max(TERRAIN.water.y0 + 30, this.vis.y0 + 130);
      if (a.t < 1.2) {
        e.y = lerp(e.y, targetY, Math.min(1, dt * 4));
      } else {
        a.cd = (a.cd || 0) - dt;
        if (a.cd <= 0) {
          a.cd = 0.08;
          const k = this.sizeOf(e);
          for (let i = 0; i < 4; i++) this.spawn({ k: 'bubble', x: e.x + rand(-12, 12), y: e.y - k.h * 0.45, vx: rand(-65, 65), vy: rand(-260, -150), life: rand(0.9, 1.5), size: rand(5, 11) });
        }
      }
      if (a.t >= a.dur) { e.act = null; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'waterRing') {
      // 심해 크라켄: 물고리 ◎ 만들고 타고 다니기
      const u = a.t / a.dur;
      const px = e.x, py = e.y;
      e.x = a.cx + Math.sin(u * Math.PI * 2) * 230;
      e.y = a.cy + Math.sin(u * Math.PI * 4) * 110;
      if (Math.abs(e.x - px) > 0.5) e.dir = e.x < px ? -1 : 1;
      a.cd = (a.cd || 0) - dt;
      if (a.cd <= 0) {
        a.cd = 0.24;
        this.waterRings.push({ x: e.x, y: e.y, r: 16, vx: (px - e.x) * 4, vy: (py - e.y) * 4, life: 2.2, maxLife: 2.2 });
        this.spawn({ k: 'bubble', x: e.x + rand(-16, 16), y: e.y + rand(-16, 16), vx: rand(-20, 20), vy: rand(-60, -25), life: 1.5, size: rand(4, 9) });
      }
      if (u >= 1) { e.act = null; e.tx = e.x; e.ty = e.y; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'guardTreasure') {
      // 심해 크라켄: 보물 지키고 좋아하기
      if (!this.treasure) { e.act = null; return; }
      const tx = this.treasure.x + Math.cos(a.t * 2.2) * 85;
      const ty = this.treasure.y - 55 + Math.sin(a.t * 3.2) * 22;
      e.x = lerp(e.x, tx, Math.min(1, dt * 4));
      e.y = lerp(e.y, ty, Math.min(1, dt * 4));
      e.dir = tx < this.treasure.x ? 1 : -1;
      a.cd = (a.cd || 0) - dt;
      if (a.cd <= 0) {
        a.cd = 0.55;
        this.emoji('Red heart', e.x, e.y - 55, 2, 55, { g: -30, life: 1.2 });
        this.spawn({ k: 'spark', x: this.treasure.x + rand(-40, 40), y: this.treasure.y - rand(10, 45), vx: rand(-15, 15), vy: rand(-35, -10), life: 1.0, size: rand(4, 8) });
      }
      if (a.t >= a.dur) { e.act = null; e.state = 'idle'; e.timer = 1; }
      return;
    }
    if (a.type === 'wait') { if (a.t >= a.dur) e.act = null; return; }
    if (a.type === 'hops') {
      a.cd = (a.cd || 0) - dt;
      if (e.z === 0 && e.vz === 0 && a.n > 0 && a.cd <= 0) {
        a.n--; a.cd = 0.25;
        this.jump(e, a.v || 380);
        if (a.move) { const np = this.clampTo('walk', e.x + rand(-90, 90), e.y + rand(-35, 35)); e.tx = np.x; e.ty = np.y; e.state = 'go'; }
      }
      if (a.n <= 0 && a.cd <= 0 && e.z === 0 && e.vz === 0) e.act = null;
    }
  }

  jump(e, v = 480) { if (e.mode === 'fly') { e.vy -= v * 0.5; return; } e.sqv += 3.2; setTimeout(() => { e.vz = v; e.sqv -= 5; }, 70); }
  leap(e) { e.vz = rand(560, 700); e.sqv -= 4; this.splash(e.x, e.y, 12); e.timer = rand(2, 4); }

  updateProps(dt) {
    // 씨앗
    for (const s of this.seeds) {
      s.life -= dt;
      if (s.z > 0 || s.vz !== 0) {
        s.vz -= G * 0.65 * dt; s.z += s.vz * dt;
        if (s.z <= 0) { s.z = 0; s.vz = Math.abs(s.vz) > 120 ? Math.abs(s.vz) * 0.3 : 0; }
      }
    }
    this.seeds = this.seeds.filter((s) => !s.eaten && s.life > 0);
    // 고기
    for (const m of this.meats) {
      m.life -= dt;
      if (m.z > 0 || m.vz !== 0) {
        m.vz -= G * 0.75 * dt; m.z += m.vz * dt; m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.z <= 0) {
          m.z = 0; m.vx *= 0.4; m.vy *= 0.4;
          if (Math.abs(m.vz) > 130) m.vz = Math.abs(m.vz) * 0.35; else { m.vz = 0; m.vx = 0; m.vy = 0; }
        }
      }
    }
    this.meats = this.meats.filter((m) => !m.eaten && m.life > 0);
    // 장미, 불꽃, 음파, 플랑크톤, 물고리
    this.roses = this.roses.filter((r) => (r.life -= dt) > 0);
    for (const f of this.fires) {
      f.life -= dt;
      if (Math.random() < dt * 7) this.spawn({ k: 'flame', x: f.x + rand(-14, 14), y: f.y - 6, vx: rand(-25, 25), vy: rand(-90, -40), life: rand(0.4, 0.7), size: rand(8, 15) });
    }
    this.fires = this.fires.filter((f) => f.life > 0);
    for (const w of this.waves) { w.life -= dt; w.r = lerp(w.maxR, 18, w.life / w.maxLife); }
    this.waves = this.waves.filter((w) => w.life > 0);
    for (const p of this.planktons) { p.life -= dt; p.x += Math.cos(this.t * 1.8 + p.ph) * 14 * dt; p.y += Math.sin(this.t * 1.4 + p.ph) * 10 * dt; }
    this.planktons = this.planktons.filter((p) => !p.eaten && p.life > 0);
    for (const r of this.waterRings) { r.life -= dt; r.x += r.vx * dt; r.y += r.vy * dt; r.r += 24 * dt; }
    this.waterRings = this.waterRings.filter((r) => r.life > 0);
    if (this.igloo) { this.igloo.life -= dt; this.igloo.buildT = Math.min(1, this.igloo.buildT + dt * 1.1); if (this.igloo.life <= 0) { this.ents.forEach((e) => { if (e.hiddenInIgloo) e.hiddenInIgloo = false; }); this.igloo = null; } }
    if (this.arctic) { this.arctic.life -= dt; if (this.arctic.life <= 0) this.arctic = null; }
    if (this.moon) { this.moon.life -= dt; if (this.moon.life <= 0) this.moon = null; }
    if (this.treasure) { this.treasure.life -= dt; if (this.treasure.life <= 0) this.treasure = null; }
  }

  updateBall(dt) {
    const b = this.ball;
    if (!b) return;
    b.life -= dt;
    const waterMode = this.biome === 'water';
    b.vz -= G * (waterMode ? 0.25 : 0.8) * dt; b.z += b.vz * dt;
    if (b.z <= 0) { b.z = 0; if (b.vz < -100) { b.vz = -b.vz * 0.55; this.spawn({ k: waterMode ? 'bubble' : 'dust', x: b.x, y: b.y, vx: 0, vy: -30, life: 0.6, size: 9 }); } else b.vz = 0; }
    const fr = b.z > 0 ? 0.996 : 0.985;
    b.vx *= Math.pow(fr, dt * 60); b.vy *= Math.pow(fr, dt * 60);
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.spin += (b.vx / 30) * dt;
    const bb = this.ballBounds();
    if (b.x < bb.x0) { b.x = bb.x0; b.vx = Math.abs(b.vx) * 0.7; } if (b.x > bb.x1) { b.x = bb.x1; b.vx = -Math.abs(b.vx) * 0.7; }
    if (b.y < bb.y0) { b.y = bb.y0; b.vy = Math.abs(b.vy) * 0.7; } if (b.y > bb.y1) { b.y = bb.y1; b.vy = -Math.abs(b.vy) * 0.7; }
    for (const e of this.ents) {
      if (e.held || e.hiddenInIgloo || (e.act && !e.act.free)) continue;
      if (e.mode === 'fly') {
        const by = b.y - b.z - 24;
        e.tx = b.x - e.dir * 16; e.ty = by - 8; e.state = 'go'; e.speedMul = 2.8;
        const dd = Math.hypot(e.x - b.x, e.y - by);
        if (dd < 62 && b.cool <= 0) {
          b.vx = (e.x < b.x ? 1 : -1) * rand(220, 360); b.vy = rand(-110, 110); b.vz = rand(420, 600); b.cool = 0.4; b.kicks++;
          e.vy -= 160; e.sqv -= 3; sfx('good');
          if (Math.random() < 0.6) this.say(e, pick(['헤딩~!', '날개 슛!', '하늘에서 받아라!', '내가 찼다!']), 1.2);
        }
        continue;
      }
      if (e.mode === 'swim') {
        if (waterMode) {
          e.tx = b.x; e.ty = b.y - b.z; e.state = 'go'; e.speedMul = 2.4;
          const dd = Math.hypot(e.x - b.x, e.y - (b.y - b.z));
          if (dd < 68 && b.cool <= 0) {
            b.vx = (e.x < b.x ? 1 : -1) * rand(210, 340); b.vy = rand(-120, 120); b.vz = rand(220, 360); b.cool = 0.45; b.kicks++;
            e.sqv -= 3; this.emoji('Bubbles', b.x, b.y - b.z - 20, 4, 90); sfx('good');
            if (Math.random() < 0.7) this.say(e, pick(['물대포 슛~!', '첨벙 슛!', '받아라~ 물방울!']), 1.2);
          }
        } else {
          e.ballT = (e.ballT == null ? rand(1.2, 2.5) : e.ballT) - dt;
          if (e.ballT <= 0 && b.z < 80) {
            e.ballT = rand(2.6, 4.6);
            if (e.z === 0) this.leap(e);
            this.spout(e, 8);
            const ddx = b.x - e.x, ddy = b.y - e.y, n = Math.hypot(ddx, ddy) || 1;
            b.vx = ddx / n * rand(200, 320); b.vy = ddy / n * rand(70, 150); b.vz = rand(380, 540); b.cool = 0.3; b.kicks++;
            this.emoji('Bubbles', b.x, b.y - b.z - 30, 3, 80); sfx('good');
            if (Math.random() < 0.7) this.say(e, pick(['물대포 슛~!', '첨벙 슛!', '받아라~ 물보라!']), 1.2);
          }
        }
        continue;
      }
      e.tx = b.x - e.dir * 10; e.ty = b.y; e.state = 'go'; e.speedMul = 1.7; e.sleep = false;
      const d = Math.hypot(e.x - b.x, (e.y - b.y) * 1.5);
      if (d < 46 * this.depth(e) && b.z < 40 && b.cool <= 0) {
        b.vx = e.dir * rand(220, 360); b.vy = rand(-110, 110); b.vz = rand(380, 560); b.cool = 0.4; b.kicks++;
        this.jump(e, 300); sfx('good');
        if (Math.random() < 0.5) this.say(e, pick(['슛~!', '내가 찼다!', '받아라!', '골인~!']), 1.2);
      }
    }
    b.cool -= dt;
    if (b.kicks >= 18 || b.life <= 0) {
      this.ball = null;
      this.ents.forEach((e, i) => { e.state = 'idle'; e.timer = e.mode === 'fly' ? 0.3 : 1.5; e.speedMul = 1; e.ballT = null; setTimeout(() => this.jump(e, 420), i * 120); });
      this.emoji('Trophy', b.x, b.y - 40, 3);
      sfx('levelup');
      this.opts.onBallEnd && this.opts.onBallEnd();
    }
  }

  ballBounds() {
    const v = this.vis;
    if (this.biome === 'water') return { x0: Math.max(120, v.x0 + 70), x1: Math.min(904, v.x1 - 70), y0: Math.max(240, v.y0 + 100), y1: Math.min(820, v.y1 - 40) };
    return { x0: Math.max(470, v.x0 + 70), x1: Math.min(960, v.x1 - 70), y0: 655, y1: Math.min(880, v.y1 - 10) };
  }
  // ---------- 파티클 ----------
  spawn(p) { if (this.parts.length < 460) { p.t = 0; this.parts.push(p); } }
  dust(e, n = 4, s = 1) {
    const k = this.sizeOf(e);
    for (let i = 0; i < n; i++) this.spawn({ k: 'dust', x: e.x + rand(-k.w * 0.3, k.w * 0.3), y: e.y + rand(-4, 4), vx: rand(-40, 40), vy: rand(-18, -4), life: rand(0.45, 0.8), size: rand(6, 12) * s });
  }
  splash(x, y, n = 10) {
    for (let i = 0; i < n; i++) this.spawn({ k: 'drop', x: x + rand(-14, 14), y, z: 0, vx: rand(-90, 90), vy: rand(-30, 10), vz: rand(220, 480), life: 1.2, size: rand(3, 6) });
    this.spawn({ k: 'ring', x, y, life: 1.2, size: 30 });
  }
  spout(e, n) { const k = this.sizeOf(e); for (let i = 0; i < n; i++) this.spawn({ k: 'drop', x: e.x + e.dir * k.w * 0.05, y: e.y, z: k.h * 0.75, vx: rand(-50, 50), vy: rand(-10, 10), vz: rand(250, 420), life: 1.4, size: rand(3, 6) }); }
  emoji(name, x, y, n = 5, spread = 120, opt = {}) {
    for (let i = 0; i < n; i++) this.spawn({ k: 'emoji', name, x, y, vx: rand(-spread, spread), vy: rand(-260, -140), g: opt.g ?? 260, life: opt.life ?? rand(1, 1.5), size: opt.size ?? rand(22, 34), rot: rand(-0.5, 0.5), vr: rand(-3, 3), delay: i * 0.05 });
  }
  updateParts(dt) {
    const keep = [];
    for (const p of this.parts) {
      if (p.delay > 0) { p.delay -= dt; keep.push(p); continue; }
      p.t += dt;
      if (p.t >= p.life) continue;
      if (p.k === 'drop') { p.vz -= G * 0.7 * dt; p.z += p.vz * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.z < 0) { if (inPond(p.x, p.y)) this.spawn({ k: 'ring', x: p.x, y: p.y, life: 0.6, size: 8 }); continue; } }
      else if (p.k === 'emoji') { p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += (p.vr || 0) * dt; }
      else if (p.k === 'flame') { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy -= 60 * dt; }
      else if (p.k === 'petal' || p.k === 'flake') { p.x += (p.vx + Math.sin(this.t * 2 + p.ph) * 30) * dt; p.y += p.vy * dt; p.rot += dt * (p.vr || 1); }
      else if (p.k === 'mochi') { p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
      else if (p.k === 'bubble') { p.x += (p.vx + Math.sin(this.t * 3 + p.y * 0.04) * 14) * dt; p.y += p.vy * dt; }
      else if (p.k !== 'ring') { p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; }
      keep.push(p);
    }
    this.parts = keep;
    this.trails = this.trails.filter((tr) => (tr.life -= dt) > 0);
    this.bolts = this.bolts.filter((b) => (b.life -= dt) > 0);
    this.markers = this.markers.filter((m) => (m.life -= dt) > 0);
    if (this.flash) { this.flash.life -= dt; if (this.flash.life <= 0) this.flash = null; }
    if (this.auroraT > 0) this.auroraT -= dt;
  }
  updateAmbient(dt) {
    const v = this.vis;
    if (this.biome === 'water') {
      for (const f of this.bgFish) {
        f.x += f.vx * dt;
        if (f.vx > 0 && f.x > 1070) f.x = -50;
        if (f.vx < 0 && f.x < -50) f.x = 1070;
      }
      if (Math.random() < dt * 3.5) this.spawn({ k: 'bubble', x: rand(v.x0, v.x1), y: 920, vx: rand(-6, 6), vy: rand(-65, -35), life: rand(4, 7), size: rand(3, 8) });
      return;
    }
    if (this.nightMix > 0.5) {
      while (this.ambient.filter((a) => a.k === 'fly').length < 16) this.ambient.push({ k: 'fly', x: rand(v.x0, v.x1), y: rand(560, 960), ph: Math.random() * 6, sp: rand(0.4, 1) });
    } else this.ambient = this.ambient.filter((a) => a.k !== 'fly');
    for (const a of this.ambient) { a.x += Math.cos(this.t * a.sp + a.ph) * 14 * dt; a.y += Math.sin(this.t * a.sp * 1.3 + a.ph) * 10 * dt; }
    if (this.nightMix < 0.5 && Math.random() < dt * 0.9) this.spawn({ k: 'petal', x: rand(v.x0, v.x1), y: v.y0 - 20 + rand(0, 80), vx: rand(10, 30), vy: rand(18, 34), life: 14, size: rand(9, 14), rot: Math.random() * 6, vr: rand(-1.5, 1.5), ph: Math.random() * 6 });
    if (this.nightMix < 0.5 && this.birds.length < 1 && Math.random() < dt * 0.06) this.birds.push({ x: v.x0 - 30, y: rand(120, 300), vx: rand(40, 70), n: Math.floor(rand(2, 4)) });
    this.birds = this.birds.filter((b) => (b.x += b.vx * dt) < v.x1 + 60);
  }

  // ---------- 그리기 ----------
  draw(t) {
    const c = this.ctx, d = this.dpr, s = this.s;
    const sx = this.shake ? rand(-this.shake, this.shake) : 0, sy = this.shake ? rand(-this.shake, this.shake) : 0;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    c.setTransform(d * s, 0, 0, d * s, d * (this.ox + sx), d * (this.oy + sy));
    const N = WORLD_BG.size;

    if (this.biome === 'water') {
      this.drawWaterBg(c, t, N);
    } else {
      if (this.imgs.day) c.drawImage(this.imgs.day, 0, 0, N, N);
      if (this.imgs.night && this.nightMix > 0.01) { c.globalAlpha = this.nightMix; c.drawImage(this.imgs.night, 0, 0, N, N); c.globalAlpha = 1; }
      this.drawAurora(c, t);
      this.drawMoon(c, t);
      this.drawPondGlints(c, t);
      // 먼 새
      c.strokeStyle = 'rgba(60,70,90,.55)'; c.lineWidth = 2.4; c.lineCap = 'round';
      for (const b of this.birds) for (let i = 0; i < b.n; i++) { const bx = b.x - i * 26, by = b.y + i * 9 + Math.sin(t * 3 + i) * 3, f = Math.sin(t * 10 + i) * 5; c.beginPath(); c.moveTo(bx - 8, by - f); c.quadraticCurveTo(bx - 3, by - 2, bx, by); c.quadraticCurveTo(bx + 3, by - 2, bx + 8, by - f); c.stroke(); }
      this.drawArctic(c, t);
      this.drawRoses(c, t);
      this.drawFires(c, t);
    }

    // 무지개 꼬리 / 물고리 / 보물상자
    this.drawTrails(c);
    this.drawWaterRings(c);
    this.drawTreasure(c, t);
    // 그림자
    for (const e of this.ents) this.drawShadow(e);
    if (this.ball && this.biome === 'land') { c.fillStyle = 'rgba(30,50,20,.25)'; const r = 20 * (1 - Math.min(0.5, this.ball.z / 400)); c.beginPath(); c.ellipse(this.ball.x, this.ball.y, r * 1.4, r * 0.5, 0, 0, Math.PI * 2); c.fill(); }
    // 씨앗·고기·플랑크톤
    this.drawSeedsAndMeats(c, t);
    this.drawPlanktons(c, t);
    // 뒤쪽 파티클 (먼지·물결)
    for (const p of this.parts) if (p.k === 'dust' || p.k === 'ring') this.drawPart(c, p);

    // 개체 (깊이순) + 이글루 + 공
    const key = (e) => (e.held ? 1e6 : e.act && e.act.type === 'moonMochi' ? 2e5 : e.mode === 'fly' ? e.y + 400 : e.y);
    const list = [...this.ents].sort((a, b) => key(a) - key(b));
    let ballDrawn = !this.ball;
    let iglooDrawn = !this.igloo;
    for (const e of list) {
      if (!iglooDrawn && e.mode !== 'fly' && this.igloo.y < e.y) { this.drawIgloo(c, t); iglooDrawn = true; }
      if (!ballDrawn && e.mode !== 'fly' && this.ball.y < e.y) { this.drawBall(c); ballDrawn = true; }
      this.drawEnt(c, e, t);
    }
    if (!iglooDrawn) this.drawIgloo(c, t);
    if (!ballDrawn) this.drawBall(c);

    // 앞쪽 파티클 + 음파 + 마커
    for (const p of this.parts) if (p.k !== 'dust' && p.k !== 'ring') this.drawPart(c, p);
    for (const w of this.waves) {
      const a = Math.max(0, w.life / w.maxLife);
      c.strokeStyle = hexA(w.col, a * 0.85); c.lineWidth = 4;
      c.beginPath(); c.arc(w.x, w.y, w.r, 0, Math.PI * 2); c.stroke();
    }
    for (const m of this.markers) { const u = 1 - m.life / 0.7; c.strokeStyle = `rgba(255,255,255,${0.9 * (1 - u)})`; c.lineWidth = 3; c.beginPath(); c.ellipse(m.x, m.y, 12 + u * 40, (12 + u * 40) * 0.38, 0, 0, Math.PI * 2); c.stroke(); }
    if (this.biome === 'land') {
      for (const a of this.ambient) { const al = (0.55 + 0.45 * Math.sin(t * 3 + a.ph)) * this.nightMix; const gr = c.createRadialGradient(a.x, a.y, 0, a.x, a.y, 12); gr.addColorStop(0, `rgba(255,240,150,${al})`); gr.addColorStop(1, 'rgba(255,240,150,0)'); c.fillStyle = gr; c.beginPath(); c.arc(a.x, a.y, 12, 0, Math.PI * 2); c.fill(); }
    }
    this.drawBolts(c);

    // 화면 좌표: 앞쪽 풀(Land), 이름표, 번쩍임
    c.setTransform(d, 0, 0, d, 0, 0);
    if (this.biome === 'land') this.drawGrass(c, t);
    for (const e of this.ents) this.drawLabel(c, e);
    if (this.flash) { c.fillStyle = this.flash.col; c.globalAlpha = Math.max(0, this.flash.life / this.flash.dur) * this.flash.a; c.fillRect(0, 0, this.W, this.H); c.globalAlpha = 1; }
    // 말풍선 위치
    for (const e of this.ents) {
      if (!e.bubbleEl) continue;
      const k = this.sizeOf(e);
      const bx = e.hiddenInIgloo && this.igloo ? this.igloo.x : e.x;
      const by = e.hiddenInIgloo && this.igloo ? this.igloo.y - 105 : e.y - e.z - (e.mode === 'fly' || this.biome === 'water' ? k.h * 0.55 : k.h) - 8;
      const p = this.toScreen(bx, by);
      e.bubbleEl.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
    }
  }

  drawWaterBg(c, t, N) {
    const nm = this.nightMix;
    const g = c.createLinearGradient(0, 0, 0, N);
    g.addColorStop(0, nm > 0.5 ? '#0B2545' : '#38BDF8');
    g.addColorStop(0.28, nm > 0.5 ? '#0C3559' : '#0284C7');
    g.addColorStop(0.75, nm > 0.5 ? '#071E36' : '#0369A1');
    g.addColorStop(1, nm > 0.5 ? '#04101E' : '#0C4A6E');
    c.fillStyle = g; c.fillRect(0, 0, N, N);
    // 수면 반짝임 + 빛줄기 (God rays)
    for (let i = 0; i < 6; i++) {
      const rx = 120 + i * 165 + Math.sin(t * 0.7 + i) * 28;
      const rg = c.createLinearGradient(rx, 0, rx + 70, 740);
      rg.addColorStop(0, nm > 0.5 ? 'rgba(147,197,253,0.16)' : 'rgba(224,242,254,0.28)');
      rg.addColorStop(1, 'rgba(224,242,254,0)');
      c.fillStyle = rg;
      c.beginPath(); c.moveTo(rx - 30, 0); c.lineTo(rx + 42, 0); c.lineTo(rx + 140, 740); c.lineTo(rx - 10, 740); c.closePath(); c.fill();
    }
    // 수면 물결선
    c.strokeStyle = nm > 0.5 ? 'rgba(186,230,253,0.35)' : 'rgba(255,255,255,0.55)';
    c.lineWidth = 4;
    c.beginPath();
    for (let x = 0; x <= N; x += 24) {
      const y = 78 + Math.sin(x * 0.02 + t * 2.2) * 8;
      if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
    // 배경 물고기 떼
    for (const f of this.bgFish) {
      c.save(); c.translate(f.x, f.y + Math.sin(t * 2 + f.ph) * 6); c.scale(f.vx >= 0 ? 1 : -1, 1);
      c.fillStyle = f.c; c.globalAlpha = nm > 0.5 ? 0.45 : 0.6;
      c.beginPath(); c.ellipse(0, 0, f.s * 0.65, f.s * 0.34, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(-f.s * 0.55, 0); c.lineTo(-f.s * 0.95, -f.s * 0.32); c.lineTo(-f.s * 0.95, f.s * 0.32); c.closePath(); c.fill();
      c.restore();
    }
    // 해저 모래 언덕
    const sg = c.createLinearGradient(0, 820, 0, N);
    sg.addColorStop(0, nm > 0.5 ? '#1E3A5F' : '#FDE68A');
    sg.addColorStop(1, nm > 0.5 ? '#0F172A' : '#D97706');
    c.fillStyle = sg;
    c.beginPath(); c.moveTo(0, N); c.lineTo(0, 865);
    c.quadraticCurveTo(260, 815, 520, 855); c.quadraticCurveTo(790, 895, N, 840);
    c.lineTo(N, N); c.closePath(); c.fill();
    // 해초
    for (const sw of this.seaweed) {
      c.strokeStyle = nm > 0.5 ? '#0F5156' : sw.c; c.lineWidth = sw.w * 0.55; c.lineCap = 'round';
      const by = 925, sway = Math.sin(t * 1.5 + sw.ph) * 26;
      c.beginPath(); c.moveTo(sw.x, by); c.quadraticCurveTo(sw.x + sway * 0.6, by - sw.h * 0.5, sw.x + sway, by - sw.h); c.stroke();
    }
  }

  drawMoon(c, t) {
    if (!this.moon) return;
    const m = this.moon;
    const a = Math.min(1, m.life * 1.5, (m.maxLife - m.life) * 3 + 0.1);
    c.save(); c.globalAlpha = a;
    const g = c.createRadialGradient(m.x, m.y, m.r * 0.2, m.x, m.y, m.r * 1.8);
    g.addColorStop(0, 'rgba(255,248,196,0.95)'); g.addColorStop(0.55, 'rgba(253,224,71,0.55)'); g.addColorStop(1, 'rgba(253,224,71,0)');
    c.fillStyle = g; c.beginPath(); c.arc(m.x, m.y, m.r * 1.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#FEF08A'; c.beginPath(); c.arc(m.x, m.y, m.r, 0, Math.PI * 2); c.fill();
    // 달 크레이터 + 절구 (떡 찧기 모드일 때)
    c.fillStyle = 'rgba(217,119,6,0.16)';
    c.beginPath(); c.arc(m.x - m.r * 0.35, m.y - m.r * 0.2, m.r * 0.18, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(m.x + m.r * 0.3, m.y - m.r * 0.32, m.r * 0.12, 0, Math.PI * 2); c.fill();
    if (m.kind === 'mochi') {
      // 귀여운 나무 절구 & 떡
      const mx = m.x + 26, my = m.y + 30;
      c.fillStyle = '#92400E';
      c.beginPath(); c.moveTo(mx - 20, my - 12); c.lineTo(mx + 20, my - 12); c.lineTo(mx + 14, my + 16); c.lineTo(mx - 14, my + 16); c.closePath(); c.fill();
      c.fillStyle = '#FFFBEB';
      c.beginPath(); c.ellipse(mx, my - 12, 16, 7, 0, 0, Math.PI * 2); c.fill();
      // 절구공이 위아래 움직임
      const py = my - 24 - Math.abs(Math.sin(t * 7)) * 18;
      c.strokeStyle = '#78350F'; c.lineWidth = 6; c.lineCap = 'round';
      c.beginPath(); c.moveTo(mx + 6, py); c.lineTo(mx + 18, py - 24); c.stroke();
    }
    c.restore();
  }
  drawArctic(c, t) {
    if (!this.arctic) return;
    const ar = this.arctic;
    const a = Math.min(1, ar.life / 1.5, (ar.maxLife - ar.life) * 2 + 0.1);
    const g = c.createRadialGradient(ar.x, ar.y, ar.r * 0.15, ar.x, ar.y, ar.r);
    g.addColorStop(0, `rgba(224,242,254,${0.88 * a})`);
    g.addColorStop(0.65, `rgba(186,230,253,${0.62 * a})`);
    g.addColorStop(1, 'rgba(186,230,253,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(ar.x, ar.y, ar.r, ar.r * 0.42, 0, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 6; i++) {
      const ang = i * 1.05 + t * 0.2, sx = ar.x + Math.cos(ang) * ar.r * 0.55, sy = ar.y + Math.sin(ang) * ar.r * 0.22;
      this.star(c, sx, sy, 5 + Math.sin(t * 4 + i) * 2, `rgba(255,255,255,${0.85 * a})`);
    }
  }
  drawRoses(c, t) {
    for (const r of this.roses) {
      const a = Math.min(1, r.life / 1.5, (r.maxLife - r.life) * 3 + 0.1);
      const sz = r.size * Math.min(1, (r.maxLife - r.life) * 3 + 0.2);
      c.save(); c.globalAlpha = a; c.translate(r.x, r.y);
      // 줄기 & 잎
      c.strokeStyle = '#15803D'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -sz * 0.9); c.stroke();
      c.fillStyle = '#22C55E';
      c.beginPath(); c.ellipse(-7, -sz * 0.45, 7, 3.5, -0.5, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(7, -sz * 0.55, 7, 3.5, 0.5, 0, Math.PI * 2); c.fill();
      // 장미 꽃송이
      const fy = -sz * 1.05 + Math.sin(t * 2 + r.x) * 1.5;
      c.fillStyle = r.hue;
      for (let i = 0; i < 5; i++) { const ang = (i / 5) * Math.PI * 2; c.beginPath(); c.arc(Math.cos(ang) * sz * 0.28, fy + Math.sin(ang) * sz * 0.22, sz * 0.34, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#FFE4E6'; c.beginPath(); c.arc(0, fy, sz * 0.16, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }
  drawFires(c, t) {
    for (const f of this.fires) {
      const a = Math.min(1, f.life / 1.2);
      const fl = 1 + Math.sin(t * 14 + f.x) * 0.14;
      const g = c.createRadialGradient(f.x, f.y - 8, 2, f.x, f.y - 8, f.size * fl);
      g.addColorStop(0, `rgba(255,250,190,${0.95 * a})`);
      g.addColorStop(0.5, `rgba(249,115,22,${0.8 * a})`);
      g.addColorStop(1, 'rgba(220,38,38,0)');
      c.fillStyle = g; c.beginPath(); c.arc(f.x, f.y - 8, f.size * fl, 0, Math.PI * 2); c.fill();
    }
  }
  drawIgloo(c, t) {
    if (!this.igloo) return;
    const ig = this.igloo;
    const sc = ig.buildT, a = Math.min(1, ig.life / 1.5);
    c.save(); c.globalAlpha = a; c.translate(ig.x, ig.y); c.scale(sc, sc);
    // 그림자
    c.fillStyle = 'rgba(15,23,42,0.18)'; c.beginPath(); c.ellipse(0, 6, 86, 22, 0, 0, Math.PI * 2); c.fill();
    // 눈 돔
    const g = c.createRadialGradient(-24, -65, 10, 0, -35, 95);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.7, '#E0F2FE'); g.addColorStop(1, '#BAE6FD');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 82, Math.PI, 0); c.closePath(); c.fill();
    // 얼음 벽돌 선
    c.strokeStyle = 'rgba(125,211,252,0.75)'; c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, 82, Math.PI, 0); c.stroke();
    c.beginPath(); c.moveTo(-76, -26); c.quadraticCurveTo(0, -34, 76, -26); c.stroke();
    c.beginPath(); c.moveTo(-58, -54); c.quadraticCurveTo(0, -60, 58, -54); c.stroke();
    // 입구 터널
    c.fillStyle = '#E0F2FE'; c.beginPath(); c.arc(0, 2, 34, Math.PI, 0); c.closePath(); c.fill();
    c.fillStyle = '#1E3A5F'; c.beginPath(); c.arc(0, 2, 24, Math.PI, 0); c.closePath(); c.fill();
    // 안에 들어간 북극곰 빼꼼!
    if (ig.insideId) {
      const pet = this.ents.find((e) => e.id === ig.insideId);
      if (pet) {
        c.save();
        c.beginPath(); c.arc(0, 2, 23, Math.PI, 0); c.closePath(); c.clip();
        const bob = Math.sin(t * 3) * 2;
        c.drawImage(pet.sheet, pet.sp.fw, 0, pet.sp.fw, pet.sp.fh, -28, -42 + bob, 56, 68);
        c.restore();
      }
    }
    c.restore();
  }
  drawSeedsAndMeats(c, t) {
    for (const s of this.seeds) {
      const im = this.imgs['Chestnut'] || this.imgs['Seedling'];
      const y = s.y - s.z + Math.sin(t * 4 + s.x) * 2;
      c.fillStyle = 'rgba(30,50,20,0.22)'; c.beginPath(); c.ellipse(s.x, s.y + 2, 12, 4, 0, 0, Math.PI * 2); c.fill();
      if (im) c.drawImage(im, s.x - 14, y - 24, 28, 28);
      else { c.fillStyle = '#B45309'; c.beginPath(); c.arc(s.x, y - 10, 8, 0, Math.PI * 2); c.fill(); }
    }
    for (const m of this.meats) {
      const im = this.imgs['Meat on bone'];
      const y = m.y - m.z;
      c.fillStyle = 'rgba(30,50,20,0.25)'; c.beginPath(); c.ellipse(m.x, m.y + 2, 16, 6, 0, 0, Math.PI * 2); c.fill();
      if (im) c.drawImage(im, m.x - 20, y - 34, 40, 40);
    }
  }
  drawPlanktons(c, t) {
    for (const p of this.planktons) {
      const glow = 0.65 + 0.35 * Math.sin(t * 5 + p.ph);
      const gr = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, 13);
      gr.addColorStop(0, `rgba(167,243,208,${glow})`); gr.addColorStop(1, 'rgba(52,211,153,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(p.x, p.y, 13, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ECFDF5'; c.beginPath(); c.arc(p.x, p.y, 3.2, 0, Math.PI * 2); c.fill();
    }
  }
  drawWaterRings(c) {
    for (const r of this.waterRings) {
      const a = Math.max(0, r.life / r.maxLife);
      c.strokeStyle = `rgba(186,230,253,${0.85 * a})`; c.lineWidth = 4;
      c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = `rgba(255,255,255,${0.7 * a})`; c.lineWidth = 2;
      c.beginPath(); c.arc(r.x, r.y, r.r * 0.55, 0, Math.PI * 2); c.stroke();
    }
  }
  drawTreasure(c, t) {
    if (!this.treasure) return;
    const tr = this.treasure, a = Math.min(1, tr.life / 1.5);
    c.save(); c.globalAlpha = a; c.translate(tr.x, tr.y);
    // 황금빛 후광
    const g = c.createRadialGradient(0, -24, 6, 0, -24, 90);
    g.addColorStop(0, 'rgba(253,224,71,0.65)'); g.addColorStop(1, 'rgba(253,224,71,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, -24, 90, 0, Math.PI * 2); c.fill();
    // 보물상자
    c.fillStyle = '#92400E'; roundRect(c, -42, -36, 84, 42, 8); c.fill();
    c.strokeStyle = '#F59E0B'; c.lineWidth = 4; roundRect(c, -42, -36, 84, 42, 8); c.stroke();
    // 열린 뚜껑
    c.fillStyle = '#78350F'; roundRect(c, -44, -62, 88, 24, 10); c.fill();
    c.strokeStyle = '#FBBF24'; c.lineWidth = 3; roundRect(c, -44, -62, 88, 24, 10); c.stroke();
    // 보석 & 왕관 & 코인
    const gem = this.imgs['Gem stone'], crown = this.imgs.crown, coin = this.imgs.coin;
    if (coin) { c.drawImage(coin, -32, -52, 24, 24); c.drawImage(coin, 8, -50, 24, 24); }
    if (gem) c.drawImage(gem, -14, -56 + Math.sin(t * 4) * 2, 28, 28);
    if (crown) c.drawImage(crown, -14, -76 + Math.sin(t * 3) * 2, 28, 28);
    c.restore();
  }

  drawShadow(e) {
    if (e.hiddenInIgloo || this.biome === 'water' || e.mode === 'swim') return;
    if (e.act && e.act.type === 'moonMochi') return;
    const c = this.ctx, k = this.sizeOf(e);
    let gy = e.y, alpha = 0.28, sc = 1;
    if (e.mode === 'fly') { gy = clamp(e.y + 330, TERRAIN.ground.y0 + 10, 900); alpha = 0.13; sc = 0.6; }
    if (e.held) { gy = clamp(e.y + 120, TERRAIN.ground.y0, TERRAIN.ground.y1); alpha = 0.15; sc = 0.6; }
    const hz = Math.min(1, e.z / 300);
    const r = k.w * 0.34 * sc * (1 - hz * 0.4);
    const g = c.createRadialGradient(e.x, gy, 0, e.x, gy, r);
    g.addColorStop(0, `rgba(25,45,20,${alpha * (1 - hz * 0.5)})`); g.addColorStop(1, 'rgba(25,45,20,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(e.x, gy, r, r * 0.32, 0, 0, Math.PI * 2); c.fill();
  }
  drawEnt(c, e, t) {
    if (e.hiddenInIgloo) return;
    const k = this.sizeOf(e), sp = e.sp;
    let frame;
    if (e.held) frame = Math.floor(e.frameT) % 4;
    else if (e.mode === 'fly' || e.mode === 'swim') frame = Math.floor(e.frameT) % 4;
    else if (e.mode === 'hop') frame = e.z > 0 ? (e.vz > 120 ? 1 : e.vz > -200 ? 2 : 3) : 0;
    else frame = (e.state === 'go' && !e.act) || (e.act && (e.act.type === 'huntMeat' || e.act.type === 'buildIgloo')) ? Math.floor(e.frameT) % 4 : (sp.idle ?? 1);
    const legend = e.pet.xp >= MAX_PET_XP;
    const breathe = 1 + Math.sin(t * 2.4 + e.x * 0.01) * 0.018;
    const sq = clamp(e.sq, -0.35, 0.35);
    const scx = (1 + sq * 0.55) / Math.sqrt(breathe), scy = (1 - sq) * breathe;
    let bob = 0;
    if (e.mode === 'fly' || this.biome === 'water') bob = Math.sin(t * 2.2 + e.x * 0.02) * 7 + Math.sin(e.frameT * Math.PI / 2) * 4;
    else if (e.mode === 'walk' || e.mode === 'waddle') bob = e.state === 'go' && !e.act ? -Math.abs(Math.sin(e.frameT * Math.PI / 2)) * 4 : 0;
    const anchorY = e.mode === 'fly' || this.biome === 'water' ? 0.5 : e.mode === 'swim' ? 0.66 : 1;
    const baseY = e.y - e.z + bob;
    if (legend) {
      const cy = baseY - k.h * (anchorY - 0.5) - (e.mode === 'swim' && this.biome === 'land' ? k.h * 0.1 : 0);
      const pulse = 0.75 + Math.sin(t * 2.6 + e.x) * 0.25;
      const r = k.h * 0.8;
      const g = c.createRadialGradient(e.x, cy, r * 0.15, e.x, cy, r);
      g.addColorStop(0, hexA(e.pet.species.color, 0.32 * pulse)); g.addColorStop(1, hexA(e.pet.species.color, 0));
      c.fillStyle = g; c.beginPath(); c.arc(e.x, cy, r, 0, Math.PI * 2); c.fill();
      for (let i = 0; i < 2; i++) {
        const a = t * 1.8 + i * Math.PI;
        this.star(c, e.x + Math.cos(a) * k.w * 0.55, cy + Math.sin(a) * k.h * 0.18, 4 + Math.sin(t * 5 + i) * 1.5, 'rgba(255,240,170,.95)');
      }
    }
    c.save();
    c.translate(e.x, baseY);
    if (this.biome === 'land' && e.mode === 'swim' && e.z < k.h * 0.6) {
      c.beginPath(); c.rect(-k.w, -k.h * 2, k.w * 2, k.h * 2 + e.z + 2); c.clip();
    }
    c.rotate(e.rot + e.spin * (e.face >= 0 ? 1 : -1));
    c.scale(e.face * scx, scy);
    if (e.sleep && this.nightMix > 0.5) c.filter = 'brightness(0.85)';
    c.drawImage(e.sheet, frame * sp.fw, 0, sp.fw, sp.fh, -k.w / 2, -k.h * anchorY, k.w, k.h);
    c.restore();
    // 지혜의 부엉이 책 읽기 소품
    if (e.act && e.act.type === 'readBook' && this.imgs['Open book']) {
      c.drawImage(this.imgs['Open book'], e.x + e.dir * 26 - 24, baseY + 6 + Math.sin(t * 3) * 2, 48, 48);
    }
    if (this.biome === 'land' && e.mode === 'swim' && e.z < k.h * 0.6) {
      c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 2.5;
      const wy = e.y + 2, ww = k.w * 0.5;
      c.beginPath(); c.ellipse(e.x, wy, ww, ww * 0.18, 0, 0, Math.PI * 2); c.stroke();
    }
    if (e.selected) {
      const p = 0.5 + Math.sin(t * 5) * 0.5;
      c.strokeStyle = `rgba(255,255,255,${0.55 + p * 0.4})`; c.lineWidth = 3;
      const gy = e.mode === 'fly' || this.biome === 'water' ? baseY + k.h * 0.55 : e.y + 4;
      c.beginPath(); c.ellipse(e.x, gy, k.w * 0.42, k.w * 0.12, 0, 0, Math.PI * 2); c.stroke();
    }
  }
  drawLabel(c, e) {
    const k = this.sizeOf(e);
    const lx = e.hiddenInIgloo && this.igloo ? this.igloo.x : e.x;
    const ly = e.hiddenInIgloo && this.igloo ? this.igloo.y + 12 : e.y - e.z + (e.mode === 'fly' || this.biome === 'water' ? k.h * 0.52 : e.mode === 'swim' ? k.h * 0.12 : 6);
    const p = this.toScreen(lx, ly);
    const name = e.pet.name || e.pet.species.legend;
    c.font = `800 ${this.phone ? 11 : 12.5}px "Pretendard Variable", Pretendard, sans-serif`;
    const w = c.measureText(name).width + 16, h = this.phone ? 19 : 21;
    c.fillStyle = e.selected ? 'rgba(254,240,138,.98)' : e.pet.xp >= MAX_PET_XP ? 'rgba(255,240,200,.92)' : 'rgba(255,255,255,.88)';
    roundRect(c, p.x - w / 2, p.y + 4, w, h, h / 2); c.fill();
    c.fillStyle = '#7A4B00'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(name, p.x, p.y + 4 + h / 2 + 0.5);
  }
  drawBall(c) {
    const b = this.ball; if (!b || !this.imgs.ball) return;
    const r = 24;
    c.save(); c.translate(b.x, b.y - b.z - r); c.rotate(b.spin); c.drawImage(this.imgs.ball, -r, -r, r * 2, r * 2); c.restore();
  }
  drawPart(c, p) {
    const u = p.t / p.life;
    if (p.k === 'dust') {
      c.fillStyle = `rgba(255,255,245,${0.55 * (1 - u)})`;
      c.beginPath(); c.arc(p.x, p.y, p.size * (0.6 + u), 0, Math.PI * 2); c.fill();
    } else if (p.k === 'ring') {
      c.strokeStyle = `rgba(255,255,255,${0.7 * (1 - u)})`; c.lineWidth = 2;
      const r = p.size * (0.4 + u);
      c.beginPath(); c.ellipse(p.x, p.y, r, r * 0.3, 0, 0, Math.PI * 2); c.stroke();
    } else if (p.k === 'bubble') {
      c.strokeStyle = `rgba(224,242,254,${0.85 * (1 - u * 0.6)})`; c.lineWidth = 1.8;
      c.fillStyle = `rgba(186,230,253,${0.25 * (1 - u * 0.6)})`;
      c.beginPath(); c.arc(p.x, p.y, p.size, 0, Math.PI * 2); c.fill(); c.stroke();
    } else if (p.k === 'wind') {
      c.strokeStyle = `rgba(255,255,255,${0.85 * (1 - u)})`; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.dir * p.size, p.y); c.stroke();
    } else if (p.k === 'mochi') {
      c.fillStyle = `rgba(255,251,235,${1 - u})`;
      c.beginPath(); c.arc(p.x, p.y, p.size, 0, Math.PI * 2); c.fill();
    } else if (p.k === 'drop') {
      c.fillStyle = `rgba(150,215,255,${0.9 * (1 - u * 0.5)})`;
      c.beginPath(); c.arc(p.x, p.y - p.z, p.size, 0, Math.PI * 2); c.fill();
    } else if (p.k === 'spark') {
      this.star(c, p.x, p.y, p.size * (1 - u * 0.5), `rgba(255,245,190,${1 - u})`);
    } else if (p.k === 'flame') {
      const r = p.size * (1 + u * 1.6);
      const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(255,250,200,${1 - u})`); g.addColorStop(0.4, `rgba(255,170,40,${0.9 * (1 - u)})`); g.addColorStop(1, 'rgba(230,60,20,0)');
      c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.fill();
    } else if (p.k === 'petal') {
      if (!this.imgs.petal) return;
      c.save(); c.globalAlpha = Math.min(1, (1 - u) * 3) * 0.9; c.translate(p.x, p.y); c.rotate(p.rot); c.drawImage(this.imgs.petal, -p.size / 2, -p.size / 2, p.size, p.size); c.restore();
    } else if (p.k === 'flake') {
      c.fillStyle = `rgba(255,255,255,${0.9 * Math.min(1, (1 - u) * 3)})`; c.beginPath(); c.arc(p.x, p.y, p.size, 0, Math.PI * 2); c.fill();
    } else if (p.k === 'z') {
      c.font = `900 ${p.size * (1 + u * 0.5)}px sans-serif`; c.fillStyle = `rgba(200,210,255,${1 - u})`; c.textAlign = 'center'; c.fillText('Z', p.x, p.y);
    } else if (p.k === 'emoji') {
      const im = this.imgs[p.name] || (p.name === 'Red heart' ? this.imgs.heart : null);
      if (!im) return;
      const pop = Math.min(1, p.t / 0.15);
      const sz = p.size * (0.5 + pop * 0.5) * (1 - Math.max(0, u - 0.7));
      c.save(); c.globalAlpha = 1 - Math.max(0, (u - 0.6) / 0.4); c.translate(p.x, p.y); c.rotate(p.rot || 0); c.drawImage(im, -sz / 2, -sz / 2, sz, sz); c.restore();
    }
  }
  star(c, x, y, r, col) {
    c.fillStyle = col; c.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, rr = i % 2 ? r * 0.38 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    c.closePath(); c.fill();
  }
  drawPondGlints(c, t) {
    const p = TERRAIN.pond;
    for (let i = 0; i < 7; i++) {
      const a = i * 2.1, x = p.cx + Math.cos(a) * p.rx * 0.6 * ((i % 3) / 3 + 0.3), y = p.cy + Math.sin(a * 1.7) * p.ry * 0.5;
      const al = Math.max(0, Math.sin(t * 1.8 + i * 1.3));
      this.star(c, x, y, 3 + al * 3, `rgba(255,255,255,${al * 0.9})`);
    }
  }
  drawTrails(c) {
    if (!this.trails.length) return;
    const cols = ['#FF6B6B', '#FFB347', '#FFE66D', '#7BE495', '#6EC6FF', '#B28DFF'];
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (let k = 0; k < cols.length; k++) {
      c.strokeStyle = cols[k]; c.lineWidth = 7;
      c.beginPath();
      this.trails.forEach((tr, i) => { const yy = tr.y + (tr.horn ? 0 : 26) + (k - 2.5) * 6; c.globalAlpha = Math.min(1, tr.life) * 0.88; if (i === 0) c.moveTo(tr.x, yy); else c.lineTo(tr.x, yy); });
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  drawBolts(c) {
    for (const b of this.bolts) {
      c.strokeStyle = `rgba(255,250,190,${b.life / b.dur})`; c.lineWidth = 7; c.shadowColor = '#FFF5A0'; c.shadowBlur = 18;
      c.beginPath(); b.pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke();
      c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke(); c.shadowBlur = 0;
    }
  }
  drawAurora(c, t) {
    if (this.auroraT <= 0) return;
    const a = Math.min(1, this.auroraT / 1.5) * 0.55;
    const cols = ['#5EEAD4', '#A78BFA', '#F0ABFC'];
    cols.forEach((col, i) => {
      const g = c.createLinearGradient(0, 80, 0, 360);
      g.addColorStop(0, hexA(col, 0)); g.addColorStop(0.5, hexA(col, a)); g.addColorStop(1, hexA(col, 0));
      c.fillStyle = g; c.beginPath();
      for (let x = 0; x <= 1024; x += 32) c.lineTo(x, 150 + i * 50 + Math.sin(x * 0.01 + t * 1.2 + i) * 40);
      for (let x = 1024; x >= 0; x -= 32) c.lineTo(x, 260 + i * 50 + Math.sin(x * 0.012 + t + i) * 40);
      c.closePath(); c.fill();
    });
  }
  drawGrass(c, t) {
    const night = this.nightMix;
    const base = this.H + 4;
    for (const b of this.grass) {
      const x = b.x * this.W, h = b.h * (this.phone ? 0.9 : 1.1);
      const sw = Math.sin(t * 1.6 + b.ph + b.x * 4) * 6;
      c.strokeStyle = night > 0.5 ? shade(b.c, -0.45) : b.c; c.lineWidth = b.w; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x, base); c.quadraticCurveTo(x + sw * 0.4, base - h * 0.6, x + sw, base - h); c.stroke();
    }
  }

  // ---------- 상호작용 & 13종 고유 액션 ----------
  hit(cx, cy) {
    // 이글루 안에 있는 북극곰 클릭 시 나오게
    if (this.igloo && this.igloo.insideId) {
      const p = this.toScreen(this.igloo.x, this.igloo.y - 30);
      if (Math.hypot(cx - p.x, cy - p.y) < 60 * this.s) {
        const inside = this.ents.find((x) => x.id === this.igloo.insideId);
        if (inside) return inside;
      }
    }
    const sorted = [...this.ents].sort((a, b) => (b.mode === 'fly' ? b.y + 400 : b.y) - (a.mode === 'fly' ? a.y + 400 : a.y));
    for (const e of sorted) {
      if (e.hiddenInIgloo) continue;
      const k = this.sizeOf(e);
      const anchorY = e.mode === 'fly' || this.biome === 'water' ? 0.5 : e.mode === 'swim' ? 0.66 : 1;
      const ccx = e.x, ccy = e.y - e.z - k.h * (anchorY - 0.5);
      const p = this.toScreen(ccx, ccy);
      if (Math.abs(cx - p.x) < k.w * this.s * 0.42 && Math.abs(cy - p.y) < k.h * this.s * 0.47) return e;
    }
    return null;
  }
  say(e, text, sec = 2.2) {
    const b = e.bubbleEl; if (!b) return;
    b.textContent = text; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); e.bubbleT = sec;
  }
  react(e, kid) {
    if (e.hiddenInIgloo) {
      e.hiddenInIgloo = false;
      if (this.igloo) this.igloo.insideId = null;
      e.act = null; e.x += 70; this.jump(e, 420);
      this.say(e, '까꿍! 나왔어~', 2); sfx('good'); return;
    }
    e.sleep = false;
    const names = kid.profile.name;
    const lines = [...(e.pet.species.lines || []), `${names}, 고마워! 덕분에 전설이 됐어!`, '간지러워~ 히히', '같이 놀자!', `${names} 최고! ❤`, '오늘 숙제 다 했어?'];
    if (this.night) lines.push('음냐… 깼잖아~', '별이 예쁘다…');
    const k = this.sizeOf(e);
    const top = { x: e.x, y: e.y - e.z - (e.mode === 'fly' || this.biome === 'water' ? k.h * 0.5 : k.h * 0.8) };
    const r = Math.random();
    if (e.mode === 'fly') {
      if (r < 0.4) { e.spinV = 10; e.vy -= 140; this.emoji('Sparkles', top.x, top.y, 4); }
      else if (r < 0.7) { e.vy -= 260; e.sqv -= 4; this.emoji('Sparkling heart', top.x, top.y, 5); }
      else { e.sqv += 5; this.emoji('Red heart', top.x, top.y, 6); }
    } else if (e.mode === 'swim') {
      if (r < 0.6) { if (this.biome === 'land') this.leap(e); else e.spinV = 9; this.emoji('Sparkles', top.x, top.y, 3); }
      else { e.sqv += 5; this.emoji('Red heart', top.x, top.y, 5); this.splash(e.x, e.y, 6); }
    } else {
      if (r < 0.35) { this.jump(e, 640); this.emoji('Sparkles', top.x, top.y, 4); }
      else if (r < 0.6) { this.jump(e, 560); e.spinV = 9; this.emoji('Glowing star', top.x, top.y, 3); }
      else if (r < 0.8) { e.act = { type: 'hops', n: 3, t: 0 }; this.emoji('Musical notes', top.x, top.y, 3); }
      else { e.sqv += 6; setTimeout(() => (e.sqv -= 6), 220); this.emoji('Red heart', top.x, top.y, 6); }
    }
    this.say(e, pick(lines));
    sfx(r < 0.5 ? 'good' : 'coin');
  }

  dropSeedsAt(cx, cy) {
    for (let i = 0; i < 6; i++) {
      const p = this.clampTo('walk', cx + rand(-140, 140), cy + rand(-40, 75));
      this.seeds.push({ x: p.x, y: p.y, z: rand(90, 150), vz: rand(40, 120), life: 24, eaten: false });
    }
  }
  throwMeatFor(e) {
    const target = this.clampTo('walk', e.x + (e.x > 640 ? -190 : 190) + rand(-40, 40), rand(660, 840));
    this.meats.push({ x: target.x, y: target.y, z: 220, vx: rand(-30, 30), vy: rand(-15, 15), vz: 140, life: 14, eaten: false });
    sfx('tap');
  }

  runAction(petId, actionId) {
    const e = this.ents.find((x) => x.id === petId);
    if (!e) return;
    if (e.hiddenInIgloo) { e.hiddenInIgloo = false; if (this.igloo) this.igloo.insideId = null; }
    e.sleep = false; e.held = false;
    const k = this.sizeOf(e);
    const top = { x: e.x, y: e.y - e.z - (e.mode === 'fly' || this.biome === 'water' ? k.h * 0.5 : k.h * 0.7) };
    sfx('levelup');

    switch (actionId) {
      // 1. 황금태양룡: 주변 불지르기
      case 'scorch': {
        const c = this.clampTo('fly', 540, 320);
        e.act = { type: 'scorch', t: 0, dur: 2.8, cx: c.x, cy: c.y, a0: Math.atan2(e.y - c.y, e.x - c.x) };
        this.flash = { col: '#FB923C', a: 0.22, life: 1.0, dur: 1.0 };
        this.say(e, '주변을 활활 불태워라~!', 2.4);
        break;
      }
      // 2. 정글의 왕: 하울링 / 고기 던져 잡기
      case 'roar':
        this.shake = 14; this.jump(e, 320); e.sqv += 6;
        for (let i = 0; i < 3; i++) setTimeout(() => this.waves.push({ x: e.x, y: e.y - k.h * 0.65, r: 20, maxR: 260, life: 0.9, maxLife: 0.9, col: '#F59E0B' }), i * 180);
        this.flash = { col: '#FFD24D', a: 0.24, life: 0.8, dur: 0.8 };
        this.say(e, '어흥!!! 정글의 왕이다!', 2.4);
        break;
      case 'throwMeat':
        this.throwMeatFor(e);
        e.act = { type: 'huntMeat', t: 0 };
        this.say(e, '고기다!! 내가 잡을게!', 2);
        break;
      // 3. 불사조: 입에서 불 뿜기
      case 'fireBreath':
        e.act = { type: 'breath', t: 0, dur: 1.8 };
        this.flash = { col: '#FF7A45', a: 0.2, life: 1.2, dur: 1.2 };
        this.say(e, '입에서 불꽃 발사~ 화르륵!', 2.2);
        break;
      // 4. 달빛늑대: 밤에 달에서 하울링 / 낮에 고기 잡아먹기
      case 'moonHowl':
        this.moon = { x: clamp(e.x, 280, 760), y: 205, r: 62, life: 6.5, maxLife: 6.5, kind: 'howl' };
        this.jump(e, 420); e.sqv += 4;
        for (let i = 0; i < 3; i++) setTimeout(() => this.waves.push({ x: e.x, y: e.y - k.h * 0.7, r: 20, maxR: 240, life: 1.1, maxLife: 1.1, col: '#93C5FD' }), i * 220);
        this.flash = { col: '#93C5FD', a: 0.22, life: 1.1, dur: 1.1 };
        this.say(e, this.night ? '아우우우~! 달빛 아래 하울링!' : '달님을 불러서 아우우우~!', 2.5);
        break;
      case 'huntMeat':
        this.throwMeatFor(e);
        e.act = { type: 'huntMeat', t: 0 };
        this.say(e, this.night ? '낮에 더 잘 잡지만 냠냠!' : '낮에는 고기 사냥이다!', 2);
        break;
      // 5. 꽃나비 요정: 주변에 장미 피우기
      case 'bloomRoses': {
        const c = this.clampTo('fly', 540, 340);
        e.act = { type: 'bloomRoses', t: 0, dur: 2.8, cx: c.x, cy: c.y };
        this.say(e, '주변에 장미꽃을 피울게~ 🌹', 2.4);
        break;
      }
      // 6. 하늘독수리: 생명의 나무 씨앗 주워 먹기 / 매섭게 날아다니기
      case 'eatSeeds': {
        if (!this.seeds.filter((s) => !s.eaten).length) {
          const tree = this.ents.find((x) => x.pet.species.id === 'tree');
          const cx = tree ? tree.x : 580, cy = tree ? tree.y : 750;
          this.dropSeedsAt(cx, cy);
          if (tree) { tree.sqv += 4; this.say(tree, '독수리야, 씨앗 받아 먹어!', 2); }
        }
        e.act = { type: 'eatSeeds', t: 0 };
        this.say(e, '생명의 나무 씨앗 주워 먹자!', 2);
        break;
      }
      case 'fierceFlight':
        e.act = { type: 'fierceFlight', t: 0, dur: 3.0 };
        this.shake = 6;
        this.say(e, '슈우웅—! 매섭게 날아볼까!', 2.2);
        break;
      // 7. 무지개 유니콘: 뿔에서 무지개 나오며 날아다니기
      case 'hornRainbow': {
        const p = this.clampTo('fly', 512, 290);
        e.act = { type: 'dash', t: 0, dur: 2.8, cx: p.x, cy: p.y, rx: 240, ry: 110, a0: Math.atan2(e.y - p.y, e.x - p.x), sgn: Math.random() < 0.5 ? 1 : -1, horn: true };
        this.emoji('Sparkles', top.x, top.y, 8, 160);
        this.say(e, '뿔에서 무지개가 쫙~!', 2.4);
        break;
      }
      // 8. 생명의 나무: 별꽃 휘날리기 / 씨앗 떨어뜨리기
      case 'starBlossom':
        for (let i = 0; i < 65; i++) this.spawn({ k: 'petal', x: rand(this.vis.x0, this.vis.x1), y: this.vis.y0 - rand(0, 220), vx: rand(15, 65), vy: rand(45, 105), life: 7, size: rand(12, 20), rot: rand(0, 6), vr: rand(-2, 2), ph: rand(0, 6) });
        for (let i = 0; i < 24; i++) this.spawn({ k: 'spark', x: e.x + rand(-180, 180), y: e.y - rand(60, 220), vx: rand(-30, 30), vy: rand(-20, 40), life: 2.4, size: rand(5, 9) });
        e.sqv += 5;
        this.say(e, '별꽃이 휘날려요~ ✨🌸', 2.4);
        break;
      case 'dropSeeds': {
        e.sqv += 5;
        this.dropSeedsAt(e.x, e.y);
        this.say(e, '씨앗 톡톡! 맛있게 주워 먹어~', 2.4);
        // 하늘독수리(낮) 또는 지혜의 부엉이(밤)가 있으면 자동으로 씨앗 먹으러 출동!
        const eater = this.ents.find((x) => !x.act && !x.held && x.pet.species.id === (this.night ? 'owl' : 'eagle'))
          || this.ents.find((x) => !x.act && !x.held && (x.pet.species.id === 'eagle' || x.pet.species.id === 'owl'));
        if (eater) {
          setTimeout(() => {
            if (!eater.act && this.seeds.some((s) => !s.eaten)) {
              eater.act = { type: 'eatSeeds', t: 0 };
              this.say(eater, '우와! 생명의 나무 씨앗이다!', 2);
            }
          }, 700);
        }
        break;
      }
      // 9. 달토끼: 달에 가서 떡 찧기 / 낮에 깡총 뛰기
      case 'moonMochi': {
        const mx = clamp(e.x, 300, 740), my = 220;
        this.moon = { x: mx, y: my, r: 78, life: 6.5, maxLife: 6.5, kind: 'mochi' };
        e.act = { type: 'moonMochi', t: 0, dur: 6.0, sx: e.x, sy: e.y, mx, my, noGravity: true };
        this.say(e, '달에 가서 쿵덕쿵덕 떡 찧기~!', 2.6);
        break;
      }
      case 'dayHop':
        e.act = { type: 'hops', n: 5, t: 0, v: 560, move: true };
        this.emoji('Musical notes', top.x, top.y, 4, 100);
        this.say(e, '낮에는 깡총깡총 뛰기만 할래!', 2.2);
        break;
      // 10. 지혜의 부엉이: 낮에 책 읽기 / 밤에 씨앗 먹기 / 날아다니며 훈수두기
      case 'readBook': {
        const p = this.clampTo('fly', e.x, 380);
        e.act = { type: 'readBook', t: 0, dur: 5.5, tx: p.x, ty: p.y };
        this.say(e, '낮에는 조용히 책 읽는 시간~ 📖', 2.6);
        break;
      }
      case 'owlEatSeeds': {
        if (!this.seeds.filter((s) => !s.eaten).length) {
          const tree = this.ents.find((x) => x.pet.species.id === 'tree');
          this.dropSeedsAt(tree ? tree.x : 580, tree ? tree.y : 750);
        }
        e.act = { type: 'eatSeeds', t: 0 };
        this.say(e, '부엉~ 생명의 나무 씨앗 먹으러 가자!', 2.2);
        break;
      }
      case 'backseat': {
        const others = this.ents.filter((x) => x.id !== e.id);
        if (!others.length) {
          this.say(e, '음~ 친구가 오면 훈수 둬야지!', 2.2);
          e.spinV = 8;
        } else {
          e.act = { type: 'backseat', t: 0, targets: others.slice(0, 4), idx: 0, hold: 0, said: false };
          this.say(e, '어디 보자~ 한 수 알려주지!', 2);
        }
        break;
      }
      // 11. 북극 탐험대: 주변 북극 만들기 / 이글루 만들기
      case 'arcticZone':
        this.arctic = { x: e.x, y: e.y + 8, r: 220, life: 11, maxLife: 11 };
        this.auroraT = 7;
        for (let i = 0; i < 60; i++) this.spawn({ k: 'flake', x: rand(this.vis.x0, this.vis.x1), y: this.vis.y0 - rand(0, 220), vx: rand(-15, 25), vy: rand(45, 85), life: 7, size: rand(2.5, 5.5), ph: rand(0, 6) });
        this.flash = { col: '#BAE6FD', a: 0.25, life: 1.0, dur: 1.0 };
        this.say(e, '주변을 시원한 북극으로~! ❄️', 2.4);
        break;
      case 'buildIgloo': {
        const ip = this.clampTo('walk', e.x + (e.x > 640 ? -110 : 110), e.y);
        this.igloo = { x: ip.x, y: ip.y, life: 14, maxLife: 14, buildT: 0.1, insideId: null };
        e.act = { type: 'buildIgloo', t: 0, dur: 7.5 };
        this.say(e, '이글루 뚝딱! 안에 들어갈 수 있어!', 2.4);
        break;
      }
      // 12. 바다 수호자: 플랑크톤 먹이 주기 / 물 숨쉬며 뿜기
      case 'plankton': {
        const w = TERRAIN.water;
        for (let i = 0; i < 16; i++) {
          this.planktons.push({ x: rand(Math.max(w.x0, this.vis.x0 + 80), Math.min(w.x1, this.vis.x1 - 80)), y: rand(Math.max(w.y0 + 30, this.vis.y0 + 110), Math.min(w.y1 - 30, this.vis.y1 - 60)), life: 16, ph: rand(0, 6.28), eaten: false });
        }
        e.act = { type: 'eatPlankton', t: 0 };
        this.say(e, '플랑크톤이다! 맛있게 먹을게~', 2.4);
        break;
      }
      case 'waterSpout':
        e.act = { type: 'waterSpout', t: 0, dur: 3.0 };
        this.say(e, '후—! 물 숨쉬며 시원하게 뿜기!', 2.4);
        break;
      // 13. 심해 크라켄: 물고리 타고 다니기 / 보물 지키고 좋아하기
      case 'waterRing': {
        const c = this.clampTo('swim', 512, 480);
        e.act = { type: 'waterRing', t: 0, dur: 3.4, cx: c.x, cy: c.y };
        this.say(e, '물고리 ◎ 타고 슝슝~!', 2.4);
        break;
      }
      case 'treasure': {
        const tx = clamp(e.x, 280, 740), ty = Math.min(820, this.vis.y1 - 40);
        this.treasure = { x: tx, y: ty, life: 12, maxLife: 12 };
        e.act = { type: 'guardTreasure', t: 0, dur: 5.5 };
        this.say(e, '내 보물! 아무도 못 건드려~ ❤', 2.6);
        break;
      }
      default:
        this.skill(e, { profile: { name: '' } });
    }
  }

  skill(e, kid) {
    // 3번 연속 탭 시 해당 펫의 첫 번째 고유 액션 실행!
    const acts = PET_ACTIONS[e.pet.species.id];
    if (acts && acts.length) {
      this.runAction(e.id, acts[0].id);
      this.opts.onSkill && this.opts.onSkill(e.pet.species.legend);
      return;
    }
    this.emoji('Sparkles', e.x, e.y - 60, 10, 200);
  }
  callTo(x, y) {
    this.markers.push({ x, y, life: 0.7 });
    for (const e of this.ents) {
      if (e.held || e.hiddenInIgloo) continue;
      e.act = null; e.sleep = false;
      if (e.mode === 'fly') { const p = this.clampTo('fly', x + rand(-80, 80), y - 220); e.tx = p.x; e.ty = p.y; e.state = 'go'; e.speedMul = 1.8; }
      else if (e.mode === 'swim') { const p = this.clampTo('swim', x + rand(-50, 50), y + rand(-30, 30)); e.tx = p.x; e.ty = p.y; e.state = 'go'; e.speedMul = 2.2; }
      else { const p = this.clampTo('walk', x + rand(-50, 50), y + rand(-25, 25)); e.tx = p.x; e.ty = p.y; e.state = 'go'; e.speedMul = 1.9; }
      if (Math.random() < 0.6) this.say(e, pick(['!', '가요~!', '부르셨어요?', '나 여기!']), 1.2);
    }
    sfx('tap');
  }
  gather() {
    const n = this.ents.length;
    this.ents.forEach((e, i) => {
      if (e.hiddenInIgloo) { e.hiddenInIgloo = false; if (this.igloo) this.igloo.insideId = null; }
      e.act = null; e.sleep = false;
      const x = 512 + (i - (n - 1) / 2) * (this.biome === 'water' ? 180 : 120);
      if (e.mode === 'fly') { const p = this.clampTo('fly', x, 380); e.tx = p.x; e.ty = p.y; }
      else if (e.mode === 'swim') { const p = this.clampTo('swim', this.biome === 'water' ? x : 250, this.biome === 'water' ? 500 : 770); e.tx = p.x; e.ty = p.y; }
      else { const p = this.clampTo('walk', x, 760); e.tx = p.x; e.ty = p.y; }
      e.state = 'go'; e.speedMul = 2.2;
    });
    setTimeout(() => {
      this.ents.forEach((e, i) => setTimeout(() => {
        e.dir = 1;
        if (e.mode === 'fly') { e.spinV = 10; e.vy -= 200; }
        else if (e.mode === 'swim') { if (this.biome === 'land') this.leap(e); else e.spinV = 9; }
        else this.jump(e, 620);
        this.say(e, pick(['와아!', '모였다!', '짠!', '야호!']), 1.6);
        const k = this.sizeOf(e); this.emoji('Party popper', e.x, e.y - e.z - k.h * 0.8, 2);
      }, i * 160));
      sfx('levelup');
      celebrate(0.8);
    }, 1800);
  }
  throwBall() {
    const bb = this.ballBounds();
    const sx = (bb.x0 + bb.x1) / 2, sy = bb.y1;
    this.ball = { x: sx, y: sy, z: 80, vx: rand(-160, 160), vy: rand(-220, -140), vz: this.biome === 'water' ? 320 : 700, spin: 0, cool: 0, kicks: 0, life: 30 };
    sfx('tap');
    const talker = this.ents.find((e) => !e.held);
    if (talker) this.say(talker, '같이 차자! 공을 톡 치거나 밀어 봐!', 2.4);
  }
  hitBall(cx, cy) {
    const b = this.ball; if (!b) return false;
    const p = this.toScreen(b.x, b.y - b.z - 24);
    return Math.hypot(cx - p.x, cy - p.y) < Math.max(40, 24 * this.s * 1.8);
  }
  kickBall(cx, cy, sdx = 0, sdy = 0) {
    const b = this.ball; if (!b) return;
    const p = this.toScreen(b.x, b.y - b.z - 24);
    const len = Math.hypot(sdx, sdy);
    let vx, vy;
    if (len > 14) { vx = sdx / this.s * 5; vy = sdy / this.s * 3; }
    else { const ax = p.x - cx, ay = p.y - cy, n = Math.hypot(ax, ay) || 1; vx = (ax / n) * rand(260, 380) + rand(-60, 60); vy = (ay / n) * rand(60, 140); }
    b.vx = clamp(vx, -680, 680); b.vy = clamp(vy, -320, 320); b.vz = rand(440, 620) + Math.min(260, len * 2);
    b.cool = 0.15; b.life = Math.max(b.life, 14);
    this.spawn({ k: 'ring', x: b.x, y: b.y, life: 0.6, size: 26 });
    this.emoji('Sparkles', b.x, b.y - b.z - 30, 2, 80);
    sfx('good');
    const fan = pick(this.ents.filter((e) => !e.held));
    if (fan && Math.random() < 0.5) this.say(fan, pick(['나이스 슛!', '내 쪽으로 차 줘!', '우와 잘 찬다!', '패스~!']), 1.2);
  }
}

function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function hexA(hex, a) { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }
function shade(hex, f) { const h = hex.replace('#', ''); const n = parseInt(h, 16); const m = (v) => Math.round(clamp(v * (1 + f), 0, 255)); return `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`; }

// ---------------------------------------------------------------- 화면
function PetWorldInner({ kid, onBack }) {
  const pets = M.petsOf(kid);
  const allLegends = pets.filter((p) => p.xp >= MAX_PET_XP && SPRITES[p.species.id]);
  const landLegends = allLegends.filter((p) => (SPRITES[p.species.id].habitat || 'land') === 'land');
  const waterLegends = allLegends.filter((p) => SPRITES[p.species.id].habitat === 'water');

  const [biome, setBiome] = useState(() => (landLegends.length === 0 && waterLegends.length > 0 ? 'water' : 'land'));
  const legends = biome === 'water' ? waterLegends : landLegends;
  const key = biome + ':' + legends.map((p) => p.id).join('|');

  const canvasRef = useRef(null);
  const ovRef = useRef(null);
  const eng = useRef(null);
  const [night, setNight] = useState(isNightNow());
  const [selId, setSelId] = useState(legends[0]?.id || null);
  const [hint, setHint] = useState(true);
  const [loading, setLoading] = useState(true);
  const [ballOn, setBallOn] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const sel = legends.find((p) => p.id === selId) || legends[0] || null;
  const kidRef = useRef(kid); kidRef.current = kid;

  useEffect(() => {
    setSelId(legends[0]?.id || null);
    setBallOn(false);
    setMenuOpen(false);
    setLoading(legends.length > 0);
  }, [biome]);

  useEffect(() => {
    const cv = canvasRef.current, ov = ovRef.current;
    if (!cv) return;
    const en = new WorldEngine(cv, ov, { night, biome, onBallEnd: () => setBallOn(false) });
    eng.current = en;
    window.__pw = en;
    en.load(legends).then(() => { if (!en.dead) { setLoading(false); en.ents.forEach((e) => (e.selected = e.id === (sel && sel.id))); } });
    let last = performance.now(), raf = 0;
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; if (document.visibilityState === 'visible') en.step(dt); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    let ro = null;
    const onResize = () => en.resize();
    try { ro = new ResizeObserver(onResize); ro.observe(cv); } catch (_) { window.addEventListener('resize', onResize); }
    return () => { cancelAnimationFrame(raf); en.destroy(); if (ro) ro.disconnect(); else window.removeEventListener('resize', onResize); };
  }, [key]);
  useEffect(() => { if (eng.current) eng.current.night = night; }, [night]);
  useEffect(() => { if (eng.current) eng.current.ents.forEach((e) => (e.selected = e.id === (sel && sel.id))); }, [sel && sel.id]);

  // 포인터: 탭 / 들어 올리기 / 빈 곳 탭
  const drag = useRef(null);
  function local(ev) { const r = canvasRef.current.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
  function onDown(ev) {
    const en = eng.current; if (!en || !en.ready) return;
    if (menuOpen) setMenuOpen(false);
    const p = local(ev);
    if (en.ball && en.hitBall(p.x, p.y)) {
      drag.current = { ball: true, sx: p.x, sy: p.y, t: performance.now() };
      try { canvasRef.current.setPointerCapture(ev.pointerId); } catch (_) {}
      return;
    }
    const e = en.hit(p.x, p.y);
    drag.current = { e, sx: p.x, sy: p.y, moved: false, t: performance.now() };
    try { canvasRef.current.setPointerCapture(ev.pointerId); } catch (_) {}
  }
  function onMove(ev) {
    const d = drag.current, en = eng.current; if (!d || !d.e || !en) return;
    const p = local(ev);
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) > 9) {
      if (d.e.hiddenInIgloo) return;
      d.e.heldDepth = en.depth(d.e) * 1.08;
      d.moved = true; d.e.held = true; d.e.act = null; d.e.sleep = false; d.e.z = 0; d.e.vz = 0; d.e.state = 'idle';
      en.say(d.e, pick(['우와 날아간다~', '어디 가요?', '높다 높다!', '히히 간지러워']), 1.4); sfx('tap'); vibrate(10);
      setHint(false);
    }
    if (d.moved) { const w = en.toWorld(p.x, p.y); const k = en.sizeOf(d.e); d.e.hx = w.x; d.e.hy = w.y + (d.e.mode === 'fly' || en.biome === 'water' ? 0 : k.h * 0.45); }
  }
  function onUp(ev) {
    const d = drag.current, en = eng.current; drag.current = null;
    if (!d || !en) return;
    const p = local(ev);
    if (d.ball) { en.kickBall(d.sx, d.sy, p.x - d.sx, p.y - d.sy); vibrate(15); setHint(false); return; }
    if (d.e) {
      const e = d.e;
      if (!d.moved) {
        setSelId(e.id); setHint(false); vibrate(12);
        const now = Date.now();
        e.taps = [...e.taps.filter((x) => now - x < 1300), now];
        if (e.taps.length >= 3) { e.taps = []; en.skill(e, kidRef.current); } else en.react(e, kidRef.current);
        return;
      }
      e.held = false;
      if (e.mode === 'fly' || en.biome === 'water') {
        const q = en.clampTo(e.mode === 'fly' ? 'fly' : 'swim', e.x, e.y);
        e.tx = q.x; e.ty = q.y; e.state = 'go'; e.vx = 0; e.vy = 0; e.sqv -= 3; return;
      }
      const q = en.clampTo(e.mode === 'swim' ? 'swim' : 'walk', e.x, Math.max(e.y, TERRAIN.ground.y0 + 20));
      const height = Math.max(0, q.y - e.y);
      e.x = q.x; e.y = q.y; e.z = height; e.vz = 0; e.rot = 0; e.state = 'idle'; e.timer = 1.2; e.tx = q.x; e.ty = q.y;
      return;
    }
    if (!d.moved) { setHint(false); const w = en.toWorld(p.x, p.y); en.callTo(w.x, w.y); }
  }

  function triggerAction(actionId) {
    if (!sel || !eng.current) return;
    eng.current.runAction(sel.id, actionId);
    setMenuOpen(false);
    setHint(false);
    vibrate(14);
  }

  const selActions = sel ? (PET_ACTIONS[sel.species.id] || []) : [];
  const legendDay = sel && sel.legendAt ? shortDate(dateKey(new Date(sel.legendAt))) : '';
  const days = sel ? Math.max(1, Math.round((Date.now() - (sel.adoptedAt || Date.now())) / 86400000)) : 0;

  return html`<div class=${'pw fade-in' + (biome === 'water' ? ' pw-water' : '')}>
    <canvas class="pw-canvas" ref=${canvasRef} onPointerDown=${onDown} onPointerMove=${onMove} onPointerUp=${onUp} onPointerCancel=${onUp}></canvas>
    <div class="pw-ov" ref=${ovRef}></div>
    ${loading && legends.length > 0 && html`<div class="pw-loading">펫들이 놀러 오는 중…</div>`}
    ${legends.length === 0 && html`<div class="pw-empty">
      <img src=${E(biome === 'water' ? 'Whale' : 'Egg')} alt="" />
      <b>${biome === 'water' ? '아직 바다 전설 펫이 없어요' : '아직 육지 전설 펫이 없어요'}</b>
      <span>${biome === 'water' ? '바다 수호자·심해 크라켄을 전설까지 키우면 여기서 헤엄쳐요!' : '펫을 전설까지 키우면 여기 펫 월드에서 함께 살아요!'}</span>
    </div>`}
    ${hint && legends.length > 0 && !loading && html`<div class="pw-hint">펫을 누르거나 아래 ✨액션 메뉴에서 펫별 행동을 시켜 보세요!</div>`}

    <div class="pw-top">
      <button class="btn sm pw-glass" onClick=${onBack}><${Icon} name="chevron-left" size=${16} />내 펫</button>
      <div class="pw-title pw-glass"><b>${kid.profile.name}의 펫 월드</b><span>${biome === 'water' ? `Water ${waterLegends.length}` : `Land ${landLegends.length}`} · 총 ${allLegends.length}마리</span></div>
      <div class="pw-biome pw-glass">
        <button class=${biome === 'land' ? 'on' : ''} onClick=${() => { setBiome('land'); sfx('tap'); }}>🌿 Land</button>
        <button class=${biome === 'water' ? 'on' : ''} onClick=${() => { setBiome('water'); sfx('tap'); }}>🌊 Water</button>
      </div>
      <span class="grow"></span>
      <button class="pw-daynight pw-glass" aria-label="낮/밤 바꾸기" onClick=${() => { setNight(!night); sfx('tap'); }}><img src=${E(night ? 'Sun' : 'Crescent moon')} alt="" /></button>
    </div>

    ${legends.length > 0 && menuOpen && html`<div class="pw-drawer pw-glass fade-in">
      <div class="pw-pet-chips">
        ${legends.map((p) => html`<button key=${p.id} class=${'pw-pet-chip' + (sel && sel.id === p.id ? ' on' : '')} onClick=${() => { setSelId(p.id); sfx('tap'); }}>
          <span class="pw-chip-ava" style=${`background-image:url(assets/world/${p.species.id}.webp)`}></span>
          <span>${p.name || p.species.legend}</span>
        </button>`)}
      </div>
      <div class="pw-act-list">
        ${selActions.map((a) => html`<button key=${a.id} class="pw-act-btn" onClick=${() => triggerAction(a.id)}>
          <img src=${E(a.emo)} width="22" height="22" alt="" />
          <span>${a.label}</span>
        </button>`)}
      </div>
    </div>`}

    ${legends.length > 0 && html`<div class="pw-bottom">
      ${sel && html`<button class="pw-info pw-glass" onClick=${() => { setMenuOpen(!menuOpen); sfx('tap'); }} title="눌러서 액션 선택">
        <span class="pw-ava" style=${`background-image:url(assets/world/${sel.species.id}.webp);aspect-ratio:${SPRITES[sel.species.id].fw}/${SPRITES[sel.species.id].fh}`}></span>
        <div class="grow" style="min-width:0;text-align:left"><b>${sel.name || sel.species.legend}</b><div class="tiny">${sel.species.legend} · ${legendDay ? `전설 ${legendDay}` : `${days}일째`}</div></div>
      </button>`}
      <div class="pw-actions">
        <button class=${'btn sm pw-glass pw-act-toggle' + (menuOpen ? ' on' : '')} onClick=${() => { setMenuOpen(!menuOpen); setHint(false); sfx('tap'); }}>
          <img src=${E('Sparkles')} width="20" height="20" alt="" />액션<${Icon} name=${menuOpen ? 'chevron-down' : 'chevron-up'} size=${15} />
        </button>
        <button class="btn sm pw-glass" disabled=${ballOn} onClick=${() => { eng.current && eng.current.throwBall(); setBallOn(true); setMenuOpen(false); setHint(false); }}><img src=${E('Soccer ball')} width="20" height="20" alt="" />공 놀이</button>
        <button class="btn sm pw-glass" onClick=${() => { eng.current && eng.current.gather(); setMenuOpen(false); setHint(false); }}><img src=${E('Party popper')} width="20" height="20" alt="" />모두 모여!</button>
      </div>
    </div>`}
  </div>`;
}


// ---------------------------------------------------------------- 하루 이용 시간 제한
// 저장: kids/{아이}/limits/worldMin (분, 기본 15) · kids/{아이}/worldUsage/{날짜} = { sec, bonusMin }
export const WORLD_DEFAULT_MIN = 15;
export function worldLimitMin(kid) {
  const v = kid && kid.limits ? kid.limits.worldMin : undefined;
  if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) return Math.max(0, Number(v));
  const s = (db.getState().settings || {}).worldLimitMin;
  return Number.isFinite(Number(s)) && s !== null && s !== '' ? Number(s) : WORLD_DEFAULT_MIN;
}
export function worldUsage(kid, day = dateKey(new Date())) {
  const u = ((kid && kid.worldUsage) || {})[day] || {};
  const used = Math.max(0, Number(u.sec) || 0);
  const limit = (worldLimitMin(kid) + (Number(u.bonusMin) || 0)) * 60;
  return { used, limit, left: Math.max(0, limit - used), bonusMin: Number(u.bonusMin) || 0 };
}
const fmtLeft = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PetWorld({ kid, onBack }) {
  const day = dateKey(new Date());
  const base = useRef(null);
  const elapsed = useRef(0);
  const [, setTick] = useState(0);
  const warned = useRef(false);
  const u = worldUsage(kid, day);
  if (base.current === null) base.current = u.used;
  const used = Math.max(u.used, base.current + elapsed.current);
  const left = Math.max(0, u.limit - used);
  const gate = M.mathGate(kid);
  const locked = left <= 0 || gate.locked;

  function flush() {
    const total = Math.max(worldUsage(M.getKid(kid.id) || kid, day).used, base.current + elapsed.current);
    db.set(`kids/${kid.id}/worldUsage/${day}/sec`, Math.round(total));
  }
  useEffect(() => {
    if (locked) return;
    let last = Date.now();
    let sinceFlush = 0;
    const t = setInterval(() => {
      const nowMs = Date.now();
      const dt = Math.min(5, Math.max(0, (nowMs - last) / 1000));
      last = nowMs;
      if (document.visibilityState !== 'visible') return;
      elapsed.current += dt; sinceFlush += dt;
      const now = worldUsage(M.getKid(kid.id) || kid, day);
      const l = now.limit - Math.max(now.used, base.current + elapsed.current);
      if (l <= 60 && l > 0 && !warned.current) { warned.current = true; toast('펫 월드 시간이 1분 남았어요!', 'Alarm clock'); }
      if (sinceFlush >= 5 || l <= 0) { sinceFlush = 0; flush(); }
      setTick((x) => x + 1);
    }, 1000);
    const onHide = () => { if (document.visibilityState !== 'visible') flush(); else last = Date.now(); };
    const onPageHide = () => flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onPageHide); if (elapsed.current > 0) flush(); };
  }, [locked]);

  if (gate.locked) {
    return html`<div class="pw fade-in" style="display:grid;place-items:center;background:linear-gradient(160deg,#1E3A8A,#0EA5E9)">
      <div style="text-align:center;color:#fff;padding:24px;max-width:440px">
        <img src=${E('Locked')} width="96" height="96" alt="" />
        <h2 style="font-size:24px;font-weight:900;margin-top:10px">수학·구몬 먼저 끝내고 놀러 와요!</h2>
        <p style="opacity:.9;margin-top:8px">이번 주 수학·구몬 숙제 ${gate.left.length}개가 남았어요${gate.overdue.length ? ` (밀린 것 ${gate.overdue.length}개)` : ''}.</p>
        <p style="opacity:.8;font-size:14px;margin-top:4px">${gate.left.map((t) => M.gateLabel(t)).slice(0, 4).join(' · ')}${gate.left.length > 4 ? ' 외' : ''}</p>
        <p style="opacity:.7;font-size:13px;margin-top:4px">미션 탭에서 밀린 날짜를 눌러 따라잡을 수 있어요.</p>
        <button class="btn gold lg" style="margin-top:16px" onClick=${onBack}>내 펫으로 돌아가기</button>
      </div>
    </div>`;
  }
  if (locked) {
    return html`<div class="pw fade-in" style="display:grid;place-items:center;background:linear-gradient(160deg,#1E1B4B,#4C1D95)">
      <div style="text-align:center;color:#fff;padding:24px;max-width:420px">
        <img src=${E('Crescent moon')} width="96" height="96" alt="" />
        <h2 style="font-size:24px;font-weight:900;margin-top:10px">오늘 펫 월드 시간을 다 썼어요</h2>
        <p style="opacity:.85;margin-top:8px">펫들은 이제 쉬는 시간이에요. 하루 ${Math.round(u.limit / 60)}분 · 내일 다시 놀러 와요!</p>
        <p style="opacity:.7;font-size:13px;margin-top:4px">더 놀고 싶으면 부모님께 시간을 부탁해 보세요.</p>
        <button class="btn gold lg" style="margin-top:16px" onClick=${onBack}>내 펫으로 돌아가기</button>
      </div>
    </div>`;
  }
  return html`<div style="position:relative;height:100%">
    <${PetWorldInner} kid=${kid} onBack=${onBack} />
    <div class="pw-glass" style=${`position:absolute;left:50%;transform:translateX(-50%);top:${window.innerWidth < 640 ? 62 : 14}px;z-index:6;display:flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-weight:800;font-size:14px;${left <= 60 ? 'color:#E11D48' : 'color:#171A2C'}`}>
      <img src=${E('Alarm clock')} width="20" height="20" alt="" />남은 시간 ${fmtLeft(left)}
    </div>
  </div>`;
}
