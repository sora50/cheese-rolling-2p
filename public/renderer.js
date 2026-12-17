/**
 * Clean Pastoral 3D Cooper's Hill Renderer (Three.js)
 * Inspired by Runaway Cheese (転がりチーズ):
 * - Pale blue Gloucestershire sky (#a9cdea) + soft horizon mist
 * - Organic mottled meadow grass (#5f8f3e / #4c7731) curving over a rounded hill crest
 * - Rustic dark-brown wooden post-and-rail fences (#7a5a3a) dipping below the crest
 * - Thin authentic upright Double Gloucester cheese wheel (#e3a03a / #f3cf72) + cream motion trail
 * - 6 clean stylized 3D obstacles: rock, horizontal log, hay bale, gorse bush with yellow flowers, mud, bump
 * - Articulated 3D chasers with crisp diagonal shadows, horizontal air-dive lunges, belly-flops & 3D tumbles
 */

import * as THREE from './vendor/three.min.js';

const WORLD_HALF_WIDTH = 5.2; // matches engine.js

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hillCurveX() {
  return 0;
}

function hillUndulationY() {
  return 0;
}

// Straight left-to-right Cooper's Hill with a genuine rounded vertical crest plunging into the valley!
function hillGroundY(dz) {
  const crestDrop = dz > 0 ? -(dz * dz) * 0.0054 : 0;
  return -dz * 0.14 + crestDrop;
}

function toLocal3D(wx, wz, wy, anchorZ, _baseCurveX, _baseUndulY, outVec) {
  const dz = wz - anchorZ;
  const gy = hillGroundY(dz);
  outVec.set(
    wx * WORLD_HALF_WIDTH,
    gy + wy,
    -dz
  );
  return outVec;
}

// ---------- Organic Procedural Pastoral Textures ----------

function createPastoralGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');

  // Base warm English meadow green
  ctx.fillStyle = '#5e9639';
  ctx.fillRect(0, 0, 1024, 1024);

  // Soft seamless mottled meadow patches
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const r = 34 + Math.random() * 76;
    ctx.fillStyle = Math.random() < 0.52
      ? 'rgba(116, 173, 64, 0.22)'
      : 'rgba(67, 118, 42, 0.20)';
    for (const ox of [-1024, 0, 1024]) {
      for (const oy of [-1024, 0, 1024]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp fine grass blade strokes for silky Retina foreground smoothness!
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    ctx.fillStyle = Math.random() < 0.5
      ? 'rgba(155, 204, 92, 0.20)'
      : 'rgba(54, 96, 33, 0.18)';
    ctx.fillRect(x, y, 2, 7 + Math.random() * 10);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createCheeseRindTexture(accentColor) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');

  // Authentic warm orange-gold Double Gloucester wax rind (#e3a03a)
  ctx.fillStyle = '#e3a03a';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle rind texture bands so high-speed rolling spin reads cleanly
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 243, 199, 0.18)' : 'rgba(161, 86, 14, 0.16)';
    ctx.fillRect(i * 16, 0, 7, 128);
  }

  // Thin crisp 1P / 2P competition wax stripe down center of rind
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 50, 256, 28);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(i * 32 + 8, 59, 12, 8);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheeseFaceTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  const grad = ctx.createRadialGradient(115, 115, 12, 128, 128, 128);
  grad.addColorStop(0, '#fae08c');
  grad.addColorStop(0.75, '#f3cf72');
  grad.addColorStop(1, '#d9962b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle aged cheese speckles & dimples
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = 'rgba(196, 126, 24, 0.22)';
    const a = (i / 14) * Math.PI * 2;
    const rad = 32 + (i % 3) * 26;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad, 6 + (i % 4) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLogBarkTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#6e4b2e';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#54361f' : '#855c3a';
    ctx.fillRect(0, i * 4.3, 256, 2.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWoodEndTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#dfb882';
  ctx.fillRect(0, 0, 128, 128);
  for (let r = 56; r > 8; r -= 10) {
    ctx.strokeStyle = '#9c6e3b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHayTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d8b55a';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 480; i++) {
    ctx.strokeStyle = Math.random() < 0.5 ? '#edd282' : '#ad8a34';
    ctx.lineWidth = 2;
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 26, y + (Math.random() - 0.5) * 14);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Stylized 3D Models ----------

function buildCheeseMesh(slot, textures) {
  const group = new THREE.Group();
  const isRed = slot === 0;

  // Authentic thin upright Double Gloucester wheel matching Runaway Cheese silhouette!
  const radius = 0.35;
  const thickness = 0.135;
  const geo = new THREE.CylinderGeometry(radius, radius, thickness, 32, 1);
  geo.rotateZ(Math.PI / 2);

  const sideMat = new THREE.MeshStandardMaterial({
    map: isRed ? textures.cheeseRindRed : textures.cheeseRindBlue,
    roughness: 0.42,
    metalness: 0.02,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: textures.cheeseFace,
    roughness: 0.45,
    metalness: 0.02,
  });

  const wheel = new THREE.Mesh(geo, [sideMat, faceMat, faceMat]);
  wheel.castShadow = true;
  wheel.receiveShadow = true;
  wheel.position.y = radius;
  group.add(wheel);

  // Smooth rounded bevel rims
  const rimGeo = new THREE.TorusGeometry(radius - 0.018, 0.022, 10, 32);
  rimGeo.rotateY(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe3a03a,
    roughness: 0.38,
  });
  const rimL = new THREE.Mesh(rimGeo, rimMat);
  rimL.position.set(-thickness * 0.46, 0, 0);
  const rimR = new THREE.Mesh(rimGeo, rimMat);
  rimR.position.set(thickness * 0.46, 0, 0);
  wheel.add(rimL, rimR);

  // Subtle colored ribbon marker ring on 2P/1P ground shadow edge only when needed
  const ringGeo = new THREE.RingGeometry(0.32, 0.40, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: isRed ? 0xef4444 : 0x3b82f6,
    transparent: true,
    opacity: isRed ? 0.28 : 0.55,
    depthWrite: false,
  });
  const groundRing = new THREE.Mesh(ringGeo, ringMat);
  groundRing.position.y = 0.03;
  group.add(groundRing);

  return { group, wheel, sideMat, faceMat, groundRing };
}

