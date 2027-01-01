import { Game } from './game.js';

const fill = document.getElementById('loader-fill');
const text = document.getElementById('loader-text');
const loading = document.getElementById('loading-screen');

function setProgress(p, msg) {
  fill.style.width = `${p}%`;
  if (msg) text.textContent = msg;
}

async function boot() {
  setProgress(12, 'تهيئة محرك الرسوم...');
  await new Promise((r) => setTimeout(r, 90));
  const canvas = document.getElementById('game-canvas');
  // WebGL capability probe — show a clear Arabic message on unsupported devices
  let glOK = false;
  try {
    glOK = !!(canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
  } catch { glOK = false; }
  if (!glOK) {
    setProgress(100, '⚠️ جهازك لا يدعم WebGL — جرّب متصفح Chrome محدث أو جهاز آخر');
    return;
  }
  let game;
  try {
    game = new Game(canvas);
  } catch (err) {
    console.error(err);
    setProgress(100, 'تعذّر تشغيل اللعبة: ' + (err?.message || err));
    return;
  }
  window.viceHorizon = game;
  setProgress(62, 'إضاءة النيون والشاطئ...');
  await new Promise((r) => setTimeout(r, 140));
  setProgress(88, 'تشغيل حركة المرور والشرطة...');
  await new Promise((r) => setTimeout(r, 140));
  setProgress(100, 'جاهز! أهلاً بك في ليونيدا');
  setTimeout(() => {
    loading.classList.remove('active');
    document.getElementById('title-screen').classList.add('active');
  }, 320);
}

boot();
