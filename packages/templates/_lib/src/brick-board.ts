// 砖墙清单板（C251 十格点货单、C252 十五席分配簿，docs/templates/ten-bin-inventory.md、quartermaster-register.md）共用的画法。
// 整屏的暗色砖墙（原版方块贴图平铺）从一个圆里张开、最后再收回一个圆；四角白色（或彩色）大括角、格子边上两只灰色小括角；
// 顶上一行像素大字（逐行渐变色、带深色投影）；中间一格格彩色描边的格子。
// 圆形开合用“深度塞子”做：在所有东西前面画一块只写深度、不写颜色的大环，环内（圆洞里）才画得出东西——
// 不用模板缓冲（引擎关了 stencil），也不用给每种材质改着色器。
import type { FontStyle, SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Group = InstanceType<Three['Group']>;
type Mesh = InstanceType<Three['Mesh']>;
type Disposable = { dispose(): void };

/** 屏幕坐标（像素 / 1080，y 向下）→ 设计单位（原点在画面中心，y 向上） */
export const sx = (x: number): number => x - 960;
export const sy = (y: number): number => 540 - y;

/** 塞子放在多前面（设计单位；默认相机在 z = 4 × 画面长边，近裁面很近） */
const PLUG_Z = 1500;

export interface Iris {
  /** 圆心（屏幕坐标）、半径（像素）；半径 ≥ 覆盖整屏时塞子收起 */
  set(cx: number, cy: number, r: number): void;
}

/** 圆形开合的深度塞子（加到 root 里，跟着 root 缩放） */
export function irisPlug(ctx: SetupContext, root: Group, own: Disposable[]): Iris {
  const { THREE } = ctx;
  // 环：内圈在半径 r 上，外圈远在画面外；每帧改内圈顶点
  const SEGMENTS = 160;
  const FAR = 6000;
  const pos = new Float32Array((SEGMENTS + 1) * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  // 关掉 depthTest 时 WebGL 连深度也不写：开着测试、用 Always 让它总能写进去
  const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth });
  own.push(geo, mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  mesh.position.z = PLUG_Z;
  root.add(mesh);
  return {
    set(cx, cy, r) {
      const full = r >= Math.hypot(Math.max(cx, 1920 - cx), Math.max(cy, 1080 - cy));
      mesh.visible = !full;
      const x0 = sx(cx);
      const y0 = sy(cy);
      const rr = Math.max(0, r);
      for (let i = 0; i <= SEGMENTS; i++) {
        const a = (i / SEGMENTS) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        pos.set([x0 + c * rr, y0 + s * rr, 0, x0 + c * FAR, y0 + s * FAR, 0], i * 6);
      }
      geo.getAttribute('position')!.needsUpdate = true;
    },
  };
}

/** 整屏平铺的方块贴图；tile 是一张贴图在画面上多大（像素），tint 压暗 */
export async function brickBackdrop(ctx: SetupContext, root: Group, own: Disposable[], id: string, tile: number, tint: string): Promise<void> {
  const { THREE } = ctx;
  const tex = await ctx.resources.texture(id, { optional: true });
  const geo = new THREE.PlaneGeometry(1920, 1080);
  if (tex) {
    // 贴图按画面左上角起铺：uv 直接写成平铺的次数
    const uv = geo.getAttribute('uv')!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 1920) / tile, ((uv.getY(i) - 1) * 1080) / tile);
    uv.needsUpdate = true;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
  }
  const mat = new THREE.MeshBasicMaterial(tex ? { map: tex, color: tint, depthWrite: false } : { color: '#141414', depthWrite: false });
  own.push(geo, mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = -10;
  root.add(mesh);
}

/** 一只括角：拐角在 (x, y)，两条臂往 (dx, dy) 方向伸 len 像素，线宽 w */
export function bracket(ctx: SetupContext, parent: Group, own: Disposable[], x: number, y: number, dx: number, dy: number, len: number, w: number, color: string, opacity: number, z: number): Group {
  const { THREE } = ctx;
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  const h = new THREE.PlaneGeometry(len, w);
  const v = new THREE.PlaneGeometry(w, len);
  own.push(mat, h, v);
  const a = new THREE.Mesh(h, mat);
  a.position.set((dx * len) / 2, (-dy * w) / 2, 0);
  const b = new THREE.Mesh(v, mat);
  b.position.set((dx * w) / 2, (-dy * len) / 2, 0);
  g.add(a, b);
  g.position.set(sx(x), sy(y), z);
  parent.add(g);
  return g;
}

export interface PixelTitle {
  group: Group;
  /** 每个字的组（原点在字的中心），给逐字动画用 */
  chars: Group[];
  width: number;
  height: number;
}

