import { createHash, randomBytes } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { SafeStorage } from 'electron';
import { z } from 'zod';
import { DigestSchema, formatDeviceCode } from '../../shared/supporters';
import { writeJsonAtomic } from '../settings-store';

const DeviceFile = z.strictObject({
  formatVersion: z.literal(1),
  encryptedSeed: z.base64url().min(1).max(8192),
});
const MAX_DEVICE_FILE = 10 * 1024;
type Protection = Pick<SafeStorage, 'isAsyncEncryptionAvailable' | 'encryptStringAsync' | 'decryptStringAsync'>;
export type DeviceIdentity =
  | { ok: true; deviceId: string; code: string }
  | { ok: false; reason: 'not-created' | 'missing-identity' | 'unavailable' | 'damaged' | 'read-failed' | 'write-failed' };

function deriveId(seed: Buffer): string {
  return createHash('sha256').update('allay-motion/device/v1\0', 'utf8').update(seed).digest('base64url');
}

/**
 * 一个 userData 由主进程的单实例锁保护。同一进程内还要串行化首次生成与系统密钥轮换。
 * 只返回派生出的公开标识，密文和种子都不经过 IPC。
 */
export class SupporterDevice {
  private readonly file: string;
  private readonly credentials: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    userData: string,
    private readonly protection: Protection,
  ) {
    this.file = join(userData, 'supporter-device.json');
    this.credentials = join(userData, 'supporters.json');
  }

  /** 启动验签只读现有身份。只有点击生成设备码才允许创建。 */
  read(mode: 'existing' | 'create-if-new' = 'existing'): Promise<DeviceIdentity> {
    const run = this.queue.then(() => this.load(mode));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async load(mode: 'existing' | 'create-if-new'): Promise<DeviceIdentity> {
    let raw: string;
    try {
      const handle = await open(this.file, 'r');
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.size > MAX_DEVICE_FILE) return { ok: false, reason: 'damaged' };
        raw = await handle.readFile('utf8');
      } finally {
        await handle.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return { ok: false, reason: 'read-failed' };
      // 凭证还在时不能因为系统迁移或丢文件就给用户悄悄换设备。
      try {
        await stat(this.credentials);
        return { ok: false, reason: 'missing-identity' };
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') return { ok: false, reason: 'read-failed' };
      }
      if (mode === 'existing') return { ok: false, reason: 'not-created' };
      const seed = randomBytes(32);
      const failed = await this.store(seed);
      if (failed) return { ok: false, reason: failed };
      // 确保实际落盘的密文能被当前系统解开，再让用户拿设备码去绑定。
      const saved = await this.load('existing');
      if (saved.ok && saved.deviceId !== deriveId(seed)) return { ok: false, reason: 'damaged' };
      return saved;
    }

    let encrypted: Buffer;
    try {
      const data = DeviceFile.parse(JSON.parse(raw));
      encrypted = Buffer.from(data.encryptedSeed, 'base64url');
      if (encrypted.toString('base64url') !== data.encryptedSeed) return { ok: false, reason: 'damaged' };
    } catch {
      return { ok: false, reason: 'damaged' };
    }

    let decrypted: Awaited<ReturnType<Protection['decryptStringAsync']>>;
    try {
      if (!(await this.protection.isAsyncEncryptionAvailable())) return { ok: false, reason: 'unavailable' };
      decrypted = await this.protection.decryptStringAsync(encrypted);
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
    const parsed = DigestSchema.safeParse(decrypted.result);
    if (!parsed.success) return { ok: false, reason: 'damaged' };
    const seed = Buffer.from(parsed.data, 'base64url');
    // 轮换失败时原密文仍然有效，下一次读取可重试。
    if (decrypted.shouldReEncrypt) await this.store(seed);
    const deviceId = deriveId(seed);
    return { ok: true, deviceId, code: await formatDeviceCode(deviceId) };
  }

  private async store(seed: Buffer): Promise<'unavailable' | 'write-failed' | null> {
    let encrypted: Buffer;
    try {
      if (!(await this.protection.isAsyncEncryptionAvailable())) return 'unavailable';
      encrypted = await this.protection.encryptStringAsync(seed.toString('base64url'));
    } catch {
      return 'unavailable';
    }
    try {
      const record = DeviceFile.parse({ formatVersion: 1, encryptedSeed: encrypted.toString('base64url') });
      await writeJsonAtomic(this.file, record, { durable: true });
      return null;
    } catch {
      return 'write-failed';
    }
  }
}
