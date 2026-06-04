# Iterationver64 阶段六 存储日志展示与测试补齐开发文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出阶段六的代码落地方案。目标是在不改变阶段一到阶段五既有功能语义的前提下，把当前多智能体主链路的存储、日志、展示和测试补齐到可交付状态。

对应需求来源：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. `ailjm/Iterationver64/Iterationver64_阶段六_存储日志展示与测试补齐需求文档.md`

---

## 2. 开发原则

### 2.1 收敛原则

阶段六只补齐四类能力：

1. store 使用闭环
2. logger 事件闭环
3. presenter 展示闭环
4. tests 回归闭环

不在本阶段引入新的规划算法、活动建模或交互设计改造。

### 2.2 最小侵入原则

优先复用当前代码中已落地的结构：

1. `src/domain/lifecycle.ts`
2. `src/agent/plan-store.ts`
3. `src/agent/logger.ts`
4. `src/agent/planning-orchestrator.ts`
5. `src/cli/index.ts`
6. `src/chat/router.ts`
7. `src/cli/presenters.ts`

只有在现有结构无法表达阶段六需求时，才做最小增量修改。

### 2.3 事实来源唯一原则

所有展示、确认、状态、日志都应尽量围绕同一组 planning review 事实：

1. `planningCycle`
2. `planJudgements`
3. `approvedPlanId`

避免 CLI、Chat、presenter、gate 各自维护不同解释口径。

---

## 3. 当前代码现状

结合当前代码，阶段六已有基础如下。

### 3.1 已有持久化基础

`src/domain/lifecycle.ts` 已经包含：

1. `planJudgements`
2. `planningCycle`

`src/agent/plan-store.ts` 已经包含：

1. `savePlanningReview(requestId, planningCycle, planJudgements)`
2. request 级 aggregate 落盘
3. 基于 `requestId` 和 `planId` 的读取能力

这说明阶段六不需要重新设计评审存储结构，只需要补齐消费链路。

### 3.2 已有日志基础

`src/agent/logger.ts` 已支持：

1. `planning.review_saved`
2. `execution.gate_passed`
3. `execution.gate_blocked`
4. store 读写日志

但 judge 与 replan 过程的可观测事件仍不完整。

### 3.3 已有 CLI/Chat 基础

`src/cli/index.ts` 和 `src/chat/router.ts` 已经会输出：

1. 已完成几轮规划评审
2. 当前结果是 approved 还是 best-effort

但 `src/cli/presenters.ts` 中还没有把 planning cycle/judgement 信息系统化地渲染进状态展示。

### 3.4 已有测试基础

当前仓库已存在与阶段六直接相关的测试基础，包括但不限于：

1. `tests/unit/execution-gate.test.ts`
2. `tests/unit/planning-orchestrator.test.ts`
3. `tests/unit/plan-judge.test.ts`
4. `tests/integration/cli-cross-process-confirm.test.ts`

阶段六要做的是对照阶段计划把测试缺口补齐，而不是从零开始搭测试体系。

---

## 4. 目标代码改动范围

建议阶段六的代码改动集中在以下文件：

1. `src/agent/logger.ts`
2. `src/agent/planning-orchestrator.ts`
3. `src/agent/plan-judge.ts`
4. `src/agent/plan-store.ts`
5. `src/cli/presenters.ts`
6. `src/cli/index.ts`
7. `src/chat/router.ts`
8. `tests/unit/*`
9. `tests/integration/*`

其中：

1. `plan-store.ts` 以补齐读取与展示消费为主
2. `logger.ts` 与 orchestrator/judge 以补日志事件为主
3. `presenters.ts` 是阶段六展示补齐的重点
4. `cli/index.ts` 与 `chat/router.ts` 只做轻量接入，不做重写

---

## 5. 存储补齐方案

## 5.1 目标

让持久化的 planning review 从“已保存”变成“被稳定消费”。

## 5.2 实现要点

### A. 继续使用 request 级 aggregate

不新增新的 review store 文件，不拆新的持久化模型，继续复用：

1. `RequestLifecycleAggregate.planJudgements`
2. `RequestLifecycleAggregate.planningCycle`

这样可以保持跨进程场景下的读取路径简单稳定。

### B. 补齐展示消费辅助读取

