// 结构编辑器视口的 Worker（docs/structures.md 13.3）：只画编辑中的结构，不装载任何模板代码。
// 和引擎 Worker 一样先删掉联网和存储相关的全局，再用 Comlink 暴露视口。
import { removeNetworkGlobals, StructureView, type IconSheet, type ViewCamera, type ViewEdits, type Worn } from '@allay/engine';
import { waitForWebGL2 } from '@allay/engine/webgl-ready';
import type { CreativeStack } from '@allay/assets';
import type { ResourceKind, ResourcePayload, SkinValue } from '@allay/template-sdk';
import * as Comlink from 'comlink';

removeNetworkGlobals(self);

const view = new StructureView();

export interface StructureViewApi {
  init(canvas: OffscreenCanvas, width: number, height: number, pixelRatio: number, background: string, resolve: (kind: ResourceKind, id: string) => Promise<ResourcePayload | null>): void;
  setStructure(raw: { data: unknown; baked: unknown; warnings: readonly string[] }): ReturnType<StructureView['setStructure']>;
  setCamera(cam: ViewCamera): void;
  applyEdits(edits: ViewEdits): ReturnType<StructureView['applyEdits']>;
  setHover(cell: [number, number, number] | null, color?: string): void;
  renderIcons(items: { state: string; baked: unknown }[], size: number): Promise<IconSheet>;
  /** 物品栏里的物品图标（见 StructureView.renderItemIcons） */
  renderItemIcons(stacks: CreativeStack[], size: number): Promise<IconSheet>;
  setHeld(state: string | null, baked: unknown): Promise<void>;
  renderLabel(text: string, color?: string, shadow?: boolean): Promise<{ bitmap: ImageBitmap; width: number; height: number; scale: number; pad: number } | null>;
  /** 背包里的玩家（见 StructureView.renderPlayer） */
  renderPlayer(opts: { w: number; h: number; guiScale: number; size: number; mx: number; my: number; age: number; skin?: SkinValue; worn?: Worn }): Promise<ImageBitmap | null>;
  setSelection(box: { min: [number, number, number]; max: [number, number, number] } | null): void;
  setBackground(color: string): void;
  setStamp(stamp: string): void;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

const api: StructureViewApi = {
  init: async (canvas, w, h, dpr, bg, resolve) => {
    await waitForWebGL2();
    view.init(canvas, w, h, dpr, bg, resolve);
  },
  setStructure: (raw) => view.setStructure(raw),
  setCamera: (cam) => view.setCamera(cam),
  applyEdits: (edits) => view.applyEdits(edits),
  setHover: (cell, color) => view.setHover(cell, color),
  setSelection: (box) => view.setSelection(box),
  // 图标零拷贝传回
  setHeld: (state, baked) => view.setHeld(state, baked),
  renderLabel: async (text, color, shadow) => {
    const out = await view.renderLabel(text, color, shadow);
    return out ? Comlink.transfer(out, [out.bitmap]) : null;
  },
  renderPlayer: async (opts) => {
    const out = await view.renderPlayer(opts);
    return out ? Comlink.transfer(out, [out]) : null;
  },
  renderItemIcons: async (stacks, size) => {
    const out = await view.renderItemIcons(stacks, size);
    return Comlink.transfer(out, [out.sheet]);
  },
  renderIcons: async (items, size) => {
    const out = await view.renderIcons(items, size);
    return Comlink.transfer(out, [out.sheet]);
  },
  setBackground: (c) => {
    view.setBackground(c);
    view.render();
  },
  setStamp: (s) => view.setStamp(s),
  resize: (w, h, dpr) => view.resize(w, h, dpr),
  dispose: () => view.dispose(),
};

Comlink.expose(api);
