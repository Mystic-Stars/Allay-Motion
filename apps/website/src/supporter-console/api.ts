import { z } from 'zod';
import { Operation, Receipt, Snapshot } from '../../../../scripts/supporter-console/protocol';
import { base64Url, DigestSchema } from '../../../desktop/src/shared/supporters';

// 令牌只保留在当前页面的内存中。外链和浏览器历史里不留带令牌的地址。
const token = location.hash.slice(1);
history.replaceState(null, '', '/');

export async function request(input: Operation) {
  if (!token) throw Error('unauthorized');
  const op = Operation.safeParse(input);
  if (!op.success) throw Error('invalid_request');
  const response = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(40000),
    body: JSON.stringify(op.data),
  });
  const result: unknown = await response.json();
  if (!response.ok) throw Error(z.strictObject({ error: z.string() }).parse(result).error);
  return result;
}
export const snapshot = async () => Snapshot.parse(await request({ action: 'snapshot' }));
export const execute = async (op: Operation) => Receipt.parse(await request(op));

// 手动粘贴资格码也只向本机服务发送其摘要。
export async function lookupDigest(query: string) {
  const text = query.trim();
  if (DigestSchema.safeParse(text).success) return text;
  if (!text.startsWith('AM-K1.') || !DigestSchema.safeParse(text.slice(6)).success) throw Error('invalid_key');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return base64Url(new Uint8Array(digest));
}
