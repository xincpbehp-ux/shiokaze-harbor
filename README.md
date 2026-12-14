# 潮風小港 · SHIOKAZE HARBOR

> 一座会呼吸的三渲二日本小鱼港 —— 木栈桥、渔船、灯塔、看板猫，以及从清晨到深夜的潮声、灯影与天气。

![潮風小港 · 黄昏全景](docs/screenshots/02-harbor-golden.png)

**在线体验**：<https://shiokaze-harbor.pages.dev/>（Cloudflare Pages 全球加速，可直接分享）

本地开发：在项目目录运行 `pnpm dev`，打开 <http://127.0.0.1:5173/>。

---

## ✨ 这是什么

一个完全程序化生成的 3D 三渲二（cel-shading）微缩渔港场景，使用 **Three.js r187 + TypeScript + Vite** 构建，不依赖任何外部模型或贴图资源。

- **三渲二质感**：4 阶色阶 toon 材质、反壳法（inverted hull）墨线描边、可随雾/雪/雨融化的墨线大气、ACES 色调映射、UnrealBloom、分离色调与细微颗粒/暗角。
- **会呼吸的小港**：从 `00:00` 到 `24:00` 连续时间流转，日、月、星、云、灯光、灯塔光束、海面反光与屋顶积雪全部随时间与天气联动。
- **五种天气**：晴、多云、雨（带闪电）、雪、雾，之间平滑过渡，也可开启自动换天。
- **细节彩蛋**：看板猫可以轻点抚摸（呼噜、爱心、台词气泡）；海鸥会飞、会停在栏杆上歪头啄羽；旗幡、灯笼、晾晒的渔网随风摆动。

---

## 🌊 场景里有什么

| 区域 | 内容 |
| --- | --- |
| **小镇街市** | 海猫食堂（暖帘、红灯笼、菜单立牌）、鱼市场（蓝白条纹篷、冰鲜鱼盘、价签）、港商店、酒铺、土产店、民宿「潮風」、喫茶「灯」、網元、海鮮丼、氷蔵，以及后排民居与仓库 |
| **神社与山丘** | 朱红鸟居、石阶、小神社、石灯笼、狐狸像、神木香樟、后山松林与远山层叠 |
| **木栈桥** | 棧桥入口木门与「潮風桟橋」小牌、木板栈道、T 字平台、系船柱、铁桩、轮胎护舷、救生圈、爬梯、长椅、路灯、木桶、鱼箱、渔网与晾晒架 |
| **渔船** | 两艘完整拖网渔船「第八 潮風丸」「第二 浜風丸」：拼色船壳、船名、驾驶室、桅杆与吊杆、缆绳、旗帜、纸灯笼、航行灯、渔网与浮球、鱼箱、轮胎护舷、缆绳系在栈桥系船柱上；另有两艘小舢板与四个浮标 |
| **灯塔与海岬** | 红白条纹灯塔、玻璃灯室、旋转光束与光晕、守塔小屋、白色栅栏、岩石海岬、石阶、灯台石碑 |
| **防波堤** | 弧形石堤、四脚消波块、红色灯标与灯室、岸边泡沫 |
| **小猫** | 栈桥木箱上的三花看板猫「看板猫」与另一只橘白猫；可点击抚摸，有表情、尾巴、耳朵与爱心/音符/气泡反馈 |
| **海鸥** | 4 只盘旋海鸥（椭圆航线、扇翅与滑翔）＋ 2 只停栖海鸥（张望、啄羽、抖翅） |
| **海与天** | 程序化天空穹顶（日出日落、金星带、月亮、星空、云层）、12 组手绘感云团、分层剪影远岛、海面 shader（近岸浅色、波纹、岸线泡沫、栈桥泡沫、日光/月光波光、灯影）、远景群山、雪地/水洼 |
| **天气粒子** | 雨丝（3200 粒）、雪花（1700 粒）、流动雾团、萤火虫、闪电闪光（F 键或自动触发） |

