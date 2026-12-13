import { SPEC, POCKETS, SPOTS, COLOR_ORDER, PHYS_BOUNDS } from '../constants.js';
import { simulateShotHeadless } from '../physics-core.js';

export function isPathClear(simBalls, x1, z1, x2, z2, ignoreIdA, ignoreIdB) {
  const D = SPEC.ballDiameter;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return true;
  const ux = dx / len;
  const uz = dz / len;
  for (let i = 0; i < simBalls.length; i++) {
    const b = simBalls[i];
    if (b.id === ignoreIdA || b.id === ignoreIdB || b.state !== 'ACTIVE') continue;
    const ocx = b.x - x1;
    const ocz = b.z - z1;
    const proj = ocx * ux + ocz * uz;
    if (proj <= 0 || proj >= len) continue;
    const perp = Math.abs(ocx * uz - ocz * ux);
    if (perp < D * 0.97) return false;
  }
  return true;
}

function knuckleClearance(x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return 0.1;
  const ux = dx / len;
  const uz = dz / len;
  let minMargin = 0.2;
  const knuckles = PHYS_BOUNDS.knuckles;
  for (let i = 0; i < knuckles.length; i++) {
    const kn = knuckles[i];
    const ocx = kn.x - x1;
    const ocz = kn.z - z1;
    const proj = ocx * ux + ocz * uz;
    if (proj <= 0.01 || proj >= len + 0.02) continue;
    const perp = Math.abs(ocx * uz - ocz * ux);
    const margin = perp - (kn.r + SPEC.ballRadius);
    if (margin < minMargin) minMargin = margin;
  }
  return minMargin;
}

export function getLegalTargets(simBalls, targetStage, seqColorIndex, freeBallActive = false) {
  const out = [];
  const seqColor = COLOR_ORDER[seqColorIndex];
  for (let i = 0; i < simBalls.length; i++) {
    const b = simBalls[i];
    if (b.state !== 'ACTIVE' || b.type === 'cue') continue;
    if (freeBallActive) {
      out.push(b);
      continue;
    }
    if (targetStage === 'RED' && b.type === 'red') out.push(b);
    else if (targetStage === 'ANY_COLOR' && b.type !== 'red') out.push(b);
    else if (targetStage === 'COLOR_SEQ' && b.type === seqColor) out.push(b);
  }
  return out;
}

function getNextStageInfo(simBalls, currentStage, seqColorIndex) {
  let redsLeft = 0;
  for (let i = 0; i < simBalls.length; i++) {
    if (simBalls[i].type === 'red' && simBalls[i].state === 'ACTIVE') redsLeft++;
  }
  if (currentStage === 'RED') {
    return { stage: 'ANY_COLOR', seqIdx: seqColorIndex };
  }
  if (currentStage === 'ANY_COLOR') {
    if (redsLeft > 0) return { stage: 'RED', seqIdx: seqColorIndex };
    return { stage: 'COLOR_SEQ', seqIdx: 0 };
  }
  let nextIdx = seqColorIndex + 1;
  while (nextIdx < COLOR_ORDER.length) {
    const c = COLOR_ORDER[nextIdx];
    if (simBalls.some((b) => b.type === c && b.state === 'ACTIVE')) break;
    nextIdx++;
  }
  return { stage: 'COLOR_SEQ', seqIdx: nextIdx };
}

function compensateAimForSquirt(effAngle, power, spinX) {
  if (!spinX) return effAngle;
  const p = Math.max(0, Math.min(1, power));
  const squirt = -spinX * 0.0045 * Math.min(1, p + 0.25);
  return effAngle - squirt;
}

