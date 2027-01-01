import * as THREE from 'three';
import { makeCanvas, canvasTexture, mulberry32, rand } from './utils.js';

function noiseFill(ctx, w, h, base, spread, rng) {
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rng() - 0.5) * spread;
    img.data[i] = Math.max(0, Math.min(255, base[0] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, base[1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, base[2] + n));
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

export function createRoadTextures() {
  const rng = mulberry32(101);
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  noiseFill(ctx, 512, 512, [40, 42, 48], 22, rng);
  // subtle tar seams & worn tire tracks
  ctx.strokeStyle = 'rgba(15,16,20,0.28)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    const y = rng() * 512;
    ctx.moveTo(0, y); ctx.bezierCurveTo(170, y + rng() * 16 - 8, 340, y + rng() * 16 - 8, 512, y + rng() * 10 - 5);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(10,10,14,0.12)';
  ctx.fillRect(120, 0, 42, 512);
  ctx.fillRect(350, 0, 42, 512);
  // white edge lines
  ctx.fillStyle = 'rgba(235,235,230,0.72)';
  ctx.fillRect(12, 0, 5, 512);
  ctx.fillRect(495, 0, 5, 512);
  // dashed lane dividers
  for (const x of [170, 342]) {
    ctx.fillStyle = 'rgba(230,230,220,0.65)';
    for (let y = 20; y < 512; y += 128) ctx.fillRect(x - 2, y, 4, 66);
  }
  // double yellow center
  ctx.fillStyle = 'rgba(242,188,54,0.9)';
  ctx.fillRect(250, 0, 4, 512);
  ctx.fillRect(258, 0, 4, 512);

  const rough = makeCanvas(256, 256);
  const rctx = rough.getContext('2d');
  noiseFill(rctx, 256, 256, [150, 150, 150], 75, mulberry32(77));
  // darker = glossier wet patches
  for (let i = 0; i < 18; i++) {
    const x = rng() * 256, y = rng() * 256, rad = 12 + rng() * 40;
    const g = rctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(35,35,35,0.65)');
    g.addColorStop(1, 'rgba(35,35,35,0)');
    rctx.fillStyle = g; rctx.beginPath(); rctx.arc(x, y, rad, 0, Math.PI * 2); rctx.fill();
  }
  return {
    map: canvasTexture(c, 1, 1),
    roughnessMap: canvasTexture(rough, 1, 1, THREE.NoColorSpace),
  };
}

export function createSidewalkTexture() {
  const rng = mulberry32(202);
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  noiseFill(ctx, 256, 256, [138, 136, 132], 20, rng);
  ctx.strokeStyle = 'rgba(60,58,55,0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  return canvasTexture(c, 1, 1);
}

export function createSandTexture() {
  const rng = mulberry32(303);
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  noiseFill(ctx, 512, 512, [214, 186, 139], 22, rng);
  ctx.strokeStyle = 'rgba(255,235,195,0.16)';
  ctx.lineWidth = 4;
  for (let y = 0; y < 512; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.03 + y * 0.1) * 4);
    ctx.stroke();
  }
  return canvasTexture(c, 30, 30);
}

/** Procedural building facade: returns { map, emissiveMap } */
export function createFacadeTexture(style, seed) {
  const rng = mulberry32(seed);
  const w = 256, h = 512;
  const c = makeCanvas(w, h), ctx = c.getContext('2d');
  const e = makeCanvas(w, h), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, w, h);

  const palettes = {
    deco: ['#f6d7c4', '#f2bfd0', '#c8e6e8', '#fbe5bf', '#e5d0ee', '#d5e8d2'],
    glass: ['#1b2b3c', '#1d3548', '#243346', '#162434'],
    concrete: ['#8e8d8a', '#a5a099', '#b3ada4', '#787a7e'],
    brick: ['#9b5a4c', '#b06b58', '#884b41', '#c07e66'],
    hotel: ['#f4c9d9', '#e8d7f7', '#f7dec0', '#c9ebef'],
  };
  const pal = palettes[style] || palettes.concrete;
  const base = pal[Math.floor(rng() * pal.length)];
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  noiseFillOverlay(ctx, w, h, 14, rng);

  const cols = style === 'glass' ? 6 : 4;
  const rows = style === 'glass' ? 14 : 10;
  const padX = w / cols, padY = h / rows;
  const winW = padX * (style === 'glass' ? 0.82 : 0.56);
  const winH = padY * (style === 'glass' ? 0.78 : 0.54);

  if (style === 'deco' || style === 'hotel') {
    // horizontal deco trim bands
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let r = 0; r <= rows; r += 2) ctx.fillRect(0, r * padY - 3, w, 5);
    ctx.fillStyle = 'rgba(210,160,80,0.45)';
    ctx.fillRect(0, 10, w, 6);
    ctx.fillRect(0, h - 26, w, 6);
  }
  if (style === 'brick') {
    ctx.strokeStyle = 'rgba(60,30,25,0.16)'; ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 10) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  }

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * padX + (padX - winW) / 2;
      const y = r * padY + (padY - winH) / 2;
      const lit = rng() < (style === 'glass' ? 0.34 : 0.28);
      // window frame
      ctx.fillStyle = style === 'glass' ? '#0d1520' : '#3b3a42';
      ctx.fillRect(x - 2, y - 2, winW + 4, winH + 4);
      if (style === 'glass') {
        const grd = ctx.createLinearGradient(x, y, x + winW, y + winH);
        grd.addColorStop(0, lit ? '#5c7d94' : '#1c3348');
        grd.addColorStop(0.5, lit ? '#89b2c6' : '#243f57');
        grd.addColorStop(1, lit ? '#405b70' : '#112231');
        ctx.fillStyle = grd;
      } else {
        ctx.fillStyle = lit ? '#ffd79a' : '#26303c';
      }
      ctx.fillRect(x, y, winW, winH);
      // reflection diagonal
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + winW * 0.55, y); ctx.lineTo(x, y + winH * 0.8);
      ctx.fill();
      if (style === 'deco' || style === 'hotel') {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillRect(x - 4, y + winH + 2, winW + 8, 3);
      }
      if (lit) {
        const warm = rng() < 0.72;
        ectx.fillStyle = warm ? '#ffcf88' : '#a6e9ff';
        ectx.fillRect(x, y, winW, winH);
        // blinds / variation
        if (rng() < 0.35) {
          ectx.fillStyle = 'rgba(0,0,0,0.45)';
          ectx.fillRect(x, y, winW, winH * 0.38);
        }
      }
    }
  }
  return {
    map: canvasTexture(c, 1, 1),
    emissiveMap: canvasTexture(e, 1, 1),
  };
}

