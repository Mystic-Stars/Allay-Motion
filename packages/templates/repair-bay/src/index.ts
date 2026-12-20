// C184 全幅修复工位 allay.builtin.repair-bay（docs/templates/repair-bay.md）。
// 参考片 347 的结构：浅灰的整幅背景连同铁砧修复界面从画面下面推上来：左上一把锤子图标，右边“修复与命名”标题和深褐色名字栏（品红色的名字），
// 下面“格子 + 格子 → 格子”。受损的工具（带原版的耐久条）、修补料（右下角带数量）、修好的工具先后弹进三格。最后整幅往下退出。
// 背景、名字栏、格子、加号、箭头、锤子（原创像素画）都自绘；物品用资源栈的物品（可替换）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { TemplateModule } from '@allay/template-sdk';
import { alphaOf, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import {
  armorLight, ARROW, BAR, barTint, COUNT, CUES, durabilityBar, EDGE, FIELD, HAMMER, HAMMER_ART, HAMMER_INK, ICONS, ITEM, offsetAt, PLUS, POP_START, popAt, repairedOf, SEG, SLOT, slotCenter, SLOTS, TITLE,
} from './layout';

const INK: Record<string, string> = HAMMER_INK;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---- 整幅背景（舞台坐标，铺满），界面跟着它一起动 ----
    const backdrop = new THREE.Mesh(keep(new THREE.PlaneGeometry(stage.width, stage.height)), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.background, '#C5C5C5')), transparent: true, opacity: alphaOf(params.background), depthWrite: false })));
    backdrop.position.z = -500;
    backdrop.renderOrder = -100;
    scene.add(backdrop);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);

    // ---- 锤子 ----
    const runs: [number, number, number, string][] = [];
    HAMMER_ART.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const ch = row[x]!;
        let e = x;
        while (e < row.length && row[e] === ch) e++;
        if (ch !== '.') runs.push([x, y, e - x, INK[ch]!]);
        x = e;
      }
    });
    const hammer = keep(gui.quads(runs.length, null, -40));
    const half = HAMMER_ART.length * HAMMER.px / 2;
    const hx = HAMMER.x - half, hy = HAMMER.y - half;
    runs.forEach(([x, y, len, c], i) => { hammer.rect(i, hx + x * HAMMER.px, hy + y * HAMMER.px, len * HAMMER.px, HAMMER.px); hammer.color(i, c); });
    hammer.commit();

    // ---- 标题、名字栏 ----
    // 参考片的英文空格只占两格。按词排版，保留连续空格，其他字体和文字沿用整行排版。
    const line = (text: string, font: ReturnType<typeof fontOf>, size: number, color: string) => {
      const object = new THREE.Group();
      const words = font.family === 'embedded:default' && /^[ -~]+$/.test(text) && !font.underline && !font.strikethrough
        ? text.split(' ') : [text];
      let width = 0;
      for (const [index, word] of words.entries()) {
        if (index) width += 2 * size;
        if (!word) continue;
        const part = ctx.text.create({ text: word, font, size, color, align: 'left' });
        part.object.position.x = width;
        object.add(part.object);
        width += part.width;
      }
      return { object, width };
    };
    const titleText = str(params.title, '').trim();
    if (titleText) {
      const title = line(titleText, fontOf(params.titleFont), TITLE.size, rgbOf(params.titleColor, '#3A3A3A'));
      title.object.scale.setScalar(Math.min(1, FIELD.w / Math.max(1, title.width)));
      gui.put(title.object, TITLE.x, TITLE.y, -20);
    }
    const field = keep(gui.quads(6, null, -40));
    {
      const { x, y, w, h, edge: e } = FIELD;
      const fill = rgbOf(params.fieldColor, '#504230');
      const r = (i: number, rx: number, ry: number, rw: number, rh: number, c: string) => { field.rect(i, rx, ry, rw, rh); field.color(i, c); };
      // 参考片 720p 下白边约 6 像素，内沿依次为黑线、深木色和浅色斜面。
      r(0, x + 1.5 * e, y + 1.5 * e, w + 1, h, '#FFFFFF');
      r(1, x, y, w, h, '#000000');
      r(2, x + 2, y + 2, w - 4, h - 4, '#403325');
      r(3, x + 1.5 * e, y + 1.5 * e, w - 1.5 * e - 2, h - 1.5 * e - 3, '#20170F');
      r(4, x + 1.5 * e, y + 1.5 * e, w - 3 * e + 1, h - 3 * e - 1, '#6D5B46');
      r(5, x + 3 * e, y + 3 * e, w - 4.5 * e + 1, h - 4.5 * e - 1, fill);
      field.commit();
    }
    const nameText = str(params.name, '').trim();
    if (nameText) {
      const font = { ...fontOf(params.nameFont), shadow: false };
      const t = line(nameText, font, FIELD.size, rgbOf(params.nameColor, '#EE4AF0'));
      // 阴影落在木槽上，独立于前景字色。缩小长名字时连同投影一起缩放。
      const shadow = line(nameText, font, FIELD.size, '#2B2317');
      const s = Math.min(1, (FIELD.w - 60) / Math.max(1, t.width));
      const label = new THREE.Group();
      shadow.object.position.set(FIELD.size, -FIELD.size, -1);
      label.add(shadow.object, t.object);
      label.scale.set(s, s * .994, 1);
      gui.put(label, FIELD.textX, FIELD.textY, -20);
    }

    // ---- 格子、加号、箭头 ----
    const deco = keep(gui.quads(20, null, -40));
    let n = 0;
    const r = (x: number, y: number, w: number, h: number, c: string) => { deco.rect(n, x, y, w, h); deco.color(n++, c); };
    for (const s of SLOTS) {
      r(s.x + EDGE, s.y + EDGE, SLOT, SLOT, '#FFFFFF');
      r(s.x, s.y, SLOT, SLOT, '#343434');
      r(s.x + EDGE, s.y + EDGE, SLOT - EDGE, SLOT - EDGE, '#8A8A8A');
    }
    const gray = '#8A8A8A';
    r(PLUS.x - PLUS.len / 2, PLUS.y - PLUS.thick / 2, PLUS.len, PLUS.thick, gray);
    r(PLUS.x - PLUS.thick / 2, PLUS.y - PLUS.len / 2, PLUS.thick, PLUS.len, gray);
    r(ARROW.x0, ARROW.y - ARROW.thick / 2, ARROW.x1 - ARROW.x0, ARROW.thick, gray);
    for (let k = 0; k < ARROW.headCols; k++) {
      const hh = (15 - 2 * k) * ARROW.unit;
      r(ARROW.x1 + k * ARROW.col, ARROW.y - hh / 2, ARROW.col, hh, gray);
    }
    deco.commit();

    // ---- 物品（各自一个组：图标 + 耐久条 / 数量），整组弹出 ----
    const before = Math.min(100, Math.max(0, num(params.before, 24)));
    const after = repairedOf(before, num(params.after, 100));
    const piece = async (key: string, fallback: string, slot: number, durability: number | null, count: number) => {
      const id = str(params[key], fallback).trim();
      const h = id ? await ctx.resources.item(id, { optional: true }) : null;
      if (!h) return null;
      const holder = new THREE.Group();
      // 原片两件钻石胸甲都有流动附魔光，换成别的物品时保留物品本身的效果。
      const icon = h.single(slot !== 1 && id === 'minecraft:diamond_chestplate'
        ? { view: 'gui', glint: true } : { view: 'gui' });
      const pose = ICONS[slot]!;
      icon.scale.setScalar(ITEM * pose.scale);
      icon.position.set(pose.dx, pose.dy, 0);
      holder.add(icon);
      const light = { value: 0 };
      // 沿用真实网格、透明度和滚动附魔层，耐久条在补光之上。
      if (slot !== 1 && id === 'minecraft:diamond_chestplate' && h.kind === 'item') {
        icon.traverse((child) => {
          if (!(child instanceof THREE.Mesh) || !(child.material instanceof THREE.MeshBasicMaterial) || !child.material.map) return;
          const shine = keep(new THREE.ShaderMaterial({
            uniforms: { mask: { value: child.material.map }, light },
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            vertexShader: `varying vec2 vUv;
              void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
            fragmentShader: `varying vec2 vUv; uniform sampler2D mask; uniform float light;
              void main(){
                vec4 c=texture2D(mask,vUv);
                if(c.a<0.1) discard;
                gl_FragColor=vec4(light*vec3(1.,0.12+c.g,1.15),c.a);
              }`,
          }));
          child.add(new THREE.Mesh(child.geometry, shine));
        });
      }
      const bar = durability === null ? null : durabilityBar(durability);
      if (bar) {
        const q = keep(gui.quads(3, null, 0));
        gui.root.remove(q.object);
        // 黑底上下各多出一道细边，条面上沿仍和原来的格心对齐。
        q.rect(0, BAR.x, BAR.y - BAR.lip, BAR.width, BAR.height + 2 * BAR.lip); q.color(0, '#000000');
        q.rect(1, BAR.x, BAR.y, BAR.width, 8); q.color(1, '#2E2417');
        if (bar.width > 0) {
          q.rect(2, BAR.x, BAR.y, BAR.width * bar.width / 13, 8);
          q.color(2, barTint(bar.hue));
        } else q.hide(2);
        q.commit();
        // 附魔光是透明叠加层。耐久条最后画，避免黑底被叠成紫色。
        q.object.renderOrder = 1;
        q.object.position.z = 5;
        holder.add(q.object);
      }
      if (count > 1) {
        // 原片数字右下投影比宿主默认的四分之一亮度更暗，两层共用右对齐原点。
        const font = { ...fontOf(params.font), shadow: false };
        const addCount = (color: string, offset: number, z: number) => {
          const t = ctx.text.create({ text: String(count), font, size: COUNT.size, color, align: 'right' });
          t.object.position.set(COUNT.right + offset, -COUNT.y - offset, z);
          holder.add(t.object);
        };
        addCount('#181A1A', COUNT.size, 5);
        addCount('#E8EAED', 0, 6);
      }
      const c = slotCenter(slot);
      gui.put(holder, c.x, c.y, 10);
      return { holder, light };
    };
    const pieces = [
      await piece('tool', 'minecraft:diamond_chestplate', 0, before, 1),
      await piece('material', 'minecraft:diamond', 1, null, Math.round(num(params.count, 3))),
      await piece('result', 'minecraft:diamond_chestplate', 2, after, 1),
    ];

    if (pieces[0]) clock.cue(CUES.tool, 'placeSound', 'placeVolume');
    if (pieces[1]) clock.cue(CUES.material, 'placeSound', 'placeVolume');
    if (pieces[2]) clock.cue(CUES.result);

    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const off = offsetAt(f);
        backdrop.visible = visible && off < 1080;
        backdrop.position.y = -off * (stage.height / 1080);
        gui.root.visible = backdrop.visible;
        gui.root.position.y = backdrop.position.y;
        pieces.forEach((h, i) => {
          if (!h) return;
          const k = popAt(f, frame, POP_START[i]!);
          h.light.value = armorLight(f - POP_START[i]!);
          h.holder.visible = k > 0;
          h.holder.scale.setScalar(Math.max(1e-4, k));
        });
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};
export default template;
