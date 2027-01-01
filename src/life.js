import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './utils.js';

// A flock of gulls, the VICE HORIZON blimp and boats cruising the bay —
// the touches that make Leonida feel alive.

function birdGeometry() {
  const g = new THREE.BufferGeometry();
  const v = new Float32Array([
    0, 0, 0.6, -1.15, 0.08, -0.35, 0, 0, -0.18,
    0, 0, 0.6, 0, 0, -0.18, 1.15, 0.08, -0.35,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function blimpBannerTexture() {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 128);
  g.addColorStop(0, '#180a30');
  g.addColorStop(1, '#31103f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,61,154,.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 52px Arial, sans-serif';
  ctx.shadowColor = '#ff3d9a';
  ctx.shadowBlur = 20;
  ctx.fillStyle = '#ffb1d4';
  ctx.fillText('VICE HORIZON', 256, 44);
  ctx.font = '700 30px Arial, sans-serif';
  ctx.shadowColor = '#22e3ff';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#a5efff';
  ctx.fillText('أفق فينس · ليونيدا', 256, 92);
  return canvasTexture(c);
}

function makeLabelSprite(text, cssColor) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(8, 6, 20, 0.72)';
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(60, 18, 392, 92, 26);
    ctx.fill();
  } else {
    ctx.fillRect(60, 18, 392, 92);
  }
  ctx.strokeStyle = cssColor;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.font = '800 44px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = cssColor;
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 256, 66);
  const tex = canvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(11, 2.75, 1);
  return sp;
}

export class CityLife {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;

    // --- Birds: three circling flocks ---
    this.birdCount = 26;
    this.birds = new THREE.InstancedMesh(
      birdGeometry(),
      new THREE.MeshBasicMaterial({ color: 0x20242b, side: THREE.DoubleSide }),
      this.birdCount
    );
    this.birds.frustumCulled = false;
    scene.add(this.birds);
    this.birdData = [];
    const flocks = [
      { cx: -265, cz: 30, r: 36, y: 26, speed: 0.16 },
      { cx: 130, cz: -95, r: 55, y: 36, speed: 0.1 },
      { cx: 40, cz: 235, r: 42, y: 30, speed: 0.13 },
    ];
    for (let i = 0; i < this.birdCount; i++) {
      const f = flocks[i % flocks.length];
      this.birdData.push({
        f,
        phase: Math.random() * Math.PI * 2,
        radius: f.r * (0.55 + Math.random() * 0.75),
        y: f.y + (Math.random() - 0.5) * 12,
        flap: 5.5 + Math.random() * 5,
      });
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();

    // --- Blimp ---
    const blimp = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xe9e4f4, roughness: 0.5, metalness: 0.1 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 14), skin);
    body.scale.set(3.5, 1.08, 1.08);
    blimp.add(body);
    const finMat = new THREE.MeshStandardMaterial({ color: 0xff2e6b, roughness: 0.55 });
    const finV = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.5, 0.1), finMat);
    finV.position.set(-3.4, 0.5, 0);
    blimp.add(finV);
    const finH = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 1.5), finMat);
    finH.position.set(-3.4, 0, 0);
    blimp.add(finH);
    const gondola = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.62, 0.85),
      new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.6 })
    );
    gondola.position.set(0.5, -1.3, 0);
    blimp.add(gondola);
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(9.4, 2.35),
      new THREE.MeshBasicMaterial({ map: blimpBannerTexture(), side: THREE.DoubleSide, toneMapped: false })
    );
    banner.position.set(-0.2, -2.5, 0);
    blimp.add(banner);
    scene.add(blimp);
    this.blimp = blimp;
    this.blimpAngle = Math.random() * Math.PI * 2;

    // --- Boats ---
    this.boats = [];
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.45, metalness: 0.15 });
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x2b3542, roughness: 0.6 });
    const accent = new THREE.MeshBasicMaterial({ color: 0xffd452, toneMapped: false });
    for (let i = 0; i < 3; i++) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.1, 1.9), hullMat);
      hull.position.y = 0.55;
      boat.add(hull);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.6, 4), hullMat);
      bow.rotation.z = -Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(2.9, 0.55, 0);
      boat.add(bow);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.95, 1.5), cabMat);
      cab.position.set(-0.7, 1.55, 0);
      boat.add(cab);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), accent);
      lamp.position.set(-0.7, 2.2, 0);
      boat.add(lamp);
      boat.position.set(-258 - i * 36, -0.9, -340 + i * 240);
      scene.add(boat);
      this.boats.push({
        g: boat, dir: i % 2 === 0 ? 1 : -1,
        speed: 7 + i * 1.7, phase: i * 2.1, lane: boat.position.x,
      });
    }
  }

  update(dt, camPos, night) {
    this.time += dt;
    const t = this.time;

    // Birds
    for (let i = 0; i < this.birdCount; i++) {
      const b = this.birdData[i];
      const a = b.phase + t * b.f.speed;
      const x = b.f.cx + Math.cos(a) * b.radius;
      const z = b.f.cz + Math.sin(a) * b.radius;
      const y = b.y + Math.sin(t * 0.9 + b.phase * 3) * 1.6;
      // tangent heading
      const hx = -Math.sin(a), hz = Math.cos(a);
      this._e.set(0, Math.atan2(-hz, hx), Math.sin(t * b.flap + b.phase) * 0.42);
      this._q.setFromEuler(this._e);
      this._p.set(x, y, z);
      this._s.set(1, 1, 1);
      this._m.compose(this._p, this._q, this._s);
      this.birds.setMatrixAt(i, this._m);
    }
    this.birds.instanceMatrix.needsUpdate = true;

    // Blimp — lazy neon ellipse over downtown
    this.blimpAngle += dt * 0.021;
    const a2 = this.blimpAngle;
    const bx = 60 + Math.cos(a2) * 125;
    const bz = -50 + Math.sin(a2) * 125;
    const by = 132 + Math.sin(t * 0.22) * 6;
    this.blimp.position.set(bx, by, bz);
    const bhx = -Math.sin(a2), bhz = Math.cos(a2);
    this.blimp.rotation.y = Math.atan2(-bhz, bhx);
    this.blimp.rotation.z = Math.sin(t * 0.35) * 0.02;
    // banner glow at night
    const bn = this.blimp.children[this.blimp.children.length - 1];
    if (bn?.material) bn.material.color.setScalar(night > 0.55 ? 1.35 : 1);

    // Boats along the bay with a gentle bob
    for (const b of this.boats) {
      b.g.position.z += b.dir * b.speed * dt;
      if (b.g.position.z > 360) b.g.position.z = -370;
      if (b.g.position.z < -370) b.g.position.z = 360;
      b.g.position.y = -0.9 + Math.sin(t * 1.25 + b.phase) * 0.16;
      b.g.rotation.y = (b.dir > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.sin(t * 0.7 + b.phase) * 0.05;
      b.g.rotation.z = Math.sin(t * 1.1 + b.phase) * 0.03;
    }
  }
}
