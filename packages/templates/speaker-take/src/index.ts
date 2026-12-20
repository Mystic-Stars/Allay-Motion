import { portrait } from '../../_lib/src/p20-player-card';
import { num, str } from '../../_lib/src/gui-kit';
import { speakerAt } from './layout';

export default portrait(22, 191, 209, async s => {
  // 天空按显示色调配，太阳、光环与低空云带分别运动。阈值由逐帧露出面积控制。
  const opacity = Math.max(0, Math.min(1, num(s.ctx.params.skyOpacity, 1)));
  s.scenery(`
    vec2 q=p-vec2(82.,82.);
    float distanceToSun=length(q);
    float cloud=fbm(vec2(p.x*.016-frame*.008,p.y*.043),23u);
    float mist=fbm(p*.012+vec2(frame*.001,0.),8u);
    float sun=exp(-distanceToSun*distanceToSun/2130.);
    float ring=exp(-abs(distanceToSun-100.)*.28);
    float band=exp(-pow(abs(p.y-252.)/35.,2.));
    float light=exp(-abs(p.x-88.)*.0045);
    float night=smoothstep(250.,380.,p.y+.00050*pow(abs(p.x-320.),2.));
    vec3 sky=mix(vec3(.60,.437,.89),vec3(.235,.085,.936),smoothstep(40.,201.,p.y));
    sky+=vec3(.251,.16,.016)*light*exp(-abs(p.y-142.)*.007);
    sky+=vec3(.13,.068,0.)*smoothstep(450.,630.,p.x);
    sky-=vec3(.28,.246,.22)*smoothstep(363.,625.,p.x)*(1.-smoothstep(0.,96.,p.y));
    sky=mix(sky,vec3(.106,.06,.66),night);
    sky+=vec3(.142,.085,.023)*band*smoothstep(.29,.73,cloud)+.071*(mist-.5);
    sky+=vec3(.105,.02,.043)*ring;
    sky=mix(sky,vec3(1.,.995,1.),sun);
    vec3 tint=pow(max(accent,vec3(0.)),vec3(1./2.2))/vec3(.631,.42,1.);
    c=pow(clamp(sky*mix(tint,vec3(1.),sun),0.,1.),vec3(2.2));
    float level=.085+.84*(1.-screen.y)+.58*(mist-.50)+.08*(cloud-.5);
    level+=.36*exp(-distanceToSun*.019);
    a=${opacity.toFixed(5)}*smoothstep(level-.065,level+.065,open*1.02);
    if(open>.999)a=${opacity.toFixed(5)};`, '0.');
  const { holder, player } = await s.actor(319, 402, 368);
  const box = s.ink(24, 0, 0, 380);
  box.box(8, 8, 30, 33, '#FFFFFF');
  box.rect(8, 33, 30, 8, '#FFFFFF');
  for (let i = 0; i < 12; i++) box.rect(75 + i * 6, 10, 3, 3, '#FFFFFF');
  box.box(15, 326, 70, 20, '#FFFFFF', .68);
  box.rect(15, 326, 16, 20, '#FFFFFF');
  box.rect(31, 336, 54, .7, '#FFFFFF', .7);
  box.rect(591, 20, 1, 101, '#FFFFFF', .7);
  box.layer.commit();
  s.label('number', 23, 21, 2.45, 26);
  const title = s.label('title', 319, 285, 6.45, 235);
  const shadow = s.label('title', 321.5, 288, 6.45, 235, '#423365');
  shadow.holder.position.z -= 1;
  const subtitle = str(s.ctx.params.subtitle, '');
  const cut = subtitle.length > 30 ? subtitle.lastIndexOf(' ', Math.ceil(subtitle.length * .68)) : -1;
  s.label('subtitle', 320, 319, .74, 310, undefined, 'center', cut > 0 ? subtitle.slice(0, cut) : subtitle);
  if (cut > 0) s.label('subtitle', 320, 325, .74, 310, undefined, 'center', subtitle.slice(cut + 1));
  s.label('aside', 629, 12, 1.05, 63, undefined, 'right');
  s.label('title', 41, 12, .84, 32, undefined, 'left');
  s.label('aside', 58, 331, .73, 47);
  s.label('title', 58, 341, .67, 47);
  // 右侧竖排题注和两个转动的十字，均由当前参数和时间驱动。
  const vertical = s.label('subtitle', 616, 70, .63, 98);
  vertical.holder.rotation.z = -Math.PI / 2;
  const marks = [[26, 271], [612, 140]].map(([x, y]) => {
    const cross = s.ink(2, x, y, 381);
    cross.rect(-6, -.65, 12, 1.3, '#FFFFFF', .85);
    cross.rect(-.65, -6, 1.3, 12, '#FFFFFF', .85);
    cross.layer.commit();
    return cross.holder;
  });
  s.cue(112);
  return frame => {
    const p = speakerAt(frame);
    s.root.visible = s.root.visible && p.reveal > 0;
    s.open.value = p.reveal;
    s.frame.value = frame;
    holder.scale.setScalar(p.zoom);
    holder.position.y = -222 * p.zoom;
    const nod = Math.sin(p.f * .19);
    player?.setPose({ headPitch: 3.5 * nod, headYaw: p.yaw, parts: {
      rightArm: { x: -7 - 54 * p.elbow, z: p.sweep },
      leftArm: { x: -10 + nod * 5, z: -3 - 2 * Math.cos(p.f * .13) },
    } });
    for (const l of [title, shadow]) {
      l.holder.scale.setScalar(p.zoom);
      l.holder.position.y = 180 - p.titleY - (l === shadow ? 3 : 0);
      l.holder.rotation.z = .018 * Math.sin(.14 * p.f);
    }
    marks.forEach((mark, i) => { mark.rotation.z = p.f * (i ? -.035 : .035); });
  };
});
