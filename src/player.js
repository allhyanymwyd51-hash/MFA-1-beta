import * as THREE from 'three';
import { clamp, damp, wrapAngle, resolveCollisions } from './utils.js';

const PROTAGONISTS = [
  {
    name: 'LUCIA',
    skin: 0xc78c66, hair: 0x241713, hairStyle: 'long',
    top: 0xff5e8e, pants: 0x2b4570, shoes: 0xf2f2f2, accent: 0xffd166,
  },
  {
    name: 'JASON',
    skin: 0xd6a382, hair: 0x3d2a1d, hairStyle: 'short',
    top: 0x1e4f63, pants: 0x9a8a6b, shoes: 0x202026, accent: 0xffffff,
  },
];

function buildCharacter(p) {
  const root = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: p.skin, roughness: 0.78 });
  const hairMat = new THREE.MeshStandardMaterial({ color: p.hair, roughness: 0.85 });
  const topMat = new THREE.MeshStandardMaterial({ color: p.top, roughness: 0.72 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: p.pants, roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: p.shoes, roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x15161d, roughness: 0.35, metalness: 0.6 });

  const body = new THREE.Group();
  root.add(body);

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.26), pantsMat);
  pelvis.position.y = 0.92; pelvis.castShadow = true; body.add(pelvis);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.28), topMat);
  torso.position.y = 1.32; torso.castShadow = true; body.add(torso);
  // jacket collar / accent stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.3), new THREE.MeshStandardMaterial({ color: p.accent, roughness: 0.6 }));
  stripe.position.y = 1.08; body.add(stripe);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 8), skinMat);
  neck.position.y = 1.67; body.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), skinMat);
  head.scale.set(0.92, 1.08, 0.96);
  head.position.y = 1.84; head.castShadow = true; body.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.position.y = 1.87; body.add(hair);
  if (p.hairStyle === 'long') {
    const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, 0.12), hairMat);
    backHair.position.set(0, 1.68, -0.13);
    body.add(backHair);
  }
  // sunglasses
  const shades = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.055, 0.06), darkMat);
  shades.position.set(0, 1.86, 0.14);
  body.add(shades);

  // Arms
  const arms = [];
  for (const sx of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * 0.31, 1.56, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.15), topMat);
    upper.position.y = -0.17; upper.castShadow = true; shoulder.add(upper);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.13), skinMat);
    fore.position.y = -0.48; fore.castShadow = true; shoulder.add(fore);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.12), skinMat);
    hand.position.y = -0.65; shoulder.add(hand);
    body.add(shoulder);
    arms.push(shoulder);
  }
  // Pistol in right hand
  const gun = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.28), darkMat);
  barrel.position.set(0, -0.66, 0.16);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.07), darkMat);
  grip.position.set(0, -0.74, 0.04);
  gun.add(barrel, grip);
  gun.visible = false;
  arms[1].add(gun);

  // Legs
  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.13, 0.9, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.44, 0.19), pantsMat);
    thigh.position.y = -0.22; thigh.castShadow = true; hip.add(thigh);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.42, 0.17), pantsMat);
    shin.position.y = -0.62; shin.castShadow = true; hip.add(shin);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.3), shoeMat);
    shoe.position.set(0, -0.85, 0.05); hip.add(shoe);
    body.add(hip);
    legs.push(hip);
  }
  return { root, body, arms, legs, gun, torso };
}

export class Player {
  constructor(scene) {
    this.scene = scene;
    this.index = 0;
    this.models = PROTAGONISTS.map((p) => {
      const m = buildCharacter(p);
      scene.add(m.root);
      m.root.visible = false;
      return m;
    });
    this.x = -160; this.z = 55; this.y = 0;
    this.vy = 0;
    this.heading = 0;
    this.vx = 0; this.vz = 0;
    this.health = 100;
    this.armor = 50;
    this.inVehicle = null;
    this.aiming = false;
    this.fireCooldown = 0;
    this.weapons = {
      pistol: { id: 'pistol', name: 'مسدس', rate: 0.24, dmg: 10, ammo: Infinity, owned: true },
      smg: { id: 'smg', name: 'رشاش SMG', rate: 0.095, dmg: 7, ammo: 0, owned: false },
    };
    this.weapon = 'pistol';
    this.animPhase = 0;
    this.onGround = true;
    this.alive = true;
    this.respawnTimer = 0;
    this.syncVisible();
  }

  get name() { return PROTAGONISTS[this.index].name; }
  get model() { return this.models[this.index]; }
  get position() { return new THREE.Vector3(this.x, this.y, this.z); }

