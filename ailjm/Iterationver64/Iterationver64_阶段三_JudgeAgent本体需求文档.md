# Iterationver64 阶段三 Judge Agent 本体需求文档

更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于详细定义 `Iterationver64` 中阶段三的需求边界。

阶段三不是把 `Planner -> Judge -> Replan` 完整闭环接到主链路，也不是执行前 gate，更不是展示层改造。阶段三只完成多智能体协同体系中的第三层核心能力：

**Judge Agent 本体**

本文档重点回答以下问题：

1. 阶段三到底要新增什么能力
2. Judge Agent 与阶段一、阶段二、阶段四分别是什么关系
3. Judge Agent 的输入必须包含什么
4. Judge Agent 的输出必须满足什么结构和语义
5. 阶段三明确不做什么

本文档必须完全服从以下已有文档，不新增额外产品需求：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. `ailjm/Iterationver64/Iterationver64_阶段一_评判域模型与裁决策略需求文档.md`
5. `ailjm/Iterationver64/Iterationver64_阶段一_评判域模型与裁决策略开发计划.md`
6. `ailjm/Iterationver64/Iterationver64_阶段二_PreJudge证据层需求文档.md`
7. `ailjm/Iterationver64/Iterationver64_阶段二_PreJudge证据层开发计划.md`

---

## 2. 阶段三定位

阶段一已经完成了：

1. `PlanJudgement` 领域模型
2. `PlanningCycle` 领域模型
3. 本地 `Policy` 裁决规则

阶段二已经完成了：

1. `PreJudgeEvidence` 结构
2. 计划证据抽取层

因此阶段三的定位非常明确：

**让系统第一次真正拥有一个独立的“评判智能体角色”。**

这里的 Judge Agent 不是：

1. 不是 planner 的附属评分函数
2. 不是 planner.ts 里的局部后处理逻辑
3. 不是 policy 的别名

Judge Agent 的真实定位是：

**独立于 Planner 的、基于上下文与结构化证据进行多维质量评审的智能体。**

它的职责是：

1. 阅读计划候选
2. 阅读结构化证据
3. 进行多维质量判断
4. 输出结构化 judgement
5. 给 Planner 提供结构化修正反馈

---

## 3. 阶段三核心目标

## 3.1 主目标

实现独立的 `Judge Agent` 主入口，使系统具备对多个候选计划逐个评审、生成结构化 judgement、并输出 PlannerFeedback 的能力。

## 3.2 次目标

1. 让“多智能体协同”第一次具备真实角色分工
2. 把评判职责从 planner 中正式分离
3. 把自然语言理解、证据理解和结果结构化输出汇总到独立角色中
4. 为阶段四的 replan loop 提供可直接复用的评判输出

---

## 4. Judge Agent 的产品角色

Judge Agent 是：

1. 计划质量审查者
2. 多维评分执行者
3. Planner 反馈生成者
4. 候选计划比较者

Judge Agent 不是：

1. 不是新 planner
2. 不是执行者
3. 不是最终主流程编排者
4. 不是直接决定是否执行副作用 function call 的模块

因此它必须遵守一个非常重要的边界：

**Judge Agent 只负责审计划，不负责重写计划，也不负责执行计划。**

---

## 5. 阶段三必须解决的问题

如果没有 Judge Agent，本项目虽然已经有：

1. planner
2. 阶段一 policy
3. 阶段二 evidence

但还没有一个真正的智能角色来完成这些工作：

1. 基于上下文与证据做综合判断
2. 对每个候选计划逐个输出多维评分
3. 输出结构化 strengths / warnings / blocking issues
4. 输出面向下一轮规划的结构化反馈

仅靠阶段一和阶段二，系统仍然只能做“规则层准备”，还没有“评判角色本身”。

因此阶段三必须把这个角色正式补上。

---

## 6. 阶段三需求拆解

## 6.1 需求 A：存在独立的 Judge Agent 主入口

系统必须新增独立的 `Judge Agent` 主入口，而不能把评判逻辑继续分散在：

1. planner 内部
2. chat router 内部
3. CLI 输出层内部

建议形式是：

1. `src/agent/plan-judge.ts`
2. 对外提供 `judgePlans(input)` 一类统一入口

### 该需求的本质

这是多智能体结构里“第二个智能体角色”的正式落地。

---

## 6.2 需求 B：Judge 必须基于证据评审

Judge Agent 不能只看 planner 输出的自然语言说明和计划标题，必须同时读取：

1. 原始用户输入
2. 补充输入 / revision 输入
3. ParsedIntent
4. 候选计划本身
5. Pre-Judge evidence
6. planner 自带的 rationale / notes / risk / fallback 信息

如果缺少这些信息，Judge 不能假装知道，必须保守处理。

### 该需求的本质

这是确保 Judge 不是“只会读文案打分”的伪评审器。

---

## 6.3 需求 C：Judge 必须逐个评审多个候选计划

当前 planner 可能返回 1~2 条候选计划。

Judge Agent 必须支持：

1. 对每个候选 plan 逐个生成 judgement
2. 对多个 judgement 做比较
3. 在都可接受时选出最佳候选
4. 在都不够好时提供 best effort 和回传反馈基础

### 该需求的本质

Judge 不只是“给一条计划打标签”，而是候选集合中的独立评审者。

---

## 6.4 需求 D：Judge 输出必须是结构化 judgement

Judge 输出必须严格符合阶段一已经定义好的 `PlanJudgement` 结构，而不能输出自由文本评论。

至少必须包含：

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

### 该需求的本质

这是为了让 Judge 的结果可以直接被：

1. Policy 消费
2. Orchestrator 消费
3. Logger 记录
4. 测试断言

---

## 6.5 需求 E：Judge 必须覆盖 8 个一级维度

