import { z } from 'zod';
import { DigestSchema, EntitlementSchema, MAX_SUPPORTER_DEVICES, parseDeviceCode } from '../../desktop/src/shared/supporters';
import { createGrantKey, grantKeyDigest, signActivation } from './issuance';
import { SupporterAdmin, claimDigest } from './admin';

// 只依赖 SQLite 型 Durable Object 的同步存储接口。测试使用独立的内存 SQLite。
// 每次写入都必须进入同一份台账。不要把管理方法直接挂在公开路由上。
export interface RegistryStorage {
  sql: { exec(query: string, ...params: (string | number)[]): Iterable<unknown> };
  transactionSync<T>(operation: () => T): T;
}

// 两种码分别在自己的解析器内先检查 80 字符上限。用户把长激活码贴错栏时，可以明确指出哪一栏错了。
export const ActivationRequestSchema = z.strictObject({ key: z.string(), deviceCode: z.string(), claim: z.boolean().optional() });
const GrantSchema = z.strictObject({
  id: z.uuidv4(),
  entitlement: z.string().max(256),
  revision: z.int().nonnegative(),
});
const BindingSchema = z.strictObject({
  slot: z.int().min(1).max(MAX_SUPPORTER_DEVICES),
  id: z.uuidv4(),
  device: DigestSchema,
});
const ReplacementSchema = z.strictObject({ grantId: z.uuidv4(), bindingId: z.uuidv4(), deviceCode: z.string().max(80) });

export type ActivationReply =
  | { status: 'issued' | 'reissued'; code: string; used: number; claimCode?: string }
  | { status: 'limit_reached'; devices: { slot: number; suffix: string }[] }
  | { status: 'invalid_request' | 'invalid_device' | 'invalid_key' | 'unavailable' };

