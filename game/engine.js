/**
 * Authoritative 2-Player Cooper's Hill Cheese Rolling Physics Engine
 * Inspired by Runaway Cheese (転がりチーズ) + 2P Competitive Survival
 *
 * - Floating joystick input: joyX [-1..1] (lateral steer), joyY [-1..1] (+accel / -brake)
 * - Newtonian slope physics: gravity g*sin(theta), rolling/bush/mud resistance, quadratic air drag
 * - 6 fixed obstacles: rock, log, hay, bush (gorse), mud, bump
 * - Air-immunity: airborne cheese (y > 0.72m) cannot be grabbed by chasers
 * - Chasers: start with 5, +1 every 100m (up to 14), horizontal dive lunges when close,
 *   non-overlapping circle collisions + DOMINO chain knockdowns
 */

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const WORLD_HALF_WIDTH = 5.2; // 10.4m pastoral slope width between wooden fences
export const HILL_HALF_WIDTH = 1.0;

// Thin authentic upright Double Gloucester wheel
export const CHEESE_RADIUS_M = 0.34;
export const CHEESE_RADIUS_X = CHEESE_RADIUS_M / WORLD_HALF_WIDTH;
export const CHEESE_RADIUS_Z = 0.36;

// Human physical footprint (~0.98m shoulder-to-shoulder diameter so they NEVER overlap)
export const HUMAN_RADIUS_M = 0.49;
export const HUMAN_RADIUS_X = HUMAN_RADIUS_M / WORLD_HALF_WIDTH;
export const HUMAN_RADIUS_Z = 0.50;

// Newtonian inclined-plane physics constants
const GRAVITY_SLOPE = 15.8;
const BASE_SLOPE_SIN = 0.38;
const BASE_SLOPE_COS = 0.925;
const ROLLING_MU_GRASS = 0.04;
const ROLLING_MU_BUSH = 0.38;
const ROLLING_MU_MUD = 0.46;
const AIR_DRAG_COEFF = 0.0112;
const AIR_GRAVITY_Y = 22.0;

export const OBSTACLE_DEFS = {
  rock: {
    type: 'rock',
    category: 'hard',
    rx: 0.58 / WORLD_HALF_WIDTH,
    rz: 0.62,
    height: 0.80,
    weight: 24,
  },
  log: {
    type: 'log',
    category: 'hard',
    rx: 1.08 / WORLD_HALF_WIDTH,
    rz: 0.40,
    height: 0.50,
    weight: 24,
  },
  hay: {
    type: 'hay',
    category: 'bounce',
    rx: 0.62 / WORLD_HALF_WIDTH,
    rz: 0.64,
    height: 0.88,
    weight: 22,
  },
  bush: {
    type: 'bush',
    category: 'slow',
    rx: 0.78 / WORLD_HALF_WIDTH,
    rz: 0.78,
    height: 0.68,
    weight: 18,
  },
  mud: {
    type: 'mud',
    category: 'mud',
    rx: 0.96 / WORLD_HALF_WIDTH,
    rz: 1.15,
    height: 0.08,
    weight: 10,
  },
  bump: {
    type: 'bump',
    category: 'bounce',
    rx: 0.78 / WORLD_HALF_WIDTH,
    rz: 0.82,
    height: 0.52,
    weight: 10,
  },
};

const OBSTACLE_LIST = Object.values(OBSTACLE_DEFS);
const TOTAL_WEIGHT = OBSTACLE_LIST.reduce((s, o) => s + o.weight, 0);

