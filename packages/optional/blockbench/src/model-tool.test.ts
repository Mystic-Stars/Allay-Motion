import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import tool from './model-tool';

const component = join(import.meta.dirname, '../component');

describe('T-MDL-80 内嵌建模组件的说明', () => {
  it('版本和构建脚本固定的标签一致；进应用的部分不引用组件的代码', () => {
    const build = readFileSync(join(component, 'build.mjs'), 'utf8');
    expect(build).toContain(`const VERSION = '${tool.version}';`);
    expect(build).toMatch(/const COMMIT = '[0-9a-f]{40}';/);
    for (const file of readdirSync(import.meta.dirname)) if (!file.endsWith('.test.ts')) expect(readFileSync(join(import.meta.dirname, file), 'utf8')).not.toMatch(/(from|import\(|require\()\s*['"][^'"]*component/);
  });

  it('组件里我们写的每个代码文件都标了许可', () => {
    const files = [...['build.mjs', 'harvest.cjs'].map((f) => join(component, f)), ...readdirSync(join(component, 'page')).map((f) => join(component, 'page', f))];
    for (const file of files) expect(readFileSync(file, 'utf8').split('\n')[0], file).toContain('SPDX-License-Identifier: GPL-3.0-or-later');
  });
});
