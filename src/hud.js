import { XS, ZS, ROAD_W, WORLD } from './world.js';
import { clamp } from './utils.js';

export class HUD {
  constructor() {
    this.el = {
      hud: document.getElementById('hud'),
      radar: document.getElementById('radar'),
      zone: document.getElementById('radar-zone'),
      stars: document.getElementById('wanted-stars'),
      wantedLabel: document.getElementById('wanted-label'),
      missionBanner: document.getElementById('mission-banner'),
      missionTitle: document.getElementById('mission-title'),
      missionDesc: document.getElementById('mission-desc'),
      missionExtra: document.getElementById('mission-extra'),
      cash: document.getElementById('cash-value'),
      health: document.getElementById('health-fill'),
      armor: document.getElementById('armor-fill'),
      charName: document.getElementById('character-name'),
      speedo: document.getElementById('speedo'),
      speedoCanvas: document.getElementById('speedo-canvas'),
      carName: document.getElementById('car-name'),
      radio: document.getElementById('radio-label'),
      prompt: document.getElementById('prompt'),
      toasts: document.getElementById('toasts'),
      crosshair: document.getElementById('crosshair'),
      clock: document.getElementById('clock'),
      timeName: document.getElementById('time-name'),
      missionComplete: document.getElementById('mission-complete'),
      mcTitle: document.getElementById('mc-title'),
      mcReward: document.getElementById('mc-reward'),
      ammo: document.getElementById('ammo-box'),
      ammoName: document.getElementById('ammo-name'),
      ammoCount: document.getElementById('ammo-count'),
      weather: document.getElementById('weather-name'),
      fps: document.getElementById('fps-badge'),
      dmg: document.getElementById('dmg-vignette'),
    };
    this.rctx = this.el.radar.getContext('2d');
    this.sctx = this.el.speedoCanvas.getContext('2d');
    this.el.stars.innerHTML = Array.from({ length: 5 }, (_, i) => `<span class="wstar" data-i="${i}">★</span>`).join('');
    this.starEls = [...this.el.stars.querySelectorAll('.wstar')];
    this.mcTimer = 0;
    this.toastTimers = [];
  }

  show() { this.el.hud.classList.remove('hidden'); }
  hide() { this.el.hud.classList.add('hidden'); }

  toast(text, type = 'info', duration = 3200) {
    const div = document.createElement('div');
    div.className = `toast ${type}`;
    div.textContent = text;
    this.el.toasts.appendChild(div);
    setTimeout(() => { div.style.opacity = '0'; div.style.transition = 'opacity .4s'; setTimeout(() => div.remove(), 450); }, duration);
    while (this.el.toasts.children.length > 5) this.el.toasts.firstChild.remove();
  }

  showMissionComplete(title, reward) {
    this.el.mcTitle.textContent = title;
    this.el.mcReward.textContent = `+$${reward.toLocaleString('en-US')}`;
    this.el.missionComplete.classList.remove('hidden');
    this.mcTimer = 4.2;
  }

  setPrompt(html) {
    if (!html) { this.el.prompt.classList.add('hidden'); return; }
    this.el.prompt.innerHTML = html;
    this.el.prompt.classList.remove('hidden');
  }