const HUMAN_STYLES = [
  { shirt: '#d93b3b', shorts: '#3b4252', skin: '#e8b88a', hair: '#7c4a21', hat: 'none' },
  { shirt: '#2b6cb0', shorts: '#1e293b', skin: '#f5cfa0', hair: '#d4b46a', hat: 'none' },
  { shirt: '#2f855a', shorts: '#3e2723', skin: '#f0c090', hair: '#5a3820', hat: 'none' },
  { shirt: '#1f2937', shorts: '#334155', skin: '#f4c79c', hair: '#18181b', hat: 'none' },
  { shirt: '#f8fafc', shorts: '#2b3a4a', skin: '#e6b180', hair: '#3b2414', hat: 'none' },
  { shirt: '#e09f3e', shorts: '#264653', skin: '#f5cba7', hair: '#4a2c11', hat: 'cap' },
  { shirt: '#8b5cf6', shorts: '#1e293b', skin: '#fad7a0', hair: '#2c1810', hat: 'headband' },
  { shirt: '#ec4899', shorts: '#334155', skin: '#f0b27a', hair: '#6b3e26', hat: 'none' },
];

const MAX_HUMANS = 14;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function localSlopeSin(z) {
  const undul = -Math.cos(z * 0.036) * 0.045;
  const deepBonus = clamp(z / 1200, 0, 1) * 0.12;
  return clamp(BASE_SLOPE_SIN + undul + deepBonus, 0.28, 0.56);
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
    this.countdownTimer = 2.4; // crisp 3-2-1 start
    this.elapsed = 0;
    this.lastSpurtTime = 0;
    this.winnerSlot = null;
    this.loserSlot = null;

    this.nextObstacleId = 1;
    this.generatedUntilZ = 22;
    this.obstacles = [];
    this.events = [];
    this.nextHumanId = 1;
    this.lastReinforceMilestone = 0;
    this.humansReleased = false;

    this.players = [0, 1].map((slot) => {
      const info = playersInfo[slot] || {};
      return {
        slot,
        name: info.name || (slot === 0 ? 'レッドチーズ' : 'ブルーチーズ'),
        x: slot === 0 ? -0.26 : 0.26,
        vx: 0,
        z: 0,
        vz: 6.5, // brisk Cooper's Hill toss off the top of the hill!
        y: 0,
        vy: 0,
        spin: 0,
        tilt: 0,
        joyX: 0,
        joyY: 0,
        stunTimer: 0,
        mudTimer: 0,
        bushTimer: 0,
        bumpCooldown: 0,
        alive: true,
        caughtAtZ: 0,
        caughtByHuman: null,
        blocks: 0,
        bumps: 0,
        obstacleDodges: new Map(),
      };
    });

    // 5 chasers wait crouched at the start line for 1.0 full second before giving chase!
    this.humans = [];
    const initialPack = [
      { x: -0.68, z: -2.4 },
      { x: -0.34, z: -2.0 },
      { x: 0.02, z: -2.6 },
      { x: 0.36, z: -2.1 },
      { x: 0.70, z: -2.5 },
    ];
    for (let i = 0; i < initialPack.length; i++) {
      this._spawnHuman(initialPack[i].x, initialPack[i].z, 0, 'waiting');
    }

    this._generateObstaclesUpTo(185);
  }

  _spawnHuman(x, z, vz, initialState = 'chasing') {
    const id = this.nextHumanId++;
    const idx = id - 1;
    const style = HUMAN_STYLES[idx % HUMAN_STYLES.length];
    this.humans.push({
      id,
      x: clamp(x, -0.88, 0.88),
      vx: 0,
      z,
      vz,
      y: 0,
      vy: 0,
      state: initialState, // waiting | chasing | diving | recovery | tumbled | mudded | celebrating
      stateTimer: 0,
      diveCooldown: 1.0 + (idx % 3) * 0.4,
      divePitch: 0,
      tumbleRot: 0,
      tumbleSpin: 0,
      stridePhase: idx * 1.25,
      targetSlot: idx % 2,
      formationSpread: (((idx % 7) - 3) / 3) * 0.36,
      maxLatAccel: 3.1 + (idx % 3) * 0.42,
      stridePower: 1.0 + (idx % 3 === 0 ? 0.06 : idx % 3 === 1 ? 0.01 : -0.04),
      bushTimer: 0,
      style,
      lastHitObsId: -1,
      lastTumbledBySlot: null,
      dominoCooldown: 0,
    });
  }

  applyInput(slot, msg) {
    const p = this.players[slot];
    if (!p || !p.alive) return;

    if (typeof msg.joyX === 'number' && Number.isFinite(msg.joyX)) {
      p.joyX = clamp(msg.joyX, -1, 1);
    }
    if (typeof msg.joyY === 'number' && Number.isFinite(msg.joyY)) {
      p.joyY = clamp(msg.joyY, -1, 1);
    }
    if (msg.release === true) {
      p.joyX = 0;
      p.joyY = 0;
    }
  }

  _emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  _generateObstaclesUpTo(targetZ) {
    while (this.generatedUntilZ < targetZ) {
      const progress = clamp(this.generatedUntilZ / 700, 0, 1);
      const minGap = 9.0 - progress * 3.0;
      const maxGap = 14.2 - progress * 4.2;
      const gap = minGap + this.rng() * (maxGap - minGap);
      this.generatedUntilZ += gap;

      const z = this.generatedUntilZ;
      let count = 1;
      const roll = this.rng();
      if (roll < 0.42 + progress * 0.22) count = 2;
      else if (progress > 0.35 && roll > 0.86) count = 3;

      const placedXs = [];
      for (let i = 0; i < count; i++) {
        const def = pickObstacleType(this.rng);
        let x = 0;
        let ok = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          x = (this.rng() * 2 - 1) * (HILL_HALF_WIDTH - def.rx - 0.05);
          if (placedXs.every((px) => Math.abs(px - x) > def.rx + 0.34)) {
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

    // Every 100m, +1 new human chaser joins the chase! (Runaway Cheese rule!)
    const milestone = Math.floor(leadZ / 100);
    if (milestone > this.lastReinforceMilestone && this.humans.length < MAX_HUMANS) {
      this.lastReinforceMilestone = milestone;
      const spawnX = (this.rng() * 2 - 1) * 0.72;
      const leadVz = Math.max(this.players[0].vz, this.players[1].vz);
      this._spawnHuman(spawnX, minAliveZ - 7.8, leadVz * 0.92);
      this._emit('chaser_added', {
        total: this.humans.length,
        milestone: milestone * 100,
      });
    }

    this._generateObstaclesUpTo(leadZ + 175);
    const pruneZ = minAliveZ - 42;
    if (this.obstacles.length > 0 && this.obstacles[0].z < pruneZ) {
      this.obstacles = this.obstacles.filter((o) => o.z >= pruneZ);
    }

    for (const obs of this.obstacles) {
      if (obs.hitFlash > 0) obs.hitFlash = Math.max(0, obs.hitFlash - DT);
    }

    // 1. Update Cheeses (Newtonian slope physics + responsive floating joystick)
    for (const p of this.players) {
      if (!p.alive) continue;

      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - DT);
      if (p.mudTimer > 0) p.mudTimer = Math.max(0, p.mudTimer - DT);
      if (p.bushTimer > 0) p.bushTimer = Math.max(0, p.bushTimer - DT);
      if (p.bumpCooldown > 0) p.bumpCooldown = Math.max(0, p.bumpCooldown - DT);

      const airborne = p.y > 0.08;
      const sinTheta = localSlopeSin(p.z);

      // Forward Newtonian force balance: Gravity - Resistance - Air Drag + Joystick Up/Down Trim
      const gravityAccel = GRAVITY_SLOPE * sinTheta;
      let mu = ROLLING_MU_GRASS;
      if (p.mudTimer > 0) mu = ROLLING_MU_MUD;
      else if (p.bushTimer > 0) mu = ROLLING_MU_BUSH;
      const frictionAccel = airborne ? 0 : mu * GRAVITY_SLOPE * BASE_SLOPE_COS;
      const dragAccel = AIR_DRAG_COEFF * p.vz * Math.abs(p.vz);

      // Joystick Up = accelerate, Down = brake (acceleration alone cannot drop chasers off-screen!)
      const joyAccel = airborne
        ? 0
        : (p.joyY > 0 ? p.joyY * 2.2 : p.joyY * 4.8);
      const carveDrag = airborne ? 0 : Math.abs(p.vx) * 0.18;

      const az = gravityAccel - frictionAccel - dragAccel + joyAccel - carveDrag;
      p.vz = Math.max(2.2, p.vz + az * DT);

      // Lateral Newtonian acceleration driven crisply by Floating Joystick joyX!
      const grip = p.stunTimer > 0 ? 0.38 : airborne ? 0.30 : (p.mudTimer > 0 || p.bushTimer > 0) ? 0.64 : 1.0;
      const desiredVx = p.joyX * 2.55;
      const latGain = Math.abs(p.joyX) > 0.04 ? 15.5 * grip : 5.8 * grip;
      const ax = clamp((desiredVx - p.vx) * latGain, -28.0 * grip, 28.0 * grip);

      p.vx = clamp(p.vx + ax * DT, -3.9, 3.9);
      p.x += p.vx * DT;

      // Rustic wooden fences on edges bounce cheese cleanly back into play
      const maxX = HILL_HALF_WIDTH - CHEESE_RADIUS_X;
      if (p.x < -maxX) {
        p.x = -maxX;
        p.vx = Math.abs(p.vx) * 0.55 + 0.28;
      } else if (p.x > maxX) {
        p.x = maxX;
        p.vx = -Math.abs(p.vx) * 0.55 - 0.28;
      }

      p.z += p.vz * DT;
      p.spin += (p.vz / CHEESE_RADIUS_M) * DT * 0.5;
      // Thin cheese wheel leans smoothly into turns just like Runaway Cheese!
      const targetTilt = clamp(p.vx * 0.24, -0.52, 0.52);
      p.tilt += (targetTilt - p.tilt) * 0.26;

      // Vertical projectile motion under real gravity + turf bounce restitution
      if (p.y > 0 || p.vy !== 0) {
        p.vy -= AIR_GRAVITY_Y * DT;
        p.y += p.vy * DT;
        if (p.y <= 0) {
          p.y = 0;
          if (Math.abs(p.vy) > 2.6) {
            p.vy = -p.vy * 0.36;
          } else {
            p.vy = 0;
          }
        }
      }

      this._handleCheeseObstacles(p);
    }

    // 2. Cheese-vs-Cheese Elastic Collision
    this._handleCheeseVsCheese();

    // 3. Chasing Humans (Newtonian pursuit + diving lunges + obstacles)
    this._updateHumans();

    // 4. Pairwise Human-vs-Human Collisions (no overlap + DOMINO knockdowns!)
    this._resolveHumanCollisions();

    // 5. Check Captures (airborne cheese cannot be grabbed!)
    this._checkCaptures();

    return this.getSnapshot();
  }

  _handleCheeseObstacles(p) {
    for (const obs of this.obstacles) {
      const dz = obs.z - p.z;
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

      if (p.y > obs.height + 0.14) continue;

      obs.hitFlash = 0.25;

      if (obs.category === 'hard') {
        const nx = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
        const speedMag = Math.hypot(p.vx * WORLD_HALF_WIDTH, p.vz);
        if (obs.type === 'log') {
          p.vy = Math.min(6.4, Math.max(p.vy, 5.4 + speedMag * 0.05));
          p.y = Math.max(p.y, 0.10);
          p.vz = Math.max(3.8, p.vz * 0.54);
          p.vx = clamp(p.vx + nx * 0.72, -3.2, 3.2);
        } else {
          p.x = clamp(obs.x + nx * (minDistX + 0.02), -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
          p.vx = clamp(nx * (1.35 + speedMag * 0.075), -3.5, 3.5);
          p.vz = Math.max(3.4, p.vz * 0.48);
          p.vy = Math.min(6.2, Math.max(p.vy, 4.8 + speedMag * 0.06));
          p.y = Math.max(p.y, 0.08);
        }
        p.stunTimer = 0.28;
        this._emit('cheese_hit', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
      } else if (obs.category === 'bounce') {
        // Crisp realistic bounce (~1.1-1.4m peak height: safely clears grabbing chasers without flying into the sky!)
        if (p.vy <= 2.0) {
          const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
          const speedRatio = clamp(p.vz / 18, 0.8, 1.12);
          p.vy = (obs.type === 'hay' ? 6.8 : 7.5) * speedRatio;
          p.y = Math.max(p.y, 0.12);
          p.vx = clamp(p.vx + pushDir * 0.6, -3.2, 3.2);
          p.vz = Math.max(6.2, p.vz * (obs.type === 'hay' ? 0.74 : 0.90));
          this._emit('cheese_bounce', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
        }
      } else if (obs.category === 'slow') {
        // Gorse bush: slows down cheese with rustling leaves!
        if (p.y <= 0.4) {
          const wasBushed = p.bushTimer > 0.35;
          p.bushTimer = 0.75;
          if (!wasBushed) {
            this._emit('cheese_bush', { slot: p.slot, x: p.x, z: p.z });
          }
        }
      } else if (obs.category === 'mud') {
        if (p.y <= 0.1) {
          const wasMudded = p.mudTimer > 0.5;
          p.mudTimer = 1.05;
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

      const va = a.vx;
      const vb = b.vx;
      const rel = (va - vb) * dir;
      const j = Math.max(1.25, rel * 0.94 + 0.65);

      const aAggressor = Math.abs(va) >= Math.abs(vb);
      a.vx = clamp(va - dir * j, -3.8, 3.8);
      b.vx = clamp(vb + dir * j, -3.8, 3.8);
      a.vy = Math.max(a.vy, 2.4);
      b.vy = Math.max(b.vy, 2.4);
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

    // Authentic Cooper's Hill 1.0-second head start before humans launch off the start line!
    if (!this.humansReleased) {
      if (this.elapsed < 1.0) {
        return;
      }
      this.humansReleased = true;
      const leadVz = Math.max(this.players[0].vz, this.players[1].vz);
      for (const h of this.humans) {
        if (h.state === 'waiting') {
          h.state = 'chasing';
          h.vz = Math.max(9.5, leadVz * 0.92);
        }
      }
      this._emit('humans_released', {});
    }

    const timeDrive = clamp(this.elapsed / 95, 0, 1) * 1.15;
    const spurtDrive = this.phase === 'last_spurt'
      ? 2.2 + this.lastSpurtTime * 0.42
      : 0;

    for (const h of this.humans) {
      if (h.state === 'celebrating' || h.state === 'waiting') continue;
      if (h.dominoCooldown > 0) h.dominoCooldown = Math.max(0, h.dominoCooldown - DT);
      if (h.diveCooldown > 0) h.diveCooldown = Math.max(0, h.diveCooldown - DT);
      if (h.bushTimer > 0) h.bushTimer = Math.max(0, h.bushTimer - DT);

      h.stridePhase += DT * (h.state === 'chasing' ? clamp(h.vz * 0.85, 4, 22) : 4);

      // Vertical projectile gravity
      if (h.y > 0 || h.vy !== 0) {
        h.vy -= AIR_GRAVITY_Y * DT;
        h.y += h.vy * DT;
        if (h.y <= 0) {
          h.y = 0;
          if (h.state === 'diving') {
            h.state = 'recovery';
            h.stateTimer = 0.85;
            h.vy = 0;
          } else if (Math.abs(h.vy) > 3.0) {
            h.vy = -h.vy * 0.32;
          } else {
            h.vy = 0;
          }
        }
      }

      if (h.state === 'diving') {
        h.stateTimer -= DT;
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        h.z += h.vz * DT;
        h.vz *= 0.985;
        if (h.stateTimer <= 0 && h.y <= 0.05) {
          h.state = 'recovery';
          h.stateTimer = 0.8;
        }
        continue;
      }

      if (h.state === 'recovery') {
        h.stateTimer -= DT;
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        h.vx *= 0.86;
        h.z += h.vz * DT;
        h.vz *= 0.88;
        if (h.stateTimer <= 0) {
          h.state = 'chasing';
          h.diveCooldown = 1.9;
        }
        continue;
      }

      if (h.state === 'tumbled' || h.state === 'mudded') {
        h.stateTimer -= DT;
        h.tumbleRot += h.tumbleSpin * DT;
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        h.vx *= h.y > 0.1 ? 0.99 : 0.91;
        h.z += h.vz * DT;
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

      let target = alivePlayers[0];
      if (alivePlayers.length === 2) {
        const d0 = Math.abs(alivePlayers[0].z - h.z) + Math.abs(alivePlayers[0].x - h.x) * 4.2;
        const d1 = Math.abs(alivePlayers[1].z - h.z) + Math.abs(alivePlayers[1].x - h.x) * 4.2;
        target = d0 < d1 ? alivePlayers[0] : alivePlayers[1];
      }
      h.targetSlot = target.slot;

      const distBehind = target.z - h.z;
      const latGap = Math.abs(target.x - h.x);

      // HORIZONTAL DIVE LUNGE when closing right behind a grounded cheese!
      if (
        this.elapsed > 2.4 &&
        h.diveCooldown <= 0 &&
        distBehind > 0.7 &&
        distBehind < 3.1 &&
        latGap < 0.24 &&
        target.y < 0.75
      ) {
        h.state = 'diving';
        h.stateTimer = 0.52;
        h.diveCooldown = 2.4;
        h.vx = clamp((target.x - h.x) * 3.8, -2.1, 2.1);
        h.vz = Math.max(h.vz, target.vz) + 3.4;
        h.vy = 4.2;
        h.y = 0.14;
        this._emit('human_dive', { id: h.id, x: h.x, z: h.z });
        continue;
      }

      // Keep the chasing pack visibly thrilling right in the lower half of the screen (~3.2m-5.4m behind),
      // so acceleration alone never drops them off-screen — use obstacles to trip & slow them!
      const sinTheta = localSlopeSin(h.z);
      let sprintThrust = (0.35 + timeDrive * 1.4 + spurtDrive) * h.stridePower;
      if (h.bushTimer > 0) {
        sprintThrust -= 6.2;
      } else if (distBehind > 3.8) {
        sprintThrust += clamp((distBehind - 3.8) * 1.25, 0, 10.5);
      } else if (distBehind < 1.5 && h.diveCooldown > 0.5) {
        sprintThrust -= 1.4;
      } else if (distBehind < -0.6) {
        sprintThrust = -7.5;
      }

      const grav = GRAVITY_SLOPE * sinTheta;
      const drag = AIR_DRAG_COEFF * 1.0 * h.vz * Math.abs(h.vz);
      const az = grav + sprintThrust - drag;
      h.vz = clamp(h.vz + az * DT, 2.0, 35.0);
      h.z += h.vz * DT;

      const spreadFactor = clamp((distBehind - 1.6) / 3.8, 0, 1);
      const aimX = clamp(target.x + h.formationSpread * 0.78 * spreadFactor, -0.82, 0.82);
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

      obs.hitFlash = 0.3;

      if (obs.category === 'slow') {
        // Gorse bush slows chaser without knocking them flying
        h.bushTimer = 0.85;
        continue;
      }

      h.lastHitObsId = obs.id;
      const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
      const impactSpeed = clamp(h.vz / 16, 0.65, 1.4);

      if (obs.category === 'hard') {
        // Tripped over rock or wooden log!
        h.state = 'tumbled';
        h.stateTimer = 1.4;
        h.vx = pushDir * (1.35 + this.rng() * 0.8) * impactSpeed;
        h.vz = -1.8 * impactSpeed;
        h.vy = (8.0 + this.rng() * 2.2) * impactSpeed;
        h.y = 0.15;
        h.tumbleSpin = pushDir * (11 + this.rng() * 5);
      } else if (obs.category === 'bounce') {
        h.state = 'tumbled';
        h.stateTimer = 1.5;
        h.vx = pushDir * (1.05 + this.rng() * 0.75);
        h.vz = 1.5 * impactSpeed;
        h.vy = (12.4 + this.rng() * 2.2) * impactSpeed;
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

  _resolveHumanCollisions() {
    const minDist = HUMAN_RADIUS_M * 2.12;
    const n = this.humans.length;

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const a = this.humans[i];
        for (let j = i + 1; j < n; j++) {
          const b = this.humans[j];
          if (Math.abs(a.y - b.y) > 1.35) continue;

          const dxM = (b.x - a.x) * WORLD_HALF_WIDTH;
          const dzM = b.z - a.z;
          const distSq = dxM * dxM + dzM * dzM;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dxM / dist;
          const nz = dzM / dist;
          const overlap = minDist - dist;

          const sepX = (nx * overlap * 0.55) / WORLD_HALF_WIDTH;
          const sepZ = nz * overlap * 0.55;

          a.x = clamp(a.x - sepX, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
          b.x = clamp(b.x + sepX, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
          a.z -= sepZ;
          b.z += sepZ;

          if (pass === 0) {
            const rvx = (b.vx - a.vx) * WORLD_HALF_WIDTH;
            const rvz = b.vz - a.vz;
            const velAlongNormal = rvx * nx + rvz * nz;
            if (velAlongNormal < 0) {
              const jImp = -(1 + 0.55) * velAlongNormal * 0.5;
              a.vx -= (jImp * nx) / WORLD_HALF_WIDTH;
              b.vx += (jImp * nx) / WORLD_HALF_WIDTH;
              a.vz -= jImp * nz;
              b.vz += jImp * nz;
            }

            // Domino chain knockdown!
            if (a.state === 'tumbled' && b.state === 'chasing' && b.dominoCooldown <= 0) {
              this._triggerDomino(a, b, nx);
            } else if (b.state === 'tumbled' && a.state === 'chasing' && a.dominoCooldown <= 0) {
              this._triggerDomino(b, a, -nx);
            }
          }
        }
      }
    }
  }

  _triggerDomino(tumbler, victim, dirX) {
    victim.state = 'tumbled';
    victim.stateTimer = 1.25;
    victim.dominoCooldown = 1.6;
    const pushDir = Math.abs(dirX) > 0.15 ? Math.sign(dirX) : (this.rng() < 0.5 ? -1 : 1);
    victim.vx = clamp(pushDir * (1.2 + this.rng() * 0.65), -3.0, 3.0);
    victim.vz = Math.min(victim.vz * 0.3, -1.0);
    victim.vy = 7.2 + this.rng() * 1.8;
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
    if (this.elapsed < 2.0) return;

    for (const p of this.players) {
      if (!p.alive) continue;

      // Air-immunity rule: bouncing high in the air prevents chasers from grabbing the cheese!
      if (p.y > 0.72) continue;

      for (const h of this.humans) {
        if (h.state !== 'chasing' && h.state !== 'diving') continue;
        const dz = Math.abs(p.z - h.z);
        const dx = Math.abs(p.x - h.x);

        // Diving lunge has slightly extended forward reach!
        const reachZ = h.state === 'diving' ? CHEESE_RADIUS_Z + 0.72 : CHEESE_RADIUS_Z + HUMAN_RADIUS_Z * 0.9;
        const reachX = CHEESE_RADIUS_X + HUMAN_RADIUS_X * 0.88;

        if (dz < reachZ && dx < reachX) {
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
      if (o.z >= minZ - 18 && o.z <= leadZ + 115) {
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
        jy: Math.round(p.joyY * 100) / 100,
        md: p.mudTimer > 0 ? 1 : 0,
        bs: p.bushTimer > 0 ? 1 : 0,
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
