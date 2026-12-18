/**
 * Clean Pastoral 3D Cooper's Hill Renderer (Three.js — v13 Performance Overhaul)
 * Modeled faithfully on Runaway Cheese's 30% sky / 70% hillside golden framing:
 * - Zero-per-frame-upload analytical terrain mesh (12x56, rebuilds only on discrete 2.2m row step)
 * - Instanced wooden post-and-rail fences (2 draw calls total instead of 192!)
 * - Merged bush & hay sub-geometries + pooled obstacles + matte Lambert outdoor shaders
 * - Chunky Double Gloucester wheel with 5-stage 3D chipping & silky zero-alloc ribbon trail
 * - Mobile-adaptive DPR (1.5x) & tight crisp PCFShadowMap + dirty-tracked 2D FX overlay
 */

import * as THREE from './vendor/three.min.js';
import { WORLD_HALF_WIDTH, worldHillY, worldHillSlope } from './engine.js?v=14';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function toLocal3D(wx, wz, wy, anchorZ, anchorHillY, outVec) {
  const dz = wz - anchorZ;
  const ly = worldHillY(wz) - anchorHillY + wy;
  outVec.set(wx * WORLD_HALF_WIDTH, ly, -dz);
  return outVec;
}

/**
 * Lightweight zero-dependency static BufferGeometry merger (positions + normals + indices)
 * Cuts multi-part obstacles like bushes (13 -> 3 draw calls) and hay twine (3 -> 2 draw calls)!
 */
function mergeStaticGeometries(geos) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    positions.set(pos.array, vOff * 3);
    if (norm) normals.set(norm.array, vOff * 3);
    if (g.index) {
      const idxArr = g.index.array;
      for (let i = 0; i < idxArr.length; i++) {
        indices[iOff++] = idxArr[i] + vOff;
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOff++] = vOff + i;
      }
    }
    vOff += pos.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

// ---------- High-Res Procedural Pastoral Textures ----------

function createPastoralGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Rich English hillside meadow green
  ctx.fillStyle = '#5f9739';
  ctx.fillRect(0, 0, 512, 512);

  // Seamless soft rolling tonal patches
  for (let i = 0; i < 120; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 20 + Math.random() * 42;
    ctx.fillStyle = Math.random() < 0.52
      ? 'rgba(122, 180, 68, 0.20)'
      : 'rgba(64, 114, 39, 0.18)';
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp fine grass blades for smooth speed perception
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = Math.random() < 0.52
      ? 'rgba(162, 210, 96, 0.23)'
      : 'rgba(50, 92, 30, 0.19)';
    ctx.fillRect(x, y, 1.5, 4 + Math.random() * 6);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCheeseRindTexture(accentColor, showStripe) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');

  // Warm orange-gold Double Gloucester wax rind (#e3a03a)
  ctx.fillStyle = '#e3a03a';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle rind bands so rolling spin pops smoothly
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 245, 205, 0.20)' : 'rgba(164, 88, 16, 0.17)';
    ctx.fillRect(i * 16, 0, 7, 128);
  }

  if (showStripe) {
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 50, 256, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(i * 32 + 8, 59, 12, 8);
    }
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

  const grad = ctx.createRadialGradient(112, 112, 12, 128, 128, 128);
  grad.addColorStop(0, '#fae292');
  grad.addColorStop(0.76, '#f3cf72');
  grad.addColorStop(1, '#d9962b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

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

function createSoftPuffTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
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

function buildChippedExtrudeGeo(stageIdx, radius, thickness) {
  const shape = new THREE.Shape();
  const r = stageIdx === 1 ? radius : stageIdx === 2 ? radius * 0.96 : stageIdx === 3 ? radius * 0.93 : radius * 0.88;
  const t = stageIdx === 1 ? thickness * 0.97 : stageIdx === 2 ? thickness * 0.92 : stageIdx === 3 ? thickness * 0.86 : thickness * 0.78;
  const pts = [];

  const pushArc = (a0, a1, steps) => {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  };

  if (stageIdx === 1) {
    // Stage 1: 1 crisp jagged bite missing (~60 deg)
    pushArc(1.20, Math.PI * 2 + 0.15, 28);
    pts.push([Math.cos(0.38) * r * 0.62, Math.sin(0.38) * r * 0.62]);
    pts.push([Math.cos(0.68) * r * 0.42, Math.sin(0.68) * r * 0.42]);
    pts.push([Math.cos(0.96) * r * 0.64, Math.sin(0.96) * r * 0.64]);
  } else if (stageIdx === 2) {
    // Stage 2: 2 opposite jagged bites missing (~68 deg + ~60 deg) -> visibly chipped from every spin angle!
    pushArc(1.25, 3.15, 16);
    pts.push([Math.cos(3.42) * r * 0.58, Math.sin(3.42) * r * 0.58]);
    pts.push([Math.cos(3.74) * r * 0.34, Math.sin(3.74) * r * 0.34]);
    pts.push([Math.cos(4.02) * r * 0.62, Math.sin(4.02) * r * 0.62]);
    pushArc(4.25, Math.PI * 2 + 0.05, 16);
    pts.push([Math.cos(0.35) * r * 0.55, Math.sin(0.35) * r * 0.55]);
    pts.push([Math.cos(0.66) * r * 0.30, Math.sin(0.66) * r * 0.30]);
    pts.push([Math.cos(0.98) * r * 0.56, Math.sin(0.98) * r * 0.56]);
  } else if (stageIdx === 3) {
    // Stage 3: Crumbled half-wheel (~192 deg arc + zig-zag snapped fracture across center)
    pushArc(0.15, 3.50, 22);
    pts.push([-r * 0.52, -r * 0.14]);
    pts.push([-r * 0.16, r * 0.06]);
    pts.push([r * 0.22, -r * 0.10]);
    pts.push([r * 0.58, r * 0.04]);
  } else {
    // Stage 4 (Critical): Tiny ragged final wedge (~118 deg)
    pushArc(0.25, 2.30, 16);
    pts.push([-r * 0.28, r * 0.34]);
    pts.push([-r * 0.04, r * 0.04]);
    pts.push([r * 0.32, r * 0.18]);
    pts.push([r * 0.56, r * 0.06]);
  }

  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: t,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -t * 0.5);
  geo.rotateY(Math.PI / 2);

  // Vertex colors contrast rich orange wax rind vs bright pale creamy snapped interior!
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const rindCol = new THREE.Color(0xe39e35);
  const faceCol = new THREE.Color(0xf6d475);
  const cutCol = new THREE.Color(0xfff5be);
  const halfT = t * 0.44;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const rad = Math.hypot(vy, vz);
    const c = rad >= r * 0.90
      ? rindCol
      : Math.abs(vx) >= halfT
        ? faceCol
        : cutCol;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildCheeseMesh(slot, textures) {
  const group = new THREE.Group();
  const isRed = slot === 0;

  // Chunky, appetizing Double Gloucester wheel silhouette (reads cleanly even straight from behind!)
  const radius = 0.37;
  const thickness = 0.175;

  const wheel = new THREE.Group();
  wheel.position.y = radius;
  group.add(wheel);

  const sideMat = new THREE.MeshStandardMaterial({
    map: isRed ? textures.cheeseRindSolo : textures.cheeseRindBlue,
    roughness: 0.40,
    metalness: 0.02,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: textures.cheeseFace,
    roughness: 0.44,
    metalness: 0.02,
  });
  const chippedMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0.02,
  });

  // Stage 0: Full smooth intact Double Gloucester wheel + rounded bevel rims
  const stage0 = new THREE.Group();
  const geo = new THREE.CylinderGeometry(radius, radius, thickness, 32, 1);
  geo.rotateZ(Math.PI / 2);
  const fullMesh = new THREE.Mesh(geo, [sideMat, faceMat, faceMat]);
  fullMesh.castShadow = true;
  fullMesh.receiveShadow = true;
  stage0.add(fullMesh);

  const rimGeo = new THREE.TorusGeometry(radius - 0.022, 0.028, 12, 32);
  rimGeo.rotateY(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe3a03a,
    roughness: 0.36,
  });
  const rimL = new THREE.Mesh(rimGeo, rimMat);
  rimL.position.set(-thickness * 0.46, 0, 0);
  const rimR = new THREE.Mesh(rimGeo, rimMat);
  rimR.position.set(thickness * 0.46, 0, 0);
  stage0.add(rimL, rimR);
  wheel.add(stage0);

  // Stages 1..4: Pre-built 3D chipped cheese wedges (zero per-frame allocation!)
  const stages = [stage0];
  for (let s = 1; s <= 4; s++) {
    const cGeo = buildChippedExtrudeGeo(s, radius, thickness);
    const cMesh = new THREE.Mesh(cGeo, chippedMat);
    cMesh.castShadow = true;
    cMesh.receiveShadow = true;
    cMesh.visible = false;
    wheel.add(cMesh);
    stages.push(cMesh);
  }

  // Subtle colored ground ring used ONLY in 2-player online mode so 1P/2P stay unmistakable
  const ringGeo = new THREE.RingGeometry(0.35, 0.43, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: isRed ? 0xef4444 : 0x3b82f6,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const groundRing = new THREE.Mesh(ringGeo, ringMat);
  groundRing.position.y = 0.03;
  groundRing.visible = false;
  group.add(groundRing);

  return { group, wheel, stages, sideMat, faceMat, chippedMat, groundRing };
}

