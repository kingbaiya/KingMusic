# KingMusic

KingMusic 是一个个人音乐库和播放器。网页版在本机运行，Windows 桌面端共用这套服务。Android 客户端可以在可信局域网内与电脑配对。

- 管理本地歌曲、歌单、收藏和播放队列，支持手动刷新曲库。
- 显示同步歌词和逐字歌词，可在播放时切换来源。
- 搜索多个音乐平台，按需连接网易云音乐。在线播放、下载和账号功能受平台授权、地区和接口可用性影响。
- 通过临时配对同步两端曲库。配对步骤和传输范围见[使用与打包说明](PACKAGING.md)。

## 从源码启动网页版

建议使用 Windows x64、Node.js 24（本机验证版本为 24.24.0）和 npm。把仓库放在可写的独立目录中。服务会将仓库的同级 `Music` 文件夹作为曲库，请先确认该位置符合预期。

在仓库根目录打开 PowerShell，依次运行以下命令。

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

在浏览器打开 [KingMusic](http://127.0.0.1:17322)。点击「导入音乐」，或把歌曲和同名的 LRC 歌词放进曲库后点击「刷新曲库」。在终端按 Ctrl+C 停止服务。

首次启动会创建曲库和仓库内的 `data` 目录。仓库不含个人歌曲、数据库、平台凭据或安装包。请在本机配置账号，勿将配置文件、签名密钥或个人备份提交到 Git。

如果提示端口被占用，请先检查是否已有 KingMusic 后台在运行。也可在启动前执行 `$env:KING_PORT = '17325'`，再用该端口访问本机服务。

## 开发和打包

```powershell
npm.cmd run typecheck
npm.cmd test
```

修改前端源码后重新执行 `npm.cmd run build` 并刷新网页。仓库中的 Windows 快捷启动脚本和桌面打包流程还需要在根目录放置 `node.exe`。详见[构建与检查](PACKAGING.md#构建与检查)和[架构说明](ARCHITECTURE.md)。

## 许可

项目原创代码采用 [AGPL-3.0-only](LICENSE)。第三方代码和素材各自保留原许可。公开分发前请先核对[第三方声明与待核对事项](OPEN_SOURCE.md)，特别是 Any Listen 与 Otter Music 的授权范围。
