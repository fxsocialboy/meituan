# `src` 逐文件阅读顺序与导读

这份文档的目标不是罗列所有文件，而是帮你 **高效读源码**。

核心原则：

- 先读“程序怎么跑起来”
- 再读“主业务链路”
- 再读“数据结构”
- 最后读“底层工具和外围能力”

你不需要第一遍就把所有文件读完。  
第一遍的目标是：**建立脑图，知道每个模块在链路里的位置。**

---

## 1. 推荐总顺序

如果你要按顺序读，建议按下面这条路线走：

### 第一层：入口和交互

1. `src/cli/index.ts`
2. `src/chat/router.ts`
3. `src/chat/session.ts`
4. `src/cli/presenters.ts`

### 第二层：主业务链路

5. `src/tools/parse-intent.ts`
6. `src/agent/planner.ts`
7. `src/agent/planning-agent.ts`
8. `src/agent/executor.ts`
9. `src/agent/lifecycle-service.ts`
10. `src/agent/plan-store.ts`

### 第三层：数据模型

11. `src/domain/intent.ts`
12. `src/domain/group-profile.ts`
13. `src/domain/itinerary.ts`
14. `src/domain/execution.ts`
15. `src/domain/lifecycle.ts`
16. `src/domain/agenda.ts`
17. `src/domain/planning-agent.ts`

### 第四层：provider 和工具层

18. `src/providers/types.ts`
19. `src/providers/index.ts`
20. `src/providers/mock-provider.ts`
21. `src/providers/mock-data.ts`
22. `src/providers/composite-provider.ts`
23. `src/providers/amap-provider.ts`
24. `src/providers/global-fallback-provider.ts`
25. `src/providers/agenda-provider.ts`

26. `src/tools/search-activities.ts`
27. `src/tools/search-restaurants.ts`
28. `src/tools/check-fit.ts`
29. `src/tools/check-availability.ts`
30. `src/tools/check-queue.ts`
31. `src/tools/reserve.ts`
32. `src/tools/book-activity.ts`
33. `src/tools/order-addon.ts`
34. `src/tools/build-execution-action.ts`

### 第五层：辅助能力

35. `src/agent/preference-engine.ts`
36. `src/agent/history-query.ts`
37. `src/agent/share-message.ts`
38. `src/agent/agenda-service.ts`
39. `src/agent/ip-geolocation-service.ts`
40. `src/agent/llm-client.ts`
41. `src/agent/logger.ts`
42. `src/agent/log-viewer.ts`

### 第六层：基础库和 demo

43. `src/lib/geo.ts`
44. `src/lib/http.ts`
45. `src/lib/ranking.ts`
46. `src/lib/fixtures.ts`
47. `src/demo/scenarios.ts`
48. `src/demo/run-demo.ts`

---

## 2. 第一轮重点阅读文件

如果你今天时间不多，先只读这 10 个：

1. `src/cli/index.ts`
2. `src/chat/router.ts`
3. `src/tools/parse-intent.ts`
4. `src/agent/planner.ts`
5. `src/agent/planning-agent.ts`
6. `src/agent/executor.ts`
7. `src/agent/lifecycle-service.ts`
8. `src/agent/plan-store.ts`
9. `src/domain/intent.ts`
10. `src/domain/itinerary.ts`

只要这 10 个看明白，你就已经能跟上 70% 以上的主逻辑。

---

## 3. 逐文件导读

下面按推荐顺序，逐个说明“为什么看它”和“看什么”。

---

## 4. 第一层：入口和交互

### 1. `src/cli/index.ts`

**为什么先看**

这是整个程序的统一入口。

**你要看什么**

- 程序有哪些命令
- CLI 和聊天模式怎么分流
- 每个命令最终调用哪个核心函数

**重点关注**

- `runChatMode()`
- `plan / confirm / select / status / track / feedback / logs`
- 每个 command 对应调用了哪个 agent/service

**读完你应该知道**

- 用户从命令行进来后，整个系统是怎么被驱动的

---

### 2. `src/chat/router.ts`

**为什么第二个看**

它是“聊天模式的大脑”。

**你要看什么**

- 自然语言控制语句怎么识别
- 用户输入是如何被路由成：帮助、退出、选方案、确认、记事件、记反馈、新需求

**重点关注**

