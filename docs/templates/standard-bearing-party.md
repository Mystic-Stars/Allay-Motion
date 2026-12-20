# C176 持旗小队 / Standard Bearing Party

源 414，1280×720，60 fps，共 303 帧（F0–F302）。建议 60 fps、120° 快门，无剪辑点。原片展示五栏队伍名册，没有旗杆或地台，默认人数据此从设计稿的四人改成五人。双人预设只保留两个席位并指定第二人为队长。

## 默认时序

进入、停留、退出分别为 `120/60`、`110/60`、`72/60` 秒。首末帧都计入 `frameCount`，因此末帧时刻为 `302/60` 秒。两套预设共用 `SEG = { inStart: 1, inEnd: 120, outStart: 230, outEnd: 301 }`。默认 60 fps 时，`timeAtRef(f)` 对应 `f/60` 秒。

参考 F0 底边已经露出少量烟雾。模板在 F0 和 F302 隐藏整个画面，开启满幕实底也保持全透明。F1、F2 从底边逐步揭开，F300、F301 仍有淡淡的烟幕余光。

## 局部测量

- 640×360 坐标中，栏中心为 x92、206、320、434、548，宽 104，y72.5–297.5，栏间留 10。每栏上沿三枚小菱形，初始中央为金色双框加号。队长只在自己的栏内略向前，切换队长不交换姓名、职业、皮肤或出现次序。2–6 人居中重排。
- F16、22、32 可见底部和两侧的烟幕逐步揭开。F52、56、60、64、80、92 首栏头盔顶边约在 y267、209、175、155、117、109，后四栏延迟 11、16、24、30 帧。五个角色层分别从 F50、61、66、74、80 开始升起。F76 前四席已入场，第五席仍显示加号。
- F126 起全部姓名和职业可读。F151、F227 五人保持原位，逆光在角色后方，前景雾和边框遮住越栏部分。F236 下沿缺口扩大，F252、268、283 向左右扩散。
- F94、142、213 的青蓝色头盔、护肩和腿甲随人物透视变化。每人单独调用 `player(skin, { armor })`，头、胸、腿、脚四个装备槽默认穿钻石甲，可换皮肤或关掉整套盔甲。第二栏手旁的金色道具用立体手持物 `minecraft:totem_of_undying` 近似，五人站定时中心约在 (164, 213)，随第二席升起，可替换。无物品栏图标、放置方块或旗帜实体。原自制皮肤与手部细节有差异。
- 光影画面以程序雾、顶光、圆纹和底部暖光绘制。轮廓为噪声裁切，烟雾形状与原片有差异。满幕实底默认关闭。无原版粒子，无自建粒子。按 48 kHz 音轨能量选用 F7、42、61、257、284 作为替代提示音位置。没有打包原音或水印。

## English

Source 414 spans frames 0–302 at 60 fps. The default segments last 120/60, 110/60 and 72/60 seconds. Both presets leave frames 0 and 302 transparent, including with the solid backdrop enabled. The smoke starts at frame 1 and reveals five framed players in diamond armor. Each column has a separate skin, name and role. Changing the leader preserves the column order. The paired preset shows only two players and brings the second one forward. The first helmet appears near frame 52, and the last follows 30 frames later. The wipe reverses after frame 230. The second player’s gold prop is approximated with a replaceable held totem. The full-stage backing is optional and off by default. Visual approval and editing-software checks are pending.

## 2026-12-19 原版 26.2 实拍返修

R1 拍摄于 15:28:17 UTC。按 60 fps 解码序号比较 640 × 360 的英文默认画面，R1 共 303 帧，参考共 303 帧。透明 PNG 按直通 alpha 合成到参考 F0，重叠帧的 RGB MAE 均值为 28.78，峰值为 F273 的 49.32。参考底图残影、压缩和水印均计入误差。

F7（0.117 秒）参考片仅底部出烟，R1 左边已经露出。F16 绿通道低于 149 的像素分别为 53,883 和 21,513。F151（2.517 秒）第一栏 [40,144) × [105,260) MAE 为 40.42。按 G>54、B−R>24 且单行至少四个像素量，参考五栏盔顶 y 为 108、108、107、105、108，R1 为 102、102、103、102、102。R1 最后非空帧为 F288，参考片在 F296 仍可见上沿和右下角。

用底部、左侧和右侧三条独立扩散曲线，按退出时刻重新映射；叠加渐入和渐隐，F302 保持空场。玩家单独合成，校正盔顶锚点、钻石甲青绿色偏差、上方逆光和名牌字重。队长、席位、皮肤和手持物仍独立。原片五套自定义皮肤与默认玩家不同，烟边、透明度和装备调色需复拍。

以上误差均为修改前的 R1 测量。本轮只完成单元和定向静态检查，未拍摄新版，也未在剪辑软件验收。
