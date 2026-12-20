import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import {
  applyPreset, sanitizeParams, TemplateManifestSchema,
  type AudioCueOptions, type ParamValues, type PlayerOptions, type PlayerPose, type PlayerSkin,
  type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/community-drive/src/index';
import { cardCenter, cursorPoint, layout, viewport } from '../../packages/templates/community-drive/src/layout';
import { cardAt, CARD_FRAMES, chatOffset, clock, cursorAt, funds, panelAt, profileReveal, streamAt } from '../../packages/templates/community-drive/src/motion';
import { flightAt, jumpAt, playerSkin } from '../../packages/templates/community-drive/src/players';
import { chatLine, clockLabel } from '../../packages/templates/community-drive/src/page';
import { dropAt, RAIN } from '../../packages/templates/community-drive/src/feed';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/community-drive/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const standard = applyPreset(defs, manifest.presets![0]!, { locale: 'en' });
const reached = applyPreset(defs, manifest.presets![1]!, { locale: 'en' });
const formats = [[1920, 1080], [1080, 1920], [1080, 1080]] as const;
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

type Scene = InstanceType<typeof THREE.Scene>;
type Group = InstanceType<typeof THREE.Group>;
type Uniforms = Record<string, { value: unknown }>;

// 只在内存里构造几何与句柄，驱动实际模板入口。这里验证矩阵、文案、裁切和声音调度，不模拟显卡像素。
async function setup(params: ParamValues, width: number, height: number, missing = false, fps = 60) {
  const scene = new THREE.Scene();
  const layers: { scene: Scene; object: Group; opacity: number }[] = [];
  const players: { skin: PlayerSkin; pose: PlayerPose; options: PlayerOptions }[] = [];
  const models: string[] = [];
  const blocks: string[] = [];
  const labels: { text: TextOptions['text']; group: Group; opacity: number; width: number; height: number }[] = [];
  const clips: { target: InstanceType<typeof THREE.Object3D>; enabled: boolean; rect: number[] }[] = [];
  const cues: { id: string; at: number; opts: AudioCueOptions }[] = [];
  const post = { enabled: true };
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  function model() {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry, material));
    return group;
  }
  const ctx = {
    THREE, scene, params, stage: { width, height, aspect: width / height, fps, pixelScale: 1 },
    random(key: string) {
      let seed = key.length + Number(params.seed);
      const next = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      return { next, range: (low: number, high: number) => low + next() * (high - low),
        int: (low: number, high: number) => low + Math.floor(next() * (high - low + 1)),
        pick: (values: readonly string[]) => values[Math.floor(values.length * next())] };
    },
    ease: { from: () => (t: number) => t },
    clip(target: InstanceType<typeof THREE.Object3D>) {
      const region = { target, enabled: true, rect: [0, 0, 0, 0], setRect(...values: number[]) { region.rect = values; } };
      clips.push(region);
      return region;
    },
    compositions: {
      create(options: { width: number; height: number }) {
        const layer = { ...options, object: new THREE.Group(), scene: new THREE.Scene(),
          opacity: 1, setOpacity(value: number) { layer.opacity = value; } };
        layers.push(layer);
        return layer;
      },
    },
    post(source: string, uniforms: Uniforms) {
      expect(source).toContain('vec4 post(vec2 uv)');
      expect(uniforms).toHaveProperty('modal');
      return post;
    },
    audio: { cue(id: string, at: number, opts: AudioCueOptions) { cues.push({ id, at, opts }); } },
    resources: {
      async texture(id: string, options: { optional: boolean }) {
        expect(options.optional).toBe(true);
        return missing || !id ? null : new THREE.Texture();
      },
      async player(skin: PlayerSkin, options: PlayerOptions & { optional: true }) {
        expect(options.optional).toBe(true);
        if (missing) return null;
        const actor = { skin, options, pose: options.pose ?? {} };
        players.push(actor);
        return { object: model(), setPose(value: PlayerPose) { actor.pose = value; } };
      },
      async block(id: string, options: { optional: boolean; shading: boolean }) {
        expect(options).toMatchObject({ optional: true, shading: true });
        if (missing) return null;
        blocks.push(id);
        return {
          instanced(count: number) {
            if (!(count > 0 && count < 5000)) throw Error('方块批次越界');
            return { object: new THREE.Group(), setMatrix() {}, setTint() {}, commit() {} };
          },
        };
      },
      async item(id: string, options: { optional: boolean }) {
        expect(options.optional).toBe(true);
        if (missing) return null;
        return {
          kind: id === 'minecraft:stone' ? 'block' : 'item',
          single(value: unknown) {
            expect(value).toMatchObject({ view: 'model' });
            models.push(id);
            return model();
          },
        };
      },
    },
    text: {
      create(options: TextOptions) {
        const text = typeof options.text === 'string' ? options.text : options.text.map(span => span.text).join('');
        const row = { text: options.text, group: new THREE.Group(), opacity: 1, width: text.length * 12, height: 26 };
        labels.push(row);
        return { object: row.group, width: row.width, height: row.height,
          setOpacity(a: number) { row.opacity = a; } };
      },
    },
    sprite: { create: () => ({ object: new THREE.Group(), setSize() {} }) },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  function take(t: number) {
    instance.update(t);
    const matrices: number[][] = [];
    for (const s of [scene, ...layers.map(l => l.scene)]) {
      s.updateMatrixWorld(true);
      s.traverse(node => matrices.push([Number(node.visible), ...node.matrixWorld.elements]));
    }
    const values = matrices.flat();
    expect(values.every(Number.isFinite)).toBe(true);
    for (const clip of clips) {
      if (clip.enabled && clip.rect.some(a => !Number.isFinite(a))) throw Error('非有限裁切框');
    }
    // 禁用裁切时，先前矩形不参与渲染。
    return {
      active: scene.children[0]!.visible, blur: post.enabled, values,
      opacity: layers.map(l => l.opacity), players: players.map(p => p.pose),
      labels: labels.map(line => line.opacity), clip: clips.map(c => c.enabled ? c.rect : null),
    };
  }
  return { take, instance, scene, models, blocks, labels, clips, cues, players };
}

