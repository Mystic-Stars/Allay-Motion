import { portrait, rise } from '../../_lib/src/p20-player-card';

export default portrait(30, 189, 195, async s => {
  s.scenery(`
    float fog=fbm(p*.02+vec2(frame*.002,0.),17u);
    float glow=exp(-length(p-vec2(241.,113.))*.013)*fog;
    float ink=1.-smoothstep(.75,1.,length((p-vec2(405.,148.))/vec2(205.,87.))+fog*.27);
    c=mix(vec3(.006,.001,.008)+accent*glow*2.,vec3(.003),ink);
    if(length(mod(p,12.)-6.)<1.3) c*=.45;
    a=max(ink*.87,glow);`, 'length(p-vec2(100.,180.))/length(size)');
  const { player, holder } = await s.actor(145, 430, 390);
  holder.rotation.z = .15;
  const a = s.label('title', 273, 118, 5.2, 272, undefined, 'left');
  const b = s.label('subtitle', 273, 165, 5.2, 272, s.accent, 'left');
  const lines = [a, b, ...Array.from({ length: 3 }, (_, i) =>
    s.label(`line${i + 1}`, 285, 203 + i * 17, 1.8, 268, s.accent, 'left'))];
  return f => {
    holder.position.x = -159 - 120 * (1 - rise(f, 1, 34));
    const step = Math.sin(f * .085);
    player?.setPose({ bodyYaw: -15, headYaw: 9, parts: { rightArm: { x: -20 + 16 * step, z: 9 },
      leftArm: { x: 17 - 16 * step, z: -5 }, rightLeg: { x: 29 - step * 16 }, leftLeg: { x: -29 + step * 16 } } });
    lines.forEach((line, i) => {
      const show = rise(f, 14 + i * 3, 28 + i * 3);
      line.line.setOpacity(show);
      line.holder.scale.x = .8 + .2 * show;
    });
  };
});
