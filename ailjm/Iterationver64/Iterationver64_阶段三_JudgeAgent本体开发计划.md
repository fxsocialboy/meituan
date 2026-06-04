# Iterationver64 阶段三 Judge Agent 本体开发计划

更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出阶段三的详细开发计划。

阶段三对应的需求目标是：

**实现独立的 Judge Agent 本体，使系统能够基于阶段二的结构化 evidence 对候选计划输出结构化 judgement。**

本开发计划只服务于阶段三，不提前实现：

1. Planner-Judge-Replan 自动闭环
2. Execution Gate
3. CLI / Chat 正式接入
4. judgement 落盘与完整日志扩展

---

## 2. 阶段三开发范围

本阶段建议把改动控制在以下范围内：

### 2.1 新增文件

1. `src/agent/plan-judge.ts`
2. 视需要新增 `tests/unit/plan-judge.test.ts`

### 2.2 允许读取和复用的现有文件

1. `src/agent/llm-client.ts`
2. `src/agent/plan-judgement-policy.ts`
3. `src/agent/plan-prejudge.ts`
4. `src/domain/plan-judgement.ts`
5. `src/domain/plan-prejudge.ts`
6. `src/domain/intent.ts`
7. `src/domain/itinerary.ts`
8. `src/agent/logger.ts`

### 2.3 尽量不改的文件

1. `src/agent/planner.ts`
2. `src/chat/router.ts`
3. `src/cli/index.ts`
4. `src/agent/executor.ts`

阶段三优先做独立能力，不提前接业务主链路。

---

## 3. 阶段三开发目标拆解

建议拆成五个小步骤执行：

1. 步骤一：定义 Judge 输入输出结构
2. 步骤二：设计 Judge Prompt 与输出约束
3. 步骤三：实现单计划 judgement 生成
4. 步骤四：实现多候选汇总与 finalDecision 选择
5. 步骤五：补齐单元测试

这样拆分的原因是：

1. 先稳定输入输出边界
2. 先跑通单计划评审，再做多候选比较
3. 先做 Judge 本体，再考虑编排闭环

---

## 4. 步骤一：定义 Judge 输入输出结构

## 4.1 目标

先把 `Judge Agent` 的运行时接口定清楚，避免后面一边写逻辑一边补类型。

## 4.2 必须定义的内容

### A. `JudgeInput`

建议至少包含：

1. `rawUserInput`
2. `normalizedUserInputs`
3. `intent`
4. `plans`
5. `planningEvidence`
6. `externalContext`
7. `maxRounds`
8. `currentRound`

其中 `planningEvidence` 必须与 plan 一一对应，确保 Judge 对应关系明确。

### B. `JudgeOutput`

建议至少包含：

1. `planJudgements`
2. `finalDecision`
3. `approvedPlanId`
4. `bestPlanId`
5. `feedbackForPlanner`

### C. 聚合输出约束

JudgeOutput 必须能覆盖以下场景：

1. 至少有一个 `pass`
2. 全部 `revise`
3. 全部 `reject`
4. 有 best effort 但无 approved

## 4.3 开发要求

1. 类型定义优先贴近技术方案
2. 命名和阶段一领域模型保持一致
3. 输入结构必须适合后续 orchestrator 直接复用

## 4.4 完成标志

1. `plan-judge.ts` 对外接口清晰
2. 输入输出边界稳定

---

## 5. 步骤二：设计 Judge Prompt 与输出约束

## 5.1 目标

让 Judge 的角色、输入材料和输出格式稳定下来，避免后续 LLM 输出漂移。

## 5.2 Prompt 必须包含的内容

### A. 角色定义

必须明确：

1. 你是计划评审智能体
2. 你不负责生成计划
3. 你不负责改写计划正文
4. 你只负责审查计划是否满足需求、是否可执行、是否值得进入执行阶段

### B. 评判维度

必须写清：

1. 8 个一级维度
2. 对应关注点
3. 不能省略维度

### C. 证据使用要求

必须明确：

1. 必须结合 intent、plan、prejudge evidence、planner rationale
2. 不得只根据标题和文案打分
3. 信息不足时必须保守处理

### D. 输出约束

必须明确：

1. 只输出结构化 JSON
2. 不输出 markdown
3. 不输出自由发挥的正文说明
4. 输出必须能被 `PlanJudgement` schema 消费

## 5.3 开发要求

1. Prompt 要和阶段一 schema 对齐
2. Prompt 不应把最终 policy 决策逻辑全部让给 LLM
3. Prompt 要强调 `PlannerFeedback` 的结构化输出

## 5.4 完成标志

1. 存在独立的 Judge system prompt
2. Judge 的输出目标结构被明确约束

---

## 6. 步骤三：实现单计划 judgement 生成

## 6.1 目标

先让 Judge 对单个 plan 生成稳定的 `PlanJudgement`。

## 6.2 必做内容

### A. 单计划输入组装

将以下内容喂给 Judge：

1. 原始请求
2. 规范化补充输入
3. intent
4. 单个 plan
5. 对应 evidence
6. planner 附带的 rationale / notes / fallback / risk

### B. 解析 Judge 输出

Judge 的原始 LLM 输出必须被：

1. 提取 JSON
2. 通过 `planJudgementSchema` 校验

### C. 保守错误处理

如果 Judge 输出格式错误或不符合 schema：

1. 不能静默吞掉
2. 需要走修复或明确失败路径

阶段三里如果为了收敛先做最小版本，也至少要：

1. 报错清晰
2. 测试中可复现

## 6.3 开发要求