it('T-TPL-C330-1 超额保留手填数，条宽只取目标以内；标准直播页不加进度条', () => {
  expect(funds(standard)).toMatchObject({ visible: false, fraction: .36, reached: false });
  expect(funds(reached)).toMatchObject({ visible: true, fraction: 1, label: '125 / 100 supplies', reached: true });
  expect(funds({ raised: 0, goal: 0, unit: '', showProgress: true })).toMatchObject({ goal: 1, fraction: 0, label: '0 / 1' });
  expect(funds({ raised: 99999, goal: -10 })).toMatchObject({ raised: 9999, goal: 1, fraction: 1 });
  expect(funds({ raised: NaN, goal: Infinity }).fraction).toBe(.36);
  expect(funds({ raised: 99, goal: 99 }).visible).toBe(true);
});

it('T-TPL-C330-2 离线场景只使用公开可选资源，缺素材时结构、裁切、静音和透明余量仍有效', async () => {
  for (const [width, height] of formats) {
    const params = { ...standard, clickSound: null, zoomSound: null, cardSound: null, sound: null,
      cover: 'file:missing', avatar: 'file:missing', reward1: '', chat: '观众：欢迎\nBlue: e\u0301',
      unit: '', detail2: '字'.repeat(80), event: 'T'.repeat(40) };
    const rig = await setup(params, width, height, true, 24);
    expect(rig.cues).toEqual([]);
    expect(rig.models).toEqual([]);
    expect(rig.labels.filter(row => row.text === '?')).toHaveLength(4);
    const { duration } = rig.instance;
    expect(rig.instance.cutTime).toBeNull();
    for (const t of [0, 1 / 24, duration - 1 / 24, duration]) expect(rig.take(t).active).toBe(false);
    const middle = rig.take(duration * .74);
    expect(middle).toMatchObject({ active: true, blur: true });
    rig.take(duration * .18);
    expect(rig.take(duration * .74)).toEqual(middle);
    rig.instance.dispose?.();
    expect(rig.scene.children).toHaveLength(0);
  }
  expect(chatLine('观众：e\u0301', 1).map(a => a.text)).toEqual(['观众：', 'e\u0301']);
  expect(chatLine('hello', 1)).toEqual([{ text: 'hello', color: '#ababab' }]);
  expect(chatLine('x'.repeat(71) + 'e\u0301z', 0)[0]!.text).toBe('x'.repeat(71) + 'e\u0301');
  expect(clockLabel(3600)).toBe('1:00:00');
  expect(playerSkin({ source: 'default', model: 'wide' })).toBeNull();
  expect(playerSkin({ source: 'user', model: 'slim', id: 'a'.repeat(64) })).toMatchObject({ source: 'user', model: 'slim' });
});

