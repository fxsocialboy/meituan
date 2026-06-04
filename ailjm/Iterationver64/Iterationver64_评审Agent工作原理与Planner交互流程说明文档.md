# Iterationver64 评审Agent工作原理与Planner交互流程说明文档

更新时间：`2026-06-04`

## 1. 文档目的

这份文档说明当前项目里评审Agent是怎么工作的，以及它和计划Agent之间是如何交互的。

重点回答四个问题：

1. 评审Agent当前的职责是什么。
2. 它不是独立规划器，那它到底评什么。
3. 它和计划Agent之间如何形成 `计划 -> 评审 -> 再计划` 闭环。
4. 这套多智能体协同在代码里是如何落地的。

## 2. 先说结论

当前项目里的“评审Agent”不是另一个会自己搜点、自己排时间轴、自己输出最终行程的 planner。

它的定位是：

1. 不负责生成方案。
2. 不负责执行方案。
3. 专门负责对 planner 产出的候选方案做结构化审查。
4. 在必要时给 planner 返回修订意见，触发下一轮重规划。

所以现在的协作模式本质上是：

1. `Planner Agent` 负责出候选方案。
2. `PreJudge` 负责先把一些可结构化验证的证据算出来。
3. `Judge Agent` 负责基于方案内容和证据做 LLM 评审。
4. `Judgement Policy` 负责把 judge 的评分结果转成统一决策。
5. `Planning Orchestrator` 负责循环控制，决定是通过、重规划，还是达到轮次上限后失败。

这已经是一个明确的多智能体协同闭环，但它不是并行群聊式的“多个 agent 同时说话”，而是编排式、流水线式协同。

## 3. 整体角色分工

### 3.1 Planner Agent 的职责

Planner Agent 的核心职责在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 和 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)：

1. 调用活动和餐厅搜索工具。
2. 让 LLM 从候选里生成最多两条草案。
3. 将草案规范化成结构化 plan steps。
4. 计算时间轴、转场、执行提醒、适配分等 planner 侧信息。
5. 输出 `PlanCandidate[]`。

它是“产方案”的 agent。

### 3.2 PreJudge 的职责

PreJudge 在 [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts)。

它不是 LLM agent，而是规则化证据层。职责是：

1. 在 judge 之前，先计算一批可直接程序判定的证据。
2. 把这些证据结构化，减少 judge 完全靠自然语言理解。
3. 提前暴露一些硬约束或风险信号。

它相当于 judge 的“证据准备层”。

### 3.3 Judge Agent 的职责

Judge Agent 在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)。

它的职责是：

1. 读取用户原始输入、解析后的 intent、plan candidate、pre-judge evidence。
2. 对每个 plan 做结构化打分和问题归因。
3. 输出 pass / revise / reject 类判断。
4. 如果不通过，给 planner 一组可执行的反馈。

它是“评方案”的 agent。

### 3.4 Planning Orchestrator 的职责

编排器在 [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)。

它不直接规划，也不直接评审，它负责：

1. 驱动一轮 planner。
2. 驱动 prejudge。
3. 驱动 judge。
4. 根据 judge 结果决定是否重规划。
5. 控制最大轮次，当前是 `3` 轮。
6. 保存 planning review 结果。

它是整个多智能体闭环的总控。

## 4. 当前完整调用链路

当前主链路可以概括为：

`用户输入 -> intent 解析 -> Planner 产出候选方案 -> PreJudge 产出证据 -> Judge 评分评审 -> Policy 归一化决策 -> Orchestrator 决定 approve / replan / fail -> 保存结果 -> CLI/Chat 展示`

如果展开成更细的步骤，实际流程是：