如现有 presenter 或 lifecycle service 读取不够顺手，可增加最小只读 helper，例如：

1. 从 aggregate 中取出当前 active plan 的 judgement
2. 判断 active plan 是否等于 `approvedPlanId`
3. 输出 planning cycle 状态摘要

这些 helper 优先放在已有 service 或 presenter 附近，不新增复杂 service 层。

### C. 保持降级兼容

对于历史数据或旧请求中没有 `planningCycle` / `planJudgements` 的情况：

1. presenter 不能报错
2. logs 查询不能报错
3. status 输出要降级为“暂无评审信息”或等价语义

---

## 6. 日志补齐方案

## 6.1 目标

把多智能体协同过程中的关键决策点打成结构化日志，便于从日志中看到：

1. 哪一轮在跑
2. Judge 给了什么结论
3. 是否触发 replan
4. 是否已经穷尽轮次
5. 最终哪一个 plan 被批准

## 6.2 `src/agent/logger.ts` 扩展

在 `LogEventType` 中补齐以下事件：

1. `judge.request`
2. `judge.response`
3. `judge.policy_applied`
4. `judge.plan_failed`
5. `judge.plan_approved`
6. `planner.replan_requested`
7. `planner.replan_exhausted`

已有事件保留：

1. `planning.review_saved`
2. `execution.gate_passed`
3. `execution.gate_blocked`

## 6.3 事件落点建议

### A. `src/agent/plan-judge.ts`

建议打点：

1. Judge 输入组装完成时记录 `judge.request`
2. Judge 输出解析完成时记录 `judge.response`
3. 本地 policy 应用后记录 `judge.policy_applied`

### B. `src/agent/planning-orchestrator.ts`

建议打点：

1. 某轮 judge 失败并进入下一轮时记录 `planner.replan_requested`
2. 某轮出现 approved plan 时记录 `judge.plan_approved`
3. 达到最大轮次仍未通过时记录 `planner.replan_exhausted`
4. 某计划未通过且被保留为 best-effort 时记录 `judge.plan_failed`

### C. `src/agent/plan-store.ts`

保留现有 `planning.review_saved`，作为 review 已落盘的事实日志。

## 6.4 日志字段要求

每条日志尽量带上：

1. `requestId`
2. `planId`
3. `round`
4. `cycleStatus`
5. `approvedPlanId`
6. `finalDecision` 或 `blockedReason`

这样后续使用 `npm run dev -- logs` 就能直接排查多智能体协同过程。

---

## 7. 展示补齐方案

## 7.1 `src/cli/presenters.ts` 为核心改动点

阶段六展示补齐的主改动应集中在 presenter，而不是散落在 CLI/Chat 中手写文案判断。

## 7.2 需要补齐的展示信息

### A. `formatPlanPresentation(...)`

建议增加或强化以下信息：

1. 当前 planning review 状态
2. 第几轮完成
3. 哪个 plan 是 approved plan
4. 若当前输出是 best-effort，明确标识“仅供参考，不可确认”

这里如果现有 `cli/index.ts` 已在前缀部分表达轮次和 approved/best-effort，可保留前缀逻辑，presenter 只补 plan 级标识。

### B. `formatLifecyclePresentation(...)`

这是阶段六最值得补齐的点。建议增加：

1. `planningCycle.status` 的中文说明
2. `planningCycle.round`
3. `approvedPlanId`
4. 当前 active plan 是否已审通过
5. 若存在当前 active plan judgement，则展示 `decision` 和简要得分

### C. Chat 输出

Chat 不需要新增复杂模板，只需继续复用 presenter 或统一的状态摘要语义，让用户能感知：

1. 系统进行了评审
2. 当前方案是否通过
3. 若未通过，为何不能确认

## 7.3 展示实现建议

优先增加小型格式化函数，例如：

1. `formatPlanningCycleStatus(...)`
2. `formatPlanApprovalBadge(...)`
3. `formatJudgementSummary(...)`

这些函数只做展示映射，不承载业务判断。

---

## 8. CLI 与 Chat 接入方案

## 8.1 `src/cli/index.ts`

阶段六对 CLI 的改动应尽量小：

1. 继续保留 `plan` 命令当前的评审轮次前缀
2. 如 presenter 已支持 plan 级 approved 标识，则直接复用
3. `status` 命令输出应通过 `formatLifecyclePresentation(...)` 自动带出 planning cycle/judgement 信息

