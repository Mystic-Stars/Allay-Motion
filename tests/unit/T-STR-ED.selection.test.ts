// 结构编辑器第 4 步（docs/structures.md 13.3、13.5 的 T-STR-ED-2）：框选、填充、复制粘贴、旋转、镜像，
// 旋转和镜像时方块状态跟着变；还有视口的投影（截图脚本靠它点准某一格的某个面）和方块图标的批量请求。
import { describe, expect, it } from 'vitest';
import { cameraSpec, fitOrbit, projectPoint, rayAt } from '../../apps/desktop/src/renderer/features/structure-editor/orbit';
import { boxFrom, boxIndices, clampBox, copyBox, mirrorClip, mirrorState, pasteCells, rotateClip, rotateState, type Clip } from '../../apps/desktop/src/renderer/features/structure-editor/selection';

// store.ts、icons.ts 会引入宿主的资源模块（要 window.allay）：按需动态引入并提供最小的桩
async function loadStore() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/store');
}
async function loadIcons() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/icons');
}

describe('T-STR-ED-2 方块状态跟着旋转、镜像', () => {
  it('楼梯：朝向顺时针转，上下半不变；镜像时朝向翻、转角左右对调', () => {
    const s = 'minecraft:oak_stairs[facing=north,half=top,shape=straight]';
    expect(rotateState(s, 1)).toBe('minecraft:oak_stairs[facing=east,half=top,shape=straight]');
    expect(rotateState(s, 2)).toBe('minecraft:oak_stairs[facing=south,half=top,shape=straight]');
    expect(rotateState(s, 3)).toBe('minecraft:oak_stairs[facing=west,half=top,shape=straight]');
    expect(rotateState(s, 4)).toBe(s);
    expect(mirrorState('minecraft:oak_stairs[facing=east,half=bottom,shape=inner_left]', 'x')).toBe('minecraft:oak_stairs[facing=west,half=bottom,shape=inner_right]');
    expect(mirrorState('minecraft:oak_stairs[facing=east,half=bottom,shape=outer_right]', 'z')).toBe('minecraft:oak_stairs[facing=east,half=bottom,shape=outer_left]');
  });

  it('原木：转 90° 时 x、z 轴对调，y 不变；镜像不变', () => {
    expect(rotateState('minecraft:oak_log[axis=x]', 1)).toBe('minecraft:oak_log[axis=z]');
    expect(rotateState('minecraft:oak_log[axis=z]', 3)).toBe('minecraft:oak_log[axis=x]');
    expect(rotateState('minecraft:oak_log[axis=x]', 2)).toBe('minecraft:oak_log[axis=x]');
    expect(rotateState('minecraft:oak_log[axis=y]', 1)).toBe('minecraft:oak_log[axis=y]');
    expect(mirrorState('minecraft:oak_log[axis=x]', 'x')).toBe('minecraft:oak_log[axis=x]');
  });

  it('台阶、没有方向的方块不变', () => {
    expect(rotateState('minecraft:oak_slab[type=top]', 1)).toBe('minecraft:oak_slab[type=top]');
    expect(mirrorState('minecraft:stone', 'z')).toBe('minecraft:stone');
  });

  it('16 向的 rotation（告示牌、旗帜、头颅）', () => {
    expect(rotateState('minecraft:oak_sign[rotation=0]', 1)).toBe('minecraft:oak_sign[rotation=4]');
    expect(rotateState('minecraft:oak_sign[rotation=14]', 1)).toBe('minecraft:oak_sign[rotation=2]');
    expect(mirrorState('minecraft:oak_sign[rotation=4]', 'x')).toBe('minecraft:oak_sign[rotation=12]');
    expect(mirrorState('minecraft:oak_sign[rotation=0]', 'x')).toBe('minecraft:oak_sign[rotation=0]');
    expect(mirrorState('minecraft:oak_sign[rotation=0]', 'z')).toBe('minecraft:oak_sign[rotation=8]');
    expect(mirrorState('minecraft:oak_sign[rotation=4]', 'z')).toBe('minecraft:oak_sign[rotation=4]');
  });

  it('栅栏的连接属性整体挪位；铁轨的 shape；门镜像时换门轴', () => {
    expect(rotateState('minecraft:oak_fence[east=false,north=true,south=false,waterlogged=false,west=true]', 1)).toBe('minecraft:oak_fence[east=true,north=true,south=false,waterlogged=false,west=false]');
    expect(rotateState('minecraft:rail[shape=north_south]', 1)).toBe('minecraft:rail[shape=east_west]');
    expect(rotateState('minecraft:rail[shape=north_east]', 1)).toBe('minecraft:rail[shape=south_east]');
    expect(rotateState('minecraft:rail[shape=ascending_north]', 1)).toBe('minecraft:rail[shape=ascending_east]');
    expect(mirrorState('minecraft:rail[shape=north_west]', 'x')).toBe('minecraft:rail[shape=north_east]');
    expect(mirrorState('minecraft:oak_door[facing=north,half=lower,hinge=left,open=false,powered=false]', 'x')).toBe('minecraft:oak_door[facing=north,half=lower,hinge=right,open=false,powered=false]');
    expect(rotateState('minecraft:oak_door[facing=north,half=lower,hinge=left,open=false,powered=false]', 1)).toBe('minecraft:oak_door[facing=east,half=lower,hinge=left,open=false,powered=false]');
  });
});

