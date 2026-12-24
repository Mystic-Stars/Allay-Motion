// 长列表只画看得见的行（docs/animation-editor.md 6.24）：几百个图层时，大纲和时间轴的切换、选中都不用等整张列表重画。
// 行数少时全部照画，和不分窗时一模一样。
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** 行数到这么多才分窗 */
export const WINDOW_FROM = 80;
/** 看得见的部分上下各多画多少像素：滚动时不露白，框选、吸附也够得着边上 */
const OVERSCAN = 320;

export interface RowWindow {
  start: number;
  end: number;
  /** 前后没画的行占的高度 */
  before: number;
  after: number;
  /** 把第 i 行滚进可见范围；本来就看得见时不动 */
  reveal(i: number): void;
}

const scrollParent = (el: HTMLElement): HTMLElement => {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return document.documentElement;
};

/** 第一个底边在 y 之下的行 */
function rowAt(offsets: readonly number[], y: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1]! > y) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** offsets 是每一行的顶边，最后多一项总高度；sticky 是列表上方钉住的表头高度 */
export function useRowWindow(list: RefObject<HTMLElement | null>, offsets: readonly number[], sticky = 0): RowWindow {
  const n = offsets.length - 1;
  const on = n >= WINDOW_FROM;
  const [view, setView] = useState({ top: 0, bottom: 1200 });
  const scroller = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!on || !el) return undefined;
    const parent = scrollParent(el);
    scroller.current = parent;
    const measure = () => {
      const top = parent.getBoundingClientRect().top - el.getBoundingClientRect().top;
      setView((v) => {
        const next = { top, bottom: top + parent.clientHeight };
        // 多画的部分还够用就不重画
        return next.top >= v.top - OVERSCAN / 2 && next.bottom <= v.bottom + OVERSCAN / 2 && Math.abs(next.bottom - next.top - (v.bottom - v.top)) < OVERSCAN / 2 ? v : next;
      });
    };
    measure();
    parent.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => {
      parent.removeEventListener('scroll', measure);
      ro.disconnect();
    };
  }, [on, list]);
  const reveal = useCallback(
    (i: number) => {
      const el = list.current;
      if (!el || i < 0 || i >= n) return;
      const parent = scrollParent(el);
      const base = el.getBoundingClientRect().top - parent.getBoundingClientRect().top;
      const top = base + offsets[i]!;
      const bottom = base + offsets[i + 1]!;
      if (top < sticky) parent.scrollTop += top - sticky;
      else if (bottom > parent.clientHeight) parent.scrollTop += bottom - parent.clientHeight;
    },
    [list, offsets, n, sticky],
  );
  if (!on) return { start: 0, end: n, before: 0, after: 0, reveal };
  const start = rowAt(offsets, Math.max(0, view.top - OVERSCAN));
  const end = Math.min(n, rowAt(offsets, view.bottom + OVERSCAN) + 1);
  return { start, end, before: offsets[start]!, after: offsets[n]! - offsets[end]!, reveal };
}
