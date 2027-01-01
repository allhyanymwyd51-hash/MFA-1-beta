import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './utils.js';

const KEYFRAMES = [
  { t: 0,  top: 0x040718, hor: 0x11142f, bot: 0x070811, sun: 0x9cb4ff, hemiSky: 0x1e2952, hemiGnd: 0x100b18, sunI: 0.18, hemiI: 0.28, fog: 0x101124, exp: 1.05 },
  { t: 5,  top: 0x0b1438, hor: 0x3c2a54, bot: 0x10101c, sun: 0xff8a7a, hemiSky: 0x3c3d70, hemiGnd: 0x22161f, sunI: 0.35, hemiI: 0.42, fog: 0x2c2240, exp: 1.1 },
  { t: 6.5,top: 0x2c4f8f, hor: 0xff9b74, bot: 0x4a3545, sun: 0xffbe86, hemiSky: 0x86a8d8, hemiGnd: 0x6b4a40, sunI: 1.8, hemiI: 0.85, fog: 0xd68d7d, exp: 1.12 },
  { t: 9,  top: 0x2f78c8, hor: 0xa8d5ee, bot: 0x8ba9b5, sun: 0xfff1d4, hemiSky: 0xa9d4ff, hemiGnd: 0x8a7f72, sunI: 2.9, hemiI: 1.05, fog: 0xa5cde2, exp: 1.0 },
  { t: 13, top: 0x1e63b8, hor: 0xa7d8f2, bot: 0x859da8, sun: 0xfff8e8, hemiSky: 0xb7ddff, hemiGnd: 0x8a8175, sunI: 3.2, hemiI: 1.1, fog: 0xa3cee6, exp: 0.98 },
  { t: 16.5,top: 0x2d5ca3, hor: 0xffc093, bot: 0x9c6f63, sun: 0xffd39b, hemiSky: 0x9db6e0, hemiGnd: 0x806056, sunI: 2.4, hemiI: 0.95, fog: 0xd9a88e, exp: 1.02 },
  { t: 18.3,top: 0x28326f, hor: 0xff6b8b, bot: 0x7a3d5e, sun: 0xff9a6a, hemiSky: 0x9d7cb8, hemiGnd: 0x5c3142, sunI: 1.55, hemiI: 0.72, fog: 0xc96b80, exp: 1.1 },
  { t: 19.3,top: 0x141944, hor: 0xe84b90, bot: 0x38204a, sun: 0xff6e7d, hemiSky: 0x5b4c92, hemiGnd: 0x301b34, sunI: 0.55, hemiI: 0.45, fog: 0x6b3a62, exp: 1.15 },
  { t: 20.8,top: 0x070c26, hor: 0x2c1d4a, bot: 0x120d20, sun: 0x8fa8ff, hemiSky: 0x26315c, hemiGnd: 0x140d1c, sunI: 0.22, hemiI: 0.32, fog: 0x231a3a, exp: 1.08 },
  { t: 24,  top: 0x040718, hor: 0x11142f, bot: 0x070811, sun: 0x9cb4ff, hemiSky: 0x1e2952, hemiGnd: 0x100b18, sunI: 0.18, hemiI: 0.28, fog: 0x101124, exp: 1.05 },
];

