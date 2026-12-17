// 砖墙清单（C251 十格点货单、C252 十五席分配簿）的整套搭法：两张卡只在版式、配色、内容和节奏的数值上不同，
// 数值各在自己的 layout.ts，这里按数值把整块搭起来、按参考片帧号动起来。
import type { SetupContext, TemplateInstance } from '@allay/template-sdk';
import { brickBackdrop, bracket, irisPlug, pixelTitle, slot, sx, sy, type SlotStyle } from './brick-board';
import { fontOf, num, str } from './gui-kit';
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from './ref-track';
import { overlayWindows, type Windows } from './timing';

const DEG = Math.PI / 180;

export interface BrickListDef {
  seg: RefSegments;
  /** 默认的进入、停留、退出（秒） */
  durations: readonly [number, number, number];
  /** 张开、收回的圆：圆心（屏幕坐标）和半径关键帧 */
  irisIn: { cx: number; cy: number; keys: Keys };
  irisOut: { cx: number; cy: number; keys: Keys };
  backdrop: { texture: string; tile: number; tint: string };
  /** 四角大括角：拐角离画面边多远、横臂竖臂多长、线宽；第几帧起从外面滑进来、滑多远、滑几帧 */
  corners: { x: number; y: number; lenX: number; lenY: number; width: number; from: number; slide: number; frames: number };
  /** 格子边上两只灰色小括角：右上那只的拐角、左下那只的拐角，臂长、线宽、颜色 */
  accents: { tr: readonly [number, number]; bl: readonly [number, number]; lenX: number; lenY: number; width: number; color: string; opacity: number };
  title: { cx: number; cy: number; px: number; rows: readonly string[]; shadow: readonly [number, number]; shadowColor: string; from: number; step: number; keys: Keys; spin: number; shear?: number };
  caption: { cx: number; cy: number; px: number; from: number; step: number } | null;
  grid: { cols: number; rows: number; x0: number; y0: number; dx: number; dy: number; style: SlotStyle; colors: readonly string[] };
  /** 格子里的东西：entity 是 3D 实体（侧过来一点），texture 是平面贴图；inset 是离格子边留多少 */
  content: { kind: 'entity' | 'texture'; inset: number; yaw: number; pitch: number; appear: readonly number[]; keys: Keys };
  /** 格子下方的名牌（C252）：离格子底边多高、字体像素 */
  nametag: { up: number; px: number } | null;
  /** 参数默认值（格子里的东西） */
  defaults: readonly string[];
}

export interface BrickPose {
  visible: boolean;
  frame: number;
  iris: { cx: number; cy: number; r: number };
}

export function brickPoseAt(def: BrickListDef, t: number, win: Windows): BrickPose {
  const hidden: BrickPose = { visible: false, frame: 0, iris: { cx: 960, cy: 540, r: 0 } };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, def.seg);
  const out = f >= def.seg.outStart;
  const src = out ? def.irisOut : def.irisIn;
  const r = lerpKeys(src.keys, f);
  return { visible: r > 0, frame: f, iris: { cx: src.cx, cy: src.cy, r } };
}

/** 第 i 个东西在帧号 f 时的缩放（0 没出现） */
export const appearScale = (def: BrickListDef, i: number, f: number): number => {
  const at = def.content.appear[i] ?? def.content.appear[def.content.appear.length - 1] ?? 0;
  return f < at ? 0 : lerpKeys(def.content.keys, f - at);
};