export function evaluateGeometricPots(
  simBalls,
  cueX,
  cueZ,
  cueId,
  targets,
  preferHighValue = false,
  options = null
) {
  const D = SPEC.ballDiameter;
  const minCutCos = options && typeof options.minCutCos === 'number' ? options.minCutCos : 0.36;
  const minKnuckleMargin = options && typeof options.minKnuckleMargin === 'number' ? options.minKnuckleMargin : -0.008;
  const candidates = [];

  for (let ti = 0; ti < targets.length; ti++) {
    const target = targets[ti];
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi];
      const toPktX = p.cx - target.x;
      const toPktZ = p.cz - target.z;
      const distPkt = Math.hypot(toPktX, toPktZ);
      if (distPkt < 0.03) continue;
      const ux = toPktX / distPkt;
      const uz = toPktZ / distPkt;

      const gx = target.x - ux * D;
      const gz = target.z - uz * D;
      if (
        Math.abs(gx) > SPEC.halfW - SPEC.ballRadius * 0.6 ||
        Math.abs(gz) > SPEC.halfL - SPEC.ballRadius * 0.6
      ) {
        continue;
      }

      const cueToGX = gx - cueX;
      const cueToGZ = gz - cueZ;
      const distCue = Math.hypot(cueToGX, cueToGZ);
      if (distCue < 0.03) continue;
      const cux = cueToGX / distCue;
      const cuz = cueToGZ / distCue;

      const cutCos = cux * ux + cuz * uz;
      if (cutCos < minCutCos) continue;

      if (!isPathClear(simBalls, cueX, cueZ, gx, gz, cueId, target.id)) continue;
      if (!isPathClear(simBalls, target.x, target.z, p.cx, p.cz, cueId, target.id)) continue;

      const knMargin = knuckleClearance(target.x, target.z, p.cx, p.cz);
      if (knMargin < minKnuckleMargin) continue;

      const pocketBonus = p.type === 'middle' ? (cutCos > 0.7 ? 6 : -8) : 0;
      const valueBonus = preferHighValue ? target.value * 4.5 : target.value * 1.5;
      const potScore =
        cutCos * 115 -
        distCue * 22 -
        distPkt * 26 +
        Math.min(0.03, knMargin) * 450 +
        pocketBonus +
        valueBonus;

      candidates.push({
        target,
        pocket: p,
        gx,
        gz,
        angle: Math.atan2(cuz, cux),
        cutCos,
        distCue,
        distPkt,
        potScore
      });
    }
  }

  candidates.sort((a, b) => b.potScore - a.potScore);
  return candidates;
}

function respotPottedColorSim(simBalls, ball) {
  const spot = SPOTS[ball.type];
  if (!spot) return;
  const D = SPEC.ballDiameter;
  const free = simBalls.every(
    (b) => b.state !== 'ACTIVE' || Math.hypot(b.x - spot.x, b.z - spot.z) >= D + 0.002
  );
  if (free) {
    ball.state = 'ACTIVE';
    ball.x = spot.x;
    ball.z = spot.z;
  }
}

function evaluateNextPosition(simBalls, cue, currentStage, seqColorIndex, targetBall, freeBallActive = false) {
  if (!cue || cue.state !== 'ACTIVE') return { score: -999, nextBest: null };

  const redsNow = simBalls.filter((b) => b.type === 'red' && b.state === 'ACTIVE').length;
  if ((currentStage === 'ANY_COLOR' || freeBallActive) && redsNow > 0 && targetBall.type !== 'red') {
    const pottedObj = simBalls.find((b) => b.id === targetBall.id);
    if (pottedObj) respotPottedColorSim(simBalls, pottedObj);
  }

  const nextInfo = getNextStageInfo(simBalls, currentStage, seqColorIndex);
  const nextTargets = getLegalTargets(simBalls, nextInfo.stage, nextInfo.seqIdx, false);
  if (nextTargets.length === 0) {
    return { score: 80, nextBest: null };
  }

  const preferHighValue = nextInfo.stage === 'ANY_COLOR';
  const nextCands = evaluateGeometricPots(simBalls, cue.x, cue.z, cue.id, nextTargets, preferHighValue);

  const railMargin = Math.min(SPEC.halfW - Math.abs(cue.x), SPEC.halfL - Math.abs(cue.z));
  const railPenalty = railMargin < 0.065 ? (0.065 - railMargin) * 350 : 0;

  if (nextCands.length === 0) {
    let minD = 9;
    for (let i = 0; i < nextTargets.length; i++) {
      const d = Math.hypot(nextTargets[i].x - cue.x, nextTargets[i].z - cue.z);
      if (d < minD) minD = d;
    }
    return { score: -40 - minD * 15 - railPenalty, nextBest: null };
  }

  const best = nextCands[0];
  const multiOptionBonus = Math.min(2, nextCands.length - 1) * 8;
  const angleComfort = best.cutCos > 0.84 ? 12 : (best.cutCos > 0.68 ? 5 : 0);
  return {
    score: best.potScore + multiOptionBonus + angleComfort - railPenalty,
    nextBest: best
  };
}

function isIllegalExtraPot(res, targetId, snapshotBalls, targetStage, cueId) {
  if (res.pocketedIds.includes(cueId)) return true;
  return res.pocketedIds.some((id) => {
    if (id === targetId) return false;
    const b = snapshotBalls.find((x) => x.id === id);
    return !(targetStage === 'RED' && b && b.type === 'red');
  });
}

