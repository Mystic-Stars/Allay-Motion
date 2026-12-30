// 检查器里特效图层的内容（docs/animation-editor.md 第 13 节）。没写进图层的数值显示这种特效的缺省值。
import { BlockPicker, BooleanField, ColorField, EnumField, ScrubNumberField, SeedField, TextureField } from '@allay/ui/editor';
import { Switch } from '@allay/ui/components/switch';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FX_COLORS, FX_DEFAULTS, FX_FIELDS, FX_KINDS, FX_PARTS, fxNumbers, hasParticles, isBurst, isRainfall, MAX_FX_PARTICLES, MAX_SPLASHES, MAX_WEATHER_DROPS, ROPE_STYLES, usesBlock, type FxKind, type FxNumbers } from '../../../shared/animation/fx';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { fxTargets, sceneOf } from '../../../shared/animation/scene3d';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import type { FieldName } from './AnimPropsPanel';
import { ropePart, socketsOf } from '../../../shared/animation/roles';
import { isHost } from '../../../shared/animation/attach';
import { useModelBones } from '../models/modelBones';
import { partName } from './AttachFields';
import { Row } from './InspectorFields';
import { ExplosionAudio } from './ExplosionAudio';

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
  splash: { min: 0, max: MAX_SPLASHES, step: 10 },
  overcast: { min: 0, max: 1, step: 0.05 },
  flash: { min: 0, max: 8, step: 0.1 },
  every: { min: 0, max: 60, step: 0.1 },
};

