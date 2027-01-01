import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, rand } from './utils.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uDamage: { value: 0 },
    uVignette: { value: 0.42 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uSpeed, uDamage, uVignette;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c,c);
      // subtle chromatic aberration at speed / damage
      float ca = (uSpeed * 0.0022 + uDamage * 0.0035) * r2;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;
      // cinematic teal shadows / warm highlights
      float l = dot(col, vec3(0.299,0.587,0.114));
      col += vec3(-0.012, 0.006, 0.022) * (1.0 - l);
      col += vec3(0.018, 0.004, -0.015) * smoothstep(0.55, 1.0, l);
      // contrast & saturation
      col = (col - 0.5) * 1.06 + 0.5;
      col = mix(vec3(l), col, 1.08);
      // film grain
      float g = (hash(uv * 800.0 + fract(uTime) * 37.0) - 0.5) * 0.028;
      col += g;
      // damage red pulse
      col.r += uDamage * 0.14 * (0.5 + 0.5 * sin(uTime * 7.0)) * smoothstep(0.15, 0.75, r2);
      // vignette
      col *= 1.0 - smoothstep(0.18, 0.82, r2) * uVignette;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

const ParticleVert = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha; vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (320.0 / max(-mv.z, 1.0));
    gl_Position = projectionMatrix * mv;
  }