function searchOneCushionEscape(snapshotBalls, cue, target, targetStage, seqColorIndex) {
  const maxX = SPEC.halfW - SPEC.ballRadius;
  const maxZ = SPEC.halfL - SPEC.ballRadius;
  const mirrors = [
    { x: -2 * maxX - target.x, z: target.z },
    { x: 2 * maxX - target.x, z: target.z },
    { x: target.x, z: -2 * maxZ - target.z },
    { x: target.x, z: 2 * maxZ - target.z }
  ];

  let bestEscape = null;
  for (let mi = 0; mi < mirrors.length; mi++) {
    const m = mirrors[mi];
    const baseAng = Math.atan2(m.z - cue.z, m.x - cue.x);
    for (const offset of [0, -0.02, 0.02, -0.045, 0.045]) {
      for (const pwr of [0.46, 0.62]) {
        const ang = baseAng + offset;
        const res = simulateShotHeadless(snapshotBalls, ang, pwr, 0, 0, true);
        if (res.firstHitId !== target.id || res.pocketedIds.includes(cue.id)) continue;

        const nextTargets = getLegalTargets(res.simBalls, targetStage, seqColorIndex, false);
        let clearLines = 0;
        for (let k = 0; k < nextTargets.length; k++) {
          const nt = nextTargets[k];
          if (isPathClear(res.simBalls, res.cue.x, res.cue.z, nt.x, nt.z, res.cue.id, nt.id)) {
            clearLines++;
            if (clearLines >= 3) break;
          }
        }
        const snookerBonus = clearLines === 0 ? 75 : (clearLines === 1 ? 20 : 0);
        const potBonus = res.pocketedIds.includes(target.id) ? 120 : 0;
        const score = potBonus + snookerBonus + res.cue.z * 32 - Math.abs(offset) * 180;
        if (!bestEscape || score > bestEscape.score) {
          bestEscape = {
            angle: ang,
            power: pwr,
            res,
            clearLines,
            score
          };
        }
      }
    }
  }
  return bestEscape;
}

/**
 * 两阶段 AI 智能指导规划器：
 * 1) 几何粗筛 Top 5 好打目标球与袋口（若指定了目标球，则仅围绕该球放宽切角做全袋口搜索）；
 * 2) 无头物理网格搜索 (power, spinY, spinX) + 下一杆走位评估 + 局部精修与角度容错校验。
 */
