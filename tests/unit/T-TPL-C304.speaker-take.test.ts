import { expect, it } from 'vitest';
import template from '../../packages/templates/speaker-take/src/index';
import { speakerAt } from '../../packages/templates/speaker-take/src/layout';
import { mountPortrait, portraitTests } from './helpers/portrait-stage';

portraitTests('C304', 'speaker-take', template, 209, s => {
  s.at(120); expect(s.players[0]!.pose.parts!.rightArm!.z).toBeGreaterThan(60);
  s.at(151); expect(s.players[0]!.pose.parts!.rightArm!.z).toBeLessThan(10);
}, [22, 92, 112, 114, 124, 144, 191]);

it('T-TPL-C304-5 云幕按源帧开合，右手先向外再向内，回跳不丢姿态', async () => {
  const s = await mountPortrait(template, 'speaker-take');
  try {
    for (const [f, open] of [[4, 0], [5, .22], [7, .22], [8, .567], [20, 1], [200, .642], [204, .315], [205, 0]] as const) {
      s.at(f);
      expect(s.mat.uniforms.open!.value).toBeCloseTo(open, 6);
      expect(s.root.visible).toBe(open > 0);
    }
    expect(speakerAt(7.24)).toEqual(speakerAt(7));
    expect(speakerAt(7.76)).toEqual(speakerAt(8));
    expect(speakerAt(118)).toEqual(speakerAt(119));
    expect(speakerAt(120).sweep).toBeGreaterThan(speakerAt(118).sweep);
    s.at(133);
    expect(s.players[0]!.pose.parts!.rightArm!.z).toBe(-28);
    expect(s.labels.some(l => l.text === 'そのテスト')).toBe(true);
  } finally { s.instance.dispose?.(); }
});
