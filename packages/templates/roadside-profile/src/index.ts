import { num } from '../../_lib/src/gui-kit';
import { portrait, rise } from '../../_lib/src/p20-player-card';
import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 236。f420 起从上边缘、f432 起从水平直径量圆窗半径。f446 仍有半径 96.5 的画面。
const FULL = Math.hypot(321.5, 184.5);
const RADII = [
  [415, FULL], [420, 364], [425, 348.6], [430, 325.2], [432, 312.5], [434, 297],
  [436, 280], [438, 258.5], [439, 246], [440, 232], [441, 216.5], [442, 199],
  [443, 178.5], [444, 155.5], [445, 128], [446, 96.5],
] as const;

// 第一次亮相后切到属性页。两次推近分别计时，切换时还原到远景。
export default portrait(28, 410, 447, async s => {
  s.scenery(`
    vec2 q=p-vec2(320.,188.);
    float d=length(q);
    float disc=1.-smoothstep(125.,128.,d);
    vec3 blue=mix(vec3(.12,.29,.59),vec3(.86,.96,1.),exp(-d*.006));
    c=mix(frame<155.?accent:blue,vec3(1.),disc*.28);a=disc*.45;`,
    'length(p-vec2(321.5,184.5))/length(size*.5+vec2(1.5,4.5))');
  const { player, holder } = await s.actor(320, 406, 353);
  const intro = s.label('intro', 591, 318, 5.2, 74);
  const panel = s.ink(42, 0, 0, -210);
  panel.rect(328, 12, 105, 105, s.accent);
  panel.rect(418, 46, 182, 53, '#ECF9FF', .23);
  panel.rect(418, 108, 182, 155, '#ECF9FF', .22);
  panel.rect(418, 270, 182, 70, '#ECF9FF', .22);
  panel.rect(608, 95, 8, 213, '#FFFFFF', .58);
  panel.rect(608, 95, 8, 99, '#FFFFFF');
  panel.rect(8, 153, 8, 165, '#FFFFFF', .55);
  panel.rect(8, 193, 8, 86, '#FFFFFF');
  const labels = [s.label('title', 14, 81, 5.4, 175, undefined, 'left'),
    s.label('subtitle', 428, 63, 2.6, 154, undefined, 'left'),
    s.label('classes', 19, 140, 1.5, 134, undefined, 'left'),
    s.label('skills', 428, 282, 1.5, 100, undefined, 'left')];
  const bars = s.ink(4, 0, 0, -199);
  const values: number[] = [];
  for (let i = 0; i < 4; i++) {
    const y = 138 + i * 37;
    panel.rect(428, y, 163, 8, '#FFFFFF');
    labels.push(s.label(`stat${i + 1}`, 428, y - 14, 1.4, 158, undefined, 'left'));
    values.push(num(s.ctx.params[`value${i + 1}`], 50) / 100);
    panel.rect(428 + 43 * i, 294, 37, 37, i === 3 ? '#F4FBFF' : s.accent, i === 3 ? .3 : .93);
    labels.push(s.label('', 446 + i * 43, 312, 2.4, 30, '#FFFFFF', 'center', ['»', '♥', '◉', '+'][i]));
    if (i < 3) {
      panel.rect(20, 153 + 55 * i, 118, 49, '#FFFFFF', .24);
      labels.push(s.label(`role${i + 1}`, 29, 178 + i * 55, 1.4, 102, undefined, 'left'));
    }
  }
  panel.rect(131, 153, 7, 49, s.accent);
  panel.layer.commit();
  const level = num(s.ctx.params.level, 34);
  const digits = Array.from({ length: 10 }, (_, i) => [
    s.label('', 362, 49, 5.2, 35, '#FFFFFF', 'center', String(i)),
    s.label('', 396, 49, 5.2, 35, '#FFFFFF', 'center', String(i)),
  ]);
  s.cue(155); s.cue(264);
  return f => {
    const stats = f >= 155;
    const zoom = stats ? rise(f, 155, 203) : rise(f, 10, 52);
    holder.position.set(stats ? -44 * zoom : 0, -162 - zoom * 127, 0);
    holder.scale.setScalar(.61 + .59 * zoom);
    player?.setPose({ bodyYaw: stats ? -16 : 38 * (1 - zoom), headYaw: 22 * Math.sin(f * .037),
      headPitch: 13 * Math.sin(f * .062), parts: { rightArm: { z: 5 }, leftArm: { z: -5 } } });
    intro.holder.visible = !stats;
    const reveal = rise(f, 155, 194);
    panel.layer.setOpacity(reveal);
    labels.forEach(l => l.line.setOpacity(reveal));
    const n = Math.round(level * rise(f, 193, 264));
    digits.forEach(([tens, units], i) => {
      tens!.holder.visible = n >= 10 && i === Math.floor(n / 10);
      units!.holder.visible = f >= 193 && i === n % 10;
    });
    values.forEach((v, i) => {
      bars.layer.rect(i, 428, 138 + i * 37, 163 * v * rise(f, 182 + i * 7, 229 + i * 7), 8);
      bars.layer.color(i, s.accent);
    });
    bars.layer.commit();
  };
}, f => lerpKeys(RADII, f) / FULL);
