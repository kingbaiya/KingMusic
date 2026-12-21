# KingMusic

KingMusic 是一个个人音乐库和播放器。网页版在本机运行，Windows 桌面端共用这套服务。Android 客户端可以在可信局域网内与电脑配对。

- 管理本地歌曲、歌单、收藏和播放队列，支持手动刷新曲库。
- 显示同步歌词和逐字歌词，可在播放时切换来源。
- 搜索多个音乐平台，按需连接网易云音乐。在线播放、下载和账号功能受平台授权、地区和接口可用性影响。
- 通过临时配对同步两端曲库。配对步骤和传输范围见[使用与打包说明](docs/PACKAGING.md)。

## 下载 · v0.4.3 预发布版

| 平台 | 下载 | 使用方式 |
| --- | --- | --- |
| Windows x64 安装版 | [下载安装程序 EXE](https://github.com/kingbaiya/KingMusic/releases/download/v0.4.3/KingMusic-Setup-x64-0.4.3.exe) | 适合日常使用，按向导安装 |
| Windows x64 便携版 | [下载便携包 ZIP](https://github.com/kingbaiya/KingMusic/releases/download/v0.4.3/KingMusic-Windows-x64-0.4.3.zip) | 完整解压到可写目录，运行 `KingMusic.exe` |
| Android 8.0 及以上 | [下载 APK](https://github.com/kingbaiya/KingMusic/releases/download/v0.4.3/KingMusic-Android-0.4.3.apk) | 在手机上打开安装，已有同签名版本可直接覆盖 |
| 本机网页版 | [下载源码 ZIP](https://github.com/kingbaiya/KingMusic/archive/refs/tags/v0.4.3.zip) | 按下方说明安装依赖并启动本机服务 |

[版本说明与全部文件](https://github.com/kingbaiya/KingMusic/releases/tag/v0.4.3) · [SHA-256 校验清单](https://github.com/kingbaiya/KingMusic/releases/download/v0.4.3/SHA256SUMS-0.4.3.txt) · [所有版本](https://github.com/kingbaiya/KingMusic/releases)

本版更新了安卓界面，加入双端网易云扫码播放和登录恢复。安卓真机及真实会员账号播放尚待验证。需要稳定版本可下载 [v0.4.0 正式版](https://github.com/kingbaiya/KingMusic/releases/tag/v0.4.0)。

Windows 需要 .NET Framework 4.6.2 或更高版本及 Microsoft Edge WebView2 运行时。本版未做 Windows 代码签名。安装版与便携版各自使用独立曲库，请勿覆盖开发目录。包内不包含个人音乐、账号和数据库。

## 从源码启动网页版

建议使用 Windows x64、Node.js 24（本机验证版本为 24.24.0）和 npm。把仓库放在可写的独立目录中。服务会将仓库的同级 `Music` 文件夹作为曲库，请先确认该位置符合预期。

在仓库根目录打开 PowerShell，依次运行以下命令。

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

在浏览器打开 [KingMusic](http://127.0.0.1:17322)。点击「导入音乐」，或把歌曲和同名的 LRC 歌词放进曲库后点击「刷新曲库」。在终端按 Ctrl+C 停止服务。

首次启动会创建曲库和仓库内的 `data` 目录。源码压缩包不含个人歌曲、数据库、平台凭据或安装包。请在本机配置账号，勿将配置文件、签名密钥或个人备份提交到 Git。

如果提示端口被占用，请先检查是否已有 KingMusic 后台在运行。也可在启动前执行 `$env:KING_PORT = '17325'`，再用该端口访问本机服务。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| [src/client](src/client) | React 界面和浏览器逻辑，入口为 `main.jsx` |
| [src/server](src/server) | 本机服务、曲库、账号、音源和同步 |
| [src/shared](src/shared) | 前后端共用的播放规则、曲库逻辑与类型 |
| [public](public) | 网页静态资源与构建输出 |
| [tests](tests) | 按功能分类的回归测试与测试辅助代码 |
| [scripts](scripts) | 构建、归档和浏览器检查脚本 |
| [desktop](desktop) · [android](android) | Windows 桌面端和 Android 客户端 |
| [vendor](vendor) | 引入的第三方源码与许可 |
| [docs](docs) | [架构](docs/ARCHITECTURE.md)、[打包](docs/PACKAGING.md)和[开发计划](docs/PLAN.md) |

根目录保留 Windows 快捷命令和三个运行入口。`server.mjs` 直接启动本机服务，`start.mjs` 负责开发环境的启动和守护，`desktop-host.mjs` 供便携版桌面程序使用。

## 开发和打包

```powershell
npm.cmd run typecheck
npm.cmd test
```

修改前端源码后重新执行 `npm.cmd run build` 并刷新网页。仓库中的 Windows 快捷启动脚本和桌面打包流程还需要在根目录放置 `node.exe`。详见[构建与检查](docs/PACKAGING.md#构建与检查)和[架构说明](docs/ARCHITECTURE.md)。

## 网易云应用内播放（0.4.3 预发布版）

Windows 在「设置 → 平台账号 → 应用内播放」扫码，Android 在「设置 → 网易云音乐」扫码。手机可截图后从网易云音乐的扫一扫里选择图片。扫码时请核对授权提示，切勿分享二维码。两个设备首次分别扫码，重启时自动恢复。Windows 使用当前系统用户的 DPAPI，安卓使用 Android Keystore 保护本机登录。临时断网会保留凭据，平台授权过期后需重新扫码。点「退出播放账号」清除此设备的已保存登录。登录信息不随曲库同步。电脑原有官方工具登录独立用于歌单和推荐。

选择网易云版本时优先按歌曲 ID 请求账号有权播放的完整音频。只有试听、单独付费未购买或地区受限时，不能保证播放该版本。此功能不提供会员下载。v0.4.0 正式版不含此功能。

## 许可

项目原创代码采用 [AGPL-3.0-only](LICENSE)。第三方代码和素材各自保留原许可。本项目供个人非商业使用。Any Listen 和 Otter Music 的上游声明涉及商用限制，详见[第三方许可说明](OPEN_SOURCE.md)。请仅使用有权访问和保存的音乐、歌词及封面。