function configureObstacleVariant(group, type, variant, shared) {
  if (type === 'rock') {
    const rock = group.children[0];
    rock.geometry = shared.rockGeos[variant % shared.rockGeos.length];
    rock.rotation.y = variant * 1.5;
  } else if (type === 'log') {
    group.children[0].rotation.y = (variant - 1) * 0.14;
  } else if (type === 'hay') {
    group.children[0].rotation.y = variant * 0.4;
  } else if (type === 'bush') {
    group.rotation.y = variant * 1.3;
  }
}

function buildObstacleMesh(type, variant, shared) {
  const group = new THREE.Group();
  group.userData.type = type;

  if (type === 'rock') {
    const rock = new THREE.Mesh(shared.rockGeos[variant % shared.rockGeos.length], shared.rockMat);
    rock.position.y = 0.38;
    rock.rotation.y = variant * 1.5;
    rock.castShadow = true;
    group.add(rock);
  } else if (type === 'log') {
    const log = new THREE.Mesh(shared.logGeo, [shared.barkMat, shared.woodEndMat, shared.woodEndMat]);
    log.position.y = 0.25;
    log.rotation.y = (variant - 1) * 0.14;
    log.castShadow = true;
    group.add(log);
  } else if (type === 'hay') {
    const bale = new THREE.Mesh(shared.hayGeo, shared.hayMat);
    bale.position.y = 0.52;
    bale.rotation.y = variant * 0.4;
    bale.castShadow = true;
    group.add(bale);

    const straps = new THREE.Mesh(shared.twinePairGeo, shared.twineMat);
    straps.position.y = 0.52;
    group.add(straps);
  } else if (type === 'bush') {
    // Merged into 3 static meshes (dark puffs + light puffs + 9 yellow flowers) -> 3 draw calls instead of 13!
    const darkPuffs = new THREE.Mesh(shared.bushDarkGeo, shared.bushMat1);
    darkPuffs.castShadow = true;
    const lightPuffs = new THREE.Mesh(shared.bushLightGeo, shared.bushMat2);
    const flowers = new THREE.Mesh(shared.bushFlowersGeo, shared.flowerMat);
    group.rotation.y = variant * 1.3;
    group.add(darkPuffs, lightPuffs, flowers);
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
    const mound = new THREE.Mesh(shared.bumpGeo, shared.bumpMat);
    mound.scale.set(1.20, 0.48, 1.25);
    mound.position.y = 0.01;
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

  // Matte outdoor Lambert shaders cut fragment ALU cost by ~60% on iPhone with identical sunlit look!
  const shirtMat = new THREE.MeshLambertMaterial({ color: style.shirt });
  const pantsMat = new THREE.MeshLambertMaterial({ color: style.shorts });
  const skinMat = new THREE.MeshLambertMaterial({ color: style.skin });
  const hairMat = new THREE.MeshLambertMaterial({ color: style.hair });

  // Only torso, head, and legs cast shadows (4 shadow draws instead of 10 per human!)
  const torso = new THREE.Mesh(shared.torsoGeo, shirtMat);
  torso.position.y = 0.21;
  torso.castShadow = true;
  body.add(torso);

  const belt = new THREE.Mesh(shared.beltGeo, pantsMat);
  belt.position.y = -0.07;
  body.add(belt);

  const pelvis = new THREE.Mesh(shared.pelvisGeo, pantsMat);
  pelvis.position.y = -0.18;
  body.add(pelvis);

  const head = new THREE.Mesh(shared.headGeo, skinMat);
  head.position.y = 0.69;
  head.castShadow = true;
  body.add(head);

  const hair = new THREE.Mesh(shared.hairGeo, hairMat);
  hair.position.set(0, 0.75, 0.02);
  body.add(hair);

  if (style.hat === 'headband') {
    const band = new THREE.Mesh(shared.headbandGeo, shared.whiteMat);
    band.position.y = 0.75;
    body.add(band);
  } else if (style.hat === 'cap') {
    const cap = new THREE.Mesh(shared.hairGeo, shirtMat);
    cap.position.set(0, 0.77, 0.02);
    cap.scale.set(1.06, 1.05, 1.06);
    body.add(cap);
  }

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.275, 0.34, 0);
  const leftShoulder = new THREE.Mesh(shared.shoulderGeo, shirtMat);
  const leftArm = new THREE.Mesh(shared.limbGeo, shirtMat);
  leftArm.position.y = -0.2;
  const leftHand = new THREE.Mesh(shared.handGeo, skinMat);
  leftHand.position.y = -0.44;
  leftArmPivot.add(leftShoulder, leftArm, leftHand);
  body.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.275, 0.34, 0);
  const rightShoulder = new THREE.Mesh(shared.shoulderGeo, shirtMat);
  const rightArm = new THREE.Mesh(shared.limbGeo, shirtMat);
  rightArm.position.y = -0.2;
  const rightHand = new THREE.Mesh(shared.handGeo, skinMat);
  rightHand.position.y = -0.44;
  rightArmPivot.add(rightShoulder, rightArm, rightHand);
  body.add(rightArmPivot);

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

