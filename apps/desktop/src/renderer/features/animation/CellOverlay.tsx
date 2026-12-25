// 画面上的方块格（docs/animation-editor.md 12.12）：选中一格时用线框框住它（跟着动画动）；挑方块时说一句怎么做。
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Rig } from '@allay/template-sdk';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { notify } from '../../stores/noticeStore';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { previewEngine } from '../preview/previewEngine';
import { trigger } from '../../app/registry';
import i18next from 'i18next';
import { useAnimationUi } from './uiState';

/** 刚改过动画时预览还在装载，问不到东西：等它装好，最多 3 秒 */
async function loaded(): Promise<void> {
  const done = () => usePreviewStore.getState().status.kind === 'ready' && previewEngine.loadedProjectRevision === useProjectStore.getState().revision;
  for (const until = performance.now() + 3000; !done() && performance.now() < until; ) await new Promise((r) => setTimeout(r, 30));
}

/** 画面上这一点（0 到 1）是结构的哪一格，给它加（或选中）方块格图层 */
export async function pickCell(structure: string, point: [number, number]): Promise<void> {
  const from = useAnimationUi.getState().layer;
  await loaded();
  const rig = await previewEngine.rig({ layer: structure, t: useTransportStore.getState().time, point }).catch(() => null);
  if (useAnimationUi.getState().layer !== from) return;
  if (!rig?.block) {
    // 挑方块时点空了：留在挑的状态里，说一声
    if (useAnimationUi.getState().picking) notify('info', i18next.t('anim.cells.missed'));
    return;
  }
  trigger('animAddCell', { layer: structure, at: rig.block.at, state: rig.block.state });
}

/** 八个角之间的十二条边：下标只差一位的两个角 */
const EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [1, 2, 4].filter((bit) => !(i & bit)).map((bit) => [i, i | bit] as const));

export function CellOverlay({ doc, width, height }: { doc: AnimationDoc; width: number; height: number }) {
  const { t } = useTranslation();
  const primary = useAnimationUi((s) => s.layer);
  const picking = useAnimationUi((s) => s.picking);
  const own = doc.layers.find((l) => l.id === primary);
  const cell = own?.type === 'cell' ? own : null;
  const box = useBox(cell?.parent ?? null, cell?.at ?? null);
  return (
    <>
      {box && (
        <svg width={width} height={height} className="pointer-events-none absolute inset-0 overflow-visible" data-testid="anim-stage-cell">
          {EDGES.map(([a, b]) => {
            const [p, q] = [box[a], box[b]];
            return p && q && <line key={`${a}-${b}`} x1={p[0] * width} y1={p[1] * height} x2={q[0] * width} y2={q[1] * height} stroke="var(--mark)" strokeWidth={1.5} />;
          })}
        </svg>
      )}
      {picking && (
        <p className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-surface-1 px-2.5 py-1 text-xs whitespace-nowrap text-foreground" data-testid="anim-stage-picking">{t('anim.cells.picking')}</p>
      )}
    </>
  );
}

/** 这一格现在的八个角：时刻、文档变了重新问引擎，连着变时只问最新的；播放时不画 */
function useBox(layer: string | null, at: readonly [number, number, number] | null): Rig['box'] | null {
  const time = useTransportStore((s) => s.time);
  const playing = useTransportStore((s) => s.playing);
  const status = usePreviewStore((s) => s.status);
  const key = layer && at ? `${layer}|${at.join()}` : '';
  const [found, setFound] = useState<{ key: string; box: Rig['box'] }>({ key: '', box: undefined });
  const wanted = useRef<{ key: string; layer: string; cell: [number, number, number]; t: number } | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    wanted.current = playing || !layer || !at ? null : { key, layer, cell: [...at], t: time };
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      for (let next = wanted.current; next; next = wanted.current) {
        wanted.current = null;
        const { key: k, ...request } = next;
        const rig = await previewEngine.rig(request).catch(() => null);
        if (rig) setFound({ key: k, box: rig.box });
      }
      busy.current = false;
    })();
    // at 每次改文档都是新数组，内容已经在 key 里
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, time, playing, status]);
  useEffect(() => () => void (wanted.current = null), []);
  return key && found.key === key && !playing ? (found.box ?? null) : null;
}