- `handleChatTurn()`
- `isStatusCommand()`
- `isAgendaCommand()`
- `parseSelectionOrdinal()`
- `isConfirmCommand()`
- `parseTripEvent()`
- 粗定位授权逻辑

**读完你应该知道**

- 终端对话模式本质上不是大模型自由聊天，而是规则路由 + 业务调用

---

### 3. `src/chat/session.ts`

**为什么接着看**

你需要知道聊天模式里“当前进行到哪一步”是怎么保存的。

**你要看什么**

- session 中保存哪些状态
- mode 如何变化
- 什么时候设置 `activeRequestId` / `activePlanId`

**重点关注**

- `ChatSessionState`
- `deriveMode()`
- `setPresentedPlans()`
- `setActivePlan()`
- `markConfirmed()`
- `markInTrip()`
- `resetChatSession()`

**读完你应该知道**

- 聊天模式不是无状态的，它有一个简化状态机

---

### 4. `src/cli/presenters.ts`

**为什么现在看**

前面你已经知道系统怎么跑，这里看“结果怎么展示给用户”。

**你要看什么**

- plan/status/execution/agenda 最终是怎么格式化输出的
- 哪些字段被认为对用户最重要

**重点关注**

- `formatPlanPresentation()`
- `formatExecutionPresentation()`
- `formatLifecyclePresentation()`
- `formatAgendaPresentation()`

**读完你应该知道**

- 这个项目对“展示层”的设计取舍是什么

---

## 5. 第二层：主业务链路

### 5. `src/tools/parse-intent.ts`

**为什么非常关键**

这是“自然语言 -> 结构化意图”的入口，是整个系统的第一步核心处理。

**你要看什么**

- LLM 是怎么被用于意图抽取的
- 校验失败后如何 repair
- 缺失字段怎么自动补齐
- 什么情况下要追问用户

**重点关注**

- `parseIntent()`
- `resolveMissingFields()`
- `buildResolutionContext()`
- `resolveLocationField()`
- `inferStartTimeFromAgenda()`
- `inferDurationFromHistory()`

**读完你应该知道**

- 这个项目不是简单抽关键词，而是在做“意图理解 + 信息补全 + 澄清控制”

---

### 6. `src/agent/planner.ts`

**为什么关键**

这是“生成方案”的总控文件。

**你要看什么**

- 方案生成主流程
- LLM 草案如何被工程化增强
- 如何计算转场、buffer、风险、分数

**重点关注**

- `generatePlans()`
- `evaluateDraftPlan()`
- `normalizeSteps()`
- `collectOperationalSignals()`
- `buildFitSummary()`
- `buildFallbackStrategySummary()`

**读完你应该知道**

- 方案不是 LLM 一步直接吐出来就用，而是经过大量本地规则加工

---

### 7. `src/agent/planning-agent.ts`

**为什么看它**

这里是真正的 “LLM + tool calling” 规划代理。

**你要看什么**

- 给 LLM 的 system prompt 是什么
- 暴露给 LLM 的 tools 有哪些
- tool use 是怎么被回调执行的
- 输出 JSON 怎么校验

**重点关注**

- `planningSystemPrompt`
- `planningTools`
- `runPlanningAgent()`
- `handleToolUse()`
- `repairPlanningResult()`

**读完你应该知道**

- 模型在规划中负责什么，本地代码在规划中负责什么

---

### 8. `src/agent/executor.ts`

**为什么关键**

这是“确认方案后自动执行”的总控文件。

**你要看什么**

- confirm 后会做哪些动作
- 动作的成功/失败如何汇总成 execution summary
- 为什么最后可能是 `ready_to_go` 或 `needs_attention`

**重点关注**

- `confirmPlan()`
- `runProviderAction()`
- `summarizeExecution()`
- `buildReceiptSummary()`
- `buildOutcomeMessage()`
- `buildNextSteps()`

**读完你应该知道**

- 项目如何把多个执行动作合并成一个“可出发 / 仍需处理”的结论

---

### 9. `src/agent/lifecycle-service.ts`

**为什么关键**

这是 request 生命周期状态机。

**你要看什么**

- 每个阶段状态如何变化
- select / confirm / track / feedback 分别会把 lifecycle 改成什么

**重点关注**

