# Agent Note: 增加 macOS ARM64 发布产物

Status: implemented（已实施）

## Problem（问题）

独立维护版此前只发布 Windows x64 便携 ZIP（见 [Windows 便携包决策](2026-11-17-windows-portable-release.md)）。维护者现在要求同一次发布同时提供可在 Apple Silicon 上运行的 macOS 包，并继续由 GitHub Actions 构建，不引入本地签名材料。

## Decision（决定）

在 `release.yml` 增加 `macos-26`（Apple Silicon；`macos-14` 已停止提供，`macos-15` 的 arm64 队列实测连续两次在 15 分钟后被取消）作业，显式使用 `aarch64-apple-darwin` 目标构建 `.app` bundle。为避开 Tauri updater 的签名私钥要求，构建时用 `--config` 关闭 `bundle.createUpdaterArtifacts`；随后以 ad-hoc 签名（`codesign --sign -`）和 `ditto` 打包为 `CC-Switch-Classic-v{Classic版本}-macOS-ARM64.zip`。

2026-12-02 实际发版时，GitHub 发生 hosted macOS runner 容量事件（[actions/runner#4833](https://github.com/actions/runner/issues/4833)）：`macos-26` 作业同样在排队约 15 分钟后被取消，且没有分配 runner。Windows 产物不受影响；对失败的 macOS 作业重试，第 4 次成功分配到 runner 并完成构建。发布时按此方式重试，不要重建 Windows 产物。

发布作业依赖 Windows 与 macOS 两个构建作业，校验两个 ZIP 都存在后一次性上传，Release 正文分别说明两个平台的下载与启动方式。手动触发仍只上传 Actions artifact，不创建 Release。

仍不生成 `.dmg`、安装器、`.sig` 或 `latest.json`；macOS 包未做 Apple 开发者签名与公证，首次启动需用户手动放行。版本、摘要与标签规则沿用原有 Classic 版本口径。

## Alternatives considered（考虑过的方案）

- 只提供 `.dmg`：需要额外的打包与签名路径，未获得签名材料，改用 `.app` ZIP。
- 复用 `createUpdaterArtifacts: true`：会要求 Tauri 签名私钥，当前仓库没有，构建会失败。
- 在 Windows 作业里交叉编译 macOS：不可行，未采用。

## Consequences（收益与代价）

Apple Silicon 用户获得可直接拖入「应用程序」的包，但包未签名、未公证，首次启动需要手动允许；Intel Mac 不在本次发布范围。

## Testing（验证）

工作流改动以 YAML 解析、版本常量守卫、更新摘要检查与维护文档检查验证。真实 macOS 构建与启动由 GitHub Actions 的 `macos-14` 作业和发布产物检查证明；本地未构建 macOS 包，不以夹具测试代替真实构建结论。
