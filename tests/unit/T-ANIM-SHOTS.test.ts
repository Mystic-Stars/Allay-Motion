import { describe, expect, it, vi } from 'vitest';
import { CameraCutsSchema, type SetupContext, type TemplateModule } from '../../packages/template-sdk/src';
import { subframeTimes } from '../../packages/engine/src/frames';
import { runAnimation, THREE } from './helpers/anim-runtime';
import { animationTemplateCode, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { editShots } from '../../apps/desktop/src/renderer/features/animation/shotTools';
import { soloCamera, startStageView, useStage, viewed } from '../../apps/desktop/src/renderer/features/animation/stageTools';
import { previewEngine } from '../../apps/desktop/src/renderer/features/preview/previewEngine';
import { beginGesture, clearHistory, endGesture, isDirty, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { cameraTargets, hasLitScene } from '../../apps/desktop/src/shared/animation/scene3d';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc, parseAnimation, serializeAnimation, ShotBoardSchema, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { shiftLayers } from '../../apps/desktop/src/shared/animation/shift-layers';
import { addShotCamera, cameraIdAt, cameraPatch, cutToCamera, dropShotCut, exportShotRanges, moveShotCut, previewCamera, removeShotCamera, shotCamera, type ShotScene } from '../../apps/desktop/src/shared/animation/shots';
import { layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { applyView } from '../../apps/desktop/src/shared/animation/view-from';

const main = { type: 'perspective', fov: 32 };
const profile = { type: 'perspective', fov: 40, motion: { keys: [{ t: 0, x: 200, fov: 30 }, { t: 2, x: 400, fov: 50 }] } };
const alt = { id: 'side', name: '侧面', camera: profile };
const cuts = [{ t: 0, camera: 'main' }, { t: 1, camera: 'side' }, { t: 2, camera: 'main' }];
const shots = { main: '正面', cameras: [alt], cuts };
const scene = { id: 's', name: '场景', type: 'group', scene3d: true, composite: true, camera: main, shots, props: {} };
const subject = { id: 'p', name: '方块', type: 'block', block: 'test:cube', parent: 's', props: { x: { keys: [{ t: 0, v: -300 }, { t: 3, v: 300 }] } } };
const project = (layers: unknown[] = [scene, subject]) => AnimationDocSchema.parse({ ...newAnimationDoc('分镜'), duration: 3, layers });
const group = (doc: AnimationDoc, id = 's') => doc.layers.find((l): l is ShotScene => l.type === 'group' && l.id === id)!;
const ease = () => (x: number) => x;

describe('T-ANIM-SHOTS 三维分镜', () => {
  it('旧工程不增加字段，切点起始、顺序、机位与跟踪引用都校验', () => {
    const old = project([{ ...scene, shots: undefined }]);
    expect(exportShotRanges(old)).toEqual([]);
    expect(serializeAnimation(old)).not.toContain('"shots"');
    expect(parseAnimation(serializeAnimation(project()))).toMatchObject({ ok: true, doc: project() });
    expect(() => project([{ ...scene, camera: undefined }])).toThrow(/shots need/);
    expect(() => project([{ ...scene, scene3d: false }])).toThrow(/3D scene/);
    for (const patch of [
      { cameras: [alt, alt] }, { cameras: [{ ...alt, id: 'main' }] }, { cameras: [] }, { cuts: [] },
      { cuts: cuts.slice(1) }, { cuts: [cuts[0], cuts[1], cuts[1]] }, { cuts: [{ t: 0, camera: 'lost' }] },
      { cameras: [{ ...alt, camera: { ...profile, motion: { ...profile.motion, target: 'missing' } } }] },
    ]) expect(() => project([{ ...scene, shots: { ...shots, ...patch } }])).toThrow();
  });

  it('切到机位、拖动、删除只调整切点，第一段固定，切点不能越过邻居', () => {
    const doc = project();
    const layer = group(doc);
    const board = layer.shots!;
    const newer = addShotCamera(layer, layer.camera!, '另一机位', '正面')!;
    expect(newer.board.cuts).toEqual(cuts);
    expect(removeShotCamera(newer.board, newer.id)).toEqual(board);
    expect(removeShotCamera(board, 'side')).toBe(board);
    expect(removeShotCamera({ ...board, cuts: board.cuts.slice(0, 1) }, 'side')).toBeUndefined();
    const changed = cutToCamera(newer.board, newer.id, 1.51, 3, 30);
    expect(changed.cuts[2]).toEqual({ t: 1.5, camera: newer.id });
    expect(cutToCamera(changed, 'side', 1.5, 3, 30).cuts).toHaveLength(4);
    expect(cutToCamera(board, 'side', 3, 3, 30)).toBe(board);
    expect(moveShotCut(board, 0, 0.5, 3, 30)).toBe(board);
    expect(moveShotCut(board, 1, -2, 3, 30).cuts[1]!.t).toBe(1 / 30);
    expect(moveShotCut(board, 1, 6, 3, 30).cuts[1]!.t).toBe(59 / 30);
    const precise = { ...board, cuts: cuts.map((cut, i) => ({ ...cut, t: i === 1 ? 1 + 1e-12 : cut.t })) };
    expect(moveShotCut(precise, 2, 0, 3, 30).cuts[2]!.t).toBe(32 / 30);
    const moved = moveShotCut(board, 1, 1.2, 3, 30);
    expect(moved.cameras).toBe(board.cameras);
    expect(dropShotCut(moved, 1).cuts).toEqual([cuts[0], cuts[2]]);
    expect(dropShotCut(moved, 0)).toBe(moved);
    expect(doc).toEqual(project());
    expect(shotCamera({ ...layer, ...cameraPatch(layer, 'side', layer.camera!) }, 'side')).toEqual(main);
    expect(shotCamera(layer, 'side')).toMatchObject(profile);
  });

  it('移动合成只移动相机键，切点保留全片时刻，模板时长等比伸缩两者', () => {
    const outer = { id: 'box', name: 'box', type: 'group', composite: true, offset: 0.7, props: {} };
    const doc = project([outer, { ...scene, parent: 'box' }, subject]);
    const view = toOuterTime(doc);
    expect(group(view).shots!.cuts).toEqual(cuts);
    expect(shotCamera(group(view), 'side')!.motion!.keys[0]!.t).toBe(0.7);
    expect(toLocalTime(view, doc)).toEqual(doc);
    const moved = shiftLayers(project(), ['s'], 0.5, { inside: null, duration: 3, frame: 1 / 30, contents: true })!;
    expect(group(moved).shots!.cuts).toEqual(cuts);
    expect(shotCamera(group(moved), 'side')!.motion!.keys[0]!.t).toBe(0.5);
    const param = AnimationDocSchema.parse({ ...project(), duration: { $param: 'len' }, params: [{ key: 'len', type: 'duration', label: 'Len', default: 3, min: 1, max: 10 }] });
    const scaled = group(resolveDoc(param, { len: 6 }));
    expect(scaled.shots!.cuts.map((c) => c.t)).toEqual([0, 2, 4]);
    expect(shotCamera(scaled, 'side')!.motion!.keys[1]!.t).toBe(4);
  });

  it('独立预览不改分镜和表演，切点上的选框和独立机位一致，临时正侧视图不被分镜覆盖', () => {
    const doc = project();
    const solo = previewCamera(doc, 's', 'side');
    const at = (d: AnimationDoc, t: number) => layerFrames(resolveDoc(d), t, ease, 1080, true)[1]!.screen;
    expect(group(doc).shots!.cuts).toEqual(cuts);
    expect(group(solo).shots!.cuts).toEqual([{ t: 0, camera: 'side' }]);
    expect(solo.layers[1]).toBe(doc.layers[1]);
    expect(at(doc, 1)).toEqual(at(solo, 1));
    expect(at(doc, 0.99)).not.toEqual(at(solo, 0.99));
    expect(cameraIdAt(group(doc), 2, 2)).toBe('side');
    expect(cameraIdAt(group(doc), 2, 3)).toBe('main');
    expect(group(applyView(doc, 's', shotCamera(group(doc), 'side')!.motion!.keys[0]!)).shots).toBeUndefined();
  });

  it('复制和删除同步机位跟踪引用，只限制当前镜头的目标', () => {
    const doc = project([{ ...scene, shots: { ...shots, cameras: [{ ...alt, camera: { ...profile, motion: { ...profile.motion, target: 'p' } } }] } }, subject]);
    expect(cameraTargets(doc, 0)).toEqual([]);
    expect(cameraTargets(doc, 1)).toEqual(['p']);
    const copied = duplicateLayers(doc, ['s'], ' 2')!;
    expect(shotCamera(group(copied.doc, copied.ids[0]!), 'side')!.motion!.target).toBe(copied.doc.layers.find((l) => l.parent === copied.ids[0])!.id);
    expect(shotCamera(group(removeLayer(doc, 'p')!), 'side')!.motion!.target).toBeUndefined();
  });

  it('导出按多场景切点并集划分，隐藏场景不额外切镜', () => {
    const second = { ...scene, id: 's2', name: '画中画', shots: { ...shots, cuts: [cuts[0], { t: 1.5, camera: 'side' }, cuts[2]] } };
    const ranges = exportShotRanges(project([scene, second]));
    expect(ranges.map(({ from, to }) => [from, to])).toEqual([[0, 1], [1, 1.5], [1.5, 2], [2, 3]]);
    expect(ranges[1]!.name).toContain('场景 · 侧面');
    expect(exportShotRanges(project([scene, { ...second, hidden: true }]))).toEqual(exportShotRanges(project()));
  });

  it('高质量导出按场景实际镜头判定，不能混入仍使用正交镜头的照明合成', () => {
    const light = { type: 'light', id: 'sun', name: 'Sun', parent: 's', props: {} };
    const other = { ...scene, id: 's2', camera: undefined, shots: undefined };
    const lamp = { ...light, id: 'lamp', parent: 's2' };
    expect(hasLitScene(project([scene, subject, light]))).toBe(true);
    expect(hasLitScene(project([scene, subject, light, other, lamp]))).toBe(false);
    expect(hasLitScene(project([scene, subject, light, { ...other, hidden: true }, lamp]))).toBe(true);
    expect(hasLitScene(project([scene, subject, { ...light, hidden: true }]))).toBe(false);
  });

  it('运动模糊保留子帧数且不会跨越任一侧切点', () => {
    for (const bad of [[1, 0.5], [1, 1], [0], [NaN], [Infinity]]) expect(CameraCutsSchema.safeParse(bad).success).toBe(false);
    const times = (t: number) => subframeTimes(t, 32, 360, 24, 3, [], [1, 2]);
    for (const t of [0, 0.999, 1, 1.001, 1.999, 2, 3]) {
      expect(times(t)).toHaveLength(32);
      expect(times(t).every((x) => x >= 0 && x <= 3 && Math.min(2, Math.floor(x)) === Math.min(2, Math.floor(t)))).toBe(true);
    }
    expect(times(1.5)).toEqual(subframeTimes(1.5, 32, 360, 24, 3));
    expect(times(1).at(-1)).toBeGreaterThan(1);
  });

  it('编辑器和转成模板后乱序更新：快门切点、静态与运动机位均按时刻确定', async () => {
    const doc = project();
    const draft = await runAnimation(doc, { [DOC_PARAM]: JSON.stringify(doc) }, draftTemplateCode());
    const packed = await runAnimation(doc);
    for (const { instance, cameras } of [draft, packed]) {
      expect(instance.cameraCuts).toEqual([1, 2]);
      const values = [1, 0.99, 2, 1.5, 1].map((t) => {
        instance.update(t);
        const lens = cameras.at(-1)!;
        return [lens.fov, lens.position.x];
      });
      expect(values).toEqual([[40, 300], [32, 0], [32, 0], [45, 350], [40, 300]]);
      instance.dispose?.();
    }
  });

  it('预览单个机位不改导出参数、撤销或保存状态，切点连续拖动一步撤销，重开复位', () => {
    const changed = vi.spyOn(previewEngine, 'viewChanged').mockImplementation(() => undefined);
    try {
      const doc = project();
      const opened = { template: sourceFromDoc(draftRef(), doc), name: null, handle: null };
      useProjectStore.getState().reset(opened);
      clearHistory();
      startStageView();
      const saved = useProjectStore.getState();
      soloCamera('s', 'side');
      expect(group(viewed(doc)).shots!.cuts).toEqual([{ t: 0, camera: 'side' }]);
      expect(useProjectStore.getState()).toBe(saved);
      expect(isDirty(saved)).toBe(false);
      expect(JSON.parse(saved.params[DOC_PARAM] as string)).toEqual(doc);
      expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
      beginGesture();
      try {
        for (const time of [1.1, 1.2, 1.3]) expect(editShots('s', (b) => b && moveShotCut(b, 1, time, 3, 30))).toBe(true);
      } finally {
        endGesture();
      }
      expect(useProjectStore.temporal.getState().pastStates).toHaveLength(1);
      expect(group(useProjectStore.getState().template!.animation!.doc).shots!.cuts[1]!.t).toBe(1.3);
      undo();
      expect(useProjectStore.getState().template!.animation!.doc).toEqual(doc);
      useProjectStore.getState().reset(opened);
      expect(useStage.getState().view).toBeNull();
    } finally {
      useStage.setState({ view: null });
      changed.mockRestore();
    }
  });

  it('含分镜的子模板经过折返重映射后，正放和倒放都能识别跨镜头的子帧', async () => {
    const remap = { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }, { t: 2, v: 0 }] };
    const code = animationTemplateCode(project([
      { type: 'group', id: 'outer', name: '组', composite: true, remap, props: {} },
      { type: 'template', id: 'clip', name: '模板', parent: 'outer', template: { id: 'test.cuts', version: '1.0.0' }, from: 0, to: 2, props: {} },
    ]));
    const module = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as { default: TemplateModule };
    const noop = () => undefined;
    const create = () => ({ object: new THREE.Mesh(), scene: new THREE.Scene(), setLighting: noop, setOpacity: noop, setEffects: noop, setBlend: noop });
    const instance = await module.default.setup({
      THREE, params: {}, stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 30, pixelScale: 1 }, scene: new THREE.Scene(),
      compositions: { create }, ease: { from: () => (x: number) => x },
      templates: { create: async () => ({ composition: create(), duration: 2, cameraCuts: [1], cues: [], update: noop }) },
    } as unknown as SetupContext);
    expect(instance.sameShot?.(0.5, 0.49)).toBe(false);
    expect(instance.sameShot?.(0.5, 0.51)).toBe(true);
    expect(instance.sameShot?.(1.5, 1.49)).toBe(true);
    expect(instance.sameShot?.(1.5, 1.51)).toBe(false);
    instance.dispose?.();
  });

  it('拒绝超长分镜或未知字段', () => {
    expect(ShotBoardSchema.safeParse({ ...shots, extra: true }).success).toBe(false);
    expect(ShotBoardSchema.safeParse({ ...shots, cuts: Array.from({ length: 257 }, (_, t) => ({ t, camera: 'main' })) }).success).toBe(false);
  });
});