1. 用户输入自然语言需求。
2. 系统先完成意图解析，得到 `ParsedIntent`。
3. 编排器 `runPlanningCycle(...)` 启动第 1 轮规划。
4. 编排器调用 `generatePlans(...)` 让 planner 出候选方案。
5. planner 内部调用 `runPlanningAgent(...)`，必要时用工具搜索活动、餐厅、可用性。
6. planner 输出最多两条 `PlanCandidate`。
7. 编排器调用 `buildPreJudgeEvidenceBatch(...)` 为每条方案构建证据。
8. 编排器调用 `judgePlans(...)`，让 judge 对每条方案逐一评审。
9. judge 先对每条 plan 调 `judgeSinglePlan(...)`。
10. judge 返回结构化 judgement。
11. `applyJudgementPolicy(...)` 把分数和问题统一映射成 `pass / revise / reject`。
12. 编排器根据所有 judgement 结果决定：
    - 有合格方案则 `approved`
    - 没有合格方案但还能再试则 `needs_replan`
    - 超过最大轮次则 `failed_after_max_rounds`
13. 如果需要重规划，把 judge 的 `plannerFeedback` 回传给 planner，进入下一轮。
14. 如果通过或失败到上限，则保存 planning review 和记分结果。

## 5. Planner 和 Judge 是怎么交互的

这是当前多智能体协同里最核心的部分。

### 5.1 第一轮：Planner 先独立出方案

在 [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts) 中，第一轮会先调用：

`generatePlans(intent, { feedback, currentRound })`

第一轮时 `feedback` 为空，所以 planner 按正常逻辑出方案。

### 5.2 Judge 不直接改方案，而是给反馈

Judge Agent 的 prompt 里明确限定：

1. 它评审，不重写方案。
2. 它返回结构化评分。
3. 它输出 `plannerFeedback`。

这个 `plannerFeedback` 的结构定义在 [plan-judgement.ts](G:\mtluo\MTHackson\runonwindows\src\domain\plan-judgement.ts)，包含：

1. `summary`
2. `instructions`
3. `keep`
4. `change`
5. `avoid`

这意味着 judge 和 planner 的交互协议不是“直接改 plan JSON”，而是“给 planner 一组改进指令”。

### 5.3 Planner 在下一轮读取 Judge 反馈

在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 中，`buildReplanPromptBlock(...)` 会把 judge 的反馈拼进下一轮 planner prompt。

当前 replan block 里会明确写入：

1. 当前是第几轮
2. 这是重规划轮次
3. 哪些部分要保留
4. 哪些部分要修改
5. 哪些错误要避免
6. judge 给出的修正指令

也就是说：

1. Judge 不动 planner 的代码输出。
2. Judge 通过 `plannerFeedback` 影响下一轮 planner 的思考。
3. Planner 在下一轮根据反馈重新搜索、重新选点、重新出草案。

这就是当前 `计划 -> 评审 -> 再计划` 的具体实现。

## 6. PreJudge 到底给 Judge 提供了什么证据

PreJudge 当前不是泛泛而谈，而是给 judge 提供了一批明确字段。

在 [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts) 里，当前主要证据包括：

1. `hardConstraintViolations`
2. `missingCoreSteps`
3. `activityAvailable`
4. `restaurantAvailable`
5. `queueRiskLevel`
6. `transferRiskLevel`
7. `durationFit`
8. `distanceFit`
9. `childFit`
10. `dietaryFit`
11. `socialFit`
12. `fallbackCoverage`

这些字段的意义分别是：

1. 是否缺少核心步骤，比如没有 activity 或 meal。
2. 活动和餐厅当前是否可用。
3. 排队风险高不高。
4. 转场风险高不高。
5. 总时长和用户时间窗是否匹配。
6. 距离是否超出约束。
7. 儿童适配是否合理。
8. 饮食适配是否合理。
9. 人群社交适配是否合理。
10. 方案有没有备选兜底。

Judge 不是裸评，而是在读 plan 的同时，显式读取这些 evidence。

## 7. Judge 是怎么打分和做决策的

### 7.1 Judge 评审维度

Judge 当前强制输出 8 个维度，定义在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)：

1. `constraint_satisfaction`
2. `executability`
3. `personalization`
4. `time_pacing`
5. `distance_efficiency`
6. `plan_integrity`
7. `robustness`
8. `communication_quality`

Judge prompt 明确要求：

1. 不能漏维度。
2. 不能发明额外维度。
3. 必须输出 JSON。

### 7.2 Judge 输出什么

