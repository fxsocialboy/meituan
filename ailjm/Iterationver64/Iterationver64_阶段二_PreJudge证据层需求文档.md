# Iterationver64 阶段二 Pre-Judge 证据层需求文档

更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于详细定义 `Iterationver64` 中阶段二的需求边界。

阶段二不是实现完整的 `Judge Agent`，也不是正式把 `Planner -> Judge -> Replan` 闭环接入主链路，而是只完成多智能体协同体系中的第二层基础设施：

**Pre-Judge 证据层**

本文档重点回答以下问题：

1. 阶段二到底要补的是哪一层能力
2. 这层能力和阶段一、阶段三分别是什么关系
3. Pre-Judge 必须输出哪些结构化证据
4. Pre-Judge 明确不做什么

本文档必须完全服从以下已有文档，不新增额外产品需求：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. `ailjm/Iterationver64/Iterationver64_阶段一_评判域模型与裁决策略需求文档.md`
5. `ailjm/Iterationver64/Iterationver64_阶段一_评判域模型与裁决策略开发计划.md`

---

## 2. 阶段二定位

从整体目标看，`Judge Agent` 必须做到“基于证据评判”，而不能只看 planner 输出的自然语言说明。

因此阶段二的核心定位不是：

1. 不是评审结论层
2. 不是评审策略层
3. 不是再规划编排层

阶段二的真实定位是：

**把现有规划结果和工具侧确定性信号，整理成一份可被 Judge 稳定消费的结构化证据包。**

换句话说，阶段二做完后，系统还没有真正“审计划”，但已经能够回答：

1. 这个计划有没有缺核心步骤
2. 这个活动和餐厅当前可不可得
3. 转场风险高不高
4. 排队风险高不高
5. 时长匹配得好不好
6. 距离和儿童适配、饮食适配、社交适配大致如何
7. fallback 覆盖是否充足

这些答案都应该是结构化证据，不是自由文本评论。

---

## 3. 阶段二核心目标

## 3.1 主目标

建立独立的 `Pre-Judge` 规则预检层，使系统在进入 `Judge Agent` 之前，就能先得到一份结构化、确定性、可测试的计划证据结果。

## 3.2 次目标

1. 降低 Judge 对 planner 自解释文案的依赖
2. 提前发现硬性问题和高风险信号
3. 为 Judge Prompt 提供更强约束的输入材料
4. 为 Policy 一票否决规则提供结构化输入基础
5. 最大程度复用现有 planner、tool、provider 逻辑，避免重复造规则

---

## 4. 阶段二适用范围

Pre-Judge 证据层必须适用于所有当前项目中的短时活动规划场景，包括：

1. 家庭出游
2. 朋友聚会
3. 情侣约会
4. 混合人群活动
5. 任意“活动 + 用餐 + 可选 add-on”的本地计划

但阶段二本身不负责：

1. 输出 `pass / revise / reject`
2. 输出多维评分
3. 触发 replan
4. 阻止 confirm

这些都属于后续阶段职责。

---

## 5. 为什么阶段二必须独立做

如果没有 `Pre-Judge`，后续 Judge Agent 会直接面对 planner 输出的计划文案、notes、rationale 和 execution preview。

这样会产生几个明显问题：

1. Judge 只能“看起来像在判断”，但缺少确定性证据基础
2. planner 文案如果写得漂亮，Judge 容易被误导
3. 硬约束问题、资源不可得问题、时间轴冲突问题不能稳定识别
4. 后续 Policy 很难把一票否决规则落到结构化输入上

因此阶段二的本质是：

**先把“计划的可审查事实”抽出来，再让 Judge 去做多维评审。**

---

## 6. 阶段二需求拆解

## 6.1 需求 A：存在独立的 Pre-Judge 入口

系统必须新增独立的 `Pre-Judge` 入口，而不能把这层逻辑散落在未来的 `Judge Agent` Prompt 中，也不能临时塞进 `planner.ts` 的局部逻辑里。

建议形态是：

1. 一个独立 agent 层模块
2. 输入是 `intent + plan + 现有工具能力或其结果`
3. 输出是结构化的证据对象

### 该需求的本质

这是在多智能体结构中，正式引入一个“Judge 前置证据整理层”。

---

## 6.2 需求 B：必须产出结构化 `PreJudgeEvidence`

系统必须输出一份明确、稳定、可程序消费的 `PreJudgeEvidence`。

这份结构至少必须覆盖技术方案中已经明确的字段：

1. `planId`
2. `hardConstraintViolations`
3. `missingCoreSteps`
4. `activityAvailable`
5. `restaurantAvailable`
6. `queueRiskLevel`
7. `transferRiskLevel`
8. `durationFit`
9. `distanceFit`
10. `childFit`
11. `dietaryFit`
12. `socialFit`
13. `fallbackCoverage`

如现有代码上下文确有必要，也允许补充少量附属字段，但必须坚持最小必要原则，不能提前长成完整 Judge 输出结构。

### 该需求的本质

这是 Judge 未来真正可依赖的“事实输入层”。

---

## 6.3 需求 C：必须识别核心步骤缺失

Pre-Judge 必须能识别计划是否缺失核心步骤。

至少要识别：

1. 没有活动步骤
2. 没有用餐步骤

因为这两类问题在需求文档和技术方案里都属于一票否决级问题，Judge 和 Policy 后续都必须能基于这一事实做裁决。

### 该需求的本质

这是最基础的计划完整性硬检查。

---

## 6.4 需求 D：必须能整理资源可得性证据

Pre-Judge 必须把活动和餐厅的资源可得性整理成结构化证据，而不能只依赖 planner 自己写的“看起来可执行”。

至少要覆盖：

1. 活动是否可用
2. 餐厅是否可用
3. 排队是否需要
4. 排队风险属于低、中还是高

