import * as THREE from 'three';
import { MM, SPEC, SPOTS, CORNER_STRAIGHT_STOP, MIDDLE_STRAIGHT_STOP } from '../constants.js';

export function createCueAndAssistVisuals(scene, brassMaterial, renderer = null) {
  // =========================================================================
  // 8. 3D 斯诺克实木球杆 + 幽灵球瞄准预测线 + D区摆球指示器
  // =========================================================================
  const cueGroup = new THREE.Group();
  scene.add(cueGroup);
  
  function createCueShaftTexture() {
    const cw = 512;
    const ch = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
  
    // 1. 北美白蜡木底色（从前端较浅的暖米白向后自然过渡）
    const ashGrad = ctx.createLinearGradient(0, 0, 0, ch);
    ashGrad.addColorStop(0.0, '#efe0be');
    ashGrad.addColorStop(0.45, '#e8cf9f');
    ashGrad.addColorStop(0.85, '#dfbe86');
    ashGrad.addColorStop(1.0, '#d6b074');
    ctx.fillStyle = ashGrad;
    ctx.fillRect(0, 0, cw, ch);
  
    // 2. 细腻纵向白蜡木木纤维纹理
    for (let i = 0; i < 190; i++) {
      const x = (i / 190) * cw;
      const alpha = 0.035 + ((i * 37) % 10) * 0.008;
      ctx.strokeStyle = (i % 3 === 0)
        ? `rgba(138, 95, 42, ${alpha})`
        : `rgba(182, 138, 76, ${alpha * 0.85})`;
      ctx.lineWidth = 1.2 + ((i * 13) % 3) * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      for (let y = 0; y <= ch; y += 128) {
        ctx.lineTo(x + Math.sin(y * 0.004 + i * 0.7) * 1.4, y);
      }
      ctx.stroke();
    }
  
    // 3. 斯诺克白蜡木标志性“箭纹”（顶部 u=0.5 与底部 u=0 对称分布，箭头指向皮头）
    const drawChevrons = (centerX) => {
      for (let row = 0; row < 18; row++) {
        const apexY = 55 + row * 94;
        if (apexY > ch * 0.88) break;
        const halfSpan = 54 + (row % 3) * 8;
        const drop = 110 + (row % 2) * 18;
        ctx.strokeStyle = 'rgba(128, 84, 34, 0.21)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(centerX - halfSpan, apexY + drop);
        ctx.quadraticCurveTo(centerX, apexY - 12, centerX + halfSpan, apexY + drop);
        ctx.stroke();
  
        ctx.strokeStyle = 'rgba(155, 108, 48, 0.11)';
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(centerX - halfSpan * 0.85, apexY + drop + 8);
        ctx.quadraticCurveTo(centerX, apexY - 2, centerX + halfSpan * 0.85, apexY + drop + 8);
        ctx.stroke();
      }
    };
    drawChevrons(cw * 0.5);
    drawChevrons(0);
    drawChevrons(cw);
  
    // 4. 经典四瓣手工插花乌木 + 枫木/酒红薄木饰线（从约 72% 处平滑插入至 3/4 黄铜接环）
    const spliceStartY = ch * 0.72;
    const spliceMergeY = ch * 0.935;
    const pointCenters = [cw * 0.0, cw * 0.25, cw * 0.5, cw * 0.75, cw * 1.0];
    const halfPitch = cw * 0.125;
  
    const drawSpliceLayers = (yOffset, fillStyle) => {
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      ctx.moveTo(0, ch);
      for (let i = 0; i < pointCenters.length; i++) {
        const cx = pointCenters[i];
        const tipY = spliceStartY + yOffset;
        const valleyY = Math.min(ch, spliceMergeY + yOffset * 0.45);
        if (i === 0) {
          ctx.lineTo(cx, tipY);
        } else {
          const midX = (pointCenters[i - 1] + cx) * 0.5;
          ctx.quadraticCurveTo(midX - halfPitch * 0.12, valleyY, midX, valleyY);
          ctx.quadraticCurveTo(midX + halfPitch * 0.12, valleyY, cx, tipY);
        }
      }
      ctx.lineTo(cw, ch);
      ctx.closePath();
      ctx.fill();
    };
  
    drawSpliceLayers(0, '#2a160c');     // 外侧极细深棕勾边
    drawSpliceLayers(14, '#f2e2be');    // 浅枫木饰线
    drawSpliceLayers(32, '#8b1e1e');    // 典雅酒红彩木饰线
    drawSpliceLayers(56, '#e8d4a2');    // 内侧细枫木饰线
    drawSpliceLayers(72, '#140f0d');    // 纯正乌木插花主体
  
    // 乌木区微弱深色木孔细节
    ctx.fillStyle = 'rgba(42, 30, 24, 0.25)';
    for (let i = 0; i < 120; i++) {
      const x = ((i * 73) % cw);
      const y = spliceMergeY + ((i * 29) % Math.max(1, ch - spliceMergeY));
      ctx.fillRect(x, y, 2, 16);
    }
  
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = (renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
    return tex;
  }
  
  function createCueButtTexture() {
    const cw = 512;
    const ch = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
  
    // 1. 乌木后把底色
    const buttGrad = ctx.createLinearGradient(0, 0, cw, 0);
    buttGrad.addColorStop(0.0, '#120d0b');
    buttGrad.addColorStop(0.5, '#1d1613');
    buttGrad.addColorStop(1.0, '#120d0b');
    ctx.fillStyle = buttGrad;
    ctx.fillRect(0, 0, cw, ch);
  
    // 2. 细腻乌木纵向木纹
    for (let i = 0; i < 140; i++) {
      const x = (i / 140) * cw;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(48, 34, 26, 0.28)' : 'rgba(6, 4, 3, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ch);
      ctx.stroke();
    }
  
    // 3. 后把饰面红木/枫木双色插花点缀（传统斯诺克手工后把工艺）
    const drawLowerAccent = (cx) => {
      const topY = ch * 0.26;
      const botY = ch * 0.62;
      const drawDiamond = (insetX, insetY, color) => {
        const w = Math.max(2, 26 - insetX);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(cx, topY + insetY);
        ctx.lineTo(cx + w, botY);
        ctx.lineTo(cx - w, botY);
        ctx.closePath();
        ctx.fill();
      };
      drawDiamond(0, 0, '#e8d4a2');
      drawDiamond(5, 16, '#8b1e1e');
      drawDiamond(11, 34, '#3b1c12');
    };
    drawLowerAccent(cw * 0.25);
    drawLowerAccent(cw * 0.75);
  
    // 4. 后把顶面居中烫金手工铭牌（u = 0.5 对应球杆正上方）
    const plateW = 92;
    const plateH = 148;
    const plateX = cw * 0.5 - plateW * 0.5;
    const plateY = ch * 0.70;
    const plateGrad = ctx.createLinearGradient(plateX, plateY, plateX + plateW, plateY + plateH);
    plateGrad.addColorStop(0, '#a67c2e');
    plateGrad.addColorStop(0.5, '#f0d078');
    plateGrad.addColorStop(1, '#8f6720');
    ctx.fillStyle = '#0c0908';
    ctx.fillRect(plateX - 4, plateY - 4, plateW + 8, plateH + 8);
    ctx.strokeStyle = plateGrad;
    ctx.lineWidth = 3;
    ctx.strokeRect(plateX, plateY, plateW, plateH);
  
    ctx.save();
    ctx.translate(cw * 0.5, plateY + plateH * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#e8c76d';
    ctx.font = 'bold 17px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MASTER CUE', 0, -9);
    ctx.font = '600 11px sans-serif';
    ctx.fillStyle = '#c8a652';
    ctx.fillText('HAND SPLICED', 0, 10);
    ctx.restore();
  
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = (renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
    return tex;
  }
  
  function buildCueStick() {
    // 标准 WPBSA 职业斯诺克球杆 1:1 真实规格：
    // 全长 1450mm (57.1")，皮头 Ø9.5mm，黄铜先角长 8.0mm，均匀锥度渐变至尾径 Ø29.5mm，3/4 黄铜快接环
    // 局部坐标系：皮头顶点位于 z = 0，球杆沿 +Z 向尾端延伸（lookAt 对准白球后上方）
    const TIP_R = 4.75 * MM;         // Ø9.5mm 斯诺克标准皮头半径
    const BUTT_R = 14.75 * MM;       // Ø29.5mm 标准后把尾径半径
    const DOME_H = 2.2 * MM;         // 弧形皮头拱高
    const LEATHER_END = 5.0 * MM;    // 多层牛皮侧壁结束位置
    const FERRULE_START = 5.5 * MM;  // 先角起点（含 0.5mm 黑色纤维垫片）
    const FERRULE_END = 13.5 * MM;   // 8.0mm 实心黄铜先角终点
    const JOINT_START = 1.080;       // 3/4 黄铜快接环起点
    const JOINT_END = 1.092;         // 3/4 黄铜快接环终点 (12mm)
    const BUTT_END = 1.446;          // 乌木后把终点
    const COLLAR_END = 1.450;        // 尾部黄铜饰环终点
    const BUMPER_END = 1.456;        // 尾部橡胶防撞垫终点
  
    // 连续均匀锥度函数：从先角前端 Ø9.5mm 平滑线性渐粗至尾部 Ø29.5mm，无任何台阶错位
    const cueRadiusAt = (z) => {
      const t = THREE.MathUtils.clamp((z - FERRULE_START) / (BUTT_END - FERRULE_START), 0, 1);
      return THREE.MathUtils.lerp(TIP_R, BUTT_R, t);
    };
  
    // 构造沿 +Z 延伸的正确朝向圆台：CylinderGeometry +Y(rFront) 经 rotateX(-PI/2) 精确映射到 -Z(zFront)
    // thetaStart = Math.PI 使纹理接缝隐藏在球杆正下方，u = 0.5 正对球杆顶面
    const makeCueSegment = (zFront, zBack, rFront, rBack, radialSegs, mat, openEnded = false) => {
      const len = zBack - zFront;
      const geo = new THREE.CylinderGeometry(rFront, rBack, len, radialSegs, 1, openEnded, Math.PI, Math.PI * 2);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, (zFront + zBack) * 0.5);
      return new THREE.Mesh(geo, mat);
    };
  
    const cueShaftTex = createCueShaftTexture();
    const cueButtTex = createCueButtTexture();
  
    const chalkTipMat = new THREE.MeshStandardMaterial({
      color: 0x356ea8, // 真实三角/Master 蓝巧克粉质感
      roughness: 0.94,
      metalness: 0.0
    });
    const leatherSideMat = new THREE.MeshStandardMaterial({
      color: 0x422616, // 多层压制牛皮侧壁
      roughness: 0.78,
      metalness: 0.0
    });
    const tipPadMat = new THREE.MeshStandardMaterial({
      color: 0x161616, // 碳纤维皮头垫片
      roughness: 0.85,
      metalness: 0.0
    });
    const shaftMat = new THREE.MeshPhysicalMaterial({
      map: cueShaftTex,
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22
    });
    const buttMat = new THREE.MeshPhysicalMaterial({
      map: cueButtTex,
      roughness: 0.20,
      metalness: 0.04,
      clearcoat: 0.82,
      clearcoatRoughness: 0.14
    });
    const jointSeamMat = new THREE.MeshStandardMaterial({
      color: 0x1a1510,
      roughness: 0.5,
      metalness: 0.4
    });
    const bumperMat = new THREE.MeshStandardMaterial({
      color: 0x171717,
      roughness: 0.82,
      metalness: 0.05
    });
  
    // 1. 弧面蓝巧克皮头顶帽 (0 ~ 2.2mm，外法线球冠精确贴合 z = 0)
    const domeR = TIP_R - 0.04 * MM;
    const tipDomeGeo = new THREE.SphereGeometry(domeR, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    tipDomeGeo.scale(1, DOME_H / domeR, 1);
    tipDomeGeo.rotateX(-Math.PI / 2);
    tipDomeGeo.translate(0, 0, DOME_H);
    const tipDome = new THREE.Mesh(tipDomeGeo, chalkTipMat);
    cueGroup.add(tipDome);
  
    // 2. 多层压制牛皮侧壁 (2.2mm ~ 5.0mm)
    const tipLeather = makeCueSegment(DOME_H, LEATHER_END, domeR, TIP_R, 24, leatherSideMat, true);
    cueGroup.add(tipLeather);
  
    // 3. 黑色皮头防震垫片 (5.0mm ~ 5.5mm)
    const tipPad = makeCueSegment(LEATHER_END, FERRULE_START, TIP_R, TIP_R, 24, tipPadMat, true);
    cueGroup.add(tipPad);
  
    // 4. 实心抛光黄铜先角 Ferrule (5.5mm ~ 13.5mm，标准斯诺克 8mm 短铜箍)
    const ferrule = makeCueSegment(
      FERRULE_START,
      FERRULE_END,
      cueRadiusAt(FERRULE_START),
      cueRadiusAt(FERRULE_END),
      24,
      brassMaterial,
      true
    );
    ferrule.castShadow = true;
    cueGroup.add(ferrule);
  
    // 5. 北美白蜡木 3/4 前肢 + 四瓣手工插花乌木过渡段 (13.5mm ~ 1.080m)
    const shaft = makeCueSegment(
      FERRULE_END,
      JOINT_START,
      cueRadiusAt(FERRULE_END),
      cueRadiusAt(JOINT_START),
      28,
      shaftMat,
      true
    );
    shaft.castShadow = true;
    cueGroup.add(shaft);
  
    // 6. 3/4 精密黄铜快接环 (1.080m ~ 1.092m，中间带极细暗色接口缝)
    const jointMid = (JOINT_START + JOINT_END) * 0.5;
    const jointHalfGap = 0.4 * MM;
    const jointFront = makeCueSegment(
      JOINT_START,
      jointMid - jointHalfGap,
      cueRadiusAt(JOINT_START),
      cueRadiusAt(jointMid - jointHalfGap),
      28,
      brassMaterial,
      true
    );
    const jointSeam = makeCueSegment(
      jointMid - jointHalfGap,
      jointMid + jointHalfGap,
      cueRadiusAt(jointMid) - 0.12 * MM,
      cueRadiusAt(jointMid) - 0.12 * MM,
      28,
      jointSeamMat,
      true
    );
    const jointBack = makeCueSegment(
      jointMid + jointHalfGap,
      JOINT_END,
      cueRadiusAt(jointMid + jointHalfGap),
      cueRadiusAt(JOINT_END),
      28,
      brassMaterial,
      true
    );
    jointFront.castShadow = true;
    jointBack.castShadow = true;
    cueGroup.add(jointFront, jointSeam, jointBack);
  
    // 7. 乌木 1/4 后把 + 彩木饰花 + 烫金铭牌 (1.092m ~ 1.446m)
    const butt = makeCueSegment(
      JOINT_END,
      BUTT_END,
      cueRadiusAt(JOINT_END),
      cueRadiusAt(BUTT_END),
      28,
      buttMat,
      true
    );
    butt.castShadow = true;
    cueGroup.add(butt);
  
    // 8. 尾部黄铜饰环 + 倒角橡胶防撞尾垫 (1.446m ~ 1.456m)
    const buttCollar = makeCueSegment(BUTT_END, COLLAR_END, BUTT_R, BUTT_R, 28, brassMaterial, true);
    const buttBumper = makeCueSegment(COLLAR_END, BUMPER_END, BUTT_R, BUTT_R - 1.3 * MM, 28, bumperMat, false);
    buttCollar.castShadow = true;
    cueGroup.add(buttCollar, buttBumper);
  }
  
  // 瞄准辅助线组（虚线主瞄准线 + 半透明幽灵球 + 目标球切线预测 + 母球分离线）
  const aimAssistGroup = new THREE.Group();
  scene.add(aimAssistGroup);
  
  const aimMainLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const aimMainLineMat = new THREE.LineDashedMaterial({
    color: 0xffffff,
    dashSize: 0.025,
    gapSize: 0.015,
    transparent: true,
    opacity: 0.85
  });
  const aimMainLine = new THREE.Line(aimMainLineGeo, aimMainLineMat);
  aimMainLine.frustumCulled = false;
  aimAssistGroup.add(aimMainLine);
  
  const ghostBall = new THREE.Mesh(
    new THREE.SphereGeometry(SPEC.ballRadius, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, wireframe: false })
  );
  const ghostRing = new THREE.Mesh(
    new THREE.RingGeometry(SPEC.ballRadius * 0.92, SPEC.ballRadius * 1.06, 36),
    new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
  );
  ghostRing.rotation.x = -Math.PI / 2;
  ghostRing.position.y = -SPEC.ballRadius + 0.002;
  ghostBall.add(ghostRing);
  aimAssistGroup.add(ghostBall);
  
  const targetDirLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const targetDirLine = new THREE.Line(
    targetDirLineGeo,
    new THREE.LineBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.92 })
  );
  targetDirLine.frustumCulled = false;
  aimAssistGroup.add(targetDirLine);

  const targetArrowGeo = new THREE.BufferGeometry();
  const targetArrowMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const targetArrowMesh = new THREE.Mesh(targetArrowGeo, targetArrowMat);
  targetArrowMesh.frustumCulled = false;
  aimAssistGroup.add(targetArrowMesh);
  
  const cueDeflectLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const cueDeflectLine = new THREE.Line(
    cueDeflectLineGeo,
    new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.72 })
  );
  cueDeflectLine.frustumCulled = false;
  aimAssistGroup.add(cueDeflectLine);

  const cueDeflectArrowGeo = new THREE.BufferGeometry();
  const cueDeflectArrowMat = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const cueDeflectArrowMesh = new THREE.Mesh(cueDeflectArrowGeo, cueDeflectArrowMat);
  cueDeflectArrowMesh.frustumCulled = false;
  aimAssistGroup.add(cueDeflectArrowMesh);

  // 母球停止区域 3D 指示组（贴合台面且自动沿库边内径裁剪，绝不穿模实木库边）
  const STOP_ZONE_SEGS = 48;
  const cueStopZoneGroup = new THREE.Group();
  cueStopZoneGroup.visible = false;
  aimAssistGroup.add(cueStopZoneGroup);

  const stopFillPositions = new Float32Array(STOP_ZONE_SEGS * 3 * 3);
  const cueStopFillGeo = new THREE.BufferGeometry();
  cueStopFillGeo.setAttribute('position', new THREE.BufferAttribute(stopFillPositions, 3));
  const cueStopFillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const cueStopFill = new THREE.Mesh(cueStopFillGeo, cueStopFillMat);
  cueStopFill.frustumCulled = false;
  cueStopZoneGroup.add(cueStopFill);

  const stopRingPositions = new Float32Array(STOP_ZONE_SEGS * 3);
  const cueStopRingGeo = new THREE.BufferGeometry();
  cueStopRingGeo.setAttribute('position', new THREE.BufferAttribute(stopRingPositions, 3));
  const cueStopRingMat = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.82,
    depthWrite: false
  });
  const cueStopRing = new THREE.LineLoop(cueStopRingGeo, cueStopRingMat);
  cueStopRing.frustumCulled = false;
  cueStopZoneGroup.add(cueStopRing);

  const cueStopInnerDotMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const cueStopInnerDot = new THREE.Mesh(new THREE.CircleGeometry(0.011, 20), cueStopInnerDotMat);
  cueStopInnerDot.rotation.x = -Math.PI / 2;
  cueStopZoneGroup.add(cueStopInnerDot);

  const cueStopZone = {
    group: cueStopZoneGroup,
    segs: STOP_ZONE_SEGS,
    fillGeo: cueStopFillGeo,
    fillMat: cueStopFillMat,
    ringGeo: cueStopRingGeo,
    ringMat: cueStopRingMat,
    innerDot: cueStopInnerDot,
    innerDotMat: cueStopInnerDotMat
  };
  
  // D 区摆球高亮半圆指示贴片
  const dZoneHighlight = new THREE.Mesh(
    new THREE.CircleGeometry(SPEC.dRadius, 48, 0, Math.PI),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
  );
  dZoneHighlight.rotation.x = Math.PI / 2; // 半圆朝向 +Z 底库方向
  dZoneHighlight.position.set(0, 0.0018, SPOTS.baulkZ);
  dZoneHighlight.visible = false;
  scene.add(dZoneHighlight);

  // 单击选中目标球时的台面高亮光环
  const selectedTargetRing = new THREE.Mesh(
    new THREE.RingGeometry(SPEC.ballRadius * 1.15, SPEC.ballRadius * 1.44, 40),
    new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
  );
  selectedTargetRing.rotation.x = -Math.PI / 2;
  selectedTargetRing.position.y = 0.0022;
  selectedTargetRing.visible = false;
  scene.add(selectedTargetRing);
  

  buildCueStick();

  // AI 智能指导 3D 走位与瞄准可视化组
  const coachGroup = new THREE.Group();
  coachGroup.visible = false;
  scene.add(coachGroup);

  const coachAimLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const coachAimLine = new THREE.Line(
    coachAimLineGeo,
    new THREE.LineDashedMaterial({ color: 0x22d3ee, dashSize: 0.03, gapSize: 0.018, transparent: true, opacity: 0.9 })
  );
  coachAimLine.frustumCulled = false;
  coachGroup.add(coachAimLine);

  const coachGhostRing = new THREE.Mesh(
    new THREE.RingGeometry(SPEC.ballRadius * 0.95, SPEC.ballRadius * 1.18, 36),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88, side: THREE.DoubleSide })
  );
  coachGhostRing.rotation.x = -Math.PI / 2;
  coachGroup.add(coachGhostRing);

  const coachTargetRing = new THREE.Mesh(
    new THREE.RingGeometry(SPEC.ballRadius * 1.15, SPEC.ballRadius * 1.52, 40),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, side: THREE.DoubleSide })
  );
  coachTargetRing.rotation.x = -Math.PI / 2;
  coachGroup.add(coachTargetRing);

  const coachPotLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const coachPotLine = new THREE.Line(
    coachPotLineGeo,
    new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78 })
  );
  coachPotLine.frustumCulled = false;
  coachGroup.add(coachPotLine);

  const coachCuePathGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const coachCuePathLine = new THREE.Line(
    coachCuePathGeo,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 })
  );
  coachCuePathLine.frustumCulled = false;
  coachGroup.add(coachCuePathLine);

  const coachRestRing = new THREE.Mesh(
    new THREE.RingGeometry(SPEC.ballRadius * 0.85, SPEC.ballRadius * 1.25, 36),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
  );
  coachRestRing.rotation.x = -Math.PI / 2;
  coachGroup.add(coachRestRing);

  const coachNextBallRing = new THREE.Mesh(
    new THREE.RingGeometry(SPEC.ballRadius * 1.15, SPEC.ballRadius * 1.48, 36),
    new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.88, side: THREE.DoubleSide })
  );
  coachNextBallRing.rotation.x = -Math.PI / 2;
  coachGroup.add(coachNextBallRing);

  const coachNextLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()
  ]);
  const coachNextLine = new THREE.Line(
    coachNextLineGeo,
    new THREE.LineDashedMaterial({ color: 0xc084fc, dashSize: 0.035, gapSize: 0.022, transparent: true, opacity: 0.75 })
  );
  coachNextLine.frustumCulled = false;
  coachGroup.add(coachNextLine);

  return {
    cueGroup,
    aimAssistGroup,
    aimMainLine,
    aimMainLineGeo,
    ghostBall,
    ghostRing,
    targetDirLine,
    targetDirLineGeo,
    targetArrowMesh,
    targetArrowGeo,
    cueDeflectLine,
    cueDeflectLineGeo,
    cueDeflectArrowMesh,
    cueDeflectArrowGeo,
    cueStopZone,
    dZoneHighlight,
    selectedTargetRing,
    coachGroup,
    coachElements: {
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
    }
  };
}