/**
 * Silky Tangent-Extruded Grass Skid Ribbon Trail (Zero-Allocation Ring Buffer!)
 * - Pre-allocated point pool (zero GC during racing)
 * - Extrudes perpendicular to movement tangent
 * - Smoothly fades out at tail & automatically detaches when airborne
 */
class CheeseTrail {
  constructor(scene, colorHex) {
    this.maxPoints = 28;
    this.pool = [];
    for (let i = 0; i < this.maxPoints; i++) {
      this.pool.push({ wx: 0, wz: 0, grounded: true });
    }
    this.head = 0;
    this.count = 0;

    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array(this.maxPoints * 2 * 3);
    const colors = new Float32Array(this.maxPoints * 2 * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));

    const indices = [];
    for (let i = 0; i < this.maxPoints - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    geo.setIndex(indices);

    this.baseColor = new THREE.Color(colorHex);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this._v = new THREE.Vector3();
    this._vPrev = new THREE.Vector3();
    this._vNext = new THREE.Vector3();
  }

  reset() {
    this.head = 0;
    this.count = 0;
    this.mesh.visible = false;
  }

  _at(i) {
    return this.pool[(this.head + i) % this.maxPoints];
  }

  _push(wx, wz, grounded) {
    let slot;
    if (this.count < this.maxPoints) {
      slot = this.pool[(this.head + this.count) % this.maxPoints];
      this.count++;
    } else {
      slot = this.pool[this.head];
      this.head = (this.head + 1) % this.maxPoints;
    }
    slot.wx = wx;
    slot.wz = wz;
    slot.grounded = grounded;
  }

  update(pl, anchorZ, anchorHillY) {
    if (!pl || !pl.al) {
      this.mesh.visible = false;
      return;
    }

    const grounded = pl.y <= 0.14;
    if (this.count === 0) {
      this._push(pl.x, pl.z, grounded);
    } else {
      const last = this._at(this.count - 1);
      if (pl.z >= last.wz + 0.28) {
        this._push(pl.x, pl.z, grounded);
      } else if (pl.z >= last.wz) {
        last.wx = pl.x;
        last.wz = pl.z;
        last.grounded = grounded;
      }
    }

    if (this.count < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    const posAttr = this.mesh.geometry.attributes.position;
    const colAttr = this.mesh.geometry.attributes.color;
    const len = this.count;
    const invDenom = 1 / Math.max(1, len - 1);
    const cr = this.baseColor.r;
    const cg = this.baseColor.g;
    const cb = this.baseColor.b;

    for (let i = 0; i < this.maxPoints; i++) {
      const idx = i < len ? i : len - 1;
      const pt = this._at(idx);
      const ptPrev = this._at(idx > 0 ? idx - 1 : 0);
      const ptNext = this._at(idx < len - 1 ? idx + 1 : len - 1);

      const smoothX = idx > 0 && idx < len - 1
        ? ptPrev.wx * 0.22 + pt.wx * 0.56 + ptNext.wx * 0.22
        : pt.wx;

      toLocal3D(smoothX, pt.wz, 0.045, anchorZ, anchorHillY, this._v);
      toLocal3D(ptPrev.wx, ptPrev.wz, 0.045, anchorZ, anchorHillY, this._vPrev);
      toLocal3D(ptNext.wx, ptNext.wz, 0.045, anchorZ, anchorHillY, this._vNext);

      let tx = this._vNext.x - this._vPrev.x;
      let tz = this._vNext.z - this._vPrev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      const px = -tz;
      const pz = tx;

      const frac = idx * invDenom;
      const halfW = pt.grounded ? 0.088 * Math.sqrt(frac) : 0.001;
      const alpha = pt.grounded ? frac * Math.sqrt(frac) : 0.0;

      posAttr.setXYZ(i * 2, this._v.x - px * halfW, this._v.y, this._v.z - pz * halfW);
      posAttr.setXYZ(i * 2 + 1, this._v.x + px * halfW, this._v.y, this._v.z + pz * halfW);

      colAttr.setXYZW(i * 2, cr, cg, cb, alpha);
      colAttr.setXYZW(i * 2 + 1, cr, cg, cb, alpha);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }
}

// ---------- Main Three.js HillRenderer ----------

export class HillRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.fxCanvas = document.getElementById('fx-canvas');
    this.fxCtx = this.fxCanvas ? this.fxCanvas.getContext('2d') : null;

    this.isMobile =
      typeof window !== 'undefined' &&
      (Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
    this.maxDpr = this.isMobile ? 1.5 : 2;

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);

    this.particles = [];
    this.chunks = [];
    this.popups = [];
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.idleScrollZ = 0;

    // Camera state
    this.camX = 0;
    this.camAnchorZ = null;
    this.camFov = 62;
    this.camRoll = 0;
    this.captureBlend = 0;

    // Reusable scratch objects & dirty caches (zero per-frame allocations!)
    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._projVec = new THREE.Vector3();
    this._dummy = new THREE.Object3D();
    this._activeObsIds = new Set();
    this._activeHumanIds = new Set();
    this._lastTerrainBaseZ = null;
    this._lastFenceStartIdx = null;
    this._fxHasContent = true;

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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Crisp Gloucestershire sky blue (#a9cdea) + soft misty depth fog!
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xa9cdea);
    this.scene.fog = new THREE.Fog(0xa9cdea, 38, 108);

    this.camera = new THREE.PerspectiveCamera(62, this.width / this.height, 0.3, 180);

    // Sunlit outdoor directional light with tight mobile-friendly shadow frustum
    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x3b6327, 0.80);
    this.scene.add(hemi);

    const shadowSize = this.isMobile ? 512 : 1024;
    const sun = new THREE.DirectionalLight(0xfff8e2, 2.35);
    sun.position.set(-14, 24, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.width = shadowSize;
    sun.shadow.mapSize.height = shadowSize;
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 52;
    sun.shadow.camera.left = -13;
    sun.shadow.camera.right = 13;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -20;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);