/** 绳子的一头接在角色、模型上时，接在它的哪个部位 */
function RopePart({ doc, on, value, label, testId, onChange }: { doc: AnimationDoc; on: string | undefined; value: string | undefined; label: string; testId: string; onChange(part: string | undefined): void }) {
  const { t } = useTranslation();
  const host = doc.layers.find((l) => l.id === on);
  const bones = useModelBones(host?.type === 'model' ? host.model : '');
  if (!isHost(host)) return null;
  const parts: string[] = host.type === 'model' ? bones.map((b) => b.name) : socketsOf(host);
  return (
    <Row label={label}>
      <EnumField value={value ?? NONE} label={label} testId={testId} options={[{ value: NONE, label: t('anim.fx.whole') }, ...parts.map((p) => ({ value: p, label: partName(t, host, p) }))]} onChange={(v) => onChange(v === NONE ? undefined : v)} />
    </Row>
  );
}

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
  const weather = isRainfall(layer.kind);
  const bolt = layer.kind === 'lightning';
  const particles = hasParticles(layer.kind);
  const integer = (k: keyof FxNumbers) => k === 'count' || k === 'splash';
  /** 同一个数值在不同的特效里叫法不同 */
  const nameOf = (k: keyof FxNumbers) => {
    if (k === 'size' && (rope || weather || bolt)) return 'block1';
    if (weather && (k === 'count' || k === 'radius')) return k === 'count' ? 'drops' : 'around';
    if (bolt && k === 'reach') return 'high';
    if (beam && (k === 'speed' || k === 'size')) return k === 'speed' ? 'scroll' : 'width';
    return k === 'count' && !burst ? 'alive' : k;
  };
  const burst = isBurst(layer);
  const values = fxNumbers(layer);
  // 换种类时回到那种特效的缺省值：烟的重力、大小放到光束上没有意义
  const pick = (kind: FxKind) => set({ kind, texture: undefined, lit: undefined, rope: undefined, start: undefined, startPart: undefined, targetPart: undefined, ground: undefined, block: kind === 'debris' ? 'minecraft:stone' : kind === 'step' ? 'minecraft:grass_block' : undefined, state: undefined, ...Object.fromEntries(Object.keys(FX_DEFAULTS[kind]).map((k) => [k, undefined])), color: FX_COLORS[kind].color, colorTo: FX_COLORS[kind].colorTo });
  /** 换了接着的图层：部位换成新图层的缺省部位 */
  const tie = (end: 'start' | 'target', id: string) => {
    const on = doc.layers.find((l) => l.id === id);
    set({ [end]: on?.id, ...(rope && { [`${end}Part`]: on && ropePart(on) }) });
  };
  const targets = weather ? [] : fxTargets(doc, layer.id);
  const fields = FX_FIELDS[layer.kind].filter((k) => (k !== 'reach' || bolt || !layer.target) && ((k !== 'splash' && k !== 'overcast' && k !== 'flash') || sceneOf(doc, layer.id) !== null));
  const lit = layer.lit ?? (rope || weather || (hasParticles(layer.kind) && FX_PARTS[layer.kind].at(-1)!.lit));
  return (
    <>
      <Row label={label('kind')}>
        <EnumField value={layer.kind} label={label('kind')} testId="anim-fx-kind" options={FX_KINDS.map((k) => ({ value: k, label: label(`kinds.${k}`) }))} onChange={(v) => pick(FX_KINDS.find((k) => k === v) ?? 'explosion')} />
      </Row>
      {layer.kind === 'explosion' && !doc.cover && <ExplosionAudio key={layer.id} layer={layer.id} />}
      {usesBlock(layer.kind) && (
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
          <EnumField value={layer.start ?? NONE} label={label('start')} testId="anim-fx-start" options={[{ value: NONE, label: label('itself') }, ...targets.map((l) => ({ value: l.id, label: l.name }))]} onChange={(v) => tie('start', v)} />
        </Row>
      )}
      {rope && <RopePart doc={doc} on={layer.start} value={layer.startPart} label={label('startPart')} testId="anim-fx-start-part" onChange={(v) => set({ startPart: v })} />}
      {targets.length > 0 && (
        <Row label={label(rope ? 'end' : beam ? 'aim' : bolt ? 'strike' : 'target')}>
          <EnumField value={layer.target ?? NONE} label={label(rope ? 'end' : beam ? 'aim' : bolt ? 'strike' : 'target')} testId="anim-fx-target" options={[{ value: NONE, label: label('noTarget') }, ...targets.map((l) => ({ value: l.id, label: l.name }))]} onChange={(v) => tie('target', v)} />
        </Row>
      )}
      {rope && <RopePart doc={doc} on={layer.target} value={layer.targetPart} label={label('targetPart')} testId="anim-fx-target-part" onChange={(v) => set({ targetPart: v })} />}
      {fields.map((k) => (
        <Row key={k} label={label(nameOf(k))}>
          <ScrubNumberField value={values[k]} {...RANGE[k]} {...(k === 'count' && weather && { max: MAX_WEATHER_DROPS, step: 50 })} label={label(nameOf(k))} testId={`anim-fx-${k}`} onChange={(v) => set({ [k]: integer(k) ? Math.round(v) : v })} />
        </Row>
      ))}
      <Row label={t('anim.props.color')} bind={bind('color', t('anim.props.color'))}>
        <ColorField value={r.color} onChange={(v) => field('color', v)} label={t('anim.props.color')} testId="anim-fx-color" />
      </Row>
      {particles && (
        <Row label={label('colorTo')}>
          <div className="flex h-7 items-center gap-2">
            <Switch checked={!!layer.colorTo} onCheckedChange={(on) => set({ colorTo: on ? '#FF5A1F' : undefined })} aria-label={label('colorTo')} data-testid="anim-fx-color-to" />
            {layer.colorTo && <ColorField value={layer.colorTo} onChange={(v) => set({ colorTo: v })} label={label('colorTo')} />}
          </div>
        </Row>
      )}
      {(particles || beam || layer.rope === 'chain') && <Row label={label('texture')}>
        <TextureField value={layer.texture ?? ''} onChange={(v) => set({ texture: v || undefined })} allowFile={false} label={label('texture')} testId="anim-fx-texture" />
      </Row>}
      {particles && !burst && (
        <Row label={label('prewarm')}>
          <BooleanField value={layer.prewarm === true} onChange={(v) => set({ prewarm: v || undefined })} label={label('prewarm')} testId="anim-fx-prewarm" />
        </Row>
      )}
      {layer.kind === 'rain' && sceneOf(doc, layer.id) !== null && (
        <Row label={label('ground')}>
          <BooleanField value={layer.ground === true} onChange={(v) => set({ ground: v || undefined })} label={label('ground')} testId="anim-fx-ground" />
        </Row>
      )}
      {!beam && !bolt && sceneOf(doc, layer.id) !== null && (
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
