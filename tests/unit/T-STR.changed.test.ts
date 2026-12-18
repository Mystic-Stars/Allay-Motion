// T-STR-IPC-1：测试真实广播和 preload 桥，用内存事件替代 Electron 窗口。
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { subscribeTo } from '../../apps/desktop/src/preload/subscribe';
import { broadcastStructureChanges } from '../../apps/desktop/src/main/structure-events';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';

describe('T-STR-IPC-1 结构事件', () => {
  it('两个活动窗口收到相同 ID，关闭的窗口略过；取消订阅只移除自己的回调', () => {
    const events = new EventEmitter();
    const callbacks = [vi.fn(), vi.fn()] as const;
    const off = callbacks.map((cb) => subscribeTo<string[]>(events, IPC.structures.changed)(cb));
    const windows = [0, 1, 2, 3].map((i) => ({
      isDestroyed: () => i === 2,
      webContents: { isDestroyed: () => i === 3, send: vi.fn((channel: string, ids: string[]) => {
        if (i === 0) events.emit(channel, {}, ids);
      }) },
    }));
    const ids = ['user:' + 'a'.repeat(32), 'user:' + 'b'.repeat(32)];
    broadcastStructureChanges(ids, windows);
    for (const win of windows.slice(0, 2)) expect(win.webContents.send).toHaveBeenCalledWith(IPC.structures.changed, ids);
    for (const win of windows.slice(2)) expect(win.webContents.send).not.toHaveBeenCalled();
    off[0]!();
    broadcastStructureChanges(ids, windows);
    expect(callbacks[0]).toHaveBeenCalledTimes(1);
    expect(callbacks[1]).toHaveBeenCalledTimes(2);
    expect(callbacks[1]).toHaveBeenCalledWith(ids);
    off[1]!();
    expect(events.listenerCount(IPC.structures.changed)).toBe(0);
    expect(() => broadcastStructureChanges(['minecraft:house'], windows)).toThrow();
  });
});
