import { portrait, rise } from '../../_lib/src/p20-player-card';

export default portrait(22, 191, 209, async s => {
  s.scenery(`
    vec2 q=p-vec2(82.,80.);
    float halo=exp(-length(q)*.022);
    float cloud=fbm(p*.012+vec2(frame*.001,0.),23u);
    c=mix(accent,vec3(.012,.001,.37),smoothstep(0.,345.,p.y+cloud*65.));
    c+=vec3(1.,.49,.86)*(halo*1.5+.1*exp(-abs(length(q)-98.)*.2))+cloud*.06;
    a=halo;`, 'clamp(.31+(.5-screen.y)*.46+fbm(p*.012,8u)*.38,0.,1.)');
  const { player } = await s.actor(320, 386, 356);
  const box = s.ink(7, 0, 0, 380);
  box.box(8, 8, 30, 32, '#FFFFFF');
  for (let i = 0; i < 3; i++) box.rect(44 + i * 28, 10, 22, 2, '#FFFFFF', .9);
  box.layer.commit();
  s.label('number', 23, 24, 2.2, 26);
  s.label('title', 320, 285, 5.6, 319);
  s.label('subtitle', 320, 321, 1.1, 390);
  s.label('aside', 611, 18, 1.1, 93, undefined, 'right');
  s.cue(112);
  return f => {
    const beat = rise(f, 92, 114) * (1 - rise(f, 124, 144));
    const talk = Math.sin(f * .19) * (1 - rise(f, 158, 182));
    player?.setPose({ headPitch: 4 * talk, headYaw: -5 * Math.sin(f * .065), parts: {
      rightArm: { x: -8 - 67 * beat, z: 4 + 60 * beat }, leftArm: { x: -15 - 36 * beat + talk * 8, z: -4 },
    } });
  };
});
