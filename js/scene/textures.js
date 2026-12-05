import * as THREE from 'three';
import { MM, SPEC, SPOTS } from '../constants.js';

// =========================================================================
// 4. 程序化高清 PBR 贴图与共享材质
// =========================================================================
export const CLOTH_PRESETS = [
  { name: '翠绿', base: '#0a5b32', nap: '#0f6e3d', dark: '#074023', cushionTint: 0x0b5831 },
  { name: '深绿', base: '#084726', nap: '#0c5730', dark: '#05311a', cushionTint: 0x084324 },
  { name: '蓝绿', base: '#0b564b', nap: '#11695c', dark: '#083e36', cushionTint: 0x0b5046 }
];

export const BED_TEX_BOUNDS = {
  width: SPEC.playWidth + 0.24,
  length: SPEC.playLength + 0.24
};

export function createClothBedTexture(preset, renderer = null) {
  const cw = 2048;
  const ch = 4096;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, ch, 0, 0);
  grad.addColorStop(0, preset.base);
  grad.addColorStop(0.5, preset.nap);
  grad.addColorStop(1, preset.base);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cw, ch);

  const radGrad = ctx.createRadialGradient(cw * 0.5, ch * 0.5, cw * 0.08, cw * 0.5, ch * 0.5, ch * 0.56);
  radGrad.addColorStop(0, 'rgba(255, 255, 240, 0.08)');
  radGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
  radGrad.addColorStop(1, 'rgba(0, 0, 0, 0.20)');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  for (let i = 0; i < 40000; i++) {
    const x = Math.random() * cw;
    const y = Math.random() * ch;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(x, y, 1.5, 4 + Math.random() * 6);
  }
  ctx.restore();

  const toX = (wx) => ((wx / BED_TEX_BOUNDS.width) + 0.5) * cw;
  const toY = (wz) => ((wz / BED_TEX_BOUNDS.length) + 0.5) * ch;
  const pxPerMeterX = cw / BED_TEX_BOUNDS.width;
  const pxPerMeterZ = ch / BED_TEX_BOUNDS.length;

  ctx.save();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 18;
  ctx.strokeRect(
    toX(-SPEC.halfW),
    toY(-SPEC.halfL),
    SPEC.playWidth * pxPerMeterX,
    SPEC.playLength * pxPerMeterZ
  );
  ctx.restore();

  // WPBSA 标准白色开球线、D区与 6 个置球点
  ctx.save();
  ctx.strokeStyle = 'rgba(242, 246, 240, 0.88)';
  ctx.fillStyle = 'rgba(242, 246, 240, 0.90)';
  ctx.lineWidth = 2.6 * MM * pxPerMeterX;
  ctx.lineCap = 'round';

  const baulkY = toY(SPOTS.baulkZ);
  ctx.beginPath();
  ctx.moveTo(toX(-SPEC.halfW), baulkY);
  ctx.lineTo(toX(+SPEC.halfW), baulkY);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(toX(0), baulkY, SPEC.dRadius * pxPerMeterX, SPEC.dRadius * pxPerMeterZ, 0, 0, Math.PI, false);
  ctx.stroke();

  const drawSpot = (sx, sz, withCross = true) => {
    const px = toX(sx);
    const py = toY(sz);
    ctx.beginPath();
    ctx.arc(px, py, 3.2 * MM * pxPerMeterX, 0, Math.PI * 2);
    ctx.fill();
    if (withCross) {
      const arm = 7.5 * MM * pxPerMeterX;
      ctx.lineWidth = 1.6 * MM * pxPerMeterX;
      ctx.beginPath();
      ctx.moveTo(px - arm, py);
      ctx.lineTo(px + arm, py);
      ctx.moveTo(px, py - arm);
      ctx.lineTo(px, py + arm);
      ctx.stroke();
    }
  };

  drawSpot(SPOTS.yellow.x, SPOTS.yellow.z, false);
  drawSpot(SPOTS.green.x, SPOTS.green.z, false);
  drawSpot(SPOTS.brown.x, SPOTS.brown.z, false);
  drawSpot(SPOTS.blue.x, SPOTS.blue.z, true);
  drawSpot(SPOTS.pink.x, SPOTS.pink.z, true);
  drawSpot(SPOTS.black.x, SPOTS.black.z, true);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = (renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
  return tex;
}

