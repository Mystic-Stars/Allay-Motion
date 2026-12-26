// 只供签发服务使用。上层从受信台账读取资格，不能把网页提交的对象直接当成签发内容。
import {
  ACTIVATION_PREFIX,
  ActivationPayloadSchema,
  base64Url,
  decodeBase64Url,
  KeyIdSchema,
  type ActivationPayload,
} from '../../desktop/src/shared/supporters';

const encoder = new TextEncoder();

export function createGrantKey(): string {
  return 'AM-K1.' + base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** 只把摘要写入台账。错误不携带原始资格码。 */
export async function grantKeyDigest(input: unknown): Promise<string | null> {
  if (typeof input !== 'string' || input.length > 80) return null;
  const key = input.trim();
  if (!key.startsWith('AM-K1.') || decodeBase64Url(key.slice(6))?.length !== 32) return null;
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(key))));
}

export async function signActivation(kid: string, key: CryptoKey, payload: ActivationPayload): Promise<string> {
  if (key.type !== 'private' || key.algorithm.name !== 'Ed25519') throw new Error('invalid signing key');
  const record = ActivationPayloadSchema.safeParse(payload);
  if (!record.success || !KeyIdSchema.safeParse(kid).success) throw new Error('invalid activation record');
  const body = [ACTIVATION_PREFIX, kid, base64Url(encoder.encode(JSON.stringify(record.data)))].join('.');
  const signature = await crypto.subtle.sign('Ed25519', key, encoder.encode(body));
  return body + '.' + base64Url(new Uint8Array(signature));
}