it('T-TPL-C330-3 两预设均经 SDK 清洗，资源齐备时核对模型和声音，不在 update 重发', async () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(defs, p, { locale }));
    expect(b).toEqual({ ...a, raised: 125 });
    expect(b).toMatchObject({ goal: 100 });
    expect(sanitizeParams(defs, b!, { locale })).toEqual(b);
  }
  expect(manifest.params!.every(p => typeof p.label === 'object' && p.label.en && p.label['zh-CN'])).toBe(true);
  for (const params of [standard, reached]) {
    const rig = await setup(params, 1920, 1080);
    expect(rig.instance.duration).toBeCloseTo(348 / 60, 10);
    expect(rig.players).toHaveLength(5);
    expect(rig.players.every(p => p.skin === null)).toBe(true);
    expect(rig.players.filter(p => p.options.armor?.chest === 'elytra')).toHaveLength(4);
    expect(rig.models).toEqual(expect.arrayContaining(['minecraft:crossbow', 'minecraft:totem_of_undying', 'minecraft:golden_apple']));
    expect(rig.blocks).toEqual(expect.arrayContaining(['minecraft:cherry_log', 'minecraft:grass_block']));
    expect(rig.labels.some(row => row.text === '125 / 100 supplies')).toBe(params.raised === 125);
    const audio = rig.cues.map(cue => Math.round(cue.at * 60)).sort((a, b) => a - b);
    expect(audio).toEqual(params.raised === 125 ? [58, 140, 163, 170, 177, 184, 209, 240, 331]
      : [58, 140, 163, 170, 177, 184, 208, 209, 331]);
    const first = rig.take(245 / 60);
    for (const f of [331, 0, 148, 108, 346, 163, 295]) rig.take(f / 60);
    expect(rig.take(245 / 60)).toEqual(first);
    expect(rig.take(rig.instance.duration).active).toBe(false);
    expect(rig.cues).toHaveLength(audio.length);
    rig.instance.dispose?.();
  }
  const cover = await setup({ ...standard, cover: 'file:mock', useHeart: false, item4: 'minecraft:stone' }, 1080, 1080);
  expect(cover.players).toHaveLength(0);
  expect(cover.models).toContain('minecraft:stone');
  expect(cover.take(3.6).active).toBe(true);
  cover.instance.dispose?.();
});

it('T-TPL-C330-4 逐帧对齐 349 帧，检查每个切点前后和反向回取', () => {
  const timeline = clock(standard, 60);
  const events = [58, 142, 148, 149, ...CARD_FRAMES, 209, 235, 239, 266, 282, 296, 321, 331];
  const times = events.flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => {
    const moment = timeline.sample(f / 60);
    return [moment, streamAt(moment.f), panelAt(moment.f), cursorAt(moment.f), jumpAt(moment.f),
      ...CARD_FRAMES.map((start, i) => cardAt(moment.f, start, i === 0))];
  };
  const frames = times.map(sample);
  expect([...times].reverse().map(sample).reverse()).toEqual(frames);
  for (let f = 0; f <= 348; f++) {
    expect(timeline.sample(f / 60)).toEqual({ f, visible: f > 1 && f < 347 });
    expect(dropAt(f, 32, .4)).toBeGreaterThanOrEqual(RAIN.yStart);
    expect(dropAt(f, 32, .4)).toBeLessThan(RAIN.yStart + RAIN.extent);
  }
  expect([141, 142, 234, 235].map(f => streamAt(f).scene)).toEqual(['flight', 'arena', 'arena', 'podium']);
  expect([147, 148, 149].map(f => panelAt(f).opacity)).toEqual([0, .38, 1]);
  expect([149, 157, 175].map(f => panelAt(f).gray)).toEqual([244, 105, 9]);
  expect(panelAt(296).opacity).toBe(0);
  for (const start of CARD_FRAMES) {
    expect(cardAt(start - 1, start, false).visible).toBe(false);
    expect(cardAt(start, start, false)).toMatchObject({ visible: true, height: 42 });
    expect(cardAt(start + 1, start, false).height).toBeGreaterThan(42);
  }
  expect(cardAt(208, 163, true).press).toBe(1);
  expect(cardAt(209, 163, true).press).toBeLessThan(1);
  expect(cardAt(236, 163, true).height).toBeCloseTo(102.2, 0);
  expect(cardAt(240, 163, true).green).toBe(1);
  expect(cardAt(245, 163, true).green).toBeGreaterThan(.8);
  expect(cardAt(266, 163, true)).toMatchObject({ green: 0, press: 1, detail: 1 });
  expect(cursorAt(190)).toMatchObject({ x: 384, y: 217 });
  expect([117, 143].map(f => chatOffset(f))).toEqual([270, 247]);
  expect(chatOffset(307) + 11 * 23).toBe(247);
});