`;
const ParticleFrag = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.08, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

class ParticlePool {
  constructor(scene, max, additive) {
    this.max = max;
    this.items = [];
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      vertexShader: ParticleVert, fragmentShader: ParticleFrag,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(opts) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      x: opts.x, y: opts.y, z: opts.z,
      vx: opts.vx || 0, vy: opts.vy || 0, vz: opts.vz || 0,
      life: opts.life || 1, maxLife: opts.life || 1,
      size: opts.size || 1.5, grow: opts.grow || 0,
      color: new THREE.Color(opts.color || 0xffffff),
      gravity: opts.gravity ?? 0, drag: opts.drag ?? 0.96,
      alpha: opts.alpha ?? 1,
    });
  }

  update(dt) {
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.life -= dt;
      if (p.life <= 0) { items.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      const d = Math.pow(p.drag, dt * 60);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      const t = p.life / p.maxLife;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.color.r; this.col[i * 3 + 1] = p.color.g; this.col[i * 3 + 2] = p.color.b;
      this.size[i] = p.size + p.grow * (1 - t);
      this.alpha[i] = p.alpha * t * t;
    }
    this.geo.setDrawRange(0, items.length);
    ['position', 'aColor', 'aSize', 'aAlpha'].forEach((k) => { this.geo.attributes[k].needsUpdate = true; });
  }
}

export class Effects {
  constructor(scene, camera, renderer, opts = {}) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.quality = 'high';
    this.shake = 0;
    this.elapsed = 0;

    // Detect whether float render targets (needed by the bloom composer) actually work.
    // Many mobile GPUs report a context but render black through the composer —
    // in that case we always use the plain renderer path.
    let composerOK = true;
    try {
      const gl = renderer.getContext();
      const isGL2 = renderer.capabilities.isWebGL2;
      if (isGL2) {
        composerOK = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
      } else {
        composerOK = !!(gl.getExtension('OES_texture_half_float') && gl.getExtension('EXT_color_buffer_half_float'));
      }
    } catch { composerOK = false; }
    this.composerOK = composerOK && !opts.lite;

    if (this.composerOK) {
      this.composer = new EffectComposer(renderer);
      this.renderPass = new RenderPass(scene, camera);
      this.composer.addPass(this.renderPass);
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight), 0.62, 0.55, 0.78
      );
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      this.composer.addPass(this.grade);
    } else {
      this.quality = 'medium';
    }

    this.smoke = new ParticlePool(scene, 420, false);
    this.fire = new ParticlePool(scene, 420, true);

    // Skid marks instanced mesh
    const maxSkids = 500;
    const skidGeo = new THREE.PlaneGeometry(0.36, 1.15);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({ color: 0x101014, transparent: true, opacity: 0.5, depthWrite: false });
    this.skids = new THREE.InstancedMesh(skidGeo, skidMat, maxSkids);
    this.skids.count = 0;
    this.skids.frustumCulled = false;
    scene.add(this.skids);
    this.maxSkids = maxSkids;
    this.skidCursor = 0;
    this._dummy = new THREE.Object3D();

    // Explosion flash light & shockwaves
    this.flash = new THREE.PointLight(0xffa040, 0, 80);
    scene.add(this.flash);
    this.flashLife = 0;
    this.rings = [];
  }

  setQuality(q) {
    this.quality = q;
    if (!this.composerOK) return;
    this.bloom.enabled = q !== 'low';
    this.bloom.strength = q === 'high' ? 0.62 : 0.42;
  }

  resize(w, h) {
    if (!this.composerOK) return;
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  addShake(amount) {
    this.shake = Math.min(1.6, this.shake + amount);
  }

  addSkid(x, z, angle) {
    if (this.quality === 'low') return;
    const d = this._dummy;
    d.position.set(x, 0.105, z);
    d.rotation.set(0, angle, 0);
    d.scale.setScalar(1);
    d.updateMatrix();
    if (this.skidCursor < this.maxSkids) {
      this.skids.setMatrixAt(this.skidCursor, d.matrix);
      this.skidCursor++;
      this.skids.count = this.skidCursor;
    } else {
      this.skidCursor = 0;
      this.skids.setMatrixAt(0, d.matrix);
    }
    this.skids.instanceMatrix.needsUpdate = true;
  }

  emitTireSmoke(x, y, z, vx, vz) {
    this.smoke.spawn({
      x, y, z, vx: vx * 0.15 + rand(-1, 1), vy: rand(0.6, 1.8), vz: vz * 0.15 + rand(-1, 1),
      life: rand(0.7, 1.3), size: rand(1.1, 1.8), grow: 3.2, color: 0xb8b5c0, alpha: 0.42, drag: 0.93,
    });
  }

  emitExhaust(x, y, z, vx, vz) {
    this.smoke.spawn({
      x, y, z, vx: vx * 0.2 + rand(-0.3, 0.3), vy: rand(0.3, 0.8), vz: vz * 0.2 + rand(-0.3, 0.3),
      life: 0.5, size: 0.45, grow: 0.9, color: 0x555562, alpha: 0.22,
    });
  }

  emitSparks(x, y, z, count = 14) {
    for (let i = 0; i < count; i++) {
      this.fire.spawn({
        x, y, z, vx: rand(-7, 7), vy: rand(2, 9), vz: rand(-7, 7),
        life: rand(0.25, 0.65), size: rand(0.25, 0.55), color: i % 3 ? 0xffc24d : 0xffffff,
        gravity: -14, alpha: 0.95,
      });
    }
  }

  emitMuzzle(x, y, z, dirX, dirZ) {
    for (let i = 0; i < 8; i++) {
      this.fire.spawn({
        x, y, z, vx: dirX * rand(8, 16) + rand(-2, 2), vy: rand(-1, 2), vz: dirZ * rand(8, 16) + rand(-2, 2),
        life: 0.12, size: rand(0.6, 1.4), color: 0xffd070, alpha: 1,
      });
    }
    this.flash.position.set(x, y, z);
    this.flash.color.setHex(0xffd070);
    this.flash.intensity = 25;
    this.flashLife = 0.07;
  }

  explode(x, y, z) {
    for (let i = 0; i < 85; i++) {
      const a = rand(0, Math.PI * 2), s = rand(2, 18);
      this.fire.spawn({
        x: x + rand(-1, 1), y: y + rand(0, 1.5), z: z + rand(-1, 1),
        vx: Math.cos(a) * s, vy: rand(3, 15), vz: Math.sin(a) * s,
        life: rand(0.4, 1.2), size: rand(1.2, 3.4), grow: 3,
        color: i % 4 === 0 ? 0xff3a00 : (i % 3 === 0 ? 0xff9b2f : 0xffe07a),
        gravity: -5, drag: 0.94, alpha: 0.95,
      });
    }
    for (let i = 0; i < 45; i++) {
      this.smoke.spawn({
        x: x + rand(-2, 2), y: y + rand(0, 2), z: z + rand(-2, 2),
        vx: rand(-5, 5), vy: rand(2, 8), vz: rand(-5, 5),
        life: rand(1.2, 2.6), size: rand(2, 4), grow: 7, color: 0x242028, alpha: 0.6,
      });
    }
    this.flash.position.set(x, y + 1, z);
    this.flash.color.setHex(0xff8030);
    this.flash.intensity = 180;
    this.flashLife = 0.35;
    this.addShake(1.2);

    const ringGeo = new THREE.RingGeometry(0.6, 1.0, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xffcc77, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false,
    }));
    ring.position.set(x, 0.18, z);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, life: 0.6, max: 0.6 });
  }

  update(dt, speedNorm = 0, damage = 0) {
    this.elapsed += dt;
    this.smoke.update(dt);
    this.fire.update(dt);
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      this.flash.intensity *= Math.pow(0.02, dt);
      if (this.flashLife <= 0) this.flash.intensity = 0;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const t = 1 - r.life / r.max;
      r.mesh.scale.setScalar(1 + t * 18);
      r.mesh.material.opacity = (1 - t) * 0.75;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose(); r.mesh.material.dispose();
        this.rings.splice(i, 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.grade.uniforms.uTime.value = this.elapsed;
    this.grade.uniforms.uSpeed.value = clamp(speedNorm, 0, 1);
    this.grade.uniforms.uDamage.value = clamp(damage, 0, 1);
  }

  render() {
    if (!this.composerOK || this.quality === 'low') this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }
}