这里的依据应优先来自：

1. `checkActivityAvailability`
2. `checkRestaurantAvailability`
3. `checkQueue`

### 该需求的本质

这是把“可执行性”从文案判断变成证据判断。

---

## 6.5 需求 E：必须整理转场与时长适配证据

Pre-Judge 必须输出与时间和转场相关的结构化判断。

至少要包括：

1. `transferRiskLevel`
2. `durationFit`
3. 必要时的时间轴异常信号

这些结果不要求阶段二就给出总分，但必须能表达：

1. 是合理
2. 是偏紧
3. 是明显不合理

判断依据应优先复用 planner 中已有的逻辑，而不是重新拍脑袋定义。

### 该需求的本质

这是为未来 Judge 的 `time_pacing` 与 `executability` 两个维度提供硬依据。

---

## 6.6 需求 F：必须整理距离与适配性证据

Pre-Judge 必须针对当前计划输出与距离、儿童适配、饮食适配、社交适配相关的结构化结果。

至少要包括：

1. `distanceFit`
2. `childFit`
3. `dietaryFit`
4. `socialFit`

这些结果允许取值为：

1. `good`
2. `borderline`
3. `bad`
4. `unknown`

前提是这些取值必须稳定、可测试、适合后续 Judge 消费。

### 该需求的本质

这是把“个性化与人群适配”从主观描述转成可落地证据。

---

## 6.7 需求 G：必须整理硬约束违背证据

Pre-Judge 必须能显式产出 `hardConstraintViolations`。

这部分不是最终裁决，而是问题事实清单。

例如但不限于：

1. 明显不符合儿童年龄
2. 明显违背饮食限制
3. 明显违背距离要求
4. 明显违背室内/室外硬要求
5. 明显违背活动 + 用餐结构要求

### 该需求的本质

这是后续一票否决规则能否准确落地的关键输入。

---

## 6.8 需求 H：必须整理 fallback 覆盖能力

Pre-Judge 必须对 fallback 情况给出结构化判断：

1. `good`
2. `weak`
3. `none`

原因是需求和技术方案中明确强调：

1. 计划不只是要“看上去不错”
2. 还要有一定的稳健性和容错性

而 fallback 覆盖正是稳健性判断的重要前置证据。

### 该需求的本质

这是未来 Judge 评估 `robustness` 维度的重要输入。

---

## 7. 阶段二必须复用现有能力

阶段二不是全新发明一套计划检查器，而是要求最大程度复用现有能力。

必须优先复用：

1. `checkActivityFit`
2. `checkRestaurantFit`
3. `checkActivityAvailability`
4. `checkRestaurantAvailability`
5. `checkQueue`
6. `planner.ts` 中已有的 transit / duration / risk 相关逻辑

如确有必要新增少量辅助函数，也应围绕复用现有结果展开，而不是重写整套 planner 规则。

---

## 8. 阶段二输入要求

Pre-Judge 的输入必须至少包含：

1. 当前 plan
2. 当前 intent
3. Planner 已生成的计划结构信息
4. 相关 tool 结果或 tool 查询能力

如果某些证据无法获得，必须明确表达为：

1. `unknown`
2. `not_provided`
3. 或相应字段的保守值

不允许为了凑结构而伪造结论。

---

## 9. 阶段二输出要求

Pre-Judge 输出必须具备以下特征：

1. 结构化
2. 稳定
3. 确定性优先
4. 可测试
5. 可直接被 Judge 消费

它不是：

1. 自由文本评语
2. 最终多维评分
3. 最终决策结果

---

## 10. 阶段二明确不做的内容

阶段二必须严格收敛，不提前进入阶段三和阶段四的职责。

### 10.1 不做 LLM Judge

阶段二不要求：

1. 调用 LLM
2. 设计 Judge Prompt
3. 输出 `PlanJudgement`

### 10.2 不做 Policy 裁决

阶段二不要求：

1. 输出 `pass / revise / reject`
2. 直接判定是否进入执行

### 10.3 不做 Replan Loop

阶段二不要求：

1. 把反馈回传给 Planner
2. 实现 planner -> judge -> replan 的轮次编排

### 10.4 不做 Execution Gate

阶段二不要求：

1. 阻止 confirm
2. 改 executor

### 10.5 不做 CLI / Chat 展示接入

阶段二不要求：

1. 增加用户可见的审查提示
2. 改 presenter
3. 改 chat router 文案

---

## 11. 阶段二验收标准

阶段二完成后，至少必须满足以下标准：

1. 存在独立的 `Pre-Judge` 模块。
2. 能对计划输出结构化 `PreJudgeEvidence`。
3. 能稳定识别缺活动、缺用餐等核心结构问题。
4. 能稳定整理活动/餐厅 availability 与 queue 相关证据。
5. 能稳定整理转场、时长、距离、人群适配与 fallback 相关证据。
6. 输出结果可被测试验证，不依赖 LLM。
7. 当前 planner、chat、CLI、executor 主链路行为不被破坏。

---

## 12. 阶段二对后续阶段的价值

阶段二做完后：

### 对阶段三

Judge Agent 拿到的是结构化证据，不需要自己从 planner 文案里“猜问题”。

### 对阶段四

Orchestrator 可以在 Judge 之前先做确定性预检，为后续 replan 提供更强依据。

### 对阶段五

Execution Gate 后续可直接复用部分结构化风险信号。

### 对阶段六

日志、测试、展示都能围绕统一的 `PreJudgeEvidence` 扩展。

---

## 13. 一句话结论

阶段二的本质不是“提前做一点 Judge”，而是：

**先把计划的可审查事实抽取成结构化证据，让后续 Judge 真正做到基于证据评判，而不是基于 planner 自述判断。**