function noiseFillOverlay(ctx, w, h, spread, rng) {
  for (let i = 0; i < 1600; i++) {
    const x = rng() * w, y = rng() * h, a = rng() * 0.08;
    ctx.fillStyle = rng() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
    ctx.fillRect(x, y, 2 + rng() * 4, 2 + rng() * 4);
  }
}

export function createNeonSignTexture(text, color = '#ff3d9a', sub = '') {
  const c = makeCanvas(512, 192);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0b0717'; ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = color; ctx.lineWidth = 5;
  ctx.shadowColor = color; ctx.shadowBlur = 28;
  ctx.strokeRect(14, 14, 484, 164);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = `900 ${text.length > 12 ? 48 : 68}px 'Orbitron', 'Arial Black', sans-serif`;
  ctx.shadowBlur = 32;
  ctx.fillText(text, 256, sub ? 82 : 100);
  if (sub) {
    ctx.font = "700 26px 'Cairo', Arial, sans-serif";
    ctx.fillStyle = color; ctx.shadowBlur = 16;
    ctx.fillText(sub, 256, 142);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createBillboardTexture(seed = 1) {
  const rng = mulberry32(seed * 913);
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 256);
  const palettes = [
    ['#ff2e8e', '#4a1b8c', '#22e3ff'],
    ['#ff9a3c', '#d62c6e', '#1d1740'],
    ['#18d6c8', '#123c73', '#ffd166'],
  ];
  const p = palettes[Math.floor(rng() * palettes.length)];
  g.addColorStop(0, p[0]); g.addColorStop(0.55, p[1]); g.addColorStop(1, p[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
  // sun disc
  ctx.fillStyle = 'rgba(255,230,160,0.85)';
  ctx.beginPath(); ctx.arc(380, 96, 58, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = p[1];
    ctx.fillRect(310, 112 + i * 14, 140, 5 + i * 1.5);
  }
  // grid floor
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath(); ctx.moveTo(0, 180 + i * i * 1.6); ctx.lineTo(512, 180 + i * i * 1.6); ctx.stroke();
  }
  ctx.fillStyle = '#fff'; ctx.shadowColor = '#000'; ctx.shadowBlur = 12;
  ctx.textAlign = 'center';
  const words = ['LEONIDA', 'SUNSET', 'VICE NIGHTS', 'PALMA', 'OCEAN DRIVE'];
  ctx.font = "900 52px 'Orbitron', 'Arial Black', sans-serif";
  ctx.fillText(words[Math.floor(rng() * words.length)], 210, 108);
  ctx.font = "700 24px 'Cairo', sans-serif";
  ctx.fillText('ليونيدا لا تنام', 210, 152);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Equirectangular environment texture used for PBR car-paint & glass reflections */
export function createEnvironmentTexture(renderer) {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#122246');
  g.addColorStop(0.35, '#4e6fa8');
  g.addColorStop(0.48, '#ff9b6a');
  g.addColorStop(0.53, '#ff5da2');
  g.addColorStop(0.58, '#2a2342');
  g.addColorStop(1.0, '#0b0a14');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
  // sun glow
  const sg = ctx.createRadialGradient(150, 122, 2, 150, 122, 70);
  sg.addColorStop(0, 'rgba(255,250,220,1)');
  sg.addColorStop(0.2, 'rgba(255,190,120,0.8)');
  sg.addColorStop(1, 'rgba(255,120,150,0)');
  ctx.fillStyle = sg; ctx.fillRect(70, 50, 160, 150);
  // city light band
  const rng = mulberry32(55);
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(34,227,255,0.6)' : 'rgba(255,61,154,0.6)';
    ctx.fillRect(rng() * 512, 125 + rng() * 25, 2 + rng() * 5, 1 + rng() * 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return envRT.texture;
}