export class ActivationRegistry {
  readonly admin: SupporterAdmin;
  constructor(
    private readonly storage: RegistryStorage,
    private readonly signer: { kid: string; key: CryptoKey },
  ) {
    const { sql } = storage;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS grants (
        id TEXT NOT NULL PRIMARY KEY,
        digest TEXT NOT NULL UNIQUE,
        entitlement TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        revision INTEGER NOT NULL DEFAULT 0
      ) STRICT
    `);
    sql.exec(`
      CREATE TABLE IF NOT EXISTS bindings (
        grantId TEXT NOT NULL REFERENCES grants(id),
        slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND ${MAX_SUPPORTER_DEVICES}),
        id TEXT NOT NULL UNIQUE,
        device TEXT NOT NULL,
        PRIMARY KEY (grantId, slot),
        UNIQUE (grantId, device)
      ) STRICT
    `);
    this.admin = new SupporterAdmin(storage);
  }

  /** 仅供受信的维护工具建码。只在首次交付时返回明文。 */
  async provision(entitlement: z.infer<typeof EntitlementSchema>): Promise<{ grantId: string; key: string }> {
    const record = EntitlementSchema.parse(entitlement);
    const key = createGrantKey();
    const digest = await grantKeyDigest(key);
    if (!digest) throw new Error('invalid grant key');
    const grantId = crypto.randomUUID();
    this.admin.addGrant(grantId, digest, record);
    return { grantId, key };
  }

  private lookup(digest: string) {
    const [row] = this.storage.sql.exec('SELECT id, entitlement, revision FROM grants WHERE digest = ? AND active = 1', digest);
    return row ? GrantSchema.parse(row) : null;
  }

  private bindings(grantId: string) {
    const rows = this.storage.sql.exec('SELECT slot, id, device FROM bindings WHERE grantId = ? ORDER BY slot', grantId);
    return z
      .array(BindingSchema)
      .max(MAX_SUPPORTER_DEVICES)
      .parse([...rows]);
  }

  /** 唯一面向用户的操作。即使网页传了身份或帧号，也不能参与签发。 */
  async activate(input: unknown): Promise<ActivationReply> {
    const req = ActivationRequestSchema.safeParse(input);
    if (!req.success) return { status: 'invalid_request' };
    try {
      const deviceId = await parseDeviceCode(req.data.deviceCode);
      if (!deviceId) return { status: 'invalid_device' };
      const digest = await grantKeyDigest(req.data.key);
      if (!digest) return { status: 'invalid_key' };

      // 异步签名期间可以进来另一个请求。相同设备抢先入账时重新用它的绑定 ID 签一次。
      for (let attempt = 0; attempt < 2; attempt++) {
        const grant = this.lookup(digest);
        if (!grant) return { status: 'invalid_key' };
        const rows = this.bindings(grant.id);
        const existing = rows.find((b) => b.device === deviceId);
        if (!existing && rows.length >= MAX_SUPPORTER_DEVICES) return this.full(rows);

        const bindingId = existing?.id ?? crypto.randomUUID();
        const entitlement = EntitlementSchema.parse(JSON.parse(grant.entitlement));
        const claimCode =
          req.data.claim && entitlement.roles.includes('supporter') && !entitlement.frame ? 'AM-C1.' + createGrantKey().slice(6) : undefined;
        const proof = claimCode ? await claimDigest(claimCode) : null;
        const code = await signActivation(this.signer.kid, this.signer.key, {
          ...entitlement,
          formatVersion: 1,
          product: 'allay-motion',
          grantId: grant.id,
          bindingId,
          deviceId,
          lifetime: true,
        });
        // 事务回调必须同步。未提交的签名不能返回给调用者。
        const reply = this.storage.transactionSync((): ActivationReply | null => {
          if (this.admin.frozen) return { status: 'unavailable' };
          const current = this.lookup(digest);
          if (!current || current.id !== grant.id) return { status: 'invalid_key' };
          // 换机、暂停或更改身份使旧请求失效，避免在新位置重新占用名额。
          if (current.revision !== grant.revision) return { status: 'unavailable' };
          const active = this.bindings(grant.id);
          const bound = active.find((b) => b.device === deviceId);
          if (bound) {
            if (bound.id !== bindingId) return null;
            if (proof) this.admin.putClaim(grant.id, proof);
            return { status: 'reissued', code, used: active.length, ...(claimCode && { claimCode }) };
          }
          if (existing) return { status: 'unavailable' };
          if (active.length >= MAX_SUPPORTER_DEVICES) return this.full(active);
          let slot = 1;
          while (active.some((b) => b.slot === slot)) slot++;
          this.storage.sql.exec('INSERT INTO bindings (grantId, slot, id, device) VALUES (?, ?, ?, ?)', grant.id, slot, bindingId, deviceId);
          this.admin.record('bind', grant.id, bindingId);
          if (proof) this.admin.putClaim(grant.id, proof);
          return { status: 'issued', code, used: active.length + 1, ...(claimCode && { claimCode }) };
        });
        if (reply) return reply;
      }
    } catch {
      // 不向网页或日志透露密钥、设备码或数据库内容。
    }
    return { status: 'unavailable' };
  }

  private full(rows: z.infer<typeof BindingSchema>[]): ActivationReply {
    return { status: 'limit_reached', devices: rows.map(({ slot, device }) => ({ slot, suffix: device.slice(-4) })) };
  }

  /** 仅管理员核实原持有人后才能调用。必须精确匹配旧绑定 ID，防止过期清单换错机器。 */
  async replace(input: unknown): Promise<'replaced' | 'unchanged' | 'stale' | 'invalid'> {
    const request = ReplacementSchema.safeParse(input);
    if (!request.success) return 'invalid';
    const { grantId, bindingId, deviceCode } = request.data;
    const deviceId = await parseDeviceCode(deviceCode);
    if (!deviceId) return 'invalid';
    return this.storage.transactionSync(() => this.admin.replace(grantId, bindingId, deviceId));
  }
}