// 将折线路径构建为与斯诺克球等宽（52.5mm）的扁平箭头带几何体
export function updateArrowRibbonGeometry(
  geo,
  points,
  width = SPEC.ballDiameter,
  headLength = SPEC.ballDiameter * 1.12,
  headWidth = SPEC.ballDiameter * 1.44
) {
  if (!points || points.length < 2) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return;
  }

  // 过滤过近的重复点
  const clean = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = clean[clean.length - 1];
    const p = points[i];
    if (Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-4) {
      clean.push(p);
    }
  }
  if (clean.length < 2) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return;
  }

  // 计算每段长度与总长度
  const segLens = [];
  let totalLen = 0;
  for (let i = 0; i < clean.length - 1; i++) {
    const len = Math.hypot(clean[i + 1].x - clean[i].x, clean[i + 1].z - clean[i].z);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 0.008) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return;
  }

  const effHeadLen = Math.min(headLength, totalLen * 0.48);
  const shaftTargetLen = Math.max(0.001, totalLen - effHeadLen);
  const y = clean[0].y;

  // 截取箭杆折线（总长减去箭头长度）
  const shaftPts = [clean[0]];
  let accum = 0;
  let endDirX = 1;
  let endDirZ = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    const a = clean[i];
    const b = clean[i + 1];
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    if (accum + len >= shaftTargetLen) {
      const rem = shaftTargetLen - accum;
      shaftPts.push(new THREE.Vector3(a.x + ux * rem, y, a.z + uz * rem));
      endDirX = ux;
      endDirZ = uz;
      break;
    } else {
      shaftPts.push(b);
      accum += len;
      endDirX = ux;
      endDirZ = uz;
    }
  }

  const tipPt = clean[clean.length - 1];
  const lastSegStart = shaftPts[shaftPts.length - 1];
  const tipDx = tipPt.x - lastSegStart.x;
  const tipDz = tipPt.z - lastSegStart.z;
  const tipDist = Math.hypot(tipDx, tipDz);
  if (tipDist > 1e-4) {
    endDirX = tipDx / tipDist;
    endDirZ = tipDz / tipDist;
  }

  const halfW = width * 0.5;
  const leftPts = [];
  const rightPts = [];

  for (let i = 0; i < shaftPts.length; i++) {
    const p = shaftPts[i];
    let nx, nz;
    if (i === 0) {
      const b = shaftPts[1];
      const len = Math.hypot(b.x - p.x, b.z - p.z) || 1;
      const ux = (b.x - p.x) / len;
      const uz = (b.z - p.z) / len;
      nx = -uz;
      nz = ux;
      leftPts.push([p.x + nx * halfW, p.z + nz * halfW]);
      rightPts.push([p.x - nx * halfW, p.z - nz * halfW]);
    } else if (i === shaftPts.length - 1) {
      const a = shaftPts[i - 1];
      const len = Math.hypot(p.x - a.x, p.z - a.z) || 1;
      const ux = (p.x - a.x) / len;
      const uz = (p.z - a.z) / len;
      nx = -uz;
      nz = ux;
      leftPts.push([p.x + nx * halfW, p.z + nz * halfW]);
      rightPts.push([p.x - nx * halfW, p.z - nz * halfW]);
    } else {
      const a = shaftPts[i - 1];
      const b = shaftPts[i + 1];
      const len1 = Math.hypot(p.x - a.x, p.z - a.z) || 1;
      const len2 = Math.hypot(b.x - p.x, b.z - p.z) || 1;
      const u1x = (p.x - a.x) / len1, u1z = (p.z - a.z) / len1;
      const u2x = (b.x - p.x) / len2, u2z = (b.z - p.z) / len2;
      const n1x = -u1z, n1z = u1x;
      const n2x = -u2z, n2z = u2x;
      let mx = n1x + n2x;
      let mz = n1z + n2z;
      const mLen = Math.hypot(mx, mz);
      if (mLen < 1e-4) {
        nx = n1x; nz = n1z;
        leftPts.push([p.x + nx * halfW, p.z + nz * halfW]);
        rightPts.push([p.x - nx * halfW, p.z - nz * halfW]);
      } else {
        mx /= mLen; mz /= mLen;
        const cosHalf = Math.max(0.45, mx * n1x + mz * n1z);
        const miterLen = Math.min(halfW * 1.9, halfW / cosHalf);
        leftPts.push([p.x + mx * miterLen, p.z + mz * miterLen]);
        rightPts.push([p.x - mx * miterLen, p.z - mz * miterLen]);
      }
    }
  }

  const verts = [];
  const pushTri = (ax, az, bx, bz, cx, cz) => {
    verts.push(ax, y, az, bx, y, bz, cx, y, cz);
  };

  // 箭杆四边形带
  for (let i = 0; i < shaftPts.length - 1; i++) {
    const l0 = leftPts[i], r0 = rightPts[i];
    const l1 = leftPts[i + 1], r1 = rightPts[i + 1];
    pushTri(l0[0], l0[1], r0[0], r0[1], l1[0], l1[1]);
    pushTri(r0[0], r0[1], r1[0], r1[1], l1[0], l1[1]);
  }

  // 末端三角形箭头
  const hNx = -endDirZ;
  const hNz = endDirX;
  const headHalfW = (headWidth * 0.5) * Math.min(1, effHeadLen / Math.max(0.01, headLength * 0.65));
  const base = shaftPts[shaftPts.length - 1];
  pushTri(
    base.x + hNx * headHalfW, base.z + hNz * headHalfW,
    base.x - hNx * headHalfW, base.z - hNz * headHalfW,
    tipPt.x, tipPt.z
  );

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeBoundingSphere();
}

