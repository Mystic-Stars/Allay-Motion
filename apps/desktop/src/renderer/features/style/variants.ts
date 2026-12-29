import { FILE_REF_RE, sameValue, sanitizeParams, SkinIdSchema, SkinValueSchema, type ParamDef, type ParamValue, type ParamValues } from '@allay/template-sdk';
import { sanitizeFileName } from '../../../shared/export';
import { MAX_BATCH } from '../../../shared/export-queue';

export interface VariantRow {
  id: number;
  name: string;
  changes: ParamValues;
}

export interface BatchDraft {
  rows: VariantRow[];
  active: number;
  next: number;
  styled: boolean;
  fresh: boolean;
}

export type MediaAssignment = { name: string; value: string };

/** 保留已有行的文字、输出名和手臂类型。图片数量多于版本时才补新行，少于版本时不清空末尾各行。 */
export function distributeMedia(draft: BatchDraft, base: ParamValues, def: ParamDef, items: readonly MediaAssignment[]): BatchDraft {
  if (!items.length || items.length > MAX_BATCH || !(def.type === 'skin' || (def.type === 'texture' && def.allowFile))) {
    throw new Error('invalid media assignment');
  }
  const rows = [...draft.rows];
  let next = draft.next;
  for (const [n, item] of items.entries()) {
    const current = rows[n];
    const id = current?.id ?? next++;
    const name = !draft.fresh && current ? current.name : sanitizeFileName(`${String(id).padStart(2, '0')}_${item.name.replace(/\.(png|jpe?g|webp)$/i, '')}`);
    const changes = { ...current?.changes };
    if (def.type === 'skin') {
      const prior = SkinValueSchema.safeParse(changes[def.key] ?? base[def.key]);
      changes[def.key] = { source: 'user', id: SkinIdSchema.parse(item.value), model: prior.success ? prior.data.model : def.default.model };
    } else {
      if (!FILE_REF_RE.test(item.value)) throw new Error('invalid image reference');
      changes[def.key] = item.value;
    }
    rows[n] = { id, name, changes };
  }
  return { ...draft, rows, active: rows[0]!.id, next, fresh: false };
}

/** 表格只接受纯文本列。图片、皮肤由对应的选择器授予访问权，粘贴的内容不会当成文件引用使用。 */
export function pasteTextRows(text: string, columns: readonly ParamDef[], available: number):
  | { rows: ParamValues[] }
  | { issue: 'emptyPaste' | 'rowLimit' | 'columnLimit' | 'textLimit'; line: number } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const rows: ParamValues[] = [];
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    if (rows.length >= available) return { issue: 'rowLimit', line: i + 1 };
    const cells = line.split('\t');
    const values: ParamValues = {};
    for (const [n, value] of cells.entries()) {
      const def = columns[n];
      if (def?.type !== 'text') return { issue: 'columnLimit', line: i + 1 };
      if ([...value].length > (def.maxLength ?? 10_000)) return { issue: 'textLimit', line: i + 1 };
      values[def.key] = value;
    }
    rows.push(values);
  }
  return rows.length ? { rows } : { issue: 'emptyPaste', line: 1 };
}

/** 先分配头像再粘贴文字也可对上原来的行。按行更新仅改粘贴的列，追加则一律创建新编号。 */
export function writeTextRows(draft: BatchDraft, values: ParamValues[], first: string, update: boolean): BatchDraft {
  const rows = draft.fresh ? [] : [...draft.rows];
  const offset = update ? 0 : rows.length;
  if (!values.length || offset + values.length > MAX_BATCH) throw new Error('invalid row count');
  let next = draft.fresh ? 1 : draft.next;
  for (const [n, value] of values.entries()) {
    const previous = rows[offset + n];
    const id = previous?.id ?? next++;
    const name = previous?.name ?? sanitizeFileName(`${String(id).padStart(2, '0')}_${String(value[first] ?? '')}`);
    rows[offset + n] = { id, name, changes: { ...previous?.changes, ...value } };
  }
  return { ...draft, rows, active: rows[offset]!.id, next, fresh: false };
}

export function editVariant(row: VariantRow, base: ParamValues, key: string, value: ParamValue): VariantRow {
  const changes = { ...row.changes };
  if (sameValue(base[key], value)) delete changes[key];
  else changes[key] = value;
  return { ...row, changes };
}

/** 交给队列的是完整、独立的参数快照。修整后的文件名也必须唯一，避免两个不同名字在系统中变成同一个。 */
export function variantSnapshots(defs: readonly ParamDef[], base: ParamValues, rows: readonly VariantRow[], locale: string) {
  const used = new Set<string>();
  return rows.map(({ name, changes }, index) => {
    const stem = sanitizeFileName(name.trim() || String(index + 1));
    let file = stem;
    let suffix = 2;
    while (used.has(file.toLowerCase())) {
      const tag = ` (${suffix++})`;
      file = stem.slice(0, 120 - tag.length) + tag;
    }
    used.add(file.toLowerCase());
    return { name: file, params: sanitizeParams(defs, { ...base, ...changes }, { locale }) };
  });
}
