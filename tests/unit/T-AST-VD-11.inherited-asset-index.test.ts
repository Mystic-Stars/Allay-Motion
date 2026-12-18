// T-AST-VD-11（docs/decisions.md“结构与方块模型”S5 第 2 步补修）：模组加载器的版本目录（Fabric 等）自己的版本 JSON 没有 assetIndex，
// 只写了 inheritsFrom 时，资源索引用继承的那个原版的。本机真实情况：fabric-loader-0.19.3-26.1.2 的发布时间比 26.1.2 新、
// 被自动选成原版基底，以前它的原版层没有资源索引（没有音效、没有 zh_cn.json）。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listVersions, openVanillaLayer } from '../../apps/desktop/src/main/resources/vanilla';
import { solidPng, writeFiles, writeZip } from './helpers/resource-fixtures';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allay-vd11-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('T-AST-VD-11 继承的资源索引', () => {
  it('没有自己的 assetIndex、有 inheritsFrom：用原版的索引，资源索引里的文件读得到', async () => {
    const game = join(dir, '.minecraft');
    const jar = [{ name: 'assets/minecraft/textures/block/stone.png', data: solidPng('#808080') }];
    writeFiles(join(game, 'versions', '9.9'), { '9.9.json': JSON.stringify({ id: '9.9', type: 'release', releaseTime: '2030-01-01T00:00:00+00:00', assetIndex: { id: 'idx' } }) });
    writeZip(join(game, 'versions', '9.9', '9.9.jar'), jar);
    writeFiles(join(game, 'versions', 'fabric-loader-1-9.9'), { 'fabric-loader-1-9.9.json': JSON.stringify({ id: 'fabric-loader-1-9.9', inheritsFrom: '9.9', type: 'release', releaseTime: '2030-06-01T00:00:00+00:00' }) });
    writeZip(join(game, 'versions', 'fabric-loader-1-9.9', 'fabric-loader-1-9.9.jar'), jar);
    const text = JSON.stringify({ 'block.minecraft.stone': '石头' });
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha1').update(text).digest('hex');
    writeFiles(join(game, 'assets', 'indexes'), { 'idx.json': JSON.stringify({ objects: { 'minecraft/lang/zh_cn.json': { hash, size: Buffer.byteLength(text) } } }) });
    writeFiles(join(game, 'assets', 'objects', hash.slice(0, 2)), { [hash]: text });

    const versions = await listVersions(game);
    const fabric = versions.find((v) => v.versionId === 'fabric-loader-1-9.9')!;
    expect(fabric.assetIndexPath).toBe(join(game, 'assets', 'indexes', 'idx.json'));
    const layer = await openVanillaLayer(fabric);
    try {
      expect(new TextDecoder().decode((await layer.read('assets/minecraft/lang/zh_cn.json')) ?? new Uint8Array())).toBe(text);
      expect(layer.vanilla.hasAssetIndex).toBe(true);
    } finally {
      layer.close();
    }
  });

  it('继承的版本不在、或者也没有 assetIndex：照旧没有资源索引，不报错', async () => {
    const game = join(dir, '.minecraft');
    writeFiles(join(game, 'versions', 'mod-1'), { 'mod-1.json': JSON.stringify({ id: 'mod-1', inheritsFrom: '8.8', type: 'release', releaseTime: '2030-06-01T00:00:00+00:00' }) });
    writeZip(join(game, 'versions', 'mod-1', 'mod-1.jar'), [{ name: 'assets/minecraft/textures/block/stone.png', data: solidPng('#808080') }]);
    const [v] = await listVersions(game);
    expect(v?.assetIndexPath).toBeNull();
  });
});

describe('T-AST-VD-12 自动选原版：同一个游戏版本有纯原版目录时不选模组加载器的目录', () => {
  const jar = [{ name: 'assets/minecraft/textures/block/stone.png', data: solidPng('#808080') }];
  const version = (game: string, id: string, json: Record<string, unknown>) => {
    writeFiles(join(game, 'versions', id), { [`${id}.json`]: JSON.stringify({ id, type: 'release', ...json }) });
    writeZip(join(game, 'versions', id, `${id}.jar`), jar);
  };

  it('Fabric 目录的发布时间更新，仍选同版本的纯原版；没有纯原版时选 Fabric 的；更新的纯原版照样胜出', async () => {
    const { findLatestRelease } = await import('../../apps/desktop/src/main/resources/vanilla');
    const game = join(dir, '.minecraft');
    version(game, '9.9', { releaseTime: '2030-01-01T00:00:00+00:00' });
    version(game, 'fabric-loader-1-9.9', { inheritsFrom: '9.9', releaseTime: '2030-06-01T00:00:00+00:00' });
    expect((await findLatestRelease(game))?.versionId).toBe('9.9');
    // 版本列表里纯原版排在同版本的 Fabric 前面（自动挑选就是列表里第一个正式版，T-AST-VD-2）
    expect((await listVersions(game)).map((v) => v.versionId)).toEqual(['9.9', 'fabric-loader-1-9.9']);

    const onlyFabric = join(dir, 'other');
    version(onlyFabric, 'fabric-loader-1-8.8', { inheritsFrom: '8.8', releaseTime: '2030-06-01T00:00:00+00:00' });
    expect((await findLatestRelease(onlyFabric))?.versionId).toBe('fabric-loader-1-8.8');

    version(game, '10.0', { releaseTime: '2031-01-01T00:00:00+00:00' });
    expect((await findLatestRelease(game))?.versionId).toBe('10.0');
  });
});
