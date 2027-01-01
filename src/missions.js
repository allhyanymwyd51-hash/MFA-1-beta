const MISSIONS = [
  {
    id: 'first_drive',
    title: 'أول لفة في ليونيدا',
    en: 'FIRST DRIVE',
    reward: 2500,
    brief: 'ركب سيارة واذهب إلى مطل شاطئ أوشن بيتش.',
    stages: [
      { type: 'enterVehicle', label: 'اضغط E قرب أي سيارة لركوبها' },
      { type: 'reach', x: -172, z: -158, r: 18, label: 'قُد إلى مطل أوشن بيتش' },
    ],
  },
  {
    id: 'sunset_delivery',
    title: 'توصيل عند الغروب',
    en: 'SUNSET DELIVERY',
    reward: 5000,
    brief: 'استلم الطرد من وسط المدينة وأوصله إلى المارينا قبل انتهاء الوقت.',
    stages: [
      { type: 'reach', x: 160, z: -5, r: 11, label: 'استلم الطرد من وسط المدينة', onEnter: 'package' },
      { type: 'reach', x: 30, z: 320, r: 14, label: 'أوصل الطرد إلى مارينا فينس', time: 145 },
    ],
  },
  {
    id: 'taxi_run',
    title: 'أجرة الليل',
    en: 'NIGHT FARES',
    reward: 6500,
    brief: 'شتّل الركاب عبر المدينة واجمع الأجور قبل نفاد الوقت.',
    stages: [
      { type: 'enterVehicle', label: 'اعثر على سيارة للتوصيل' },
      { type: 'reach', x: -35, z: 125, r: 12, label: 'التقط الراكب الأول', time: 40, cash: 300, needVehicle: true },
      { type: 'reach', x: 160, z: -5, r: 12, label: 'أوصل الراكب الأول لوسط المدينة', time: 45, cash: 450, needVehicle: true },
      { type: 'reach', x: 30, z: 190, r: 12, label: 'التقط الراكب الثاني من الشرق', time: 50, cash: 300, needVehicle: true },
      { type: 'reach', x: -100, z: -70, r: 12, label: 'أوصل الراكب الثاني لأوشن درايف', time: 55, cash: 550, needVehicle: true },
    ],
  },
  {
    id: 'heat_wave',
    title: 'موجة الحرارة',
    en: 'HEAT WAVE',
    reward: 7500,
    brief: 'أثار الشرطة انتباهك.. اهرب حتى يختفي مستوى المطلوبية تماماً.',
    stages: [
      { type: 'setWanted', level: 3, label: 'مطلوب 3 نجوم — اهرب من الشرطة' },
      { type: 'escapeWanted', label: 'تخلّص من مطاردة الشرطة' },
    ],
  },
  {
    id: 'gang_wars',
    title: 'حرب العصابات',
    en: 'GANG WARS',
    reward: 9000,
    brief: 'عصابة الحديد تحدّيك في حيّك — دمّر سياراتهم الستّ الحمراء.',
    stages: [
      { type: 'gang', count: 6, label: 'دمّر سيارات العصابة (تحت الأعمدة الحمراء)' },
    ],
  },
  {
    id: 'neon_run',
    title: 'سباق النيون',
    en: 'NEON RUN',
    reward: 10000,
    brief: 'مرّ عبر جميع نقاط التفتيح قبل نفاد الوقت.',
    stages: [
      { type: 'reach', x: -165, z: 125, r: 12, label: 'نقطة 1/6 · أوشن درايف', time: 135 },
      { type: 'reach', x: -35, z: -265, r: 12, label: 'نقطة 2/6 · الشمال' },
      { type: 'reach', x: 160, z: -200, r: 12, label: 'نقطة 3/6 · وسط المدينة' },
      { type: 'reach', x: 290, z: 60, r: 12, label: 'نقطة 4/6 · برج فينس' },
      { type: 'reach', x: 95, z: 255, r: 12, label: 'نقطة 5/6 · المارينا' },
      { type: 'reach', x: -100, z: -70, r: 12, label: 'نقطة 6/6 · خط النهاية' },
    ],
  },
  {
    id: 'big_score',
    title: 'الضربة الكبرى',
    en: 'THE BIG SCORE',
    reward: 25000,
    brief: 'اقتحم خزنة برج فينس واهرب بالغنيمة إلى الملجأ الآمن.',
    stages: [
      { type: 'reach', x: 225, z: -105, r: 14, label: 'اذهب إلى مدخل برج فينس', onEnter: 'vault' },
      { type: 'escapeWanted', label: 'اهرب بالغنيمة إلى الملجأ الآمن', wantedLevel: 4, finishAt: { x: -165, z: 190, r: 16 } },
    ],
  },
];