export function computeCoachPlan(payload) {
  const {
    balls: snapshotBalls,
    targetStage,
    seqColorIndex,
    freeBallActive = false,
    specifiedTargetId = null,
    specifiedPocketId = null
  } = payload;
  const cue = snapshotBalls.find((b) => b.type === 'cue');
  if (!cue || cue.state !== 'ACTIVE') return null;

  const legal = getLegalTargets(snapshotBalls, targetStage, seqColorIndex, freeBallActive);

  let specifiedBall = null;
  if (specifiedTargetId) {
    specifiedBall =
      snapshotBalls.find((b) => b.id === specifiedTargetId && b.state === 'ACTIVE' && b.type !== 'cue') || null;
  }

  const isSpecified = !!specifiedBall;
  const isLegalTarget = isSpecified ? legal.some((b) => b.id === specifiedBall.id) : true;
  const searchTargets = isSpecified ? [specifiedBall] : legal;
  if (searchTargets.length === 0) return null;

  const geoOptions = isSpecified ? { minCutCos: 0.14, minKnuckleMargin: -0.015 } : null;
  const allGeoCands = evaluateGeometricPots(
    snapshotBalls,
    cue.x,
    cue.z,
    cue.id,
    searchTargets,
    !isSpecified && targetStage === 'ANY_COLOR',
    geoOptions
  );

  const viablePocketIds = isSpecified
    ? [...new Set(allGeoCands.map((c) => c.pocket.id))]
    : [];

  let activePocketId = specifiedPocketId;
  let geoCands = allGeoCands;
  if (isSpecified && activePocketId) {
    const filtered = allGeoCands.filter((c) => c.pocket.id === activePocketId);
    if (filtered.length > 0) {
      geoCands = filtered;
    } else {
      activePocketId = null;
    }
  }

  const topK = geoCands.slice(0, isSpecified ? 6 : 5);
  const coarsePowers = isSpecified ? [0.18, 0.28, 0.40, 0.54, 0.70, 0.84] : [0.18, 0.28, 0.40, 0.54, 0.70];
  const coarseSpinYs = [-0.75, -0.35, 0, 0.35, 0.75];

  let bestOverall = null;
  const topPlans = [];

  for (let ci = 0; ci < topK.length; ci++) {
    const cand = topK[ci];
    const minPow = Math.max(0.14, Math.min(0.34, 0.12 + (cand.distCue + cand.distPkt) * 0.075));

    for (let pi = 0; pi < coarsePowers.length; pi++) {
      const power = Math.max(minPow, coarsePowers[pi]);
      for (let syi = 0; syi < coarseSpinYs.length; syi++) {
        const spinY = coarseSpinYs[syi];
        const spinXs =
          (pi === 1 || pi === 2) && (syi === 1 || syi === 2 || syi === 3) ? [0, -0.5, 0.5] : [0];

        for (let sxi = 0; sxi < spinXs.length; sxi++) {
          const spinX = spinXs[sxi];
          const aimAng = compensateAimForSquirt(cand.angle, power, spinX);
          const res = simulateShotHeadless(snapshotBalls, aimAng, power, spinX, spinY, false);

          if (res.firstHitId !== cand.target.id) continue;
          if (!res.pocketedIds.includes(cand.target.id)) continue;
          if (isIllegalExtraPot(res, cand.target.id, snapshotBalls, targetStage, cue.id)) continue;

          const posEval = evaluateNextPosition(
            res.simBalls,
            res.cue,
            targetStage,
            seqColorIndex,
            cand.target,
            freeBallActive
          );
          const execEase = -Math.abs(spinX) * 6 - Math.max(0, power - 0.68) * 20;
          const totalScore = cand.potScore * 0.45 + posEval.score * 0.55 + execEase;

          if (topPlans.length < 3 || totalScore > topPlans[topPlans.length - 1].totalScore) {
            topPlans.push({
              cand,
              baseEffAngle: cand.angle,
              power,
              spinX,
              spinY,
              totalScore,
              nextBest: posEval.nextBest
            });
            topPlans.sort((a, b) => b.totalScore - a.totalScore);
            if (topPlans.length > 3) topPlans.pop();
          }
        }
      }
    }
  }

  // 指定目标球时，若几何幽灵球角度因薄切碰撞偏移未直接命中，补做小角度偏移扫描
  if (isSpecified && topPlans.length === 0 && topK.length > 0) {
    const scanCands = topK.slice(0, 3);
    const angleOffsets = [-0.012, -0.006, 0.006, 0.012];
    const scanPowers = [0.34, 0.52, 0.72];
    for (let ci = 0; ci < scanCands.length; ci++) {
      const cand = scanCands[ci];
      for (const da of angleOffsets) {
        for (const pwr of scanPowers) {
          for (const sy of [-0.35, 0, 0.35]) {
            const effAng = cand.angle + da;
            const res = simulateShotHeadless(snapshotBalls, effAng, pwr, 0, sy, false);
            if (res.firstHitId !== cand.target.id) continue;
            if (!res.pocketedIds.includes(cand.target.id)) continue;
            if (isIllegalExtraPot(res, cand.target.id, snapshotBalls, targetStage, cue.id)) continue;

            const posEval = evaluateNextPosition(
              res.simBalls,
              res.cue,
              targetStage,
              seqColorIndex,
              cand.target,
              freeBallActive
            );
            const totalScore = cand.potScore * 0.45 + posEval.score * 0.55 - Math.abs(da) * 800;
            if (topPlans.length < 3 || totalScore > topPlans[topPlans.length - 1].totalScore) {
              topPlans.push({
                cand,
                baseEffAngle: effAng,
                power: pwr,
                spinX: 0,
                spinY: sy,
                totalScore,
                nextBest: posEval.nextBest
              });
              topPlans.sort((a, b) => b.totalScore - a.totalScore);
              if (topPlans.length > 3) topPlans.pop();
            }
          }
        }
      }
    }
  }

  // 局部精修 + 角度容错校验（±0.2° 偏移仍可进袋则加分）
  for (let i = 0; i < topPlans.length; i++) {
    const base = topPlans[i];
    const refinePowers = [base.power - 0.05, base.power, base.power + 0.05];
    const refineSpinYs = [base.spinY - 0.15, base.spinY, base.spinY + 0.15];

    for (const rp of refinePowers) {
      const p = Math.max(0.18, Math.min(0.88, rp));
      for (const rsy of refineSpinYs) {
        const sy = Math.max(-0.9, Math.min(0.9, rsy));
        const aimAng = compensateAimForSquirt(base.baseEffAngle, p, base.spinX);
        const res = simulateShotHeadless(snapshotBalls, aimAng, p, base.spinX, sy, false);
        if (
          res.firstHitId !== base.cand.target.id ||
          !res.pocketedIds.includes(base.cand.target.id) ||
          isIllegalExtraPot(res, base.cand.target.id, snapshotBalls, targetStage, cue.id)
        ) {
          continue;
        }

        let stableCount = 0;
        for (const da of [-0.0035, 0.0035]) {
          const chk = simulateShotHeadless(
            snapshotBalls,
            aimAng + da,
            p,
            base.spinX,
            sy,
            false
          );
          if (
            chk.firstHitId === base.cand.target.id &&
            chk.pocketedIds.includes(base.cand.target.id) &&
            !chk.pocketedIds.includes(cue.id)
          ) {
            stableCount++;
          }
        }

        const posEval = evaluateNextPosition(
          res.simBalls,
          res.cue,
          targetStage,
          seqColorIndex,
          base.cand.target,
          freeBallActive
        );
        const execEase = -Math.abs(base.spinX) * 6 - Math.max(0, p - 0.68) * 20;
        const finalScore = base.cand.potScore * 0.45 + posEval.score * 0.55 + execEase + stableCount * 10;

        if (!bestOverall || finalScore > bestOverall.finalScore) {
          bestOverall = {
            cand: base.cand,
            angle: aimAng,
            power: p,
            spinX: base.spinX,
            spinY: sy,
            stableCount,
            finalScore,
            nextBest: posEval.nextBest
          };
        }
      }
    }
  }

  if (bestOverall) {
    const trace = simulateShotHeadless(
      snapshotBalls,
      bestOverall.angle,
      bestOverall.power,
      bestOverall.spinX,
      bestOverall.spinY,
      true
    );
    return {
      mode: 'POT',
      specifiedTargetId: isSpecified ? specifiedBall.id : null,
      specifiedPocketId: isSpecified ? activePocketId : null,
      viablePocketIds,
      isLegalTarget,
      targetId: bestOverall.cand.target.id,
      targetType: bestOverall.cand.target.type,
      pocketId: bestOverall.cand.pocket.id,
      gx: bestOverall.cand.gx,
      gz: bestOverall.cand.gz,
      angle: bestOverall.angle,
      power: bestOverall.power,
      spinX: bestOverall.spinX,
      spinY: bestOverall.spinY,
      stableCount: bestOverall.stableCount,
      cuePath: trace.cuePath,
      cueEnd: [trace.cue.x, trace.cue.z],
      nextTargetId: bestOverall.nextBest ? bestOverall.nextBest.target.id : null,
      nextTargetType: bestOverall.nextBest ? bestOverall.nextBest.target.type : null,
      nextPocketId: bestOverall.nextBest ? bestOverall.nextBest.pocket.id : null
    };
  }

  // 兜底：无高把握进攻线路时，优先尝试做斯诺克（遮挡对手直线）或把母球送回开球区做安全球
  let bestSafe = null;
  const safetyTargets = isSpecified ? [specifiedBall] : legal.slice(0, 6);
  const safetyOffsets = isSpecified
    ? [0, -0.024, 0.024, -0.048, 0.048, -0.075, 0.075]
    : [0, -0.028, 0.028, -0.055, 0.055];
  const safetyPowers = isSpecified ? [0.26, 0.38, 0.52] : [0.30, 0.42];

  for (let i = 0; i < safetyTargets.length; i++) {
    const t = safetyTargets[i];
    const baseAng = Math.atan2(t.z - cue.z, t.x - cue.x);
    for (const offset of safetyOffsets) {
      for (const pwr of safetyPowers) {
        const ang = baseAng + offset;
        const res = simulateShotHeadless(snapshotBalls, ang, pwr, 0, -0.15, true);
        if (res.firstHitId !== t.id || res.pocketedIds.includes(cue.id)) continue;

        // 检查击球后对手是否被做斯诺克（看不到任何合法目标球）
        const nextTargets = getLegalTargets(res.simBalls, targetStage, seqColorIndex, false);
        let clearLines = 0;
        for (let k = 0; k < nextTargets.length; k++) {
          const nt = nextTargets[k];
          if (isPathClear(res.simBalls, res.cue.x, res.cue.z, nt.x, nt.z, res.cue.id, nt.id)) {
            clearLines++;
            if (clearLines >= 3) break;
          }
        }
        const snookerBonus = clearLines === 0 ? 85 : (clearLines === 1 ? 25 : 0);
        const safeScore = snookerBonus + res.cue.z * 42 - Math.abs(res.cue.x) * 8;

        if (!bestSafe || safeScore > bestSafe.safeScore) {
          bestSafe = {
            mode: 'SAFETY',
            specifiedTargetId: isSpecified ? specifiedBall.id : null,
            specifiedPocketId: null,
            viablePocketIds,
            isLegalTarget,
            targetId: t.id,
            targetType: t.type,
            pocketId: null,
            gx: t.x - Math.cos(ang) * SPEC.ballDiameter,
            gz: t.z - Math.sin(ang) * SPEC.ballDiameter,
            angle: ang,
            power: pwr,
            spinX: 0,
            spinY: -0.15,
            stableCount: clearLines === 0 ? 3 : 2,
            cuePath: res.cuePath,
            cueEnd: [res.cue.x, res.cue.z],
            nextTargetId: null,
            nextTargetType: null,
            nextPocketId: null,
            safeScore
          };
        }
      }
    }
  }

  if (bestSafe) return bestSafe;

  // 若指定目标球直线被完全遮挡，尝试一库解球路线
  if (isSpecified) {
    const escape = searchOneCushionEscape(snapshotBalls, cue, specifiedBall, targetStage, seqColorIndex);
    if (escape) {
      return {
        mode: 'SAFETY',
        isEscape: true,
        specifiedTargetId: specifiedBall.id,
        specifiedPocketId: null,
        viablePocketIds,
        isLegalTarget,
        targetId: specifiedBall.id,
        targetType: specifiedBall.type,
        pocketId: null,
        gx: cue.x + Math.cos(escape.angle) * 0.35,
        gz: cue.z + Math.sin(escape.angle) * 0.35,
        angle: escape.angle,
        power: escape.power,
        spinX: 0,
        spinY: 0,
        stableCount: escape.clearLines === 0 ? 3 : 2,
        cuePath: escape.res.cuePath,
        cueEnd: [escape.res.cue.x, escape.res.cue.z],
        nextTargetId: null,
        nextTargetType: null,
        nextPocketId: null
      };
    }
  }

  const fallback = searchTargets[0];
  const fbAng = Math.atan2(fallback.z - cue.z, fallback.x - cue.x);
  return {
    mode: 'SAFETY',
    noCleanPath: isSpecified,
    specifiedTargetId: isSpecified ? specifiedBall.id : null,
    specifiedPocketId: null,
    viablePocketIds,
    isLegalTarget,
    targetId: fallback.id,
    targetType: fallback.type,
    pocketId: null,
    gx: fallback.x - Math.cos(fbAng) * SPEC.ballDiameter,
    gz: fallback.z - Math.sin(fbAng) * SPEC.ballDiameter,
    angle: fbAng,
    power: 0.32,
    spinX: 0,
    spinY: 0,
    stableCount: 1,
    cuePath: [[cue.x, cue.z]],
    cueEnd: [cue.x, cue.z],
    nextTargetId: null,
    nextTargetType: null,
    nextPocketId: null
  };
}