- `selectPlan()`
- `markPlanConfirmed()`
- `markBookingInProgress()`
- `finalizeExecution()`
- `trackTripEvent()`
- `recordFeedback()`

**读完你应该知道**

- 项目状态流转逻辑在哪儿，不在 CLI，也不在 presenter

---

### 10. `src/agent/plan-store.ts`

**为什么关键**

这是本地持久化中心。

**你要看什么**

- 数据写到哪里
- request / plan / conversation 如何保存
- 生命周期、反馈、事件如何落盘

**重点关注**

- `readStore()` / `writeStore()`
- `savePlans()`
- `saveExecution()`
- `appendTripEvent()`
- `saveFeedback()`
- `setCurrentConversation()`

**读完你应该知道**

- 为什么这个项目的 CLI 命令能跨多次调用维持上下文

---

## 6. 第三层：数据模型

### 11. `src/domain/intent.ts`

**看什么**

- `ParsedIntent` 长什么样
- location、clarification、budget、weather 等核心字段有哪些

**重点**

- `parsedIntentSchema`
- `resolvedLocationSchema`
- `userRequestSchema`

---

### 12. `src/domain/group-profile.ts`

**看什么**

- group type、成人数、儿童数、child ages、dietary/social notes 的结构

**意义**

- 理解后续 family / friends / couple / mixed_group 是怎么被表达的

---

### 13. `src/domain/itinerary.ts`

**看什么**

- plan step、activity、restaurant、plan candidate 的结构

**重点**

- `planStepSchema`
- `activityOptionSchema`
- `restaurantOptionSchema`
- `planCandidateSchema`

---

### 14. `src/domain/execution.ts`

**看什么**

- 一个 execution action 怎么表示
- 整个 execution summary 怎么表示

**重点**

- `executionActionSchema`
- `executionSummarySchema`

---

### 15. `src/domain/lifecycle.ts`

**看什么**

- request 生命周期有哪些状态
- event / feedback / preference snapshot 的结构

**重点**

- `lifecycleStateSchema`
- `tripEventSchema`
- `tripFeedbackSchema`
- `requestLifecycleAggregateSchema`

---

### 16. `src/domain/agenda.ts`

**看什么**

- agenda item、agenda snapshot、planning context 的结构

**意义**

- 理解“我今天有什么安排”这类功能的数据模型

---

### 17. `src/domain/planning-agent.ts`

**看什么**

- LLM 规划输出的 schema
- 意图抽取模型输出的 schema

**意义**

- 理解 parser 和 planner 为什么能做严格校验

---

## 7. 第四层：Provider 和工具层

### 18. `src/providers/types.ts`

**为什么先看**

这是所有 provider 的统一接口。

**看什么**

- provider 需要实现哪些方法
- activity / restaurant / location query 的输入格式

---

### 19. `src/providers/index.ts`

**看什么**

- 当前实际用哪个 provider
- provider 调用日志是怎么统一包起来的

---

### 20. `src/providers/mock-provider.ts`

**看什么**

- mock 数据是怎么被过滤和返回的
- group type、budget、weather、children age、queue tolerance 等如何影响筛选

**意义**

- 这是最适合先读懂的数据源实现

---

### 21. `src/providers/mock-data.ts`

**看什么**

- mock 活动、餐厅、availability、execution config 的具体数据

**意义**

- 当你不理解 demo 为什么给出某个结果时，回头看这里最快

---

### 22. `src/providers/composite-provider.ts`

**看什么**

- AMap 和 global fallback 是怎么组合的
- 如何根据地点判断走哪个 provider

---

### 23. `src/providers/amap-provider.ts`

**看什么**

- 高德 geocode 和 POI 搜索怎么接入
- POI 怎么转成内部 activity / restaurant 模型

**意义**

- 这是项目从 mock 迈向真实数据的关键方向

---

### 24. `src/providers/global-fallback-provider.ts`

**看什么**

- 中国地区之外的兜底数据能力是怎么做的

**意义**

- 优先级可以低于 mock/amap

---

### 25. `src/providers/agenda-provider.ts`

**看什么**

- agenda 的本地/外部 provider 适配逻辑

---

### 26. `src/tools/search-activities.ts`

**看什么**

- search activity 时封装了哪些 query 字段

---

### 27. `src/tools/search-restaurants.ts`

**看什么**

