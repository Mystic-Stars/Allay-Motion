import { describe, expect, it } from 'vitest';
import { FrameQualitySchema, RenderPassRequestSchema, type RenderPassRequest } from '../../packages/template-sdk/src/index';
import { initialDepth, isPassAllowed, passScopes, passSuffix, splitPassLayers } from '../../apps/desktop/src/renderer/features/export/passOptions';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { drawFlatEffect, drawScenePass, passObjects } from '../../packages/engine/src/render-pass';
import { LightRig, registerLit } from '../../packages/engine/src/lighting';
import { runAnimation, THREE } from './helpers/anim-runtime';

const scene = { id: 'scene', name: 'Stage', type: 'group', composite: true, scene3d: true, props: {} };
const group = { id: 'g', parent: scene.id, name: 'Group', type: 'group', props: {} };
const wall = { id: 'wall', name: 'Wall', parent: 'g', type: 'block', block: 'test:cube_a', size: 400, props: {} };
const smoke = { id: 'smoke', parent: 'g', name: 'Smoke', type: 'fx', kind: 'smoke', props: {} };
const flat = { id: 'flat', name: 'Flat', type: 'fx', kind: 'sparks', props: {} };
const doc = (layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('T'), layers });
const mask = { kind: 'mask', scene: scene.id, layers: ['wall'] } as const;
const depth = { kind: 'depth', scene: scene.id, near: 100, far: 200 };

describe('T-EXP-PASS 通道选择和边界', () => {
  it('T-EXP-PASS-1 保持原格式，拒绝伪造字段、跨层重复和退化的深度映射', () => {
    const quality = { subframes: 8, shutterAngle: 180 };
    expect(FrameQualitySchema.parse(quality)).toEqual(quality);
    for (const pass of [mask, depth, { kind: 'normal', scene: 's' }, { kind: 'fx', scene: null, layers: ['flat'] }]) {
      expect(FrameQualitySchema.parse({ ...quality, pass }).pass).toEqual(pass);
    }
    for (const pass of [
      { ...depth, near: -1 }, { ...depth, near: 200 }, { ...depth, far: Infinity }, { ...depth, far: 100.5 },
      { ...depth, scene: '../s' }, { ...mask, scene: null }, { ...mask, layers: [] }, { ...mask, layers: ['a', 'a'] },
      { ...mask, layers: Array.from({ length: 1001 }, (_, i) => String(i)) }, { ...mask, path: 'file' },
      { kind: 'fx', scene: null, layers: ['a', 'b'] }, { kind: 'normal', scene: 's', layers: ['a'] },
    ]) expect(FrameQualitySchema.safeParse({ ...quality, pass }).success).toBe(false);
  });

  it('T-EXP-PASS-2 平面和场景选择互相隔离，隐藏、独显、被移动或删除的图层不能误选', () => {
    const layers = [scene, group, wall, smoke, flat, { ...wall, id: 'solo', hidden: true }];
    const project = doc(layers);
    const scopes = passScopes(project);
    expect(scopes.map((s) => [s.id, s.objects.map((l) => l.id), s.effects.map((l) => l.id)])).toEqual([
      ['scene', ['wall'], ['smoke']], [null, [], ['flat']],
    ]);
    const request = RenderPassRequestSchema.parse(mask);
    expect(isPassAllowed(project, request)).toBe(true);
    expect(isPassAllowed(project, request, true)).toBe(false);
    expect(isPassAllowed(project, undefined, true)).toBe(true);
    expect(isPassAllowed(undefined, request)).toBe(false);
    expect(isPassAllowed(project, { ...mask, layers: ['smoke'] })).toBe(false);
    expect(isPassAllowed(project, { kind: 'fx', scene: null, layers: ['smoke'] })).toBe(false);
    expect(isPassAllowed(doc([scene, group, { ...wall, parent: undefined }]), request)).toBe(false);
    expect(isPassAllowed(doc([scene, group, smoke]), request)).toBe(false);
    expect(isPassAllowed(doc([scene, group, wall, { ...flat, solo: true }]), request)).toBe(false);
    expect(isPassAllowed(doc([scene, { ...group, solo: true }, wall]), request)).toBe(true);
    expect(isPassAllowed(doc([scene, { ...group, hidden: true }, wall]), request)).toBe(false);
    expect([passSuffix(), passSuffix(request)]).toEqual(['', '_mask']);
  });

  it('T-EXP-PASS-3 初始范围按短边和实际镜头计算，与同画幅下的分辨率无关', () => {
    const project = doc([scene, group, wall]);
    const out = { width: 1920, height: 1080 };
    expect(initialDepth(project, 'scene', out)).toEqual({ near: 5520, far: 9840 });
    expect(initialDepth(project, 'scene', { width: 192, height: 108 })).toEqual({ near: 5520, far: 9840 });
    const ownCamera = doc([{ ...scene, camera: { type: 'perspective', fov: 90 } }, group, wall]);
    expect(initialDepth(ownCamera, 'scene', out)).toEqual({ near: 0, far: 2700 });
  });

  it('T-EXP-PASS-5 逐层加入队列保留文档顺序，重名图层也可区分，过期的选择不截断', () => {
    const scope = passScopes(doc([scene, group, wall, { ...wall, id: 'wall-2' }, smoke]))[0]!;
    const pass: RenderPassRequest = { ...mask, layers: ['wall-2', 'wall'] };
    expect(splitPassLayers(pass, scope)).toEqual([
      { pass: { ...mask, layers: ['wall'] }, prefix: 'wall_Wall' },
      { pass: { ...mask, layers: ['wall-2'] }, prefix: 'wall-2_Wall' },
    ]);
    expect(pass.layers).toEqual(['wall-2', 'wall']);
    expect(splitPassLayers({ ...pass, layers: ['wall', 'missing'] }, scope)).toEqual([]);
    expect(splitPassLayers({ ...pass, scene: 'other' }, scope)).toEqual([]);
  });
});

