/**
 * Authoritative 2-Player Cooper's Hill Cheese Rolling Physics Engine
 *
 * World coordinates:
 * - x: lateral position across hill width [-1.0, 1.0] (where 1.0 = ~5.2m half-width)
 * - z: downhill distance in meters (0 -> infinity)
 * - y: height above hill surface in meters (0 = rolling on grass)
 */

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const HILL_HALF_WIDTH = 1.0;
export const CHEESE_RADIUS_X = 0.085;
export const CHEESE_RADIUS_Z = 0.65;
export const HUMAN_RADIUS_X = 0.095;
export const HUMAN_RADIUS_Z = 0.72;

// Obstacle templates (immovable fixed obstacles on Cooper's Hill)
export const OBSTACLE_DEFS = {
  rock: {
    type: 'rock',
    category: 'hard',
    rx: 0.135,
    rz: 0.9,
    height: 1.0,
    weight: 30,
  },
  stump: {
    type: 'stump',
    category: 'hard',
    rx: 0.125,
    rz: 0.85,
    height: 0.9,
    weight: 26,
  },
  hay: {
    type: 'hay',
    category: 'bounce',
    rx: 0.15,
    rz: 1.0,
    height: 1.05,
    weight: 22,
  },
  bump: {
    type: 'bump',
    category: 'bounce',
    rx: 0.17,
    rz: 1.15,
    height: 0.65,
    weight: 14,
  },
  mud: {
    type: 'mud',
    category: 'mud',
    rx: 0.21,
    rz: 1.65,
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
    this.events = []; // per-tick transient FX/sound events sent to clients

    this.players = [0, 1].map((slot) => {
      const info = playersInfo[slot] || {};
      return {
        slot,
        name: info.name || (slot === 0 ? 'レッドチーズ' : 'ブルーチーズ'),
        x: slot === 0 ? -0.32 : 0.32,
        vx: 0,
        z: 0,
        vz: 13.5,
        y: 0,
        vy: 0,
        spin: 0,
        tilt: 0,
        // Swipe input state
        targetX: null,      // optional drag target
        lateralImpulse: 0,  // queued lateral swipe impulse
        speedTrim: 0,       // -1 (brake) .. 0 (neutral) .. +1 (boost)
        speedTrimTimer: 0,  // smoothly decays back toward 0 if player doesn't refresh? Actually stays latched or gently decays!
        stunTimer: 0,
        mudTimer: 0,
        bumpCooldown: 0,
        alive: true,
        caughtAtZ: 0,
        caughtByHuman: null,
        blocks: 0,
        bumps: 0,
        obstacleDodges: new Map(), // obsId -> timestamp when dodged tightly
      };
    });

    // Spawn 7 chasing humans slightly behind start line
    this.humans = HUMAN_STYLES.map((style, idx) => {
      const laneOffset = -0.68 + (idx / (HUMAN_STYLES.length - 1)) * 1.36;
      return {
        id: idx + 1,
        x: laneOffset,
        vx: 0,
        z: -5.2 - (idx % 3) * 1.35,
        vz: 13.0,
        y: 0,
        vy: 0,
        state: 'chasing', // chasing | tumbled | mudded | celebrating
        stateTimer: 0,
        tumbleRot: 0,
        tumbleSpin: 0,
        stridePhase: idx * 1.1,
        targetSlot: idx % 2,
        skillLag: 0.42 + (idx % 3) * 0.14, // reaction lag so sharp swerves trick them into obstacles!
        speedBonus: (idx % 3 === 0 ? 0.55 : idx % 3 === 1 ? 0.25 : -0.15),
        style,
        lastHitObsId: -1,
      };
    });

    // Pre-generate initial stretch of hill obstacles
    this._generateObstaclesUpTo(180);
  }

  applyInput(slot, msg) {
    const p = this.players[slot];
    if (!p || !p.alive) return;

    // Continuous smooth lateral steering velocity or swipe impulse
    if (typeof msg.steer === 'number' && Number.isFinite(msg.steer)) {
      // Direct lateral velocity nudge from finger slide (normalized -1..1)
      p.lateralImpulse = clamp(p.lateralImpulse + msg.steer, -2.8, 2.8);
    }

    if (typeof msg.flickX === 'number' && Number.isFinite(msg.flickX)) {
      p.vx = clamp(p.vx + clamp(msg.flickX, -1.6, 1.6), -2.4, 2.4);
    }

    if (typeof msg.speedTrim === 'number' && Number.isFinite(msg.speedTrim)) {
      // Swipe up -> +1 (slight acceleration), swipe down -> -1 (slight deceleration)
      p.speedTrim = clamp(msg.speedTrim, -1, 1);
      p.speedTrimTimer = 2.6; // holds gently for 2.6s then eases back to neutral
    }
  }

  _emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  _generateObstaclesUpTo(targetZ) {
    while (this.generatedUntilZ < targetZ) {
      // Progressively tighten spacing as players roll deeper down the hill
      const progress = clamp(this.generatedUntilZ / 650, 0, 1);
      const minGap = 9.5 - progress * 3.8; // 9.5m -> 5.7m
      const maxGap = 15.0 - progress * 5.2; // 15m -> 9.8m
      const gap = minGap + this.rng() * (maxGap - minGap);
      this.generatedUntilZ += gap;

      const z = this.generatedUntilZ;
      // Decide how many obstacles in this row (1 or 2; rarely 3 at high distance, always leaving wide navigable space)
      let count = 1;
      const roll = this.rng();
      if (roll < 0.34 + progress * 0.24) count = 2;
      else if (progress > 0.45 && roll > 0.90) count = 3;

      const placedXs = [];
      for (let i = 0; i < count; i++) {
        const def = pickObstacleType(this.rng);
        let x = 0;
        let ok = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          x = (this.rng() * 2 - 1) * (HILL_HALF_WIDTH - def.rx - 0.06);
          // Keep enough horizontal clearance between obstacles in the same row so cheeses always have a path
          if (placedXs.every((px) => Math.abs(px - x) > 0.48)) {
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

    // Generate upcoming obstacles & prune far-behind obstacles
    this._generateObstaclesUpTo(leadZ + 170);
    const pruneZ = minAliveZ - 42;
    if (this.obstacles.length > 0 && this.obstacles[0].z < pruneZ) {
      this.obstacles = this.obstacles.filter((o) => o.z >= pruneZ);
    }

    // Update obstacle hit flash timers
    for (const obs of this.obstacles) {
      if (obs.hitFlash > 0) obs.hitFlash = Math.max(0, obs.hitFlash - DT);
    }

    // Base downhill rolling speed ramps gently with distance
    const distProgress = clamp(leadZ / 900, 0, 1);
    const baseCheeseSpeed = 14.5 + distProgress * 9.0; // 14.5 m/s -> 23.5 m/s

    // 1. Update Cheeses
    for (const p of this.players) {
      if (!p.alive) continue;

      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - DT);
      if (p.mudTimer > 0) p.mudTimer = Math.max(0, p.mudTimer - DT);
      if (p.bumpCooldown > 0) p.bumpCooldown = Math.max(0, p.bumpCooldown - DT);

      if (p.speedTrimTimer > 0) {
        p.speedTrimTimer = Math.max(0, p.speedTrimTimer - DT);
        if (p.speedTrimTimer === 0) {
          p.speedTrim = 0;
        }
      }

      // Apply swipe lateral impulse smoothly (diminished slightly while airborne or stunned)
      const controlFactor = p.stunTimer > 0 ? 0.35 : p.y > 0.15 ? 0.55 : 1.0;
      if (Math.abs(p.lateralImpulse) > 0.001) {
        const applied = p.lateralImpulse * 0.52;
        p.vx = clamp(p.vx + applied * controlFactor, -2.5, 2.5);
        p.lateralImpulse *= 0.42;
      }

      // Smooth lateral friction / rolling resistance
      const lateralDrag = p.mudTimer > 0 ? 0.84 : p.y > 0.1 ? 0.96 : 0.88;
      p.vx *= lateralDrag;
      p.x += p.vx * DT;

      // Hill edge fences: gently bounce back in bounds
      const maxX = HILL_HALF_WIDTH - CHEESE_RADIUS_X;
      if (p.x < -maxX) {
        p.x = -maxX;
        p.vx = Math.abs(p.vx) * 0.45 + 0.25;
      } else if (p.x > maxX) {
        p.x = maxX;
        p.vx = -Math.abs(p.vx) * 0.45 - 0.25;
      }

      // Target forward speed: subtle acceleration/deceleration from up/down swipe ("気持ち程度")
      // +12% on up swipe, -13% on down swipe
      const trimMultiplier = p.speedTrim > 0
        ? 1 + p.speedTrim * 0.12
        : 1 + p.speedTrim * 0.13;
      const mudMultiplier = p.mudTimer > 0 ? 0.68 : 1.0;
      const targetVz = baseCheeseSpeed * trimMultiplier * mudMultiplier;

      // Smoothly accelerate/recover toward targetVz
      const accelRate = p.vz < targetVz ? 6.2 : 4.0;
      p.vz += (targetVz - p.vz) * clamp(accelRate * DT, 0, 1);

      // Advance downhill
      p.z += p.vz * DT;
      p.spin += p.vz * DT * 2.2;
      p.tilt += (clamp(p.vx * 0.22, -0.35, 0.35) - p.tilt) * 0.25;

      // Vertical bounce physics (from hay bales / bumps)
      if (p.y > 0 || p.vy !== 0) {
        p.vy -= 26.0 * DT; // snappy arcade gravity
        p.y += p.vy * DT;
        if (p.y <= 0) {
          p.y = 0;
          if (Math.abs(p.vy) > 3.2) {
            p.vy = -p.vy * 0.28; // mini secondary cheese bounce!
          } else {
            p.vy = 0;
          }
        }
      }

      // Check fixed obstacle collisions & tight near-misses (for Lure Block tracking!)
      this._handleCheeseObstacles(p);
    }

    // 2. Cheese-vs-Cheese Body Check Collision!
    this._handleCheeseVsCheese();

    // 3. Update Chasing Humans
    this._updateHumans(baseCheeseSpeed);

    // 4. Check if Humans Catch a Cheese
    this._checkCaptures();

    return this.getSnapshot();
  }

  _handleCheeseObstacles(p) {
    for (const obs of this.obstacles) {
      const dz = obs.z - p.z;
      // Track tight last-second dodges just as the cheese passes the obstacle
      if (dz < 0 && dz > -1.2) {
        const dx = Math.abs(p.x - obs.x);
        if (dx > obs.rx + CHEESE_RADIUS_X * 0.6 && dx < obs.rx + 0.36) {
          if (!p.obstacleDodges.has(obs.id)) {
            p.obstacleDodges.set(obs.id, this.elapsed);
          }
        }
      }

      if (Math.abs(dz) > obs.rz + CHEESE_RADIUS_Z) continue;
      const dx = p.x - obs.x;
      const minDistX = obs.rx + CHEESE_RADIUS_X;
      if (Math.abs(dx) > minDistX) continue;

      // If cheese is flying high above the obstacle, it clears it!
      if (p.y > obs.height + 0.15) continue;

      // Hit fixed obstacle! (Obstacle never moves; cheese bounces/launches/slows)
      obs.hitFlash = 0.25;

      if (obs.category === 'hard') {
        // Rock or tree stump: strong lateral bounce + sharp speed loss + slight hop
        const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
        p.x = clamp(obs.x + pushDir * (minDistX + 0.03), -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
        p.vx = pushDir * (1.75 + this.rng() * 0.45);
        p.vz = Math.max(4.5, p.vz * 0.46);
        p.vy = Math.max(p.vy, 4.2);
        p.y = Math.max(p.y, 0.06);
        p.stunTimer = 0.36;
        this._emit('cheese_hit', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
      } else if (obs.category === 'bounce') {
        // Hay bale or grassy bump: launches cheese high into the air & nudges laterally!
        if (p.vy <= 2.0) {
          const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);
          p.vy = obs.type === 'hay' ? 11.2 : 9.8;
          p.y = Math.max(p.y, 0.12);
          p.vx = clamp(p.vx + pushDir * 0.85, -2.2, 2.2);
          p.vz = Math.max(8.5, p.vz * 0.86);
          this._emit('cheese_bounce', { slot: p.slot, kind: obs.type, x: p.x, z: p.z });
        }
      } else if (obs.category === 'mud') {
        // Mud puddle: sticky deceleration & splash!
        if (p.y <= 0.1) {
          const wasMudded = p.mudTimer > 0.5;
          p.mudTimer = 1.05;
          p.vz = Math.min(p.vz, p.vz * 0.88);
          if (!wasMudded) {
            this._emit('cheese_mud', { slot: p.slot, x: p.x, z: p.z });
          }
        }
      }
    }

    // Expire old dodge entries (> 2.5s)
    for (const [obsId, t] of p.obstacleDodges) {
      if (this.elapsed - t > 2.5) p.obstacleDodges.delete(obsId);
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
    const minDistX = CHEESE_RADIUS_X * 2.15;

    if (dz < CHEESE_RADIUS_Z * 1.9 && Math.abs(dx) < minDistX && dy < 0.9) {
      const dir = dx === 0 ? 1 : Math.sign(dx);
      const overlap = minDistX - Math.abs(dx);
      a.x = clamp(a.x - dir * overlap * 0.55, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);
      b.x = clamp(b.x + dir * overlap * 0.55, -HILL_HALF_WIDTH + CHEESE_RADIUS_X, HILL_HALF_WIDTH - CHEESE_RADIUS_X);

      // Transfer lateral momentum with punchy arcade bump!
      const relVx = a.vx - b.vx;
      const impulse = Math.max(1.25, Math.abs(relVx) * 0.95 + 0.9);
      const aStronger = Math.abs(a.vx) >= Math.abs(b.vx);

      a.vx = clamp(-dir * impulse * (aStronger ? 0.65 : 1.25), -2.6, 2.6);
      b.vx = clamp(dir * impulse * (aStronger ? 1.25 : 0.65), -2.6, 2.6);
      a.vy = Math.max(a.vy, 2.8);
      b.vy = Math.max(b.vy, 2.8);
      a.bumpCooldown = 0.32;
      b.bumpCooldown = 0.32;

      if (aStronger) a.bumps += 1;
      else b.bumps += 1;

      this._emit('cheese_bump', {
        x: (a.x + b.x) * 0.5,
        z: (a.z + b.z) * 0.5,
        aggressor: aStronger ? 0 : 1,
      });
    }
  }

  _updateHumans(baseCheeseSpeed) {
    const alivePlayers = this.players.filter((p) => p.alive);
    if (alivePlayers.length === 0) return;

    // Pressure rises gradually over time, and intensifies sharply during Last Spurt!
    const timePressure = clamp(this.elapsed / 95, 0, 1) * 1.35;
    const spurtBoost = this.phase === 'last_spurt'
      ? 1.85 + this.lastSpurtTime * 0.32
      : 0;

    for (const h of this.humans) {
      if (h.state === 'celebrating') continue;

      h.stridePhase += DT * (h.state === 'chasing' ? 14 : 5);

      // Vertical physics for tumbling/launched humans
      if (h.y > 0 || h.vy !== 0) {
        h.vy -= 22.0 * DT;
        h.y += h.vy * DT;
        if (h.y <= 0) {
          h.y = 0;
          if (Math.abs(h.vy) > 3.0) {
            h.vy = -h.vy * 0.35;
          } else {
            h.vy = 0;
          }
        }
      }

      if (h.state === 'tumbled' || h.state === 'mudded') {
        h.stateTimer -= DT;
        h.tumbleRot += h.tumbleSpin * DT;
        h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + 0.06, HILL_HALF_WIDTH - 0.06);
        h.vx *= 0.94;
        h.z += h.vz * DT;
        h.vz *= 0.94;
        if (h.stateTimer <= 0 && h.y <= 0.05) {
          h.state = 'chasing';
          h.tumbleRot = 0;
          h.tumbleSpin = 0;
          h.lastHitObsId = -1;
        }
        continue;
      }

      // Choose target cheese: nearest alive cheese (with preference for assigned slot if close)
      let target = alivePlayers[0];
      if (alivePlayers.length === 2) {
        const d0 = Math.abs(alivePlayers[0].z - h.z) + Math.abs(alivePlayers[0].x - h.x) * 4.5;
        const d1 = Math.abs(alivePlayers[1].z - h.z) + Math.abs(alivePlayers[1].x - h.x) * 4.5;
        target = d0 < d1 ? alivePlayers[0] : alivePlayers[1];
      }
      h.targetSlot = target.slot;

      // Rubber-banding so humans stay an exciting threat without teleporting unfairly:
      const distBehind = target.z - h.z;
      let desiredVz = baseCheeseSpeed + 0.35 + h.speedBonus + timePressure + spurtBoost;
      if (distBehind > 16) {
        // Too far behind after getting blocked -> sprint hard to rejoin the pack
        desiredVz += Math.min(8.5, (distBehind - 16) * 0.55);
      } else if (distBehind < -1.5) {
        // Overshot ahead of cheese -> slow down to intercept
        desiredVz = baseCheeseSpeed * 0.72;
      }

      h.vz += (desiredVz - h.vz) * clamp(3.4 * DT, 0, 1);
      h.z += h.vz * DT;

      // Chase target cheese laterally WITH deliberate reaction lag so player swerves can lure humans into obstacles!
      const desiredX = target.x;
      const steerGain = 2.6 / h.skillLag;
      const desiredVx = clamp((desiredX - h.x) * steerGain, -1.55, 1.55);
      h.vx += (desiredVx - h.vx) * clamp((4.2 / h.skillLag) * DT, 0, 1);
      h.x = clamp(h.x + h.vx * DT, -HILL_HALF_WIDTH + 0.08, HILL_HALF_WIDTH - 0.08);

      // Check fixed obstacle collisions for this human!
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

      // Human slammed into fixed obstacle!!
      h.lastHitObsId = obs.id;
      obs.hitFlash = 0.3;

      const pushDir = dx === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(dx);

      if (obs.category === 'hard') {
        h.state = 'tumbled';
        h.stateTimer = 1.35;
        h.vx = pushDir * (1.5 + this.rng() * 0.9);
        h.vz = -2.8; // knocked backward!
        h.vy = 8.5 + this.rng() * 2.5;
        h.y = 0.15;
        h.tumbleSpin = pushDir * (11 + this.rng() * 5);
      } else if (obs.category === 'bounce') {
        h.state = 'tumbled';
        h.stateTimer = 1.45;
        h.vx = pushDir * (1.1 + this.rng() * 0.8);
        h.vz = 1.2;
        h.vy = 13.5 + this.rng() * 2.0; // launched sky-high!
        h.y = 0.2;
        h.tumbleSpin = pushDir * (14 + this.rng() * 5);
      } else if (obs.category === 'mud') {
        h.state = 'mudded';
        h.stateTimer = 1.15;
        h.vx *= 0.2;
        h.vz = Math.max(2.0, h.vz * 0.22);
        h.vy = 2.6;
        h.y = 0.05;
        h.tumbleSpin = pushDir * 4.5;
      }

      // Check if either player lured this human into the obstacle (dodged tightly recently!)
      let blockerSlot = null;
      for (const p of this.players) {
        if (!p.alive) continue;
        if (p.obstacleDodges.has(obs.id)) {
          blockerSlot = p.slot;
          p.blocks += 1;
          break;
        }
      }
      // Fallback credit if a player is right ahead of this obstacle within ~9m and dodged cleanly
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

  _checkCaptures() {
    // Grace period for first 1.5s so start is fair
    if (this.elapsed < 1.5) return;

    for (const p of this.players) {
      if (!p.alive) continue;

      for (const h of this.humans) {
        if (h.state !== 'chasing') continue;
        const dz = Math.abs(p.z - h.z);
        const dx = Math.abs(p.x - h.x);

        // If human reaches cheese (and cheese isn't soaring high overhead)
        if (dz < 1.05 && dx < CHEESE_RADIUS_X + HUMAN_RADIUS_X * 0.95 && p.y < 1.25) {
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
              // 1st cheese caught -> Winner decided! Survivor enters Last Spurt!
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
              // Both caught simultaneously on exact same tick
              this.phase = 'finished';
              this.winnerSlot = this.players[0].caughtAtZ >= this.players[1].caughtAtZ ? 0 : 1;
              this.loserSlot = 1 - this.winnerSlot;
              this._emit('match_finished', this.getResultSummary());
            }
          } else if (this.phase === 'last_spurt') {
            // Survivor finally caught -> Match complete!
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

    // Only transmit visible obstacles around the active players to keep WebSocket packets tiny!
    const visibleObs = [];
    for (const o of this.obstacles) {
      if (o.z >= minZ - 14 && o.z <= leadZ + 115) {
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
