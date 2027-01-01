import * as THREE from 'three';
import { clamp, rand, wrapAngle, resolveCollisions, disposeObject } from './utils.js';
import { XS, ZS, ROAD_W } from './world.js';

export const CAR_TYPES = {
  cheetah: { name: 'CHEETAH GT', top: 68, accel: 24, brake: 34, handling: 1.25, mass: 1.1, w: 2.15, len: 4.7, style: 'sport', colors: [0xff2e6b, 0x22e3ff, 0xffb84d, 0xa64dff] },
  banshee: { name: 'BANSHEE 900', top: 60, accel: 20, brake: 30, handling: 1.32, mass: 1.0, w: 2.05, len: 4.5, style: 'sport', colors: [0x18d4e0, 0xff5b9a, 0xf5f5f7, 0xff7a29] },
  sabre:   { name: 'SABRE TURBO', top: 50, accel: 16, brake: 26, handling: 1.05, mass: 1.35, w: 2.1, len: 4.8, style: 'muscle', colors: [0xff6a1f, 0x2a5cff, 0x1a1a20, 0xd4d4d8] },
  sentinel:{ name: 'SENTINEL', top: 43, accel: 12.5, brake: 24, handling: 0.98, mass: 1.4, w: 2.0, len: 4.6, style: 'sedan', colors: [0xc9d2dc, 0x3b4f66, 0x6b2f45, 0x2b2b33] },
  buffalo: { name: 'BUFFALO SUV', top: 39, accel: 10.5, brake: 22, handling: 0.86, mass: 1.8, w: 2.2, len: 4.9, style: 'suv', colors: [0x354a3a, 0x24262c, 0x8a6b47, 0x455a70] },
  van:     { name: 'SPEEDO VAN', top: 33, accel: 8.5, brake: 20, handling: 0.74, mass: 2.1, w: 2.15, len: 5.2, style: 'van', colors: [0xe8e8e5, 0x2e6ba8, 0xd8b44b] },
  police:  { name: 'LEONIDA PD', top: 54, accel: 17, brake: 28, handling: 1.15, mass: 1.5, w: 2.08, len: 4.8, style: 'police', colors: [0x14161c] },
  diablo:  { name: 'DIABLO XL', top: 76, accel: 28, brake: 34, handling: 1.38, mass: 1.0, w: 2.12, len: 4.9, style: 'sport', colors: [0xff7a29, 0xa64dff, 0xffd23f, 0x14e8b0] },
  taxi:    { name: 'VICE CAB', top: 40, accel: 12, brake: 24, handling: 0.95, mass: 1.45, w: 1.95, len: 4.7, style: 'sedan', colors: [0xf7c531] },
  pickup:  { name: 'BOBCAT PICKUP', top: 36, accel: 10.5, brake: 22, handling: 0.8, mass: 1.9, w: 2.1, len: 5.3, style: 'pickup', colors: [0x7a5230, 0x39515e, 0x5c1f2e, 0x3a3f46] },
};

function extrudeProfile(points, width, bevel = 0.08) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 2,
  });
  // extrude along +Z by default; rotate so profile X -> world Z (length), depth -> world X (width)
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2, 0, 0);
  return geo;
}

