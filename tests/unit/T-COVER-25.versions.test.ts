import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptTrusted, useScriptTrust } from '../../apps/desktop/src/renderer/engine-host/anim-script';
import { editDoc, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { editCoverVersion, currentLabel, changeVersion, CoverEditSchema } from '../../apps/desktop/src/renderer/features/cover/versions';
import { checkComposition } from '../../apps/desktop/src/renderer/features/cover/composition';
import { clearHistory, undo, redo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { animationTemplateFiles } from '../../apps/desktop/src/shared/animation/compile';
import { coverDocuments, activeCoverDoc } from '../../apps/desktop/src/shared/animation/cover-versions';
import { reframeCover } from '../../apps/desktop/src/shared/animation/cover-reframe';
import { COVER_IDS, layoutDoc } from '../../apps/desktop/src/shared/animation/cover-layouts';
import { mergeCover } from '../../apps/desktop/src/shared/animation/cover-merge';
import { layerImage, AnimationDocSchema, DOC_PARAM, newAnimationDoc, serializeAnimation, parseAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { animationImageSlots } from '../../apps/desktop/src/shared/project-media';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));

const output = { width: 1280, height: 720, fps: 30 } as const;
const portrait = { width: 1080, height: 1920, fps: 30 } as const;
const ref = { id: 'user.abcdef.animation', version: '0.0.0' };
const draft = () => layoutDoc('one-block', 'AB', output, () => 'text');
const current = () => useProjectStore.getState().template!.animation!.doc;
const revision = () => useProjectStore.getState().revision;
function start(doc: AnimationDoc) {
  useProjectStore.getState().reset({ template: sourceFromDoc(ref, doc), output, name: 'AB', handle: null });
  clearHistory();
}

describe('T-COVER-25 版本与画幅', () => {
  beforeEach(() => { useScriptTrust.setState({ trusted: new Set() }); });
  it('新版本连同输出尺寸只占一步撤销，自动留下上一稿、取帧时间和之后的编辑', () => {
    const original = draft();
    start(original);
    const before = revision();
    expect(editCoverVersion({ op: 'create', revision: before, size: 'vertical', name: 'B' })).toBe('ok');
    expect(currentLabel(current())).toBe('B');
    expect(current().cover?.versions?.[0]).toMatchObject({ id: 'v1', name: 'A', doc: original, ...output });
    expect(useProjectStore.getState().output).toEqual(portrait);
    expect(editCoverVersion({ op: 'switch', revision: before, id: 'v1' })).toBe('busy');
    undo();
    expect(current()).toEqual(original);
    expect(useProjectStore.getState().output).toEqual(output);
    redo();
    expect(editDoc((doc) => { doc.cover!.t = 0.5; doc.layers[0]!.name = 'only-in-B'; })).toBe(true);
    expect(editCoverVersion({ op: 'switch', revision: revision(), id: 'v1' })).toBe('ok');
    expect(currentLabel(current())).toBe('A');
    expect(activeCoverDoc(current())).toEqual(original);
    const saved = current().cover!.versions![0]!;
    expect(saved.doc.cover?.t).toBe(0.5);
    expect(saved.doc.layers[0]!.name).toBe('only-in-B');
    expect(useProjectStore.getState().output).toEqual(output);
    expect(useProjectStore.getState().params[DOC_PARAM]).not.toContain('only-in-B');
    const files = animationTemplateFiles(current(), ref);
    expect(JSON.stringify(files)).not.toContain('only-in-B');
    // 文件只保存 JSON 可表示的值（负零和省略的属性由序列化规范化），重开后再保存要逐字节相同。
    const text = serializeAnimation(current());
    const reopened = parseAnimation(text);
    expect(reopened.ok && serializeAnimation(reopened.doc)).toBe(text);
    const replaced = mergeCover(current(), layoutDoc('duel', 'Duel', output, () => 'x'), 'replace');
    expect(replaced.cover?.versions).toEqual([saved]);
    expect(replaced.cover?.layout?.id).toBe('duel');
    expect(editCoverVersion({ op: 'rename', revision: revision(), name: 'B' })).toBe('duplicate');
    expect(editCoverVersion({ op: 'rename', revision: revision(), name: 'Title' })).toBe('ok');
    expect(editCoverVersion({ op: 'remove', revision: revision(), id: 'v1' })).toBe('ok');
    expect(current().cover?.versions).toEqual([]);
    undo();
    expect(current().cover?.versions?.[0]?.name).toBe('B');
  });

  it('旧封面仍合法。拒绝递归、重复 ID、非法图层、超时刻和额外命令字段', () => {
    const plain = { ...newAnimationDoc('old'), cover: { t: 0.25 } };
    expect(AnimationDocSchema.parse(plain)).toEqual(plain);
    const version = { ...output, id: 'v1', name: 'A', doc: plain };
    const withVersions = (...versions: unknown[]) => ({ ...plain, cover: { t: 0, versions } });
    expect(AnimationDocSchema.safeParse(withVersions(version)).success).toBe(true);
    for (const invalid of [
      withVersions(version, { ...version, name: 'B' }),
      withVersions({ ...version, id: '../x' }),
      withVersions({ ...version, doc: withVersions(version) }),
      withVersions({ ...version, doc: { ...plain, cover: { t: 10 } } }),
      withVersions({ ...version, doc: { ...plain, layers: [...plain.layers, ...plain.layers] } }),
      withVersions(...Array.from({ length: 9 }, (_, i) => ({ ...version, id: 'v' + (i + 1), name: 'Version' + i }))),
    ]) expect(AnimationDocSchema.safeParse(invalid).success).toBe(false);
    expect(CoverEditSchema.safeParse({ op: 'switch', id: 'v1', revision: 1, doc: plain }).success).toBe(false);
    expect(CoverEditSchema.safeParse({ op: 'create', name: 'B', revision: 0, size: 'invalid' }).success).toBe(false);
  });

  it('快照继承本机图片槽，重链只改对应版本，切到外来脚本不等于用户同意运行', () => {
    const doc = draft();
    const code = 'const source = layer("hero");';
    const other = { ...draft(), script: { code } };
    const file = 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    doc.cover!.versions = [{ ...output, id: 'v1', name: 'B', doc: other }];
    expect(coverDocuments(doc).map(({ slot }) => slot)).toEqual(['', 'v1:']);
    const image = animationImageSlots(doc).find((s) => s.slot === '@v1:background')!;
    image.set(file);
    expect(layerImage(other.layers[0]!)?.get()).toBe(file);
    expect(layerImage(doc.layers[0]!)?.get()).not.toBe(file);
    start(doc);
    expect(editCoverVersion({ op: 'switch', id: 'v1', revision: revision() })).toBe('ok');
    expect(current().script?.code).toBe(code);
    expect(scriptTrusted(code)).toBe(false);
    expect(layerImage(current().layers[0]!)?.get()).toBe(file);
  });

  it('内置构图按目标画幅的演员和标题站位重排，保留图层编号、文字、造型、自选照片与分屏遮罩', () => {
    for (const id of COVER_IDS) {
      const wide = layoutDoc(id, 'sample', output, () => 'Wide');
      const expected = layoutDoc(id, 'sample', portrait, () => 'Tall');
      const title = wide.layers.find((l) => l.type === 'text' && l.id === 'title');
      if (title?.type === 'text') title.text = '自定文案';
      const saved = serializeAnimation(wide);
      const result = reframeCover(wide, output, portrait);
      expect(serializeAnimation(wide)).toBe(saved);
      expect(result.layers.map((l) => l.id)).toEqual(wide.layers.map((l) => l.id));
      for (const row of result.layers.filter((l) => l.type === 'player' || l.type === 'text')) {
        const match = expected.layers.find((l) => l.id === row.id)!;
        expect(row.props.x, id).toEqual(match.props.x);
        expect(row.props.y, id).toEqual(match.props.y);
        if (row.id === 'title') expect(row).toMatchObject({ text: '自定文案' });
      }
    }
    const doc = draft();
    const hero = doc.layers.find((l) => l.id === 'hero')!;
    hero.props.x = { keys: [{ t: 0, v: 10 }, { t: 1, v: 20 }] };
    hero.props.headX = 38;
    const title = doc.layers.find((l) => l.id === 'title')!;
    title.locked = true;
    const file = 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    layerImage(doc.layers[0]!)!.set(file);
    const placed = reframeCover(doc, output, portrait);
    expect(placed.layers.find((l) => l.id === 'hero')?.props).toMatchObject({ x: hero.props.x, headX: 38 });
    expect(placed.layers.find((l) => l.id === 'title')).toEqual(title);
    expect(placed.layers[0]).toMatchObject({ image: file, mask: { shape: 'rect' }, props: { x: -270 } });
    expect(placed.layers[1]).toMatchObject({ mask: { shape: 'rect' }, props: { x: 270 } });
    const blocked = { ...doc, script: { code: 'const x = 1;' } };
    expect(reframeCover(blocked, output, portrait)).toBe(blocked);
    expect(changeVersion({ doc, output }, { op: 'create', size: 'vertical', name: 'A', revision: 0 })).toBe('duplicate');
    const mixed = mergeCover(draft(), layoutDoc('duel', 'Duel', output, () => 'x'), 'keep');
    const tall = reframeCover(mixed, output, portrait);
    expect(tall.cover?.layout?.id).toBe('one-block');
    expect(tall.cover?.foreground?.id).toBe('duel');
    expect(tall.layers.find((l) => l.id === 'hero')?.props).toEqual(layoutDoc('duel', 'Duel', portrait, () => 'x').layers.find((l) => l.id === 'hero')?.props);
  });

  it('文字外框提示边缘、裁切和角标遮挡，忽略隐藏图层', () => {
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('proof'), cover: { t: 0 }, layers: [
      { id: 'edge', type: 'text', text: 'A', name: 'edge', props: { x: 900, y: -460 } },
      { id: 'cut', type: 'text', text: 'B', name: 'cut', props: { x: -980 } },
      { id: 'off', type: 'text', text: 'C', name: 'off', hidden: true, props: { y: 600 } },
    ] });
    const check = checkComposition(doc, output, 0, {});
    expect(check).toEqual({ cropped: ['cut'], margin: ['edge'], badge: ['edge'] });
  });
});