function buildObstacleMesh(type, variant, shared) {
  const group = new THREE.Group();

  if (type === 'rock') {
    const rock = new THREE.Mesh(shared.rockGeos[variant % shared.rockGeos.length], shared.rockMat);
    rock.position.y = 0.38;
    rock.rotation.y = variant * 1.5;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  } else if (type === 'log') {
    const log = new THREE.Mesh(shared.logGeo, [shared.barkMat, shared.woodEndMat, shared.woodEndMat]);
    log.position.y = 0.25;
    log.rotation.y = (variant - 1) * 0.14;
    log.castShadow = true;
    log.receiveShadow = true;
    group.add(log);
  } else if (type === 'hay') {
    const bale = new THREE.Mesh(shared.hayGeo, shared.hayMat);
    bale.position.y = 0.52;
    bale.rotation.y = variant * 0.4;
    bale.castShadow = true;
    bale.receiveShadow = true;
    group.add(bale);

    for (const ox of [-0.26, 0.26]) {
      const strap = new THREE.Mesh(shared.twineGeo, shared.twineMat);
      strap.position.set(ox, 0.52, 0);
      group.add(strap);
    }
  } else if (type === 'bush') {
    // Pastoral English gorse bush (#34502a / #6f8f3c) with bright yellow blossoms (#efc72c)!
    const puffs = [
      [0, 0.46, 0, 0.72],
      [-0.48, 0.34, 0.18, 0.52],
      [0.46, 0.36, -0.15, 0.54],
      [0.12, 0.32, 0.42, 0.46],
    ];
    puffs.forEach(([px, py, pz, pr], idx) => {
      const m = new THREE.Mesh(shared.bushGeo, idx % 2 === 0 ? shared.bushMat1 : shared.bushMat2);
      m.position.set(px, py, pz);
      m.scale.set(pr, pr * 0.78, pr);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    });
    // Yellow gorse flowers dotted across the bush
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + variant;
      const rad = 0.25 + (i % 3) * 0.22;
      const fl = new THREE.Mesh(shared.flowerGeo, shared.flowerMat);
      fl.position.set(Math.cos(a) * rad, 0.54 + (i % 2) * 0.22, Math.sin(a) * rad * 0.85);
      group.add(fl);
    }
  } else if (type === 'mud') {
    const outer = new THREE.Mesh(shared.mudOuterGeo, shared.mudRimMat);
    outer.position.y = 0.025;
    outer.receiveShadow = true;
    group.add(outer);

    const inner = new THREE.Mesh(shared.mudInnerGeo, shared.mudGlossMat);
    inner.position.set(0.05, 0.04, -0.04);
    inner.receiveShadow = true;
    group.add(inner);
  } else if (type === 'bump') {
    // Smooth grassy earth hillock/ramp
    const mound = new THREE.Mesh(shared.bumpGeo, shared.bumpMat);
    mound.scale.set(1.25, 0.52, 1.32);
    mound.position.y = 0.01;
    mound.castShadow = true;
    mound.receiveShadow = true;
    group.add(mound);
  }

  return group;
}