不建议在 `index.ts` 中新增大量字符串拼接逻辑。

## 8.2 `src/chat/router.ts`

Chat 端主要保持现有行为，只需确保：

1. 出方案时继续明确“已完成几轮规划评审”
2. 状态查询时通过 `formatLifecyclePresentation(...)` 带出阶段六补齐后的 review 状态
3. confirm 被 gate 阻断时继续返回明确原因

阶段六不建议重构 chat session 状态机。

---

## 9. 测试补齐方案

## 9.1 单元测试

按分阶段计划，阶段六要对照补齐：

1. `tests/unit/plan-judgement-policy.test.ts`
2. `tests/unit/plan-prejudge.test.ts`
3. `tests/unit/plan-judge.test.ts`
4. `tests/unit/execution-gate.test.ts`

如果其中部分已存在，则重点补缺：

1. judge 日志事件是否被正确触发
2. presenter 在存在/不存在 planning review 时是否都能稳定输出
3. execution gate 对 planning cycle 不同状态的阻断是否稳定

## 9.2 集成测试

按阶段计划，建议补齐或确认存在以下覆盖：

1. `planner-judge-pass`
2. `planner-judge-replan`
3. `planner-judge-max-rounds`
4. `confirm-blocked-before-approval`

在当前仓库实际结构下，可允许使用等价命名，但语义必须覆盖一致。

## 9.3 新增一个展示层回归测试的必要性

阶段六新增内容主要集中在展示层，因此建议增加至少一类测试：

1. presenter 对 approved planning cycle 的渲染测试
2. presenter 对 failed_after_max_rounds 的渲染测试

这样可以避免阶段六补展示后出现“主链路没坏，但状态文案错误”的回归。

## 9.4 真实测试建议

阶段六完成后建议至少跑以下真实链路：

1. 正常 approved 规划，确认成功
2. best-effort 规划，确认被阻断
3. `status` 查看时能看到 planning cycle 与 approved 信息
4. `logs` 查看时能看到 judge/replan/gate 关键事件

---

## 10. 建议实施顺序

### 第一步：补齐 logger 事件定义

1. 修改 `src/agent/logger.ts`
2. 先定义完整事件枚举，保证后续模块可引用

### 第二步：在 judge 与 orchestrator 中补打关键日志

1. 修改 `src/agent/plan-judge.ts`
2. 修改 `src/agent/planning-orchestrator.ts`

### 第三步：补齐 presenter

1. 修改 `src/cli/presenters.ts`
2. 优先补 `formatLifecyclePresentation(...)`
3. 视需要补 `formatPlanPresentation(...)`

### 第四步：轻量接入 CLI 与 Chat

1. 检查 `src/cli/index.ts` 是否需要最小调整
2. 检查 `src/chat/router.ts` 是否需要最小调整

### 第五步：补齐测试

1. 单元测试
2. 集成测试
3. 展示层回归测试

### 第六步：真实验证

1. CLI `plan`
2. CLI `status`
3. CLI `confirm`
4. CLI `logs`
5. Chat 一轮完整手测

---

## 11. 风险与控制

### 风险 1：阶段六改着改着变成业务优化

控制方式：

1. 不改 planner 产出结构
2. 不改活动时长建模
3. 不引入新的 judge 规则

### 风险 2：日志补齐后侵入过深

控制方式：

1. 只在 judge/orchestrator/store/gate 关键边界打点
2. 不在底层纯函数中无差别埋点

### 风险 3：展示补齐导致旧数据报错

控制方式：

1. presenter 全部按可选字段处理
2. 对缺失 `planningCycle` 或 `planJudgements` 做优雅降级

### 风险 4：测试补齐与已有测试冲突

控制方式：

1. 优先补充已有测试文件
2. 保持 fixture 与 mock 语义和前面阶段一致
3. 不为测试便利回流修改核心业务逻辑

---

## 12. 一句话结论

阶段六的正确开发方式，是在现有多智能体主链路已经成立的前提下，以最小代码改动补齐 review 持久化消费、协同过程日志、状态展示和回归测试，让系统从“已经能跑”提升到“能看清、能排障、能稳定验证”。
