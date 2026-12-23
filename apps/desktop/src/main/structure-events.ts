import { IPC } from '../shared/ipc-channels';
import { StructureChangedIdsSchema } from '../shared/structures';
import { ModelChangedIdsSchema } from '../shared/models';
import { SkinChangedIdsSchema } from '../shared/skins';

import { VideoChangedIdsSchema } from '../shared/videos';

interface ChangeWindow {
  isDestroyed(): boolean;
  webContents: { isDestroyed(): boolean; send(channel: string, ids: string[]): void };
}

export function broadcastStructureChanges(ids: string[], windows: readonly ChangeWindow[]): void {
  broadcast(IPC.structures.changed, StructureChangedIdsSchema.parse(ids), windows);
}

export function broadcastSkinChanges(ids: [string], windows: readonly ChangeWindow[]): void {
  broadcast(IPC.skins.changed, SkinChangedIdsSchema.parse(ids), windows);
}

export function broadcastModelChanges(ids: [string], windows: readonly ChangeWindow[]): void {
  broadcast(IPC.models.changed, ModelChangedIdsSchema.parse(ids), windows);
}

export function broadcastVideoChanges(ids: [string], windows: readonly ChangeWindow[]): void {
  broadcast(IPC.videos.changed, VideoChangedIdsSchema.parse(ids), windows);
}

function broadcast(channel: string, payload: string[], windows: readonly ChangeWindow[]): void {
  for (const win of windows) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
  }
}
