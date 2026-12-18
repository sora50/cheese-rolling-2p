/**
 * Authoritative Cooper's Hill Cheese Rolling Physics Engine (v8)
 * Shared by both Pure Solo Mode (1 cheese) and Online 2-Player Competitive Survival
 *
 * - Unified analytical hill surface worldHillY(z) shared 1:1 with Three.js renderer
 * - Floating virtual joystick input: joyX [-1..1] (lateral steer), joyY [-1..1] (+accel / -brake)
 * - Newtonian slope physics: real gravity g*sin(theta(z)), rolling/bush/mud resistance, quadratic drag
 * - 6 fixed obstacles: rock, log, hay, bush (gorse), mud, bump
 * - Air-immunity: bouncing cheese (y > 0.65m) cannot be grabbed by chasers
 * - Chasers: 5 initial runners waiting 1.0s at start line, +1 every 100m (up to 14),
 *   fair sprint pursuit (tripping them earns genuine separation!), horizontal dive lunges,
 *   pre-steer lateral spacing + 4-pass collision separation + DOMINO knockdowns
 * - Dramatic 0.95s 'capturing' phase before 'finished' for close-up catch camera
 */

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const WORLD_HALF_WIDTH = 7.6; // 15.2m open pastoral hillside between brown wooden fences
export const HILL_HALF_WIDTH = 1.0;

// Shared exact Cooper's Hill vertical profile (used identically by physics & 3D renderer!)
export const BASE_HILL_GRADE = 0.27;
export const WAVE_AMP = 1.15;
export const WAVE_FREQ = 0.062;

export function worldHillY(wz) {
  return -wz * BASE_HILL_GRADE + Math.sin(wz * WAVE_FREQ) * WAVE_AMP;
}

export function worldHillSlope(wz) {
  // dy / dwz (negative = downhill)
  return -BASE_HILL_GRADE + WAVE_AMP * WAVE_FREQ * Math.cos(wz * WAVE_FREQ);
}

// Chunky authentic Double Gloucester wheel
export const CHEESE_RADIUS_M = 0.37;
export const CHEESE_RADIUS_X = CHEESE_RADIUS_M / WORLD_HALF_WIDTH;
export const CHEESE_RADIUS_Z = 0.38;

// Generous human personal collision footprint (1.24m center-to-center separation -> zero overlap!)
export const HUMAN_RADIUS_M = 0.56;
export const HUMAN_RADIUS_X = HUMAN_RADIUS_M / WORLD_HALF_WIDTH;
export const HUMAN_RADIUS_Z = 0.54;

// Newtonian inclined-plane physics constants
const GRAVITY_SLOPE = 17.5;
const ROLLING_MU_GRASS = 0.036;
const ROLLING_MU_BUSH = 0.36;
const ROLLING_MU_MUD = 0.44;
const AIR_DRAG_COEFF = 0.0115;
const AIR_GRAVITY_Y = 16.5;