---

## 🕰 时间与天气

### 时间

- 时间范围 `0–24h`，默认从 **17:24 黄昏**开始自动流转（约 36 秒走到日落，继续走向夜晚、黎明、白昼）。
- 12 个关键帧驱动整套环境：天空渐变、太阳/月亮方位与色温、环境光、半球光、平行光、雾密度、海面深浅色、波光强度、浪高、灯光/窗光/灯塔光束强度、星空透明度、曝光、温度与文案。
- 太阳 `05:48–18:48` 在天空划过（清晨自东侧升起，黄昏落向海面方向）；夜晚一轮低垂的月亮悬在屋顶上方，海面铺开月光波光。
- 内置 **晨 06:09 / 昼 12:12 / 暮 18:09 / 夜 21:24** 四个时段快捷按钮，也可拖动时间轴到任意时刻。

### 天气

| 天气 | 画面变化 |
| --- | --- |
| ☀ 晴 | 通透天空、暖色阳光、清晰远山与星光；暮色中窗灯逐一亮起 |
| ☁ 多云 | 云量上升、阳光变柔、天空偏灰、海面去饱和，仍有薄薄的金色余晖 |
| 🌧 雨 | 雨丝、乌云压低、能见度下降、屋顶与地面湿润反光、水洼扩张；**F 或自动闪电**照亮全港 |
| ❄ 雪 | 雪花飘落、天空冷灰、屋顶/雨棚/栈桥积雪、雪帽出现在系船柱与船顶，窗灯显得更暖 |
| 🌫 雾 | 晨雾弥漫、远山与岛屿隐没、墨线描边融入雾色，灯塔与路灯的光晕被雾气放大 |

- 天气切换通过 `dampEnv`（λ≈2.0）与 `dampWeather`（λ≈1.3–2.0）平滑过渡；粒子、地面湿度、积雪、雾、浪高都连续变化。
- **自动换天**：默认在 37 秒后（日落时分）开始，按 晴 → 多云 → 雨 → 雾 → 雪 → 晴 循环；随时点击「循环」开关或手工选择天气即可覆盖。

---

## 🎮 操作与交互

| 操作 | 效果 |
| --- | --- |
| 鼠标左键拖拽 / 单指拖动 | 环视港口（自由轨道相机） |
| 滚轮 / 双指捏合 | 推近、拉远 |
| 鼠标右键拖拽 / 双指平移 | 平移视点 |
| 点击顶部 **01–07** 或按 `1–7` | 切换机位：全景 / 栈桥 / 渔船 / 灯塔 / 小猫 / 街市 / 海面（有平滑运镜） |
| 拖动时间轴 / 点击时段圆点 | 拨动时间；点击预设后会暂停自动流转 |
| 点击 `▶ / ❚❚` 或按 `Space` | 播放 / 暂停自动时间流转 |
| 点击天气图标或按 `Q W E R T` | 切换晴 / 多云 / 雨 / 雪 / 雾 |
| 点击「循环」或按 `A` | 开关自动换天 |
| 点击 **看板猫**（小猫机位更明显） | 抚摸小猫：呼噜、爱心、音符与台词气泡 |
| 按 `F`（雨天） | 触发一道闪电 |
| 按 `H` | 隐藏 / 显示全部界面（纯享壁纸模式） |
| `?` 或 `Esc` | 打开 / 关闭操作指南 |

> 移动端：布局自动适配竖屏，顶部信息条紧凑化，底部面板收纳时间/天气/机位，镜头在竖屏下自动加宽视野。

---

## 🖼 画面预览

### 时间 · 天气

