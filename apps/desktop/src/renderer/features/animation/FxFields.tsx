// 检查器里特效图层的内容（docs/animation-editor.md 第 13 节）。没写进图层的数值显示这种特效的缺省值。
import { BlockPicker, BooleanField, ColorField, EnumField, ScrubNumberField, SeedField, TextureField } from '@allay/ui/editor';
import { Switch } from '@allay/ui/components/switch';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FX_COLORS, FX_DEFAULTS, FX_FIELDS, FX_KINDS, FX_PARTS, fxNumbers, MAX_FX_PARTICLES, ROPE_STYLES, type FxKind, type FxNumbers } from '../../../shared/animation/fx';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { fxTargets, sceneOf } from '../../../shared/animation/scene3d';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import type { FieldName } from './AnimPropsPanel';
import { Row } from './InspectorFields';

/** 没选目标。图层 id 里不会有下划线 */
const NONE = '__none__';
const RANGE: Record<keyof FxNumbers, { min: number; max: number; step: number }> = {
  count: { min: 1, max: MAX_FX_PARTICLES, step: 1 },
  size: { min: 1, max: 4000, step: 1 },
  speed: { min: 0, max: 20000, step: 10 },
  life: { min: 0.05, max: 60, step: 0.05 },
  emit: { min: 0, max: 300, step: 0.05 },
  spread: { min: 0, max: 360, step: 1 },
  radius: { min: 0, max: 20000, step: 1 },
  gravity: { min: -20000, max: 20000, step: 10 },
  drag: { min: 0, max: 20, step: 0.1 },
  reach: { min: 1, max: 100000, step: 10 },
  rest: { min: 0, max: 100000, step: 1 },
};

export function FxFields({ doc, layer, resolved: r, field, bind, set }: {
  doc: AnimationDoc;
  layer: Extract<Layer, { type: 'fx' }>;
  resolved: Extract<ResolvedLayer, { type: 'fx' }>;
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
  set(patch: Record<string, unknown>): void;
}) {
  const { t } = useTranslation();
  const label = (key: string) => t(`anim.fx.${key}`);
  const rope = layer.kind === 'rope';
  const beam = layer.kind === 'beam';
  const burst = layer.kind === 'explosion' || (layer.kind === 'debris' && !layer.emit);
  const values = fxNumbers(layer);
  // 换种类时回到那种特效的缺省值：烟的重力、大小放到光束上没有意义
  const pick = (kind: FxKind) => set({ kind, texture: undefined, lit: undefined, rope: undefined, start: undefined, block: kind === 'debris' ? 'minecraft:stone' : undefined, state: undefined, ...Object.fromEntries(Object.keys(FX_DEFAULTS[kind]).map((k) => [k, undefined])), color: FX_COLORS[kind].color, colorTo: FX_COLORS[kind].colorTo });
  const targets = fxTargets(doc, layer.id);
  const fields = FX_FIELDS[layer.kind].filter((k) => k !== 'reach' || !layer.target);
  const lit = layer.lit ?? (layer.kind === 'rope' || (layer.kind !== 'beam' && FX_PARTS[layer.kind].at(-1)!.lit));
  return (
    <>
      <Row label={label('kind')}>
        <EnumField value={layer.kind} label={label('kind')} testId="anim-fx-kind" options={FX_KINDS.map((k) => ({ value: k, label: label(`kinds.${k}`) }))} onChange={(v) => pick(FX_KINDS.find((k) => k === v) ?? 'explosion')} />
      </Row>
      {layer.kind === 'debris' && (
        <Row label={label('block')}>
          <BlockPicker value={layer.block ?? 'minecraft:stone'} onChange={(v) => set({ block: v, state: undefined })} label={label('block')} testId="anim-fx-block" />
        </Row>
      )}
      {rope && (
        <Row label={label('style')}>
          <EnumField value={layer.rope ?? 'lead'} label={label('style')} testId="anim-fx-rope" options={ROPE_STYLES.map((k) => ({ value: k, label: label(`ropes.${k}`) }))} onChange={(v) => set({ rope: v, block: undefined })} />
        </Row>
      )}
      {rope && targets.length > 0 && (
        <Row label={label('start')}>
          <EnumField value={layer.start ?? NONE} label={label('start')} testId="anim-fx-start" options={[{ value: NONE, label: label('itself') }, ...targets.map((l) => ({ value: l.id, label: l.name }))]} onChange={(v) => set({ start: v === NONE ? undefined : v })} />
        </Row>
      )}
      {targets.length > 0 && (
        <Row label={label(rope ? 'end' : beam ? 'aim' : 'target')}>
          <EnumField value={layer.target ?? NONE} label={label(rope ? 'end' : beam ? 'aim' : 'target')} testId="anim-fx-target" options={[{ value: NONE, label: label('noTarget') }, ...targets.map((l) => ({ value: l.id, label: l.name }))]} onChange={(v) => set({ target: v === NONE ? undefined : v })} />
        </Row>
      )}
      {fields.map((k) => (
        <Row key={k} label={label(rope && k === 'size' ? 'block1' : beam && k === 'speed' ? 'scroll' : beam && k === 'size' ? 'width' : k === 'count' && !burst ? 'alive' : k)}>
          <ScrubNumberField value={values[k]} {...RANGE[k]} label={label(k)} testId={`anim-fx-${k}`} onChange={(v) => set({ [k]: k === 'count' ? Math.round(v) : v })} />
        </Row>
      ))}
      <Row label={t('anim.props.color')} bind={bind('color', t('anim.props.color'))}>
        <ColorField value={r.color} onChange={(v) => field('color', v)} label={t('anim.props.color')} testId="anim-fx-color" />
      </Row>
      {!beam && !rope && (
        <Row label={label('colorTo')}>
          <div className="flex h-7 items-center gap-2">
            <Switch checked={!!layer.colorTo} onCheckedChange={(on) => set({ colorTo: on ? '#FF5A1F' : undefined })} aria-label={label('colorTo')} data-testid="anim-fx-color-to" />
            {layer.colorTo && <ColorField value={layer.colorTo} onChange={(v) => set({ colorTo: v })} label={label('colorTo')} />}
          </div>
        </Row>
      )}
      {(!rope || layer.rope === 'chain') && <Row label={label('texture')}>
        <TextureField value={layer.texture ?? ''} onChange={(v) => set({ texture: v || undefined })} allowFile={false} label={label('texture')} testId="anim-fx-texture" />
      </Row>}
      {!beam && !rope && !burst && (
        <Row label={label('prewarm')}>
          <BooleanField value={layer.prewarm === true} onChange={(v) => set({ prewarm: v || undefined })} label={label('prewarm')} testId="anim-fx-prewarm" />
        </Row>
      )}
      {!beam && sceneOf(doc, layer.id) !== null && (
        <Row label={label('lit')}>
          <BooleanField value={lit} onChange={(v) => set({ lit: v })} label={label('lit')} testId="anim-fx-lit" />
        </Row>
      )}
      {!beam && !rope && (
        <Row label={t('anim.repeat.seed')}>
          <SeedField value={layer.seed} onChange={(v) => set({ seed: v })} label={t('anim.repeat.seed')} />
        </Row>
      )}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{label(`hints.${layer.kind}`)}</p>
    </>
  );
}
