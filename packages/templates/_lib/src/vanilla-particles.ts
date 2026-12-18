// 方块破坏粒子，供 C279、C147 这类“像挖方块一样碎开”的模板用（docs/templates/ore-chip.md）。
// 结构照原版 ParticleEngine.destroy / TerrainParticle：方块里 4 × 4 × 4 均匀排 64 个粒子，初速从方块中心往外（加随机、再加一点往上），
// 每 tick 重力往下、速度乘阻尼；寿命 int(4 / (r × 0.9 + 0.1)) tick，到时直接消失（不缩）；不转。
// 游戏按 20 tick / 秒算、画的时候在上一 tick 和这一 tick 之间插值，这里也一样：位置是时间的纯函数（每次从出生那一 tick 推过来）。
// 粒子在三维空间里：按一台假想的透视相机投影到画面上（近大远小，前后几层叠成竖条），用 z 排前后；可以画出朝画面中心那两面的深色侧面（有厚度）。
// 参考片里的常数（速度、重力、大小、贴图怎么取）和游戏不完全一样，都做成选项；默认值是游戏的。
import type { SetupContext } from '@allay/template-sdk';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Texture = InstanceType<SetupContext['THREE']['Texture']>;

/** 游戏每秒的 tick 数 */
export const TICKS_PER_SECOND = 20;

/** 一个粒子出生时的状态（单位：格、格 / tick；方块中心在原点，y 向上，z 朝镜头） */
export interface TerrainParticleSeed {
  x: number;
  y: number;
  z: number;
  xd: number;
  yd: number;
  zd: number;
  /** 寿命（tick） */
  lifetime: number;
  /** 半边长（格；游戏里的 quadSize） */
  quadSize: number;
  /** 贴图窗口的左上角和边长（0–1，按贴图边长的比例，v 从上往下） */
  uo: number;
  vo: number;
  uvSize: number;
}

/** 粒子的物理和外观常数（默认是游戏的） */
export interface TerrainParticleRules {
  /** 每条边排几个 */
  perAxis: number;
  /** 往外的速率：(r + r + 1) × 0.15 × speed（格 / tick） */
  speed: number;
  /** 再加的往上速度（格 / tick） */
  lift: number;
  /** 每 tick 的重力（格 / tick²）和阻尼 */
  gravity: number;
  friction: number;
  /** 半边长：0.05 × (r × 0.5 + 0.5) × 2 × size（格） */
  size: number;
  /** 寿命：int(lifeScale × 4 / (r × 0.9 + 0.1)) tick */
  lifeScale: number;
  /** 贴图怎么取：random 是游戏的（随机的四分之一窗口）；position 是按粒子在方块里的位置取它那一格（碎块拼起来还是原图） */
  uv: 'random' | 'position';
  /** 按位置取时，每块只取自己那一格中间多大的一块（占一格的比例，1 是整格）；小一点碎块就是一种颜色 */
  uvWindow: number;
}

export const VANILLA_RULES: TerrainParticleRules = { perAxis: 4, speed: 0.4, lift: 0.1, gravity: 0.04, friction: 0.98, size: 1, lifeScale: 1, uv: 'random', uvWindow: 1 };

/** 一整格方块碎开生成的粒子（random 给 [0, 1) 的随机数；随机数的取用顺序和游戏一样） */
export function destroyBlockSeeds(random: () => number, rules: Partial<TerrainParticleRules> = {}): TerrainParticleSeed[] {
  const r: TerrainParticleRules = { ...VANILLA_RULES, ...rules };
  const n = r.perAxis;
  const out: TerrainParticleSeed[] = [];
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < n; k++) {
      for (let l = 0; l < n; l++) {
        const d = (j + 0.5) / n;
        const e = (k + 0.5) / n;
        const f = (l + 0.5) / n;
        // Particle(level, x, y, z)：寿命；Particle(…, xa, ya, za)：初速
        const lifetime = Math.trunc((r.lifeScale * 4) / (random() * 0.9 + 0.1));
        let xd = d - 0.5 + (random() * 2 - 1) * 0.4;
        let yd = e - 0.5 + (random() * 2 - 1) * 0.4;
        let zd = f - 0.5 + (random() * 2 - 1) * 0.4;
        const power = (random() + random() + 1) * 0.15;
        const len = Math.hypot(xd, yd, zd) || 1;
        xd = (xd / len) * power * r.speed;
        yd = (yd / len) * power * r.speed + r.lift;
        zd = (zd / len) * power * r.speed;
        // SingleQuadParticle：quadSize = 0.1 × (r × 0.5 + 0.5) × 2；TerrainParticle 再减半
        const quadSize = ((0.1 * (random() * 0.5 + 0.5) * 2) / 2) * r.size;
        const ru = random();
        const rv = random();
        // position：x 向右是 u、y 向上是 v 的反方向
        const win = Math.min(1, Math.max(0.01, r.uvWindow));
        const uv =
          r.uv === 'position'
            ? { uo: (j + (1 - win) / 2) / n, vo: (n - 1 - k + (1 - win) / 2) / n, uvSize: win / n }
            : { uo: (ru * 3) / 4, vo: (rv * 3) / 4, uvSize: 1 / 4 };
        out.push({ x: d - 0.5, y: e - 0.5, z: f - 0.5, xd, yd, zd, lifetime, quadSize, ...uv });
      }
    }
  }
  return out;
}

/**
 * 粒子出生后 age 秒的位置（格）；已经消失时是 null。
 * 每 tick：先记下旧位置，age 到了寿命就消失；yd −= gravity，移动，三个速度都乘 friction。画的时候在旧位置和新位置之间插值。
 */
