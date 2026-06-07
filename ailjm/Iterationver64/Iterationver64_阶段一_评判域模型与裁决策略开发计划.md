# Iterationver64 阶段一 评判域模型与裁决策略开发计划

更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出阶段一的详细开发计划。

阶段一对应的需求目标是：

**落地计划评判闭环所需的 domain schema、planning cycle schema 与本地 policy 裁决层。**

本开发计划只服务于阶段一，不提前实现：

1. Judge Agent
2. Pre-Judge
3. Planner-Judge-Replan 闭环
4. Execution Gate
5. CLI / Chat 展示接入

---

## 2. 阶段一开发范围

本阶段只允许修改以下范围内的内容：

### 2.1 新增文件

1. `src/domain/plan-judgement.ts`
2. `src/domain/planning-cycle.ts`
3. `src/agent/plan-judgement-policy.ts`
4. `tests/unit/plan-judgement-policy.test.ts`
5. 视需要新增 domain 级测试文件

### 2.2 可读取但尽量不修改的参考文件

1. `src/domain/lifecycle.ts`
2. `src/domain/planning-agent.ts`
3. `src/domain/itinerary.ts`
4. `src/agent/planner.ts`
5. `src/agent/logger.ts`

这些文件主要用于对齐现有命名风格、schema 风格和业务语义，不应在阶段一大改。

---

## 3. 阶段一开发目标拆解

阶段一建议拆成四个小步骤执行：

1. 步骤一：落地 `plan-judgement` 领域模型
2. 步骤二：落地 `planning-cycle` 领域模型
3. 步骤三：落地 `plan-judgement-policy`
4. 步骤四：补齐单元测试并做边界校验

这样拆分的好处是：

1. schema 层和策略层解耦
2. 每一步都可以独立验证
3. 出问题时容易回滚

---

## 4. 步骤一：落地 `src/domain/plan-judgement.ts`

## 4.1 目标

实现计划评判结果的核心领域结构。

## 4.2 必须定义的内容

### A. judgement 决策枚举

必须定义：

1. `pass`
2. `revise`
3. `reject`

### B. score band 枚举

必须定义类似分段语义：

1. `excellent`
2. `good`
3. `borderline`
4. `weak`
5. `failed`

### C. 评判维度 key 枚举

必须覆盖 8 个一级维度：

1. `constraint_satisfaction`
2. `executability`
3. `personalization`
4. `time_pacing`
5. `distance_efficiency`
6. `plan_integrity`
7. `robustness`
8. `communication_quality`

### D. 单维度分数结构

必须支持：

1. `key`
2. `label`
3. `score`
4. `weightedScore`
5. `weight`
6. `reasons`
7. `blocking`

### E. issue 结构

必须支持：

1. `code`
2. `severity`
3. `message`
4. `dimensionKey`
5. `fixHint`

### F. planner feedback 结构

必须支持：

1. `summary`
2. `instructions`
3. `keep`
4. `change`
5. `avoid`

### G. plan judgement 主结构

必须支持：

1. `planId`
2. `decision`
3. `totalScore`
4. `scoreBand`
5. `confidence`
6. `dimensionScores`
7. `blockingIssues`
8. `warnings`
9. `strengths`
10. `plannerFeedback`
11. `shouldRetryPlanning`

## 4.3 开发要求

1. 使用与现有 `src/domain/*` 一致的 schema 风格
2. 使用 Zod 严格约束数值区间和枚举值
3. 字段命名保持英文稳定键，不引入中文 key
4. 默认值只加在确有必要的数组字段上
5. 不提前把阶段二、三的运行时字段塞进来

## 4.4 完成标志

1. schema 可以独立 import
2. schema 可以 parse 合法 judgement 结果
3. schema 会拒绝明显非法的 judgement 结构

---

## 5. 步骤二：落地 `src/domain/planning-cycle.ts`

## 5.1 目标

定义 planner 与 judge 之间一轮或多轮闭环过程的状态结构。

## 5.2 必须定义的内容

### A. cycle 状态枚举

必须至少包含：

1. `draft_generated`
2. `under_review`
3. `needs_replan`
4. `approved`
5. `failed_after_max_rounds`

### B. planning cycle record 结构

必须至少包含：

1. `cycleId`
2. `requestId`
3. `round`
4. `status`
5. `candidatePlanIds`
6. `approvedPlanId`
7. `judgeSummary`
8. `createdAt`
9. `updatedAt`

## 5.3 开发要求

1. 保持最小必要结构，不提前耦合 store 实现
2. 时间字段先按字符串 schema 表达即可
3. 不提前引入落盘逻辑
4. 不提前要求和 lifecycle 强绑定

## 5.4 完成标志

1. planning cycle schema 可以稳定 parse
2. cycle 状态语义足够支撑后续 orchestrator

---

## 6. 步骤三：落地 `src/agent/plan-judgement-policy.ts`

## 6.1 目标

实现本地裁决策略层，让系统能在没有 Judge Agent 的前提下，先完成“如何从分数和问题列表得出正式结论”的逻辑收敛。

## 6.2 必须包含的能力

### A. 默认权重定义

必须能够表达：

1. 每个维度的权重
2. 各维度权重总和符合预期

### B. 阈值定义

必须至少定义：

1. `pass` 总分阈值
2. `revise` 分数区间
3. `reject` 分数区间

建议按技术方案中的口径：

1. `>= 80` 候选通过
2. `60 ~ 79` 需要 revise
3. `< 60` reject

### C. 关键维度阈值

必须对以下维度设置最低门槛：

1. `constraint_satisfaction`
2. `executability`

