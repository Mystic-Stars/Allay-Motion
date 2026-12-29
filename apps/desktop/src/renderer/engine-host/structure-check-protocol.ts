// 结构预检只传 ID 和网格选项，从不接收模板代码。实际的结构载荷由引擎照常校验。
import { StructureIdSchema } from '@allay/assets';
import { BuildStructureOptionsSchema, type ResourceKind, type ResourcePayload } from '@allay/template-sdk';
import type { StructureBudgetResult } from '@allay/engine';
import { z } from 'zod';

export const MeshRequestSchema = z.strictObject({
  id: StructureIdSchema,
  options: BuildStructureOptionsSchema,
  copies: z.int().min(1).max(256).optional(),
});
export type MeshRequest = z.infer<typeof MeshRequestSchema>;

export const BudgetResultSchema = z.discriminatedUnion('code', [
  z.strictObject({ code: z.literal('ok'), triangles: z.int().min(0), drawCalls: z.int().min(0) }),
  z.strictObject({ code: z.literal('missing') }),
  z.strictObject({ code: z.literal('budget'), kind: z.enum(['triangles', 'drawCalls', 'copyTriangles', 'copyFaces', 'copyDraws']), limit: z.int().positive() }),
]);

export type RequestAsset = (kind: ResourceKind, id: string) => Promise<ResourcePayload | null>;
export interface BudgetApi {
  init(get: RequestAsset): void;
  inspect(request: MeshRequest): Promise<StructureBudgetResult>;
}
