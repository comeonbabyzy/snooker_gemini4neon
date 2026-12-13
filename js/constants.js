// =========================================================================
// 1. WPBSA 斯诺克官方精确尺寸常量（1 unit = 1 m）
// =========================================================================
export const MM = 0.001;
export const INV_SQRT2 = Math.SQRT1_2;

export const SPEC = {
  playLength: 3569 * MM,
  playWidth: 1778 * MM,
  halfL: (3569 * 0.5) * MM,   // 1.7845 m
  halfW: (1778 * 0.5) * MM,   // 0.8890 m

  cushionWidth: 50.0 * MM,
  outerLength: 3850 * MM,
  outerWidth: 2060 * MM,
  halfOuterZ: 1925 * MM,
  halfOuterX: 1030 * MM,
  outerCornerRadius: 112 * MM,

  cushionHeight: 39.0 * MM,
  noseHeight: 28.5 * MM,
  railTopHeight: 41.5 * MM,
  tableTotalHeight: 864 * MM,
  floorY: -(864 - 39) * MM,   // -0.825 m
  slateThickness: 50 * MM,
  apronHeight: 195 * MM,

  ballDiameter: 52.5 * MM,
  ballRadius: 26.25 * MM,

  baulkDist: 737 * MM,
  dRadius: 292 * MM,
  blackDist: 324 * MM,

  cornerPocketWidth: 85.5 * MM,
  cornerKnuckleRadius: 54.0 * MM,
  cornerDropRadius: 46.5 * MM,
  cornerDropOffset: 24.0 * MM,

  middlePocketWidth: 89.0 * MM,
  middleKnuckleRadius: 45.0 * MM,
  middleDropRadius: 46.5 * MM,
  middleDropOffsetX: 52.0 * MM
};

export const CORNER_HALF = SPEC.cornerPocketWidth * 0.5;
export const CORNER_TAN_LEN = SPEC.cornerKnuckleRadius * Math.tan(Math.PI / 8); // ~22.37 mm
export const CORNER_STRAIGHT_STOP = CORNER_HALF * Math.SQRT2 + CORNER_TAN_LEN;  // ~82.83 mm

export const MIDDLE_HALF = SPEC.middlePocketWidth * 0.5;
export const MIDDLE_STRAIGHT_STOP = MIDDLE_HALF + SPEC.middleKnuckleRadius;     // 89.50 mm

export const SPOTS = {
  baulkZ: SPEC.halfL - SPEC.baulkDist,                  // +1.0475 m
  yellow: { x: +SPEC.dRadius, z: SPEC.halfL - SPEC.baulkDist },
  green:  { x: -SPEC.dRadius, z: SPEC.halfL - SPEC.baulkDist },
  brown:  { x: 0,             z: SPEC.halfL - SPEC.baulkDist },
  blue:   { x: 0,             z: 0 },
  pink:   { x: 0,             z: -SPEC.halfL * 0.5 },   // -0.89225 m
  black:  { x: 0,             z: -SPEC.halfL + SPEC.blackDist } // -1.4605 m
};

export const POCKETS = [
  { id: 'TL', type: 'corner', sx: -1, sz: -1, cx: -SPEC.halfW - SPEC.cornerDropOffset * INV_SQRT2, cz: -SPEC.halfL - SPEC.cornerDropOffset * INV_SQRT2, r: SPEC.cornerDropRadius },
  { id: 'TR', type: 'corner', sx: +1, sz: -1, cx: +SPEC.halfW + SPEC.cornerDropOffset * INV_SQRT2, cz: -SPEC.halfL - SPEC.cornerDropOffset * INV_SQRT2, r: SPEC.cornerDropRadius },
  { id: 'BL', type: 'corner', sx: -1, sz: +1, cx: -SPEC.halfW - SPEC.cornerDropOffset * INV_SQRT2, cz: +SPEC.halfL + SPEC.cornerDropOffset * INV_SQRT2, r: SPEC.cornerDropRadius },
  { id: 'BR', type: 'corner', sx: +1, sz: +1, cx: +SPEC.halfW + SPEC.cornerDropOffset * INV_SQRT2, cz: +SPEC.halfL + SPEC.cornerDropOffset * INV_SQRT2, r: SPEC.cornerDropRadius },
  { id: 'ML', type: 'middle', sx: -1, sz: 0,  cx: -SPEC.halfW - SPEC.middleDropOffsetX, cz: 0, r: SPEC.middleDropRadius },
  { id: 'MR', type: 'middle', sx: +1, sz: 0,  cx: +SPEC.halfW + SPEC.middleDropOffsetX, cz: 0, r: SPEC.middleDropRadius }
];

