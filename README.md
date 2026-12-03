<div align="center">

<img src="src/assets/icons/logo.svg" width="96" alt="CC Switch Classic" />

# CC Switch Classic

**V3 经典界面 × V4 现代内核**

*Classic V3-style UI on the cc-switch V4 core.*

[![Classic](https://img.shields.io/badge/Classic-v1.3.3-blue)](https://github.com/yz0812/cc-switch-classic/releases)
[![内核](https://img.shields.io/badge/内核-v4.0.45-green)](https://github.com/farion1231/cc-switch)
[![License](https://img.shields.io/badge/License-MIT-lightgrey)](#license)
[![平台](https://img.shields.io/badge/平台-Windows%20x64%20%7C%20macOS%20ARM64-9cf)](#下载与更新)

[下载最新版](https://github.com/yz0812/cc-switch-classic/releases/latest) · [更新日志](https://github.com/yz0812/cc-switch-classic/releases) · [上游项目](https://github.com/farion1231/cc-switch)

</div>

---

> 当前版本：独立维护版 1.3.3，内核 4.0.45。正式包提供 Windows x64 便携版与 macOS ARM64 应用包。

## 这是什么

[CC Switch](https://github.com/farion1231/cc-switch) 是一款管理 Claude Code / Codex 等 AI 编程工具供应商配置的桌面应用。官方 **V4 版**把界面全面改版成了侧栏布局。

**CC Switch Classic** 在**完全相同的 V4 内核**之上，把界面换回 V3 的经典样式——功能不缺，手感照旧。

两套界面长什么样、有什么区别，往下看图对比，挑一个顺手的用。

## 界面对比

以下截图均为真实程序界面，两个版本使用同一份数据，方便横向对比。

### ① 供应商首页

<table>
<tr>
<th width="50%">官方原版（V4 界面）</th>
<th width="50%">Classic（本仓库）</th>
</tr>
<tr>
<td><img src="docs/screenshots/v4-home.png" alt="V4 原版首页" /></td>
<td><img src="docs/screenshots/classic-home.png" alt="Classic 首页" /></td>
</tr>
</table>

- **官方原版**：左侧应用侧栏 + 右侧详情，V4 的新布局，功能入口最多
- **Classic**：完整 V3 布局——顶部应用图标条、通栏卡片列表、`Ctrl+F` 浮动搜索

### ② 设置页

<table>
<tr>
<th width="50%">官方原版（V4 界面）</th>
<th width="50%">Classic（本仓库）</th>
</tr>
<tr>
<td><img src="docs/screenshots/v4-settings-general.png" alt="V4 原版设置" /></td>
<td><img src="docs/screenshots/classic-settings-general.png" alt="Classic 设置" /></td>
</tr>
</table>

- **官方原版**：设置项按分组卡片纵向排布，设置分类在左侧栏
- **Classic**：V3 式横向分段页签 + 分段按钮，一屏浏览

### ③ 关于页

<table>
<tr>
<th width="50%">官方原版（V4 界面）</th>
<th width="50%">Classic（本仓库）</th>
</tr>
<tr>
<td><img src="docs/screenshots/v4-settings-about.png" alt="V4 原版关于" /></td>
<td><img src="docs/screenshots/classic-settings-about.png" alt="Classic 关于" /></td>
</tr>
</table>

## 怎么选？

| 你想要 | 选它 |
|---|---|
| 原汁原味官方版，第一时间获得上游新功能 | [上游 V4 原版](https://github.com/farion1231/cc-switch/releases) |
| 和 V3 几乎一模一样的手感，内核还是新的 | ✅ **Classic（本仓库）**，[点此下载](https://github.com/yz0812/cc-switch-classic/releases/latest) |

## 下载与更新

1. 正式发布后，到 [Releases](https://github.com/yz0812/cc-switch-classic/releases/latest) 下载对应平台的产物：
   - Windows x64：`CC-Switch-Classic-v{版本}-Windows-Portable.zip`。解压后运行 `cc-switch.exe`，保留同目录的 `portable.ini`；系统需要已安装 Microsoft Edge WebView2 Runtime。
   - macOS ARM64（Apple Silicon）：`CC-Switch-Classic-v{版本}-macOS-ARM64.zip`。解压后把 App 拖入「应用程序」。包未做 Apple 签名与公证，首次启动请按住 Control 点击 App 再选「打开」；仍被拦截时可在终端执行 `xattr -cr "/Applications/CC Switch Classic.app"`。
2. 在 Actions → Release → Run workflow 可手动构建，完成后分别从 `windows-x64-portable` 与 `macos-arm64-app` artifact 下载；手动运行不会创建 Release。
3. 本维护分支只发布便携 ZIP，更新时下载新包；不提供安装器或 `latest.json` 签名更新清单。

## 与上游的关系

- **独立维护**：基于 [jzcangshu/cc-switch-classic](https://github.com/jzcangshu/cc-switch-classic)，保留自己的聚合模型 Fast 支持，并继续合并上游改动。

- **内核**：定期合并 [farion1231/cc-switch](https://github.com/farion1231/cc-switch) 的更新（已集成版本以仓库中的版本清单为准），供应商协议、会话管理等能力与上游同步
- **界面**：坚持 V3 经典样式，不随上游改版
- **反馈**：界面与 Classic 相关问题提到[本仓库 issues](https://github.com/yz0812/cc-switch-classic/issues)；内核功能问题建议先到[上游 issues](https://github.com/farion1231/cc-switch/issues) 搜索

## 开发

参与贡献先读 [贡献规范](CONTRIBUTING.md)；开发助手从 [AGENTS.md（统一入口）](AGENTS.md) 按任务阶段阅读。维护、内核同步、审查与发布流程统一收录于 [维护入口](MAINTENANCE.md)，功能资料见 [文档目录](docs/README.md)。

```bash
pnpm install
pnpm tauri dev      # 桌面应用开发模式
pnpm dev:renderer   # 仅前端（浏览器预览）
pnpm test:unit      # 前端单元测试
pnpm tauri build    # 打包
```

## License

本项目基于 [farion1231/cc-switch](https://github.com/farion1231/cc-switch)（MIT License, © Jason Young）二次开发，沿用 MIT 协议开源。感谢上游作者与社区。


## 🔗 LinuxDo 社区

<div align="center">
  <a href="https://linux.do" target="_blank">
    <img src="https://cdn3.ldstatic.com/original/4X/c/c/d/ccd8c210609d498cbeb3d5201d4c259348447562.png" alt="LinuxDo" height="60">
  </a>
  <p>
    <a href="https://linux.do" target="_blank"><strong>LinuxDo 社区</strong></a><br>
  </p>
    <p>@蕉灼の仓鼠</p>
    <p>本人长期活跃于L站;</p>
    <p>这里的人很好说话又好听;</p>
    <p>欢迎都来加入L站大家庭。 </p>