// 射线求交精确预测母球前进第一个碰撞点（球或库边）
export function traceAimRay(balls, cueBall, startX, startZ, dirX, dirZ) {
  let bestT = 4.2;
  let hitBall = null;
  const R = SPEC.ballRadius;
  const D = SPEC.ballDiameter;

  // 1. 与有效库边矩形的近似求交上限
  if (dirX > 1e-6) bestT = Math.min(bestT, (SPEC.halfW - R - startX) / dirX);
  else if (dirX < -1e-6) bestT = Math.min(bestT, (-SPEC.halfW + R - startX) / dirX);
  if (dirZ > 1e-6) bestT = Math.min(bestT, (SPEC.halfL - R - startZ) / dirZ);
  else if (dirZ < -1e-6) bestT = Math.min(bestT, (-SPEC.halfL + R - startZ) / dirZ);
  bestT = Math.max(0.01, bestT);

  // 2. 与所有场上 ACTIVE 球求最近圆-射线交点
  for (const b of balls) {
    if (b === cueBall || b.state !== 'ACTIVE') continue;
    const ocx = b.x - startX;
    const ocz = b.z - startZ;
    const proj = ocx * dirX + ocz * dirZ;
    if (proj <= 0) continue;
    const perpSq = (ocx * ocx + ocz * ocz) - proj * proj;
    if (perpSq < D * D) {
      const tHit = proj - Math.sqrt(D * D - perpSq);
      if (tHit > 0.001 && tHit < bestT) {
        bestT = tHit;
        hitBall = b;
      }
    }
  }

  return {
    t: bestT,
    gx: startX + dirX * bestT,
    gz: startZ + dirZ * bestT,
    hitBall
  };
}

