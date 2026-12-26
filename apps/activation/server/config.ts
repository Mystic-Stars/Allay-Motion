import { createPrivateKey, createPublicKey } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import releaseKeys from '../../desktop/src/main/supporters/release-keys.json';
import { ACTIVATION_API, STAGING_API } from '../../desktop/src/shared/supporter-links';
import { KeyIdSchema } from '../../desktop/src/shared/supporters';

export const origins = {
  production: ACTIVATION_API,
  staging: STAGING_API,
  local: 'http://127.0.0.1:8787',
};

const absolute = z.string().min(1).refine(isAbsolute);
const Config = z.object({
  ACTIVATION_STAGE: z.enum(['production', 'staging', 'local']),
  ACTIVATION_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ACTIVATION_DB: absolute,
  ACTIVATION_SECRETS: absolute,
});
export type Config = z.infer<typeof Config>;

export function readConfig(env: NodeJS.ProcessEnv): Config {
  return Config.parse(env);
}

const Secrets = z.strictObject({
  ISSUER_KID: KeyIdSchema,
  ISSUER_PRIVATE_KEY: z.base64url(),
  ADMIN_PUBLIC_KEY: z.base64url(),
});

// systemd 注入文件路径。拒绝符号链接、非私有权限和意外传入的其他本地凭证。
export function readSecrets({ ACTIVATION_SECRETS: file, ACTIVATION_STAGE: stage }: Config) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 8192 || (process.platform !== 'win32' && (stat.mode & 0o077))) {
    throw new Error('签发配置文件或访问权限无效');
  }
  const secrets = Secrets.parse(JSON.parse(readFileSync(file, 'utf8')));
  const { ISSUER_KID: kid, ISSUER_PRIVATE_KEY: pkcs8, ADMIN_PUBLIC_KEY: spki } = secrets;
  const issuer = createPrivateKey({ key: Buffer.from(pkcs8, 'base64url'), type: 'pkcs8', format: 'der' });
  const admin = createPublicKey({ key: Buffer.from(spki, 'base64url'), type: 'spki', format: 'der' });
  const issuerPublic = createPublicKey(issuer).export({ type: 'spki', format: 'der' }).toString('base64url');
  if (
    issuer.asymmetricKeyType !== 'ed25519' ||
    admin.asymmetricKeyType !== 'ed25519' ||
    issuer.export({ type: 'pkcs8', format: 'der' }).toString('base64url') !== pkcs8 ||
    admin.export({ type: 'spki', format: 'der' }).toString('base64url') !== spki ||
    issuerPublic === spki
  ) {
    throw new Error('签发与管理密钥无效或未分离');
  }
  const trusted: Record<string, string> = releaseKeys;
  const valid = stage === 'production'
    ? kid.startsWith('prod-') && trusted[kid] === issuerPublic
    : kid.startsWith('dev-') && !Object.values(trusted).includes(issuerPublic);
  if (!valid) {
    throw new Error('签发密钥与部署环境不匹配');
  }
  return secrets;
}
