import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { AdminEnvelope, adminMessage, type Command } from '../../apps/activation/src/admin-schema';
import { ACTIVATION_API, STAGING_API } from '../../apps/desktop/src/shared/supporter-links';

export const Stage = z.enum(['local', 'staging', 'production']);
export type Stage = z.infer<typeof Stage>;
export const stageOrigin = (stage: Stage) =>
  stage === 'production' ? ACTIVATION_API : stage === 'staging' ? STAGING_API : 'http://127.0.0.1:8787';
export const stageHome = (stage: Stage) => join(homedir(), '.allay-supporters', Stage.parse(stage));

const Failure = z.enum([
  'expired', 'replay', 'invalid_device', 'invalid_claim', 'frame_taken', 'not_found', 'inactive',
  'unavailable', 'not_empty', 'stale', 'rate_limited', 'forbidden', 'invalid_request', 'key_unavailable', 'conflict',
]);

export class AdminError extends Error {
  constructor(readonly code: z.infer<typeof Failure>) {
    super('管理请求未完成 / Management request failed (' + code + ')');
  }
}

// 仅供维护脚本调用。浏览器不能指定签名原文、地址、文件路径、时间戳或请求 ID。
export function signedClient(stage: Stage, home = stageHome(stage), tunnelPort?: number) {
  const origin = stageOrigin(Stage.parse(stage));
  // 迁移时只更换传输端点，签名仍绑定正式来源。端口由本机维护脚本提供。
  const endpoint = tunnelPort === undefined ? origin : 'http://127.0.0.1:' + z.int().min(1024).max(65535).parse(tunnelPort);
  return async (command: Command) => {
    const body = JSON.stringify(AdminEnvelope.parse({ nonce: randomUUID(), time: Date.now(), command }));
    let signature: string;
    try {
      const pem = join(home, 'admin.pem');
      const stat = lstatSync(pem);
      if (!stat.isFile() || stat.size > 4096) throw new AdminError('key_unavailable');
      const key = createPrivateKey(readFileSync(pem));
      if (key.asymmetricKeyType !== 'ed25519') throw new AdminError('key_unavailable');
      signature = sign(null, Buffer.from(adminMessage(origin, body)), key).toString('base64url');
    } catch {
      throw new AdminError('key_unavailable');
    }

    const response = await fetch(endpoint + '/api/manage', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', 'X-Admin-Signature': signature },
      body,
    });
    if (!response.ok) {
      throw new AdminError(response.status === 403 ? 'forbidden' : response.status === 429 ? 'rate_limited' : 'unavailable');
    }
    const result = z.looseObject({ status: z.string() }).parse(await response.json());
    if (!['ok', 'replaced', 'unchanged'].includes(result.status)) {
      const error = Failure.safeParse(result.status);
      throw new AdminError(error.success ? error.data : 'unavailable');
    }
    return result;
  };
}
