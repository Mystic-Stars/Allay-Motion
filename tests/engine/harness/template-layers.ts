// 只替换测试页的模板库。和桌面应用相同的静态检查、Worker、离屏合成与取帧链路。
import { EngineHost } from '../../../apps/desktop/src/renderer/engine-host/EngineHost';
import { animationManifest, animationTemplateCode, draftManifest, draftTemplateCode } from '../../../apps/desktop/src/shared/animation/compile';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc } from '../../../apps/desktop/src/shared/animation/schema';
import { resolveScript, TemplateManifestSchema } from '../../../packages/template-sdk/src';
import { FAKE_STAMP, fakeResolveResource } from './fake-resources';

const child = { id: 'user.fixture.square', version: '1.0.0' };
const parent = { id: 'user.fixture.composite', version: '1.0.0' };
const code = `export default {
  setup(ctx) {
    if (ctx.templates || ctx.script !== null || typeof fetch !== 'undefined' || typeof window !== 'undefined') throw new Error('bad child context');
    const T = ctx.THREE;
    const object = new T.Mesh(new T.PlaneGeometry(540, 540), new T.MeshBasicMaterial({color:ctx.params.tint}));
    ctx.scene.add(object);
    ctx.setCamera(ctx.createStageCamera({ fov: 45 }));
    ctx.audio.cue('test:note', 0.5);
    return {duration:2, update(t) {
      object.position.x = (t - 1) * 180;
      object.visible = t > 0 && t < 2;
    }};
  }
}`;
const manifest = TemplateManifestSchema.parse({
  ...child, name: 'Square', formatVersion: 1, category: 'overlay',
  params: [{ key: 'tint', type: 'color', label: 'Tint', default: '#FFFFFF' }],
});

export async function templateLayerFrames() {
  const old = Object.getOwnPropertyDescriptor(window, 'allay');
  let missing = false;
  const read = async (id: string, version: string) => missing || id !== child.id || version !== child.version
    ? null : { code, entry: child, resolved: resolveScript(manifest) };
  Object.defineProperty(window, 'allay', { configurable: true, value: { templates: { read } } });
  const output = { width: 192, height: 108, fps: 20 };
  const settings = { output, resourceStamp: FAKE_STAMP };
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Test', undefined, { blank: true }), duration: 3,
    params: [{ key: 'paint', type: 'color', label: 'Paint', default: '#FF0000' }],
    layers: [
      { id: 'a', type: 'template', name: 'Left', template: child, from: 0, to: 2, paramTypes: { tint: 'color' }, params: { tint: { $param: 'paint' } }, props: { scale: 0.5, x: -360, opacity: 0.5 } },
      { id: 'b', type: 'template', name: 'Right', template: child, from: 1, to: 3, paramTypes: { tint: 'color' }, params: { tint: '#00FF00' }, props: { scale: 0.5, x: 360 } },
    ],
  });
  const params = { [DOC_PARAM]: JSON.stringify(doc) };
  const draft = { ...settings, code: draftTemplateCode(), manifest: draftManifest(doc, parent), params };
  const saved = { ...settings, code: animationTemplateCode(doc), manifest: animationManifest(doc, parent), params: {} };
  const canvas = document.createElement('canvas');
  const options = { resolveResource: fakeResolveResource, strictDeterminism: true };
  const preview = await EngineHost.create({ ...options, mode: 'preview', canvas });
  const host = await EngineHost.create({ ...options, mode: 'export' });
  const render = (n: number, subframes = 1) => host.renderFrame(n, { subframes, shutterAngle: 180 });
  const pixel = (p: Uint8Array, x: number) => Array.from(p.slice((54 * output.width + x) * 4, (54 * output.width + x) * 4 + 4));
  try {
    await preview.resize(output.width, output.height);
    const first = await preview.load(draft);
    const second = await host.load(saved);
    const shown = await preview.readPreview(1.5);
    const out = await render(30);
    const early = await render(10);
    const late = await render(50);
    const again = await render(30);
    let delta = 0;
    for (let i = 0; i < out.length; i += 4) {
      const a = out[i + 3]!;
      delta = Math.max(delta, Math.abs(a - shown[i + 3]!));
      for (let c = 0; c < 3; c++) delta = Math.max(delta, Math.abs(shown[i + c]! - Math.round(out[i + c]! * a / 255)));
    }
    const blur = await render(22, 8);
    await host.load(draft);
    const same = await render(22, 8);
    await preview.setParams({ ...params, paint: '#0000FF' });
    const updated = await preview.readPreview(1.5);
    missing = true;
    const warned = await preview.load(draft);
    let refused = false;
    try { await host.load(saved); } catch (e) { refused = String(e).includes('missing layer template'); }
    return {
      delta, stable: again.every((v, i) => v === out[i]), sameBlur: same.every((v, i) => v === blur[i]),
      left: pixel(out, 64), right: pixel(out, 127), center: pixel(out, 96), early: pixel(early, 127), late: pixel(late, 64),
      updatedLeft: pixel(updated, 64), updatedRight: pixel(updated, 127),
      previewCues: first.audioCues.map((c) => c.at), savedCues: second.audioCues.map((c) => c.at), warnings: warned.warnings, refused,
    };
  } finally {
    host.dispose();
    preview.dispose();
    if (old) Object.defineProperty(window, 'allay', old);
    else Reflect.deleteProperty(window, 'allay');
  }
}