export function createClothBumpTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 115 + Math.floor(Math.random() * 28);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 32);
  return tex;
}

export function createMahoganyTexture(renderer = null) {
  const cw = 1024;
  const ch = 512;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const baseGrad = ctx.createLinearGradient(0, 0, 0, ch);
  baseGrad.addColorStop(0, '#3e1a12');
  baseGrad.addColorStop(0.35, '#522216');
  baseGrad.addColorStop(0.7, '#3a170f');
  baseGrad.addColorStop(1, '#491e14');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, cw, ch);

  for (let y = 0; y < ch; y += 2) {
    const wave = Math.sin(y * 0.045) * 14 + Math.cos(y * 0.017) * 20;
    const alpha = 0.04 + Math.random() * 0.08;
    ctx.strokeStyle = Math.random() > 0.45
      ? `rgba(22, 6, 3, ${alpha})`
      : `rgba(135, 62, 36, ${alpha * 0.8})`;
    ctx.lineWidth = 1 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= cw; x += 64) {
      ctx.lineTo(x, y + Math.sin((x + wave * 6) * 0.012 + y * 0.02) * 3.5);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = (renderer ? renderer.capabilities.getMaxAnisotropy() : 8);
  return tex;
}

// 职业转播级母球微点纹理（带 6 个极淡的 Pro-Cup 梅花红点，能直观看到高低杆与加塞旋转！）
export function createCueBallTexture() {
  const cw = 512;
  const ch = 256;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f6f1e4';
  ctx.fillRect(0, 0, cw, ch);

  // 赤道 4 个点 + 两极 2 个点
  ctx.fillStyle = '#c81e2b';
  const eqY = ch / 2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc((i + 0.5) * (cw / 4), eqY, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  // 北极/南极红点（在等距圆柱投影中拉宽为细带）
  ctx.fillRect(0, 0, cw, 11);
  ctx.fillRect(0, ch - 11, cw, 11);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.34)');
  g.addColorStop(0.75, 'rgba(0, 0, 0, 0.08)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export function createBrassPlaqueTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 128);
  g.addColorStop(0, '#c89e46');
  g.addColorStop(0.5, '#f0d27a');
  g.addColorStop(1, '#a97e2e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#4a3208';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.fillStyle = '#2c1c04';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CHAMPIONSHIP 12FT', 256, 48);
  ctx.font = '600 18px sans-serif';
  ctx.fillText('WPBSA TOURNAMENT SPEC · 3569 × 1778 MM', 256, 86);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}


export function createSharedMaterials(renderer = null) {
  const clothBumpTex = createClothBumpTexture();
  const woodTex = createMahoganyTexture(renderer);
  const contactShadowTex = createContactShadowTexture();
  const cueBallTex = createCueBallTexture();
  
  const bedMaterial = new THREE.MeshStandardMaterial({
    map: createClothBedTexture(CLOTH_PRESETS[0], renderer),
    bumpMap: clothBumpTex,
    bumpScale: 0.0012,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.22
  });
  
  const cushionClothMaterial = new THREE.MeshStandardMaterial({
    color: CLOTH_PRESETS[0].cushionTint,
    bumpMap: clothBumpTex,
    bumpScale: 0.0014,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.25
  });
  
  const woodMaterial = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14
  });
  
  const darkWoodMaterial = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    color: 0x7c5042,
    roughness: 0.34,
    metalness: 0.03,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22
  });
  
  const brassMaterial = new THREE.MeshStandardMaterial({
    color: 0xd9b35a,
    roughness: 0.24,
    metalness: 0.92
  });
  
  const leatherMaterial = new THREE.MeshStandardMaterial({
    color: 0x161414,
    roughness: 0.55,
    metalness: 0.05
  });
  
  const netMaterial = new THREE.MeshStandardMaterial({
    color: 0xe6decb,
    roughness: 0.92,
    metalness: 0.0
  });
  
  const pocketInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x090808,
    roughness: 0.95,
    side: THREE.DoubleSide
  });
  return {
    clothBumpTex,
    woodTex,
    contactShadowTex,
    cueBallTex,
    bedMaterial,
    cushionClothMaterial,
    woodMaterial,
    darkWoodMaterial,
    brassMaterial,
    leatherMaterial,
    netMaterial,
    pocketInteriorMat
  };
}
