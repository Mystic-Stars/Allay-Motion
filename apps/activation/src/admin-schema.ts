import { z } from 'zod';
import { DigestSchema, EntitlementSchema, MAX_SUPPORTER_DEVICES } from '../../desktop/src/shared/supporters';
import { ApplicationRow, CommunityCommands, ProfileRow } from './community-schema';

const Id = z.uuidv4();
export const GrantRow = z.strictObject({
  id: Id,
  digest: DigestSchema,
  entitlement: z
    .string()
    .max(256)
    .refine((json) => {
      try {
        return EntitlementSchema.safeParse(JSON.parse(json)).success;
      } catch {
        return false;
      }
    }),
  active: z.union([z.literal(0), z.literal(1)]),
  revision: z.int().nonnegative(),
});
const BindingRow = z.strictObject({
  grantId: Id,
  slot: z.int().min(1).max(MAX_SUPPORTER_DEVICES),
  id: Id,
  device: DigestSchema,
});
const EventRow = z.strictObject({
  id: Id,
  event: z.enum(['issue', 'bind', 'replace', 'reset', 'claim', 'pause', 'resume', 'restore', 'creator', 'save', 'apply', 'review', 'hide', 'freeze', 'thaw']),
  grantId: Id.nullable(),
  at: z.int().nonnegative(),
  ref: Id.nullable(),
});
export const BackupSchema = z.strictObject({
  formatVersion: z.literal(1),
  grants: z.array(GrantRow),
  bindings: z.array(BindingRow),
  events: z.array(EventRow),
  frames: z.array(z.strictObject({ grantId: Id, frame: z.int().positive() })),
  profiles: z.array(ProfileRow).optional(),
  applications: z.array(ApplicationRow).optional(),
  claims: z.array(z.strictObject({ grantId: Id, proof: DigestSchema, expires: z.int().positive() })).optional(),
  requests: z.array(z.strictObject({ nonce: Id, expires: z.int().positive() })).optional(),
  frozen: z.boolean().optional(),
});

export const AdminCommand = z.discriminatedUnion('action', [
  ...CommunityCommands,
  z.strictObject({ action: z.literal('freeze') }),
  z.strictObject({ action: z.literal('thaw') }),
  z.strictObject({
    action: z.literal('issue'),
    grants: z
      .array(
        z.strictObject({
          id: Id,
          digest: DigestSchema,
          entitlement: EntitlementSchema,
        }),
      )
      .min(1)
      .max(100),
  }),
  z.strictObject({ action: z.literal('list'), grantId: Id }),
  z.strictObject({ action: z.literal('replace'), grantId: Id, bindingId: Id, deviceCode: z.string().max(80) }),
  z.strictObject({ action: z.literal('reset'), grantId: Id, digest: DigestSchema }),
  z.strictObject({ action: z.literal('pause'), grantId: Id }),
  z.strictObject({ action: z.literal('creator'), grantId: Id }),
  z.strictObject({ action: z.literal('resume'), grantId: Id }),
  z.strictObject({ action: z.literal('claim'), proof: DigestSchema, frame: z.int().positive() }),
  z.strictObject({ action: z.literal('backup') }),
  z.strictObject({ action: z.literal('restore'), data: BackupSchema }),
]);
export type Command = z.infer<typeof AdminCommand>;
export const AdminEnvelope = z.strictObject({
  time: z.int().positive(),
  nonce: Id,
  command: AdminCommand,
});
export type Envelope = z.infer<typeof AdminEnvelope>;
export const adminMessage = (origin: string, body: string) => 'allay-admin/v1\n' + origin + '\nPOST /api/manage\n' + body;