export const OBSTACLE_DEFS = {
  rock: {
    type: 'rock',
    category: 'hard',
    rx: 0.56 / WORLD_HALF_WIDTH,
    rz: 0.60,
    height: 0.78,
    weight: 24,
  },
  log: {
    type: 'log',
    category: 'hard',
    rx: 1.05 / WORLD_HALF_WIDTH,
    rz: 0.38,
    height: 0.48,
    weight: 24,
  },
  hay: {
    type: 'hay',
    category: 'bounce',
    rx: 0.60 / WORLD_HALF_WIDTH,
    rz: 0.62,
    height: 0.86,
    weight: 22,
  },
  bush: {
    type: 'bush',
    category: 'slow',
    rx: 0.76 / WORLD_HALF_WIDTH,
    rz: 0.76,
    height: 0.66,
    weight: 18,
  },
  mud: {
    type: 'mud',
    category: 'mud',
    rx: 0.94 / WORLD_HALF_WIDTH,
    rz: 1.12,
    height: 0.08,
    weight: 10,
  },
  bump: {
    type: 'bump',
    category: 'bounce',
    rx: 0.76 / WORLD_HALF_WIDTH,
    rz: 0.80,
    height: 0.50,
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

const MAX_HUMANS = 11;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function localSlopeTrig(z) {
  const dyDz = worldHillSlope(z);
  const deepBonus = clamp(z / 1200, 0, 1) * 0.09;
  const effSlope = Math.abs(dyDz) + deepBonus;
  const hyp = Math.hypot(1, effSlope);
  return { sin: effSlope / hyp, cos: 1 / hyp };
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
  constructor(playersInfo, options = {}) {
    this.seed = Math.floor(Math.random() * 0xffffffff);
    this.rng = createRng(this.seed);
    this.solo = Boolean(options.soloSingleCheese);
    this.fragile = Boolean(options.fragile);

    // Solo starts immediately in 'wait_input' (first touch launches straight away, zero countdown lag!)
    // Online 2P starts with a crisp synchronized 2.4s 3-2-1 countdown.
    this.phase = this.solo ? 'wait_input' : 'countdown';
    this.countdownTimer = this.solo ? 0 : 2.4;
    this.captureTimer = 0;
    this.captureInfo = null; // { kind: 'caught'|'shattered', humanId, slot, x, z }
    this.elapsed = 0;
    this.lastSpurtTime = 0;
    this.winnerSlot = null;
    this.loserSlot = null;

    this.nextObstacleId = 1;
    this.generatedUntilZ = 10;
    this.obstacles = [];
    this.events = [];
    this.queuedEvents = [];
    this.nextHumanId = 1;
    this.lastReinforceMilestone = 0;
    this.humansReleased = false;

    const slotsCount = this.solo ? 1 : 2;
    this.players = [];
    for (let slot = 0; slot < slotsCount; slot++) {
      const info = playersInfo[slot] || {};
      this.players.push({
        slot,
        name: info.name || (slot === 0 ? 'レッドチーズ' : 'ブルーチーズ'),
        x: this.solo ? 0 : (slot === 0 ? -0.17 : 0.17),
        vx: 0,
        z: 0,
        vz: 7.2, // energetic toss off top of Cooper's Hill!
        y: 0,
        vy: 0,
        spin: 0,
        tilt: 0,
        tiltVel: 0,
        joyX: 0,
        joyY: 0,
        stunTimer: 0,
        mudTimer: 0,
        bushTimer: 0,
        bumpCooldown: 0,
        lastHitObsId: -1,
        hitObsCooldown: 0,
        hp: 100,
        chipCooldown: 0,
        shattered: false,
        endReason: null,
        alive: true,
        caughtAtZ: 0,
        caughtByHuman: null,
        blocks: 0,
        bumps: 0,
        obstacleDodges: new Map(),
      });
    }

    // 5 well-spaced chasers crouched behind the cheeses, fitting 100% inside portrait width!
    this.humans = [];
    const initialPack = [
      { x: -0.32, z: -3.9 },
      { x: -0.16, z: -3.5 },
      { x: 0.00, z: -4.6 },
      { x: 0.16, z: -3.5 },
      { x: 0.32, z: -3.9 },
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
      yaw: 0,
      state: initialState, // waiting | chasing | diving | recovery | tumbled | mudded | celebrating
      stateTimer: 0,
      diveCooldown: 0.9 + (idx % 3) * 0.35,
      tumbleRot: 0,
      tumbleSpin: 0,
      stridePhase: idx * 1.25,
      targetSlot: idx % this.players.length,
      formationSpread: (((idx % 5) - 2) / 2) * (2.3 / WORLD_HALF_WIDTH),
      maxLatAccel: (9.8 + (idx % 3) * 1.5) / WORLD_HALF_WIDTH,
      stridePower: 1.0 + (idx % 3 === 0 ? 0.05 : idx % 3 === 1 ? 0.01 : -0.04),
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

    // In Solo 'wait_input' state, the very first touch or key press immediately launches the run!
    if (this.phase === 'wait_input') {
      const hasAction =
        msg.start === true ||
        (typeof msg.joyX === 'number' && Math.abs(msg.joyX) > 0.02) ||
        (typeof msg.joyY === 'number' && Math.abs(msg.joyY) > 0.02);
      if (hasAction) {
        this.phase = 'playing';
        this.queuedEvents.push({ type: 'go' });
      }
    }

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
      // Spacious Runaway Cheese obstacle cadence: open green hillside with clear tactical lines!
      const progress = clamp(this.generatedUntilZ / 900, 0, 1);
      const minGap = 18.0 - progress * 5.0; // 18m early -> 13m deep
      const maxGap = 27.0 - progress * 6.5; // 27m early -> 20.5m deep
      const gap = minGap + this.rng() * (maxGap - minGap);
      this.generatedUntilZ += gap;

      const z = this.generatedUntilZ;
      let count = 1;
      const roll = this.rng();
      if (roll < 0.28 + progress * 0.22) count = 2;
      else if (progress > 0.45 && roll > 0.92) count = 3;

      const placedXs = [];
      for (let i = 0; i < count; i++) {
        const def = pickObstacleType(this.rng);
        let x = 0;
        let ok = false;
        const minPairSep = def.rx + 3.4 / WORLD_HALF_WIDTH;
        for (let attempt = 0; attempt < 10; attempt++) {
          x = (this.rng() * 2 - 1) * (HILL_HALF_WIDTH - def.rx - 0.06);
          if (placedXs.every((px) => Math.abs(px - x) > minPairSep)) {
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
          z: z + (this.rng() - 0.5) * 2.2,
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
    this.events = this.queuedEvents;
    this.queuedEvents = [];

    if (this.phase === 'finished') {
      return this.getSnapshot();
    }

    if (this.phase === 'wait_input') {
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

    // Dramatic close-up celebration/shatter right after final knockout before showing Result dialog!
    if (this.phase === 'capturing') {
      this.captureTimer -= DT;
      const cap = this.captureInfo;
      for (const h of this.humans) {
        if (h.state === 'celebrating') {
          h.stridePhase += DT * 12;
          continue;
        }
        // Gently clear other chasers off the winner/shatter close-up spot & settle airborne dives
        if (h.y > 0) h.y = Math.max(0, h.y - 7.5 * DT);
        if (h.state === 'diving') {
          h.state = 'recovery';
        }
        if (cap) {
          const dxM = (h.x - cap.x) * WORLD_HALF_WIDTH;
          const dzM = h.z - (cap.z - 0.35);
          const d = Math.hypot(dxM, dzM) || 0.01;
          const minStage = cap.kind === 'shattered' ? 2.45 : 1.95;
          if (d < minStage) {
            const push = (minStage - d) * 0.45;
            const nx = d > 0.05 ? dxM / d : (h.id % 2 === 0 ? 1 : -1);
            const nz = d > 0.05 ? dzM / d : -1;
            h.x = clamp(h.x + (nx * push) / WORLD_HALF_WIDTH, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
            h.z += nz * push;
          }
        }
      }
      if (this.captureTimer <= 0) {
        this.phase = 'finished';
        this._emit('match_finished', this.getResultSummary());
      }
      return this.getSnapshot();
    }

    this.elapsed += DT;
    if (this.phase === 'last_spurt') {
      this.lastSpurtTime += DT;
    }

    const leadZ = Math.max(...this.players.map((p) => p.z));
    const aliveList = this.players.filter((p) => p.alive);
    const minAliveZ = aliveList.length > 0 ? Math.min(...aliveList.map((p) => p.z)) : leadZ;

    // Every 150m, +1 new chaser joins the pursuit smoothly from behind (up to MAX_HUMANS = 11)!
    const milestone = Math.floor(leadZ / 150);
    if (milestone > this.lastReinforceMilestone && this.humans.length < MAX_HUMANS) {
      this.lastReinforceMilestone = milestone;
      const leadPlayer = aliveList[0] || this.players[0];
      const spawnX = clamp(leadPlayer.x + (this.rng() * 2 - 1) * 0.34, -0.84, 0.84);
      const leadVz = Math.max(...this.players.map((p) => p.vz));
      this._spawnHuman(spawnX, minAliveZ - 12.5, leadVz + 1.0);
      this._emit('chaser_added', {
        total: this.humans.length,
        milestone: milestone * 150,
      });
    }

    this._generateObstaclesUpTo(leadZ + 175);
    const pruneZ = minAliveZ - 48;
    if (this.obstacles.length > 0 && this.obstacles[0].z < pruneZ) {
      this.obstacles = this.obstacles.filter((o) => o.z >= pruneZ);
    }

    for (const obs of this.obstacles) {
      if (obs.hitFlash > 0) obs.hitFlash = Math.max(0, obs.hitFlash - DT);
    }

    // 1. Update Cheeses (Newtonian slope physics + Fragile mode lightweight & lopsided instability!)
    for (const p of this.players) {
      if (!p.alive) continue;

      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - DT);
      if (p.mudTimer > 0) p.mudTimer = Math.max(0, p.mudTimer - DT);
      if (p.bushTimer > 0) p.bushTimer = Math.max(0, p.bushTimer - DT);
      if (p.bumpCooldown > 0) p.bumpCooldown = Math.max(0, p.bumpCooldown - DT);
      if (p.chipCooldown > 0) p.chipCooldown = Math.max(0, p.chipCooldown - DT);
      if (p.hitObsCooldown > 0) {
        p.hitObsCooldown = Math.max(0, p.hitObsCooldown - DT);
        if (p.hitObsCooldown === 0) p.lastHitObsId = -1;
      }

      // In Fragile mode, missing chunks make the cheese lighter, twitchier, & lopsided/rattly!
      const damageFrac = this.fragile ? clamp((100 - p.hp) / 100, 0, 0.99) : 0;
      const maxLatSpeedM = 4.7 * (1 + damageFrac * 0.24);
      const maxCheeseVx = (6.8 * (1 + damageFrac * 0.22)) / WORLD_HALF_WIDTH;

      const airborne = p.y > 0.08;
      const trig = localSlopeTrig(p.z);

      const gravityAccel = GRAVITY_SLOPE * trig.sin;
      let mu = ROLLING_MU_GRASS;
      if (p.mudTimer > 0) mu = ROLLING_MU_MUD;
      else if (p.bushTimer > 0) mu = ROLLING_MU_BUSH;
      const frictionAccel = airborne ? 0 : mu * GRAVITY_SLOPE * trig.cos;
      const dragAccel = AIR_DRAG_COEFF * (1 + damageFrac * 0.10) * p.vz * Math.abs(p.vz);

      // Joystick Up = modest recovery/momentum push (still slightly slower than sprinting chasers!),
      // Down = sharp brake enabling crisp brake-feints so lunging chasers overshoot!
      const joyAccel = airborne
        ? 0
        : (p.joyY > 0 ? p.joyY * 0.95 : p.joyY * 6.4);
      const vxM = p.vx * WORLD_HALF_WIDTH;
      const carveDrag = airborne ? 0 : Math.abs(vxM) * 0.07;

      const az = gravityAccel - frictionAccel - dragAccel + joyAccel - carveDrag;
      p.vz = Math.max(2.2, p.vz + az * DT);

      // Weighty, physically grounded lateral carving + crisp counter-steer edge bite for feints!
      const grip = p.stunTimer > 0 ? 0.35 : airborne ? 0.22 : (p.mudTimer > 0 || p.bushTimer > 0) ? 0.58 : 1.0;
      const reversing = Math.abs(p.joyX) > 0.15 && p.joyX * p.vx < 0;
      const feintSnap = reversing ? 1.48 : 1.0;
      const desiredVx = (p.joyX * maxLatSpeedM) / WORLD_HALF_WIDTH;
      const latGain = Math.abs(p.joyX) > 0.04 ? (3.8 + damageFrac * 1.5) * grip * feintSnap : (2.1 + damageFrac * 0.4) * grip;
      const maxLatAccel = ((12.5 + damageFrac * 4.2) * grip * feintSnap) / WORLD_HALF_WIDTH;
      const ax = clamp((desiredVx - p.vx) * latGain, -maxLatAccel, maxLatAccel);

      p.vx = clamp(p.vx + ax * DT, -maxCheeseVx, maxCheeseVx);
      p.x += p.vx * DT;

      const maxX = HILL_HALF_WIDTH - CHEESE_RADIUS_X;
      if (p.x < -maxX) {
        const slamM = Math.abs(p.vx * WORLD_HALF_WIDTH);
        p.x = -maxX;
        p.vx = Math.abs(p.vx) * 0.50 + 1.2 / WORLD_HALF_WIDTH;
        p.tiltVel += 4.5 + damageFrac * 3.0;
        if (this.fragile && slamM > 2.2) {
          this._applyCheeseDamage(p, 5 + slamM * 2.1, p.x, p.z, p.y + 0.3);
          if (!p.alive) continue;
        }
      } else if (p.x > maxX) {
        const slamM = Math.abs(p.vx * WORLD_HALF_WIDTH);
        p.x = maxX;
        p.vx = -Math.abs(p.vx) * 0.50 - 1.2 / WORLD_HALF_WIDTH;
        p.tiltVel -= 4.5 + damageFrac * 3.0;
        if (this.fragile && slamM > 2.2) {
          this._applyCheeseDamage(p, 5 + slamM * 2.1, p.x, p.z, p.y + 0.3);
          if (!p.alive) continue;
        }
      }

      p.z += p.vz * DT;
      p.spin += (p.vz / CHEESE_RADIUS_M) * DT * 0.52;

      // Asymmetric lopsided rolling rattle & micro-hops when chunks are missing in Fragile mode!
      if (damageFrac > 0.16 && !airborne) {
        p.tiltVel += Math.sin(p.spin * 1.7) * damageFrac * 24 * DT;
        if (damageFrac > 0.34 && p.y === 0 && p.vy === 0 && p.vz > 5.0 && Math.sin(p.spin) > 0.94) {
          p.vy = 1.2 + damageFrac * 2.4;
          p.y = 0.03;
          p.vx = clamp(p.vx + (Math.cos(p.spin * 3.1) * damageFrac * 0.65) / WORLD_HALF_WIDTH, -maxCheeseVx, maxCheeseVx);
        }
      }

      // Gyroscopic wheel banking + physical rim wobble on impacts (weaker stability when jagged!)
      const targetTilt = clamp(p.vx * WORLD_HALF_WIDTH * 0.095, -0.54, 0.54);
      const gyroStiff = (28 + clamp(p.vz, 4, 24) * 1.1) * (1 - damageFrac * 0.32);
      p.tiltVel += ((targetTilt - p.tilt) * gyroStiff - p.tiltVel * (7.2 - damageFrac * 1.8)) * DT;
      p.tilt = clamp(p.tilt + p.tiltVel * DT, -0.98, 0.98);

      // Realistic multi-hop ground bounce (lighter chipped cheese bounces slightly livelier!)
      if (p.y > 0 || p.vy !== 0) {
        p.vy -= AIR_GRAVITY_Y * DT;
        p.y += p.vy * DT;
        if (p.y <= 0) {
          p.y = 0;
          const impactVy = Math.abs(p.vy);
          if (impactVy > 1.8) {
            p.vy = impactVy * (0.46 + damageFrac * 0.09);
            p.vz = Math.max(2.6, p.vz * (1 - clamp(impactVy * 0.008, 0, 0.07)));
            const wobbleDir = p.vx >= 0 ? 1 : -1;
            p.tiltVel += wobbleDir * impactVy * (0.42 + damageFrac * 0.35);
            if (impactVy > 3.6) {
              this._emit('cheese_land', { slot: p.slot, x: p.x, z: p.z, power: clamp(impactVy / 8, 0.3, 1.0) });
            }
          } else {
            p.vy = 0;
          }
        }
      }

      this._handleCheeseObstacles(p);
    }

    if (this.phase === 'capturing') {
      return this.getSnapshot();
    }

    // 2. Cheese-vs-Cheese Elastic Body Check (2P only)
    if (this.players.length === 2) {
      this._handleCheeseVsCheese();
      if (this.phase === 'capturing') {
        return this.getSnapshot();
      }
    }

    // 3. Chasing Humans (1.0s head start, aggressive dives, relentless return, lateral anti-clump)
    this._updateHumans();

    // 4. 4-Pass Human-vs-Human Collision Separation + Domino Knockdowns!
    this._resolveHumanCollisions();

    // 5. Check Captures (air-immunity when y > 0.65m!)
    this._checkCaptures();

    return this.getSnapshot();
  }

  _applyCheeseDamage(p, rawDmg, impactX, impactZ, impactY) {
    if (!this.fragile || !p.alive || rawDmg <= 0) return;
    if (p.chipCooldown > 0) return;

    const dmg = Math.round(clamp(rawDmg, 6, 44));
    p.hp = Math.max(0, p.hp - dmg);
    p.chipCooldown = 0.10;

    if (p.hp > 0) {
      this._emit('cheese_chip', {
        slot: p.slot,
        x: impactX,
        z: impactZ,
        y: impactY,
        dmg,
        hp: Math.round(p.hp),
      });
      return;
    }

    // SHATTERED INTO PIECES!
    p.alive = false;
    p.shattered = true;
    p.endReason = 'shattered';
    p.caughtAtZ = Math.round(p.z * 10) / 10;
    p.vx = 0;
    p.vz = 0;
    p.vy = 0;
    p.y = 0;

    if (this.solo) {
      this.phase = 'capturing';
      this.captureTimer = 1.05;
      this.captureInfo = { kind: 'shattered', humanId: null, slot: 0, x: p.x, z: p.z };
      this.winnerSlot = null;
      this._emit('player_shattered', {
        slot: 0,
        winnerSlot: null,
        distance: p.caughtAtZ,
        lastSpurt: false,
        x: impactX,
        z: impactZ,
        y: impactY,
      });
      return;
    }

    const other = this.players[1 - p.slot];

    if (this.phase === 'playing') {
      if (other && other.alive) {
        this.phase = 'last_spurt';
        this.winnerSlot = other.slot;
        this.loserSlot = p.slot;
        this._emit('player_shattered', {
          slot: p.slot,
          winnerSlot: other.slot,
          distance: p.caughtAtZ,
          lastSpurt: true,
          x: impactX,
          z: impactZ,
          y: impactY,
        });
      } else {
        this.phase = 'capturing';
        this.captureTimer = 1.05;
        this.captureInfo = { kind: 'shattered', humanId: null, slot: p.slot, x: p.x, z: p.z };
        this.winnerSlot = this.players[0].caughtAtZ >= this.players[1].caughtAtZ ? 0 : 1;
        this.loserSlot = 1 - this.winnerSlot;
        this._emit('player_shattered', {
          slot: p.slot,
          winnerSlot: this.winnerSlot,
          distance: p.caughtAtZ,
          lastSpurt: false,
          x: impactX,
          z: impactZ,
          y: impactY,
        });
      }
    } else if (this.phase === 'last_spurt') {
      this.phase = 'capturing';
      this.captureTimer = 1.05;
      this.captureInfo = { kind: 'shattered', humanId: null, slot: p.slot, x: p.x, z: p.z };
      this._emit('player_shattered', {
        slot: p.slot,
        winnerSlot: this.winnerSlot,
        distance: p.caughtAtZ,
        lastSpurt: false,
        x: impactX,
        z: impactZ,
        y: impactY,
      });
    }
  }

  _handleCheeseObstacles(p) {
    const damageFrac = this.fragile ? clamp((100 - p.hp) / 100, 0, 0.99) : 0;
    const bounceBoost = 1 + damageFrac * 0.25;
    const maxVx = (8.4 * bounceBoost) / WORLD_HALF_WIDTH;

    for (const obs of this.obstacles) {
      if (!p.alive) break;
      const dz = obs.z - p.z;
      if (dz < 0 && dz > -1.8) {
        const dxM = Math.abs(p.x - obs.x) * WORLD_HALF_WIDTH;
        const obsRm = obs.rx * WORLD_HALF_WIDTH;
        if (dxM > obsRm + CHEESE_RADIUS_M * 0.5 && dxM < obsRm + 2.4) {
          if (!p.obstacleDodges.has(obs.id)) {
            p.obstacleDodges.set(obs.id, this.elapsed);
          }
        }
      }

      if (obs.id === p.lastHitObsId && p.hitObsCooldown > 0) continue;

      if (Math.abs(dz) > obs.rz + CHEESE_RADIUS_Z) continue;
      const dx = p.x - obs.x;
      const minDistX = obs.rx + CHEESE_RADIUS_X;
      if (Math.abs(dx) > minDistX) continue;

      if (p.y > obs.height + 0.14) continue;

      const dxM = dx * WORLD_HALF_WIDTH;
      const dzM = p.z - obs.z;
      const obsRm = obs.rx * WORLD_HALF_WIDTH;
      const vxM = p.vx * WORLD_HALF_WIDTH;
      const vzM = p.vz;

      // Round boulder uses true circular XZ collision footprint so side grazes feel genuinely round!
      if (obs.type === 'rock') {
        const distXZ = Math.hypot(dxM, dzM) || 0.001;
        const rSum = obsRm + CHEESE_RADIUS_M + 0.05;
        if (distXZ > rSum) continue;

        obs.hitFlash = 0.25;
        p.lastHitObsId = obs.id;
        p.hitObsCooldown = 0.22;

        const nx = dxM / distXZ;
        const nz = dzM / distXZ;
        const vn = vxM * nx + vzM * nz;
        const impactMag = Math.max(1.5, -vn);
        const headOn = clamp(-nz, 0, 1);
        const headOnSq = headOn * headOn;

        p.x = clamp(obs.x + (nx * (rSum + 0.03)) / WORLD_HALF_WIDTH, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
        if (nz < -0.15) {
          p.z = obs.z + nz * (rSum + 0.02);
        }

        const sideSign = Math.abs(nx) > 0.12 ? Math.sign(nx) : (this.rng() < 0.5 ? -1 : 1);
        const lateralKick = (Math.max(0.22, Math.abs(nx)) * impactMag * 0.72 + 1.2) * bounceBoost;
        const newVxM = vxM * (1 - headOnSq * 0.55) + sideSign * lateralKick;
        p.vx = clamp(newVxM / WORLD_HALF_WIDTH, -maxVx, maxVx);

        const retainZ = 1.0 - headOnSq * 0.62;
        p.vz = Math.max(2.4, vzM * retainZ);

        const bounceVy = clamp(impactMag * (0.20 + headOnSq * 0.22) * bounceBoost, 1.4, 8.6);
        p.vy = Math.max(p.vy, bounceVy);
        p.y = Math.max(p.y, 0.06 + headOnSq * 0.06);

        p.tiltVel += sideSign * clamp(impactMag * 0.45 * bounceBoost, 2.0, 10.5);
        p.stunTimer = 0.12 + headOnSq * 0.18;
        this._emit('cheese_hit', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });

        if (this.fragile) {
          const rockImpact = Math.max(impactMag, Math.hypot(vxM, vzM) * 0.45);
          const rawDmg = 9 + rockImpact * 0.95 + headOnSq * 10;
          this._applyCheeseDamage(p, rawDmg, p.x, p.z, p.y + 0.32);
        }
      } else if (obs.type === 'log') {
        // Horizontal round timber: speed-dependent vault straight over the log + tiny timber-angle deflection!
        obs.hitFlash = 0.25;
        p.lastHitObsId = obs.id;
        p.hitObsCooldown = 0.24;

        const logAngle = (obs.variant - 1) * 0.14;
        p.vy = Math.max(p.vy, clamp((2.4 + vzM * 0.33) * bounceBoost, 3.0, 8.6));
        p.y = Math.max(p.y, 0.12);
        p.vz = Math.max(3.6, vzM * 0.66);
        p.vx = clamp((vxM + Math.sin(logAngle) * vzM * 0.35 * bounceBoost) / WORLD_HALF_WIDTH, -maxVx, maxVx);
        p.tiltVel += (logAngle >= 0 ? 1 : -1) * (4.2 + vzM * 0.16) * bounceBoost;
        p.stunTimer = 0.22;
        this._emit('cheese_hit', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });

        if (this.fragile) {
          const rawDmg = 8 + vzM * 0.95;
          this._applyCheeseDamage(p, rawDmg, p.x, p.z, p.y + 0.32);
        }
      } else if (obs.type === 'hay') {
        // Spongy compressed straw bale: soft elastic shoulder graze or buoyant spring vault (0 chip damage!)
        obs.hitFlash = 0.25;
        p.lastHitObsId = obs.id;
        p.hitObsCooldown = 0.24;

        const sideFrac = Math.abs(dxM) / Math.max(0.1, obsRm + CHEESE_RADIUS_M);
        const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
        if (sideFrac > 0.66) {
          p.vx = clamp((vxM + pushDir * (2.6 + vzM * 0.14) * bounceBoost) / WORLD_HALF_WIDTH, -maxVx, maxVx);
          p.vy = Math.max(p.vy, clamp(3.4 + vzM * 0.16, 3.6, 6.4));
          p.vz = Math.max(5.8, vzM * 0.84);
          p.tiltVel += pushDir * 5.0;
        } else {
          p.vy = Math.max(p.vy, clamp((3.4 + vzM * 0.27) * bounceBoost, 4.4, 8.4));
          p.vz = Math.max(6.0, vzM * 0.78);
          p.vx = clamp((vxM + pushDir * 1.4) / WORLD_HALF_WIDTH, -maxVx, maxVx);
          p.tiltVel += pushDir * 3.4;
        }
        p.y = Math.max(p.y, 0.12);
        this._emit('cheese_bounce', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
      } else if (obs.type === 'bump') {
        // Smooth grassy hillside mogul: pure ski-jump parabolic lift preserving forward speed (0 chip damage!)
        obs.hitFlash = 0.20;
        p.lastHitObsId = obs.id;
        p.hitObsCooldown = 0.28;

        if (p.vy <= 2.4) {
          p.vy = clamp((2.0 + vzM * 0.34) * bounceBoost, 3.0, 8.8);
          p.y = Math.max(p.y, 0.10);
          p.vz = Math.max(6.5, vzM * 0.94);
          this._emit('cheese_bounce', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
        }
      } else if (obs.category === 'slow') {
        if (p.y <= 0.4) {
          obs.hitFlash = 0.20;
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
      if (this.elapsed - t > 3.5) p.obstacleDodges.delete(obsId);
    }
  }

  _handleCheeseVsCheese() {
    const a = this.players[0];
    const b = this.players[1];
    if (!a || !b || !a.alive || !b.alive) return;
    if (a.bumpCooldown > 0 || b.bumpCooldown > 0) return;

    const dz = Math.abs(a.z - b.z);
    const dx = b.x - a.x;
    const dy = Math.abs(a.y - b.y);
    const minDistX = CHEESE_RADIUS_X * 2.2;
    const maxVx = 7.8 / WORLD_HALF_WIDTH;

    if (dz < CHEESE_RADIUS_Z * 2.1 && Math.abs(dx) < minDistX && dy < 0.75) {
      const dir = dx === 0 ? 1 : Math.sign(dx);
      const overlap = minDistX - Math.abs(dx);
      a.x = clamp(a.x - dir * overlap * 0.55, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
      b.x = clamp(b.x + dir * overlap * 0.55, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);

      const vaM = a.vx * WORLD_HALF_WIDTH;
      const vbM = b.vx * WORLD_HALF_WIDTH;
      const relM = (vaM - vbM) * dir;
      const jM = Math.max(5.2, relM * 0.94 + 2.8);

      const aAggressor = Math.abs(vaM) >= Math.abs(vbM);
      a.vx = clamp((vaM - dir * jM) / WORLD_HALF_WIDTH, -maxVx, maxVx);
      b.vx = clamp((vbM + dir * jM) / WORLD_HALF_WIDTH, -maxVx, maxVx);
      a.vy = Math.max(a.vy, 2.4);
      b.vy = Math.max(b.vy, 2.4);
      a.tiltVel -= dir * 6.5;
      b.tiltVel += dir * 6.5;
      a.bumpCooldown = 0.3;
      b.bumpCooldown = 0.3;

      if (aAggressor) a.bumps += 1;
      else b.bumps += 1;

      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;
      this._emit('cheese_bump', {
        x: midX,
        z: midZ,
        aggressor: aAggressor ? 0 : 1,
      });

      // In Fragile 2P mode, body-checking your rival chips both cheeses (defender takes harder hit!)
      if (this.fragile) {
        const baseDmg = 10 + Math.abs(relM) * 1.5;
        this._applyCheeseDamage(a, aAggressor ? baseDmg * 0.65 : baseDmg, a.x, a.z, a.y + 0.32);
        this._applyCheeseDamage(b, aAggressor ? baseDmg : baseDmg * 0.65, b.x, b.z, b.y + 0.32);
      }
    }
  }

  _updateHumans() {
    const alivePlayers = this.players.filter((p) => p.alive);
    if (alivePlayers.length === 0) return;

    // 1.0-second head start on the starting line before humans launch!
    if (!this.humansReleased) {
      if (this.elapsed < 1.0) {
        return;
      }
      this.humansReleased = true;
      for (const h of this.humans) {
        if (h.state === 'waiting') {
          h.state = 'chasing';
          h.vz = 7.4; // realistic standing-start sprint -> cheese earns clean opening lead!
        }
      }
      this._emit('humans_released', {});
    }

    const timeDrive = clamp(this.elapsed / 140, 0, 1) * 0.44;
    const spurtDrive = this.phase === 'last_spurt'
      ? 2.0 + this.lastSpurtTime * 0.36
      : 0;
    if (this.lastPackDiveAt === undefined) this.lastPackDiveAt = -10;

    for (const h of this.humans) {
      if (h.state === 'celebrating' || h.state === 'waiting') continue;
      if (h.dominoCooldown > 0) h.dominoCooldown = Math.max(0, h.dominoCooldown - DT);
      if (h.diveCooldown > 0) h.diveCooldown = Math.max(0, h.diveCooldown - DT);
      if (h.bushTimer > 0) h.bushTimer = Math.max(0, h.bushTimer - DT);

      h.stridePhase += DT * (h.state === 'chasing' ? clamp(h.vz * 0.86, 4, 24) : 4);

      if (h.y > 0 || h.vy !== 0) {
        h.vy -= AIR_GRAVITY_Y * DT;
        h.y += h.vy * DT;
        if (h.y <= 0) {
          h.y = 0;
          if (h.state === 'diving') {
            // Whiffed Superman dive -> realistic inertia bounce & faceplant tumble-skid across the grass!
            h.state = 'recovery';
            h.stateTimer = 1.45;
            h.vy = 2.4;
            h.y = 0.04;
            h.vx *= 0.86;
            h.vz = Math.max(4.5, h.vz * 0.70);
            h.tumbleRot = 0;
            const spinSign = Math.abs(h.vx) > 0.02 ? Math.sign(h.vx) : (h.id % 2 === 0 ? 1 : -1);
            h.tumbleSpin = spinSign * (6.8 + clamp(h.vz * 0.22, 0, 4.5));
            this._emit('human_dive_whiff', { id: h.id, x: h.x, z: h.z });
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
        h.vz *= 0.994;
        if (h.stateTimer <= 0 && h.y <= 0.05) {
          h.state = 'recovery';
          h.stateTimer = 1.35;
          h.tumbleRot = 0;
          h.tumbleSpin = (h.id % 2 === 0 ? 1 : -1) * 6.5;
          this._emit('human_dive_whiff', { id: h.id, x: h.x, z: h.z });
        }
        continue;
      }

      if (h.state === 'recovery') {
        h.stateTimer -= DT;
        h.tumbleRot += h.tumbleSpin * DT;
        h.tumbleSpin *= 0.93;
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        h.vx *= 0.94;
        h.z += h.vz * DT;
        h.vz *= 0.935;
        // Fast skidding whiffed divers can slam into obstacles along their slide path!
        if (h.stateTimer > 0.55 && h.vz > 6.5) {
          this._handleHumanObstacles(h);
        }
        if (h.stateTimer <= 0 && h.y <= 0.05) {
          h.state = 'chasing';
          h.vz = Math.max(h.vz, 7.2);
          h.tumbleRot = 0;
          h.tumbleSpin = 0;
          h.diveCooldown = 2.25;
        }
        continue;
      }

      if (h.state === 'tumbled' || h.state === 'mudded') {
        h.stateTimer -= DT;
        h.tumbleRot += h.tumbleSpin * DT;
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
        h.vx *= h.y > 0.1 ? 0.99 : 0.91;
        h.z += h.vz * DT;
        h.vz = h.vz * (h.y > 0.1 ? 0.992 : 0.92) + (h.y <= 0.1 ? 0.6 * DT : 0);

        if (h.stateTimer <= 0 && h.y <= 0.05) {
          h.state = 'chasing';
          h.vz = Math.max(h.vz, 7.0);
          h.tumbleRot = 0;
          h.tumbleSpin = 0;
          h.lastHitObsId = -1;
          h.lastTumbledBySlot = null;
        }
        continue;
      }

      let target = alivePlayers[0];
      if (alivePlayers.length === 2) {
        const d0 = Math.abs(alivePlayers[0].z - h.z) + Math.abs(alivePlayers[0].x - h.x) * WORLD_HALF_WIDTH * 0.85;
        const d1 = Math.abs(alivePlayers[1].z - h.z) + Math.abs(alivePlayers[1].x - h.x) * WORLD_HALF_WIDTH * 0.85;
        target = d0 < d1 ? alivePlayers[0] : alivePlayers[1];
      }
      h.targetSlot = target.slot;

      let distBehind = target.z - h.z;

      // Off-screen stranded safety net: ONLY if knocked >52m behind, rejoin off-screen so nobody vanishes forever
      if (distBehind > 52.0) {
        h.z = target.z - 22.0;
        h.x = clamp(target.x + h.formationSpread, -0.84, 0.84);
        h.vz = Math.max(h.vz, target.vz + 2.5);
        h.vx = 0;
        h.lastHitObsId = -1;
        distBehind = target.z - h.z;
      }

      const latGapM = Math.abs(target.x - h.x) * WORLD_HALF_WIDTH;

      // Predictive, ballistically accurate Superman dive lunge in staggered waves!
      // Triggers inside real airborne reach (<3.15m) with a readable 0.56s hang arc & 0.42s lateral lead:
      // straight runners get reliably caught, while crisp feints/brake-cuts send divers flying past one by one!
      if (
        this.elapsed > 2.2 &&
        this.elapsed - this.lastPackDiveAt > 0.45 &&
        h.diveCooldown <= 0 &&
        distBehind > 0.2 &&
        distBehind < 3.15 &&
        latGapM < 2.25 &&
        target.y < 0.85
      ) {
        this.lastPackDiveAt = this.elapsed;
        h.state = 'diving';
        h.stateTimer = 0.58;
        h.diveCooldown = 2.2;
        const aimLeadX = clamp(target.x + target.vx * 0.42, -0.94, 0.94);
        const dxToLeadM = (aimLeadX - h.x) * WORLD_HALF_WIDTH;
        const diveVxM = clamp(dxToLeadM * 2.55, -6.8, 6.8);
        h.vx = diveVxM / WORLD_HALF_WIDTH;
        h.vz = Math.max(h.vz, target.vz) + clamp(distBehind * 1.05 + 1.55, 2.7, 4.9);
        h.vy = 4.35;
        h.y = 0.16;
        h.yaw = clamp(-Math.atan2(diveVxM, Math.max(3.5, h.vz)), -1.05, 1.05);
        this._emit('human_dive', { id: h.id, x: h.x, z: h.z });
        continue;
      }

      // Straight-line pursuit faster than full-UP cheese (~21.5 m/s vs ~20.65 m/s early):
      // - Going straight + holding UP gets caught in ~10-15s (150-220m)!
      // - Sharp sideways cutting on steep grass slows sprinting humans (humanCarveDrag),
      //   so active feinting & obstacle baiting let skilled players push all the way toward 2,000m!
      const trig = localSlopeTrig(h.z);
      let sprintThrust = (0.94 + timeDrive + spurtDrive) * h.stridePower;
      if (h.bushTimer > 0) {
        sprintThrust -= 6.2;
      } else if (distBehind > 9.5) {
        sprintThrust += clamp((distBehind - 9.5) * 0.26, 0, 3.8);
      } else if (distBehind < 0.25) {
        // Overshot ahead of the cheese (e.g. from a brake-feint!) — must brake hard to drop back!
        sprintThrust = -12.5;
      }

      const grav = GRAVITY_SLOPE * trig.sin;
      const drag = AIR_DRAG_COEFF * 1.02 * h.vz * Math.abs(h.vz);
      const sharpCutM = Math.max(0, Math.abs(h.vx * WORLD_HALF_WIDTH) - 1.4);
      const humanCarveDrag = sharpCutM * 0.78;
      const az = grav + sprintThrust - drag - humanCarveDrag;
      const maxHumanVz = distBehind > 12.0 ? 27.5 : 26.2;
      h.vz = clamp(h.vz + az * DT, 2.5, maxHumanVz);
      h.z += h.vz * DT;

      // Pre-steer lateral personal-space repulsion so running chasers fan out cleanly without piling up!
      let repelX = 0;
      for (const other of this.humans) {
        if (other.id === h.id || other.state === 'celebrating') continue;
        const oz = h.z - other.z;
        if (Math.abs(oz) > 2.2) continue;
        const ox = (h.x - other.x) * WORLD_HALF_WIDTH;
        const d = Math.hypot(ox, oz);
        if (d > 0.001 && d < 1.85) {
          const push = (1.85 - d) / 1.85;
          repelX += ((ox / d) * push * 2.6) / WORLD_HALF_WIDTH;
        }
      }

      // Off-screen obstacle avoidance (distBehind > 11m ONLY):
      // Recovering chasers weave around off-screen rocks so they reliably rejoin the chase,
      // while on-screen chasers (<=11m) stay 100% trappable by the player!
      let avoidX = 0;
      if (distBehind > 11.0) {
        for (const obs of this.obstacles) {
          const odz = obs.z - h.z;
          if (odz <= 0 || odz > 9.5) continue;
          const odx = h.x - obs.x;
          const clearance = obs.rx + HUMAN_RADIUS_X + 0.85 / WORLD_HALF_WIDTH;
          if (Math.abs(odx) < clearance) {
            const steerDir = odx === 0 ? (obs.x > 0 ? -1 : 1) : Math.sign(odx);
            avoidX += steerDir * (clearance - Math.abs(odx)) * 1.8;
          }
        }
      }

      // Realistic downhill sprinting lateral inertia: faster humans have wider turning arcs,
      // making fake-then-cut feints and obstacle-baiting deeply rewarding!
      const spreadFactor = clamp((distBehind - 4.0) / 5.5, 0, 1);
      const aimX = clamp(target.x + h.formationSpread * spreadFactor + repelX + avoidX, -0.88, 0.88);
      const maxChaseVx = 4.55 / WORLD_HALF_WIDTH;
      const desiredVx = clamp((aimX - h.x) * 2.15, -maxChaseVx, maxChaseVx);
      const dvx = desiredVx - h.vx;
      const speedInertia = clamp(1.06 - h.vz / 34, 0.46, 0.94);
      const maxStep = h.maxLatAccel * speedInertia * DT;
      h.vx += clamp(dvx, -maxStep, maxStep);
      h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
      const targetYaw = clamp(-Math.atan2(h.vx * WORLD_HALF_WIDTH, Math.max(4.0, h.vz)) * 0.65, -0.55, 0.55);
      h.yaw += (targetYaw - (h.yaw || 0)) * 0.25;

      // Only trigger obstacle crashes when on-screen / near the action (distBehind <= 16m)
      // so recovering off-screen chasers never get permanently stuck behind the camera!
      if (distBehind <= 16.0) {
        this._handleHumanObstacles(h);
      }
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
        h.bushTimer = 0.85;
        continue;
      }

      h.lastHitObsId = obs.id;
      const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
      const impactSpeed = clamp(h.vz / 16, 0.65, 1.35);

      if (obs.category === 'hard') {
        h.state = 'tumbled';
        h.stateTimer = 1.35;
        h.vx = (pushDir * (5.2 + this.rng() * 2.6) * impactSpeed) / WORLD_HALF_WIDTH;
        h.vz = -1.5 * impactSpeed;
        h.vy = (7.6 + this.rng() * 1.8) * impactSpeed;
        h.y = 0.15;
        h.tumbleSpin = pushDir * (11 + this.rng() * 5);
      } else if (obs.category === 'bounce') {
        h.state = 'tumbled';
        h.stateTimer = 1.45;
        h.vx = (pushDir * (4.2 + this.rng() * 2.4)) / WORLD_HALF_WIDTH;
        h.vz = 1.5 * impactSpeed;
        h.vy = (11.0 + this.rng() * 1.8) * impactSpeed;
        h.y = 0.2;
        h.tumbleSpin = pushDir * (13 + this.rng() * 5);
      } else if (obs.category === 'mud') {
        h.state = 'mudded';
        h.stateTimer = 1.15;
        h.vx *= 0.2;
        h.vz = Math.max(2.5, h.vz * 0.28);
        h.vy = 2.5;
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
          if (p.z > obs.z && p.z - obs.z < 12.0 && Math.abs(p.x - obs.x) * WORLD_HALF_WIDTH < 3.0) {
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

  // 4-Pass pairwise circle collision separation -> zero overlapping arms/torsos even in crowded 10+ packs!
  _resolveHumanCollisions() {
    const minDist = HUMAN_RADIUS_M * 2.22; // ~1.24m center-to-center
    const n = this.humans.length;

    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < n; i++) {
        const a = this.humans[i];
        if (a.state === 'celebrating') continue;
        for (let j = i + 1; j < n; j++) {
          const b = this.humans[j];
          if (b.state === 'celebrating') continue;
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

            // Domino chain knockdown (including fast-skidding whiffed divers crashing into teammates!)
            const aHazardous = a.state === 'tumbled' || (a.state === 'recovery' && a.stateTimer > 0.45 && a.vz > 8.5);
            const bHazardous = b.state === 'tumbled' || (b.state === 'recovery' && b.stateTimer > 0.45 && b.vz > 8.5);
            if (aHazardous && b.state === 'chasing' && b.dominoCooldown <= 0) {
              this._triggerDomino(a, b, nx);
            } else if (bHazardous && a.state === 'chasing' && a.dominoCooldown <= 0) {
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
    victim.dominoCooldown = 1.7;
    const pushDir = Math.abs(dirX) > 0.15 ? Math.sign(dirX) : (this.rng() < 0.5 ? -1 : 1);
    const maxDominoVx = 7.5 / WORLD_HALF_WIDTH;
    victim.vx = clamp((pushDir * (4.8 + this.rng() * 2.4)) / WORLD_HALF_WIDTH, -maxDominoVx, maxDominoVx);
    victim.vz = Math.min(victim.vz * 0.3, -1.0);
    victim.vy = 6.8 + this.rng() * 1.5;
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

      // Air-immunity rule: bouncing cheese cannot be grabbed!
      if (p.y > 0.65) continue;

      for (const h of this.humans) {
        if (h.state !== 'chasing' && h.state !== 'diving') continue;
        // True 3D arc check: at the high peak of a Superman leap, a well-timed brake-feint lets the diver sail right over the wheel!
        if (h.state === 'diving' && h.y - p.y > 0.54) continue;
        const relZ = p.z - h.z;
        const dx = Math.abs(p.x - h.x);

        // Directional dive grab: outstretched hands ahead grab cleanly, while brake-feints slip behind overshooting heels!
        const inZ = h.state === 'diving'
          ? (relZ > -0.38 && relZ < CHEESE_RADIUS_Z + 0.70)
          : (Math.abs(relZ) < CHEESE_RADIUS_Z + HUMAN_RADIUS_Z * 0.80);
        const reachX = CHEESE_RADIUS_X + HUMAN_RADIUS_X * 0.66;

        if (inZ && dx < reachX) {
          p.alive = false;
          p.endReason = 'caught';
          p.caughtAtZ = Math.round(p.z * 10) / 10;
          p.caughtByHuman = h.id;

          // Position celebrating chaser cleanly slightly behind cheese & hoist cheese overhead!
          // Nudge clear of any overlapping bush/rock/log/hay so the close-up shot stays clean!
          let spotX = p.x;
          let spotZ = p.z - 0.35;
          for (const obs of this.obstacles) {
            if (obs.category === 'mud') continue;
            if (Math.abs(obs.z - spotZ) < obs.rz + 0.65 && Math.abs(obs.x - spotX) < obs.rx + 0.24) {
              const side = spotX >= obs.x ? 1 : -1;
              spotX = clamp(obs.x + side * (obs.rx + 0.26), -HILL_HALF_WIDTH + HUMAN_RADIUS_X, HILL_HALF_WIDTH - HUMAN_RADIUS_X);
              p.x = spotX;
            }
          }
          h.state = 'celebrating';
          h.x = spotX;
          h.z = spotZ;
          h.y = 0;
          p.y = 1.72; // hoisted triumphantly above chaser's hands!
          p.vx = 0;
          p.vz = 0;
          p.vy = 0;

          if (this.solo) {
            this.phase = 'capturing';
            this.captureTimer = 0.95;
            this.captureInfo = { kind: 'caught', humanId: h.id, slot: 0, x: p.x, z: p.z };
            this.winnerSlot = null;
            this._emit('player_caught', {
              caughtSlot: 0,
              winnerSlot: null,
              distance: p.caughtAtZ,
              lastSpurt: false,
            });
            break;
          }

          const other = this.players[1 - p.slot];

          if (this.phase === 'playing') {
            if (other && other.alive) {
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
              this.phase = 'capturing';
              this.captureTimer = 0.95;
              this.captureInfo = { kind: 'caught', humanId: h.id, slot: p.slot, x: p.x, z: p.z };
              this.winnerSlot = this.players[0].caughtAtZ >= this.players[1].caughtAtZ ? 0 : 1;
              this.loserSlot = 1 - this.winnerSlot;
              this._emit('player_caught', {
                caughtSlot: p.slot,
                winnerSlot: this.winnerSlot,
                distance: p.caughtAtZ,
                lastSpurt: false,
              });
            }
          } else if (this.phase === 'last_spurt') {
            this.phase = 'capturing';
            this.captureTimer = 0.95;
            this.captureInfo = { kind: 'caught', humanId: h.id, slot: p.slot, x: p.x, z: p.z };
            this._emit('player_caught', {
              caughtSlot: p.slot,
              winnerSlot: this.winnerSlot,
              distance: p.caughtAtZ,
              lastSpurt: false,
            });
          }
          break;
        }
      }
    }
  }

  getResultSummary() {
    return {
      solo: this.solo,
      fragile: this.fragile,
      winnerSlot: this.winnerSlot,
      loserSlot: this.loserSlot,
      players: this.players.map((p) => ({
        slot: p.slot,
        name: p.name,
        distance: Math.round((p.alive ? p.z : p.caughtAtZ) * 10) / 10,
        blocks: p.blocks,
        bumps: p.bumps,
        hp: Math.round(p.hp),
        endReason: p.endReason || 'caught',
        won: !this.solo && p.slot === this.winnerSlot,
      })),
    };
  }

  getSnapshot() {
    const leadZ = Math.max(...this.players.map((p) => p.z));
    const minZ = Math.min(...this.players.map((p) => p.z));

    const visibleObs = [];
    for (const o of this.obstacles) {
      if (o.z >= minZ - 18 && o.z <= leadZ + 110) {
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
      so: this.solo ? 1 : 0,
      fg: this.fragile ? 1 : 0,
      ph: this.phase,
      cd: Math.ceil(Math.max(0, this.countdownTimer)),
      w: this.winnerSlot,
      cp: this.captureInfo,
      p: this.players.map((p) => ({
        s: p.slot,
        n: p.name,
        x: Math.round(p.x * 10000) / 10000,
        vx: Math.round(p.vx * 1000) / 1000,
        z: Math.round(p.z * 1000) / 1000,
        vz: Math.round(p.vz * 1000) / 1000,
        y: Math.round(p.y * 1000) / 1000,
        sp: Math.round(p.spin * 1000) / 1000,
        tl: Math.round(p.tilt * 1000) / 1000,
        jy: Math.round(p.joyY * 100) / 100,
        md: p.mudTimer > 0 ? 1 : 0,
        bs: p.bushTimer > 0 ? 1 : 0,
        st: p.stunTimer > 0 ? 1 : 0,
        hp: Math.round(p.hp),
        sh: p.shattered ? 1 : 0,
        al: p.alive ? 1 : 0,
        cz: p.caughtAtZ,
        bl: p.blocks,
        bm: p.bumps,
      })),
      h: this.humans.map((h) => ({
        id: h.id,
        x: Math.round(h.x * 10000) / 10000,
        z: Math.round(h.z * 1000) / 1000,
        y: Math.round(h.y * 1000) / 1000,
        ya: Math.round((h.yaw || 0) * 1000) / 1000,
        s: h.state,
        r: Math.round(h.tumbleRot * 1000) / 1000,
        ph: Math.round(h.stridePhase * 1000) / 1000,
        c: h.style,
      })),
      o: visibleObs,
      e: this.events,
    };
  }
}
