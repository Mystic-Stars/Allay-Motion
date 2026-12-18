// D005 关卡完成结算 allay.builtin.dungeons-mission-complete（docs/templates/dungeons-mission-complete.md）。标题：
// 画面压暗；金色小标题和白色大字的任务名砸下来；中间的金色菱形徽记和紫边六边形等级牌弹出，玩家名和一个大数字跳涨；
// 左下“任务结果”、经验条涨（可以跨过升级）、四个结果格子依次升起、数字跳涨；最后右下的金色菱形奖励弹出。
// 只用公开的模板接口；版式、时刻、形状在 layout.ts（纯函数）。
import type { FontStyle, SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { overlayWindows } from '../../_lib/src/timing';
import { fadeInOut } from '../../_lib/src/fade';
import { sampleCues } from '../../_lib/src/cues';
import { createGui, fontOf, linesOf, num, rgbOf, str, type Gui } from '../../_lib/src/gui-kit';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import {
  appear,
  BADGE,
  BAR,
  BAR_FILL,
  barAt,
  BOXES,
  COUNT,
  coverage,
  CUES,
  diamondDistance,
  easeOutCubic,
  EMBLEM,
  formatCount,
  HEADLINE,
  hexDistance,
  KICKER,
  NAME,
  parseStat,
  PLAYER,
  POP,
  popScale,
  RESULTS,
  REWARD,
  SLAM,
  slamScale,
  screenBlock,
} from './layout';

const GOLD = '#F3CD4E';
const STEPS = 16;

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const inDur = num(params.inDuration, 3.2);
    const win = overlayWindows(stage.fps, inDur, num(params.hold, 2.6), num(params.outDuration, 0.5));
    const pace = inDur / 3.2;
    const at = (c: number) => win.in.start + c * pace;
    const block = screenBlock(stage, num(params.scale, 1));
    const k = block.k;
    const disposables: { dispose(): void }[] = [];

    // ---- 程序画的贴图：菱形框（金色上亮下暗）、实心菱形、六边形（实心、描边）
    const makeTex = (w: number, h: number, px: (x: number, y: number) => [number, number, number, number]): Texture => {
      const data = new Uint8Array(w * h * 4);
      // DataTexture 的第一行在下面
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(px(x + 0.5, h - y - 0.5), (y * w + x) * 4);
      const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      disposables.push(tex);
      return tex;
    };
    const D = 128;
    const band = D * EMBLEM.frame;
    const frameTex = makeTex(D, D, (x, y) => {
      const d = diamondDistance(x, y, D);
      const a = Math.min(coverage(d), coverage(-d - band));
      const f = y / D;
      // 上亮下暗的金：#FFE89A → #D9952E，中间一道亮线
      const hi = Math.exp(-Math.pow((-d - band / 2) / (band / 4), 2)) * 0.35;
      const r = 255;
      const g = Math.round(232 - (232 - 149) * f + hi * 40);
      const b = Math.round(154 - (154 - 46) * f + hi * 80);
      return [r, Math.min(255, g), Math.min(255, b), Math.round(a * 255)];
    });
    const fillTex = makeTex(D, D, (x, y) => [255, 255, 255, Math.round(coverage(diamondDistance(x, y, D)) * 255)]);
    const H = 96;
    const HW = Math.round((H * BADGE.w) / BADGE.h);
    const hexFill = makeTex(HW, H, (x, y) => [255, 255, 255, Math.round(coverage(hexDistance(x, y, HW, H)) * 255)]);
    const lineW = (BADGE.line * H) / BADGE.h;
    const hexLine = makeTex(HW, H, (x, y) => {
      const d = hexDistance(x, y, HW, H);
      return [255, 255, 255, Math.round(Math.min(coverage(d), coverage(-d - lineW)) * 255)];
    });
    const glow = glowTexture(ctx, 64, 0.2);
    disposables.push(glow);

    // ---- 压暗
    const dimGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const dimMat = new THREE.MeshBasicMaterial({ color: 0x05060c, transparent: true, depthWrite: false });
    const dim = new THREE.Mesh(dimGeo, dimMat);
    dim.position.z = -1;
    ctx.scene.add(dim);
    disposables.push(dimGeo, dimMat);
    const dimAmount = Math.min(1, Math.max(0, num(params.dim, 0.6)));

    // 每个能单独缩放的部件一个 gui，原点放在它的中心
    const sub = (cx: number, cy: number, z: number): Gui => {
      const g = createGui(ctx, k);
      g.root.position.set(block.x(cx), block.y(cy), z);
      return g;
    };
    const main = sub(0, 0, 0);
    const T = (text: string, size: number, color: string, font: FontStyle, align: 'left' | 'center' | 'right', maxWidth?: number): TextObject =>
      ctx.text.create({ text, size: size * k, color, align, font, ...(maxWidth ? { maxWidth: maxWidth * k } : {}) });
    const sans = fontOf(params.bodyFont);
    const pixel = fontOf(params.numberFont);
    const fades: { obj: { setOpacity(a: number): void }; at: number; dur?: number }[] = [];

    // ---- 标题
    const kicker = T(str(params.kicker, ''), KICKER.size, rgbOf(params.kickerColor, GOLD), fontOf(params.kickerFont), 'center');
    main.putText(kicker, 960, KICKER.y, 0.5);
    fades.push({ obj: kicker, at: at(CUES.kicker) });
    const nameG = sub(960, NAME.y, 0.5);
    const titleFont = { ...fontOf(params.titleFont), shadow: false };
    const nameBody = T(str(params.title, ''), NAME.size, rgbOf(params.titleColor, '#FFFFFF'), titleFont, 'center', NAME.maxW);
    const nameShadow = T(str(params.title, ''), NAME.size, '#150C0D', titleFont, 'center', NAME.maxW);
    // 组的原点是标题顶的中点；文字原点在它自己的竖直中线
    nameBody.object.position.set(0, -nameBody.height / 2, 0.2);
    nameShadow.object.position.set(NAME.shadow * k, -nameBody.height / 2 - NAME.shadow * k, 0.1);
    nameG.root.add(nameBody.object, nameShadow.object);

    // ---- 徽记（金框菱形、暗底、可选的头像图）
    const emblemG = sub(EMBLEM.cx, EMBLEM.cy, 0.2);
    const halo = emblemG.quads(1, glow, 0);
    halo.rect(0, -EMBLEM.half * 1.7, -EMBLEM.half * 1.7, EMBLEM.half * 3.4, EMBLEM.half * 3.4);
    halo.color(0, '#FFC94A', 0.35);
    halo.commit();
    const eFill = emblemG.quads(1, fillTex, 0.1);
    eFill.rect(0, -EMBLEM.half, -EMBLEM.half, EMBLEM.half * 2, EMBLEM.half * 2);
    eFill.color(0, '#1A1426', 0.92);
    eFill.commit();
    let portrait: Texture | null = null;
    if (typeof params.portrait === 'string' && params.portrait.trim() !== '') portrait = await ctx.resources.texture(params.portrait, { optional: true, filter: 'linear' });
    const pic = emblemG.quads(1, portrait, 0.2);
    if (portrait) {
      const s = EMBLEM.half * 1.15;
      pic.rect(0, -s / 2, -s / 2, s, s);
    } else pic.hide(0);
    pic.commit();
    const eFrame = emblemG.quads(1, frameTex, 0.3);
    eFrame.rect(0, -EMBLEM.half, -EMBLEM.half, EMBLEM.half * 2, EMBLEM.half * 2);
    eFrame.commit();

    // ---- 等级牌
    const badgeG = sub(BADGE.cx, BADGE.cy, 0.6);
    const bFill = badgeG.quads(1, hexFill, 0);
    bFill.rect(0, -BADGE.w / 2, -BADGE.h / 2, BADGE.w, BADGE.h);
    bFill.color(0, '#0E0C14');
    bFill.commit();
    const bLine = badgeG.quads(1, hexLine, 0.1);
    bLine.rect(0, -BADGE.w / 2, -BADGE.h / 2, BADGE.w, BADGE.h);
    bLine.color(0, rgbOf(params.badgeColor, '#8B3FD6'));
    bLine.commit();
    const spiral = await ctx.resources.texture('allay:dungeons/icons/enchant_point', { optional: true });
    const bIcon = badgeG.quads(1, spiral, 0.2);
    bIcon.rect(0, -BADGE.icon / 2, BADGE.iconY - BADGE.cy - BADGE.icon / 2, BADGE.icon, BADGE.icon);
    if (!spiral) bIcon.color(0, '#B46CF0');
    bIcon.commit();
    const bLabel = T(str(params.levelLabel, ''), BADGE.labelSize, '#FFFFFF', { ...sans, bold: true }, 'center');
    badgeG.putText(bLabel, 0, BADGE.labelY - BADGE.cy - (BADGE.labelSize * 7) / 2, 0.3);
    const level = Math.max(0, Math.round(num(params.level, 89)));
    const bNum = T(String(level), BADGE.numSize, '#FFFFFF', pixel, 'center');
    badgeG.putText(bNum, 0, BADGE.numY - BADGE.cy, 0.3);

    // ---- 玩家名、大数字
    const player = T(str(params.player, ''), PLAYER.size, '#FFFFFF', { ...sans, bold: true, shadow: true }, 'center');
    main.put(player.object, 960, PLAYER.y, 0.6);
    fades.push({ obj: player, at: at(CUES.emblem) + 0.2 });
    // 跳涨的数字：每个会出现的值在 setup 里建好（分 STEPS 步），update 里只切换显示哪一个
    const counter = (g: Gui, value: number | null, suffix: string, raw: string, size: number, align: 'left' | 'center', x: number, y: number, z: number): TextObject[] => {
      const values = value === null ? [raw] : Array.from({ length: STEPS + 1 }, (_, i) => formatCount((value * i) / STEPS) + suffix);
      return values.map((s) => {
        const o = T(s, size, '#FFFFFF', pixel, align);
        g.putText(o, x, y, z);
        o.setOpacity(0);
        return o;
      });
    };
    const head = parseStat(`=${str(params.headline, '30866')}`);
    const headNums = counter(main, head.value, head.suffix, head.text, HEADLINE.size, 'center', 960, HEADLINE.y, 0.6);
    const headLabel = T(str(params.headlineLabel, ''), HEADLINE.labelSize, '#BFBFBF', sans, 'center');
    main.put(headLabel.object, 960, HEADLINE.labelY, 0.6);
    fades.push({ obj: headLabel, at: at(CUES.headline) });

    // ---- 任务结果、经验条
    const results = T(str(params.resultsLabel, ''), RESULTS.size, '#FFFFFF', pixel, 'left');
    main.putText(results, RESULTS.x, RESULTS.y, 0.6);
    fades.push({ obj: results, at: at(CUES.results) });
    const barLabel = T(str(params.barLabel, ''), RESULTS.size, '#FFFFFF', { ...sans, bold: true }, 'left');
    main.put(barLabel.object, BAR.labelX, BAR.y + BAR.h / 2, 0.6);
    fades.push({ obj: barLabel, at: at(CUES.bar) });
    const barQ = main.quads(3, null, 0.4);
    barQ.rect(0, BAR.x, BAR.y, BAR.w, BAR.h);
    barQ.color(0, '#2A2833');
    barQ.color(1, rgbOf(params.barColor, '#E84E2C'));
    barQ.color(2, '#FFFFFF');
    const xpFrom = Math.max(0, num(params.xpFrom, 0.05));
    const xpTo = Math.max(xpFrom, num(params.xpTo, 0.25));
    const maxUps = Math.min(5, Math.floor(xpTo));
    const rank = Math.round(num(params.rank, 15));
    const nextPrefix = str(params.nextLabel, '');
    const nexts = Array.from({ length: maxUps + 1 }, (_, i) => {
      const o = T(`${nextPrefix}${rank + 1 + i}`, BAR.nextSize, '#BDBDBD', sans, 'right');
      main.put(o.object, BAR.x + BAR.w, BAR.nextY, 0.6);
      o.setOpacity(0);
      return o;
    });

    // ---- 四个结果格子
    const stats = linesOf(params.stats, 4).map(parseStat);
    const boxes = stats.map((s, i) => {
      const x0 = BOXES.x[i]!;
      const g = sub(x0, BOXES.y, 0.5);
      const q = g.quads(5, null, 0);
      const { w, h, border: b } = BOXES;
      q.rect(0, 0, 0, w, h);
      q.color(0, '#0C0E18', 0.88);
      q.rect(1, 0, 0, w, b);
      q.rect(2, 0, h - b, w, b);
      q.rect(3, 0, 0, b, h);
      q.rect(4, w - b, 0, b, h);
      for (let j = 1; j < 5; j++) q.color(j, '#2B2C36');
      q.commit();
      const label = T(s.label, BOXES.labelSize, '#C8C8C8', sans, 'left', w - 30);
      g.put(label.object, BOXES.labelX, BOXES.labelY - BOXES.y, 0.2);
      const nums = counter(g, s.value, s.suffix, s.text, BOXES.valueSize, 'left', BOXES.labelX, BOXES.valueY - BOXES.y, 0.2);
      return { g, q, label, nums, at: at(CUES.boxes + i * CUES.boxStagger) };
    });

    // ---- 奖励
    const rewardG = sub(REWARD.cx, REWARD.cy, 0.7);
    const rHalo = rewardG.quads(1, glow, 0);
    rHalo.rect(0, -REWARD.half * 1.8, -REWARD.half * 1.8, REWARD.half * 3.6, REWARD.half * 3.6);
    rHalo.color(0, '#FFC94A', 0.4);
    rHalo.commit();
    const rFill = rewardG.quads(1, fillTex, 0.1);
    rFill.rect(0, -REWARD.half, -REWARD.half, REWARD.half * 2, REWARD.half * 2);
    rFill.color(0, '#1A1426', 0.9);
    rFill.commit();
    const rFrame = rewardG.quads(1, frameTex, 0.3);
    rFrame.rect(0, -REWARD.half, -REWARD.half, REWARD.half * 2, REWARD.half * 2);
    rFrame.commit();
    const rewardId = str(params.reward, '');
    const item = rewardId ? await ctx.resources.item(rewardId, { optional: true }) : null;
    if (item) {
      const icon = item.single({ view: 'gui' });
      icon.scale.setScalar(REWARD.icon * k);
      icon.position.set(0, 0, 0.2);
      rewardG.root.add(icon);
    }
    const btn = rewardG.quads(2, fillTex, 0.4);
    const bx = REWARD.button.cx - REWARD.cx;
    const by = REWARD.button.cy - REWARD.cy;
    btn.rect(0, bx - REWARD.button.half, by - REWARD.button.half, REWARD.button.half * 2, REWARD.button.half * 2);
    btn.color(0, '#E9A93A');
    btn.rect(1, bx - REWARD.button.half * 0.82, by - REWARD.button.half * 0.82, REWARD.button.half * 1.64, REWARD.button.half * 1.64);
    btn.color(1, '#FFD45A');
    btn.commit();
    const arrow = T('>', 2.4, '#5A3A10', { family: 'embedded:default', bold: true }, 'center');
    rewardG.put(arrow.object, bx, by, 0.5);

    // ---- 音效
    const gain = num(params.volume, 0.8);
    if (typeof params.titleSound === 'string') ctx.audio.cue(params.titleSound, at(CUES.name), { gain });
    if (typeof params.countSound === 'string') ctx.audio.cue(params.countSound, at(CUES.headline), { gain: gain * 0.6 });
    if (typeof params.levelSound === 'string' && maxUps > 0) {
      // 每跨过一次升级（经验条按缓入缓出涨，跨过 n 的时刻按反函数求不方便，取近似：在涨的过程里均分）
      const ups = Array.from({ length: maxUps }, (_, i) => at(CUES.bar) + BAR_FILL * pace * ((i + 1 - xpFrom) / Math.max(1e-6, xpTo - xpFrom)));
      for (const t of sampleCues(ups)) ctx.audio.cue(params.levelSound, t, { gain });
    }
    if (typeof params.rewardSound === 'string') ctx.audio.cue(params.rewardSound, at(CUES.reward), { gain });

    const show = (list: TextObject[], u: number, alpha: number) => {
      const idx = list.length === 1 ? 0 : Math.min(list.length - 1, Math.floor(easeOutCubic(u) * STEPS + 1e-9));
      list.forEach((o, i) => o.setOpacity(i === idx ? alpha : 0));
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const a = fadeInOut(t, win);
        dimMat.opacity = dimAmount * a;
        for (const f of fades) f.obj.setOpacity(a * appear(t, f.at, f.dur));

        const n = (t - at(CUES.name)) / (SLAM * pace);
        nameG.root.scale.setScalar(slamScale(n));
        const na = a * appear(t, at(CUES.name), 0.12 * pace);
        nameBody.setOpacity(na);
        nameShadow.setOpacity(na);

        const e = (t - at(CUES.emblem)) / (POP * pace);
        emblemG.root.scale.setScalar(Math.max(1e-4, popScale(e)));
        const ea = a * appear(t, at(CUES.emblem), 0.1 * pace);
        for (const q of [halo, eFill, pic, eFrame]) q.setOpacity(ea);
        const b = (t - at(CUES.badge)) / (POP * pace);
        badgeG.root.scale.setScalar(Math.max(1e-4, popScale(b)));
        const ba = a * appear(t, at(CUES.badge), 0.1 * pace);
        for (const q of [bFill, bLine, bIcon]) q.setOpacity(ba);
        bLabel.setOpacity(ba);
        bNum.setOpacity(ba);

        show(headNums, (t - at(CUES.headline)) / (COUNT * pace), a * appear(t, at(CUES.headline), 0.15));

        // 经验条：跨过升级时白闪一下
        const bu = (t - at(CUES.bar)) / (BAR_FILL * pace);
        const bar = barAt(bu, xpFrom, xpTo);
        const barA = a * appear(t, at(CUES.bar), 0.2);
        if (bar.fill <= 0.001) barQ.hide(1);
        else barQ.rect(1, BAR.x, BAR.y, BAR.w * bar.fill, BAR.h);
        const crossed = bar.ups > 0 ? bu - (bar.ups - xpFrom) / Math.max(1e-6, xpTo - xpFrom) : -1;
        const flash = crossed >= 0 && crossed < 0.25 ? 1 - crossed / 0.25 : 0;
        if (flash <= 0) barQ.hide(2);
        else {
          barQ.rect(2, BAR.x, BAR.y - 3, BAR.w, BAR.h + 6);
          barQ.color(2, '#FFFFFF', 0.7 * flash);
        }
        barQ.commit();
        barQ.setOpacity(barA);
        nexts.forEach((o, i) => o.setOpacity(i === Math.min(bar.ups, maxUps) ? barA : 0));

        for (const box of boxes) {
          const u = appear(t, box.at, 0.3 * pace);
          box.g.root.position.y = block.y(BOXES.y + 24 * (1 - easeOutCubic(u)));
          box.q.setOpacity(a * u);
          box.label.setOpacity(a * u);
          show(box.nums, (t - box.at - 0.15 * pace) / (COUNT * pace), a * u);
        }

        const r = (t - at(CUES.reward)) / (POP * pace);
        rewardG.root.scale.setScalar(Math.max(1e-4, popScale(r)));
        const ra = a * appear(t, at(CUES.reward), 0.1 * pace);
        rewardG.root.visible = ra > 0;
        for (const q of [rHalo, rFill, rFrame, btn]) q.setOpacity(ra);
        arrow.setOpacity(ra);
      },
      dispose() {
        for (const q of [halo, eFill, pic, eFrame, bFill, bLine, bIcon, barQ, rHalo, rFill, rFrame, btn, ...boxes.map((x) => x.q)]) q.dispose();
        for (const d of disposables) d.dispose();
      },
    };
  },
};

export default template;
