import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema, type EntityOptions, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import template from '../../packages/templates/roster-transfer/src/index';
import { arcAt, CUES, FACE, ROW_TOPS, seatAt, SEG, pose, tagAt } from '../../packages/templates/roster-transfer/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/roster-transfer/manifest.json', import.meta.url), 'utf8',
)));

it('T-TPL-C135-1 转出和转入人数守恒', () => {
  for (const f of [10, 134, 135, 136, 147, 200]) {
    const p = pose(f,12,11);
    expect(p.left + p.right).toBe(23);
  }
});
it('T-TPL-C135-2 单人撤回时名签与人数同步', () => {
  expect(pose(147,1,0)).toMatchObject({ left: 0, right: 1, moved: true });
  expect(pose(134,1,0)).toMatchObject({ left: 1, right: 0, moved: false, pop: 0 });
});

it('T-TPL-C135-3 双语预设可回读，默认时长匹配 236 帧', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    const [normal, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(normal).toMatchObject({ ...refDurations(SEG), background: true, leftSize: 6, rightSize: 4, toTeam: 'My Team' });
    expect(alternate).toMatchObject({"leftSize": 1, "rightSize": 0});
    expect(normal).not.toEqual(alternate);
    for (const p of [normal, alternate]) expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
  }
  const d = refDurations(SEG);
  expect(Math.ceil((d.inDuration + d.hold + d.outDuration) * 60 - 1e-6) + 1).toBe(236);
});

it('T-TPL-C135-4 变速后事件可逆，跳帧与逆序一致', () => {
  const win = overlayWindows(30, .25, 7, .9);
  const frames = [...CUES, 135, 157, 167, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const before = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.reverse().map(sample).reverse()).toEqual(before);
});

it('T-TPL-C135-5 弧顶、名册和滑轨沿各自的轨迹到位', () => {
  expect(pose(3).top).toBeGreaterThan(360);
  expect(pose(4).top).toBe(332);
  expect(pose(12).offset + ROW_TOPS[3]).toBeCloseTo(179.2);
  expect(pose(24)).toMatchObject({ railX: 562.5, thumb: 168.8, offset: 137.9 });
  expect(pose(81)).toMatchObject({ railX: 541.5, thumb: 202.55, offset: 0 });
  expect(pose(211).top).toBe(49);
  expect(pose(223).top).toBe(345);
  expect(pose(224).top).toBeGreaterThan(360);
});

it('T-TPL-C135-6 新成员从第 135 帧出现，落位后有两次可逆回弹', () => {
  expect(pose(134)).toMatchObject({ left: 6, right: 4, pop: 0, moved: false });
  expect(pose(135)).toMatchObject({ left: 5, right: 5, moved: true });
  for (const [frame, size] of [[135, 4.7], [147, 49], [157, 29.5], [167, 36.5], [188, 33.6]] as const) {
    expect(pose(frame).pop * FACE).toBeCloseTo(size);
  }
  expect(pose(146).pop).toBeLessThan(pose(147).pop);
  expect(pose(148).pop).toBeLessThan(pose(147).pop);
});

function userSkin(n: number) {
  return { source: 'user', id: n.toString(16).padStart(64, '0'), model: n % 2 ? 'slim' : 'wide' } as const;
}

it('T-TPL-C135-7 旧工程和预设忽略多余的 skin12，保留第十一席和独立的新人皮肤', () => {
  const defs = manifest.params!;
  const keys = defs.filter(p => p.type === 'skin').map(p => p.key);
  expect(keys).toEqual(['skin', ...Array.from({ length: 11 }, (_, i) => `skin${i + 1}`)]);
  const current = { leftSize: 12, rightSize: 11, skin: userSkin(0), skin11: userSkin(11) };
  const legacy = { ...current, skin12: userSkin(12) };
  for (const values of [sanitizeParams(defs, legacy), applyPreset(defs, { params: legacy })]) {
    expect(values).toMatchObject(current);
    expect(values).not.toHaveProperty('skin12');
  }
  expect(applyPreset(defs, { params: { skin12: userSkin(12) } }).skin).toEqual({ source: 'default', model: 'wide' });
});

it.each([[12, 11], [12, 0], [1, 11], [7, 6], [6, 4], [5, 5], [1, 0]])(
  'T-TPL-C135-8 原队 %i 人、目标队 %i 人时按席位共用皮肤，换队前后新人独立',
  async (leftSize, rightSize) => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const heads: { object: InstanceType<typeof THREE.Group>; skin: EntityOptions['skin'] }[] = [];
    const seats = Array.from({ length: 11 }, (_, i) => userSkin(i + 1));
    const params = sanitizeParams(manifest.params!, {
      leftSize, rightSize, skin: userSkin(0),
      ...Object.fromEntries(seats.map((skin, i) => [`skin${i + 1}`, skin])),
    });
    const instance = await template.setup({
      THREE, scene, params, stage: { width: 640, height: 360, fps: 60 },
      audio: { cue() {} },
      text: { create: () => ({ object: new THREE.Group(), width: 10 }) },
      resources: {
        async entity(id: string, options: EntityOptions) {
          expect(id).toBe('minecraft:player_head');
          const object = new THREE.Group();
          heads.push({ object, skin: options.skin });
          return { object };
        },
      },
    } as unknown as SetupContext);
    // 按场景中的行和横坐标核对，避免依赖头像资源的加载顺序。
    function rowSkins(index: number) {
      return heads.map(({ object, skin }) => ({ seat: object.parent!, skin }))
        .filter(({ seat }) => seat.visible && seat.parent!.visible && seat.parent!.position.y === -ROW_TOPS[index]!)
        .sort((a, b) => a.seat.position.x - b.seat.position.x)
        .map(({ skin }) => skin);
    }
    try {
      for (const frame of [134, 135, 134]) {
        instance.update(frame / 60);
        const from = seats.slice(0, leftSize - 1);
        const to = seats.slice(0, rightSize);
        if (frame < 135 && leftSize <= 5) from.push(userSkin(0));
        if (frame >= 135) to.push(userSkin(0));
        expect(rowSkins(6)).toEqual(from);
        expect(rowSkins(7)).toEqual(to);
        expect(rowSkins(8)).toEqual(seats.slice(0, 5));
      }
    } finally {
      instance.dispose?.();
    }
  },
);

it('T-TPL-C135-9 弧肩独立于队列滚动，最后一帧弧心落在横向 314.5', () => {
  const arc = arcAt(12, pose(12).top);
  expect(arc.center).toBe(318);
  expect(arc.rise).toBeCloseTo(88.043, 4);
  expect(arc.shoulder).toBe(.81);
  expect(arcAt(223, pose(223).top)).toMatchObject({ center: 314.5, shoulder: .77 });
  expect(tagAt(6)).toEqual({ x: 141.5, y: 16.85, size: 2.29 });
  expect(tagAt(7)).toEqual({ x: 140.75, y: 17.1, size: 2.32 });
});

it('T-TPL-C135-10 两队人员增减后，凹槽边界与五人至十二人头像保持对齐', () => {
  expect(seatAt(4, 5).center).toBeCloseTo(424.45);
  expect(seatAt(4, 5).size).toBe(33.6);
  for (let slots = 5; slots <= 12; slots++) {
    const end = seatAt(slots - 1, slots);
    expect(end.left + end.step).toBeCloseTo(450.3, 8);
    expect(end.center + end.size / 2).toBeLessThan(450.3);
    expect(end.center - end.size / 2).toBeGreaterThan(end.left);
  }
});
