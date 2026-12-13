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
  // 真实斯诺克出杆速度（匹配 0.13 m/s^2 赛级台泥）：极轻触球 ~0.22 m/s，中等走位 ~2.1 m/s，全力开球 ~5.1 m/s
  const p = Math.max(0, Math.min(1, power));
  const speed = 0.22 + Math.pow(p, 1.38) * 4.88;
  // 加塞轻微偏杆 (squirt)
  const squirt = -spinX * 0.0045 * Math.min(1, p + 0.25);
  const effAngle = angle + squirt;
  const dx = Math.cos(effAngle);
  const dz = Math.sin(effAngle);
  // spinX / spinZ 存储球的实际滚动等效线速度 (ω × R)：
  // 中杆 (spinY=0) 出杆瞬间为纯滑动 (roll=0)，短距离定杆，长距离随台泥摩擦过渡为自然滚动并跟进；
  // 高杆 (spinY>0) 初始前旋跟进，低杆 (spinY<0) 初始倒旋缩杆。
  const rollFactor = spinY >= 0 ? spinY * 1.55 : spinY * 1.55;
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
 * 主线程固定步长累加器、实时走位预演与 AI 智能指导 Web Worker 共用 PHYS_FIXED_DT 与此函数，确保预测与实打 100% 一致。
 */
