# Architecture

## 仓库拓扑判断
当前仓库按首轮源码证据判断为 **single-service**：
- 单仓库
- 单应用运行形态
- 通过 CLI / chat 两种交互方式暴露能力
- 共享同一组 `agent + domain + providers + tools + config` 组件

这意味着它更接近“本地 agent 应用”而不是“多服务系统”。

## 服务拓扑 / 主入口
### 入口 1：CLI
- 文件：`src/cli/index.ts`
- 作用：定义命令行界面与命令动作
- 主要命令：`plan`、`judge`、`confirm`、`select`、`status`、`track`、`feedback`、`logs`

### 入口 2：Chat
- 文件：`src/chat/router.ts`
- 作用：处理自然语言对话输入，内部再分流到 status / agenda / selection / confirm / trip-event / feedback / planning 等共享能力

## 共享层
### Domain 层
- 目录：`src/domain`
- 作用：定义 Intent / Plan / Lifecycle / PlanningCycle / Execution / Agenda 等 schema
- 特征：以 Zod schema 为 source of truth，供 CLI、chat、agent、provider 共用

### Agent / Service 层
- 目录：`src/agent`
- 作用：承载规划编排、执行编排、生命周期维护、agenda 聚合、存储、日志、LLM 封装等应用逻辑
- 关键点：CLI 与 chat 都通过这一层完成核心业务处理

### Provider 层
- 目录：`src/providers`
- 作用：装配地点检索、餐厅/活动数据、agenda 外部源、execution config 等外部能力
- 特征：通过接口屏蔽 mock / amap / composite 等实现差异

### Tool 层
- 目录：`src/tools`
- 作用：封装 search / availability / fit / queue / reserve / addon 等动作
- 当前状态：已确认是 planner / planning-agent / executor 的下游依赖，但尚未逐个深读

## 代表性内部分层
推荐把主链路理解为下面几层：

```text
CLI / Chat Entry
  -> input routing / command handling
  -> agent services (planning / execution / lifecycle / agenda)
  -> tools + providers
  -> domain schemas + local store/log files
```

### 规划链路
```text
input-gateway
  -> planning-orchestrator
  -> planner
  -> planning-agent + local draft building
  -> tools/providers
  -> save plans / planning review
```

### 执行链路
```text
confirm/select from CLI or chat
  -> execution-gate
  -> executor
  -> reserve/book/add-on/share actions
  -> execution summary
  -> lifecycle-service + plan-store
```

### agenda 链路
```text
agenda-service
  -> local lifecycle aggregates
  -> optional external agenda provider
  -> merged agenda snapshot
```

## 关键跨模块关系
- `src/cli/index.ts` 与 `src/chat/router.ts` 都依赖 `src/agent/*`
- `src/agent/*` 广泛依赖 `src/domain/*` 作为结构约束
- `planner` / `planning-agent` / `executor` 会调用 `src/tools/*` 和 `src/providers/*`
- `plan-store` 是 lifecycle / planning review / execution summary 的本地持久化中心
- `config/env.ts` 决定 LLM provider、venue provider、agenda provider、IP geolocation 是否启用及如何装配

## 架构红线
- 不要绕开 `src/domain` 直接在上层拼装隐式数据结构
- 不要给 CLI 与 chat 各自复制一套 planning / lifecycle / execution 实现
- 不要把本地 store 误扩展成“分布式持久层”的假设
- 不要把 README、fixture、测试中的描述直接升级为架构事实

## 未覆盖范围
- judge / prejudge / calibration / policy 的内部职责边界
- provider 具体实现差异（mock / amap / composite）的系统性说明
- tools 层调用矩阵
- 是否存在首轮未发现的 server / HTTP 入口
