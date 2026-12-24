// 首尾键之外怎么循环（docs/animation-editor.md 3.3、6.6）：选中一个关键帧时改它那条轨道，选中几个时一起改它们所在的轨道。
import { EnumField } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import { isKeyed, LOOP_MODES, type AnimationDoc, type AnimProp } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { Row } from './InspectorFields';

const NONE = 'none';
const MIXED = 'mixed';

export function LoopFields({ doc, refs }: { doc: AnimationDoc; refs: readonly { layer: string; prop: AnimProp }[] }) {
  const { t } = useTranslation();
  const tracks = [...new Map(refs.map(({ layer, prop }) => [`${layer}.${prop}`, { layer, prop }])).values()];
  const usable = tracks.flatMap(({ layer, prop }) => {
    const l = doc.layers.find((x) => x.id === layer);
    const track = l?.props[prop];
    // 只有一个键的轨道是常量，循环不起作用
    return l && !l.locked && !l.links?.[prop] && isKeyed(track) && track.keys.length > 1 ? [track.loop] : [];
  });
  if (usable.length === 0) return null;
  const label = (mode: string) => t(`anim.loop.modes.${mode}`);
  return (
    <>
      {(['before', 'after'] as const).map((side) => {
        const modes = new Set(usable.map((loop) => loop?.[side] ?? NONE));
        const value = modes.size === 1 ? [...modes][0]! : MIXED;
        return (
          <Row key={side} label={t(`anim.loop.${side}`)}>
            <EnumField value={value} label={t(`anim.loop.${side}`)} testId={`anim-loop-${side}`}
              options={[...(value === MIXED ? [MIXED] : []), NONE, ...LOOP_MODES].map((mode) => ({ value: mode, label: label(mode) }))}
              onChange={(mode) => mode !== MIXED && trigger('animSetLoop', { tracks, [side]: mode === NONE ? null : mode })} />
          </Row>
        );
      })}
    </>
  );
}