/** 2 × 1 × 3 的一块（X=2、Z=3）：西北角楼梯朝北、东南角原木 x 轴 */
const CLIP: Clip = {
  size: [2, 1, 3],
  states: ['minecraft:oak_stairs[facing=north,half=bottom,shape=straight]', null, null, 'minecraft:stone', null, 'minecraft:oak_log[axis=x]'],
};

describe('T-STR-ED-2 选区的旋转、镜像：位置和状态一起变', () => {
  it('顺时针转 90°：尺寸 X、Z 对调，西北角到东北角，状态跟着转', () => {
    const r = rotateClip(CLIP, 1);
    expect(r.size).toEqual([3, 1, 2]);
    // (x, z) → (Z−1−z, x)：楼梯 (0,0) → (2,0)；石头 (1,1) → (1,1)；原木 (1,2) → (0,1)
    expect(r.states[0 * 3 + 2]).toBe('minecraft:oak_stairs[facing=east,half=bottom,shape=straight]');
    expect(r.states[1 * 3 + 1]).toBe('minecraft:stone');
    expect(r.states[1 * 3 + 0]).toBe('minecraft:oak_log[axis=z]');
    expect(r.states.filter((s) => s !== null)).toHaveLength(3);
    expect(rotateClip(CLIP, 4)).toEqual(CLIP);
  });

  it('镜像：东西翻时楼梯从西北到东北，朝北不变；南北翻时楼梯到西南、朝南', () => {
    const mx = mirrorClip(CLIP, 'x');
    expect(mx.states[1]).toBe('minecraft:oak_stairs[facing=north,half=bottom,shape=straight]');
    expect(mx.states[2 * 2 + 0]).toBe('minecraft:oak_log[axis=x]');
    const mz = mirrorClip(CLIP, 'z');
    expect(mz.states[2 * 2 + 0]).toBe('minecraft:oak_stairs[facing=south,half=bottom,shape=straight]');
    expect(mirrorClip(mirrorClip(CLIP, 'z'), 'z')).toEqual(CLIP);
  });

  it('框选的范围、下标、复制、粘贴（出界丢掉，可选不覆盖空气）', () => {
    const box = boxFrom([3, 0, 1], [1, 2, 0]);
    expect(box).toEqual({ min: [1, 0, 0], max: [3, 2, 1] });
    expect(clampBox({ min: [-2, 0, 0], max: [1, 9, 1] }, [4, 4, 4])).toEqual({ min: [0, 0, 0], max: [1, 3, 1] });
    expect(clampBox({ min: [5, 0, 0], max: [6, 0, 0] }, [4, 4, 4])).toBeNull();
    expect(boxIndices([4, 4, 4], { min: [1, 1, 1], max: [2, 1, 1] })).toEqual([(1 * 4 + 1) * 4 + 1, (1 * 4 + 1) * 4 + 2]);
    const data = { size: [2, 1, 3] as [number, number, number], palette: ['minecraft:air', ...CLIP.states.filter((s): s is string => s !== null)], blocks: Int32Array.from([1, 0, 0, 2, 0, 3]) };
    expect(copyBox(data as never, { min: [0, 0, 0], max: [1, 0, 2] })).toEqual(CLIP);
    const pasted = pasteCells([3, 1, 3], CLIP, [2, 0, 1]);
    // 只有 x = 2 的一列在里面：(0,0)→(2,1)、(0,1)→(2,2)；(0,2) 出界
    expect(pasted).toEqual([
      { index: 1 * 3 + 2, state: CLIP.states[0] },
      { index: 2 * 3 + 2, state: null },
    ]);
    expect(pasteCells([3, 1, 3], CLIP, [0, 0, 0], false)).toHaveLength(3);
  });

  it('原地旋转选区：清掉原来的、贴回转过的，楼梯朝向变了', async () => {
    const { useStructureEditor, useSelection, transformSelection, clickSelect, setTool, emptyStructure } = await loadStore();
    const data = emptyStructure([4, 1, 4]);
    const stairsN = 'minecraft:oak_stairs[facing=north,half=bottom,shape=straight]';
    const stairsE = 'minecraft:oak_stairs[facing=east,half=bottom,shape=straight]';
    // 调色板里先放好转过以后的状态，改格子时就不用烘焙（测试里没有宿主）
    data.palette.push(stairsN, stairsE);
    data.blocks[0] = 1;
    useStructureEditor.setState({ structure: { data, baked: data.palette.map(() => null), warnings: [], sourceId: null } });
    setTool('select');
    clickSelect([0, 0, 0]);
    clickSelect([1, 0, 0]);
    expect(useSelection.getState().box).toEqual({ min: [0, 0, 0], max: [1, 0, 0] });
    await transformSelection('rotate');
    // 2 × 1 × 1 转成 1 × 1 × 2：楼梯从 (0,0) 到 (0,0)（Z−1−z = 0, x = 0），朝东
    const at = (x: number, z: number) => data.palette[data.blocks[z * 4 + x]!];
    expect(at(0, 0)).toBe(stairsE);
    expect(at(1, 0)).toBe('minecraft:air');
    expect(useSelection.getState().box).toEqual({ min: [0, 0, 0], max: [0, 0, 1] });
  });
});