  update(dt, game) {
    const p = game.player;
    const veh = game.playerVehicle;
    const h = this.el;

    // wanted stars
    for (let i = 0; i < 5; i++) this.starEls[i].classList.toggle('on', i < game.wanted);
    h.wantedLabel.classList.toggle('on', game.wanted > 0);

    // stats
    h.cash.textContent = Math.floor(game.cash).toLocaleString('en-US');
    h.health.style.width = `${clamp(p.health, 0, 100)}%`;
    h.armor.style.width = `${clamp(p.armor, 0, 100)}%`;
    h.charName.textContent = p.name;
    h.clock.textContent = game.sky.getClock();
    h.timeName.textContent = game.sky.getPeriodName();
    const px = veh ? veh.x : p.x, pz = veh ? veh.z : p.z;
    h.zone.textContent = game.world.zoneAt(px, pz);
    h.crosshair.classList.toggle('hidden', !p.aiming || !!veh);
    h.speedo.classList.toggle('hidden', !veh);
    h.carName.textContent = veh ? veh.spec.name : '—';
    h.radio.textContent = game.audio.station ? `♪ ${game.audio.station}` : 'RADIO OFF (R)';

    // weapon & ammo
    const w = p.weaponDef;
    h.ammoName.textContent = w.name;
    h.ammoCount.textContent = w.ammo === Infinity ? '∞' : String(w.ammo);
    h.ammo.classList.toggle('hidden', !!veh);
    if (game.weather) h.weather.textContent = game.weather.curName;
    if (game.showFps) {
      const inst = 1 / Math.max(dt, 0.001);
      this._fps = (this._fps ?? 60) + (inst - (this._fps ?? 60)) * Math.min(1, dt * 3);
      h.fps.textContent = `${Math.round(this._fps)} FPS`;
    }
    h.fps.classList.toggle('hidden', !game.showFps);
    const hurt = clamp((1 - p.health / 100) * 0.9 - 0.25, 0, 0.65);
    h.dmg.style.opacity = p.alive ? hurt.toFixed(3) : '0.65';

    // mission banner
    const m = game.missions.getHUD();
    if (m) {
      h.missionBanner.classList.remove('hidden');
      h.missionTitle.textContent = m.title;
      h.missionDesc.textContent = m.desc;
      h.missionExtra.textContent = m.extra || (m.target ? `${Math.round(Math.hypot(m.target.x - px, m.target.z - pz))} m` : '');
    } else h.missionBanner.classList.add('hidden');

    if (this.mcTimer > 0) {
      this.mcTimer -= dt;
      if (this.mcTimer <= 0) h.missionComplete.classList.add('hidden');
    }

    this._drawRadar(game, px, pz, veh);
    if (veh) this._drawSpeedo(veh);
  }

