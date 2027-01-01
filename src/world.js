import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BoxCollider, mulberry32, rand, clamp, makeCanvas, canvasTexture } from './utils.js';
import {
  createRoadTextures, createSidewalkTexture, createSandTexture,
  createFacadeTexture, createNeonSignTexture, createBillboardTexture,
} from './textures.js';

export const ROAD_W = 16;
export const SIDEWALK = 5;
export const GRID = 65;
export const XS = [-165, -100, -35, 30, 95, 160, 225, 290, 355];
export const ZS = [-330, -265, -200, -135, -70, -5, 60, 125, 190, 255, 320];
export const WORLD = { minX: -215, maxX: 400, minZ: -380, maxZ: 360 };

function makeBoxGeo(w, h, d, tileW = 12, tileH = 15) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // BoxGeometry faces: +X, -X, +Y, -Y, +Z, -Z (4 verts each)
  const scales = [
    [d / tileW, h / tileH], [d / tileW, h / tileH],
    [w / tileW, d / tileW], [w / tileW, d / tileW],
    [w / tileW, h / tileH], [w / tileW, h / tileH],
  ];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * scales[f][0], uv.getY(i) * scales[f][1]);
    }
  }
  return g;
}

function createPalmCrownGeometry() {
  const positions = [], uvs = [];
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (f % 2) * 0.15;
    const len = 4.2 + (f % 3) * 0.5;
    const dx = Math.cos(a), dz = Math.sin(a);
    const px = -dz, pz = dx;
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const r0 = t0 * len, r1 = t1 * len;
      const y0 = 0.6 * Math.sin(t0 * Math.PI * 0.8) - t0 * t0 * 1.9;
      const y1 = 0.6 * Math.sin(t1 * Math.PI * 0.8) - t1 * t1 * 1.9;
      const w0 = Math.sin((1 - t0 * 0.85) * Math.PI * 0.5) * 0.72;
      const w1 = Math.sin((1 - t1 * 0.85) * Math.PI * 0.5) * 0.72;
      const A = [dx * r0 - px * w0, y0, dz * r0 - pz * w0];
      const B = [dx * r0 + px * w0, y0, dz * r0 + pz * w0];
      const C = [dx * r1 - px * w1, y1, dz * r1 - pz * w1];
      const D = [dx * r1 + px * w1, y1, dz * r1 + pz * w1];
      positions.push(...A, ...B, ...C, ...B, ...D, ...C);
      uvs.push(0, t0, 1, t0, 0, t1, 1, t0, 1, t1, 0, t1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

class GeoBatcher {
  constructor() { this.groups = new Map(); }
  add(key, geometry, matrix) {
    if (matrix) geometry.applyMatrix4(matrix);
    if (!this.groups.has(key)) this.groups.set(key, []);
    this.groups.get(key).push(geometry);
  }
  build(materials, parent, opts = {}) {
    for (const [key, geos] of this.groups) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, materials[key]);
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = opts.receiveShadow ?? true;
      parent.add(mesh);
    }
    this.groups.clear();
  }
}

export class World {
  constructor(scene, renderer, envMap) {
    this.scene = scene;
    this.renderer = renderer;
    this.envMap = envMap;
    this.colliders = [];
    this.buildings = []; // for minimap
    this.lamps = [];
    this.palms = [];
    this.trafficLights = [];
    this.neonMaterials = [];
    this.signs = [];
    this.roadNodes = [];
    this.nodeIndex = new Map();
    this.rng = mulberry32(20260101);

    this.root = new THREE.Group();
    scene.add(this.root);

    this._createMaterials();
    this._buildGround();
    this._buildRoads();
    this._buildCityBlocks();
    this._buildLandmarks();
    this._buildVegetation();
    this._buildStreetFurniture();
    this._buildRoadNetwork();
    this._buildNightLights();
  }

