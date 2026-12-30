// 在无 GPU 的测试 Worker 里检查四个模板的实际场景和取样时刻。像素由桌面端的 T-K3-26 覆盖。
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { createRng } from '../../packages/engine/src/random';
import { ease } from '../../packages/engine/src/ease';
import { applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext } from '../../packages/template-sdk/src';
import { videoPlane } from '../../packages/templates/_lib/src/channel-image';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import frame from '../../packages/templates/facecam-frame/src/index';
import { frameLayout, IN } from '../../packages/templates/facecam-frame/src/layout';
import scroll from '../../packages/templates/illustrated-scroll/src/index';
import route from '../../packages/templates/map-route/src/index';
import menu from '../../packages/templates/title-panorama/src/index';
import { randomParamSets } from '../engine/random-params';
import { THREE } from './helpers/anim-runtime';

const modules = { 'facecam-frame': frame, 'illustrated-scroll': scroll, 'map-route': route, 'title-panorama': menu };
type Name = keyof typeof modules;
const names = Object.keys(modules) as Name[];
const clip = { id: 'd'.repeat(64), loop: true, offset: 0.75, speed: -1 };
const manifestOf = (name: Name) => TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL(`../../packages/templates/${name}/manifest.json`, import.meta.url), 'utf8')));

it.each(names)('T-K3-22 %s 双语、原预设与旧工程默认值兼容，视频参数不改变 T-TPL-4 的随机序列', (name) => {
  const manifest = manifestOf(name);
  const defs = manifest.params!;
  const legacy = defs.filter((d) => d.key !== 'video');
  expect(defs.find((d) => d.key === 'video')).toMatchObject({
    type: 'video', default: null,
    label: { 'zh-CN': expect.any(String), en: expect.any(String) },
    hint: { 'zh-CN': expect.any(String), en: expect.any(String) },
  });
  expect(manifest.tags).toEqual(expect.arrayContaining(['video', '视频']));
  for (const locale of ['zh-CN', 'en']) {
    const old = defaultParams(legacy, { locale });
    expect(defaultParams(defs, { locale })).toEqual({ ...old, video: null });
    expect(sanitizeParams(defs, old, { locale })).toEqual({ ...old, video: null });
    for (const preset of manifest.presets ?? []) {
      expect(applyPreset(defs, preset, { locale })).toEqual({ ...applyPreset(legacy, preset, { locale }), video: null });
    }
  }
  const random = randomParamSets(legacy, 16, 20261113);
  expect(randomParamSets(defs, 16, 20261113)).toEqual(random.map((p) => ({ ...p, video: null })));
  expect(sanitizeParams(defs, { video: clip }).video).toEqual(clip);
  expect(sanitizeParams(defs, { video: { ...clip, id: 'bad' } }).video).toBeNull();
});

async function setup(name: Name, params: ParamValues, available = true, width = 1920, height = 1080) {
  const scene = new THREE.Scene();
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const fallback = new THREE.DataTexture(new Uint8Array(8), 2, 1);
  const sample = vi.fn<(t: number) => void>();
  const open = vi.fn(async () => available ? { texture, sample, aspect: 2 } : null);
  const requests: string[] = [];
  const cues: unknown[][] = [];
  const ctx = {
    THREE, scene, params, stage: { width, height, fps: 60, aspect: width / height, pixelScale: 1 },
    resources: {
      video: open,
      texture: async (id: string) => {
        requests.push(id);
        return id === 'fixture:picture' || /panorama_[0-5]$/.test(id) ? fallback : null;
      },
      block: async () => null,
    },
    text: {
      create: ({ text }: { text: string }) => {
        const object = new THREE.Object3D();
        object.name = text;
        return { object, width: 64, height: 16, setOpacity: (opacity: number) => { object.visible = opacity > 0; } };
      },
      rasterize: () => ({ width: 1, height: 1, data: new Uint8Array([1]) }),
    },
    audio: { cue: (...args: unknown[]) => { cues.push(args); } },
    random: (key: string) => createRng(1, key), ease,
  } as unknown as SetupContext;
  const instance = await modules[name].setup(ctx);
  const state = (t: number) => {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const objects: unknown[] = [];
    scene.traverse((object) => {
      const mesh = object instanceof THREE.Mesh ? object : null;
      const material = mesh?.material;
      objects.push({
        name: object.name, kind: object.type, visible: object.visible, order: object.renderOrder, matrix: [...object.matrixWorld.elements],
        instances: object instanceof THREE.InstancedMesh ? Array.from(object.instanceMatrix.array) : null,
        opacity: material instanceof THREE.Material ? material.opacity : null,
        map: material instanceof THREE.MeshBasicMaterial && material.map === fallback,
        photo: material instanceof THREE.ShaderMaterial && material.uniforms.photo?.value === fallback,
      });
    });
    return objects;
  };
  const meshes: InstanceType<typeof THREE.Mesh>[] = [];
  scene.traverse((object) => { if (object instanceof THREE.Mesh) meshes.push(object); });
  const dispose = () => {
    instance.dispose?.();
    texture.dispose();
    fallback.dispose();
  };
  return { instance, state, open, requests, sample, texture, meshes, cues, dispose };
}

