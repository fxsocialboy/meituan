# Overview

## 仓库用途
`outing-plan-exec` 是一个本地运行的短时出游规划与执行 Demo：把自然语言出游需求转成结构化 intent，再生成候选方案、支持选择与确认、推进执行状态、记录行程事件与反馈，并提供 chat 交互。

## 当前拓扑判断
- 仓库分级：`medium`
- 仓库拓扑：`single-service`
- 运行形态：单个 TypeScript 应用内包含 CLI 模式与 chat 模式

> 证据见：`docs/bootstrap-key-conclusions.md` 中 KC-01 ~ KC-04。

## 主要模块
- `src/cli`：CLI 入口、命令定义、文本/JSON 输出
- `src/chat`：对话式输入路由、会话状态维护
- `src/agent`：规划、执行、生命周期、日志、agenda、存储、判定编排
- `src/domain`：核心 schema 与类型定义，是领域模型 source of truth
- `src/providers`：地点/agenda/provider 抽象与装配
- `src/tools`：搜索、可用性、适配度、预订等工具调用
- `src/config`：环境变量与 LLM/provider 配置

## 核心能力
- 解析自然语言 outing 请求
- 在 resolved location 锚点下生成 nearby 候选方案
- 对候选方案做 planning review / judge / replan
- 选择方案并执行 mock 预订/下单/分享动作
- 跟踪 lifecycle / trip events / feedback
- 查询今天 agenda，并合并本地 outing + 外部日历源
- 在 chat 模式下支持“附近但没给地点”时的授权粗定位

## 主要边界
- 当前是**本地 Demo**，不是生产级多用户系统
- 状态持久化依赖仓库内本地 JSON/JSONL 文件
- 当前已确认的对外能力面主要是 CLI、provider 抽象、LLM client、agenda external API、IP geolocation API
- 首轮未发现仓库内 HTTP server/router/controller 入口

## 重要 TODO / NEEDS_CONFIRMATION
- `TODO`：补齐 judge / calibration / policy 细节阅读
- `TODO`：补齐 `src/tools/*` 的职责图谱
- `NEEDS_CONFIRMATION`：当前“无内建 HTTP server”结论仍需后续按需补扫确认
- `TODO`：如果后续接手 provider 相关改动，需要单独沉淀 AMap / composite / mock 的分流规则
