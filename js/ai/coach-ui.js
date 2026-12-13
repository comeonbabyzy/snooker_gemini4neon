import * as THREE from 'three';
import { SPEC, POCKETS, POCKET_NAMES, BALL_INFO } from '../constants.js';
import { computeCoachPlan, computeOpponentAIShot } from './coach-planner.js';

function formatSpinAdvice(sx, sy) {
  const vPct = Math.round(Math.abs(sy) * 100);
  const hPct = Math.round(Math.abs(sx) * 100);
  const vText = sy > 0.03 ? `高杆 +${vPct}%` : (sy < -0.03 ? `低杆 -${vPct}%` : '中杆');
  const hText = sx > 0.03 ? `右塞 ${hPct}%` : (sx < -0.03 ? `左塞 ${hPct}%` : '无塞');
  return `${vText} · ${hText}`;
}

export function createCoachController({
  game,
  getBalls,
  getCueBall,
  coachGroup,
  coachElements,
  onApplyRecommendation,
  showToast
}) {
  let worker = null;
  let workerBroken = false;
  let jobId = 0;
  let pendingCoachJob = null;
  let coachFallbackTimer = null;

  let oppJobId = 0;
  let pendingOppJob = null;
  let oppFallbackTimer = null;

  const panel = document.getElementById('coach-panel');
  const badge = document.getElementById('coach-badge');
  const targetEl = document.getElementById('coach-target');
  const nextEl = document.getElementById('coach-next');
  const angleDeltaEl = document.getElementById('coach-angle-delta');
  const spinEl = document.getElementById('coach-spin');
  const powerEl = document.getElementById('coach-power');
  const spinRing = document.getElementById('spin-coach-ring');
  const powerMark = document.getElementById('power-coach-mark');
  const btnCoach = document.getElementById('btn-coach');

  function runCoachSync(currentJob, payload) {
    clearTimeout(coachFallbackTimer);
    coachFallbackTimer = null;
    if (pendingCoachJob && pendingCoachJob.jobId === currentJob) {
      pendingCoachJob = null;
    }
    if (currentJob !== jobId) return;
    game.coachBusy = false;
    game.coachPlan = computeCoachPlan(payload);
    renderOverlay();
  }

  function runOpponentSync(currentJob, payload, callback) {
    clearTimeout(oppFallbackTimer);
    oppFallbackTimer = null;
    if (pendingOppJob && pendingOppJob.jobId === currentJob) {
      pendingOppJob = null;
    }
    if (currentJob !== oppJobId) return;
    const shot = computeOpponentAIShot(payload.balls, payload.targetStage, payload.seqColorIndex, payload.difficulty);
    callback(shot);
  }

  function ensureWorker() {
    if (worker || workerBroken) return worker;
    try {
      worker = new Worker(new URL('./coach.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        if (!e.data) return;
        if (e.data.type === 'RESULT') {
          if (e.data.jobId !== jobId) return;
          clearTimeout(coachFallbackTimer);
          coachFallbackTimer = null;
          pendingCoachJob = null;
          game.coachBusy = false;
          game.coachPlan = e.data.plan;
          renderOverlay();
        } else if (e.data.type === 'OPPONENT_RESULT') {
          if (!pendingOppJob || e.data.jobId !== pendingOppJob.jobId) return;
          clearTimeout(oppFallbackTimer);
          oppFallbackTimer = null;
          const cb = pendingOppJob.callback;
          pendingOppJob = null;
          cb(e.data.shot);
        }
      };
      worker.onerror = () => {
        workerBroken = true;
        worker = null;
        // 正在等待结果的任务立即同步兜底，避免面板卡死在“推演中…”
        if (pendingCoachJob) {
          const { jobId: cid, payload } = pendingCoachJob;
          pendingCoachJob = null;
          setTimeout(() => runCoachSync(cid, payload), 0);
        }
        if (pendingOppJob) {
          const { jobId: oid, payload, callback } = pendingOppJob;
          pendingOppJob = null;
          setTimeout(() => runOpponentSync(oid, payload, callback), 0);
        }
      };
    } catch {
      workerBroken = true;
      worker = null;
    }
    return worker;
  }

  function clearVisuals() {
    coachGroup.visible = false;
    spinRing.style.display = 'none';
    powerMark.style.display = 'none';
  }

  function updateAngleDelta() {
    if (!game.showCoach || !game.coachPlan || !angleDeltaEl) return;
    let diff = game.coachPlan.angle - game.aimAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const deg = diff * (180 / Math.PI);
    if (Math.abs(deg) <= 0.25) {
      angleDeltaEl.textContent = '✓ 已精准对齐';
      angleDeltaEl.classList.add('aligned');
    } else {
      angleDeltaEl.classList.remove('aligned');
      angleDeltaEl.textContent = `${deg > 0 ? '右转' : '左转'} ${Math.abs(deg).toFixed(1)}°`;
    }
  }

  function renderOverlay() {
    const isHumanAiming = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
    if (!game.showCoach || !isHumanAiming) {
      panel.classList.remove('open');
      clearVisuals();
      return;
    }
    panel.classList.add('open');

    const plan = game.coachPlan;
    const cueBall = getCueBall();
    const balls = getBalls();
    if (!plan || !cueBall || cueBall.state !== 'ACTIVE') {
      clearVisuals();
      return;
    }

    const targetBall = balls.find((b) => b.id === plan.targetId);
    const tInfo = BALL_INFO[plan.targetType] || BALL_INFO.red;
    const pName = plan.pocketId ? (POCKET_NAMES[plan.pocketId] || plan.pocketId) : '防守贴球';

    if (plan.mode === 'POT') {
      badge.textContent = plan.stableCount >= 2 ? '高把握进攻' : '推荐进攻';
      badge.classList.remove('safety');
      targetEl.innerHTML = `<span class="coach-dot" style="background:${tInfo.css}"></span>${tInfo.name} → ${pName}`;
    } else {
      badge.textContent = '推荐安全球';
      badge.classList.add('safety');
      targetEl.innerHTML = `<span class="coach-dot" style="background:${tInfo.css}"></span>轻蹭${tInfo.name}回防守区`;
    }

    if (plan.nextTargetType && plan.nextPocketId) {
      const nInfo = BALL_INFO[plan.nextTargetType];
      const npName = POCKET_NAMES[plan.nextPocketId] || plan.nextPocketId;
      nextEl.innerHTML = `<span class="coach-dot" style="background:${nInfo.css}"></span>${nInfo.name} → ${npName}`;
    } else if (plan.mode === 'POT') {
      nextEl.textContent = '清台 / 自由衔接';
    } else {
      nextEl.textContent = '母球回开球区做安全球';
    }

    spinEl.textContent = formatSpinAdvice(plan.spinX, plan.spinY);
    powerEl.textContent = `${Math.round(plan.power * 100)}%`;

    spinRing.style.display = 'block';
    spinRing.style.left = `${50 + plan.spinX * 38}%`;
    spinRing.style.top = `${50 - plan.spinY * 38}%`;

    powerMark.style.display = 'block';
    powerMark.style.top = `${4 + plan.power * (168 - 30) + 11}px`;

    const {
      coachAimLine,
      coachAimLineGeo,
      coachGhostRing,
      coachTargetRing,
      coachPotLine,
      coachPotLineGeo,
      coachCuePathLine,
      coachCuePathGeo,
      coachRestRing,
      coachNextBallRing,
      coachNextLine,
      coachNextLineGeo
    } = coachElements;

    const yLine = SPEC.ballRadius;
    const yRing = 0.0028;

    coachAimLineGeo.setFromPoints([
      new THREE.Vector3(cueBall.x, yLine, cueBall.z),
      new THREE.Vector3(plan.gx, yLine, plan.gz)
    ]);
    coachAimLine.computeLineDistances();
    coachGhostRing.position.set(plan.gx, yRing, plan.gz);

    if (targetBall && targetBall.state === 'ACTIVE') {
      coachTargetRing.position.set(targetBall.x, yRing, targetBall.z);
      coachTargetRing.visible = true;
      const pObj = POCKETS.find((p) => p.id === plan.pocketId);
      if (pObj) {
        coachPotLineGeo.setFromPoints([
          new THREE.Vector3(targetBall.x, yLine, targetBall.z),
          new THREE.Vector3(pObj.cx, yLine, pObj.cz)
        ]);
        coachPotLine.visible = true;
      } else {
        coachPotLine.visible = false;
      }
    } else {
      coachTargetRing.visible = false;
      coachPotLine.visible = false;
    }

    if (plan.cuePath && plan.cuePath.length >= 2) {
      const pts = plan.cuePath.map(([x, z]) => new THREE.Vector3(x, yLine * 0.72, z));
      coachCuePathGeo.setFromPoints(pts);
      coachCuePathLine.visible = true;
    } else {
      coachCuePathLine.visible = false;
    }

    if (plan.cueEnd) {
      coachRestRing.position.set(plan.cueEnd[0], yRing, plan.cueEnd[1]);
      coachRestRing.visible = true;
    } else {
      coachRestRing.visible = false;
    }

    const nextBall = plan.nextTargetId
      ? balls.find((b) => b.id === plan.nextTargetId && b.state === 'ACTIVE')
      : null;
    const nextPkt = plan.nextPocketId ? POCKETS.find((p) => p.id === plan.nextPocketId) : null;
    if (nextBall && plan.cueEnd) {
      coachNextBallRing.position.set(nextBall.x, yRing, nextBall.z);
      coachNextBallRing.visible = true;
      const nPts = [
        new THREE.Vector3(plan.cueEnd[0], yLine * 0.7, plan.cueEnd[1]),
        new THREE.Vector3(nextBall.x, yLine * 0.7, nextBall.z)
      ];
      if (nextPkt) nPts.push(new THREE.Vector3(nextPkt.cx, yLine * 0.7, nextPkt.cz));
      coachNextLineGeo.setFromPoints(nPts);
      coachNextLine.computeLineDistances();
      coachNextLine.visible = true;
    } else {
      coachNextBallRing.visible = false;
      coachNextLine.visible = false;
    }

    coachGroup.visible = true;
    updateAngleDelta();
  }

  function syncVisibility() {
    const isAiTurn = game.mode === 'ai' && game.currentPlayer === 1;
    panel.classList.toggle('open', game.showCoach && !isAiTurn);
    if (isAiTurn) clearVisuals();
  }

  function requestPlan() {
    syncVisibility();
    const cueBall = getCueBall();
    const isHumanAiming = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
    if (!game.showCoach || !isHumanAiming || !cueBall || cueBall.state !== 'ACTIVE') {
      clearVisuals();
      return;
    }

    jobId++;
    const currentJob = jobId;
    game.coachBusy = true;
    badge.textContent = '推演中…';
    badge.classList.remove('safety');

    const snapshot = getBalls().map((b) => ({
      id: b.id,
      type: b.type,
      value: b.value,
      state: b.state,
      x: b.x,
      z: b.z
    }));
    const payload = {
      balls: snapshot,
      targetStage: game.targetStage,
      seqColorIndex: game.seqColorIndex
    };

    clearTimeout(coachFallbackTimer);
    pendingCoachJob = { jobId: currentJob, payload };

    const w = ensureWorker();
    if (w) {
      w.postMessage({ type: 'SOLVE', jobId: currentJob, payload });
      coachFallbackTimer = setTimeout(() => {
        if (pendingCoachJob && pendingCoachJob.jobId === currentJob) {
          workerBroken = true;
          worker = null;
          runCoachSync(currentJob, payload);
        }
      }, 3500);
    } else {
      setTimeout(() => runCoachSync(currentJob, payload), 0);
    }
  }

  function requestOpponentShot(payload, callback) {
    oppJobId++;
    const currentJob = oppJobId;
    clearTimeout(oppFallbackTimer);
    pendingOppJob = { jobId: currentJob, payload, callback };

    const w = ensureWorker();
    if (w) {
      w.postMessage({ type: 'SOLVE_OPPONENT', jobId: currentJob, payload });
      oppFallbackTimer = setTimeout(() => {
        if (pendingOppJob && pendingOppJob.jobId === currentJob) {
          workerBroken = true;
          worker = null;
          runOpponentSync(currentJob, payload, callback);
        }
      }, 3500);
    } else {
      setTimeout(() => runOpponentSync(currentJob, payload, callback), 0);
    }
  }

  function toggle() {
    game.showCoach = !game.showCoach;
    btnCoach.classList.toggle('toggle-on', game.showCoach);
    syncVisibility();
    if (game.showCoach) {
      requestPlan();
    } else {
      clearVisuals();
    }
  }

  function apply() {
    if (!game.coachPlan || game.phase !== 'AIMING') return;
    if (game.mode === 'ai' && game.currentPlayer === 1) return;
    onApplyRecommendation(game.coachPlan);
    updateAngleDelta();
    showToast(
      `已套用 AI 推荐角度与击打点，下拉或按空格至 ${Math.round(game.coachPlan.power * 100)}% 力度出杆！`,
      'info',
      2600
    );
  }

  btnCoach.addEventListener('click', toggle);
  document.getElementById('btn-coach-apply').addEventListener('click', apply);
  document.getElementById('btn-coach-recalc').addEventListener('click', requestPlan);

  return {
    requestPlan,
    requestOpponentShot,
    syncVisibility,
    clearVisuals,
    renderOverlay,
    updateAngleDelta,
    toggle
  };
}
