import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema,
  type ParamValues, type PlayerSkin, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/reserved-invitation/src/index';
import {
  COUNTS, CUES, FACE, MAIN, ROW_OFFSET, SEG, SLOT_X, disintegrate, faceScale,
  frontY, glintX, gridWidth, mainY, placement, radius, thumbBottom,
} from '../../packages/templates/reserved-invitation/src/layout';
import { headingY } from '../../packages/templates/reserved-invitation/src/lettering';
import { skinOf } from '../../packages/templates/reserved-invitation/src/portraits';

const path = new URL('../../packages/templates/reserved-invitation/manifest.json', import.meta.url);
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
const defs = manifest.params!;
const defaults = defaultParams(defs);
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
type Mesh = InstanceType<typeof THREE.Mesh>;
type Shader = InstanceType<typeof THREE.ShaderMaterial>;
type Uniforms = Record<string, { value: unknown }>;
const formats = [[1920, 1080], [1080, 1920], [1080, 1080]] as const;

function stage(width: number, height: number, fps: number) {
  return { width, height, aspect: width / height, fps, pixelScale: Math.min(width, height) / 1080 };
}

// 在 Node 中走真实 setup、场景树、变换和销毁路径。仅替代需要宿主资源或 GPU 的回调。
async function mount(changes: ParamValues = {}, view = stage(640, 360, 60), available = true) {
  const scene = new THREE.Scene();
  const params = sanitizeParams(defs, { ...defaults, ...changes });
  const cue = vi.fn();
  const post = { enabled: true };
  let closing: Uniforms = {};
  const register = vi.fn((_fragment: string, uniforms: Uniforms) => {
    closing = uniforms;
    return post;
  });
  const compose = () => ({
    object: new THREE.Group(), scene: new THREE.Scene(), setMatte: vi.fn(), dispose: vi.fn(),
  });
  const layers: ReturnType<typeof compose>[] = [];
  const entity = vi.fn(async (id: string, options: { skin: PlayerSkin; optional: boolean }) => {
    expect(id).toBe('minecraft:player_head');
    expect(options.optional).toBe(true);
    if (!available || options.skin && typeof options.skin === 'object' && options.skin.source === 'user') return null;
    return { object: new THREE.Group() };
  });
  const rasterize = vi.fn(({ text }: { text: string }) => ({
    width: 4, height: 3,
    data: text === '∅' ? new Uint8Array(12) : Uint8Array.of(0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0),
  }));
  const ctx = {
    THREE, scene, params, stage: view, text: { rasterize }, resources: { entity }, audio: { cue },
    post: register, ease: { from: (name: string) => (t: number) => name === 'linear' ? t : t * t },
    compositions: {
      create() {
        const layer = compose();
        layers.push(layer);
        return layer;
      },
    },
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const panel = scene.children[0] as Mesh;
  const header = scene.children.find(child => child.renderOrder === 3) as Mesh;
  const sheen = scene.children.find(child => child.renderOrder === 2) as Mesh;
  const controls: Uniforms = (panel.material as Shader).uniforms;
  const heading: Uniforms = (header.material as Shader).uniforms;
  const seats = layers[0]!.scene.children;
  const sample = (t: number) => {
    instance.update(t);
    return JSON.stringify({
      visible: scene.children.map(node => node.visible), post: post.enabled, closing,
      members: seats.map(node => [node.visible, node.position, node.scale]),
      main: controls.uMain, ticks: controls.uTicks, thumb: controls.uThumb, joined: controls.uJoined,
      letters: heading.uLetters, sheen: (sheen.material as Shader).uniforms.uGlint,
    });
  };
  return { instance, seats, scene, controls, layers, cue, entity, register, rasterize, sample, post, closing, sheen, heading };
}

describe('T-TPL-C171 预留席入队', () => {
  it('T-TPL-C171-1 名单卷动时第三队留空，主队第五席先空后弹入，头像和滑块各按原片运动', async () => {
    const app = await mount({ member: '加入者' });
    expect(COUNTS).toEqual([2, 3, 0, 5, 5, 2, 4, 5, 3]);
    expect(app.seats).toHaveLength(29);
    expect(app.entity).toHaveBeenCalledExactlyOnceWith('minecraft:player_head', { skin: null, optional: true });
    expect(app.layers[0]!.setMatte).toHaveBeenCalledWith(app.layers[1]);
    const guest = app.seats[25]!;
    app.sample(92 / 60);
    expect(guest.visible).toBe(false);
    expect(app.controls.uJoined!.value).toBe(false);
    app.sample(93 / 60);
    expect(guest.visible).toBe(true);
    expect(guest.scale.x / 2).toBeLessThan(1);
    app.sample(104 / 60);
    expect(guest.visible).toBe(true);
    expect(guest.position.x + 320).toBeCloseTo(405.9);
    expect(180 - guest.position.y - guest.scale.y / 4).toBeCloseTo(231.3);
    expect(guest.scale.x / 2).toBeCloseTo(6.34, 1);
    app.sample(113 / 60);
    expect(app.controls.uJoined!.value).toBe(true);
    expect(app.rasterize.mock.calls.some(([line]) => line.text === 'MAIN TEAM  加入者')).toBe(true);
    for (const [frame, observed] of [[20, 132.4], [40, 180], [60, 204.5], [80, 219], [100, 228], [140, 235]] as const) {
      const bottom = thumbBottom(frame);
      const centroid = (Math.max(115.7, bottom - 38.2) + bottom) / 2 - .5;
      expect(Math.abs(centroid - observed)).toBeLessThan(.6);
    }
    expect(mainY(24) + ROW_OFFSET[2]).toBeCloseTo(160.1);
    expect(mainY(60) + ROW_OFFSET[5]).toBeCloseTo(171.4);
    expect(mainY(104) - mainY(149)).toBeCloseTo(29.6);
    expect(faceScale(8, 0, 0)).toBeGreaterThan(faceScale(8, 0, 1));
    expect(faceScale(33, 3, 3)).toBeGreaterThan(faceScale(33, 3, 4));
    app.instance.dispose?.();
  });

  it('T-TPL-C171-2 过冲不遮邻席，扫光依次经过五格，退场先去色再收圆', async () => {
    const app = await mount();
    const guest = app.seats[25]!;
    app.sample(124 / 60);
    expect(guest.scale.x / 2).toBeCloseTo(42.57, 1);
    expect(guest.position.x - guest.scale.x / 4).toBeGreaterThan(app.seats[24]!.position.x + FACE / 2);
    expect(guest.position.x + guest.scale.x / 4 + 320).toBeLessThan(428);
    expect(app.sheen.visible).toBe(false);
    app.sample(140 / 60);
    expect(guest.scale.x / 2).toBeCloseTo(FACE);
    expect(app.sheen.visible).toBe(true);
    for (const [index, f] of [137, 139, 140, 142, 146].entries()) {
      expect(Math.abs(glintX(f) - SLOT_X[index]!)).toBeLessThan(14);
    }
    app.sample(178 / 60);
    expect(app.post.enabled).toBe(false);
    expect(app.sheen.visible).toBe(false);
    app.sample(179 / 60);
    expect(app.post.enabled).toBe(true);
    expect(disintegrate(191)).toBeCloseTo(.8125);
    expect(disintegrate(194)).toBe(1);
    expect(gridWidth(194)).toBe(38);
    app.sample(199 / 60);
    expect(app.closing.uGrid!.value).toMatchObject({ x: 50, y: 27 });
    expect(app.closing.uRadius!.value).toBe(169);
    expect(radius(204)).toBe(36);
    expect(radius(213)).toBe(0);
    expect(frontY(6)).toBeGreaterThan(frontY(18));
    app.sample(222 / 60);
    expect(app.scene.children.every(node => !node.visible)).toBe(true);
    app.instance.dispose?.();
  });

  it('T-TPL-C171-3 双语清单和两个出厂预设实际装载，铜色只修改主队边框和队名色', async () => {
    expect(manifest.id).toBe('allay.builtin.reserved-invitation');
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline!.segments.map(segment => segment.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(defs.length).toBeLessThanOrEqual(128);
    expect(defs.filter(def => def.type === 'skin')).toHaveLength(45);
    for (const def of defs) expect(def.label).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
    expect(manifest.presets).toHaveLength(2);
    for (const locale of ['en', 'zh-CN']) {
      const [standard, copper] = manifest.presets!.map(preset => applyPreset(defs, preset, { locale }));
      expect(standard).toMatchObject({ ...refDurations(SEG), team: 'MAIN TEAM', title: 'TEAMS', headline: 'EVENT', member: '' });
      expect(copper).toEqual({ ...standard, seal: '#A16C4E' });
      for (const params of [standard!, copper!]) {
        const app = await mount(params);
        const rims = app.controls.uRims!.value as { x: number; y: number; z: number }[];
        expect(rims[MAIN]).toMatchObject(params === copper ? { x: 161, y: 108, z: 78 } : { x: 107, y: 16, z: 237 });
        expect(app.instance.cutTime).toBeNull();
        expect(app.instance.duration).toBeCloseTo(222 / 60, 12);
        expect(Math.ceil(app.instance.duration * 60 - 1e-6) + 1).toBe(223);
        app.sample(121 / 60);
        expect(app.seats[25]!.visible).toBe(true);
        app.sample(app.instance.duration);
        expect(app.post.enabled).toBe(false);
        app.instance.dispose?.();
        for (const layer of app.layers) expect(layer.dispose).toHaveBeenCalledOnce();
      }
    }
  });

  it('T-TPL-C171-4 所有事件前后和完整 223 帧逆序可重取，音效只在 setup 声明', async () => {
    const app = await mount();
    expect(app.register).toHaveBeenCalledOnce();
    expect(app.cue).toHaveBeenCalledTimes(4);
    for (const [index, [f, sound, volume]] of CUES.entries()) {
      const [id, at, opts] = app.cue.mock.calls[index]!;
      expect(id).toBe(defaults[sound]);
      expect(at).toBeCloseTo(f / 60, 10);
      expect(opts).toEqual({ gain: defaults[volume] });
    }
    const before = app.rasterize.mock.calls.length;
    const frames = Array.from({ length: 223 }, (_, i) => app.sample(i / 60));
    for (let i = 222; i >= 0; i--) expect(app.sample(i / 60)).toBe(frames[i]);
    for (const event of [3, 5, 18, 93, 104, 113, 120, 133, 135, 138, 149, 178, 191, 194, 199, 213]) {
      for (const frame of [event - 1, event, event + 1]) {
        app.sample(3.27);
        expect(app.sample(frame / 60)).toBe(frames[frame]);
      }
    }
    expect(app.rasterize).toHaveBeenCalledTimes(before);
    expect(app.cue).toHaveBeenCalledTimes(4);
    app.instance.dispose?.();
  });

  it('T-TPL-C171-5 皮肤缺失、旧工程空值、空标题、长名字、静音和关闭扫光保持有效', async () => {
    const custom = { source: 'user', id: 'a'.repeat(64), model: 'slim' };
    expect(skinOf(custom)).toEqual(custom);
    expect(skinOf('')).toBeNull();
    expect(skinOf({ source: 'default', model: 'wide' })).toBeNull();
    const fallback = await mount({ skin: custom, row8skin1: { source: 'default', model: 'slim' } });
    expect(fallback.entity).toHaveBeenCalledWith('minecraft:player_head', { skin: custom, optional: true });
    expect(fallback.seats[25]).toBeInstanceOf(THREE.Group);
    fallback.instance.dispose?.();
    const app = await mount({
      skin: custom, count1: 0, count3: 5, title: '', headline: '∅', team: '长队名'.repeat(12),
      member: 'é'.repeat(18), team10: '', sound: null, joinSound: null, closeVolume: 0, shine: false,
    }, stage(1080, 1920, 24), false);
    expect(app.seats).toHaveLength(32);
    expect(app.seats.every(node => node instanceof THREE.Mesh)).toBe(true);
    expect(app.cue).not.toHaveBeenCalled();
    expect(app.controls.uWidths!.value).toEqual(expect.arrayContaining([0]));
    app.sample(.74 * app.instance.duration);
    const first = app.sample(.62 * app.instance.duration);
    app.sample(.18 * app.instance.duration);
    expect(app.sample(.62 * app.instance.duration)).toBe(first);
    expect(app.sheen.visible).toBe(false);
    expect(app.seats.some(node => node.visible)).toBe(true);
    app.instance.dispose?.();
  });

  it('T-TPL-C171-6 三画幅、九种停靠及 50 组时长，端点与整帧余量透明，分段可逆', async () => {
    for (let n = 0; n < 50; n++) {
      const fps = [24, 30, 60][n % 3]!;
      const [width, height] = formats[n % formats.length]!;
      const view = stage(width, height, fps);
      const value = (factor: number) => n === 0 ? 0 : n === 1 ? 1 : (n * factor % 53) / 53;
      const anchor = ['center', 'top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'][n % 9]!;
      const params = sanitizeParams(defs, {
        inDuration: .2 + 2.8 * value(31), hold: .2 + 11.8 * value(17), outDuration: .2 + 2.8 * value(7),
        scale: .5 + value(11), anchor, margin: Math.round(12 + 84 * value(43)),
      });
      const layout = placement({ stage: view, params });
      expect(Math.abs(layout.x) + 167 * layout.unit).toBeLessThanOrEqual(width / 2 + 1e-9);
      expect(Math.abs(layout.y) + 180 * layout.unit).toBeLessThanOrEqual(height / 2 + 1e-9);
      const win = overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
      const app = await mount(params, view);
      const duration = app.instance.duration;
      expect(duration).toBeCloseTo(win.duration);
      expect(duration).toBeLessThanOrEqual(30);
      for (const t of [0, .5 / fps, 1 / fps, duration - 1 / fps, duration - .5 / fps, duration]) {
        app.sample(t);
        expect(app.scene.children.every(node => !node.visible)).toBe(true);
      }
      const snap = app.sample(.74 * duration);
      app.sample(.18 * duration);
      expect(app.sample(.74 * duration)).toBe(snap);
      for (const [index, [frame]] of CUES.entries()) {
        const at = timeAtRef(frame, win, SEG);
        expect(refFrameAt(at, win, SEG)).toBeCloseTo(frame, 8);
        expect(app.cue.mock.calls[index]![1]).toBeCloseTo(at, 8);
      }
      app.instance.dispose?.();
    }
  });
  it('T-TPL-C171-7 标题沿实测基线上下摆动，扫光与队框共用横向中心', async () => {
    const app = await mount();
    const poses = app.heading.uLetters!.value as InstanceType<typeof THREE.Vector4>[];
    for (const [f, first, fourth] of [[170, 43.5, 43.5], [106, 47, 44], [64, 44, 46]] as const) {
      app.sample(f / 60);
      expect(poses[14]!.y).toBeCloseTo(first);
      expect(Math.abs(poses[17]!.y - fourth)).toBeLessThan(.6);
      expect(poses[15]!.y).toBeCloseTo(headingY(f, 1));
    }
    app.sample(140 / 60);
    expect(app.sheen.position.x + 320).toBeCloseTo(314.04);
    expect(180 - app.sheen.position.y).toBeCloseTo(mainY(140));
    const tex = app.heading.uGlyphs!.value as InstanceType<typeof THREE.DataTexture>;
    const bytes = tex.image.data;
    if (!(bytes instanceof Uint8Array)) throw new Error('标题缺少字面');
    const ink = (letter: number, x: number, y: number) => bytes[4 * ((64 + y) * tex.image.width + letter * 64 + x)];
    expect([ink(1, 53, 19), ink(1, 53, 32), ink(1, 53, 44)]).toEqual([0, 255, 0]);
    expect([ink(2, 32, 20), ink(2, 32, 37), ink(2, 32, 57)]).toEqual([0, 255, 0]);
    app.instance.dispose?.();
  });

  it('T-TPL-C171-8 圆窗按整帧收缩，快门内不切换网格或残留到末尾', async () => {
    const app = await mount();
    for (const [f, r] of [[198, 230.4], [201, 88.9], [202, 67.5], [205, 28.2], [208, 9.5]] as const) {
      for (const dt of [-.24, 0, .24]) {
        app.sample((f + dt) / 60);
        expect(app.closing.uRadius!.value).toBe(r);
      }
    }
    for (let f = 193; f <= 213; f++) expect(radius(f)).toBeLessThan(radius(f - 1));
    app.instance.dispose?.();
  });
});