it('T-TPL-C330-5 三画幅四张卡不越框，指针按不同锚点落在选中的卡上', () => {
  for (const [width, height] of formats) {
    for (const anchor of ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right']) {
      for (const scale of [.5, 1, 1.5]) {
        const l = layout(width, height, { ...standard, scale, anchor, margin: 12 });
        const { modal } = l;
        expect(l.chat.bottom - l.chat.top).toBeGreaterThan(42);
        expect(viewport(l, 1, false).height).toBeGreaterThanOrEqual(l.h - .001);
        for (const f of [148, 168, 209, 236, 245, 266]) {
          const top = panelAt(f).top;
          const y = modal.y + (top + 108.65 - 180) * modal.scale;
          expect(y - modal.height * modal.scale / 2).toBeGreaterThan(0);
          expect(y + modal.height * modal.scale / 2).toBeLessThan(l.h);
          if (f < 209) continue;
          CARD_FRAMES.forEach((start, i) => {
            const slot = cardCenter(l.wide, i);
            const state = cardAt(f, start, true);
            const localY = slot.y + state.centerY - modal.height / 2;
            expect(Math.abs(slot.x) + state.width / 2).toBeLessThan(modal.width / 2);
            expect(Math.abs(localY) + state.height / 2).toBeLessThan(modal.height / 2);
            const pointer = cursorPoint(l, cursorAt(f), i, y, top, t => t);
            expect(Math.abs((pointer.x - modal.x) / modal.scale - slot.x)).toBeLessThan(state.width / 2);
            expect(Math.abs((pointer.y - y) / modal.scale - localY)).toBeLessThan(state.height / 2);
          });
        }
      }
    }
  }
  const l = layout(1920, 1080, standard);
  for (const [f, right] of [[38, 634], [58, 504], [70, 413], [116, 391.5], [327, 459], [341, 616]] as const) {
    const bounds = viewport(l, streamAt(f).full, f > 282);
    expect(bounds.x + bounds.width).toBeCloseTo(right, 5);
  }
});

it('T-TPL-C330-6 50 组变速在 24/30/60 fps 保持时间映射、端点和全部卡片读帧', () => {
  for (let i = 0; i < 50; i++) {
    const time = clock({ inDuration: .2 + (i % 8) * .4, hold: .2 + (i * 17 % 50) * .24,
      outDuration: .2 + (i * 5 % 8) * .4 }, [24, 30, 60][i % 3]!);
    expect(time.duration).toBeLessThanOrEqual(30);
    expect(time.sample(0).visible).toBe(false);
    expect(time.sample(time.duration).visible).toBe(false);
    for (const frame of [58, 148, ...CARD_FRAMES, 240, 282, 297, 307, 313, 331]) {
      expect(time.sample(time.time(frame))).toEqual({ f: frame, visible: true });
    }
  }
  expect(clock({ inDuration: 3, hold: 12, outDuration: 3 }, 60).duration).toBe(18);
});

