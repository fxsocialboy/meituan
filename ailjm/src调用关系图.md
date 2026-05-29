# `src` 调用关系图

这份文档的目标是把 `src` 里的目录和关键模块串成一张调用关系图，帮助你从“结构视角”理解系统。

---

## 1. 先给结论

这个项目确实是一个 **Agent 风格项目**，但它不是基于成熟 Agent 框架搭出来的，而是：

- 用 `TypeScript` 自己组织业务流程
- 用 `@anthropic-ai/sdk` 直接调 LLM
- 用 `commander` 做 CLI
- 用 `zod` 做 schema 校验

也就是说，它是一个 **手写编排的 Agent 系统**，不是 LangChain / AutoGen / CrewAI / Mastra 这类框架项目。

---

## 2. 总体调用图

```text
用户输入
  -> cli/index.ts
     -> chat/router.ts           (聊天模式)
     -> tools/parse-intent.ts    (plan 命令)
     -> agent/executor.ts        (confirm 命令)
     -> agent/lifecycle-service.ts
     -> agent/log-viewer.ts

tools/parse-intent.ts
  -> agent/llm-client.ts
  -> agent/history-query.ts
  -> agent/preference-engine.ts
  -> agent/agenda-service.ts
  -> providers/index.ts
  -> domain/*

agent/planner.ts
  -> agent/planning-agent.ts
  -> agent/history-query.ts
  -> agent/preference-engine.ts
  -> providers/index.ts
  -> tools/check-availability.ts
  -> tools/check-fit.ts
  -> tools/check-queue.ts
  -> agent/plan-store.ts
  -> domain/*

agent/planning-agent.ts
  -> agent/llm-client.ts
  -> tools/search-activities.ts
  -> tools/search-restaurants.ts
  -> tools/check-fit.ts
  -> tools/check-availability.ts
  -> tools/check-queue.ts
  -> providers/index.ts
  -> domain/*

agent/executor.ts
  -> agent/lifecycle-service.ts
  -> agent/plan-store.ts
  -> providers/index.ts
  -> tools/reserve.ts
  -> tools/book-activity.ts
  -> tools/order-addon.ts
  -> tools/build-execution-action.ts
  -> domain/*

agent/lifecycle-service.ts
  -> agent/plan-store.ts
  -> agent/preference-engine.ts
  -> agent/logger.ts
  -> domain/*

agent/agenda-service.ts
  -> providers/agenda-provider.ts
  -> agent/plan-store.ts
  -> domain/agenda.ts
  -> domain/lifecycle.ts

providers/*
  -> lib/http.ts
  -> lib/geo.ts
  -> lib/fixtures.ts
  -> domain/*
```

---

## 3. 目录级调用关系

### `cli` 调谁

`src/cli` 是命令行入口层。

它主要调用：

- `chat`
- `agent`
- `tools`
- `domain`

关系图：

```text
cli
  -> chat        聊天模式入口
  -> tools       直接调用 parse-intent
  -> agent       调 planner / executor / lifecycle / logs
  -> presenters  把结果转成人类可读文本
```

### `chat` 调谁

`src/chat` 是对话路由层。

它主要调用：

- `agent`
- `tools`
- `cli/presenters`

关系图：

```text
chat
  -> tools/parse-intent
  -> agent/planner
  -> agent/executor
  -> agent/lifecycle-service
  -> agent/agenda-service
  -> agent/ip-geolocation-service
  -> cli/presenters
```

### `agent` 调谁

`src/agent` 是业务编排核心层。

它主要调用：

- `tools`
- `providers`
- `domain`
- `lib`

关系图：

```text
agent
  -> tools       执行搜索、检查、预订等动作
  -> providers   获取地点/活动/餐厅/availability 数据
  -> domain      做结构约束
  -> lib         用通用工具函数
```

### `tools` 调谁

`src/tools` 是原子工具层。

它主要调用：

- `providers`
- `domain`

关系图：

```text
tools
  -> providers   真正拿数据或执行 mock 动作
  -> domain      保证输入输出结构正确
```

### `providers` 调谁

`src/providers` 是数据源适配层。

它主要调用：

- `lib`
- `domain`
- `config`

关系图：

```text
providers
  -> config      读取 provider 配置
  -> lib/http    发 HTTP 请求
  -> lib/geo     做地理计算
  -> lib/fixtures 读取本地静态数据
  -> domain      转换成系统内部对象
```

### `domain` 是什么角色

`src/domain` 基本不主动调用别的目录，它更像“底层约束层”。

关系图：

```text
cli/chat/agent/tools/providers
  -> domain
```

也就是说，`domain` 更多是被依赖，而不是主动发起调用。

### `lib` 是什么角色

`src/lib` 是底层工具库，通常被：

- `providers`
- `agent`
- `tools`

调用。

### `config` 是什么角色

`src/config` 是配置入口，通常被：

- `agent/llm-client.ts`
- `providers/*`
- `agent/agenda-service.ts`
- `agent/ip-geolocation-service.ts`

调用。

### `demo` 是什么角色

`src/demo` 是单独的演示壳。

它会调用：

- `agent/executor.ts`
- `agent/plan-store.ts`
- `agent/lifecycle-service.ts`
- `cli/presenters.ts`

目的是快速展示完整链路，而不是承载真实业务主流程。

---

## 4. 规划链路调用图

这是你最应该先理解的一条链。

