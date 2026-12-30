// 模板层与父模板在同一个受限 Worker 里。模块按版本复用，实例和会随时间变化的资源按层独立。
import {
  AudioGainKeysSchema, CameraCutsSchema, LayerTemplateRefSchema, ParamValuesSchema, sanitizeParams, seedOf,
  type AudioCueOptions, type LayerModule, type LoadRequest, type SetupContext,
  type TemplateInstance, type TemplateModule, type TemplateRef,
} from '@allay/template-sdk';
import type { Texture } from 'three';
import { FontRegistry, fontFamiliesIn } from './fonts';
import { createNoise2D, type Noise2D } from './noise';
import { createRng } from './random';
import type { EngineResources } from './resources';
import { SceneControls } from './shaders/scene';

type Importer = (code: string) => Promise<{ module: TemplateModule }>;
const keyOf = (ref: TemplateRef) => `${ref.id}@${ref.version}`;

/** 只解析父 manifest 精确声明的版本。缺失的依赖不能借同名新版本代替，也不从脚本取源码。 */
export class LayerModules {
  private readonly declared: Set<string>;
  private readonly sources = new Map<string, LayerModule>();
  private readonly modules = new Map<string, Promise<{ module: TemplateModule }>>();

  constructor(request: LoadRequest, private readonly importer: Importer) {
    this.declared = new Set(request.manifest.templateLayers?.map(keyOf));
    for (const source of request.layerModules ?? []) {
      const key = keyOf(source.manifest);
      if (!this.declared.has(key) || this.sources.has(key)) throw new Error(`unexpected layer template ${key}`);
      this.sources.set(key, source);
    }
  }

  async get(ref: TemplateRef) {
    const key = keyOf(LayerTemplateRefSchema.parse(ref));
    if (!this.declared.has(key)) throw new Error(`undeclared layer template ${key}`);
    const source = this.sources.get(key);
    if (!source) return null;
    let loaded = this.modules.get(key);
    if (!loaded) {
      loaded = this.importer(source.code);
      this.modules.set(key, loaded);
    }
    return { key, source, module: (await loaded).module };
  }
}

interface ScopeOptions {
  modules: LayerModules;
  resources: EngineResources;
  resourceApi: (resources: EngineResources) => SetupContext['resources'];
  owned: Texture[];
  locale: string;
  canCreate(): boolean;
  validate(value: unknown): TemplateInstance;
  preview: boolean;
}

export class LayerTemplateScope {
  private readonly children: { resources: EngineResources; instance?: TemplateInstance }[] = [];

  attach(ctx: SetupContext, options: ScopeOptions): void {
    const { modules, resources, resourceApi, owned, locale, canCreate, validate, preview } = options;
    const { templates: _templates, ...base } = ctx;
    ctx.templates = {
      create: async (ref, raw) => {
        if (!canCreate()) throw new Error('ctx.templates.create() may only be called during setup()');
        const entry = await modules.get(ref);
        if (!entry) {
          const message = `missing layer template ${keyOf(ref)}`;
          if (!preview) throw new Error(message);
          ctx.warn(message);
          return null;
        }
        const { key, source: { manifest, hidden }, module } = entry;
        const values = ParamValuesSchema.parse(raw);
        for (const k of hidden) delete values[k];
        const defs = manifest.params ?? [];
        const params = sanitizeParams(defs, values, { locale });
        const seed = seedOf(defs, params) ?? 0;
        const noises = new Map<string, Noise2D>();
        const tickers: ((t: number) => void)[] = [];
        const cues: { sound: string; at: number; options: AudioCueOptions }[] = [];
        // 字形表与文字缓存可以共用；动画贴图、附魔偏移和文字乱码属于各自的局部时钟。
        const fonts = await FontRegistry.load(resources, fontFamiliesIn(defs, params));
        const composition = ctx.compositions.create();
        const own = resources.forTemplateLayer(key);
        const child: (typeof this.children)[number] = { resources: own };
        this.children.push(child);
        const controls = new SceneControls(() => ctx.getShaderScene());
        let ready = false;
        const layer: SetupContext = {
          ...base,
          ...controls.api,
          script: null,
          params: Object.freeze(params),
          scene: composition.scene,
          get camera() { return composition.camera; },
          setCamera: (camera) => composition.setCamera(camera),
          resources: resourceApi(own),
          text: {
            create: (opts) => fonts.create(opts, ctx.warn, owned, { pixelScale: ctx.stage.pixelScale, seed, tickers }),
            rasterize: (opts) => fonts.rasterize(opts, ctx.warn),
          },
          random: (k = '') => createRng(seed, String(k)),
          noise2D: (x, y, k = '') => {
            const name = String(k);
            let fn = noises.get(name);
            if (!fn) noises.set(name, fn = createNoise2D(seed, name));
            return fn(x, y);
          },
          audio: {
            cue(sound, at, opts = {}) {
              if (ready || !canCreate()) throw new Error('ctx.audio.cue() may only be called during setup()');
              if (sound === null) return;
              if (typeof sound !== 'string' || !Number.isFinite(at)) throw new TypeError('invalid template layer cue');
              // 子模板可复用或改写自己的数组。保留调用当下的音量曲线，转录时再按片段速度换算。
              const options = { ...opts };
              if (options.gainKeys !== undefined) options.gainKeys = AudioGainKeysSchema.parse(options.gainKeys);
              cues.push({ sound, at, options });
            },
          },
        };
        const instance = validate(await module.setup(layer));
        ready = true;
        child.instance = instance;
        const rawCuts = instance.cameraCuts;
        const cameraCuts = rawCuts === undefined ? undefined : Array.isArray(rawCuts) && rawCuts.length <= 256_000 ? CameraCutsSchema.parse(rawCuts) : null;
        if (cameraCuts === null || (cameraCuts?.at(-1) ?? 0) >= instance.duration) throw new Error(`invalid camera cuts in layer template ${key}`);
        return {
          composition,
          duration: instance.duration,
          ...(cameraCuts && { cameraCuts }),
          cutTime: instance.cutTime ?? null,
          cues,
          update(t) {
            own.applyAnimations(t);
            for (const tick of tickers) tick(t);
            instance.update(t);
          },
          pending: () => instance.pending?.() ?? null,
        };
      },
    };
  }

  dispose(): void {
    for (const child of this.children) {
      try {
        child.instance?.dispose?.();
      } catch {
        // 一个用户模板自己的释放失败，其他实例仍要全部释放。
      }
      child.resources.dispose();
    }
    this.children.length = 0;
  }
}
