import * as THREE from 'three';
import { clamp, damp, lerp, rand, wrapAngle, resolveCollisions } from './utils.js';
import { createEnvironmentTexture } from './textures.js';
import { SkySystem } from './sky.js';
import { Ocean } from './water.js';
import { World, XS, ZS, WORLD } from './world.js';
import { Effects } from './effects.js';
import { AudioEngine, RADIO_STATIONS } from './audio.js';
import { HUD } from './hud.js';
import { Player } from './player.js';
import { Pedestrians } from './pedestrians.js';
import { Vehicle, CAR_TYPES } from './vehicles.js';
import { MissionManager } from './missions.js';
import { Weather } from './weather.js';
import { CityLife } from './life.js';
import { Shops } from './shops.js';
import { Helicopter, makeHelipad } from './heli.js';

const SAVE_KEY = 'vice_horizon_save_v1';
const CAMERA_MODES = [
  { dist: 8.8, height: 3.6, fov: 60, label: ' chase' },
  { dist: 6.2, height: 2.5, fov: 64, label: ' close' },
  { dist: 0.0, height: 1.35, fov: 70, label: ' hood' },
  { dist: 13.5, height: 6.2, fov: 58, label: ' cinematic' },
];

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.isMobile = matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && Math.min(window.innerWidth, window.innerHeight) < 820);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobile,
      powerPreference: this.isMobile ? 'default' : 'high-performance',
    });
    this.renderer.setClearColor(0x0a0d18, 1);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.paused = true;
      this.hud?.toast('⚠️ انقطع سياق WebGL — أعد فتح اللعبة', 'warn', 9000);
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.15, 3200);
    this.envMap = createEnvironmentTexture(this.renderer);
    this.scene.environment = this.envMap;

    this.sky = new SkySystem(this.scene, this.renderer);
    this.ocean = new Ocean(this.scene);
    this.world = new World(this.scene, this.renderer, this.envMap);
    this.effects = new Effects(this.scene, this.camera, this.renderer, { lite: this.isMobile });
    this.audio = new AudioEngine();
    this.hud = new HUD();
    this.player = new Player(this.scene);
    this.pedestrians = new Pedestrians(this.scene, this.world, this.isMobile ? 26 : 44);
    this.missions = new MissionManager(this);
    this.weather = new Weather(this.scene, this.sky, this.audio, this.world, { drops: this.isMobile ? 650 : 1300 });
    this.cityLife = new CityLife(this.scene);
    this.shops = new Shops(this.scene);

    this.cars = [];
    this.policeCars = [];
    this.tokens = [];
    this.cash = 0;
    this.wanted = 0;
    this.wantedHeat = 0;
    this.wantedCooldown = 0;
    this.policeShootTimer = 0;
    this.elapsed = 0;
    this.started = false;
    this.paused = false;
    this.pendingNextMission = 0;
    this.saveTimer = 0;
    this.cameraYaw = Math.PI;
    this.cameraPitch = 0.07;
    this.cameraMode = 0;
    this.mouseActive = 0;
    this.camSensitivity = 1;
    this.keys = new Set();
    this.mouseDown = false;
    this.playerVehicle = null;
    this.lastTime = performance.now();
    this.helis = [];
    this.gangDestroyed = 0;
    this.gangBeams = [];
    this._nearShop = null;
    this._prevEdge = { E: false, Y: false, D1: false, D2: false };
    this._stepTimer = 0;
    this.showFps = false;
    this.renderScale = 1;
    this._basePR = Math.min(window.devicePixelRatio || 1, 1.75);
    this.weather.onChange = (name, type) => {
      this.hud.toast(`🌤️ الطقس: ${name}`, 'info', 2400);
      const sel = document.getElementById('weather-select');
      if (sel) sel.value = type;
    };

    this._createWaypointMarker();
    this._spawnInitialVehicles();
    this._spawnTokens();
    this._bindInputs();
    this._bindUI();
    this.sky.onUpdate = (night) => {
      if (this.effects.bloom) this.effects.bloom.strength = (this.effects.quality === 'high' ? 0.34 : 0.22) + night * 0.42;
    };
    // Night neon menu backdrop
    this.sky.setTime(20.45);
    this.renderer.setPixelRatio(this._basePR);
    if (this.isMobile) this.setQuality('low');
    this.sky.update(0);

    window.addEventListener('resize', () => this._onResize());
    requestAnimationFrame((t) => this._loop(t));
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.effects.resize(w, h);
  }

  _createWaypointMarker() {
    const group = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 130, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd452, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    beam.position.y = 65;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 2.8, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd452, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.2;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85),
      new THREE.MeshBasicMaterial({ color: 0xffe27a, toneMapped: false })
    );
    diamond.position.y = 4.2;
    group.add(beam, ring, diamond);
    group.visible = false;
    this.scene.add(group);
    this.waypoint = { group, ring, diamond, beam };
  }

  _spawnVehicle(type, x, z, heading, opts = {}) {
    const v = new Vehicle(this.scene, type, x, z, heading, { ...opts, envMap: this.envMap });
    this.cars.push(v);
    if (v.driver === 'police') this.policeCars.push(v);
    return v;
  }

  _spawnInitialVehicles() {
    // Signature starter supercar right next to the player on Ocean Drive
    this.starterCar = this._spawnVehicle('cheetah', -161.5, 61, 0, { color: 0xff2e6b });

    const trafficTypes = this.isMobile
      ? ['sentinel', 'sabre', 'buffalo', 'van', 'taxi', 'pickup']
      : ['sentinel', 'sabre', 'buffalo', 'banshee', 'van', 'cheetah', 'taxi', 'taxi', 'pickup', 'diablo'];
    // Traffic cars on right-hand lanes of random road segments
    const trafficCount = this.isMobile ? 14 : 26;
    for (let i = 0; i < trafficCount; i++) {
      const alongX = Math.random() < 0.5;
      let x, z, h;
      if (alongX) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        z = ZS[Math.floor(rand(0, ZS.length))] - dir * 3.8;
        x = rand(XS[0] + 20, XS[XS.length - 1] - 20);
        h = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        const dir = Math.random() < 0.5 ? 1 : -1;
        x = XS[Math.floor(rand(0, XS.length))] + dir * 3.8;
        z = rand(ZS[0] + 20, ZS[ZS.length - 1] - 20);
        h = dir > 0 ? 0 : Math.PI;
      }
      if (this.world._insideBuilding(x, z, 2.5)) continue;
      const type = trafficTypes[Math.floor(rand(0, trafficTypes.length))];
      this._spawnVehicle(type, x, z, h, { driver: 'traffic' });
    }
    // Parked cars along street curbs
    const parkedCount = this.isMobile ? 8 : 14;
    for (let i = 0; i < parkedCount; i++) {
      const x = XS[Math.floor(rand(0, XS.length))] + (Math.random() < 0.5 ? -11.2 : 11.2);
      const z = rand(ZS[0] + 25, ZS[ZS.length - 1] - 25);
      if (this.world._insideBuilding(x, z, 2.2)) continue;
      const type = trafficTypes[Math.floor(rand(0, trafficTypes.length))];
      this._spawnVehicle(type, x, z, rand(0, Math.PI * 2));
    }
    this._spawnHelis();
  }

  _spawnHelis() {
    const spots = [
      { x: -150, z: 30, fallback: [[-150, 40], [-144, 55], [-156, 90]] },
      { x: 272, z: -62, fallback: [[272, -50], [264, -76], [257, -46]] },
    ];
    for (const s of spots) {
      let px = s.x, pz = s.z;
      if (this.world._insideBuilding(px, pz, 6)) {
        const alt = s.fallback.find(([fx, fz]) => !this.world._insideBuilding(fx, fz, 6));
        if (!alt) continue;
        px = alt[0]; pz = alt[1];
      }
      makeHelipad(this.scene, px, pz);
      this.helis.push(new Helicopter(this.scene, px, pz, 0, this.envMap));
    }
  }

  _spawnTokens() {
    const spots = [
      [-176, -250], [-176, -5], [-176, 190], [-100, -135], [-35, 60],
      [30, -265], [95, 125], [160, -70], [225, 60], [290, -135],
      [-35, 255], [160, 255],
    ];
    const geo = new THREE.OctahedronGeometry(0.7);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff5eb8, toneMapped: false });
    const ringGeo = new THREE.TorusGeometry(1.1, 0.05, 6, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x22e3ff, toneMapped: false });
    for (const [x, z] of spots) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(geo, mat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      g.add(core, ring);
      g.position.set(x, 1.6, z);
      this.scene.add(g);
      this.tokens.push({ x, z, mesh: g, taken: false, phase: rand(0, 6.28) });
    }
  }

  _bindInputs() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (!this.started || this.paused) {
        if (e.code === 'Escape' && this.started) this.togglePause();
        return;
      }
      switch (e.code) {
        case 'KeyR': {
          const s = this.audio.cycleRadio();
          this.hud.toast(`📻 ${s}`, 'info', 1800);
          break;
        }
        case 'KeyC':
          this.cameraMode = (this.cameraMode + 1) % CAMERA_MODES.length;
          this.hud.toast(`زاوية الكاميرا: ${['خلفية', 'قريبة', 'من السيارة', 'سينمائية'][this.cameraMode]}`, 'info', 1500);
          break;
        case 'Tab': {
          const name = this.player.switchCharacter();
          this.hud.toast(`الشخصية: ${name}`, 'info', 1600);
          break;
        }
        case 'KeyT':
          this.sky.setTime((this.sky.time + 4) % 24);
          this.hud.toast(`الوقت: ${this.sky.getClock()}`, 'info', 1500);
          break;
        case 'KeyM': {
          const m = this.audio.toggleMute();
          this.hud.toast(m ? '🔇 تم كتم الصوت' : '🔊 تم تشغيل الصوت', 'info', 1500);
          break;
        }
        case 'KeyH':
          if (this.playerVehicle) this.audio.playHorn();
          break;
        case 'Escape': this.togglePause(); break;
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    // Mouse look (pointer lock preferred, drag fallback)
    this.canvas.addEventListener('click', () => {
      if (this.started && !this.paused && document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock?.();
      }
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.started || this.paused) return;
      if (document.pointerLockElement === this.canvas || this.mouseDown) {
        this.cameraYaw -= e.movementX * 0.0024 * this.camSensitivity;
        this.cameraPitch = clamp(this.cameraPitch + e.movementY * 0.0018 * this.camSensitivity, -0.22, 0.55);
        this.mouseActive = 2.2;
      }
    });
    window.addEventListener('mousedown', (e) => { if (e.target === this.canvas) this.mouseDown = true; });
    window.addEventListener('mouseup', () => { this.mouseDown = false; });
    this._bindTouch();
  }

  _bindTouch() {
    if (!('ontouchstart' in window)) return;
    document.getElementById('touch-controls').classList.remove('hidden');
    const stick = document.getElementById('touch-stick');
    const knob = document.getElementById('touch-knob');
    const maxR = 42;
    const move = (cx, cy) => {
      const r = stick.getBoundingClientRect();
      let dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      this.touchX = dx / maxR;
      this.touchY = -dy / maxR;
    };
    stick.addEventListener('touchstart', (e) => { move(e.touches[0].clientX, e.touches[0].clientY); });
    stick.addEventListener('touchmove', (e) => { e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); });
    stick.addEventListener('touchend', () => { this.touchX = 0; this.touchY = 0; knob.style.transform = ''; });
    document.querySelectorAll('.tbtn').forEach((btn) => {
      const code = btn.dataset.key;
      btn.addEventListener('touchstart', (e) => { e.preventDefault(); this.keys.add(code); });
      btn.addEventListener('touchend', (e) => { e.preventDefault(); this.keys.delete(code); });
    });
  }

  _bindUI() {
    const $ = (id) => document.getElementById(id);
    const hasSave = !!localStorage.getItem(SAVE_KEY);
    $('btn-continue').hidden = !hasSave;
    $('btn-play').addEventListener('click', () => this.start(false));
    $('btn-continue').addEventListener('click', () => this.start(true));
    $('btn-resume').addEventListener('click', () => this.togglePause(false));

    const setSliderVal = (slider, out, fmt) => {
      slider.addEventListener('input', () => { out.textContent = fmt(slider.value); });
    };
    $('time-slider').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      this.sky.setTime(v);
      $('time-slider-val').textContent = this.sky.getClock();
    });
    $('vol-slider').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      this.audio.setVolume(v);
      $('vol-slider-val').textContent = `${Math.round(v * 100)}%`;
    });
    $('cam-sens-slider').addEventListener('input', (e) => {
      this.camSensitivity = parseFloat(e.target.value);
      $('cam-sens-val').textContent = this.camSensitivity.toFixed(1);
    });
    $('weather-select').addEventListener('change', (e) => {
      this.weather.set(e.target.value);
      e.target.blur();
    });
    $('render-scale').addEventListener('change', (e) => {
      this.renderScale = parseFloat(e.target.value);
      this._applyPixelRatio();
      e.target.blur();
    });
    $('fps-toggle').addEventListener('change', (e) => {
      this.showFps = e.target.checked;
    });
    $('quality-select').addEventListener('change', (e) => this.setQuality(e.target.value));
    $('btn-reset').addEventListener('click', () => {
      localStorage.removeItem(SAVE_KEY);
      this.cash = 0;
      this.wanted = 0;
      this.wantedHeat = 0;
      this.player.setPosition(-160, 55);
      this.player.weapons.smg.owned = false;
      this.player.weapons.smg.ammo = 0;
      this.player.equip('pistol');
      this.gangDestroyed = 0;
      this.sky.setTime(18.3);
      this.missions.index = 0;
      this.togglePause(false);
      this.hud.toast('تمت إعادة تعيين التقدم', 'info');
    });
  }

  setQuality(q) {
    this.effects.setQuality(q);
    this.renderer.shadowMap.enabled = q !== 'low';
    this._basePR = Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.75 : q === 'medium' ? 1.25 : 1);
    this._applyPixelRatio();
    this.sky.sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    this.sky.sun.shadow.map?.dispose();
    this.sky.sun.shadow.map = null;
    this.renderer.shadowMap.needsUpdate = true;
  }

  _applyPixelRatio() {
    this.renderer.setPixelRatio((this._basePR ?? 1) * (this.renderScale ?? 1));
  }

  start(loadSave) {
    this.audio.init();
    this.started = true;
    this.introTimer = this.introTotal = 3.4;
    document.getElementById('title-screen').classList.remove('active');
    this.hud.show();
    if (loadSave) this.loadGame();
    else {
      this.player.setPosition(-160, 55);
      this.cash = 0;
      this.sky.setTime(18.3);
      this.pendingNextMission = 2.5;
      this.hud.toast('أهلاً بك في ليونيدا! اركب السيارة الحمراء وابدأ المهمة', 'info', 5500);
    }
    document.getElementById('time-slider').value = this.sky.time.toFixed(1);
    document.getElementById('time-slider-val').textContent = this.sky.getClock();
    if (document.pointerLockElement !== this.canvas) this.canvas.requestPointerLock?.();
  }

  togglePause(force) {
    this.paused = force !== undefined ? force : !this.paused;
    const screen = document.getElementById('pause-screen');
    screen.classList.toggle('active', this.paused);
    if (this.paused) {
      if (document.pointerLockElement) document.exitPointerLock?.();
      this.audio.update(0.016, { paused: true });
      document.getElementById('time-slider').value = this.sky.time.toFixed(1);
      document.getElementById('time-slider-val').textContent = this.sky.getClock();
      this.saveGame();
    } else {
      this.canvas.requestPointerLock?.();
    }
  }

  saveGame() {
    try {
      const p = this.playerVehicle || this.player;
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        cash: Math.floor(this.cash),
        x: p.x, z: p.z,
        time: this.sky.time,
        missionIndex: this.missions.index,
        completed: this.missions.completed,
        character: this.player.index,
        health: this.player.health,
        armor: this.player.armor,
        smgOwned: this.player.weapons.smg.owned,
        smgAmmo: this.player.weapons.smg.ammo,
        weapon: this.player.weapon,
      }));
    } catch { /* ignore storage errors */ }
  }

  loadGame() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (!s) return;
      this.cash = s.cash || 0;
      this.sky.setTime(s.time ?? 18.3);
      this.missions.index = s.missionIndex || 0;
      this.missions.completed = s.completed || 0;
      this.player.index = s.character || 0;
      this.player.health = s.health ?? 100;
      this.player.armor = s.armor ?? 50;
      if (s.smgOwned) {
        this.player.weapons.smg.owned = true;
        this.player.weapons.smg.ammo = s.smgAmmo ?? 120;
      }
      if (s.weapon) this.player.equip(s.weapon);
      if (this.playerVehicle) this.exitVehicle();
      this.player.setPosition(s.x ?? -160, s.z ?? 55);
      this.pendingNextMission = 2;
      this.hud.toast('تم تحميل تقدمك بنجاح — أهلاً بعودتك!', 'cash', 4000);
    } catch { /* ignore */ }
  }

  addCash(amount) {
    this.cash += amount;
    this.hud.toast(`+$${amount.toLocaleString('en-US')}`, 'cash', 2200);
  }

  setWanted(level, force = false) {
    const old = this.wanted;
    this.wanted = clamp(Math.round(level), 0, 5);
    this.wantedCooldown = 0;
    this.wantedHeat = Math.max(this.wantedHeat, this.wanted * 30);
    if (this.wanted > old || (force && this.wanted > 0)) {
      this.audio.playWanted();
      this.hud.toast(`⚠ مستوى المطلوبية: ${'★'.repeat(this.wanted)}`, 'warn', 3200);
    }
  }

  addCrime(heat) {
    this.wantedHeat = clamp(this.wantedHeat + heat, 0, 160);
    const level = clamp(Math.floor(this.wantedHeat / 28), 0, 5);
    if (level > this.wanted) this.setWanted(level);
  }

  toggleVehicle() {
    if (this.playerVehicle) {
      this.exitVehicle();
      return;
    }
    // Find closest vehicle within 4.2m (helicopters: 6.5m)
    let best = null, bestD = 4.2;
    for (const c of this.cars) {
      if (c.destroyed) continue;
      const d = Math.hypot(c.x - this.player.x, c.z - this.player.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    for (const h of this.helis) {
      if (h.destroyed || h.y > 1.2) continue;
      const d = Math.hypot(h.x - this.player.x, h.z - this.player.z);
      if (d < 6.5 && (!best || d < bestD)) { bestD = d; best = h; }
    }
    if (!best) return;
    // If it's a police car, hijacking raises heat
    if (best.driver === 'police') this.addCrime(30);
    best.driver = 'player';
    this.playerVehicle = best;
    this.player.inVehicle = best;
    this.player.syncVisible();
    this.cameraYaw = wrapAngle(best.heading + Math.PI);
    if (best.isHeli) {
      best.engineOn = true;
      this.hud.toast('🚁 VICE MAVERICK · SPACE صعود · SHIFT هبوط · E نزول عند الأرض', 'info', 4200);
    } else {
      if (best === this.starterCar || best.type === 'police') best.enableHeadlights(true);
      this.audio.playDoor();
      this.hud.toast(`${best.spec.name} · اضغط E للنزول`, 'info', 2200);
    }
  }

  exitVehicle() {
    const v = this.playerVehicle;
    if (!v) return;
    if (v.isHeli && v.y > 2.2) {
      this.hud.toast('اهبط أولاً — استمر بضغط SHIFT حتى تلمس الأرض', 'warn', 2600);
      return;
    }
    if (v.isHeli) v.engineOn = false;
    const pos = v.getExitWorld();
    this.player.setPosition(pos.x, pos.z);
    this.player.heading = v.heading;
    this.player.inVehicle = null;
    v.driver = null;
    v.enableHeadlights(false);
    this.playerVehicle = null;
    this.cameraYaw = wrapAngle(v.heading + Math.PI);
    this.audio.playDoor();
    // If exiting a stolen police car, keep heat
  }

  _interact() {
    if (!this.started || this.paused) return;
    if (this._nearShop) {
      this._shopAction(this._nearShop);
      return;
    }
    this.toggleVehicle();
  }

  _shopAction(shop) {
    if (shop.id === 'garage') {
      const v = this.playerVehicle;
      if (!v || v.destroyed) return;
      if (this.cash < 250) {
        this.hud.toast('تحتاج $250 للتصليح والدهان', 'warn', 2200);
        return;
      }
      this.addCash(-250);
      v.repair();
      const colors = v.spec.colors;
      v.repaint(colors[Math.floor(rand(0, colors.length))]);
      this.audio.playDoor();
      this.hud.toast('🛠️ تم التصليح والدهان — كأنها جديدة!', 'cash', 2600);
    } else if (shop.id === 'ammu') {
      const smg = this.player.weapons.smg;
      if (!smg.owned) {
        if (this.cash < 800) {
          this.hud.toast('تحتاج $800 لشراء الرشاش', 'warn', 2200);
          return;
        }
        this.addCash(-800);
        this.player.unlockWeapon('smg');
        this.player.equip('smg');
        this.hud.toast('🔫 حصلت على رشاش فينس SMG — ذخيرة +120', 'cash', 3600);
      } else {
        if (this.cash < 150) {
          this.hud.toast('تحتاج $150 لشراء الذخيرة', 'warn', 2200);
          return;
        }
        this.addCash(-150);
        this.player.addAmmo('smg', 120);
        this.hud.toast('🔫 ذخيرة رشاش +120', 'cash', 2200);
      }
      this.audio.playPickup();
    } else if (shop.id === 'hospital') {
      if (!this.player.alive) return;
      if (this.player.health >= 100 && this.player.armor >= 50) {
        this.hud.toast('صحتك ممتازة بالفعل!', 'info', 1800);
        return;
      }
      if (this.cash >= 100) this.addCash(-100);
      this.player.health = 100;
      this.player.armor = Math.max(this.player.armor, 50);
      this.audio.playPickup();
      this.hud.toast('🏥 تم العلاج — صحتك 100 ودرع 50', 'cash', 2600);
    }
  }

  spawnGangCars(n) {
    this.gangDestroyed = 0;
    for (const gb of this.gangBeams) {
      this.scene.remove(gb.beam);
      gb.beam.geometry.dispose();
      gb.beam.material.dispose();
    }
    this.gangBeams.length = 0;
    const p = this.playerVehicle || this.player;
    let placed = 0;
    let tries = 0;
    while (placed < n && tries < 90) {
      tries++;
      const a = Math.random() * Math.PI * 2;
      const d = 40 + Math.random() * 75;
      const x = clamp(p.x + Math.cos(a) * d, WORLD.minX + 25, WORLD.maxX - 25);
      const z = clamp(p.z + Math.sin(a) * d, WORLD.minZ + 25, WORLD.maxZ - 25);
      if (this.world._insideBuilding(x, z, 3)) continue;
      const v = this._spawnVehicle('sentinel', x, z, rand(0, Math.PI * 2), { color: 0xc41f3e, gang: true });
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 9, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xff2e50, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })
      );
      beam.position.set(v.x, 5.5, v.z);
      this.scene.add(beam);
      this.gangBeams.push({ v, beam });
      placed++;
    }
    if (placed) this.hud.toast('سيارات العصابة الحمراء معلّمة بأعمدة حمراء — دمّرها!', 'warn', 4200);
  }

  _fireWeapon() {
    const p = this.player;
    const w = p.weaponDef;
    if (p.fireCooldown > 0 || p.inVehicle || !p.alive) return;
    if (w.ammo !== Infinity && w.ammo <= 0) {
      p.equip('pistol');
      this.hud.toast('نفدت ذخيرة الرشاش — عدنا للمسدس', 'warn', 2000);
      return;
    }
    p.fireCooldown = w.rate;
    if (w.ammo !== Infinity) w.ammo--;
    this.audio.playGunshot();
    this.addCrime(8);
    this.pedestrians.panic(p.x, p.z, 24);
    const dirX = -Math.sin(this.cameraYaw), dirZ = -Math.cos(this.cameraYaw);
    const ox = p.x + dirX * 0.5, oz = p.z + dirZ * 0.5;
    this.effects.emitMuzzle(ox, 1.45, oz, dirX, dirZ);
    this.effects.addShake(0.12);

    // Ray vs vehicles
    let hit = null, hitDist = 65;
    for (const c of this.cars) {
      if (c.destroyed) continue;
      const dx = c.x - ox, dz = c.z - oz;
      const along = dx * dirX + dz * dirZ;
      if (along <= 0 || along > hitDist) continue;
      const perp = Math.abs(dx * -dirZ + dz * dirX);
      if (perp < 1.65) { hit = c; hitDist = along; }
    }
    if (hit) {
      const isPolice = hit.driver === 'police';
      hit.damage(isPolice ? w.dmg * 1.6 : w.dmg, this.world, this.effects, this.audio);
      if (isPolice) this.addCrime(24);
      this.effects.emitSparks(ox + dirX * hitDist, 0.9, oz + dirZ * hitDist, 8);
      this.pedestrians.panic(hit.x, hit.z, 16);
      return;
    }
    // Ray vs pedestrians
    for (const ped of this.pedestrians.peds) {
      if (ped.state === 'down') continue;
      const dx = ped.x - ox, dz = ped.z - oz;
      const along = dx * dirX + dz * dirZ;
      if (along <= 0 || along > hitDist) continue;
      const perp = Math.abs(dx * -dirZ + dz * dirX);
      if (perp < 0.8) { this.pedestrians.hit(ped.x, ped.z, 0.95); this.addCrime(30); break; }
    }
  }

  _getInput() {
    const k = this.keys;
    let moveX = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let moveY = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (this.touchX || this.touchY) { moveX += this.touchX || 0; moveY += this.touchY || 0; }
    return {
      moveX: clamp(moveX, -1, 1),
      moveY: clamp(moveY, -1, 1),
      sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
      jump: k.has('Space'),
      fire: k.has('KeyF'),
      handbrake: k.has('Space'),
    };
  }

  _updateVehicleInteractions(dt) {
    const p = this.player;
    const pv = this.playerVehicle;
    // vehicle-vehicle collisions
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i];
      if (a.destroyed) continue;
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j];
        if (b.destroyed) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minD = (a.spec.w + b.spec.w) * 0.55;
        if (dist >= minD || dist < 0.001) continue;
        const nx = dx / dist, nz = dz / dist, push = (minD - dist) * 0.5;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rel > 0) {
          const imp = rel * 0.42;
          a.vx -= nx * imp; a.vz -= nz * imp;
          b.vx += nx * imp; b.vz += nz * imp;
          if (rel > 8) {
            const hit = rel * 0.55;
            a.damage(hit, this.world, this.effects, this.audio);
            b.damage(hit, this.world, this.effects, this.audio);
            this.effects.emitSparks((a.x + b.x) / 2, 0.7, (a.z + b.z) / 2, 8);
            if (a === pv || b === pv) {
              this.effects.addShake(clamp(rel / 55, 0.1, 0.5));
              this.audio.playCrash(rel / 30);
              this.addCrime(6);
            }
          }
        }
      }
      // vehicle vs on-foot player
      if (!pv && p.alive && a.speed > 3.2) {
        const d = Math.hypot(a.x - p.x, a.z - p.z);
        if (d < 1.65) {
          const impact = Math.abs(a.speed);
          p.takeDamage(impact * 1.6);
          const nx = (p.x - a.x) / Math.max(d, 0.01), nz = (p.z - a.z) / Math.max(d, 0.01);
          p.x += nx * 2.2; p.z += nz * 2.2;
          this.effects.addShake(0.35);
          this.audio.playCrash(0.5);
          if (a.driver === 'player') this.addCrime(8);
        }
      }
      // vehicle vs pedestrians
      if (Math.abs(a.speed) > 4.5) {
        const hits = this.pedestrians.hit(a.x, a.z, 1.9);
        if (hits > 0) {
          this.pedestrians.panic(a.x, a.z, 20);
          if (a === pv) {
            this.addCrime(18 * hits);
            this.effects.addShake(0.15);
            this.hud.toast('⚠ صدمت أحد المارّة! اهرب قبل وصول الشرطة', 'warn', 2800);
          }
        }
      }
      // remove destroyed cars from arrays after explosion
    }
    this.cars = this.cars.filter((c) => !c.destroyed);
    this.policeCars = this.policeCars.filter((c) => !c.destroyed);
  }

  _updateWanted(dt) {
    const px = this.playerVehicle ? this.playerVehicle.x : this.player.x;
    const pz = this.playerVehicle ? this.playerVehicle.z : this.player.z;
    let nearestCop = Infinity;
    for (const c of this.policeCars) {
      nearestCop = Math.min(nearestCop, Math.hypot(c.x - px, c.z - pz));
    }
    if (this.wanted > 0) {
      if (nearestCop > 62) {
        this.wantedCooldown += dt;
        if (this.wantedCooldown > 11) {
          this.wanted = Math.max(0, this.wanted - 1);
          this.wantedCooldown = 0;
          this.wantedHeat = this.wanted * 28;
          if (this.wanted === 0) this.hud.toast('تم الإفلات من الشرطة ✓', 'cash', 3000);
          else this.hud.toast(`انخفض مستوى المطلوبية إلى ${this.wanted} ★`, 'info', 2200);
        }
      } else {
        this.wantedCooldown = Math.max(0, this.wantedCooldown - dt * 1.5);
      }
      // Police close-range fire
      this.policeShootTimer -= dt;
      if (this.wanted >= 3 && nearestCop < 14 && this.policeShootTimer <= 0) {
        this.policeShootTimer = 1.8;
        this.player.takeDamage(3.5);
        this.effects.addShake(0.12);
        this.audio.playGunshot();
      }
    } else {
      this.wantedHeat = Math.max(0, this.wantedHeat - dt * 4);
    }

    // spawn police cruisers based on wanted level
    const target = this.wanted > 0 ? Math.min(6, this.wanted + (this.wanted >= 4 ? 1 : 0)) : 0;
    if (this.policeCars.length < target) {
      const spawn = this._findPoliceSpawn(px, pz);
      if (spawn) this._spawnVehicle('police', spawn.x, spawn.z, spawn.h, { driver: 'police', color: 0x14161c });
    }
    // despawn far police when calm
    if (this.wanted === 0) {
      for (const c of this.policeCars) {
        if (Math.hypot(c.x - px, c.z - pz) > 120) { c.destroyed = true; this.scene.remove(c.mesh); }
      }
      this.policeCars = this.policeCars.filter((c) => !c.destroyed);
      this.cars = this.cars.filter((c) => !c.destroyed);
    }
    return nearestCop;
  }

  _findPoliceSpawn(px, pz) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const onX = Math.random() < 0.5;
      let x, z, h;
      if (onX) {
        z = ZS[Math.floor(rand(0, ZS.length))];
        x = rand(XS[0] + 10, XS[XS.length - 1] - 10);
        h = Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        x = XS[Math.floor(rand(0, XS.length))];
        z = rand(ZS[0] + 10, ZS[ZS.length - 1] - 10);
        h = Math.random() < 0.5 ? 0 : Math.PI;
      }
      const d = Math.hypot(x - px, z - pz);
      if (d > 58 && d < 135 && !this.world._insideBuilding(x, z, 3)) return { x, z, h };
    }
    return null;
  }

  _updateCamera(dt) {
    const v = this.playerVehicle;
    const mode = CAMERA_MODES[this.cameraMode];
    const target = new THREE.Vector3();
    let dist = mode.dist, height = mode.height;
    if (v && v.isHeli) {
      // helicopter: high pulled-back chase cam that rises with altitude
      target.set(v.x, v.y + 1.7, v.z);
      dist = 13 + v.y * 0.14;
      height = 5.5 + v.y * 0.12;
      if (this.mouseActive <= 0 && Math.abs(v.speed) > 2.5) {
        const desired = wrapAngle(v.heading + Math.PI);
        this.cameraYaw += wrapAngle(desired - this.cameraYaw) * clamp(dt * 2.0, 0, 1);
      }
    } else if (v) {
      target.set(v.x, 1.35, v.z);
      // auto-center behind car when moving and mouse idle
      if (this.mouseActive <= 0 && Math.abs(v.speed) > 2.5) {
        const desired = wrapAngle(v.heading + Math.PI);
        this.cameraYaw += wrapAngle(desired - this.cameraYaw) * clamp(dt * 2.4, 0, 1);
      }
      if (mode.dist === 0) {
        // hood / first-person view
        const f = v.forward;
        this.camera.position.set(v.x + f.x * 0.35, 1.45, v.z + f.z * 0.35);
        const look = new THREE.Vector3(v.x + f.x * 30, 1.25 - this.cameraPitch * 12, v.z + f.z * 30);
        this.camera.lookAt(look);
        this._applyCameraShake();
        this.camera.fov = damp(this.camera.fov, mode.fov + Math.abs(v.speed) / v.spec.top * 6, 5, dt);
        this.camera.updateProjectionMatrix();
        return;
      }
      target.x += v.forward.x * 2.2;
      target.z += v.forward.z * 2.2;
    } else {
      target.set(this.player.x, 1.5 + this.player.y, this.player.z);
      dist = this.cameraMode === 3 ? 9 : this.cameraMode === 1 ? 3.2 : 5.2;
    }
    this.mouseActive = Math.max(0, this.mouseActive - dt);
    const hDist = dist * Math.cos(this.cameraPitch);
    const camX = target.x + Math.sin(this.cameraYaw) * hDist;
    const camZ = target.z + Math.cos(this.cameraYaw) * hDist;
    const camY = target.y + height + Math.sin(this.cameraPitch) * dist;

    // prevent camera from clipping into buildings
    let safe = 1;
    for (let s = 0.2; s <= 1; s += 0.1) {
      const sx = lerp(target.x, camX, s), sz = lerp(target.z, camZ, s);
      if (this.world._insideBuilding(sx, sz, 0.4)) { safe = Math.max(0.15, s - 0.15); break; }
    }
    const desiredCam = new THREE.Vector3(
      lerp(target.x, camX, safe), lerp(target.y + 0.6, camY, safe), lerp(target.z, camZ, safe)
    );
    this.camera.position.lerp(desiredCam, clamp(dt * 10, 0, 1));
    this.camera.lookAt(target);
    this._applyCameraShake();

    const targetFov = mode.fov + (v ? Math.abs(v.speed) / v.spec.top * 12 : 0);
    this.camera.fov = damp(this.camera.fov, targetFov, 5, dt);
    this.camera.updateProjectionMatrix();
    this.sky.mesh.position.copy(this.camera.position);
  }

  _applyCameraShake() {
    const s = this.effects.shake;
    if (s > 0.001) {
      this.camera.position.x += rand(-s, s) * 0.35;
      this.camera.position.y += rand(-s, s) * 0.25;
      this.camera.position.z += rand(-s, s) * 0.35;
    }
  }

  _updateTokens(dt) {
    const px = this.playerVehicle ? this.playerVehicle.x : this.player.x;
    const pz = this.playerVehicle ? this.playerVehicle.z : this.player.z;
    for (const t of this.tokens) {
      if (t.taken) continue;
      t.phase += dt * 1.6;
      t.mesh.rotation.y = t.phase;
      t.mesh.position.y = 1.6 + Math.sin(t.phase * 1.4) * 0.35;
      if (Math.hypot(px - t.x, pz - t.z) < 2.6) {
        t.taken = true;
        t.mesh.visible = false;
        this.addCash(500);
        this.audio.playPickup();
        this.hud.toast('✦ وجدت رمز فينس! +$500', 'cash', 2200);
      }
    }
  }

  _updateWaypoint(dt) {
    const m = this.missions.getHUD();
    if (m && m.target) {
      this.waypoint.group.visible = true;
      this.waypoint.group.position.set(m.target.x, 0, m.target.z);
      this.waypoint.diamond.rotation.y += dt * 2;
      this.waypoint.diamond.position.y = 4.2 + Math.sin(this.elapsed * 3) * 0.5;
      const s = 1 + Math.sin(this.elapsed * 4) * 0.12;
      this.waypoint.ring.scale.setScalar(s);
    } else this.waypoint.group.visible = false;
  }

  _updatePrompt() {
    if (this.playerVehicle?.isHeli) {
      this.hud.setPrompt('<kbd>SPACE</kbd> صعود · <kbd>SHIFT</kbd> هبوط · <kbd>E</kbd> نزول عند الأرض');
      return;
    }
    // Service points (garage / ammu / hospital)
    const focus = this.playerVehicle || this.player;
    const shop = this.shops.at(focus.x, focus.z);
    this._nearShop = null;
    if (shop && shop.id === 'garage') {
      if (this.playerVehicle && !this.playerVehicle.destroyed) {
        this._nearShop = shop;
        this.hud.setPrompt('<kbd>E</kbd> تصليح كامل + دهان جديد — $250');
        return;
      }
      if (!this.playerVehicle) {
        this.hud.setPrompt('ورشة نيون: ادخل بسيارة للتصليح والدهان');
        return;
      }
    } else if (shop && !this.playerVehicle) {
      if (shop.id === 'ammu') {
        const smg = this.player.weapons.smg;
        this._nearShop = shop;
        this.hud.setPrompt(smg.owned ? '<kbd>E</kbd> ذخيرة رشاش +120 — $150' : '<kbd>E</kbd> شراء رشاش فينس SMG — $800');
        return;
      }
      if (shop.id === 'hospital') {
        this._nearShop = shop;
        this.hud.setPrompt('<kbd>E</kbd> علاج كامل + درع — $100');
        return;
      }
    }
    if (this.playerVehicle) {
      this.hud.setPrompt('<kbd>E</kbd> انزل من السيارة · <kbd>SPACE</kbd> انجراف · <kbd>SHIFT</kbd> نيترو · <kbd>H</kbd> بوري');
      return;
    }
    let best = null, bestD = 4.2;
    for (const c of this.cars) {
      if (c.destroyed) continue;
      const d = Math.hypot(c.x - this.player.x, c.z - this.player.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    if (best) this.hud.setPrompt(`<kbd>E</kbd> ركوب ${best.spec.name}`);
    else if (this._nearestHeli()) this.hud.setPrompt('<kbd>E</kbd> ركوب المروحية 🚁');
    else this.hud.setPrompt(null);
  }

  _nearestHeli() {
    for (const h of this.helis) {
      if (h.destroyed || h.y > 1.2) continue;
      if (Math.hypot(h.x - this.player.x, h.z - this.player.z) < 6.5) return h;
    }
    return null;
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (!this.started || this.paused) {
      // gentle menu camera orbit over the neon skyline
      this.elapsed += dt;
      if (!this.started) {
        const a = this.elapsed * 0.08;
        this.camera.position.set(-190 + Math.cos(a) * 95, 58 + Math.sin(a * 0.6) * 8, -40 + Math.sin(a) * 95);
        this.camera.lookAt(80, 35, -60);
        this.sky.mesh.position.copy(this.camera.position);
        this.weather.update(dt, this.camera.position);
        this.sky.update(dt * 0.35);
        this.weather.applyFlash();
        this.ocean.update(dt, this.sky);
        this.cityLife.update(dt, this.camera.position, this.sky.nightFactor);
        this.shops.update(dt, this.camera.position);
        this.world.update(dt, this.sky, this.camera.position, this.elapsed);
      }
      this.effects.render();
      return;
    }

    this.elapsed += dt;
    const input = this._getInput();

    // Edge-triggered actions (work for both keyboard and touch buttons)
    const eNow = this.keys.has('KeyE');
    if (eNow && !this._prevEdge.E) this._interact();
    this._prevEdge.E = eNow;
    const yNow = this.keys.has('KeyY');
    if (yNow && !this._prevEdge.Y) this.weather.cycle();
    this._prevEdge.Y = yNow;
    const d1Now = this.keys.has('Digit1');
    if (d1Now && !this._prevEdge.D1) {
      if (this.player.equip('pistol')) this.hud.toast('🔫 مسدس', 'info', 1100);
    }
    this._prevEdge.D1 = d1Now;
    const d2Now = this.keys.has('Digit2');
    if (d2Now && !this._prevEdge.D2) {
      if (this.player.equip('smg')) this.hud.toast('🔫 رشاش فينس SMG', 'info', 1200);
      else this.hud.toast('لا تملك رشاشاً — اشترِه من متجر الأسلحة (علم وردي)', 'warn', 2400);
    }
    this._prevEdge.D2 = d2Now;

    // Player or vehicle update
    if (this.playerVehicle) {
      const v = this.playerVehicle;
      if (v.isHeli) {
        v.update(dt, {
          throttle: input.moveY,
          steer: input.moveX,
          lift: input.handbrake,
          descend: input.sprint,
        }, this.world, this.effects, this.sky.nightFactor);
      } else {
        const throttle = input.moveY;
        const steer = -input.moveX; // A (left, moveX=-1) => steer +1 => left turn? heading += yawRate... check below
        v.update(dt, {
          throttle, steer,
          handbrake: input.handbrake,
          nitro: input.sprint,
        }, this.world, this.effects, this.sky.nightFactor, this.audio);
      }
    } else {
      this.player.aiming = input.fire;
      this.player.update(dt, input, this.cameraYaw, this.world, this.effects);
      if (input.fire) this._fireWeapon();
      // footsteps while running
      if (this.player.alive && Math.abs(input.moveX) + Math.abs(input.moveY) > 0.35) {
        this._stepTimer -= dt;
        if (this._stepTimer <= 0) {
          this._stepTimer = input.sprint ? 0.27 : 0.4;
          this.audio.footstep();
        }
      }
      if (!this.player.alive && this.player.respawnTimer <= 0) {
        this.player.alive = true;
        this.player.health = 100;
        this.player.armor = 50;
        this.player.setPosition(-160, 55);
        this.wanted = 0; this.wantedHeat = 0;
        this.addCash(-500);
        this.hud.toast('تم نقلك إلى المستشفى · خصم $500', 'warn', 3500);
      }
    }

    // AI vehicles
    const focus = this.playerVehicle || this.player;
    for (const c of this.cars) {
      if (c.destroyed || c === this.playerVehicle) continue;
      if (c.driver === 'traffic') {
        // only simulate cars within reasonable range for performance
        if (Math.hypot(c.x - focus.x, c.z - focus.z) < 260) {
          c.updateTraffic(dt, this.world, this.effects, this.sky.nightFactor, this.audio, focus, this.cars);
        }
      } else if (c.driver === 'police') {
        c.updatePolice(dt, this.world, this.effects, this.sky.nightFactor, this.audio, focus, this.cars);
        c.mesh.userData.lights && (c.mesh.userData.lights.red.visible = true);
      }
    }

    this._updateVehicleInteractions(dt);

    // Gang mission bookkeeping (red beacon pillars)
    for (let i = this.gangBeams.length - 1; i >= 0; i--) {
      const gb = this.gangBeams[i];
      if (gb.v.destroyed) {
        this.scene.remove(gb.beam);
        gb.beam.geometry.dispose();
        gb.beam.material.dispose();
        this.gangBeams.splice(i, 1);
        continue;
      }
      gb.beam.position.set(gb.v.x, 5.5, gb.v.z);
    }
    for (const c of this.cars) {
      if (c.gang && c.destroyed && !c._gangCounted) {
        c._gangCounted = true;
        this.gangDestroyed++;
        const need = this.missions.currentStage?.count || 6;
        this.hud.toast(`💢 عصابة الحديد: ${this.gangDestroyed} / ${need}`, 'warn', 1800);
      }
    }

    const nearestCop = this._updateWanted(dt);
    this.pedestrians.update(dt, this.player, this.effects);
    this._updateTokens(dt);

    if (this.pendingNextMission > 0) {
      this.pendingNextMission -= dt;
      if (this.pendingNextMission <= 0) this.missions.startNext();
    } else this.missions.update(dt);
    this._updateWaypoint(dt);
    // Cinematic intro swoop after starting a game
    if (this.introTimer > 0) {
      this.introTimer -= dt;
      const t = clamp(1 - this.introTimer / (this.introTotal || 3.4), 0, 1);
      const e = t * t * (3 - 2 * t);
      const px = this.player.x, pz = this.player.z;
      const high = new THREE.Vector3(px + 55, 100, pz + 70);
      const low = new THREE.Vector3(
        px + Math.sin(this.cameraYaw) * 5.2, 3.6, pz + Math.cos(this.cameraYaw) * 5.2
      );
      this.camera.position.lerpVectors(high, low, e);
      this.camera.lookAt(px, 2 + (1 - e) * 26 * e, pz);
      this.sky.mesh.position.copy(this.camera.position);
    } else {
      this._updateCamera(dt);
    }
    this._updatePrompt();

    this.weather.update(dt, focus);
    this.sky.update(dt);
    this.weather.applyFlash();
    this.ocean.update(dt, this.sky);
    this.cityLife.update(dt, this.camera.position, this.sky.nightFactor);
    this.shops.update(dt, this.camera.position);
    this.world.update(dt, this.sky, focus, this.elapsed);
    this.playerVehicle?.setNight?.(this.sky.nightFactor);

    const v = this.playerVehicle;
    const speedNorm = v ? Math.abs(v.speed) / v.spec.top : 0;
    const drifting = v && !v.isHeli ? Math.abs(v.speed) > 8 && (this.keys.has('Space') || Math.abs(v.steer) > 0.7) : false;
    this.effects.update(dt, speedNorm, 1 - this.player.health / 100);
    const sirenProx = this.wanted > 0 ? clamp(1 - nearestCop / 90, 0, 1) : 0;
    this.audio.update(dt, {
      vehicle: v, drifting, speed: v ? v.speed : 0, sirenProximity: sirenProx,
      nitro: v && this.keys.has('ShiftLeft'), paused: false,
    });

    this.hud.update(dt, this);
    this.saveTimer += dt;
    if (this.saveTimer > 25) { this.saveTimer = 0; this.saveGame(); }
    this.effects.render();
  }
}
