import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import {
  applyPreset, TemplateManifestSchema,
  type AudioCueOptions, type ParamValues, type PlayerPose, type PlayerSkin, type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/empty-podium/src/index';
import { createShot, EVENTS, RAD, SEGMENTS } from '../../packages/templates/empty-podium/src/motion';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/empty-podium/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const presets = manifest.presets!;
const standard = applyPreset(defs, presets[0]!, { locale: 'en' });
const final = applyPreset(defs, presets[1]!, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
type Group = InstanceType<typeof THREE.Group>;
type Uniforms = Record<string, { value: unknown }>;

// 只替换资源入口。使用真实三维矩阵验证透视、肩关节和握把，不需要显卡或任何皮肤文件。
async function setup(params: ParamValues, width = 1920, height = 1080, fps = 60, missing: string[] = []) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const post = { enabled: true };
  let uniforms: Uniforms = {};
  const players: { skin: PlayerSkin; object: Group; pose: PlayerPose }[] = [];
  const items: { id: string; object: Group }[] = [];
  const original = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const geometry = new THREE.PlaneGeometry(1, 1);
  const labels: { text: TextOptions['text']; object: Group; opacity: number }[] = [];
  const cues: { id: string; time: number; opts: AudioCueOptions }[] = [];
  const ctx = {
    THREE, scene, params, stage: { width, height, fps, aspect: width / height, pixelScale: 1 },
    createStageCamera({ fov }: { fov: number }) {
      camera.fov = fov;
      camera.aspect = width / height;
      camera.position.z = height / (2 * Math.tan(fov * RAD / 2));
      camera.near = camera.position.z * .02;
      camera.far = camera.position.z + Math.max(width, height) * 8;
      camera.updateProjectionMatrix();
      return camera;
    },
    setCamera(value: unknown) { expect(value).toBe(camera); },
    post(source: string, values: Uniforms) {
      expect(source).toContain('vec4 post(vec2 uv)');
      uniforms = values;
      return post;
    },
    random: () => ({ range: () => 17 }),
    audio: { cue(id: string, time: number, opts: AudioCueOptions) { cues.push({ id, time, opts }); } },
    resources: {
      async player(skin: PlayerSkin, opts: unknown) {
        expect(opts).toEqual({ optional: true });
        const p = { skin, object: new THREE.Group(), pose: {} as PlayerPose };
        players.push(p);
        if (missing.includes('player' + players.length)) return null;
        return {
          object: p.object,
          setPose(pose: PlayerPose) { p.pose = structuredClone(pose); },
        };
      },
      async item(id: string, opts: unknown) {
        expect(opts).toEqual({ optional: true });
        if (missing.includes(id)) return null;
        return {
          kind: id.endsWith('stone') ? 'block' : 'item',
          single(options: unknown) {
            expect(options).toMatchObject({ view: 'model' });
            const object = new THREE.Group();
            object.add(new THREE.Mesh(geometry, original));
            items.push({ id, object });
            return object;
          },
        };
      },
    },
    text: {
      create(opts: TextOptions) {
        const label = { text: opts.text, object: new THREE.Group(), opacity: 1 };
        labels.push(label);
        return {
          object: label.object, width: String(opts.text).length * 18 - 3, height: 24,
          setOpacity(a: number) { label.opacity = a; },
        };
      },
    },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  function take(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    return {
      visible: scene.children[0]!.visible,
      post: post.enabled,
      lines: uniforms.lineGain!.value,
      frame: uniforms.frame!.value,
      view: camera.position.toArray(),
      players: players.map(p => [p.object.parent?.visible, p.pose, p.object.matrixWorld.toArray()]),
      items: items.map(i => i.object.matrixWorld.toArray()),
      labels: labels.map(l => [l.text, l.object.visible, l.object.parent?.visible, l.opacity, l.object.matrixWorld.toArray()]),
    };
  }
  return { instance, players, items, labels, cues, camera, take, original };
}

it('T-TPL-C126-1 默认只读名字。最后一人按合围帧从一切到零，任意倒拖可还原', async () => {
  const a = await setup(standard);
  expect(a.instance.cutTime).toBeNull();
  expect(a.instance.duration).toBeCloseTo(127 / 60, 12);
  expect(standard.outDuration).toBeCloseTo(19 / 60, 12);
  expect(frameCount(a.instance.duration, 60)).toBe(128);
  expect(a.labels.map(l => l.text)).toEqual(['Username']);
  a.take(36 / 60);
  expect(a.labels[0]!.opacity).toBe(1);
  a.take(64 / 60);
  expect(a.labels[0]!.opacity).toBeGreaterThan(0);
  expect(a.labels[0]!.opacity).toBeLessThan(1);
  a.take(80 / 60);
  expect(a.labels[0]!.object.parent!.visible).toBe(false);
  a.instance.dispose?.();

  const b = await setup(final);
  const read = (f: number) => {
    b.take(f / 60);
    return b.labels.filter(l => l.object.visible && l.object.parent!.visible).map(l => l.text);
  };
  expect(read(66)).toEqual(['Username 1']);
  expect(read(67)).toEqual(['Username 0']);
  expect(read(118)).toEqual(['Username 0']);
  expect(read(119)).toEqual([]);
  expect(read(66)).toEqual(['Username 1']);
  b.instance.dispose?.();
});

it('T-TPL-C126-2 逐帧量得的头顶、姓名条、双刃位置和返程取帧一致', async () => {
  const { sample } = createShot(1920, 1080);
  expect(sample(12, false).front).toMatchObject({ top: 76, width: 166, chin: 253 });
  expect(sample(42, false).label).toMatchObject({ x: 317, y: 97 });
  expect(sample(66, false).left.tip).toEqual({ x: 74, y: 30 });
  expect(sample(80, false).left.head).toEqual({ x: 145, y: 128 });
  expect(sample(118, false).right.tip).toEqual({ x: 647, y: 70 });
  const run = await setup(standard);
  const close = run.take(8 / 60);
  const mid = run.take(80 / 60);
  expect(mid.view[2]!).toBeGreaterThan(close.view[2]!);
  expect(run.take(119 / 60).lines).toBeGreaterThan(0);
  expect(run.take(8 / 60)).toEqual(close);
  expect(run.take(80 / 60)).toEqual(mid);
  run.instance.dispose?.();
});

it('T-TPL-C126-3 两语两预设、三个玩家、三件立体持物与独立音效参数都能装载', async () => {
  expect(manifest.id).toBe('allay.builtin.empty-podium');
  expect(manifest.category).toBe('overlay');
  expect(standard).toMatchObject({ ...refDurations(SEGMENTS), showCount: false, guard: false });
  expect(final).toEqual({ ...standard, before: 1, after: 0, showCount: true, guard: true });
  for (const p of presets) {
    for (const key of Object.keys(p.params)) expect(defs.some(def => def.key === key)).toBe(true);
  }
  for (const field of [...defs.map(d => d.label), ...presets.map(p => p.name), manifest.name, manifest.description]) {
    expect(field).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
  }
  for (const params of [standard, final]) {
    const run = await setup(params);
    expect(run.players.map(p => p.skin)).toEqual([null, null, null]);
    expect(run.items.map(i => i.id)).toEqual(['minecraft:diamond_sword', 'minecraft:diamond_sword', 'minecraft:trident']);
    const start = run.take(36 / 60);
    expect(start.players.map(p => p[0])).toEqual([true, false, false]);
    expect(run.take(37 / 60).players.map(p => p[0])).toEqual([true, true, false]);
    expect(run.take(38 / 60).players.map(p => p[0])).toEqual([true, true, true]);
    const trident = run.items[2]!.object.children[0]!;
    expect(trident).toBeInstanceOf(THREE.Mesh);
    if (!(trident instanceof THREE.Mesh)) throw new Error('缺少物品网格');
    expect(trident.material).not.toBe(run.original);
    expect(trident.material).toMatchObject({ depthWrite: false });
    expect(run.original.depthWrite).toBe(true);
    expect(run.original.color.r).toBe(1);
    run.take(92 / 60);
    const blade = run.items[0]!.object.localToWorld(new THREE.Vector3(.45, .45, 0)).project(run.camera);
    if (params.guard) expect(Math.abs(blade.y)).toBeLessThan(1);
    else expect(blade.y).toBeLessThan(-1);
    expect(run.cues.map(c => Math.round(60 * c.time))).toEqual([5, 44, 118]);
    expect(run.cues.map(c => c.opts.gain)).toEqual([.24, .22, .4]);
    run.take(118 / 60);
    const tip = run.items[1]!.object.localToWorld(new THREE.Vector3(.4675, .4675, 0)).project(run.camera);
    expect((1 + tip.x) * 320).toBeCloseTo(200, 6);
    expect((1 - tip.y) * 180).toBeCloseTo(21, 6);
    run.instance.dispose?.();
  }
});

it('T-TPL-C126-4 三种画幅下逐帧回取，开头留白，118 重音，119–121 黑底轮廓，122 清空', async () => {
  for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
    const { take, instance } = await setup(standard, width, height);
    const count = frameCount(instance.duration, 60);
    expect(count).toBe(128);
    const at = (n: number) => frameTime(n, 60, instance.duration);
    const frames = Array.from({ length: count }, (_, n) => take(at(n)));
    expect(at(127)).toBeCloseTo(instance.duration, 12);
    for (const edge of [at(0), at(127)]) {
      for (const t of subframeTimes(edge, 8, 360, 60, instance.duration)) {
        expect(take(t)).toMatchObject({ visible: false, post: false });
      }
    }
    for (let n = 0; n < count; n++) {
      const f = (n * 53) % count;
      const state = take(at(f));
      expect(state).toEqual(frames[f]);
      expect(state.frame).toBeCloseTo(f, 9);
      expect(state.visible).toBe(f >= 1 && f < 122);
      expect(state.post).toBe(state.visible);
      expect(Boolean(state.lines)).toBe(f >= 119 && f < 122);
      expect(state.items.flat().every(Number.isFinite)).toBe(true);
    }
    expect(take(instance.duration).visible).toBe(false);
    instance.dispose?.();
  }
});

it('T-TPL-C126-5 逐帧独立正算两只手掌，宽臂与细臂都握在同一个柄点', async () => {
  for (const model of ['wide', 'slim']) {
    const skin = { source: 'user', id: 'a'.repeat(64), model };
    const run = await setup({ ...standard, leftSkin: skin, rightSkin: skin });
    for (let f = 37; f <= 121; f++) {
      run.take(f / 60);
      for (const i of [1, 2]) {
        const player = run.players[i]!;
        const sign = i === 1 ? 1 : -1;
        const arm = player.pose.parts![i === 1 ? 'leftArm' : 'rightArm']!;
        const turn = new THREE.Euler(arm.x! * RAD, -arm.y! * RAD, -arm.z! * RAD, 'ZYX');
        const point = new THREE.Vector3(sign * (model === 'wide' ? 1 : .5), -9.7, 0).applyEuler(turn);
        point.add(new THREE.Vector3(5 * sign, 22.016, 0)).multiplyScalar(.9375 / 16);
        const palm = player.object.localToWorld(point);
        const grip = run.items[i]!.object.localToWorld(new THREE.Vector3(-.3125, -.3125, 0));
        expect(grip.distanceTo(palm)).toBeLessThan(1e-8);
      }
    }
    run.instance.dispose?.();
  }
});

it('T-TPL-C126-6 缺失玩家、单件武器、空名和静音互不影响，替换薄臂与方块可乱序重取', async () => {
  const skin = { source: 'default', model: 'slim' };
  const run = await setup({
    ...standard, skin, leftWeapon: 'minecraft:stone', name: '  ', revealSound: null, swingVolume: 0,
    sound: null, outline: false, lighting: 0,
  }, 1080, 1920, 30, ['player3', 'minecraft:diamond_sword']);
  expect(run.cues).toEqual([]);
  expect(run.players.map(p => p.skin)).toEqual([skin, null, null]);
  expect(run.items.map(i => i.id)).toEqual(['minecraft:stone']);
  expect(run.labels).toEqual([]);
  const mid = run.take(1);
  expect(mid.visible).toBe(true);
  expect(run.take(2).lines).toBe(0);
  expect(run.take(1)).toEqual(mid);
  run.instance.dispose?.();
  const empty = await setup(standard, 1080, 1080, 24, ['player1', 'player2', 'player3']);
  expect(empty.items).toHaveLength(0);
  expect(empty.take(.6).visible).toBe(true);
  expect(empty.take(0).visible).toBe(false);
  empty.instance.dispose?.();
});

it('T-TPL-C126-7 固定种子抽 50 组分段时长，覆盖极值、三个帧率和所有事件相邻帧', async () => {
  let seed = 126;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 50; i++) {
    const fps = [24, 30, 60][i % 3]!;
    const duration = (limit: number) => i === 0 ? .2 : i === 1 ? limit : .2 + random() * (limit - .2);
    const params = { ...standard, inDuration: duration(3), hold: duration(12), outDuration: duration(3) };
    const win = overlayWindows(fps, params.inDuration, params.hold, params.outDuration);
    const { take, instance, cues } = await setup(params, 1080, 1080, fps);
    expect(instance.duration).toBeCloseTo(win.duration);
    expect(instance.duration).toBeLessThanOrEqual(30);
    expect(take(.5 / fps).visible).toBe(false);
    expect(take(win.in.start).visible).toBe(true);
    expect(take(win.out.end).visible).toBe(false);
    for (const event of Object.values(EVENTS)) {
      for (const f of [event - 1, event, event + 1]) {
        const t = timeAtRef(f, win, SEGMENTS);
        expect(refFrameAt(t, win, SEGMENTS)).toBeCloseTo(f, 9);
      }
    }
    expect(cues.map(c => Math.round(refFrameAt(c.time, win, SEGMENTS)))).toEqual([5, 44, 118]);
    const mid = take(.74 * win.duration);
    take(.18 * win.duration);
    expect(take(.74 * win.duration)).toEqual(mid);
    expect(take(win.duration).post).toBe(false);
    expect(cues.length).toBe(3);
    instance.dispose?.();
  }
});