function buildHumanModel(style, shared) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.92;
  root.add(body);

  const shirtMat = new THREE.MeshStandardMaterial({ color: style.shirt, roughness: 0.62 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: style.shorts, roughness: 0.72 });
  const skinMat = new THREE.MeshStandardMaterial({ color: style.skin, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: style.hair, roughness: 0.75 });

  // Clean stylized torso + shoulders (matching Runaway Cheese runners)
  const torso = new THREE.Mesh(shared.torsoGeo, shirtMat);
  torso.position.y = 0.16;
  torso.castShadow = true;
  body.add(torso);

  const pelvis = new THREE.Mesh(shared.pelvisGeo, pantsMat);
  pelvis.position.y = -0.14;
  pelvis.castShadow = true;
  body.add(pelvis);

  const head = new THREE.Mesh(shared.headGeo, skinMat);
  head.position.y = 0.66;
  head.castShadow = true;
  body.add(head);

  const hair = new THREE.Mesh(shared.hairGeo, hairMat);
  hair.position.set(0, 0.72, 0.02);
  body.add(hair);

  if (style.hat === 'headband') {
    const band = new THREE.Mesh(shared.headbandGeo, shared.whiteMat);
    band.position.y = 0.72;
    body.add(band);
  } else if (style.hat === 'cap') {
    const cap = new THREE.Mesh(shared.hairGeo, shirtMat);
    cap.position.set(0, 0.74, 0.02);
    cap.scale.set(1.06, 1.05, 1.06);
    body.add(cap);
  }

  // Sleeved upper arms + hands
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.33, 0.34, 0);
  const leftArm = new THREE.Mesh(shared.limbGeo, shirtMat);
  leftArm.position.y = -0.2;
  leftArm.castShadow = true;
  const leftHand = new THREE.Mesh(shared.handGeo, skinMat);
  leftHand.position.y = -0.44;
  leftArmPivot.add(leftArm, leftHand);
  body.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.33, 0.34, 0);
  const rightArm = new THREE.Mesh(shared.limbGeo, shirtMat);
  rightArm.position.y = -0.2;
  rightArm.castShadow = true;
  const rightHand = new THREE.Mesh(shared.handGeo, skinMat);
  rightHand.position.y = -0.44;
  rightArmPivot.add(rightArm, rightHand);
  body.add(rightArmPivot);

  // Legs + shoes
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.14, -0.24, 0);
  const leftLeg = new THREE.Mesh(shared.legGeo, pantsMat);
  leftLeg.position.y = -0.28;
  leftLeg.castShadow = true;
  const leftShoe = new THREE.Mesh(shared.shoeGeo, shared.shoeMat);
  leftShoe.position.set(0, -0.58, -0.06);
  leftLegPivot.add(leftLeg, leftShoe);
  body.add(leftLegPivot);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.14, -0.24, 0);
  const rightLeg = new THREE.Mesh(shared.legGeo, pantsMat);
  rightLeg.position.y = -0.28;
  rightLeg.castShadow = true;
  const rightShoe = new THREE.Mesh(shared.shoeGeo, shared.shoeMat);
  rightShoe.position.set(0, -0.58, -0.06);
  rightLegPivot.add(rightLeg, rightShoe);
  body.add(rightLegPivot);

  return {
    root,
    body,
    shirtMat,
    origShirtColor: new THREE.Color(style.shirt),
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
  };
}

