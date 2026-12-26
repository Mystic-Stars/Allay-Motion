// 品牌文案：产品名、字标、非官方声明。全应用只有这里（和 packages/mascot）可以写产品名。
// 换品牌（docs/09-compliance.md 9.4 的方案 B、C）时只改这一处。
// 文案键以 brand. 开头，由 i18n 合并进各语言的资源。

export const brandMessages = {
  'zh-CN': {
    name: '悦灵动画',
    wordmark: 'Allay Motion',
    // 吉祥物的名字：首次启动引导和新手引导里它自我介绍、说话时用（docs/decisions.md 新手引导）
    mascot: '悦灵',
    // 游戏里这种生物的译名，动画编辑器的生物列表用；换吉祥物的名字时不跟着改
    creature: '悦灵',
    disclaimer:
      'NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.\n本软件不是 Minecraft 官方产品，未经 Mojang 或 Microsoft 批准，也与它们无关。',
    // 许可范围（用户决定，2026-11-14，docs/decisions.md M8）：GPL-3.0 和商业授权都不包含 Minecraft 的内容，
    // 包括照原版做的悦灵模型和由原版贴图派生的悦灵图像。提到悦灵，所以放在品牌目录里。关于页和 THIRD_PARTY_NOTICES.txt 显示
    licenseScope:
      'GPL-3.0 和商业授权只覆盖本软件自己的代码和原创素材。Minecraft 名称与商标、封面内置的史蒂夫和 Mystic_Stars 皮肤、运行时下载或从本机游戏读取的原版素材、第三方资源包及其派生内容均不在授权范围内。派生内容包括照原版悦灵制作的模型数据和由原版贴图渲染的悦灵图像。相关权利归 Mojang 或各自的权利人所有。请遵守 Minecraft 最终用户许可协议及各素材的许可。',
  },
  en: {
    name: 'Allay Motion',
    wordmark: 'Allay Motion',
    mascot: 'Allay',
    creature: 'Allay',
    disclaimer: 'NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.',
    licenseScope:
      'The GPL-3.0 and commercial licenses cover only this software’s own code and original assets. They exclude the Minecraft name and trademarks, the included Steve and Mystic_Stars skins, vanilla resources read or downloaded at runtime, third-party packs and derivative content. This includes the Allay model data based on the original design and images rendered from its texture. Those rights belong to Mojang or the respective rights holders. Follow the Minecraft EULA and each asset’s license.',
  },
} as const satisfies Record<'zh-CN' | 'en', Record<'name' | 'wordmark' | 'mascot' | 'creature' | 'disclaimer' | 'licenseScope', string>>;

export type BrandMessageKey = keyof (typeof brandMessages)['en'];