  _drawRadar(game, px, pz, veh) {
    const ctx = this.rctx;
    const W = 220, C = W / 2;
    const scale = 0.30; // pixels per meter
    const toX = (x) => C + (x - px) * scale;
    const toY = (z) => C + (z - pz) * scale;

    ctx.clearRect(0, 0, W, W);
    ctx.fillStyle = '#141c26';
    ctx.fillRect(0, 0, W, W);

    // ocean & beach
    ctx.fillStyle = '#0d3554';
    ctx.fillRect(0, 0, toX(-215), W);
    ctx.fillRect(0, toY(345), W, W - toY(345));
    ctx.fillStyle = '#b89b6e';
    ctx.fillRect(toX(-215), 0, 40 * scale, W);

    // city blocks
    ctx.fillStyle = '#293240';
    for (let ix = 0; ix < XS.length - 1; ix++) {
      for (let iz = 0; iz < ZS.length - 1; iz++) {
        const x = toX((XS[ix] + XS[ix + 1]) / 2 - (65 - ROAD_W) / 2);
        const y = toY((ZS[iz] + ZS[iz + 1]) / 2 - (65 - ROAD_W) / 2);
        const s = (65 - ROAD_W) * scale;
        if (x + s < 0 || x > W || y + s < 0 || y > W) continue;
        ctx.fillRect(x, y, s, s);
      }
    }
    // roads
    ctx.strokeStyle = '#4a5568';
    ctx.lineWidth = ROAD_W * scale;
    ctx.beginPath();
    for (const x of XS) { const sx = toX(x); ctx.moveTo(sx, 0); ctx.lineTo(sx, W); }
    for (const z of ZS) { const sy = toY(z); ctx.moveTo(0, sy); ctx.lineTo(W, sy); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,120,0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    for (const x of XS) { const sx = toX(x); ctx.moveTo(sx, 0); ctx.lineTo(sx, W); }
    for (const z of ZS) { const sy = toY(z); ctx.moveTo(0, sy); ctx.lineTo(W, sy); }
    ctx.stroke();
    ctx.setLineDash([]);

    // parked / traffic blips
    ctx.fillStyle = 'rgba(180,195,215,0.55)';
    for (const c of game.cars) {
      if (c.destroyed || c === veh || c.driver === 'police') continue;
      const cx = toX(c.x), cy = toY(c.z);
      if (cx < 4 || cx > W - 4 || cy < 4 || cy > W - 4) continue;
      ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
    }

    // collectibles
    ctx.fillStyle = '#ff5eb8';
    for (const t of game.tokens) {
      if (t.taken) continue;
      const tx = toX(t.x), ty = toY(t.z);
      if (tx < 5 || tx > W - 5 || ty < 5 || ty > W - 5) continue;
      ctx.beginPath(); ctx.arc(tx, ty, 2.6, 0, Math.PI * 2); ctx.fill();
    }

    // police blips
    const flash = Math.floor(performance.now() / 220) % 2 === 0;
    for (const c of game.policeCars) {
      if (c.destroyed) continue;
      const cx = clamp(toX(c.x), 8, W - 8), cy = clamp(toY(c.z), 8, W - 8);
      ctx.fillStyle = flash ? '#ff3344' : '#3388ff';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    }

    // mission objective blip
    const m = game.missions.getHUD();
    if (m && m.target) {
      const tx = toX(m.target.x), ty = toY(m.target.z);
      const clampedX = clamp(tx, 10, W - 10), clampedY = clamp(ty, 10, W - 10);
      const pulse = 6 + Math.sin(performance.now() * 0.006) * 1.5;
      ctx.save();
      ctx.translate(clampedX, clampedY);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd452';
      ctx.shadowColor = '#ffb300'; ctx.shadowBlur = 12;
      ctx.fillRect(-pulse / 2, -pulse / 2, pulse, pulse);
      ctx.restore();
      if (tx !== clampedX || ty !== clampedY) {
        // edge indicator
        ctx.strokeStyle = '#ffd452'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(clampedX, clampedY, 9, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // player arrow
    const heading = veh ? veh.heading : game.player.heading;
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(heading);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#22e3ff'; ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
    ctx.closePath(); ctx.fill();
    ctx.restore();

    // radar sweep sheen
    const grad = ctx.createRadialGradient(C, C, 20, C, C, C);
    grad.addColorStop(0, 'rgba(34,227,255,0)');
    grad.addColorStop(1, 'rgba(6,10,20,0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, W);
  }

  _drawSpeedo(v) {
    const ctx = this.sctx;
    const W = 220, C = 110;
    ctx.clearRect(0, 0, W, W);
    const start = Math.PI * 0.75, end = Math.PI * 2.25;
    const kmh = Math.round(Math.abs(v.speed) * 3.6);
    const t = clamp(kmh / 260, 0, 1);

    // outer ring
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.arc(C, C, 84, start, end); ctx.stroke();
    // speed arc
    const grad = ctx.createLinearGradient(20, 20, 200, 200);
    grad.addColorStop(0, '#22e3ff'); grad.addColorStop(0.6, '#ff3d9a'); grad.addColorStop(1, '#ffb84d');
    ctx.strokeStyle = grad;
    ctx.shadowColor = '#ff3d9a'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(C, C, 84, start, start + (end - start) * t); ctx.stroke();
    ctx.shadowBlur = 0;

    // ticks
    for (let i = 0; i <= 10; i++) {
      const a = start + (end - start) * (i / 10);
      ctx.strokeStyle = i <= t * 10 ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = i % 2 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(C + Math.cos(a) * 70, C + Math.sin(a) * 70);
      ctx.lineTo(C + Math.cos(a) * 77, C + Math.sin(a) * 77);
      ctx.stroke();
    }
    // nitro ring
    ctx.strokeStyle = 'rgba(34,227,255,0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(C, C, 60, start, end); ctx.stroke();
    ctx.strokeStyle = '#22e3ff';
    ctx.beginPath(); ctx.arc(C, C, 60, start, start + (end - start) * v.nitro); ctx.stroke();

    // number
    ctx.fillStyle = '#fff';
    ctx.font = "900 46px 'Orbitron', sans-serif";
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(kmh), C, C - 2);
    ctx.fillStyle = '#9fb5c8';
    ctx.font = "700 11px 'Orbitron', sans-serif";
    ctx.fillText('KM/H', C, C + 28);
    const gear = v.speed < -0.5 ? 'R' : kmh < 2 ? 'N' : String(Math.min(6, 1 + Math.floor(kmh / 42)));
    ctx.fillStyle = '#ff3d9a';
    ctx.font = "800 15px 'Orbitron', sans-serif";
    ctx.fillText(gear, C + 62, C + 48);
  }
}