// Translucent pale cream motion ribbon trail behind rolling cheeses (#fff4d6)
class CheeseTrail {
  constructor(scene, colorHex) {
    this.maxPoints = 18;
    this.points = []; // { wx, wz, wy }
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array(this.maxPoints * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const indices = [];
    for (let i = 0; i < this.maxPoints - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._v = new THREE.Vector3();
  }

  reset() {
    this.points.length = 0;
    this.mesh.visible = false;
  }

  update(pl, focusZ, baseCurveX, baseUndulY) {
    if (!pl || !pl.al) {
      this.mesh.visible = false;
      return;
    }

    const last = this.points[this.points.length - 1];
    if (!last || Math.abs(pl.z - last.wz) > 0.32 || Math.abs(pl.x - last.wx) > 0.03) {
      this.points.push({ wx: pl.x, wz: pl.z, wy: pl.y });
      if (this.points.length > this.maxPoints) this.points.shift();
    }

    if (this.points.length < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    const posAttr = this.mesh.geometry.attributes.position;
    for (let i = 0; i < this.maxPoints; i++) {
      const idx = Math.min(i, this.points.length - 1);
      const pt = this.points[idx];
      const frac = i / (this.maxPoints - 1);
      const halfW = 0.085 * frac;
      toLocal3D(pt.wx, pt.wz, pt.wy + 0.06, focusZ, baseCurveX, baseUndulY, this._v);
      posAttr.setXYZ(i * 2, this._v.x - halfW, this._v.y, this._v.z);
      posAttr.setXYZ(i * 2 + 1, this._v.x + halfW, this._v.y, this._v.z);
    }
    posAttr.needsUpdate = true;
  }
}

// ---------- Main Three.js HillRenderer ----------

export class HillRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.fxCanvas = document.getElementById('fx-canvas');
    this.fxCtx = this.fxCanvas ? this.fxCanvas.getContext('2d') : null;

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.particles = [];
    this.popups = [];
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.idleScrollZ = 0;

    this.camX = 0;
    this.camAnchorZ = null;
    this.camFov = 54;
    this.camRoll = 0;

    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._projVec = new THREE.Vector3();

    this._initThree();
    this._initSceneObjects();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  _initThree() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Clean pale Gloucestershire sky blue (#a9cdea) + soft valley mist!
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xa9cdea);
    this.scene.fog = new THREE.Fog(0xa9cdea, 28, 76);

    this.camera = new THREE.PerspectiveCamera(54, this.width / this.height, 0.3, 160);

    // High-contrast outdoor sunlight for razor-sharp diagonal ground shadows (anchors humans & cheese to grass!)
    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x3b6327, 0.78);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff8e2, 2.35);
    sun.position.set(-14, 22, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 64;
    sun.shadow.camera.left = -13;
    sun.shadow.camera.right = 13;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -20;
    sun.shadow.bias = -0.0006;
    this.scene.add(sun);

    // Subtle distant low Gloucestershire valley horizon sitting BELOW the hill crest
    const valley = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 80),
      new THREE.MeshBasicMaterial({ color: 0x7da57d })
    );
    valley.rotation.x = -Math.PI / 2;
    valley.position.set(0, -14.5, -72);
    this.scene.add(valley);
  }

  _initSceneObjects() {
    this.textures = {
      grass: createPastoralGrassTexture(),
      cheeseRindRed: createCheeseRindTexture('#ef4444'),
      cheeseRindBlue: createCheeseRindTexture('#2563eb'),
      cheeseFace: createCheeseFaceTexture(),
      bark: createLogBarkTexture(),
      woodEnd: createWoodEndTexture(),
      hay: createHayTexture(),
    };

    // Authentic true-to-life obstacle proportions relative to 1.65m humans & 0.35m cheese wheel!
    const rockGeos = [0, 1, 2].map((seed) => {
      const g = new THREE.IcosahedronGeometry(0.58, 2);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const n = 1 + Math.sin(vx * 2.9 + seed) * 0.14 + Math.cos(vy * 3.5 + vz * 2.4 + seed) * 0.12;
        pos.setXYZ(i, vx * n * 1.1, vy * n * 0.85, vz * n);
      }
      g.computeVertexNormals();
      return g;
    });

    const logGeo = new THREE.CylinderGeometry(0.24, 0.27, 2.08, 18);
    logGeo.rotateZ(Math.PI / 2);

    const hayGeo = new THREE.CylinderGeometry(0.52, 0.52, 1.12, 26);
    hayGeo.rotateZ(Math.PI / 2);

    const twineGeo = new THREE.TorusGeometry(0.532, 0.028, 8, 26);
    twineGeo.rotateY(Math.PI / 2);

    const mudOuterGeo = new THREE.CircleGeometry(0.96, 26);
    mudOuterGeo.rotateX(-Math.PI / 2);
    const mudInnerGeo = new THREE.CircleGeometry(0.76, 26);
    mudInnerGeo.rotateX(-Math.PI / 2);

    this.shared = {
      rockGeos,
      rockMat: new THREE.MeshStandardMaterial({ color: 0x8c8a82, roughness: 0.84 }),
      logGeo,
      barkMat: new THREE.MeshStandardMaterial({ map: this.textures.bark, roughness: 0.9 }),
      woodEndMat: new THREE.MeshStandardMaterial({ map: this.textures.woodEnd, roughness: 0.78 }),
      hayGeo,
      hayMat: new THREE.MeshStandardMaterial({ map: this.textures.hay, roughness: 0.88 }),
      twineGeo,
      twineMat: new THREE.MeshStandardMaterial({ color: 0x9c6e2f, roughness: 0.7 }),
      bushGeo: new THREE.SphereGeometry(1, 14, 10),
      bushMat1: new THREE.MeshStandardMaterial({ color: 0x34502a, roughness: 0.88 }),
      bushMat2: new THREE.MeshStandardMaterial({ color: 0x5c8032, roughness: 0.86 }),
      flowerGeo: new THREE.SphereGeometry(0.09, 8, 6),
      flowerMat: new THREE.MeshStandardMaterial({ color: 0xefc72c, roughness: 0.45 }),
      mudOuterGeo,
      mudInnerGeo,
      mudRimMat: new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.75 }),
      mudGlossMat: new THREE.MeshStandardMaterial({ color: 0x6b3e1e, roughness: 0.1, metalness: 0.2 }),
      bumpGeo: new THREE.SphereGeometry(0.86, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
      bumpMat: new THREE.MeshStandardMaterial({ color: 0x6ca844, roughness: 0.88 }),

      // Articulated stylized humans
      torsoGeo: new THREE.CapsuleGeometry(0.24, 0.34, 8, 14),
      pelvisGeo: new THREE.CylinderGeometry(0.22, 0.2, 0.22, 14),
      headGeo: new THREE.SphereGeometry(0.21, 18, 14),
      hairGeo: new THREE.SphereGeometry(0.218, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      headbandGeo: new THREE.TorusGeometry(0.212, 0.03, 8, 18),
      limbGeo: new THREE.CapsuleGeometry(0.072, 0.34, 6, 10),
      handGeo: new THREE.SphereGeometry(0.072, 8, 8),
      legGeo: new THREE.CapsuleGeometry(0.092, 0.42, 6, 10),
      shoeGeo: new THREE.BoxGeometry(0.15, 0.10, 0.26),
      shoeMat: new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.75 }),
      whiteMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 }),

      // Rustic brown wooden post-and-rail farm fence (#7a5a3a)
      postGeo: new THREE.BoxGeometry(0.14, 1.05, 0.14),
      railGeo: new THREE.BoxGeometry(0.075, 0.09, 4.15),
      fenceMat: new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 }),
    };
    this.shared.headbandGeo.rotateX(Math.PI / 2);

    // 1. Dynamic 3D Rounded Crest Pastoral Hillside Mesh
    this.terrainSegX = 28;
    this.terrainSegZ = 64;
    this.terrainWidth = 90;
    this.terrainLength = 152;
    this.terrainGeo = new THREE.PlaneGeometry(
      this.terrainWidth,
      this.terrainLength,
      this.terrainSegX,
      this.terrainSegZ
    );
    this.terrainGeo.rotateX(-Math.PI / 2);
    const tPos = this.terrainGeo.attributes.position;
    this.terrainBaseXZ = new Float32Array(tPos.count * 2);
    for (let i = 0; i < tPos.count; i++) {
      const zVal = tPos.getZ(i) - 46; // +30m behind cheese -> -122m ahead down the valley
      tPos.setZ(i, zVal);
      this.terrainBaseXZ[i * 2] = tPos.getX(i);
      this.terrainBaseXZ[i * 2 + 1] = zVal;
    }

    this.textures.grass.repeat.set(9, 16);
    const terrainMat = new THREE.MeshStandardMaterial({
      map: this.textures.grass,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.terrainMesh = new THREE.Mesh(this.terrainGeo, terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);

    // 2. Two Thin Upright 3D Cheeses + Pale Cream Motion Trails
    this.cheeses = [
      buildCheeseMesh(0, this.textures),
      buildCheeseMesh(1, this.textures),
    ];
    this.scene.add(this.cheeses[0].group, this.cheeses[1].group);

    this.trails = [
      new CheeseTrail(this.scene, 0xfff4d6),
      new CheeseTrail(this.scene, 0xe0f2fe),
    ];

    // 3. Dynamic Obstacle & Human Pools
    this.obstacleMap = new Map();
    this.humanMap = new Map();

    // 4. Rustic Brown Post-and-Rail Fences (2 rails high, dipping smoothly over the hill crest!)
    this.fenceSpacing = 4.0;
    this.fenceRows = [];
    for (let i = 0; i < 30; i++) {
      const row = {
        lPost: new THREE.Mesh(this.shared.postGeo, this.shared.fenceMat),
        rPost: new THREE.Mesh(this.shared.postGeo, this.shared.fenceMat),
        lRailTop: new THREE.Mesh(this.shared.railGeo, this.shared.fenceMat),
        lRailBot: new THREE.Mesh(this.shared.railGeo, this.shared.fenceMat),
        rRailTop: new THREE.Mesh(this.shared.railGeo, this.shared.fenceMat),
        rRailBot: new THREE.Mesh(this.shared.railGeo, this.shared.fenceMat),
      };
      row.lPost.castShadow = true;
      row.rPost.castShadow = true;
      this.scene.add(row.lPost, row.rPost, row.lRailTop, row.lRailBot, row.rRailTop, row.rRailBot);
      this.fenceRows.push(row);
    }

    // 5. 3D Particle Pool
    this.particleMeshes = [];
    const ptGeo = new THREE.SphereGeometry(0.10, 8, 6);
    for (let i = 0; i < 80; i++) {
      const m = new THREE.Mesh(ptGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }));
      m.visible = false;
      this.scene.add(m);
      this.particleMeshes.push(m);
    }
  }

  resetTrails() {
    this.trails.forEach((t) => t.reset());
    this.camAnchorZ = null;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / Math.max(1, this.height);
    this.camera.updateProjectionMatrix();

    if (this.fxCanvas && this.fxCtx) {
      this.fxCanvas.width = Math.round(this.width * this.dpr);
      this.fxCanvas.height = Math.round(this.height * this.dpr);
      this.fxCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
  }

  triggerShake(mag = 6, dur = 0.2) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, dur);
  }

  spawnPopup(text, worldX, worldZ, color = '#fde047', scale = 1) {
    this.popups.push({
      text,
      x: worldX,
      z: worldZ,
      y: 1.5,
      color,
      scale,
      life: 1.0,
      maxLife: 1.0,
    });
  }

  spawnBurst(worldX, worldZ, worldY, color, count = 8, spread = 1.5) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.particleMeshes.length) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.4 + Math.random() * spread;
      this.particles.push({
        x: worldX,
        z: worldZ,
        y: worldY + Math.random() * 0.3,
        vx: Math.cos(ang) * spd * 0.42,
        vz: Math.sin(ang) * spd * 2.0,
        vy: 2.0 + Math.random() * 4.2,
        scale: 0.65 + Math.random() * 0.7,
        color,
        life: 0.42 + Math.random() * 0.28,
        maxLife: 0.7,
      });
    }
  }

  _updateEffects(dt) {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeMag = 0;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.z += pt.vz * dt;
      pt.vy -= 14 * dt;
      pt.y = Math.max(0, pt.y + pt.vy * dt);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y += 1.6 * dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  _updateTerrain(focusZ) {
    const pos = this.terrainGeo.attributes.position;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const bx = this.terrainBaseXZ[i * 2];
      const bz = this.terrainBaseXZ[i * 2 + 1];
      const dz = -bz;

      // Soft gentle pasture banks outside the straight wooden fences
      const edgeDist = Math.max(0, Math.abs(bx) - WORLD_HALF_WIDTH - 1.4);
      const outerRoll = edgeDist * 0.085;

      const gy = hillGroundY(dz) + outerRoll;
      pos.setXYZ(i, bx, gy, bz);
    }
    pos.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();

    // POSITIVE offset.y matches rotated PlaneGeometry UV orientation (v=1 far, v=0 near):
    // 1 texture repeat = terrainLength / repeat.y = 152 / 16 = 9.5m -> locks grass 1:1 to rocks & fences!
    this.textures.grass.offset.y = focusZ / (this.terrainLength / 16);
  }

  _updateFences(focusZ, baseCurveX, baseUndulY) {
    const spacing = this.fenceSpacing;
    const startIdx = Math.floor((focusZ - 22) / spacing);
    const edgeX = (WORLD_HALF_WIDTH + 0.45) / WORLD_HALF_WIDTH;

    for (let i = 0; i < this.fenceRows.length; i++) {
      const row = this.fenceRows[i];
      const wz = (startIdx + i) * spacing;
      const wzNext = wz + spacing;

      const pL = toLocal3D(-edgeX, wz, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec).clone();
      const pL2 = toLocal3D(-edgeX, wzNext, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec2).clone();
      const pR = toLocal3D(edgeX, wz, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec).clone();
      const pR2 = toLocal3D(edgeX, wzNext, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec2).clone();

      row.lPost.position.set(pL.x, pL.y + 0.48, pL.z);
      row.rPost.position.set(pR.x, pR.y + 0.48, pR.z);

      const placeRail = (rail, a, b, yOff) => {
        rail.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + yOff, (a.z + b.z) * 0.5);
        rail.lookAt(b.x, b.y + yOff, b.z);
      };
      placeRail(row.lRailTop, pL, pL2, 0.82);
      placeRail(row.lRailBot, pL, pL2, 0.44);
      placeRail(row.rRailTop, pR, pR2, 0.82);
      placeRail(row.rRailBot, pR, pR2, 0.44);
    }
  }

  renderIdle(dt) {
    this.idleScrollZ += dt * 11.5;
    const z = this.idleScrollZ;
    const demoHumans = [
      { id: 101, x: -0.64, z: z - 4.4, y: 0, s: 'chasing', r: 0, ph: z * 1.15, c: { shirt: '#d93b3b', shorts: '#3b4252', skin: '#e8b88a', hair: '#7c4a21', hat: 'none' } },
      { id: 102, x: -0.22, z: z - 3.6, y: 0, s: 'chasing', r: 0, ph: z * 1.15 + 1.5, c: { shirt: '#2b6cb0', shorts: '#1e293b', skin: '#f5cfa0', hair: '#d4b46a', hat: 'none' } },
      { id: 103, x: 0.22, z: z - 4.6, y: 0, s: 'chasing', r: 0, ph: z * 1.15 + 3.0, c: { shirt: '#2f855a', shorts: '#3e2723', skin: '#f0c090', hair: '#5a3820', hat: 'none' } },
      { id: 104, x: 0.62, z: z - 3.8, y: 0, s: 'chasing', r: 0, ph: z * 1.15 + 4.4, c: { shirt: '#1f2937', shorts: '#334155', skin: '#f4c79c', hair: '#18181b', hat: 'none' } },
    ];
    const fakeState = {
      ph: 'idle',
      p: [
        { s: 0, x: Math.sin(z * 0.08) * 0.24, z, y: 0, sp: z * 2.8, tl: Math.cos(z * 0.08) * 0.16, al: 1, md: 0, bs: 0, st: 0, vz: 14, jy: 0 },
        { s: 1, x: 0.36 + Math.cos(z * 0.07) * 0.22, z: z + 2.4, y: 0, sp: z * 2.8, tl: -Math.sin(z * 0.07) * 0.14, al: 1, md: 0, bs: 0, st: 0, vz: 14, jy: 0 },
      ],
      h: demoHumans,
      o: [
        [901, 'hay', 0.12, Math.floor(z / 28) * 28 + 24, 0, 0],
        [902, 'log', -0.35, Math.floor(z / 28) * 28 + 36, 1, 0],
        [903, 'bush', 0.45, Math.floor(z / 28) * 28 + 48, 2, 0],
      ],
    };
    this.render(fakeState, 0, dt);
  }

  render(state, focusSlot, dt) {
    this._updateEffects(dt);

    const focus = state.p[focusSlot] || state.p[0];
    const focusZ = focus.z;

    // Dynamic Spring-Lagged Camera Anchor Z:
    const speedOffset = clamp((focus.vz - 13.0) * 0.12 + (focus.jy || 0) * 0.55, -1.2, 1.4);
    const desiredAnchorZ = focusZ - speedOffset;
    if (this.camAnchorZ === null || Math.abs(desiredAnchorZ - this.camAnchorZ) > 12) {
      this.camAnchorZ = desiredAnchorZ;
    } else {
      this.camAnchorZ += (desiredAnchorZ - this.camAnchorZ) * clamp(dt * 4.8, 0, 1);
    }

    const anchorZ = this.camAnchorZ;
    const baseCurveX = hillCurveX(anchorZ);
    const baseUndulY = hillUndulationY(anchorZ);

    // 1. Straight hillside with rounded downhill crest + rustic brown wooden fences
    this._updateTerrain(anchorZ);
    this._updateFences(anchorZ, baseCurveX, baseUndulY);

    // 2. Thin Upright 3D Cheeses + Pale Cream Motion Trails
    for (let i = 0; i < 2; i++) {
      const pl = state.p[i];
      const meshObj = this.cheeses[i];
      if (!pl) {
        meshObj.group.visible = false;
        this.trails[i].reset();
        continue;
      }
      meshObj.group.visible = true;
      toLocal3D(pl.x, pl.z, pl.y, anchorZ, baseCurveX, baseUndulY, meshObj.group.position);

      meshObj.groundRing.position.y = -pl.y + 0.035;
      meshObj.groundRing.rotation.x = -Math.PI / 2 - 0.14;
      const ringScale = clamp(1 - pl.y * 0.12, 0.55, 1.0);
      meshObj.groundRing.scale.setScalar(ringScale);

      meshObj.wheel.rotation.x = -pl.sp;
      meshObj.group.rotation.z = -pl.tl;
      meshObj.group.rotation.y = -pl.tl * 0.35;

      const tint = pl.md ? 0x9c7350 : 0xffffff;
      meshObj.sideMat.color.setHex(tint);
      meshObj.faceMat.color.setHex(tint);

      this.trails[i].update(pl, anchorZ, baseCurveX, baseUndulY);
    }

    // 3. Sync 6 Fixed 3D Obstacles
    const activeObsIds = new Set();
    for (const o of state.o) {
      const [id, type, ox, oz, variant, hitFlash] = o;
      activeObsIds.add(id);
      let mesh = this.obstacleMap.get(id);
      if (!mesh) {
        mesh = buildObstacleMesh(type, variant, this.shared);
        this.scene.add(mesh);
        this.obstacleMap.set(id, mesh);
      }
      toLocal3D(ox, oz, 0, anchorZ, baseCurveX, baseUndulY, mesh.position);
      if (hitFlash) {
        mesh.scale.set(1.14, 0.86, 1.14);
      } else {
        mesh.scale.set(1, 1, 1);
      }
    }
    for (const [id, mesh] of this.obstacleMap) {
      if (!activeObsIds.has(id)) {
        this.scene.remove(mesh);
        this.obstacleMap.delete(id);
      }
    }

    // 4. Sync Articulated 3D Chasing Humans
    const activeHumanIds = new Set();
    for (const h of state.h) {
      activeHumanIds.add(h.id);
      let model = this.humanMap.get(h.id);
      if (!model) {
        model = buildHumanModel(h.c, this.shared);
        this.scene.add(model.root);
        this.humanMap.set(h.id, model);
      }

      toLocal3D(h.x, h.z, h.y, anchorZ, baseCurveX, baseUndulY, model.root.position);

      const stride = Math.sin(h.ph);
      if (h.s === 'waiting') {
        model.body.position.y = 0.78;
        model.body.rotation.set(-0.48, 0, 0);
        model.leftArmPivot.rotation.x = -0.6;
        model.rightArmPivot.rotation.x = 0.45;
        model.leftLegPivot.rotation.x = 0.35;
        model.rightLegPivot.rotation.x = -0.45;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'diving') {
        model.body.position.y = 0.65;
        model.body.rotation.set(-1.38, 0, 0);
        model.leftArmPivot.rotation.x = -2.85;
        model.rightArmPivot.rotation.x = -2.85;
        model.leftLegPivot.rotation.x = 0.35;
        model.rightLegPivot.rotation.x = 0.15;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'recovery') {
        model.body.position.y = 0.28;
        model.body.rotation.set(-1.52, 0, 0.15);
        model.leftArmPivot.rotation.x = -1.6;
        model.rightArmPivot.rotation.x = -1.4;
        model.leftLegPivot.rotation.x = 0.1;
        model.rightLegPivot.rotation.x = -0.1;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'tumbled') {
        model.body.position.y = 0.88;
        model.body.rotation.set(h.r * 1.15, h.r * 0.55, h.r * 0.85);
        model.leftArmPivot.rotation.x = -2.4;
        model.rightArmPivot.rotation.x = -2.4;
        model.leftLegPivot.rotation.x = 0.8;
        model.rightLegPivot.rotation.x = -0.8;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'mudded') {
        model.body.position.y = 0.72;
        model.body.rotation.set(-0.85, 0, Math.sin(h.r) * 0.5);
        model.shirtMat.color.setHex(0x6b3e1e);
      } else if (h.s === 'celebrating') {
        model.body.position.y = 0.92;
        model.body.rotation.set(0, 0, 0);
        model.leftArmPivot.rotation.x = -2.8;
        model.rightArmPivot.rotation.x = -2.8;
        model.leftLegPivot.rotation.x = 0;
        model.rightLegPivot.rotation.x = 0;
        model.root.position.y += Math.abs(Math.sin(performance.now() * 0.014)) * 0.42;
      } else {
        model.body.position.y = 0.92;
        model.body.rotation.set(-0.28, 0, stride * 0.07);
        model.leftLegPivot.rotation.x = stride * 1.05;
        model.rightLegPivot.rotation.x = -stride * 1.05;
        model.leftArmPivot.rotation.x = -stride * 0.9 - 0.35;
        model.rightArmPivot.rotation.x = stride * 0.9 - 0.35;
        model.shirtMat.color.copy(model.origShirtColor);
      }
    }
    for (const [id, model] of this.humanMap) {
      if (!activeHumanIds.has(id)) {
        this.scene.remove(model.root);
        this.humanMap.delete(id);
      }
    }

    // 5. Update 3D Particle Meshes
    for (let i = 0; i < this.particleMeshes.length; i++) {
      const m = this.particleMeshes[i];
      const pt = this.particles[i];
      if (!pt) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      toLocal3D(pt.x, pt.z, pt.y, anchorZ, baseCurveX, baseUndulY, m.position);
      const s = pt.scale * clamp(pt.life / pt.maxLife, 0.1, 1);
      m.scale.setScalar(s);
      m.material.color.set(pt.color);
    }

    // 6. Faithful Runaway Cheese Over-the-Pack Camera Framing:
    // Top ~32% pale sky & misty valley | Mid ~32-55% rounded crest & cheese | Bottom ~55-88% full chasing pack!
    const targetCamX = focus.x * WORLD_HALF_WIDTH * 0.42;
    this.camX = lerp(this.camX, targetCamX, clamp(dt * 7.0, 0, 1));

    const targetFov = 54 + clamp((focus.vz - 12) * 0.42, 0, 7) + (focus.jy > 0.2 ? 2.0 : 0);
    this.camFov = lerp(this.camFov, targetFov, clamp(dt * 5, 0, 1));
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    this.camRoll = lerp(this.camRoll, -focus.tl * 0.05, clamp(dt * 6, 0, 1));

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      const sm = (this.shakeMag / 26) * (this.shakeTime / 0.2);
      shakeX = (Math.random() - 0.5) * sm;
      shakeY = (Math.random() - 0.5) * sm;
    }

    this.camera.position.set(
      this.camX + shakeX,
      8.8 + focus.y * 0.12 + shakeY,
      12.2
    );
    const lookX = focus.x * WORLD_HALF_WIDTH * 0.42;
    this.camera.lookAt(lookX, -3.7, -12.5);
    this.camera.rotation.z += this.camRoll;

    this.renderer.render(this.scene, this.camera);

    // 7. Crisp minimal 2D FX overlay
    this._renderFxOverlay(state, focusSlot, anchorZ, baseCurveX, baseUndulY);
  }

  _projectToScreen(wx, wz, wy, focusZ, baseCurveX, baseUndulY) {
    toLocal3D(wx, wz, wy, focusZ, baseCurveX, baseUndulY, this._projVec);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return null;
    return {
      sx: (this._projVec.x * 0.5 + 0.5) * this.width,
      sy: (-this._projVec.y * 0.5 + 0.5) * this.height,
    };
  }

  _renderFxOverlay(state, focusSlot, focusZ, baseCurveX, baseUndulY) {
    const ctx = this.fxCtx;
    if (!ctx) return;
    const W = this.width;
    const H = this.height;
    ctx.clearRect(0, 0, W, H);

    const focus = state.p[focusSlot] || state.p[0];

    // Minimal clean Rival Cheese marker so 2P opponents stay clear without visual clutter
    if (state.ph !== 'idle' && state.p.length === 2) {
      const rival = state.p[1 - focusSlot];
      if (rival && rival.al) {
        const dz = rival.z - focus.z;
        const color = rival.s === 0 ? '#ef4444' : '#2563eb';
        if (dz < -9.5) {
          const sx = clamp(W * (0.5 + rival.x * 0.36), 54, W - 54);
          const sy = H - 36;
          ctx.save();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(sx - 44, sy - 13, 88, 26, 13);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = '800 11.5px -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`▼ ${Math.abs(dz).toFixed(0)}m後方`, sx, sy);
          ctx.restore();
        } else {
          const sp = this._projectToScreen(rival.x, rival.z, rival.y + 1.05, focusZ, baseCurveX, baseUndulY);
          if (sp && sp.sy > 36 && sp.sy < H - 36) {
            ctx.save();
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(sp.sx - 20, sp.sy - 9, 40, 17, 8.5);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.font = '900 10px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(rival.s === 0 ? '1P' : '2P', sp.sx, sp.sy);
            ctx.restore();
          }
        }
      }
    }

    // Crisp comic popups (BLOCK!, DOMINO!!, +1 追っ手!)
    for (const pop of this.popups) {
      const sp = this._projectToScreen(pop.x, pop.z, pop.y, focusZ, baseCurveX, baseUndulY);
      if (!sp) continue;
      const alpha = clamp(pop.life / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(21 * pop.scale)}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(20, 42, 24, 0.85)';
      ctx.strokeText(pop.text, sp.sx, sp.sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sp.sx, sp.sy);
      ctx.restore();
    }
  }
}