export function createCarMesh(type, color, envMap) {
  const spec = CAR_TYPES[type];
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.58, roughness: 0.22, clearcoat: 1.0, clearcoatRoughness: 0.08,
    envMap, envMapIntensity: 1.25,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1c28, metalness: 0.82, roughness: 0.07, transparent: true, opacity: 0.88,
    envMap, envMapIntensity: 1.7,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.55, metalness: 0.35 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.15, metalness: 0.95, envMap, envMapIntensity: 1.4 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.92 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4d8, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e, toneMapped: false });
  const w = spec.w, L = spec.len;
  const halfL = L / 2;

  const isVan = spec.style === 'van';
  const isSuv = spec.style === 'suv';
  const isSport = spec.style === 'sport';
  const hoodY = isSport ? 0.80 : isSuv || isVan ? 1.12 : 0.92;
  const roofY = isVan ? 2.05 : isSuv ? 1.82 : isSport ? 1.30 : 1.48;

  // Lower body silhouette (profile in z,y)
  const lowerProfile = [
    [-halfL, 0.36], [-halfL, 0.86], [-halfL * 0.62, hoodY + 0.05],
    [halfL * 0.55, hoodY], [halfL * 0.95, hoodY - 0.08], [halfL, 0.42],
  ];
  const lower = new THREE.Mesh(extrudeProfile(lowerProfile, w - 0.24, 0.1), bodyMat);
  lower.position.y = 0.05;
  lower.castShadow = true; lower.receiveShadow = true;
  group.add(lower);

  // Cabin / greenhouse
  const cabRear = isVan ? -halfL * 0.88 : isSuv ? -halfL * 0.78 : -halfL * 0.52;
  const cabFront = isVan ? halfL * 0.72 : isSuv ? halfL * 0.52 : halfL * 0.22;
  const cabProfile = [
    [cabRear, hoodY], [cabRear + (isVan ? 0.12 : 0.34), roofY],
    [cabFront - (isVan ? 0.12 : 0.52), roofY], [cabFront, hoodY],
  ];
  const cabin = new THREE.Mesh(extrudeProfile(cabProfile, w - 0.42, 0.05), glassMat);
  cabin.castShadow = true;
  group.add(cabin);

  // Roof panel
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w - 0.36, 0.09, (cabFront - cabRear) * 0.72), bodyMat);
  roof.position.set(0, roofY + 0.03, (cabFront + cabRear) / 2 - 0.05);
  roof.castShadow = true;
  group.add(roof);

  // Taxi roof sign & pickup bed
  if (type === 'taxi') {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.3, 0.42),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, toneMapped: false })
    );
    sign.position.set(0, roofY + 0.22, 0.05);
    group.add(sign);
  }
  if (type === 'pickup') {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(w - 0.45, 0.55, L * 0.34), trimMat);
    bed.position.set(0, hoodY + 0.14, -L * 0.26);
    bed.castShadow = true;
    group.add(bed);
  }

  // Police white doors & lightbar
  if (spec.style === 'police') {
    const doorMat = new THREE.MeshPhysicalMaterial({ color: 0xf2f4f8, metalness: 0.4, roughness: 0.24, clearcoat: 0.8, envMap });
    const doors = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.62, 2.1), doorMat);
    doors.position.set(0, 0.85, -0.15);
    group.add(doors);
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.32), trimMat);
    barBase.position.set(0, roofY + 0.12, 0.05);
    group.add(barBase);
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff1010, toneMapped: false });
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x1060ff, toneMapped: false });
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.28), redMat);
    const blue = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.28), blueMat);
    red.position.set(-0.36, roofY + 0.26, 0.05);
    blue.position.set(0.36, roofY + 0.26, 0.05);
    group.add(red, blue);
    group.userData.lights = { red, blue, redMat, blueMat };
  }

  // Bumpers, grille, side skirts, exhausts
  for (const sz of [-1, 1]) {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.24, 0.22), trimMat);
    bumper.position.set(0, 0.44, sz * (halfL + 0.02));
    group.add(bumper);
  }
  const grille = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.2, 0.06), chromeMat);
  grille.position.set(0, 0.62, halfL + 0.13);
  group.add(grille);
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, L * 0.55), trimMat);
    skirt.position.set(sx * (w / 2 - 0.04), 0.34, 0);
    group.add(skirt);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.16), bodyMat);
    mirror.position.set(sx * (w / 2 + 0.08), hoodY + 0.32, cabFront - 0.3);
    group.add(mirror);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.22, 8), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx * 0.55, 0.34, -halfL - 0.1);
    group.add(pipe);
  }

  // Headlights & taillights
  const headlights = [];
  const taillights = [];
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.08), headMat.clone());
    hl.position.set(sx * (w * 0.32), hoodY - 0.14, halfL + 0.12);
    group.add(hl); headlights.push(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.08), tailMat.clone());
    tl.position.set(sx * (w * 0.32), 0.82, -halfL - 0.11);
    group.add(tl); taillights.push(tl);
  }

  // Spoiler for sports/muscle
  if (isSport || spec.style === 'muscle') {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(w - 0.2, 0.08, 0.36), bodyMat);
    wing.position.set(0, hoodY + 0.36, -halfL + 0.24);
    group.add(wing);
    for (const sx of [-0.65, 0.65]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.12), trimMat);
      strut.position.set(sx, hoodY + 0.18, -halfL + 0.24);
      group.add(strut);
    }
  }

  // Wheels
  const wheelR = isSuv || isVan ? 0.44 : 0.38;
  const wheelWidth = 0.28;
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelWidth, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, wheelWidth + 0.02, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(wheelWidth + 0.03, wheelR * 1.05, 0.06);
  const wheels = [];
  const wheelZ = [halfL * 0.62, -halfL * 0.62];
  for (const wz of wheelZ) {
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (w / 2 - 0.05), wheelR, wz);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(wheelGeo, tireMat);
      const rim = new THREE.Mesh(rimGeo, chromeMat);
      spin.add(tire, rim);
      for (let k = 0; k < 3; k++) {
        const sp = new THREE.Mesh(spokeGeo, chromeMat);
        sp.rotation.x = (k / 3) * Math.PI;
        spin.add(sp);
      }
      spin.castShadow = true;
      pivot.add(spin);
      group.add(pivot);
      wheels.push({ pivot, spin, front: wz > 0 });
    }
  }

  group.userData = {
    ...(group.userData || {}),
    headlights, taillights, wheels, wheelR,
    bodyMat, glassMat,
  };
  group.userData.bodyMat = bodyMat;
  return group;
}