it('T-TPL-C126-8 拉远后肩线贴近下颌，重音后三帧轮廓按最后一帧增强', async () => {
  const run = await setup(standard);
  for (const [f, y] of [[80, 313], [42, 301], [118, 322], [80, 313]] as const) {
    run.take(f / 60);
    const player = run.players[0]!;
    const arm = player.pose.parts!.rightArm!;
    const rotation = new THREE.Euler(arm.x! * RAD, -arm.y! * RAD, -arm.z! * RAD, 'ZYX');
    // 上臂前上沿中点，相对肩枢轴量取。单独用实际的镜头矩阵投影到 640 × 360。
    const point = new THREE.Vector3(-1, 2, 2).applyEuler(rotation);
    point.add(new THREE.Vector3(-5, 22.016, 0)).multiplyScalar(.9375 / 16);
    const edge = player.object.localToWorld(point).project(run.camera);
    expect(Math.abs((1 - edge.y) * 180 - y), `f${f} 肩线 y=${(1 - edge.y) * 180}`).toBeLessThanOrEqual(1);
    expect(arm.y).toBeGreaterThan(0);
    expect(player.pose.parts!.leftArm!.y).toBe(-arm.y!);
  }
  expect([118, 119, 120, 121, 122].map(f => run.take(f / 60).lines)).toEqual([0, .64, .64, 3.05, 0]);
  run.instance.dispose?.();
});
