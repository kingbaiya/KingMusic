# KingMusic 维护说明

## 本地开发
项目根目录执行 `node scripts/build.mjs` 生成前端模块，`node --test --test-isolation=none "tests/**/*.test.mjs"` 运行测试。Windows 使用项目内 node.exe。变更服务端文件后重启本地服务。音乐文件仍由用户手动刷新。

Git 只保存源码、依赖锁文件及项目自带资源。曲库、data、密钥、日志、生成的应用脚本和运行环境不进入仓库。通过 git log 查看历史，用 git revert 回退指定提交，重新构建。版本管理不替代曲库备份。

## 模块边界

目录索引见 [README](../README.md#项目结构)。源文件按运行环境归类，再按业务功能分组。服务端运行需要 src/server 和 src/shared，浏览器端由 scripts/build.mjs 打包到 public。测试代码和开发脚本不进入便携包。

- src/client/main.jsx 负责页面组合与全局交互。界面通用元素位于 src/client/ui/Controls.jsx。src/client/player/Stage.jsx 和 src/client/library/MediaEditor.jsx 通过 src/client/ui/AsyncView.jsx 延迟加载。
- src/client/state/client.mjs 统一提供本机 JSON 接口。src/shared/runtime.mjs 仅在内存记录最近 80 项脱敏请求指标。设置页可查看，刷新即清空。
- src/shared/device-contract.mjs 定义未来设备适配所需的播放状态快照。当前无任何跨设备发送、同步和网络监听变更。启用前须另行设计授权、配对和冲突处理。
- public/chunks 使用内容哈希。构建保留旧分块以兼容尚未刷新的标签页。发布时只打包干净构建的产物。


## 搜索和播放
- 搜索页用 TanStack Query 共享短期检测结果，p-limit 约束并发。自动检查前 6 个合适的候选，开启仅看可播后检查 12 个，按需增加。每个候选优先检查至多两个平台，复用同版的备选编号。手动播放仍可继续检索其他来源。
- src/shared/playback/stream-preparation.mjs 在当前曲目剩余 22 秒内预解析下一首，预载媒体信息。播放列表改变时废弃旧任务，浏览器节省流量时跳过。离线音频仍使用原有 Web Audio 缓冲计划。网页嵌入播放器和直连通道不处理动态压缩。
- src/client/state/recent.mjs 将最近播放的本地编号与规范化的在线元数据保存在浏览器，最多 150 条。切换浏览器不会迁移这些数据。

## 推荐与整理
- src/client/discovery/Radio.jsx 使用首页已有的每日推荐与热歌榜。src/client/discovery/curation.mjs 在本地结合喜欢、播放记录、隐藏条目和歌手偏好排序。推荐列表不代表每首都能取得在线音频。
- 智能歌单规则和标签按浏览器保存。可在智能歌单页备份和合并，仅给当前曲库中相同编号的歌曲恢复标签，忽略同名规则。该备份不含音频。导出清单仅生成便于阅读的 JSON 歌曲清单。
- 浏览器构建测试在内存中验证分块依赖和按需加载。手工回归可选用手机和桌面宽度，依次检查导航、智能规则、私人 FM、设置、天后同版筛选、歌词、队列以及切歌。仅在测试用的独立浏览器上下文验证播放。

## 2026-12-16 维护更新

### 基础与搜索
搜索结果、短期音频地址、同版候选的内存淘汰改用 lru-cache。音频地址仍须校验到期时间，授权与地址不写入磁盘。p-queue 串行化手动刷新、导入与曲库写操作。启动只加载已保存的索引。刷新会遍历目录，对有变化的条目写入索引，旧记录首次手动刷新时补读 ReplayGain 标签。

搜索保留原有相关度、原唱和热度排序。额外用 IntersectionObserver 观察当前视口，最多记住 36 个可见行，省流模式不扩大检查。检查采用现有 TanStack Query 和 p-limit。已通过的音频可关联到同专辑、同歌手、同版本且与实测时长相差不超过三秒的其他候选，须符合该行每个来源的匹配规则。播放仍走 /online。线路偏好按浏览器保存最近 30 天最多 300 条线路及平台编号，冷却线路降权。搜索建议组件按需加载，用户点按才提交替代关键词。

### 播放
默认倍速 1，保持原有本地音频时钟调度。其他倍速用媒体元素保调播放。支持 Web Audio 的在线音频，仅当下一首已预热到可播放状态，且双方均支持音频节点时尝试交叉淡化。媒体元素直连、外部播放器、变速和片段循环不能保证无缝。输出设备取决于浏览器授权。可选响度校正只使用文件内已有标签。

### 缓存
data/public-cache.sqlite 保存公开搜索结果、在线歌词、取色封面、歌手、专辑和分类资料。默认内容上限 64 MB，0 关闭并清空。按最后访问时间淘汰，清空会阻止正在请求的旧数据回写。磁盘文件占用还包括 SQLite 索引和空闲页。社区源目录与检测报告沿用原来的数据库及摘要复核，检测时直接读取最新版本。曲库、账号及浏览器已加载的数据独立于此缓存。

### 本地工具
歌曲管理中的音频工具只处理用户选择的本地编号，最多 500 首。Windows x64 可选依赖提供 FFmpeg。检测先完整解码，再用前 90 秒单声道 PCM 比较指纹。高频弱可能来自原始录音或编曲，不能断言假无损。转码副本写入 Music/整理副本，校验时长和可用封面，同名不覆盖。回收站使用同卷硬链接，保存于 Project/data/recycle。还原只写回原路径，已有同名文件会停止。歌词、封面等旁文件留在原处。批量调时保存曲库偏移量。

### 下载与歌单
下载每次重新核对平台、歌曲、权限、格式和长度。断点只在服务端内存保留 30 分钟，单条上限 32 MB，合计 64 MB。需要强 ETag 和正确 Content-Range。完整响应会从头写入，分段标签错配会中止。浏览器保存 150 条入库记录和偏好，不持久化活动任务。
歌单列表支持置顶与按文件夹排序。封面保存在当前浏览器 IndexedDB。文件导入在浏览器内解析，按曲库 ID、路径、元数据和受支持的平台编号匹配，不访问清单里的网址。单次导入上限 500 首，手动合并或更新最多 2000 首。M3U 使用相对曲库路径，在线曲目使用 KingMusic 专用标记。每个歌单保存近 8 次曲目变更，删除歌单会清除其历史。

## F 至 I · 歌手、推荐、歌词与界面

### F 歌手
从歌曲菜单或搜索结果右键菜单选择歌手主页。网易云音乐和 QQ 音乐分别按平台编号读取，遇到同名歌手由用户选择。QQ 相关作品取前三页并去重，最多展示 50 首。时间线按当前页专辑发行日期分组，合作关系来自作品的歌手署名，词曲及制作名单来自歌词中明确的署名行。简介依赖平台资料，网易云的长简介通过限定编号的公开接口读取。
在发现音乐的关注更新页，每次检查六位收藏歌手的最新一页专辑。首次点击本页标为已读后在当前浏览器保存比较基准。只在打开页面或手动检查时读取，结果受请求缓存影响。

### G 私人 FM
沿用 radioMix 的去重、历史降权和每日种子。在线相似歌曲模式按歌手名补充网易云公开作品，仅自动采用唯一同名结果。歌单中歌手的共现向量在浏览器计算，喜欢与历史参与排序。标签和同专辑关系只在已有数据范围内有效。热榜之外排除当前热榜、喜欢和最近播放。可按歌名与歌手组合隐藏录音，也可以屏蔽歌手。主题按公开分类或搜索歌单匹配，年代以歌单整理为准。每轮尝试三张歌单，部分来源失败仍保留已有结果。
每组显示 20 首。漫游使用最多 100 首候选，播放到末尾三首时再追加最多 15 首。候选耗尽、手动更改队列或切换播放列表后停止。推荐不会改变音频授权或曲库扫描策略。

### H 歌词
歌词工作台从播放页打开。自动匹配、原始版本、平台逐字版本和编辑副本按实际可用性列出。导入原文或译文上限为 1 MB。编辑文本会移除该行失效的逐字时间，单独移动行时间会同步平移逐字时间。保存前检查行顺序和时长。双语 LRC 或文本和单行 PNG 输出到浏览器下载目录。导出 LRC 保留行时间和译文，逐字、和声、对唱及注音保留在编辑副本内。
IndexedDB 按实际播放曲目编号保存最近五份编辑副本和在线偏移量。切换浏览器、站点地址或清空站点数据会影响读取。本地偏移沿用原曲库设置。歌词编辑不覆盖旁文件。注音按需在浏览器生成，优先使用现有注音。日语使用假名转写，不提供汉字词典推断。

### I 界面
首页顶部的布局按钮控制背景、推荐和榜单顺序、封面大小及榜单首屏数量。桌面右键与触屏长按共用歌曲菜单，搜索播放沿用同版验证与行内来源面板。播放页提供剧场布局、字体、微光、前奏倒计时及唱片唱臂。减少动态效果时关闭唱臂动画。浏览器保留播放外观和首页偏好。

## 下载和诊断

- src/server/downloads/job-service.mjs 复用 src/shared/transfers.mjs 的顺序执行、暂停、重试和资料补全逻辑。SQLite 的 transfer_state 表按任务编号增量写入，0 号行保存最近的入库记录与编号水位。下载仅接受白名单平台和稳定的曲目编号。临时播放地址和账号凭据不进入队列。
- src/client/downloads/job-client.mjs 以实例编号和版本号查询任务变化。迁移旧页面未完成任务时保持暂停。重启只恢复任务信息，内存中的部分音频数据会失效。服务端仍在真正保存前检查允许下载的大小、地址和音频内容。
- src/client/library/catalog-views.mjs 只负责分组和分页，src/client/analytics/insights.mjs 负责时间窗口和收听画像。服务健康检查仅由用户在运行诊断页手动触发。手动刷新目录过滤由 scanFolders 独立保存。
- src/client/player/probe.mjs 使用站内的搜索聚合、线路优先级与同版匹配，不保存测试用的播放地址。需要验证平台可用性时，检查搜索结果、同版匹配及静音起播三项。

## 网易云账号与下载隔离

src/server/accounts/member-service.mjs 用 PQueue 串行操作单个本机官方播放器。官方返回的歌曲权限在进程内按原始编号保留最多 45 秒，退出或重新配置时清空。逐首核验完整授权，临时会话编号隔离旧标签页的控制命令。网页只取得显示字段、可用编号和播放进度。网页不接收账号令牌、加密编号或会员音频地址。过期、仅试听和权限不明均不能通过账号完整播放检查。会员优先可在设置中关闭。

数据库迁移与快照由 src/server/storage/database-guard.mjs 管理。下载调度只存储曲目与任务参数，独立重新核验下载权限。分段缓存仍只保存在进程内。任务优先级、并发数量及预定恢复时间写入 SQLite，服务重启不会自动执行已错过的任务。

## 本机资料、音源和守护

- schema 2 的 personal 表按键记录版本、内容和更新时间。src/shared/profile-keys.mjs 限制可同步项。src/client/state/profile-client.mjs 启动时补齐浏览器缓存，约每 2.5 秒检查变更并在隐藏页面时尝试提交。歌词与快照复用 IndexedDB，文档单独读写。src/server/storage/personal-store.mjs 事务写入并逐项比对版本，删除保留版本号。冲突以数据库为准，浏览器保留本次缓存并在诊断提示，刷新后重新载入。在线曲目通过 onlineRecord 过滤，账号凭据及播放链接不随队列保存。
- src/shared/sources/source-spec.mjs 定义平台和路径编号，区分搜索目录编号与播放编号。src/server/sources/source-service.mjs 为网页和后台下载队列提供统一搜索、播放检查、歌词和授权分发。相同录音的备用线路共享歌词缓存。下载仍经 src/server/downloads/music-download.mjs 独立核验，不复用账号播放。
- 用 start.mjs 运行守护，直接运行 server.mjs 不会拉起第二个进程。守护进程只在收到监听成功消息后启用重试。Stop KingMusic.cmd 通过与进程编号对应的停止标记区分正常退出。数据库启动校验由 src/server/storage/database-guard.mjs 负责，升级前的备份位于 data/before-schema-2-*，损坏文件位于 data/recovery-*。公共缓存无法打开时退回内存。

## 播放引擎与调度

- src/shared/playback/playback.mjs 的 Deck 管理曲序、取消和切换。src/shared/playback/audio-engines.mjs 按缓冲区、媒体元素、平台直连与授权播放区分能力，统一进度、跳转、音量与释放。过期请求通过序号和当前实例校验失效。
- src/shared/sources/routing-strategy.mjs 按线路统计近 7 天最多 40 次起播的用时、连续播放、中断与音质，配合原有的失败冷却和同版匹配排序。账号通道不参与评分。src/shared/playback/continuity.mjs 只在浏览器保存有限的实测记录，当前页写入后刷新评分缓存。
- src/shared/playback/stream-preparation.mjs 在切歌前移交预载对象，切歌中的解析请求和音频元素由新曲目接管，后续队列重算只清理未接管的预载。可解码的本地曲目使用 AudioContext 调度，其他曲目按可用缓冲切换。回归用例见 tests/playback/engine-handoff.test.mjs。

## 播放诊断与浏览器验证

- src/client/player/probe.mjs 在独立静音元素上测量进度和自然结束，同时校验元数据时长。账号授权检查只调用 check。播放进度中断与确认的账号会话替换分别处理，过期响应不得重开旧曲目。
- src/shared/playback/audio-memory.mjs 以 LRU 缓存本地 AudioBuffer，按通道数和采样帧数计量，使用曲目对象身份及缓存代次隔离刷新及清理前的请求。播放中的缓冲和待播解码资源由 Deck 负责。
- src/shared/playback/playback-health.mjs 用 Zustand 同步状态与本页异常。src/shared/runtime.mjs 仅导出本地接口类别、状态、耗时及时间。src/client/player/device-media.mjs 负责注册和释放媒体按键。后续桌面壳可提供同样的 publish 和 listen 方法。
- 通常执行 node.exe scripts/build.mjs 以及 node.exe --test --test-isolation=none "tests/**/*.test.mjs"。可选运行 node.exe scripts/browser-check.mjs，添加 --full 可以等待内置样曲自然结束。此脚本使用已安装的 Chrome 和 playwright-core。独立安装 Playwright 时将 KING_PLAYWRIGHT 设为其 index.mjs 的绝对路径。浏览器测试使用拦截的本地页面，公共平台可用性和账号权益需另行验证。

## CH–CX

- src/server/library/library-tools.mjs 的 previewCopy 与导出共用路径规则。prints 使用 FFmpeg 和 Chromaprint 处理本地音频，单次最多选择 50 首，按时长差 4 秒内选取最多 500 对，取前 90 秒比较。结果仅供参考，不自动改写文件。
- src/client/library/music-planner.mjs 处理收藏筛选、失败分类及歌单合并。AccountMerge 使用已有歌单修订接口校验版本。DailySet 保存歌曲标识，推荐仍由 radio-engine 本地排序。
- src/client/lyrics/lyric-check.mjs 检查候选歌词时间轴。播放页复用 AMLL 与 AudioMotion。原生画中画的位置由浏览器控制。
