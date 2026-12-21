# KingMusic 第三方软件说明

Android 使用 [nodejs-mobile](https://github.com/digidem/nodejs-mobile-react-native) 的 @comapeo/nodejs-mobile-react-native 18.20.4-2 预编译库，搭配 React Android 0.78.2 包中的 LLVM libc++ 运行库。许可见 vendor/mobile-runtime。Node 18 和上游接口的维护状态会影响后续兼容性。登录仅适用于本机个人使用。


## 项目许可

KingMusic 中由项目权利人有权授权的原创代码采用 **GNU Affero General Public License 第 3 版（仅限此版本，SPDX 标识 AGPL-3.0-only）**。完整条款见 [LICENSE](LICENSE)。本项目不提供任何担保，具体范围见许可证第 15、16 条。

第三方代码和素材保留各自的版权声明及许可。项目许可不授予歌曲、歌词、封面或第三方服务的使用权。

## 第三方的使用条件与许可范围

- [Any Listen 的许可文件](vendor/any-listen/LICENSE) 标明了额外的非商用条件。[上游条款](https://github.com/any-listen/any-listen/blob/main/LICENSE)要求商业使用事先获得原作者书面许可。
- [Otter Music 的来源说明](vendor/otter-music/LICENSE) 记录了 MIT 声明及非商业用途说明。[上游 README](https://github.com/DJChanahCJD/otter-music#免责声明) 同时列出 MIT 和禁止商用的声明。商用前请向原作者核实。
- KingMusic 的原创代码许可不代替第三方授权。上述额外条件与组合分发的兼容性尚未获得独立法律审查。[v0.4.0 源码与构建脚本](https://github.com/kingbaiya/KingMusic/tree/v0.4.0) 对应同版本的安装包。若通过网络提供修改版供用户交互，按许可证第 13 条提供获取对应源码的入口。

## 网页版组件与参考项目

更新日期为 2026 年 12 月 16 日。此前更新加入沉浸播放、逐字滚动、封面取色背景和实时频谱。保留本机服务、原有播放引擎、账号连接、手动刷新、曲库目录和数据库格式。

## 直接使用的组件

| 组件 | 锁定版本 | 用途 | 许可 |
| --- | --- | --- | --- |
| [Apple Music-like Lyrics 核心](https://github.com/amll-dev/applemusic-like-lyrics/blob/main/packages/core/package.json) 和 [React 组件](https://github.com/amll-dev/applemusic-like-lyrics/blob/main/packages/react/package.json) | 均为 0.7.2 | 同步歌词滚动、逐字高亮、双语展示、点按跳转与 Isolation 流动背景 | AGPL-3.0-only |
| [Zustand](https://github.com/pmndrs/zustand) | 5.1.0 | 按播放器实例保存进度，进度条、同步歌词和悬浮歌词分别订阅 | MIT |
| [TanStack Virtual](https://github.com/TanStack/virtual) | 3.15.0 | 本地曲库、歌单和本地搜索达到 50 首后只渲染可见范围及少量相邻行 | MIT |
| [TanStack Query](https://github.com/TanStack/query) | 5.108.7 | 复用歌词读取，按关键词和平台分别管理缓存、分页、取消请求和失败重试 | MIT |
| [CASL](https://github.com/stalniy/casl) | @casl/ability 7.1.4 | 根据服务状态控制账号操作，后端从自己的会话判断 QQ 歌单读取权限 | MIT |
| [shadcn/ui Tabs](https://ui.shadcn.com/docs/components/radix/tabs) | 2026-12-15 适配，@radix-ui/react-tabs 1.2.4 | 账号切换和导入方式，支持键盘方向键。保留上游 MIT 声明，沿用项目 CSS | MIT |
| [Motion](https://github.com/motiondivision/motion) | 15.0.2 | 切换平台时过渡，遵从系统减少动态效果选项 | MIT |
| [Meting](https://github.com/metowolf/Meting) | @meting/core 1.6.2 | 用 pic() 构造 QQ 专辑封面与网易云缺图时的备用地址，仅限两家 HTTPS 图片域名 | MIT |
| [SPlayer lyric-kit](https://github.com/SPlayer-Dev/lyric-kit) | 0.7.0 | 解析增强 LRC 的字词时间，保留原文、翻译和文件偏移 | AGPL-3.0 |
| [audioMotion-analyzer](https://github.com/hvianna/audioMotion-analyzer) | 4.5.4 | 从 Web Audio 的音频输入读取频谱，与扬声器输出隔离 | AGPL-3.0-or-later |

版本和间接依赖以 package-lock.json 为准。歌曲仍由现有播放引擎解码。普通 LRC 使用行级时间戳，保留文件偏移、重复时间戳和翻译对齐。无时间戳的歌词继续以纯文本显示。点击播放页下方的“纯文本”也可使用键盘逐行跳转。

## 参考范围

- [Any Listen 播放时间管理](https://github.com/any-listen/any-listen/blob/main/packages/shared/app/modules/player/playTimeStore.ts) 与 [LX Music Mobile 播放进度模块](https://github.com/lyswhut/lx-music-mobile/blob/master/src/core/init/player/playProgress.ts) 提供了分离播放时间和界面状态的思路。
- [Otter Music 依赖清单](https://github.com/DJChanahCJD/otter-music/blob/main/package.json) 使用 Zustand 和 TanStack Virtual。[Feishin 依赖清单](https://github.com/jeffvli/feishin/blob/development/package.json) 使用 Zustand 和 TanStack Query。这些基础组件通过 npm 安装。后续移植的业务模块见下文。
- 另对照了 [SPlayer-Next](https://github.com/SPlayer-Dev/SPlayer-Next) 和 [AMLL Player](https://github.com/amll-dev/amll-player) 的歌词功能。保留 KingMusic 自己的暗色界面与原有封面。构建时排除未使用的 Pixi 背景渲染器。
- [SPlayer-Next 平台账号组件](https://github.com/SPlayer-Dev/SPlayer-Next/blob/dev/src/components/settings/custom/PlatformAccount.vue) 提供了图标、状态、操作分组及退出确认的布局参考。KingMusic 没有导入它的 Vue 或 Electron 源码。
- [Steve-xmh 的歌词项目](https://github.com/Steve-xmh/applemusic-like-lyrics) 与现用 AMLL 同属这一系列。本机使用 amll-dev 发布的 React 和 Core 包，避免重复安装。AMLL 的许可按对应版本的包声明核对。
- Meting 的平台列表未包含咪咕，部分接口使用 HTTP。这次采用本地封面地址生成，保留原有五平台搜索和播放方式。Meting 不会拿到用户的账号信息。
- [网易云增强 API](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced) 的 npm 包已标记停止维护。本地播放固定使用 @neteasecloudmusicapienhanced/api 4.42.0（MIT），仅编译扫码、账号验证、播放公钥和单曲地址相关方法。构建时去除解锁、代理脚本、环境账号和日志，公钥只存内存。官方工具 @music163/ncm-cli 继续用于歌单、推荐与兼容播放。
- [qq-music-download](https://github.com/tooplick/qq-music-download) 在本次核对时 GitHub API 返回 404，未取得该仓库源码，也未从镜像安装。QQ 音乐保留官方 API Key 授权。密钥只保存在当前本机服务进程内，重启后需要重新填写。

## 沉浸播放

首页点击「沉浸播放」，或者播放时按 L。顶栏可选经典、歌词或封面。右上角滑杆图标打开「播放页外观」。布局与开关由 Zustand 保存在当前浏览器。参考 [SPlayer-Next 的播放页](https://github.com/SPlayer-Dev/SPlayer-Next/tree/dev/src/components/player/FullPlayer) 和 [歌词组件](https://github.com/SPlayer-Dev/SPlayer-Next/blob/dev/src/components/player/Lyrics/AMLLLyrics.vue) 适配 React 网页。

- 「逐字」默认开启。增强 LRC 有字词时间时直接使用。普通 LRC 只标了每行时间，会按该行时长估算，并标明「逐字估算」，可能与歌声略有差异。
- 「原始时间」按现有文件提供的精度显示。「逐行」会强制整行高亮。纯文本歌词没有时间戳，不自动滚动。点击带时间戳的行可以跳转。
- 「流动背景」使用本机封面和 AMLL 的 IsolationRenderer。缺少同源图片或 WebGL 时使用渐变背景。「底部频谱」只适用于可接入 Web Audio 的音源。两项可分别关闭。系统减少动态效果开启时自动停用动画。

## 平台账号

1. 在网页中打开「设置 → 平台账号」。选择网易云音乐后可以读取每日推荐、红心、我创建的和我收藏的歌单。授权窗口返回网页时，如果仍在等待授权，网页会复查登录。
2. 选择 QQ 音乐后可读取日推、通过链接或数字 ID 读取歌单，或从「导入歌单」进入选曲预览。返回账号页时会记住所选平台。
3. 本次保留了运行中的服务和两份账号连接。刷新网页加载新界面。Meting 封面和服务端 CASL 规则自下一次启动 KingMusic 服务生效，不需要重启 Windows。

## 验证与维护

- 开发环境为 Windows 和 Node.js 24。项目目录中可用 npm test 或随项目提供的 node.exe 运行测试，构建命令为 npm run build 或 node.exe scripts/build.mjs。
- 共通过 107 项自动化测试，含会话隔离、操作权限、密钥格式、封面域名及无网络请求检查。账号交互在隔离服务中用模拟账号验证，正式服务只读核对连接状态。新测试覆盖进度隔离、歌词偏移与翻译、缓存失效、分页去重、部分平台失败与翻页重试。
- 1280 × 720 浏览器里用 129 首测试曲目验证，首屏挂载 14 行。拖到末尾可播放第 129 首。实测双语、暂停、调时、点击歌词、页内浮窗、刷新续播，并在 390 × 844 窗口检查播放页布局。小屏检查未使用安卓真机。
- 测试站以“晴天”进行一次五平台搜索。网易云、酷狗、酷我和咪咕各返回 20 条，QQ 音乐返回 4 条。网易云第二页加载后共 40 条。此结果只代表当次搜索，歌曲能否播放取决于平台返回和授权。
- 本次用增强 LRC 与普通 LRC 两种示例在隔离站实测逐字滚动、暂停跳转、切换布局和外观设置。播放器改造后主脚本从 805862 字节增加到 898667 字节。后续升级 AMLL 时应复查译文样式选择器、点击事件和构建中排除 Pixi 的设置。

## 公开发布前

AMLL 版本以安装包声明的 AGPL-3.0-only 为准。公开分发或提供网络服务前，应对照 [GNU AGPL v3 原文](https://www.gnu.org/licenses/agpl-3.0.html) 核对组合项目的许可、版权声明和对应源码提供方式。发布前还应排除个人曲库、数据库、账号凭据、日志和本机配置，并检查其他依赖与素材的许可。


## LX 音源插件（2026 年 12 月 15 日）

本次直接复用了 [LX Music Desktop](https://github.com/lyswhut/lx-music-desktop/tree/84b463818107c13933505d937519f3554225f537/src/main/modules/userApi) 中的代码。作者为 lyswhut 和项目贡献者，固定版本为 `84b463818107c13933505d937519f3554225f537`。保留了 Apache-2.0 的 LICENSE 和上游 README 的补充说明，位于 vendor/lx-music-desktop 目录。

- metadata.mjs 从 utils.ts 中提取脚本信息与压缩、解压函数，移除了 Electron 存储依赖，经 esbuild 转为 ESM。
- protocol.js 从 renderer/preload.js 中提取注册、事件和请求处理函数，替换了 Electron IPC 和网络层。在 QuickJS 中加载，接入五平台的 musicUrl。导入时创建独立环境检查注册，此时禁用联网。播放或主动检测时按授权域名发出 HTTPS 请求。在线更新对比内容摘要，手动应用后才替换。
- 同一版本的 `src/renderer/utils/musicSdk/index.js` 中的 searchMusic 和 findMusic 移植到 findMusic.mjs，versionChars.ts 中的版本标记表移植到 versionChars.mjs。传入本地平台适配器并分离检索和排序，保留多编号及同版校验。
- 从 `src/common/utils/tools.ts` 与 `src/renderer/core/music/utils.ts` 提取歌曲信息转换和音质选择，分别转为 musicInfo.mjs 和 quality.mjs。音质选择的参数来自单个插件的能力及已核实的平台权限。网易云插件支持设置音质上限，其他平台仍使用标准档。
- 从 `src/main/modules/userApi/renderer/preload.js` 提取 AES 和 RSA 工具到 crypto.mjs。KingMusic 通过限制输入长度、算法和执行时间的隔离接口提供这些函数，脚本不能直接访问 Node.js。
- 运行依赖为 quickjs-emscripten 0.32.0、ipaddr.js 2.5.0、p-limit 7.2.0（均为 MIT）。界面沿用已有的 shadcn/ui 适配和 Radix Tabs。
- [社区脚本目录](https://github.com/pdone/lx-music-source) 仅提供上游索引。导入的脚本和更新链接存放于个人数据库，可能含有私人配置，不纳入代码分发。插件可接收在线曲目元数据，不传递平台登录信息。本地脚本、在线链接均可导入。仅手动授予可信插件需要的额外域名。
- 兼容范围不包括任意 Node.js、浏览器 DOM、任意文件访问、全套加密方法、本地文件音源或全部第三方 API。测试结果只表示对应时间的样本可用性。

## 发现音乐与内置来源

- KingMusic 于 2026 年 12 月 15 日适配了 [Any Listen 同版匹配](https://github.com/any-listen/any-listen/tree/cbc6abc7af5760d048f7107b459cb9bd14614aa5/packages/shared/app/modules/resources/search) 的 music.ts、versionChars.ts。vendor/any-listen/selectRecording.mjs 从上游 TypeScript 中抽取匹配逻辑，改为同步接收候选列表并使用本地歌手分隔规则。保留随附的 vendor/any-listen/LICENSE。上游声明 AGPL v3 并附加商业使用限制。公开发布前仍需检查许可兼容性。
- 远程曲库参考 Any Listen 内置 WebDAV 扩展，采用 Node fetch、saxes 6.0.0 和项目已有的 LRC 解码器。支持 Basic 认证或匿名目录，仅请求 PROPFIND、GET 和 HEAD。不会运行来自 NAS 的代码或写回远程文件。服务重启后重新连接并进入文件所在目录才能恢复已收藏的远程曲目。
- 榜单参考 [LX Music Desktop musicSdk](https://github.com/lyswhut/lx-music-desktop/tree/master/src/renderer/utils/musicSdk) 的各平台分类与榜单 ID。歌单、歌手和专辑详情来自网易云。仅因榜单有条目不能推断音频可用。歌词回退只使用已有的同版候选，排除本地和 WebDAV。
- 现有 LX 运行环境保持不变。没有引入可加载任意 Any Listen 扩展的运行环境。第六到第八阶段仍为后续计划，包含多设备同步、听歌统计及高级音效、安卓应用。

## Music Together 的搜索、播放和发现功能

- KingMusic 于 2026 年 12 月 15 日适配了 [Yueby/music-together 的服务模块](https://github.com/Yueby/music-together/tree/910fd2a1012dbd6fa34231dd1269fa31631214ee/packages/server/src/services)。vendor/music-together 保留上游 AGPL-3.0 许可文件和源文件标记。将 tencentAuthService 的公开目录请求签名、streamUrlLifetime 的地址时效检查、trackFallbackService 的时长与相似度评分、kugouLyricService 的 KRC 解码抽取为独立 JavaScript 模块，限制 KRC 解压大小。2026 年 12 月 18 日进一步移植 neteaseAuthService 和 neteasePlayback，沿用扫码、权限验证、音频探测与过期检查。每台设备独立扫码，不共享账号或房间。对外部署或发布前请复核所有上游的许可条件和对应源码提供方式。
- 目录、歌手、发现、逐字歌词与分档音质参考了 catalogSearch、musicProvider、artistService、discoverService、ttmlService 和 streamUrlResolver。KingMusic 仍由本地服务对接各平台。QQ 的完整歌曲搜索使用匿名目录，首页失败时可显示联想结果，歌手页按歌手编号过滤相关歌曲。只有来源允许且支持多档的版本会尝试降档。歌曲条目不代表可以播放或下载。
- 歌词解析新增 @applemusic-like-lyrics/ttml 1.0.1（AGPL-3.0-only）和 @xmldom/xmldom 0.9.12（MIT），复用 lyric-kit。启用逐字歌词后，打开在线歌词时会向 amlldb.bikonoo.com、网易云或酷狗发送对应歌曲编号或哈希。设置中可以关闭。本地音乐通过同目录同名 .ttml、.yrc、.krc 文件读取逐字歌词，不向这些接口发送本地曲目。无逐字数据时沿用普通歌词。
- 发现页的雷达歌单来自网易云公开歌单。每日个性歌单将网易云账号每日推荐中的歌手名用于网易云歌单检索，热门专辑按网易云热歌榜排名和入榜曲目计算。收藏歌手保存在当前浏览器。第七阶段的多人听歌、聊天、设备遥控暂缓。

## 社区线路诊断和官方播放器

- 「兼容检测」仅在手动发起时以目录记录的 SHA-256 复核脚本，使用临时 LX 注册表和默认网络权限逐平台测试公开样本。检测结果保存在本机，版本变动后需重新验证。目录的每日连通性检查不会自动安装新脚本。
- 「调用记录」在服务器内存中保留最近 40 条 LX 检查，包括在线曲名、插件名称、调用阶段、耗时和校验结果。可手动清空，服务重启后清除。权限预检未通过和候选请求被取消均不记为插件故障。兼容检测使用独立的样本报告。
- 网易云账号播放使用已配置的 @music163/ncm-cli。仅当官方结果中歌曲原始编号匹配且允许完整播放时，才允许用户发起一次官方播放。临时播放授权在 60 秒后过期，官方播放器独立于网页队列，平台凭据和歌曲加密编号不交给第三方插件。
- 本机使用 [mpv 0.42.0 Windows x64](https://github.com/mpv-player/mpv/releases/tag/v0.42.0)，压缩包 SHA-256 为 c7d4ff6a67dd33659f71d81efa56335fea2213c7522fd67235f3abf0d9ea1dbd。独立可执行文件及 LICENSE.GPL 置于 data/mpv，只有网易云工具的子进程使用该目录。data 目录不进入源码仓库。重新部署时可安装 mpv 到 PATH，或在该目录单独放置官方 Windows 版本。

## 外观与配色

- [fast-average-color 9.5.0](https://github.com/fast-average-color/fast-average-color)（MIT）在浏览器中分析正在播放的专辑封面。在线封面仅读取指定平台的 HTTPS 图片，不携带平台账号凭据。深色主题会提亮过暗的颜色，缺图或无明显色彩时回退到手选色。
- [idb-keyval 6.2.2](https://github.com/jakearchibald/idb-keyval)（Apache-2.0）在 IndexedDB 存放自选图片。主题设置由 Zustand 单独保存在当前浏览器，清除站点数据会重置这些设置。恢复外观保留图片，可在自选图片中单独移除。
- 播放页复用 [Apple Music-like Lyrics](https://github.com/Steve-xmh/applemusic-like-lyrics) 的背景和逐字歌词。导航切换使用 Motion，背景选项沿用 shadcn/ui 风格的 Radix Tabs。每日推荐夜景为本项目绘制的 SVG。

## 2026-12-16 代码复用与 A–E 更新

| 依赖 | 实际使用范围 |
| --- | --- |
| lru-cache、p-queue | 搜索、媒体地址和同版匹配缓存，曲库串行写入 |
| OpenCC JS、pinyin-pro、Fuse.js | 繁简、全拼、首字母和近似搜索建议 |
| music-metadata | ReplayGain、转码音频与封面校验 |
| rusty-chromaprint-wasm | 本地声纹计算及相似片段比对 |
| @seydx/node-av-ffmpeg-win32-x64 | Windows x64 的可选 FFmpeg 命令行工具，解码、转码和嵌入图片 |
| Papa Parse | CSV 歌单读写及电子表格公式转义 |
| idb-keyval | 自定义歌单封面 |

LX Music、Any Listen、Music Together 已移植的匹配模块继续使用。此次未导入其他播放器的完整引擎。Web Audio 调度、平台接口、歌单交互、缓存规则和回收流程保留 KingMusic 适配代码。版本锁定在 package-lock.json。FFmpeg 可执行文件只随本机依赖安装，未纳入 Git。该构建声明 GPL 及 FDK-AAC 条款，发布前需复核第三方许可和分发方案。Chromaprint 的 WASM 模块使用项目内的 Node.js 24 加载，运行会显示实验性功能提示。

## 2026 年 12 月 16 日 · F 至 I 复用记录

| 直接使用的依赖 | 用途 | 许可 |
| --- | --- | --- |
| @radix-ui/react-context-menu 2.4.4、@radix-ui/react-dialog 1.3.4 | 右键与长按菜单、歌词编辑弹层、焦点管理及键盘操作 | MIT |
| compute-cosine-similarity 1.1.0 | 歌手共现向量的余弦相似度 | MIT |
| wanakana 5.3.1、hangul-romanization 1.0.1、pinyin-pro 3.29.5 | 假名、韩语和中文注音 | MIT |
| lyric-kit 0.7.0 | 增强 LRC 解析和时间戳格式化 | AGPL-3.0 |
| idb-keyval 6.2.2 | 歌词副本和在线偏移存储 | Apache-2.0 |

歌词渲染继续使用 Apple Music-like Lyrics。复用 TanStack Query、p-limit 和 Zustand 管理资料请求、并发和界面状态。歌曲匹配、选曲规则、平台数据转换、歌词版本及编辑流程、SVG 背景和唱臂是 KingMusic 的适配与界面代码。具体依赖版本见 package-lock.json。

## 2026 年 12 月 16 日音乐工具更新

本轮将 [Otter Music](https://github.com/DJChanahCJD/otter-music/tree/b0e1744d244df8ef3f08068b3b2cd1e22bd0877c) 中以下三个模块的相关函数转成 ES 模块。保留的代码与来源说明见 [vendor/otter-music](vendor/otter-music/)。上游 README 标注 MIT 并说明非商业用途，本机版本供个人使用。对外发布前应复核上游声明、音源及数据的使用条件。

- [awards-api.ts](https://github.com/DJChanahCJD/otter-music/blob/b0e1744d244df8ef3f08068b3b2cd1e22bd0877c/src/lib/awards/awards-api.ts) 整理金曲奖、格莱美返回数据。
- [billboard-api.ts](https://github.com/DJChanahCJD/otter-music/blob/b0e1744d244df8ef3f08068b3b2cd1e22bd0877c/functions/utils/music/billboard-api.ts) 提取 Billboard 榜单。
- [audio-match.ts](https://github.com/DJChanahCJD/otter-music/blob/b0e1744d244df8ef3f08068b3b2cd1e22bd0877c/src/lib/audio-match.ts) 为通过同版校验的逐字歌词候选排序。使用现有 OpenCC 和歌手拆分逻辑适配本地数据。

| 新增依赖 | 版本 | 用途 | 许可 |
| --- | --- | --- | --- |
| cmdk | 1.1.1 | 快捷命令 | MIT |
| @dnd-kit/core、sortable、utilities | 6.3.1、10.0.0、3.2.2 | 拖动排序 | MIT |
| Recharts、html-to-image | 3.11.3、1.11.13 | 统计图表和报告图片 | MIT |
| fflate | 0.8.4 | 批量歌词压缩 | MIT |
| fast-xml-parser | 5.12.1 | RSS 解析 | MIT |
| Cheerio | 1.2.0 | 格莱美备用资料表格提取 | MIT |
| selfsigned | 5.2.0 | 局域网同步会话的临时 TLS 证书 | MIT |

逐字处理沿用 AMLL、lyric-kit，响度和波形沿用本机 FFmpeg。线路偏好、数据存储、界面和服务接口由 KingMusic 实现。格莱美备用资料从 Wikipedia 对应届次页面中筛选加粗的获奖记录，页面布局不同可能造成遗漏。界面保留具体来源和 CC BY-SA 署名链接。Last.fm 仅在用户主动提交时发送指定记录，接口见 [track.scrobble](https://www.last.fm/api/show/track.scrobble)。


## KingMusic 0.4
- [NAudio 1.10.0](https://github.com/naudio/NAudio/tree/v1.10.0) 用于 Windows 声卡枚举与 WASAPI 原生输出。未修改的 DLL 随包附带 Ms-PL 许可，见 desktop/NAudio-LICENSE.txt。
- [bonjour-service 1.3.0](https://github.com/onlxltd/bonjour-service) 用于可选的局域网发现。MIT 许可见 node_modules/bonjour-service/LICENSE。
- [NSIS](https://nsis.sourceforge.io/) 用于生成当前用户的 Windows 安装程序。
