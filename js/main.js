import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  MM,
  SPEC,
  SPOTS,
  BALL_INFO,
  COLOR_ORDER,
  PHYS_SUBSTEPS
} from './constants.js';
import { SnookerAudio } from './audio.js';
import { stepPhysicsSubstep, computeCueVelocity } from './physics-core.js';
import {
  CLOTH_PRESETS,
  createClothBedTexture,
  createSharedMaterials
} from './scene/textures.js';
import { buildSnookerTable, createTableOverlays } from './scene/table.js';
import { createCueAndAssistVisuals, traceAimRay } from './scene/cue-visuals.js';
import { computeOpponentAIShot } from './ai/coach-planner.js';
import { createCoachController } from './ai/coach-ui.js';

const audio = new SnookerAudio();

// =========================================================================
// 3. 初始化 Three.js 场景、渲染器、相机与球房环境光
// =========================================================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0e13);
scene.fog = new THREE.FogExp2(0x0a0e13, 0.040);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.02, 45);
camera.position.set(0.145, 0.52, 2.25);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.minDistance = 0.24;
controls.maxDistance = 11.0;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.set(0.145, 0.03, SPOTS.baulkZ + 0.085);
controls.update();

function createStudioEnvMap() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1016);

  const roomMesh = new THREE.Mesh(
    new THREE.BoxGeometry(16, 8, 16),
    new THREE.MeshBasicMaterial({ color: 0x10161e, side: THREE.BackSide })
  );
  envScene.add(roomMesh);

  const lightPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 3.0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6.5, 6.2, 5.6) })
  );
  lightPanel.position.set(0, 2.5, 0);
  lightPanel.rotation.x = Math.PI / 2;
  envScene.add(lightPanel);

  const sideMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.25, 1.05) });
  const leftFill = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4), sideMat);
  leftFill.position.set(-5.5, 1.8, 0);
  leftFill.rotation.y = Math.PI / 2;
  envScene.add(leftFill);

  const rightFill = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4), sideMat);
  rightFill.position.set(5.5, 1.8, 0);
  rightFill.rotation.y = -Math.PI / 2;
  envScene.add(rightFill);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return rt.texture;
}
scene.environment = createStudioEnvMap();


let currentClothIndex = 0;
const mats = createSharedMaterials(renderer);
const { contactShadowTex, cueBallTex, bedMaterial, cushionClothMaterial, brassMaterial } = mats;

buildSnookerTable(scene, mats);
const { gaugeGroup, dimLinesGroup, updateDimensionLabels } = createTableOverlays(
  scene,
  camera,
  document.getElementById('labels-layer')
);
const {
  cueGroup,
  aimAssistGroup,
  aimMainLine,
  aimMainLineGeo,
  ghostBall,
  ghostRing,
  targetDirLine,
  targetDirLineGeo,
  cueDeflectLine,
  cueDeflectLineGeo,
  dZoneHighlight,
  selectedTargetRing,
  coachGroup,
  coachElements
} = createCueAndAssistVisuals(scene, brassMaterial, renderer);

// =========================================================================
// 7. 22 颗物理台球对象管理 & 真实刚体物理引擎（含高低杆/加塞/落袋动画）
// =========================================================================
const ballsGroup = new THREE.Group();
scene.add(ballsGroup);

const ballGeo = new THREE.SphereGeometry(SPEC.ballRadius, 36, 28);
const shadowGeo = new THREE.PlaneGeometry(SPEC.ballDiameter * 1.45, SPEC.ballDiameter * 1.45);
shadowGeo.rotateX(-Math.PI / 2);
const sharedShadowMat = new THREE.MeshBasicMaterial({
  map: contactShadowTex,
  transparent: true,
  depthWrite: false,
  opacity: 0.78
});

function createBallMaterial(type) {
  const info = BALL_INFO[type];
  const opts = {
    color: type === 'cue' ? 0xffffff : info.color,
    roughness: type === 'black' ? 0.045 : 0.055,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.95,
    ior: 1.56
  };
  if (type === 'cue') opts.map = cueBallTex;
  return new THREE.MeshPhysicalMaterial(opts);
}

const ballMaterials = {};
for (const k of Object.keys(BALL_INFO)) {
  ballMaterials[k] = createBallMaterial(k);
}

let balls = [];
let cueBall = null;

