/**
 * Authoritative 2-Player Cooper's Hill Newtonian Physics Engine
 *
 * World coordinates:
 * - x: normalized lateral position across hill width [-1.0, 1.0] (1.0 = WORLD_HALF_WIDTH meters)
 * - z: downhill distance along slope in meters (0 -> infinity)
 * - y: height perpendicular/above hill surface in meters (0 = rolling on grass)
 */

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const WORLD_HALF_WIDTH = 4.6; // 9.2m total slope width
export const HILL_HALF_WIDTH = 1.0;

// Authentic compact Double Gloucester cheese wheel (~40% of previous giant size)
export const CHEESE_RADIUS_M = 0.29;
export const CHEESE_RADIUS_X = CHEESE_RADIUS_M / WORLD_HALF_WIDTH; // ~0.063
export const CHEESE_RADIUS_Z = 0.34;

// Human physical collision footprint (~0.96m shoulder-to-shoulder diameter so they NEVER overlap)
export const HUMAN_RADIUS_M = 0.48;
export const HUMAN_RADIUS_X = HUMAN_RADIUS_M / WORLD_HALF_WIDTH; // ~0.104
export const HUMAN_RADIUS_Z = 0.50;

// Steep Cooper's Hill Newtonian slope constants
const GRAVITY_SLOPE = 17.5;      // exhilarating steep-hill gravitational acceleration (m/s^2)
const BASE_SLOPE_SIN = 0.43;     // ~25.5 deg steep Cooper's Hill slope
const BASE_SLOPE_COS = 0.903;
const ROLLING_MU_GRASS = 0.038;  // low rolling resistance on steep grass
const ROLLING_MU_MUD = 0.46;     // heavy viscous drag in mud puddles
const AIR_DRAG_COEFF = 0.0102;   // quadratic drag -> natural terminal speed ~26-29 m/s
const AIR_GRAVITY_Y = 23.5;      // crisp vertical gravity for launches/bounces

// Fixed immovable obstacle definitions
export const OBSTACLE_DEFS = {
  rock: {
    type: 'rock',
    category: 'hard',
    rx: 0.78 / WORLD_HALF_WIDTH,
    rz: 0.82,
    height: 1.0,
    weight: 30,
  },
  stump: {
    type: 'stump',
    category: 'hard',
    rx: 0.66 / WORLD_HALF_WIDTH,
    rz: 0.72,
    height: 0.95,
    weight: 26,
  },
  hay: {
    type: 'hay',
    category: 'bounce',
    rx: 0.80 / WORLD_HALF_WIDTH,
    rz: 0.84,
    height: 1.05,
    weight: 22,
  },
  bump: {
    type: 'bump',
    category: 'bounce',
    rx: 0.92 / WORLD_HALF_WIDTH,
    rz: 0.96,
    height: 0.62,
    weight: 14,
  },
  mud: {
    type: 'mud',
    category: 'mud',
    rx: 1.08 / WORLD_HALF_WIDTH,
    rz: 1.35,
    height: 0.08,
    weight: 20,
  },
};

const OBSTACLE_LIST = Object.values(OBSTACLE_DEFS);
const TOTAL_WEIGHT = OBSTACLE_LIST.reduce((s, o) => s + o.weight, 0);

const HUMAN_STYLES = [
  { shirt: '#e63946', shorts: '#1d3557', skin: '#f5cba7', hair: '#4a2c11', hat: 'none' },
  { shirt: '#f4a261', shorts: '#264653', skin: '#f0b27a', hair: '#2c1810', hat: 'headband' },
  { shirt: '#2a9d8f', shorts: '#2b2d42', skin: '#fad7a0', hair: '#8d5524', hat: 'cap' },
  { shirt: '#8338ec', shorts: '#1f2937', skin: '#f5cba7', hair: '#d4a373', hat: 'none' },
  { shirt: '#ffbe0b', shorts: '#1d3557', skin: '#e0ac69', hair: '#1a1a1a', hat: 'headband' },
  { shirt: '#ff006e', shorts: '#334155', skin: '#fad7a0', hair: '#6b3e26', hat: 'cap' },
  { shirt: '#3a86ff', shorts: '#1e293b', skin: '#f5cba7', hair: '#3b2414', hat: 'none' },
];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// Local slope steepness modulated gently by hill undulation + slight progression down the mountain
function localSlopeSin(z) {
  const undulSlope = -Math.cos(z * 0.042) * 0.048; // steeper going down crests, flatter in troughs
  const deepSlopeBonus = clamp(z / 1200, 0, 1) * 0.14;
  return clamp(BASE_SLOPE_SIN + undulSlope + deepSlopeBonus, 0.30, 0.62);
}

