import { SkinIdSchema } from '@allay/template-sdk';
import { z } from 'zod';

export const MAX_SKIN_BYTES = 1024 * 1024;
export const MAX_SKINS = 1024;
export const SkinNameSchema = z.string().max(200).trim().min(1);
export const UserSkinInfoSchema = z.strictObject({
  id: SkinIdSchema,
  name: SkinNameSchema,
  width: z.literal(64),
  height: z.union([z.literal(32), z.literal(64)]),
  importedAt: z.iso.datetime(),
});
export const SkinListSchema = z.array(UserSkinInfoSchema).max(MAX_SKINS);
export const SkinChangedIdsSchema = z.tuple([SkinIdSchema]);
export const SkinRemoveResultSchema = z.boolean();
export const SkinRenameResultSchema = UserSkinInfoSchema.nullable();
export const SkinBytesSchema = z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength <= MAX_SKIN_BYTES);
export const SkinReadResultSchema = SkinBytesSchema.nullable();
export const ImportSkinResultSchema = z.union([
  z.strictObject({ ok: z.literal(true), skin: UserSkinInfoSchema }),
  z.strictObject({ canceled: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['not-png', 'bad-dimensions', 'invalid-png', 'too-large', 'library-full', 'unreadable', 'write-failed']) }),
]);
export type UserSkinInfo = z.infer<typeof UserSkinInfoSchema>;
export type ImportSkinResult = z.infer<typeof ImportSkinResultSchema>;