let nextVehicleId = 1;

export class Vehicle {
  constructor(scene, type, x, z, heading = 0, opts = {}) {
    this.id = nextVehicleId++;
    this.scene = scene;
    this.type = type;
    this.spec = CAR_TYPES[type];
    const color = opts.color ?? this.spec.colors[Math.floor(rand(0, this.spec.colors.length))];
    this.color = color;
    this.x = x; this.z = z; this.y = 0;
    this.heading = heading;
    this.vx = 0; this.vz = 0;
    this.speed = 0;
    this.steer = 0;
    this.pitch = 0; this.roll = 0;
    this.health = opts.health ?? 100;
    this.maxHealth = 100;
    this.nitro = 1;
    this.driver = opts.driver || null; // 'player'|'traffic'|'police'
    this.destroyed = false;
    this.inWater = 0;
    this.skidTimer = 0;
    this.smokeTimer = 0;
    this.lightTimer = 0;
    this.sirenPhase = rand(0, 10);
    this.ai = {
      targetNode: null, prevNode: null, laneOffset: 3.8,
      stuckTimer: 0, speedLimit: rand(13, 20), waitTimer: 0,
    };
    this.mesh = createCarMesh(type, color, opts.envMap);
    this.mesh.position.set(x, 0, z);
    this.mesh.rotation.y = heading;
    scene.add(this.mesh);

    // Headlight spots only for player-driven vehicle (created lazily in enableHeadlights)
    this.spotlights = null;
    this.gang = !!opts.gang;
    this.bodyMat = this.mesh.userData.bodyMat || null;

    // Fake headlight glow cones for the night
    const coneGeo = new THREE.ConeGeometry(1.2, 10.5, 10, 1, true);
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, 0.42, this.spec.len * 0.5 + 5.4);
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xffe9c0, transparent: true, opacity: 0.085, depthWrite: false, side: THREE.DoubleSide });
    this.cones = new THREE.Group();
    for (const cx of [-0.55, 0.55]) {
      const c = new THREE.Mesh(coneGeo, coneMat);
      c.position.x = cx;
      this.cones.add(c);
    }
    this.cones.visible = false;
    this.mesh.add(this.cones);
    this._lightsOn = false;
    this._nightOn = false;
  }

  enableHeadlights(enabled) {
    if (enabled && !this.spotlights) {
      const spots = [];
      for (const sx of [-0.7, 0.7]) {
        const s = new THREE.SpotLight(0xfff1d0, 0, 70, Math.PI / 6, 0.55, 1.4);
        s.position.set(sx, 0.85, this.spec.len * 0.48);
        s.target.position.set(sx * 1.4, -0.4, this.spec.len * 0.48 + 24);
        this.mesh.add(s);
        this.mesh.add(s.target);
        spots.push(s);
      }
      this.spotlights = spots;
    }
    if (this.spotlights) {
      for (const s of this.spotlights) s.userData.active = enabled;
    }
    this._lightsOn = enabled;
    this.cones.visible = enabled && this._nightOn;
  }

  setNight(night) {
    this._nightOn = night > 0.42;
    this.cones.visible = this._lightsOn && this._nightOn;
  }

  repair() {
    if (this.destroyed) return;
    this.health = this.maxHealth;
    this.smokeTimer = 0;
  }

  repaint(color) {
    this.color = color;
    this.bodyMat?.color.set(color);
  }

  get forward() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }
  get right() { return { x: Math.cos(this.heading), z: -Math.sin(this.heading) }; }

  getSeatWorld(out = new THREE.Vector3()) {
    const f = this.forward;
    return out.set(this.x - f.x * 0.15, 1.05, this.z - f.z * 0.15);
  }

  getExitWorld(out = new THREE.Vector3()) {
    const r = this.right;
    return out.set(this.x - r.x * (this.spec.w / 2 + 1.1), 0, this.z - r.z * (this.spec.w / 2 + 1.1));
  }

  /** input: { throttle:-1..1, steer:-1..1, brake:bool, handbrake:bool, nitro:bool } */
  update(dt, input, world, effects, nightFactor = 0, audio = null) {
    if (this.destroyed) return;
    const sp = this.spec;
    const f = this.forward;
    const r = this.right;
    let fSpeed = this.vx * f.x + this.vz * f.z;
    let lSpeed = this.vx * r.x + this.vz * r.z;

    const throttle = clamp(input.throttle || 0, -1, 1);
    const steerIn = clamp(input.steer || 0, -1, 1);
    const handbrake = !!input.handbrake;
    const nitro = !!input.nitro && this.nitro > 0.02 && throttle > 0 && this.driver === 'player';

    // smooth steering input
    this.steer += (steerIn - this.steer) * clamp(dt * 9, 0, 1);
    const speedRatio = Math.abs(fSpeed) / sp.top;
    const maxSteer = 0.58 / (1 + Math.abs(fSpeed) * 0.055);
    const steerAngle = this.steer * maxSteer;
    const turnBoost = handbrake ? 1.45 : 1;

    // engine / brake / reverse
    let accel = 0;
    if (throttle > 0) {
      accel = sp.accel * throttle * (1 - clamp(speedRatio, 0, 1) * 0.78) * (nitro ? 1.75 : 1);
      this.nitro = clamp(this.nitro - dt * 0.28, 0, 1);
    } else if (throttle < 0) {
      if (fSpeed > 1.2) accel = -sp.brake * Math.abs(throttle);
      else accel = sp.accel * 0.55 * throttle;
    } else {
      fSpeed *= Math.exp(-0.65 * dt);
    }
    if (nitro && audio) audio.setNitro(true);
    if (handbrake) fSpeed *= Math.exp(-1.35 * dt);
    fSpeed += accel * dt;
    fSpeed *= Math.exp(-0.14 * dt);
    fSpeed = clamp(fSpeed, -sp.top * 0.35, sp.top * (nitro ? 1.22 : 1));
    if (!nitro && this.driver === 'player') this.nitro = clamp(this.nitro + dt * 0.075, 0, 1);

    // yaw from bicycle-ish model
    const speedFactor = clamp(Math.abs(fSpeed) / 5.5, 0, 1);
    const yawRate = (fSpeed / 2.75) * Math.tan(steerAngle) * 0.82 * turnBoost * speedFactor;
    this.heading = wrapAngle(this.heading + yawRate * dt);

    // lateral grip: handbrake allows sliding
    const grip = handbrake ? 1.35 : 7.5 * sp.handling;
    lSpeed += -yawRate * fSpeed * (handbrake ? 0.16 : 0.05) * dt; // centrifugal drift kick
    lSpeed *= Math.exp(-grip * dt);

    // recompute forward/right after heading change
    const nf = this.forward, nr = this.right;
    this.vx = nf.x * fSpeed + nr.x * lSpeed;
    this.vz = nf.z * fSpeed + nr.z * lSpeed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.speed = fSpeed;

    // building collisions
    const radius = Math.max(sp.w, sp.len) * 0.42;
    const col = resolveCollisions(this.x, this.z, radius, world.colliders);
    if (col.hit) {
      const impact = Math.hypot(this.vx, this.vz);
      this.x += col.nx; this.z += col.nz;
      // remove velocity component into the wall
      const len = Math.hypot(col.nx, col.nz) || 1;
      const wx = col.nx / len, wz = col.nz / len;
      const vn = this.vx * wx + this.vz * wz;
      if (vn < 0) {
        this.vx -= wx * vn * 1.25;
        this.vz -= wz * vn * 1.25;
      }
      this.vx *= 0.62; this.vz *= 0.62;
      if (impact > 7) {
        this.damage((impact - 5) * 1.35, world, effects, audio);
        if (this.driver === 'player') {
          effects.addShake(clamp(impact / 50, 0.1, 0.7));
          audio?.playCrash(impact / 30);
        }
        effects.emitSparks(this.x - wx * radius, 0.7, this.z - wz * radius, Math.min(20, Math.floor(impact)));
      }
    }

    // Ocean / shoreline boundary
    const inWaterZone = this.x < -206 || this.z > 343;
    if (inWaterZone) {
      this.inWater += dt;
      this.vx *= Math.exp(-3.2 * dt); this.vz *= Math.exp(-3.2 * dt);
      if (this.x < -206) this.x += (-206 - this.x) * clamp(dt * 2.2, 0, 1);
      if (this.z > 343) this.z -= (this.z - 343) * clamp(dt * 2.2, 0, 1);
      if (this.inWater > 2.5) this.damage(dt * 22, world, effects, audio);
    } else this.inWater = Math.max(0, this.inWater - dt);

    // Drift effects
    const drifting = (Math.abs(lSpeed) > 3.2 || (handbrake && Math.abs(fSpeed) > 9));
    if (drifting && effects) {
      this.skidTimer -= dt;
      if (this.skidTimer <= 0) {
        this.skidTimer = 0.035;
        for (const sx of [-1, 1]) {
          const wx = this.x - nf.x * 1.4 + nr.x * sx * (sp.w * 0.42);
          const wz = this.z - nf.z * 1.4 + nr.z * sx * (sp.w * 0.42);
          effects.addSkid(wx, wz, this.heading);
          if (Math.random() < 0.55) effects.emitTireSmoke(wx, 0.2, wz, this.vx, this.vz);
        }
      }
    }
    if (Math.abs(fSpeed) > 5 && Math.random() < dt * 6) {
      effects?.emitExhaust(this.x - nf.x * (sp.len / 2 + 0.1), 0.35, this.z - nf.z * (sp.len / 2 + 0.1), this.vx, this.vz);
    }

    // damage smoke / fire
    this.smokeTimer -= dt;
    if (this.health < 55 && this.smokeTimer <= 0) {
      this.smokeTimer = this.health < 22 ? 0.06 : 0.16;
      const hx = this.x + nf.x * (sp.len * 0.3);
      const hz = this.z + nf.z * (sp.len * 0.3);
      effects?.emitTireSmoke(hx, 1.2, hz, this.vx * 0.3, this.vz * 0.3);
      if (this.health < 22) effects?.emitSparks(hx, 1.0, hz, 5);
    }

    // Visual transform & suspension
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = this.heading;
    const body = this.mesh;
    this.pitch += ((-accel * 0.0022) - this.pitch) * clamp(dt * 7, 0, 1);
    this.roll += ((yawRate * fSpeed * 0.008) - this.roll) * clamp(dt * 7, 0, 1);
    body.rotation.x = clamp(this.pitch, -0.06, 0.06);
    body.rotation.z = clamp(this.roll, -0.09, 0.09);
    const ud = this.mesh.userData;
    for (const wh of ud.wheels) {
      wh.spin.rotation.x += (fSpeed / ud.wheelR) * dt;
      if (wh.front) wh.pivot.rotation.y = steerAngle * 0.85;
    }
    for (const h of ud.headlights) h.material.color.setHex(nightFactor > 0.3 || this.driver === 'player' ? 0xfff4d8 : 0x665e48);
    const braking = throttle < 0 || handbrake;
    for (const t of ud.taillights) t.material.color.setHex(braking ? 0xff4040 : 0x991111);
    if (this.spotlights) for (const s of this.spotlights) s.intensity = s.userData.active ? (0.4 + nightFactor * 55) : 0;
    if (ud.lights) {
      this.lightTimer += dt;
      const on = Math.floor(this.lightTimer * 6) % 2 === 0;
      ud.lights.redMat.color.setHex(on ? 0xff1010 : 0x330606);
      ud.lights.blueMat.color.setHex(on ? 0x0a1f66 : 0x1060ff);
    }
  }

  damage(amount, world, effects, audio) {
    if (this.destroyed) return;
    this.health -= amount;
    if (this.health <= 0) {
      this.health = 0;
      this.explode(world, effects, audio);
    }
  }

  explode(world, effects, audio) {
    if (this.destroyed) return;
    this.destroyed = true;
    effects?.explode(this.x, 0.8, this.z);
    audio?.playExplosion();
    this.scene.remove(this.mesh);
    disposeObject(this.mesh);
  }

  /** Traffic AI along road grid */
  updateTraffic(dt, world, effects, nightFactor, audio, player, trafficCars) {
    const ai = this.ai;
    if (ai.waitTimer > 0) ai.waitTimer -= dt;
    // find / validate target node
    if (!ai.targetNode) {
      let best = null, bestD = Infinity;
      for (const col of world.roadNodes) for (const n of col) {
        const d = Math.hypot(n.x - this.x, n.z - this.z);
        if (d < bestD) { bestD = d; best = n; }
      }
      if (best) {
        ai.targetNode = best;
        // choose next node
        const opts = best.neighbors.filter((n) => n !== ai.prevNode);
        const next = opts[Math.floor(Math.random() * opts.length)] || best.neighbors[0];
        ai.prevNode = best;
        ai.targetNode = next;
      }
    }
    const target = ai.targetNode;
    if (!target) return;

    // determine lane side based on direction of travel
    const dx = target.x - this.x, dz = target.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 9) {
      // reached intersection: pick next
      const cur = target;
      const opts = cur.neighbors.filter((n) => n !== ai.prevNode);
      const next = opts.length ? opts[Math.floor(Math.random() * opts.length)] : cur.neighbors[0];
      ai.prevNode = cur;
      ai.targetNode = next;
      return;
    }
    // right-hand lane offset relative to travel direction
    const travelAngle = Math.atan2(dx, dz);
    const laneX = target.x + Math.cos(travelAngle) * ai.laneOffset;
    const laneZ = target.z - Math.sin(travelAngle) * ai.laneOffset;
    let desired = Math.atan2(laneX - this.x, laneZ - this.z);
    // avoid buildings ahead with simple feeler
    const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
    for (const off of [-0.28, 0, 0.28]) {
      const a = this.heading + off;
      const px = this.x + Math.sin(a) * 6, pz = this.z + Math.cos(a) * 6;
      if (world._insideBuilding(px, pz, 1.0)) {
        desired = this.heading + (off <= 0 ? 0.7 : -0.7);
        break;
      }
    }
    const err = wrapAngle(desired - this.heading);
    const steer = clamp(err * 2.2, -1, 1);

    // Stop for red lights near intersections
    let stop = false;
    const axis = Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
    if (!world.canPass(axis)) {
      const nextInter = axis === 'x' ? target.x : target.z;
      const curPos = axis === 'x' ? this.x : this.z;
      const dToLine = Math.abs(nextInter - curPos);
      if (dToLine < 16 && dToLine > 7 && Math.sign(nextInter - curPos) === Math.sign(axis === 'x' ? dx : dz)) stop = true;
    }
    // Stop for car directly ahead
    for (const other of trafficCars) {
      if (other === this || other.destroyed) continue;
      const odx = other.x - this.x, odz = other.z - this.z;
      const d = Math.hypot(odx, odz);
      if (d < 8.5 && (odx * fwdX + odz * fwdZ) / Math.max(d, 0.01) > 0.7) { stop = true; break; }
    }
    // Stop for player car / pedestrian ahead
    if (player) {
      const pdx = player.x - this.x, pdz = player.z - this.z;
      const d = Math.hypot(pdx, pdz);
      if (d < 8 && (pdx * fwdX + pdz * fwdZ) / Math.max(d, 0.01) > 0.75) stop = true;
    }
    const desiredSpeed = stop ? 0 : ai.speedLimit;
    const throttle = this.speed < desiredSpeed - 1 ? 0.7 : (this.speed > desiredSpeed + 2 ? -0.5 : 0.15);
    this.update(dt, { throttle, steer, handbrake: false, nitro: false }, world, effects, nightFactor, audio);
  }

  /** Police pursuit AI */
  updatePolice(dt, world, effects, nightFactor, audio, playerPos, allCars) {
    const dx = playerPos.x - this.x, dz = playerPos.z - this.z;
    const dist = Math.hypot(dx, dz);
    let desired = Math.atan2(dx, dz);
    // building avoidance feelers
    for (const off of [0, -0.35, 0.35, -0.75, 0.75]) {
      const a = desired + off;
      if (!world._insideBuilding(this.x + Math.sin(a) * 9, this.z + Math.cos(a) * 9, 1.4)) {
        desired = a; break;
      }
    }
    const err = wrapAngle(desired - this.heading);
    const steer = clamp(err * 2.4, -1, 1);
    const targetSpeed = dist > 40 ? this.spec.top * 0.85 : dist > 14 ? 26 : 16;
    const throttle = this.speed < targetSpeed ? 1 : -0.2;
    const handbrake = Math.abs(err) > 1.1 && this.speed > 16;
    this.update(dt, { throttle, steer, handbrake, nitro: false }, world, effects, nightFactor, audio);
    this.sirenPhase += dt;
  }
}
