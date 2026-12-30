// 用程序生成的方块和真实的事件字段，验收入口、对齐、复查、跳转、撤销及授权取帧。
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { eventCues } from '../../apps/desktop/src/shared/animation/event-cues';
import { defaultDuel } from '../../apps/desktop/src/shared/animation/event-plan';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { packMcmeta, solidPng, tex, writeFiles } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

async function command(page: Page, id: string, input?: unknown) {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(r.message);
  return r.output;
}

test('T-ANIM-QA 在工作区检查构图、修正和撤销声音偏移、给授权的取帧返回复查建议', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const pack = join(dir, 'qa-pack');
  writeFiles(pack, { 'pack.mcmeta': packMcmeta('qa'), [tex('stone')]: solidPng('#AAAAAA') });
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({
    formatVersion: 1, ui: { onboardingCompleted: true, language: 'zh-CN' },
    resources: {
      vanilla: { consent: false, enabled: true, dir: null },
      packs: [{ id: 'folder:7f77c7a1-0202-4088-8888-000000000004', name: 'qa', source: { kind: 'folder', path: pack }, enabled: true }],
    },
  }));
  const { app, page } = await launchApp(dir);
  try {
    const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate(), undefined, { timeout: 30_000 });
    await ready();
    await command(page, 'animNew', { blank: true, duration: 4, output: { width: 480, height: 270, fps: 30 } });
    const read = async () => AnimationDocSchema.parse(JSON.parse((await command(page, 'animGet') as { text: string }).text));
    const plan = { ...defaultDuel(0), markers: false };
    const cues = eventCues(plan).filter((c) => c.sound);
    const sounds = cues.map((c, i) => ({ id: 'event-1-' + c.key, at: c.at + (i ? 0 : 0.1), sound: c.sound }));
    const data = AnimationDocSchema.parse({
      ...newAnimationDoc('QA', undefined, { blank: true, duration: 4 }), sounds,
      workArea: { from: 2, to: 3 },
      layers: [
        { type: 'group', id: 'event-1', name: 'Cue', eventSequence: { version: 1, language: 'zh-CN', aspect: 1, plan } },
        { type: 'block', id: 'hero', block: 'minecraft:stone', name: 'Hidden name', from: 0.5, to: 1.9, props: { x: 2000 } },
      ],
    });
    expect(await command(page, 'animSetText', { text: JSON.stringify(data) })).toMatchObject({ ok: true, issues: [] });
    await ready();
    await page.getByTestId('anim-ws-animate').click();
    await page.getByTestId('ws-quality').click();
    const dialog = page.getByTestId('quality-dialog');
    await expect(dialog.getByTestId('qa-outside')).toContainText('Hidden name');
    await expect(dialog.getByTestId('qa-offset')).toContainText('100');
    const outside = await dialog.getByTestId('qa-outside').getAttribute('data-index');
    await dialog.getByTestId('qa-search').fill('#' + outside);
    await expect(dialog.getByTestId('qa-outside')).toBeVisible();
    await expect(dialog.getByTestId('qa-offset')).toHaveCount(0);
    await dialog.getByTestId('qa-search').fill('');
    await page.screenshot({ path: test.info().outputPath('qa.png') });
    await dialog.getByTestId('qa-range-work').click();
    // 素材核对始终针对整片。测试包只有方块，缺失音效每种保留一项。
    await expect(dialog.getByTestId('qa-range-work')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByTestId('qa-missing')).toHaveCount(new Set(cues.map((c) => c.sound)).size);
    await expect(dialog.getByTestId('qa-offset')).toHaveCount(0);
    await expect(dialog.getByTestId('qa-outside')).toHaveCount(0);
    await dialog.getByRole('button', { name: /需复核\s*0$/ }).click();
    await expect(dialog.getByTestId('qa-empty')).toBeVisible();
    await dialog.getByTestId('qa-range-full').click();
    await dialog.getByRole('button', { name: '对齐音效' }).click();
    await expect(dialog.getByTestId('qa-offset')).toContainText(sounds[0]!.at.toFixed(3));
    await expect(dialog.getByTestId('qa-offset')).toContainText(cues[0]!.at.toFixed(3));
    await dialog.getByTestId('qa-offset').getByTestId('qa-decline').click();
    await expect(dialog.getByTestId('qa-offset')).toHaveCount(0);
    expect(await read()).toEqual(data);
    await dialog.getByTestId('qa-recheck').click();
    await expect(dialog.getByTestId('qa-filter-declined')).toContainText('1');
    await dialog.getByTestId('qa-filter-declined').click();
    await expect(dialog.getByTestId('qa-offset').getByTestId('qa-propose')).toHaveCount(0);
    await dialog.getByTestId('qa-restore').click();
    await dialog.getByTestId('qa-offset').getByTestId('qa-propose').click();
    await dialog.getByTestId('qa-apply').click();
    await expect(dialog.getByTestId('qa-outcome')).toContainText('音效起点已对齐');
    await expect(dialog.getByTestId('qa-outside')).toBeVisible();
    await expect(dialog.getByTestId('qa-offset')).toHaveCount(0);
    expect((await read()).sounds[0]!.at).toBe(cues[0]!.at);
    await dialog.getByTestId('qa-outside').getByTestId('qa-locate').click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-testid="anim-layer"][data-layer="hero"]')).toHaveAttribute('data-selected', 'true');
    await command(page, 'undo');
    expect((await read()).sounds[0]!.at).toBe(sounds[0]!.at);
    await ready();

    const connection = randomUUID();
    const ask = (action: unknown) => command(page, 'local.animation', { connection, action }) as Promise<Record<string, unknown>>;
    const render = { name: 'render_frames', args: { times: [1], maxEdge: 128 } };
    expect(await ask(render)).toEqual({ error: 'inactive' });
    expect(await ask({ grant: (await ask('describe')).target })).toEqual({ ok: true });
    const notes = (await ask(render)).notes;
    expect(notes).toEqual(expect.arrayContaining([expect.stringMatching(/Estimate.*hero.*outside/)]));
    expect(JSON.stringify(notes)).not.toContain('Hidden name');
    await ask('revoke');
    expect(await ask(render)).toEqual({ error: 'inactive' });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