const AI_DIFFICULTY_NOISE = {
  amateur: { angleJitter: 0.036, powerJitter: 0.075 },
  pro:     { angleJitter: 0.015, powerJitter: 0.032 },
  master:  { angleJitter: 0.0045, powerJitter: 0.010 }
};

/**
 * 供“人机对战”AI 对手调用（复用两步走位规划 + 按难度分级的拟人角度与力度误差）
 */
export function computeOpponentAIShot(balls, targetStage, seqColorIndex, difficulty = 'pro') {
  const snapshot = balls.map((b) => ({
    id: b.id,
    type: b.type,
    value: b.value,
    state: b.state,
    x: b.x,
    z: b.z
  }));
  const plan = computeCoachPlan({ balls: snapshot, targetStage, seqColorIndex });
  if (!plan) return { angle: -Math.PI / 2, power: 0.45, spinX: 0, spinY: 0 };
  const noise = AI_DIFFICULTY_NOISE[difficulty] || AI_DIFFICULTY_NOISE.pro;
  const angleJitter = (Math.random() - 0.5) * 2 * noise.angleJitter;
  const powerJitter = (Math.random() - 0.5) * 2 * noise.powerJitter;
  return {
    angle: plan.angle + angleJitter,
    power: Math.max(0.12, Math.min(1, plan.power + powerJitter)),
    spinX: plan.spinX,
    spinY: plan.spinY
  };
}
