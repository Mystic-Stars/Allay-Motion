// 097 蛋糕庆祝 allay.builtin.cake-celebrate（docs/templates/cake-celebrate.md）。叠加层：一块蛋糕从上面落下、弹两下，
// 蜡烛一根根插上、一根根点亮（头上一朵闪动的小火苗），下面一行祝贺的字；或者蛋糕被一口口吃掉（7 口，从西边吃）。
// 蛋糕和蜡烛照游戏的方块模型用带贴图的长方体拼（_lib/block-box），透视相机略俯视、慢慢转。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { boxGeometry, type BoxFace } from '../../_lib/src/block-box';
import { cuePosition } from '../../_lib/src/particle-sprites';
import { sampleCues } from '../../_lib/src/cues';
import {
  BITES, bounceOut, CAKE_H, CAKE_PLAIN, CANDLE_PLAIN, cakeLayout, cakeSpan, candleDrop, candles, candleTexture, evenTimes, EAT_SHARE, exitScale, faceUv,
  fallRange, flicker, lightAt, OUT_FLAME, PITCH, PLACE, sub, toCandleColor, toMode, worldPoint, YAW,
} from './layout';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 2.4), num(params.hold, 3), num(params.outDuration, 0.6));
    const mode = toMode(params.mode);
    const textValue = str(params.text, '').replace(/\n/g, ' ');
    const hasText = textValue.trim() !== '';
    const L = cakeLayout(stage.width, stage.height, num(params.size, 0.36), hasText);
    const spin = (num(params.spin, 4) * Math.PI) / 180;
    const gain = num(params.volume, 0.7);
    const inSpan = win.in.end - win.in.start;
    const atIn = (p: number) => win.in.start + p * inSpan;

    ctx.setCamera(ctx.createStageCamera({ fov: 30 }));
    // root：落下的位置和退出的缩放；pitch：俯视；yaw：侧转，里面按方块像素摆（缩放 = 一个像素的设计单位）
    const root = new THREE.Group();
    const pitch = new THREE.Group();
    const yawGroup = new THREE.Group();
    pitch.rotation.x = PITCH;
    yawGroup.scale.setScalar(L.px);
    root.add(pitch);
    pitch.add(yawGroup);
    ctx.scene.add(root);

    const materials: InstanceType<Three['Material']>[] = [];
    const geometries: InstanceType<Three['BufferGeometry']>[] = [];
    const tex = (id: string) => ctx.resources.texture(id, { optional: true });
    const mat = (map: Texture | null, plain: string, cutout = false) => {
      const m = map ? new THREE.MeshBasicMaterial({ map, vertexColors: true, ...(cutout ? { alphaTest: 0.5 } : {}) }) : new THREE.MeshBasicMaterial({ color: plain, vertexColors: true });
      materials.push(m);
      return m;
    };

    // 蛋糕：吃了 0–6 口的 7 份几何体，按 t 只显示一份。材质 0 顶、1 侧、2 底、3 切面
    const cakeMats = [
      mat(await tex('minecraft:block/cake_top'), CAKE_PLAIN.top),
      mat(await tex('minecraft:block/cake_side'), CAKE_PLAIN.side),
      mat(await tex('minecraft:block/cake_bottom'), CAKE_PLAIN.bottom),
      mat(await tex('minecraft:block/cake_inner'), CAKE_PLAIN.inner),
    ];
    const cakes: InstanceType<Three['Mesh']>[] = [];
    for (let b = 0; b < (mode === 'eat' ? BITES : 1); b++) {
      const span = cakeSpan(b)!;
      const from = [span[0], 0, 1];
      const to = [span[1], CAKE_H, 15];
      const face = (name: 'up' | 'down' | 'north' | 'south' | 'east' | 'west', material: number): BoxFace => ({ material, uv: faceUv(name, from, to) });
      const geometry = boxGeometry(THREE, [to[0]! - from[0]!, CAKE_H, 14], {
        up: face('up', 0),
        down: face('down', 2),
        north: face('north', 1),
        south: face('south', 1),
        east: face('east', 1),
        west: face('west', b > 0 ? 3 : 1),
      }, { center: [(from[0]! + to[0]!) / 2 - 8, CAKE_H / 2, 0] });
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, cakeMats);
      yawGroup.add(mesh);
      cakes.push(mesh);
    }

    // 蜡烛：柱子 2 × h × 2、灯芯是两片交叉的 1 × 1；没点和点着各一份（贴图只有灯芯不同）
    const list = mode === 'candles' ? candles(num(params.candles, 3)) : [];
    const color = toCandleColor(params.candleColor);
    const unlitTex = await tex(candleTexture(color, false));
    const litTex = await tex(candleTexture(color, true));
    const plain = CANDLE_PLAIN[color] ?? '#E3C99A';
    const candleMat = [mat(unlitTex, plain, true), mat(litTex ?? unlitTex, plain, true)];
    const candleObjs = list.map((c) => {
      const body = boxGeometry(THREE, [2, c.height, 2], {
        up: { material: 0, uv: [0, 6, 2, 8] },
        down: { material: 0, uv: [0, 14, 2, 16] },
        north: { material: 0, uv: [0, 8, 2, 8 + c.height] },
        south: { material: 0, uv: [0, 8, 2, 8 + c.height] },
        east: { material: 0, uv: [0, 8, 2, 8 + c.height] },
        west: { material: 0, uv: [0, 8, 2, 8 + c.height] },
      }, { center: [0, c.height / 2, 0] });
      const wicks = [Math.PI / 4, -Math.PI / 4].map((a) =>
        boxGeometry(THREE, [1, 1, 0], { north: { material: 0, uv: [0, 5, 1, 6] }, south: { material: 0, uv: [0, 5, 1, 6] } }, { center: [0, 0, 0], shading: false })
          .rotateY(a)
          .translate(0, c.height + 0.5, 0),
      );
      geometries.push(body, ...wicks);
      const pivot = new THREE.Group();
      pivot.position.set(c.x, CAKE_H, c.z);
      const states = [0, 1].map((k) => {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(body, candleMat[k]!), ...wicks.map((w) => new THREE.Mesh(w, candleMat[k]!)));
        pivot.add(g);
        return g;
      });
      yawGroup.add(pivot);
      return { pivot, unlit: states[0]!, lit: states[1]! };
    });

    // 火苗：particle/flame 的小火苗（同游戏蜡烛的 small_flame），一直正对相机，按算出来的位置摆
    const flameTex = await tex('minecraft:particle/flame');
    const flameMat = flameTex
      ? new THREE.MeshBasicMaterial({ map: flameTex, transparent: true, depthWrite: false })
      : new THREE.MeshBasicMaterial({ color: '#FFB43A', transparent: true, depthWrite: false });
    materials.push(flameMat);
    const flameGeo = new THREE.PlaneGeometry(1, 1);
    geometries.push(flameGeo);
    const flameRng = ctx.random('flame');
    const phases = list.map(() => flameRng.range(0, Math.PI * 2));
    const flames = list.map(() => {
      const m = new THREE.Mesh(flameGeo, flameMat);
      m.renderOrder = 2;
      ctx.scene.add(m);
      return m;
    });
    const lights = list.map((_, i) => atIn(lightAt(i, list.length)));

    // 文字：一行，比画面宽时整体缩小
    const text = hasText
      ? ctx.text.create({ text: textValue, size: L.textSize, color: rgbOf(params.textColor, '#FFFF55'), align: 'center', font: { ...fontOf(params.textFont) } })
      : null;
    if (text) {
      text.object.scale.setScalar(Math.min(1, (stage.width * 0.9) / Math.max(1, text.width)));
      text.object.position.set(0, L.textY, 0);
      ctx.scene.add(text.object);
    }

    // 落下：从画面上沿外面落到位置上，弹两下
    const fall = fallRange(mode);
    const drop = stage.height / 2 - L.baseY + 12 * L.px;
    const holdStart = win.in.end;
    const eats = mode === 'eat' ? evenTimes(BITES, holdStart, holdStart + (win.out.start - holdStart) * EAT_SHARE) : [];
    const textIn = mode === 'eat' ? ([0.6, 1] as const) : ([0.85, 1] as const);

    // 声音
    const pos = (p: readonly number[]) => {
      const w = worldPoint(p, L.px, YAW, PITCH, 1, [0, L.baseY, 0]);
      return cuePosition(stage, w[0], w[1]);
    };
    if (typeof params.landSound === 'string') ctx.audio.cue(params.landSound, atIn(fall[0] + (fall[1] - fall[0]) / 2.75), { gain, position: pos([0, 0, 0]) });
    if (mode === 'candles') {
      list.forEach((c, i) => {
        const slot = (PLACE[1] - PLACE[0]) / list.length;
        if (typeof params.placeSound === 'string') ctx.audio.cue(params.placeSound, atIn(PLACE[0] + slot * i + slot * 0.9), { gain, position: pos([c.x, CAKE_H, c.z]) });
        if (typeof params.lightSound === 'string') ctx.audio.cue(params.lightSound, lights[i]!, { gain, position: pos([c.x, c.top, c.z]) });
      });
    } else if (typeof params.eatSound === 'string') {
      for (const at of sampleCues(eats)) ctx.audio.cue(params.eatSound, at, { gain, position: pos([0, CAKE_H, 0]) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pin = progress(t, win.in);
        const pout = progress(t, win.out);
        const k = exitScale(pout);
        const yaw = YAW + spin * t;
        yawGroup.rotation.y = yaw;
        const fallen = bounceOut(sub(pin, fall));
        const oy = L.baseY + (1 - fallen) * drop;
        root.visible = pin > 0 && k > 0;
        root.position.set(0, oy, 0);
        root.scale.setScalar(Math.max(1e-4, k));

        let bites = 0;
        for (const e of eats) if (t >= e) bites++;
        cakes.forEach((m, b) => (m.visible = b === bites));

        const flameOut = 1 - sub(pout, OUT_FLAME);
        list.forEach((c, i) => {
          const o = candleObjs[i]!;
          const d = candleDrop(pin, i, list.length);
          o.pivot.visible = d > 0;
          o.pivot.position.y = CAKE_H + 4 * (1 - d);
          const lit = t >= lights[i]! && flameOut > 0;
          o.unlit.visible = !lit;
          o.lit.visible = lit;
          const f = flames[i]!;
          const grow = Math.min(1, (t - lights[i]!) / 0.12);
          const size = 3 * L.px * k * flicker(t, phases[i]!) * flameOut * Math.max(0, grow);
          f.visible = root.visible && lit && size > 0;
          const w = worldPoint([c.x, c.top + 2, c.z], L.px, yaw, PITCH, k, [0, oy, 0]);
          f.position.set(w[0], w[1] + size * 0.15, w[2] + 2 * L.px);
          f.scale.set(Math.max(1e-4, size), Math.max(1e-4, size), 1);
        });

        if (text) {
          const a = sub(pin, textIn) * (1 - sub(pout, [0, 0.4]));
          text.object.visible = a > 0;
          text.setOpacity(a);
        }
      },
      dispose() {
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
      },
    };
  },
};

export default template;
