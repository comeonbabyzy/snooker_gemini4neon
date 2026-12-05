import {
  SPEC,
  POCKETS,
  PHYS_BOUNDS,
  ROLLING_DECEL,
  SLIDE_SPIN_ACCEL,
  SIDE_SPIN_DECAY,
  BALL_RESTITUTION,
  CUSHION_RESTITUTION
} from './constants.js';

export function closestPointOnSegment(px, pz, x1, z1, x2, z2) {
  const vx = x2 - x1;
  const vz = z2 - z1;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-12) return { x: x1, z: z1 };
  let t = ((px - x1) * vx + (pz - z1) * vz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return { x: x1 + vx * t, z: z1 + vz * t };
}

export function computeCueVelocity(angle, power, spinX, spinY) {
  // 真实斯诺克出杆速度：轻推 ~0.45 m/s，大力开球 ~5.8 m/s
  const speed = 0.42 + Math.pow(power, 1.32) * 5.35;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const spinStrength = spinY * speed * 0.95;
  return {
    vx: dx * speed,
    vz: dz * speed,
    spinX: dx * spinStrength,
    spinZ: dz * spinStrength,
    sideSpin: spinX * speed * 1.1
  };
}

/**
 * 纯 2D 斯诺克刚体物理单子步（零 Three.js / DOM / Audio 依赖）
 * 主线程 stepPhysics 与 AI 智能指导 Web Worker 共用此函数，确保预测与实打 100% 一致。
 */
export function stepPhysicsSubstep(balls, dt, callbacks = null) {
  const R = SPEC.ballRadius;
  const R2 = R * R;
  const D = SPEC.ballDiameter;
  const D2 = D * D;
  const headless = !!(callbacks && callbacks.headless);

  // 1. 位置积分、高低杆自旋作用、滚动摩擦、落袋与库边/袋角碰撞
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.state === 'POCKETED') continue;

    if (b.state === 'DROPPING') {
      if (headless) {
        b.state = 'POCKETED';
        continue;
      }
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const p = b.pocket;
      const dx = b.x - p.cx;
      const dz = b.z - p.cz;
      const dist = Math.hypot(dx, dz);
      const maxR = Math.max(0.005, p.r - R * 0.78);
      if (dist > maxR && dist > 1e-6) {
        const nx = dx / dist;
        const nz = dz / dist;
        b.x = p.cx + nx * maxR;
        b.z = p.cz + nz * maxR;
        const vn = b.vx * nx + b.vz * nz;
        if (vn > 0) {
          b.vx -= 1.35 * vn * nx;
          b.vz -= 1.35 * vn * nz;
        }
      }
      if (b.y < -0.255) {
        b.state = 'POCKETED';
        b.vx = b.vy = b.vz = 0;
        if (callbacks && callbacks.onDropFinish) callbacks.onDropFinish(b);
      }
      continue;
    }

    // ACTIVE 状态：位置积分
    b.x += b.vx * dt;
    b.z += b.vz * dt;

    // 高低杆纵向自旋与台泥摩擦交互（产生真实高杆跟进与低杆缩杆拉回）
    const spinMag = Math.hypot(b.spinX, b.spinZ);
    if (spinMag > 0.002) {
      const transfer = Math.min(spinMag, SLIDE_SPIN_ACCEL * dt);
      const sxDir = b.spinX / spinMag;
      const szDir = b.spinZ / spinMag;
      b.vx += sxDir * transfer;
      b.vz += szDir * transfer;
      b.spinX -= sxDir * transfer * 1.15;
      b.spinZ -= szDir * transfer * 1.15;
    } else {
      b.spinX = 0;
      b.spinZ = 0;
    }

    // 侧旋随时间温和衰减
    if (Math.abs(b.sideSpin) > 0.001) {
      b.sideSpin *= Math.max(0, 1 - SIDE_SPIN_DECAY * dt);
    } else {
      b.sideSpin = 0;
    }

    // 台泥滚动摩擦
    const spd = Math.hypot(b.vx, b.vz);
    if (spd > 0.0001) {
      const extraLow = spd < 0.11 ? 0.22 : 0;
      const decel = (ROLLING_DECEL + extraLow) * dt;
      if ((spd <= decel || spd < 0.011) && spinMag < 0.012) {
        b.vx = 0;
        b.vz = 0;
      } else {
        const scale = Math.max(0, (spd - decel) / spd);
        b.vx *= scale;
        b.vz *= scale;
      }
    }

    // 2. 检测是否越过 6 个袋口落球弧线（Fall Line）
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi];
      const dx = b.x - p.cx;
      const dz = b.z - p.cz;
      if (dx * dx + dz * dz < (p.r - 0.003) * (p.r - 0.003)) {
        if (headless) {
          b.state = 'POCKETED';
          b.vx = b.vz = b.spinX = b.spinZ = b.sideSpin = 0;
        } else {
          b.state = 'DROPPING';
          b.pocket = p;
          b.vx *= 0.42;
          b.vz *= 0.42;
          b.vy = -0.18;
          b.spinX = b.spinZ = b.sideSpin = 0;
        }
        if (callbacks && callbacks.onPocket) callbacks.onPocket(b, p);
        break;
      }
    }
    if (b.state !== 'ACTIVE') continue;

    // 3. 与 6 段平直库边 + 袋喉斜墙碰撞
    const segs = PHYS_BOUNDS.segments;
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const cp = closestPointOnSegment(b.x, b.z, seg.x1, seg.z1, seg.x2, seg.z2);
      const dx = b.x - cp.x;
      const dz = b.z - cp.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < R2 && distSq > 1e-12) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        b.x += nx * (R - dist);
        b.z += nz * (R - dist);

        const vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          const impact = -vn;
          b.vx -= (1 + CUSHION_RESTITUTION) * vn * nx;
          b.vz -= (1 + CUSHION_RESTITUTION) * vn * nz;
          if (Math.abs(b.sideSpin) > 0.01) {
            const tx = -nz;
            const tz = nx;
            const sideKick = b.sideSpin * Math.min(1.0, impact * 0.45 + 0.15) * 0.38;
            b.vx += tx * sideKick;
            b.vz += tz * sideKick;
            b.sideSpin *= 0.55;
          }
          b.spinX *= 0.65;
          b.spinZ *= 0.65;
          if (impact > 0.06 && callbacks && callbacks.onCushionHit) {
            callbacks.onCushionHit(impact);
          }
        }
      }
    }

    // 4. 与 12 个精确圆弧库角碰撞
    const knuckles = PHYS_BOUNDS.knuckles;
    for (let ki = 0; ki < knuckles.length; ki++) {
      const kn = knuckles[ki];
      const dx = b.x - kn.x;
      const dz = b.z - kn.z;
      const minD = R + kn.r;
      const distSq = dx * dx + dz * dz;
      if (distSq < minD * minD && distSq > 1e-12) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        b.x += nx * (minD - dist);
        b.z += nz * (minD - dist);

        const vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          const impact = -vn;
          b.vx -= (1 + CUSHION_RESTITUTION * 0.94) * vn * nx;
          b.vz -= (1 + CUSHION_RESTITUTION * 0.94) * vn * nz;
          if (impact > 0.05 && callbacks && callbacks.onCushionHit) {
            callbacks.onCushionHit(impact * 0.9);
          }
        }
      }
    }
  }

  // 5. 球与球精确弹性碰撞
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.state !== 'ACTIVE') continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.state !== 'ACTIVE') continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < D2 && distSq > 1e-12) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;

        if (callbacks && callbacks.onBallCollision) {
          callbacks.onBallCollision(a, b);
        }

        const overlap = (D - dist) * 0.502;
        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;
        if (velAlongNormal < 0) {
          const impulse = -(1 + BALL_RESTITUTION) * velAlongNormal * 0.5;
          a.vx -= impulse * nx;
          a.vz -= impulse * nz;
          b.vx += impulse * nx;
          b.vz += impulse * nz;

          if (Math.abs(velAlongNormal) > 0.04 && callbacks && callbacks.onBallHit) {
            callbacks.onBallHit(-velAlongNormal);
          }
        }
      }
    }
  }
}

