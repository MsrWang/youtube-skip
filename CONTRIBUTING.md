# Windows 与 macOS 协作

两端共用 `main`、版本号和安装包。Windows 维护者负责 Windows 的问题复现和验收，Mac 维护者负责 macOS。谁发现问题，谁先开分支。涉及共用逻辑时，在 PR 里写明另一端最需要验证的场景。

## 在两台电脑上启用 Codex 协作

首次使用时，在干净的 `main` 上运行 `git pull --ff-only origin main`，或重新克隆仓库。确认根目录有 [AGENTS.md](AGENTS.md)，再在该仓库内启动新的 Codex 会话。Chrome 安装包只包含三个运行文件，开发和交接请使用 Git 工作区。旧版测试可以使用独立解压目录，保留主工作区中的最新协作规则。

每次开工都对照 [Windows 记录](handoff/windows.md) 与 [macOS 记录](handoff/macos.md)，结合 GitHub 上的 PR 和评论判断哪些工作尚未完成。只有已经推送的改动或已公开的 PR 记录才能被另一端获取。

## 一次改动如何流转

1. 开工前先看未合并的 PR，确认是否有人已在改同一段代码。保留已有本地改动，仅在安全且可快进时同步当前主线。
2. 从最新 `main` 建短期分支。一项改动一个分支，例如 `windows/fix-watch-navigation` 或 `macos/check-background-enter`。日常开发不改版本号。
3. 提交修复和回归测试。PR 记录复现步骤、平台、Chrome 版本、实际结果和未测项。测试报告只贴汇总，避免公开本机路径、账号和浏览记录。
4. 另一端可以直接检出同一个 PR 提交验证。若需补改，在该分支追加提交或开关联 PR。两端都改到同一处时，先合并一个 PR，后一个分支合入最新 `origin/main`，按功能解决冲突，重新验证。不要用整份旧文件覆盖对方的修改。
5. 合并后两端都更新 `main`，后续改动重新开分支。若需长期保留差异，优先把差异限制在输入事件等具体函数里，让按钮识别和安全检查继续共用。

```sh
git switch main
git pull --ff-only origin main
git switch -c macos/check-background-enter
# 修改、测试、提交后
git push -u origin HEAD
```

## 验证

在仓库根目录运行以下命令。自动检查使用 Node.js 内置模块，打包只需要 Python 3 标准库。macOS 上通常使用 `python3`，Windows 可用 `python` 或 `py -3`。

```sh
node --check skip.js
node --check worker.js
node --test tests/worker.test.cjs
node --test tests/skip.test.cjs
python3 tools/package.py
```

自动检查使用模拟的 Chrome 接口。跨端复测先核对 PR 提交及打包工具输出的 SHA-256，开发分支可能与正式版同号。真实回归需要在 Chrome 加载候选包并刷新测试页，核对直接打开视频、从首页进入、切换视频和离开播放页。涉及点击逻辑时覆盖前台、后台标签、其他应用在前、最小化和重启恢复。记录广告原时长、触发进度、正片恢复耗时和焦点。只有官方按钮收到可信点击、广告提前结束、正片进度继续增加才记为成功。遇到验证或异常提示时暂停。

## 发版与交接

- 每次选一端负责发版。在 release PR 中统一改 `manifest.json`、README 和 `releases/vX.Y.Z.md`，避免两台机器重复占用同一版本号。小修复递增补丁号，新增兼容功能递增次版本号。
- 两端按同一提交验证。若仅一端完成实测，在说明中写明另一端待验证，并列出该端上次实测的版本。另一端可以继续用已验证的包，直到回归完成。
- 合并后从最终提交重新打包，核对其与候选包的 SHA-256。将 `vX.Y.Z` 标签指向该提交，向 GitHub Release 上传 `dist/` 里的 ZIP 和同名 `.sha256`，下载后再校验一次。已发布的包不原地替换，修复另发新版本。
- Windows 用 `Get-FileHash .\dist\YouTubeSkip-X.Y.Z.zip -Algorithm SHA256`。macOS 进入 `dist` 后运行 `shasum -a 256 -c YouTubeSkip-X.Y.Z.zip.sha256`。两端只比较同一份发布安装包，GitHub 自动生成的源码归档另有内容。

v2.1.2 的 Mac 回归交接见 [WIN-212-NAV](handoff/windows.md)，处理状态以 [Mac 端回执](handoff/macos.md) 和关联 PR 为准。