  _createMaterials() {
    const roadTex = createRoadTextures();
    const sideTex = createSidewalkTexture();
    const sandTex = createSandTexture();
    this.materials = {
      road: new THREE.MeshStandardMaterial({
        map: roadTex.map, roughnessMap: roadTex.roughnessMap,
        roughness: 0.78, metalness: 0.05, envMapIntensity: 0.45,
      }),
      asphaltPlain: new THREE.MeshStandardMaterial({
        color: 0x2a2c32, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.4,
      }),
      sidewalk: new THREE.MeshStandardMaterial({
        map: sideTex, roughness: 0.92, metalness: 0.02, color: 0xcac7c0,
      }),
      sand: new THREE.MeshStandardMaterial({
        map: sandTex, roughness: 0.98, metalness: 0.0,
      }),
      ground: new THREE.MeshStandardMaterial({
        color: 0x57534c, roughness: 0.96, metalness: 0.0,
      }),
      whitePaint: new THREE.MeshStandardMaterial({ color: 0xe6e3d8, roughness: 0.85 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.42, metalness: 0.82, envMap: this.envMap, envMapIntensity: 0.9 }),
      darkMetal: new THREE.MeshStandardMaterial({ color: 0x252832, roughness: 0.5, metalness: 0.7 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x8a5c38, roughness: 0.85 }),
      palmTrunk: new THREE.MeshStandardMaterial({ color: 0x6b4c33, roughness: 0.92 }),
      palmLeaf: new THREE.MeshStandardMaterial({ color: 0x2f6e3f, roughness: 0.78, side: THREE.DoubleSide }),
      lampBulb: new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false }),
      redLight: new THREE.MeshBasicMaterial({ color: 0xff2b2b, toneMapped: false }),
      greenLight: new THREE.MeshBasicMaterial({ color: 0x2bff7a, toneMapped: false }),
      glassRailing: new THREE.MeshPhysicalMaterial({ color: 0x88d8ee, transparent: true, opacity: 0.35, roughness: 0.08, metalness: 0.1, envMap: this.envMap }),
      yachtWhite: new THREE.MeshPhysicalMaterial({ color: 0xf2f5fa, roughness: 0.25, metalness: 0.15, clearcoat: 0.8, envMap: this.envMap }),
    };

    const styles = [
      ['deco', 4], ['glass', 4], ['concrete', 3], ['brick', 3], ['hotel', 3],
    ];
    this.facadeMaterials = {};
    let seed = 1000;
    for (const [style, count] of styles) {
      this.facadeMaterials[style] = [];
      for (let i = 0; i < count; i++) {
        const tex = createFacadeTexture(style, seed++);
        const mat = new THREE.MeshStandardMaterial({
          map: tex.map,
          emissiveMap: tex.emissiveMap,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.35,
          roughness: style === 'glass' ? 0.16 : 0.78,
          metalness: style === 'glass' ? 0.72 : 0.08,
          envMap: this.envMap,
          envMapIntensity: style === 'glass' ? 1.5 : 0.45,
        });
        this.materials['fac_' + style + '_' + i] = mat;
        this.facadeMaterials[style].push(mat);
        this.neonMaterials.push(mat);
      }
    }
    this.neonEmissive = new THREE.MeshBasicMaterial({ color: 0xff3d9a, toneMapped: false });
  }

  _buildGround() {
    // Base land slab
    const landW = WORLD.maxX - WORLD.minX;
    const landD = WORLD.maxZ - WORLD.minZ;
    const land = new THREE.Mesh(new THREE.BoxGeometry(landW, 2.6, landD), this.materials.ground);
    land.position.set((WORLD.minX + WORLD.maxX) / 2, -1.3, (WORLD.minZ + WORLD.maxZ) / 2);
    land.receiveShadow = true;
    this.root.add(land);
    this.colliders.push(new BoxCollider(WORLD.minX - 5, -30, 10, landD + 10, 3, 'edge'));
    this.colliders.push(new BoxCollider(WORLD.maxX + 5, -30, 10, landD + 10, 3, 'edge'));
    this.colliders.push(new BoxCollider(90, WORLD.minZ - 5, landW + 10, 10, 3, 'edge'));
    this.colliders.push(new BoxCollider(90, WORLD.maxZ + 5, landW + 10, 10, 3, 'edge'));

    // Sloped sandy beach along the west coast
    const beach = new THREE.PlaneGeometry(46, landD, 6, 1);
    beach.rotateX(-Math.PI / 2);
    const pos = beach.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = (x + 23) / 46;
      pos.setY(i, -1.4 + t * 1.55);
    }
    beach.computeVertexNormals();
    const beachMesh = new THREE.Mesh(beach, this.materials.sand);
    beachMesh.position.set(-197, 0.01, (WORLD.minZ + WORLD.maxZ) / 2);
    beachMesh.receiveShadow = true;
    this.root.add(beachMesh);

    // South beach strip near marina
    const southBeach = new THREE.Mesh(new THREE.PlaneGeometry(landW, 30), this.materials.sand);
    southBeach.rotation.x = -Math.PI / 2;
    southBeach.position.set((WORLD.minX + WORLD.maxX) / 2, 0.03, WORLD.maxZ - 15);
    southBeach.receiveShadow = true;
    this.root.add(southBeach);

    // Boardwalk along the beach
    const board = new THREE.Mesh(new THREE.BoxGeometry(7, 0.35, landD - 20), this.materials.wood);
    board.position.set(-179, 0.25, (WORLD.minZ + WORLD.maxZ) / 2);
    board.receiveShadow = true; board.castShadow = true;
    this.root.add(board);
  }

  _buildRoads() {
    const b = new GeoBatcher();
    const x0 = XS[0], x1 = XS[XS.length - 1];
    const z0 = ZS[0], z1 = ZS[ZS.length - 1];

    // Vertical (N-S) roads: texture V runs along road length
    for (const x of XS) {
      const len = z1 - z0 + ROAD_W * 2;
      const g = new THREE.PlaneGeometry(ROAD_W, len);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (len / 16));
      g.translate(x, 0.06, (z0 + z1) / 2);
      b.add('road', g);
    }
    // Horizontal (E-W) roads: rotate so lane lines align with X
    for (const z of ZS) {
      const len = x1 - x0 + ROAD_W * 2;
      const g = new THREE.PlaneGeometry(ROAD_W, len);
      g.rotateX(-Math.PI / 2);
      g.rotateY(Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (len / 16));
      g.translate((x0 + x1) / 2, 0.065, z);
      b.add('road', g);
    }
    b.build(this.materials, this.root, { castShadow: false, receiveShadow: true });

    // Intersection plain patches to cover crossing lane markings
    const ib = new GeoBatcher();
    for (const x of XS) for (const z of ZS) {
      const g = new THREE.PlaneGeometry(ROAD_W + 0.2, ROAD_W + 0.2);
      g.rotateX(-Math.PI / 2);
      g.translate(x, 0.085, z);
      ib.add('asphaltPlain', g);
      // Crosswalk stripes on 4 sides
      for (let s = 0; s < 4; s++) {
        for (let k = -2; k <= 2; k++) {
          let g2;
          if (s < 2) {
            g2 = new THREE.PlaneGeometry(1.0, 2.6);
            g2.rotateX(-Math.PI / 2);
            g2.translate(x + (s === 0 ? -1 : 1) * (ROAD_W / 2 + 2.2), 0.09, z + k * 2.6);
          } else {
            g2 = new THREE.PlaneGeometry(2.6, 1.0);
            g2.rotateX(-Math.PI / 2);
            g2.translate(x + k * 2.6, 0.09, z + (s === 2 ? -1 : 1) * (ROAD_W / 2 + 2.2));
          }
          ib.add('whitePaint', g2);
        }
      }
    }
    ib.build(this.materials, this.root, { castShadow: false, receiveShadow: true });

    // Sidewalk slabs for every block
    const sb = new GeoBatcher();
    for (let ix = 0; ix < XS.length - 1; ix++) {
      for (let iz = 0; iz < ZS.length - 1; iz++) {
        const cx = (XS[ix] + XS[ix + 1]) / 2;
        const cz = (ZS[iz] + ZS[iz + 1]) / 2;
        const w = GRID - ROAD_W;
        const d = GRID - ROAD_W;
        const g = new THREE.PlaneGeometry(w, d);
        g.rotateX(-Math.PI / 2);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) { uv.setX(i, uv.getX(i) * w / 8); uv.setY(i, uv.getY(i) * d / 8); }
        g.translate(cx, 0.12, cz);
        sb.add('sidewalk', g);
        // curb strips around outer edges of the grid
      }
    }
    // outer sidewalks
    for (const x of XS) {
      for (let iz = 0; iz < ZS.length - 1; iz++) {
        const g = new THREE.PlaneGeometry(SIDEWALK * 2, GRID - ROAD_W);
        g.rotateX(-Math.PI / 2); g.translate(x, 0.12, (ZS[iz] + ZS[iz + 1]) / 2);
        sb.add('sidewalk', g);
      }
    }
    sb.build(this.materials, this.root, { castShadow: false, receiveShadow: true });
  }

  _buildCityBlocks() {
    const b = new GeoBatcher();
    const rng = this.rng;
    const signNames = [
      ['VICE', '#ff3d9a', 'نادي الليل'], ['PALMA', '#22e3ff', 'فندق'],
      ['OCEAN CLUB', '#ffb84d', 'شاطئ'], ['SUNSET', '#ff5e8e', 'بار'],
      ['LEONIDA', '#a64dff', 'ليونيدا'], ['NEON', '#22e3ff', 'كازينو'],
      ['MIRAGE', '#ff9a3c', 'مطعم'], ['HAVANA', '#ff3d9a', 'كوكتيل'],
      ['SUN RISE', '#6bff9b', 'إطلالة'], ['DRIVE', '#22e3ff', 'OCEAN DRIVE'],
    ];
    let signIdx = 0;

    for (let ix = 0; ix < XS.length - 1; ix++) {
      for (let iz = 0; iz < ZS.length - 1; iz++) {
        const cx = (XS[ix] + XS[ix + 1]) / 2;
        const cz = (ZS[iz] + ZS[iz + 1]) / 2;
        const lot = GRID - ROAD_W - SIDEWALK * 2; // 39

        // Leave a few open lots (parks / parking)
        if ((ix === 1 && iz === 4) || (ix === 4 && iz === 1) || (ix === 6 && iz === 8)) {
          this._buildPark(cx, cz, lot);
          continue;
        }
        // Marina / bay opening at south-east & VICE TOWER landmark block
        if (iz === ZS.length - 2 && ix >= 2 && ix <= 3) continue;
        if (ix === 6 && iz === 3) continue;

        const downtown = ix >= 4 && ix <= 6 && iz >= 2 && iz <= 6;
        const beachside = ix === 0;
        const split = beachside ? (rng() < 0.5 ? 1 : 2) : (downtown ? (rng() < 0.72 ? 1 : 2) : (rng() < 0.5 ? 1 : 2));

        let cells;
        if (split === 1) cells = [[cx, cz, lot - 1, lot - 1]];
        else if (rng() < 0.5) cells = [[cx - lot / 4, cz, lot / 2 - 1.5, lot - 1], [cx + lot / 4, cz, lot / 2 - 1.5, lot - 1]];
        else cells = [[cx, cz - lot / 4, lot - 1, lot / 2 - 1.5], [cx, cz + lot / 4, lot - 1, lot / 2 - 1.5]];

        for (const [bx, bz, bw, bd] of cells) {
          let style, height;
          if (beachside) {
            style = rng() < 0.7 ? 'deco' : 'hotel';
            height = 11 + rng() * 18;
          } else if (downtown) {
            style = rng() < 0.7 ? 'glass' : (rng() < 0.5 ? 'concrete' : 'hotel');
            height = 45 + rng() * 110;
          } else {
            const r = rng();
            style = r < 0.34 ? 'hotel' : r < 0.62 ? 'deco' : r < 0.82 ? 'brick' : 'concrete';
            height = 12 + rng() * 38;
          }
          const w = bw * (0.82 + rng() * 0.15);
          const d = bd * (0.82 + rng() * 0.15);
          const matStyle = style;
          const matIdx = Math.floor(rng() * this.facadeMaterials[matStyle].length);
          const key = `fac_${matStyle}_${matIdx}`;

          const geo = makeBoxGeo(w, height, d, style === 'glass' ? 10 : 9, style === 'glass' ? 14 : 12);
          geo.translate(bx, height / 2 + 0.12, bz);
          b.add(key, geo);
          this.colliders.push(new BoxCollider(bx, bz, w, d, height, 'building'));
          this.buildings.push({ x: bx, z: bz, w, d, h: height, style });

          // Rooftop parapet & AC units
          if (height > 18) {
            const ac = new THREE.BoxGeometry(2 + rng() * 2, 1.4, 2 + rng() * 2);
            ac.translate(bx + rand(-w * 0.25, w * 0.25), height + 0.82, bz + rand(-d * 0.25, d * 0.25));
            b.add('darkMetal', ac);
          }
          if (downtown && height > 90 && rng() < 0.55) {
            const spire = new THREE.CylinderGeometry(0.12, 0.35, 12 + rng() * 18, 6);
            spire.translate(bx, height + 8, bz);
            b.add('metal', spire);
          }
          // Neon rooftop or facade sign
          if (rng() < (beachside ? 0.85 : 0.32) && signIdx < 46) {
            const [name, color, sub] = signNames[signIdx++ % signNames.length];
            this._addNeonSign(bx, Math.min(height - 2.5, beachside ? height - 2 : 12 + rng() * 18), bz, w, d, name, color, sub);
          }
        }
      }
    }
    b.build(this.materials, this.root);
  }

  _addNeonSign(x, y, z, w, d, text, color, sub) {
    const tex = createNeonSignTexture(text, color, sub);
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide });
    const sw = Math.min(w * 0.78, 11), sh = sw * 0.375;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), mat);
    // mount on the +Z or +X face facing a road
    if (Math.abs(w) >= Math.abs(d)) {
      mesh.position.set(x, y, z + d / 2 + 0.12);
    } else {
      mesh.rotation.y = Math.PI / 2;
      mesh.position.set(x + w / 2 + 0.12, y, z);
    }
    this.root.add(mesh);
    this.signs.push(mesh);
  }

  _buildPark(cx, cz, size) {
    const grass = new THREE.Mesh(
      new THREE.BoxGeometry(size, 0.25, size),
      new THREE.MeshStandardMaterial({ color: 0x3b6b3e, roughness: 0.98 })
    );
    grass.position.set(cx, 0.16, cz);
    grass.receiveShadow = true;
    this.root.add(grass);
    for (const [ox, oz] of [[-9, -9], [9, -9], [-9, 9], [9, 9], [0, 0]]) {
      this.palms.push({ x: cx + ox, z: cz + oz, scale: 0.85 + this.rng() * 0.35 });
    }
    const fountain = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.8, 16), this.materials.sidewalk);
    fountain.position.set(cx, 0.6, cz);
    fountain.castShadow = true;
    this.root.add(fountain);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 0.1, 16),
      new THREE.MeshStandardMaterial({ color: 0x22b8d6, roughness: 0.12, metalness: 0.3, envMap: this.envMap }));
    water.position.set(cx, 1.02, cz);
    this.root.add(water);
  }

  _buildLandmarks() {
    const b = new GeoBatcher();
    // 1) VICE TOWER — signature supertall in the downtown block (257.5, -102.5)
    const tx = 257.5, tz = -102.5;
    const towerMat = this.facadeMaterials.glass[0];
    const tower = makeBoxGeo(34, 205, 34, 11, 15);
    tower.translate(tx, 102.6, tz);
    b.add('fac_glass_0', tower);
    const crown = new THREE.BoxGeometry(24, 10, 24);
    crown.translate(tx, 210, tz);
    b.add('metal', crown);
    const spire = new THREE.CylinderGeometry(0.2, 1.1, 42, 8);
    spire.translate(tx, 236, tz);
    b.add('metal', spire);
    this.colliders.push(new BoxCollider(tx, tz, 34, 34, 205, 'building'));
    this.buildings.push({ x: tx, z: tz, w: 34, d: 34, h: 205, style: 'glass' });
    // Giant VICE sign on tower
    this._addNeonSign(tx, 175, tz, 34, 34, 'VICE', '#ff3d9a', 'HORIZON');
    // Aviation beacon
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false }));
    beacon.position.set(tx, 257, tz);
    this.root.add(beacon);
    this.beacon = beacon;

    // 2) Ocean Club beach arch at (-179, -70)
    const archMat = new THREE.MeshStandardMaterial({ color: 0xff3d9a, emissive: 0xff3d9a, emissiveIntensity: 1.4, roughness: 0.3, toneMapped: false });
    for (const dz of [-7, 7]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, 0.8), archMat);
      pillar.position.set(-179, 3.7, -70 + dz);
      this.root.add(pillar);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 15), archMat);
    top.position.set(-179, 7.4, -70);
    this.root.add(top);

    // 3) Marina pier & yachts (south)
    const pier = new THREE.Mesh(new THREE.BoxGeometry(140, 0.6, 12), this.materials.wood);
    pier.position.set(30, 0.4, 352);
    pier.castShadow = true; pier.receiveShadow = true;
    this.root.add(pier);
    for (let i = 0; i < 4; i++) {
      this._createYacht(-20 + i * 32, 368 + (i % 2) * 8, 8 + (i % 2) * 3);
    }

    // 4) Billboards on road-side sidewalks
    for (let i = 0; i < 8; i++) {
      const onX = i % 2 === 0;
      const rx = XS[(i * 2 + 1) % XS.length];
      const rz = ZS[(i * 3 + 2) % ZS.length];
      const x = onX ? rx + 11.5 : rx + (i % 3 === 0 ? 22 : -22);
      const z = onX ? rz + (i % 3 === 0 ? 22 : -22) : rz + 11.5;
      const tex = createBillboardTexture(i + 1);
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide });
      const board = new THREE.Mesh(new THREE.PlaneGeometry(11, 5.5), mat);
      board.position.set(x, 11, z);
      board.rotation.y = onX ? Math.PI / 2 : 0;
      this.root.add(board);
      const pole = new THREE.BoxGeometry(0.4, 11, 0.4);
      pole.translate(x, 5.5, z);
      b.add('darkMetal', pole);
    }
    b.build(this.materials, this.root);
  }

  _createYacht(x, z, len) {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(len * 0.34, 1.6, len), this.materials.yachtWhite);
    hull.position.y = 0.3; hull.castShadow = true; g.add(hull);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(len * 0.28, 1.6, len * 0.45), this.materials.yachtWhite);
    cabin.position.set(0, 1.8, -len * 0.08); cabin.castShadow = true; g.add(cabin);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(len * 0.29, 0.7, len * 0.46),
      new THREE.MeshStandardMaterial({ color: 0x0a2535, roughness: 0.08, metalness: 0.9, envMap: this.envMap }));
    glass.position.set(0, 1.9, -len * 0.08); g.add(glass);
    g.position.set(x, -0.6, z);
    g.rotation.y = rand(-0.15, 0.15);
    this.root.add(g);
  }

  _buildVegetation() {
    // Palms along beach, Ocean Drive, and parks
    for (let z = -350; z < 320; z += 17) {
      this.palms.push({ x: -176, z: z + rand(-2, 2), scale: 0.95 + this.rng() * 0.4 });
      if (Math.abs(z % 65) > 20) this.palms.push({ x: -154, z: z + rand(-2, 2), scale: 0.8 + this.rng() * 0.3 });
    }
    for (const x of XS) {
      for (let z = ZS[0] + 18; z < ZS[ZS.length - 1]; z += 65) {
        if (this.rng() < 0.62) this.palms.push({ x: x + (this.rng() < 0.5 ? -11.5 : 11.5), z: z + rand(-8, 8), scale: 0.75 + this.rng() * 0.35 });
      }
    }
    // Remove palms that land inside buildings
    this.palms = this.palms.filter((p) => !this._insideBuilding(p.x, p.z, 1.2));

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 8.6, 7);
    trunkGeo.translate(0, 4.3, 0);
    const crownGeo = createPalmCrownGeometry();
    crownGeo.translate(0, 8.6, 0);

    const trunkInst = new THREE.InstancedMesh(trunkGeo, this.materials.palmTrunk, this.palms.length);
    const crownInst = new THREE.InstancedMesh(crownGeo, this.materials.palmLeaf, this.palms.length);
    trunkInst.castShadow = crownInst.castShadow = true;
    crownInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    this.palms.forEach((p, i) => {
      dummy.position.set(p.x, 0.1, p.z);
      dummy.rotation.set(rand(-0.06, 0.06), rand(0, Math.PI * 2), rand(-0.06, 0.06));
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.31 + rand(-0.03, 0.04), 0.42 + rand(-0.1, 0.1), 0.26 + rand(-0.05, 0.08));
      crownInst.setColorAt(i, c);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    this.root.add(trunkInst, crownInst);
  }

  _buildStreetFurniture() {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.2, 6);
    poleGeo.translate(0, 4.1, 0);
    const armGeo = new THREE.BoxGeometry(2.2, 0.14, 0.14);
    armGeo.translate(1.0, 8.1, 0);
    const bulbGeo = new THREE.BoxGeometry(0.8, 0.14, 0.4);
    bulbGeo.translate(2.0, 8.0, 0);

    for (const x of XS) {
      for (let z = ZS[0] + 12; z <= ZS[ZS.length - 1]; z += 32) {
        this.lamps.push({ x: x + 10.5, z, dir: 1 });
        this.lamps.push({ x: x - 10.5, z: z + 16, dir: -1 });
      }
    }
    const n = this.lamps.length;
    const poles = new THREE.InstancedMesh(poleGeo, this.materials.darkMetal, n);
    const arms = new THREE.InstancedMesh(armGeo, this.materials.darkMetal, n);
    const bulbs = new THREE.InstancedMesh(bulbGeo, this.materials.lampBulb, n);
    const d = new THREE.Object3D();
    this.lamps.forEach((l, i) => {
      d.position.set(l.x, 0.12, l.z);
      d.rotation.set(0, l.dir > 0 ? 0 : Math.PI, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      poles.setMatrixAt(i, d.matrix);
      arms.setMatrixAt(i, d.matrix);
      bulbs.setMatrixAt(i, d.matrix);
    });
    poles.castShadow = true;
    [poles, arms, bulbs].forEach((m) => { m.instanceMatrix.needsUpdate = true; this.root.add(m); });

    // Traffic lights at intersections: two heads per intersection (NS and EW)
    const tlPole = new THREE.CylinderGeometry(0.1, 0.13, 6, 6);
    tlPole.translate(0, 3, 0);
    const bulbBox = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const lightData = [];
    for (const x of XS) for (const z of ZS) {
      lightData.push({ x: x + 10, z: z + 10, axis: 'z' });
      lightData.push({ x: x + 11.2, z: z + 8.8, axis: 'x' });
    }
    const tlInst = new THREE.InstancedMesh(tlPole, this.materials.darkMetal, lightData.length);
    const rInst = new THREE.InstancedMesh(bulbBox, this.materials.redLight, lightData.length);
    const gInst = new THREE.InstancedMesh(bulbBox, this.materials.greenLight, lightData.length);
    lightData.forEach((l, i) => {
      d.position.set(l.x, 0.12, l.z); d.rotation.set(0, 0, 0); d.scale.setScalar(1);
      d.updateMatrix(); tlInst.setMatrixAt(i, d.matrix);
      d.position.set(l.x, 6.2, l.z); d.updateMatrix(); rInst.setMatrixAt(i, d.matrix);
      d.position.set(l.x, 5.5, l.z); d.updateMatrix(); gInst.setMatrixAt(i, d.matrix);
    });
    [tlInst, rInst, gInst].forEach((m) => { m.instanceMatrix.needsUpdate = true; this.root.add(m); });
    this.trafficLightMeshes = { rInst, gInst, data: lightData };
    this.trafficPhase = -1;
  }

  _buildRoadNetwork() {
    for (let ix = 0; ix < XS.length; ix++) {
      this.roadNodes[ix] = [];
      for (let iz = 0; iz < ZS.length; iz++) {
        const node = { ix, iz, x: XS[ix], z: ZS[iz], neighbors: [] };
        this.roadNodes[ix][iz] = node;
        this.nodeIndex.set(`${ix},${iz}`, node);
      }
    }
    for (let ix = 0; ix < XS.length; ix++) {
      for (let iz = 0; iz < ZS.length; iz++) {
        const n = this.roadNodes[ix][iz];
        if (ix > 0) n.neighbors.push(this.roadNodes[ix - 1][iz]);
        if (ix < XS.length - 1) n.neighbors.push(this.roadNodes[ix + 1][iz]);
        if (iz > 0) n.neighbors.push(this.roadNodes[ix][iz - 1]);
        if (iz < ZS.length - 1) n.neighbors.push(this.roadNodes[ix][iz + 1]);
      }
    }
  }

  _buildNightLights() {
    this.lampLights = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffd39a, 0, 34, 1.7);
      l.castShadow = false;
      this.scene.add(l);
      this.lampLights.push(l);
    }
  }

  _insideBuilding(x, z, pad = 0) {
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.tag === 'building' && c.contains(x, z, pad)) return true;
    }
    return false;
  }

  setWet(w) {
    const m = this.materials;
    if (!m || !m.road) return;
    if (!this._wetBase) {
      this._wetBase = {
        roadR: m.road.roughness, roadM: m.road.metalness, roadE: m.road.envMapIntensity,
        asphR: m.asphaltPlain.roughness, asphM: m.asphaltPlain.metalness, asphE: m.asphaltPlain.envMapIntensity,
        sideR: m.sidewalk.roughness,
      };
    }
    const b = this._wetBase;
    m.road.roughness = b.roadR - 0.46 * w;
    m.road.metalness = b.roadM + 0.2 * w;
    m.road.envMapIntensity = b.roadE + 0.7 * w;
    m.asphaltPlain.roughness = b.asphR - 0.48 * w;
    m.asphaltPlain.metalness = b.asphM + 0.19 * w;
    m.asphaltPlain.envMapIntensity = b.asphE + 0.62 * w;
    m.sidewalk.roughness = b.sideR - 0.4 * w;
  }

  isOnRoad(x, z) {
    for (const rx of XS) if (Math.abs(x - rx) < ROAD_W / 2 + 1) return true;
    for (const rz of ZS) if (Math.abs(z - rz) < ROAD_W / 2 + 1) return true;
    return false;
  }

  nearestRoadLane(x, z) {
    let best = null, bestD = Infinity;
    for (const rx of XS) {
      const d = Math.abs(x - rx);
      if (d < bestD && z > ZS[0] - 30 && z < ZS[ZS.length - 1] + 30) {
        bestD = d; best = { x: rx + (x > rx ? 3.8 : -3.8), z, dir: 'z' };
      }
    }
    for (const rz of ZS) {
      const d = Math.abs(z - rz);
      if (d < bestD && x > XS[0] - 20 && x < XS[XS.length - 1] + 20) {
        bestD = d; best = { x, z: rz + (z > rz ? 3.8 : -3.8), dir: 'x' };
      }
    }
    return best;
  }

  canPass(axis) {
    // phase 0: NS green, 1: all red, 2: EW green, 3: all red
    if (axis === 'z') return this.trafficPhase === 0;
    return this.trafficPhase === 2;
  }

  zoneAt(x, z) {
    if (x < -165) return 'OCEAN BEACH';
    if (z > 290 && x > -100 && x < 140) return 'VICE MARINA';
    if (x > 80 && x < 300 && z > -210 && z < 140) return 'DOWNTOWN LEONIDA';
    if (x < -30 && z < -100) return 'ART DECO DISTRICT';
    if (x < 30) return 'PALM Boulevard';
    return 'LITTLE HAVANA';
  }

  /** Spawn points for player and vehicles, guaranteed on roads */
  getSpawnPoints() {
    return [
      { x: -165, z: 60, h: 0 },
      { x: -165, z: -70, h: 0 },
      { x: -100, z: -5, h: Math.PI / 2 },
      { x: 30, z: 60, h: 0 },
      { x: 95, z: -70, h: Math.PI },
      { x: 160, z: 125, h: Math.PI / 2 },
    ];
  }

  update(dt, sky, playerPos, elapsed) {
    const night = sky.nightFactor;
    // facade windows & neon glow stronger at night
    for (const m of this.neonMaterials) m.emissiveIntensity = 0.16 + night * 1.5;
    this.materials.lampBulb.color.setRGB(0.55 + night * 0.45, 0.48 + night * 0.38, 0.36 + night * 0.28);
    if (this.beacon) {
      this.beacon.visible = Math.sin(elapsed * 3.2) > 0;
    }
    // traffic light cycle: 0=NS green, 1=all red, 2=EW green, 3=all red
    const cycle = Math.floor(elapsed / 5.5) % 4;
    if (cycle !== this.trafficPhase) {
      this.trafficPhase = cycle;
      const { rInst, gInst, data } = this.trafficLightMeshes;
      const d = new THREE.Object3D();
      data.forEach((l, i) => {
        const green = (l.axis === 'z' && cycle === 0) || (l.axis === 'x' && cycle === 2);
        d.position.set(l.x, 6.2, l.z); d.scale.setScalar(green ? 0.001 : 1);
        d.updateMatrix(); rInst.setMatrixAt(i, d.matrix);
        d.position.set(l.x, 5.5, l.z); d.scale.setScalar(green ? 1 : 0.001);
        d.updateMatrix(); gInst.setMatrixAt(i, d.matrix);
      });
      d.scale.setScalar(1);
      rInst.instanceMatrix.needsUpdate = true;
      gInst.instanceMatrix.needsUpdate = true;
    }

    // move pooled point lights to nearest street lamps
    if (night > 0.35 && playerPos) {
      const near = this.lamps
        .map((l) => ({ l, d: (l.x - playerPos.x) ** 2 + (l.z - playerPos.z) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, this.lampLights.length);
      near.forEach((entry, i) => {
        const light = this.lampLights[i];
        light.position.set(entry.l.x, 7.8, entry.l.z);
        light.intensity = (night - 0.35) * 42;
      });
    } else {
      for (const l of this.lampLights) l.intensity = 0;
    }
  }
}
