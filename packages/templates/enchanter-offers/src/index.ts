// C134 书台三选 allay.builtin.enchanter-offers（docs/templates/enchanter-offers.md）。
// 参考片 101 的结构：一块浅灰的原版风格面板从画面下面滑上来，上面一个小格放工作台图标（铁砧），下面三个大格，
// 左右两个白箭头指向中间。附魔书和要附魔的物品从左右两格下沿升进来，箭头从尾到尖变成青蓝；光标从下面移上来点一下铁砧，
// 两件原料往中间滑出格子、箭头从尾变回白，附魔后的物品从中间格下沿升上来。最后面板滑下去。
// 面板、格子、箭头、光标都按参考片量的 GUI 像素自绘；物品和图标用资源栈的物品（可替换）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import {
  ARROW, ARROW_COLS, arrowBlue, arrowDrainAt, arrowFillAt, CUES, CURSOR_SHOW, cursorAlphaAt, cursorAt, cursorTiltAt, iconPose, ITEM, itemRiseAt, itemSlideAt, PANEL, panelOffsetAt, pressAt,
  RESULT_FROM, resultRiseAt, SEG, SLOT, SLOTS, STATION, U,
} from './layout';

// 第 245 帧，尖端为局部原点。箭头的斜边和窄柄是直线，黑边约 5 个原片像素。
const CURSOR_FRAGMENT = `varying vec2 p; uniform float fade;
  void main(){
    float head=min(min(p.x,(p.y-p.x)*.707107),max(75.-p.y,(107.-p.x-p.y)*.707107));
    vec2 axis=vec2(.384615,.923077);
    vec2 v=p-vec2(44.,107.);
    float along=-dot(v,axis);
    float stem=min(min(along,49.-along),9.5-abs(dot(v,vec2(axis.y,-axis.x))));
    float d=max(head,stem);
    float pixel=max(.001,fwidth(d));
    float edge=clamp(.5+d/pixel,0.,1.);
    float white=clamp(.5+(d-5.)/pixel,0.,1.);
    // 参考片的黑边按画面亮度淡出，在引擎线性混合前换算遮盖率。
    float blackAlpha=1.-pow(1.-fade,2.2);
    float alpha=mix(blackAlpha,fade,white);
    gl_FragColor=vec4(vec3(white*fade/max(alpha,.00001)),edge*alpha);
    #include <colorspace_fragment>
  }`;

