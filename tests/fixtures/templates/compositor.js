// 离屏合成（ctx.compositions，docs/02-engine.md 2.12）的测试场景，tests/engine/compositor.spec.ts 用。
// 舞台 1920 × 1080；spec 按 192 × 108 输出（1 像素 = 10 设计单位）取样。颜色都是纯色，线性与 sRGB 的 0、1 相同。
export default {
  setup(ctx) {
    const { THREE, scene, stage } = ctx;
    const W = stage.width;
    const H = stage.height;
    const scenario = String(ctx.params.scenario || '');
    const rect = (w, h, color, x = 0, y = 0, opacity = 1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
      m.position.set(x, y, 0);
      return m;
    };
    const comp = (opts) => ctx.compositions.create(opts);
    const still = { duration: 1, cutTime: null, update() {} };

    // 两块重叠的不透明方块（绿在上）：合成后整体 50%
    if (scenario === 'overlap' || scenario === 'overlap-direct') {
      const red = rect(600, 400, '#ff0000', -200, 0);
      const green = rect(600, 400, '#00ff00', 200, 0);
      green.position.z = 1;
      if (scenario === 'overlap-direct') {
        for (const m of [red, green]) {
          m.material.transparent = true;
          m.material.opacity = 0.5;
        }
        scene.add(red, green);
        return still;
      }
      const c = comp();
      c.scene.add(red, green);
      c.setOpacity(0.5);
      scene.add(c.object);
      return still;
    }

    // 原位显示的舞台大小合成与直接画：内容随 t 移动、转动、半透明，运动模糊的每个子帧都要一样
    if (scenario === 'identity' || scenario === 'identity-direct') {
      const a = rect(500, 300, '#ffffff', 0, 0, 0.5);
      const b = rect(300, 300, '#3080ff', 0, 0);
      const target = scenario === 'identity' ? comp() : null;
      const root = target ? target.scene : scene;
      root.add(a, b);
      if (target) scene.add(target.object);
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          a.position.x = -600 + 1200 * t;
          a.rotation.z = t * 3;
          b.position.y = 300 * Math.sin(t * 6);
          b.position.x = 400 - 800 * t;
        },
      };
    }

    // 嵌套：B（50%，红绿重叠）缩小一半放进 A（50%）
    if (scenario === 'nested') {
      const a = comp();
      const b = comp();
      const red = rect(800, 800, '#ff0000');
      const green = rect(800, 800, '#00ff00', 200, 0);
      green.position.z = 1;
      b.scene.add(red, green);
      b.setOpacity(0.5);
      b.object.scale.set(0.5, 0.5, 1);
      a.scene.add(b.object);
      a.setOpacity(0.5);
      scene.add(a.object);
      return still;
    }

    // alpha 遮罩：使用者是整块白；遮罩源左半边 50% 的红，右上四分之一不透明的蓝，右下空着。
    // 遮罩源的 object 也加进场景：作为遮罩源时不应显示。matte-opacity 改成内容不透明、遮罩源整体 50%
    if (scenario === 'matte' || scenario === 'matte-inverted' || scenario === 'matte-opacity' || scenario === 'matte-source-alone') {
      const user = comp();
      user.scene.add(rect(W, H, '#ffffff'));
      const m = comp();
      const opacityOnSource = scenario === 'matte-opacity' || scenario === 'matte-source-alone';
      m.scene.add(rect(W / 2, H, '#ff0000', -W / 4, 0, opacityOnSource ? 1 : 0.5), rect(W / 2, H / 2, '#0000ff', W / 4, H / 4));
      if (opacityOnSource) m.setOpacity(0.5);
      if (scenario === 'matte-source-alone') {
        scene.add(m.object);
        return still;
      }
      user.setMatte(m, scenario === 'matte-inverted' ? 'alphaInverted' : 'alpha');
      scene.add(m.object, user.object);
      return still;
    }

    // 链式与共用：B（白）以 C（左半边）为遮罩；A1（上半红）、A2（下半绿）都以 B 为遮罩。B、C 的 object 也在场景里
    if (scenario === 'chain') {
      const c = comp();
      c.scene.add(rect(W / 2, H, '#ffffff', -W / 4, 0));
      const b = comp();
      b.scene.add(rect(W, H, '#ffffff'));
      b.setMatte(c);
      const a1 = comp();
      a1.scene.add(rect(W, H / 2, '#ff0000', 0, H / 4));
      a1.setMatte(b);
      const a2 = comp();
      a2.scene.add(rect(W, H / 2, '#00ff00', 0, -H / 4));
      a2.setMatte(b);
      scene.add(c.object, b.object, a1.object, a2.object);
      return still;
    }

    // 切换遮罩源、反相、隐藏：t < 0.3 用左半边，[0.3, 0.4) 整个隐藏，[0.4, 0.7) 用右半边，之后左半边反相。
    // 两个遮罩源的 object 都留在场景里但隐藏：隐藏不影响当遮罩；这一刻没被用作遮罩的那个也不显示
    if (scenario === 'switch') {
      const user = comp();
      user.scene.add(rect(W, H, '#ffffff'));
      const left = comp();
      left.scene.add(rect(W / 2, H, '#ff0000', -W / 4, 0));
      const right = comp();
      right.scene.add(rect(W / 2, H, '#0000ff', W / 4, 0));
      left.object.visible = false;
      right.object.visible = false;
      scene.add(left.object, right.object, user.object);
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          user.object.visible = !(t >= 0.3 && t < 0.4);
          if (t < 0.3) user.setMatte(left);
          else if (t < 0.7) user.setMatte(right);
          else user.setMatte(left, 'alphaInverted');
          user.setOpacity(t < 0.85 ? 1 : 0.5);
        },
      };
    }

    // 混合方式：底下一块蓝，上面合成里一块红，相加得品红
    if (scenario === 'blend-add') {
      scene.add(rect(800, 800, '#0000ff'));
      const c = comp();
      c.scene.add(rect(400, 400, '#ff0000'));
      c.setBlend('add');
      c.object.position.z = 1;
      scene.add(c.object);
      return still;
    }

    // 透视相机的合成在场景里转动（只看确定性和预览、导出一致）
    if (scenario === 'perspective') {
      const c = comp({ width: 1200, height: 800, camera: { fov: 40 } });
      const cube = new THREE.Mesh(new THREE.BoxGeometry(300, 300, 300), new THREE.MeshBasicMaterial({ color: '#ffaa00' }));
      c.scene.add(cube, rect(1200, 800, '#204060', 0, 0, 0.5));
      scene.add(c.object);
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          cube.rotation.set(t * 2, t * 3, 0);
          c.object.rotation.y = Math.sin(t * 4) * 0.6;
          c.setOpacity(0.4 + 0.6 * t);
        },
      };
    }

    // 模板代码读不到合成缓冲：嵌套的两层合成，每个子帧 update 里检查两层的 tMap 都是 null；setup 里试着换掉 uniforms 条目。
    // peek-throw 另在主场景放一块 t ∈ [0.45, 0.55) 时可见、一画就抛错的方块：主场景渲染抛错之后的 update 里也要是 null
    if (scenario === 'peek' || scenario === 'peek-throw') {
      const outer = comp();
      const inner = comp();
      inner.scene.add(rect(600, 400, '#00ff00'));
      outer.scene.add(inner.object);
      outer.setOpacity(0.5);
      scene.add(outer.object);
      const boom = rect(50, 50, '#ff0000', 800, 400);
      boom.onBeforeRender = () => {
        throw new Error('main scene render failed on purpose');
      };
      boom.visible = false;
      if (scenario === 'peek-throw') scene.add(boom);
      let stolen = null;
      for (const c of [outer, inner]) {
        try {
          c.object.material.uniforms.tMap = { get value() { return null; }, set value(v) { stolen = v; } };
        } catch {
          // 冻结的 uniforms：换不掉
        }
      }
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          for (const c of [outer, inner]) {
            if (c.object.material.uniforms.tMap.value !== null) throw new Error(`composition buffer visible to update at t = ${t}`);
          }
          if (stolen !== null) throw new Error('composition buffer intercepted');
          inner.object.position.x = 100 * t;
          boom.visible = t >= 0.45 && t < 0.55;
        },
      };
    }

    // ---- 应当报错的 ----
    // 环按 update 结束时的遮罩与包含关系检查，与可见性无关：cycle 遮罩源以自己为遮罩，cycle-scene 遮罩源的场景里
    // 有以它为遮罩的合成，cycle-self 显示着的合成以自己为遮罩，cycle-pair A↔B 互为遮罩且都隐藏
    if (scenario === 'cycle' || scenario === 'cycle-scene' || scenario === 'cycle-self' || scenario === 'cycle-pair') {
      const user = comp();
      user.scene.add(rect(100, 100, '#ffffff'));
      scene.add(user.object);
      if (scenario === 'cycle-self') {
        user.setMatte(user);
        return still;
      }
      const m = comp();
      if (scenario === 'cycle-pair') {
        const n = comp();
        m.setMatte(n);
        n.setMatte(m);
        m.object.visible = false;
        scene.add(m.object);
        return still;
      }
      user.setMatte(m);
      if (scenario === 'cycle') m.setMatte(m);
      else {
        const w = comp();
        m.scene.add(w.object);
        w.setMatte(m);
      }
      return still;
    }
    // update 里先 A→B、B→A，再去掉 B→A：中间态有环，结束时没有，不报错；A 以 B（右半边）为遮罩
    if (scenario === 'cycle-transient') {
      const a = comp();
      a.scene.add(rect(W, H, '#ffffff'));
      const b = comp();
      b.scene.add(rect(W / 2, H, '#0000ff', W / 4, 0));
      scene.add(a.object);
      return {
        duration: 1,
        cutTime: null,
        update() {
          a.setMatte(b);
          b.setMatte(a);
          b.setMatte(null);
        },
      };
    }
    if (scenario === 'depth' || scenario === 'depth-ok') {
      const n = scenario === 'depth' ? ctx.compositions.limits.maxDepth + 1 : ctx.compositions.limits.maxDepth;
      let parent = scene;
      for (let i = 0; i < n; i++) {
        const c = comp({ width: 400, height: 400 });
        parent.add(c.object);
        parent = c.scene;
      }
      parent.add(rect(200, 200, '#ffffff'));
      return still;
    }
    // 2.8 × 2.8 个舞台：2560 × 1440 导出时 14336 × 8064 个缓冲像素，超过 maxPixels；192 × 108 时没问题
    if (scenario === 'memory') {
      const c = comp({ width: W * 2.8, height: H * 2.8 });
      c.scene.add(rect(200, 200, '#ffffff'));
      scene.add(c.object);
      return still;
    }
    if (scenario === 'create-in-update') {
      return { duration: 1, cutTime: null, update() { ctx.compositions.create(); } };
    }
    if (scenario === 'too-many') {
      for (let i = 0; i <= ctx.compositions.limits.maxCount; i++) comp({ width: 10, height: 10 });
      return still;
    }
    if (scenario === 'too-big') {
      comp({ width: W * (ctx.compositions.limits.maxSide + 0.5) });
      return still;
    }
    if (scenario === 'setup-throws') {
      const c = comp();
      c.scene.add(rect(100, 100, '#ffffff'));
      scene.add(c.object);
      throw new Error('setup failed after creating compositions');
    }
    if (scenario === 'dispose-use') {
      const c = comp();
      c.dispose();
      c.setOpacity(0.5);
      return still;
    }
    // 效果（T-ENG-COMP-15）：200 × 200 白色方块。blur 的半径随 t 增大（每秒 300），glow 固定强度 1、半径 100
    // 彩色方块的模糊、发光（T-ENG-COMP-16）：半透明边缘反预乘后应仍是原色，不发黑也不发白
    if (scenario === 'blur-color' || scenario === 'glow-color') {
      const c = comp();
      c.scene.add(rect(200, 200, '#3366cc'));
      scene.add(c.object);
      if (scenario === 'blur-color') c.setEffects({ blur: 100 });
      else c.setEffects({ glow: 1, glowRadius: 100 });
      return { duration: 1, cutTime: null, update() {} };
    }
    if (scenario === 'blur' || scenario === 'glow' || scenario === 'plain') {
      const c = comp();
      c.scene.add(rect(200, 200, '#ffffff'));
      scene.add(c.object);
      return {
        duration: 1,
        cutTime: null,
        update(t) {
          if (scenario === 'blur') c.setEffects({ blur: 300 * t });
          if (scenario === 'glow') c.setEffects({ glow: 1, glowRadius: 100 });
        },
      };
    }

    throw new Error(`unknown scenario ${scenario}`);
  },
};