/**
 * 像素大字：ctx.text.rasterize 取每个字的墨，一格一块；颜色按行取 rows（从上到下，不够的行用最后一个），
 * 下面垫一份深色的投影（偏移 shadow，单位是字体像素）。shear 是斜体的错切（每往上一个字体像素往右挪多少）
 */
export function pixelTitle(
  ctx: SetupContext, own: Disposable[], text: string, px: number, font: FontStyle, rows: readonly string[], shadowColor: string, shadow: readonly [number, number], shear = 0,
): PixelTitle {
  const { THREE } = ctx;
  const group = new THREE.Group();
  const cellGeo = new THREE.PlaneGeometry(1, 1);
  own.push(cellGeo);
  const mats = new Map<string, InstanceType<Three['MeshBasicMaterial']>>();
  const matOf = (c: string) => {
    let m = mats.get(c);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: c });
      own.push(m);
      mats.set(c, m);
    }
    return m;
  };
  const bitmaps = [...text].map((ch) => (ch === ' ' ? null : ctx.text.rasterize({ text: ch, size: px, align: 'left', font: { ...font, shadow: false } })));
  const space = Math.max(1, Math.round(ctx.text.create({ text: 'x x', size: 1, align: 'left', font }).width - ctx.text.create({ text: 'xx', size: 1, align: 'left', font }).width));
  const height = Math.max(1, ...bitmaps.map((b) => b?.height ?? 0));
  const widths = bitmaps.map((b) => (b ? b.width : space));
  const width = widths.reduce((s, w) => s + w, 0) * px;
  const chars: Group[] = [];
  let left = -width / 2;
  bitmaps.forEach((b, i) => {
    const w = widths[i]! * px;
    if (b) {
      const g = new THREE.Group();
      g.position.set(left + w / 2, 0, 0);
      // 每种颜色一个 InstancedMesh（投影一个、各行颜色各一个）
      const layers = new Map<string, [number, number, number][]>();
      for (let r = 0; r < b.height; r++) {
        for (let c = 0; c < b.width; c++) {
          if (b.data[r * b.width + c] !== 1) continue;
          const x = (c + 0.5) * px - w / 2;
          const y = (b.height / 2 - r - 0.5) * px;
          const dx = shear * (b.height / 2 - r - 0.5) * px;
          const color = rows[Math.min(rows.length - 1, Math.floor((r / b.height) * rows.length))] ?? '#FFFFFF';
          const push = (key: string, v: [number, number, number]) => {
            let list = layers.get(key);
            if (!list) layers.set(key, (list = []));
            list.push(v);
          };
          push(`s${shadowColor}`, [x + dx + shadow[0] * px, y + shadow[1] * px, 0]);
          push(`c${color}`, [x + dx, y, 0.5]);
        }
      }
      const m4 = new THREE.Matrix4();
      for (const [key, cells] of layers) {
        const mesh = new THREE.InstancedMesh(cellGeo, matOf(key.slice(1)), cells.length);
        // 相邻格子之间留一丝缝会露底，按 1.02 倍盖严
        cells.forEach(([x, y, z], k) => mesh.setMatrixAt(k, m4.makeScale(px * 1.02, px * 1.02, 1).setPosition(x, y, z)));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        own.push(mesh);
        g.add(mesh);
      }
      group.add(g);
      chars.push(g);
    }
    left += w;
  });
  return { group, chars, width, height: height * px };
}

export interface SlotStyle {
  /** 格子边长、描边宽（像素） */
  size: number;
  border: number;
  /** 底色 = 描边色 × fillTint */
  fillTint: number;
}

export interface SlotHandle {
  group: Group;
  /** 放内容的组（原点在格子中心，z 在底色前面） */
  content: Group;
}

/** 一只格子：彩色描边、按描边色压暗的底、右下一点深色投影；中心在屏幕 (cx, cy) */
export function slot(ctx: SetupContext, parent: Group, own: Disposable[], cx: number, cy: number, color: string, style: SlotStyle): SlotHandle {
  const { THREE } = ctx;
  const g = new THREE.Group();
  g.position.set(sx(cx), sy(cy), 0);
  const c = new THREE.Color(color);
  const fill = c.clone().multiplyScalar(style.fillTint);
  const quad = (w: number, h: number, x: number, y: number, z: number, col: InstanceType<Three['Color']>, opacity = 1): Mesh => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    own.push(geo, mat);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const s = style.size;
  quad(s, s, 8, -8, 0, new THREE.Color(0, 0, 0), 0.45);
  quad(s, s, 0, 0, 0.1, c);
  quad(s - 2 * style.border, s - 2 * style.border, 0, 0, 0.2, fill);
  const content = new THREE.Group();
  content.position.z = 1;
  g.add(content);
  parent.add(g);
  return { group: g, content };
}
