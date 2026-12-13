import {
  SPEC,
  POCKETS,
  PHYS_BOUNDS,
  PHYS_FIXED_DT,
  ROLLING_DECEL,
  SLIDE_FRICTION_ACCEL,
  SIDE_SPIN_DECAY,
  BALL_RESTITUTION,
  CUSHION_RESTITUTION,
  CUSHION_TANGENT_FRICTION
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
  // 加塞轻微偏杆 (squirt)
  const squirt = -spinX * 0.0045 * Math.min(1, power + 0.25);
  const effAngle = angle + squirt;
  const dx = Math.cos(effAngle);
  const dz = Math.sin(effAngle);
  // spinX / spinZ 存储球的实际滚动等效线速度 (ω × R)：
  // 中杆 (spinY=0) 出杆瞬间为纯滑动 (roll=0)，短距离定杆，长距离随台泥摩擦过渡为自然滚动并跟进；
  // 高杆 (spinY>0) 初始前旋跟进，低杆 (spinY<0) 初始倒旋缩杆。
  const rollFactor = spinY >= 0 ? spinY * 1.45 : spinY * 1.40;
  return {
    vx: dx * speed,
    vz: dz * speed,
    spinX: dx * speed * rollFactor,
    spinZ: dz * speed * rollFactor,
    sideSpin: spinX * speed * 1.15
  };
}

/**
 * 纯 2D 斯诺克刚体物理单子步（零 Three.js / DOM / Audio 依赖）
 * 主线程固定步长累加器与 AI 智能指导 Web Worker 共用 PHYS_FIXED_DT 与此函数，确保预测与实打 100% 一致。
 */
export function stepPhysicsSubstep(balls, dt, callbacks = null) {
  const R = SPEC.ballRadius;
  const R2 = R * R;
  const D = SPEC.ballDiameter;
  const D2 = D * D;
  const headless = !!(callbacks && callbacks.headless);

  // 1. 位置积分、滑动→自然滚动摩擦交互、落袋与库边/袋角碰撞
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

    // 滑动→自然滚动状态转换（刚体球 I = 2/5 mR^2 => Δroll = 2.5 * Δv）
    const slipX = b.vx - b.spinX;
    const slipZ = b.vz - b.spinZ;
    const slipMag = Math.hypot(slipX, slipZ);

    if (slipMag > 0.004) {
      const dv = SLIDE_FRICTION_ACCEL * dt;
      const maxDv = slipMag / 3.5;
      const actualDv = Math.min(dv, maxDv);
      const sx = slipX / slipMag;
      const sz = slipZ / slipMag;
      b.vx -= sx * actualDv;
      b.vz -= sz * actualDv;
      b.spinX += sx * actualDv * 2.5;
      b.spinZ += sz * actualDv * 2.5;
      if (actualDv >= maxDv - 1e-9) {
        b.spinX = b.vx;
        b.spinZ = b.vz;
      }
    } else {
      // 纯滚动阶段：施加真实羊毛台泥滚动阻力
      const spd = Math.hypot(b.vx, b.vz);
      if (spd > 0.0001) {
        const extraLow = spd < 0.11 ? 0.22 : 0;
        const decel = (ROLLING_DECEL + extraLow) * dt;
        if (spd <= decel || spd < 0.011) {
          b.vx = 0;
          b.vz = 0;
          b.spinX = 0;
          b.spinZ = 0;
        } else {
          const scale = (spd - decel) / spd;
          b.vx *= scale;
          b.vz *= scale;
          b.spinX = b.vx;
          b.spinZ = b.vz;
        }
      } else {
        b.vx = b.vz = b.spinX = b.spinZ = 0;
      }
    }

    // 侧旋随时间温和衰减
    if (Math.abs(b.sideSpin) > 0.001) {
      b.sideSpin *= Math.max(0, 1 - SIDE_SPIN_DECAY * dt);
    } else {
      b.sideSpin = 0;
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

    // 3. 与 6 段平直库边 + 袋喉斜墙碰撞（含切向摩擦与侧旋反弹）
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
          const tx = -nz;
          const tz = nx;
          const vt = b.vx * tx + b.vz * tz;

          // 法向弹性反弹
          b.vx -= (1 + CUSHION_RESTITUTION) * vn * nx;
          b.vz -= (1 + CUSHION_RESTITUTION) * vn * nz;

          // 切向库边摩擦损耗
          const tangentLoss = vt * CUSHION_TANGENT_FRICTION;
          b.vx -= tangentLoss * tx;
          b.vz -= tangentLoss * tz;

          // 侧旋吃库反射变化
          if (Math.abs(b.sideSpin) > 0.01) {
            const sideKick = b.sideSpin * Math.min(1.0, impact * 0.45 + 0.15) * 0.36;
            b.vx += tx * sideKick;
            b.vz += tz * sideKick;
            b.sideSpin *= 0.52;
          }

          // 滚动分量碰库后法向衰减反转、切向保留
          const rn = b.spinX * nx + b.spinZ * nz;
          const rt = b.spinX * tx + b.spinZ * tz;
          b.spinX = (-rn * 0.35) * nx + (rt * 0.82) * tx;
          b.spinZ = (-rn * 0.35) * nz + (rt * 0.82) * tz;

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
          b.spinX *= 0.7;
          b.spinZ *= 0.7;
          if (impact > 0.05 && callbacks && callbacks.onCushionHit) {
            callbacks.onCushionHit(impact * 0.9);
          }
        }
      }
    }
  }

  // 5. 球与球精确弹性碰撞（双轮迭代减少开球多球同时接触的顺序偏差 + 轻微摩擦带球 throw）
  for (let iter = 0; iter < 2; iter++) {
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

          if (iter === 0 && callbacks && callbacks.onBallCollision) {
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

            // 轻微切向碰撞摩擦 (cut-induced & spin-induced throw)
            const tx = -nz;
            const tz = nx;
            const vt = (a.vx - b.vx) * tx + (a.vz - b.vz) * tz;
            const spinDiff = (a.sideSpin - b.sideSpin) * 0.04;
            const throwImpulse = Math.max(-0.08, Math.min(0.08, (vt * 0.025 + spinDiff) * Math.min(1, impulse)));
            a.vx -= throwImpulse * tx * 0.5;
            a.vz -= throwImpulse * tz * 0.5;
            b.vx += throwImpulse * tx * 0.5;
            b.vz += throwImpulse * tz * 0.5;

            if (iter === 0 && Math.abs(velAlongNormal) > 0.04 && callbacks && callbacks.onBallHit) {
              callbacks.onBallHit(-velAlongNormal);
            }
          }
        }
      }
    }
  }
}

/**
 * 无头物理快进推演：供 AI 智能指导与 AI 对手预测进袋及母球停位
 * 与主线程使用完全一致的 PHYS_FIXED_DT，确保预测结果零偏差。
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

  const dt = PHYS_FIXED_DT;
  const maxSteps = 2200;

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

    if (recordPath && step % 8 === 0 && cue.state === 'ACTIVE') {
      cuePath.push([cue.x, cue.z]);
    }
    if (!anyMoving) break;
  }

  if (recordPath && cue.state === 'ACTIVE') {
    cuePath.push([cue.x, cue.z]);
  }

  return { simBalls, cue, firstHitId, pocketedIds, cuePath };
}
