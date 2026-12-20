import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, rgbOf, skinOf, str } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import { showcase } from '../../_lib/src/showcase';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { finish, SPARKS } from './firelight';

// 头顶、头高、双臂各自受透视影响。脚是模型原点，不能直接拿脚的位移代替推镜。
const crown: Keys = [[1, 195], [16, 175], [24, 164], [40, 144], [54, 128], [68, 115],
  [80, 106], [90, 100], [100, 97], [110, 94], [124, 91], [145, 91]];
const height: Keys = [[1, 121], [16, 139], [32, 157], [48, 174], [63, 185], [80, 198],
  [95, 214], [110, 226], [125, 238], [135, 249], [148, 260]];
const reach: Keys = [[16, 6], [32, 10], [48, 22], [63, 34], [80, 44], [95, 46],
  [105, 43], [115, 36], [125, 27], [135, 19], [150, 12]];

// 三股烟的正面先后经过画面中心、右下和左下，头两处会在脚下留出一道缺口。
const fall: Keys = [[1, 15], [4, 57], [6, 90], [9, 123], [12, 150], [15, 172],
  [21, 205], [27, 227], [31, 245], [37, 281], [47, 348], [63, 500]];
const spread: Keys = [[1, 24], [4, 78], [6, 97], [12, 125], [21, 151], [32, 175],
  [45, 195], [53, 222], [60, 306], [70, 455]];
const right: Keys = [[13, 0], [14, 20], [15, 38], [21, 118], [26, 169], [31, 209], [39, 251],
  [47, 294], [57, 352], [68, 437]];
const left: Keys = [[21, 0], [22, 7], [23, 20], [26, 81], [31, 131], [36, 168], [41, 203],
  [46, 237], [51, 272], [56, 319], [65, 409]];

// 退场按主体与边缘分开。右上残烟持续到最后一个有内容的采样点。
const trail: Keys = [[127, 0], [132, .05], [141, .105], [148, .095], [153, .074],
  [156, .062], [158, .034], [159, .023]];
const rim: Keys = [[127, 0], [134, .18], [141, .31], [149, .39], [155, .36], [156, .32],
  [158, .23], [159, .18]];

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const s = showcase(ctx, { inStart: 1, inEnd: 68, outStart: 127, outEnd: 159 });
    const skin = skinOf(params.skin);
    const player = await ctx.resources.player(skin, { optional: true });
    const actor = s.group(0, 0);
    if (player) actor.add(player.object);
    const words = ['title', 'subtitle', 'tagline', 'chapter', 'caption'].map(key => str(params[key], '').trim());
    const letters = s.keep(makeTextAtlas(ctx, words, fontOf(params.font)));
    letters.magFilter = THREE.LinearFilter;
    letters.minFilter = THREE.LinearFilter;
    const frame = { value: 0 };
    const plumes = { value: new THREE.Vector4() };
    const runner = { value: new THREE.Vector3() };
    const smoke = { value: new THREE.Vector2() };
    const post = ctx.post(finish, {
      frame, plumes, runner, smoke, neutralCoat: { value: skin === null || (typeof skin === 'object' && skin.source === 'default') },
      letters: { value: letters },
      canvas: { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) },
      ink: { value: new THREE.Color(rgbOf(params.titleColor, '#FFFFFF')) },
      accent: { value: new THREE.Color(rgbOf(params.accent, '#FF5422')) },
      solid: { value: params.solid === true },
      sparks: { value: new THREE.Vector4(SPARKS.spacing, SPARKS.rise, SPARKS.length, SPARKS.width) },
    });
    s.cue(15);
    s.cue(141);
    return {
      duration: s.duration,
      cutTime: null,
      dispose: s.dispose,
      update(t) {
        const { f: raw, visible } = s.sample(t);
        // f13 的除法尾数会让未启动的右侧烟团得到一个极小正半径。保留真正的子帧。
        const rounded = Math.round(raw);
        const f = Math.abs(raw - rounded) < 1e-9 ? rounded : raw;
        post.enabled = visible;
        s.root.visible = visible;
        frame.value = f;
        plumes.value.set(lerpKeys(spread, f), lerpKeys(fall, f), lerpKeys(right, f), lerpKeys(left, f));
        smoke.value.set(lerpKeys(trail, f), lerpKeys(rim, f));
        const top = lerpKeys(crown, f);
        const h = lerpKeys(height, f);
        const swing = lerpKeys(reach, f);
        runner.value.set(318.5, top, h);
        actor.position.set(-1.5, 180 - top - h, 0);
        actor.scale.set(h / 1.875 * 1.073, h / 1.875, h / 1.875);
        player?.setPose({
          bodyYaw: 180, headYaw: -1,
          parts: {
            leftArm: { x: 16 + swing * .38, z: -swing },
            rightArm: { x: -16, z: 8 + swing * .2 },
            leftLeg: { x: -64, z: -3 },
            rightLeg: { x: 28, z: 7 },
          },
        });
      },
    };
  },
};

export default template;
