# Agent Note: Antigravity CLI 按终端选择路由和聚合

Status: implemented（已实施）

## Problem（问题）

第三方供应商原本按卡片启动。改写全局配置会同时改变用户自行启动的客户端，已有 Gemini CLI 路由则会读取另一应用的供应商。因此沿用卡片启动方式，复用本地 Gemini 协议转发器，为 Antigravity 分配独立入口。

## Decision（决定）

默认供应商与模式绑定到进程环境中的本地令牌。聚合标识由卡片 ID 和上游模型 ID 导出，同名卡片和同名模型仍能独立选择。内置的辅助请求保留原始模型并交给默认卡，已移除成员的旧标识会报错。恢复会话时重建同一模式的私有配置。

## Alternatives considered（考虑过的方案）

直接复用 Gemini CLI 的接管状态会将请求记在其他应用。全局接管还会改变用户自行启动的会话。

## Consequences（后果）

需要从 CCS 启动，且每张聚合成员卡须提供明确的服务端模型 ID。

回归使用隔离目录中的真实客户端、两个独立的本地 Gemini 流式端点和同一个上游模型名，并核对实际回答。操作说明见 [Antigravity 接入规范](../../../development/agy-integration-zh.md)。
