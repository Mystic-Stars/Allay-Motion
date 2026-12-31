import { describe, expect, it } from 'vitest';
import { CINEMATIC_SCENES, CINEMATIC_STYLES, cinematicDoc, DEFAULT_CINEMATIC, frameCinematic, MAX_CAST, placeCinematicTitle, POSE_SETS, SHOT_COUNT, withStyle, wrapTitle, type CinematicSpec } from '../../apps/desktop/src/shared/animation/cover-cinematic';
import type { SkinValue } from '../../packages/template-sdk/src/index';

const WIDE = { width: 1920, height: 1080 }, TALL = { width: 1080, height: 1920 };
const SIZES = [WIDE, TALL];
const label = (key: string) => key.split('.').at(-1)!;
const steve: SkinValue = { source: 'default', model: 'wide' };
const cast = (n: number): SkinValue[] => Array.from({ length: n }, () => steve);
const make = (patch: Partial<CinematicSpec>, size = WIDE, vanilla = true) => cinematicDoc({ ...DEFAULT_CINEMATIC, ...patch }, 'cover', size, label, { vanilla });
const shots = CINEMATIC_STYLES.flatMap((style) => Array.from({ length: SHOT_COUNT }, (_, shot) => ({ style, shot })));

describe('T-COVER-28 大片画风', () => {
  it.each(shots)('$style 构图 $shot：1–4 人、横竖版，脸都完整在画内，标题不碰脸也不出画', ({ style, shot }) => {
    for (const size of SIZES) for (let n = 1; n <= MAX_CAST; n++) {
      const at = `${size.width}x${size.height} ${n} 人`;
      const { faces } = frameCinematic({ style, shot, cast: n }, size);
      expect(faces).toHaveLength(n);
      for (const f of faces) {
        expect(Math.abs(f.left), at).toBeLessThan(size.width / 2);
        expect(Math.abs(f.right), at).toBeLessThan(size.width / 2);
        expect(Math.abs(f.top), at).toBeLessThan(size.height / 2);
        expect(Math.abs(f.bottom), at).toBeLessThan(size.height / 2);
      }
      for (const title of ['一百天', '一起在这个世界生存一百天', 'HARDCORE', 'We survived 100 days together']) {
        const { box } = placeCinematicTitle(title, faces, size)!;
        expect(box.left, `${at} ${title}`).toBeGreaterThanOrEqual(-size.width / 2);
        expect(box.right, `${at} ${title}`).toBeLessThanOrEqual(size.width / 2);
        for (const f of faces) expect(box.right <= f.left || box.left >= f.right || box.top <= f.bottom || box.bottom >= f.top, `${at} ${title}`).toBe(true);
      }
    }
  });

  it.each(shots)('$style 构图 $shot：镜头和脸之间没有布景方块', ({ style, shot }) => {
    for (const scene of CINEMATIC_SCENES[style]) for (const size of SIZES) for (let n = 1; n <= MAX_CAST; n++) {
      const { eye, heads } = frameCinematic({ style, shot, cast: n }, size);
      const doc = make({ style, scene, shot, skins: cast(n) }, size);
      const player = doc.layers.find((l) => l.id === 'hero');
      if (player?.type !== 'player') throw new Error('no hero');
      const unit = player.size as number;
      for (const layer of doc.layers) {
        if (layer.type !== 'block') continue;
        const p = layer.props as Record<string, number | undefined>, k = (layer.size as number) / unit;
        const count = layer.repeat?.mode === 'grid' ? [layer.repeat.cols, layer.repeat.rows, layer.repeat.layers ?? 1] : [1, 1, 1];
        const half = count.map((c, i) => ((c as number) * k * (p[['scaleX', 'scaleY', 'scaleZ'][i]!] ?? 1)) / 2);
        const mid = [p.x ?? 0, p.y ?? 0, p.z ?? 0].map((v) => v / unit);
        for (const head of heads) {
          // 线段和盒子求交；到脸前面一点就算到了
          let [from, to] = [0, 0.97];
          for (let i = 0; i < 3; i++) {
            const d = head[i]! - eye[i]!;
            const [a, b] = [mid[i]! - half[i]! - eye[i]!, mid[i]! + half[i]! - eye[i]!].map((v) => v / (d || 1e-9)).sort((x, y) => x - y) as [number, number];
            [from, to] = [Math.max(from, a), Math.min(to, b)];
          }
          expect(from >= to, `${scene} ${size.width} ${n} 人 ${layer.block as string} ${mid.join()}`).toBe(true);
        }
      }
    }
  });

  it('每个场景、每套姿势都是合法的单帧封面，同样的选择得到同一份文档', () => {
    for (const style of CINEMATIC_STYLES) for (const scene of CINEMATIC_SCENES[style]) for (let pose = 0; pose < POSE_SETS; pose++) {
      const spec = { style, scene, pose, skins: cast(MAX_CAST), title: '一百天' };
      const doc = make(spec);
      expect(doc.cover).toEqual({ t: 0 });
      expect(doc.layers.filter((l) => l.type === 'player')).toHaveLength(MAX_CAST);
      expect(JSON.stringify(make(spec))).toBe(JSON.stringify(doc));
    }
  });

  it('没有游戏素材时不引用原版皮肤和物品，自己选的皮肤照用', () => {
    const own: SkinValue = { source: 'user', id: 'a'.repeat(64), model: 'slim' };
    for (const style of CINEMATIC_STYLES) {
      const players = make({ style, scene: CINEMATIC_SCENES[style][0], skins: [steve, own] }, WIDE, false).layers.filter((l) => l.type === 'player');
      expect(players[0]!.skin).not.toEqual(steve);
      expect(players[1]!.skin).toEqual(own);
      for (const p of players) expect(p.items).toBeUndefined();
    }
  });

  it('换画风保留角色、标题、构图和姿势；标题空着就没有标题图层', () => {
    const spec: CinematicSpec = { style: 'meadow', scene: 'blossom', shot: 2, pose: 1, skins: cast(3), title: '一百天' };
    expect(withStyle(spec, 'studio')).toEqual({ ...spec, style: 'studio', scene: 'lemon' });
    expect(make({ title: '  ' }).layers.some((l) => l.type === 'text')).toBe(false);
    expect(wrapTitle('一起生存一百天', 6)).toEqual(['一起生存', '一百天']);
  });
});
