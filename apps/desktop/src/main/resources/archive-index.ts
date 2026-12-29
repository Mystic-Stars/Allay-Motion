// 读取素材库时可以忽略损坏的记录。迁移不能把过滤后的列表写回去，覆盖原本还能修复的内容。
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { z } from 'zod';

export async function assertArchiveIndex(dir: string, schema: z.ZodType, current: readonly unknown[]): Promise<void> {
  const text = await readFile(join(dir, 'index.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && current.length === 0) return '[]';
    throw error;
  });
  const stored = schema.parse(JSON.parse(text));
  if (JSON.stringify(stored) !== JSON.stringify(schema.parse(current))) throw new Error('素材索引发生变化');
}
