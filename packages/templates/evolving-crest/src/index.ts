// C242 等级徽记 allay.builtin.evolving-crest（docs/templates/evolving-crest.md）。
// 尖顶朝上的六边形徽记从画面中心弹出，外圈的品红进度条顺时针走满，旧的等级数字碎成像素散掉、新数字一位一位弹出来，最后缩回中心。
// 节奏按参考片 133 的帧号逐帧量（见 layout.ts）。数字用 ctx.text.rasterize 取字形的像素，一格一块，碎和弹都按格做。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import {
  DIGIT_PX, DIGIT_Y, EDGE_WIDTH, hexBreaks, hexPoint, ICON_SIZE, ICON_Y, LABEL_PX, LABEL_Y, OUTER_APOTHEM, popScale, poseAt,
  RING_APOTHEM, RING_WIDTH, shardAt,
} from './layout';

const EDGE_COLOR = 0x2f2e31;
const RIM_COLOR = 0x434447;
const TRACK_COLOR = 0x5e5f62;
const FILL_COLOR = 0x101013;
/** 光晕宽是进度条的几倍 */
const GLOW_SPREAD = 3;
const MAX_DIGITS = 8;

/** 确定性的格哈希（不用 Math.random） */
function hash(i: number, salt: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

interface Cell {
  /** 相对数字串中心的位置 */
  x: number;
  y: number;
  /** 第几位 */
  digit: number;
  /** 这一位的中心 x */
  cx: number;
  h: number;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.808), num(params.hold, 7.35), num(params.outDuration, 0.883));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const ringColor = rgbOf(params.ringColor, '#FF58FF');
    const font = { ...fontOf(params.font), shadow: false };
    const fromText = String(Math.max(0, Math.round(num(params.fromLevel, 1000)))).slice(0, MAX_DIGITS);
    const toText = String(Math.max(0, Math.round(num(params.toLevel, 2000)))).slice(0, MAX_DIGITS);

    const root = new THREE.Group();
    scene.add(root);
    const own: { dispose(): void }[] = [];
    const mat = (color: number | string, opacity = 1) => {
      // 不透明的写深度：three 按近到远画不透明物体，不写深度时远的会盖住近的，最后画的半透明底面也会盖住字
      const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide });
      own.push(m);
      return m;
    };

    // 沿六边形的一条带子：两圈同心六边形上同一参数的点连成四边形，拐角自然是斜接
    const strip = (apothem: number, width: number, material: InstanceType<typeof THREE.MeshBasicMaterial>, z: number) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(8 * 2 * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const index: number[] = [];
      for (let i = 0; i < 7; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
      geo.setIndex(index);
      own.push(geo);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.z = z;
      mesh.frustumCulled = false;
      root.add(mesh);
      const set = (p: number) => {
        const br = hexBreaks(p);
        br.forEach((u, i) => {
          const [ix, iy] = hexPoint(u, apothem - width / 2);
          const [ox, oy] = hexPoint(u, apothem + width / 2);
          pos.set([ix, iy, 0, ox, oy, 0], i * 6);
        });
        geo.getAttribute('position')!.needsUpdate = true;
        geo.setDrawRange(0, Math.max(0, br.length - 1) * 6);
        mesh.visible = br.length > 1;
      };
      set(1);
      return set;
    };

    // 底：半透明的深色面，外面一圈不透明的边和更深的描边
    const innerApothem = RING_APOTHEM - RING_WIDTH / 2;
    const faceGeo = new THREE.CircleGeometry(innerApothem / Math.cos(Math.PI / 6), 6, Math.PI / 6);
    own.push(faceGeo);
    const face = new THREE.Mesh(faceGeo, mat(FILL_COLOR, num(params.fillOpacity, 0.8)));
    root.add(face);
    strip((innerApothem + OUTER_APOTHEM - EDGE_WIDTH) / 2, OUTER_APOTHEM - EDGE_WIDTH - innerApothem, mat(RIM_COLOR), 0.1);
    strip(OUTER_APOTHEM - EDGE_WIDTH / 2, EDGE_WIDTH, mat(EDGE_COLOR), 0.1);
    strip(RING_APOTHEM, RING_WIDTH, mat(TRACK_COLOR), 0.2);
    const setGlow = strip(RING_APOTHEM, RING_WIDTH * GLOW_SPREAD, mat(ringColor, 0.22), 0.3);
    const setRing = strip(RING_APOTHEM, RING_WIDTH, mat(ringColor), 0.4);

    // 顶上的小图标
    const iconId = str(params.icon, 'minecraft:item/experience_bottle');
    const iconTex = iconId.trim() === '' ? null : await ctx.resources.texture(iconId, { optional: true });
    if (iconTex) {
      const geo = new THREE.PlaneGeometry(ICON_SIZE, ICON_SIZE);
      const m = new THREE.MeshBasicMaterial({ map: iconTex, transparent: true, alphaTest: 0.1, depthWrite: false });
      own.push(geo, m);
      const icon = new THREE.Mesh(geo, m);
      icon.position.set(0, ICON_Y, 1);
      root.add(icon);
    }

    // “LEVEL”
    const labelText = str(params.label, 'LEVEL');
    if (labelText.trim() !== '') {
      const label = ctx.text.create({ text: labelText, size: LABEL_PX, color: '#FFFFFF', shadow: true, align: 'center', font: fontOf(params.font) });
      label.object.position.set(0, LABEL_Y, 1);
      root.add(label.object);
    }

    // 等级数字：每位单独取像素，左右排开、整串居中
    const cellsOf = (text: string, salt: number): Cell[] => {
      const bitmaps = [...text].map((ch) => ctx.text.rasterize({ text: ch, size: DIGIT_PX, align: 'left', font }));
      const total = bitmaps.reduce((s, b) => s + b.width, 0) * DIGIT_PX;
      const out: Cell[] = [];
      let left = -total / 2;
      bitmaps.forEach((b, digit) => {
        const cx = left + (b.width * DIGIT_PX) / 2;
        for (let r = 0; r < b.height; r++) {
          for (let c = 0; c < b.width; c++) {
            if (b.data[r * b.width + c] !== 1) continue;
            out.push({ x: left + (c + 0.5) * DIGIT_PX, y: (b.height / 2 - r - 0.5) * DIGIT_PX, digit, cx, h: hash(out.length, salt) });
          }
        }
        left += b.width * DIGIT_PX;
      });
      return out;
    };
    const oldCells = cellsOf(fromText, 1);
    const newCells = cellsOf(toText, 2);
    const cellGeo = new THREE.PlaneGeometry(1, 1);
    own.push(cellGeo);
    const digits = new THREE.InstancedMesh(cellGeo, mat(0xffffff), Math.max(1, oldCells.length + newCells.length));
    digits.position.set(0, DIGIT_Y, 2);
    digits.frustumCulled = false;
    own.push(digits);
    root.add(digits);
    const m4 = new THREE.Matrix4();

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win);
        root.visible = p.visible;
        if (!p.visible) return;
        root.scale.setScalar(k * p.scale);
        root.position.set(0, p.y * k, 0);
        setRing(p.fill);
        setGlow(p.fill);
        let n = 0;
        for (const c of oldCells) {
          const s = shardAt(c.h, p.frame);
          if (!s.on) continue;
          // 往外飘：方向按格到数字中心的方向，加一点按哈希的散布
          const len = Math.hypot(c.x, c.y) || 1;
          const spread = 0.5 + c.h;
          m4.makeScale(DIGIT_PX, DIGIT_PX, 1).setPosition(c.x + (c.x / len) * s.drift * spread, c.y + (c.y / len) * s.drift * spread, 0);
          digits.setMatrixAt(n++, m4);
        }
        for (const c of newCells) {
          const g = popScale(c.digit, p.frame);
          if (g <= 0) continue;
          m4.makeScale(DIGIT_PX * g, DIGIT_PX * g, 1).setPosition(c.cx + (c.x - c.cx) * g, c.y * g, 0);
          digits.setMatrixAt(n++, m4);
        }
        digits.count = n;
        digits.instanceMatrix.needsUpdate = true;
      },
      dispose() {
        for (const o of own) o.dispose();
        scene.remove(root);
      },
    };
  },
};

export default template;