describe('T-ENG-PASS 解释器与渲染边界', () => {
  it('T-ENG-PASS-1 生成的模板标注实际容器，特效不会被计为世界几何', async () => {
    const run = await runAnimation(doc([scene, group, wall, smoke, flat]));
    run.instance.update(0.25);
    const stage = run.compositions[0]!.scene;
    expect(stage.userData.allayPassScene).toBe('scene');
    const { geometry, selected } = passObjects(stage, RenderPassRequestSchema.parse(mask));
    expect(geometry.size).toBe(1);
    expect(selected).toEqual(geometry);
    const fx = passObjects(stage, { kind: 'fx', scene: 'scene', layers: ['smoke'] });
    expect(fx.selected.size).toBe(1);
    expect(fx.selected).not.toEqual(geometry);
    expect(passObjects(run.scene, { kind: 'fx', scene: null, layers: ['flat'] }).selected.size).toBe(1);
    expect(() => passObjects(stage, { ...mask, layers: ['flat'] })).toThrow(/matching/);
  });

  it('T-ENG-PASS-2 同一网格的叠层不影响底面，遮挡先写深度，第二遍失败也还原全部可见性和材质', () => {
    const s = new THREE.Scene();
    const face = registerLit(new THREE.MeshBasicMaterial({ depthWrite: false }));
    const overlay = registerLit(new THREE.MeshBasicMaterial());
    overlay.userData.overlay = true;
    const a = new THREE.Mesh(new THREE.BoxGeometry(), [face, overlay]);
    const b = new THREE.Object3D();
    const c = new THREE.Object3D();
    a.userData.allayPassLayer = 'wall';
    b.userData.allayPassLayer = 'other';
    c.visible = false;
    s.add(a, b, c);
    const log: unknown[] = [];
    const renderer = {
      render() {
        log.push([face.visible, face.depthWrite, overlay.visible, a.visible, b.visible, c.visible]);
        if (!b.visible) throw new Error('draw interrupted');
      },
      clear: (...args: boolean[]) => log.push(args),
    } as unknown as Parameters<typeof drawScenePass>[0];
    const pass = RenderPassRequestSchema.parse(mask);
    expect(() => drawScenePass(renderer, { scene: s, camera: new THREE.OrthographicCamera() }, new LightRig(), pass, passObjects(s, pass))).toThrow(/interrupted/);
    expect(log).toEqual([[true, true, false, true, true, false], [true, false, false], [true, true, false, true, false, false]]);
    expect([face.visible, face.depthWrite, overlay.visible, a.visible, b.visible, c.visible]).toEqual([true, false, true, true, true, false]);
  });

  it('T-ENG-PASS-3 单独绘制平面特效时保留原镜头和源色，找不到图层时明确失败', () => {
    const view = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
    const m = new THREE.MeshBasicMaterial({ blending: THREE.CustomBlending });
    m.userData.blend = 'multiply';
    const fx = new THREE.Mesh(new THREE.PlaneGeometry(), m);
    fx.userData.allayPassFx = 'fx';
    const other = new THREE.Object3D();
    view.scene.add(fx, other);
    const pass: RenderPassRequest = { kind: 'fx', scene: null, layers: ['fx'] };
    let drawn = false;
    const renderer = { render: (s: unknown, camera: unknown) => {
      drawn = s === view.scene && camera === view.camera && !other.visible && m.blending === THREE.NormalBlending;
    } } as unknown as Parameters<typeof drawFlatEffect>[0];
    drawFlatEffect(renderer, [view], pass);
    expect(drawn).toBe(true);
    expect(other.visible).toBe(true);
    expect(m.blending).toBe(THREE.CustomBlending);
    expect(() => drawFlatEffect(renderer, [view], { ...pass, layers: ['missing'] })).toThrow(/unique/);
  });
});
