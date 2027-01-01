import * as THREE from 'three';
import { rand, clamp, wrapAngle } from './utils.js';
import { XS, ZS } from './world.js';

const SHIRTS = [0xff6b8b, 0x38bdf8, 0xfacc15, 0xa78bfa, 0x4ade80, 0xf97316, 0xf8fafc, 0xfb7185];
const PANTS = [0x1e293b, 0x334155, 0x3f3f46, 0x4c1d95, 0x1e3a8a, 0x78350f];
const SKINS = [0xc78c66, 0xd6a382, 0x9a6443, 0xe0b492, 0x6b4226];

export class Pedestrians {
  constructor(scene, world, count = 44) {
    this.scene = scene;
    this.world = world;
    this.count = count;
    this.peds = [];
    this._dummy = new THREE.Object3D();

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    const clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x241a16, roughness: 0.9 });

    const parts = {
      torso: new THREE.BoxGeometry(0.44, 0.62, 0.26),
      head: new THREE.SphereGeometry(0.145, 8, 7),
      arms: new THREE.BoxGeometry(0.56, 0.56, 0.13),
      legL: new THREE.BoxGeometry(0.15, 0.78, 0.16),
      legR: new THREE.BoxGeometry(0.15, 0.78, 0.16),
      hair: new THREE.BoxGeometry(0.26, 0.1, 0.24),
    };
    this.inst = {};
    const make = (key, mat) => {
      const m = new THREE.InstancedMesh(parts[key], mat, count);
      m.castShadow = true;
      m.frustumCulled = false;
      scene.add(m);
      this.inst[key] = m;
    };
    make('torso', clothMat);
    make('head', skinMat);
    make('arms', clothMat);
    make('legL', pantsMat);
    make('legR', pantsMat);
    make('hair', hairMat);

    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = this._spawn();
      this.peds.push(p);
      c.setHex(SHIRTS[i % SHIRTS.length]);
      this.inst.torso.setColorAt(i, c);
      this.inst.arms.setColorAt(i, c);
      c.setHex(SKINS[i % SKINS.length]);
      this.inst.head.setColorAt(i, c);
      c.setHex(PANTS[i % PANTS.length]);
      this.inst.legL.setColorAt(i, c);
      this.inst.legR.setColorAt(i, c);
    }
    for (const key of Object.keys(this.inst)) if (this.inst[key].instanceColor) this.inst[key].instanceColor.needsUpdate = true;
    this.update(0, null, null);
  }

  _spawn() {
    for (let attempt = 0; attempt < 30; attempt++) {
      const alongX = Math.random() < 0.5;
      if (alongX) {
        const z = ZS[Math.floor(rand(0, ZS.length))];
        const x = rand(XS[0] + 12, XS[XS.length - 1] - 12);
        const side = Math.random() < 0.5 ? 10.8 : -10.8;
        const pz = z + side;
        if (!this.world._insideBuilding(x, pz, 0.7)) {
          return { x, z: pz, heading: Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2,
            speed: rand(1.1, 2.2), phase: rand(0, 10), state: 'walk', timer: 0, cross: false };
        }
      } else {
        const x = XS[Math.floor(rand(0, XS.length))];
        const z = rand(ZS[0] + 12, ZS[ZS.length - 1] - 12);
        const side = Math.random() < 0.5 ? 10.8 : -10.8;
        const px = x + side;
        if (!this.world._insideBuilding(px, z, 0.7)) {
          return { x: px, z, heading: Math.random() < 0.5 ? 0 : Math.PI,
            speed: rand(1.1, 2.2), phase: rand(0, 10), state: 'walk', timer: 0, cross: false };
        }
      }
    }
    return { x: -155, z: 20, heading: 0, speed: 1.5, phase: 0, state: 'walk', timer: 0, cross: false };
  }

  panic(x, z, radius = 18) {
    for (const p of this.peds) {
      if (p.state === 'down') continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < radius) {
        p.state = 'flee';
        p.timer = rand(3.5, 6);
        p.heading = Math.atan2(p.x - x, p.z - z);
        p.speed = 6.5;
      }
    }
  }

  hit(x, z, radius = 2.2) {
    let hits = 0;
    for (const p of this.peds) {
      if (p.state === 'down') continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < radius) {
        p.state = 'down';
        p.timer = 11;
        hits++;
      }
    }
    return hits;
  }

  update(dt, player, effects) {
    const d = this._dummy;
    const I = this.inst;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (p.state === 'down') {
        p.timer -= dt;
        if (p.timer <= 0) Object.assign(p, this._spawn());
      } else {
        if (p.state === 'flee') {
          p.timer -= dt;
          if (p.timer <= 0) { p.state = 'walk'; p.speed = rand(1.1, 2.2); }
        }
        const dx = Math.sin(p.heading), dz = Math.cos(p.heading);
        const nx = p.x + dx * p.speed * dt;
        const nz = p.z + dz * p.speed * dt;
        const blocked = this.world._insideBuilding(nx, nz, 0.55) ||
          nx < -208 || nx > 392 || nz < -370 || nz > 338;
        if (blocked) {
          p.heading = wrapAngle(p.heading + Math.PI * (0.45 + Math.random() * 0.4));
        } else {
          p.x = nx; p.z = nz;
        }
        p.phase += dt * (p.state === 'flee' ? 14 : 7);
        // occasional turn
        if (Math.random() < dt * 0.25) p.heading += (Math.random() - 0.5) * 0.7;
      }

      const swing = p.state === 'down' ? 0 : Math.sin(p.phase) * (p.state === 'flee' ? 0.7 : 0.42);
      const bob = p.state === 'down' ? -0.72 : Math.abs(Math.sin(p.phase)) * 0.04;
      const fall = p.state === 'down' ? Math.PI / 2 : 0;
      const baseY = p.state === 'down' ? 0.16 : 0;

      const set = (key, ox, oy, oz, rx, ry, rz) => {
        d.position.set(p.x + ox, baseY + oy, p.z + oz);
        d.rotation.set(rx, p.heading, rz);
        d.scale.setScalar(1);
        d.updateMatrix();
        I[key].setMatrixAt(i, d.matrix);
      };
      // rotate whole body around its own origin when down by offsetting Y downward
      const cosF = Math.cos(fall), sinF = Math.sin(fall);
      const T = (oy, oz) => [oy * cosF - oz * sinF, oy * sinF + oz * cosF];
      const [ty, tz] = T(1.24 + bob, 0);
      set('torso', 0, ty, tz, fall, 0, 0);
      const [hy, hz] = T(1.72 + bob, 0);
      set('head', 0, hy, hz, fall, 0, 0);
      const [hry, hrz] = T(1.82 + bob, 0);
      set('hair', 0, hry, hrz, fall, 0, 0);
      set('arms', 0, ty - 0.04 * cosF, tz, fall + swing * 0.5, 0, 0);
      const [lly, llz] = T(0.39, 0);
      set('legL', -0.11 * cosF, lly, llz, fall + swing, 0, 0);
      set('legR', 0.11 * cosF, lly, llz, fall - swing, 0, 0);
    }
    for (const key of Object.keys(I)) I[key].instanceMatrix.needsUpdate = true;
  }
}
