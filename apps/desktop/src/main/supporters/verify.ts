import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import release from './release-keys.json';
import {
  ACTIVATION_PREFIX,
  ActivationPayloadSchema,
  ActivationTextSchema,
  decodeBase64Url,
  KeyIdSchema,
  type ActivationPayload,
} from '../../shared/supporters';

export type ActivationResult = { ok: true; payload: ActivationPayload } | { ok: false; reason: 'invalid-code' | 'unknown-key' | 'wrong-device' };

// 正式公钥由发行方提供。测试显式注入临时公钥，不能从凭证、设置、环境变量或网络追加信任。
const releaseKeys = new Map<string, KeyObject>();
for (const [kid, value] of Object.entries(release)) {
  if (!KeyIdSchema.safeParse(kid).success || typeof value !== 'string' || !kid.startsWith('prod-')) continue;
  const der = decodeBase64Url(value);
  if (der) releaseKeys.set(kid, createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' }));
}

export function verifyActivation(input: unknown, localDeviceId: string, keys: ReadonlyMap<string, KeyObject> = releaseKeys): ActivationResult {
  const invalid = { ok: false, reason: 'invalid-code' } as const;
  const code = ActivationTextSchema.safeParse(input);
  if (!code.success) return invalid;
  const parts = code.data.split('.');
  const [prefix, kid, body, signature] = parts;
  if (parts.length !== 4 || prefix !== ACTIVATION_PREFIX || !kid || !body || !signature || !KeyIdSchema.safeParse(kid).success) return invalid;
  const bytes = decodeBase64Url(body);
  const sig = decodeBase64Url(signature);
  if (!bytes || sig?.length !== 64) return invalid;
  const key = keys.get(kid);
  if (key?.type !== 'public' || key.asymmetricKeyType !== 'ed25519') return { ok: false, reason: 'unknown-key' };

  try {
    // 先验证原文字节，之后才解析 JSON。绝不把未经验证的字段当成设备码或身份。
    if (!verify(null, Buffer.from([prefix, kid, body].join('.'), 'ascii'), key, sig)) return invalid;
    const parsed = ActivationPayloadSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    if (!parsed.success) return invalid;
    if (parsed.data.deviceId !== localDeviceId) return { ok: false, reason: 'wrong-device' };
    return { ok: true, payload: parsed.data };
  } catch {
    return invalid;
  }
}
