// 一起替换几个文件（apps/desktop/src/main/atomic-write.ts）：被短暂占用时等一等，失败时保持原样
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { errorCode, replaceFiles } from '../../apps/desktop/src/main/atomic-write';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allay-write-'));
  mkdirSync(join(dir, 'assets'));
  for (const name of ['a.txt', 'b.txt', 'assets/c.bin']) writeFileSync(join(dir, name), `old ${name}`);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const files = () => Object.fromEntries((readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile()).sort().map((f) => [f.replaceAll('\\', '/'), readFileSync(join(dir, f), 'utf8')]));
const NEXT = [['a.txt', 'new a'], ['assets/c.bin', new TextEncoder().encode('new c')], ['fresh/d.txt', 'new d'], ['b.txt', 'new b']] as const;

describe('一起替换几个文件', () => {
  it('全部换成新的，不留临时文件', async () => {
    await replaceFiles(dir, NEXT);
    expect(files()).toEqual({ 'a.txt': 'new a', 'assets/c.bin': 'new c', 'b.txt': 'new b', 'fresh/d.txt': 'new d' });
  });

  // 目标被打开着时改名会失败，是 Windows 才有的
  it.runIf(process.platform === 'win32')('最后一个正被读取：读完就成功；一直占着就失败，换过的改回去、新加的删掉', async () => {
    const before = files();
    const held = await open(join(dir, 'b.txt'), 'r');
    const error = await replaceFiles(dir, NEXT).then(() => null, (e: unknown) => e);
    expect(errorCode(error)).toBe('EPERM rename');
    expect(errorCode(error)).not.toContain(dir);
    expect(files()).toEqual(before);

    setTimeout(() => void held.close(), 200);
    await replaceFiles(dir, NEXT);
    expect(files()).toMatchObject({ 'a.txt': 'new a', 'b.txt': 'new b' });
  });

  it('写不进去时一个都不换', async () => {
    const before = files();
    // assets/c.bin 是文件，不能当文件夹用
    await expect(replaceFiles(dir, [['a.txt', 'new a'], ['assets/c.bin/x', 'x']])).rejects.toThrow();
    expect(files()).toEqual(before);
    expect(existsSync(join(dir, 'assets/c.bin'))).toBe(true);
  });
});