it('T-TPL-C330-7 三画幅的聊天裁切框随整页推近，弹窗退去后末行在框内完整可读', async () => {
  for (const [width, height] of formats) {
    const rig = await setup(standard, width, height, true);
    const rows = rig.labels.filter(row => typeof row.text !== 'string');
    expect(rows).toHaveLength(12);
    const last = rows[11]!;
    expect(last.text).toEqual(chatLine('quietleaf: WE DID IT!', 11));
    const clip = rig.clips.find(c => c.target.getObjectById(last.group.id));
    if (!clip) throw Error('聊天正文没有绑定裁切框');
    expect(rig.labels.filter(row => clip.target.getObjectById(row.group.id))).toEqual(rows);
    const l = layout(width, height, standard);
    const { chat, unit } = l;
    const readable = Array.from({ length: 17 }, (_, i) => 297 + i);
    for (const f of [117, 134, 143, 282, ...readable, 327, 346, 297]) {
      const frame = rig.take(f / 60);
      const { page } = viewport(l, streamAt(f).full, f > 282);
      const scale = page.scale * unit;
      const left = page.x * unit + chat.x * scale - width / 2;
      const top = height / 2 - page.y * unit - chat.top * scale;
      const w = chat.width * scale;
      const h = (chat.bottom - chat.top) * scale;
      expect(clip.enabled).toBe(true);
      [left + w / 2, top - h / 2, w, h].forEach((value, i) => expect(clip.rect[i]).toBeCloseTo(value, 6));
      if (f === 134) {
        // 第二行中心已进入，字框仍跨下沿，超出的部分由正文裁切框截断。
        const second = rows[1]!;
        const y = second.group.getWorldPosition(new THREE.Vector3()).y;
        const sy = second.group.getWorldScale(new THREE.Vector3()).y;
        expect(second.opacity).toBeGreaterThan(0);
        expect(second.opacity).toBeLessThan(1);
        expect(y).toBeGreaterThan(top - h);
        expect(y - second.height * sy / 2).toBeLessThan(top - h);
      }
      if (f <= 143) {
        expect(last.opacity).toBe(0);
        expect(last.group.parent!.visible).toBe(false);
        continue;
      }
      expect(last.opacity).toBe(1);
      expect(last.group.parent!.visible).toBe(true);
      const pos = last.group.getWorldPosition(new THREE.Vector3());
      const size = last.group.getWorldScale(new THREE.Vector3());
      expect(pos.x).toBeCloseTo(left, 6);
      expect(last.width * size.x).toBeLessThanOrEqual(w + 1e-6);
      expect(pos.y + last.height * size.y / 2).toBeLessThan(top);
      expect(pos.y - last.height * size.y / 2).toBeGreaterThan(top - h);
      if (f >= 297 && f <= 313) {
        expect(frame).toMatchObject({ active: true, blur: false });
        expect(left).toBeGreaterThan(-width / 2);
        expect(left + w).toBeLessThan(width / 2);
        expect(top).toBeLessThan(height / 2);
        expect(top - h).toBeGreaterThan(-height / 2);
      }
    }
    rig.instance.dispose?.();
  }
});

it('T-TPL-C330-8 变速后仍有实际输出帧能读到末行，短列表不滚空，空行不占十二行名额', async () => {
  for (const [fps, inDuration, hold, outDuration, count] of [
    [24, .2, .2, .2, 12], [30, 3, 12, 3, 12], [60, .7, 4, .3, 12], [24, 3, .2, .2, 1], [30, .2, 12, 1, 3],
  ] as const) {
    const messages = Array.from({ length: count }, (_, i) => `观众：第${i + 1}行`);
    if (count === 12) messages.push('多余行');
    const params = { ...standard, inDuration, hold, outDuration, chat: messages.join('\r\n  \r\n') };
    const time = clock(params, fps);
    const rig = await setup(params, 1080, 1080, true, fps);
    const rows = rig.labels.filter(row => typeof row.text !== 'string');
    expect(rows).toHaveLength(count);
    const last = rows[count - 1]!;
    expect(last.text).toEqual(chatLine(`观众：第${count}行`, count - 1));
    const t = Math.round(time.time(305) * fps) / fps;
    const f = time.sample(t).f;
    expect(f).toBeGreaterThanOrEqual(297);
    expect(f).toBeLessThanOrEqual(314);
    const read = rig.take(t);
    expect(read).toMatchObject({ active: true, blur: false });
    expect(last.opacity).toBe(1);
    expect(last.group.parent!.visible).toBe(true);
    expect(rig.take(time.duration).active).toBe(false);
    rig.take(time.time(110));
    expect(rig.take(t)).toEqual(read);
    rig.instance.dispose?.();
  }
});

it('T-TPL-C330-9 首帧曝光、按压反馈和频道揭示按实拍对齐，台面推近保持足底位置', () => {
  for (const start of CARD_FRAMES) {
    expect(cardAt(start - .51, start, false).visible).toBe(false);
    for (const dt of [-.49, -.125, 0]) {
      expect(cardAt(start + dt, start, false)).toMatchObject({ visible: true, width: 29, height: 42 });
    }
  }
  expect(cardAt(229, 163, true).green).toBeCloseTo(.76, 6);
  expect(cardAt(252, 163, true).green).toBeCloseTo(.74, 6);
  expect(cardAt(229, 163, false).green).toBe(0);
  expect(profileReveal(116).clock * 39.5).toBeCloseTo(22.91, 5);
  expect(profileReveal(139).clock * 39.5).toBeCloseTo(31.205, 5);
  expect(profileReveal(126).title * 163).toBeCloseTo(154.85, 5);
  expect(profileReveal(153)).toEqual({ clock: 1, title: 1, viewers: 1 });
  expect(flightAt(42).spread).toBeCloseTo(.23, 6);
  expect(jumpAt(346)).toMatchObject({ x: 386, feet: 354, size: 139 });
});
