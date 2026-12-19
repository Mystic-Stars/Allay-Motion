// 拖动时的写入节流（2026-12-16）：每次写工程都会让预览重新取样，拖动游戏时间条、拖数值框时按间隔合并，
// 松手、离开或卸载时 flush 写入最后的值，保证落点准确。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

/** 写工程的间隔（毫秒）：拖动时大约每秒 8 次 */
export const DRAG_WRITE_MS = 120;

export interface Throttled<T> {
  (value: T): void;
  /** 立刻写入还没写的值 */
  flush(): void;
  /** 丢弃还没写的值 */
  cancel(): void;
}

/** 首次立即写，之后每 ms 毫秒最多写一次，只写最后的值 */
export function throttleLatest<T>(write: (value: T) => void, ms: number): Throttled<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { value: T } | null = null;
  const fire = () => {
    timer = null;
    if (!pending) return;
    const { value } = pending;
    pending = null;
    write(value);
    timer = setTimeout(fire, ms);
  };
  const call = ((value: T) => {
    pending = { value };
    if (timer === null) fire();
  }) as Throttled<T>;
  call.flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (pending) {
      const { value } = pending;
      pending = null;
      write(value);
    }
  };
  call.cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    pending = null;
  };
  return call;
}

/**
 * 界面先显示拖动中的值，按间隔写进工程。返回 [显示的值, 改值, 立刻写入]。
 * 写入后草稿清掉，回到工程里的值（工程可能按自己的规则收紧了它）；卸载时写入还没写的值
 */
export function useThrottledWrite<T>(value: T, write: (value: T) => void, ms = DRAG_WRITE_MS): [T, (value: T) => void, () => void] {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const writeRef = useRef(write);
  useLayoutEffect(() => {
    writeRef.current = write;
  });
  const throttled = useMemo(
    () =>
      throttleLatest<T>((v) => {
        writeRef.current(v);
        setDraft((d) => (d && Object.is(d.value, v) ? null : d));
      }, ms),
    [ms],
  );
  useEffect(() => () => throttled.flush(), [throttled]);
  const set = (v: T) => {
    setDraft({ value: v });
    throttled(v);
  };
  return [draft ? draft.value : value, set, throttled.flush];
}