  syncVisible() {
    this.models.forEach((m, i) => { m.root.visible = !this.inVehicle && i === this.index && this.alive; });
  }

  get weaponDef() { return this.weapons[this.weapon]; }

  equip(id) {
    const w = this.weapons[id];
    if (!w || !w.owned) return false;
    if (this.weapon !== id) this.fireCooldown = Math.max(this.fireCooldown, 0.16);
    this.weapon = id;
    return true;
  }

  unlockWeapon(id) {
    const w = this.weapons[id];
    if (w && !w.owned) {
      w.owned = true;
      w.ammo += 120;
    }
  }

  addAmmo(id, n) {
    const w = this.weapons[id];
    if (w && w.ammo !== Infinity) w.ammo = Math.min(999, w.ammo + n);
  }

  switchCharacter() {
    this.index = (this.index + 1) % this.models.length;
    this.syncVisible();
    return this.name;
  }

  setPosition(x, z) {
    this.x = x; this.z = z; this.y = 0; this.vy = 0; this.vx = 0; this.vz = 0;
    this.syncVisible();
  }

  update(dt, input, cameraYaw, world, effects) {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (!this.alive) {
      this.respawnTimer -= dt;
      return;
    }
    if (this.inVehicle) {
      this.syncVisible();
      return;
    }
    const forwardX = -Math.sin(cameraYaw), forwardZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw), rightZ = -Math.sin(cameraYaw);
    let mx = forwardX * input.moveY + rightX * input.moveX;
    let mz = forwardZ * input.moveY + rightZ * input.moveX;
    const mag = Math.hypot(mx, mz);
    if (mag > 0.001) { mx /= mag; mz /= mag; }
    const sprint = input.sprint && mag > 0.1;
    const maxSpeed = sprint ? 9.2 : 5.4;
    const accel = this.onGround ? 18 : 6;
    this.vx = damp(this.vx, mx * maxSpeed, accel * 0.55, dt);
    this.vz = damp(this.vz, mz * maxSpeed, accel * 0.55, dt);
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // collisions
    const col = resolveCollisions(this.x, this.z, 0.48, world.colliders);
    if (col.hit) { this.x += col.nx; this.z += col.nz; }

    // shoreline bounds
    if (this.x < -210) this.x = -210;
    if (this.z > 340) this.z = 340;

    // jump & gravity
    if (input.jump && this.onGround) {
      this.vy = 6.4; this.onGround = false;
    }
    this.vy -= 19 * dt;
    this.y += this.vy * dt;
    if (this.y <= 0) { this.y = 0; this.vy = 0; this.onGround = true; }

    const speed = Math.hypot(this.vx, this.vz);
    if (speed > 0.35) {
      const targetHeading = Math.atan2(this.vx, this.vz);
      this.heading += wrapAngle(targetHeading - this.heading) * clamp(dt * 12, 0, 1);
    } else if (this.aiming) {
      this.heading += wrapAngle(cameraYaw + Math.PI - this.heading) * clamp(dt * 14, 0, 1);
    }

    // animation
    const m = this.model;
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.y = this.heading;
    this.animPhase += dt * (speed > 0.3 ? (sprint ? 12.5 : 8.5) : 2);
    const swing = Math.sin(this.animPhase) * clamp(speed / 6, 0, 1);
    const amp = sprint ? 0.78 : 0.52;
    m.legs[0].rotation.x = swing * amp;
    m.legs[1].rotation.x = -swing * amp;
    m.arms[0].rotation.x = -swing * amp * 0.85;
    if (this.aiming) {
      m.arms[1].rotation.x = -Math.PI / 2;
      m.arms[1].rotation.z = -0.1;
      m.gun.visible = true;
    } else {
      m.arms[1].rotation.x = swing * amp * 0.85;
      m.arms[1].rotation.z = 0;
      m.gun.visible = false;
    }
    m.body.position.y = Math.abs(Math.sin(this.animPhase)) * clamp(speed / 8, 0, 1) * 0.07 +
      Math.sin(this.animPhase * 0.5) * 0.012;
    m.torso.rotation.y = this.aiming ? -0.18 : 0;
    if (!this.onGround) {
      m.legs[0].rotation.x = 0.4;
      m.legs[1].rotation.x = -0.35;
    }
  }

  takeDamage(amount) {
    if (!this.alive) return;
    let d = amount;
    if (this.armor > 0) {
      const absorb = Math.min(this.armor, d * 0.7);
      this.armor -= absorb;
      d -= absorb;
    }
    this.health -= d;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.respawnTimer = 4;
      this.syncVisible();
    }
  }
}
