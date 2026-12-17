/**
 * True 3D Cooper's Hill Renderer built with Three.js
 * Smooth 60fps WebGL rendering for iPhone Safari:
 * - Dynamic curved steep 3D hillside with sunlit grass textures & soft shadows
 * - Rotating 3D Double Gloucester cheese wheels with red/blue wax ribbons
 * - Sculpted 3D fixed obstacles (mossy rocks, oak stumps, hay bales, grass bumps, wet mud)
 * - Articulated 3D stylized chasing humans tumbling head-over-heels in full 3D
 * - 3D white spectator fences, cheering crowd, trees, clouds, and 50m festival arches
 * - 3D particle pool + crisp Retina 2D overlay for Japanese comic callouts & swipe trail
 */

import * as THREE from './vendor/three.min.js';

const WORLD_HALF_WIDTH = 4.6; // matches engine.js (9.2m total slope width)
const SLOPE_GRADE = 0.44;     // ~24-25 deg steep Cooper's Hill plunging downhill feel!
const SLOPE_CURVATURE = 0.0018;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Deterministic hillside lateral S-curve
function hillCurveX(z) {
  return Math.sin(z * 0.022) * 3.1 + Math.sin(z * 0.053 + 1.1) * 1.35;
}

// Gentle hill crest undulation
function hillUndulationY(z) {
  return Math.sin(z * 0.042) * 0.75;
}

// Convert game world (x in [-1..1], z in meters, y height above grass) to camera-relative Three.js 3D position
function toLocal3D(wx, wz, wy, focusZ, baseCurveX, baseUndulY, outVec) {
  const dz = wz - focusZ; // positive = ahead down the hill, negative = behind
  const curveOffset = (hillCurveX(wz) - baseCurveX) * clamp(Math.abs(dz) / 14, 0, 1);
  const undulOffset = (hillUndulationY(wz) - baseUndulY) * clamp(Math.abs(dz) / 16, 0, 1);
  const groundY = -dz * SLOPE_GRADE - dz * dz * SLOPE_CURVATURE + undulOffset;

  outVec.set(
    wx * WORLD_HALF_WIDTH + curveOffset,
    groundY + wy,
    -dz
  );
  return outVec;
}

// ---------- Procedural Smooth PBR Textures ----------

function createGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Vibrant striped Cooper's Hill meadow grass
  const stripeCount = 4;
  const stripeH = c.height / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#55c449' : '#46b23e';
    ctx.fillRect(0, i * stripeH, c.width, stripeH);
  }

  // Soft grass blade grain
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * c.width;
    const y = Math.random() * c.height;
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(187, 247, 208, 0.16)' : 'rgba(20, 83, 45, 0.12)';
    ctx.fillRect(x, y, 2, 6 + Math.random() * 6);
  }

  // Natural worn center competition track highlight
  const trackGrad = ctx.createLinearGradient(c.width * 0.32, 0, c.width * 0.68, 0);
  trackGrad.addColorStop(0, 'rgba(134, 239, 172, 0)');
  trackGrad.addColorStop(0.5, 'rgba(220, 252, 231, 0.18)');
  trackGrad.addColorStop(1, 'rgba(134, 239, 172, 0)');
  ctx.fillStyle = trackGrad;
  ctx.fillRect(c.width * 0.32, 0, c.width * 0.36, c.height);

  // Subtle scattered wildflowers on edges
  for (let i = 0; i < 65; i++) {
    const side = Math.random() < 0.5 ? Math.random() * 0.24 : 0.76 + Math.random() * 0.24;
    ctx.fillStyle = Math.random() < 0.65 ? '#fef9c3' : '#ffffff';
    ctx.beginPath();
    ctx.arc(side * c.width, Math.random() * c.height, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCheeseSideTexture(ribbonColor, ribbonHighlight, isRed) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Rich golden Double Gloucester rind
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  if (isRed) {
    grad.addColorStop(0, '#d97706');
    grad.addColorStop(0.5, '#f59e0b');
    grad.addColorStop(1, '#d97706');
  } else {
    grad.addColorStop(0, '#ca8a04');
    grad.addColorStop(0.5, '#facc15');
    grad.addColorStop(1, '#ca8a04');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle cheese wheel rind ridges so rotation reads clearly at 60fps!
  for (let i = 0; i < 16; i++) {
    const x = (i / 16) * c.width;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 251, 235, 0.16)' : 'rgba(146, 64, 14, 0.15)';
    ctx.fillRect(x, 0, c.width / 32, c.height);
  }

  // Organic cheese dimples
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = 'rgba(180, 83, 9, 0.22)';
    ctx.beginPath();
    ctx.arc(Math.random() * c.width, Math.random() * c.height, 4 + Math.random() * 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp colored competition ribbon around circumference
  const bandH = c.height * 0.28;
  const bandY = (c.height - bandH) * 0.5;
  ctx.fillStyle = ribbonColor;
  ctx.fillRect(0, bandY, c.width, bandH);
  ctx.fillStyle = ribbonHighlight;
  ctx.fillRect(0, bandY + bandH * 0.28, c.width, bandH * 0.22);

  // Dashed white race ticks on ribbon so spinning speed pops visually!
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(i * (c.width / 8) + 12, bandY + bandH * 0.42, 18, 6);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheeseFaceTexture(isRed) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const cx = 128;
  const cy = 128;

  const grad = ctx.createRadialGradient(cx - 20, cy - 20, 10, cx, cy, 128);
  if (isRed) {
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.7, '#f59e0b');
    grad.addColorStop(1, '#b45309');
  } else {
    grad.addColorStop(0, '#fef9c3');
    grad.addColorStop(0.7, '#facc15');
    grad.addColorStop(1, '#a16207');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Spokes / wedge lines so wheel spin is super vivid
  ctx.strokeStyle = 'rgba(180, 83, 9, 0.25)';
  ctx.lineWidth = 6;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * 124, cy + Math.sin(a) * 124);
    ctx.stroke();
  }

  // Cute cheese holes
  const holes = [
    [-46, -40, 16], [52, -32, 12], [-34, 48, 13], [42, 46, 18], [0, -68, 10],
  ];
  for (const [hx, hy, hr] of holes) {
    ctx.fillStyle = 'rgba(180, 83, 9, 0.35)';
    ctx.beginPath();
    ctx.arc(cx + hx, cy + hy, hr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWoodTopTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 112; r > 12; r -= 14) {
    ctx.strokeStyle = r % 28 === 0 ? '#b45309' : '#d97706';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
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
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    ctx.strokeStyle = Math.random() < 0.5 ? '#fef08a' : '#a16207';
    ctx.lineWidth = 2;
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 24, y + (Math.random() - 0.5) * 14);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBumpChevronTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#84cc16');
  grad.addColorStop(1, '#15803d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Bright yellow bounce arrows
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let row = 0; row < 2; row++) {
    const cy = 96 + row * 72;
    ctx.beginPath();
    ctx.moveTo(68, cy + 28);
    ctx.lineTo(128, cy - 22);
    ctx.lineTo(188, cy + 28);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerSignTexture(label) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#14532d';
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 84, 18);
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.font = '900 48px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 50);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Stylized 3D Model Factories ----------

function buildCheeseMesh(slot, textures) {
  const group = new THREE.Group();
  const isRed = slot === 0;

  // Authentic compact Double Gloucester wheel (~40% of previous giant size)
  const radius = 0.29;
  const thickness = 0.19;
  const geo = new THREE.CylinderGeometry(radius, radius, thickness, 32, 1);
  geo.rotateZ(Math.PI / 2);

  const sideMat = new THREE.MeshStandardMaterial({
    map: isRed ? textures.cheeseSideRed : textures.cheeseSideBlue,
    roughness: 0.34,
    metalness: 0.05,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: isRed ? textures.cheeseFaceRed : textures.cheeseFaceBlue,
    roughness: 0.4,
    metalness: 0.02,
  });

  const wheel = new THREE.Mesh(geo, [sideMat, faceMat, faceMat]);
  wheel.castShadow = true;
  wheel.receiveShadow = true;
  wheel.position.y = radius;
  group.add(wheel);

  // Smooth rounded bevel rims on both sides of the compact cheese wheel
  const rimGeo = new THREE.TorusGeometry(radius - 0.022, 0.032, 12, 32);
  rimGeo.rotateY(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: isRed ? 0xea8c12 : 0xe5b814,
    roughness: 0.32,
    metalness: 0.04,
  });
  const rimL = new THREE.Mesh(rimGeo, rimMat);
  rimL.position.set(-thickness * 0.45, 0, 0);
  const rimR = new THREE.Mesh(rimGeo, rimMat);
  rimR.position.set(thickness * 0.45, 0, 0);
  wheel.add(rimL, rimR);

  // Crisp colored ground tracking ring directly under the compact cheese so it stays super readable!
  const ringGeo = new THREE.RingGeometry(0.35, 0.48, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: isRed ? 0xef4444 : 0x3b82f6,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const groundRing = new THREE.Mesh(ringGeo, ringMat);
  groundRing.position.y = 0.04;
  group.add(groundRing);

  // Orbiting 3D dizzy stars when stunned by rock/stump
  const starsGroup = new THREE.Group();
  starsGroup.position.y = radius * 2.7;
  starsGroup.visible = false;
  const starGeo = new THREE.OctahedronGeometry(0.11, 0);
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.6,
    roughness: 0.2,
  });
  for (let i = 0; i < 3; i++) {
    const st = new THREE.Mesh(starGeo, starMat);
    const a = (i * Math.PI * 2) / 3;
    st.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
    starsGroup.add(st);
  }
  group.add(starsGroup);

  return { group, wheel, sideMat, faceMat, groundRing, starsGroup };
}

function buildObstacleMesh(type, variant, shared) {
  const group = new THREE.Group();

  if (type === 'rock') {
    const rock = new THREE.Mesh(shared.rockGeos[variant % shared.rockGeos.length], shared.rockMat);
    rock.position.y = 0.56;
    rock.rotation.y = variant * 1.4;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);

    const moss = new THREE.Mesh(shared.mossGeo, shared.mossMat);
    moss.position.set(-0.14, 0.96, 0.08);
    moss.scale.set(1.1, 0.45, 0.9);
    group.add(moss);
  } else if (type === 'stump') {
    const trunk = new THREE.Mesh(shared.stumpGeo, [shared.barkMat, shared.woodTopMat, shared.barkMat]);
    trunk.position.y = 0.5;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    // Flared roots
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + variant * 0.6;
      const root = new THREE.Mesh(shared.rootGeo, shared.barkMat);
      root.position.set(Math.cos(a) * 0.52, 0.16, Math.sin(a) * 0.52);
      root.rotation.y = -a;
      root.rotation.z = 0.55;
      root.castShadow = true;
      group.add(root);
    }
  } else if (type === 'hay') {
    const bale = new THREE.Mesh(shared.hayGeo, shared.hayMat);
    bale.position.y = 0.66;
    bale.castShadow = true;
    bale.receiveShadow = true;
    group.add(bale);

    // 2 bright red binding twine straps
    for (const ox of [-0.36, 0.36]) {
      const strap = new THREE.Mesh(shared.twineGeo, shared.twineMat);
      strap.position.set(ox, 0.66, 0);
      group.add(strap);
    }
  } else if (type === 'bump') {
    const mound = new THREE.Mesh(shared.bumpGeo, shared.bumpMat);
    mound.scale.set(1.25, 0.55, 1.35);
    mound.position.y = 0.02;
    mound.castShadow = true;
    mound.receiveShadow = true;
    group.add(mound);
  } else if (type === 'mud') {
    const outer = new THREE.Mesh(shared.mudOuterGeo, shared.mudRimMat);
    outer.position.y = 0.03;
    outer.receiveShadow = true;
    group.add(outer);

    const inner = new THREE.Mesh(shared.mudInnerGeo, shared.mudGlossMat);
    inner.position.set(0.05, 0.05, -0.04);
    inner.receiveShadow = true;
    group.add(inner);
  }

  return group;
}