1. 单计划 judgement 逻辑独立成纯入口
2. 不在这一层混入多计划比较逻辑
3. 允许后续增加 repair path，但阶段三最小版先保证结构化成功率

## 6.4 完成标志

1. Judge 能对单计划产出合法 `PlanJudgement`
2. 输出包含完整 `PlannerFeedback`

---

## 7. 步骤四：实现多候选汇总与 finalDecision 选择

## 7.1 目标

在单计划 judgement 跑通后，支持一次输入多个候选计划，并给出整体 JudgeOutput。

## 7.2 必做内容

### A. 多计划逐个评审

必须：

1. 对每个 plan 分别产出 judgement
2. 不允许多个 plan 共享一份模糊 judgement

### B. 结合 Policy 进行统一裁决

Judge 本体可以先产出 raw judgement，再由本地 policy 统一收口。

必须支持：

1. 至少一个 plan 通过 -> `finalDecision = approved`
2. 全部不通过但可再试 -> `finalDecision = replan`
3. 当前轮已无法继续 -> `finalDecision = failed`

### C. 选出 `approvedPlanId` 与 `bestPlanId`

规则建议对齐技术方案：

1. 有 pass plan 时，选总分最高者为 `approvedPlanId`
2. 无 pass plan 时，选最佳候选为 `bestPlanId`

### D. 汇总 `feedbackForPlanner`

如果没有 plan 通过，必须输出可以喂给 Planner 的聚合反馈。

可实现方式：

1. 直接选最佳候选 judgement 中的 plannerFeedback
2. 或做轻量聚合

阶段三最小实现建议优先选第 1 种，避免过早复杂化。

## 7.3 开发要求

1. 多候选逻辑建立在单候选稳定之后
2. `approvedPlanId` 和 `bestPlanId` 语义必须分清
3. 最终输出必须适合阶段四 orchestrator 直接调用

## 7.4 完成标志

1. Judge 一次能评审多个候选
2. 能稳定输出 `finalDecision`
3. 能稳定输出 `approvedPlanId / bestPlanId / feedbackForPlanner`

---

## 8. 步骤五：补齐单元测试

## 8.1 目标

在阶段三就把 Judge Agent 的结构化行为和多候选选择逻辑测住，避免阶段四接闭环时排查困难。

## 8.2 必须覆盖的测试点

### A. 单计划 judgement

至少覆盖：

1. Judge 输出合法 `PlanJudgement`
2. 输出包含 8 个维度
3. 输出包含 `PlannerFeedback`

### B. 输出校验失败

至少覆盖：

1. LLM 输出非法结构时抛错或进入修复路径

### C. 多候选选择

至少覆盖：

1. 有 pass plan -> 选出 approvedPlanId
2. 全部 revise/reject -> 输出 bestPlanId
3. 无通过时 -> `finalDecision = replan` 或 `failed`

### D. Policy 协作

至少覆盖：

1. Judge judgement 被 policy 统一消费后形成稳定结果
2. blocking issue 不会被误判成 pass

## 8.3 测试文件建议

建议新增：

1. `tests/unit/plan-judge.test.ts`

测试中应 mock：

1. `callLlm`
2. 必要时 mock policy 或直接走真实 policy

---

## 9. 阶段三开发顺序建议

建议严格按以下顺序推进：

1. 先定义 JudgeInput / JudgeOutput
2. 再写 Judge Prompt
3. 再写单计划 judgement
4. 再写多候选汇总逻辑
5. 最后补测试

不建议的顺序：

1. 先写多候选比较
2. 最后才定单计划 judgement schema 流程

原因是：

Judge 本体最关键的是先保证“每一份 judgement 都合法、稳定、可 parse”。

---

## 10. 风险点与控制

## 10.1 风险一：Judge 变成第二个 planner

控制方式：

1. Prompt 明确禁止改写计划正文
2. 输出结构只允许 judgement，不允许重写 plan
3. `PlannerFeedback` 只给建议，不直接替代 plan

## 10.2 风险二：Judge 输出漂移

控制方式：

1. 严格 schema 校验
2. 只允许 JSON 输出
3. 必要时预留 repair path

## 10.3 风险三：Judge 与 Policy 职责混淆

控制方式：

1. Judge 负责原始评判
2. Policy 负责制度化收口
3. 测试中显式验证两层分工

## 10.4 风险四：阶段三过早侵入主链路

控制方式：

1. 先保持 Judge 独立可运行
2. 不在阶段三改 planner 主路径
3. 等阶段四再正式接 orchestrator

---

## 11. 阶段三交付标准

阶段三交付完成后，应当满足以下标准：

1. 新增独立的 `src/agent/plan-judge.ts`
2. 新增 `tests/unit/plan-judge.test.ts`
3. Judge 可对单个或多个候选计划生成合法 `PlanJudgement`
4. Judge 可输出 `JudgeOutput`
5. 阶段三不破坏现有主链路行为

---

## 12. 阶段三完成后的状态

阶段三完成后，系统会处于这样一个状态：

1. 评判结构有了
2. 证据层有了
3. Judge 角色也有了
4. 还差最后一步把 Planner 和 Judge 串成自动闭环

也就是说，阶段三完成后的系统已经具备：

**独立评判一个或多个计划的能力，但还没有正式接到“再计划循环”中。**

---

## 13. 一句话结论

阶段三的开发重点是把 Judge 角色真正做出来，并让它基于阶段二 evidence 输出结构化 judgement 和 PlannerFeedback；这样阶段四就只剩“怎么把两个智能体串起来”的问题。 