export class MissionManager {
  constructor(game) {
    this.game = game;
    this.index = 0;
    this.stage = 0;
    this.active = false;
    this.timer = 0;
    this.cycle = 0;
    this.completed = 0;
  }

  startNext() {
    if (this.index >= MISSIONS.length) {
      // Endless free-roam: repeat the neon race with bigger rewards
      this.index = Math.max(0, MISSIONS.findIndex((mm) => mm.id === 'neon_run'));
      this.cycle++;
    }
    const m = MISSIONS[this.index];
    this.active = true;
    this.stage = 0;
    this.timer = 0;
    this.game.hud.toast(`مهمة جديدة: ${m.title} — ${m.brief}`, 'info', 6500);
    this.game.audio.playPickup();
    this._enterStage();
  }

  _enterStage() {
    const m = MISSIONS[this.index];
    while (this.stage < m.stages.length) {
      const st = m.stages[this.stage];
      if (st.type === 'setWanted') {
        this.game.setWanted(st.level, true);
        this.game.hud.toast('الشرطة في الطريق! اهرب من المطاردة', 'warn', 4000);
        this.stage++;
        continue;
      }
      if (st.type === 'gang') {
        this.game.spawnGangCars(st.count);
      }
      if (st.time) this.timer = st.time;
      this.currentStage = st;
      return;
    }
    this.currentStage = null;
  }

  update(dt) {
    if (!this.active) return;
    const m = MISSIONS[this.index];
    const st = this.currentStage;
    if (!st) return;

    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.fail('انتهى الوقت!');
        return;
      }
    }

    const p = this.game.player;
    const veh = this.game.playerVehicle;
    let done = false;
    if (st.type === 'enterVehicle') {
      done = !!veh;
    } else if (st.type === 'reach') {
      const px = veh ? veh.x : p.x;
      const pz = veh ? veh.z : p.z;
      if ((!st.needVehicle || veh) && Math.hypot(px - st.x, pz - st.z) < st.r) done = true;
    } else if (st.type === 'gang') {
      done = this.game.gangDestroyed >= st.count;
    } else if (st.type === 'escapeWanted') {
      const escaped = this.game.wanted === 0;
      const atSafe = st.finishAt
        ? Math.hypot((veh ? veh.x : p.x) - st.finishAt.x, (veh ? veh.z : p.z) - st.finishAt.z) < st.finishAt.r
        : true;
      if (escaped && atSafe) done = true;
    }

    if (done) {
      if (st.cash) {
        this.game.addCash(st.cash);
        this.game.audio.playPickup();
        this.game.hud.toast(`أجرة نقدية +$${st.cash}`, 'cash', 2200);
      }
      if (st.onEnter === 'package') this.game.hud.toast('تم استلام الطرد — تأخرت؟ انطلق للمارينا!', 'info');
      if (st.onEnter === 'vault') {
        this.game.addCash(12000);
        this.game.setWanted(st.wantedLevel || 4, true);
        this.game.hud.toast('تم فتح الخزنة! الشرطة في الطريق — اهرب!', 'warn', 5000);
        this.game.audio.playWanted();
      }
      this.stage++;
      if (this.stage >= m.stages.length) {
        this.complete();
      } else {
        this._enterStage();
      }
    }
  }

  complete() {
    const m = MISSIONS[this.index];
    const reward = m.reward + this.cycle * 5000;
    this.active = false;
    this.completed++;
    this.index++;
    this.game.addCash(reward);
    this.game.audio.playMissionPass();
    this.game.hud.showMissionComplete(m.title, reward);
    this.game.hud.toast('المهمة اكتملت بنجاح! مهمة جديدة تبدأ قريباً...', 'cash', 4500);
    this.game.pendingNextMission = 6;
  }

  fail(reason) {
    this.active = false;
    this.game.hud.toast(`${reason} — إعادة المحاولة...`, 'warn', 4000);
    this.game.pendingNextMission = 3;
  }

  getHUD() {
    if (!this.active || !this.currentStage) return null;
    const m = MISSIONS[this.index];
    const st = this.currentStage;
    return {
      title: m.title,
      desc: st.label,
      target: (st.x !== undefined) ? { x: st.x, z: st.z } :
        (st.finishAt && this.game.wanted === 0 ? st.finishAt : null),
      extra: this.timer > 0 ? `⏱ ${Math.ceil(this.timer)}s` : (st.type === 'gang' ? `${this.game.gangDestroyed} / ${st.count}` : ''),
    };
  }
}
