# Docs README

本目录是当前仓库的首版知识库入口。首轮目标不是穷尽所有实现，而是基于源码证据把仓库建到**可找、可答、可继续补齐**。

## 当前覆盖范围
首轮已覆盖：
- 仓库拓扑判断（单服务、本地 CLI/Chat 应用）
- CLI / chat 双入口
- planning / execution / lifecycle / agenda 的主链路入口
- 核心领域模型入口（intent / itinerary / lifecycle / planning-cycle / execution / agenda）
- provider / LLM / agenda / IP geolocation 的能力入口

## 推荐阅读顺序
1. [`bootstrap-status.md`](./bootstrap-status.md) — 看当前阶段、预算、边界
2. [`bootstrap-key-conclusions.md`](./bootstrap-key-conclusions.md) — 看源码支撑的关键事实
3. [`overview.md`](./overview.md) — 看仓库用途、能力和边界
4. [`mapping/README.md`](./mapping/README.md) — 按问题找代码入口
5. [`model/README.md`](./model/README.md) — 按概念找 source of truth
6. [`architecture.md`](./architecture.md) — 看高层结构与依赖关系
7. [`workflows/README.md`](./workflows/README.md) — 看主流程入口
8. [`api/README.md`](./api/README.md) — 看 CLI / provider / 配置能力面
9. [`decisions/README.md`](./decisions/README.md) — 看已记录的设计/沉淀
10. [`changelog/README.md`](./changelog/README.md) — 看知识库变更记录

## 入口索引
- 总览：[`overview.md`](./overview.md)
- 架构：[`architecture.md`](./architecture.md)
- 模块地图：[`mapping/README.md`](./mapping/README.md)
- 模型索引：[`model/README.md`](./model/README.md)
- 流程索引：[`workflows/README.md`](./workflows/README.md)
- 能力面/API：[`api/README.md`](./api/README.md)
- 决策：[`decisions/README.md`](./decisions/README.md)
- 变更记录：[`changelog/README.md`](./changelog/README.md)
- 状态与缺口：[`bootstrap-status.md`](./bootstrap-status.md)、[`bootstrap-backlog.md`](./bootstrap-backlog.md)

## 使用原则
- 先查 `bootstrap-key-conclusions.md`，再顺着 mapping / model / workflow 深入源码。
- 关键事实以源码为准；若文档与源码冲突，应更新文档。
- 当前未覆盖部分必须在 `bootstrap-status.md` 或 `bootstrap-backlog.md` 中显式标记。

## 当前未覆盖范围
- judge / prejudge / calibration 评分细则
- `src/tools/*` 的逐个工具职责与调用图
- provider 细分实现（如 amap / composite / global fallback）的系统性对比
- 是否存在首轮未发现的隐藏 server / HTTP 入口