function buildHumanModel(style, shared) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.92;
  root.add(body);

  const shirtMat = new THREE.MeshStandardMaterial({ color: style.shirt, roughness: 0.55 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: style.shorts, roughness: 0.65 });
  const skinMat = new THREE.MeshStandardMaterial({ color: style.skin, roughness: 0.5 });
  const hairMat = new THREE.MeshStandardMaterial({ color: style.hair, roughness: 0.7 });

  // Rounded Torso
  const torso = new THREE.Mesh(shared.torsoGeo, shirtMat);
  torso.position.y = 0.16;
  torso.castShadow = true;
  body.add(torso);

  // Pelvis / Shorts
  const pelvis = new THREE.Mesh(shared.pelvisGeo, shortsMat);
  pelvis.position.y = -0.14;
  pelvis.castShadow = true;
  body.add(pelvis);

  // Head
  const head = new THREE.Mesh(shared.headGeo, skinMat);
  head.position.y = 0.68;
  head.castShadow = true;
  body.add(head);

  // Hair cap
  const hair = new THREE.Mesh(shared.hairGeo, hairMat);
  hair.position.set(0, 0.74, 0.02);
  body.add(hair);

  // Optional headband or cap brim
  if (style.hat === 'headband') {
    const band = new THREE.Mesh(shared.headbandGeo, shared.whiteMat);
    band.position.y = 0.74;
    body.add(band);
  } else if (style.hat === 'cap') {
    const cap = new THREE.Mesh(shared.hairGeo, shirtMat);
    cap.position.set(0, 0.76, 0.02);
    cap.scale.set(1.06, 1.05, 1.06);
    body.add(cap);
  }

  // Articulated Arms
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.34, 0.36, 0);
  const leftArm = new THREE.Mesh(shared.limbGeo, skinMat);
  leftArm.position.y = -0.22;
  leftArm.castShadow = true;
  leftArmPivot.add(leftArm);
  body.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.34, 0.36, 0);
  const rightArm = new THREE.Mesh(shared.limbGeo, skinMat);
  rightArm.position.y = -0.22;
  rightArm.castShadow = true;
  rightArmPivot.add(rightArm);
  body.add(rightArmPivot);

  // Articulated Legs + Shoes
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.14, -0.24, 0);
  const leftLeg = new THREE.Mesh(shared.legGeo, shortsMat);
  leftLeg.position.y = -0.28;
  leftLeg.castShadow = true;
  const leftShoe = new THREE.Mesh(shared.shoeGeo, shared.whiteMat);
  leftShoe.position.set(0, -0.58, -0.06);
  leftLegPivot.add(leftLeg, leftShoe);
  body.add(leftLegPivot);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.14, -0.24, 0);
  const rightLeg = new THREE.Mesh(shared.legGeo, shortsMat);
  rightLeg.position.y = -0.28;
  rightLeg.castShadow = true;
  const rightShoe = new THREE.Mesh(shared.shoeGeo, shared.whiteMat);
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

function buildTreeMesh(shared, scale = 1) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(shared.treeTrunkGeo, shared.barkMat);
  trunk.position.y = 1.1;
  trunk.castShadow = true;
  g.add(trunk);

  const foliage1 = new THREE.Mesh(shared.treeCrownGeo, shared.foliageMat1);
  foliage1.position.set(0, 2.75, 0);
  foliage1.castShadow = true;
  g.add(foliage1);

  const foliage2 = new THREE.Mesh(shared.treeCrownGeo, shared.foliageMat2);
  foliage2.scale.set(0.75, 0.75, 0.75);
  foliage2.position.set(0.45, 3.35, -0.2);
  g.add(foliage2);

  g.scale.setScalar(scale);
  return g;
}

function buildFestivalArch(shared, label) {
  const g = new THREE.Group();
  const halfSpan = WORLD_HALF_WIDTH + 0.55;
  const poleH = 4.5;

  const poleL = new THREE.Mesh(shared.archPoleGeo, shared.barkMat);
  poleL.position.set(-halfSpan, poleH * 0.5, 0);
  poleL.castShadow = true;
  const poleR = new THREE.Mesh(shared.archPoleGeo, shared.barkMat);
  poleR.position.set(halfSpan, poleH * 0.5, 0);
  poleR.castShadow = true;
  g.add(poleL, poleR);

  // Top crossbar rope
  const bar = new THREE.Mesh(shared.archBarGeo, shared.whiteMat);
  bar.position.set(0, poleH - 0.25, 0);
  g.add(bar);

  // Colorful triangular bunting pennants
  const flagColors = [0xef4444, 0xfbbf24, 0x3b82f6, 0xffffff, 0x22c55e];
  const flags = 10;
  for (let i = 0; i < flags; i++) {
    const t = (i + 0.5) / flags;
    const fx = lerp(-halfSpan + 0.4, halfSpan - 0.4, t);
    const mat = shared.buntingMats[i % flagColors.length];
    const flag = new THREE.Mesh(shared.buntingGeo, mat);
    flag.position.set(fx, poleH - 0.62, 0);
    g.add(flag);
  }

  // Distance signboard
  const signTex = createBannerSignTexture(label);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide });
  const sign = new THREE.Mesh(shared.archSignGeo, signMat);
  sign.position.set(0, poleH - 0.15, 0.08);
  g.add(sign);

  return { group: g, sign, signTex, label };
}

