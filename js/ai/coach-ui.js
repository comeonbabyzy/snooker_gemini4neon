import * as THREE from 'three';
import { SPEC, POCKETS, POCKET_NAMES, BALL_INFO, COLOR_ORDER } from '../constants.js';
import { computeCoachPlan, computeOpponentAIShot } from './coach-planner.js';

const POCKET_SHORT_NAMES = {
  TL: '左上底',
  TR: '右上底',
  BL: '左下底',
  BR: '右下底',
  ML: '左中袋',
  MR: '右中袋'
};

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
  isLegalTargetBall,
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
  const modeTagEl = document.getElementById('coach-mode-tag');
  const btnAuto = document.getElementById('btn-coach-auto');
  const btnPick = document.getElementById('btn-coach-pick');
  const ballPicksEl = document.getElementById('coach-ball-picks');
  const pocketPicksEl = document.getElementById('coach-pocket-picks');
  const targetHintEl = document.getElementById('coach-target-hint');
  const targetEl = document.getElementById('coach-target');
  const nextEl = document.getElementById('coach-next');
  const angleDeltaEl = document.getElementById('coach-angle-delta');
  const spinEl = document.getElementById('coach-spin');
  const powerEl = document.getElementById('coach-power');
  const spinRing = document.getElementById('spin-coach-ring');
  const powerMark = document.getElementById('power-coach-mark');
  const btnCoach = document.getElementById('btn-coach');
  const btnApply = document.getElementById('btn-coach-apply');

  function updateApplyButtonState() {
    if (!btnApply) return;
    const isHumanAiming = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
    const canApply = !game.coachBusy && !!game.coachPlan && isHumanAiming;
    btnApply.disabled = !canApply;
    btnApply.classList.toggle('disabled', !canApply);
  }

  function renderTargetSelector() {
    if (!modeTagEl) return;
    const balls = getBalls();
    let specifiedBall = game.coachTargetBallId
      ? balls.find((b) => b.id === game.coachTargetBallId && b.state === 'ACTIVE' && b.type !== 'cue')
      : null;

    if (game.coachTargetBallId && !specifiedBall) {
      game.coachTargetBallId = null;
      game.coachPocketId = null;
    }

    if (specifiedBall) {
      const info = BALL_INFO[specifiedBall.type] || BALL_INFO.red;
      const legal = isLegalTargetBall ? isLegalTargetBall(specifiedBall) : true;
      modeTagEl.className = `coach-mode-tag ${legal ? 'specified' : 'illegal'}`;
      modeTagEl.innerHTML = `<span class="coach-dot" style="background:${info.css}"></span>已指定：${info.name}${legal ? '' : ' (非合法)'}`;
    } else {
      modeTagEl.className = 'coach-mode-tag';
      modeTagEl.textContent = 'AI 自动选球';
    }

    if (btnAuto) {
      btnAuto.classList.toggle('active', !specifiedBall && !game.coachPickMode);
    }
    if (btnPick) {
      btnPick.classList.toggle('picking', !!game.coachPickMode);
      btnPick.classList.toggle('active', !!specifiedBall && !game.coachPickMode);
      btnPick.textContent = game.coachPickMode ? '🎯 点击台面球…' : '🎯 点选台面球';
    }

    // 彩球阶段或自由球阶段提供快速彩球指定按钮
    if (ballPicksEl) {
      const showColors = game.targetStage === 'ANY_COLOR' || game.freeBallActive;
      const activeColors = showColors
        ? COLOR_ORDER.map((c) => balls.find((b) => b.type === c && b.state === 'ACTIVE')).filter(Boolean)
        : [];
      if (activeColors.length > 0) {
        ballPicksEl.classList.add('show');
        ballPicksEl.innerHTML = activeColors
          .map((b) => {
            const info = BALL_INFO[b.type];
            const activeCls = game.coachTargetBallId === b.id ? ' active' : '';
            return `<button class="coach-ball-btn${activeCls}" type="button" data-ball-id="${b.id}" title="指定 AI 计算${info.name}"><span class="coach-dot" style="background:${info.css}"></span>${info.name.replace('球', '')}</button>`;
          })
          .join('');
      } else {
        ballPicksEl.classList.remove('show');
        ballPicksEl.innerHTML = '';
      }
    }

    // 若指定球存在多个可进袋口，允许一键切换袋口
    if (pocketPicksEl) {
      const plan = game.coachPlan;
      const viable =
        specifiedBall &&
        plan &&
        plan.targetId === specifiedBall.id &&
        Array.isArray(plan.viablePocketIds)
          ? plan.viablePocketIds
          : [];
      if (viable.length >= 2) {
        pocketPicksEl.classList.add('show');
        const autoCls = !game.coachPocketId ? ' active' : '';
        const chips = [
          `<button class="coach-pocket-btn${autoCls}" type="button" data-pocket-id="" title="由 AI 自动选择最优袋口">最佳袋口</button>`,
          ...viable.map((pid) => {
            const cls = game.coachPocketId === pid ? ' active' : '';
            const label = POCKET_SHORT_NAMES[pid] || pid;
            return `<button class="coach-pocket-btn${cls}" type="button" data-pocket-id="${pid}" title="指定打进${POCKET_NAMES[pid] || pid}">${label}</button>`;
          })
        ];
        pocketPicksEl.innerHTML = chips.join('');
      } else {
        pocketPicksEl.classList.remove('show');
        pocketPicksEl.innerHTML = '';
      }
    }

    if (targetHintEl) {
      targetHintEl.classList.toggle('picking', !!game.coachPickMode);
      if (game.coachPickMode) {
        targetHintEl.textContent = '请直接单击台面任意球（按 Esc 取消点选）';
      } else if (specifiedBall) {
        targetHintEl.textContent = '单击其他球可立即切换，或点「一键套用」对齐该球';
      } else {
        targetHintEl.textContent = '单击台面任意球即可指定计算目标';
      }
    }
  }

  function setPickMode(active, silent = false) {
    const isHumanAiming = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
    const next = !!active && game.showCoach && isHumanAiming;
    game.coachPickMode = next;
    document.body.classList.toggle('coach-pick-mode', next);
    renderTargetSelector();
    if (next && !silent) {
      showToast('请单击台面任意球，AI 将为该球计算最佳方案（按 Esc 取消）', 'info', 2600);
    }
  }

  function resetTarget() {
    game.coachTargetBallId = null;
    game.coachPocketId = null;
    game.coachPickMode = false;
    document.body.classList.remove('coach-pick-mode');
    renderTargetSelector();
  }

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
      if (game.coachPickMode) {
        game.coachPickMode = false;
        document.body.classList.remove('coach-pick-mode');
      }
      clearVisuals();
      updateApplyButtonState();
      return;
    }
    panel.classList.add('open');
    renderTargetSelector();
    updateApplyButtonState();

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
    const isSpecified = !!plan.specifiedTargetId;
    const isIllegal = plan.isLegalTarget === false;

    badge.classList.remove('safety', 'warn');

    if (plan.mode === 'POT') {
      if (isIllegal) {
        badge.textContent = '非合法 · 可进袋';
        badge.classList.add('warn');
      } else if (isSpecified) {
        badge.textContent = plan.stableCount >= 2 ? '指定 · 高把握' : '指定 · 进攻';
      } else {
        badge.textContent = plan.stableCount >= 2 ? '高把握进攻' : '推荐进攻';
      }
      targetEl.innerHTML = `<span class="coach-dot" style="background:${tInfo.css}"></span>${tInfo.name} → ${pName}`;
    } else if (plan.isEscape) {
      badge.textContent = isIllegal ? '非合法 · 解球' : '一库解球';
      badge.classList.add(isIllegal ? 'warn' : 'safety');
      targetEl.innerHTML = `<span class="coach-dot" style="background:${tInfo.css}"></span>吃库解${tInfo.name}`;
    } else if (plan.noCleanPath) {
      badge.textContent = '线路受阻';
      badge.classList.add('warn');
      targetEl.innerHTML = `<span class="coach-dot" style="background:${tInfo.css}"></span>${tInfo.name}（直线被挡）`;
    } else {
      badge.textContent = isIllegal
        ? '非合法 · 贴球'
        : (isSpecified ? '指定 · 安全球' : '推荐安全球');
      badge.classList.add(isIllegal ? 'warn' : 'safety');
      targetEl.innerHTML = `<span class="coach-dot" style="background:${tInfo.css}"></span>轻蹭${tInfo.name}回防守区`;
    }

    if (plan.nextTargetType && plan.nextPocketId) {
      const nInfo = BALL_INFO[plan.nextTargetType];
      const npName = POCKET_NAMES[plan.nextPocketId] || plan.nextPocketId;
      nextEl.innerHTML = `<span class="coach-dot" style="background:${nInfo.css}"></span>${nInfo.name} → ${npName}`;
    } else if (plan.mode === 'POT') {
      nextEl.textContent = '清台 / 自由衔接';
    } else if (plan.isEscape) {
      nextEl.textContent = '反弹触球后防守';
    } else if (plan.noCleanPath) {
      nextEl.textContent = '无直接进球或一库线路';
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
    coachGhostRing.visible = !plan.isEscape;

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
    if (!game.showCoach || isAiTurn) {
      if (game.coachPickMode) {
        game.coachPickMode = false;
        document.body.classList.remove('coach-pick-mode');
      }
      clearVisuals();
    } else {
      renderTargetSelector();
    }
    updateApplyButtonState();
  }

  function requestPlan() {
    syncVisibility();
    const cueBall = getCueBall();
    const isHumanAiming = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
    if (!game.showCoach || !isHumanAiming || !cueBall || cueBall.state !== 'ACTIVE') {
      clearVisuals();
      updateApplyButtonState();
      return;
    }

    const balls = getBalls();
    if (game.coachTargetBallId) {
      const stillActive = balls.some(
        (b) => b.id === game.coachTargetBallId && b.state === 'ACTIVE' && b.type !== 'cue'
      );
      if (!stillActive) {
        game.coachTargetBallId = null;
        game.coachPocketId = null;
      }
    }

    jobId++;
    const currentJob = jobId;
    game.coachBusy = true;
    badge.textContent = '推演中…';
    badge.classList.remove('safety', 'warn');
    renderTargetSelector();
    updateApplyButtonState();

    const snapshot = balls.map((b) => ({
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
      seqColorIndex: game.seqColorIndex,
      freeBallActive: !!game.freeBallActive,
      specifiedTargetId: game.coachTargetBallId || null,
      specifiedPocketId: game.coachTargetBallId ? (game.coachPocketId || null) : null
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

  function setTargetBall(ballId, { silent = false } = {}) {
    const balls = getBalls();
    const target = ballId
      ? balls.find((b) => b.id === ballId && b.state === 'ACTIVE' && b.type !== 'cue')
      : null;

    game.coachPickMode = false;
    document.body.classList.remove('coach-pick-mode');

    if (!target) {
      game.coachTargetBallId = null;
      game.coachPocketId = null;
      game.coachPlan = null;
      if (game.showCoach) {
        requestPlan();
      } else {
        renderTargetSelector();
      }
      if (!silent) {
        showToast('已切换回 AI 自动选球模式', 'info', 1800);
      }
      return;
    }

    const changed = game.coachTargetBallId !== target.id;
    game.coachTargetBallId = target.id;
    if (changed) {
      game.coachPocketId = null;
    }
    game.coachPlan = null;
    if (game.showCoach) {
      requestPlan();
    } else {
      renderTargetSelector();
    }
    if (!silent) {
      const info = BALL_INFO[target.type] || BALL_INFO.red;
      const legal = isLegalTargetBall ? isLegalTargetBall(target) : true;
      showToast(
        legal
          ? `AI 正在为指定目标【${info.name}】计算最佳线路…`
          : `AI 正在为【${info.name}】计算线路（注意：非当前合法目标球）`,
        legal ? 'info' : 'foul',
        2200
      );
    }
  }

  function setTargetPocket(pocketId) {
    if (!game.coachTargetBallId) return;
    game.coachPocketId = pocketId || null;
    game.coachPlan = null;
    requestPlan();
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
    if (game.showCoach) {
      if (!game.coachTargetBallId && game.selectedTargetBallId) {
        const sel = getBalls().find(
          (b) => b.id === game.selectedTargetBallId && b.state === 'ACTIVE' && b.type !== 'cue'
        );
        if (sel) {
          game.coachTargetBallId = sel.id;
          game.coachPocketId = null;
        }
      }
      syncVisibility();
      requestPlan();
    } else {
      setPickMode(false, true);
      syncVisibility();
      clearVisuals();
    }
  }

  function apply() {
    if (game.coachBusy || !game.coachPlan || game.phase !== 'AIMING') return;
    if (game.mode === 'ai' && game.currentPlayer === 1) return;
    const plan = game.coachPlan;
    onApplyRecommendation(plan);
    updateAngleDelta();
    const tName = (BALL_INFO[plan.targetType] || BALL_INFO.red).name;
    const prefix = plan.specifiedTargetId ? `已套用指定目标【${tName}】方案` : `已套用 AI 推荐方案`;
    showToast(
      `${prefix}，下拉或按空格至 ${Math.round(plan.power * 100)}% 力度出杆！`,
      plan.isLegalTarget === false ? 'foul' : 'info',
      2600
    );
  }

  btnCoach.addEventListener('click', toggle);
  btnApply.addEventListener('click', apply);
  document.getElementById('btn-coach-recalc').addEventListener('click', requestPlan);
  if (btnAuto) {
    btnAuto.addEventListener('click', () => setTargetBall(null));
  }
  if (btnPick) {
    btnPick.addEventListener('click', () => setPickMode(!game.coachPickMode));
  }
  if (ballPicksEl) {
    ballPicksEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ball-id]');
      if (!btn) return;
      setTargetBall(btn.dataset.ballId);
    });
  }
  if (pocketPicksEl) {
    pocketPicksEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pocket-id]');
      if (!btn) return;
      setTargetPocket(btn.dataset.pocketId || null);
    });
  }

  return {
    requestPlan,
    requestOpponentShot,
    setTargetBall,
    setTargetPocket,
    setPickMode,
    resetTarget,
    syncVisibility,
    clearVisuals,
    renderOverlay,
    updateAngleDelta,
    toggle
  };
}