// 追踪目标球/母球预测轨迹（碰到台边吃库反弹转折、碰到其他球时按碰撞方向转折，袋口不误反弹）
export function tracePreviewPath(
  balls,
  ignoreBallIds,
  startX,
  startZ,
  dirX,
  dirZ,
  maxLen,
  lineY,
  maxBounces = 2,
  stopOnHeadOn = false
) {
  const R = SPEC.ballRadius;
  const D = SPEC.ballDiameter;
  const minX = -SPEC.halfW + R;
  const maxX = SPEC.halfW - R;
  const minZ = -SPEC.halfL + R;
  const maxZ = SPEC.halfL - R;
  const xStraightLimit = SPEC.halfW - CORNER_STRAIGHT_STOP;
  const zCornerLimit = SPEC.halfL - CORNER_STRAIGHT_STOP;
  const zMiddleLimit = MIDDLE_STRAIGHT_STOP;

  const ignored = new Set(ignoreBallIds || []);
  const pts = [new THREE.Vector3(startX, lineY, startZ)];
  let cx = startX;
  let cz = startZ;
  let vx = dirX;
  let vz = dirZ;
  let rem = maxLen;

  for (let bounce = 0; bounce <= maxBounces && rem > 1e-4; bounce++) {
    // 1. 检测库边碰撞
    let tWall = Infinity;
    let hitAxis = null;

    if (vx > 1e-6) {
      const t = Math.max(0, (maxX - cx) / vx);
      if (t < tWall) { tWall = t; hitAxis = 'x'; }
    } else if (vx < -1e-6) {
      const t = Math.max(0, (minX - cx) / vx);
      if (t < tWall) { tWall = t; hitAxis = 'x'; }
    }

    if (vz > 1e-6) {
      const t = Math.max(0, (maxZ - cz) / vz);
      if (t < tWall) { tWall = t; hitAxis = 'z'; }
    } else if (vz < -1e-6) {
      const t = Math.max(0, (minZ - cz) / vz);
      if (t < tWall) { tWall = t; hitAxis = 'z'; }
    }

    // 2. 检测与场上其他 ACTIVE 球的碰撞
    let tBall = Infinity;
    let hitBall = null;
    if (balls && balls.length) {
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        if (b.state !== 'ACTIVE' || ignored.has(b.id)) continue;
        const ocx = b.x - cx;
        const ocz = b.z - cz;
        const proj = ocx * vx + ocz * vz;
        if (proj <= 0) continue;
        const perpSq = (ocx * ocx + ocz * ocz) - proj * proj;
        if (perpSq < D * D) {
          const tHit = proj - Math.sqrt(D * D - perpSq);
          if (tHit > 0.0015 && tHit < tBall) {
            tBall = tHit;
            hitBall = b;
          }
        }
      }
    }

    const nearestT = Math.min(tWall, tBall);
    if (!Number.isFinite(nearestT) || nearestT >= rem) {
      pts.push(new THREE.Vector3(cx + vx * rem, lineY, cz + vz * rem));
      break;
    }

    // 3. 先碰到其他球：在碰撞点转折
    if (tBall < tWall && hitBall) {
      const hx = cx + vx * tBall;
      const hz = cz + vz * tBall;
      if (tBall > 1e-4) pts.push(new THREE.Vector3(hx, lineY, hz));

      ignored.add(hitBall.id);
      rem -= tBall;
      cx = hx;
      cz = hz;

      if (bounce === maxBounces || rem < 0.01) break;

      const nx = hitBall.x - hx;
      const nz = hitBall.z - hz;
      const nLen = Math.hypot(nx, nz) || 1;
      const nux = nx / nLen;
      const nuz = nz / nLen;
      const dot = vx * nux + vz * nuz;
      const tx = vx - dot * nux;
      const tz = vz - dot * nuz;
      const tLen = Math.hypot(tx, tz);

      if (tLen > 0.14) {
        // 偏角碰球：沿切线方向转折
        vx = tx / tLen;
        vz = tz / tLen;
      } else if (stopOnHeadOn) {
        // 母球正撞其他球停在接触点
        break;
      } else {
        // 目标球近乎正撞传球 (plant)：沿被撞球法线方向延续
        vx = nux;
        vz = nuz;
      }
      continue;
    }

    // 4. 先碰到库边：判断是否在平直库边段（袋口不误反弹）
    const hx = cx + vx * tWall;
    const hz = cz + vz * tWall;
    const hitsStraightCushion =
      hitAxis === 'x'
        ? (Math.abs(hz) >= zMiddleLimit && Math.abs(hz) <= zCornerLimit)
        : (Math.abs(hx) <= xStraightLimit);

    if (!hitsStraightCushion) {
      const pocketExtra = Math.min(rem, tWall + 0.045);
      pts.push(new THREE.Vector3(cx + vx * pocketExtra, lineY, cz + vz * pocketExtra));
      break;
    }

    if (tWall > 1e-4) {
      pts.push(new THREE.Vector3(hx, lineY, hz));
    }

    cx = hx;
    cz = hz;
    rem -= tWall;

    if (bounce === maxBounces) break;

    if (hitAxis === 'x') vx = -vx;
    else vz = -vz;
  }

  if (pts.length < 2) {
    pts.push(new THREE.Vector3(cx + vx * Math.min(rem, 0.01), lineY, cz + vz * Math.min(rem, 0.01)));
  }

  return pts;
}