```text
用户输入自然语言
  -> cli/index.ts 的 plan 命令
  -> tools/parse-intent.ts
     -> agent/llm-client.ts
     -> providers/index.ts.resolveLocation()
     -> agent/history-query.ts
     -> agent/preference-engine.ts
     -> agent/agenda-service.ts
     -> domain/intent.ts

  -> agent/planner.ts.generatePlans()
     -> agent/history-query.ts
     -> agent/preference-engine.ts
     -> agent/planning-agent.ts.runPlanningAgent()
        -> agent/llm-client.ts
        -> tools/search-activities.ts
           -> providers/index.ts.listActivities()
        -> tools/search-restaurants.ts
           -> providers/index.ts.listRestaurants()
        -> tools/check-fit.ts
        -> tools/check-availability.ts
        -> tools/check-queue.ts
     -> planner 内部做 normalize / evaluate / score
     -> agent/plan-store.ts.savePlans()
     -> cli/presenters.ts.formatPlanPresentation()
```

一句话解释：

**plan 链路 = parse intent -> LLM 规划 + 工具检索 -> 本地规则增强 -> 存储 -> 展示**

---

## 5. 执行链路调用图

这是 confirm 后会走的链路。

```text
用户确认方案
  -> cli/index.ts 的 confirm 命令
  -> agent/executor.ts.confirmPlan(planId)
     -> agent/lifecycle-service.ts.selectPlan()
     -> agent/lifecycle-service.ts.markPlanConfirmed()
     -> agent/lifecycle-service.ts.markBookingInProgress()
     -> agent/plan-store.ts.getStoredPlan()
     -> providers/index.ts.getRestaurantAvailability()
     -> providers/index.ts.getActivity()
     -> tools/reserve.ts
     -> tools/book-activity.ts
     -> tools/order-addon.ts
     -> tools/build-execution-action.ts
     -> agent/plan-store.ts.saveExecution()
     -> agent/lifecycle-service.ts.finalizeExecution()
     -> cli/presenters.ts.formatExecutionPresentation()
```

一句话解释：

**confirm 链路 = 读取已选方案 -> 执行 mock 动作 -> 汇总结果 -> 更新状态 -> 展示**

---

## 6. 状态链路调用图

这条链路解释为什么系统是“有状态”的。

```text
select / confirm / track / feedback / status
  -> cli/index.ts 或 chat/router.ts
  -> agent/lifecycle-service.ts
     -> agent/plan-store.ts
     -> agent/logger.ts
     -> agent/preference-engine.ts (feedback 时)
     -> domain/lifecycle.ts
```

细分：

### 选方案

```text
select
  -> lifecycle-service.selectPlan()
  -> plan-store.updateLifecycleByPlanId()
```

### 记录事件

```text
track
  -> lifecycle-service.trackTripEvent()
  -> plan-store.appendTripEvent()
  -> update lifecycleState
```

### 记录反馈

```text
feedback
  -> lifecycle-service.recordFeedback()
  -> plan-store.saveFeedback()
  -> preference-engine.buildPreferenceSummary()
  -> plan-store.savePreferenceSnapshot()
```

---

## 7. 聊天模式调用图

聊天模式和命令模式共用大量底层能力，只是入口不同。

```text
用户直接输入一句话
  -> chat/router.ts.handleChatTurn()
     -> session.ts 管理当前会话状态
     -> tools/parse-intent.ts
     -> agent/planner.ts
     -> agent/executor.ts
     -> agent/lifecycle-service.ts
     -> agent/agenda-service.ts
     -> agent/ip-geolocation-service.ts
     -> cli/presenters.ts
```

一句话解释：

**chat 只是换了一种输入方式，底层还是同一套 planner / executor / lifecycle 系统。**

---

## 8. 日志链路调用图

```text
cli / chat / planner / provider / lifecycle / agenda
  -> agent/logger.ts.logEvent()
  -> 本地 jsonl 日志

用户查看 logs
  -> cli/index.ts 的 logs 命令
  -> agent/log-viewer.ts.buildLogReport()
  -> 输出过滤后的日志报告
```

这也是为什么这个项目比较适合比赛展示：  
它不只是给结果，还能展示过程。

---

## 9. 这个项目用了什么框架

### 用到的主要技术

- `TypeScript`
- `Node.js`
- `@anthropic-ai/sdk`
- `commander`
- `zod`
- `vitest`

### 它没有用到的典型 Agent 框架

从当前代码看，没有看到这些框架的使用痕迹：

- LangChain
- LangGraph
- AutoGen
- CrewAI
- Mastra
- LlamaIndex
- Semantic Kernel

### 所以更准确的描述是

这是一个：

**基于 TypeScript 手工编排的 Agent 项目**

而不是：

**建立在通用 Agent 框架之上的项目**

---

## 10. 为什么它看起来像 Agent 项目

因为它具有 Agent 项目的几个典型特征：

- 有自然语言输入
- 有意图理解
- 有工具调用
- 有规划阶段
- 有执行阶段
- 有状态管理
- 有日志和反馈闭环

它本质上是在自己实现一套轻量级 Agent Runtime，只不过没有借助现成框架。

---

## 11. 一句话总结

这个项目的本质结构是：

```text
cli/chat 负责接输入
agent 负责编排流程
tools 负责原子动作
providers 负责数据来源
domain 负责结构约束
plan-store/lifecycle/logger 负责状态与可观测性
```

如果你继续读代码，最值得先沿着这三条线追：

1. `plan` 链
2. `confirm` 链
3. `status/feedback/track` 状态链