function sampleKeys(t) {
  t = ((t % 24) + 24) % 24;
  let a = KEYFRAMES[0], b = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (t >= KEYFRAMES[i].t && t <= KEYFRAMES[i + 1].t) { a = KEYFRAMES[i]; b = KEYFRAMES[i + 1]; break; }
  }
  const k = (t - a.t) / Math.max(0.001, b.t - a.t);
  const col = (k1, k2) => new THREE.Color(k1).lerp(new THREE.Color(k2), k);
  return {
    top: col(a.top, b.top), hor: col(a.hor, b.hor), bot: col(a.bot, b.bot),
    sun: col(a.sun, b.sun), hemiSky: col(a.hemiSky, b.hemiSky), hemiGnd: col(a.hemiGnd, b.hemiGnd),
    fog: col(a.fog, b.fog),
    sunI: lerp(a.sunI, b.sunI, k), hemiI: lerp(a.hemiI, b.hemiI, k), exp: lerp(a.exp, b.exp, k),
  };
}

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDir = position;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop, uHor, uBot, uSunCol, uSunDir;
  uniform float uNight, uTime;
  varying vec3 vDir;

  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
  }
  float fbm(vec2 p){
    float v = 0.0, a = 0.5;
    for(int i=0;i<4;i++){ v += a*noise(p); p *= 2.02; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float up = pow(max(h, 0.0), 0.58);
    vec3 col = mix(uHor, uTop, up);
    col = mix(uBot, col, smoothstep(-0.14, 0.02, h));

    // horizon haze & sunset band toward the sun
    float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
    float horizonGlow = pow(1.0 - abs(h), 6.0) * pow(sunDot, 1.6);
    col += uSunCol * horizonGlow * 0.55;

    // sun disk + Mie halo
    float halo = pow(sunDot, 18.0) * 0.55 + pow(sunDot, 220.0) * 1.2;
    float disk = smoothstep(0.9986, 0.99935, sunDot);
    col += uSunCol * halo * smoothstep(-0.12, 0.03, h);
    col += vec3(1.0, 0.96, 0.86) * disk * 4.5 * smoothstep(-0.06, 0.02, h);

    // clouds
    if (h > 0.01) {
      vec2 cuv = d.xz / (h + 0.18) * 1.35 + vec2(uTime * 0.004, uTime * 0.0015);
      float cl = fbm(cuv);
      float cloud = smoothstep(0.52, 0.78, cl) * smoothstep(0.01, 0.22, h) * 0.6;
      vec3 cloudCol = mix(vec3(0.10,0.10,0.18), uSunCol * 1.15, pow(sunDot, 2.5) * 0.85 + 0.15);
      col = mix(col, cloudCol, cloud * (1.0 - uNight * 0.45));
    }

    // stars
    if (uNight > 0.15 && h > 0.02) {
      vec2 sp = vec2(atan(d.z, d.x) * 42.0, asin(clamp(h, -1.0, 1.0)) * 72.0);
      vec2 cell = floor(sp);
      float r = hash(cell);
      float star = step(0.988, r) * smoothstep(0.12, 0.0, length(fract(sp) - 0.5));
      float tw = 0.65 + 0.35 * sin(uTime * 2.0 + r * 100.0);
      col += vec3(0.85, 0.92, 1.0) * star * tw * uNight * smoothstep(0.02, 0.25, h);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class SkySystem {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.time = 18.3; // golden hour default
    this.autoTime = true;
    this.timeScale = 1 / 240; // full day in ~4 minutes real time

    this.sunDir = new THREE.Vector3(-1, 0.05, -0.25).normalize();

    const skyGeo = new THREE.SphereGeometry(2600, 48, 32);
    this.uniforms = {
      uTop: { value: new THREE.Color() },
      uHor: { value: new THREE.Color() },
      uBot: { value: new THREE.Color() },
      uSunCol: { value: new THREE.Color() },
      uSunDir: { value: this.sunDir },
      uNight: { value: 0 },
      uTime: { value: 0 },
    };
    this.mesh = new THREE.Mesh(skyGeo, new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    // Weather dimming multipliers (driven by the Weather system)
    this.dim = 1; this.hemiDim = 1; this.fogMul = 1;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 900;
    this.sun.shadow.camera.left = -230;
    this.sun.shadow.camera.right = 230;
    this.sun.shadow.camera.top = 230;
    this.sun.shadow.camera.bottom = -230;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0x9db6e0, 0x5c3142, 0.8);
    scene.add(this.hemi);

    this.fog = new THREE.FogExp2(0xc96b80, 0.00135);
    scene.fog = this.fog;

    this.update(0);
  }

  setTime(t) {
    this.time = ((t % 24) + 24) % 24;
    this.update(0);
  }

  update(dt) {
    if (this.autoTime) this.time = (this.time + dt * this.timeScale) % 24;
    this.uniforms.uTime.value += dt;
    const k = sampleKeys(this.time);
    const phase = ((this.time - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(phase), Math.sin(phase), -0.28).normalize();

    this.uniforms.uTop.value.copy(k.top);
    this.uniforms.uHor.value.copy(k.hor);
    this.uniforms.uBot.value.copy(k.bot);
    this.uniforms.uSunCol.value.copy(k.sun);
    const night = 1 - smoothstep(-0.08, 0.14, this.sunDir.y);
    this.uniforms.uNight.value = night;

    this.sun.position.copy(this.sunDir).multiplyScalar(420);
    this.sun.color.copy(k.sun);
    this.sun.intensity = k.sunI * this.dim;
    this.hemi.color.copy(k.hemiSky);
    this.hemi.groundColor.copy(k.hemiGnd);
    this.hemi.intensity = k.hemiI * this.hemiDim;
    this.fog.color.copy(k.fog);
    this.fog.density = lerp(0.00145, 0.00105, smoothstep(0, 0.4, this.sunDir.y)) * this.fogMul;
    this.renderer.toneMappingExposure = k.exp;

    this.nightFactor = night;
    this.dayFactor = 1 - night;
    this.onUpdate?.(night, k);
  }

  getClock() {
    const h = Math.floor(this.time);
    const m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  getPeriodName() {
    const t = this.time;
    if (t < 5) return 'ليل';
    if (t < 7.5) return 'شروق';
    if (t < 16) return 'نهار';
    if (t < 19.6) return 'غروب';
    return 'ليل نيوني';
  }
}
