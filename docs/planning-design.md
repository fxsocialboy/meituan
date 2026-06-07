# Outing Planning 模块设计说明

## 1. 目标、边界与设计原则

### 1.1 目标
本系统是一个本地运行的单服务 TypeScript 应用，提供 CLI 与对话式交互两种入口。Planning 模块的核心职责，是将自然语言出游需求转化为**可评审、可执行、可持续跟踪**的候选方案，并将结果纳入统一状态体系，支撑后续的 `select / confirm / status / track / feedback` 闭环。

本设计聚焦三件事：
1. **Planning 策略**：如何把自然语言需求转成稳定、可执行的候选方案；
2. **工具调用链路**：LLM、本地规则与 Provider 如何协同；
3. **异常处理机制**：输入不足、工具失败、模型输出异常时如何降级与恢复。

### 1.2 边界
- 规划对象是**短时本地出游场景**，不是通用日程助手或开放式行程生成器；
- Planning 输出不是一段推荐文案，而是包含 activity / meal / 时间结构的候选方案；
- Planning 必须依赖**resolved location**，没有地点锚点时不允许生成 nearby 方案；
- 状态持久化采用本地 JSON/JSONL 文件，不假设数据库或分布式存储存在。

### 1.3 设计原则
- **先澄清，再规划**：信息不足时先补关键字段，不在低质量输入上盲算；
- **先取数，再生成**：优先通过工具与 Provider 获取候选，再由模型组合方案；
- **稳定优先于丰富**：默认优先生成“主活动 + 主用餐”的稳定方案；
- **事实优先于模型自由度**：可用性、排队、候选 ID 等关键事实由工具约束；
- **状态一致性优先**：所有 planning 结果都要进入统一 aggregate，便于恢复和追踪。

---

## 2. 总体方案

Planning 采用“**输入门禁 → 候选生成 → 评审回路 → 结果落盘**”的闭环方案。

| 阶段 | 目标 | 核心动作 | 输出 |
|---|---|---|---|
| 输入门禁 | 判断请求是否合法、是否可规划 | scope 判断、缺失字段识别、必要时申请粗定位 | `out_of_scope` / `needs_clarification` / `ready` |
| 候选生成 | 构建可执行候选 | 搜索活动/餐厅、本地规则补强、LLM 组合方案 | 候选 `PlanCandidate` 集合 |
| 评审回路 | 提升稳定性与可执行性 | 构造预判证据、judge、必要时 replan | `approved` / `needs_replan` / `failed_after_max_rounds` |
| 结果落盘 | 进入统一状态体系 | 保存 plans、judgement、planning cycle | 可被后续生命周期复用的 request aggregate |

这种设计将 Planning 从“一次性生成”提升为“**约束驱动的闭环规划**”：先保证输入质量，再保证候选真实性，最后通过评审把风险前置暴露。

---

## 3. Planning 策略

### 3.1 主流程

### 图 1：Planning 主流程图

![Planning 主流程图](./assets/planning-flow.png)

### 3.2 输入门禁策略
输入首先进入分析模块，输出三类状态：
- `out_of_scope`：不属于短时出游规划场景，直接返回范围说明与示例；
- `needs_clarification`：缺地点、时间、时长、同行人、偏好等关键信息，进入澄清；
- `ready`：信息满足规划条件，进入正式 planning cycle。

其中，“附近/就近”但未给地点时，Chat 模式支持在用户授权后调用 **IP 粗定位**补一个临时位置锚点；若获取失败，则回退为人工补地点。这样既兼顾了交互流畅性，也保证 nearby 规划始终建立在可解释的位置基础之上。

### 3.3 候选生成策略
当输入为 `ready` 后，系统进入 planning cycle。候选生成采用**本地规则 + 工具查询 + LLM 组合**的混合策略，具体分为四步：

1. **约束提取**：从 `ParsedIntent` 中提取 location、时间窗、时长、预算、天气偏好、同行人和活动/用餐偏好；
2. **上下文补强**：叠加历史偏好、天气上下文、结构偏好等辅助信息；
3. **候选构建**：搜索活动与餐厅，形成真实候选池，并由本地规则构造基础草案；
4. **结构化生成**：由 LLM 在工具约束下组合候选，输出有限数量的结构化方案，再由本地逻辑做校验、评分、排序和去重。

默认策略是优先生成“**一个主活动 + 一个主用餐**”的稳定主链路；显式偏好（如电影、展览、KTV、先玩后吃、室内）优先于通用推荐。该策略避免了为了“看起来丰富”而引入额外脆弱步骤。

### 3.4 评审回路策略
候选生成完成后，不会直接返回，而是进入 judge 评审。评审模块结合候选结果与预判证据给出三类判定：
- `approved`
- `needs_replan`
- `failed_after_max_rounds`

