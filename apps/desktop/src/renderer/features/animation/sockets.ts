// 挂在部位上的图层：部位现在在哪里要问引擎（docs/animation-editor.md 6.27）。画面上的选框、对齐、挂上和取下都从这里拿。
import { useEffect, useMemo, useRef } from 'react';
import { create } from 'zustand';
import type { AnimationDoc } from '../../../shared/animation/schema';
import type { MeasuredBounds, SocketMatrix } from '../../../shared/animation/stage-geometry';
import { usePreviewStore } from '../../stores/previewStore';
import { useTransportStore } from '../../stores/transportStore';
import { previewEngine } from '../preview/previewEngine';
import { useStage } from './stageTools';
import { originalRig } from './originalRig';

export type Sockets = Readonly<Record<string, SocketMatrix>>;
const NONE: Sockets = {};
const useSockets = create<{ at: Sockets }>(() => ({ at: NONE }));

/** 引擎量出来的内容大小，加上挂着的图层各自的部位在哪里 */
export function withSockets(measured: MeasuredBounds, sockets: Sockets): MeasuredBounds {
  if (sockets === NONE) return measured;
  return { ...measured, ...Object.fromEntries(Object.entries(sockets).map(([id, socket]) => [id, { ...measured[id], socket }])) };
}
export const measuredNow = (): MeasuredBounds => withSockets(usePreviewStore.getState().contentBounds, useSockets.getState().at);

const attached = (doc: AnimationDoc | undefined) => doc?.layers.filter((l) => l.attach !== undefined && l.parent !== undefined) ?? [];

/** 主时间轴 t 时刻，各个挂着的图层的部位在哪里；extra 是另外要问的一个。没装好、量不出来的不在里面 */
export async function readSockets(doc: AnimationDoc | undefined, t: number, extra?: { host: string; part: string }): Promise<{ sockets: Sockets; extra: SocketMatrix | null }> {
  const asks = attached(doc).map((l) => ({ id: l.id as string | null, host: l.parent!, part: l.attach! }));
  if (extra) asks.push({ id: null, ...extra });
  const sockets: Record<string, SocketMatrix> = {};
  let found: SocketMatrix | null = null;
  for (const host of new Set(asks.map((a) => a.host))) {
    const mine = asks.filter((a) => a.host === host);
    const anchors = [...new Set(mine.map((a) => a.part))].slice(0, 256);
    const proxy = useStage.getState().proxy;
    const request = { layer: host, t, anchors };
    const actual = doc && extra?.host === host && proxy && 'hide' in proxy && proxy.overrides?.get(host)?.quality === 'box';
    const rig = await (actual ? originalRig(doc, request) : previewEngine.rig(request)).catch(() => null);
    for (const a of mine) {
      const m = rig?.anchors?.[anchors.indexOf(a.part)];
      if (!m) continue;
      if (a.id === null) found = m;
      else sockets[a.id] = m;
    }
  }
  return { sockets, extra: found };
}

/** 画面上的选框用：时刻、文档变了重新问，连着变时只问最新的；播放时不问 */
export function useMeasured(doc: AnimationDoc | undefined): MeasuredBounds {
  const measured = usePreviewStore((s) => s.contentBounds);
  const status = usePreviewStore((s) => s.status);
  const time = useTransportStore((s) => s.time);
  const playing = useTransportStore((s) => s.playing);
  const at = useSockets((s) => s.at);
  const wanted = useRef<{ doc: AnimationDoc; time: number } | null>(null);
  const busy = useRef(false);
  const any = attached(doc).length > 0;
  useEffect(() => {
    if (!any) {
      wanted.current = null;
      if (useSockets.getState().at !== NONE) useSockets.setState({ at: NONE });
      return;
    }
    wanted.current = playing || !doc ? null : { doc, time };
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      for (let next = wanted.current; next; next = wanted.current) {
        wanted.current = null;
        const { sockets } = await readSockets(next.doc, next.time);
        useSockets.setState({ at: sockets });
      }
      busy.current = false;
    })();
  }, [any, doc, time, playing, status]);
  useEffect(() => () => void (wanted.current = null), []);
  return useMemo(() => withSockets(measured, at), [measured, at]);
}
