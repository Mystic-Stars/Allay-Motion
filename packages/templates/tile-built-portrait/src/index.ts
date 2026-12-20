import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, rgbOf, skinOf, str } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import { showcase } from '../../_lib/src/showcase';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { finish } from './print';

// 沿菱格对角线取孔径。半径以 100 像素为单位，外圈比中心晚合拢。
const aperture: Keys = [[1, 43.15], [2, 33.45], [3, 26.15], [4, 18.8], [5, 13.38],
  [6, 8.2], [7, 5.4], [8, 3.1], [9, 2], [10, 1], [13, -.5], [16, -1.6],
  [20, -3.1], [24, -4.7], [28, -6.7], [32, -8.3], [36, -10.1], [40, -12.1], [44, -15.2]];
const slope: Keys = [[1, .2], [2, 2.1], [4, 2.6], [6, 1.5], [8, 1.4], [13, .3], [20, 0]];
const curve: Keys = [[1, 3.4], [2, 3.56], [3, 3.43], [4, 3.29], [5, 3.13],
  [6, 3.04], [7, 2.8], [8, 2.42], [9, 2.24], [10, 2], [13, 1.77], [16, 1.61],
  [20, 1.45], [25, 1.41], [38, 1.35], [44, 1.15]];
const descent: Keys = [[1, -36], [6, -20], [8, -17], [12, -12], [16, -8],
  [20, -5], [25, -2.7], [32, -.7], [40, 0]];
const drift: Keys = [[1, 166], [6, 122], [8, 106.5], [10, 95], [14, 78], [18, 64.5],
  [22, 53.6], [26, 44.7], [30, 36.9], [36, 27.3], [42, 20.2], [50, 13], [60, 6.3],
  [70, 2.3], [76, .9], [84, .3], [94, 0]];
const angle: Keys = [[1, 14], [6, 10.4], [13, 6.6], [23, 3.6], [37, 1.6], [54, .42], [70, 0]];
const heading: Keys = [[1, 32], [6, 24], [13, 16], [23, 8], [32, 0], [44, -9],
  [65, -22], [80, -29], [100, -35], [120, -39], [140, -40]];
const shoulders: Keys = [[1, 8], [14, 4], [28, 0], [50, -8], [76, -17], [96, -22], [125, -27]];
const breadth: Keys = [[1, 1], [15, .98], [32, .96], [50, .89], [76, .84], [98, .82], [120, .803]];
const radius: Keys = [[119, 379], [121, 367.2], [124, 354], [127, 335.8], [129, 323.5],
  [130, 316], [131, 307.6], [132, 298.5], [133, 289], [134, 278], [135, 266],
  [136, 253], [137, 238.3], [138, 222], [139, 203], [140, 181.5], [141, 157],
  [142, 128.5], [143, 96.5], [144, 62.1], [145, 32.4], [146, 11.5], [147, 0]];

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const s = showcase(ctx, { inStart: 1, inEnd: 44, outStart: 120, outEnd: 146 });
    const player = await ctx.resources.player(skinOf(params.skin), { optional: true });
    // 枢轴在双肩之间。绕这里转身，头先于躯干转向，双脚始终在画面下边缘之外。
    const pose = s.group(18, -40);
    if (player) {
      pose.add(player.object);
      player.object.scale.set(199, 201, 199);
      player.object.position.y = -24.016 * 201 * .9375 / 16;
    }
    const title = str(params.title, '').trim();
    const font = fontOf(params.font);
    const letters = s.keep(makeTextAtlas(ctx, [title], { ...font, shadow: false }));
    letters.magFilter = THREE.LinearFilter;
    letters.minFilter = THREE.LinearFilter;
    const iris = { value: 0 };
    const ring = { value: 0 };
    const letterY = { value: 0 };
    const lift = { value: 0 };
    const holes = { value: new THREE.Vector3() };
    const pitch = { value: new THREE.Vector4(350.76, 9.11, .52, 191.42) };
    const post = ctx.post(finish, {
      iris, ring, letterY, lift, holes, pitch,
      heavy: { value: font.family === 'minecraft:default' && font.bold === true },
      letters: { value: letters },
      wordWidth: { value: Math.min(212, Array.from(title).length * 28) },
      accent: { value: new THREE.Color(rgbOf(params.accent, '#FC175D')) },
      canvas: { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) },
      solid: { value: params.solid === true },
    });
    s.cue(10);
    s.cue(36);
    return {
      duration: s.duration,
      cutTime: null,
      dispose: s.dispose,
      update(t) {
        const { f, visible } = s.sample(t);
        s.root.visible = visible;
        post.enabled = visible;
        const yaw = lerpKeys(shoulders, f);
        const turn = lerpKeys(heading, f);
        const lean = (8 - yaw) / 35;
        pose.position.x = 20 - 13 * lean;
        pose.scale.x = lerpKeys(breadth, f);
        pose.rotation.z = .01 - .038 * lean;
        player?.setPose({
          bodyYaw: yaw, headYaw: turn - yaw, headPitch: 9,
          parts: {
            head: { z: 1.6 - lean * 3 },
            rightArm: { x: 1, z: 11 - lean * 5 },
            leftArm: { x: -6, z: -14 - lean * 2 },
            rightLeg: { z: 4 }, leftLeg: { z: -4 },
          },
        });
        iris.value = lerpKeys(radius, f);
        ring.value = lerpKeys(angle, f) * Math.PI / 180;
        letterY.value = 17 + lerpKeys(descent, f);
        lift.value = lerpKeys(drift, f);
        holes.value.set(lerpKeys(aperture, f), lerpKeys(slope, f), lerpKeys(curve, f));
      },
    };
  },
};

export default template;
