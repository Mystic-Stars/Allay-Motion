import type { IpcRendererEvent } from 'electron';

interface EventSource<T> {
  on(channel: string, listener: (event: IpcRendererEvent, payload: T) => void): void;
  removeListener(channel: string, listener: (event: IpcRendererEvent, payload: T) => void): void;
}

export function subscribeTo<T>(ipcRenderer: EventSource<T>, channel: string) {
  return (callback: (payload: T) => void): (() => void) => {
    if (typeof callback !== 'function') throw new TypeError('callback must be a function');
    const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => {
      ipcRenderer.removeListener(channel, listener);
    };
  };
}
