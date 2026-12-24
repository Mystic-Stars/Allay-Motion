// 本地连接画皮肤（docs/code-editing-and-mcp-plan.md 第 10 节）。只写不读：没有工具能取回皮肤的像素，
// 能改的只有它自己画的；用户的皮肤既不列出，也不能覆盖。
import type { FieldIssue } from '../../shared/animation/issues';
import type { AnimationDoc } from '../../shared/animation/schema';
import { SKIN_SIZE } from '../../shared/animation/skin-paint';
import { pixelsFromSpec, skinValue, type SkinModel, type SkinPaint } from '../../shared/animation/skin-spec';
import { encodePng } from '../features/cover/png';
import { skinMade } from '../features/skins/clientSkins';
import { saveSkin } from '../features/skins/skinLibrary';

export const NOT_MY_SKIN = 'is not a skin made with create_skin since the app was started. Only those can be changed; draw a new one with create_skin instead';

export async function writeSkin(name: string, model: SkinModel, paint: SkinPaint): Promise<{ id: string } | { issues: FieldIssue[] } | { error: 'failed'; issues?: FieldIssue[] }> {
  const drawn = pixelsFromSpec(paint, model);
  if ('issues' in drawn) return drawn;
  try {
    const png = await encodePng(drawn.pixels, SKIN_SIZE, SKIN_SIZE);
    const before = (await window.allay.skins?.list())?.map((s) => s.id) ?? [];
    const saved = await saveSkin(name, png);
    if ('error' in saved) return { error: 'failed', ...(saved.error === 'library-full' && { issues: [{ path: 'name', message: 'the skin library of the app is full; ask the user to delete some skins' }] }) };
    skinMade(saved.id, model, before);
    return saved;
  } catch {
    return { error: 'failed' };
  }
}

const uses = (value: unknown, id: string) => typeof value === 'object' && value !== null && 'source' in value && value.source === 'user' && 'id' in value && value.id === id;

/** 动画里用到旧皮肤的玩家和参数缺省值换成新的；没写手臂粗细时各自保持原样。没有用到时返回 null */
export function swapSkin(doc: AnimationDoc, old: string, id: string, model?: SkinModel): AnimationDoc | null {
  let found = false;
  const next = <T extends { model: SkinModel }>(v: T) => {
    found = true;
    return skinValue(id, model ?? v.model);
  };
  const layers = doc.layers.map((l) => (l.type === 'player' && uses(l.skin, old) ? { ...l, skin: next(l.skin as { model: SkinModel }) } : l));
  const params = doc.params?.map((p) => (p.type === 'skin' && uses(p.default, old) ? { ...p, default: next(p.default) } : p));
  return found ? { ...doc, layers, ...(params && { params }) } : null;
}
