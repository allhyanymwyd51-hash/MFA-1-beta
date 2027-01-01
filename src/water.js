import * as THREE from 'three';

const WATER_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying float vWave;
  void main() {
    vec3 p = position;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    float w =
      sin(wp.x * 0.055 + uTime * 1.15) * 0.32 +
      sin(wp.z * 0.083 - uTime * 0.92 + wp.x * 0.02) * 0.22 +
      sin((wp.x + wp.z) * 0.14 + uTime * 1.6) * 0.08;
    wp.y += w;
    vWave = w;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir, uSkyCol, uHorCol, uDeepCol, uShallowCol;
  uniform float uNight;
  varying vec3 vWorld;
  varying float vWave;

  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
  }
  void main() {
    vec3 V = normalize(cameraPosition - vWorld);
    // perturbed normal from layered ripples
    vec2 uv = vWorld.xz * 0.11;
    float n1 = noise(uv + vec2(uTime * 0.35, -uTime * 0.22));
    float n2 = noise(uv * 2.3 - vec2(uTime * 0.28, uTime * 0.4));
    vec3 N = normalize(vec3((n1 - 0.5) * 0.28 + cos(vWorld.x * 0.055 + uTime * 1.15) * 0.045,
                            1.0,
                            (n2 - 0.5) * 0.28 + cos(vWorld.z * 0.083 - uTime * 0.92) * 0.04));

    // distance from coast (west coast x=-215, south coast z=345)
    float coastDist = min(max(vWorld.x + 215.0, 0.0), max(345.0 - vWorld.z, 0.0));
    float shallow = 1.0 - smoothstep(0.0, 90.0, coastDist);
    vec3 base = mix(uDeepCol, uShallowCol, shallow * 0.85);

    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    vec3 col = mix(base, mix(uHorCol, uSkyCol, 0.55), clamp(fres * 0.82, 0.0, 0.9));

    // sun sparkle / glitter path
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 180.0) * 2.2 + pow(max(dot(N, H), 0.0), 28.0) * 0.28;
    col += vec3(1.0, 0.85, 0.65) * spec * (1.0 - uNight * 0.85);

    // neon city reflection shimmer near beach at night
    float neon = (0.5 + 0.5 * sin(vWorld.z * 0.07 + uTime * 1.5)) * shallow * uNight;
    col += vec3(1.0, 0.25, 0.6) * neon * 0.22 * (0.6 + 0.4 * n2);

    // shoreline foam
    float foam = (1.0 - smoothstep(0.0, 12.0, coastDist)) *
                 smoothstep(0.48, 0.72, sin(coastDist * 0.9 - uTime * 2.2 + n1 * 3.0) * 0.5 + 0.5);
    col = mix(col, vec3(0.9, 0.96, 1.0), foam * 0.65);

    float dist = length(cameraPosition.xz - vWorld.xz);
    col = mix(col, uHorCol, smoothstep(700.0, 2200.0, dist) * 0.7);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class Ocean {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(4200, 4200, 120, 120);
    geo.rotateX(-Math.PI / 2);
    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-1, 0.1, -0.25) },
      uSkyCol: { value: new THREE.Color(0x28326f) },
      uHorCol: { value: new THREE.Color(0xff6b8b) },
      uDeepCol: { value: new THREE.Color(0x06344d) },
      uShallowCol: { value: new THREE.Color(0x0e8fa3) },
      uNight: { value: 0 },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
      uniforms: this.uniforms, fog: false,
    }));
    this.mesh.position.set(0, -1.35, 0);
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }

  update(dt, sky) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uSunDir.value.copy(sky.sunDir);
    this.uniforms.uSkyCol.value.copy(sky.uniforms.uTop.value);
    this.uniforms.uHorCol.value.copy(sky.uniforms.uHor.value);
    this.uniforms.uNight.value = sky.nightFactor;
    this.uniforms.uDeepCol.value.setHex(0x06344d).lerp(new THREE.Color(0x020c1c), sky.nightFactor * 0.8);
    this.uniforms.uShallowCol.value.setHex(0x0e8fa3).lerp(new THREE.Color(0x07283e), sky.nightFactor * 0.75);
    this.mesh.position.x = sky.mesh.position.x;
    this.mesh.position.z = sky.mesh.position.z;
  }
}
