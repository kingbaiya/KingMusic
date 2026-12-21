# KingMusic 安装与使用

## 获取安装包

从 [GitHub Releases](https://github.com/kingbaiya/KingMusic/releases/tag/v0.4.3) 下载对应的 EXE、便携 ZIP 或 APK。下面的 `release/` 表示本地构建输出目录。直接下载的安装文件可以放在其他目录。

如要验证文件，在下载目录打开 PowerShell，运行以下命令，将输出中的 SHA-256 与同一版本的 [SHA256SUMS-0.4.3.txt](https://github.com/kingbaiya/KingMusic/releases/download/v0.4.3/SHA256SUMS-0.4.3.txt) 逐项比较。只下载一个文件时，保留对应文件名即可。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\KingMusic-Setup-x64-0.4.3.exe, .\KingMusic-Windows-x64-0.4.3.zip, .\KingMusic-Android-0.4.3.apk
```

## 在当前电脑使用

直接打开 release/Windows/KingMusic.exe。保留文件夹内的 DLL 和原有 Project 路径。程序连接 127.0.0.1 的 17322 端口，共用原网页的音乐和数据库。普通浏览器和 WebView2 有独立的缓存、网站授权和部分界面偏好。退出桌面壳不会关掉网页后台。

双击托盘图标恢复窗口，右键退出。Ctrl + Alt + 空格用于播放和暂停。若按键已被占用，托盘提示会说明。WebView2 的画中画和外部登录授权仍需手动验证。

## Windows 0.4 安装与系统功能

使用开发目录的曲库时，继续打开 release/Windows/KingMusic.exe。安装版和便携版均使用独立曲库，不能同时运行。安装包 release/KingMusic-Setup-x64.exe 允许选择空目录，默认在当前用户的本地程序目录中。写入开始菜单和桌面快捷方式。升级前先退出托盘，保留原路径。卸载仅按本版程序文件清单移除，保留 Music、Project/data 和浏览器配置。旧版本遗留的程序文件可能需要另行清理。

右键托盘可开关迷你播放器、置顶歌词和歌词锁定。拖动标题移动。登录启动、文件右键菜单和打开方式由用户开启，保留 Windows 默认播放器。文件菜单支持固定磁盘的 MP3、WAV、M4A、AAC、WMA、FLAC。未入库文件交给独立原生队列，解码受系统组件限制。原生输出可选声卡和 WASAPI 共享或独占模式。选好后点击「用所选声卡播放当前曲目」，作用于本地单曲。主播放栏和音效只管理网页播放路径，原生路径请用托盘控制。

本地更新目录为 %LOCALAPPDATA%/KingMusic/Updates。启用托盘的启动检查后，需在此放入 version.txt、KingMusic-Setup-x64.exe 和 SHA256SUMS.txt。发现较新版本会提示，手动选择更新包比对 SHA-256 后确认运行。校验只能检测内容是否一致。暂无公网上的升级服务。安装程序不会替换项目开发目录。

## 拷贝到另一台 Windows 电脑

完整解压 release/KingMusic-Windows-x64.zip 到可写文件夹。保留 portable.flag，运行 KingMusic.exe。需要 x64 Windows、.NET Framework 4.6.2 或更高版本及 Microsoft Edge WebView2 运行时。Windows 安装文件未经 Authenticode 签名。

便携版使用自己的 Music 和 Project/data，网页只监听本机 17323。局域网同步默认关闭，需单独开启。退出前请等下载完成。新包不包含原曲库、平台凭据、播放历史或已安装的平台客户端。浏览器配置位于当前 Windows 用户的 LocalAppData/KingMusic 目录中，按程序路径隔离。程序迁移后可能需要重新配置。再分发时请核对[第三方许可说明](../OPEN_SOURCE.md)。

## 0.4.3 本地测试构建

先运行 `npm ci` 和 `npm run build`，让构建脚本按白名单生成 `src/server/netease-sdk.cjs`。SDK 属于开发依赖。桌面构建和安装程序脚本都可追加 `-Version 0.4.3` 保留独立的测试包和校验文件。

Android 使用 `./android/build.ps1 -Tools $tools -ApkName KingMusic-Android-0.4.3.apk`。首次构建下载并校验 nodejs-mobile、LLVM libc++ 和 Zig 编译器，缓存在 package-build。使用 JDK 头文件为 arm64-v8a、armeabi-v7a 和 x86_64 编译 JNI 桥接库。手机通过独立进程中的应用私有套接字调用同一套账号逻辑，无需连接电脑。已保存登录的手机会在启动时恢复账号。登录凭据保存在应用私有的免备份目录，密钥留在 Android Keystore。Windows 在项目的 data/private 内保存当前系统用户的 DPAPI 密文。发布和同步时排除这些目录。

## Android 安装与使用

### Android 0.4.1 界面

手机端使用首页、搜索、曲库、我的四个底部入口。首页展示网易云热歌榜和新歌推荐。电脑已配对并允许读取每日推荐时，推荐栏优先展示账号推荐。首次打开首页会请求公开榜单，读取在线封面时会连接对应图片服务。无法联网时可切到曲库播放本地歌曲。

点底部播放条的封面或歌名进入歌词，点左上角收起。点右上角图标展开换源、匹配、下载、导入歌词等操作。点歌曲封面进入频谱播放页。点击「我的」可进入歌单、下载、听歌报告和音乐库管理，电脑传歌在首页和曲库的右上角。图标来自 Lucide，见 [图标许可](../android/LUCIDE-LICENSE.txt)。

运行 `./android/build.ps1 -Tools $tools -ApkName KingMusic-Android-0.4.1.apk` 可输出带版本号的安装包。升级时请确认包名和签名一致，保留已有应用数据。

### v0.4.0 安装与功能

将 release/KingMusic-Android.apk 复制到 Android 8.0 及以上设备安装。点击导入，可以多选手机文件，通过系统文件授权保留歌曲引用。移动、删除文件或撤回授权后可能需要重新导入。本地搜索使用文件名，解码能力取决于设备。0.4.0 可用相同包名和预览证书直接覆盖安装。不要先卸载，以免清除手机数据。

- 在线页点击来源名称可切换参与搜索的平台。输入关键词点搜索，将向启用的网易云、QQ 音乐、酷狗、酷我、咪咕请求结果。选歌后检查具体版本的公开播放条件。QQ 音乐的播放解析沿用网页版方案，会将歌曲编号发给 api.xunhuisi.store。音频地址限指定平台域名，不写入本地歌单。
- 点换源会用当前歌名重新搜索，需要手动选择歌手和版本。本地歌曲点换源也会发送歌名。自动换源只选择同名、同歌手且时长相差不超过 3 秒的候选。可在「设置」关闭。可选的社区线路由已授权电脑提供，手机不执行第三方脚本。
- 点播放栏的心形按钮收藏。点＋歌单后选择或创建歌单，点加入或移出。播放全部会切换到当前列表，单曲点播保留原有队列。曲目记录、歌单和歌词默认保存在手机应用数据中。
- 歌词页可手动导入 LRC，支持 UTF-8、带 BOM 的 UTF-16 和 GB18030。点匹配歌词时，根据歌曲编号请求网易云或向 LRCLIB 发送歌名和歌手。本地自动提取要求文件名符合「歌手 - 歌名」。导入歌词会替换应用内已保存的同曲歌词，原文件不变。

- 0.4.0 顶部可横向滑动进入发现、私人 FM、播放页、队列、下载、听歌报告、音乐库和设置。发现页可导入网易云公开歌单。下载页只尝试有明确下载权限的网易云免费标准音质。音乐库可读取标签、编辑应用显示信息、按完整文件哈希查重。未修改原文件。
- 音频频谱使用当前播放器会话并按需请求录音权限。悬浮歌词需另行允许在其他应用上层显示。设备均衡器、锁屏和小组件受设备支持情况影响。

APK 使用本机生成的预览密钥，存放于 data/signing，密码由当前 Windows 账户加密。请勿上传该目录。后续覆盖安装需要同一把密钥。APK 构建验证不包含安卓设备实测。

## 局域网曲库同步

1. 电脑和手机接入同一个可信 IPv4 子网，电脑可使用有线网络。电脑端进入「设置 → 常规 → 本地曲库 → 局域网曲库同步」，选对应网卡，点击「开启同步」。
2. 安卓 0.4.0 首页点「电脑传歌」，输入电脑显示的 IP 地址，不带端口。逐组核对两端的配对码。若不一致或设备陌生，停止同步。默认只允许手机读取本地曲库。需要双向补齐时，在电脑上勾选允许手机上传，再点允许连接。
3. 手机预览差异后，选单曲、筛选后全选，或在未勾选且未筛选时点「全部补齐」。传输期间保持页面开启。结束后点「断开连接」。如果断开时电脑未停留在设置页，可刷新网页查看新歌曲。
4. 双向补齐只增加文件。按 SHA-256 比对文件，重命名不重复传输。改过标签或音质不同的文件可能都保留。删除操作不会传播，下次全部补齐时另一端仍存在的歌曲会被补回。中断后重新配对会跳过已完成的文件，未完成的文件从头传输。

仅同步双方已入库且可读的本地音频。手机上传每首上限 512 MiB，保存到 Music/手机同步。手机接收保存在应用私有目录，卸载或清除应用数据会删除副本。随歌曲尽量附带本地歌词，原始音频内嵌标签和封面保持原样。

- 开启前可以勾选允许同网手机发现。发现仅用于填入私网地址。手机可忘记上次电脑地址。每次都需重新配对，没有永久访问凭据。
- 手机配对前可选「本次自动补齐」，配对批准后在前台执行一次全部差异传输。默认手动。长按待下载歌曲可分段试听，无需写入手机。通过内容哈希匹配相同音频。
- 手机申请配对后，电脑另行允许遥控及同步资料，手机在差异列表上方左右滑动。先传完歌曲，再进入同步资料，选择电脑或手机顺序优先。双方共有歌曲按所选顺序合并收藏、同名歌单及最近播放，保留未共有的曲目。未允许上传时只更新手机。电脑最近播放保留 150 首，跨端每个列表最多发送 2000 项，最多发送 120 张歌单。补齐标签、封面和歌词仅从电脑填入手机缺失项。
- 保持电脑的 KingMusic 页面打开。电脑遥控可切歌、调音量、暂停、接力双方共有的本地歌曲、替换队列、收发播放模式。队列只传共有曲目。音效和偏好仍分别存储。电脑可随时停止。
- 电脑可单独允许网易云每日推荐。手机从配对页进入「网易云与发现」。手机播放受公开播放权限限制，「电脑账号播放」把推荐的歌曲交给电脑已登录的网易云播放器。凭据与会员音频不传给手机。

使用临时 HTTPS 端口 17324，一次连接一部手机。只允许同一子网的设备发起配对。未确认 3 分钟、配对后空闲 10 分钟或开启满 2 小时自动关闭。电脑可随时停止。若无法连接，请检查所选网卡、网络隔离和防火墙，或改用可信的家庭网络。不需要把电脑网页开放到局域网。

## 本地归档

建议先停止服务。归档含主库中的个人资料与配置、封面及音乐目录中的歌词图片。浏览器存储、外部账号、平台授权、签名密钥和历史快照不在范围内。添加 --audio 时复制 Music 下全部普通文件，确保有足够磁盘空间。目标必须为尚不存在的目录，父文件夹须已存在。归档没有加密，请仅保存在可信设备。

在 Project 目录运行，以下为示例，目标路径按需替换。

```powershell
.\node.exe scripts/archive.mjs save D:\KingMusic D:\KingMusic-Archive --audio
.\node.exe scripts/archive.mjs restore D:\KingMusic-Archive D:\KingMusic-Restored
```

恢复会检查 SHA-256 和 SQLite 完整性。仅使用受信任的本机备份，校验值不能证明来源。失败时目标可能留下不完整副本，请换新路径重试。恢复成功后将便携包解压到恢复目录，保留已恢复的 Project/data 与 Music。仅备份元数据时，另行按原相对路径放回音频文件。

## 构建与检查

使用 PowerShell 7、Node.js 24 x64、按锁文件安装的依赖和 Windows .NET Framework 编译器。首次构建前在仓库根目录运行 `npm.cmd ci`。构建脚本的 Tools 参数指向工具目录。Windows 需解压 Microsoft.Web.WebView2 1.0.2903.40 到 web，解压 NAudio 1.10.0 到 naudio（包含 lib/net35/NAudio.dll），安装包构建需要 nsis/makensis.exe。安卓需要 jdk17 下的 Corretto 17、platform/android-35 下的 Android SDK Platform 35 和 build/android-15 下的 Build Tools 35。工具目录不打入发行包。

Android 框架回归脚本为 android/test.ps1，参数同 build.ps1。先完成一次 Android 构建。工具目录下需有 android-all-9-robolectric-4913185-2.jar 和 android-all-15-robolectric-12650502.jar，robolab/deps 中需包含 Robolectric 4.14.1、JUnit 4.13.2 及传递依赖（含 AndroidX 的 AAR）。测试采用模拟框架并跳过 APK 资源加载。联网检查通过单独运行 Check 并传入歌名进行，仅抽查各平台前三个候选的音频头。

```powershell
$tools = Join-Path $HOME 'km-sdk'
if (-not (Test-Path .\node.exe)) { Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination .\node.exe }
.\node.exe node_modules\typescript\bin\tsc
.\node.exe --test --test-isolation=none "tests/**/*.test.mjs"
.\node.exe scripts/build.mjs
.\desktop\build.ps1 -Tools $tools -Pack
.\android\build.ps1 -Tools $tools
```