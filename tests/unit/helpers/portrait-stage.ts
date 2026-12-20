import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { applyPreset, TemplateManifestSchema, type PlayerPose, type PlayerSkin, type SetupContext, type TemplateModule } from '../../../packages/template-sdk/src/index';
import { frameCount } from '../../../packages/engine/src/frames';

export async function mountPortrait(template: TemplateModule, slug: string, solid = false, missing = false) {
  const resolve = createRequire(new URL('../../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL(`../../../packages/templates/${slug}/manifest.json`, import.meta.url), 'utf8')));
  const params = applyPreset(manifest.params!, manifest.presets![solid ? 1 : 0]!, { locale: solid ? 'zh-CN' : 'en' });
  const scene = new THREE.Scene();
  const players: { skin: PlayerSkin; pose: PlayerPose; object: InstanceType<typeof THREE.Group> }[] = [];
  const items: { id: string; view: string; object: InstanceType<typeof THREE.Group> }[] = [];
  const heads: InstanceType<typeof THREE.Group>[] = [];
  const blocks: string[] = [], cues: number[] = [];
  const labels: { text: string; alpha: number; object: InstanceType<typeof THREE.Group> }[] = [];
  const effects: { fragment: string; uniforms: Parameters<SetupContext['post']>[1]; enabled: boolean }[] = [];
  const post: SetupContext['post'] = (fragment, uniforms) => {
    if (effects.length) throw new Error('同一模板只能注册一次后处理');
    const effect = { fragment, uniforms, enabled: true };
    effects.push(effect);
    return effect;
  };
  const instance = await template.setup({
    THREE, scene, post, params: missing ? { ...params, inDuration: .25, hold: .25, outDuration: .25 } : params,
    stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    resources: {
      player: async (skin: PlayerSkin) => {
        if (missing) return null;
        const actor = { skin, pose: {} as PlayerPose, object: new THREE.Group() };
        players.push(actor);
        return { object: actor.object, setPose(pose: PlayerPose) { actor.pose = pose; } };
      },
      item: async (id: string) => missing ? null : ({ single({ view }: { view: string }) {
        const object = new THREE.Group(); items.push({ id, view, object }); return object;
      } }),
      block: async (id: string) => missing ? null : ({ single() { blocks.push(id); return new THREE.Group(); } }),
      entity: async () => {
        if (missing) return null;
        const object = new THREE.Group(); heads.push(object); return { object };
      },
    },
    text: { create({ text }: { text: string }) {
      const label = { text, alpha: 1, object: new THREE.Group() };
      labels.push(label);
      return { object: label.object, width: 8, setOpacity(a: number) { label.alpha = a; } };
    } },
    audio: { cue(_id: string, t: number) { cues.push(t); } },
  } as unknown as SetupContext);
  const root = scene.children[0]!;
  const background = root.children[0] as InstanceType<typeof THREE.Mesh>;
  const mat = background.material as InstanceType<typeof THREE.ShaderMaterial>;
  function at(frame: number) {
    instance.update(frame / 60);
    scene.updateMatrixWorld(true);
  }
  return { instance, root, players, items, blocks, heads, labels, cues, mat, at, effects };
}

export function portraitTests(card: string, slug: string, template: TemplateModule, lastIndex: number,
  verify: (stage: Awaited<ReturnType<typeof mountPortrait>>) => void, events?: readonly number[]) {
  it(`T-TPL-${card}-1 默认资源、舞台尺寸、关键动作和倒放`, async () => {
    const stage = await mountPortrait(template, slug);
    const { instance, at, root, players, mat } = stage;
    try {
      expect(frameCount(instance.duration, 60)).toBe(lastIndex + 1);
      expect(instance.duration * 60).toBeCloseTo(lastIndex, 8);
      expect(instance.cutTime).toBeNull();
      expect(mat.uniforms.solid!.value).toBe(false);
      expect(players[0]!.skin).toBeNull();
      at(0); expect(root.visible).toBe(false);
      at(lastIndex / 2); expect(root.visible).toBe(true);
      const snapshot = () => players.map(p => [p.pose, ...p.object.matrixWorld.elements]);
      const mid = snapshot();
      const scale = players[0]!.object.matrixWorld.elements[5]!;
      expect(scale).toBeGreaterThan(40);
      expect(scale).toBeLessThan(260);
      at(lastIndex); expect(root.visible).toBe(false);
      at(lastIndex / 2); expect(snapshot()).toEqual(mid);
      verify(stage);
    } finally { instance.dispose?.(); }
  });
  it(`T-TPL-${card}-2 实底写色、缺资源和自定时长`, async () => {
    const { mat, instance, at, cues, root } = await mountPortrait(template, slug, true, true);
    try {
      expect(mat.uniforms.solid!.value).toBe(true);
      expect(mat.colorWrite).toBe(true);
      expect(instance.duration).toBe(.75);
      expect(cues.length).toBeGreaterThanOrEqual(2);
      expect(cues.every(t => t > 0 && t < instance.duration)).toBe(true);
      at(22); expect(root.visible).toBe(true);
      at(45); expect(root.visible).toBe(false);
    } finally { instance.dispose?.(); }
  });
  if (events) {
    it(`T-TPL-${card}-3 两个预设使用相同的时间轴和演员，实底开关只改变背景`, async () => {
      const clear = await mountPortrait(template, slug);
      const solid = await mountPortrait(template, slug, true);
      try {
        expect(clear.mat.uniforms.solid!.value).toBe(false);
        expect(solid.mat.uniforms.solid!.value).toBe(true);
        expect(clear.cues).toEqual(solid.cues);
        expect(clear.cues.every(t => t > 0 && t < clear.instance.duration)).toBe(true);
        for (const frame of [0, Math.floor(lastIndex / 2), lastIndex]) {
          clear.at(frame);
          solid.at(frame);
          expect(solid.root.visible).toBe(frame > 0 && frame < lastIndex);
          expect(clear.root.visible).toBe(solid.root.visible);
          expect(clear.players.map(p => [p.pose, p.object.matrixWorld.elements]))
            .toEqual(solid.players.map(p => [p.pose, p.object.matrixWorld.elements]));
        }
      } finally { clear.instance.dispose?.(); solid.instance.dispose?.(); }
    });
    it(`T-TPL-${card}-4 事件前后逐帧跳转，帧号、人物矩阵、遮罩和文字稳定`, async () => {
      const s = await mountPortrait(template, slug);
      try {
        const sample = (f: number) => {
          s.at(f);
          expect(s.mat.uniforms.frame!.value).toBeCloseTo(f, 8);
          return {
            visible: s.root.visible, open: s.mat.uniforms.open!.value,
            actors: s.players.map(p => [p.pose, ...p.object.matrixWorld.elements]),
            labels: s.labels.map(l => [l.text, l.alpha, l.object.parent!.visible, ...l.object.matrixWorld.elements]),
          };
        };
        for (const f of events) {
          const before = [f - 1, f, f + 1].map(sample);
          s.at(0);
          s.at(lastIndex);
          expect([f + 1, f, f - 1].map(sample)).toEqual(before.reverse());
        }
      } finally { s.instance.dispose?.(); }
    });
  }
}