function createBallEntity(id, type, x, z) {
  const mesh = new THREE.Mesh(ballGeo, ballMaterials[type]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(x, SPEC.ballRadius, z);
  ballsGroup.add(mesh);

  const shadow = new THREE.Mesh(shadowGeo, sharedShadowMat.clone());
  shadow.position.set(x, 0.0005, z);
  ballsGroup.add(shadow);

  return {
    id,
    type,
    value: BALL_INFO[type].value,
    x, y: SPEC.ballRadius, z,
    vx: 0, vy: 0, vz: 0,
    // 自旋状态：spinX/spinZ 表示相对于平动的额外滚动速度（用于真实高杆跟进/低杆缩杆），sideSpin 表示绕 Y 轴侧旋（吃库加塞）
    spinX: 0,
    spinZ: 0,
    sideSpin: 0,
    state: 'ACTIVE', // 'ACTIVE' | 'DROPPING' | 'POCKETED'
    pocket: null,
    mesh,
    shadow
  };
}

function resetAllBalls() {
  for (const b of balls) {
    ballsGroup.remove(b.mesh);
    ballsGroup.remove(b.shadow);
    b.shadow.material.dispose();
  }
  balls = [];

  // 6 颗彩球
  for (const c of COLOR_ORDER) {
    balls.push(createBallEntity(c, c, SPOTS[c].x, SPOTS[c].z));
  }

  // 15 颗红球（紧密三角形，顶球距粉球 1.8mm）
  const d = SPEC.ballDiameter;
  const apexZ = SPOTS.pink.z - (d + 1.8 * MM);
  const rowStep = d * Math.sqrt(3) * 0.5 + 0.16 * MM;
  const colStep = d + 0.16 * MM;
  let idx = 1;
  for (let row = 0; row < 5; row++) {
    const z = apexZ - row * rowStep;
    for (let col = 0; col <= row; col++) {
      const x = (col - row * 0.5) * colStep;
      balls.push(createBallEntity(`red_${idx++}`, 'red', x, z));
    }
  }

  // 母球（白球）
  cueBall = createBallEntity('cue', 'cue', 0.145, SPOTS.baulkZ + 0.085);
  balls.push(cueBall);
}

// 检查某个位置是否可安全放球（无重叠且在台面内）
function isSpotFree(x, z, ignoreBall = null, minMargin = 0.001) {
  const minDist = SPEC.ballDiameter + minMargin;
  for (const b of balls) {
    if (b === ignoreBall || b.state !== 'ACTIVE') continue;
    if (Math.hypot(b.x - x, b.z - z) < minDist) return false;
  }
  return true;
}

// 严格按 WPBSA 规则重新置点彩球
function respotColorBall(ball) {
  const trySpots = [ball.type, 'black', 'pink', 'blue', 'brown', 'green', 'yellow'];
  let targetX = SPOTS[ball.type].x;
  let targetZ = SPOTS[ball.type].z;
  let found = false;

  for (const spName of trySpots) {
    if (isSpotFree(SPOTS[spName].x, SPOTS[spName].z, ball, 0.0015)) {
      targetX = SPOTS[spName].x;
      targetZ = SPOTS[spName].z;
      found = true;
      break;
    }
  }

  // 若全部 6 个置球点都被占，则沿中轴线朝顶库方向寻找最近无碰撞位置
  if (!found) {
    targetX = SPOTS[ball.type].x;
    let z = SPOTS[ball.type].z;
    while (z > -SPEC.halfL + SPEC.ballRadius + 0.005) {
      if (isSpotFree(targetX, z, ball, 0.0015)) {
        targetZ = z;
        found = true;
        break;
      }
      z -= 0.004;
    }
  }

  ball.x = targetX;
  ball.y = SPEC.ballRadius;
  ball.z = targetZ;
  ball.vx = ball.vy = ball.vz = 0;
  ball.spinX = ball.spinZ = ball.sideSpin = 0;
  ball.state = 'ACTIVE';
  ball.pocket = null;
  ball.mesh.visible = true;
  ball.shadow.visible = true;
  ball.shadow.material.opacity = 0.78;
  ball.mesh.position.set(ball.x, ball.y, ball.z);
  ball.shadow.position.set(ball.x, 0.0005, ball.z);
}

// 本杆物理追踪信息（用于规则裁判）
let shotTracker = {
  firstHitBall: null,
  pocketedBalls: []
};


function stepPhysics(frameDt) {
  const clampedDt = Math.min(frameDt, 0.10);
  const subSteps = Math.max(PHYS_SUBSTEPS, Math.ceil(clampedDt * 720));
  const dt = clampedDt / subSteps;
  const R = SPEC.ballRadius;
  const tempAxis = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();

  const callbacks = {
    headless: false,
    onDropFinish(b) {
      b.mesh.visible = false;
      b.shadow.visible = false;
    },
    onPocket(b) {
      shotTracker.pocketedBalls.push(b);
      audio.playPocketDrop();
    },
    onCushionHit(impact) {
      audio.playCushionHit(impact);
    },
    onBallCollision(a, b) {
      if (!shotTracker.firstHitBall) {
        if (a === cueBall) shotTracker.firstHitBall = b;
        else if (b === cueBall) shotTracker.firstHitBall = a;
      }
    },
    onBallHit(impact) {
      audio.playBallHit(impact);
    }
  };

  for (let step = 0; step < subSteps; step++) {
    stepPhysicsSubstep(balls, dt, callbacks);
  }

  let anyMoving = false;
  for (const b of balls) {
    if (b.state === 'POCKETED') continue;
    b.mesh.position.set(b.x, b.y, b.z);

    if (b.state === 'DROPPING') {
      anyMoving = true;
      b.shadow.visible = false;
      b.mesh.rotation.x += 0.12;
      b.mesh.rotation.z += 0.08;
    } else {
      const spd = Math.hypot(b.vx, b.vz);
      const spinMag = Math.hypot(b.spinX, b.spinZ);
      if (spd > 0.012 || spinMag > 0.014) anyMoving = true;

      const effVx = b.vx + b.spinX * 0.9;
      const effVz = b.vz + b.spinZ * 0.9;
      const effSpd = Math.hypot(effVx, effVz);
      if (effSpd > 0.0005) {
        tempAxis.set(effVz / effSpd, 0, -effVx / effSpd);
        tempQuat.setFromAxisAngle(tempAxis, (effSpd * frameDt) / R);
        b.mesh.quaternion.premultiply(tempQuat);
      }
      if (Math.abs(b.sideSpin) > 0.005) {
        tempAxis.set(0, 1, 0);
        tempQuat.setFromAxisAngle(tempAxis, b.sideSpin * frameDt * 3.8);
        b.mesh.quaternion.premultiply(tempQuat);
      }

      b.shadow.position.set(b.x, 0.0005, b.z);
      b.shadow.visible = true;
    }
  }

  return anyMoving;
}

// =========================================================================
// 9. 游戏核心状态机、WPBSA 规则裁判与智能斯诺克 AI
// =========================================================================
const game = {
  mode: 'solo',         // 'solo' | 'ai' | 'pvp'
  phase: 'AIMING',      // 'PLACE_CUE' | 'AIMING' | 'STRIKING' | 'BALLS_MOVING' | 'AI_THINKING' | 'GAME_OVER'
  currentPlayer: 0,     // 0 或 1
  scores: [0, 0],
  currentBreak: 0,
  highBreak: 0,
  targetStage: 'RED',   // 'RED' | 'ANY_COLOR' | 'COLOR_SEQ'
  seqColorIndex: 0,     // 0..5 对应黄绿棕蓝粉黑

  // 瞄准与出杆控制参数
  aimAngle: -Math.PI * 0.5, // -PI/2 表示从开球端直指顶库 (-Z)
  power: 0,                 // 0..1
  spinX: 0,                 // -1 (左塞) .. +1 (右塞)
  spinY: 0,                 // -1 (低杆缩杆) .. +1 (高杆跟进)
  showAimLine: true,
  selectedTargetBallId: null, // 瞄准视角下单击锁定的目标球 id

  // 出杆动画状态
  strikeAnim: { active: false, waitForCam: false, waitElapsed: 0, progress: 0, power: 0, startPull: 0 },
  // AI 状态
  aiTimer: 0,
  aiPlan: null,
  // AI 智能指导状态
  showCoach: false,
  coachBusy: false,
  coachPlan: null
};

function getRedsRemaining() {
  let n = 0;
  for (const b of balls) if (b.type === 'red' && b.state === 'ACTIVE') n++;
  return n;
}

function isLegalTargetBall(ball) {
  if (!ball || ball === cueBall) return false;
  if (game.targetStage === 'RED') return ball.type === 'red';
  if (game.targetStage === 'ANY_COLOR') return ball.type !== 'red';
  return ball.type === COLOR_ORDER[game.seqColorIndex];
}

function getTargetMeta() {
  if (game.targetStage === 'RED') return { text: '目标：红球 (1分)', color: BALL_INFO.red.css };
  if (game.targetStage === 'ANY_COLOR') return { text: '目标：任一彩球 (2~7分)', color: '#facc15' };
  const c = COLOR_ORDER[game.seqColorIndex];
  return { text: `清彩：${BALL_INFO[c].name} (${BALL_INFO[c].value}分)`, color: BALL_INFO[c].css };
}

function updateScoreboardUI() {
  document.getElementById('p0-score').textContent = game.scores[0];
  document.getElementById('p1-score').textContent = game.scores[1];
  document.getElementById('break-val').textContent = game.currentBreak;
  document.getElementById('high-break').textContent = game.highBreak;
  document.getElementById('reds-left').textContent = getRedsRemaining();

  const p0El = document.getElementById('sb-p0');
  const p1El = document.getElementById('sb-p1');
  const p0Name = document.getElementById('p0-name');
  const p1Name = document.getElementById('p1-name');
  const p0Sub = document.getElementById('p0-sub');
  const p1Sub = document.getElementById('p1-sub');

  if (game.mode === 'solo') {
    p0Name.textContent = '单人练习';
    p1Name.textContent = '罚分记录';
    p0El.classList.add('active');
    p1El.classList.remove('active');
    p0Sub.textContent = game.phase === 'PLACE_CUE' ? 'D区摆球' : '击球中';
    p1Sub.textContent = '犯规累计';
  } else {
    p0Name.textContent = '玩家 1';
    p1Name.textContent = game.mode === 'ai' ? '大师 AI' : '玩家 2';
    p0El.classList.toggle('active', game.currentPlayer === 0);
    p1El.classList.toggle('active', game.currentPlayer === 1);
    p0Sub.textContent = game.currentPlayer === 0 ? (game.phase === 'PLACE_CUE' ? 'D区摆球' : '当前击球') : '等待中';
    p1Sub.textContent = game.currentPlayer === 1 ? (game.mode === 'ai' ? '思考/出杆中' : '当前击球') : '等待中';
  }

  const tMeta = getTargetMeta();
  document.getElementById('target-text').textContent = tMeta.text;
  document.getElementById('target-dot').style.background = tMeta.color;

  // 控制面板启用态
  const isHumanTurn = game.mode !== 'ai' || game.currentPlayer === 0;
  const canShoot = game.phase === 'AIMING' && isHumanTurn;
  document.getElementById('shot-controls').classList.toggle('disabled', !canShoot);

  // D 区摆球提示
  const placing = game.phase === 'PLACE_CUE' && isHumanTurn;
  document.getElementById('dzone-banner').classList.toggle('show', placing);
  dZoneHighlight.visible = placing;
  container.classList.toggle('placing-cue', placing);
}

let toastTimer = null;
function showToast(msg, type = 'info', duration = 2600) {
  const el = document.getElementById('toast-banner');
  el.textContent = msg;
  el.className = `toast-banner show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, duration);
}

// 结算一杆结束后全部球静止时的 WPBSA 规则判定
function evaluateShotOutcome() {
  resetSpin(); // 每次击球完毕后将击球点复位至中点
  const pocketed = shotTracker.pocketedBalls;
  const firstHit = shotTracker.firstHitBall;
  const cueInOff = pocketed.includes(cueBall);
  const redsLeftBefore = getRedsRemaining();

  let isFoul = false;
  let foulReason = '';
  let foulPenalty = 4;

  // 1. 母球摔袋
  if (cueInOff) {
    isFoul = true;
    foulReason = '母球落袋';
  }

  // 2. 空杆（未撞到任何球）
  if (!firstHit) {
    isFoul = true;
    if (!foulReason) foulReason = '空杆未击中目标球';
    if (game.targetStage === 'COLOR_SEQ') {
      foulPenalty = Math.max(foulPenalty, BALL_INFO[COLOR_ORDER[game.seqColorIndex]].value);
    }
  } else if (!isLegalTargetBall(firstHit)) {
    // 3. 首先撞击了非目标球
    isFoul = true;
    foulReason = `先撞到非目标球（${BALL_INFO[firstHit.type].name}）`;
    foulPenalty = Math.max(foulPenalty, firstHit.value);
  }

  // 4. 检查落袋球是否包含非目标球或多进不同彩球
  const nonCuePocketed = pocketed.filter((b) => b !== cueBall);
  let legalPoints = 0;
  let pottedLegalRed = 0;
  let pottedLegalColor = 0;

  for (const b of nonCuePocketed) {
    if (game.targetStage === 'RED') {
      if (b.type === 'red') {
        pottedLegalRed++;
        legalPoints += 1;
      } else {
        isFoul = true;
        foulReason = foulReason || `误进彩球（${BALL_INFO[b.type].name}）`;
        foulPenalty = Math.max(foulPenalty, b.value);
      }
    } else if (game.targetStage === 'ANY_COLOR') {
      if (b.type !== 'red') {
        pottedLegalColor++;
        if (pottedLegalColor > 1) {
          isFoul = true;
          foulReason = foulReason || '同时打进多颗彩球';
          foulPenalty = Math.max(foulPenalty, b.value);
        } else {
          legalPoints += b.value;
        }
      } else {
        isFoul = true;
        foulReason = foulReason || '彩球回合误进红球';
      }
    } else {
      // 清彩阶段
      const reqType = COLOR_ORDER[game.seqColorIndex];
      if (b.type === reqType) {
        pottedLegalColor++;
        legalPoints += b.value;
      } else {
        isFoul = true;
        foulReason = foulReason || `清彩阶段误进${BALL_INFO[b.type].name}`;
        foulPenalty = Math.max(foulPenalty, b.value, BALL_INFO[reqType].value);
      }
    }
  }

  // 重新置点规则：
  // - 只要犯规，或者还在红球/红彩交替阶段，所有落袋的彩球全部重新置点！
  // - 只有在清彩阶段合法打进当前顺序彩球时，该彩球才留在袋中。
  for (const b of nonCuePocketed) {
    if (b.type === 'red') continue; // 红球进袋永不复位
    const keepInPocket = !isFoul && game.targetStage === 'COLOR_SEQ' && b.type === COLOR_ORDER[game.seqColorIndex];
    if (!keepInPocket) {
      respotColorBall(b);
    }
  }

  // 更新下一杆目标阶段与比分
  const redsNow = getRedsRemaining();

  if (isFoul) {
    audio.playFoul();
    const opponent = 1 - game.currentPlayer;
    game.scores[opponent] += foulPenalty;
    game.currentBreak = 0;

    showToast(`犯规：${foulReason} · 罚 ${foulPenalty} 分！`, 'foul', 3200);

    // 换手（单人练习模式不换手，罚分记在右侧栏）
    if (game.mode !== 'solo') {
      game.currentPlayer = opponent;
    }

    // 判断下一杆目标
    if (redsNow > 0) {
      game.targetStage = 'RED';
    } else {
      game.targetStage = 'COLOR_SEQ';
      advanceColorSeqToNextActive();
    }

    if (cueInOff) {
      enterPlaceCueInDZone();
      return;
    }
  } else if (legalPoints > 0) {
    // 合法进球得分！继续击球
    game.scores[game.currentPlayer] += legalPoints;
    game.currentBreak += legalPoints;
    if (game.currentBreak > game.highBreak) game.highBreak = game.currentBreak;

    const who = game.mode === 'solo' ? '' : (game.currentPlayer === 0 ? '玩家 1 ' : (game.mode === 'ai' ? '大师 AI ' : '玩家 2 '));
    const breakMsg = game.currentBreak >= 15 ? ` · 单杆 ${game.currentBreak} 分！` : '';
    showToast(`${who}漂亮进球 +${legalPoints} 分${breakMsg}`, 'good', 2400);

    if (game.targetStage === 'RED') {
      game.targetStage = 'ANY_COLOR';
    } else if (game.targetStage === 'ANY_COLOR') {
      if (redsNow > 0) {
        game.targetStage = 'RED';
      } else {
        game.targetStage = 'COLOR_SEQ';
        advanceColorSeqToNextActive();
      }
    } else {
      // 清彩阶段合法打进当前彩球
      game.seqColorIndex++;
      if (game.seqColorIndex >= COLOR_ORDER.length) {
        finishFrame();
        return;
      }
    }
  } else {
    // 未进球也未犯规：安全球 / 换手
    game.currentBreak = 0;
    if (game.mode !== 'solo') {
      game.currentPlayer = 1 - game.currentPlayer;
      const nextName = game.currentPlayer === 0 ? '玩家 1' : (game.mode === 'ai' ? '大师 AI' : '玩家 2');
      showToast(`安全过渡 · 轮到 ${nextName} 击球`, 'info', 2000);
    }
    if (redsNow > 0) {
      game.targetStage = 'RED';
    } else {
      game.targetStage = 'COLOR_SEQ';
      advanceColorSeqToNextActive();
    }
  }

  // 检查清台结束条件（例如黑球在清彩阶段被打进）
  if (redsNow === 0 && game.targetStage === 'COLOR_SEQ') {
    advanceColorSeqToNextActive();
    if (game.seqColorIndex >= COLOR_ORDER.length) {
      finishFrame();
      return;
    }
  }

  // 准备下一杆
  prepareNextTurn();
}

function advanceColorSeqToNextActive() {
  while (game.seqColorIndex < COLOR_ORDER.length) {
    const c = COLOR_ORDER[game.seqColorIndex];
    const b = balls.find((x) => x.type === c);
    if (b && b.state === 'ACTIVE') break;
    game.seqColorIndex++;
  }
}

function finishFrame() {
  // 平分时触发经典“争黑球”！
  if (game.mode !== 'solo' && game.scores[0] === game.scores[1]) {
    const black = balls.find((b) => b.type === 'black');
    respotColorBall(black);
    game.targetStage = 'COLOR_SEQ';
    game.seqColorIndex = 5;
    showToast('双方平分！触发经典争黑球决胜局！', 'good', 3500);
    enterPlaceCueInDZone();
    return;
  }

  game.phase = 'GAME_OVER';
  updateScoreboardUI();
  const goTitle = document.getElementById('go-title');
  const goDesc = document.getElementById('go-desc');
  if (game.mode === 'solo') {
    goTitle.textContent = '🏆 完美清台！';
    goDesc.textContent = `总得分 ${game.scores[0]} 分 · 最高单杆 ${game.highBreak} 分 · 罚分 ${game.scores[1]} 分`;
  } else {
    const winner = game.scores[0] > game.scores[1]
      ? '玩家 1 获胜！'
      : (game.mode === 'ai' ? '大师 AI 获胜！' : '玩家 2 获胜！');
    goTitle.textContent = `🏆 ${winner}`;
    goDesc.textContent = `最终比分 ${game.scores[0]} : ${game.scores[1]} · 本局最高单杆 ${game.highBreak} 分`;
  }
  document.getElementById('gameover-modal').classList.add('open');
}

function enterPlaceCueInDZone() {
  // 把母球先放到 D 区内一个合法位置
  let px = 0.14, pz = SPOTS.baulkZ + 0.085;
  if (!isSpotFree(px, pz, cueBall, 0.002)) {
    for (let r = 0.04; r <= SPEC.dRadius - 0.01; r += 0.04) {
      let ok = false;
      for (let a = 0.2; a <= Math.PI - 0.2; a += 0.35) {
        const tx = Math.cos(a) * r;
        const tz = SPOTS.baulkZ + Math.sin(a) * r;
        if (isSpotFree(tx, tz, cueBall, 0.002)) {
          px = tx; pz = tz; ok = true; break;
        }
      }
      if (ok) break;
    }
  }

  cueBall.x = px;
  cueBall.y = SPEC.ballRadius;
  cueBall.z = pz;
  cueBall.vx = cueBall.vy = cueBall.vz = 0;
  cueBall.spinX = cueBall.spinZ = cueBall.sideSpin = 0;
  cueBall.state = 'ACTIVE';
  cueBall.pocket = null;
  cueBall.mesh.visible = true;
  cueBall.shadow.visible = true;
  cueBall.mesh.position.set(px, SPEC.ballRadius, pz);
  cueBall.shadow.position.set(px, 0.0005, pz);

  // 若轮到 AI 摆球，AI 自动放球并开打
  if (game.mode === 'ai' && game.currentPlayer === 1) {
    game.phase = 'AI_THINKING';
    game.aiTimer = 0.9;
    game.aiPlan = null;
    updateScoreboardUI();
    return;
  }

  game.phase = 'PLACE_CUE';
  updateScoreboardUI();
  flyToPreset('baulkPlace');
}

function prepareNextTurn() {
  game.power = 0;
  updatePowerUI(0);
  if (game.mode === 'ai' && game.currentPlayer === 1) {
    game.phase = 'AI_THINKING';
    game.aiTimer = 0.85;
    game.aiPlan = null;
    updateScoreboardUI();
    return;
  }

  game.phase = 'AIMING';
  game.selectedTargetBallId = null;
  // 智能把球杆默认朝向一颗较佳的合法目标球，减少玩家大幅转视角麻烦
  autoPointToBestTarget();
  if (activeCamMode === 'aim' || autoReturnToAim) {
    activeCamMode = 'aim';
    autoReturnToAim = false;
    updateCamModeUI();
    snapCameraBehindCue(true);
  }
  updateScoreboardUI();
  coach.requestPlan();
}

function autoPointToBestTarget() {
  const legal = balls.filter((b) => b.state === 'ACTIVE' && isLegalTargetBall(b));
  if (legal.length === 0) return;
  let best = legal[0];
  let bestDist = Infinity;
  for (const b of legal) {
    const d = Math.hypot(b.x - cueBall.x, b.z - cueBall.z);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  game.aimAngle = Math.atan2(best.z - cueBall.z, best.x - cueBall.x);
}


// 执行正式出杆动作（击打前先切至球杆方向全桌转播视角，相机到位后再丝滑出杆）
function executeStrike(power) {
  if (power < 0.03) return;
  coach.clearVisuals();
  game.selectedTargetBallId = null;
  if (activeCamMode === 'aim') {
    autoReturnToAim = true;
  }
  const needWaitCam = switchToShotBroadcastView();
  game.phase = 'STRIKING';
  game.strikeAnim = {
    active: true,
    waitForCam: needWaitCam,
    waitElapsed: 0,
    progress: 0,
    power: Math.min(1, power),
    startPull: 0.035 + power * 0.28
  };
  updateScoreboardUI();
}

function applyCueImpulse(power) {
  const vel = computeCueVelocity(game.aimAngle, power, game.spinX, game.spinY);
  cueBall.vx = vel.vx;
  cueBall.vz = vel.vz;
  cueBall.spinX = vel.spinX;
  cueBall.spinZ = vel.spinZ;
  cueBall.sideSpin = vel.sideSpin;

  shotTracker = { firstHitBall: null, pocketedBalls: [] };
  audio.playCueStrike(power);

  game.phase = 'BALLS_MOVING';
  game.power = 0;
  updatePowerUI(0);
  updateScoreboardUI();
}

// =========================================================================
// 11. 相机模式系统：瞄准跟随模式 + 自由全景/转播/俯视/特写一键切换
// =========================================================================
let activeCamMode = 'aim';
let camAnim = null;
let isOrbitDragging = false;
let autoReturnToAim = false; // 击球时自动切至转播视角，结束后恢复瞄准视角

const CAMERA_PRESETS = {
  classic: { pos: new THREE.Vector3(2.38, 1.82, 2.86), target: new THREE.Vector3(0, -0.05, 0.05) },
  tv:      { pos: new THREE.Vector3(0.0, 2.38, 3.65),  target: new THREE.Vector3(0, 0.0, -0.22) },
  top:     { pos: new THREE.Vector3(0.0, 5.15, 0.001), target: new THREE.Vector3(0, 0, 0) },
  baulkPlace: { pos: new THREE.Vector3(0.0, 1.38, 2.15), target: new THREE.Vector3(0, 0.0, SPOTS.baulkZ + 0.10) },
  corner:  { pos: new THREE.Vector3(0.56, 0.36, -1.42), target: new THREE.Vector3(SPEC.halfW + 0.015, 0.01, -SPEC.halfL - 0.015) },
  middle:  { pos: new THREE.Vector3(0.44, 0.36, 0.32),  target: new THREE.Vector3(SPEC.halfW + 0.025, 0.01, 0) }
};

// 根据当前球杆瞄准方向计算转播视角机位：从球杆后方朝击球方向看全整张球桌
function computeBroadcastView(aimAngle) {
  const hx = SPEC.halfOuterX + 0.08;
  const hz = SPEC.halfOuterZ + 0.08;
  const yMin = -0.02;
  const yMax = SPEC.railTopHeight + 0.04;
  const corners = [
    [-hx, yMin, -hz], [hx, yMin, -hz], [-hx, yMin, hz], [hx, yMin, hz],
    [-hx, yMax, -hz], [hx, yMax, -hz], [-hx, yMax, hz], [hx, yMax, hz]
  ];

  const dx = Math.cos(aimAngle);
  const dz = Math.sin(aimAngle);
  const pitch = 0.62; // 约 35.5° 俯角，兼顾球桌纵深与全场视野
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const forward = new THREE.Vector3(dx * cosP, -sinP, dz * cosP);
  const right = new THREE.Vector3(-dz, 0, dx);
  const camUp = new THREE.Vector3(dx * sinP, cosP, dz * sinP);

  const tanHalfV = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
  const tanHalfH = tanHalfV * camera.aspect;
  const fillX = 0.86;
  const fillY = 0.78;

  const evalShift = (s) => {
    const tx = dx * s;
    const ty = 0.02;
    const tz = dz * s;
    let maxDH = 0;
    let maxDTop = 0;
    let maxDBot = 0;
    for (const [px, py, pz] of corners) {
      const relX = px - tx;
      const relY = py - ty;
      const relZ = pz - tz;
      const xc = relX * right.x + relZ * right.z;
      const yc = relX * camUp.x + relY * camUp.y + relZ * camUp.z;
      const zc0 = relX * forward.x + relY * forward.y + relZ * forward.z;
      maxDH = Math.max(maxDH, Math.abs(xc) / (tanHalfH * fillX) - zc0);
      if (yc > 0) maxDTop = Math.max(maxDTop, yc / (tanHalfV * fillY) - zc0);
      if (yc < 0) maxDBot = Math.max(maxDBot, (-yc) / (tanHalfV * fillY) - zc0);
    }
    return { maxDH, maxDTop, maxDBot };
  };

  let lo = -1.6;
  let hi = 0.4;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) * 0.5;
    const res = evalShift(mid);
    if (res.maxDBot > res.maxDTop) hi = mid;
    else lo = mid;
  }

  const s = (lo + hi) * 0.5;
  const res = evalShift(s);
  const dist = Math.min(controls.maxDistance - 0.5, Math.max(res.maxDH, res.maxDTop, res.maxDBot, 3.2));
  const target = new THREE.Vector3(dx * s, 0.02, dz * s);
  const pos = target.clone().addScaledVector(forward, -dist);
  return { pos, target };
}

function updateCamModeUI() {
  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cam === activeCamMode);
  });
  const hintEl = document.querySelector('.hint-line');
  if (hintEl) {
    hintEl.textContent = activeCamMode === 'aim'
      ? '瞄准视角：左键拖转瞄准 · 单击球切换目标 · A/D或←/→微调（Shift+←/→ 0.01°精瞄，Shift+↑/↓ 俯仰高低）· Alt+↑↓←→调击球点 · 空格/拉杆出杆'
      : '自由视角：左键360°环视 · 滚轮缩放 · 点击台面或球快速瞄准 · 按 0 返回瞄准视角';
  }
}

// 击打时自动切入从球杆方向向外看的转播视角，保留 autoReturnToAim 状态
function switchToShotBroadcastView() {
  const view = computeBroadcastView(game.aimAngle);
  activeCamMode = 'tv';
  updateCamModeUI();
  if (camera.position.distanceTo(view.pos) < 0.08 && controls.target.distanceTo(view.target) < 0.08) {
    return false;
  }
  camAnim = {
    startTime: performance.now(),
    duration: 460,
    fromPos: camera.position.clone(),
    toPos: view.pos,
    fromTarget: controls.target.clone(),
    toTarget: view.target
  };
  return true;
}

function snapCameraBehindCue(smooth = true, preserveView = false) {
  if (!cueBall || cueBall.state !== 'ACTIVE') return;
  aimSource = 'keyboard';
  const curHoriz = Math.hypot(camera.position.x - cueBall.x, camera.position.z - cueBall.z);
  const dist = (preserveView && activeCamMode === 'aim')
    ? THREE.MathUtils.clamp(curHoriz, 0.55, 2.2)
    : 1.02;
  const elev = (preserveView && activeCamMode === 'aim')
    ? THREE.MathUtils.clamp(camera.position.y, 0.055, 1.15)
    : 0.34;
  const toPos = new THREE.Vector3(
    cueBall.x - Math.cos(game.aimAngle) * dist,
    elev,
    cueBall.z - Math.sin(game.aimAngle) * dist
  );
  const toTarget = new THREE.Vector3(cueBall.x, SPEC.ballRadius + 0.015, cueBall.z);

  if (!smooth) {
    camera.position.copy(toPos);
    controls.target.copy(toTarget);
    controls.update();
    return;
  }
  if (preserveView && curHoriz > 0.05) {
    // 瞄准视角单击切球时绕母球做最短圆弧插值，避免穿过母球
    const fromAngle = Math.atan2(cueBall.z - camera.position.z, cueBall.x - camera.position.x);
    const deltaAngle = Math.atan2(Math.sin(game.aimAngle - fromAngle), Math.cos(game.aimAngle - fromAngle));
    camAnim = {
      orbitCue: true,
      startTime: performance.now(),
      duration: THREE.MathUtils.clamp(280 + Math.abs(deltaAngle) * 140, 300, 620),
      fromAngle,
      deltaAngle,
      fromHorizDist: curHoriz,
      toHorizDist: dist,
      fromY: camera.position.y,
      toY: elev,
      fromTarget: controls.target.clone(),
      toTarget
    };
    return;
  }
  camAnim = {
    startTime: performance.now(),
    duration: 520,
    fromPos: camera.position.clone(),
    toPos,
    fromTarget: controls.target.clone(),
    toTarget
  };
}

function flyToPreset(key) {
  if (key !== 'baulkPlace') autoReturnToAim = false;
  if (key === 'aim') {
    activeCamMode = 'aim';
    snapCameraBehindCue(true);
  } else if (key === 'tv') {
    activeCamMode = 'tv';
    const view = computeBroadcastView(game.aimAngle);
    camAnim = {
      startTime: performance.now(),
      duration: 620,
      fromPos: camera.position.clone(),
      toPos: view.pos,
      fromTarget: controls.target.clone(),
      toTarget: view.target
    };
  } else {
    const preset = CAMERA_PRESETS[key];
    if (!preset) return;
    if (key !== 'baulkPlace') activeCamMode = key;
    camAnim = {
      startTime: performance.now(),
      duration: 620,
      fromPos: camera.position.clone(),
      toPos: preset.pos.clone(),
      fromTarget: controls.target.clone(),
      toTarget: preset.target.clone()
    };
  }
  updateCamModeUI();
}

let aimSource = 'mouse'; // 'mouse' | 'keyboard'，防止阻尼反算覆盖键盘超精细瞄准角

controls.addEventListener('start', () => {
  camAnim = null;
  isOrbitDragging = true;
  aimSource = 'mouse';
});
controls.addEventListener('end', () => {
  isOrbitDragging = false;
});

// =========================================================================
// 12. 交互事件：D区摆球、拉杆蓄力、高低杆罗盘、键盘微调与空格出杆
// =========================================================================
const raycaster = new THREE.Raycaster();
const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SPEC.ballRadius);
const pointerNDC = new THREE.Vector2();
const hitPoint = new THREE.Vector3();

function projectPointerToTable(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  return raycaster.ray.intersectPlane(tablePlane, hitPoint);
}

const projVec = new THREE.Vector3();

// 拾取鼠标位置对应的目标球（先精确 Raycast 球体，再做屏幕像素容错，排除母球）
function pickTargetBallAtPointer(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);

  const activeMeshes = [];
  for (const b of balls) {
    if (b.state === 'ACTIVE') activeMeshes.push(b.mesh);
  }
  const hits = raycaster.intersectObjects(activeMeshes, false);
  if (hits.length > 0) {
    const hitBall = balls.find((b) => b.mesh === hits[0].object);
    if (!hitBall || hitBall === cueBall) return null;
    return hitBall;
  }

  let bestBall = null;
  let bestDist = 18;
  for (const b of balls) {
    if (b === cueBall || b.state !== 'ACTIVE') continue;
    projVec.set(b.x, b.y, b.z).project(camera);
    if (projVec.z > 1) continue;
    const sx = rect.left + (projVec.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-projVec.y * 0.5 + 0.5) * rect.height;
    const dPx = Math.hypot(sx - clientX, sy - clientY);
    if (dPx < bestDist) {
      bestDist = dPx;
      bestBall = b;
    }
  }
  return bestBall;
}

// D 区摆球与瞄准悬停鼠标交互
renderer.domElement.addEventListener('pointermove', (e) => {
  if (game.phase !== 'PLACE_CUE') {
    const isHumanAim = game.phase === 'AIMING' && activeCamMode === 'aim'
      && (game.mode !== 'ai' || game.currentPlayer === 0)
      && !isOrbitDragging && !draggingPower && !draggingSpin;
    if (isHumanAim) {
      renderer.domElement.style.cursor = pickTargetBallAtPointer(e.clientX, e.clientY) ? 'pointer' : '';
    } else {
      renderer.domElement.style.cursor = '';
    }
    return;
  }
  renderer.domElement.style.cursor = '';
  if (game.mode === 'ai' && game.currentPlayer === 1) return;
  if (!projectPointerToTable(e.clientX, e.clientY)) return;

  // 将坐标约束在 D 区半圆内部（z >= baulkZ 且到 (0, baulkZ) 距离 <= dRadius）
  let px = hitPoint.x;
  let pz = Math.max(SPOTS.baulkZ, hitPoint.z);
  const dx = px;
  const dz = pz - SPOTS.baulkZ;
  const dist = Math.hypot(dx, dz);
  if (dist > SPEC.dRadius - 0.002) {
    const s = (SPEC.dRadius - 0.002) / dist;
    px = dx * s;
    pz = SPOTS.baulkZ + dz * s;
  }

  if (isSpotFree(px, pz, cueBall, 0.002)) {
    cueBall.x = px;
    cueBall.z = pz;
    cueBall.mesh.position.set(px, SPEC.ballRadius, pz);
    cueBall.shadow.position.set(px, 0.0005, pz);
  }
});

let pointerDownPos = { x: 0, y: 0 };
renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button !== 0) return;
  const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (moved > 6) return; // 拖动视角不触发点击确认

  if (game.phase === 'PLACE_CUE') {
    if (game.mode === 'ai' && game.currentPlayer === 1) return;
    confirmDZonePlacement();
  } else if (game.phase === 'AIMING') {
    if (game.mode === 'ai' && game.currentPlayer === 1) return;
    if (activeCamMode === 'aim') {
      // 瞄准视角下单击任意球：将该球设为目标球并绕母球平滑转换视角
      const clickedBall = pickTargetBallAtPointer(e.clientX, e.clientY);
      if (clickedBall && cueBall && cueBall.state === 'ACTIVE') {
        const dx = clickedBall.x - cueBall.x;
        const dz = clickedBall.z - cueBall.z;
        if (Math.hypot(dx, dz) > 0.01) {
          game.aimAngle = Math.atan2(dz, dx);
          game.selectedTargetBallId = clickedBall.id;
          snapCameraBehindCue(true, true);
          const bName = BALL_INFO[clickedBall.type].name;
          const warn = isLegalTargetBall(clickedBall)
            ? ''
            : `（当前应打${getTargetMeta().text.replace('目标：', '')}）`;
          showToast(`已切换目标球：${bName}${warn}`, isLegalTargetBall(clickedBall) ? 'info' : 'foul', 1800);
        }
      }
    } else {
      // 在宏观/俯视视角下，直接点击球或台面方向即可快速朝该方向瞄准！
      const clickedBall = pickTargetBallAtPointer(e.clientX, e.clientY);
      if (clickedBall && cueBall && cueBall.state === 'ACTIVE') {
        const dx = clickedBall.x - cueBall.x;
        const dz = clickedBall.z - cueBall.z;
        if (Math.hypot(dx, dz) > 0.01) {
          game.aimAngle = Math.atan2(dz, dx);
          game.selectedTargetBallId = clickedBall.id;
        }
      } else if (projectPointerToTable(e.clientX, e.clientY)) {
        const dx = hitPoint.x - cueBall.x;
        const dz = hitPoint.z - cueBall.z;
        if (Math.hypot(dx, dz) > 0.03) {
          game.aimAngle = Math.atan2(dz, dx);
          game.selectedTargetBallId = null;
        }
      }
    }
  }
});

function confirmDZonePlacement() {
  game.phase = 'AIMING';
  activeCamMode = 'aim';
  autoReturnToAim = false;
  game.selectedTargetBallId = null;
  autoPointToBestTarget();
  snapCameraBehindCue(true);
  updateCamModeUI();
  updateScoreboardUI();
  coach.requestPlan();
  showToast('母球已放好 · 拖动视角瞄准，右侧拉杆或空格出杆', 'info', 2200);
}

document.getElementById('btn-confirm-dzone').addEventListener('click', confirmDZonePlacement);

// 高低杆 / 左右加塞罗盘交互
const spinPad = document.getElementById('spin-pad');
const spinDot = document.getElementById('spin-dot');
const spinReadout = document.getElementById('spin-readout');
let draggingSpin = false;

function updateSpinUI() {
  spinDot.style.left = `${50 + game.spinX * 38}%`;
  spinDot.style.top = `${50 - game.spinY * 38}%`;
  const vLabel = game.spinY > 0.2 ? '高杆' : (game.spinY < -0.2 ? '低杆' : '中杆');
  const hLabel = game.spinX > 0.2 ? '右塞' : (game.spinX < -0.2 ? '左塞' : '无塞');
  spinReadout.textContent = `${vLabel} · ${hLabel}`;
}

function setSpinFromPointer(clientX, clientY) {
  const rect = spinPad.getBoundingClientRect();
  let nx = ((clientX - rect.left) / rect.width - 0.5) * 2.4;
  let ny = -((clientY - rect.top) / rect.height - 0.5) * 2.4;
  const len = Math.hypot(nx, ny);
  if (len > 1) { nx /= len; ny /= len; }
  game.spinX = nx;
  game.spinY = ny;
  updateSpinUI();
}

function adjustSpin(dx, dy) {
  let nx = game.spinX + dx;
  let ny = game.spinY + dy;
  const len = Math.hypot(nx, ny);
  if (len > 1) {
    nx /= len;
    ny /= len;
  }
  game.spinX = nx;
  game.spinY = ny;
  updateSpinUI();
}

function resetSpin() {
  game.spinX = 0;
  game.spinY = 0;
  updateSpinUI();
}

spinPad.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  draggingSpin = true;
  spinPad.setPointerCapture(e.pointerId);
  setSpinFromPointer(e.clientX, e.clientY);
});
spinPad.addEventListener('pointermove', (e) => {
  if (!draggingSpin) return;
  setSpinFromPointer(e.clientX, e.clientY);
});
spinPad.addEventListener('pointerup', () => { draggingSpin = false; });
document.getElementById('spin-reset').addEventListener('click', resetSpin);

// 右侧立式拉杆蓄力槽交互（鼠标按住向下拉蓄力，松手瞬间出杆！）
const powerTrack = document.getElementById('power-track');
const powerFill = document.getElementById('power-fill');
const powerHandle = document.getElementById('power-handle');
const powerPct = document.getElementById('power-pct');
let draggingPower = false;
let powerStartY = 0;

function updatePowerUI(p) {
  const pct = Math.round(p * 100);
  powerFill.style.height = `${pct}%`;
  powerHandle.style.top = `${4 + p * (168 - 30)}px`;
  powerPct.textContent = `${pct}%`;
}

powerTrack.addEventListener('pointerdown', (e) => {
  if (game.phase !== 'AIMING') return;
  if (game.mode === 'ai' && game.currentPlayer === 1) return;
  e.stopPropagation();
  audio.ensure();
  draggingPower = true;
  powerStartY = e.clientY;
  powerTrack.setPointerCapture(e.pointerId);
  game.power = 0;
  updatePowerUI(0);
});

powerTrack.addEventListener('pointermove', (e) => {
  if (!draggingPower) return;
  const dy = e.clientY - powerStartY;
  game.power = THREE.MathUtils.clamp(dy / 140, 0, 1);
  updatePowerUI(game.power);
});

powerTrack.addEventListener('pointerup', () => {
  if (!draggingPower) return;
  draggingPower = false;
  if (game.power >= 0.04) {
    executeStrike(game.power);
  } else {
    game.power = 0;
    updatePowerUI(0);
  }
});

// 键盘控制（A/D 瞄准、Shift 毫米级超精细瞄准、按住 Space 蓄力松手出杆、0~6 切换机位）
const keysDown = new Set();
const keyPressTime = new Map();
let spaceCharging = false;
let spaceChargeDir = 1;

// 同步瞄准相机水平角到精确的 game.aimAngle（保持当前俯仰角与缩放距离不变，零阻尼误差）
function syncAimCameraToAngle() {
  if (activeCamMode !== 'aim' || camAnim || !cueBall || cueBall.state !== 'ACTIVE') return;
  controls.target.set(cueBall.x, SPEC.ballRadius + 0.015, cueBall.z);
  const offset = camera.position.clone().sub(controls.target);
  const horizDist = Math.hypot(offset.x, offset.z);
  if (horizDist > 0.02) {
    camera.position.x = controls.target.x - Math.cos(game.aimAngle) * horizDist;
    camera.position.z = controls.target.z - Math.sin(game.aimAngle) * horizDist;
  }
}

// 调整瞄准视角的俯仰高低（deltaPolar < 0 抬高视角，> 0 压低身子贴近球杆）
function adjustAimElevation(deltaPolar) {
  if (activeCamMode !== 'aim' || camAnim || !cueBall || cueBall.state !== 'ACTIVE') return;
  controls.target.set(cueBall.x, SPEC.ballRadius + 0.015, cueBall.z);
  const offset = camera.position.clone().sub(controls.target);
  const radius = offset.length();
  if (radius < 0.1) return;
  const curHoriz = Math.hypot(offset.x, offset.z);
  const curPolar = Math.atan2(curHoriz, offset.y);
  const nextPolar = THREE.MathUtils.clamp(curPolar + deltaPolar, 0.22, Math.PI * 0.492);
  const nextHoriz = radius * Math.sin(nextPolar);
  const nextY = controls.target.y + radius * Math.cos(nextPolar);
  camera.position.set(
    controls.target.x - Math.cos(game.aimAngle) * nextHoriz,
    nextY,
    controls.target.z - Math.sin(game.aimAngle) * nextHoriz
  );
}

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (!keysDown.has(e.code)) {
    keyPressTime.set(e.code, performance.now());
  }
  keysDown.add(e.code);

  const isAimTurn = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
  const isShift = e.shiftKey || keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
  const isAlt = e.altKey || keysDown.has('AltLeft') || keysDown.has('AltRight');
  const isArrow = e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight';

  // Alt + 上下左右方向键：调整击打点（高杆/低杆与左右加塞），不触发瞄准旋转
  if (isAimTurn && isAlt && isArrow) {
    e.preventDefault();
    if (!e.repeat) {
      const step = 0.08;
      if (e.code === 'ArrowLeft') adjustSpin(-step, 0);
      else if (e.code === 'ArrowRight') adjustSpin(step, 0);
      else if (e.code === 'ArrowUp') adjustSpin(0, step);
      else if (e.code === 'ArrowDown') adjustSpin(0, -step);
    }
    return;
  }

  // 瞄准视角下 Shift + ↑/↓：抬高或压低瞄准视角（压低身子）
  if (isAimTurn && activeCamMode === 'aim' && isShift && !isAlt && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
    e.preventDefault();
    if (!e.repeat) {
      aimSource = 'keyboard';
      adjustAimElevation(e.code === 'ArrowUp' ? -0.025 : 0.025);
    }
    return;
  }

  const isLeftKey = e.code === 'KeyA' || (!isAlt && e.code === 'ArrowLeft');
  const isRightKey = e.code === 'KeyD' || (!isAlt && e.code === 'ArrowRight');

  // 按住 Shift 轻点 A/D 或 ←/→ 时：精准单步微调 0.01°（3米长台仅移 ~0.52mm）
  if (isAimTurn && (isLeftKey || isRightKey)) {
    e.preventDefault();
    aimSource = 'keyboard';
    if (isShift && !e.repeat) {
      const microStep = THREE.MathUtils.degToRad(0.01);
      game.aimAngle += isLeftKey ? -microStep : microStep;
      syncAimCameraToAngle();
    }
  }

  if (e.code === 'Space' && !e.repeat) {
    if (isAimTurn) {
      e.preventDefault();
      audio.ensure();
      spaceCharging = true;
      spaceChargeDir = 1;
      game.power = 0.05;
    }
  } else if (e.code === 'Escape') {
    if (spaceCharging) {
      spaceCharging = false;
      game.power = 0;
      updatePowerUI(0);
    }
    document.getElementById('help-modal').classList.remove('open');
  } else if (e.key === '0') flyToPreset('aim');
  else if (e.key === '1') flyToPreset('classic');
  else if (e.key === '2') flyToPreset('tv');
  else if (e.key === '3') flyToPreset('top');
  else if (e.key === '5') flyToPreset('corner');
  else if (e.key === '6') flyToPreset('middle');
  else if (e.key === 'r' || e.key === 'R') flyToPreset('aim');
  else if (e.key === 'm' || e.key === 'M') toggleDimensions();
  else if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('ui-hidden');
  else if (e.key === 'g' || e.key === 'G') coach.toggle();
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  keyPressTime.delete(e.code);
  if (e.code === 'Space' && spaceCharging) {
    spaceCharging = false;
    if (game.phase === 'AIMING' && game.power >= 0.04) {
      executeStrike(game.power);
    } else {
      game.power = 0;
      updatePowerUI(0);
    }
  }
});

window.addEventListener('blur', () => {
  keysDown.clear();
  keyPressTime.clear();
  spaceCharging = false;
});

// 按钮事件绑定
document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => flyToPreset(btn.dataset.cam));
});

document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const m = btn.dataset.mode;
    if (m === game.mode) return;
    game.mode = m;
    document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    startNewFrame();
  });
});

function startNewFrame() {
  document.getElementById('gameover-modal').classList.remove('open');
  resetAllBalls();
  game.currentPlayer = 0;
  game.scores = [0, 0];
  game.currentBreak = 0;
  game.targetStage = 'RED';
  game.seqColorIndex = 0;
  game.power = 0;
  game.selectedTargetBallId = null;
  game.strikeAnim.active = false;
  game.strikeAnim.waitForCam = false;
  resetSpin();
  updatePowerUI(0);

  // 开局母球已放在 D 区标准开球位，直接进入瞄准开球（用户也可随时点“D区摆球”调整）
  game.phase = 'AIMING';
  activeCamMode = 'aim';
  autoReturnToAim = false;
  // 经典开球瞄准方向：瞄向右侧红球堆底缘
  game.aimAngle = Math.atan2(-1.12 - cueBall.z, 0.11 - cueBall.x);
  snapCameraBehindCue(true);
  updateCamModeUI();
  updateScoreboardUI();
  coach.requestPlan();
  const modeName = game.mode === 'solo' ? '单人 147 练习' : (game.mode === 'ai' ? '人机大师赛' : '双人对战');
  showToast(`${modeName}开局！拖动视角瞄准，右侧拉杆或按住空格击球`, 'info', 3000);
}

document.getElementById('btn-restart').addEventListener('click', startNewFrame);
document.getElementById('btn-go-restart').addEventListener('click', startNewFrame);

document.getElementById('btn-reposition').addEventListener('click', () => {
  if (game.phase !== 'AIMING') return;
  if (game.mode !== 'solo' && game.scores[0] + game.scores[1] > 0) {
    showToast('比赛进行中仅开球前或母球落袋后可 D 区摆球', 'info', 2200);
    return;
  }
  enterPlaceCueInDZone();
});

const btnSound = document.getElementById('btn-sound');
btnSound.addEventListener('click', () => {
  audio.enabled = !audio.enabled;
  btnSound.classList.toggle('active', audio.enabled);
  btnSound.textContent = audio.enabled ? '🔊 音效' : '🔇 静音';
});

const btnAimline = document.getElementById('btn-aimline');
btnAimline.addEventListener('click', () => {
  game.showAimLine = !game.showAimLine;
  btnAimline.classList.toggle('toggle-on', game.showAimLine);
});

const btnDim = document.getElementById('btn-dimensions');
function toggleDimensions() {
  dimLinesGroup.visible = !dimLinesGroup.visible;
  btnDim.classList.toggle('toggle-on', dimLinesGroup.visible);
}
btnDim.addEventListener('click', toggleDimensions);

const btnGauge = document.getElementById('btn-gauge');
btnGauge.addEventListener('click', () => {
  gaugeGroup.visible = !gaugeGroup.visible;
  btnGauge.classList.toggle('toggle-on', gaugeGroup.visible);
});

const btnCloth = document.getElementById('btn-cloth');
btnCloth.addEventListener('click', () => {
  currentClothIndex = (currentClothIndex + 1) % CLOTH_PRESETS.length;
  const preset = CLOTH_PRESETS[currentClothIndex];
  const oldMap = bedMaterial.map;
  bedMaterial.map = createClothBedTexture(preset, renderer);
  bedMaterial.needsUpdate = true;
  if (oldMap) oldMap.dispose();
  cushionClothMaterial.color.setHex(preset.cushionTint);
  btnCloth.textContent = `🟢 ${preset.name}`;
});

document.getElementById('btn-hide-ui').addEventListener('click', () => document.body.classList.toggle('ui-hidden'));
document.getElementById('btn-restore-ui').addEventListener('click', () => document.body.classList.toggle('ui-hidden'));

const helpModal = document.getElementById('help-modal');
document.getElementById('btn-help').addEventListener('click', () => helpModal.classList.add('open'));
document.getElementById('btn-close-help').addEventListener('click', () => helpModal.classList.remove('open'));
helpModal.addEventListener('click', (e) => { if (e.target === helpModal) helpModal.classList.remove('open'); });

const specBody = document.getElementById('spec-body');
const specToggleText = document.getElementById('spec-toggle-text');
document.getElementById('spec-toggle').addEventListener('click', () => {
  const collapsed = specBody.classList.toggle('collapsed');
  specToggleText.textContent = collapsed ? '展开' : '收起';
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});


const coach = createCoachController({
  game,
  getBalls: () => balls,
  getCueBall: () => cueBall,
  coachGroup,
  coachElements,
  onApplyRecommendation(plan) {
    game.aimAngle = plan.angle;
    game.spinX = plan.spinX;
    game.spinY = plan.spinY;
    updateSpinUI();
    syncAimCameraToAngle();
  },
  showToast
});

// =========================================================================
// 13. 更新 3D 球杆与瞄准预测辅助线渲染
// =========================================================================
function updateCueAndAimVisuals(dt) {
  const showCue = (game.phase === 'AIMING' || game.phase === 'STRIKING' || game.phase === 'AI_THINKING')
    && cueBall && cueBall.state === 'ACTIVE';

  cueGroup.visible = showCue;
  aimAssistGroup.visible = showCue && game.phase === 'AIMING' && game.showAimLine && (game.mode !== 'ai' || game.currentPlayer === 0);

  if (!showCue) {
    selectedTargetRing.visible = false;
    return;
  }

  // 计算球杆后撤距离（等待转播视角到位 -> 蓄力拉杆或击球动画）
  let pullBack = 0.032 + game.power * 0.28;
  if (game.phase === 'STRIKING' && game.strikeAnim.active) {
    if (game.strikeAnim.waitForCam) {
      game.strikeAnim.waitElapsed += dt;
      pullBack = game.strikeAnim.startPull;
      if (!camAnim || game.strikeAnim.waitElapsed >= 0.65) {
        game.strikeAnim.waitForCam = false;
      }
    } else {
      game.strikeAnim.progress += dt * 11.5; // 快速干脆的真实出杆加速
      const p = Math.min(1, game.strikeAnim.progress);
      const easeOut = 1 - Math.pow(1 - p, 3);
      pullBack = THREE.MathUtils.lerp(game.strikeAnim.startPull, 0.004, easeOut);
      if (p >= 1) {
        game.strikeAnim.active = false;
        applyCueImpulse(game.strikeAnim.power);
      }
    }
  }

  const dx = Math.cos(game.aimAngle);
  const dz = Math.sin(game.aimAngle);
  // 右侧正交向量（用于加塞横向偏心显示）
  const rx = -dz;
  const rz = dx;

  const tipDist = SPEC.ballRadius + pullBack;
  const tipX = cueBall.x - dx * tipDist + rx * (game.spinX * 0.011);
  const tipZ = cueBall.z - dz * tipDist + rz * (game.spinX * 0.011);
  const tipY = SPEC.ballRadius + game.spinY * 0.011;

  // 动态检测球杆向后方 (-dx, -dz) 延伸至库边/实木邦子的距离，贴库球自动抬高后手避开库边防穿模！
  const bx = -dx, bz = -dz;
  let distToRail = 9.0;
  if (bx > 1e-4) distToRail = Math.min(distToRail, (SPEC.halfW - tipX) / bx);
  else if (bx < -1e-4) distToRail = Math.min(distToRail, (-SPEC.halfW - tipX) / bx);
  if (bz > 1e-4) distToRail = Math.min(distToRail, (SPEC.halfL - tipZ) / bz);
  else if (bz < -1e-4) distToRail = Math.min(distToRail, (-SPEC.halfL - tipZ) / bz);

  // 杆身越过实木邦子所需最低高度（邦子顶高 41.5mm + 杆身半径余量 16mm）
  const clearanceY = SPEC.railTopHeight + 0.016;
  let buttLift = 0.105; // 默认约 4.1° 职业平杆倾角
  if (distToRail > 0.01 && distToRail < 1.35) {
    const neededSlope = Math.max(0, (clearanceY - tipY) / Math.max(0.055, distToRail));
    buttLift = Math.max(buttLift, Math.min(0.48, neededSlope * 1.45 + 0.03));
  }

  cueGroup.position.set(tipX, tipY, tipZ);
  // 球杆局部 +Z 为杆身向尾端延伸方向：直接朝向白球后上方，贴库时自然抬杆不穿库边
  cueGroup.lookAt(tipX - dx * 1.45, tipY + buttLift, tipZ - dz * 1.45);

  // 实时刷新 AI 指导瞄准偏差提示
  if (game.showCoach && game.coachPlan && game.phase === 'AIMING') {
    coach.updateAngleDelta();
  }

  // 更新单击选中的目标球高亮光环
  let showSelectedRing = false;
  if (game.phase === 'AIMING' && game.selectedTargetBallId && cueBall && cueBall.state === 'ACTIVE') {
    const sel = balls.find((b) => b.id === game.selectedTargetBallId && b.state === 'ACTIVE');
    if (sel) {
      const targetAngle = Math.atan2(sel.z - cueBall.z, sel.x - cueBall.x);
      const diff = Math.abs(Math.atan2(Math.sin(targetAngle - game.aimAngle), Math.cos(targetAngle - game.aimAngle)));
      if (diff <= 0.49) {
        selectedTargetRing.position.set(sel.x, 0.0022, sel.z);
        selectedTargetRing.material.color.setHex(isLegalTargetBall(sel) ? 0x4ade80 : 0xf59e0b);
        showSelectedRing = true;
      } else {
        game.selectedTargetBallId = null;
      }
    } else {
      game.selectedTargetBallId = null;
    }
  }
  selectedTargetRing.visible = showSelectedRing;

  // 更新瞄准预测线与幽灵球
  if (aimAssistGroup.visible) {
    const hit = traceAimRay(balls, cueBall, cueBall.x, cueBall.z, dx, dz);
    const lineY = SPEC.ballRadius;

    aimMainLineGeo.setFromPoints([
      new THREE.Vector3(cueBall.x, lineY, cueBall.z),
      new THREE.Vector3(hit.gx, lineY, hit.gz)
    ]);
    aimMainLine.computeLineDistances();

    ghostBall.position.set(hit.gx, lineY, hit.gz);
    ghostBall.visible = true;

    if (hit.hitBall) {
      const legal = isLegalTargetBall(hit.hitBall);
      ghostRing.material.color.setHex(legal ? 0x4ade80 : 0xf87171);

      // 目标球前进方向预测线
      const nx = hit.hitBall.x - hit.gx;
      const nz = hit.hitBall.z - hit.gz;
      const nLen = Math.hypot(nx, nz) || 1;
      const tux = nx / nLen, tuz = nz / nLen;
      const previewLen = 0.42;

      targetDirLine.material.color.setHex(legal ? 0x4ade80 : 0xf87171);
      targetDirLineGeo.setFromPoints([
        new THREE.Vector3(hit.hitBall.x, lineY, hit.hitBall.z),
        new THREE.Vector3(hit.hitBall.x + tux * previewLen, lineY, hit.hitBall.z + tuz * previewLen)
      ]);
      targetDirLine.visible = true;

      // 母球撞击后 90° 分离角（切线方向）预测线
      const dot = dx * tux + dz * tuz;
      let cx = dx - dot * tux;
      let cz = dz - dot * tuz;
      const cLen = Math.hypot(cx, cz);
      if (cLen > 0.04) {
        cx /= cLen; cz /= cLen;
        cueDeflectLineGeo.setFromPoints([
          new THREE.Vector3(hit.gx, lineY, hit.gz),
          new THREE.Vector3(hit.gx + cx * 0.24, lineY, hit.gz + cz * 0.24)
        ]);
        cueDeflectLine.visible = true;
      } else {
        cueDeflectLine.visible = false;
      }
    } else {
      ghostRing.material.color.setHex(0xe2e8f0);
      targetDirLine.visible = false;
      cueDeflectLine.visible = false;
    }
  }
}

// =========================================================================
// 14. 装配场景、启动首局与主循环
// =========================================================================

startNewFrame();
snapCameraBehindCue(false);

requestAnimationFrame(() => {
  document.getElementById('loading-overlay').classList.add('done');
});

let prevTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - prevTime) * 0.001);
  prevTime = now;

  // 1. 键盘微调瞄准角、Shift 超精细鼠标/键盘降速、Alt+方向键调击球点与空格蓄力
  const isHumanAiming = game.phase === 'AIMING' && (game.mode !== 'ai' || game.currentPlayer === 0);
  const fine = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
  const altHeld = keysDown.has('AltLeft') || keysDown.has('AltRight');

  // 按住 Shift 拖动鼠标时灵敏度同步降为 1/10，实现鼠标丝滑超精细长台瞄准！
  controls.rotateSpeed = (isHumanAiming && activeCamMode === 'aim' && fine) ? 0.08 : 0.78;

  if (isHumanAiming) {
    // Alt + 上下左右方向键长按平滑调整击打点
    if (altHeld) {
      const spinHoldDelay = 160;
      let sxDir = 0;
      let syDir = 0;
      if (keysDown.has('ArrowLeft') && now - (keyPressTime.get('ArrowLeft') ?? Infinity) >= spinHoldDelay) sxDir -= 1;
      if (keysDown.has('ArrowRight') && now - (keyPressTime.get('ArrowRight') ?? Infinity) >= spinHoldDelay) sxDir += 1;
      if (keysDown.has('ArrowUp') && now - (keyPressTime.get('ArrowUp') ?? Infinity) >= spinHoldDelay) syDir += 1;
      if (keysDown.has('ArrowDown') && now - (keyPressTime.get('ArrowDown') ?? Infinity) >= spinHoldDelay) syDir -= 1;
      if (sxDir !== 0 || syDir !== 0) {
        const sLen = Math.hypot(sxDir, syDir);
        adjustSpin((sxDir / sLen) * 1.35 * dt, (syDir / sLen) * 1.35 * dt);
      }
    }

    // 瞄准视角下 Shift + ↑/↓ 长按平滑抬高/压低视角
    if (fine && !altHeld && activeCamMode === 'aim') {
      const elevHoldDelay = 140;
      let elevDir = 0;
      if (keysDown.has('ArrowUp') && now - (keyPressTime.get('ArrowUp') ?? Infinity) >= elevHoldDelay) elevDir -= 1;
      if (keysDown.has('ArrowDown') && now - (keyPressTime.get('ArrowDown') ?? Infinity) >= elevHoldDelay) elevDir += 1;
      if (elevDir !== 0) {
        aimSource = 'keyboard';
        adjustAimElevation(elevDir * 0.75 * dt);
      }
    }

    // 普通旋转 0.45 rad/s (~25.8°/s)；Shift 连续超精细 0.45°/s，轻点则单步 0.01°
    const rotSpeed = fine ? THREE.MathUtils.degToRad(0.45) : 0.45;
    const holdDelay = fine ? 170 : 0; // Shift 下轻点 170ms 内只执行单步微调，长按才平滑连续旋转
    let angleDelta = 0;

    const leftActive = keysDown.has('KeyA') || (!altHeld && keysDown.has('ArrowLeft'));
    const rightActive = keysDown.has('KeyD') || (!altHeld && keysDown.has('ArrowRight'));
    if (leftActive) {
      const t0 = altHeld
        ? (keyPressTime.get('KeyA') ?? Infinity)
        : Math.min(keyPressTime.get('KeyA') ?? Infinity, keyPressTime.get('ArrowLeft') ?? Infinity);
      if (now - t0 >= holdDelay) angleDelta -= rotSpeed * dt;
    }
    if (rightActive) {
      const t0 = altHeld
        ? (keyPressTime.get('KeyD') ?? Infinity)
        : Math.min(keyPressTime.get('KeyD') ?? Infinity, keyPressTime.get('ArrowRight') ?? Infinity);
      if (now - t0 >= holdDelay) angleDelta += rotSpeed * dt;
    }

    if (angleDelta !== 0) {
      aimSource = 'keyboard';
      game.aimAngle += angleDelta;
      syncAimCameraToAngle();
    }

    // 瞄准视角下，仅当由鼠标驱动相机转动时才由相机方向反算 aimAngle，彻底避免阻尼覆盖键盘超精细微调
    if (activeCamMode === 'aim' && !camAnim && !draggingPower && !draggingSpin && cueBall && cueBall.state === 'ACTIVE') {
      controls.target.set(cueBall.x, SPEC.ballRadius + 0.015, cueBall.z);
      if (aimSource === 'mouse') {
        const lookX = cueBall.x - camera.position.x;
        const lookZ = cueBall.z - camera.position.z;
        if (Math.hypot(lookX, lookZ) > 0.05) {
          game.aimAngle = Math.atan2(lookZ, lookX);
        }
      }
    }

    // 空格键平滑往返蓄力
    if (spaceCharging) {
      game.power += spaceChargeDir * dt * 0.78;
      if (game.power >= 1) { game.power = 1; spaceChargeDir = -1; }
      else if (game.power <= 0.05) { game.power = 0.05; spaceChargeDir = 1; }
      updatePowerUI(game.power);
    }
  }

  // 2. AI 思考与自动瞄准出杆流程
  if (game.phase === 'AI_THINKING') {
    if (!game.aiPlan) {
      game.aiPlan = computeOpponentAIShot(balls, game.targetStage, game.seqColorIndex);
    }
    // 平滑将球杆转到 AI 瞄准方向
    let diff = game.aiPlan.angle - game.aimAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    game.aimAngle += diff * Math.min(1, dt * 6.5);
    game.spinX = game.aiPlan.spinX;
    game.spinY = game.aiPlan.spinY;
    updateSpinUI();

    game.aiTimer -= dt;
    if (game.aiTimer <= 0.35) {
      game.power = THREE.MathUtils.lerp(game.power, game.aiPlan.power, Math.min(1, dt * 8));
      updatePowerUI(game.power);
    }
    if (game.aiTimer <= 0 && Math.abs(diff) < 0.025) {
      executeStrike(game.aiPlan.power);
    }
  }

  // 3. 物理步进与球局静止判定
  if (game.phase === 'BALLS_MOVING') {
    const moving = stepPhysics(dt);
    if (!moving) {
      evaluateShotOutcome();
    }
  }

  // 4. 相机平滑插值动画
  if (camAnim) {
    const t = Math.min((now - camAnim.startTime) / camAnim.duration, 1);
    const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    if (camAnim.orbitCue) {
      const angle = camAnim.fromAngle + camAnim.deltaAngle * ease;
      const hDist = THREE.MathUtils.lerp(camAnim.fromHorizDist, camAnim.toHorizDist, ease);
      const y = THREE.MathUtils.lerp(camAnim.fromY, camAnim.toY, ease);
      controls.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget, ease);
      camera.position.set(
        controls.target.x - Math.cos(angle) * hDist,
        y,
        controls.target.z - Math.sin(angle) * hDist
      );
    } else {
      camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos, ease);
      controls.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget, ease);
    }
    if (t >= 1) camAnim = null;
  }

  controls.update();

  updateCueAndAimVisuals(dt);
  updateDimensionLabels();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
