import * as THREE from 'three';
import {
  SPEC,
  CORNER_HALF,
  CORNER_TAN_LEN,
  CORNER_STRAIGHT_STOP,
  MIDDLE_HALF,
  MIDDLE_STRAIGHT_STOP,
  INV_SQRT2,
  SPOTS,
  POCKETS
} from '../constants.js';
import { BED_TEX_BOUNDS, createBrassPlaqueTexture } from './textures.js';

export function buildSnookerTable(scene, mats) {
  const {
    bedMaterial,
    cushionClothMaterial,
    woodMaterial,
    darkWoodMaterial,
    brassMaterial,
    leatherMaterial,
    netMaterial,
    pocketInteriorMat
  } = mats;

  // =========================================================================
  // 5. 构建 1:1 真实斯诺克球桌几何（完全保留经实测验证的完美结构）
  // =========================================================================
  const tableGroup = new THREE.Group();
  scene.add(tableGroup);
  
  function buildPlayingBed() {
    const padOuterX = SPEC.halfOuterX - 0.028;
    const padOuterZ = SPEC.halfOuterZ - 0.028;
    const shape = new THREE.Shape();
    shape.moveTo(-padOuterX, -padOuterZ);
    shape.lineTo(padOuterX, -padOuterZ);
    shape.lineTo(padOuterX, padOuterZ);
    shape.lineTo(-padOuterX, padOuterZ);
    shape.closePath();
  
    for (const p of POCKETS) {
      const hole = new THREE.Path();
      hole.absarc(p.cx, p.cz, p.r, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
  
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: SPEC.slateThickness,
      bevelEnabled: true,
      bevelThickness: 0.0022,
      bevelSize: 0.0018,
      bevelSegments: 3,
      curveSegments: 48
    });
  
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getY(i);
      uv.setXY(i, (vx / BED_TEX_BOUNDS.width) + 0.5, 1.0 - ((vz / BED_TEX_BOUNDS.length) + 0.5));
    }
    uv.needsUpdate = true;
    geo.rotateX(Math.PI / 2);
  
    const mesh = new THREE.Mesh(geo, [bedMaterial, cushionClothMaterial]);
    mesh.position.y = -0.0022;
    mesh.receiveShadow = true;
    tableGroup.add(mesh);
  
    for (const p of POCKETS) {
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r + 0.0005, p.r * 0.96, 0.075, 40, 1, true),
        pocketInteriorMat
      );
      liner.position.set(p.cx, -0.039, p.cz);
      tableGroup.add(liner);
    }
  }
  
  function buildRoundedCushions() {
    const cw = SPEC.cushionWidth;
    const ch = SPEC.cushionHeight;
    const hw = SPEC.halfW;
    const hl = SPEC.halfL;
  
    function extrudeCushionShape(shape) {
      const bevelH = 0.0065;
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: ch - bevelH * 2,
        bevelEnabled: true,
        bevelThickness: bevelH,
        bevelSize: 0.0045,
        bevelSegments: 4,
        curveSegments: 32
      });
      geo.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, cushionClothMaterial);
      mesh.position.y = ch - bevelH;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    }
  
    function createEndCushion(sz) {
      const s = new THREE.Shape();
      const zFace = sz * hl;
      const zBack = sz * (hl + cw);
      const xStraight = hw - CORNER_STRAIGHT_STOP;
      const R = SPEC.cornerKnuckleRadius;
      const leftCx = -xStraight, leftCz = zFace + sz * R;
      const rightCx = +xStraight, rightCz = zFace + sz * R;
      const theta = Math.PI / 4;
      const rJawX = rightCx + R * Math.sin(theta);
      const rJawZ = rightCz - sz * R * Math.cos(theta);
      const rExtend = (zBack - rJawZ) * sz;
      const rBackX = rJawX + rExtend;
      const lJawX = -rJawX, lJawZ = rJawZ, lBackX = -rBackX;
  
      if (sz === -1) {
        s.moveTo(-xStraight, zFace);
        s.lineTo(+xStraight, zFace);
        s.absarc(rightCx, rightCz, R, Math.PI / 2, Math.PI / 4, true);
        s.lineTo(rBackX, zBack);
        s.lineTo(lBackX, zBack);
        s.lineTo(lJawX, lJawZ);
        s.absarc(leftCx, leftCz, R, (3 * Math.PI) / 4, Math.PI / 2, true);
      } else {
        s.moveTo(+xStraight, zFace);
        s.lineTo(-xStraight, zFace);
        s.absarc(leftCx, leftCz, R, -Math.PI / 2, -(3 * Math.PI) / 4, true);
        s.lineTo(lBackX, zBack);
        s.lineTo(rBackX, zBack);
        s.lineTo(rJawX, rJawZ);
        s.absarc(rightCx, rightCz, R, -Math.PI / 4, -Math.PI / 2, true);
      }
      s.closePath();
      return extrudeCushionShape(s);
    }
  
    function createSideHalfCushion(sx, halfSign) {
      const s = new THREE.Shape();
      const xFace = sx * hw;
      const xBack = sx * (hw + cw);
      const zCornerStraight = halfSign * (hl - CORNER_STRAIGHT_STOP);
      const zMidStraight = halfSign * MIDDLE_STRAIGHT_STOP;
      const Rc = SPEC.cornerKnuckleRadius;
      const Rm = SPEC.middleKnuckleRadius;
      const cCx = xFace + sx * Rc, cCz = zCornerStraight;
      const theta = Math.PI / 4;
      const cJawX = cCx - sx * Rc * Math.cos(theta);
      const cJawZ = cCz + halfSign * Rc * Math.sin(theta);
      const cExtend = (xBack - cJawX) * sx;
      const cBackZ = cJawZ + halfSign * cExtend;
      const mCx = xFace + sx * Rm, mCz = zMidStraight;
      const mJawZ = halfSign * MIDDLE_HALF;
  
      const pts = [];
      const arcSteps = 20;
      pts.push([xFace, zMidStraight]);
      pts.push([xFace, zCornerStraight]);
      for (let i = 1; i <= arcSteps; i++) {
        const a = (i / arcSteps) * (Math.PI / 4);
        pts.push([cCx - sx * Rc * Math.cos(a), cCz + halfSign * Rc * Math.sin(a)]);
      }
      pts.push([xBack, cBackZ]);
      pts.push([xBack, mJawZ]);
      for (let i = 0; i <= arcSteps; i++) {
        const a = (i / arcSteps) * (Math.PI / 2);
        pts.push([mCx - sx * Rm * Math.sin(a), mCz - halfSign * Rm * Math.cos(a)]);
      }
  
      let area = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        area += (x1 * y2 - x2 * y1);
      }
      if (area < 0) pts.reverse();
  
      s.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
      s.closePath();
      return extrudeCushionShape(s);
    }
  
    tableGroup.add(createEndCushion(-1));
    tableGroup.add(createEndCushion(+1));
    tableGroup.add(createSideHalfCushion(-1, -1));
    tableGroup.add(createSideHalfCushion(-1, +1));
    tableGroup.add(createSideHalfCushion(+1, -1));
    tableGroup.add(createSideHalfCushion(+1, +1));
  }
  
  function buildWoodFrameAndRails() {
    const ox = SPEC.halfOuterX;
    const oz = SPEC.halfOuterZ;
    const rOut = SPEC.outerCornerRadius;
  
    const railShape = new THREE.Shape();
    railShape.moveTo(-ox + rOut, -oz);
    railShape.lineTo(ox - rOut, -oz);
    railShape.absarc(ox - rOut, -oz + rOut, rOut, -Math.PI / 2, 0, false);
    railShape.lineTo(ox, oz - rOut);
    railShape.absarc(ox - rOut, oz - rOut, rOut, 0, Math.PI / 2, false);
    railShape.lineTo(-ox + rOut, oz);
    railShape.absarc(-ox + rOut, oz - rOut, rOut, Math.PI / 2, Math.PI, false);
    railShape.lineTo(-ox, -oz + rOut);
    railShape.absarc(-ox + rOut, -oz + rOut, rOut, Math.PI, Math.PI * 1.5, false);
    railShape.closePath();
  
    const ix = SPEC.halfW + SPEC.cushionWidth;
    const iz = SPEC.halfL + SPEC.cushionWidth;
  
    const pTR = POCKETS.find((p) => p.id === 'TR');
    const pBR = POCKETS.find((p) => p.id === 'BR');
    const pBL = POCKETS.find((p) => p.id === 'BL');
    const pTL = POCKETS.find((p) => p.id === 'TL');
    const pMR = POCKETS.find((p) => p.id === 'MR');
    const pML = POCKETS.find((p) => p.id === 'ML');
  
    const rC = SPEC.cornerDropRadius;
    const dxC = ix - pTR.cx;
    const dzC = Math.sqrt(Math.max(0, rC * rC - dxC * dxC));
    const dzC2 = iz - Math.abs(pTR.cz);
    const dxC2 = Math.sqrt(Math.max(0, rC * rC - dzC2 * dzC2));
  
    const rM = SPEC.middleDropRadius;
    const dxM = ix - pMR.cx;
    const dzM = Math.sqrt(Math.max(0, rM * rM - dxM * dxM));
  
    const holePts = [];
    const pushArc = (cx, cz, r, aStart, aEnd, steps = 28) => {
      for (let i = 0; i <= steps; i++) {
        const a = aStart + (aEnd - aStart) * (i / steps);
        holePts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
      }
    };
  
    pushArc(pTR.cx, pTR.cz, rC, Math.atan2(-iz - pTR.cz, (pTR.cx - dxC2) - pTR.cx), Math.atan2((pTR.cz + dzC) - pTR.cz, ix - pTR.cx));
    pushArc(pMR.cx, pMR.cz, rM, Math.atan2(-dzM - pMR.cz, ix - pMR.cx), Math.atan2(+dzM - pMR.cz, ix - pMR.cx));
    pushArc(pBR.cx, pBR.cz, rC, Math.atan2((pBR.cz - dzC) - pBR.cz, ix - pBR.cx), Math.atan2(+iz - pBR.cz, (pBR.cx - dxC2) - pBR.cx));
  
    const blA1 = Math.atan2(+iz - pBL.cz, (pBL.cx + dxC2) - pBL.cx);
    let blA2 = Math.atan2((pBL.cz - dzC) - pBL.cz, -ix - pBL.cx);
    if (blA2 < blA1) blA2 += Math.PI * 2;
    pushArc(pBL.cx, pBL.cz, rC, blA1, blA2);
  
    const mlA1 = Math.atan2(+dzM - pML.cz, -ix - pML.cx);
    let mlA2 = Math.atan2(-dzM - pML.cz, -ix - pML.cx);
    if (mlA2 < mlA1) mlA2 += Math.PI * 2;
    pushArc(pML.cx, pML.cz, rM, mlA1, mlA2);
  
    const tlA1 = Math.atan2((pTL.cz + dzC) - pTL.cz, -ix - pTL.cx);
    let tlA2 = Math.atan2(-iz - pTL.cz, (pTL.cx + dxC2) - pTL.cx);
    if (tlA2 < tlA1) tlA2 += Math.PI * 2;
    pushArc(pTL.cx, pTL.cz, rC, tlA1, tlA2);
  
    holePts.reverse();
    const innerHole = new THREE.Path();
    innerHole.moveTo(holePts[0][0], holePts[0][1]);
    for (let i = 1; i < holePts.length; i++) innerHole.lineTo(holePts[i][0], holePts[i][1]);
    innerHole.closePath();
    railShape.holes.push(innerHole);
  
    const bevelH = 0.006;
    const railGeo = new THREE.ExtrudeGeometry(railShape, {
      depth: SPEC.railTopHeight + 0.024 - bevelH * 2,
      bevelEnabled: true,
      bevelThickness: bevelH,
      bevelSize: 0.0045,
      bevelSegments: 4,
      curveSegments: 32
    });
    const rPos = railGeo.attributes.position;
    const rUv = railGeo.attributes.uv;
    for (let i = 0; i < rPos.count; i++) rUv.setXY(i, rPos.getX(i) * 1.1, rPos.getY(i) * 0.65);
    rUv.needsUpdate = true;
    railGeo.rotateX(Math.PI / 2);
  
    const railMesh = new THREE.Mesh(railGeo, woodMaterial);
    railMesh.position.y = SPEC.railTopHeight - bevelH;
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    tableGroup.add(railMesh);
  
    const boltGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.005, 16);
    boltGeo.rotateZ(Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const bz of [-1.42, -0.96, -0.48, 0.48, 0.96, 1.42]) {
        const bolt = new THREE.Mesh(boltGeo, brassMaterial);
        bolt.position.set(sx * (ox + 0.005), 0.010, bz);
        tableGroup.add(bolt);
      }
    }
  
    const endBoltGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.005, 16);
    endBoltGeo.rotateX(Math.PI / 2);
    for (const sz of [-1, 1]) {
      for (const bx of [-0.54, 0, 0.54]) {
        const bolt = new THREE.Mesh(endBoltGeo, brassMaterial);
        bolt.position.set(bx, 0.010, sz * (oz + 0.005));
        tableGroup.add(bolt);
      }
    }
  
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: createBrassPlaqueTexture(),
      roughness: 0.28,
      metalness: 0.85
    });
    const plaqueGeo = new THREE.BoxGeometry(0.22, 0.052, 0.006);
    for (const sz of [-1, 1]) {
      const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaque.position.set(0, -0.105, sz * (oz - 0.030));
      if (sz === -1) plaque.rotation.y = Math.PI;
      tableGroup.add(plaque);
    }
  
    const apronW = ox * 2 - 0.068;
    const apronL = oz * 2 - 0.068;
    const mainApron = new THREE.Mesh(new THREE.BoxGeometry(apronW, SPEC.apronHeight, apronL), darkWoodMaterial);
    mainApron.position.y = -SPEC.slateThickness - SPEC.apronHeight * 0.5 + 0.026;
    mainApron.castShadow = true;
    mainApron.receiveShadow = true;
    tableGroup.add(mainApron);
  
    const trimGeo = new THREE.BoxGeometry(apronW + 0.022, 0.018, apronL + 0.022);
    const trimTop = new THREE.Mesh(trimGeo, woodMaterial);
    trimTop.position.y = -0.052;
    tableGroup.add(trimTop);
  
    const trimBot = new THREE.Mesh(trimGeo, woodMaterial);
    trimBot.position.y = -0.205;
    tableGroup.add(trimBot);
  
    const brassLine = new THREE.Mesh(new THREE.BoxGeometry(apronW + 0.010, 0.006, apronL + 0.010), brassMaterial);
    brassLine.position.y = -0.128;
    tableGroup.add(brassLine);
  }
  
  function buildPocketHardware() {
    function createArcBandShape(cx, cz, rIn, rOut, outAngle, halfArc, segs = 36) {
      const s = new THREE.Shape();
      const a0 = outAngle - halfArc;
      const a1 = outAngle + halfArc;
      for (let i = 0; i <= segs; i++) {
        const a = a0 + (a1 - a0) * (i / segs);
        const px = cx + Math.cos(a) * rOut;
        const pz = cz + Math.sin(a) * rOut;
        if (i === 0) s.moveTo(px, pz);
        else s.lineTo(px, pz);
      }
      for (let i = segs; i >= 0; i--) {
        const a = a0 + (a1 - a0) * (i / segs);
        s.lineTo(cx + Math.cos(a) * rIn, cz + Math.sin(a) * rIn);
      }
      s.closePath();
      return s;
    }
  
    for (const p of POCKETS) {
      const g = new THREE.Group();
      tableGroup.add(g);
  
      const outAngle = p.type === 'corner' ? Math.atan2(p.sz, p.sx) : (p.sx > 0 ? 0 : Math.PI);
      const halfArcBrass = (p.type === 'corner' ? 94 : 96) * (Math.PI / 180);
      const halfArcLeather = (p.type === 'corner' ? 92 : 93) * (Math.PI / 180);
  
      const brassGeo = new THREE.ExtrudeGeometry(
        createArcBandShape(p.cx, p.cz, p.r + 0.004, p.r + 0.032, outAngle, halfArcBrass, 36),
        { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.0025, bevelSegments: 3 }
      );
      brassGeo.rotateX(Math.PI / 2);
      const brassPlate = new THREE.Mesh(brassGeo, brassMaterial);
      brassPlate.position.y = SPEC.railTopHeight + 0.004;
      brassPlate.castShadow = true;
      brassPlate.receiveShadow = true;
      g.add(brassPlate);
  
      const leatherGeo = new THREE.ExtrudeGeometry(
        createArcBandShape(p.cx, p.cz, p.r - 0.001, p.r + 0.008, outAngle, halfArcLeather, 32),
        { depth: SPEC.railTopHeight + 0.068, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.0015, bevelSegments: 2 }
      );
      leatherGeo.rotateX(Math.PI / 2);
      const leatherCollar = new THREE.Mesh(leatherGeo, leatherMaterial);
      leatherCollar.position.y = SPEC.railTopHeight + 0.002;
      leatherCollar.castShadow = true;
      leatherCollar.receiveShadow = true;
      g.add(leatherCollar);
  
      const netTopY = -0.068;
      const netLen = 0.21;
      const netGroup = new THREE.Group();
      netGroup.position.set(p.cx, netTopY, p.cz);
      const strands = 10;
      const rTop = p.r + 0.003;
      const rBot = p.r * 0.72;
      for (const dir of [-1, 1]) {
        for (let i = 0; i < strands; i++) {
          const baseAngle = (i / strands) * Math.PI * 2;
          const curvePts = [];
          for (let k = 0; k <= 8; k++) {
            const t = k / 8;
            const ang = baseAngle + dir * t * 1.15;
            const rad = THREE.MathUtils.lerp(rTop, rBot, t * 0.85) + Math.sin(t * Math.PI) * 0.005;
            curvePts.push(new THREE.Vector3(Math.cos(ang) * rad, -t * netLen, Math.sin(ang) * rad));
          }
          netGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePts), 12, 0.0022, 5, false), netMaterial));
        }
      }
      const botRing = new THREE.Mesh(new THREE.TorusGeometry(rBot, 0.0045, 8, 24), brassMaterial);
      botRing.rotation.x = Math.PI / 2;
      botRing.position.y = -netLen;
      netGroup.add(botRing);
      g.add(netGroup);
  
      const runnerGroup = new THREE.Group();
      const dirToCenter = new THREE.Vector2(-p.cx, -p.cz).normalize();
      runnerGroup.position.set(p.cx, netTopY - netLen + 0.008, p.cz);
      runnerGroup.rotation.y = -Math.atan2(dirToCenter.y, dirToCenter.x);
      for (const side of [-0.017, 0.017]) {
        const pts = [
          new THREE.Vector3(-0.02, 0.02, side),
          new THREE.Vector3(0.03, -0.025, side),
          new THREE.Vector3(0.18, -0.06, side),
          new THREE.Vector3(0.32, -0.072, side),
          new THREE.Vector3(0.34, -0.042, side)
        ];
        runnerGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.0042, 8, false), brassMaterial));
      }
      g.add(runnerGroup);
    }
  }
  
  function buildEightLegs() {
    const legTopY = -SPEC.slateThickness - SPEC.apronHeight + 0.03;
    const legBotY = SPEC.floorY;
    const legH = legTopY - legBotY;
    const profile = [
      new THREE.Vector2(0.000, 0.00), new THREE.Vector2(0.052, 0.00),
      new THREE.Vector2(0.052, 0.032), new THREE.Vector2(0.044, 0.042),
      new THREE.Vector2(0.046, 0.085), new THREE.Vector2(0.068, 0.16),
      new THREE.Vector2(0.082, 0.25), new THREE.Vector2(0.074, 0.34),
      new THREE.Vector2(0.058, 0.41), new THREE.Vector2(0.076, 0.45),
      new THREE.Vector2(0.066, 0.49), new THREE.Vector2(0.084, 0.56),
      new THREE.Vector2(0.086, legH), new THREE.Vector2(0.000, legH)
    ];
    const legGeo = new THREE.LatheGeometry(profile, 32);
    const footGeo = new THREE.CylinderGeometry(0.054, 0.058, 0.034, 28);
    const capGeo = new THREE.BoxGeometry(0.175, 0.065, 0.175);
  
    const legX = SPEC.halfW + 0.025;
    for (const sx of [-1, 1]) {
      for (const lz of [-1.52, -0.52, +0.52, +1.52]) {
        const legGroup = new THREE.Group();
        legGroup.position.set(sx * legX, legBotY, lz);
        const woodLeg = new THREE.Mesh(legGeo, woodMaterial);
        woodLeg.castShadow = true;
        woodLeg.receiveShadow = true;
        legGroup.add(woodLeg);
        const foot = new THREE.Mesh(footGeo, brassMaterial);
        foot.position.y = 0.017;
        legGroup.add(foot);
        const cap = new THREE.Mesh(capGeo, darkWoodMaterial);
        cap.position.y = legH - 0.01;
        legGroup.add(cap);
        tableGroup.add(legGroup);
      }
    }
  }
  
  function buildArenaAndLights() {
    const floorCanvas = document.createElement('canvas');
    floorCanvas.width = 512;
    floorCanvas.height = 512;
    const fctx = floorCanvas.getContext('2d');
    fctx.fillStyle = '#12161c';
    fctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16000; i++) {
      fctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.04)';
      fctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
    const floorTex = new THREE.CanvasTexture(floorCanvas);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(14, 14);
  
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 64),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.94, metalness: 0.0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = SPEC.floorY;
    floor.receiveShadow = true;
    scene.add(floor);
  
    scene.add(new THREE.AmbientLight(0xdce6f2, 0.36));
    scene.add(new THREE.HemisphereLight(0xfffcf2, 0x151a22, 0.38));
  
    [-1.05, 0, +1.05].forEach((zPos, idx) => {
      const spot = new THREE.SpotLight(0xfff8ec, 4.4, 9.0, Math.PI * 0.44, 0.68, 1.35);
      spot.position.set(0, 1.8, zPos);
      spot.target.position.set(0, 0, zPos * 0.82);
      if (idx === 1) {
        spot.castShadow = true;
        spot.shadow.mapSize.set(2048, 2048);
        spot.shadow.camera.near = 0.6;
        spot.shadow.camera.far = 4.2;
        spot.shadow.bias = -0.00015;
        spot.shadow.normalBias = 0.018;
        spot.shadow.radius = 2.5;
      }
      scene.add(spot);
      scene.add(spot.target);
    });
  
    const rim1 = new THREE.DirectionalLight(0xffe6c7, 0.58);
    rim1.position.set(3.5, 1.6, 2.8);
    scene.add(rim1);
    const rim2 = new THREE.DirectionalLight(0xcfe0ff, 0.36);
    rim2.position.set(-3.5, 1.4, -2.5);
    scene.add(rim2);
  }

  buildPlayingBed();
  buildRoundedCushions();
  buildWoodFrameAndRails();
  buildPocketHardware();
  buildEightLegs();
  buildArenaAndLights();

  return { tableGroup };
}