const hexOf = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
const rgbHex = (c: readonly number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---- 面板：黑边、左上白斜面、右下深斜面、浅灰底，四角按参考片圆一格 ----
    const fill = hexOf(params.panelColor, '#C5C5C5');
    const panel = keep(gui.quads(12 + 5 * (SLOTS.length + 1), null, -60));
    let n = 0;
    const r = (x: number, y: number, w: number, h: number, c: string) => { panel.rect(n, x, y, w, h); panel.color(n++, c); };
    const { x: x0, y: y0, w, h } = PANEL;
    const x1 = x0 + w, y1 = y0 + h;
    r(x0 + 2 * U, y0, w - 4 * U, h, '#000000');
    r(x0 + U, y0 + U, w - 2 * U, h - 2 * U, '#000000');
    r(x0, y0 + 2 * U, w, h - 4 * U, '#000000');
    r(x0 + 2 * U, y0 + U, w - 4 * U, h - 2 * U, '#535353');
    r(x0 + U, y0 + 2 * U, w - 2 * U, h - 4 * U, '#535353');
    r(x0 + 2 * U, y0 + U, w - 5 * U, 2 * U, '#FFFFFF');
    r(x0 + U, y0 + 2 * U, 2 * U, h - 5 * U, '#FFFFFF');
    r(x0 + 3 * U, y0 + 3 * U, w - 6 * U, h - 6 * U, fill);
    // 斜面内角各多一格（参考片放大看）
    r(x0 + 3 * U, y0 + 3 * U, U, U, '#FFFFFF');
    r(x1 - 4 * U, y1 - 4 * U, U, U, '#535353');
    // 右上、左下：白和深色交界处一格底色
    r(x1 - 3 * U, y0 + U, U, U, fill);
    r(x0 + U, y1 - 3 * U, U, U, fill);
    // 格子：左上深边、右下白边、#8B8B8B 底
    const slot = (cx: number, cy: number, size: number) => {
      const l = cx - size / 2, t = cy - size / 2;
      r(l, t, size, size, '#8B8B8B');
      r(l, t, size - U, U, '#373737');
      r(l, t, U, size - U, '#373737');
      r(l + U, t + size - U, size - U, U, '#FFFFFF');
      r(l + size - U, t + U, U, size - U, '#FFFFFF');
    };
    for (const s of SLOTS) slot(s.x, s.y, SLOT);
    slot(STATION.x, STATION.y, STATION.size);
    panel.commit();

    // ---- 箭头：每列一段（变色的那一列分两段） ----
    const arrows = [-1, 1].map(() => keep(gui.quads(ARROW_COLS * 2, null, -50)));
    const colGeom = (c: number) => {
      // 第 c 列（0 在尾）：杆 15 列、各 12 宽；头 7 列，高从 14 格每列减 2
      const head = c >= 15;
      const height = head ? (14 - 2 * (c - 15)) * U : ARROW.shaft;
      const len = ARROW.tail - ARROW.tip;
      const shaftLen = len - ARROW.headCols * U;
      const a = head ? shaftLen + (c - 15) * U : (shaftLen * c) / 15;
      const b = head ? a + U : (shaftLen * (c + 1)) / 15;
      return { a, b, height };
    };
    const blueOf = Array.from({ length: ARROW_COLS }, (_, c) => rgbHex(arrowBlue(c)));
    const drawArrows = (f: number) => {
      const blueFrom = arrowDrainAt(f);
      const len = ARROW.tail - ARROW.tip;
      arrows.forEach((q, side) => {
        const dir = side === 0 ? 1 : -1;
        const blueTo = arrowFillAt(f, side === 1);
        for (let c = 0; c < ARROW_COLS; c++) {
          const { a, b, height } = colGeom(c);
          // 沿箭头从尾量的长度 [a, b]，蓝色段是 [blueFrom, blueTo]·len
          const lo = Math.max(a, blueFrom * len), hi = Math.min(b, blueTo * len);
          const put = (i: number, s: number, e: number, color: string) => {
            if (e <= s) { q.hide(i); return; }
            const xs = dir * (ARROW.tail - s) * -1, xe = dir * (ARROW.tail - e) * -1;
            q.rect(i, Math.min(xs, xe), ARROW.y - height / 2, Math.abs(xe - xs), height);
            q.color(i, color);
          };
          if (hi > lo) {
            // 白 | 蓝 | 白：蓝段前后各最多一段白，一列只有两个槽，按哪边有白放
            if (lo > a) { put(2 * c, a, lo, '#FFFFFF'); put(2 * c + 1, lo, b, blueOf[c]!); }
            else if (hi < b) { put(2 * c, a, hi, blueOf[c]!); put(2 * c + 1, hi, b, '#FFFFFF'); }
            else { put(2 * c, a, b, blueOf[c]!); q.hide(2 * c + 1); }
          } else { put(2 * c, a, b, '#FFFFFF'); q.hide(2 * c + 1); }
        }
        q.commit();
      });
    };

    // ---- 物品 ----
    const icon = async (key: string, fallback: string, size: number, glint?: boolean) => {
      const id = str(params[key], fallback).trim();
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      if (!handle) return null;
      const holder = new THREE.Group();
      const obj = handle.single({ view: 'gui', ...(glint === undefined ? {} : { glint }) });
      const pose = iconPose(key, id);
      const width = size * pose.scale;
      obj.scale.set(width * pose.mirror, width, width);
      obj.position.set(pose.x, pose.y, 0);
      obj.rotation.z = pose.angle * Math.PI / 180;
      holder.add(obj);
      return holder;
    };
    const glintResult = params.glint !== false;
    const left = await icon('book', 'minecraft:enchanted_book', ITEM);
    const right = await icon('target', 'minecraft:crossbow', ITEM);
    const result = await icon('result', 'minecraft:crossbow', ITEM, glintResult);
    // 铁砧图标在资源栈视图中有透明留边。
    const stationSize = str(params.station, 'minecraft:anvil').trim() === 'minecraft:anvil' ? 140 : STATION.icon;
    const station = await icon('station', 'minecraft:anvil', stationSize);
    const placed = [{ obj: left, s: SLOTS[0]! }, { obj: right, s: SLOTS[2]! }, { obj: result, s: SLOTS[1]! }];
    for (const { obj, s } of placed) {
      if (!obj) continue;
      gui.put(obj, s.x, s.y, 4);
      // 三件放进格子的物品要被格子裁掉：放到遮罩之后画
      obj.traverse((o) => {
        o.renderOrder = 10;
        if (!(o instanceof THREE.Mesh)) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.transparent = true;
      });
    }
    if (station) gui.put(station, STATION.x, STATION.y, 4);

    // ---- 裁切遮罩：只写深度，盖住三个大格内框以外的一圈，格子里的物品升进来、滑出去时被裁掉 ----
    const maskMat = keep(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true }));
    const maskGeo = keep(new THREE.PlaneGeometry(1, 1));
    const inner = SLOT / 2 - U;
    const M = 260;
    for (const s of SLOTS) {
      const rects: [number, number, number, number][] = [
        [s.x - inner - M, s.y + inner, 2 * (inner + M), M],
        [s.x - inner - M, s.y - inner - 110, M, 2 * inner + 110],
        [s.x + inner, s.y - inner - 110, M, 2 * inner + 110],
      ];
      for (const [x, y, ww, hh] of rects) {
        const m = new THREE.Mesh(maskGeo, maskMat);
        m.scale.set(ww, hh, 1);
        m.renderOrder = 5;
        gui.put(m, x + ww / 2, y + hh / 2, 50);
      }
    }

    // ---- 光标 ----
    const fade = { value: 1 };
    const cursorMaterial = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { fade },
      vertexShader: `varying vec2 p;
        void main(){
          p=vec2(position.x+37.5,55.5-position.y);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p.x,-p.y,0.,1.);
        }`,
      fragmentShader: CURSOR_FRAGMENT,
    }));
    const cursor = new THREE.Mesh(keep(new THREE.PlaneGeometry(83, 119)), cursorMaterial);
    cursor.frustumCulled = false;
    cursor.renderOrder = 20;
    gui.put(cursor, 0, 0, 100);

    // 原片快速滑动时明暗交界更宽，按这一帧的位移补足纵向扩散，静止时关闭。
    const span = { value: 0 };
    const blur = params.motionBlur === false ? null : ctx.post(`
      uniform float span;
      vec4 post(vec2 uv) {
        vec4 c = vec4(0.);
        for (int i = -4; i <= 4; ++i) {
          vec2 q = uv + vec2(0., float(i) * span / 9.);
          if (q.y >= 0. && q.y <= 1.) c += texture(sceneColor, q);
        }
        return c / 9.;
      }`, { span });

    // ---- 声音 ----
    if (left || right) clock.cue(CUES.items, 'placeSound', 'placeVolume');
    clock.cue(CUES.click, 'clickSound', 'clickVolume');
    if (result) clock.cue(CUES.result);

    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const off = panelOffsetAt(f);
        if (blur) {
          const half = 0.5 / stage.fps;
          const travel = panelOffsetAt(clock.sample(t + half).f) - panelOffsetAt(clock.sample(t - half).f);
          span.value = Math.abs(travel) * fit * .82 / stage.height;
          blur.enabled = visible && span.value * stage.height > 2;
        }
        gui.root.visible = visible && off < 1500;
        gui.root.position.y = -off * fit;

        // 两件原料：先升进来，合成时往中间滑出
        const rise = itemRiseAt(f), slide = itemSlideAt(f);
        if (left) { left.position.set(SLOTS[0]!.x + slide, -(SLOTS[0]!.y + rise), 4); left.visible = frame + 1e-6 >= 77 && slide < ITEM; }
        if (right) { right.position.set(SLOTS[2]!.x - slide, -(SLOTS[2]!.y + rise), 4); right.visible = frame + 1e-6 >= 77 && slide < ITEM; }
        if (result) { result.position.set(SLOTS[1]!.x, -(SLOTS[1]!.y + resultRiseAt(f)), 4); result.visible = frame + 1e-6 >= RESULT_FROM; }
        if (station) station.scale.setScalar(pressAt(f));

        // 箭头：先从尾到尖变蓝，点下去后从尾变回白
        drawArrows(f);

        const c = cursorAt(f);
        cursor.visible = frame >= CURSOR_SHOW.from && frame < CURSOR_SHOW.to;
        cursor.position.set(c.x, -c.y, 100);
        cursor.rotation.z = (-cursorTiltAt(f) * Math.PI) / 180;
        fade.value = cursorAlphaAt(f);
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};
export default template;
