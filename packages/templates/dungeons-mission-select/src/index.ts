// D001 任务选择地图 allay.builtin.dungeons-mission-select（docs/templates/dungeons-mission-select.md）。转场：
// 羊皮纸地图从略小处放大铺满，镜头平移推近到目标节点，节点弹一下、亮起外圈光，右侧滑进任务信息面板；
// 剪辑点时地图铺满（不透明）；退出时镜头扎进节点，白闪盖上来再连白一起淡到透明。
// 默认地图在 setup 里按种子画（layout.ts 的 paintParchment），用户可以换成自己的图片。只用公开的模板接口。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { transitionWindows } from '../../_lib/src/timing';
import { coverUv, imageAspect } from '../../_lib/src/channel-image';
import { createGui, fontOf, linesOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import {
  cameraAt,
  checkDistance,
  coverage,
  DIFFICULTY,
  type Difficulty,
  LABEL_GAP,
  LABEL_SIZE,
  layerAlpha,
  MAP_OVERSCAN,
  mapPoint,
  mapSize,
  NODE_D,
  P_DIFF,
  P_REWARD,
  P_ROW,
  P_TITLE,
  PAN,
  PANEL_BORDER,
  PANEL_H,
  PANEL_PAD,
  PANEL_SLIDE,
  PANEL_W,
  panelAt,
  panelBlock,
  panelOnLeft,
  paintParchment,
  parseNodes,
  selectAt,
  targetIndex,
} from './layout';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;
type Object3D = InstanceType<Three['Object3D']>;

const MAP_TW = 768;
const MAP_TH = 432;
/** 地图界面坐标的大小（参考像素：16:9 舞台上地图比舞台大 MAP_OVERSCAN） */
const MAP_RW = 1920 * MAP_OVERSCAN;
const MAP_RH = 1080 * MAP_OVERSCAN;
const INK = '#4A2F17';
const GOLD = '#F3CD4E';
const STATUS_FILL = { cleared: '#7A5530', new: '#C9452E', locked: '#6E6457' } as const;

/** w × h 的 RGBA（行从上往下）→ 线性过滤的 DataTexture（DataTexture 第一行在下面，这里翻过来） */
function dataTexture(THREE: Three, data: Uint8Array, w: number, h: number): Texture {
  const flipped = new Uint8Array(data.length);
  for (let y = 0; y < h; y++) flipped.set(data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
  const tex = new THREE.DataTexture(flipped, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** size × size 的白色形状贴图（alpha 是 dist 给的有向距离的覆盖率） */
function shapeTexture(THREE: Three, size: number, dist: (x: number, y: number) => number): Texture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([255, 255, 255, Math.round(coverage(dist(x + 0.5, y + 0.5)) * 255)], (y * size + x) * 4);
  return dataTexture(THREE, data, size, size);
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.8), num(params.hold, 3.4), num(params.outDuration, 0.8), 0.7);
    const phases = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end };
    const textures: Texture[] = [];
    const disposers: Array<() => void> = [];

    const nodes = parseNodes(str(params.nodes, ''), 8);
    const ti = targetIndex(num(params.target, 1), nodes.length);
    const target = ti >= 0 ? nodes[ti]! : null;

    // ---- 地图：用户的图，或者按种子画的羊皮纸
    let mapTex: Texture | null = null;
    if (typeof params.mapImage === 'string' && params.mapImage.trim() !== '') mapTex = await ctx.resources.texture(params.mapImage, { optional: true, filter: 'linear' });
    if (!mapTex) {
      const seed = Math.floor(ctx.random('map').range(0, 1000));
      mapTex = dataTexture(THREE, paintParchment(MAP_TW, MAP_TH, seed, nodes), MAP_TW, MAP_TH);
      textures.push(mapTex);
    }
    const ms = mapSize(stage);
    const mapGroup = new THREE.Object3D();
    ctx.scene.add(mapGroup);
    const mapGeo = new THREE.PlaneGeometry(ms.w, ms.h);
    const [u0, v0, u1, v1] = coverUv(imageAspect(mapTex), ms.w / ms.h);
    // PlaneGeometry 的 uv 顺序：左上、右上、左下、右下（v = 1 在上）。整个换掉 uv 属性：
    // 模板的类型面里几何体只有 getAttribute/setAttribute，取出来的属性没有 setXY
    mapGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, 1 - v0, u1, 1 - v0, u0, 1 - v1, u1, 1 - v1]), 2));
    const mapMat = new THREE.MeshBasicMaterial({ map: mapTex, transparent: true, depthWrite: false });
    mapGroup.add(new THREE.Mesh(mapGeo, mapMat));
    disposers.push(() => {
      mapGeo.dispose();
      mapMat.dispose();
    });

    // ---- 节点：地图上的界面坐标（左上角原点、y 向下，单位是地图参考像素）
    const km = ms.w / MAP_RW;
    const ngui = createGui(ctx, km);
    mapGroup.add(ngui.root);
    ngui.root.position.set(-ms.w / 2, ms.h / 2, 0.2);
    const disc = shapeTexture(THREE, 64, (x, y) => Math.hypot(x - 32, y - 32) - 30);
    const ring = shapeTexture(THREE, 64, (x, y) => Math.abs(Math.hypot(x - 32, y - 32) - 27.5) - 3.5);
    const check = shapeTexture(THREE, 64, (x, y) => checkDistance(x, y, 64));
    const glow = glowTexture(ctx, 64, 0.2);
    textures.push(disc, ring, check, glow);
    const n = Math.max(1, nodes.length);
    const halo = ngui.quads(1, glow, 0);
    const fills = ngui.quads(n, disc, 0.1);
    const rings = ngui.quads(n, ring, 0.2);
    const checks = ngui.quads(n, check, 0.3);
    disposers.push(() => [halo, fills, rings, checks].forEach((q) => q.dispose()));
    const nodeFont = fontOf(params.nodeFont);
    const labels: Array<TextObject | null> = [];
    const marks: Array<TextObject | null> = [];
    const center = (i: number) => ({ x: nodes[i]!.x * MAP_RW, y: nodes[i]!.y * MAP_RH });
    nodes.forEach((node, i) => {
      const c = center(i);
      fills.color(i, STATUS_FILL[node.status], node.status === 'locked' ? 0.85 : 1);
      rings.color(i, node.status === 'locked' ? '#3A342C' : INK);
      checks.color(i, GOLD);
      if (node.status !== 'cleared') checks.hide(i);
      if (node.name.trim()) {
        const color = node.status === 'locked' ? rgbOf(params.lockedColor, '#7A6E5E') : rgbOf(params.nodeColor, '#3A2410');
        const o = ctx.text.create({ text: node.name, size: LABEL_SIZE * km, color, align: 'center', font: nodeFont, maxWidth: 420 * km });
        ngui.putText(o, c.x, c.y + NODE_D / 2 + LABEL_GAP, 0.4);
        labels.push(o);
      } else labels.push(null);
      if (node.status === 'new') {
        const o = ctx.text.create({ text: '!', size: 3.2 * km, color: '#FFFFFF', align: 'center', font: { family: 'embedded:default', bold: true } });
        ngui.put(o.object, c.x, c.y, 0.35);
        marks.push(o);
      } else marks.push(null);
    });
    const placeNode = (i: number, s: number) => {
      const c = center(i);
      const d = NODE_D * s;
      fills.rect(i, c.x - d / 2, c.y - d / 2, d, d);
      rings.rect(i, c.x - d / 2, c.y - d / 2, d, d);
      if (nodes[i]!.status === 'cleared') checks.rect(i, c.x - d * 0.42, c.y - d * 0.42, d * 0.84, d * 0.84);
      const m = marks[i];
      if (m) m.object.scale.setScalar(s);
    };
    nodes.forEach((_, i) => placeNode(i, 1));
    halo.color(0, rgbOf(params.selectColor, GOLD));
    halo.hide(0);
    fills.commit();
    rings.commit();
    checks.commit();
    halo.commit();
    const targetPoint = target ? mapPoint(stage, target.x, target.y) : null;
    const zoom = Math.max(1, num(params.zoom, 1.7));

    // ---- 信息面板：右侧，屏幕坐标（不跟地图缩放）
    const left = targetPoint !== null && panelOnLeft(stage, cameraAt(win.in.end + PAN, phases, stage, targetPoint, zoom), targetPoint);
    const pb = panelBlock(stage, num(params.panelScale, 1.25), left);
    const slideDir = left ? -1 : 1;
    const k = pb.k;
    const panelOn = target !== null && str(params.panel, 'on') !== 'off';
    const pgui = createGui(ctx, k);
    const panelX = pb.x(0);
    pgui.root.position.set(panelX, pb.y(0), 2);
    const pquads = pgui.quads(2, null, 0);
    pquads.rect(0, 0, 0, PANEL_W, PANEL_H);
    pquads.color(0, rgbOf(params.panelBorder, '#8A6A3A'));
    pquads.rect(1, PANEL_BORDER, PANEL_BORDER, PANEL_W - 2 * PANEL_BORDER, PANEL_H - 2 * PANEL_BORDER);
    pquads.color(1, '#1C1611', 0.94);
    pquads.commit();
    disposers.push(() => pquads.dispose());
    const ptexts: TextObject[] = [];
    // align 不给默认值：打包成 JS 后默认值 'left' 会被推成 string，复制出去的模板做 checkJs 时报错
    const ptext = (text: string, size: number, color: string, font: ReturnType<typeof fontOf>, gx: number, gy: number, align: 'left' | 'right' | 'center') => {
      if (!text.trim()) return null;
      const o = ctx.text.create({ text, size: size * k, color, align, font, maxWidth: (PANEL_W - 2 * PANEL_PAD) * k });
      pgui.putText(o, gx, gy, 0.2);
      ptexts.push(o);
      return o;
    };
    const titleFont = fontOf(params.titleFont);
    const bodyFont = fontOf(params.bodyFont);
    const grey = '#BDB3A0';
    ptext(target?.name ?? '', P_TITLE.size, '#FFFFFF', titleFont, PANEL_PAD, P_TITLE.y, 'left');
    const diff = (str(params.difficulty, 'adventure') in DIFFICULTY ? str(params.difficulty, 'adventure') : 'adventure') as Difficulty;
    const dinfo = DIFFICULTY[diff];
    const diamond = shapeTexture(THREE, 32, (x, y) => (Math.abs(x - 16) + Math.abs(y - 16) - 15) / Math.SQRT2);
    textures.push(diamond);
    const pips = pgui.quads(3, diamond, 0.2);
    disposers.push(() => pips.dispose());
    for (let i = 0; i < 3; i++) {
      pips.rect(i, PANEL_PAD + i * (P_DIFF.pip + 6), P_DIFF.y + 2, P_DIFF.pip, P_DIFF.pip);
      pips.color(i, dinfo.color, i < dinfo.pips ? 1 : 0.22);
    }
    pips.commit();
    ptext(str(params.difficultyText, ''), P_DIFF.size, dinfo.color, bodyFont, PANEL_PAD + 3 * (P_DIFF.pip + 6) + 8, P_DIFF.y, 'left');
    const rows: Array<[string, string]> = [
      [str(params.threatLabel, ''), str(params.threat, '')],
      [str(params.powerLabel, ''), String(Math.round(num(params.power, 15)))],
    ];
    rows.forEach(([label, value], i) => {
      const y = P_ROW.y + i * P_ROW.gap;
      ptext(label, P_ROW.size, grey, bodyFont, PANEL_PAD, y + 4, 'left');
      ptext(value, P_ROW.valueSize, '#FFFFFF', titleFont, PANEL_W - PANEL_PAD, y, 'right');
    });
    const sep = pgui.quads(3, null, 0.15);
    disposers.push(() => sep.dispose());
    [P_ROW.y - 18, P_ROW.y + P_ROW.gap - 14, P_REWARD.labelY - 22].forEach((y, i) => {
      sep.rect(i, PANEL_PAD, y, PANEL_W - 2 * PANEL_PAD, 2);
      sep.color(i, '#5B4630');
    });
    sep.commit();
    const rewardIds = linesOf(params.rewards, 4).map((s) => s.trim());
    ptext(rewardIds.length ? str(params.rewardsLabel, '') : '', P_REWARD.size, grey, bodyFont, PANEL_PAD, P_REWARD.labelY, 'left');
    const slots = pgui.quads(Math.max(1, rewardIds.length * 2), null, 0.2);
    disposers.push(() => slots.dispose());
    const icons: Array<{ obj: Object3D; base: number }> = [];
    for (const [i, id] of rewardIds.entries()) {
      const x = PANEL_PAD + i * (P_REWARD.slot + P_REWARD.gap);
      slots.rect(i * 2, x, P_REWARD.slotY, P_REWARD.slot, P_REWARD.slot);
      slots.color(i * 2, '#5B4630');
      slots.rect(i * 2 + 1, x + 3, P_REWARD.slotY + 3, P_REWARD.slot - 6, P_REWARD.slot - 6);
      slots.color(i * 2 + 1, '#2B231B');
      const item = await ctx.resources.item(id, { optional: true });
      if (item) {
        const obj = item.single({ view: 'gui' });
        const base = P_REWARD.icon * k;
        obj.scale.setScalar(base);
        pgui.put(obj, x + P_REWARD.slot / 2, P_REWARD.slotY + P_REWARD.slot / 2, 0.4);
        icons.push({ obj, base });
      }
    }
    slots.commit();
    if (!panelOn) pgui.root.visible = false;

    // ---- 退出时的白幕
    const whiteGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const whiteMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.flashColor, '#FFFFFF')), transparent: true, depthWrite: false });
    const white = new THREE.Mesh(whiteGeo, whiteMat);
    white.position.z = 5;
    ctx.scene.add(white);
    disposers.push(() => {
      whiteGeo.dispose();
      whiteMat.dispose();
    });

    // ---- 音效
    const gain = num(params.volume, 0.7);
    if (typeof params.panSound === 'string') ctx.audio.cue(params.panSound, win.in.start, { gain });
    if (target && typeof params.selectSound === 'string') ctx.audio.cue(params.selectSound, win.in.end + PAN, { gain });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        const la = layerAlpha(t, phases);
        const cam = cameraAt(t, phases, stage, targetPoint, zoom);
        mapGroup.scale.setScalar(cam.zoom);
        mapGroup.position.set(cam.x, cam.y, 0);
        mapMat.opacity = la.map;
        fills.setOpacity(la.map);
        rings.setOpacity(la.map);
        checks.setOpacity(la.map);
        for (const o of labels) o?.setOpacity(la.map);
        for (const o of marks) o?.setOpacity(la.map);
        whiteMat.opacity = la.white;

        if (ti >= 0) {
          const sel = selectAt(t, phases);
          placeNode(ti, sel.scale);
          const c = center(ti);
          const hs = NODE_D * 2.6 * sel.scale;
          if (sel.ring > 0) halo.rect(0, c.x - hs / 2, c.y - hs / 2, hs, hs);
          else halo.hide(0);
          halo.setOpacity(la.map * sel.ring * 0.85);
          fills.commit();
          rings.commit();
          checks.commit();
          halo.commit();
        } else halo.setOpacity(0);

        if (panelOn) {
          const p = panelAt(t, phases);
          const a = p.alpha * la.map;
          pgui.root.position.x = panelX + slideDir * (1 - p.slide) * PANEL_SLIDE * k;
          pquads.setOpacity(a);
          pips.setOpacity(a);
          sep.setOpacity(a);
          slots.setOpacity(a);
          for (const o of ptexts) o.setOpacity(a);
          for (const ic of icons) {
            ic.obj.visible = a > 0.02;
            ic.obj.scale.setScalar(ic.base * Math.min(1, a));
          }
        }
      },
      dispose() {
        for (const d of disposers) d();
        for (const tex of textures) tex.dispose();
      },
    };
  },
};

export default template;
