// 检查器里方块格图层的内容（docs/animation-editor.md 12.12）：是哪一格、一键打开关上、换成别的方块；结构图层上的“选一个方块”。
import { BlockPicker, ScrubNumberField } from '@allay/ui/editor';
import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { parseBlockState } from '@allay/assets';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { blockStateOf, CELL_MOTIONS, openingOfLayer, stateAt } from '../../../shared/animation/cells';
import { formatStateProps } from '../../../shared/animation/scene3d';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { loadStructureForEngine, type EngineStructure } from '../../engine-host/structure-client';
import { useResourceStore } from '../../stores/resourceStore';
import { blockTitle, structureOfLayer } from './commands';
import { Row } from './InspectorFields';
import { BlockStateRow } from './SceneFields';
import { useAnimationUi } from './uiState';

/** 这个结构的内容；还没读到时为 undefined，读不到时为 null */
function useStructureData(id: string | null): EngineStructure['data'] | null | undefined {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const [found, setFound] = useState<{ key: string; data: EngineStructure['data'] | null } | null>(null);
  const key = `${stamp}|${id}`;
  useEffect(() => {
    let alive = true;
    if (id) void loadStructureForEngine(id).then((s) => alive && setFound({ key, data: s?.data ?? null }));
    return () => {
      alive = false;
    };
  }, [id, key]);
  return id && found?.key === key ? found.data : id ? undefined : null;
}

/** 打开、关上（能开合的方块）；hide 为真时还有隐藏、出现 */
export function MotionRow({ layer, data = null, hide = false }: { layer: Layer; data?: EngineStructure['data'] | null; hide?: boolean }) {
  const { t } = useTranslation();
  const opens = openingOfLayer(layer, data) !== null;
  const motions = CELL_MOTIONS.filter((m) => (m === 'open' || m === 'close' ? opens : hide));
  if (motions.length === 0) return null;
  return (
    <Row label={t('anim.cells.motion')}>
      <div className="grid grid-cols-2 gap-[5px]">
        {motions.map((m) => (
          <Button key={m} size="sm" variant="secondary" data-testid={`anim-cell-${m}`} onClick={() => trigger('animBlockMotion', { layer: layer.id, motion: m })}>{t(`anim.cells.motions.${m}`)}</Button>
        ))}
      </div>
    </Row>
  );
}

export function PickCellRow({ layer }: { layer: Extract<Layer, { type: 'structure' }> }) {
  const { t } = useTranslation();
  const picking = useAnimationUi((s) => s.picking === layer.id);
  if (!layer.structure) return null;
  return (
    <>
      <Button size="sm" variant="secondary" className="w-full" aria-pressed={picking} disabled={layer.locked === true || !!layer.repeat} data-testid="anim-pick-cell" onClick={() => trigger('animPickCell', { layer: layer.id })}>
        {t(picking ? 'common.cancel' : 'anim.cells.pick')}
      </Button>
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t(layer.repeat ? 'anim.cells.errors.repeat' : 'anim.cells.pickHint')}</p>
    </>
  );
}

export function CellFields({ doc, layer, set }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'cell' }>; set(patch: Record<string, unknown>): void }) {
  const { t } = useTranslation();
  const data = useStructureData(structureOfLayer(doc, layer.id));
  const here = data ? stateAt(data, layer.at) : null;
  const block = here && parseBlockState(here)?.name;
  const shown = data ? parseBlockState(blockStateOf(layer, data) ?? '')?.name : layer.block;
  const nothing = !block || block === 'minecraft:air';
  return (
    <>
      <Row label={t('anim.cells.at')}>
        <div className="grid grid-cols-3 gap-[5px]">
          {(['X', 'Y', 'Z'] as const).map((axis, k) => (
            <ScrubNumberField key={axis} value={layer.at[k]!} min={0} max={(data?.size[k] ?? 1024) - 1} step={1} label={`${t('anim.cells.at')} ${axis}`} testId={`anim-cell-at-${axis.toLowerCase()}`} onChange={(v) => set({ at: layer.at.map((old, i) => (i === k ? Math.round(v) : old)) })} />
          ))}
        </div>
      </Row>
      {data && (
        <Row label={t('anim.cells.block')}>
          <span className="block truncate text-sm" title={here ?? undefined} data-testid="anim-cell-block">{here === null ? t('anim.cells.outside') : nothing ? t('anim.cells.empty') : blockTitle(here)}</span>
        </Row>
      )}
      <MotionRow layer={layer} data={data ?? null} hide />
      <Row label={t('anim.cells.replace')}>
        <div className="flex h-7 items-center gap-2">
          <Switch checked={!!layer.block} onCheckedChange={(on) => set(on ? { block: nothing ? 'minecraft:stone' : block, state: undefined } : { block: undefined, state: undefined })} aria-label={t('anim.cells.replace')} data-testid="anim-cell-replace" />
          {layer.block && <div className="min-w-0 flex-1"><BlockPicker value={layer.block} onChange={(v) => set({ block: v, state: undefined })} label={t('anim.cells.replace')} testId="anim-cell-block-picker" /></div>}
        </div>
      </Row>
      {shown && shown !== 'minecraft:air' && <BlockStateRow block={shown} key={`${layer.id}.${shown}.${formatStateProps(layer.state)}`} state={layer.state} set={set} />}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.cells.hint')}</p>
    </>
  );
}