| 黄金时刻 | 日落时分 |
| --- | --- |
| ![golden](docs/screenshots/02-harbor-golden.png) | ![sunset](docs/screenshots/01-harbor-sunset.png) |
| **正午晴日** | **星夜与灯塔光束** |
| ![day](docs/screenshots/03-harbor-day.png) | ![night](docs/screenshots/04-harbor-night.png) |
| **夜雨与闪电** | **雪后的港口** |
| ![rain](docs/screenshots/07-harbor-rain-lightning.png) | ![snow](docs/screenshots/05-harbor-snow.png) |
| **清晨的雾** | **海面日落** |
| ![fog](docs/screenshots/06-harbor-fog.png) | ![sea](docs/screenshots/15-sea-sunset.png) |

### 机位与细节

| 栈桥 · 黄昏 | 栈桥 · 雨暮 |
| --- | --- |
| ![pier](docs/screenshots/08-pier-golden.png) | ![pier rain](docs/screenshots/09-pier-rain.png) |
| **第八 潮風丸** | **灯塔 · 夜** |
| ![boat](docs/screenshots/12-boat-golden.png) | ![lighthouse](docs/screenshots/13-lighthouse-night.png) |
| **看板猫 · 傍晚** | **看板猫 · 雪** |
| ![cat](docs/screenshots/10-cat-closeup.png) | ![cat snow](docs/screenshots/11-cat-snow.png) |
| **街市** | **防波堤与红色灯标** |
| ![town](docs/screenshots/14-town-day.png) | ![breakwater](docs/screenshots/17-breakwater.png) |
| **星夜海面** | **小舢板与浮标** |
| ![sea night](docs/screenshots/16-sea-night.png) | ![golden overview](docs/screenshots/20-ui-hero.png) |

### 界面与互动

| 初始界面（自动流转） | 雨夜 + 界面 |
| --- | --- |
| ![ui hero](docs/screenshots/20-ui-hero.png) | ![ui rain](docs/screenshots/21-ui-rain.png) |
| **抚摸看板猫** | **雪日正午** |
| ![pet](docs/screenshots/22-ui-cat-pet.png) | ![snow ui](docs/screenshots/23-ui-snow-noon.png) |
| **操作指南** | **手机竖屏** |
| ![guide](docs/screenshots/24-ui-guide.png) | ![mobile](docs/screenshots/25-mobile.png) |

所有截图由 `scripts/capture.mjs` 在 1600×900、Chromium 无头 WebGL 下自动生成，无控制台错误；展示图为开发服务实时画面，演示视频录制自生产构建（`pnpm build` + `pnpm preview`）。

### 演示视频

一段约 42 秒的实机录屏（无剪辑、无后期，生产构建 + Chromium 1600×900 直接录制）：

**[▶ 观看 shiokaze-harbor-demo.mp4](docs/video/shiokaze-harbor-demo.mp4)** · [WebM 版](docs/video/shiokaze-harbor-demo.webm)

> 黄昏全景 → 栈桥机位 → 雨夜与闪电 → 灯塔夜光 → 雪日正午 → 小猫互动 → 拂晓的雾 → 星夜与月亮 → 隐藏界面纯享。
> 重新录制：`node scripts/record-demo.mjs`（对准 4173 预览服务），再用 `node scripts/record-demo.mjs --convert` 转为 MP4。

---

## 🚀 运行

环境要求：**Node.js ≥ 20**（开发使用 v24.21.0），包管理器 `pnpm`（推荐）或 `npm`。

```bash
# 安装依赖（仓库已带 pnpm-lock.yaml；如镜像源异常可指定官方源）
pnpm install --registry=https://registry.npmjs.org
# 或 npm install

# 启动开发服务器 → http://127.0.0.1:5173/
pnpm dev

# 生产构建（tsc 类型检查 + vite build）→ dist/
pnpm build

# 预览生产构建 → http://127.0.0.1:4173/
pnpm preview
```

### 部署到 Cloudflare Pages

项目已部署在 Cloudflare Pages：**<https://shiokaze-harbor.pages.dev/>**（项目名 `shiokaze-harbor`，生产分支 `main`）。

```bash
# 使用本机已登录的 wrangler（OAuth）重新部署
pnpm build
wrangler pages deploy dist --project-name shiokaze-harbor --branch main --commit-dirty=true
```