// ---------- Main Three.js 3D HillRenderer Class ----------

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
    this.swipeTrail = [];
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.idleScrollZ = 0;

    // Smooth camera state
    this.camX = 0;
    this.camFov = 58;
    this.camRoll = 0;

    this._tmpVec = new THREE.Vector3();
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
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8fd3fe);
    this.scene.fog = new THREE.Fog(0xbfe8ff, 44, 118);

    this.camera = new THREE.PerspectiveCamera(58, this.width / this.height, 0.3, 180);

    // Rich outdoor sunlit lighting
    const hemi = new THREE.HemisphereLight(0xdff3ff, 0x3b8c36, 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7dc, 1.85);
    sun.position.set(16, 28, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -28;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);
    this.sunLight = sun;

    // Gradient Sunny Sky Dome
    const skyGeo = new THREE.SphereGeometry(140, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1f8ad6) },
        midColor: { value: new THREE.Color(0x8cd7ff) },
        bottomColor: { value: new THREE.Color(0xdcfce7) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = mix(bottomColor, midColor, smoothstep(-0.18, 0.14, h));
          col = mix(col, topColor, smoothstep(0.14, 0.65, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    // Warm sun disc + fluffy 3D clouds
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, fog: false })
    );
    sunDisc.position.set(36, 46, -98);
    this.scene.add(sunDisc);

    this.clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.22,
      fog: false,
    });
    const puffGeo = new THREE.SphereGeometry(1, 14, 12);
    for (let i = 0; i < 8; i++) {
      const cg = new THREE.Group();
      const parts = [
        [0, 0, 0, 3.2],
        [2.7, -0.4, 0.3, 2.4],
        [-2.6, -0.5, -0.2, 2.3],
        [1.1, 1.1, -0.3, 2.1],
      ];
      for (const [px, py, pz, pr] of parts) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        m.position.set(px, py, pz);
        m.scale.set(pr * 1.15, pr * 0.72, pr * 0.85);
        cg.add(m);
      }
      cg.position.set(-48 + i * 15, 22 + (i % 3) * 6, -72 - (i % 4) * 14);
      this.scene.add(cg);
      this.clouds.push(cg);
    }
  }

  _initSceneObjects() {
    this.textures = {
      grass: createGrassTexture(),
      cheeseSideRed: createCheeseSideTexture('#ef4444', '#fca5a5', true),
      cheeseSideBlue: createCheeseSideTexture('#2563eb', '#93c5fd', false),
      cheeseFaceRed: createCheeseFaceTexture(true),
      cheeseFaceBlue: createCheeseFaceTexture(false),
      woodTop: createWoodTopTexture(),
      hay: createHayTexture(),
      bumpChevron: createBumpChevronTexture(),
    };

    // Shared geometries & materials for pooled 3D obstacles, humans, and scenery
    const rockGeos = [0, 1, 2].map((seed) => {
      const g = new THREE.IcosahedronGeometry(0.82, 2);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const n = 1 + Math.sin(vx * 2.8 + seed) * 0.12 + Math.cos(vy * 3.6 + vz * 2.2 + seed) * 0.1;
        pos.setXYZ(i, vx * n * 1.12, vy * n * 0.86, vz * n);
      }
      g.computeVertexNormals();
      return g;
    });

    const hayGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.48, 28);
    hayGeo.rotateZ(Math.PI / 2);

    const twineGeo = new THREE.TorusGeometry(0.695, 0.045, 10, 28);
    twineGeo.rotateY(Math.PI / 2);

    const mudOuterGeo = new THREE.CircleGeometry(1.18, 28);
    mudOuterGeo.rotateX(-Math.PI / 2);
    const mudInnerGeo = new THREE.CircleGeometry(0.95, 28);
    mudInnerGeo.rotateX(-Math.PI / 2);

    const archBarGeo = new THREE.CylinderGeometry(0.06, 0.06, (WORLD_HALF_WIDTH + 0.55) * 2, 10);
    archBarGeo.rotateZ(Math.PI / 2);

    const buntingGeo = new THREE.ConeGeometry(0.32, 0.62, 3);
    buntingGeo.rotateX(Math.PI);

    this.shared = {
      rockGeos,
      rockMat: new THREE.MeshStandardMaterial({ color: 0x7a8a9e, roughness: 0.78 }),
      mossGeo: new THREE.SphereGeometry(0.45, 16, 12),
      mossMat: new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.85 }),
      stumpGeo: new THREE.CylinderGeometry(0.56, 0.68, 1.0, 24),
      rootGeo: new THREE.CylinderGeometry(0.11, 0.18, 0.55, 12),
      barkMat: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.88 }),
      woodTopMat: new THREE.MeshStandardMaterial({ map: this.textures.woodTop, roughness: 0.7 }),
      hayGeo,
      hayMat: new THREE.MeshStandardMaterial({ map: this.textures.hay, roughness: 0.85 }),
      twineGeo,
      twineMat: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 }),
      bumpGeo: new THREE.SphereGeometry(0.88, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      bumpMat: new THREE.MeshStandardMaterial({ map: this.textures.bumpChevron, roughness: 0.75 }),
      mudOuterGeo,
      mudInnerGeo,
      mudRimMat: new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.72 }),
      mudGlossMat: new THREE.MeshStandardMaterial({ color: 0x6b3e1e, roughness: 0.1, metalness: 0.2 }),

      // Human model shared geos
      torsoGeo: new THREE.CapsuleGeometry(0.24, 0.34, 8, 16),
      pelvisGeo: new THREE.CylinderGeometry(0.23, 0.21, 0.22, 16),
      headGeo: new THREE.SphereGeometry(0.22, 20, 16),
      hairGeo: new THREE.SphereGeometry(0.228, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      headbandGeo: new THREE.TorusGeometry(0.22, 0.032, 8, 20),
      limbGeo: new THREE.CapsuleGeometry(0.075, 0.34, 6, 12),
      legGeo: new THREE.CapsuleGeometry(0.095, 0.42, 6, 12),
      shoeGeo: new THREE.BoxGeometry(0.16, 0.11, 0.28),
      whiteMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38 }),

      // Scenery shared geos
      postGeo: new THREE.BoxGeometry(0.18, 1.1, 0.18),
      railGeo: new THREE.BoxGeometry(0.1, 0.12, 5.2),
      fenceMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }),
      treeTrunkGeo: new THREE.CylinderGeometry(0.22, 0.34, 2.2, 12),
      treeCrownGeo: new THREE.SphereGeometry(1.32, 18, 14),
      foliageMat1: new THREE.MeshStandardMaterial({ color: 0x228b3b, roughness: 0.76 }),
      foliageMat2: new THREE.MeshStandardMaterial({ color: 0x34a848, roughness: 0.76 }),
      archPoleGeo: new THREE.CylinderGeometry(0.12, 0.15, 4.6, 12),
      archBarGeo,
      buntingGeo,
      buntingMats: [0xef4444, 0xfbbf24, 0x3b82f6, 0xffffff, 0x22c55e].map(
        (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 })
      ),
      archSignGeo: new THREE.PlaneGeometry(3.2, 1.15),
    };
    this.shared.headbandGeo.rotateX(Math.PI / 2);

    // 1. Dynamic 3D Curved Grass Hillside Mesh (extends far uphill behind camera & deep downhill ahead!)
    this.terrainSegX = 24;
    this.terrainSegZ = 60;
    this.terrainWidth = 72;
    this.terrainLength = 166;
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
      // Shift Z so terrain runs from +32m uphill behind focus cheese to -134m downhill ahead
      const zVal = tPos.getZ(i) - 51;
      tPos.setZ(i, zVal);
      this.terrainBaseXZ[i * 2] = tPos.getX(i);
      this.terrainBaseXZ[i * 2 + 1] = zVal;
    }

    this.textures.grass.repeat.set(4, 21);
    const terrainMat = new THREE.MeshStandardMaterial({
      map: this.textures.grass,
      roughness: 0.92,
      metalness: 0.0,
    });
    this.terrainMesh = new THREE.Mesh(this.terrainGeo, terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);

    // 2. Two 3D Cheeses (1P Red & 2P Blue)
    this.cheeses = [
      buildCheeseMesh(0, this.textures),
      buildCheeseMesh(1, this.textures),
    ];
    this.scene.add(this.cheeses[0].group, this.cheeses[1].group);

    // 3. Dynamic Obstacle Pool (keyed by obstacle ID)
    this.obstacleMap = new Map();

    // 4. Dynamic Human Pool (keyed by human ID)
    this.humanMap = new Map();

    // 5. Scrolling Fence Posts, Rails, Trees & Cheering Crowd along both sides
    this.fenceSpacing = 5.0;
    this.sceneryRows = [];
    const crowdColors = [0xef4444, 0xf59e0b, 0x3b82f6, 0xec4899, 0xa855f7, 0x10b981, 0xffffff];
    const crowdTorsoGeo = new THREE.CapsuleGeometry(0.2, 0.34, 4, 8);
    const crowdHeadGeo = new THREE.SphereGeometry(0.18, 10, 8);
    const crowdSkinMat = new THREE.MeshStandardMaterial({ color: 0xfad7a0, roughness: 0.55 });
    const crowdMats = crowdColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));

    for (let i = 0; i < 28; i++) {
      const row = {
        leftPost: new THREE.Mesh(this.shared.postGeo, this.shared.fenceMat),
        rightPost: new THREE.Mesh(this.shared.postGeo, this.shared.fenceMat),
        leftRail: new THREE.Mesh(this.shared.railGeo, this.shared.fenceMat),
        rightRail: new THREE.Mesh(this.shared.railGeo, this.shared.fenceMat),
        leftTree: i % 3 === 0 ? buildTreeMesh(this.shared, 0.95 + (i % 2) * 0.28) : null,
        rightTree: i % 3 === 1 ? buildTreeMesh(this.shared, 0.9 + (i % 3) * 0.2) : null,
        spectators: [],
      };
      row.leftPost.castShadow = true;
      row.rightPost.castShadow = true;
      this.scene.add(row.leftPost, row.rightPost, row.leftRail, row.rightRail);
      if (row.leftTree) this.scene.add(row.leftTree);
      if (row.rightTree) this.scene.add(row.rightTree);

      for (const side of [-1, 1]) {
        const sp = new THREE.Group();
        const t = new THREE.Mesh(crowdTorsoGeo, crowdMats[(i * 3 + (side > 0 ? 2 : 0)) % crowdMats.length]);
        t.position.y = 0.5;
        const h = new THREE.Mesh(crowdHeadGeo, crowdSkinMat);
        h.position.y = 0.95;
        sp.add(t, h);
        this.scene.add(sp);
        row.spectators.push({ group: sp, side, phase: i * 1.3 + side });
      }
      this.sceneryRows.push(row);
    }

    // 6. 50m Festival Arches (pool of 3)
    this.arches = [
      buildFestivalArch(this.shared, '50m'),
      buildFestivalArch(this.shared, '100m'),
      buildFestivalArch(this.shared, '150m'),
    ];
    for (const a of this.arches) {
      a.group.visible = false;
      this.scene.add(a.group);
    }

    // 7. 3D Particle Pool (up to 90 particles)
    this.particleMeshes = [];
    const ptGeo = new THREE.SphereGeometry(0.11, 10, 8);
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(ptGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
      m.visible = false;
      this.scene.add(m);
      this.particleMeshes.push(m);
    }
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

  triggerShake(mag = 7, dur = 0.22) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, dur);
  }

  addSwipePoint(sx, sy) {
    this.swipeTrail.push({ x: sx, y: sy, life: 0.24, maxLife: 0.24 });
    if (this.swipeTrail.length > 22) this.swipeTrail.shift();
  }

  spawnPopup(text, worldX, worldZ, color = '#fde047', scale = 1) {
    this.popups.push({
      text,
      x: worldX,
      z: worldZ,
      y: 1.65,
      color,
      scale,
      life: 1.05,
      maxLife: 1.05,
    });
  }

  spawnBurst(worldX, worldZ, worldY, color, count = 10, spread = 1.6) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.particleMeshes.length) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * spread;
      this.particles.push({
        x: worldX,
        z: worldZ,
        y: worldY + Math.random() * 0.35,
        vx: Math.cos(ang) * spd * 0.45,
        vz: Math.sin(ang) * spd * 2.2,
        vy: 2.2 + Math.random() * 4.5,
        scale: 0.7 + Math.random() * 0.8,
        color,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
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
      pop.y += 1.8 * dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    for (let i = this.swipeTrail.length - 1; i >= 0; i--) {
      this.swipeTrail[i].life -= dt;
      if (this.swipeTrail[i].life <= 0) this.swipeTrail.splice(i, 1);
    }
  }

  _updateTerrain(focusZ, baseCurveX, baseUndulY) {
    const pos = this.terrainGeo.attributes.position;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const bx = this.terrainBaseXZ[i * 2];
      const bz = this.terrainBaseXZ[i * 2 + 1];
      const dz = -bz;
      const wz = focusZ + dz;

      const curveOffset = (hillCurveX(wz) - baseCurveX) * clamp(Math.abs(dz) / 14, 0, 1);
      const undulOffset = (hillUndulationY(wz) - baseUndulY) * clamp(Math.abs(dz) / 16, 0, 1);
      const edgeDist = Math.max(0, Math.abs(bx) - WORLD_HALF_WIDTH - 1.2);
      const bankLift = edgeDist * edgeDist * 0.032;

      const gy = -dz * SLOPE_GRADE - dz * dz * SLOPE_CURVATURE + undulOffset + bankLift;
      pos.setXYZ(i, bx + curveOffset, gy, bz);
    }
    pos.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();

    this.textures.grass.offset.y = -(focusZ / 8.0);
  }

  _updateScenery(focusZ, baseCurveX, baseUndulY) {
    const spacing = this.fenceSpacing;
    const startIdx = Math.floor((focusZ - 24) / spacing);
    const now = performance.now() * 0.007;
    const edgeX = (WORLD_HALF_WIDTH + 0.55) / WORLD_HALF_WIDTH;

    for (let i = 0; i < this.sceneryRows.length; i++) {
      const row = this.sceneryRows[i];
      const wz = (startIdx + i) * spacing;
      const pL = toLocal3D(-edgeX, wz, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec).clone();
      const pR = toLocal3D(edgeX, wz, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec).clone();

      row.leftPost.position.set(pL.x, pL.y + 0.5, pL.z);
      row.rightPost.position.set(pR.x, pR.y + 0.5, pR.z);

      row.leftRail.position.set(pL.x, pL.y + 0.85, pL.z - spacing * 0.5);
      row.leftRail.rotation.x = -Math.atan(SLOPE_GRADE);
      row.rightRail.position.set(pR.x, pR.y + 0.85, pR.z - spacing * 0.5);
      row.rightRail.rotation.x = -Math.atan(SLOPE_GRADE);

      if (row.leftTree) {
        row.leftTree.position.set(pL.x - 4.8 - (i % 3) * 1.8, pL.y + 0.5, pL.z);
      }
      if (row.rightTree) {
        row.rightTree.position.set(pR.x + 4.8 + (i % 3) * 1.8, pR.y + 0.5, pR.z);
      }

      for (const sp of row.spectators) {
        const base = sp.side < 0 ? pL : pR;
        const hop = Math.abs(Math.sin(now + sp.phase)) * 0.28;
        sp.group.position.set(base.x + sp.side * 1.35, base.y + hop, base.z);
        sp.group.rotation.y = sp.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      }
    }

    // 50m Festival Arches ahead
    const nextMilestone = Math.max(50, Math.ceil((focusZ - 14) / 50) * 50);
    for (let i = 0; i < this.arches.length; i++) {
      const mZ = nextMilestone + i * 50;
      const arch = this.arches[i];
      if (mZ - focusZ > 115) {
        arch.group.visible = false;
        continue;
      }
      arch.group.visible = true;
      const pos = toLocal3D(0, mZ, 0, focusZ, baseCurveX, baseUndulY, this._tmpVec);
      arch.group.position.copy(pos);

      const lbl = `${mZ}m`;
      if (arch.label !== lbl) {
        arch.label = lbl;
        arch.signTex.dispose();
        arch.signTex = createBannerSignTexture(lbl);
        arch.sign.material.map = arch.signTex;
        arch.sign.material.needsUpdate = true;
      }
    }
  }

  renderIdle(dt) {
    this.idleScrollZ += dt * 13;
    const z = this.idleScrollZ;
    const demoHumans = [
      { id: 101, x: -0.62, z: z - 4.6, y: 0, s: 'chasing', r: 0, ph: z * 1.1, c: { shirt: '#e63946', shorts: '#1d3557', skin: '#f5cba7', hair: '#4a2c11', hat: 'none' } },
      { id: 102, x: -0.18, z: z - 5.4, y: 0, s: 'chasing', r: 0, ph: z * 1.1 + 1.4, c: { shirt: '#f4a261', shorts: '#264653', skin: '#f0b27a', hair: '#2c1810', hat: 'headband' } },
      { id: 103, x: 0.26, z: z - 4.9, y: 0, s: 'chasing', r: 0, ph: z * 1.1 + 2.8, c: { shirt: '#2a9d8f', shorts: '#2b2d42', skin: '#fad7a0', hair: '#8d5524', hat: 'cap' } },
      { id: 104, x: 0.66, z: z - 6.1, y: 0, s: 'chasing', r: 0, ph: z * 1.1 + 4.0, c: { shirt: '#8338ec', shorts: '#1f2937', skin: '#f5cba7', hair: '#d4a373', hat: 'none' } },
    ];
    const fakeState = {
      ph: 'idle',
      p: [
        { s: 0, x: -0.28 + Math.sin(z * 0.11) * 0.34, z, y: 0, sp: z * 3.1, tl: Math.cos(z * 0.11) * 0.18, al: 1, md: 0, st: 0, vz: 15, tr: 0, tx: null },
        { s: 1, x: 0.28 + Math.cos(z * 0.09) * 0.3, z: z + 3.2, y: Math.max(0, Math.sin(z * 0.25) * 0.7), sp: z * 3.1, tl: -Math.sin(z * 0.09) * 0.18, al: 1, md: 0, st: 0, vz: 15, tr: 0, tx: null },
      ],
      h: demoHumans,
      o: [],
    };
    this.render(fakeState, 0, dt);
  }

  render(state, focusSlot, dt) {
    this._updateEffects(dt);

    const focus = state.p[focusSlot] || state.p[0];
    const focusZ = focus.z;
    const baseCurveX = hillCurveX(focusZ);
    const baseUndulY = hillUndulationY(focusZ);

    // 1. Deform & scroll 3D Cooper's Hill terrain + fences/crowd/trees/arches
    this._updateTerrain(focusZ, baseCurveX, baseUndulY);
    this._updateScenery(focusZ, baseCurveX, baseUndulY);

    for (let i = 0; i < this.clouds.length; i++) {
      this.clouds[i].position.x += dt * (0.4 + (i % 3) * 0.2);
      if (this.clouds[i].position.x > 65) this.clouds[i].position.x = -65;
    }

    // 2. Update 3D Cheeses
    for (let i = 0; i < 2; i++) {
      const pl = state.p[i];
      const meshObj = this.cheeses[i];
      if (!pl) {
        meshObj.group.visible = false;
        continue;
      }
      meshObj.group.visible = true;
      toLocal3D(pl.x, pl.z, pl.y, focusZ, baseCurveX, baseUndulY, meshObj.group.position);

      // Keep colored tracking ring resting flat on the hillside right beneath the cheese even when airborne
      meshObj.groundRing.position.y = -pl.y + 0.05;
      meshObj.groundRing.rotation.x = -Math.PI / 2 - Math.atan(SLOPE_GRADE);
      const ringScale = clamp(1 - pl.y * 0.12, 0.55, 1.0);
      meshObj.groundRing.scale.setScalar(ringScale);

      // True 3D rolling wheel spin + dynamic lean into lateral turns
      meshObj.wheel.rotation.x = -pl.sp;
      meshObj.group.rotation.z = -pl.tl * 0.85;
      meshObj.group.rotation.y = -pl.tl * 0.45;

      const tint = pl.md ? 0x9c7350 : 0xffffff;
      meshObj.sideMat.color.setHex(tint);
      meshObj.faceMat.color.setHex(tint);
      meshObj.starsGroup.visible = Boolean(pl.st);
      if (pl.st) {
        meshObj.starsGroup.rotation.y += dt * 7.5;
      }
    }

    // 3. Sync 3D Fixed Obstacles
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
      toLocal3D(ox, oz, 0, focusZ, baseCurveX, baseUndulY, mesh.position);
      if (hitFlash) {
        mesh.scale.set(1.16, 0.84, 1.16);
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

    // 4. Sync 3D Articulated Chasing Humans
    const activeHumanIds = new Set();
    for (const h of state.h) {
      activeHumanIds.add(h.id);
      let model = this.humanMap.get(h.id);
      if (!model) {
        model = buildHumanModel(h.c, this.shared);
        this.scene.add(model.root);
        this.humanMap.set(h.id, model);
      }

      toLocal3D(h.x, h.z, h.y, focusZ, baseCurveX, baseUndulY, model.root.position);

      const stride = Math.sin(h.ph);
      if (h.s === 'tumbled') {
        model.body.rotation.set(h.r * 1.1, h.r * 0.5, h.r * 0.85);
        model.leftArmPivot.rotation.x = -2.4;
        model.rightArmPivot.rotation.x = -2.4;
        model.leftLegPivot.rotation.x = 0.8;
        model.rightLegPivot.rotation.x = -0.8;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'mudded') {
        model.body.rotation.set(-0.9, 0, Math.sin(h.r) * 0.5);
        model.shirtMat.color.setHex(0x6b3e1e);
      } else if (h.s === 'celebrating') {
        model.body.rotation.set(0, 0, 0);
        model.leftArmPivot.rotation.x = -2.8;
        model.rightArmPivot.rotation.x = -2.8;
        model.leftLegPivot.rotation.x = 0;
        model.rightLegPivot.rotation.x = 0;
        model.root.position.y += Math.abs(Math.sin(performance.now() * 0.014)) * 0.45;
      } else {
        // Sprinting steeply downhill leaning forward!
        model.body.rotation.set(-0.42, 0, stride * 0.08);
        model.leftLegPivot.rotation.x = stride * 1.1;
        model.rightLegPivot.rotation.x = -stride * 1.1;
        model.leftArmPivot.rotation.x = -stride * 0.95 - 0.55;
        model.rightArmPivot.rotation.x = stride * 0.95 - 0.55;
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
      toLocal3D(pt.x, pt.z, pt.y, focusZ, baseCurveX, baseUndulY, m.position);
      const s = pt.scale * clamp(pt.life / pt.maxLife, 0.1, 1);
      m.scale.setScalar(s);
      m.material.color.set(pt.color);
    }

    // 6. Pulled-Back Elevated Steep Cooper's Hill Chase Camera!
    // Positioned uphill behind the chasing human pack so humans, both cheeses,
    // AND the steeply plunging downhill slope ahead are ALL clearly visible in one frame!
    const targetCamX = focus.x * WORLD_HALF_WIDTH * 0.34;
    this.camX = lerp(this.camX, targetCamX, clamp(dt * 7.5, 0, 1));

    const targetFov = 60 + clamp((focus.vz - 12) * 0.6, 0, 9) + (focus.tr > 0.2 ? 2.5 : 0);
    this.camFov = lerp(this.camFov, targetFov, clamp(dt * 5, 0, 1));
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    this.camRoll = lerp(this.camRoll, -focus.tl * 0.1, clamp(dt * 6, 0, 1));

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      const sm = (this.shakeMag / 24) * (this.shakeTime / 0.22);
      shakeX = (Math.random() - 0.5) * sm;
      shakeY = (Math.random() - 0.5) * sm;
    }

    this.camera.position.set(
      this.camX + shakeX,
      12.4 + focus.y * 0.22 + shakeY,
      15.8
    );
    const lookX = focus.x * WORLD_HALF_WIDTH * 0.42;
    this.camera.lookAt(lookX, -8.4, -14.5);
    this.camera.rotation.z += this.camRoll;

    // Render True 3D WebGL Frame!
    this.renderer.render(this.scene, this.camera);

    // 7. Render Crisp 2D Retina FX Overlay
    this._renderFxOverlay(state, focusSlot, focusZ, baseCurveX, baseUndulY);
  }

  _projectToScreen(wx, wz, wy, focusZ, baseCurveX, baseUndulY) {
    toLocal3D(wx, wz, wy, focusZ, baseCurveX, baseUndulY, this._projVec);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return null; // behind camera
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

    // Speed lines on high speed / boost
    if (state.ph !== 'idle' && focus.al && (focus.vz > 17.5 || focus.tr > 0.2)) {
      const intensity = clamp((focus.vz - 16.5) / 8 + (focus.tr > 0 ? 0.35 : 0), 0, 0.85);
      if (intensity > 0.05) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.28 * intensity})`;
        ctx.lineWidth = 2;
        const t = Math.floor(performance.now() / 45);
        for (let i = 0; i < 8; i++) {
          const side = i % 2 === 0 ? 0 : 1;
          const hash = Math.sin(t * 12.3 + i * 47.1);
          const sx = side === 0 ? 10 + Math.abs(hash) * 40 : W - 10 - Math.abs(hash) * 40;
          const sy = H * 0.22 + ((i * 97 + t * 23) % (H * 0.68));
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + (side === 0 ? -12 : 12), sy + 54);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Subtle self marker & finger X-target chevron for ultra-clear compact cheese tracking
    if (state.ph !== 'idle' && focus && focus.al) {
      const spSelf = this._projectToScreen(focus.x, focus.z, focus.y + 1.05, focusZ, baseCurveX, baseUndulY);
      if (spSelf && spSelf.sy > 40 && spSelf.sy < H - 40) {
        ctx.save();
        ctx.fillStyle = focus.s === 0 ? '#ef4444' : '#2563eb';
        ctx.beginPath();
        ctx.moveTo(spSelf.sx, spSelf.sy + 6);
        ctx.lineTo(spSelf.sx - 6, spSelf.sy - 3);
        ctx.lineTo(spSelf.sx + 6, spSelf.sy - 3);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      if (focus.tx !== null && focus.tx !== undefined) {
        const spTarget = this._projectToScreen(focus.tx, focus.z + 1.6, 0.08, focusZ, baseCurveX, baseUndulY);
        if (spTarget && spTarget.sy > 40 && spTarget.sy < H - 30) {
          ctx.save();
          ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(spTarget.sx, spTarget.sy, 11, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Floating Rival Cheese Badge (1P / 2P) or Offscreen Rear Indicator
    if (state.ph !== 'idle' && state.p.length === 2) {
      const rival = state.p[1 - focusSlot];
      if (rival && rival.al) {
        const dz = rival.z - focus.z;
        const color = rival.s === 0 ? '#ef4444' : '#2563eb';
        if (dz < -11.5) {
          const sx = clamp(W * (0.5 + rival.x * 0.36), 54, W - 54);
          const sy = H - 68;
          ctx.save();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(sx - 46, sy - 14, 92, 28, 14);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = '900 12px -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`▼ ${Math.abs(dz).toFixed(0)}m後方`, sx, sy);
          ctx.restore();
        } else {
          const sp = this._projectToScreen(rival.x, rival.z, rival.y + 1.15, focusZ, baseCurveX, baseUndulY);
          if (sp && sp.sy > 40 && sp.sy < H - 40) {
            ctx.save();
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(sp.sx - 22, sp.sy - 10, 44, 18, 9);
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.font = '900 10.5px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(rival.s === 0 ? '1P' : '2P', sp.sx, sp.sy - 0.5);
            ctx.restore();
          }
        }
      }
    }

    // Floating Comic Popups (BLOCK!, BOUNCE!, ドンッ!)
    for (const pop of this.popups) {
      const sp = this._projectToScreen(pop.x, pop.z, pop.y, focusZ, baseCurveX, baseUndulY);
      if (!sp) continue;
      const alpha = clamp(pop.life / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(23 * pop.scale)}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeText(pop.text, sp.sx, sp.sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sp.sx, sp.sy);
      ctx.restore();
    }

    // Glowing Touch Swipe Ribbon Trail
    if (this.swipeTrail.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < this.swipeTrail.length; i++) {
        const a = this.swipeTrail[i - 1];
        const b = this.swipeTrail[i];
        const alpha = (b.life / b.maxLife) * 0.48;
        ctx.strokeStyle = `rgba(254, 240, 138, ${alpha})`;
        ctx.lineWidth = (i / this.swipeTrail.length) * 8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
