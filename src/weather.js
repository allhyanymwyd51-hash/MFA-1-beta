import * as THREE from 'three';
import { clamp, lerp, damp } from './utils.js';

export const WEATHER_TYPES = {
  clear:  { name: 'صافٍ',        fogMul: 1.0,  sunMul: 1.0,  hemiMul: 1.0,  rain: 0,    wind: 0.15, lightning: 0    },
  clouds: { name: 'غائم جزئياً', fogMul: 1.12, sunMul: 0.8,  hemiMul: 0.96, rain: 0,    wind: 0.35, lightning: 0    },
  fog:    { name: 'ضباب ساحلي',  fogMul: 2.4,  sunMul: 0.66, hemiMul: 0.92, rain: 0,    wind: 0.12, lightning: 0    },
  rain:   { name: 'مطر',         fogMul: 1.5,  sunMul: 0.62, hemiMul: 0.85, rain: 0.75, wind: 0.55, lightning: 0.08 },
  storm:  { name: 'عاصفة رعدية', fogMul: 1.8,  sunMul: 0.44, hemiMul: 0.75, rain: 1.0,  wind: 1.0,  lightning: 0.35 },
};
export const WEATHER_ORDER = ['clear', 'clouds', 'fog', 'rain', 'storm'];
const WEATHER_WEIGHTS = { clear: 28, clouds: 20, fog: 16, rain: 20, storm: 16 };

const RAIN_BOX = 88;
const RAIN_TOP = 44;

export class Weather {
  constructor(scene, sky, audio, world, opts = {}) {
    this.scene = scene; this.sky = sky; this.audio = audio; this.world = world;
    this.type = 'clear';
    this.curName = WEATHER_TYPES.clear.name;
    this.cur = { ...WEATHER_TYPES.clear };
    this.autoTimer = 140 + Math.random() * 120;
    this.wetness = 0;
    this.flash = 0;
    this.boltTimer = 7 + Math.random() * 10;
    this.onChange = null;

    // Rain streaks — two vertices per drop, positioned around the camera
    const N = this.dropCount = opts.drops ?? 1300;
    this.dropX = new Float32Array(N);
    this.dropY = new Float32Array(N);
    this.dropZ = new Float32Array(N);
    this.dropV = new Float32Array(N);
    const positions = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      this._place(i, Math.random() * RAIN_TOP);
    }
    this.rainAttr = new THREE.BufferAttribute(positions, 3);
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', this.rainAttr);
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xa9c6ea, transparent: true, opacity: 0, depthWrite: false,
    });
    this.rain = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
  }

  _place(i, y = RAIN_TOP) {
    this.dropX[i] = (Math.random() - 0.5) * RAIN_BOX;
    this.dropZ[i] = (Math.random() - 0.5) * RAIN_BOX;
    this.dropY[i] = y;
    this.dropV[i] = 25 + Math.random() * 17;
  }

  set(type, silent = false) {
    if (!WEATHER_TYPES[type]) return;
    this.type = type;
    this.autoTimer = 140 + Math.random() * 120;
    if (!silent && this.onChange) this.onChange(WEATHER_TYPES[type].name, type);
  }

  cycle() {
    const i = WEATHER_ORDER.indexOf(this.type);
    this.set(WEATHER_ORDER[(i + 1) % WEATHER_ORDER.length]);
  }

  _roll() {
    let total = 0;
    for (const k of WEATHER_ORDER) total += WEATHER_WEIGHTS[k];
    let r = Math.random() * total;
    for (const k of WEATHER_ORDER) {
      r -= WEATHER_WEIGHTS[k];
      if (r <= 0) { this.set(k); return; }
    }
    this.set('clear');
  }

  /** Smooth-lerps environment factors, updates rain + timers. Call BEFORE sky.update(). */
  update(dt, focus) {
    const t = WEATHER_TYPES[this.type];
    this.curName = t.name;
    const k = Math.min(1, dt * 0.55);
    this.cur.fogMul = lerp(this.cur.fogMul, t.fogMul, k);
    this.cur.sunMul = lerp(this.cur.sunMul, t.sunMul, k);
    this.cur.hemiMul = lerp(this.cur.hemiMul, t.hemiMul, k);
    this.cur.rain = lerp(this.cur.rain, t.rain, k);
    this.cur.wind = lerp(this.cur.wind, t.wind, k);
    this.cur.lightning = lerp(this.cur.lightning, t.lightning, k);

    if (this.sky) {
      this.sky.dim = this.cur.sunMul;
      this.sky.hemiDim = this.cur.hemiMul;
      this.sky.fogMul = this.cur.fogMul;
    }
    if (this.world?.setWet) {
      this.wetness = damp(this.wetness, t.rain > 0.3 ? 1 : 0, 1.4, dt);
      this.world.setWet(clamp(this.wetness, 0, 1));
    }
    if (this.audio?.setRain) this.audio.setRain(this.cur.rain);

    // Lightning scheduling
    if (this.cur.lightning > 0.01) {
      this.boltTimer -= dt * (0.4 + this.cur.lightning * 2.2);
      if (this.boltTimer <= 0) {
        this.boltTimer = 3.5 + Math.random() * 11;
        this.flash = 0.85 + Math.random() * 0.3;
        if (this.audio?.thunder) {
          setTimeout(() => this.audio.thunder(), 220 + Math.random() * 900);
        }
      }
    }
    this.flash = Math.max(0, this.flash - dt * 3.1);

    // Auto weather roll
    this.autoTimer -= dt;
    if (this.autoTimer <= 0) this._roll();

    // Rain particles
    const n = this.dropCount;
    const visible = this.cur.rain > 0.02;
    this.rain.visible = visible;
    if (!visible) return;

    this.rainMat.opacity = 0.35 * this.cur.rain;
    const pos = this.rainAttr.array;
    const fall = 1 + this.cur.rain * 0.95;
    const drift = this.cur.wind * 10;
    for (let i = 0; i < n; i++) {
      this.dropY[i] -= this.dropV[i] * fall * dt;
      this.dropX[i] += drift * dt;
      if (this.dropY[i] < 0) this._place(i, RAIN_TOP * (0.72 + Math.random() * 0.28));
      if (this.dropX[i] > RAIN_BOX / 2) this.dropX[i] -= RAIN_BOX;
      const j = i * 6;
      const tail = Math.min(this.dropY[i], this.dropV[i] * fall * 0.05);
      pos[j] = this.dropX[i];
      pos[j + 1] = this.dropY[i];
      pos[j + 2] = this.dropZ[i];
      pos[j + 3] = this.dropX[i] + drift * 0.045;
      pos[j + 4] = this.dropY[i] + tail;
      pos[j + 5] = this.dropZ[i];
    }
    this.rainAttr.needsUpdate = true;
    const fx = focus?.x ?? 0, fz = focus?.z ?? 0;
    this.rain.position.set(Math.round(fx / 12) * 12, 0, Math.round(fz / 12) * 12);
  }

  /** Call AFTER sky.update() — brightens exposure + ambient for the lightning bolt. */
  applyFlash() {
    if (this.flash <= 0.001 || !this.sky) return;
    if (this.sky.renderer) this.sky.renderer.toneMappingExposure += this.flash * 1.9;
    if (this.sky.hemi) this.sky.hemi.intensity += this.flash * 2.6;
  }
}
