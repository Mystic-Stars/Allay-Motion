// C165 元素里程槽 allay.builtin.element-milestones（docs/templates/element-milestones.md）。
// 一块深紫色的任务条从画面上边滑下来：左边挂一面旗帜，右边任务名和说明一个字一个字冒出来，“EXP”进度条慢慢填满，最后滑回去。
// 节奏按参考片 138 的帧号逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { FontStyle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fontOf, linesOf, num, rgbOf, spaceWidth, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import {
  BANNER, BAR, charGrow, EXP_ICON, EXP_TEXT, ICONS_AT, INNER_INSET, INNER_LINE, LINE_FROM, NAME_FROM, NAME_TEXT, OUTLINE, PANEL,
  poseAt, RUNES, sx, sy, TASK_ICON, TASK_TEXT,
} from './layout';

const OUTLINE_COLOR = 0x0d050e;
const PANEL_COLOR = 0x2a0f2d;
const LINE_COLOR = 0x721f70;
const TRACK_COLOR = 0x544c57;
const PREVIEW_COLOR = 0x3d373e;
/** 进度条两头的颜色（从左到右的渐变） */
const FILL_LEFT = '#2ED300';
const FILL_RIGHT = '#D8FE6B';
const DYES = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];

interface Glyph {
  object: InstanceType<SetupContext['THREE']['Object3D']>;
  /** 这个字中心的位置（设计单位） */
  x: number;
  y: number;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.575), num(params.hold, 12.55), num(params.outDuration, 0.667));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const font = fontOf(params.font);

    const root = new THREE.Group();
    scene.add(root);
    const own: { dispose(): void }[] = [];
    const rect = (l: number, t: number, r: number, b: number, color: number, z: number) => {
      const geo = new THREE.PlaneGeometry(r - l, b - t);
      // 不透明的按远到近排序不可靠：写深度，靠 z 分前后
      const m = new THREE.MeshBasicMaterial({ color });
      own.push(geo, m);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(sx((l + r) / 2), sy((t + b) / 2), z);
      root.add(mesh);
      return mesh;
    };

    // 底板：外描边、深紫底、里面一圈细线
    rect(PANEL.left, PANEL.top, PANEL.right, PANEL.bottom, OUTLINE_COLOR, 0);
    rect(PANEL.left + OUTLINE, PANEL.top + OUTLINE, PANEL.right - OUTLINE, PANEL.bottom - OUTLINE, PANEL_COLOR, 0.1);
    const il = PANEL.left + INNER_INSET, it = PANEL.top + INNER_INSET, ir = PANEL.right - INNER_INSET, ib = PANEL.bottom - INNER_INSET;
    rect(il, it, ir, it + INNER_LINE, LINE_COLOR, 0.2);
    rect(il, ib - INNER_LINE, ir, ib, LINE_COLOR, 0.2);
    rect(il, it, il + INNER_LINE, ib, LINE_COLOR, 0.2);
    rect(ir - INNER_LINE, it, ir, ib, LINE_COLOR, 0.2);

    // 旗帜：原版的墙上旗帜，正面朝镜头；按包围盒缩放到宽 100、顶边对齐
    const base = str(params.bannerColor, 'purple');
    const pattern = str(params.bannerPattern, 'skull');
    const patternColor = str(params.patternColor, 'white');
    const banner = await ctx.resources.entity('minecraft:wall_banner', {
      variant: DYES.includes(base) ? base : 'purple',
      patterns: pattern === 'none' ? [] : [{ pattern, color: DYES.includes(patternColor) ? patternColor : 'white' }],
      optional: true,
    });
    if (banner) {
      // 实体句柄已经是 y 朝上、正面朝 +z（朝镜头）；先算好世界矩阵，包围盒才按格算
      const upright = new THREE.Group();
      upright.add(banner.object);
      upright.updateMatrixWorld(true);
      const holder = new THREE.Group();
      holder.add(upright);
      const box = new THREE.Box3().setFromObject(upright);
      const size = box.getSize(new THREE.Vector3());
      const s = size.x > 0 ? BANNER.width / size.x : 1;
      holder.scale.setScalar(s);
      // 顶边中心对到 (cx, top)；整面旗帜（含后面的横杆）都放在底板（z ≤ 0.2）前面，字在 z ≥ 2，和旗帜不重叠
      holder.position.set(sx(BANNER.cx) - ((box.min.x + box.max.x) / 2) * s, sy(BANNER.top) - box.max.y * s, 0.3 - box.min.z * s);
      root.add(holder);
    } else {
      rect(BANNER.cx - BANNER.width / 2, BANNER.top, BANNER.cx + BANNER.width / 2, BANNER.top + 2 * BANNER.width, 0x8932b8, 0.5);
    }

    // 小图标
    const icons: InstanceType<typeof THREE.Mesh>[] = [];
    // 写成对象数组（不用元组解构）：打包去掉类型后，复制出来的 template.js 在外部编辑器里照样推得出类型
    const iconSpecs = [
      { key: 'taskIcon', fallback: 'minecraft:block/torch', place: TASK_ICON },
      { key: 'expIcon', fallback: 'minecraft:item/emerald', place: EXP_ICON },
    ];
    for (const { key, fallback, place } of iconSpecs) {
      const id = str(params[key], fallback);
      const tex = id.trim() === '' ? null : await ctx.resources.texture(id, { optional: true });
      if (!tex) continue;
      const geo = new THREE.PlaneGeometry(place.size, place.size);
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1, depthWrite: false });
      own.push(geo, m);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(sx(place.cx), sy(place.cy), 3);
      root.add(mesh);
      icons.push(mesh);
    }

    // 一个字一个对象，好让它们一个个冒出来
    const glyphs = (text: string, left: number, cy: number, px: number, color: string, style: FontStyle): Glyph[] => {
      const out: Glyph[] = [];
      const space = spaceWidth(ctx, px, style);
      let x = sx(left);
      for (const ch of text) {
        if (ch === ' ') {
          x += space;
          continue;
        }
        const t = ctx.text.create({ text: ch, size: px, color, align: 'center', font: style });
        const advance = ctx.text.create({ text: ch, size: px, align: 'left', font: { ...style, shadow: false } }).width;
        const g = { object: t.object, x: x + advance / 2, y: sy(cy) };
        t.object.position.set(g.x, g.y, 4);
        t.object.visible = false;
        root.add(t.object);
        out.push(g);
        x += advance;
      }
      return out;
    };
    const name = glyphs(str(params.name, 'TASK NAME'), NAME_TEXT.left, NAME_TEXT.cy, NAME_TEXT.px, rgbOf(params.nameColor, '#FA49FF'), font);
    const line = glyphs(str(params.task, 'TASK GOES HERE'), TASK_TEXT.left, TASK_TEXT.cy, TASK_TEXT.px, '#FFFFFF', font);
    const exp = glyphs(str(params.barLabel, 'EXP'), EXP_TEXT.left, EXP_TEXT.cy, EXP_TEXT.px, rgbOf(params.barColor, '#80E731'), font);

    // 右边的符文
    const runeFont = fontOf(params.runeFont);
    linesOf(params.runes, 3).forEach((l, i) => {
      const t = ctx.text.create({ text: l, size: RUNES.px, color: '#7D0187', align: 'left', font: runeFont });
      t.object.position.set(sx(RUNES.left), sy(RUNES.top) - i * (t.height + RUNES.lineGap) - t.height / 2, 2);
      root.add(t.object);
    });

    // 进度条：底色、深色预览、绿色渐变（顶点色按 x 插值，填到哪里颜色就到哪里）
    rect(BAR.left, BAR.top, BAR.right, BAR.bottom, TRACK_COLOR, 2);
    const preview = rect(BAR.left, BAR.top, BAR.right, BAR.bottom, PREVIEW_COLOR, 2.1);
    const fillGeo = new THREE.PlaneGeometry(1, BAR.bottom - BAR.top);
    const colors = new Float32Array(4 * 3);
    fillGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const fillMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    own.push(fillGeo, fillMat);
    const fill = new THREE.Mesh(fillGeo, fillMat);
    root.add(fill);
    const cl = new THREE.Color(FILL_LEFT);
    const cr = new THREE.Color(FILL_RIGHT);
    const cm = new THREE.Color();
    const width = BAR.right - BAR.left;
    const setBar = (mesh: InstanceType<typeof THREE.Mesh>, p: number, z: number) => {
      mesh.visible = p > 0;
      mesh.scale.x = Math.max(1e-4, p * width) / (mesh === fill ? 1 : width);
      mesh.position.set(sx(BAR.left) + (p * width) / 2, sy((BAR.top + BAR.bottom) / 2), z);
    };

    const showGlyphs = (list: Glyph[], from: number, f: number) => {
      list.forEach((g, i) => {
        const s = charGrow(from, i, f);
        g.object.visible = s > 0;
        g.object.scale.setScalar(Math.max(1e-4, s));
      });
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win);
        root.visible = p.visible;
        if (!p.visible) return;
        root.scale.setScalar(k);
        root.position.set(0, p.lift * k, 0);
        showGlyphs(name, NAME_FROM, p.frame);
        showGlyphs(line, LINE_FROM, p.frame);
        showGlyphs(exp, LINE_FROM, p.frame);
        for (const m of icons) m.visible = p.frame >= ICONS_AT;
        setBar(preview, p.preview, 2.1);
        setBar(fill, p.fill, 2.2);
        // 填到的那一头的颜色
        cm.copy(cl).lerp(cr, p.fill);
        // PlaneGeometry 的顶点顺序：左上、右上、左下、右下
        colors.set([cl.r, cl.g, cl.b, cm.r, cm.g, cm.b, cl.r, cl.g, cl.b, cm.r, cm.g, cm.b]);
        fillGeo.getAttribute('color')!.needsUpdate = true;
      },
      dispose() {
        for (const o of own) o.dispose();
        scene.remove(root);
      },
    };
  },
};

export default template;