    // Soft distant misty hills visible just above the rolling crest
    const farRidge = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 48),
      new THREE.MeshBasicMaterial({ color: 0x8fb3a2 })
    );
    farRidge.position.set(0, -10.5, -92);
    this.scene.add(farRidge);
  }

  _initSceneObjects() {
    this.textures = {
      grass: createPastoralGrassTexture(),
      cheeseRindSolo: createCheeseRindTexture('#ef4444', false),
      cheeseRindRed: createCheeseRindTexture('#ef4444', true),
      cheeseRindBlue: createCheeseRindTexture('#2563eb', true),
      cheeseFace: createCheeseFaceTexture(),
      softPuff: createSoftPuffTexture(),
      bark: createLogBarkTexture(),
      woodEnd: createWoodEndTexture(),
      hay: createHayTexture(),
    };

    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy() || 1);
    this.textures.grass.anisotropy = maxAniso;

    const rockGeos = [0, 1, 2].map((seed) => {
      const g = new THREE.IcosahedronGeometry(0.56, 2);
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

    const logGeo = new THREE.CylinderGeometry(0.24, 0.27, 2.08, 14);
    logGeo.rotateZ(Math.PI / 2);

    const hayGeo = new THREE.CylinderGeometry(0.52, 0.52, 1.12, 20);
    hayGeo.rotateZ(Math.PI / 2);

    // Pre-merged pair of hay twine straps (1 draw call instead of 2)
    const twineBase = new THREE.TorusGeometry(0.532, 0.028, 6, 20);
    twineBase.rotateY(Math.PI / 2);
    const twineL = twineBase.clone().translate(-0.26, 0, 0);
    const twineR = twineBase.clone().translate(0.26, 0, 0);
    const twinePairGeo = mergeStaticGeometries([twineL, twineR]);
    twineBase.dispose();
    twineL.dispose();
    twineR.dispose();

    // Pre-merged bush foliage & 9 yellow gorse flowers (3 draw calls total instead of 13!)
    const basePuff = new THREE.SphereGeometry(1, 12, 8);
    const makePuff = (px, py, pz, pr) => {
      const g = basePuff.clone();
      g.scale(pr, pr * 0.78, pr);
      g.translate(px, py, pz);
      g.computeVertexNormals();
      return g;
    };
    const darkA = makePuff(0, 0.42, 0, 0.66);
    const darkB = makePuff(0.42, 0.32, -0.14, 0.50);
    const bushDarkGeo = mergeStaticGeometries([darkA, darkB]);
    darkA.dispose();
    darkB.dispose();

    const lightA = makePuff(-0.44, 0.30, 0.16, 0.48);
    const lightB = makePuff(0.10, 0.28, 0.38, 0.42);
    const bushLightGeo = mergeStaticGeometries([lightA, lightB]);
    lightA.dispose();
    lightB.dispose();
    basePuff.dispose();

    const baseFlower = new THREE.SphereGeometry(0.085, 6, 5);
    const flowerParts = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const rad = 0.22 + (i % 3) * 0.20;
      flowerParts.push(
        baseFlower.clone().translate(Math.cos(a) * rad, 0.50 + (i % 2) * 0.20, Math.sin(a) * rad * 0.85)
      );
    }
    const bushFlowersGeo = mergeStaticGeometries(flowerParts);
    baseFlower.dispose();
    for (const fg of flowerParts) fg.dispose();

    const mudOuterGeo = new THREE.CircleGeometry(0.94, 20);
    mudOuterGeo.rotateX(-Math.PI / 2);
    const mudInnerGeo = new THREE.CircleGeometry(0.74, 20);
    mudInnerGeo.rotateX(-Math.PI / 2);

    this.shared = {
      rockGeos,
      rockMat: new THREE.MeshLambertMaterial({ color: 0x8c8a82 }),
      logGeo,
      barkMat: new THREE.MeshLambertMaterial({ map: this.textures.bark }),
      woodEndMat: new THREE.MeshLambertMaterial({ map: this.textures.woodEnd }),
      hayGeo,
      hayMat: new THREE.MeshLambertMaterial({ map: this.textures.hay }),
      twinePairGeo,
      twineMat: new THREE.MeshLambertMaterial({ color: 0x9c6e2f }),
      bushDarkGeo,
      bushLightGeo,
      bushFlowersGeo,
      bushMat1: new THREE.MeshLambertMaterial({ color: 0x34502a }),
      bushMat2: new THREE.MeshLambertMaterial({ color: 0x5c8032 }),
      flowerMat: new THREE.MeshLambertMaterial({ color: 0xefc72c }),
      mudOuterGeo,
      mudInnerGeo,
      mudRimMat: new THREE.MeshLambertMaterial({ color: 0x5c3a21 }),
      mudGlossMat: new THREE.MeshStandardMaterial({ color: 0x6b3e1e, roughness: 0.1, metalness: 0.2 }),
      bumpGeo: new THREE.SphereGeometry(0.84, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      bumpMat: new THREE.MeshLambertMaterial({ color: 0x6ca844 }),

      torsoGeo: new THREE.CapsuleGeometry(0.235, 0.30, 5, 10),
      beltGeo: new THREE.CylinderGeometry(0.242, 0.232, 0.085, 12),
      pelvisGeo: new THREE.CylinderGeometry(0.222, 0.195, 0.20, 10),
      headGeo: new THREE.SphereGeometry(0.21, 12, 10),
      hairGeo: new THREE.SphereGeometry(0.218, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      headbandGeo: new THREE.TorusGeometry(0.212, 0.03, 6, 14),
      shoulderGeo: new THREE.SphereGeometry(0.095, 8, 6),
      limbGeo: new THREE.CapsuleGeometry(0.072, 0.34, 4, 8),
      handGeo: new THREE.SphereGeometry(0.072, 6, 6),
      legGeo: new THREE.CapsuleGeometry(0.092, 0.42, 4, 8),
      shoeGeo: new THREE.BoxGeometry(0.15, 0.10, 0.26),
      shoeMat: new THREE.MeshLambertMaterial({ color: 0x2b2d42 }),
      whiteMat: new THREE.MeshLambertMaterial({ color: 0xf8fafc }),

      postGeo: new THREE.BoxGeometry(0.14, 1.05, 0.14),
      railGeo: new THREE.BoxGeometry(0.075, 0.09, 4.15),
      fenceMat: new THREE.MeshLambertMaterial({ color: 0x7a5a3a }),
    };
    this.shared.headbandGeo.rotateX(Math.PI / 2);

    // 1. Zero-Per-Frame-Upload World-Locked Analytical 3D Rolling Hillside Mesh
    // Translates smoothly every frame via mesh.position; rebuilds vertices ONLY once every 2.2m row step!
    this.terrainSegX = 12;
    this.terrainSegZ = 56;
    this.terrainWidth = 96;
    this.terrainStepZ = 2.2; // covers 123.2m seamlessly with 741 vertices (down from 1,625!)
    this.terrainGeo = new THREE.PlaneGeometry(
      this.terrainWidth,
      this.terrainSegZ * this.terrainStepZ,
      this.terrainSegX,
      this.terrainSegZ
    );
    this.terrainGeo.rotateX(-Math.PI / 2);

    // Precompute constant X-column terrain values once so rebuilds have minimal math
    const cols = this.terrainSegX + 1;
    const halfW = this.terrainWidth * 0.5;
    this._terrainBx = new Float32Array(cols);
    this._terrainOuterRoll = new Float32Array(cols);
    this._terrainSX = new Float32Array(cols);
    this._terrainUvX = new Float32Array(cols);
    for (let ix = 0; ix < cols; ix++) {
      const bx = -halfW + (ix / this.terrainSegX) * this.terrainWidth;
      const edgeDist = Math.max(0, Math.abs(bx) - WORLD_HALF_WIDTH - 1.3);
      this._terrainBx[ix] = bx;
      this._terrainOuterRoll[ix] = edgeDist * 0.085;
      this._terrainSX[ix] = edgeDist > 0 ? Math.sign(bx) * 0.085 : 0;
      this._terrainUvX[ix] = bx / 8.5;
    }

    const terrainMat = new THREE.MeshLambertMaterial({
      map: this.textures.grass,
    });
    this.terrainMesh = new THREE.Mesh(this.terrainGeo, terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.frustumCulled = false;
    this.scene.add(this.terrainMesh);

    // 2. Two 3D Cheeses + Silky Tangent-Extruded Trails
    this.cheeses = [
      buildCheeseMesh(0, this.textures),
      buildCheeseMesh(1, this.textures),
    ];
    this.scene.add(this.cheeses[0].group, this.cheeses[1].group);

    this.trails = [
      new CheeseTrail(this.scene, 0xfff4d6),
      new CheeseTrail(this.scene, 0xe0f2fe),
    ];

    this.obstacleMap = new Map();
    this.obstaclePools = { rock: [], log: [], hay: [], bush: [], mud: [], bump: [] };
    this.humanMap = new Map();

    // 3. Instanced Straight Rustic Brown Wooden Fences (2 draw calls total instead of 192!)
    this.fenceSpacing = 4.0;
    this.fenceRowCount = 32;
    this.fenceGroup = new THREE.Group();
    this.fencePostsInst = new THREE.InstancedMesh(this.shared.postGeo, this.shared.fenceMat, this.fenceRowCount * 2);
    this.fencePostsInst.castShadow = true;
    this.fencePostsInst.frustumCulled = false;
    this.fenceRailsInst = new THREE.InstancedMesh(this.shared.railGeo, this.shared.fenceMat, this.fenceRowCount * 4);
    this.fenceRailsInst.frustumCulled = false;
    this.fenceGroup.add(this.fencePostsInst, this.fenceRailsInst);
    this.scene.add(this.fenceGroup);

    // 4. Soft Translucent Dust/Grass Puff Sprites (replaces opaque marble spheres!)
    this.particleMeshes = [];
    const puffCount = this.isMobile ? 48 : 64;
    for (let i = 0; i < puffCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.softPuff,
        color: 0xe6f2cc,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      this.scene.add(sp);
      this.particleMeshes.push(sp);
    }

    // 5. 3D Tumbling Golden Cheese Chunks & Shatter Shards (for Fragile Cheese Mode!)
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(0, 0);
    wedgeShape.lineTo(0.15, 0.02);
    wedgeShape.lineTo(0.08, 0.14);
    wedgeShape.lineTo(-0.04, 0.09);
    wedgeShape.closePath();
    const chunkGeo = new THREE.ExtrudeGeometry(wedgeShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 1,
    });
    chunkGeo.center();
    const chunkMatOuter = new THREE.MeshStandardMaterial({ color: 0xe6a135, roughness: 0.44 });
    const chunkMatInner = new THREE.MeshStandardMaterial({ color: 0xfbe07e, roughness: 0.48 });

    this.chunkMeshes = [];
    for (let i = 0; i < 36; i++) {
      const mesh = new THREE.Mesh(chunkGeo, i % 3 === 0 ? chunkMatOuter : chunkMatInner);
      mesh.visible = false;
      this.scene.add(mesh);
      this.chunkMeshes.push(mesh);
    }
  }

  resetTrails() {
    this.trails.forEach((t) => t.reset());
    this.camAnchorZ = null;
    this.captureBlend = 0;
    this._lastTerrainBaseZ = null;
    this._lastFenceStartIdx = null;
    this.particles.length = 0;
    this.chunks.length = 0;
    this.popups.length = 0;
    for (const m of this.particleMeshes) m.visible = false;
    for (const m of this.chunkMeshes) m.visible = false;
    if (this.fxCtx && this._fxHasContent) {
      this.fxCtx.clearRect(0, 0, this.width, this.height);
      this._fxHasContent = false;
    }
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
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
      this._fxHasContent = false;
    }
  }

  getPerfInfo() {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      dpr: this.dpr,
      isMobile: this.isMobile,
    };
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
      y: 1.55,
      color,
      scale,
      life: 1.0,
      maxLife: 1.0,
    });
  }

  spawnBurst(worldX, worldZ, worldY, color, count = 8, spread = 1.4) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.particleMeshes.length) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * spread;
      this.particles.push({
        x: worldX,
        z: worldZ,
        y: worldY + Math.random() * 0.25,
        vx: Math.cos(ang) * spd * 0.38,
        vz: Math.sin(ang) * spd * 1.6,
        vy: 1.6 + Math.random() * 3.2,
        scale: 0.24 + Math.random() * 0.26,
        color,
        life: 0.34 + Math.random() * 0.24,
        maxLife: 0.58,
      });
    }
  }

  spawnCheeseChunks(worldX, worldZ, worldY, count = 7, isShatter = false) {
    for (let i = 0; i < count; i++) {
      if (this.chunks.length >= this.chunkMeshes.length) this.chunks.shift();
      const ang = Math.random() * Math.PI * 2;
      const spdM = isShatter ? (1.4 + Math.random() * 5.2) : (1.2 + Math.random() * 3.6);
      const maxLife = isShatter ? (2.4 + Math.random() * 1.0) : (0.95 + Math.random() * 0.55);
      this.chunks.push({
        x: worldX + (Math.random() - 0.5) * (0.28 / WORLD_HALF_WIDTH),
        z: worldZ + (Math.random() - 0.5) * 0.28,
        y: Math.max(0.14, worldY + Math.random() * 0.28),
        vx: (Math.cos(ang) * spdM) / WORLD_HALF_WIDTH,
        vz: Math.sin(ang) * spdM * 0.95 + (isShatter ? 2.4 : -1.2),
        vy: isShatter ? (2.6 + Math.random() * 5.6) : (2.2 + Math.random() * 3.8),
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 16,
        vry: (Math.random() - 0.5) * 16,
        vrz: (Math.random() - 0.5) * 16,
        scale: isShatter ? (0.55 + Math.random() * 1.15) : (0.45 + Math.random() * 0.65),
        life: maxLife,
        maxLife,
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
      pt.vy -= 12 * dt;
      pt.y = Math.max(0, pt.y + pt.vy * dt);
    }

    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const ch = this.chunks[i];
      ch.life -= dt;
      if (ch.life <= 0) {
        this.chunks.splice(i, 1);
        continue;
      }
      ch.x += ch.vx * dt;
      ch.z += ch.vz * dt;
      ch.vy -= 16.5 * dt;
      ch.y += ch.vy * dt;
      ch.rx += ch.vrx * dt;
      ch.ry += ch.vry * dt;
      ch.rz += ch.vrz * dt;
      if (ch.y <= 0.05) {
        ch.y = 0.05;
        if (Math.abs(ch.vy) > 1.2) {
          ch.vy = -ch.vy * 0.42;
          ch.vx *= 0.78;
          ch.vz *= 0.78;
          ch.vrx *= 0.75;
          ch.vry *= 0.75;
          ch.vrz *= 0.75;
        } else {
          ch.vy = 0;
          ch.vx *= 0.88;
          ch.vz *= 0.88;
          ch.vrx *= 0.82;
          ch.vry *= 0.82;
          ch.vrz *= 0.82;
        }
      }
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y += 1.5 * dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  /**
   * Zero-Per-Frame-Upload World-Locked Analytical Terrain:
   * Translates smoothly every frame via mesh.position; rebuilds vertex buffers ONLY when
   * anchorZ steps across a 2.2m row boundary (~8x/sec instead of 60-120x/sec)!
   */
  _updateTerrain(anchorZ, anchorHillY) {
    const stepZ = this.terrainStepZ;
    const baseWorldZ = Math.floor(anchorZ / stepZ) * stepZ - 24;

    // Continuous sub-pixel world-locked scroll (3 float writes, ZERO GPU upload!)
    this.terrainMesh.position.set(0, -anchorHillY, anchorZ - baseWorldZ);

    if (this._lastTerrainBaseZ === baseWorldZ) return;
    this._lastTerrainBaseZ = baseWorldZ;

    const pos = this.terrainGeo.attributes.position;
    const norm = this.terrainGeo.attributes.normal;
    const uv = this.terrainGeo.attributes.uv;

    const segX = this.terrainSegX;
    const segZ = this.terrainSegZ;
    const bxArr = this._terrainBx;
    const rollArr = this._terrainOuterRoll;
    const sXArr = this._terrainSX;
    const uvXArr = this._terrainUvX;

    let idx = 0;
    for (let iz = 0; iz <= segZ; iz++) {
      const rowOffsetZ = (segZ - iz) * stepZ;
      const wz = baseWorldZ + rowOffsetZ;
      const lz = -rowOffsetZ;
      const hY = worldHillY(wz);
      const sZ = worldHillSlope(wz);
      const uvY = wz / 8.5;

      for (let ix = 0; ix <= segX; ix++) {
        const sX = sXArr[ix];
        pos.setXYZ(idx, bxArr[ix], hY + rollArr[ix], lz);
        const invLen = 1 / Math.hypot(-sX, 1, sZ);
        norm.setXYZ(idx, -sX * invLen, invLen, sZ * invLen);
        uv.setXY(idx, uvXArr[ix], uvY);
        idx++;
      }
    }

    pos.needsUpdate = true;
    norm.needsUpdate = true;
    uv.needsUpdate = true;
  }

  /**
   * Instanced Wooden Fences (2 draw calls total instead of 192!):
   * Translates smoothly every frame via fenceGroup.position; updates instance matrices
   * ONLY when startIdx advances every 4.0m (~4x/sec) with ZERO object allocations!
   */
  _updateFences(anchorZ, anchorHillY) {
    const spacing = this.fenceSpacing;
    const startIdx = Math.floor((anchorZ - 22) / spacing);
    const baseFenceZ = startIdx * spacing;

    this.fenceGroup.position.set(0, -anchorHillY, anchorZ - baseFenceZ);

    if (this._lastFenceStartIdx === startIdx) return;
    this._lastFenceStartIdx = startIdx;

    const edgeXM = WORLD_HALF_WIDTH + 0.45;
    const dummy = this._dummy;
    const rows = this.fenceRowCount;
    let postIdx = 0;
    let railIdx = 0;

    for (let i = 0; i < rows; i++) {
      const wz = baseFenceZ + i * spacing;
      const yCur = worldHillY(wz);
      const yNext = worldHillY(wz + spacing);
      const zCur = -i * spacing;
      const zMid = zCur - spacing * 0.5;
      const yMid = (yCur + yNext) * 0.5;
      const pitchX = Math.atan2(yNext - yCur, spacing);

      dummy.scale.set(1, 1, 1);

      // Left & right vertical posts
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(-edgeXM, yCur + 0.48, zCur);
      dummy.updateMatrix();
      this.fencePostsInst.setMatrixAt(postIdx++, dummy.matrix);

      dummy.position.set(edgeXM, yCur + 0.48, zCur);
      dummy.updateMatrix();
      this.fencePostsInst.setMatrixAt(postIdx++, dummy.matrix);

      // 4 sloped wooden rails (left top/bot, right top/bot)
      dummy.rotation.set(pitchX, 0, 0);

      dummy.position.set(-edgeXM, yMid + 0.82, zMid);
      dummy.updateMatrix();
      this.fenceRailsInst.setMatrixAt(railIdx++, dummy.matrix);

      dummy.position.set(-edgeXM, yMid + 0.44, zMid);
      dummy.updateMatrix();
      this.fenceRailsInst.setMatrixAt(railIdx++, dummy.matrix);

      dummy.position.set(edgeXM, yMid + 0.82, zMid);
      dummy.updateMatrix();
      this.fenceRailsInst.setMatrixAt(railIdx++, dummy.matrix);

      dummy.position.set(edgeXM, yMid + 0.44, zMid);
      dummy.updateMatrix();
      this.fenceRailsInst.setMatrixAt(railIdx++, dummy.matrix);
    }

    this.fencePostsInst.instanceMatrix.needsUpdate = true;
    this.fenceRailsInst.instanceMatrix.needsUpdate = true;
  }

  renderIdle(dt) {
    this.idleScrollZ += dt * 10.5;
    const z = this.idleScrollZ;
    // Centered neatly inside the wide 15.2m meadow so no stray arms poke out
    const demoHumans = [
      { id: 101, x: -0.30, z: z - 4.4, y: 0, s: 'chasing', r: 0, ph: z * 1.15, c: { shirt: '#d93b3b', shorts: '#3b4252', skin: '#e8b88a', hair: '#7c4a21', hat: 'none' } },
      { id: 102, x: -0.10, z: z - 3.8, y: 0, s: 'chasing', r: 0, ph: z * 1.15 + 1.5, c: { shirt: '#2b6cb0', shorts: '#1e293b', skin: '#f5cfa0', hair: '#d4b46a', hat: 'none' } },
      { id: 103, x: 0.11, z: z - 4.5, y: 0, s: 'chasing', r: 0, ph: z * 1.15 + 3.0, c: { shirt: '#2f855a', shorts: '#3e2723', skin: '#f0c090', hair: '#5a3820', hat: 'none' } },
      { id: 104, x: 0.30, z: z - 3.9, y: 0, s: 'chasing', r: 0, ph: z * 1.15 + 4.4, c: { shirt: '#1f2937', shorts: '#334155', skin: '#f4c79c', hair: '#18181b', hat: 'none' } },
    ];
    const fakeState = {
      so: 1,
      ph: 'idle',
      p: [
        { s: 0, x: Math.sin(z * 0.06) * 0.15, z, y: 0, sp: z * 2.8, tl: Math.cos(z * 0.06) * 0.24, al: 1, md: 0, bs: 0, st: 0, vz: 14, jy: 0 },
      ],
      h: demoHumans,
      o: [
        [901, 'hay', 0.14, Math.floor(z / 44) * 44 + 26, 0, 0],
        [902, 'log', -0.26, Math.floor(z / 44) * 44 + 48, 1, 0],
        [903, 'bush', 0.32, Math.floor(z / 44) * 44 + 70, 2, 0],
      ],
    };
    this.render(fakeState, 0, dt);
  }

  render(state, focusSlot, dt) {
    this._updateEffects(dt);

    const isSolo = Boolean(state.so) || state.p.length === 1;
    const focus = state.p[focusSlot] || state.p[0];
    const focusZ = focus.z;

    // Gentle spring-lagged anchor Z (frame-rate invariant across 60Hz & 120Hz ProMotion!)
    const speedOffset = state.ph === 'wait_input' || state.ph === 'countdown'
      ? 0
      : clamp((focus.vz - 14.0) * 0.08 + (focus.jy || 0) * 0.38, -0.85, 0.95);
    const desiredAnchorZ = focusZ - speedOffset;

    if (this.camAnchorZ === null || Math.abs(desiredAnchorZ - this.camAnchorZ) > 12) {
      this.camAnchorZ = desiredAnchorZ;
    } else {
      this.camAnchorZ += (desiredAnchorZ - this.camAnchorZ) * (1 - Math.exp(-6.0 * dt));
    }

    const anchorZ = this.camAnchorZ;
    const anchorHillY = worldHillY(anchorZ);

    // 1. World-locked analytical rolling hillside & instanced straight wooden fences
    this._updateTerrain(anchorZ, anchorHillY);
    this._updateFences(anchorZ, anchorHillY);

    // 2. Chunky Banking 3D Cheeses (with 5-stage 3D chipping!) + Silky Trails
    for (let i = 0; i < 2; i++) {
      const pl = state.p[i];
      const meshObj = this.cheeses[i];
      if (!pl || pl.sh) {
        meshObj.group.visible = false;
        this.trails[i].reset();
        continue;
      }
      meshObj.group.visible = true;
      toLocal3D(pl.x, pl.z, pl.y, anchorZ, anchorHillY, meshObj.group.position);

      // Select 3D chipped wheel stage from HP when Fragile mode is active
      const hp = typeof pl.hp === 'number' ? pl.hp : 100;
      const stage = state.fg
        ? (hp > 94 ? 0 : hp > 72 ? 1 : hp > 48 ? 2 : hp > 26 ? 3 : 4)
        : 0;
      for (let s = 0; s < meshObj.stages.length; s++) {
        meshObj.stages[s].visible = (s === stage);
      }

      // Clean pure gold rind in Solo mode; colored competition stripes + subtle ground ring in 2P mode!
      const desiredMap = i === 0
        ? (isSolo ? this.textures.cheeseRindSolo : this.textures.cheeseRindRed)
        : this.textures.cheeseRindBlue;
      if (meshObj.sideMat.map !== desiredMap) {
        meshObj.sideMat.map = desiredMap;
        meshObj.sideMat.needsUpdate = true;
      }

      meshObj.groundRing.visible = !isSolo && Boolean(pl.al);
      if (meshObj.groundRing.visible) {
        meshObj.groundRing.position.y = -pl.y + 0.035;
        meshObj.groundRing.rotation.x = -Math.PI / 2 + Math.atan(worldHillSlope(pl.z));
        const ringScale = clamp(1 - pl.y * 0.12, 0.55, 1.0);
        meshObj.groundRing.scale.setScalar(ringScale);
      }

      meshObj.wheel.rotation.x = -pl.sp;
      meshObj.group.rotation.z = -pl.tl;
      meshObj.group.rotation.y = -pl.tl * 0.42;

      const tint = pl.md ? 0x9c7350 : 0xffffff;
      meshObj.sideMat.color.setHex(tint);
      meshObj.faceMat.color.setHex(tint);
      meshObj.chippedMat.color.setHex(tint);

      this.trails[i].update(pl, anchorZ, anchorHillY);
    }

    // 3. Sync Pooled 3D Obstacles (zero runtime mesh creation/GC during racing!)
    const activeObsIds = this._activeObsIds;
    activeObsIds.clear();
    for (let i = 0; i < state.o.length; i++) {
      const o = state.o[i];
      const id = o[0];
      const type = o[1];
      const ox = o[2];
      const oz = o[3];
      const variant = o[4];
      const hitFlash = o[5];
      activeObsIds.add(id);
      let mesh = this.obstacleMap.get(id);
      if (!mesh) {
        const pool = this.obstaclePools[type];
        if (pool && pool.length > 0) {
          mesh = pool.pop();
          configureObstacleVariant(mesh, type, variant, this.shared);
          mesh.visible = true;
        } else {
          mesh = buildObstacleMesh(type, variant, this.shared);
          this.scene.add(mesh);
        }
        this.obstacleMap.set(id, mesh);
      }
      toLocal3D(ox, oz, 0, anchorZ, anchorHillY, mesh.position);
      if (type === 'mud' || type === 'bump') {
        mesh.rotation.x = Math.atan(worldHillSlope(oz));
      }
      if (hitFlash) {
        mesh.scale.set(1.14, 0.86, 1.14);
      } else if (mesh.scale.x !== 1) {
        mesh.scale.set(1, 1, 1);
      }
    }
    for (const [id, mesh] of this.obstacleMap) {
      if (!activeObsIds.has(id)) {
        mesh.visible = false;
        mesh.scale.set(1, 1, 1);
        const pool = this.obstaclePools[mesh.userData.type];
        if (pool) pool.push(mesh);
        else this.scene.remove(mesh);
        this.obstacleMap.delete(id);
      }
    }

    // 4. Sync Articulated 3D Chasing Humans
    const activeHumanIds = this._activeHumanIds;
    activeHumanIds.clear();
    for (let i = 0; i < state.h.length; i++) {
      const h = state.h[i];
      activeHumanIds.add(h.id);
      let model = this.humanMap.get(h.id);
      if (!model) {
        model = buildHumanModel(h.c, this.shared);
        this.scene.add(model.root);
        this.humanMap.set(h.id, model);
      }

      toLocal3D(h.x, h.z, h.y, anchorZ, anchorHillY, model.root.position);
      model.root.rotation.y = (h.s === 'celebrating' || h.s === 'waiting') ? 0 : (h.ya || 0);

      const stride = Math.sin(h.ph);
      if (h.s === 'waiting') {
        model.body.position.y = 0.82;
        model.body.rotation.set(-0.36, 0, 0);
        model.leftArmPivot.rotation.x = -0.55;
        model.rightArmPivot.rotation.x = 0.4;
        model.leftLegPivot.rotation.x = 0.3;
        model.rightLegPivot.rotation.x = -0.35;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'diving') {
        model.body.position.y = 0.68;
        model.body.rotation.set(-1.44, 0, 0);
        model.leftArmPivot.rotation.x = -3.05;
        model.rightArmPivot.rotation.x = -3.05;
        model.leftLegPivot.rotation.x = 0.38;
        model.rightLegPivot.rotation.x = 0.16;
        model.shirtMat.color.copy(model.origShirtColor);
      } else if (h.s === 'recovery') {
        // Dynamic faceplant roll & grass skid after whiffing a feinted dive!
        const rollAmt = h.r || 0;
        model.body.position.y = 0.34 + Math.abs(Math.sin(rollAmt)) * 0.14;
        model.body.rotation.set(-1.52 + Math.sin(rollAmt * 0.7) * 0.25, 0, rollAmt);
        model.leftArmPivot.rotation.x = -2.2 + Math.sin(rollAmt) * 0.5;
        model.rightArmPivot.rotation.x = -2.0 - Math.sin(rollAmt) * 0.5;
        model.leftLegPivot.rotation.x = 0.35 + Math.cos(rollAmt) * 0.35;
        model.rightLegPivot.rotation.x = -0.35 - Math.cos(rollAmt) * 0.35;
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
        model.leftArmPivot.rotation.x = -2.9;
        model.rightArmPivot.rotation.x = -2.9;
        model.leftLegPivot.rotation.x = 0;
        model.rightLegPivot.rotation.x = 0;
        model.root.position.y += Math.abs(Math.sin(h.ph)) * 0.18;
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

    // 5. Update Soft Translucent Dust/Grass Puff Sprites + 3D Tumbling Cheese Chunks
    for (let i = 0; i < this.particleMeshes.length; i++) {
      const sp = this.particleMeshes[i];
      const pt = this.particles[i];
      if (!pt) {
        if (sp.visible) sp.visible = false;
        continue;
      }
      sp.visible = true;
      toLocal3D(pt.x, pt.z, pt.y, anchorZ, anchorHillY, sp.position);
      const frac = clamp(pt.life / pt.maxLife, 0, 1);
      const sz = pt.scale * (1.35 - frac * 0.45);
      sp.scale.set(sz, sz, 1);
      sp.material.color.set(pt.color);
      sp.material.opacity = frac * 0.58;
    }

    for (let i = 0; i < this.chunkMeshes.length; i++) {
      const cm = this.chunkMeshes[i];
      const ch = this.chunks[i];
      if (!ch) {
        if (cm.visible) cm.visible = false;
        continue;
      }
      cm.visible = true;
      toLocal3D(ch.x, ch.z, ch.y, anchorZ, anchorHillY, cm.position);
      cm.rotation.set(ch.rx, ch.ry, ch.rz);
      const fadeScale = ch.scale * clamp(ch.life / 0.45, 0, 1);
      cm.scale.setScalar(Math.max(0.01, fadeScale));
    }

    // 6. Camera: 30% Sky / 70% Hillside Golden Framing (frame-rate invariant smoothing!)
    const isCaptureCam = (state.ph === 'capturing' || state.ph === 'finished') && Boolean(state.cp);
    const isShatterCam = isCaptureCam && state.cp.kind === 'shattered';
    const targetCamX = focus.x * WORLD_HALF_WIDTH * 0.68;
    this.camX = lerp(this.camX, targetCamX, 1 - Math.exp(-6.5 * dt));

    const targetFov = isCaptureCam
      ? (isShatterCam ? 46 : 48)
      : 62 + clamp((focus.vz - 13) * 0.38, 0, 6) + (focus.jy > 0.2 ? 1.8 : 0);
    this.camFov = lerp(this.camFov, targetFov, 1 - Math.exp(-5.5 * dt));
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    this.camRoll = lerp(this.camRoll, -focus.tl * 0.045, 1 - Math.exp(-6.0 * dt));

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      const sm = (this.shakeMag / 26) * (this.shakeTime / 0.2);
      shakeX = (Math.random() - 0.5) * sm;
      shakeY = (Math.random() - 0.5) * sm;
    }

    const basePosX = this.camX + shakeX;
    const basePosY = 9.2 + focus.y * 0.10 + shakeY;
    const basePosZ = 13.2;
    const baseLookX = focus.x * WORLD_HALF_WIDTH * 0.72;
    const baseLookY = -6.3;
    const baseLookZ = -10.0;

    if (isCaptureCam) {
      this.captureBlend = Math.min(1, this.captureBlend + dt * 2.8);
      const t = 1 - Math.pow(1 - this.captureBlend, 3); // smooth ease-out swoop!
      toLocal3D(state.cp.x, state.cp.z, 0, anchorZ, anchorHillY, this._tmpVec);
      const cx = this._tmpVec.x;
      const cy = this._tmpVec.y;
      const cz = this._tmpVec.z;

      if (isShatterCam) {
        this.camera.position.set(
          lerp(basePosX, cx + 1.25, t),
          lerp(basePosY, cy + 1.45, t),
          lerp(basePosZ, cz + 3.6, t)
        );
        this.camera.lookAt(
          lerp(baseLookX, cx, t),
          lerp(baseLookY, cy + 0.35, t),
          lerp(baseLookZ, cz, t)
        );
      } else {
        this.camera.position.set(
          lerp(basePosX, cx + 1.5, t),
          lerp(basePosY, cy + 1.55, t),
          lerp(basePosZ, cz + 4.1, t)
        );
        this.camera.lookAt(
          lerp(baseLookX, cx, t),
          lerp(baseLookY, cy + 1.4, t),
          lerp(baseLookZ, cz, t)
        );
      }
    } else {
      this.captureBlend = 0;
      this.camera.position.set(basePosX, basePosY, basePosZ);
      this.camera.lookAt(baseLookX, baseLookY, baseLookZ);
      this.camera.rotation.z += this.camRoll;
    }

    this.renderer.render(this.scene, this.camera);

    // 7. Crisp minimal 2D FX overlay (dirty-tracked so empty frames skip touching canvas completely!)
    this._renderFxOverlay(state, focusSlot, anchorZ, anchorHillY);
  }

  _projectToScreen(wx, wz, wy, anchorZ, anchorHillY) {
    toLocal3D(wx, wz, wy, anchorZ, anchorHillY, this._projVec);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return null;
    return {
      sx: (this._projVec.x * 0.5 + 0.5) * this.width,
      sy: (-this._projVec.y * 0.5 + 0.5) * this.height,
    };
  }

  _renderFxOverlay(state, focusSlot, anchorZ, anchorHillY) {
    const ctx = this.fxCtx;
    if (!ctx) return;

    const hasRivalBadge =
      state.ph !== 'idle' &&
      state.p.length === 2 &&
      Boolean(state.p[1 - focusSlot] && state.p[1 - focusSlot].al);
    const hasPopups = this.popups.length > 0;

    // Skip full-screen 2D canvas clear/composite completely when nothing is on the overlay!
    if (!hasRivalBadge && !hasPopups) {
      if (this._fxHasContent) {
        ctx.clearRect(0, 0, this.width, this.height);
        this._fxHasContent = false;
      }
      return;
    }

    const W = this.width;
    const H = this.height;
    ctx.clearRect(0, 0, W, H);
    this._fxHasContent = true;

    const focus = state.p[focusSlot] || state.p[0];

    // Rival badge ONLY in 2-player online mode
    if (hasRivalBadge) {
      const rival = state.p[1 - focusSlot];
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
        const sp = this._projectToScreen(rival.x, rival.z, rival.y + 1.05, anchorZ, anchorHillY);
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

    // Crisp comic popups (BLOCK!, DOMINO!!, 100m! 追っ手+1人)
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      const sp = this._projectToScreen(pop.x, pop.z, pop.y, anchorZ, anchorHillY);
      if (!sp) continue;
      const px = clamp(sp.sx, 78, W - 78);
      const alpha = clamp(pop.life / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(21 * pop.scale)}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(20, 42, 24, 0.85)';
      ctx.strokeText(pop.text, px, sp.sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, px, sp.sy);
      ctx.restore();
    }
  }
}
