// 候选片：把一个内置模板按某个预设逐帧渲染成 PNG 序列，供和参考片并排对看（模板的视觉评审）。
// 不是验收测试：没设 ALLAY_CANDIDATE 时整条跳过，test:engine 里不会跑。
//
// ALLAY_CANDIDATE=<模板 id 或目录名>[:<预设 key>]，ALLAY_CANDIDATE_OUT=<输出目录>（须在仓库外），
// 可选 ALLAY_CANDIDATE_SIZE=1280x720（默认）、ALLAY_CANDIDATE_FPS=30（默认）、ALLAY_CANDIDATE_SUBFRAMES=8（默认）、
// ALLAY_CANDIDATE_SHUTTER=180（快门角，默认；和导出的运动模糊同一条子帧路径）。
// 资源是测试用的纯色假资源栈（fake-resources.ts），不含任何原版贴图；输出是直通 alpha 的 PNG。
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import { encodePng } from '../../scripts/mascot-bake/png';
import { applyPreset, TemplateManifestSchema, type ParamValues } from '../../packages/template-sdk/src/index';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const SPEC = process.env.ALLAY_CANDIDATE ?? '';
const OUT = process.env.ALLAY_CANDIDATE_OUT ?? '';

test('候选片：逐帧渲染一个内置模板', async () => {
  test.skip(SPEC === '' || OUT === '', '没设 ALLAY_CANDIDATE / ALLAY_CANDIDATE_OUT');
  const out = resolve(OUT);
  const rel = relative(ROOT, out);
  // 不同盘符时 relative 返回绝对路径，也算在仓库外
  if (!rel.startsWith('..') && !isAbsolute(rel)) throw new Error(`ALLAY_CANDIDATE_OUT must be outside the repository: ${out}`);
  const [w, h] = (process.env.ALLAY_CANDIDATE_SIZE ?? '1280x720').split('x').map(Number);
  const fps = Number(process.env.ALLAY_CANDIDATE_FPS ?? '30');
  const [name, presetKey] = SPEC.split(':');
  test.setTimeout(600_000);

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  const app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.harnessReady === true);
    type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
    const call = <K extends keyof Harness>(n: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> =>
      page.evaluate(([fn, a]) => (window.harness[fn as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])), [n, args] as const) as Promise<
        Awaited<ReturnType<Fn[K]>>
      >;
    const raw = await call('builtins');
    const id = Object.keys(raw).find((k) => k === name || k === `allay.builtin.${name}`);
    expect(id, `unknown template ${name}`).toBeDefined();
    const manifest = TemplateManifestSchema.parse(raw[id!]);
    let params: ParamValues = {};
    if (presetKey) {
      const preset = manifest.presets?.find((p) => p.key === presetKey);
      expect(preset, `unknown preset ${presetKey}`).toBeDefined();
      params = applyPreset(manifest.params ?? [], preset!, { locale: 'zh-CN' });
    }
    mkdirSync(out, { recursive: true });
    const output = { width: w!, height: h!, fps };
    const quality = { subframes: Number(process.env.ALLAY_CANDIDATE_SUBFRAMES ?? '8'), shutterAngle: Number(process.env.ALLAY_CANDIDATE_SHUTTER ?? '180') };
    // 长片可分段排队。区间左闭右开，仍按原始帧号采样和命名。
    const start = Number(process.env.ALLAY_CANDIDATE_START ?? 0);
    const end = Number(process.env.ALLAY_CANDIDATE_END ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) throw new Error('候选片帧区间无效');
    let total = Infinity;
    for (let from = start; from < Math.min(total, end); from += 10) {
      const r = await call('tplFrames', id!, output, quality, params, from, Math.min(10, end - from));
      expect(r.warnings).toEqual([]);
      total = r.total;
      r.frames.forEach((b64, k) => {
        const rgba = new Uint8Array(Buffer.from(b64, 'base64'));
        writeFileSync(join(out, `${String(from + k).padStart(4, '0')}.png`), encodePng({ width: w!, height: h!, data: rgba }));
      });
    }
    expect(start).toBeLessThan(total);
    console.log(`[candidate] ${id}${presetKey ? `:${presetKey}` : ''} ${Math.min(end, total) - start} frames (from ${start} of ${total}) ${w}x${h}@${fps} N=${quality.subframes} A=${quality.shutterAngle} → ${out}`);
  } finally {
    await app.close();
  }
});
