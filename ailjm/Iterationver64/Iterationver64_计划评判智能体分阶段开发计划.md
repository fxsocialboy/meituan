# Iterationver64 计划评判智能体分阶段开发计划

更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于在以下两份既有文档已经锁定的前提下，给出一份可执行的分阶段开发计划：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`

本文档**不新增需求，不删减功能，不修改产品目标**，只解决一个问题：

> 如何在不改变既有需求与功能定义的前提下，把当前规划模块落地为一个“计划 -> 评审 -> 再计划”的多智能体协同结构。

这里的“多智能体协同”在本轮开发中的具体含义必须严格限定为：

1. `Planner Agent` 负责生成候选计划
2. `Judge Agent / Critic Agent` 负责独立审查与评分
3. 当评分不达标时，Judge 输出结构化反馈
4. Planner 基于反馈重新规划
5. 只有通过评审的最终计划才允许进入用户确认和执行阶段

这意味着本轮改造的重点是：

**把现有单规划智能体链路改造成“规划智能体 + 评判智能体 + 编排层”的协同闭环。**

---

## 2. 开发总原则

本计划必须同时满足以下原则：

### 2.1 不改需求边界

不改变需求文档与技术方案中已经确定的内容，包括但不限于：

1. 评判层是后置质量审查层
2. 所有候选计划必须先经过评判
3. 低分计划必须触发再规划
4. 未通过评判的计划禁止进入执行
5. 评判必须基于证据，不只看文案表面
6. 评判结果必须是结构化输出
7. 重规划必须有最大轮次上限

### 2.2 不改现有功能范围

本轮不新增以下范围外功能：

1. 不接真实下单、真实支付、真实票务接口
2. 不重做 Mock 模块
3. 不重做 executor 主体逻辑
4. 不大改 UI / 前台展示体系
5. 不把本轮目标扩展成完整通用多智能体平台

### 2.3 先闭环，后增强

开发顺序必须遵守：

1. 先做 judge 领域结构
2. 再做 judge 本体
3. 再做 planner -> judge -> replan 编排闭环
4. 再做 execution gate
5. 最后再补展示、日志、存储和测试增强

### 2.4 保持当前稳定链路可回归

必须确保：

1. chat 主链路不被破坏
2. CLI `plan -> confirm` 主链路不被破坏
3. Mock 执行链路不被破坏
4. 跨进程 plan-confirm 能力不被破坏

---

## 3. 目标落地结构

本轮最终目标结构应收敛为：

```text
用户输入
-> input-gateway
-> parse-intent
-> Planner Agent 生成候选计划
-> Pre-Judge 规则预检与证据整理
-> Judge Agent 多维评审
-> Policy Layer 裁决
-> 若不通过则回传 PlannerFeedback
-> Planner Agent 再计划
-> 达到通过阈值后选出 approvedPlan
-> 用户确认
-> Execution Gate 校验
-> executor 执行副作用型 function call
```

该结构中涉及三个协作角色：

1. `Planner Agent`
2. `Judge Agent`
3. `Planning Orchestrator`

其中：

1. `Planner Agent` 负责“提计划”
2. `Judge Agent` 负责“审计划”
3. `Planning Orchestrator` 负责“让两个智能体协同工作，并控制重规划轮次与最终裁决”

---

## 4. 分阶段开发总览

建议分为六个阶段推进：

1. 阶段一：评判域模型与裁决策略落地
2. 阶段二：Pre-Judge 证据层落地
3. 阶段三：Judge Agent 本体落地
4. 阶段四：Planner-Judge-Replan 编排闭环接入
5. 阶段五：执行前 Gate 与 CLI / Chat 接入
6. 阶段六：存储、日志、展示与测试补齐

这样拆分的原因是：

1. 每个阶段都能独立验收
2. 每个阶段都能控制改动范围
3. 可以先形成最小可用闭环，再补配套能力

---

## 5. 阶段一：评判域模型与裁决策略落地

## 5.1 阶段目标

先把计划评判体系所需的 domain 和 policy 落地，作为后续 Judge Agent 与 orchestrator 的统一数据基础。

这一阶段不要求真的接入 planner 主链路，但必须把后续闭环所依赖的结构定义清楚。

## 5.2 必做内容

### A. 新增评判结果领域模型

新增：

1. `src/domain/plan-judgement.ts`

落实技术方案中定义的核心结构，包括但不限于：

1. `judgementDecisionSchema`
2. `scoreBandSchema`
3. `judgementDimensionKeySchema`
4. `dimensionScoreSchema`
5. `judgementIssueSchema`
6. `plannerFeedbackSchema`
7. `planJudgementSchema`

### B. 新增规划闭环状态模型

新增：

1. `src/domain/planning-cycle.ts`

至少定义：

1. planning cycle status
2. round
3. candidatePlanIds
4. approvedPlanId
5. judgeSummary

### C. 新增本地裁决策略层

新增：

1. `src/agent/plan-judgement-policy.ts`

用于统一封装：

1. 维度权重
2. 总分阈值
3. 关键维度最低阈值
4. blocking gate rules
5. `pass / revise / reject` 裁决逻辑

## 5.3 本阶段输出

完成后必须具备：

1. 评判结果 schema 可被稳定 parse
2. policy 可以基于维度分数和 issue 列表输出统一 decision
3. 规划闭环状态有明确结构定义

## 5.4 本阶段不做

1. 不接 LLM Judge
2. 不接 planner 主链路
3. 不接 executor gate

## 5.5 验收标准

1. domain schema 单元测试通过
2. policy 单元测试通过
3. 各类 `pass / revise / reject` 判定能稳定复现

---

## 6. 阶段二：Pre-Judge 证据层落地

## 6.1 阶段目标

把 Judge 依赖的“证据层”从 planner 文案中独立出来，形成结构化预检结果。

这一层是多智能体协同里非常关键的一层，因为 Judge 必须基于证据而不是只读自然语言说明。

## 6.2 必做内容

### A. 新增规则预检模块

新增：

1. `src/agent/plan-prejudge.ts`

输出 `PreJudgeEvidence`，覆盖技术方案中要求的预检字段，包括但不限于：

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

### B. 复用现有工具与 planner 规则

Pre-Judge 必须尽量复用现有能力，而不是重写一套新逻辑：

1. `checkActivityFit`
2. `checkRestaurantFit`
3. `checkActivityAvailability`
4. `checkRestaurantAvailability`
5. `checkQueue`
6. `planner.ts` 里已有的 transit / duration / risk 计算逻辑

### C. 定义 Judge 输入证据结构

在 agent 层或 domain 层补齐 Judge 运行时所需输入结构，明确：

1. plan 本身
2. pre-judge evidence
3. intent
4. 原始用户输入与补充输入
5. planner rationale / notes / fallback / risk 信息

## 6.3 本阶段输出

完成后，Judge Agent 不需要先依赖 planner 文本解释就可以拿到完整证据。

## 6.4 本阶段不做

1. 不做真正的 judge LLM 调用
2. 不做 replan loop

## 6.5 验收标准

1. Pre-Judge 对 plan 的关键约束问题能稳定识别
2. 缺活动、缺用餐、资源不可得、距离过远、时间轴异常等硬问题能显式落成 evidence
3. 预检结果能支撑后续 gate rule

---

## 7. 阶段三：Judge Agent 本体落地

## 7.1 阶段目标

在已有 domain、policy、evidence 的基础上，实现独立的 `Judge Agent`。

Judge Agent 是本轮多智能体结构中的第二个核心角色，它必须与 Planner 角色职责完全分离。

## 7.2 必做内容

### A. 新增 Judge Agent 主入口

新增：

1. `src/agent/plan-judge.ts`

对外提供：

```ts
judgePlans(input: JudgeInput): Promise<JudgeOutput>
```

### B. 设计 Judge Prompt

Judge Prompt 必须严格符合两份既有文档中的要求：

1. 角色是评审者，不是重规划者
2. 不直接改写计划正文
3. 必须输出结构化 JSON
4. 必须按 8 个维度打分
5. 必须输出 `decision / totalScore / dimensionScores / blockingIssues / warnings / strengths / plannerFeedback / confidence`

### C. 采用“规则预检 + LLM Judge + 本地 Policy 裁决”三层结构

Judge 不应只靠 LLM 自己决定最终结论，必须分层：

1. Pre-Judge 负责确定性证据
2. LLM Judge 负责多维分析、主观质量评估和 PlannerFeedback 生成
3. Local Policy 负责统一 final decision

### D. 明确 PlannerFeedback 输出格式

Judge 输出给 Planner 的反馈必须可机器消费，至少包括：

1. `summary`
2. `instructions`
3. `keep`
4. `change`
5. `avoid`

## 7.3 本阶段输出

完成后，系统已经具备“独立评判智能体”的主体能力，但仍未正式接入 planner 主链路。

## 7.4 本阶段不做

1. 不做 planner -> judge -> replan 自动闭环
2. 不改 confirm gate

## 7.5 验收标准

1. Judge 能对多个候选 plan 逐个打分
2. Judge 能输出结构化 planner feedback
3. Policy 能基于 Judge 输出形成稳定 final decision
4. `pass / revise / reject` 结果符合需求文档中的 gate 规则

---

## 8. 阶段四：Planner-Judge-Replan 编排闭环接入

## 8.1 阶段目标

这是本轮最核心的阶段：把当前单智能体规划链路接成真正的多智能体协同闭环。

此阶段完成后，规划模块将正式演进为：

**Planner Agent -> Judge Agent -> Planner Agent**

即：

**计划 -> 评审 -> 再计划**

## 8.2 必做内容

### A. 新增编排层

新增：

1. `src/agent/planning-orchestrator.ts`

由它统一负责：

1. 调 planner 生成候选计划
2. 收集每个候选计划的 evidence
3. 调 judge 评审
4. 根据 policy 决定是否 replan
5. 达到轮次上限后终止
6. 选出 `approvedPlanId` 或 best effort 结果

### B. 重新定义 planner 主链路职责边界

`planner.ts` 在这一阶段中不再直接承担“最终裁决者”角色，而是只承担：

1. 候选计划生成
2. 候选计划结构校验
3. 基础评分与排序辅助

最终是否通过，必须交给 Judge + Policy + Orchestrator。

### C. 接入重规划轮次控制

按技术方案落地：

1. `MAX_PLANNING_ROUNDS = 3`

轮次规则：

1. 第 1 轮：Planner 正常生成
2. 第 2 轮：Planner 接收 Judge 的结构化反馈后重规划
3. 第 3 轮：Planner 再尝试一次
4. 若仍未通过：返回 best effort，但标记为不可执行

### D. 将 PlannerFeedback 注入再规划提示

第二轮及之后的规划必须把 Judge 的反馈显式传给 Planner，包括：

1. 保留什么
2. 替换什么
3. 避免什么
4. 当前阻塞问题是什么

这里必须保证再规划是“基于反馈定向修正”，而不是每轮完全重开、丢失已有好部分。

## 8.3 本阶段输出

完成后，规划主链路就从单智能体升级为多智能体协同闭环。

## 8.4 本阶段不做

1. 还不强制改 CLI / chat 的全部展示细节
2. 还不强制补齐所有 store 细节

## 8.5 验收标准

1. 规划流程中所有候选 plan 都会先经过 Judge
2. 低分 plan 能触发 replan
3. 超过最大轮次后不会无限循环
4. 存在 pass plan 时能选出 approved plan
5. 不存在 pass plan 时不会误入执行链路

---

## 9. 阶段五：执行前 Gate 与 CLI / Chat 接入

## 9.1 阶段目标

在多智能体闭环跑通后，把“评判通过才能执行”的门禁真正接到执行入口前。

这是把多智能体评审结果从“建议”变成“硬门禁”的阶段。

## 9.2 必做内容

### A. 新增执行前门禁

在 `confirmPlan(planId)` 前新增：

1. `ensurePlanApprovedForExecution(planId)`

至少检查：

1. 该 plan 是否为 `approvedPlanId`
2. 对应 judgement 是否为 `pass`
3. planning cycle 状态是否为 `approved`

### B. 接入 `executor.ts`

在真正有副作用的执行动作前拦截：

1. 未通过评判的 plan 禁止进入 executor

### C. 接入 CLI

更新：

1. `plan` 命令输出
2. `confirm` 命令 gate 提示

CLI 至少要让用户感知：

1. 当前推荐方案是否通过评判
2. 哪个 plan 是 approved plan
3. 未通过时为什么不能 confirm

### D. 接入 Chat

Chat 模式中需要明确表达：

1. 系统先进行了自我审查
2. 若未达标会重新规划
3. 只有通过评判的版本才会继续推荐并允许确认

## 9.3 本阶段输出

完成后，产品层面正式形成：

**规划 -> 评判 -> 通过后才允许确认与执行**

## 9.4 本阶段不做

1. 不大改现有聊天风格
2. 不扩展额外 UI 页面

## 9.5 验收标准

1. 未通过 Judge 的 plan 无法 confirm
2. CLI 能正确提示 gate 阻塞原因
3. Chat 能正确提示“已评审/未通过/正在重规划/已通过”

---

## 10. 阶段六：存储、日志、展示与测试补齐

## 10.1 阶段目标

在功能闭环已经稳定后，把可观测性、跨进程可用性和回归测试体系补全。

这一阶段不是新的产品功能扩展，而是确保多智能体协同链路真的稳定可维护。

## 10.2 必做内容

### A. Store 扩展

按技术方案和范围约束，视最小必要原则扩展：

1. `planJudgements`
2. `planningCycle`
3. `approvedPlanId`

若第一版不落完整 judgement 明细，也至少要落：

1. approved plan id
2. 最近一轮 judgement 摘要
3. planning cycle 状态

### B. Logger 扩展

新增日志事件类型：

1. `judge.request`
2. `judge.response`
3. `judge.policy_applied`
4. `judge.plan_failed`
5. `judge.plan_approved`
6. `planner.replan_requested`
7. `planner.replan_exhausted`
8. `execution.gate_blocked`

### C. Presenter 补齐

统一在 CLI / Chat 展示中补足：

1. judgement 摘要
2. plan 是否 approved
3. replan 状态说明

### D. 测试补齐

补齐以下测试：

#### unit

1. `tests/unit/plan-judgement-policy.test.ts`
2. `tests/unit/plan-prejudge.test.ts`
3. `tests/unit/plan-judge.test.ts`
4. `tests/unit/execution-gate.test.ts`

#### integration

1. `tests/integration/planner-judge-pass.test.ts`
2. `tests/integration/planner-judge-replan.test.ts`
3. `tests/integration/planner-judge-max-rounds.test.ts`
4. `tests/integration/confirm-blocked-before-approval.test.ts`

## 10.3 本阶段输出

完成后，系统不仅“能跑”，而且：

1. 能回放
2. 能解释
3. 能跨进程
4. 能测试

## 10.4 验收标准

1. judgment 与 planning cycle 在最小必要范围内可持久化
2. gate 阻塞、replan、approved 等关键行为可日志追踪
3. 新增 unit / integration 测试通过
4. 不破坏既有稳定测试

---

## 11. 推荐实施顺序

如果严格按风险最小化原则推进，建议开发顺序为：

1. 阶段一：domain + policy
2. 阶段二：prejudge
3. 阶段三：judge
4. 阶段四：orchestrator + planner 主链路接入
5. 阶段五：execution gate + CLI / Chat 接入
6. 阶段六：store + logger + presenter + tests

原因是：

1. 先有结构，后有智能体
2. 先有 Judge，后有闭环
3. 先把主能力接通，再补配套记录和展示

---

## 12. 每阶段交付口径

为了便于日内推进与提交，建议每一阶段都满足“可单独提交、可单独回滚、可单独验收”的要求。

### 阶段一交付口径

1. 不改主链路行为
2. 只新增 schema / policy
3. 单测可通过

### 阶段二交付口径

1. 不引入 LLM 新分支
2. 只新增证据计算能力
3. 单测可通过

### 阶段三交付口径

1. Judge 能独立跑
2. 输入输出稳定结构化
3. 不改执行门禁

### 阶段四交付口径

1. 主链路正式变成计划-评审-再计划
2. 但仍可控，不无限循环
3. 能输出 approved / failed_after_max_rounds

### 阶段五交付口径

1. 未审批通过的 plan 硬性禁止 confirm
2. CLI / Chat 有最小必要提示

### 阶段六交付口径

1. 日志、存储、展示、测试补齐
2. 达到可追踪、可回放、可回归状态

---

## 13. 关键风险与控制策略

### 风险 1：Planner 与 Judge 无限打回

控制策略：

1. 固定 `MAX_PLANNING_ROUNDS = 3`
2. 每轮必须输出明确状态
3. 超限后只返回 best effort，禁止执行

### 风险 2：Judge 与 Planner 职责混淆

控制策略：

1. Judge 只评判，不重写计划正文
2. Planner 只生成计划，不做最终通过裁决
3. 最终 decision 交给 policy + orchestrator

### 风险 3：执行门禁接入后破坏既有 confirm 链路

控制策略：

1. gate 独立封装
2. gate 测试单独覆盖
3. 先接 plan-store 最小必要字段，再接 confirm

### 风险 4：chat 模式回归

控制策略：

1. 先在 planner 主链路接入 orchestrator
2. 再让 chat 复用 orchestrator 结果
3. 不在 chat router 中新增复杂分支判断

### 风险 5：Judge 只会输出泛泛意见，不能有效驱动 replan

控制策略：

1. 先通过 prejudge 生成确定性证据
2. 限定 PlannerFeedback 的结构
3. 强制反馈区分 `keep / change / avoid`

---

## 14. 最终验收口径

本轮“计划评判智能体”开发完成的标志不是新增了多少文件，而是以下目标全部成立：

1. 当前规划模块已经不是单一 Planner 直接产出最终结果，而是形成了 `Planner Agent -> Judge Agent -> Planner Agent` 的多智能体闭环。
2. 所有候选计划都必须先经过 Judge 审查。
3. 低质量计划会触发定向重规划，而不是直接进入执行。
4. 超过最大轮次后不会无限循环。
5. 未通过评判的计划无法 confirm 和执行。
6. 现有 chat、CLI、Mock 执行链路不被破坏。

---

## 15. 一句话结论

在不改变既有需求与功能范围的前提下，本轮最合理的开发路径是：

**先补 judge 的领域结构与证据层，再实现独立 Judge Agent，最后由 orchestrator 把规划模块接成“计划 -> 评审 -> 再计划”的多智能体协同闭环，并在执行前加硬门禁。**