export function stepPhysicsSubstep(balls, dt, callbacks = null) {
  const R = SPEC.ballRadius;
  const R2 = R * R;
  const D = SPEC.ballDiameter;
  const D2 = D * D;
  const headless = !!(callbacks && callbacks.headless);
  const segs = PHYS_BOUNDS.segments;
  const knuckles = PHYS_BOUNDS.knuckles;
  const nBalls = balls.length;

  // 1. 位置积分、滑动→自然滚动摩擦交互、落袋与库边/袋角碰撞
  for (let i = 0; i < nBalls; i++) {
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

    // 完全静止的球跳过昂贵的几何检测（物理 100% 等价，大幅加速实时走位预演与 AI 推演）
    if (b.vx === 0 && b.vz === 0 && b.spinX === 0 && b.spinZ === 0) {
      if (Math.abs(b.sideSpin) > 0.001) {
        b.sideSpin *= Math.max(0, 1 - SIDE_SPIN_DECAY * dt);
        if (Math.abs(b.sideSpin) <= 0.001) b.sideSpin = 0;
      }
      continue;
    }

    // ACTIVE 状态：位置积分
    b.x += b.vx * dt;
    b.z += b.vz * dt;

    // 滑动→自然滚动状态转换（刚体球 I = 2/5 mR^2 => Δroll = 2.5 * Δv）
    const slipX = b.vx - b.spinX;
    const slipZ = b.vz - b.spinZ;
    const slipMagSq = slipX * slipX + slipZ * slipZ;

    if (slipMagSq > 1.6e-5) {
      const slipMag = Math.sqrt(slipMagSq);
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
      // 纯滚动阶段：恒定真实赛级羊毛台泥滚动减速度 ROLLING_DECEL (0.13 m/s^2)，移除突变低速急刹
      const spdSq = b.vx * b.vx + b.vz * b.vz;
      if (spdSq > 1e-8) {
        const spd = Math.sqrt(spdSq);
        const extraSettle = spd < 0.035 ? 0.025 : 0;
        const decel = (ROLLING_DECEL + extraSettle) * dt;
        if (spd <= decel || spd < 0.008) {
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
      const pr = p.r - 0.003;
      if (dx * dx + dz * dz < pr * pr) {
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

    // 3. 与 6 段平直库边 + 袋喉斜墙碰撞（含切向摩擦与侧旋反弹，内联最近点计算零 GC）
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const svx = seg.x2 - seg.x1;
      const svz = seg.z2 - seg.z1;
      const lenSq = svx * svx + svz * svz;
      let cpx = seg.x1;
      let cpz = seg.z1;
      if (lenSq >= 1e-12) {
        let t = ((b.x - seg.x1) * svx + (b.z - seg.z1) * svz) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        cpx += svx * t;
        cpz += svz * t;
      }
      const dx = b.x - cpx;
      const dz = b.z - cpz;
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

          // 侧旋吃库反射变化（右手系面对顶库 nx=0,nz=+1 时 (-tx,-tz)=(+1,0) 为右侧，使右塞向右、左塞向左弹射）
          if (Math.abs(b.sideSpin) > 0.01) {
            const sideKick = b.sideSpin * Math.min(1.0, impact * 0.45 + 0.16) * 0.38;
            b.vx -= tx * sideKick;
            b.vz -= tz * sideKick;
            b.sideSpin *= 0.56;
          }

          // 滚动分量碰库后法向衰减反转、切向保留
          const rn = b.spinX * nx + b.spinZ * nz;
          const rt = b.spinX * tx + b.spinZ * tz;
          b.spinX = (-rn * 0.35) * nx + (rt * 0.82) * tx;
          b.spinZ = (-rn * 0.35) * nz + (rt * 0.82) * tz;

          if (impact > 0.06 && callbacks && callbacks.onCushionHit) {
            callbacks.onCushionHit(impact, b);
          }
        }
      }
    }

    // 4. 与 12 个精确圆弧库角碰撞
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
            callbacks.onCushionHit(impact * 0.9, b);
          }
        }
      }
    }
  }

  // 5. 球与球精确弹性碰撞（双轮迭代减少开球多球同时接触的顺序偏差 + 轻微摩擦带球 throw）
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < nBalls; i++) {
      const a = balls[i];
      if (a.state !== 'ACTIVE') continue;
      const aMoving = a.vx !== 0 || a.vz !== 0;
      for (let j = i + 1; j < nBalls; j++) {
        const b = balls[j];
        if (b.state !== 'ACTIVE') continue;
        if (!aMoving && b.vx === 0 && b.vz === 0) continue;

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
  const maxSteps = 4200; // ~17.5s，匹配 0.13 m/s^2 真实赛级台泥完整停稳

  for (let step = 0; step < maxSteps; step++) {
    stepPhysicsSubstep(simBalls, dt, callbacks);

    let anyMoving = false;
    for (let i = 0; i < simBalls.length; i++) {
      const b = simBalls[i];
      if (b.state === 'ACTIVE') {
        if (b.vx !== 0 || b.vz !== 0 || b.spinX !== 0 || b.spinZ !== 0) {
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

/**
 * 实时瞄准走位与母球停止区物理预演：
 * 与主循环共用完全一致的 PHYS_FIXED_DT (240 Hz) 与 stepPhysicsSubstep，
 * 根据当前瞄准角、力度、击球点（高低杆/左右塞）零误差推演目标球轨迹、母球走位弧线与最终停止位置。
 */
export function simulateAimPreview(snapshotBalls, angle, power, spinX, spinY) {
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
    return null;
  }

  const initVel = computeCueVelocity(angle, power, spinX, spinY);
  cue.vx = initVel.vx;
  cue.vz = initVel.vz;
  cue.spinX = initVel.spinX;
  cue.spinZ = initVel.spinZ;
  cue.sideSpin = initVel.sideSpin;

  let firstHitBall = null;
  let impactCuePos = null;
  let impactTargetPos = null;
  let cuePocketed = false;
  let targetPocketed = false;
  let cuePocketPos = null;
  let cueBounceCount = 0;
  let cueTravelDist = 0;

  const cuePathBefore = [[cue.x, cue.z]];
  const cuePathAfter = [];
  const targetPath = [];

  let prevCueX = cue.x;
  let prevCueZ = cue.z;
  let lastCueRecX = cue.x;
  let lastCueRecZ = cue.z;
  let lastTargetRecX = 0;
  let lastTargetRecZ = 0;

  const callbacks = {
    headless: true,
    onBallCollision(a, b) {
      if (!firstHitBall && (a === cue || b === cue)) {
        firstHitBall = a === cue ? b : a;
        impactCuePos = [cue.x, cue.z];
        impactTargetPos = [firstHitBall.x, firstHitBall.z];
        cuePathBefore.push([cue.x, cue.z]);
        cuePathAfter.push([cue.x, cue.z]);
        targetPath.push([firstHitBall.x, firstHitBall.z]);
        lastCueRecX = cue.x;
        lastCueRecZ = cue.z;
        lastTargetRecX = firstHitBall.x;
        lastTargetRecZ = firstHitBall.z;
        cueTravelDist = 0;
      } else if (firstHitBall && (a === cue || b === cue)) {
        cuePathAfter.push([cue.x, cue.z]);
        lastCueRecX = cue.x;
        lastCueRecZ = cue.z;
      } else if (firstHitBall && (a === firstHitBall || b === firstHitBall)) {
        targetPath.push([firstHitBall.x, firstHitBall.z]);
        lastTargetRecX = firstHitBall.x;
        lastTargetRecZ = firstHitBall.z;
      }
    },
    onCushionHit(_impact, ball) {
      if (ball === cue) {
        cueBounceCount++;
        const arr = firstHitBall ? cuePathAfter : cuePathBefore;
        arr.push([cue.x, cue.z]);
        lastCueRecX = cue.x;
        lastCueRecZ = cue.z;
      } else if (ball === firstHitBall && firstHitBall) {
        targetPath.push([firstHitBall.x, firstHitBall.z]);
        lastTargetRecX = firstHitBall.x;
        lastTargetRecZ = firstHitBall.z;
      }
    },
    onPocket(b, pocket) {
      if (b === cue) {
        cuePocketed = true;
        cuePocketPos = [pocket.cx, pocket.cz];
        const arr = firstHitBall ? cuePathAfter : cuePathBefore;
        arr.push([pocket.cx, pocket.cz]);
      } else if (b === firstHitBall) {
        targetPocketed = true;
        targetPath.push([pocket.cx, pocket.cz]);
      }
    }
  };

  const dt = PHYS_FIXED_DT;
  const maxSteps = 4200;

  for (let step = 0; step < maxSteps; step++) {
    stepPhysicsSubstep(simBalls, dt, callbacks);

    if (cue.state === 'ACTIVE') {
      cueTravelDist += Math.hypot(cue.x - prevCueX, cue.z - prevCueZ);
      prevCueX = cue.x;
      prevCueZ = cue.z;

      if (Math.hypot(cue.x - lastCueRecX, cue.z - lastCueRecZ) >= 0.022) {
        const arr = firstHitBall ? cuePathAfter : cuePathBefore;
        arr.push([cue.x, cue.z]);
        lastCueRecX = cue.x;
        lastCueRecZ = cue.z;
      }
    }

    if (firstHitBall && firstHitBall.state === 'ACTIVE') {
      if (Math.hypot(firstHitBall.x - lastTargetRecX, firstHitBall.z - lastTargetRecZ) >= 0.024) {
        targetPath.push([firstHitBall.x, firstHitBall.z]);
        lastTargetRecX = firstHitBall.x;
        lastTargetRecZ = firstHitBall.z;
      }
    }

    const cueMoving =
      cue.state === 'ACTIVE' &&
      (cue.vx !== 0 || cue.vz !== 0 || cue.spinX !== 0 || cue.spinZ !== 0);
    const targetMoving =
      firstHitBall &&
      firstHitBall.state === 'ACTIVE' &&
      (firstHitBall.vx !== 0 || firstHitBall.vz !== 0 || firstHitBall.spinX !== 0 || firstHitBall.spinZ !== 0);

    if (!cueMoving && (!targetMoving || targetPath.length >= 70)) {
      let threatNearCue = false;
      if (cue.state === 'ACTIVE') {
        for (let i = 0; i < simBalls.length; i++) {
          const b = simBalls[i];
          if (b === cue || b.state !== 'ACTIVE') continue;
          if (b.vx === 0 && b.vz === 0) continue;
          if (Math.hypot(b.x - cue.x, b.z - cue.z) < 0.45) {
            threatNearCue = true;
            break;
          }
        }
      }
      if (!threatNearCue) break;
    }
  }

  if (cue.state === 'ACTIVE') {
    const arr = firstHitBall ? cuePathAfter : cuePathBefore;
    const last = arr[arr.length - 1];
    if (!last || Math.hypot(cue.x - last[0], cue.z - last[1]) > 0.002) {
      arr.push([cue.x, cue.z]);
    }
  }
  if (firstHitBall && firstHitBall.state === 'ACTIVE') {
    const last = targetPath[targetPath.length - 1];
    if (!last || Math.hypot(firstHitBall.x - last[0], firstHitBall.z - last[1]) > 0.002) {
      targetPath.push([firstHitBall.x, firstHitBall.z]);
    }
  }

  const cueEnd = cuePocketed && cuePocketPos ? cuePocketPos : [cue.x, cue.z];

  return {
    firstHitId: firstHitBall ? firstHitBall.id : null,
    impactCuePos,
    impactTargetPos,
    cuePathBefore,
    cuePathAfter,
    targetPath,
    cueEnd,
    cuePocketed,
    targetPocketed,
    cueTravelDist,
    cueBounceCount
  };
}
