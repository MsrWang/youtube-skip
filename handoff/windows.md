# Windows 迭代记录

由 Windows 端维护，最新记录在前。接手前同时查看 [Mac 端回执](macos.md)。已关闭的编号保留作历史依据。

## 2026-12-26 · WIN-212-NAV · 交给 macOS

- 基线为 [v2.1.2](https://github.com/MsrWang/youtube-skip/releases/tag/v2.1.2)，合并提交 `8089f3c`，见 [PR #1](https://github.com/MsrWang/youtube-skip/pull/1)。
- 从首页进入视频时，消息地址可能仍为首页。`worker.js` 现在优先检查当前标签页地址，保留来源和原文档复核。权限及 Enter 参数不变。
- Windows Chrome 159 上实测脚本通过五种场景，共确认 7 次真实跳过。19 项模拟测试通过。未单独确认不可跳过视频广告样本。详见[版本记录](../releases/v2.1.2.md)。
- 请 Mac 端用同版脚本复核从首页进入视频、离开播放页不误触、后台标签及最小化时的 Enter 点击。在 Mac 端记录引用 `WIN-212-NAV`，列明平台、提交、真实结果和未覆盖项。全部覆盖后标记已关闭，有问题则关联修复 PR 并说明 Windows 需要复测什么。
