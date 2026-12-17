// C216 掉落物阵雨 allay.builtin.item-rain（docs/templates/item-rain.md）。
// 一种物品大大小小地从画面上边竖直落下来，一直下，最后不再落新的、落完为止。下落规律按参考片量（见 layout.ts）。
// 每件什么时候开始落、横坐标、大小在 setup 里用 ctx.random 一次排好；update 里只按 t 算位置（硬性规则 2）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { overlayWindows } from '../../_lib/src/timing';
import { RAIN, dropY, fallTime, makeDrops } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.242), num(params.hold, 6.767), num(params.outDuration, 0.392));
    const H = stage.height;
    const k = H / 1080;
    const scale = num(params.scale, 1);
    const speed = RAIN.speed * num(params.speed, 1);
    const rate = RAIN.rate * num(params.density, 1);
    const rng = ctx.random('rain');
    const drops = makeDrops(() => rng.next(), rate, win.out.start - win.in.start, RAIN.preroll);
    // 同时在画面里的最多件数：按最大的一件落完要多久算，再多留两格
    const pool = Math.max(1, Math.min(drops.length, Math.ceil(rate * fallTime(RAIN.sizeMax * scale, speed)) + 2));
    const id = str(params.item1, 'minecraft:totem_of_undying').trim() || 'minecraft:totem_of_undying';
    const handle = await ctx.resources.item(id);
    const thickness = num(params.thickness, 1);
    const shadow = num(params.shadow, 0.25);
    const slots = Array.from({ length: pool }, (_, i) =>
      // 池子里每格前后错开一点（比物品的厚度大），免得叠在一起的两件深度打架
      trackedItem(ctx, handle, { spriteTilt: 0, unit: k, thickness, shadow, z: i * 30 * k }),
    );
    const hide = { x: 0, y: 0, scale: 0, tilt: 0, width: 1 };

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.3) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const used = new Set<number>();
        if (t > win.in.start && t < win.out.end) {
          const tau = t - win.in.start;
          // 正在画面里的那一段：开始时刻在 [tau − 最长下落时间, tau] 之间
          const first = Math.max(0, Math.floor((tau + RAIN.preroll - fallTime(RAIN.sizeMax * scale, speed)) * rate) - 1);
          for (let i = first; i < drops.length; i++) {
            const d = drops[i]!;
            if (d.start > tau) break;
            const size = d.size * scale;
            const y = dropY({ ...d, size }, tau, speed);
            if (y === null || y - size / 2 > 1080) continue;
            const slot = i % pool;
            used.add(slot);
            slots[slot]!.update({ x: (d.x * 1920 - 960) * k, y: (540 - y) * k, scale: size, tilt: 0, width: 1 });
          }
        }
        for (let s = 0; s < pool; s++) if (!used.has(s)) slots[s]!.update(hide);
      },
      dispose() {
        for (const s of slots) s.dispose();
      },
    };
  },
};

export default template;