describe('视口投影：projectPoint 是 rayAt 的逆', () => {
  it.each(['persp', 'ortho'] as const)('%s', (mode) => {
    const cam = cameraSpec(fitOrbit([16, 16, 16], 1.5), mode);
    for (const [nx, ny] of [
      [0, 0],
      [0.5, -0.3],
      [-0.8, 0.6],
    ] as const) {
      const ray = rayAt(cam, nx, ny, 1.5);
      const p: [number, number, number] = [ray.origin[0] + ray.dir[0] * 30, ray.origin[1] + ray.dir[1] * 30, ray.origin[2] + ray.dir[2] * 30];
      const back = projectPoint(cam, p, 1.5);
      expect(back![0]).toBeCloseTo(nx, 6);
      expect(back![1]).toBeCloseTo(ny, 6);
    }
  });
});

describe('方块图标：同一帧的请求攒成一批（打开面板 1 秒内首屏有图标）', () => {
  it('一屏 60 个图标：一次烘焙、一次渲染；超过 64 个分两批；画好的缓存住', async () => {
    const icons = await loadIcons();
    let frame: (() => void) | null = null;
    const bakes: number[] = [];
    const renders: number[] = [];
    icons.setIconTestHooks({
      stamp: () => 'stamp-a',
      schedule: (fn) => {
        frame = fn;
      },
      bake: async (states) => {
        bakes.push(states.length);
        return { baked: states.map(() => ({})) };
      },
    });
    const sheet = { close() {} } as unknown as ImageBitmap;
    // 视口 Worker 还没准备好：先烘焙，等它登记了再画
    const early = icons.blockIcon('minecraft:early');
    frame!();
    await new Promise((r) => setTimeout(r, 0));
    expect(bakes).toEqual([1]);
    icons.registerIconRenderer(async (items, size) => {
      renders.push(items.length);
      return { sheet, cols: Math.ceil(Math.sqrt(items.length)), size, cells: items.map((_, i) => i), stats: { count: items.length, textureMs: 0, renderMs: 0 } };
    });
    expect(await early).toMatchObject({ x: 0, y: 0 });
    bakes.length = 0;
    renders.length = 0;
    frame = null;
    const ids = Array.from({ length: 60 }, (_, i) => `minecraft:b${i}`);
    const first = ids.map((id) => icons.blockIcon(id));
    expect(frame).not.toBeNull();
    frame!();
    const got = await Promise.all(first);
    expect(bakes).toEqual([60]);
    expect(renders).toEqual([60]);
    expect(got.every((g) => g !== null)).toBe(true);
    expect(got[9]).toMatchObject({ x: 1 * 40, y: 1 * 40, size: 40 });
    // 再要同样的：走缓存，不再请求
    await Promise.all(ids.map((id) => icons.blockIcon(id)));
    expect(bakes).toEqual([60]);
    // 一次要 100 个新的：64 + 36 两批
    frame = null;
    const more = Array.from({ length: 100 }, (_, i) => icons.blockIcon(`minecraft:c${i}`));
    frame!();
    await Promise.all(more);
    expect(renders).toEqual([60, 64, 36]);
    // 首屏的估算：格子视图 240 像素宽 6 列、一屏约 15 排 ≈ 90 个 → 2 批；每批一次烘焙 + 一次 Worker 往返
    expect(icons.iconStats().map((s) => s.count)).toEqual([1, 60, 64, 36]);
    icons.registerIconRenderer(null);
  });
});