/**
 * 无头物理快进推演：供 AI 智能指导与 AI 对手预测进袋及母球停位
 */
export function simulateShotHeadless(snapshotBalls, angle, power, spinX, spinY, recordPath = false) {
  const simBalls = snapshotBalls.map((b) => ({
    id: b.id,
    type: b.type,
    value: b.value,
    state: b.state,
    x: b.x,
    z: b.z,
    vx: 0,
    vz: 0,
    spinX: 0,
    spinZ: 0,
    sideSpin: 0
  }));

  const cue = simBalls.find((b) => b.type === 'cue');
  if (!cue || cue.state !== 'ACTIVE') {
    return { simBalls, cue, firstHitId: null, pocketedIds: [], cuePath: [] };
  }

  const initVel = computeCueVelocity(angle, power, spinX, spinY);
  cue.vx = initVel.vx;
  cue.vz = initVel.vz;
  cue.spinX = initVel.spinX;
  cue.spinZ = initVel.spinZ;
  cue.sideSpin = initVel.sideSpin;

  let firstHitId = null;
  const pocketedIds = [];
  const cuePath = recordPath ? [[cue.x, cue.z]] : null;

  const callbacks = {
    headless: true,
    onBallCollision(a, b) {
      if (!firstHitId) {
        if (a === cue) firstHitId = b.id;
        else if (b === cue) firstHitId = a.id;
      }
    },
    onPocket(b) {
      pocketedIds.push(b.id);
    }
  };

  const dt = 1 / 180;
  const maxSteps = 1400;

  for (let step = 0; step < maxSteps; step++) {
    stepPhysicsSubstep(simBalls, dt, callbacks);

    let anyMoving = false;
    for (let i = 0; i < simBalls.length; i++) {
      const b = simBalls[i];
      if (b.state === 'ACTIVE') {
        if (Math.hypot(b.vx, b.vz) > 0.012 || Math.hypot(b.spinX, b.spinZ) > 0.014) {
          anyMoving = true;
          break;
        }
      }
    }

    if (recordPath && step % 6 === 0 && cue.state === 'ACTIVE') {
      cuePath.push([cue.x, cue.z]);
    }
    if (!anyMoving) break;
  }

  if (recordPath && cue.state === 'ACTIVE') {
    cuePath.push([cue.x, cue.z]);
  }

  return { simBalls, cue, firstHitId, pocketedIds, cuePath };
}
