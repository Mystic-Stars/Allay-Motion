import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// 端到端和引擎测试要显卡，不在 GitHub 上跑，加载不起来时没有人看得到。这里只列出用例、不启动应用：
// 任何一个文件加载失败，Playwright 会报错退出、一条用例都列不出来。
const ROOT = resolve(import.meta.dirname, '../..');
const CLI = join(dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json')), 'cli.js');

describe('T-E2E-LOAD 要显卡的测试文件一起也能加载', () => {
  it.each([['端到端', []], ['引擎', ['--config', 'playwright.engine.config.ts']]])('%s', (_name, args) => {
    const r = spawnSync(process.execPath, [CLI, 'test', '--list', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 110_000 });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    expect(r.stdout).toMatch(/Total: [1-9]\d* tests/);
  }, 120_000);
});
