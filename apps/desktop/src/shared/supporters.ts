// 桌面端与签发端共用的线格式。这里不能引用 Node、Electron、签发私钥或用户的设备种子。
import { z } from 'zod';

export const DEVICE_PREFIX = 'AM-D1';
export const ACTIVATION_PREFIX = 'AM-A1';
export const MAX_ACTIVATION_LENGTH = 4096;
export const MAX_SUPPORTER_DEVICES = 5;
export const SupporterIconSchema = z.enum(['default', 'aurora', 'amber', 'obsidian', 'neon', 'retro', 'lunar', 'bloom', 'cosmos']);
export type SupporterIcon = z.infer<typeof SupporterIconSchema>;

// 字段都很短（最长 4 KiB）。先约束字符和长度，再用原样回编码排除非规范的末尾填充位。
export function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function decodeBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (text.length > MAX_ACTIVATION_LENGTH || text.length % 4 === 1 || !/^[a-zA-Z0-9_-]+$/.test(text)) return null;
  const raw = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
  return base64Url(bytes) === text ? bytes : null;
}

export const DigestSchema = z
  .string()
  .length(43)
  .refine((s) => decodeBase64Url(s)?.length === 32);
export const KeyIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const RoleSchema = z.enum(['supporter', 'creator', 'gift']);

export const EntitlementSchema = z
  .strictObject({
    roles: z
      .array(RoleSchema)
      .min(1)
      .max(3)
      .refine((roles) => new Set(roles).size === roles.length),
    frame: z.int().positive().optional(),
  })
  .refine((p) => p.frame === undefined || p.roles.includes('supporter'));

export const ActivationPayloadSchema = EntitlementSchema.safeExtend({
  formatVersion: z.literal(1),
  product: z.literal('allay-motion'),
  grantId: z.uuidv4(),
  bindingId: z.uuidv4(),
  deviceId: DigestSchema,
  lifetime: z.literal(true),
});

export type ActivationPayload = z.infer<typeof ActivationPayloadSchema>;
export const ActivationTextSchema = z.string().max(MAX_ACTIVATION_LENGTH).trim().min(1);

// 只供主窗口显示。不得向渲染进程返回本地密钥、激活码、绑定 ID 或签名密钥。
export const SupporterStateSchema = z.strictObject({
  available: z.boolean(),
  grants: z.array(EntitlementSchema.safeExtend({ grantId: z.uuidv4() })).max(8),
  problem: z
    .enum([
      'unknown-key',
      'wrong-device',
      'invalid-code',
      'unavailable',
      'damaged',
      'missing-identity',
      'read-failed',
      'write-failed',
      'not-created',
      'too-many',
    ])
    .optional(),
});
export type SupporterState = z.infer<typeof SupporterStateSchema>;
export const DeviceReplySchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), code: z.string().max(80) }),
  z.strictObject({ ok: z.literal(false), reason: SupporterStateSchema.shape.problem.unwrap() }),
]);
export type DeviceReply = z.infer<typeof DeviceReplySchema>;
export const ActivationReplySchema = z.strictObject({ ok: z.boolean(), state: SupporterStateSchema });
export type LocalActivationReply = z.infer<typeof ActivationReplySchema>;

// 校验段只为发现设备码复制错误。设备归属由签名载荷和本机独立算出的摘要一起确认。
export async function formatDeviceCode(deviceId: string): Promise<string> {
  const body = DEVICE_PREFIX + '.' + DigestSchema.parse(deviceId);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return body + '.' + base64Url(new Uint8Array(digest, 0, 4));
}

export async function parseDeviceCode(input: unknown): Promise<string | null> {
  if (typeof input !== 'string' || input.length > 80) return null;
  const code = input.trim();
  const id = DigestSchema.safeParse(code.split('.')[1]);
  return id.success && (await formatDeviceCode(id.data)) === code ? id.data : null;
}