export function traceCushionPreviewPath(startX, startZ, dirX, dirZ, maxLen, lineY, maxBounces = 1) {
  return tracePreviewPath(null, null, startX, startZ, dirX, dirZ, maxLen, lineY, maxBounces, false);
}

/**
 * 将物理预演得到的 2D 折线按最大显示长度截断，转为 3D Vector3 数组
 */
export function truncatePreviewPath(pts2d, maxLen, lineY) {
  if (!pts2d || pts2d.length < 2) return [];
  const out = [new THREE.Vector3(pts2d[0][0], lineY, pts2d[0][1])];
  let acc = 0;
  for (let i = 1; i < pts2d.length; i++) {
    const x0 = pts2d[i - 1][0];
    const z0 = pts2d[i - 1][1];
    const x1 = pts2d[i][0];
    const z1 = pts2d[i][1];
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    if (segLen < 1e-5) continue;
    if (acc + segLen >= maxLen) {
      const t = (maxLen - acc) / segLen;
      out.push(new THREE.Vector3(x0 + (x1 - x0) * t, lineY, z0 + (z1 - z0) * t));
      break;
    }
    out.push(new THREE.Vector3(x1, lineY, z1));
    acc += segLen;
  }
  return out;
}

/**
 * 更新母球停止区域贴片（射线-矩形精确裁剪到库边内侧，绝不穿透实木库边）
 */