原因是这两个维度在需求文档中属于硬性关键维度，不能出现总分尚可却硬约束或可执行性很差的情况。

### D. blocking gate rules

必须支持一票否决逻辑。

一票否决至少要兼容以下语义：

1. 缺活动或缺用餐核心步骤
2. 关键资源不可得且无 fallback
3. 明显违反儿童、饮食、距离等硬约束
4. 时间逻辑严重错误

注意：

阶段一不要求真正识别这些问题，只要求 policy 能消费这类问题信号。

### E. 最终裁决函数

至少提供两类导出：

1. 获取默认 policy 的函数
2. 应用 policy 得出最终 decision 的函数

例如：

1. `getDefaultJudgementPolicy()`
2. `applyJudgementPolicy(...)`

## 6.3 推荐实现方式

建议拆成三层：

### A. policy 配置层

纯配置：

1. 维度权重
2. 分数阈值
3. 关键维度阈值

### B. 规则判定层

纯逻辑：

1. 是否命中 blocking
2. 是否命中关键维度阈值失败
3. 是否按总分进入 pass / revise / reject

### C. 结果归一层

统一输出：

1. final decision
2. shouldRetryPlanning
3. scoreBand
4. 触发该结论的理由摘要

## 6.4 开发要求

1. Policy 模块不得依赖 LLM
2. Policy 模块不得依赖 planner 运行状态
3. Policy 模块必须是纯函数优先
4. 逻辑应便于单元测试覆盖

## 6.5 完成标志

1. 可根据 judgement 输入稳定产出 `pass / revise / reject`
2. 可根据 blocking issue 稳定阻止 `pass`
3. 可根据关键维度低分稳定下调结果

---

## 7. 步骤四：补齐测试

## 7.1 目标

在阶段一就把 schema 和 policy 测试补齐，避免后面 Judge 和 Orchestrator 接入时才发现基础结构不稳定。

## 7.2 必须覆盖的测试点

### A. domain schema 测试

至少覆盖：

1. 合法 judgement 结构可 parse
2. 非法 decision 被拒绝
3. 非法 dimension key 被拒绝
4. 数值超范围被拒绝
5. 缺少关键字段被拒绝

### B. planning cycle schema 测试

至少覆盖：

1. 合法 cycle record 可 parse
2. 非法 status 被拒绝
3. 非法 round 值被拒绝

### C. policy 测试

至少覆盖：

1. 高分且无阻塞问题 -> `pass`
2. 中间分数 -> `revise`
3. 低分 -> `reject`
4. 命中 blocking issue -> 禁止 `pass`
5. `constraint_satisfaction` 过低 -> 禁止 `pass`
6. `executability` 过低 -> 禁止 `pass`

## 7.3 测试文件建议

建议至少新增：

1. `tests/unit/plan-judgement-policy.test.ts`

如现有测试风格允许，也可按需要补：

1. `tests/unit/plan-judgement-schema.test.ts`
2. `tests/unit/planning-cycle-schema.test.ts`

---

## 8. 开发顺序建议

建议严格按以下顺序执行：

1. 先读现有 `src/domain/*` 风格，确定 schema 写法
2. 先实现 `plan-judgement.ts`
3. 再实现 `planning-cycle.ts`
4. 再实现 `plan-judgement-policy.ts`
5. 最后补测试

不建议的顺序是：

1. 先写 policy 再补 schema
2. 先把字段硬编码在测试里再回头定义 domain

原因很简单：

阶段一最重要的是统一数据语言，数据语言没有定，策略层会反复返工。

---

## 9. 风险点与控制

## 9.1 风险一：字段定义过多，提前透支后续阶段

控制方式：

1. 只保留阶段一最小必要字段
2. 不提前塞 Pre-Judge、Judge Runtime、Store 专属字段

## 9.2 风险二：Policy 过早耦合未来实现细节

控制方式：

1. Policy 只消费分数、维度和 issue
2. 不依赖具体 LLM 输出流程
3. 不依赖 planner 内部状态

## 9.3 风险三：把 planner 现有 score 和 judgement totalScore 混为一谈

控制方式：

1. 文档和代码命名上明确区分
2. judgement 结构保持独立
3. 不直接复用 planner 内部 score 字段语义

## 9.4 风险四：测试不足导致后续阶段频繁返工

控制方式：

1. 阶段一就把 schema 和 policy 单测做完整
2. 尤其覆盖边界值和 blocking 场景

---

## 10. 阶段一交付标准

阶段一交付完成后，应当满足以下标准：

1. 新增 `src/domain/plan-judgement.ts`
2. 新增 `src/domain/planning-cycle.ts`
3. 新增 `src/agent/plan-judgement-policy.ts`
4. 新增或补齐对应 unit tests
5. 所有新增结构可 parse、可测试、可复用
6. 未改动 planner、executor、chat、CLI 主链路行为

---

## 11. 阶段一完成后的状态

阶段一完成后，系统虽然还没有真正跑起来 Judge Agent，但已经具备了以下能力基础：

1. 已经有正式的 judgement 数据结构
2. 已经有正式的 planning cycle 数据结构
3. 已经有正式的 policy 裁决规则
4. 后续阶段可以稳定接入 Judge、Pre-Judge 和 Orchestrator

这意味着阶段一完成后的系统状态应该被理解为：

**评判智能体的“制度和语义基础”已经完成，但“智能体本体”和“闭环执行”还未接入。**

---

## 12. 一句话结论

阶段一的开发重点不是接主链路，而是先把评判体系最底层的 schema 和 policy 做扎实；只有这一层稳定了，后面的多智能体协同闭环才不会在语义和结构上反复返工。
