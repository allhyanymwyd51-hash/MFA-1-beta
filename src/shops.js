import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './utils.js';

export const SHOPS = [
  { id: 'garage',   name: 'ورشة نيون',        x: 100,   z: -70,  color: 0x22e3ff, css: '#22e3ff' },
  { id: 'ammu',     name: 'متجر الأسلحة',     x: -28.5, z: 60,   color: 0xff2e6b, css: '#ff2e6b' },
  { id: 'hospital', name: 'مستشفى ليونيدا',   x: 166.5, z: 125,  color: 0x39ff9e, css: '#39ff9e' },
];

function makeLabelSprite(text, cssColor) {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(8, 6, 20, 0.74)';
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(50, 18, 412, 92, 26);
    ctx.fill();
  } else {
    ctx.fillRect(50, 18, 412, 92);
  }
  ctx.strokeStyle = cssColor;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.font = '800 42px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = cssColor;
  ctx.shadowBlur = 20;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 256, 66);
  const tex = canvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(12, 3, 1);
  return sp;
}

// Neon service points on the street grid: garage (repair + repaint),
// ammu-nation (SMG + ammo) and the Leonida hospital (heal + armor).
export class Shops {
  constructor(scene) {
    this.markers = [];
    for (const s of SHOPS) {
      const g = new THREE.Group();
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(2.5, 2.5, 11, 20, 1, true),
        new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false })
      );
      beam.position.y = 5.5;
      g.add(beam);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.7, 0.15, 8, 42),
        new THREE.MeshBasicMaterial({ color: s.color, toneMapped: false })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.16;
      g.add(ring);
      const label = makeLabelSprite(s.name, s.css);
      label.position.y = 9;
      g.add(label);
      g.position.set(s.x, 0, s.z);
      scene.add(g);
      this.markers.push({ s, g, ring, label });
    }
    this.time = 0;
  }

  at(x, z) {
    for (const s of SHOPS) {
      if (Math.hypot(x - s.x, z - s.z) < 7) return s;
    }
    return null;
  }

  update(dt, camPos) {
    this.time += dt;
    for (const m of this.markers) {
      m.ring.rotation.z = this.time * 1.5;
      m.label.position.y = 9 + Math.sin(this.time * 2 + m.s.x) * 0.3;
      const d = Math.hypot(camPos.x - m.s.x, camPos.z - m.s.z);
      m.g.visible = d < 240;
    }
  }
}
