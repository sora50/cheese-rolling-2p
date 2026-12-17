/**
 * 2.5D Cooper's Hill Perspective Canvas Renderer
 * Portrait iPhone Retina 60fps rendering with steep downhill perspective,
 * rotating Double Gloucester cheeses, fixed obstacles, tumbling chasing humans,
 * particles, floating callouts, and touch swipe trails.
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// Gentle deterministic Cooper's Hill curve & crest modulation for authentic downhill feel
function hillCurveAt(z) {
  return Math.sin(z * 0.022) * 0.42 + Math.sin(z * 0.051 + 1.3) * 0.18;
}

function hillSlopeDipAt(z) {
  return Math.sin(z * 0.038) * 0.35;
}

const BUNTING_COLORS = ['#ef4444', '#fbbf24', '#3b82f6', '#ffffff', '#22c55e'];

export class HillRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 390;
    this.height = 844;
    this.dpr = 1;

    this.particles = [];
    this.popups = [];
    this.swipeTrail = [];
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.idleScrollZ = 0;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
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
      y: 1.5,
      color,
      scale,
      life: 1.05,
      maxLife: 1.05,
    });
  }

  spawnBurst(worldX, worldZ, worldY, color, count = 10, spread = 1.6) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * spread;
      this.particles.push({
        x: worldX,
        z: worldZ,
        y: worldY + Math.random() * 0.35,
        vx: Math.cos(ang) * spd * 0.55,
        vz: Math.sin(ang) * spd * 2.2,
        vy: 2.2 + Math.random() * 4.5,
        size: 3 + Math.random() * 4.5,
        color,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
      });
    }
  }

  updateEffects(dt) {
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

    for (let i = this.swipeTrail.length - 1; i >= 0; i--) {
      this.swipeTrail[i].life -= dt;
      if (this.swipeTrail[i].life <= 0) this.swipeTrail.splice(i, 1);
    }
  }

  // Project 3D hill point (x in [-1, 1], z in meters, y in meters) -> screen { sx, sy, scale, relZ }
  _project(wx, wz, wy, cam) {
    const relZ = wz - cam.z;
    if (relZ < 0.75) return null;

    const horizonY = this.height * 0.22;
    const focal = this.height * 0.78;
    const inv = 1 / (relZ + 2.4);
    const scale = focal * inv;

    // Curve relative to camera position so track curves gracefully into the distance
    const curveDelta = (hillCurveAt(wz) - cam.curveBase) * Math.min(1, relZ / 26) * (relZ * 0.025);
    const dipDelta = (hillSlopeDipAt(wz) - cam.dipBase) * Math.min(1, relZ / 32) * 0.65;

    const halfRoadPx = this.width * 0.49;
    const sx = this.width * 0.5 + (wx - cam.x + curveDelta) * halfRoadPx * (scale / (this.height * 0.11));

    // Downhill steepness: near objects sit low on screen, far objects climb toward horizonY
    const groundY = horizonY + (cam.height + dipDelta) * scale;
    const sy = groundY - wy * scale * 0.92;

    return { sx, sy, groundY, scale, relZ };
  }

  renderIdle(dt) {
    this.idleScrollZ += dt * 11;
    const fakeState = {
      ph: 'idle',
      p: [
        { s: 0, x: -0.26 + Math.sin(this.idleScrollZ * 0.12) * 0.32, z: this.idleScrollZ, y: 0, sp: this.idleScrollZ * 2.1, tl: 0, al: 1, md: 0, st: 0, vz: 14 },
        { s: 1, x: 0.28 + Math.cos(this.idleScrollZ * 0.1) * 0.28, z: this.idleScrollZ + 3.2, y: 0, sp: this.idleScrollZ * 2.1, tl: 0, al: 1, md: 0, st: 0, vz: 14 },
      ],
      h: [],
      o: [],
    };
    this.render(fakeState, 0, dt);
  }

  render(state, focusSlot, dt) {
    this.updateEffects(dt);
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;

    const focus = state.p[focusSlot] || state.p[0];
    const cam = {
      x: focus.x * 0.34,
      z: focus.z - 6.0,
      height: 3.9,
      curveBase: hillCurveAt(focus.z),
      dipBase: hillSlopeDipAt(focus.z),
    };

    ctx.save();
    if (this.shakeTime > 0) {
      const s = this.shakeMag * (this.shakeTime / 0.22);
      ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2);
    }

    // 1. Sky & Gloucestershire Countryside Horizon
    this._drawSkyAndBackdrop(ctx, W, H, cam);

    // 2. Steep Grass Slope Bands, Fences, Spectators & 50m Festival Bunting
    this._drawSlopeSurface(ctx, W, H, cam, focus.z);

    // 3. Draw Flat Mud Puddles directly on grass before 3D actors
    for (const o of state.o) {
      if (o[1] !== 'mud') continue;
      const p = this._project(o[2], o[3], 0, cam);
      if (!p || p.relZ > 110) continue;
      this._drawMudPuddle(ctx, p, o[4]);
    }

    // 4. Collect 3D depth-sorted drawables (obstacles, cheeses, humans, particles, popups)
    const drawList = [];

    for (const o of state.o) {
      if (o[1] === 'mud') continue;
      const p = this._project(o[2], o[3], 0, cam);
      if (!p || p.relZ > 110) continue;
      drawList.push({ z: o[3], kind: 'obs', data: o, p });
    }

    for (const pl of state.p) {
      const p = this._project(pl.x, pl.z, pl.y, cam);
      if (!p || p.relZ > 120) continue;
      drawList.push({ z: pl.z, kind: 'cheese', data: pl, p });
    }

    for (const h of state.h) {
      const p = this._project(h.x, h.z, h.y, cam);
      if (!p || p.relZ > 105) continue;
      drawList.push({ z: h.z, kind: 'human', data: h, p });
    }

    for (const pt of this.particles) {
      const p = this._project(pt.x, pt.z, pt.y, cam);
      if (!p) continue;
      drawList.push({ z: pt.z, kind: 'particle', data: pt, p });
    }

    // Painter's algorithm: farthest Z first, nearest Z last
    drawList.sort((a, b) => b.z - a.z);

    for (const item of drawList) {
      if (item.kind === 'obs') {
        this._drawObstacle(ctx, item.data, item.p);
      } else if (item.kind === 'cheese') {
        this._drawCheese(ctx, item.data, item.p, item.data.s === focusSlot);
      } else if (item.kind === 'human') {
        this._drawHuman(ctx, item.data, item.p);
      } else if (item.kind === 'particle') {
        this._drawParticle(ctx, item.data, item.p);
      }
    }

    // 5. Speed lines when rolling fast or boosting
    if (state.ph !== 'idle' && focus.al && (focus.vz > 18 || focus.tr > 0.2)) {
      this._drawSpeedLines(ctx, W, H, focus.vz, focus.tr);
    }

    // 6. Floating Arcade Callouts (BLOCK!, BOUNCE!, BUMP!)
    for (const pop of this.popups) {
      const p = this._project(pop.x, pop.z, pop.y, cam);
      if (!p) continue;
      const alpha = clamp(pop.life / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${Math.round(22 * pop.scale)}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeText(pop.text, p.sx, p.sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, p.sx, p.sy);
      ctx.restore();
    }

    // 7. Offscreen Rival Indicator arrow if rival is ahead or behind view
    if (state.ph === 'playing' && state.p.length === 2) {
      const rival = state.p[1 - focusSlot];
      if (rival && rival.al) {
        const dz = rival.z - focus.z;
        if (dz < -4.2) {
          this._drawEdgeRivalBadge(ctx, W, H, rival, dz, false);
        }
      }
    }

    // 8. Touch Swipe Ribbon Trail
    this._drawSwipeTrail(ctx);

    ctx.restore();
  }

  _drawSkyAndBackdrop(ctx, W, H, cam) {
    const horizonY = H * 0.22;

    // Bright British spring sky
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 18);
    skyGrad.addColorStop(0, '#2998d5');
    skyGrad.addColorStop(0.65, '#7dd3fc');
    skyGrad.addColorStop(1, '#dcfce7');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, horizonY + 20);

    // Sun glow
    ctx.fillStyle = 'rgba(254, 249, 195, 0.7)';
    ctx.beginPath();
    ctx.arc(W * 0.82, horizonY * 0.38, 28, 0, Math.PI * 2);
    ctx.fill();

    // Fluffy clouds drifting subtly with camera X
    const cloudShift = -cam.x * 26;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    this._drawCloud(ctx, W * 0.18 + cloudShift, horizonY * 0.34, 30);
    this._drawCloud(ctx, W * 0.56 + cloudShift * 0.7, horizonY * 0.26, 24);
    this._drawCloud(ctx, W * 0.88 + cloudShift * 0.5, horizonY * 0.55, 22);

    // Distant rolling Gloucestershire hills
    ctx.fillStyle = '#65a30d';
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 12);
    ctx.quadraticCurveTo(W * 0.25 + cloudShift * 0.4, horizonY - 26, W * 0.52 + cloudShift * 0.4, horizonY + 2);
    ctx.quadraticCurveTo(W * 0.78 + cloudShift * 0.4, horizonY - 22, W, horizonY + 6);
    ctx.lineTo(W, horizonY + 24);
    ctx.lineTo(0, horizonY + 24);
    ctx.closePath();
    ctx.fill();

    // Base grass fill below horizon
    ctx.fillStyle = '#2e8b3c';
    ctx.fillRect(0, horizonY, W, H - horizonY);
  }

  _drawCloud(ctx, cx, cy, r) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.85, cy + r * 0.1, r * 0.75, 0, Math.PI * 2);
    ctx.arc(cx - r * 0.8, cy + r * 0.15, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawSlopeSurface(ctx, W, H, cam, focusZ) {
    const startBand = Math.floor((cam.z + 1) / 3);
    const numBands = 38;

    for (let b = numBands; b >= 0; b--) {
      const zNear = (startBand + b) * 3;
      const zFar = zNear + 3.05;
      const pNearL = this._project(-1.05, zNear, 0, cam);
      const pNearR = this._project(1.05, zNear, 0, cam);
      const pFarL = this._project(-1.05, zFar, 0, cam);
      const pFarR = this._project(1.05, zFar, 0, cam);
      if (!pNearL || !pFarL) continue;

      const isAlt = (startBand + b) % 2 === 0;

      // Outer spectator grass field (full screen width)
      ctx.fillStyle = isAlt ? '#2f8f3f' : '#267d36';
      ctx.fillRect(0, pFarL.groundY, W, Math.max(1, pNearL.groundY - pFarL.groundY + 1));

      // Main Cooper's Hill competition slope
      ctx.fillStyle = isAlt ? '#57c24c' : '#49b141';
      ctx.beginPath();
      ctx.moveTo(pFarL.sx, pFarL.groundY);
      ctx.lineTo(pFarR.sx, pFarR.groundY);
      ctx.lineTo(pNearR.sx, pNearR.groundY);
      ctx.lineTo(pNearL.sx, pNearL.groundY);
      ctx.closePath();
      ctx.fill();

      // Subtle worn dirt/grass center track texture
      const cFarL = lerp(pFarL.sx, pFarR.sx, 0.36);
      const cFarR = lerp(pFarL.sx, pFarR.sx, 0.64);
      const cNearL = lerp(pNearL.sx, pNearR.sx, 0.36);
      const cNearR = lerp(pNearL.sx, pNearR.sx, 0.64);
      ctx.fillStyle = isAlt ? 'rgba(134, 239, 172, 0.16)' : 'rgba(21, 128, 61, 0.11)';
      ctx.beginPath();
      ctx.moveTo(cFarL, pFarL.groundY);
      ctx.lineTo(cFarR, pFarR.groundY);
      ctx.lineTo(cNearR, pNearR.groundY);
      ctx.lineTo(cNearL, pNearL.groundY);
      ctx.closePath();
      ctx.fill();

      // White wooden spectator fences along both edges of the hill
      const postHNear = pNearL.scale * 0.42;
      const postHFar = pFarL.scale * 0.42;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = clamp(pNearL.scale * 0.045, 1.2, 4.5);

      // Left rail
      ctx.beginPath();
      ctx.moveTo(pFarL.sx, pFarL.groundY - postHFar * 0.78);
      ctx.lineTo(pNearL.sx, pNearL.groundY - postHNear * 0.78);
      ctx.stroke();
      // Right rail
      ctx.beginPath();
      ctx.moveTo(pFarR.sx, pFarR.groundY - postHFar * 0.78);
      ctx.lineTo(pNearR.sx, pNearR.groundY - postHNear * 0.78);
      ctx.stroke();

      // Fence posts every other band
      if (isAlt) {
        const postW = clamp(pNearL.scale * 0.055, 1.5, 5);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(pNearL.sx - postW * 0.5, pNearL.groundY - postHNear, postW, postHNear);
        ctx.fillRect(pNearR.sx - postW * 0.5, pNearR.groundY - postHNear, postW, postHNear);

        // Colorful cheering village spectators outside fences
        if (pNearL.relZ < 65) {
          this._drawSidelineCrowd(ctx, pNearL.sx, pNearL.groundY, -1, pNearL.scale, startBand + b);
          this._drawSidelineCrowd(ctx, pNearR.sx, pNearR.groundY, 1, pNearR.scale, startBand + b + 7);
        }
      }

      // 50m Distance Milestone Bunting Banners!
      const bandZ = (startBand + b) * 3;
      const milestone = Math.floor(bandZ / 50) * 50;
      if (milestone > 0 && Math.abs(bandZ - milestone) < 1.6) {
        this._drawDistanceBanner(ctx, pNearL, pNearR, `${milestone}m`);
      }
    }

    // Start line checkerboard at z = 0
    if (focusZ < 14) {
      const pL = this._project(-1.02, 0.5, 0, cam);
      const pR = this._project(1.02, 0.5, 0, cam);
      if (pL && pR) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = clamp(pL.scale * 0.14, 2, 10);
        ctx.setLineDash([12, 12]);
        ctx.beginPath();
        ctx.moveTo(pL.sx, pL.groundY);
        ctx.lineTo(pR.sx, pR.groundY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  _drawSidelineCrowd(ctx, edgeX, edgeY, side, scale, seed) {
    const r = clamp(scale * 0.12, 2, 9);
    const colors = ['#ef4444', '#f59e0b', '#3b82f6', '#ec4899', '#a855f7', '#ffffff'];
    for (let i = 0; i < 2; i++) {
      const ox = edgeX + side * (scale * (0.28 + i * 0.24));
      const bob = Math.sin(performance.now() * 0.008 + seed + i * 2) * (r * 0.35);
      // Body
      ctx.fillStyle = colors[(seed + i * 3) % colors.length];
      ctx.beginPath();
      ctx.arc(ox, edgeY - r * 1.1 + bob, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      // Head
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(ox, edgeY - r * 2.3 + bob, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawDistanceBanner(ctx, pL, pR, label) {
    const h = pL.scale * 1.35;
    if (h < 10) return;

    // Wooden poles
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = clamp(pL.scale * 0.06, 2, 6);
    ctx.beginPath();
    ctx.moveTo(pL.sx, pL.groundY);
    ctx.lineTo(pL.sx, pL.groundY - h);
    ctx.moveTo(pR.sx, pR.groundY);
    ctx.lineTo(pR.sx, pR.groundY - h);
    ctx.stroke();

    // Bunting string with triangles
    const yTop = pL.groundY - h * 0.92;
    const span = pR.sx - pL.sx;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pL.sx, yTop);
    ctx.quadraticCurveTo((pL.sx + pR.sx) * 0.5, yTop + h * 0.15, pR.sx, yTop);
    ctx.stroke();

    const flags = 9;
    for (let i = 0; i < flags; i++) {
      const t = (i + 0.5) / flags;
      const fx = lerp(pL.sx, pR.sx, t);
      const sag = Math.sin(t * Math.PI) * h * 0.08;
      const fw = (span / flags) * 0.42;
      const fh = h * 0.16;
      ctx.fillStyle = BUNTING_COLORS[i % BUNTING_COLORS.length];
      ctx.beginPath();
      ctx.moveTo(fx - fw, yTop + sag);
      ctx.lineTo(fx + fw, yTop + sag);
      ctx.lineTo(fx, yTop + sag + fh);
      ctx.closePath();
      ctx.fill();
    }

    // Center Distance Badge
    const cx = (pL.sx + pR.sx) * 0.5;
    const badgeH = clamp(h * 0.24, 12, 26);
    const badgeW = badgeH * 2.5;
    ctx.fillStyle = '#14532d';
    ctx.beginPath();
    ctx.roundRect(cx - badgeW * 0.5, yTop - badgeH * 0.45, badgeW, badgeH, 6);
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.font = `900 ${Math.round(badgeH * 0.62)}px -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, yTop + badgeH * 0.05);
  }

  _drawMudPuddle(ctx, p, variant) {
    const rx = p.scale * 0.58;
    const ry = p.scale * 0.22;
    if (rx < 2) return;

    ctx.save();
    ctx.translate(p.sx, p.groundY);
    // Outer wet mud rim
    ctx.fillStyle = '#5c3a21';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Inner glossy puddle
    ctx.fillStyle = '#7c4d2b';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.1, -ry * 0.08, rx * 0.78, ry * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Gloss shine
    ctx.fillStyle = 'rgba(255, 245, 225, 0.28)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.24, -ry * 0.22, rx * 0.32, ry * 0.22, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Mud bubble
    if (variant % 2 === 0 && rx > 12) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(rx * 0.25, ry * 0.05, Math.max(2, rx * 0.09), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawObstacle(ctx, o, p) {
    const type = o[1];
    const hitFlash = o[5];
    const s = p.scale;
    if (s < 3) return;

    ctx.save();
    ctx.translate(p.sx, p.groundY);
    if (hitFlash) {
      ctx.scale(1.12, 0.9);
    }

    // Contact shadow
    ctx.fillStyle = 'rgba(15, 45, 22, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, s * 0.03, s * 0.42, s * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();

    if (type === 'rock') {
      // Faceted mossy Cooper's Hill boulder
      const w = s * 0.44;
      const h = s * 0.48;
      ctx.fillStyle = hitFlash ? '#cbd5e1' : '#64748b';
      ctx.beginPath();
      ctx.moveTo(-w, 0);
      ctx.lineTo(-w * 0.78, -h * 0.72);
      ctx.lineTo(-w * 0.12, -h);
      ctx.lineTo(w * 0.65, -h * 0.78);
      ctx.lineTo(w, 0);
      ctx.closePath();
      ctx.fill();

      // Sunlit top facet
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(-w * 0.72, -h * 0.68);
      ctx.lineTo(-w * 0.12, -h);
      ctx.lineTo(w * 0.56, -h * 0.75);
      ctx.lineTo(0, -h * 0.38);
      ctx.closePath();
      ctx.fill();

      // Moss patch
      ctx.fillStyle = '#4d7c0f';
      ctx.beginPath();
      ctx.ellipse(-w * 0.26, -h * 0.68, w * 0.26, h * 0.14, -0.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'stump') {
      // Cut oak tree stump
      const w = s * 0.34;
      const h = s * 0.42;
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.moveTo(-w * 1.15, 0);
      ctx.lineTo(-w * 0.85, -h);
      ctx.lineTo(w * 0.85, -h);
      ctx.lineTo(w * 1.15, 0);
      ctx.closePath();
      ctx.fill();

      // Bark lines
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = Math.max(1, s * 0.03);
      ctx.beginPath();
      ctx.moveTo(-w * 0.35, -h * 0.85);
      ctx.lineTo(-w * 0.42, -h * 0.1);
      ctx.moveTo(w * 0.3, -h * 0.85);
      ctx.lineTo(w * 0.38, -h * 0.1);
      ctx.stroke();

      // Cut wood top with rings
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(0, -h, w * 0.86, h * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, -h, w * 0.44, h * 0.13, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (type === 'hay') {
      // Round golden bouncy hay bale!
      const r = s * 0.38;
      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      ctx.roundRect(-r * 1.15, -r * 1.45, r * 2.3, r * 1.45, r * 0.52);
      ctx.fill();
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = Math.max(1.2, s * 0.03);
      ctx.stroke();

      // Highlight straw top
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.ellipse(0, -r * 1.15, r * 0.85, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Red binding twine straps
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = Math.max(1.5, s * 0.045);
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 1.44);
      ctx.lineTo(-r * 0.55, 0);
      ctx.moveTo(r * 0.55, -r * 1.44);
      ctx.lineTo(r * 0.55, 0);
      ctx.stroke();
    } else if (type === 'bump') {
      // Springy grassy earth mound / ramp
      const w = s * 0.5;
      const h = s * 0.34;
      const grad = ctx.createLinearGradient(0, -h, 0, 0);
      grad.addColorStop(0, '#a3e635');
      grad.addColorStop(1, '#15803d');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-w, 0);
      ctx.quadraticCurveTo(0, -h * 1.8, w, 0);
      ctx.closePath();
      ctx.fill();

      // Upward yellow chevron indicating bounce!
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = Math.max(1.5, s * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-w * 0.28, -h * 0.35);
      ctx.lineTo(0, -h * 0.75);
      ctx.lineTo(w * 0.28, -h * 0.35);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawCheese(ctx, pl, p, isFocus) {
    const s = p.scale;
    const r = s * 0.34;
    if (r < 2) return;

    // Ground shadow shrinks & fades when airborne!
    const shadowScale = clamp(1 - pl.y * 0.16, 0.35, 1);
    ctx.save();
    ctx.fillStyle = `rgba(12, 42, 20, ${0.42 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(p.sx, p.groundY + r * 0.08, r * 1.05 * shadowScale, r * 0.34 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cheese wheel center at airborne height
    const cy = p.sy - r * 0.92;
    ctx.translate(p.sx, cy);
    ctx.rotate(pl.tl);

    const isRed = pl.s === 0;
    const ribbonColor = isRed ? '#ef4444' : '#2563eb';
    const ribbonLight = isRed ? '#fca5a5' : '#93c5fd';

    // 3D Cheese cylindrical thickness (side rind)
    ctx.fillStyle = pl.md ? '#784824' : '#b45309';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.12, r * 0.92, r * 0.98, 0, 0, Math.PI * 2);
    ctx.fill();

    // Main golden Double Gloucester wheel body
    const wheelGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r * 1.05);
    if (pl.md) {
      wheelGrad.addColorStop(0, '#d97706');
      wheelGrad.addColorStop(1, '#78350f');
    } else if (isRed) {
      wheelGrad.addColorStop(0, '#fef08a');
      wheelGrad.addColorStop(0.55, '#f59e0b');
      wheelGrad.addColorStop(1, '#d97706');
    } else {
      wheelGrad.addColorStop(0, '#fef9c3');
      wheelGrad.addColorStop(0.55, '#facc15');
      wheelGrad.addColorStop(1, '#ca8a04');
    }
    ctx.fillStyle = wheelGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.88, r * 0.98, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rolling texture stripes (convey rapid forward tumble!)
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.88, r * 0.98, 0, 0, Math.PI * 2);
    ctx.clip();

    const stripeOffset = ((pl.sp % (Math.PI * 2)) / (Math.PI * 2)) * r * 2.2;
    ctx.fillStyle = 'rgba(180, 83, 9, 0.24)';
    for (let i = -1; i <= 2; i++) {
      const sy = -r * 1.1 + ((stripeOffset + i * r * 0.72) % (r * 2.2));
      ctx.fillRect(-r, sy, r * 2, r * 0.18);
    }

    // Center competition ribbon wrapped around rolling axis!
    ctx.fillStyle = ribbonColor;
    ctx.fillRect(-r * 0.26, -r, r * 0.52, r * 2);
    ctx.fillStyle = ribbonLight;
    ctx.fillRect(-r * 0.08, -r, r * 0.16, r * 2);

    // Specular glossy highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.42, r * 0.22, r * 0.38, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crisp rim outline
    ctx.strokeStyle = pl.al ? '#fffbeb' : '#94a3b8';
    ctx.lineWidth = Math.max(1.5, r * 0.07);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.88, r * 0.98, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Dizzy stars if stunned by rock/stump
    if (pl.st) {
      const t = performance.now() * 0.012;
      ctx.fillStyle = '#fef08a';
      for (let i = 0; i < 3; i++) {
        const a = t + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.9, -r * 1.2 + Math.sin(a) * r * 0.24, Math.max(2, r * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating name/marker above rival cheese
    if (!isFocus && pl.al) {
      ctx.rotate(-pl.tl);
      const pillY = -r * 1.55;
      ctx.fillStyle = ribbonColor;
      ctx.beginPath();
      ctx.roundRect(-28, pillY - 10, 56, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '900 10.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pl.s === 0 ? '1P' : '2P', 0, pillY - 1);
    }

    ctx.restore();
  }

  _drawHuman(ctx, h, p) {
    const s = p.scale;
    const hSize = s * 0.68;
    if (hSize < 6) return;

    const style = h.c || { shirt: '#e63946', shorts: '#1d3557', skin: '#f5cba7', hair: '#3b2414' };

    ctx.save();
    // Shadow
    const sh = clamp(1 - h.y * 0.12, 0.28, 1);
    ctx.fillStyle = `rgba(12, 42, 20, ${0.38 * sh})`;
    ctx.beginPath();
    ctx.ellipse(p.sx, p.groundY + hSize * 0.04, hSize * 0.34 * sh, hSize * 0.11 * sh, 0, 0, Math.PI * 2);
    ctx.fill();

    // Translate to character center
    ctx.translate(p.sx, p.sy - hSize * 0.56);

    if (h.s === 'tumbled') {
      ctx.rotate(h.r);
    } else if (h.s === 'mudded') {
      ctx.rotate(Math.sin(h.r) * 0.65);
    }

    const stride = Math.sin(h.ph);
    const armSwing = Math.cos(h.ph);

    // Legs (pumping furiously downhill!)
    ctx.strokeStyle = style.shorts;
    ctx.lineWidth = Math.max(2, hSize * 0.13);
    ctx.lineCap = 'round';
    // Left leg
    ctx.beginPath();
    ctx.moveTo(-hSize * 0.1, hSize * 0.12);
    ctx.lineTo(-hSize * 0.18, hSize * (0.48 + stride * 0.12));
    ctx.stroke();
    // Right leg
    ctx.beginPath();
    ctx.moveTo(hSize * 0.1, hSize * 0.12);
    ctx.lineTo(hSize * 0.18, hSize * (0.48 - stride * 0.12));
    ctx.stroke();

    // Torso (colorful runner jersey)
    ctx.fillStyle = h.s === 'mudded' ? '#784824' : style.shirt;
    ctx.beginPath();
    ctx.roundRect(-hSize * 0.22, -hSize * 0.22, hSize * 0.44, hSize * 0.38, hSize * 0.12);
    ctx.fill();

    // Arms reaching desperately forward/flailing
    ctx.strokeStyle = style.skin;
    ctx.lineWidth = Math.max(2, hSize * 0.1);
    const flail = h.s === 'tumbled' ? -0.35 : h.s === 'celebrating' ? -0.42 : armSwing * 0.18;
    ctx.beginPath();
    ctx.moveTo(-hSize * 0.22, -hSize * 0.14);
    ctx.lineTo(-hSize * 0.44, -hSize * 0.1 + flail * hSize);
    ctx.moveTo(hSize * 0.22, -hSize * 0.14);
    ctx.lineTo(hSize * 0.44, -hSize * 0.1 - flail * hSize);
    ctx.stroke();

    // Head
    ctx.fillStyle = style.skin;
    ctx.beginPath();
    ctx.arc(0, -hSize * 0.38, hSize * 0.19, 0, Math.PI * 2);
    ctx.fill();

    // Hair / headband / cap
    ctx.fillStyle = style.hair;
    ctx.beginPath();
    ctx.arc(0, -hSize * 0.42, hSize * 0.19, Math.PI, Math.PI * 2);
    ctx.fill();

    if (style.hat === 'headband') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(-hSize * 0.19, -hSize * 0.44, hSize * 0.38, hSize * 0.06);
    } else if (style.hat === 'cap') {
      ctx.fillStyle = style.shirt;
      ctx.beginPath();
      ctx.arc(0, -hSize * 0.44, hSize * 0.2, Math.PI, Math.PI * 2);
      ctx.fill();
    }

    // Comic exclamation when launched/tumbled!
    if (h.s === 'tumbled') {
      ctx.rotate(-h.r);
      ctx.fillStyle = '#ef4444';
      ctx.font = `900 ${Math.round(clamp(hSize * 0.35, 11, 22))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('!!', 0, -hSize * 0.74);
    }

    ctx.restore();
  }

  _drawParticle(ctx, pt, p) {
    const alpha = clamp(pt.life / pt.maxLife, 0, 1);
    const sz = clamp(pt.size * (p.scale / 80), 1.5, 9);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, sz, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawSpeedLines(ctx, W, H, vz, trim) {
    const intensity = clamp((vz - 17) / 8 + (trim > 0 ? 0.35 : 0), 0, 0.85);
    if (intensity <= 0.05) return;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.28 * intensity})`;
    ctx.lineWidth = 2;
    const t = Math.floor(performance.now() / 45);
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? 0 : 1;
      const hash = Math.sin(t * 12.3 + i * 47.1);
      const sx = side === 0 ? 10 + Math.abs(hash) * 42 : W - 10 - Math.abs(hash) * 42;
      const sy = H * 0.25 + ((i * 97 + t * 23) % (H * 0.65));
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (side === 0 ? -12 : 12), sy + 52);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawEdgeRivalBadge(ctx, W, H, rival, dz) {
    const sx = clamp(W * (0.5 + rival.x * 0.36), 54, W - 54);
    const sy = H - 68;
    const color = rival.s === 0 ? '#ef4444' : '#2563eb';
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(sx - 44, sy - 14, 88, 28, 14);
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
  }

  _drawSwipeTrail(ctx) {
    if (this.swipeTrail.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < this.swipeTrail.length; i++) {
      const a = this.swipeTrail[i - 1];
      const b = this.swipeTrail[i];
      const alpha = (b.life / b.maxLife) * 0.45;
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
