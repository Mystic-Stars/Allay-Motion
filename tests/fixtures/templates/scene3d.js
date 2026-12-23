// 带灯光的离屏合成（ctx.compositions.create({ lighting: true })，docs/02-engine.md 2.12.1）的测试场景，
// tests/engine/scene3d.spec.ts 用。方块、贴图都是 tests/engine/harness/fake-resources.ts 里拼出来的纯色块。
export default {
  async setup(ctx) {
    const { THREE, scene } = ctx;
    const [name, ...flags] = String(ctx.params.scenario || '').split(' ');
    const has = (f) => flags.includes(f);
    const at = (object, x, y, z, s) => {
      object.position.set(x, y, z);
      object.scale.setScalar(s);
      return object;
    };
    const lens = (fov, x, y, z, tx, ty, tz) => {
      const c = ctx.createStageCamera({ fov });
      c.position.set(x, y, z);
      c.lookAt(tx, ty, tz);
      c.updateMatrixWorld();
      return c;
    };

    // 两个方块、一个玩家和一个生物放在同一个合成里，前后穿插；reverse 时倒过来添加
    if (name === 'occlusion') {
      const c = ctx.compositions.create({ lighting: true });
      const a = at((await ctx.resources.block('test:cube_a')).single(), -60, 0, 0, 300);
      const b = at((await ctx.resources.block('test:cube_b')).single(), 60, 0, has('swap') ? -200 : 200, 300);
      const steve = at((await ctx.resources.player(null)).object, 0, -400, 0, 260);
      const list = [a, b, steve];
      c.scene.add(...(has('reverse') ? list.reverse() : list));
      scene.add(c.object);
      return { duration: 1, cutTime: null, update() {} };
    }

    // 光影夹具用：左边方块，中间半边镂空的薄片（后面有方块），右边玩家
    if (name === 'pack') {
      const c = ctx.compositions.create({ lighting: true });
      const map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 0]), 2, 1);
      map.needsUpdate = true;
      const cutout = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 }));
      ctx.setShaderLayer(cutout, 'terrain');
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      c.scene.add(at(block.single(), -500, 0, 0, 300), at(block.single(), 0, 0, -200, 300), at(cutout, 0, 0, 200, 200), at((await ctx.resources.player(null)).object, 500, -300, 0, 300));
      c.setLighting({ ambient: [{ intensity: 0.1 }] });
      scene.add(c.object);
      return { duration: 1, cutTime: null, update() {} };
    }

    // 地面上悬着一个方块，光从正上方或斜着照下来；相机从正上方往下看
    if (name === 'shadow') {
      const c = ctx.compositions.create({ lighting: true });
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const floor = at(block.single(), 0, -100, 0, 1);
      floor.scale.set(2000, 100, 2000);
      const box = at(block.single(), 0, 200, 0, 200);
      c.scene.add(floor, box);
      c.setCamera(lens(40, 0, 1500, 0.01, 0, 0, 0));
      if (has('faded')) c.setSurface(box, { opacity: 0.5 });
      // 再多几种不透明度，逐个分段画不下
      if (has('many')) for (const [i, opacity] of [0.2, 0.35, 0.65, 0.8].entries()) {
        const o = at((await ctx.resources.block('test:cube_a', { shading: false })).single(), -450 + i * 300, 200, 350, 120);
        c.scene.add(o);
        c.setSurface(o, { opacity });
      }
      c.setLighting({
        ambient: has('dark') ? [] : [{ intensity: 0.25 }],
        directional: [{ direction: has('down') ? [0, -1, 0] : [1, -1, 0], intensity: 0.75, castShadow: !has('noshadow'), shadowDistance: 3000 }],
      });
      scene.add(c.object);
      return { duration: 1, cutTime: null, update() {} };
    }

    // 点光源：地面上方一盏，亮度随 t 变
    if (name === 'point') {
      const c = ctx.compositions.create({ lighting: true });
      const floor = at((await ctx.resources.block('test:cube_a', { shading: false })).single(), 0, -50, 0, 1);
      floor.scale.set(4000, 100, 4000);
      c.scene.add(floor);
      c.setCamera(lens(40, 0, 1500, 0.01, 0, 0, 0));
      const light = { position: [0, 100, 0], range: 500, color: 0xffffff, intensity: 1 };
      const lighting = { point: [light] };
      scene.add(c.object);
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          light.intensity = t;
          c.setLighting(lighting);
        },
      };
    }

    // 自发光：没有灯照时只有会发光的方块（荧石）亮
    if (name === 'emission') {
      const c = ctx.compositions.create({ lighting: true });
      const s = await ctx.resources.buildStructure({ size: [2, 1, 1], palette: ['air', 'test:cube_a', 'minecraft:glowstone'], blocks: [1, 2] }, { shading: false, luminance: true });
      const mesh = s.mesh();
      if (has('fade')) mesh.setOpacity(1);
      at(mesh.object, -400, -200, -200, 400);
      c.scene.add(mesh.object);
      c.setLighting({});
      c.setSurface(mesh.object, { emission: 1 });
      scene.add(c.object);
      return { duration: 1, cutTime: null, update() {} };
    }

    // 合成外面的对象：和一个带灯光的合成同时在场，画面应当与没有它时逐字节一样
    if (name === 'outside') {
      const block = await ctx.resources.block('test:cube_a');
      const batch = block.instanced(2);
      batch.setMatrix(0, new THREE.Matrix4().makeTranslation(-500, 100, 0).multiply(new THREE.Matrix4().makeScale(200, 200, 200)));
      batch.setMatrix(1, new THREE.Matrix4().makeTranslation(-300, -200, 0).multiply(new THREE.Matrix4().makeRotationY(0.6)).multiply(new THREE.Matrix4().makeScale(200, 200, 200)));
      batch.setOpacity(1, 0.4);
      batch.commit();
      const item = at((await ctx.resources.item('minecraft:diamond')).single(), 0, 0, 0, 200);
      const steve = at((await ctx.resources.player(null)).object, 400, -300, 0, 200);
      const row = (await ctx.resources.structure('minecraft:test/row')).mesh();
      at(row.object, -800, -450, 0, 100);
      // 普通合成里也放一份
      const plain = ctx.compositions.create();
      plain.scene.add(at(block.single(), 500, 300, 0, 150));
      scene.add(batch.object, item, steve, row.object, plain.object);
      if (has('with')) {
        const c = ctx.compositions.create({ lighting: true });
        c.scene.add(at(block.single(), 0, 0, 0, 200));
        c.setLighting({ ambient: [{ color: 0xff0000 }], directional: [{ direction: [0, -1, -1], castShadow: true }] });
        // 画了，但显示在画面外
        c.object.position.set(50_000, 0, 0);
        scene.add(c.object);
      }
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          item.rotation.y = t * 3;
          steve.rotation.y = t;
        },
      };
    }

    // 小镇：起伏的地面、砖房、灯柱、玩家，镜头绕着飞。性能测量、乱序逐字节、预览与导出一致和 PR 里的截图都用它
    if (name === 'town') {
      const size = has('big') ? 160 : 48;
      const lit = !has('unlit');
      const c = ctx.compositions.create({ lighting: true });
      const palette = ['air', 'test:grass', 'test:brick', 'test:plank', 'minecraft:glowstone', 'test:leaf', 'test:half'];
      const H = 20;
      const blocks = new Uint8Array(size * size * H);
      const put = (x, y, z, v) => {
        if (x >= 0 && y >= 0 && z >= 0 && x < size && y < H && z < size) blocks[(y * size + z) * size + x] = v;
      };
      const height = (x, z) => 2 + Math.round(1.2 + Math.sin(x * 0.17) + Math.cos(z * 0.13));
      for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) for (let y = 0; y <= height(x, z); y++) put(x, y, z, 1);
      const rng = ctx.random('town');
      for (let hz = 6; hz + 10 < size; hz += 14)
        for (let hx = 6; hx + 10 < size; hx += 14) {
          const g = height(hx + 3, hz + 3);
          const tall = 5 + Math.floor(rng.next() * 4);
          for (let y = g; y < g + tall; y++)
            for (let z = 0; z < 7; z++)
              for (let x = 0; x < 7; x++) {
                const edge = x === 0 || z === 0 || x === 6 || z === 6;
                const window = y === g + 3 && ((x === 3 && edge) || (z === 3 && edge));
                put(hx + x, y, hz + z, window ? 4 : edge ? ((x === 0 || x === 6) && (z === 0 || z === 6) ? 3 : 2) : 0);
              }
          for (let k = 0; k < 4; k++) for (let z = k - 1; z < 8 - k; z++) for (let x = k - 1; x < 8 - k; x++) put(hx + x, g + tall + k, hz + z, 3);
          for (let y = 1; y < 7; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) if (y > 3 && Math.abs(x) + Math.abs(z) + (y - 4) < 5) put(hx + 10 + x, g + y, hz + 9 + z, 5);
          for (let y = 1; y < 4; y++) put(hx + 10, g + y, hz + 9, 3);
        }
      const town = (await ctx.resources.buildStructure({ size: [size, H, size], palette, blocks }, { shading: !lit, luminance: lit })).mesh();
      const S = 80;
      at(town.object, (-size / 2) * S, -4 * S, (-size / 2) * S, S);
      c.scene.add(town.object);
      for (let i = 0; i < 4; i++) c.scene.add(at((await ctx.resources.player(null)).object, (i * 3 - 4) * S, 1.5 * S, 3 * S, S));
      const camera = ctx.createStageCamera({ fov: 40 });
      c.setCamera(camera);
      const night = has('night');
      const lamps = [];
      for (let hz = 6; hz + 10 < size && lamps.length < 16; hz += 14) for (let hx = 6; hx + 10 < size && lamps.length < 16; hx += 14) lamps.push({ position: [(hx + 3.5 - size / 2) * S, 3 * S, (hz + 8.5 - size / 2) * S], range: 9 * S, color: 0xffa040, intensity: night ? 2.2 : 0 });
      if (lit) {
        c.setLighting({
          ambient: [night ? { color: 0x5070c0, intensity: 0.18 } : { color: 0xb8d0ff, intensity: 0.45 }],
          directional: [{ direction: [-0.6, -1, -0.45], color: night ? 0x90a8ff : 0xfff0d0, intensity: night ? 0.25 : 0.95, castShadow: !has('noshadow'), shadowDistance: 4500 }],
          point: lamps,
        });
        c.setSurface(town.object, { emission: night ? 2.5 : 0.6 });
      }
      scene.add(c.object);
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          const a = 0.6 + t * 0.8;
          camera.position.set(Math.sin(a) * 2300, 1250, Math.cos(a) * 2300);
          camera.lookAt(0, 80, 0);
          camera.updateMatrixWorld();
        },
      };
    }
    throw new Error(`unknown scenario ${name}`);
  },
};
