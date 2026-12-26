import { z } from 'zod';
import { DigestSchema, EntitlementSchema, MAX_SUPPORTER_DEVICES } from '../../apps/desktop/src/shared/supporters';

const Id = z.uuidv4();
export const BatchName = z
  .string()
  .regex(/^batch-[a-f0-9-]{36}$/)
  .refine((s) => Id.safeParse(s.slice(6)).success);
const Count = z.int().min(1).max(100);
export const Role = z.enum(['supporter', 'creator', 'gift']);
export type Role = z.infer<typeof Role>;

// 给本机页面的窄接口。没有任意签名、任意文件、还原或明文导出接口。
export const Operation = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('snapshot') }),
  z.strictObject({ action: z.literal('lookup'), digest: DigestSchema }),
  z.strictObject({ action: z.literal('issue'), role: Role, count: Count }),
  z.strictObject({ action: z.literal('retry'), name: BatchName }),
  z.strictObject({ action: z.enum(['creator', 'pause', 'resume', 'hide']), grantId: Id }),
  z.strictObject({ action: z.literal('reset'), grantId: Id }),
  z.strictObject({ action: z.literal('replace'), grantId: Id, bindingId: Id, deviceCode: z.string().trim().max(80) }),
  z.strictObject({
    action: z.literal('claim'),
    code: z
      .string()
      .trim()
      .regex(/^AM-C1\.[\w-]{43}$/),
    frame: z.int().positive().max(999999),
  }),
  z.strictObject({
    action: z.literal('review'),
    id: Id,
    approve: z.boolean(),
    note: z
      .string()
      .trim()
      .max(120)
      .refine((note) => !/AM-[ADKC]1\.|[\w-]{43}/i.test(note)),
  }),
  z.strictObject({ action: z.literal('backup') }),
]);
export type Operation = z.infer<typeof Operation>;

const Binding = z.strictObject({
  slot: z.int().min(1).max(MAX_SUPPORTER_DEVICES),
  bindingId: Id,
  suffix: z.string().regex(/^[\w-]{4}$/),
});
const Grant = z.strictObject({
  id: Id,
  active: z.boolean(),
  entitlement: EntitlementSchema,
  bindings: z.array(Binding).max(MAX_SUPPORTER_DEVICES),
  name: z.string().nullable(),
  issued: z.int().nullable(),
});
export type Grant = z.infer<typeof Grant>;

const Batch = z.strictObject({
  name: BatchName,
  at: z.int(),
  ids: z.array(Id).max(100),
  role: Role.nullable(),
  state: z.enum(['exported', 'pending', 'invalid']),
});
const Application = z.strictObject({
  id: Id,
  grantId: Id.nullable(),
  at: z.int(),
  platform: z.enum(['bilibili', 'douyin']),
  profileUrl: z.url({ protocol: /^https$/ }),
  videoUrl: z.url({ protocol: /^https$/ }),
  state: z.enum(['pending', 'approved', 'rejected']),
  note: z.string().max(120),
});
export type Application = z.infer<typeof Application>;

export const Snapshot = z.strictObject({
  stage: z.enum(['local', 'staging', 'production']),
  home: z.string(),
  origin: z.url(),
  at: z.int(),
  frozen: z.boolean(),
  grants: z.array(Grant),
  batches: z.array(Batch),
  applications: z.array(Application),
  events: z.array(z.strictObject({ id: Id, event: z.string(), grantId: Id.nullable(), at: z.int(), ref: Id.nullable() })),
});
export type Snapshot = z.infer<typeof Snapshot>;
export const Receipt = z.strictObject({
  status: z.enum(['ok', 'replaced', 'unchanged']),
  file: z.string().optional(),
  grantId: Id.optional(),
});
export type Receipt = z.infer<typeof Receipt>;