若结果不满足要求，系统根据反馈做 replan，最大轮数为 **3 轮**。这样可以避免一次性生成直接输出带来的不稳定性，把风险尽量暴露在 planning 阶段，而不是执行阶段。

### 3.5 结果落盘策略
通过评审的候选方案会写入本地 store，同时记录 planning cycle 与 judgement 信息。结果落盘的意义不是存档，而是把 Planning 输出纳入统一状态模型，使后续 `select / confirm / status / track / feedback` 都以同一 request aggregate 为依据，避免上下文与状态脱节。

---

## 4. 工具调用链路设计

Planning 的工具链路不是“模型直接写方案”，而是“**工具先取数，模型后组合，本地逻辑再兜底**”。

### 图 2：工具调用链路图

![工具调用链路图](./assets/planning-tools-chain.png)

### 4.1 分层职责
工具调用可分为四层：

- **候选发现层**：通过 `search_activities`、`search_restaurants` 获取真实候选；
- **可行性校验层**：通过 `check_activity_fit`、`check_restaurant_fit`、`check_activity_availability`、`check_restaurant_availability`、`check_queue` 验证约束与风险；
- **生成决策层**：由 LLM 基于真实候选和用户 intent 组合出结构化方案；
- **本地控制层**：对模型输出做 schema 校验、目标映射、评分、排序、去重与风险控制。

### 4.2 链路价值
这条链路的价值在于把“事实采集”和“方案组合”解耦：
- 候选、可用性、排队等事实来自工具与 Provider；
- 模型负责在受限事实空间内进行组合与取舍；
- 本地逻辑负责最后一道一致性与可执行性控制。

因此，系统能够显著降低模型虚构场馆、餐厅、可用性或 targetId 的风险，并保留本地规则对结果质量的最终控制权。

---

## 5. 异常处理机制

Planning 模块采用“**输入异常先澄清、依赖异常可降级、结果异常可终止、状态异常可恢复**”的机制。

### 5.1 输入异常：先澄清，不盲算
- 空输入、非出游请求：直接提示或返回示例；
- 缺少地点/时间/时长/人数：进入 clarification；
- “附近”但无地点锚点：请求用户授权粗定位；失败则要求手工补地点。

其中，**resolved location 是硬前置条件**。没有地点锚点时，系统不会继续生成 nearby 方案，避免输出不可解释结果。

### 5.2 依赖异常：优先降级
对于 Provider、agenda API、IP geolocation、LLM 等外部依赖，系统采用降级优先策略：
- agenda 外部源失败时，仍返回本地 outing agenda；
- IP geolocation 失败时，退回人工补地点；
- LLM 通过统一抽象层分流至 Anthropic/OpenAI，并保留统一错误归一与重试逻辑；
- Provider 查询失败时，优先过滤候选或返回缺省结果，而不是让整条规划链路直接崩溃。

该策略保证系统在外部依赖不稳定时仍保留“可继续交互”的能力。

### 5.3 结果异常：显式校验与终止
模型输出与候选结果均需经过显式校验：
- 模型返回非法 JSON 或不符合 schema：进入修复/校验流程；
- 候选缺少 activity 或 meal 主步骤：视为无效；
- targetId 无法映射到真实候选：过滤；
- 多轮 replan 后仍失败：返回 `failed_after_max_rounds`，并提示用户调整需求。

设计上宁可“返回失败或继续澄清”，也不输出伪可执行方案。

### 5.4 状态异常：统一 aggregate 恢复
Planning、确认、执行、事件、反馈均回写同一个 `RequestLifecycleAggregate`。因此即使某次规划或执行失败，系统仍能保留上下文、当前候选和历史状态，支持后续查询、恢复和再次规划。这使异常不再等同于“会话作废”，而是变成“可被继续处理的中间状态”。

---

## 6. 设计收益与结论

本 Planning 设计的核心收益是：
- **质量可控**：通过输入门禁和评审回路，把低质量输入和高风险候选前置处理；
- **结果可信**：通过工具约束与本地校验，降低模型虚构风险；
- **执行可衔接**：候选方案天然服务于后续 select / confirm / lifecycle 流转；
- **异常可恢复**：失败不会直接丢失上下文，而是进入可继续处理的状态。

因此，Planning 模块不仅承担“推荐”职责，更是整个出游执行闭环的入口与稳定器。

---

## 实现依据
- `src/agent/input-gateway.ts:228`
- `src/agent/planning-orchestrator.ts:146`
- `src/agent/planner.ts:1498`
- `src/agent/planning-agent.ts:27`
- `src/chat/router.ts:850`
- `src/agent/ip-geolocation-service.ts:21`
- `src/agent/llm-client.ts:426`
- `src/agent/plan-store.ts:19`