it.each(names)('T-K3-23 %s 无视频时不请求帧，缺失时与原工程的场景、时长、声音、贴图请求一致', async (name) => {
  const defs = manifestOf(name).params!;
  const old = defaultParams(defs.filter((p) => p.type !== 'video'));
  if (name === 'map-route' || name === 'illustrated-scroll') old.image = 'fixture:picture';
  const original = await setup(name, old);
  const empty = await setup(name, { ...old, video: null });
  const missing = await setup(name, { ...old, video: clip }, false);
  try {
    expect(original.open).not.toHaveBeenCalled();
    expect(empty.open).not.toHaveBeenCalled();
    expect(missing.open).toHaveBeenCalledExactlyOnceWith(clip);
    for (const result of [empty, missing]) {
      expect(result.instance.duration).toBe(original.instance.duration);
      expect(result.instance.cutTime).toBeNull();
      expect(result.cues).toEqual(original.cues);
      expect(result.requests).toEqual(original.requests);
      for (const t of [0, 0.34, 2.25, original.instance.duration]) expect(result.state(t)).toEqual(original.state(t));
    }
  } finally {
    for (const result of [original, empty, missing]) result.dispose();
  }
});

it.each(names)('T-K3-24 %s 使用视频纹理，按局部时刻乱序取帧，首末留白，保留界面前景', async (name) => {
  const params = defaultParams(manifestOf(name).params!);
  if (name === 'map-route' || name === 'illustrated-scroll') params.image = 'fixture:picture';
  const result = await setup(name, { ...params, video: clip });
  const { meshes, texture, instance, state, sample } = result;
  try {
    expect(result.open).toHaveBeenCalledExactlyOnceWith(clip);
    expect(result.requests).not.toContain('fixture:picture');
    expect(instance.cutTime).toBeNull();
    expect(instance.duration).toBeCloseTo(Number(params.inDuration) + Number(params.hold) + Number(params.outDuration));
    for (const t of [0, 0.49 / 60, instance.duration - 0.49 / 60, instance.duration]) state(t);
    if (name === 'illustrated-scroll') state(12 / 60);
    expect(sample).not.toHaveBeenCalled();
    const during = state(2.25);
    state(1.75);
    expect(state(2.25)).toEqual(during);
    const win = overlayWindows(60, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
    const start = name === 'facecam-frame' ? win.in.start + (win.in.end - win.in.start) * IN.plate[0] : 0;
    expect(sample.mock.calls.map(([t]) => t)).toEqual([2.25 - start, 1.75 - start, 2.25 - start]);
    if (name === 'illustrated-scroll') {
      const shader = meshes[0]?.material;
      expect(shader).toBeInstanceOf(THREE.ShaderMaterial);
      if (!(shader instanceof THREE.ShaderMaterial)) throw new Error('missing paper');
      expect(shader.uniforms.photo?.value).toBe(texture);
      expect(shader.uniforms.cropUv?.value).toEqual([(1 - 96 / 181) / 2, 0, (1 + 96 / 181) / 2, 1]);
      expect(shader.uniforms.letters?.value).toBeInstanceOf(THREE.DataTexture);
      return;
    }
    const panel = meshes.find((mesh) => mesh.material instanceof THREE.MeshBasicMaterial && mesh.material.map === texture);
    if (!panel) throw new Error('missing video panel');
    expect(panel.visible).toBe(true);
    const uv = panel.geometry.getAttribute('uv');
    expect(uv.getY(0)).toBe(1);
    expect(uv.getY(3)).toBe(0);
    if (name === 'map-route') {
      expect([uv.getX(0), uv.getX(3)]).toEqual([0.25, 0.75]);
      expect(panel.renderOrder).toBe(1);
      expect(meshes.filter((m) => m.renderOrder > panel.renderOrder).length).toBeGreaterThanOrEqual(3);
    } else if (name === 'title-panorama') {
      expect(result.requests.some((id) => id.includes('panorama_'))).toBe(false);
      expect(panel.renderOrder).toBe(-2);
      expect(meshes.some((m) => m.renderOrder > panel.renderOrder)).toBe(true);
    } else {
      expect(meshes.some((m) => m instanceof THREE.InstancedMesh)).toBe(true);
      state(start - 0.01);
      expect(panel.visible).toBe(false);
      state(start + 0.01);
      expect(sample.mock.calls.at(-1)?.[0]).toBeCloseTo(0.01);
    }
  } finally { result.dispose(); }
});

it('T-K3-25 竖屏显示器无名牌也能播放，底座预留一格，多个平面独立裁切且不释放公用纹理', async () => {
  const params = { ...defaultParams(manifestOf('facecam-frame').params!), video: clip, name: '', width: 9, height: 16, blockSize: 120, margin: 100, position: 'bottomRight' };
  const result = await setup('facecam-frame', params, true, 1080, 1920);
  try {
    result.state(2);
    const box = frameLayout(1080, 1920, 9, 17, 120, 0, 'bottomRight', 100);
    const panel = result.meshes.find((m) => m.material instanceof THREE.MeshBasicMaterial && m.material.map === result.texture)!;
    const bounds = new THREE.Box3().setFromObject(panel);
    expect(bounds.min.y).toBeCloseTo(box.plateY + 2 * box.block, 3);
    expect(bounds.max.x).toBeCloseTo(box.left + box.width - box.block, 3);
    expect(result.sample).toHaveBeenCalledOnce();
    const released = vi.fn();
    result.texture.addEventListener('dispose', released);
    const other = videoPlane({ THREE } as SetupContext, { texture: result.texture, aspect: 0.5, sample: result.sample }, 160, 80);
    const uv = other.object.geometry.getAttribute('uv');
    expect([uv.getY(0), uv.getY(3)]).toEqual([0.625, 0.375]);
    expect(panel.geometry.getAttribute('uv').getY(0)).toBe(1);
    other.dispose();
    expect(released).not.toHaveBeenCalled();
  } finally { result.dispose(); }
});