function pickObstacleType(rng) {
  let r = rng() * TOTAL_WEIGHT;
  for (const def of OBSTACLE_LIST) {
    r -= def.weight;
    if (r <= 0) return def;
  }
  return OBSTACLE_DEFS.rock;
}

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class CheeseMatch {
  constructor(playersInfo) {
    this.seed = Math.floor(Math.random() * 0xffffffff);
    this.rng = createRng(this.seed);

    this.phase = 'countdown'; // countdown | playing | last_spurt | finished
    this.countdownTimer = 3.0;
    this.elapsed = 0;
    this.lastSpurtTime = 0;
    this.winnerSlot = null;
    this.loserSlot = null;

    this.nextObstacleId = 1;
    this.generatedUntilZ = 22;
    this.obstacles = [];
    this.events = [];

    this.players = [0, 1].map((slot) => {
      const info = playersInfo[slot] || {};
      return {
        slot,
        name: info.name || (slot === 0 ? 'レッドチーズ' : 'ブルーチーズ'),
        x: slot === 0 ? -0.32 : 0.32,
        vx: 0,           // normalized lateral velocity (units/s; * WORLD_HALF_WIDTH = m/s)
        z: 0,            // meters rolled downhill
        vz: 3.2,         // starts near rest & accelerates naturally under slope gravity!
        y: 0,
        vy: 0,
        spin: 0,
        tilt: 0,
        // Finger X-target tracking + subtle speed trim
        targetX: null,
        speedTrim: 0,    // -1 (slight brake) .. 0 .. +1 (slight boost)
        speedTrimTimer: 0,
        stunTimer: 0,
        mudTimer: 0,
        bumpCooldown: 0,
        alive: true,
        caughtAtZ: 0,
        caughtByHuman: null,
        blocks: 0,
        bumps: 0,
        obstacleDodges: new Map(),
      };
    });

    // Spawn 7 chasing humans in a clean staggered non-overlapping formation behind the start line
    // (clearly visible in the pulled-back uphill chase camera!)
    const spawnLayout = [
      { x: -0.68, z: -3.6 },
      { x: -0.22, z: -4.2 },
      { x: 0.24, z: -3.9 },
      { x: 0.68, z: -4.5 },
      { x: -0.46, z: -6.4 },
      { x: 0.02, z: -6.8 },
      { x: 0.48, z: -6.2 },
    ];

    this.humans = HUMAN_STYLES.map((style, idx) => {
      const sp = spawnLayout[idx];
      return {
        id: idx + 1,
        x: sp.x,
        vx: 0,
        z: sp.z,
        vz: 2.8, // accelerates under gravity right alongside cheeses!
        y: 0,
        vy: 0,
        state: 'chasing', // chasing | tumbled | mudded | celebrating
        stateTimer: 0,
        tumbleRot: 0,
        tumbleSpin: 0,
        stridePhase: idx * 1.15,
        targetSlot: idx % 2,
        // Individual slight spread offset when far behind so they fan out instead of stacking
        formationSpread: ((idx - 3) / 3) * 0.32,
        maxLatAccel: 3.0 + (idx % 3) * 0.45, // physical turning inertia so tight weaves beat them
        stridePower: 1.0 + (idx % 3 === 0 ? 0.07 : idx % 3 === 1 ? 0.02 : -0.04),
        style,
        lastHitObsId: -1,
        lastTumbledBySlot: null,
        dominoCooldown: 0,
      };
    });

    this._generateObstaclesUpTo(180);
  }

  applyInput(slot, msg) {
    const p = this.players[slot];
    if (!p || !p.alive) return;

    // Direct finger X-position tracking (primary iPhone control)
    if (typeof msg.targetX === 'number' && Number.isFinite(msg.targetX)) {
      p.targetX = clamp(msg.targetX, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
    } else if (msg.release === true) {
      p.targetX = null;
    }

    // Optional keyboard/fallback steer nudge
    if (typeof msg.steer === 'number' && Number.isFinite(msg.steer)) {
      const base = p.targetX !== null ? p.targetX : p.x;
      p.targetX = clamp(base + msg.steer * 0.35, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
    }

    // Subtle up/down swipe forward acceleration / deceleration trim ("気持ち程度")
    if (typeof msg.speedTrim === 'number' && Number.isFinite(msg.speedTrim)) {
      p.speedTrim = clamp(msg.speedTrim, -1, 1);
      p.speedTrimTimer = 2.6;
    }
  }

  _emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  _generateObstaclesUpTo(targetZ) {
    while (this.generatedUntilZ < targetZ) {
      const progress = clamp(this.generatedUntilZ / 650, 0, 1);
      const minGap = 9.2 - progress * 3.5;
      const maxGap = 14.5 - progress * 4.8;
      const gap = minGap + this.rng() * (maxGap - minGap);
      this.generatedUntilZ += gap;

      const z = this.generatedUntilZ;
      let count = 1;
      const roll = this.rng();
      if (roll < 0.38 + progress * 0.24) count = 2;
      else if (progress > 0.4 && roll > 0.88) count = 3;

      const placedXs = [];
      for (let i = 0; i < count; i++) {
        const def = pickObstacleType(this.rng);
        let x = 0;
        let ok = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          x = (this.rng() * 2 - 1) * (HILL_HALF_WIDTH - def.rx - 0.06);
          if (placedXs.every((px) => Math.abs(px - x) > 0.46)) {
            ok = true;
            break;
          }
        }
        if (!ok) continue;
        placedXs.push(x);

        this.obstacles.push({
          id: this.nextObstacleId++,
          type: def.type,
          category: def.category,
          x,
          z: z + (this.rng() - 0.5) * 1.4,
          rx: def.rx,
          rz: def.rz,
          height: def.height,
          variant: Math.floor(this.rng() * 3),
          hitFlash: 0,
        });
      }
    }
  }

  step() {
    this.events = [];

    if (this.phase === 'finished') {
      return this.getSnapshot();
    }

    if (this.phase === 'countdown') {
      const prevSec = Math.ceil(this.countdownTimer);
      this.countdownTimer -= DT;
      const nextSec = Math.ceil(this.countdownTimer);
      if (nextSec !== prevSec && nextSec > 0) {
        this._emit('countdown', { count: nextSec });
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'playing';
        this._emit('go', {});
      }
      return this.getSnapshot();
    }

    this.elapsed += DT;
    if (this.phase === 'last_spurt') {
      this.lastSpurtTime += DT;
    }

    const leadZ = Math.max(this.players[0].z, this.players[1].z);
    const minAliveZ = Math.min(
      ...this.players.filter((p) => p.alive).map((p) => p.z),
      leadZ
    );

    this._generateObstaclesUpTo(leadZ + 170);
    const pruneZ = minAliveZ - 42;
    if (this.obstacles.length > 0 && this.obstacles[0].z < pruneZ) {
      this.obstacles = this.obstacles.filter((o) => o.z >= pruneZ);
    }

    for (const obs of this.obstacles) {
      if (obs.hitFlash > 0) obs.hitFlash = Math.max(0, obs.hitFlash - DT);
    }

    // 1. Update Cheeses using Newtonian Inclined-Plane Physics
    for (const p of this.players) {
      if (!p.alive) continue;

      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - DT);
      if (p.mudTimer > 0) p.mudTimer = Math.max(0, p.mudTimer - DT);
      if (p.bumpCooldown > 0) p.bumpCooldown = Math.max(0, p.bumpCooldown - DT);

      if (p.speedTrimTimer > 0) {
        p.speedTrimTimer = Math.max(0, p.speedTrimTimer - DT);
        if (p.speedTrimTimer === 0) p.speedTrim = 0;
      }

      const airborne = p.y > 0.08;
      const sinTheta = localSlopeSin(p.z);

      // --- Forward Acceleration: Gravity - Rolling Resistance - Quadratic Air Drag + Subtle Trim ---
      const gravityAccel = GRAVITY_SLOPE * sinTheta; // ~6.5 -> 9.4 m/s^2 downhill!
      const mu = airborne ? 0.0 : (p.mudTimer > 0 ? ROLLING_MU_MUD : ROLLING_MU_GRASS);
      const frictionAccel = mu * GRAVITY_SLOPE * BASE_SLOPE_COS;
      const dragAccel = AIR_DRAG_COEFF * p.vz * Math.abs(p.vz);
      // Slight aerodynamic/weight-shift trim from up/down swipe ("気持ち程度")
      const trimAccel = airborne ? 0 : (p.speedTrim > 0 ? p.speedTrim * 1.65 : p.speedTrim * 2.15);

      // Carving sharply sideways slightly scrubs a tiny fraction of downhill energy (real physics!)
      const carveDrag = airborne ? 0 : Math.abs(p.vx) * 0.25;

      let az = gravityAccel - frictionAccel - dragAccel + trimAccel - carveDrag;
      p.vz = Math.max(1.5, p.vz + az * DT);

      // --- Lateral Physics: High-Response Finger-X Target Spring-Damper Acceleration ---
      const gripScale = p.stunTimer > 0 ? 0.35 : airborne ? 0.32 : p.mudTimer > 0 ? 0.62 : 1.0;
      let ax = 0;
      if (p.targetX !== null) {
        const err = p.targetX - p.x;
        // Critically-damped high-grip physical acceleration toward finger's X position!
        const kp = 66.0 * gripScale;
        const kd = 13.0 * gripScale;
        ax = clamp(err * kp - p.vx * kd, -42.0 * gripScale, 42.0 * gripScale);
      } else {
        // Released finger: natural grass lateral rolling damping (preserves momentum & settles smoothly)
        const latFriction = airborne ? 0.8 : (p.mudTimer > 0 ? 6.5 : 4.2);
        ax = -p.vx * latFriction;
      }

      p.vx = clamp(p.vx + ax * DT, -5.8, 5.8);
      p.x += p.vx * DT;

      // Hill edge wooden fences: physical elastic bounce back inside slope
      const maxX = HILL_HALF_WIDTH - CHEESE_RADIUS_X;
      if (p.x < -maxX) {
        p.x = -maxX;
        p.vx = Math.abs(p.vx) * 0.58 + 0.35;
      } else if (p.x > maxX) {
        p.x = maxX;
        p.vx = -Math.abs(p.vx) * 0.58 - 0.35;
      }

      // Advance downhill & compute true angular rolling spin (omega = v / r)
      p.z += p.vz * DT;
      p.spin += (p.vz / CHEESE_RADIUS_M) * DT * 0.52;
      p.tilt += (clamp(p.vx * 0.18, -0.45, 0.45) - p.tilt) * 0.28;

      // Vertical projectile motion under real gravity + bounce restitution
      if (p.y > 0 || p.vy !== 0) {
        p.vy -= AIR_GRAVITY_Y * DT;
        p.y += p.vy * DT;
        if (p.y <= 0) {
          p.y = 0;
          if (Math.abs(p.vy) > 2.6) {
            p.vy = -p.vy * 0.34; // elastic cheese wheel bounce on turf!
          } else {
            p.vy = 0;
          }
        }
      }

      this._handleCheeseObstacles(p);
    }

    // 2. Elastic Cheese-vs-Cheese Momentum Collision
    this._handleCheeseVsCheese();

    // 3. Update Chasing Humans (Newtonian pursuit + fixed obstacles)
    this._updateHumans();

    // 4. Human-vs-Human Collision Separation & Domino Chain Knockdowns!
    this._resolveHumanCollisions();

    // 5. Check Captures
    this._checkCaptures();

    return this.getSnapshot();
  }

  _handleCheeseObstacles(p) {
    for (const obs of this.obstacles) {
      const dz = obs.z - p.z;
      // Track tight last-second weaves around obstacles for Lure Block credit
      if (dz < 0 && dz > -1.4) {
        const dx = Math.abs(p.x - obs.x);
        if (dx > obs.rx + CHEESE_RADIUS_X * 0.5 && dx < obs.rx + 0.38) {
          if (!p.obstacleDodges.has(obs.id)) {
            p.obstacleDodges.set(obs.id, this.elapsed);
          }
        }
      }

      if (Math.abs(dz) > obs.rz + CHEESE_RADIUS_Z) continue;
      const dx = p.x - obs.x;
      const minDistX = obs.rx + CHEESE_RADIUS_X;
      if (Math.abs(dx) > minDistX) continue;

      if (p.y > obs.height + 0.12) continue;

      obs.hitFlash = 0.25;

      if (obs.category === 'hard') {
        // Real impact reflection: deflect laterally with restitution, scrub forward momentum, brief hop
        const nx = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
        const speedMag = Math.hypot(p.vx * WORLD_HALF_WIDTH, p.vz);
        p.x = clamp(obs.x + nx * (minDistX + 0.025), -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
        p.vx = clamp(nx * (1.55 + speedMag * 0.085), -4.2, 4.2);
        p.vz = Math.max(3.2, p.vz * 0.44);
        p.vy = Math.max(p.vy, 3.8 + speedMag * 0.14);
        p.y = Math.max(p.y, 0.05);
        p.stunTimer = 0.32;
        this._emit('cheese_hit', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
      } else if (obs.category === 'bounce') {
        // Inclined ramp/hay launch: upward velocity scales physically with incoming downhill speed!
        if (p.vy <= 2.0) {
          const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
          const speedRatio = clamp(p.vz / 16, 0.65, 1.35);
          p.vy = (obs.type === 'hay' ? 10.6 : 9.4) * speedRatio;
          p.y = Math.max(p.y, 0.1);
          p.vx = clamp(p.vx + pushDir * 0.9, -3.8, 3.8);
          p.vz = Math.max(6.5, p.vz * 0.88);
          this._emit('cheese_bounce', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
        }
      } else if (obs.category === 'mud') {
        if (p.y <= 0.1) {
          const wasMudded = p.mudTimer > 0.5;
          p.mudTimer = 1.1;
          if (!wasMudded) {
            this._emit('cheese_mud', { slot: p.slot, x: p.x, z: p.z });
          }
        }
      }
    }

    for (const [obsId, t] of p.obstacleDodges) {
      if (this.elapsed - t > 2.8) p.obstacleDodges.delete(obsId);
    }
  }

  _handleCheeseVsCheese() {
    const a = this.players[0];
    const b = this.players[1];
    if (!a.alive || !b.alive) return;
    if (a.bumpCooldown > 0 || b.bumpCooldown > 0) return;

    const dz = Math.abs(a.z - b.z);
    const dx = b.x - a.x;
    const dy = Math.abs(a.y - b.y);
    const minDistX = CHEESE_RADIUS_X * 2.2;

    if (dz < CHEESE_RADIUS_Z * 2.1 && Math.abs(dx) < minDistX && dy < 0.75) {
      const dir = dx === 0 ? 1 : Math.sign(dx);
      const overlap = minDistX - Math.abs(dx);
      a.x = clamp(a.x - dir * overlap * 0.55, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
      b.x = clamp(b.x + dir * overlap * 0.55, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);

      // Conservation of lateral momentum (equal masses, restitution e = 0.88 + playful arcade pop)
      const va = a.vx;
      const vb = b.vx;
      const e = 0.88;
      const rel = (va - vb) * dir;
      const j = Math.max(1.35, rel * (1 + e) * 0.5 + 0.75);

      const aAggressor = Math.abs(va) >= Math.abs(vb);
      a.vx = clamp(va - dir * j, -4.5, 4.5);
      b.vx = clamp(vb + dir * j, -4.5, 4.5);
      a.vy = Math.max(a.vy, 2.5);
      b.vy = Math.max(b.vy, 2.5);
      a.bumpCooldown = 0.3;
      b.bumpCooldown = 0.3;

      if (aAggressor) a.bumps += 1;
      else b.bumps += 1;

      this._emit('cheese_bump', {
        x: (a.x + b.x) * 0.5,
        z: (a.z + b.z) * 0.5,
        aggressor: aAggressor ? 0 : 1,
      });
    }
  }

  _updateHumans() {
    const alivePlayers = this.players.filter((p) => p.alive);
    if (alivePlayers.length === 0) return;

    // Gentle pressure build over match duration + intense acceleration during Last Spurt
    const timeDrive = clamp(this.elapsed / 90, 0, 1) * 1.1;
    const spurtDrive = this.phase === 'last_spurt'
      ? 2.2 + this.lastSpurtTime * 0.42
      : 0;

    for (const h of this.humans) {
      if (h.state === 'celebrating') continue;
      if (h.dominoCooldown > 0) h.dominoCooldown = Math.max(0, h.dominoCooldown - DT);

      // Stride animation frequency scales physically with actual running speed!
      h.stridePhase += DT * (h.state === 'chasing' ? clamp(h.vz * 0.82, 4, 22) : 5);

      // Vertical projectile gravity
      if (h.y > 0 || h.vy !== 0) {
        h.vy -= AIR_GRAVITY_Y * DT;
        h.y += h.vy * DT;
        if (h.y <= 0) {
          h.y = 0;
          if (Math.abs(h.vy) > 3.0) {
            h.vy = -h.vy * 0.32;
          } else {
            h.vy = 0;
          }
        }
      }

      if (h.state === 'tumbled' || h.state === 'mudded') {
        h.stateTimer -= DT;
        h.tumbleRot += h.tumbleSpin * DT;
        // Real tumbling inertia & turf sliding friction
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        h.vx *= h.y > 0.1 ? 0.99 : 0.91;
        h.z += h.vz * DT;
        // Gravity still pulls tumbled humans slightly downhill while ground friction slows them
        h.vz = h.vz * (h.y > 0.1 ? 0.992 : 0.92) + (h.y <= 0.1 ? 0.4 * DT : 0);

        if (h.stateTimer <= 0 && h.y <= 0.05) {
          h.state = 'chasing';
          h.tumbleRot = 0;
          h.tumbleSpin = 0;
          h.lastHitObsId = -1;
          h.lastTumbledBySlot = null;
        }
        continue;
      }

      // Pick nearest alive cheese
      let target = alivePlayers[0];
      if (alivePlayers.length === 2) {
        const d0 = Math.abs(alivePlayers[0].z - h.z) + Math.abs(alivePlayers[0].x - h.x) * 4.2;
        const d1 = Math.abs(alivePlayers[1].z - h.z) + Math.abs(alivePlayers[1].x - h.x) * 4.2;
        target = d0 < d1 ? alivePlayers[0] : alivePlayers[1];
      }
      h.targetSlot = target.slot;

      // --- Newtonian Downhill Sprint Acceleration for Humans ---
      const sinTheta = localSlopeSin(h.z);
      const distBehind = target.z - h.z;

      // On clean unobstructed turf, cheese rolls slightly faster than humans until pressure ramps up;
      // humans stay visibly in pursuit 4-8m behind and rapidly close in whenever cheese hits rocks/mud or enters Last Spurt!
      let sprintThrust = (-0.85 + timeDrive * 1.45 + spurtDrive) * h.stridePower;
      if (distBehind > 7.5) {
        // Sprinting extra hard to stay right in the camera frame behind the cheeses!
        sprintThrust += clamp((distBehind - 7.5) * 0.62, 0, 5.2);
      } else if (distBehind < -0.8) {
        sprintThrust = -7.5;
      }

      const grav = GRAVITY_SLOPE * sinTheta;
      const drag = AIR_DRAG_COEFF * 1.02 * h.vz * Math.abs(h.vz);
      const az = grav + sprintThrust - drag;
      h.vz = clamp(h.vz + az * DT, 2.0, 32.0);
      h.z += h.vz * DT;

      // Lateral pursuit with real turning acceleration limit + formation spread when > 4m away
      const spreadFactor = clamp((distBehind - 2.5) / 5.5, 0, 1);
      const aimX = clamp(target.x + h.formationSpread * spreadFactor, -0.9, 0.9);
      const desiredVx = clamp((aimX - h.x) * 2.8, -1.9, 1.9);
      const dvx = desiredVx - h.vx;
      const maxStep = h.maxLatAccel * DT;
      h.vx += clamp(dvx, -maxStep, maxStep);
      h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);

      this._handleHumanObstacles(h);
    }
  }

  _handleHumanObstacles(h) {
    for (const obs of this.obstacles) {
      if (obs.id === h.lastHitObsId) continue;
      const dz = obs.z - h.z;
      if (Math.abs(dz) > obs.rz + HUMAN_RADIUS_Z) continue;
      const dx = h.x - obs.x;
      if (Math.abs(dx) > obs.rx + HUMAN_RADIUS_X) continue;

      h.lastHitObsId = obs.id;
      obs.hitFlash = 0.3;

      const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
      const impactSpeed = clamp(h.vz / 16, 0.6, 1.4);

      if (obs.category === 'hard') {
        h.state = 'tumbled';
        h.stateTimer = 1.4;
        h.vx = pushDir * (1.45 + this.rng() * 0.85) * impactSpeed;
        h.vz = -2.2 * impactSpeed;
        h.vy = (8.4 + this.rng() * 2.2) * impactSpeed;
        h.y = 0.15;
        h.tumbleSpin = pushDir * (11 + this.rng() * 5);
      } else if (obs.category === 'bounce') {
        h.state = 'tumbled';
        h.stateTimer = 1.5;
        h.vx = pushDir * (1.1 + this.rng() * 0.75);
        h.vz = 1.8 * impactSpeed;
        h.vy = (13.0 + this.rng() * 2.2) * impactSpeed;
        h.y = 0.2;
        h.tumbleSpin = pushDir * (14 + this.rng() * 5);
      } else if (obs.category === 'mud') {
        h.state = 'mudded';
        h.stateTimer = 1.2;
        h.vx *= 0.2;
        h.vz = Math.max(1.8, h.vz * 0.24);
        h.vy = 2.6;
        h.y = 0.05;
        h.tumbleSpin = pushDir * 4.5;
      }

      // Credit player who lured human into obstacle
      let blockerSlot = null;
      for (const p of this.players) {
        if (!p.alive) continue;
        if (p.obstacleDodges.has(obs.id)) {
          blockerSlot = p.slot;
          p.blocks += 1;
          break;
        }
      }
      if (blockerSlot === null) {
        for (const p of this.players) {
          if (!p.alive) continue;
          if (p.z > obs.z && p.z - obs.z < 11.5 && Math.abs(p.x - obs.x) < 0.55) {
            blockerSlot = p.slot;
            p.blocks += 1;
            break;
          }
        }
      }
      h.lastTumbledBySlot = blockerSlot;

      this._emit('human_crash', {
        humanId: h.id,
        kind: obs.type,
        x: h.x,
        z: h.z,
        blockerSlot,
      });
      break;
    }
  }

  /**
   * Pairwise physical circle collision between all humans:
   * 1. Prevents humans from EVER overlapping / clipping through each other.
   * 2. If a tumbling/launched human slams into a running human -> DOMINO chain knockdown!
   */
  _resolveHumanCollisions() {
    const minDist = HUMAN_RADIUS_M * 2.05; // ~0.98m center-to-center separation
    const n = this.humans.length;

    for (let i = 0; i < n; i++) {
      const a = this.humans[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.humans[j];

        // Skip if vertically separated by > 1.3m (one flying high overhead)
        if (Math.abs(a.y - b.y) > 1.35) continue;

        const dxM = (b.x - a.x) * WORLD_HALF_WIDTH;
        const dzM = b.z - a.z;
        const distSq = dxM * dxM + dzM * dzM;

        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dxM / dist;
        const nz = dzM / dist;
        const overlap = minDist - dist;

        // Positional separation (push apart equally so they NEVER overlap visually!)
        const sepX = (nx * overlap * 0.54) / WORLD_HALF_WIDTH;
        const sepZ = nz * overlap * 0.54;

        a.x = clamp(a.x - sepX, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        b.x = clamp(b.x + sepX, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        a.z -= sepZ;
        b.z += sepZ;

        // Relative velocity along collision normal (in m/s)
        const rvx = (b.vx - a.vx) * WORLD_HALF_WIDTH;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;

        if (velAlongNormal < 0) {
          const restitution = 0.55;
          const jImp = (-(1 + restitution) * velAlongNormal) * 0.5;
          a.vx -= (jImp * nx) / WORLD_HALF_WIDTH;
          b.vx += (jImp * nx) / WORLD_HALF_WIDTH;
          a.vz -= jImp * nz;
          b.vz += jImp * nz;
        }

        // DOMINO CHAIN KNOCKDOWN: tumbled human crashes into chasing human!
        if (a.state === 'tumbled' && b.state === 'chasing' && b.dominoCooldown <= 0) {
          this._triggerDomino(a, b, nx);
        } else if (b.state === 'tumbled' && a.state === 'chasing' && a.dominoCooldown <= 0) {
          this._triggerDomino(b, a, -nx);
        }
      }
    }
  }

  _triggerDomino(tumbler, victim, dirX) {
    victim.state = 'tumbled';
    victim.stateTimer = 1.25;
    victim.dominoCooldown = 1.6;
    const pushDir = Math.abs(dirX) > 0.15 ? Math.sign(dirX) : (this.rng() < 0.5 ? -1 : 1);
    victim.vx = clamp(pushDir * (1.25 + this.rng() * 0.65), -3.2, 3.2);
    victim.vz = Math.min(victim.vz * 0.3, -1.0);
    victim.vy = 7.4 + this.rng() * 1.8;
    victim.y = 0.12;
    victim.tumbleSpin = pushDir * (10 + this.rng() * 4);
    victim.lastTumbledBySlot = tumbler.lastTumbledBySlot;

    const blockerSlot = tumbler.lastTumbledBySlot;
    if (blockerSlot === 0 || blockerSlot === 1) {
      const p = this.players[blockerSlot];
      if (p && p.alive) p.blocks += 1;
    }

    this._emit('human_domino', {
      x: victim.x,
      z: victim.z,
      blockerSlot,
    });
  }

  _checkCaptures() {
    if (this.elapsed < 1.6) return;

    for (const p of this.players) {
      if (!p.alive) continue;

      for (const h of this.humans) {
        if (h.state !== 'chasing') continue;
        const dz = Math.abs(p.z - h.z);
        const dx = Math.abs(p.x - h.x);

        if (dz < CHEESE_RADIUS_Z + HUMAN_RADIUS_Z * 0.95 && dx < CHEESE_RADIUS_X + HUMAN_RADIUS_X * 0.95 && p.y < 1.15) {
          p.alive = false;
          p.caughtAtZ = Math.round(p.z * 10) / 10;
          p.caughtByHuman = h.id;
          h.state = 'celebrating';
          h.x = p.x;
          h.z = p.z;
          h.y = 0;

          const other = this.players[1 - p.slot];

          if (this.phase === 'playing') {
            if (other.alive) {
              this.phase = 'last_spurt';
              this.winnerSlot = other.slot;
              this.loserSlot = p.slot;
              this._emit('player_caught', {
                caughtSlot: p.slot,
                winnerSlot: other.slot,
                distance: p.caughtAtZ,
                lastSpurt: true,
              });
            } else {
              this.phase = 'finished';
              this.winnerSlot = this.players[0].caughtAtZ >= this.players[1].caughtAtZ ? 0 : 1;
              this.loserSlot = 1 - this.winnerSlot;
              this._emit('match_finished', this.getResultSummary());
            }
          } else if (this.phase === 'last_spurt') {
            this.phase = 'finished';
            this._emit('player_caught', {
              caughtSlot: p.slot,
              winnerSlot: this.winnerSlot,
              distance: p.caughtAtZ,
              lastSpurt: false,
            });
            this._emit('match_finished', this.getResultSummary());
          }
          break;
        }
      }
    }
  }

  getResultSummary() {
    return {
      winnerSlot: this.winnerSlot,
      loserSlot: this.loserSlot,
      players: this.players.map((p) => ({
        slot: p.slot,
        name: p.name,
        distance: Math.round((p.alive ? p.z : p.caughtAtZ) * 10) / 10,
        blocks: p.blocks,
        bumps: p.bumps,
        won: p.slot === this.winnerSlot,
      })),
    };
  }

  getSnapshot() {
    const leadZ = Math.max(this.players[0].z, this.players[1].z);
    const minZ = Math.min(this.players[0].z, this.players[1].z);

    const visibleObs = [];
    for (const o of this.obstacles) {
      if (o.z >= minZ - 18 && o.z <= leadZ + 120) {
        visibleObs.push([
          o.id,
          o.type,
          Math.round(o.x * 1000) / 1000,
          Math.round(o.z * 100) / 100,
          o.variant,
          o.hitFlash > 0 ? 1 : 0,
        ]);
      }
    }

    return {
      t: Math.round(this.elapsed * 1000),
      ph: this.phase,
      cd: Math.ceil(Math.max(0, this.countdownTimer)),
      w: this.winnerSlot,
      p: this.players.map((p) => ({
        s: p.slot,
        n: p.name,
        x: Math.round(p.x * 1000) / 1000,
        vx: Math.round(p.vx * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        vz: Math.round(p.vz * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        sp: Math.round(p.spin * 100) / 100,
        tl: Math.round(p.tilt * 100) / 100,
        tr: Math.round(p.speedTrim * 100) / 100,
        tx: p.targetX !== null ? Math.round(p.targetX * 1000) / 1000 : null,
        md: p.mudTimer > 0 ? 1 : 0,
        st: p.stunTimer > 0 ? 1 : 0,
        al: p.alive ? 1 : 0,
        cz: p.caughtAtZ,
        bl: p.blocks,
        bm: p.bumps,
      })),
      h: this.humans.map((h) => ({
        id: h.id,
        x: Math.round(h.x * 1000) / 1000,
        z: Math.round(h.z * 100) / 100,
        y: Math.round(h.y * 100) / 100,
        s: h.state,
        r: Math.round(h.tumbleRot * 100) / 100,
        ph: Math.round(h.stridePhase * 100) / 100,
        c: h.style,
      })),
      o: visibleObs,
      e: this.events,
    };
  }
}
