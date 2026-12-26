import { z } from 'zod';
import type { TitleStyle } from './runtime';

// 文字属性既可从工程文件读入，也可直接由 Worker 中的模板传入。
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);
export const TitleStyleSchema = z.strictObject({
  bottom: hex,
  side: hex,
  depth: z.number().min(0).max(3),
  bevel: unit,
  weight: z.number().min(0).max(0.5),
  gloss: unit,
  shade: unit,
  slant: z.number().min(-25).max(25),
  square: z.boolean(),
  fit: z.number().min(1).max(8000).optional(),
}) satisfies z.ZodType<TitleStyle>;