> 首次部署前需创建项目：`wrangler pages project create shiokaze-harbor --production-branch main`。修改源码后重新执行上面的命令即可更新线上版本；`dist/` 与 `docs/` 中展示图相互独立，README 里的截图/视频链接仍指向仓库内文件。

> 若 `pnpm` 首次运行卡在 `Verifying lockfile...`，仓库已在 `.npmrc` 与 `pnpm-workspace.yaml` 中关闭 `verifyDepsBeforeRun`（该项会触发联网校验）；也可直接执行 `./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vite build`。

### 截图与自测脚本

```bash
# 生成 docs/screenshots/ 全部 23 张展示图（需要先启动 dev 或 preview 服务）
node scripts/capture.mjs
node scripts/capture.mjs --base http://127.0.0.1:4173/ --out docs/screenshots

# 快速单张截图（支持时间/天气/机位/自定义相机/执行 JS 等）
node scripts/shot.mjs --out shots/test.png --time 18.3 --weather rain --cam pier --ui 1
node scripts/shot.mjs --help

# 交互回归测试：自动时间、天气切换、闪电、机位、抚摸、播放暂停、帮助、H 隐藏、拖拽轨道、快捷键、时间轴
node scripts/test-interactions.mjs

# 录制并转换演示视频（先启动 preview 4173）
node scripts/record-demo.mjs
node scripts/record-demo.mjs --convert
```

两个脚本使用本机 Playwright 缓存中的 Chromium（路径见脚本顶部；如路径不同请改为本机 Chrome）。交互测试输出截图到 `/tmp/shio-tests/`。

---

## 🔗 URL 参数与调试 API

页面支持以下查询参数，便于直接定位画面或嵌入：