对每条 plan，judge 会输出：

1. `decision`
2. `totalScore`
3. `scoreBand`
4. `confidence`
5. `dimensionScores`
6. `blockingIssues`
7. `warnings`
8. `strengths`
9. `plannerFeedback`
10. `shouldRetryPlanning`

所以 judge 的输出既有“评分”，也有“原因”，还有“怎么改”。

### 7.3 Policy 如何把 judge 结果归一化

Judge 本身是 LLM 输出，为了避免完全依赖模型自由判断，系统又加了一层规则策略，在 [plan-judgement-policy.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-policy.ts)。

当前默认策略是：

1. 总分 `>= 80` 才能 pass
2. 总分 `>= 60` 但 `< 80`，判定 revise
3. 总分 `< 60`，判定 reject
4. 如果存在 blocking issue，直接 reject
5. 如果关键维度低于阈值，也直接 reject

其中关键维度当前是：

1. `constraint_satisfaction >= 70`
2. `executability >= 70`

这说明最终决策并不是“judge 说过就过”，而是：

1. judge 先打原始分
2. policy 再应用统一门槛
3. 最终得出规范化 decision

## 8. 编排器如何控制重规划

在 [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts) 中，当前最大规划轮次是：

`MAX_PLANNING_ROUNDS = 3`

每一轮的行为是：

1. planner 生成候选
2. prejudge 生成证据
3. judge 输出 judgement
4. orchestrator 判断状态

状态分三类：

1. `approved`
2. `needs_replan`
3. `failed_after_max_rounds`

判定规则是：

1. 如果 judge 最终决策是 `approved`，本轮直接结束。
2. 如果 judge 要求 `replan` 且当前轮次还没到上限，就进入下一轮。
3. 如果已经到上限还没有合格方案，就失败结束。

所以当前多智能体不是无限循环，而是带上限、可收敛的闭环。

## 9. 当前“多智能体协同”为什么在聊天时不一定很明显

这是你之前真实测试时已经感受到的问题。

原因在于当前协作方式是“后台编排式协同”，不是“前台对话式协同”。

也就是说：

1. 用户看到的通常还是一个统一输出界面。
2. 不会在 chat 里显式看到 planner 说一句、judge 再说一句。
3. judge 和 planner 的协同主要体现在日志、review 结果、replan 痕迹和最终方案变化上。

因此它虽然已经是多智能体链路，但用户体感不会像“两个机器人在屏幕上轮流说话”那样明显。

## 10. 当前评审Agent的真实价值

当前评审Agent最核心的价值，不是“替 planner 再做一次规划”，而是：

1. 给 planner 额外加一道独立质量门。
2. 把可执行性、约束满足、时序合理性等问题集中暴露出来。
3. 当第一轮 planner 结果不稳时，驱动可控重规划。
4. 让系统不再是“一次生成，直接交付”，而是变成“生成后复核，再决定是否放行”。

从工程角度看，这比单智能体直接产出后交付更稳。

## 11. 当前链路的局限

虽然现在已经形成了完整闭环，但也有明显局限：

1. Planner 的候选结构空间本身仍然偏窄，主要还是一个活动加一顿饭。
2. Judge 只能在这个窄结构空间里审，无法凭空创造更丰富的 itinerary 结构。
3. PreJudge 的证据层目前更偏执行和约束校验，对“计划内容好不好”还不够强。
4. 当前用户界面对多智能体协作过程的可见性还不高。

所以现在的多智能体更像“质量控制闭环”，还不是“高自由度联合规划网络”。

## 12. 总结

当前评审Agent的工作原理可以概括成一句话：

它不是替 planner 出方案，而是站在 planner 之后，对 planner 的候选方案做结构化审查，并在必要时把修正意见回流给 planner，驱动下一轮再计划。

当前 planner 和 judge 的交互协议也很明确：

1. planner 负责产方案
2. prejudge 负责产证据
3. judge 负责评审和反馈
4. orchestrator 负责决定是否再来一轮

所以现在项目里的多智能体协同，本质上已经成立，而且是有明确代码落点和闭环逻辑的。