export function createTableOverlays(scene, camera, labelsLayer) {
  // =========================================================================
  // 10. 袋口检球测试组 & 3D 尺寸标注层（完整保留）
  // =========================================================================
  const gaugeGroup = new THREE.Group();
  gaugeGroup.visible = false;
  scene.add(gaugeGroup);
  
  function buildPocketGaugeBalls() {
    const r = SPEC.ballRadius;
    const geo = new THREE.SphereGeometry(r, 32, 24);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.35,
      roughness: 0.15, transparent: true, opacity: 0.72, clearcoat: 1.0
    });
    const cornerThroatS = -CORNER_HALF + CORNER_TAN_LEN;
    const cornerBall = new THREE.Mesh(geo, mat);
    cornerBall.position.set(SPEC.halfW + cornerThroatS * INV_SQRT2, r, -SPEC.halfL - cornerThroatS * INV_SQRT2);
    gaugeGroup.add(cornerBall);
  
    const midBall = new THREE.Mesh(geo, mat);
    midBall.position.set(SPEC.halfW + 0.018, r, 0);
    gaugeGroup.add(midBall);
  
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.78 });
    for (const p of POCKETS) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(p.r - 0.002, p.r + 0.0015, 48), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.cx, 0.0018, p.cz);
      gaugeGroup.add(ring);
    }
  }
  
  const dimLinesGroup = new THREE.Group();
  dimLinesGroup.visible = false;
  scene.add(dimLinesGroup);
  const dimLabelItems = [];
  
  function buildDimensionOverlay() {
    const lineMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.88 });
    function addDimLine(p1, p2, text, offset = new THREE.Vector3(0, 0.04, 0)) {
      dimLinesGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([p1, p2]), lineMat));
      const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.025);
      for (const p of [p1, p2]) {
        dimLinesGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([p.clone().add(perp), p.clone().sub(perp)]), lineMat));
      }
      const el = document.createElement('div');
      el.className = 'dim-label';
      el.textContent = text;
      el.style.display = 'none';
      labelsLayer.appendChild(el);
      dimLabelItems.push({ pos: p1.clone().add(p2).multiplyScalar(0.5).add(offset), el });
    }
  
    const y = 0.048;
    const ox = SPEC.halfOuterX, oz = SPEC.halfOuterZ;
    addDimLine(new THREE.Vector3(-SPEC.halfW + 0.14, y, -SPEC.halfL), new THREE.Vector3(-SPEC.halfW + 0.14, y, +SPEC.halfL), '有效长 3569 mm', new THREE.Vector3(0, 0.04, -0.32));
    addDimLine(new THREE.Vector3(-SPEC.halfW, y, 0.48), new THREE.Vector3(+SPEC.halfW, y, 0.48), '有效宽 1778 mm', new THREE.Vector3(0.08, 0.04, 0));
    addDimLine(new THREE.Vector3(ox + 0.18, y, -oz), new THREE.Vector3(ox + 0.18, y, +oz), '外框长 3850 mm', new THREE.Vector3(0.04, 0.03, 0.62));
    addDimLine(new THREE.Vector3(-ox, y, -oz - 0.18), new THREE.Vector3(+ox, y, -oz - 0.18), '外框宽 2060 mm', new THREE.Vector3(-0.18, 0.04, 0));
    addDimLine(new THREE.Vector3(0.58, y, SPOTS.baulkZ), new THREE.Vector3(0.58, y, SPEC.halfL), '开球线 737 mm', new THREE.Vector3(0.06, 0.04, -0.04));
    addDimLine(new THREE.Vector3(0, y, SPOTS.baulkZ), new THREE.Vector3(0, y, SPOTS.baulkZ + SPEC.dRadius), 'D区 R292 mm', new THREE.Vector3(-0.14, 0.04, 0.02));
    addDimLine(new THREE.Vector3(-0.18, y, -SPEC.halfL), new THREE.Vector3(-0.18, y, SPOTS.black.z), '黑球点 324 mm', new THREE.Vector3(-0.08, 0.04, 0));
    addDimLine(new THREE.Vector3(+ox + 0.12, SPEC.floorY, -0.52), new THREE.Vector3(+ox + 0.12, SPEC.cushionHeight, -0.52), '桌高 864 mm', new THREE.Vector3(0.08, 0, 0));
  
    const addTag = (pos, text) => {
      const el = document.createElement('div');
      el.className = 'dim-label';
      el.textContent = text;
      el.style.display = 'none';
      labelsLayer.appendChild(el);
      dimLabelItems.push({ pos, el });
    };
    addTag(new THREE.Vector3(SPEC.halfW + 0.02, 0.10, -SPEC.halfL - 0.02), '底袋喉宽 85.5 mm · 球 Ø52.5 mm');
    addTag(new THREE.Vector3(SPEC.halfW + 0.06, 0.10, -0.05), '中袋喉宽 89.0 mm');
  }
  
  function updateDimensionLabels() {
    if (!dimLinesGroup.visible) {
      for (const item of dimLabelItems) item.el.style.display = 'none';
      return;
    }
    const w = window.innerWidth, h = window.innerHeight;
    const v = new THREE.Vector3();
    for (const item of dimLabelItems) {
      v.copy(item.pos).project(camera);
      if (v.z > 1) { item.el.style.display = 'none'; continue; }
      item.el.style.display = 'block';
      item.el.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
      item.el.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
    }
  }

  buildPocketGaugeBalls();
  buildDimensionOverlay();

  return { gaugeGroup, dimLinesGroup, updateDimensionLabels };
}
