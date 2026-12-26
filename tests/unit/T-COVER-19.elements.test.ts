import { beforeAll, describe, expect, it } from 'vitest';
import { draftRef, setAnimationText, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { insertCoverElement } from '../../apps/desktop/src/renderer/features/cover/CoverElements';
import { initI18n, SUPPORTED_LANGUAGES } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, redo, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { addCoverElement, ELEMENT_IDS } from '../../apps/desktop/src/shared/animation/cover-elements';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { apply, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';

const blank = () => ({ ...newAnimationDoc('封面', '', { blank: true, duration: 1 }), cover: { t: 0 } });
const wide = { width: 1280, height: 720 };
let i18next: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => { i18next = await initI18n('en'); });

describe('T-COVER-19 可编辑封面元素', () => {
  it('每种元素都能在两种语言、横竖方三种画幅插入、移动和存取，子层跟随根层', () => {
    for (const locale of SUPPORTED_LANGUAGES) for (const output of [wide, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) {
      const label = i18next.getFixedT(locale);
      for (const design of ELEMENT_IDS) {
        const sample = blank();
        const root = addCoverElement(sample, output, design, label);
        expect(sample.layers[0]).toMatchObject({ id: root, pinned: true });
        expect(sample.layers.slice(1).every((l) => l.parent === root)).toBe(true);
        for (const l of sample.layers) {
          expect(l.name).not.toContain('cover.elements.');
          if (l.type === 'text') expect(l.text).not.toContain('cover.elements.');
        }
        const centers = () => layerFrames(resolveDoc(sample), 0, () => (x) => x).map((f) => apply(f.screen, 0, 0));
        const before = centers();
        const props = sample.layers[0]!.props;
        props.x = Number(props.x ?? 0) + 105;
        centers().forEach((p, i) => expect(p.x - before[i]!.x).toBeCloseTo(105));
        expect(parseAnimation(serializeAnimation(sample))).toEqual({ ok: true, doc: sample });
      }
    }
  });

  it('四种标签的文字独立；同一张画布多次插入不重号，也不覆盖原图层', () => {
    const label = i18next.getFixedT('en');
    const doc = blank();
    for (const id of ELEMENT_IDS) addCoverElement(doc, wide, id, label);
    const first = structuredClone(doc.layers);
    expect(first.filter((l) => l.type === 'text').map((l) => l.text)).toEqual(['PLAYER', 'DIG!', 'EP 01', '00:30']);
    for (const id of ELEMENT_IDS) addCoverElement(doc, wide, id, label);
    expect(doc.layers.slice(0, first.length)).toEqual(first);
    expect(new Set(doc.layers.map((l) => l.id)).size).toBe(2 * first.length);
    expect(AnimationDocSchema.parse(doc)).toEqual(doc);
  });

  it('整件元素只占一步撤销，回到主合成并选中新层，保留正在改的无效文档原文', () => {
    const label = i18next.getFixedT('zh-CN');
    const original = AnimationDocSchema.parse({ ...blank(), layers: [{ id: 'box', type: 'group', name: '分组', composite: true, props: {} }] });
    const project = useProjectStore.getState;
    project().reset({ template: sourceFromDoc(draftRef(), original), name: original.name, output: { ...wide, fps: 30 }, handle: null });
    clearHistory();
    useAnimationUi.getState().setInside('box');
    expect(insertCoverElement('timer', label)).toBe(true);
    const changed = project().template!.animation!.doc;
    expect(changed.layers).toHaveLength(4);
    expect(useAnimationUi.getState()).toMatchObject({ layer: changed.layers[1]!.id, inside: null });
    expect(undoInfo().undo?.labelKey).toBe('cover.elements.title');
    undo();
    expect(project().template!.animation!.doc).toEqual(original);
    expect(undoInfo().undo).toBeNull();
    redo();
    expect(project().template!.animation!.doc).toEqual(changed);
    setAnimationText('{');
    expect(insertCoverElement('sparkles', label)).toBe(false);
    expect(project().template!.animation!.text).toBe('{');
  });
});
