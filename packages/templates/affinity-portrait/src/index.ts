import { portrait, rise } from '../../_lib/src/p20-player-card';

export default portrait(35, 220, 256, async s => {
  s.scenery(`
    vec2 q=p-vec2(275.,135.);
    float mist=fbm(p*.018+vec2(0.,frame*.002),13u);
    float glow=exp(-length(q)*.008)*mist*mist;
    float floorLight=exp(-abs(p.y-285.)*.07);
    c=vec3(.003,.001,.009)+accent*(glow*4.+floorLight*.15);
    float shadow=1.-smoothstep(.92,1.,length((p-vec2(322.,326.))/vec2(60.,12.)));
    c*=1.-shadow*.95; a=max(shadow*.84,glow*1.8);`);
  const actor = await s.actor(320, 323, 247);
  const left = s.ink(10, 115, 192);
  left.rect(-77, -92, 154, 184, '#0C0917', .95);
  left.box(-77, -92, 154, 184, s.accent, .52);
  left.box(-65, -80, 130, 160, '#635576', .36);
  left.layer.commit();
  const blade = await s.item('item', 124, 182, 173, 'model');
  blade.rotation.z = .93;
  const right = s.ink(4, 525, 190);
  right.rect(-85, -109, 170, 218, '#0A0811', .94);
  for (const y of [-103, 99]) right.rect(-91, y, 182, 6, '#433950');
  right.layer.commit();
  const title = s.label('title', 320, 38, 4.6, 317);
  const lines = [s.label('subtitle', 524, 119, 2.6, 141, s.accent),
    ...Array.from({ length: 6 }, (_, i) => s.label(`line${i + 1}`, 452, 152 + 18 * i, 1.9, 143, '#EEE9FF', 'left'))];
  s.cue(61);
  return f => {
    const step = Math.sin(f * .058);
    actor.holder.scale.setScalar(.78 + .22 * rise(f, 10, 97));
    actor.player?.setPose({ bodyYaw: 7, headYaw: -6, headPitch: -5, parts: {
      head: { z: 5 }, rightArm: { x: -36 + step * 14, z: 12 }, leftArm: { x: -25 - step * 14, z: -10 },
      leftLeg: { x: -21 + step * 10 }, rightLeg: { x: 19 - step * 10 },
    } });
    title.line.setOpacity(rise(f, 24, 44));
    left.holder.scale.y = rise(f, 47, 68);
    right.holder.scale.y = .08 + .92 * rise(f, 49, 69);
    right.holder.rotation.z = -.26 * (1 - rise(f, 33, 64));
    blade.scale.setScalar(rise(f, 52, 73));
    lines.forEach((line, i) => line.line.setOpacity(rise(f, 60 + i * 3, 67 + i * 3)));
  };
});
