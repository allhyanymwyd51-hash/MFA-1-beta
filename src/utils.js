import * as THREE from 'three';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleTo(from, to) {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** Deterministic hash for procedural variation */
export function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Box collider in XZ space with height */
export class BoxCollider {
  constructor(x, z, w, d, h = 20, tag = 'building') {
    this.minX = x - w / 2;
    this.maxX = x + w / 2;
    this.minZ = z - d / 2;
    this.maxZ = z + d / 2;
    this.x = x; this.z = z; this.w = w; this.d = d; this.h = h; this.tag = tag;
  }
  contains(px, pz, pad = 0) {
    return px > this.minX - pad && px < this.maxX + pad && pz > this.minZ - pad && pz < this.maxZ + pad;
  }
}

/** Resolve a circle (x,z,r) against a set of box colliders; returns push vector and hit flag */
export function resolveCollisions(x, z, r, colliders) {
  let hit = false, nx = 0, nz = 0, depth = 0, collider = null;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (x + r < b.minX || x - r > b.maxX || z + r < b.minZ || z - r > b.maxZ) continue;
    const cx = clamp(x, b.minX, b.maxX);
    const cz = clamp(z, b.minZ, b.maxZ);
    let dx = x - cx, dz = z - cz;
    let dist = Math.hypot(dx, dz);
    if (dist >= r) continue;
    if (dist < 1e-5) {
      // center inside box: push out along nearest face
      const dl = x - b.minX, dr = b.maxX - x, dt = z - b.minZ, db = b.maxZ - z;
      const m = Math.min(dl, dr, dt, db);
      if (m === dl) { dx = -1; dz = 0; depth = dl + r; }
      else if (m === dr) { dx = 1; dz = 0; depth = dr + r; }
      else if (m === dt) { dx = 0; dz = -1; depth = dt + r; }
      else { dx = 0; dz = 1; depth = db + r; }
    } else {
      dx /= dist; dz /= dist; depth = r - dist;
    }
    // accumulate strongest push
    if (depth > 0) {
      hit = true;
      nx += dx * depth; nz += dz * depth;
      if (depth > 0 && (!collider || depth > 0.1)) collider = b;
    }
  }
  return { hit, nx, nz, collider };
}

/** Shared geometry/material disposal helper */
export function disposeObject(obj) {
  obj.traverse((c) => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) {
      const mats = Array.isArray(c.material) ? c.material : [c.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(canvas, repeatX = 1, repeatY = 1, colorSpace = THREE.SRGBColorSpace) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = colorSpace;
  t.anisotropy = 8;
  return t;
}