Judge 在评分时必须覆盖需求文档中已经锁定的 8 个一级维度：

1. `constraint_satisfaction`
2. `executability`
3. `personalization`
4. `time_pacing`
5. `distance_efficiency`
6. `plan_integrity`
7. `robustness`
8. `communication_quality`

Judge 可以依赖阶段二 evidence 和上下文来给出每一维的理由，但不能省略维度，也不能随意自创维度。

### 该需求的本质

这是保证 Judge 输出和既有评判体系完全一致。

---

## 6.6 需求 F：Judge 必须输出 PlannerFeedback

Judge Agent 的输出不只服务于“评分”，还必须服务于下一轮再规划。

因此 Judge 必须稳定输出 `PlannerFeedback`，至少包含：

1. `summary`
2. `instructions`
3. `keep`
4. `change`
5. `avoid`

其中：

1. `keep` 表示当前计划中应保留的好部分
2. `change` 表示需要优先调整的部分
3. `avoid` 表示下一轮不得再犯的错误

### 该需求的本质

这是阶段四能否顺利做“计划 -> 评审 -> 再计划”的关键前提。

---

## 6.7 需求 G：Judge 必须允许 unknown，而不是编造

Judge 在输入信息不足时，不允许伪造强结论。

例如：

1. 某个环境条件缺失
2. 某个上下文信号没有提供
3. 某个证据层字段本身就是 unknown

此时 Judge 必须：

1. 保守处理
2. 在理由、warning 或 confidence 中体现不确定性

### 该需求的本质

这是为了避免 Judge “看起来很聪明”，但实际上在胡编。

---

## 6.8 需求 H：Judge 输出和最终决策要分层

Judge Agent 必须输出 judgement，但它本身不应该承担系统的最终制度化裁决职责。

也就是说：

1. Judge 负责给出结构化 raw judgement
2. 本地 Policy 负责把 raw judgement 统一裁成最终 `pass / revise / reject`

Judge 可以给出 `decision` 倾向，但系统层仍然要允许 Policy 兜底修正。

### 该需求的本质

这是为了防止 LLM 输出直接变成不可控的最终门禁决定。

---

## 7. 阶段三输入要求

Judge Agent 的输入必须至少包含：

1. 原始用户输入
2. 标准化后的用户输入列表
3. ParsedIntent
4. 候选 plans
5. Pre-Judge evidence
6. 可选 external context
7. 当前轮次信息
8. 最大轮次信息

其中 external context 可以先预留：

1. weather
2. mood
3. agenda
4. extra signals

阶段三不要求这些字段都必须真实接入，但 Judge 的输入结构应允许它们存在。

---

## 8. 阶段三输出要求

Judge Agent 的输出必须至少包含：

1. `planJudgements`
2. `finalDecision`
3. `approvedPlanId`
4. `bestPlanId`
5. `feedbackForPlanner`

其中：

### `planJudgements`

表示逐个候选计划的结构化 judgement 结果。

### `finalDecision`

建议至少支持：

1. `approved`
2. `replan`
3. `failed`

### `approvedPlanId`

当存在通过线计划时，标记当前最适合进入下一阶段的 plan。

### `bestPlanId`

当没有 plan 真正通过时，用于标识当前最接近可接受的 best effort plan。

### `feedbackForPlanner`

作为下一轮再规划的聚合反馈输入。

---

## 9. Judge Prompt 的硬性约束

Judge Prompt 在产品语义上必须满足以下要求：

1. 明确角色是评审者，不是重写者
2. 明确禁止改写计划正文
3. 明确必须输出结构化 JSON
4. 明确必须遵守 8 维评判体系
5. 明确要使用证据，不允许脱离 evidence 自由发挥
6. 明确在信息不足时写 `unknown` 或保守处理

---

## 10. 阶段三明确不做的内容

阶段三必须严格收敛，只把 Judge Agent 本体做出来，不提前把阶段四、五的工作混进来。

### 10.1 不做 Planner-Judge-Replan 自动闭环

阶段三不要求：

1. 自动回传 feedback 给 planner
2. 自动重规划
3. 自动控制轮次

### 10.2 不做执行前 gate

阶段三不要求：

1. 阻止 confirm
2. 修改 executor

### 10.3 不做主链路正式接入

阶段三不要求：

1. 正式接入 planner 主链路
2. 正式接入 chat / CLI 用户可见流程

### 10.4 不做完整 store / logger / presenter 接入

阶段三不要求：

1. judgment 落盘
2. 全部新日志事件
3. 用户展示增强

---

## 11. 阶段三验收标准

阶段三完成后，至少必须满足以下标准：

1. 存在独立的 `Judge Agent` 主入口。
2. Judge 能对多个候选 plan 逐个产出 `PlanJudgement`。
3. Judge 输出符合阶段一 schema。
4. Judge 的输入能接收阶段二 `PreJudgeEvidence`。
5. Judge 能稳定输出 `PlannerFeedback`。
6. Judge 的结果能被本地 Policy 消费。
7. 阶段三不破坏现有 planner、chat、CLI、executor 主链路。

---

## 12. 阶段三对后续阶段的价值

阶段三做完后：

### 对阶段四

阶段四只差把 Planner 和 Judge 真正编排起来，而不需要再发明 Judge 本体。

### 对阶段五

阶段五的 gate 判断将有真实 judgement 可依赖。

### 对阶段六

store / logger / presenter 扩展将有正式的 Judge 输出结构可接。

---

## 13. 一句话结论

阶段三的本质不是“再补一点规则”，而是：

**让系统第一次真正拥有一个独立于 Planner 的评判智能体角色，并让它基于证据输出结构化 judgement 与可回传的再规划反馈。**