export function updateClippedStopZone(cueStopZone, cx, cz, radius, isScratch, diffPreset) {
  if (!cueStopZone) return;
  const margin = 0.005;
  const minX = -SPEC.halfW + margin;
  const maxX = SPEC.halfW - margin;
  const minZ = -SPEC.halfL + margin;
  const maxZ = SPEC.halfL - margin;

  const centerX = THREE.MathUtils.clamp(cx, minX, maxX);
  const centerZ = THREE.MathUtils.clamp(cz, minZ, maxZ);
  const effRadius = isScratch ? Math.min(radius, 0.072) : radius;

  const yFill = 0.0020;
  const yRing = 0.0024;
  const segs = cueStopZone.segs;
  const fillArr = cueStopZone.fillGeo.attributes.position.array;
  const ringArr = cueStopZone.ringGeo.attributes.position.array;

  const px = new Float32Array(segs);
  const pz = new Float32Array(segs);

  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let maxT = effRadius;
    if (!isScratch) {
      if (dx > 1e-6) maxT = Math.min(maxT, (maxX - centerX) / dx);
      else if (dx < -1e-6) maxT = Math.min(maxT, (minX - centerX) / dx);
      if (dz > 1e-6) maxT = Math.min(maxT, (maxZ - centerZ) / dz);
      else if (dz < -1e-6) maxT = Math.min(maxT, (minZ - centerZ) / dz);
      if (maxT < 0) maxT = 0;
    }
    const vx = centerX + dx * maxT;
    const vz = centerZ + dz * maxT;
    px[i] = vx;
    pz[i] = vz;
    ringArr[i * 3] = vx;
    ringArr[i * 3 + 1] = yRing;
    ringArr[i * 3 + 2] = vz;
  }

  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    const base = i * 9;
    fillArr[base] = centerX;
    fillArr[base + 1] = yFill;
    fillArr[base + 2] = centerZ;
    fillArr[base + 3] = px[i];
    fillArr[base + 4] = yFill;
    fillArr[base + 5] = pz[i];
    fillArr[base + 6] = px[next];
    fillArr[base + 7] = yFill;
    fillArr[base + 8] = pz[next];
  }

  cueStopZone.fillGeo.attributes.position.needsUpdate = true;
  cueStopZone.ringGeo.attributes.position.needsUpdate = true;

  const fillColor = isScratch ? 0xef4444 : 0x38bdf8;
  const ringColor = isScratch ? 0xfca5a5 : 0x7dd3fc;
  cueStopZone.fillMat.color.setHex(fillColor);
  cueStopZone.fillMat.opacity = isScratch ? 0.28 : diffPreset.zoneFillOpacity;
  cueStopZone.ringMat.color.setHex(ringColor);
  cueStopZone.ringMat.opacity = isScratch ? 0.92 : diffPreset.zoneRingOpacity;

  const showDot = isScratch || diffPreset.showStopCenterDot;
  cueStopZone.innerDot.visible = showDot;
  if (showDot) {
    cueStopZone.innerDot.position.set(centerX, yRing + 0.0002, centerZ);
    cueStopZone.innerDotMat.color.setHex(isScratch ? 0xfee2e2 : 0xe0f2fe);
  }

  cueStopZone.group.visible = true;
}