export function terrainParticleAt(p: TerrainParticleSeed, age: number, rules: Partial<Pick<TerrainParticleRules, 'gravity' | 'friction'>> = {}): [number, number, number] | null {
  if (!(age >= 0)) return null;
  const g = rules.gravity ?? VANILLA_RULES.gravity;
  const fr = rules.friction ?? VANILLA_RULES.friction;
  const ticks = age * TICKS_PER_SECOND;
  const n = Math.floor(ticks);
  if (n >= p.lifetime) return null;
  let { x, y, z, xd, yd, zd } = p;
  let ox = x;
  let oy = y;
  let oz = z;
  for (let i = 0; i <= n; i++) {
    ox = x;
    oy = y;
    oz = z;
    yd -= g;
    x += xd;
    y += yd;
    z += zd;
    xd *= fr;
    yd *= fr;
    zd *= fr;
  }
  const a = ticks - n;
  return [ox + (x - ox) * a, oy + (y - oy) * a, oz + (z - oz) * a];
}

export interface BlockBreakOptions {
  /** 方块中心在画面上的位置（设计单位）和一格多少设计单位（方块中心那一层的） */
  x: number;
  y: number;
  unit: number;
  /** 碎开的时刻（秒）：这时生成全部粒子 */
  time: number;
  /** 假想的透视相机离方块中心几格：投影时按 distance / (distance − z) 放大 */
  cameraDistance: number;
  /** 正面的颜色（游戏里是 0.6） */
  shade?: number;
  /** 侧面的颜色；不给时不画侧面 */
  sideShade?: number;
  rules?: Partial<TerrainParticleRules>;
  /** 画在别的东西前面多少（设计单位的 z） */
  z?: number;
  renderOrder?: number;
}

export interface BlockBreak {
  object: Object3D;
  count: number;
  setTime(t: number): void;
  dispose(): void;
}

/** 一次方块破坏：粒子的随机数在建的时候就定好（ctx.random 的键 key），setTime(t) 按时间摆好每个粒子 */
export function blockBreakParticles(ctx: SetupContext, map: Texture, key: string, opts: BlockBreakOptions): BlockBreak {
  const { THREE } = ctx;
  const rng = ctx.random(key);
  const rules: TerrainParticleRules = { ...VANILLA_RULES, ...opts.rules };
  const seeds = destroyBlockSeeds(() => rng.next(), rules);
  const n = seeds.length;
  const sides = opts.sideShade !== undefined;
  // 每个粒子一个正面方片；有侧面时再加一块（正面和背面投影的包络，深色），画在正面后面
  const quadsPer = sides ? 2 : 1;
  const positions = new Float32Array(n * quadsPer * 4 * 3);
  const uvs = new Float32Array(n * quadsPer * 4 * 2);
  const colors = new Float32Array(n * quadsPer * 4 * 3);
  const index: number[] = [];
  const shade = opts.shade ?? 0.6;
  const side = opts.sideShade ?? 0;
  for (let i = 0; i < n; i++) {
    const s = seeds[i] as TerrainParticleSeed;
    // 游戏里随机窗口的 U 是反着取的（U0 = (uo + 1) / 4、U1 = uo / 4）；按位置取时正着取
    const flip = rules.uv === 'random';
    const u0 = flip ? s.uo + s.uvSize : s.uo;
    const u1 = flip ? s.uo : s.uo + s.uvSize;
    const vTop = 1 - s.vo;
    const vBottom = 1 - (s.vo + s.uvSize);
    for (let q = 0; q < quadsPer; q++) {
      const b = (i * quadsPer + q) * 4;
      uvs.set([u0, vBottom, u1, vBottom, u1, vTop, u0, vTop], b * 2);
      const c = q === 0 ? shade : side;
      for (let v = 0; v < 4; v++) colors.set([c, c, c], (b + v) * 3);
      index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  if (opts.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
  const D = opts.cameraDistance;
  const baseZ = opts.z ?? 0;
  const quad = (o: number, x0: number, y0: number, x1: number, y1: number, z: number) =>
    positions.set([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], o);
  return {
    object: mesh,
    count: n,
    setTime(t) {
      const age = t - opts.time;
      for (let i = 0; i < n; i++) {
        const s = seeds[i] as TerrainParticleSeed;
        const p = terrainParticleAt(s, age, rules);
        const o = i * quadsPer * 12;
        if (!p || D - p[2] - s.quadSize <= 0.05) {
          positions.fill(0, o, o + quadsPer * 12);
          continue;
        }
        // 正面在 z + h（朝镜头那面），背面在 z − h：背面投影得小一点、更靠近画面中心
        const h = s.quadSize;
        const kf = D / (D - (p[2] + h));
        const kb = D / (D - (p[2] - h));
        const fx = opts.x + p[0] * opts.unit * kf;
        const fy = opts.y + p[1] * opts.unit * kf;
        const fh = h * opts.unit * kf;
        const z = baseZ + p[2];
        quad(o, fx - fh, fy - fh, fx + fh, fy + fh, z + 0.002);
        if (sides) {
          const bx = opts.x + p[0] * opts.unit * kb;
          const by = opts.y + p[1] * opts.unit * kb;
          const bh = h * opts.unit * kb;
          // 侧面：正面和背面两个方框的包络（正面盖在上面，露出来的就是朝画面中心的那两面）
          quad(o + 12, Math.min(fx - fh, bx - bh), Math.min(fy - fh, by - bh), Math.max(fx + fh, bx + bh), Math.max(fy + fh, by + bh), z);
        }
      }
      posAttr.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
