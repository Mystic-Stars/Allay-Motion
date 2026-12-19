import { str } from '../../_lib/src/gui-kit';
import { portrait, rise } from '../../_lib/src/p20-player-card';

export default portrait(13, 366, 380, async s => {
  s.scenery(`
    vec2 q=p-vec2(310.,171.);
    float d=length(q)+smoothstep(60.,165.,abs(q.x))*fbm(p*.08,6u)*21.;
    float rim=exp(-abs(d-180.)*.05);
    float sun=1.-smoothstep(176.,184.,d);
    c=mix(vec3(.019,.006,.009)+accent*rim,vec3(1.,.84,.83),sun);
    a=max(sun,.8*rim);`, '0.');
  const { player, holder } = await s.actor(320, 381, 354);
  const blade = await s.item('item', 319, 210, 147, 'model');
  blade.rotation.z = -.73;
  const block = await s.ctx.resources.block(str(s.ctx.params.block, 'minecraft:smithing_table'), { optional: true });
  const stand = s.group(318, 357, 260);
  if (block) {
    const base = block.single();
    base.scale.set(288, 174, 172);
    base.rotation.x = .21;
    stand.add(base);
  }
  return f => {
    const zoom = 1 + .45 * (1 - rise(f, 1, 39)) + .17 * rise(f, 260, 380);
    const lift = 7 * Math.sin(.048 * f);
    holder.scale.setScalar(zoom);
    holder.position.y = -201 * zoom;
    player?.setPose({ headPitch: 9 - lift * .48, parts: { rightArm: { x: -65 + .4 * lift, z: -8 },
      leftArm: { x: -56 + .4 * lift, z: 6 } } });
    blade.position.y = (-30 + lift) * zoom;
    blade.scale.setScalar(zoom);
    blade.rotation.y = .13 * Math.sin(f * .031);
    stand.scale.setScalar(zoom);
    stand.position.y = -177 * zoom;
  };
});
