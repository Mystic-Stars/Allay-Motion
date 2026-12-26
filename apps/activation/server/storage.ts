import { closeSync, lstatSync, openSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { ActivationRegistry, type RegistryStorage } from '../src/registry';
import { readSecrets, type Config } from './config';

export function storageFor(db: DatabaseSync): RegistryStorage {
  return {
    sql: { exec: (query, ...params) => db.prepare(query).all(...params) },
    transactionSync(operation) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const value = operation();
        db.exec('COMMIT');
        return value;
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

// 只有显式初始化才创建文件。服务重启时遇到路径错误、残缺的表或环境不符，一律停止。
export async function openLedger(config: Config, initialize = false) {
  const { ACTIVATION_DB: file, ACTIVATION_STAGE: stage } = config;
  const secrets = readSecrets(config);
  const der = Buffer.from(secrets.ISSUER_PRIVATE_KEY, 'base64url');
  const key = await crypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign']);
  if (initialize) closeSync(openSync(file, 'wx', 0o600));
  const stat = lstatSync(file);
  if (!stat.isFile() || (process.platform !== 'win32' && (stat.mode & 0o077))) throw new Error('台账文件或访问权限无效');
  const db = new DatabaseSync(file, { timeout: 2000, enableForeignKeyConstraints: true });
  try {
    const storage = storageFor(db);
    if (initialize) {
      storage.transactionSync(() => {
        db.exec('CREATE TABLE deployment (stage TEXT PRIMARY KEY) STRICT');
        db.prepare('INSERT INTO deployment VALUES (?)').run(stage);
        new ActivationRegistry(storage, { kid: secrets.ISSUER_KID, key });
      });
    }
    if (
      db.prepare('SELECT stage FROM deployment').get()?.stage !== stage ||
      db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()
    ) {
      throw new Error('台账校验失败');
    }
    for (const table of ['grants', 'bindings', 'claims', 'events', 'frames', 'requests', 'profiles', 'applications', 'maintenance']) {
      db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').get();
    }
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    const probe = db.prepare('SELECT 1 FROM grants LIMIT 1');
    return { secrets, storage, check: () => probe.get(), close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