export async function brickListSetup(ctx: SetupContext, def: BrickListDef): Promise<TemplateInstance> {
  const { THREE, stage, scene, params } = ctx;
  const [d0, d1, d2] = def.durations;
  const win = overlayWindows(stage.fps, num(params.inDuration, d0), num(params.hold, d1), num(params.outDuration, d2));
  const k = stage.height / 1080;
  const font = fontOf(params.font);
  const accent = str(params.accent, '#FFFFFF');

  const root = new THREE.Group();
  root.scale.setScalar(k);
  scene.add(root);
  const own: { dispose(): void }[] = [];
  const iris = irisPlug(ctx, root, own);
  await brickBackdrop(ctx, root, own, str(params.backdrop, def.backdrop.texture), def.backdrop.tile, def.backdrop.tint);

  // 四角大括角
  const c = def.corners;
  const corners = ([[c.x, c.y, 1, 1], [1920 - c.x, c.y, -1, 1], [c.x, 1080 - c.y, 1, -1], [1920 - c.x, 1080 - c.y, -1, -1]] as const).map(([x, y, dx, dy]) => {
    const g = new THREE.Group();
    root.add(g);
    bracketXY(ctx, g, own, x, y, dx, dy, c.lenX, c.lenY, c.width, accent, 1, 5);
    return { g, dx, dy };
  });
  // 格子边上的两只小括角
  const a = def.accents;
  bracketXY(ctx, root, own, a.tr[0], a.tr[1], -1, 1, a.lenX, a.lenY, a.width, a.color, a.opacity, 0.5);
  bracketXY(ctx, root, own, a.bl[0], a.bl[1], 1, -1, a.lenX, a.lenY, a.width, a.color, a.opacity, 0.5);

  // 标题
  const titleText = str(params.title, 'TITLE');
  const title = pixelTitle(ctx, own, titleText, def.title.px, font, def.title.rows, def.title.shadowColor, def.title.shadow, def.title.shear ?? 0);
  title.group.position.set(sx(def.title.cx), sy(def.title.cy), 6);
  root.add(title.group);

  // 说明（打字）
  const captionGlyphs: InstanceType<typeof THREE.Object3D>[] = [];
  if (def.caption) {
    const text = str(params.caption, '');
    const full = ctx.text.create({ text, size: def.caption.px, align: 'left', font });
    const x = sx(def.caption.cx) - full.width / 2;
    for (let i = 0; i < text.length; i++) {
      // 每个字的位置按“前 i 个字”的宽度定，空格也算进去
      const ch = text[i]!;
      const before = i === 0 ? 0 : ctx.text.create({ text: `${text.slice(0, i)}|`, size: def.caption.px, align: 'left', font }).width - ctx.text.create({ text: '|', size: def.caption.px, align: 'left', font }).width;
      if (ch === ' ') continue;
      const t = ctx.text.create({ text: ch, size: def.caption.px, color: '#FFFFFF', align: 'left', font });
      t.object.position.set(x + before, sy(def.caption.cy), 6);
      t.object.visible = false;
      root.add(t.object);
      captionGlyphs[i] = t.object;
    }
  }

  // 格子和里面的东西
  const g = def.grid;
  const count = g.cols * g.rows;
  const items: (InstanceType<typeof THREE.Group> | null)[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % g.cols;
    const row = Math.floor(i / g.cols);
    const cx = g.x0 + col * g.dx;
    const cy = g.y0 + row * g.dy;
    const handle = slot(ctx, root, own, cx, cy, g.colors[i % g.colors.length] ?? '#FFFFFF', g.style);
    const id = str(params[`item${i + 1}`], def.defaults[i] ?? '');
    const holder = new THREE.Group();
    handle.content.add(holder);
    const box = g.style.size - 2 * def.content.inset;
    let ok = false;
    if (id.trim() !== '' && id !== 'none') {
      if (def.content.kind === 'entity') {
        const e = await ctx.resources.entity(id, { optional: true });
        if (e) {
          const turn = new THREE.Group();
          turn.rotation.set(def.content.pitch * DEG, def.content.yaw * DEG, 0);
          turn.add(e.object);
          // 先把整棵树的世界矩阵算好，包围盒才是按格算的（不然子节点还在像素单位上）
          turn.updateMatrixWorld(true);
          const bb = new THREE.Box3().setFromObject(turn);
          const size = bb.getSize(new THREE.Vector3());
          const s = box / Math.max(size.x, size.y, 1e-6);
          const centre = bb.getCenter(new THREE.Vector3());
          // 包围盒中心对到格子中心，背面贴在格子底色前面一点
          turn.scale.setScalar(s);
          turn.position.set(-centre.x * s, -centre.y * s, -bb.min.z * s + 2);
          holder.add(turn);
          ok = true;
        }
      } else {
        const tex = await ctx.resources.texture(id, { optional: true });
        if (tex) {
          const geo = new THREE.PlaneGeometry(box, box);
          const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1, depthWrite: false });
          own.push(geo, m);
          const mesh = new THREE.Mesh(geo, m);
          mesh.position.z = 2;
          holder.add(mesh);
          ok = true;
        }
      }
    }
    if (def.nametag) {
      const tag = str(params[`tag${i + 1}`], '');
      if (tag.trim() !== '') {
        const t = ctx.text.create({ text: tag, size: def.nametag.px, color: '#FFFFFF', shadow: true, align: 'center', font, maxWidth: g.style.size - 2 * g.style.border });
        t.object.position.set(0, -g.style.size / 2 + def.nametag.up, 400);
        handle.content.add(t.object);
      }
    }
    items.push(ok ? holder : null);
  }

  return {
    duration: win.duration,
    cutTime: null,
    update(t: number) {
      const p = brickPoseAt(def, t, win);
      root.visible = p.visible;
      if (!p.visible) return;
      const f = p.frame;
      iris.set(p.iris.cx, p.iris.cy, p.iris.r);
      // 大括角从外面滑进来
      const u = Math.min(1, Math.max(0, (f - c.from) / c.frames));
      const ease = 1 - (1 - u) ** 3;
      for (const q of corners) q.g.position.set(-q.dx * c.slide * (1 - ease), q.dy * c.slide * (1 - ease), 0);
      // 标题逐字弹出、带一点转
      title.chars.forEach((ch, i) => {
        const local = f - def.title.from - i * def.title.step;
        const s = local < 0 ? 0 : lerpKeys(def.title.keys, local);
        ch.visible = s > 0;
        ch.scale.setScalar(Math.max(1e-4, s));
        ch.rotation.z = local < 0 ? 0 : def.title.spin * DEG * Math.max(0, 1 - local / 8);
      });
      if (def.caption) {
        const cap = def.caption;
        captionGlyphs.forEach((o, i) => {
          if (o) o.visible = f >= cap.from + i * cap.step;
        });
      }
      items.forEach((h, i) => {
        if (!h) return;
        const s = appearScale(def, i, f);
        h.visible = s > 0;
        h.scale.setScalar(Math.max(1e-4, s));
      });
    },
    dispose() {
      for (const o of own) o.dispose();
      scene.remove(root);
    },
  };
}

/** 横竖臂不等长的括角（bracket 的两臂等长） */
function bracketXY(ctx: SetupContext, parent: InstanceType<SetupContext['THREE']['Group']>, own: { dispose(): void }[], x: number, y: number, dx: number, dy: number, lenX: number, lenY: number, w: number, color: string, opacity: number, z: number): void {
  const g = bracket(ctx, parent, own, x, y, dx, dy, lenX, w, color, opacity, z);
  // 把竖臂改成 lenY 长
  const v = g.children[1];
  if (v) {
    v.scale.y = lenY / lenX;
    v.position.set((dx * w) / 2, (-dy * lenY) / 2, 0);
  }
}