| 参数 | 示例 | 说明 |
| --- | --- | --- |
| `time` | `?time=18.4` | 初始时间（小时，0–24） |
| `weather` | `?weather=snow` | 初始天气：`clear / cloudy / rain / snow / fog` |
| `cam` | `?cam=lighthouse` | 初始机位：`overview / pier / boat / lighthouse / cat / town / sea` |
| `ui` | `?ui=0` | `0` 隐藏全部界面（纯场景/录制用） |
| `instant` | `?instant=1` | 立即吸附到目标时间/天气并暂停自动流转（截图用） |
| `auto` `/ `autoWeather` | `?auto=1&autoWeather=0` | 控制自动时间 / 自动换天（`0` 关闭） |
| `only` | `?only=sky,sea,terrain` | 仅挂载指定系统（调试/性能定位） |
| `dpr` | `?dpr=1` | 限制渲染像素比（默认上限 1.5） |

控制台可访问 `window.__harbor`（`__HARBOR_READY__ === true` 表示首帧完成）：

```js
__harbor.setTime(21.5);            // 切换时间（默认暂停自动时间机）
__harbor.setWeather('rain');       // 切换天气
__harbor.setCam('cat');            // 切换机位（默认瞬移；setCam('cat', false) 为运镜）
__harbor.setCamera([9, 7.5, 28], [39, 3.2, 7], 40); // 自定义相机
__harbor.pet('hero');              // 抚摸看板猫 / 橘白猫
__harbor.triggerLightning(0);      // 触发闪电
__harbor.setView({ time: 18.35, weather: 'clear', cam: 'overview', instant: true });
__harbor.getInfo();                // 时间、天气、机位、FPS、draw calls、三角形数、系统状态
```

---

## 🧱 项目结构

```text
├── index.html                 入口、首屏加载帘、favicon
├── src/
│   ├── main.ts                渲染器、灯光、后期、主循环、URL 参数、调试 API
│   ├── styles.css             和纸玻璃质感 UI、响应式布局、动画
│   ├── core/
│   │   ├── config.ts          色板 PALETTE、港口尺寸 LAYOUT（码头/灯塔/船/猫/小镇范围）
│   │   ├── env.ts             24h 关键帧环境求解、天气叠加、太阳/月亮方位、相位/温度
│   │   ├── toon.ts            toon 色阶、墨线描边反壳材质、`setOutlineAtmosphere`
│   │   ├── camera.ts          OrbitControls + 7 个机位预设与运镜、竖屏视野自适应
│   │   └── utils.ts           噪声/fbm、canvas 贴图、文字、发光贴图、几何工具
│   ├── ui/ui.ts               HarborUI：时间轴、天气/机位胶囊、提示、帮助弹窗、快捷键
│   └── world/
│       ├── sky.ts             天穹 shader、太阳/月亮/星空、云团、剪影远岛
│       ├── sea.ts             海面 shader：浅滩、波纹、岸线/栈桥泡沫、波光、灯影
│       ├── terrain.ts         岸壁、铺地、街道、山体、松林、雪毯、水洼、群山
│       ├── town.ts            街市建筑、招牌、暖帘、灯笼、神社、火の見櫓、电线
│       ├── pier.ts            木栈桥主体、栏杆、系船柱、防波堤、红色灯标
│       ├── boats.ts           两艘拖网渔船、舢板、浮标、泡沫环、缆绳与动画
│       ├── lighthouse.ts      灯塔、守塔小屋、旋转光束、海岬与石阶
│       ├── props.ts           道具陈设、路灯、长椅、看板、晾网、海鸥与动画
│       ├── cat.ts             两只猫、互动表情/台词/爱心/音符
│       ├── weather.ts         雨、雪、雾、萤火虫、闪电
│       └── postfx.ts          HDR 合成、Bloom、ACES、sRGB、调色、暗角、颗粒、闪光
├── scripts/
│   ├── capture.mjs            23 张展示图自动采集
│   ├── shot.mjs               单张截图工具（Playwright）
│   ├── test-interactions.mjs  交互回归测试
│   └── record-demo.mjs        42 秒演示视频录制 / MP4 转换
├── docs/screenshots/          展示截图（1600×900 PNG + 移动端）
├── docs/video/                演示视频（MP4 + WebM）
└── vite.config.ts             开发监听忽略 docs/scripts/dist、相对 base、构建配置
```

总源码约 **2 万行** TypeScript / CSS / GLSL（内嵌于 TS）。

---

## 🛠 技术要点

### 三渲二（Cel Shading）管线

1. **色阶**：`MeshToonMaterial` + 4 阶 `DataTexture` 渐变（`[0.32, 0.55, 0.82, 1.0]`，Nearest 采样），由平行光（太阳/月亮）与半球光/环境光共同塑形；`NoToneMapping` 渲染到 HalfFloat HDR 目标，由自定义最终 pass 统一做 ACES + sRGB + 调色。
2. **墨线描边**：反向外壳（`BackSide` + 沿法线在视图空间外扩，缩放到近似恒定像素宽度），按材质缓存；透明材质、贴图面片、旗幡、泡沫与细缆绳自动跳过；约 20–26% 的网格为描边壳。
3. **可呼吸的墨线**：`setOutlineAtmosphere(fogColor, amount)` 让墨线在雾/雨/雪中逐渐染向雾色，避免“远处线条比山还黑”的版画违和感。
4. **贴图与材质**：全部贴图由 Canvas 2D 程序化绘制（招牌、暖帘、海报、价签、船名、旗帜、看板猫木牌、泡沫环等）；文字使用 Fontsource 本地字库（Shippori Mincho、Zen Kaku Gothic New、Cormorant Garamond）。
5. **手绘感**：大量合并几何体 + 顶点色；建筑、船壳、道具带微小不规则与二次轮廓；界面使用和纸/墨色/朱红/靛青配色。

### 海面与天空

- **海面**（单平面 1400×1400，顶点位移 + 片元着色）：近岸浅水渐变、fbm 浪脊与高光条带、岸线与栈桥/防波堤轮廓泡沫、菲涅尔天光、日光/月光波光路径（`pow(dot(R0, dir), 64)` 收窄 + 噪声闪点）、栈桥灯影暖光、距离雾化与地平线融合。
- **天空**：天穹仅渲染渐变（地平线→紫带→天顶）叠加太阳/月亮/日晕/月晕/星空/雾洗；云团为合并球簇 + 独立云朵 shader（受光/背光/雾/相机距离衰减）；远岛为面向港口的剪影片，随雾与天气消隐；远山为低饱和分层体。

### 时间、天气与氛围

- `env.ts` 中 12 个时间关键帧给出完整环境状态；天气预设叠加云量、雨/雪/雾/风、温度、阴天化（去饱和、压暗、提高环境光）、雾密度、浪高与灯光增强；`dampEnv` 做帧率无关的指数平滑。
- 灯光：太阳/月亮共用一个投影平行光（阴影 2048）；环境光、半球光、前侧补光；闪电时瞬时抬高三者并触发后期曝光 + 泛光。
- 各系统统一读取 `Environment`：天空、海面、灯塔光束/光晕、小镇窗灯/招牌/灯笼/暖帘、栈桥灯、船灯/窗/旗、猫的眼睛反光、道具路灯/自动贩卖机、海鸥、天气粒子。
- 后期：`EffectComposer` → `RenderPass`（HalfFloat + MSAA 4）→ `UnrealBloomPass`（强度/阈值随夜晚、雨雾、闪电变化）→ 最终 `ShaderPass`（曝光、ACES、sRGB、暖冷分离调色、饱和度/对比度、暗角、颗粒、闪电泛白）。

### 性能

- 1600×900 无头 Chromium 实测 **~60 FPS**（`getInfo().fps`），全景约 **1,135 draw calls / 55 万三角形**（含描边壳），全系统在线。
- 静止几何大量合并、材质/描边缓存、粒子统一 Points、每帧几乎零分配；`renderer.setPixelRatio(min(dpr, 1.5))`；`shadowMap` 仅主光 2048。
- 移动端竖屏自动加宽 FOV，UI 紧凑布局；支持触控轨道操作。

---

## 📌 已知边界

- 海鸥、云团等为风格化造型，夜景中海鸥仍偏亮；云朵为球簇拼接而非体积云。
- 积雪主要覆盖屋顶、雨棚、雪帽与地面/远山雪毯；栈桥木板与船壳保留原色（仅雪帽与栏杆顶积雪）。
- 墨线描边为全局大气衰减，不是逐物体距离雾；个别薄片/贴图面（船壳彩绘、船名）为避免 z-fighting 采用了几厘米的几何偏移，极近特写下可能看到轻微悬浮。
- 没有音频（雨声/潮声/风铃）；场景为纯视觉体验。
- 预渲染的远景剪影岛面向港口主视角，极端绕到背面时仍可见（双面材质）。
- 无 WebGL 回退画面；需支持 WebGL2 的现代浏览器。

---

## 🎨 配色与气质

- **墨线** `#2b2438` · **和纸** `#f7f1e4` · **朱红** `#d9433a` · **靛青** `#2e4a6b` · **松绿** `#3f7f6a` · **蜜金** `#f2b65a`
- 傍晚以「蜜桃橙 → 紫罗兰 → 群青」的天空过渡，配暖黄窗灯与墨蓝海面；雨夜压成靛紫，雪日褪成冷灰蓝，让暖光成为唯一主角。
- 场景命名与文案：三渲二日本小渔港 **潮風小港**，海猫食堂、潮風桟橋、看板猫、第八 潮風丸、第二 浜風丸、潮風灯台…… 每块招牌都可以放大细看。

---

*模型、纹理、着色器与光景皆为程序化生成；使用 Three.js（MIT）、Fontsource 字库（SIL OFL）。由 DSH Agent Teams 协作完成：场景/角色/灯塔/道具/天气/小镇由各子 agent 实现，整合、栈桥、渔船、镜头、UI、美术调校与验收由 lead 完成。*
