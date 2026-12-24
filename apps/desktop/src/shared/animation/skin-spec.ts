// 外部客户端用文字画的玩家皮肤（docs/code-editing-and-mcp-plan.md 第 10 节）：调色板加 64 行字符 → 像素。纯函数。
import { SkinValueSchema } from '@allay/template-sdk';
import { z } from 'zod';
import type { FieldIssue } from './issues';
import { SKIN_BYTES, SKIN_SIZE } from './skin-paint';

export const MAX_SKIN_COLORS = 256;
const Color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/);
const Name = z.string().trim().min(1).max(60);
export const SkinModel = z.enum(['wide', 'slim']);
export type SkinModel = z.infer<typeof SkinModel>;
/** 皮肤的编号：占位（local:media-1） */
const Ref = z.string().min(1).max(64);

const paint = {
  palette: z.record(z.string().regex(/^[^.\s]$/u), Color).refine((p) => Object.keys(p).length <= MAX_SKIN_COLORS, `at most ${MAX_SKIN_COLORS} colours`),
  // 一个字符最多两个 UTF-16 单元；行数和每行的字数在 pixelsFromSpec 里数，好说清楚是哪一行
  pixels: z.array(z.string().max(SKIN_SIZE * 2)).min(1).max(SKIN_SIZE),
};
export const CreateSkinArgs = z.strictObject({ name: Name, model: SkinModel.optional(), ...paint });
export const UpdateSkinArgs = z.strictObject({ revision: z.int().min(0), skin: Ref, name: Name.optional(), model: SkinModel.optional(), ...paint });
export type SkinPaint = Pick<z.infer<typeof CreateSkinArgs>, 'palette' | 'pixels'>;
export const SkinWritten = z.strictObject({ skin: z.strictObject({ source: z.literal('user'), id: Ref, model: SkinModel }), revision: z.int().min(0).optional() });

/** 本体各部件的贴图起点和宽、高、深；细手臂的手臂宽 3 */
const base = (model: SkinModel): [name: string, x: number, y: number, w: number, h: number, d: number][] => {
  const arm = model === 'slim' ? 3 : 4;
  return [['head', 0, 0, 8, 8, 8], ['body', 16, 16, 8, 12, 4], ['right arm', 40, 16, arm, 12, 4], ['left arm', 32, 48, arm, 12, 4], ['right leg', 0, 16, 4, 12, 4], ['left leg', 16, 48, 4, 12, 4]];
};
/** 这个像素画在哪个部件的本体上；外层和用不到的角落是 undefined */
function bodyPart(model: SkinModel, x: number, y: number): string | undefined {
  return base(model).find(([, px, py, w, h, d]) => {
    const [u, v] = [x - px, y - py];
    return v >= 0 && (v < d ? u >= d && u < d + 2 * w : v < d + h && u >= 0 && u < 2 * (w + d));
  })?.[0];
}

export function pixelsFromSpec({ palette, pixels: rows }: SkinPaint, model: SkinModel): { pixels: Uint8Array } | { issues: FieldIssue[] } {
  const issues: FieldIssue[] = [];
  const fail = (path: string, message: string) => { issues.push({ path, message }); };
  if (rows.length !== SKIN_SIZE) fail('pixels', `needs ${SKIN_SIZE} rows, got ${rows.length}`);
  const colors = new Map(Object.entries(palette).map(([k, hex]) => [k, [1, 3, 5, 7].map((i) => (i < hex.length ? Number.parseInt(hex.slice(i, i + 2), 16) : 255))]));
  const pixels = new Uint8Array(SKIN_BYTES);
  rows.forEach((text, y) => {
    const row = [...text];
    const path = `pixels.${y}`;
    if (row.length !== SKIN_SIZE) return fail(path, `needs ${SKIN_SIZE} characters, got ${row.length}`);
    for (const [x, key] of row.entries()) {
      const rgba = key === '.' ? [0, 0, 0, 0] : colors.get(key);
      if (!rgba) return fail(path, `"${key}" at column ${x} is not in the palette`);
      // 引擎把本体当不透明画：漏掉的地方会是黑的
      const part = rgba[3]! < 255 ? bodyPart(model, x, y) : undefined;
      if (part) return fail(path, `column ${x} is on the ${part}, which must be opaque. Only the outer layer may be transparent`);
      pixels.set(rgba, (y * SKIN_SIZE + x) * 4);
    }
  });
  return issues.length > 0 ? { issues: issues.slice(0, 20) } : { pixels };
}

/** 工具返回的值就能写进玩家图层，这里保证和图层认的是同一种 */
export const skinValue = (id: string, model: SkinModel) => SkinValueSchema.parse({ source: 'user', id, model });
