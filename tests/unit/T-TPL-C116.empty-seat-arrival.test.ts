import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { Compositor } from '../../packages/engine/src/compositor';
import { createEntityModel } from '../../packages/engine/src/entity';
import { SKULL_MODELS } from '../../packages/engine/src/entity-models';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { computeStage, createDefaultCamera } from '../../packages/engine/src/stage';
import { createText, GlyphSource } from '../../packages/engine/src/text';
import {
  applyPreset, TemplateManifestSchema, type Composition, type CompositionOptions, type EntityOptions,
  type ParamValues, type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/empty-seat-arrival/src/index';
import { board, CUES, holesAt, joining, rowOffset, SEG } from '../../packages/templates/empty-seat-arrival/src/layout';
import { aperture, bar, bg, dissolve, fallbackFace, frame, grip, pointer, track, vacant } from '../../packages/templates/empty-seat-arrival/src/stage';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/empty-seat-arrival/manifest.json', import.meta.url), 'utf8',
)));
const standard = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
const alternate = applyPreset(manifest.params!, manifest.presets![1]!, { locale: 'en' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
type Node = InstanceType<typeof THREE.Object3D>;

// 几何、相机、合成和文字排版用引擎实现。贴图、字形和渲染器只给内存替身，全程不创建 WebGL 上下文。
const glyphs = new GlyphSource([{ size: 1, glyph: cp => ({
  advance: cp === 32 ? 8 : 12, dx: 0, dy: -14, w: 10, h: 14, above: 14, below: 2, offset: 2,
  alpha: () => cp === 32 ? 0 : 255,
}) }]);

async function setup(params: ParamValues = standard, width = 640, height = 360, available = true, fps = 60) {
  const scene = new THREE.Scene();
  const stage = computeStage({ width, height, fps });
  const camera = createDefaultCamera(stage);
  const renderer = {
    getContext: () => ({ getParameter: () => 16384 }),
    setRenderTarget() {}, setClearColor() {}, clear() {}, render() {},
  };
  const compositor = new Compositor(renderer as never, { size: { width, height }, supersample: 2 }, stage, () => true);
  const views: Composition[] = [];
  const heads: { object: Node; skin: EntityOptions['skin'] }[] = [];
  const labels: { object: Node; options: TextOptions; opacity: number; width: number; height: number }[] = [];
  const items: { object: Node; id: string }[] = [];
  const cues: number[] = [];
  const texture = new THREE.DataTexture(new Uint8Array([255,255,255,255]), 1, 1);
  const owned: InstanceType<typeof THREE.Texture>[] = [texture];
  const win = overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
  const instance = await template.setup({
    THREE, scene, params, stage, camera,
    compositions: { create(options: CompositionOptions) {
      const view = compositor.api().create(options);
      views.push(view);
      return view;
    } },
    resources: {
      async entity(id: string, options: EntityOptions) {
        expect(id).toBe('minecraft:player_head');
        expect(options.optional).toBe(true);
        if (!available) return null;
        const model = createEntityModel(SKULL_MODELS[id]!, texture);
        heads.push({ object: model.object, skin: options.skin });
        return model;
      },
      async item(id: string) {
        if (!available) return null;
        return { single({ view }: { view: string }) {
          expect(view).toBe('gui');
          const object = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
          items.push({ id, object });
          return object;
        } };
      },
    },
    text: { create(options: TextOptions) {
      const line = createText(options, glyphs, message => { throw new Error(message); }, owned);
      const label = { object: line.object, options, opacity: 1, width: line.width, height: line.height };
      labels.push(label);
      return { ...line, setOpacity(a: number) { label.opacity = a; line.setOpacity(a); } };
    } },
    audio: { cue(_id: string, t: number) { cues.push(t); } },
  } as unknown as SetupContext);
  expect(views).toHaveLength(1);
  const view = views[0]!;
  function update(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    view.scene.updateMatrixWorld(true);
    compositor.render(scene, t);
  }
  const at = (f: number) => update(timeAtRef(f, win, SEG));
  function visible(object: Node): boolean {
    for (let node: Node | null = object; node?.visible; node = node.parent) {
      if (node === view.scene) return visible(view.object);
      if (node === scene) return true;
    }
    return false;
  }
  function layers(shader: string) {
    const result: { object: Node; material: InstanceType<typeof THREE.ShaderMaterial> }[] = [];
    for (const tree of [scene, view.scene]) tree.traverse(child => {
      if (child instanceof THREE.Mesh && child.material instanceof THREE.ShaderMaterial && child.material.fragmentShader === shader) {
        result.push({ object: child, material: child.material });
      }
    });
    return result;
  }
  // 先投影到合成平面，再由主相机换算到输出像素。Box3 取实际网格顶点，包含玩家的帽层。
  function bounds(node: Node) {
    const box = new THREE.Box3().setFromObject(node, true);
    let tree = node;
    while (tree.parent) tree = tree.parent;
    function project(p: InstanceType<typeof THREE.Vector3>) {
      if (tree === view.scene) {
        p.project(view.camera);
        p.set(p.x * view.width / 2, p.y * view.height / 2, 0).applyMatrix4(view.object.matrixWorld);
      }
      p.project(camera);
      return { x: (1 + p.x) * width / 2, y: (1 - p.y) * height / 2 };
    }
    const a = project(box.min), b = project(box.max);
    return { left: a.x, right: b.x, top: b.y, bottom: a.y, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      width: b.x - a.x, height: a.y - b.y };
  }
  function dispose() {
    instance.dispose?.();
    expect(compositor.count).toBe(0);
    compositor.dispose();
    for (const tex of owned) tex.dispose();
  }
  return { heads, labels, items, instance, cues, at, update, visible, layers, bounds, view, dispose };
}

it('T-TPL-C116-1 首尾均计帧，默认 415 帧和全部事件一一对时', async () => {
  expect(SEG).toEqual({ inStart: 1, inEnd: 48, outStart: 384, outEnd: 413 });
  expect(standard).toMatchObject({ ...refDurations(SEG), seats: 5, marker: true, team: 'TEAM MAIN', newName: '' });
  expect(alternate).toEqual({ ...standard, seats: 2 });
  const run = await setup();
  expect(run.instance.cutTime).toBeNull();
  const { duration } = run.instance;
  expect(duration).toBeCloseTo(414 / 60, 10);
  expect(frameCount(duration, 60)).toBe(415);
  expect(CUES).toEqual([24, 171, 309, 384]);
  expect(run.cues.map(t => Math.round(t * 60))).toEqual(CUES);
  const win = overlayWindows(60, Number(standard.inDuration), Number(standard.hold), Number(standard.outDuration));
  for (let i = 0; i <= 414; i++) expect(refFrameAt(frameTime(i, 60, duration), win, SEG)).toBeCloseTo(i, 8);
  const back = run.layers(bg)[0]!;
  for (const t of [0, duration]) for (const sample of subframeTimes(t, 8, 180, 60, duration)) {
    run.update(sample);
    expect(run.visible(back.object)).toBe(false);
  }
  run.at(9);
  expect(run.visible(run.layers(dissolve)[0]!.object)).toBe(true);
  expect(run.visible(run.layers(aperture)[0]!.object)).toBe(true);
  expect(board(9).open).toBeLessThan(.25);
  run.at(104);
  expect(run.visible(run.layers(dissolve)[0]!.object)).toBe(false);
  expect(run.visible(run.layers(aperture)[0]!.object)).toBe(false);
  expect(back.material.depthWrite).toBe(false);
  expect(run.layers(frame)[0]!.object.renderOrder).toBeLessThan(run.view.object.renderOrder);
  run.dispose();
});

it('T-TPL-C116-2 f104 五个立体头像约 80 像素，队名压在色条上，滑轨与指针在框外', async () => {
  const run = await setup();
  run.update(104 / 60);
  const { labels, heads, bounds, layers, visible, view } = run;
  const panel = bounds(view.object);
  expect(Math.abs(panel.left - 84)).toBeLessThan(1);
  expect(panel.top).toBeCloseTo(71);
  expect(panel.width).toBeCloseTo(460);
  expect(panel.height).toBeCloseTo(182);
  for (const [i, x] of [152,233,314,395,476].entries()) {
    const head = heads[i]!.object;
    const b = bounds(head);
    expect(visible(head)).toBe(true);
    expect(Math.abs(b.x - x)).toBeLessThan(2);
    expect(b.y).toBeCloseTo(149);
    expect(b.height).toBeGreaterThan(77);
    expect(b.height).toBeLessThan(84);
    expect(b.width).toBeGreaterThan(75);
    expect(b.top).toBeGreaterThan(panel.top);
    expect(b.bottom).toBeLessThan(192);
  }
  const title = bounds(labels[0]!.object);
  expect(labels[0]!.options.text).toBe('TEAM 1');
  expect(labels[0]!.options.size).toBeCloseTo(3.2 * view.width / 460);
  expect(labels[0]!.height * labels[0]!.object.scale.y).toBeCloseTo(25.6);
  expect(title.y).toBeCloseTo(201);
  expect(title.height).toBeGreaterThan(22);
  expect(title.bottom).toBeLessThan(panel.bottom);
  const stripe = bounds(layers(bar)[0]!.object);
  expect(stripe.width).toBeGreaterThan(395);
  expect(stripe.height).toBeGreaterThanOrEqual(20);
  expect(Math.abs(title.y - stripe.y)).toBeLessThan(3);
  const rail = bounds(layers(track)[0]!.object);
  expect(rail.top).toBeGreaterThan(panel.bottom);
  expect(rail.width).toBeGreaterThan(455);
  expect(rail.height).toBeGreaterThan(18);
  const knob = bounds(layers(grip)[0]!.object);
  expect(knob.x).toBeCloseTo(192);
  expect(knob.y).toBeCloseTo(297);
  expect(knob.width).toBeCloseTo(78);
  expect(knob.height).toBeCloseTo(10);
  const arrow = bounds(layers(pointer)[0]!.object);
  expect(arrow.height).toBeGreaterThan(30);
  expect(arrow.width).toBeGreaterThan(24);
  expect(arrow.top).toBeGreaterThan(290);
  expect(arrow.bottom).toBeLessThan(360);
  run.dispose();
});

it('T-TPL-C116-3 滚动连续，f207 上下排同时在窗边裁切，第三队名和色条可读', async () => {
  let previous = rowOffset(0, 0);
  let biggestStep = 0;
  for (let f = .25; f <= 414; f += .25) {
    const offset = rowOffset(f, 0);
    biggestStep = Math.max(biggestStep, Math.abs(offset - previous));
    expect(offset).toBeLessThanOrEqual(previous);
    expect(rowOffset(f, 5) - offset).toBeCloseTo(730);
    previous = offset;
  }
  expect(biggestStep).toBeLessThan(3.5);
  const run = await setup();
  const { bounds, view, labels, heads, layers, visible } = run;
  run.update(207 / 60);
  const panel = bounds(view.object);
  const third = bounds(heads[10]!.object), fourth = bounds(heads[15]!.object);
  expect(visible(heads[10]!.object)).toBe(true);
  expect(visible(heads[15]!.object)).toBe(true);
  expect(third.top).toBeLessThan(panel.top);
  expect(third.bottom - panel.top).toBeGreaterThan(60);
  expect(Math.abs(fourth.top - 204)).toBeLessThan(3);
  expect(fourth.bottom).toBeGreaterThan(panel.bottom);
  expect(panel.bottom - fourth.top).toBeGreaterThan(45);
  expect(labels.filter(l => visible(l.object)).map(l => l.options.text)).toEqual(['TEAM 3']);
  expect(bounds(labels[2]!.object).y).toBeCloseTo(148.5);
  expect(bounds(layers(bar)[2]!.object).y).toBeCloseTo(150.5);
  expect(bounds(layers(grip)[0]!.object).x).toBeCloseTo(275);
  for (const [r, f] of [104, 188, 202, 215, 228, 311].entries()) {
    run.at(f);
    const row = bounds(labels[r]!.object), crop = bounds(view.object);
    expect(visible(labels[r]!.object)).toBe(true);
    expect(row.top).toBeGreaterThan(crop.top);
    expect(row.bottom).toBeLessThan(crop.bottom);
  }
  run.dispose();
});

it.each([2, 3, 4, 5, 6, 7])('T-TPL-C116-4 六排实际各 %i 席，入队前后只替换末席，头像不重排', async seats => {
  const run = await setup({ ...(seats === 2 ? alternate : standard), seats });
  const { heads, labels, items, at, bounds, visible, view } = run;
  expect(heads).toHaveLength(6 * seats);
  expect(labels).toHaveLength(6);
  expect(items).toHaveLength(1);
  const marker = items[0]!.object;
  const team = heads.slice(-seats);
  const newcomer = team.at(-1)!.object;
  const strip = run.layers(bar)[5]!.material;
  at(301);
  const panel = bounds(view.object);
  const positions = team.map(({ object }) => (bounds(object).x - panel.x) / panel.width);
  const initial = bounds(marker);
  expect(initial.width).toBeGreaterThan(46);
  expect(initial.height).toBeGreaterThan(46);
  expect(initial.right).toBeLessThan(panel.right);
  expect(strip.uniforms.fill!.value).toBeCloseTo((seats - 1) / seats);
  for (const f of [301, 308, 309, 310, 311, 316, 321, 335, 342, 308, 335]) {
    at(f);
    const crop = bounds(view.object);
    const icon = bounds(marker);
    expect(visible(marker)).toBe(f < 315);
    expect(visible(newcomer)).toBe(f >= 309);
    expect(team.filter(h => visible(h.object))).toHaveLength(f < 309 ? seats - 1 : seats);
    expect(icon.width / crop.width).toBeCloseTo(initial.width / panel.width);
    for (const [i, { object }] of team.entries()) {
      const b = bounds(object);
      expect((b.x - crop.x) / crop.width).toBeCloseTo(positions[i]!, 6);
      expect(b.y).toBeCloseTo(icon.y);
      expect(b.left).toBeGreaterThan(crop.left);
      expect(b.right).toBeLessThan(crop.right);
      expect(b.top).toBeGreaterThan(crop.top);
      expect(b.bottom).toBeLessThan(crop.bottom);
      if (i < seats - 1 || f >= 335) {
        expect(b.height).toBeGreaterThan(60);
        if (i > 0) expect(b.left).toBeGreaterThan(bounds(team[i - 1]!.object).right);
      }
    }
    expect(bounds(newcomer).x).toBeCloseTo(icon.x);
    if (f === 342) expect(strip.uniforms.fill!.value).toBe(1);
  }
  run.dispose();
});

it('T-TPL-C116-5 f311 空席与新人同心，f321 过冲，f335 收稳，倒拖可复现', async () => {
  const run = await setup();
  const { items, heads, labels, bounds, visible, at } = run;
  const newcomer = heads.at(-1)!.object;
  const capture = (f: number) => {
    at(f);
    return [bounds(newcomer), bounds(items[0]!.object), visible(items[0]!.object), bounds(labels[5]!.object)];
  };
  const events = [308, 309, 310, 311, 321, 335];
  const snapshots = events.map(capture);
  at(311);
  const icon = bounds(items[0]!.object);
  expect(visible(items[0]!.object)).toBe(true);
  expect(Math.abs(icon.x - 495)).toBeLessThan(2);
  expect(Math.abs(icon.y - 148)).toBeLessThan(3);
  expect(icon.height).toBeGreaterThan(65);
  expect(icon.height).toBeLessThan(74);
  expect(bounds(newcomer).height).toBeGreaterThan(12);
  expect(bounds(newcomer).height).toBeLessThan(24);
  expect(Math.abs(bounds(labels[5]!.object).y - 211)).toBeLessThan(1);
  expect(Math.abs(bounds(run.layers(bar)[5]!.object).y - 214)).toBeLessThan(1);
  expect(bounds(run.layers(grip)[0]!.object).x).toBeCloseTo(390);
  expect(bounds(run.layers(grip)[0]!.object).y).toBeCloseTo(312);
  at(321);
  expect(bounds(newcomer).height).toBeGreaterThan(115);
  expect(visible(items[0]!.object)).toBe(false);
  at(335);
  expect(bounds(newcomer).height).toBeCloseTo(bounds(heads[25]!.object).height);
  expect(bounds(newcomer).height).toBeGreaterThan(86);
  expect(events.map(capture)).toEqual(snapshots);
  run.dispose();
});

it('T-TPL-C116-6 独立皮肤、各排队名和色条实际使用对应参数', async () => {
  const colors = ['#120304', '#240508', '#36070C', '#480910', '#5A0B14', '#6C0D18'];
  const params: ParamValues = { ...standard, seats: 7, titleFont: { family: 'embedded:sans', bold: true } };
  for (const [i, def] of manifest.params!.filter(p => p.type === 'skin').entries()) {
    params[def.key] = { source: 'user', id: (i + 1).toString(16).padStart(64, '0'), model: i % 2 ? 'slim' : 'wide' };
  }
  for (const [r, color] of colors.entries()) {
    params[r === 5 ? 'mainColor' : `color${r + 1}`] = color;
    params[r === 5 ? 'team' : `team${r + 1}`] = `Roster ${r + 1}`;
  }
  const run = await setup(params);
  const stripes = run.layers(bar);
  expect(stripes).toHaveLength(6);
  for (const [r, f] of [104, 188, 202, 215, 228, 335].entries()) {
    run.at(f);
    const label = run.labels[r]!;
    expect(label.options).toMatchObject({ text: `Roster ${r + 1}`, font: params.titleFont, color: colors[r] });
    expect(stripes[r]!.material.uniforms.tint!.value).toEqual(new THREE.Color(colors[r]!));
    expect(run.visible(stripes[r]!.object)).toBe(true);
    expect(Math.abs(run.bounds(stripes[r]!.object).y - run.bounds(label.object).y)).toBeLessThan(3);
    const row = run.heads.slice(r * 7, r * 7 + 7);
    for (const [i, head] of row.entries()) {
      const key = r < 5 ? `row${r + 1}skin${i + 1}` : i < 6 ? `skin${i + 1}` : 'newSkin';
      expect(head.skin).toEqual(params[key]);
      expect(run.visible(head.object)).toBe(true);
      expect(run.bounds(head.object).height).toBeGreaterThan(55);
      if (i > 0) expect(run.bounds(head.object).left).toBeGreaterThan(run.bounds(row[i - 1]!.object).right);
    }
  }
  run.dispose();
});

it('T-TPL-C116-7 竖屏长姓名使用独立字体，关闭指针和空席标记仍能入队，改时后提示音同步', async () => {
  const font = { family: 'embedded:uniform', italic: true, shadow: true };
  const newName = '新成员'.repeat(12);
  const run = await setup({ ...alternate, newName, font, marker: false, inDuration: .52, hold: 3.04, outDuration: .4 }, 360, 640, true, 30);
  const { items, labels, heads, cues, visible, bounds, at } = run;
  expect(items).toHaveLength(0);
  const win = overlayWindows(30, .52, 3.04, .4);
  expect(cues.map(t => Math.round(refFrameAt(t, win, SEG)))).toEqual(CUES);
  const name = labels.find(l => l.options.text === newName)!;
  const newcomer = heads.at(-1)!.object;
  const cursor = run.layers(pointer)[0]!.object;
  expect(name.options.font).toEqual(font);
  expect(name.options.size).toBeCloseTo(1.65 * run.view.width / 460);
  expect(name.object.scale.x * name.width).toBeCloseTo(76);
  for (const f of [104, 308, 309, 310, 321, 335, 308, 309]) {
    at(f);
    expect(visible(cursor)).toBe(false);
    expect(visible(name.object)).toBe(f >= 309);
    expect(visible(newcomer)).toBe(f >= 309);
    expect(name.opacity).toBeCloseTo(Math.min(1, joining(f)));
    if (f >= 309) {
      const text = bounds(name.object), face = bounds(newcomer), crop = bounds(run.view.object);
      expect(text.x).toBeCloseTo(face.x);
      expect(text.top).toBeGreaterThan(crop.top);
      expect(text.bottom).toBeLessThan(face.top);
      expect(crop.left).toBeGreaterThan(0);
      expect(crop.right).toBeLessThan(360);
    }
  }
  run.dispose();
});

it('T-TPL-C116-8 方屏自选空席物品随队框推近，纯空白姓名不占位', async () => {
  const vacancy = 'minecraft:emerald';
  const run = await setup({ ...standard, seats: 7, vacancy, newName: '   ' }, 480, 480);
  const { items, labels, visible, at, bounds } = run;
  expect(labels).toHaveLength(6);
  expect(items.map(item => item.id)).toEqual([vacancy]);
  const icon = items[0]!.object;
  const cursor = run.layers(pointer)[0]!.object;
  at(100);
  expect(visible(icon)).toBe(false);
  expect(visible(cursor)).toBe(true);
  for (const f of [265, 301, 308, 311]) {
    at(f);
    expect(visible(icon)).toBe(true);
    const b = bounds(icon), crop = bounds(run.view.object);
    expect(b.right).toBeLessThan(crop.right);
    expect(b.left).toBeGreaterThan(bounds(run.heads.at(-2)!.object).right);
    expect(b.top).toBeGreaterThan(crop.top);
    expect(b.bottom).toBeLessThan(crop.bottom);
    expect(b.height).toBeGreaterThan(35);
    expect(b.width / crop.width).toBeCloseTo(.096, 3);
  }
  run.dispose();
});

it('T-TPL-C116-9 没有皮肤和物品时保留完整的五席轮廓、空席与入席动画', async () => {
  const run = await setup(standard, 640, 360, false);
  const faces = run.layers(fallbackFace);
  const icon = run.layers(vacant)[0]!.object;
  expect(faces).toHaveLength(30);
  run.at(104);
  expect(run.bounds(faces[0]!.object).height).toBeGreaterThan(70);
  run.at(308);
  expect(run.visible(icon)).toBe(true);
  expect(faces.slice(-5).filter(face => run.visible(face.object))).toHaveLength(4);
  run.at(335);
  expect(run.visible(icon)).toBe(false);
  expect(faces.slice(-5).filter(face => run.visible(face.object))).toHaveLength(5);
  expect(run.bounds(faces.at(-1)!.object).height).toBeGreaterThan(80);
  run.dispose();
});

it('T-TPL-C116-10 共享皮肤解析把默认宽臂交给引擎，保留细臂和用户皮肤的来源', async () => {
  const slim = { source: 'default', model: 'slim' };
  const custom = { source: 'user', id: 'ab'.repeat(32), model: 'wide' };
  const run = await setup({ ...alternate, row1skin2: slim, skin1: custom, newSkin: slim });
  expect(run.heads[0]!.skin).toBeNull();
  expect(run.heads[1]!.skin).toEqual(slim);
  expect(run.heads.at(-2)!.skin).toEqual(custom);
  expect(run.heads.at(-1)!.skin).toEqual(slim);
  expect(Object.isFrozen(run.heads[1]!.skin)).toBe(true);
  expect(Object.isFrozen(run.heads.at(-2)!.skin)).toBe(true);
  run.dispose();
});

it('T-TPL-C116-11 整个滚动段每帧至少一个队名的正文完整落在队框内', async () => {
  const run = await setup();
  const bars = run.layers(bar);
  for (let f = 104; f <= 350; f++) {
    run.update(f / 60);
    const crop = run.bounds(run.view.object);
    const readable = run.labels.some((label, r) => {
      if (!run.visible(label.object) || !run.visible(bars[r]!.object)) return false;
      const text = run.bounds(label.object);
      // 文字网格外沿含透明留白，正文高度由排版行高和两层投影共同决定。
      const half = label.height * label.object.scale.y * crop.height / 182 / 2;
      return text.y - half >= crop.top && text.y + half <= crop.bottom &&
        text.left > crop.left && text.right < crop.right && half >= 12;
    });
    expect(readable, `f${f} 缺少完整队名`).toBe(true);
  }
  run.dispose();
});

it('T-TPL-C116-12 短姓名在新人过冲峰值也与头像、上框留有间距', async () => {
  const run = await setup({ ...standard, newName: 'Kai' });
  const name = run.labels.at(-1)!.object;
  for (const f of [309, 311, 316, 320, 321, 322, 335]) {
    run.at(f);
    const text = run.bounds(name);
    expect(run.visible(name)).toBe(true);
    expect(text.top).toBeGreaterThan(run.bounds(run.view.object).top);
    expect(text.bottom).toBeLessThan(run.bounds(run.heads.at(-1)!.object).top);
  }
  run.dispose();
});

it('T-TPL-C116-13 首个菱形在 f4 打开，f376 仍保留右侧，f382 已清空', async () => {
  expect([3, 4, 381, 382].map(f => board(f).visible)).toEqual([false, true, true, false]);
  expect(holesAt(4).radius).toBeLessThan(40);
  expect(holesAt(10)).toMatchObject({ radius: 3.91, spread: 16.75 });
  expect(board(10).rimHeight).toBe(197);
  // y20 这一行的孔心在入场时为 x40、120…，退场时改为 x60、140…。
  expect((320 + holesAt(10).originX) % 80).toBe(40);
  expect((320 + holesAt(376).originX) % 80).toBe(60);
  expect([375, 376, 377, 380, 381].map(f => holesAt(f).front)).toEqual([322, 374, 437, 682, 838]);
  const run = await setup();
  const wipe = run.layers(dissolve)[0]!;
  for (const f of [4, 10, 376, 381, 382, 376]) {
    run.at(f);
    expect(run.visible(wipe.object)).toBe(f !== 382);
    if (f === 376) expect(wipe.material.uniforms.holes!.value).toMatchObject({ z: 374, w: .07 });
  }
  run.at(311);
  expect(run.items[0]!.object.rotation.y).toBeCloseTo(Math.PI);
  run.dispose();
});
