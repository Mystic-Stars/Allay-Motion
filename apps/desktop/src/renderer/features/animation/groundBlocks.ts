import { blockGround, blockGroundKey, type GroundStructure } from '../../../shared/animation/ground';
import { bakeStatesForEditor } from '../../engine-host/structure-client';

/** 界面和本机动画命令共用。只读当前资源栈，多个方块图层共用一份烘焙模型。 */
export async function loadGroundBlocks(states: string[], into: Map<string, GroundStructure>): Promise<void> {
  const unique = [...new Set(states)];
  for (let i = 0; i < unique.length; i += 128) {
    const batch = unique.slice(i, i + 128);
    const { baked } = await bakeStatesForEditor(batch);
    baked.forEach((block, k) => {
      const state = batch[k]!;
      if (block) into.set(blockGroundKey(state), blockGround(state, block));
    });
  }
}