export const BALL_INFO = {
  cue:    { name: '母球', value: 0, color: 0xf6f1e4, css: '#f5f0e1' },
  red:    { name: '红球', value: 1, color: 0xab0b18, css: '#c81e2b' },
  yellow: { name: '黄球', value: 2, color: 0xf3c614, css: '#eab308' },
  green:  { name: '绿球', value: 3, color: 0x0c6b36, css: '#15803d' },
  brown:  { name: '棕球', value: 4, color: 0x6e3514, css: '#854d27' },
  blue:   { name: '蓝球', value: 5, color: 0x1347a8, css: '#2563eb' },
  pink:   { name: '粉球', value: 6, color: 0xec86a0, css: '#f472b6' },
  black:  { name: '黑球', value: 7, color: 0x121318, css: '#1f2937' }
};

export const COLOR_ORDER = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];


export const POCKET_NAMES = {
  TL: '左上底袋', TR: '右上底袋',
  BL: '左下底袋', BR: '右下底袋',
  ML: '左中袋',   MR: '右中袋'
};

export const PHYS_SUBSTEPS = 12;
export const PHYS_FIXED_DT = 1 / 240;    // 主循环与 AI 无头推演共用的统一固定物理步长
// 真实斯诺克赛级羊毛台泥物理参数（参考 Mathavan et al., American Journal of Physics 2009 实测 0.124~0.126 m/s^2 与 Strachan 6811/No.10）
export const ROLLING_DECEL = 0.13;       // 真实赛级羊毛台泥纯滚动减速度 (m/s^2，μ_r ≈ 0.013)
export const SLIDE_FRICTION_ACCEL = 1.75; // 台泥滑动摩擦加速度 (μ_slide * g，实测 1.75~2.40 m/s^2)，驱动滑动→滚动与高低杆效果
export const SLIDE_SPIN_ACCEL = 1.75;    // 兼容导出
export const SIDE_SPIN_DECAY = 0.75;     // 侧旋在快速羊毛台泥上的衰减速率 (1/s)
export const BALL_RESTITUTION = 0.945;   // 酚醛树脂球高弹性系数
export const CUSHION_RESTITUTION = 0.78; // L77 天然橡胶库边弹性系数
export const CUSHION_TANGENT_FRICTION = 0.14; // 库边切向摩擦系数

// =========================================================================
// 6. 精确物理碰撞几何定义（与 3D 库边和 12 个圆弧库角 0 误差对齐！）
// =========================================================================
export function buildPhysicsBoundaries() {
  const hw = SPEC.halfW;
  const hl = SPEC.halfL;
  const xS = hw - CORNER_STRAIGHT_STOP;
  const zC = hl - CORNER_STRAIGHT_STOP;
  const zM = MIDDLE_STRAIGHT_STOP;
  const Rc = SPEC.cornerKnuckleRadius;
  const Rm = SPEC.middleKnuckleRadius;

  // 6 段平直库边墙体（线段）
  const segments = [
    // 顶库、底库
    { x1: -xS, z1: -hl, x2: +xS, z2: -hl },
    { x1: -xS, z1: +hl, x2: +xS, z2: +hl },
    // 左右 4 段半长库
    { x1: -hw, z1: -zC, x2: -hw, z2: -zM },
    { x1: -hw, z1: +zM, x2: -hw, z2: +zC },
    { x1: +hw, z1: -zC, x2: +hw, z2: -zM },
    { x1: +hw, z1: +zM, x2: +hw, z2: +zC }
  ];

  // 12 个精确圆弧库角（圆柱圆弧碰撞体）+ 袋喉延伸斜壁
  const knuckles = [];
  const theta = Math.PI / 4;

  // 8 个底袋圆弧库角 + 8 条 45° 袋喉延伸直墙
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // 端库侧底袋圆弧
      const ekx = sx * xS;
      const ekz = sz * (hl + Rc);
      knuckles.push({ x: ekx, z: ekz, r: Rc });
      // 从 45° 切点向外延伸的袋喉壁
      const ejx = ekx + sx * Rc * Math.sin(theta);
      const ejz = ekz - sz * Rc * Math.cos(theta);
      segments.push({ x1: ejx, z1: ejz, x2: ejx + sx * 0.045, z2: ejz + sz * 0.045 });

      // 侧库侧底袋圆弧
      const skx = sx * (hw + Rc);
      const skz = sz * zC;
      knuckles.push({ x: skx, z: skz, r: Rc });
      const sjx = skx - sx * Rc * Math.cos(theta);
      const sjz = skz + sz * Rc * Math.sin(theta);
      segments.push({ x1: sjx, z1: sjz, x2: sjx + sx * 0.045, z2: sjz + sz * 0.045 });
    }
  }

  // 4 个中袋圆弧库角 + 4 条中袋袋喉直墙
  for (const sx of [-1, 1]) {
    for (const hz of [-1, 1]) {
      const mkx = sx * (hw + Rm);
      const mkz = hz * zM;
      knuckles.push({ x: mkx, z: mkz, r: Rm });
      segments.push({
        x1: sx * (hw + Rm),
        z1: hz * MIDDLE_HALF,
        x2: sx * (hw + Rm + 0.025),
        z2: hz * MIDDLE_HALF
      });
    }
  }

  return { segments, knuckles };
}

export const PHYS_BOUNDS = buildPhysicsBoundaries();

