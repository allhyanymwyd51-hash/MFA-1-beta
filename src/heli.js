import * as THREE from 'three';
import { clamp, damp, wrapAngle, resolveCollisions } from './utils.js';

// VICE MAVERICK — flyable civilian helicopter.
// Arcade physics: hold SPACE to climb, SHIFT to descend, WASD to tilt & fly.

function helipadTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#22252d';
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffd452';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffd452';
  ctx.font = '900 128px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 128, 132);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeHelipad(scene, x, z) {
  const pad = new THREE.Mesh(
    new THREE.CircleGeometry(5, 36),
    new THREE.MeshStandardMaterial({ map: helipadTexture(), roughness: 0.9, transparent: true, opacity: 0.96 })
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(x, 0.06, z);
  scene.add(pad);
  return pad;
}

export class Helicopter {
  constructor(scene, x, z, heading = 0, envMap = null) {
    this.x = x; this.z = z; this.y = 0;
    this.heading = heading;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.speed = 0;
    this.pitch = 0; this.roll = 0;
    this.rotorSpin = 0;
    this.engineOn = false;
    this.driver = null;
    this.destroyed = false;
    this.health = 100;
    this.maxHealth = 100;
    this.isHeli = true;
    this.spec = { name: 'VICE MAVERICK', top: 58, w: 3.4 };
    this._t = Math.random() * 10;

    const g = new THREE.Group();
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x141a2c, metalness: 0.55, roughness: 0.28,
      clearcoat: 0.8, envMap, envMapIntensity: 1.15,
    });
    const trim = new THREE.MeshStandardMaterial({ color: 0x0c0f18, roughness: 0.6, metalness: 0.4 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x0d2130, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.85,
      envMap, envMapIntensity: 1.8,
    });
    const accent = new THREE.MeshStandardMaterial({ color: 0xff2e6b, roughness: 0.5 });

    // Fuselage
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 14), bodyMat);
    body.scale.set(1.0, 0.92, 2.3);
    body.position.y = 1.55;
    body.castShadow = true;
    g.add(body);

    // Cockpit glass bubble
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.92, 18, 12), glass);
    nose.scale.set(0.94, 0.82, 1.05);
    nose.position.set(0, 1.62, 1.55);
    g.add(nose);

    // Pink racing stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.2, 2.6), accent);
    stripe.position.set(0, 1.24, 0.1);
    g.add(stripe);

    // Tail boom
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.3, 3.6, 10), bodyMat);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 1.85, -3.0);
    g.add(boom);

    // Tail fin
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.7), accent);
    fin.position.set(0, 2.45, -4.6);
    g.add(fin);

    // Tail rotor
    const tailRotor = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.5, 0.1), trim);
      bl.rotation.z = i * Math.PI / 2;
      tailRotor.add(bl);
    }
    tailRotor.position.set(0.18, 2.35, -4.65);
    g.add(tailRotor);
    this.tailRotor = tailRotor;

    // Skids
    for (const sx of [-0.95, 0.95]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 3.0), trim);
      rail.position.set(sx, 0.22, 0.2);
      g.add(rail);
      const strut1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.75, 0.07), trim);
      strut1.position.set(sx, 0.6, 1.0);
      g.add(strut1);
      const strut2 = strut1.clone();
      strut2.position.z = -0.7;
      g.add(strut2);
    }

    // Main rotor: hub + blades + translucent disc
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.5, 10), trim);
    hub.position.y = 2.75;
    g.add(hub);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.75, 8), trim);
    mast.position.y = 2.42;
    g.add(mast);
    const rotor = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.05, 0.4), trim);
      bl.castShadow = false;
      bl.rotation.y = i * Math.PI / 2;
      rotor.add(bl);
    }
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(5.3, 40),
      new THREE.MeshBasicMaterial({ color: 0x9fb6d8, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.02;
    rotor.add(disc);
    rotor.position.y = 2.78;
    g.add(rotor);
    this.rotor = rotor;

    // Nav lights
    const navR = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2b3b, toneMapped: false })
    );
    navR.position.set(-1.0, 1.3, -0.4);
    g.add(navR);
    const navG = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x2bff7a, toneMapped: false })
    );
    navG.position.set(1.0, 1.3, -0.4);
    g.add(navG);
    this.navLights = [navR, navG];

    // Fake spotlight cone downwards when flying at night
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(3.4, 14, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff2cf, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide })
    );
    beam.position.set(0, -6.2, 0);
    beam.visible = false;
    g.add(beam);
    this.beam = beam;

    g.position.set(x, 0, z);
    g.rotation.y = heading;
    scene.add(g);
    this.mesh = g;
    this._fwd = new THREE.Vector3();
    this._rgt = new THREE.Vector3();
  }

  get forward() {
    this._fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    return this._fwd;
  }

  get right() {
    this._rgt.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
    return this._rgt;
  }

  getExitWorld() {
    const r = this.right;
    return { x: this.x - r.x * 3.6, z: this.z - r.z * 3.6 };
  }

  /** input: { throttle -1..1, steer -1..1, lift bool, descend bool } */
  update(dt, input, world, effects, night = 0) {
    if (this.destroyed) return;
    this._t += dt;
    const airborne = this.y > 0.35;

    // Rotor spool
    const targetSpin = this.engineOn ? 26 : 0;
    this.rotorSpin = damp(this.rotorSpin, targetSpin, 1.2, dt);
    this.rotor.rotation.y += this.rotorSpin * dt;
    this.tailRotor.rotation.x += this.rotorSpin * 1.9 * dt;
    this.beam.visible = this.engineOn && night > 0.5 && airborne;
    this.navLights[0].visible = this._t % 1.1 < 0.55;

    // Vertical
    if (!this.engineOn) {
      this.vy = 0;
      this.y = Math.max(0, this.y - dt * 2.5);
    } else if (input.lift) {
      this.vy = damp(this.vy, 9.5, 3.2, dt);
      this.y += this.vy * dt;
    } else if (input.descend) {
      this.vy = damp(this.vy, -8.5, 3.4, dt);
      this.y += this.vy * dt;
    } else {
      this.vy = damp(this.vy, 0, 2.6, dt);
      this.y += this.vy * dt;
    }
    if (this.y >= 128) { this.y = 128; this.vy = Math.min(this.vy, 0); }
    if (this.y <= 0) {
      if (this.vy < -5.5 && this.engineOn) {
        // hard landing
        const impact = Math.min(1, -this.vy / 10);
        this.health -= impact * 18;
        effects?.addShake(impact * 0.5);
        effects?.emitSparks(this.x, 0.4, this.z, 10);
        if (this.health <= 0) {
          this.health = 0;
          this.destroyed = true;
          this.engineOn = false;
          this.mesh.visible = false;
          effects?.explode(this.x, 1.5, this.z);
        }
      }
      this.y = 0;
      this.vy = 0;
    }

    // Horizontal flight
    if (this.engineOn) {
      this.heading += input.steer * dt * (airborne ? 1.55 : 0.35);
      const f = this.forward;
      const accel = 15;
      this.vx += f.x * input.throttle * accel * dt;
      this.vz += f.z * input.throttle * accel * dt;
      // strong lateral damping (helicopter flies where it points)
      const r = this.right;
      const lat = this.vx * r.x + this.vz * r.z;
      this.vx -= r.x * lat * Math.min(1, dt * 3.2);
      this.vz -= r.z * lat * Math.min(1, dt * 3.2);
      // drag
      const drag = Math.exp(-dt * (input.throttle !== 0 ? 0.5 : 1.6));
      this.vx *= drag; this.vz *= drag;
      const sp = Math.hypot(this.vx, this.vz);
      if (sp > 44) { this.vx *= 44 / sp; this.vz *= 44 / sp; }
      this.speed = sp;
      this.x += this.vx * dt;
      this.z += this.vz * dt;
    } else {
      this.speed = damp(this.speed, 0, 4, dt);
    }

    // Building collisions only below rooftop height
    if (this.y < 24 && world?.colliders) {
      const col = resolveCollisions(this.x, this.z, 2.6, world.colliders);
      if (col.hit) {
        this.x += col.nx; this.z += col.nz;
        const impact = Math.hypot(this.vx, this.vz);
        if (impact > 7) {
          this.health -= impact * 0.9;
          effects?.addShake(0.4);
          effects?.emitSparks(this.x, this.y + 1.4, this.z, 8);
          if (this.health <= 0) {
            this.health = 0;
            this.destroyed = true;
            this.engineOn = false;
            this.mesh.visible = false;
            effects?.explode(this.x, this.y + 1.5, this.z);
          }
        }
        this.vx *= 0.4; this.vz *= 0.4;
      }
    }

    // Keep inside world bounds
    this.x = clamp(this.x, -260, 420);
    this.z = clamp(this.z, -420, 400);

    // Attitude
    const spN = clamp(this.speed / this.spec.top, 0, 1);
    this.pitch = damp(this.pitch, input.throttle * 0.16 + spN * 0.1, 3, dt);
    this.roll = damp(this.roll, -input.steer * 0.22, 3, dt);

    // Apply transform
    this.mesh.position.set(this.x, this.y + Math.sin(this._t * 1.7) * (airborne ? 0.14 : 0), this.z);
    this.mesh.rotation.set(this.pitch, this.heading, this.roll, 'YXZ');
  }
}
