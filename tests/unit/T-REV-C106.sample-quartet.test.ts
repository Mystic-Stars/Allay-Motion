import { expect, it } from 'vitest';
import { armorPose, lightFrame, writeGleam } from '../../packages/templates/sample-quartet/src/layout';

function channels(frame: number, delay = 0) {
  const buffer = new Uint8Array(17 * 17 * 4);
  writeGleam(buffer, lightFrame(frame) - delay);
  return buffer;
}

it('T-REV-C106-1 重复曝光沿用同一光场，过峰和跳帧分别重算', () => {
  const repeats = [19, 22, 31, 34, 37, 40, 43, 45, 48, 51, 54, 57, 63, 66, 69, 72, 75, 78, 81, 84, 86, 89, 92, 95];
  const repeated: number[] = [];
  for (let f = 18; f <= 95; f++) {
    if (lightFrame(f) === lightFrame(f - 1)) repeated.push(f);
  }
  expect(repeated).toEqual(repeats);
  for (const delay of [0, 3, 5, 8]) {
    const peak = channels(50.2, delay);
    expect(channels(51.2, delay)).toEqual(peak);
    expect(channels(52, delay)).not.toEqual(peak);
    expect(channels(49.8, delay)).toEqual(peak);
  }
  expect(armorPose(0, 95.2, 52, false).scale).toBeGreaterThan(armorPose(0, 95, 52, false).scale);
});

it('T-REV-C106-2 亮带按通道提升底色，暗纹保留，光场回取不积累', () => {
  const data = channels(49);
  const i = (8 * 17 + 8) * 4;
  expect(Array.from(data.slice(i, i + 4))).toEqual([91, 26, 215, 255]);
  const copy = data.slice();
  writeGleam(data, 90);
  expect(data[i + 2]).toBeLessThan(75);
  expect(data[i + 1]).toBeLessThan(5);
  writeGleam(data, 49);
  expect(data).toEqual(copy);
  expect(channels(50, 8)).not.toEqual(channels(50));
});
