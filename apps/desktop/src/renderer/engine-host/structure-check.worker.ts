// 和预览共用面剔除及图集排布。在独立线程数面，大选区不会占住页面的输入事件。
import { inspectStructureBudget, removeNetworkGlobals } from '@allay/engine';
import * as Comlink from 'comlink';
import { MeshRequestSchema, type BudgetApi, type RequestAsset } from './structure-check-protocol';

removeNetworkGlobals(self);
let resolve: RequestAsset | undefined;
const api: BudgetApi = {
  init(get) {
    resolve = get;
  },
  async inspect(input) {
    const { id, options, copies } = MeshRequestSchema.parse(input);
    if (!resolve) throw new Error('Structure check not initialized');
    return inspectStructureBudget(resolve, id, options, copies);
  },
};
Comlink.expose(api);
