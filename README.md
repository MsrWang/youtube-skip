# YouTube 自动点跳过

桌面版 Chrome 扩展 · v2.1.2 · Chrome 120 及以上

当 YouTube 网页播放器出现可用的「跳过」按钮时，扩展会尝试点击一次。支持前台播放、后台标签页和窗口最小化。没有跳过按钮的广告会正常播放，扩展不会快进或改变播放速度。

**[下载安装包](https://github.com/MsrWang/youtube-skip/releases/download/v2.1.2/YouTubeSkip-2.1.2.zip)** · [SHA-256](https://github.com/MsrWang/youtube-skip/releases/download/v2.1.2/YouTubeSkip-2.1.2.zip.sha256) · [更新说明](releases/v2.1.2.md) · [历史版本](https://github.com/MsrWang/youtube-skip/releases)

v2.1.2 修复从 YouTube 首页或推荐列表进入视频后，扩展可能没有响应的问题。Windows 和 macOS 共用一个安装包。

## 在另一台电脑上安装

1. 在新电脑下载上方的 `YouTubeSkip-2.1.2.zip`，按需核对 SHA-256。GitHub 自动生成的源码归档也包含开发文件，校验值不同。
2. 将压缩包完整解压到准备长期保留的位置，例如「文档」里的 YouTubeSkip 文件夹。
3. 打开 Chrome，在地址栏输入 `chrome://extensions/` 并按回车。
4. 打开右上角的「开发者模式」，点击「加载已解压的扩展程序」或「加载未打包的扩展程序」。
5. 选择**直接包含 `manifest.json`、`skip.js`、`worker.js` 的文件夹**。如果外面还有一层目录，请先进入内层。
6. 确认「YouTube 自动点跳过」已启用。刷新已经打开的 YouTube 页面即可。

安装后请保留文件夹及其路径。每台电脑、每个 Chrome 个人资料需要单独加载一次。无需运行额外程序。

## 如何确认生效

在 YouTube 普通视频播放页等待可跳过的广告。可将扩展固定到工具栏，悬停图标查看最近一次操作的时间、窗口状态和播放结果。只有确认广告提前退出且正片进度继续前进，扩展才会显示「已自动跳过」。

Windows Chrome 159 已用本版脚本实测前台、后台标签、后台窗口、最小化和浏览器重启后的播放。macOS 上次实测为 [v2.1.1](https://github.com/MsrWang/youtube-skip/releases/tag/v2.1.1)，v2.1.2 待回归。网页改版、标签页被冻结或调试连接被占用时，操作可能无法完成。

## 权限与隐私

- 此版本由本地文件加载，未经 Chrome 网上应用店审核。安装前请检查代码，尤其是 `worker.js`。
- `debugger` 是高权限接口。Chrome 可能短暂提示扩展正在调试浏览器。扩展仅向发起请求的 YouTube 播放页发送鼠标或键盘事件，操作后断开连接。后台通过聚焦跳过按钮并触发 Enter 完成点击。
- 扩展在本地运行，不上传观看记录，不包含统计服务。可在 `chrome://extensions/` 随时停用或移除。

## 更新

用新版本的三个文件替换原目录中的同名文件，进入 `chrome://extensions/`，在扩展卡片上点击「重新加载」，然后刷新 YouTube 页面。

两端的开发、回归和发版流程见 [Windows 与 macOS 协作](CONTRIBUTING.md)。
