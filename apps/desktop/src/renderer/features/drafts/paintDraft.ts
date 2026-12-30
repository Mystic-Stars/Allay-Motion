// 内置编辑器的未完成笔画。动画只存引用，草稿把改过的原始 RGBA、模型形状和画笔状态留在本机。
import { parseBbmodel } from '@allay/assets';
import type { PaintAt, PaintImage } from '@allay/template-sdk';
import { boxModelData, boxPaintSheet, MODEL_TEXTURE_PREFIX, pngUrl, readBoxes, writeBoxes, type BoxSheet } from '../../../shared/animation/box-model';
import type { PaintDraft } from '../../../shared/editor-drafts';
import type { PaintState } from '../animation/paintSession';
import { encodePng } from '../cover/png';
import { saveModel } from '../models/modelLibrary';
import { saveSkin } from '../skins/skinLibrary';

export interface PaintOrigin {
  key: string;
  name: string;
  time: number;
  at?: PaintAt;
}

// 同一编辑会话只算一次。模型 ID 在换文件后不变，必须连同原始内容比对。
const keys = new WeakMap<PaintOrigin, Promise<string>>();
function fingerprint(s: PaintState): Promise<string> {
  const known = keys.get(s.origin);
  if (known) return known;
  const raw = new TextEncoder().encode(s.origin.key + '\n' + (s.model?.text ?? ''));
  const hash = crypto.subtle.digest('SHA-256', raw).then((bytes) => [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, '0')).join(''));
  keys.set(s.origin, hash);
  return hash;
}

// IPC 只发送当前图片，不把所在视图之外的像素或共享内存一并交出去。
const bytesOf = (pixels: Uint8Array): Uint8Array<ArrayBuffer> =>
  pixels.buffer instanceof ArrayBuffer && pixels.byteLength === pixels.buffer.byteLength ? new Uint8Array(pixels.buffer) : pixels.slice();

export function changedImages(s: PaintState): PaintImage[] {
  return s.images.flatMap(({ id, width, height, pixels, base }) =>
    s.model?.shape || (pixels !== base && (pixels.length !== base.length || pixels.some((v, i) => v !== base[i])))
      ? [{ id, width, height, pixels: bytesOf(pixels) }] : []);
}

export async function capturePaintDraft(s: PaintState): Promise<PaintDraft> {
  const { project, layer, origin, model, tool, color, size, outer, showOuter, yaw, pitch } = s;
  const images = changedImages(s);
  const file = model?.shape ? writeBoxes({ ...model.shape, width: images[0]!.width, height: images[0]!.height }, 'draft', '') : model?.text;
  return {
    kind: s.skin ? 'skin' : model ? 'model' : 'textures', project, layer, name: origin.name,
    target: await fingerprint(s), time: origin.time, ...(origin.at ? { at: origin.at } : {}),
    images, model: file ? new TextEncoder().encode(file) : null, shape: !!model?.shape,
    tool, color, size, active: s.images[s.active]!.id, outer, showOuter, yaw, pitch,
    selected: model?.selected ?? 0, bone: model?.bone ?? -1,
  };
}

function draftShape(draft: PaintDraft): BoxSheet | null {
  if (!draft.shape || !draft.model) return null;
  const sheet = readBoxes(new TextDecoder().decode(draft.model), draft.images[0]!);
  if (!sheet) throw new Error('invalid draft shape');
  // 与实时预览相同的模型校验，全部通过才替换编辑会话。
  boxModelData(sheet);
  return sheet;
}

/** 在原图层的新编辑会话上恢复为一步，允许立即撤销。重算共享图层，默认只改目标本身。 */
export async function withPaintDraft(base: PaintState, draft: PaintDraft): Promise<PaintState | null> {
  if (base.project !== draft.project || base.layer !== draft.layer || !!base.model?.shape !== draft.shape
    || (base.skin ? 'skin' : base.model ? 'model' : 'textures') !== draft.kind || await fingerprint(base) !== draft.target) return null;
  const images = [...base.images];
  let model = base.model;
  const sheet = draftShape(draft);
  if (sheet && model) {
    const { boxes, bones, animations, width, height, pixels } = sheet;
    images[0] = { ...images[0]!, width, height, pixels, sheet: boxPaintSheet(sheet) };
    model = { ...model, shape: { boxes, bones, animations }, selected: Math.min(draft.selected, boxes.length - 1), bone: Math.min(draft.bone, bones.length - 1) };
  } else {
    for (const image of draft.images) {
      const at = images.findIndex((i) => i.id === image.id && i.width === image.width && i.height === image.height);
      if (at < 0) return null;
      images[at] = { ...images[at]!, pixels: image.pixels };
    }
  }
  const { tool, color, size, outer, showOuter, yaw, pitch } = draft;
  return {
    ...base, images, model, active: Math.max(0, images.findIndex((i) => i.id === draft.active)), tool, color, size, outer, showOuter, yaw, pitch,
    all: false, undo: [{ images: base.images, shape: base.model?.shape ?? null }], redo: [],
  };
}

const encode = (i: PaintImage) => encodePng(new Uint8Array(i.pixels), i.width, i.height);

/** 编辑器的完成和单独救回模型共用这一份写法。多贴图模型只换画过的那几张。 */
export async function paintedModelText(name: string, original: string, images: PaintImage[], sheet: BoxSheet | null): Promise<string> {
  if (sheet) return writeBoxes(sheet, name, pngUrl(await encode(images[0]!)));
  const { sources } = parseBbmodel(original);
  const raw = JSON.parse(original.replace(/^\uFEFF/, '')) as { textures: Record<string, unknown>[] };
  for (const i of images) {
    const texture = raw.textures[sources[Number(i.id.slice(MODEL_TEXTURE_PREFIX.length))] ?? -1];
    if (!texture) throw new Error('missing model texture');
    texture.source = pngUrl(await encode(i));
  }
  return JSON.stringify(raw);
}

/** 原工程找不到时也能把改好的皮肤、模型单独存进本机素材库。 */
export async function saveDraftCopy(draft: PaintDraft, name: string): Promise<boolean> {
  if (draft.kind === 'skin') return 'id' in await saveSkin(name, await encode(draft.images[0]!));
  if (draft.kind !== 'model' || !draft.model) return false;
  const text = await paintedModelText(name, new TextDecoder().decode(draft.model), draft.images, draftShape(draft));
  return !!(await saveModel(name, text));
}
