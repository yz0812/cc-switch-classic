# 上游 v4.0.45 功能同步记录（经典版）

- 同步日期：2026-11-30
- 经典版基线：`4a1cf37f`（v1.2.0，分支 `feat/agy-session-routing`）
- 上游起点：`efbec38f`（v4.0.29）
- 上游目标：`be8dddcd`（v4.0.45）
- 同步原则：只同步功能；页面保持经典版现有页面与风格。仅在经典版完全没有该功能时，才沿用上游实现与文案。

## 一、裁决口径

1. **功能优先**：内核、配置、路由、会话、技能、额度、供应商预设等能力按上游对齐。
2. **页面不改版**：不引入上游新版设置页、供应商卡片、预设选择器等 UI 重构；沿用经典版结构。
3. **测试随经典版改**：断言经典版真实 DOM/文案，不为了通过测试而改经典版 UI。
4. **经典版专属能力保留**：
   - Antigravity 自定义模型；
   - 按终端路由与聚合；
   - 网关私有目录 `@route-<hash>` / `@stack-<hash>`；
   - 经典版 Antigravity 页面与密钥逻辑；
   - Fast 档默认保留；
   - Codex 聚合隐藏别名 `ccs-<key>/<model>`；
   - 仅 4 种语言：zh、zh-TW、en、ja；
   - 品牌 “CC Switch Classic”，README 只保留 `README.md`。

## 二、同步内容概览

### 1. 供应商与预设

- 各应用预设跟随上游 v4.0.45 补齐：Claude Desktop、Claude Code、Codex、OpenCode、Pi、Grok Build 等。
- 重点新增/对齐的预设包括 TokenPlus、TeamoRouter、PPIO、ClaudeCN、ClinePass、OpenCode Go 等。
- `src/config/piProviderPresets.ts` 补回两个上游条目：
  - `TokenPlus`（聚合商，四个模型，`cc-switch-tokenplus`）；
  - `OpenCode Go`（`cc-switch-open-code-go`，含 GLM 5.3 / Kimi K3.1 Pro / DeepSeek V4.1 Flash 等，思考档位沿用 `openCodeGoGlm52` 与 `deepseekV4`）。
- WorkBuddy 预设由 Pi 预设派生，补齐后其表单预设列表与上游一致。

### 2. 会话与终端路由

- 同步上游会话管理、内容搜索、终端类型识别等修复。
- 保留经典版按终端路由/聚合与网关私有目录规则，不采用上游的目录命名方式。

### 3. 技能（Skills）

- 同步上游技能发现、仓库源、安装/卸载与冲突判定逻辑。
- 保留经典版 Skills 页面结构与中文文案。

### 4. 额度与用量

- 同步上游额度行、明细展开、刷新反馈、用量趋势图等修复。
- 经典版额度刷新按钮补齐 `aria-busy` / `aria-disabled` / `disabled`，与上游可访问性行为一致。

### 5. 设置与目录

- 同步上游设置项、Copilot 开关、目录配置等能力。
- 修复经典版 `useSettingsForm.ts` 的 `DIRECTORY_KEYS`，补上 `dshConfigDir`、`zcodeConfigDir`，否则修改 dsh/zcode 目录后保存按钮不激活。

### 6. 后端（Rust）

- 同步 Codex 配置、鉴权守卫、模型目录、路由哈希等修复。
- 经典版专属的 Antigravity/Fast/聚合逻辑保持不变。

## 三、按经典版页面调整的测试

| 测试 | 调整原因 |
| --- | --- |
| `tests/components/SettingsDialog.test.tsx` | 经典版没有 IpDiagnostics 区块，代理设置位于 `RoutingSection` 内；删除上游专有的 “places IP diagnostics under Network…” 用例。 |
| 同上 | 经典版目录行是 `div[id^="app-config-"]`，Copilot 是尾部 `SettingsBlock`；选择器改为匹配任意 `[id^="app-config-"]`。 |
| `tests/integration/SettingsDialog.test.tsx` | 不改测试；通过补 `DIRECTORY_KEYS` 修复 dsh 草稿保存按钮禁用问题。 |
| `tests/components/UsageTrendChart.test.ts` | 经典版未知 locale 经 `supportedLocalesOf` 过滤后固定退回 `en-US`；期望值改用 `en-US` 计算并更新注释。 |
| `tests/components/UnifiedSkillsPanel.test.tsx` | 恢复经典版基线 mock：`useDiscoverableSkills` 返回非空、`useSkillRepos` 返回非空，避免页面自动切到 skills.sh。 |
| `tests/components/ProviderCardLayout.test.tsx` | 恢复经典版网址按钮的 `gap-2` / `text-sm` / 颜色分支，不采纳上游 v7 样式类。 |
| `tests/components/WorkBuddyProviderForm.test.tsx` | 经典版预设区默认折叠，补充 `openPresets()` 展开；补齐 Pi 预设中的 TokenPlus / OpenCode Go 后，`OpenCode Go` 模型跳过占用用例通过。 |

## 四、保留的经典版实现（未向上游改版）

- 设置页分区结构与 `RoutingSection` 内嵌 `GlobalProxySettings`；
- `ProviderCard` 网址按钮样式；
- 预设区默认折叠交互；
- Skills 页面来源切换与展示；
- Antigravity 页面、密钥与自定义模型入口；
- 按终端路由/聚合及私有目录命名；
- 仅 4 种语言资源与品牌文案。

## 五、验证结果

| 项目 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 通过，无输出 |
| `npx vitest run` | 368 个测试文件、4771 个用例全部通过 |
| `cargo test --lib codex_config::tests` | 103 个用例全部通过 |
| `pnpm run build:renderer` | 通过（补回 Radix 依赖后） |
| `pnpm install --frozen-lockfile` | 通过，锁文件一致 |

## 六、发布记录

- 已提交到 `main`，并以 `v1.3.0` 标签触发 GitHub Release（Windows x64 便携包）。
- 首次 CI 构建失败：上游在 v4.0.45 删除了 `@radix-ui/react-accordion`、`@radix-ui/react-scroll-area`、`@radix-ui/react-tabs` 依赖，但经典版仍在 `src/components/ui/*` 中使用，导致本地 `node_modules` 残留、CI 冻结安装后无法解析。已在 `package.json` 补回这三个依赖并更新锁文件，`pnpm run build:renderer` 与 `pnpm install --frozen-lockfile` 均通过。