- search restaurant 时如何把 intent 转成 provider 查询参数

---

### 28. `src/tools/check-fit.ts`

**看什么**

- 活动/餐厅适不适合当前请求，是怎么判断的

**意义**

- 这是 planner 评分逻辑的重要依据之一

---

### 29. `src/tools/check-availability.ts`

**看什么**

- availability 如何从 provider 获取

---

### 30. `src/tools/check-queue.ts`

**看什么**

- queueRequired、queueMinutes 怎么转成可解释的排队结论

---

### 31. `src/tools/reserve.ts`

**看什么**

- 餐厅预订动作怎么被包装成 execution action

---

### 32. `src/tools/book-activity.ts`

**看什么**

- 活动预订动作怎么被包装成 execution action

---

### 33. `src/tools/order-addon.ts`

**看什么**

- cake / flowers / balloons / gift 下单如何做

---

### 34. `src/tools/build-execution-action.ts`

**看什么**

- execution action 的统一构造逻辑

**意义**

- 这是执行层的标准化小工具

---

## 8. 第五层：辅助能力

### 35. `src/agent/preference-engine.ts`

**看什么**

- 怎么从历史反馈构建 preference summary
- 偏好如何影响新请求

---

### 36. `src/agent/history-query.ts`

**看什么**

- 历史 request 是怎么筛选的
- “相关历史”和“最近历史”怎么定义

---

### 37. `src/agent/share-message.ts`

**看什么**

- 分享文案是怎么拼出来的

---

### 38. `src/agent/agenda-service.ts`

**看什么**

- 本地 outing 和外部 agenda 如何合并
- 今日安排如何构造

---

### 39. `src/agent/ip-geolocation-service.ts`

**看什么**

- 授权后如何通过公网 IP 获取粗定位

**意义**

- 对“附近/就近”类请求很关键

---

### 40. `src/agent/llm-client.ts`

**看什么**

- LLM 请求是怎么统一发起的
- 模型和配置从哪里来

---

### 41. `src/agent/logger.ts`

**看什么**

- 日志结构是什么
- 日志写到哪里

---

### 42. `src/agent/log-viewer.ts`

**看什么**

- logs 命令如何读取、过滤、聚合日志

---

## 9. 第六层：基础库和 demo

### 43. `src/lib/geo.ts`

**看什么**

- 距离计算
- 坐标解析
- 交通时间估算

**意义**

- planner 和 provider 都依赖它

---

### 44. `src/lib/http.ts`

**看什么**

- HTTP 请求封装
- timeout、query、headers 的处理

---

### 45. `src/lib/ranking.ts`

**看什么**

- 排序/评分辅助逻辑

---

### 46. `src/lib/fixtures.ts`

**看什么**

- fixture 数据是怎么读取的

---

### 47. `src/demo/scenarios.ts`

**看什么**

- family / friends demo 的固定输入和固定方案是什么

**意义**

- 非常适合你快速理解“一个完整 plan 长什么样”

---

### 48. `src/demo/run-demo.ts`

**看什么**

- demo 是怎么串起来跑的

**意义**

- 这是一个很好的全链路缩略版

---

## 10. 你实际阅读时怎么操作最快

建议你在 IDEA 里这样读：

### 第一步

先打开：

- `src/cli/index.ts`

然后用跳转定义一路追：

- `generatePlans`
- `confirmPlan`
- `handleChatTurn`
- `parseIntent`

### 第二步

对每个核心函数只回答 3 个问题：

1. 输入是什么
2. 输出是什么
3. 它调用了谁

### 第三步

如果某个文件看不懂，立刻回头看它对应的 domain schema。

例如：

- 看不懂 `ParsedIntent`，回 `src/domain/intent.ts`
- 看不懂 `PlanCandidate`，回 `src/domain/itinerary.ts`
- 看不懂 `ExecutionSummary`，回 `src/domain/execution.ts`

---

## 11. 最后给你的阅读策略

第一遍不要追求“全部看懂”。

你只要先搞清楚下面这条主链路就够了：

```text
CLI / Chat 输入
-> parseIntent
-> generatePlans
-> runPlanningAgent
-> savePlans
-> select / confirm
-> executor
-> lifecycle-service
-> plan-store
```

当这条链路在你脑子里通了，再去看 provider、agenda、history、preference，你会轻松很多。

