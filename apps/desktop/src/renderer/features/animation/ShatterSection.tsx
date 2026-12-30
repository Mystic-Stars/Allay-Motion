// 检查器里的“碎裂”一组（docs/animation-editor.md 第 14 节）：方块、物品、文字、结构、模型在某一刻碎开。
import { ScrubNumberField, SeedField } from '@allay/ui/editor';
import { Switch } from '@allay/ui/components/switch';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { propValue } from '../../../shared/animation/edit';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { ShatterSchema, type Layer, type Shatter } from '../../../shared/animation/schema';
import { easeEval } from './easeEval';
import { Group, patchLayer, Row } from './InspectorFields';
import { checkStructureLayers, structureIssueText, type StructureIssue } from '../../engine-host/structure-check';
import { useProjectStore } from '../../stores/projectStore';
import { currentStamp } from '../../stores/resourceStore';
import { notify } from '../../stores/noticeStore';

type Shatterable = Extract<Layer, { type: 'block' | 'item' | 'text' | 'structure' | 'model' }>;
type NumberKey = 'at' | 'pieces' | 'speed' | 'lift' | 'gravity' | 'spin' | 'bounce' | 'ground' | 'life';
const RANGE: Record<NumberKey, { min: number; max: number; step: number }> = {
  at: { min: 0, max: 300, step: 0.05 },
  pieces: { min: 1, max: 30, step: 1 },
  speed: { min: 0, max: 20000, step: 10 },
  lift: { min: 0, max: 20000, step: 10 },
  gravity: { min: 0, max: 20000, step: 10 },
  spin: { min: 0, max: 3600, step: 10 },
  bounce: { min: 0, max: 0.9, step: 0.05 },
  ground: { min: -100000, max: 100000, step: 1 },
  life: { min: 0.1, max: 300, step: 0.1 },
};

export function canShatter(layer: Layer): layer is Shatterable {
  return layer.type === 'block' || (layer.type === 'item' && !layer.mode) || layer.type === 'text' || layer.type === 'structure' || layer.type === 'model';
}

/** 打开“落地”时地面先放在图层碎开那一刻的底边 */
function bottom(at: number, resolved: ResolvedLayer): number {
  const y = propValue(resolved, 'y', (resolved.from ?? 0) + at, easeEval);
  // 结构和模型的原点通常就在底面
  if (resolved.type === 'structure' || resolved.type === 'model') return Math.round(y);
  if (resolved.type === 'text') return Math.round(y - (resolved.size * 9 * resolved.text.split('\n').length) / 2);
  return Math.round(y - ('size' in resolved && typeof resolved.size === 'number' ? resolved.size : 0) / 2);
}

export function ShatterSection({ layer, resolved }: { layer: Shatterable; resolved: ResolvedLayer }) {
  const { t } = useTranslation();
  const s = layer.shatter;
  const label = (key: string) => t(`anim.shatter.${key}`);
  const blocked = !s && (!!layer.repeat || (layer.type === 'text' && !!layer.chars));
  const pending = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  const [issue, setIssue] = useState<StructureIssue | null>(null);
  useEffect(() => () => pending.current?.abort(), [layer.id]);
  const toggle = async (on: boolean) => {
    setIssue(null);
    const { template, params, revision } = useProjectStore.getState();
    if (on && resolved.type === 'structure' && resolved.structure && template?.animation) {
      const stamp = currentStamp();
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      setChecking(true);
      try {
        const [problem] = await checkStructureLayers(template, controller.signal, params, undefined, layer.id);
        if (controller.signal.aborted) return;
        if (revision !== useProjectStore.getState().revision || stamp !== currentStamp()) {
          notify('info', t('worldFlow.changed'));
          return;
        }
        if (problem?.code === 'budget') {
          setIssue(problem);
          notify('error', t('worldFlow.blocked', { name: problem.name }));
          return;
        }
        // 缺了素材也允许编辑图层，只有确定超出预算才拦住这次开关。
        if (problem) notify('error', structureIssueText(problem));
      } catch {
        if (!controller.signal.aborted) notify('error', t('worldFlow.failed', { name: layer.name }));
        return;
      } finally {
        if (pending.current === controller) {
          pending.current = null;
          setChecking(false);
        }
      }
    }
    patchLayer(layer.id, { shatter: on ? ShatterSchema.parse({}) : undefined });
  };
  const patch = (fields: Partial<Shatter>) => s && patchLayer(layer.id, { shatter: Object.fromEntries(Object.entries({ ...s, ...fields }).filter(([, v]) => v !== undefined)) });
  const number = (key: NumberKey, value: number) => (
    <Row key={key} label={label(key)}>
      <ScrubNumberField value={value} {...RANGE[key]} label={label(key)} testId={`anim-shatter-${key}`} onChange={(v) => patch({ [key]: key === 'pieces' ? Math.round(v) : v })} />
    </Row>
  );
  const toggled = (key: 'ground' | 'life', first: number) => (
    <Row label={label(key)}>
      <div className="flex h-7 items-center gap-2">
        <Switch checked={s?.[key] !== undefined} onCheckedChange={(on) => patch({ [key]: on ? first : undefined })} aria-label={label(key)} data-testid={`anim-shatter-${key}-on`} />
        {s?.[key] !== undefined && <ScrubNumberField value={s[key]} {...RANGE[key]} label={label(key)} testId={`anim-shatter-${key}`} onChange={(v) => patch({ [key]: v })} />}
      </div>
    </Row>
  );
  return (
    <Group id="shatter" title={label('title')} extra={
      <Switch checked={!!s} disabled={blocked || checking} title={blocked ? label('noRepeat') : undefined} aria-label={label('title')} data-testid="anim-shatter" onCheckedChange={(on) => void toggle(on)} />
    }>
      {checking && <p className="text-xs text-fg-muted" role="status">{t('worldFlow.checking')}</p>}
      {issue?.layerId === layer.id && !s && resolved.type === 'structure' && issue.structure === resolved.structure && (
        <p className="text-xs leading-snug text-warning" data-testid="anim-shatter-budget">
          {structureIssueText({ ...issue, shatter: false })}
        </p>
      )}
      {s && (
        <>
          {number('at', s.at)}
          {layer.type !== 'structure' && number('pieces', s.pieces)}
          {number('speed', s.speed)}
          {number('lift', s.lift)}
          {number('gravity', s.gravity)}
          {layer.type !== 'structure' && number('spin', s.spin)}
          {toggled('ground', bottom(s.at, resolved))}
          {s.ground !== undefined && number('bounce', s.bounce)}
          {toggled('life', 2)}
          <Row label={t('anim.repeat.seed')}>
            <SeedField value={s.seed} onChange={(v) => patch({ seed: v })} label={t('anim.repeat.seed')} />
          </Row>
          <p className="pt-1 text-xs leading-snug text-fg-subtle">{label(layer.type === 'structure' ? 'structureHint' : layer.type === 'model' ? 'modelHint' : 'hint')}</p>
        </>
      )}
    </Group>
  );
}
