// 外部客户端写结构、读结构的入参和结果（docs/code-editing-and-mcp-plan.md 第 10 节）。按步骤描述，不用逐格传数字。
// 每一步怎么落到格子上见 renderer/features/structure-editor/spec.ts。
import { z } from 'zod';

/** 比结构库的上限小：这些格子在界面线程上算，也要能画得动 */
export const MAX_SPEC_AXIS = 256;
export const MAX_SPEC_VOLUME = 2_000_000;
export const MAX_SPEC_STATES = 256;
export const MAX_SPEC_STEPS = 500;
/** 一次调用里各步合计最多看多少格：复制很多份大块时也不会卡住界面 */
export const MAX_SPEC_WORK = 20_000_000;
/** 一次最多读多少格 */
export const MAX_SPEC_READ = 200_000;
/** 列表最多几条 */
export const MAX_SPEC_LIST = 500;

const axis = z.int().min(1).max(MAX_SPEC_AXIS);
const cell = z.int().min(-MAX_SPEC_AXIS).max(MAX_SPEC_AXIS);
const Cell = z.tuple([cell, cell, cell]);
/** 调色板里的一个字符，或直接写方块状态 */
const Block = z.string().min(1).max(300);
const onlyAir = z.boolean().optional();

export const StructureStep = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('place'), block: Block, at: z.array(Cell).min(1).max(2000) }),
  z.strictObject({
    op: z.literal('fill'), block: Block, from: Cell, to: Cell,
    shape: z.enum(['box', 'ellipsoid', 'cylinder', 'cone']).optional(), axis: z.enum(['x', 'y', 'z']).optional(), hollow: z.boolean().optional(), onlyAir,
  }),
  z.strictObject({ op: z.literal('rows'), at: Cell, layers: z.array(z.array(z.string().max(MAX_SPEC_AXIS)).min(1).max(MAX_SPEC_AXIS)).min(1).max(MAX_SPEC_AXIS) }),
  z.strictObject({
    op: z.literal('copy'), from: Cell, to: Cell, at: Cell, times: z.int().min(1).max(MAX_SPEC_AXIS).optional(), step: Cell.optional(),
    mirror: z.enum(['x', 'z']).optional(), turns: z.int().min(1).max(3).optional(), onlyAir,
  }),
  z.strictObject({ op: z.literal('replace'), block: Block, with: Block, from: Cell.optional(), to: Cell.optional() }),
]);
export type StructureStep = z.infer<typeof StructureStep>;

const Size = z.tuple([axis, axis, axis]).refine((s) => s[0] * s[1] * s[2] <= MAX_SPEC_VOLUME, { message: `at most ${MAX_SPEC_VOLUME} cells in total` });
const Palette = z.record(z.string().regex(/^[^.\s]$/u), z.string().min(1).max(300)).optional();
const Steps = z.array(StructureStep).min(1).max(MAX_SPEC_STEPS);
const Name = z.string().trim().min(1).max(60);
/** 结构的编号：占位（local:structure-1）或游戏里的 */
const Ref = z.string().min(1).max(256);

export const CreateStructureArgs = z.strictObject({ name: Name, size: Size, palette: Palette, steps: Steps });
export const UpdateStructureArgs = z.strictObject({ revision: z.int().min(0), structure: Ref, size: Size.optional(), palette: Palette, steps: Steps.optional() });
export const GetStructureArgs = z.strictObject({ structure: Ref, from: Cell.optional(), to: Cell.optional() });

const count = z.int().min(0);
const Extent = z.tuple([count, count, count]);
export const StructureWritten = z.strictObject({ structure: Ref, size: Extent, blocks: count, revision: count.optional() });
export const StructureItems = z.strictObject({
  structures: z.array(z.strictObject({ structure: Ref, name: z.string().max(256), size: Extent, blocks: count, editable: z.boolean(), used: z.boolean() })).max(MAX_SPEC_LIST),
});
export const StructureContent = z.strictObject({
  structure: Ref, name: z.string().max(256), size: Extent, from: Extent,
  palette: z.record(z.string().max(2), z.string().max(4096)), counts: z.record(z.string().max(2), count), layers: z.array(z.array(z.string().max(2 * MAX_SPEC_AXIS))),
});
