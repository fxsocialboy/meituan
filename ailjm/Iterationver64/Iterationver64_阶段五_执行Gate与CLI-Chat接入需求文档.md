# Iterationver64 阶段五 执行 Gate 与 CLI-Chat 接入需求文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于定义阶段五的需求边界。在不改变以下既有文档中的需求、功能定义和阶段划分前提下，把阶段四已经形成的 `Planner -> Judge -> Replan` 协同闭环，继续向“可安全执行”推进一步：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. `ailjm/Iterationver64/Iterationver64_阶段四_Planner-Judge-Replan编排闭环需求文档.md`
5. `ailjm/Iterationver64/Iterationver64_阶段四_Planner-Judge-Replan编排闭环开发文档.md`

阶段五只完成一件事：

> 把“计划已通过评审才允许确认和执行”落实为统一的执行 gate，并把 gate 结果最小化接入 CLI 与 Chat 主链路。

---

## 2. 阶段定位

阶段四已经解决了“是否形成多智能体协同闭环”的问题，系统已具备：

1. Planner 生成候选方案
2. Judge 对候选方案做独立评审
3. Orchestrator 控制 replan 轮次并输出 `approvedPlanId` 或失败状态

但截至阶段四结束，系统仍缺一个关键约束：

1. 用户侧看到方案后，`confirm` 是否只能确认已通过评审的方案，尚未被彻底收口
2. CLI 和 Chat 对“当前方案是否已审核通过”的表达还不是统一的执行门禁语义
3. `executor` 入口前缺少独立、可复用、可测试的 gate

因此阶段五的职责非常明确：

1. 不是继续增强 Judge
2. 不是重做 Planner
3. 不是扩展真实执行能力
4. 而是把“通过评审才能执行”落成统一约束，并让 CLI/Chat 复用这一约束

---

## 3. 阶段目标

阶段五完成后，规划模块从：

```text
用户选中 planId
-> confirm
-> executor
```

升级为：

```text
用户选中 planId
-> Execution Gate 校验
-> 仅允许 approvedPlan 进入 confirm
-> executor
```

同时，CLI 与 Chat 在展示规划结果时，需要能最小化表达以下状态：

1. 方案已评审并通过，可确认执行
2. 方案尚未通过评审，不可确认执行
3. 当前规划仍在重规划链路中，尚未收敛
4. 当前结果为 best-effort 失败结果，仅供参考，不可执行

---

## 4. 需求范围

### 4.1 本阶段必须完成

1. 新增统一执行 gate，作为 `confirm` 前的唯一门禁
2. Gate 必须基于阶段四已产出的 orchestrator / planning cycle / judgement 结果做判定
3. 只有被标记为 `approvedPlanId` 的方案才允许进入执行
4. 对未通过方案，系统必须返回结构化阻断原因，而不是静默失败
5. CLI 必须能提示当前方案是否已审核通过，以及为什么不能确认
6. Chat 必须能最小化反馈当前方案处于 reviewed / approved / not-approved / replanning 中的哪种状态
7. `executor` 不得绕过 gate 直接处理未通过评审的 plan

### 4.2 本阶段明确不做

1. 不新增新的评审维度、规则或业务需求
2. 不优化 Planner 产出结构，不解决活动时长建模偏简的问题
3. 不重构 executor 主体逻辑
4. 不扩展真实预订、真实支付、真实票务能力
5. 不做大规模 UI 展示改造
6. 不在本阶段扩展完整日志体系和长期持久化体系，除非 gate 落地需要最小字段补齐

---

## 5. 核心职责划分

### 5.1 Planning Orchestrator

阶段五不改变 orchestrator 的主职责，但它输出的结果必须成为 gate 的事实来源，包括：

1. 本轮 planning cycle 的最终状态
2. `approvedPlanId`
3. 每个 candidate plan 的 judgement 结果
4. 是否属于 `failed_after_max_rounds`

### 5.2 Execution Gate

Execution Gate 是阶段五新增的核心职责层，负责：

1. 对给定 `planId` 判断其是否允许执行
2. 校验该 `planId` 是否等于当前 cycle 的 `approvedPlanId`
3. 校验对应 judgement 是否为 `pass`
4. 校验当前 cycle 状态是否为 `approved`
5. 在不允许执行时输出结构化 `blockedReason`

### 5.3 CLI / Chat

CLI 与 Chat 在阶段五中不承担业务判定职责，只承担结果消费职责：

1. 复用统一 gate 或统一 gate 结果
2. 对用户展示最小但清晰的审核状态
3. 在用户执行 `confirm` 时，明确告诉用户是“未批准不可执行”，而不是泛化成生成失败

### 5.4 Executor

Executor 在阶段五中的职责收敛为：

1. 执行前必须经过 gate
2. 如果 gate 拒绝，则立即中止
3. 不自行重新解释 judgement 结果

---

## 6. Gate 判定规则

阶段五的 gate 判定必须收敛为以下规则。

### 6.1 允许执行

同时满足以下条件时，plan 才允许进入 `confirm` 与执行：

1. `planId` 存在
2. 系统能找到该 `planId` 所属的 planning cycle 或关联结果
3. 当前 cycle `status = approved`
4. 当前 cycle 存在 `approvedPlanId`
5. 传入 `planId === approvedPlanId`
6. 对应 judgement 的最终 decision 为 `pass`

### 6.2 阻断执行

出现以下任一情况，都必须阻断执行：

1. 找不到 planId
2. 找不到关联 cycle
3. cycle 状态不是 `approved`
4. 当前结果是 `needs_replan`
5. 当前结果是 `failed_after_max_rounds`
6. planId 不是 `approvedPlanId`
7. judgement 不是 `pass`
8. judgement 缺失，无法证明该 plan 已经通过评审

### 6.3 阻断原因最小集合

Gate 返回的阻断原因至少应覆盖：

1. `plan_not_found`
2. `cycle_not_found`
3. `plan_not_approved`
4. `cycle_not_approved`
5. `judgement_missing`
6. `judgement_not_passed`
7. `planning_failed_after_max_rounds`
8. `planning_still_replanning`

---

## 7. CLI 接入需求

### FR-501

CLI 的 `plan` 输出必须能明确表达当前结果是否为：

1. 已批准可执行
2. 未批准不可执行
3. 达到最大轮次后的 best-effort 失败结果

### FR-502

CLI 的 `confirm --plan-id ...` 在执行前必须调用统一 gate。

### FR-503

当 gate 阻断时，CLI 必须清楚输出：

1. 当前 planId 是否是 approved plan
2. 当前 cycle 状态
3. 本次无法确认的主要原因

### FR-504

CLI 不得再通过“只要有 planId 就执行”的旧路径绕过评审门禁。

---

## 8. Chat 接入需求

### FR-505

Chat 在返回规划结果时，必须最小化体现审核状态，例如：

1. 该方案已通过评审，可继续确认
2. 该结果仍在重规划或未通过评审，暂不可确认
3. 当前只得到 best-effort 结果，建议修改需求后重试

### FR-506

Chat 在用户输入“确认”或等价确认意图时，必须复用统一 gate，而不是自行做一套本地判断。

### FR-507

当用户选中的不是 `approvedPlanId`，Chat 必须给出可解释反馈，而不是落成泛化失败文案。

---

## 9. 对现有主链路的约束

阶段五必须保证：

1. 不破坏现有 `plan -> select -> confirm` 的基础交互方式
2. 不破坏现有跨进程 `planId` 使用方式
3. 不要求 Chat 与 CLI 各自维护一份不同的审核状态机
4. 不把 gate 逻辑散落回 planner、router 或 executor 各处重复实现

因此阶段五接入后，Execution Gate 应成为：

1. `confirm` 流程的唯一前置门禁
2. CLI / Chat 对“是否可执行”的唯一事实来源

---

## 10. 功能需求

### FR-508

系统必须新增统一执行 gate，并对外提供明确的“允许执行 / 阻断执行”判定结果。

### FR-509

系统必须基于 planning cycle 的 `approvedPlanId`、cycle 状态和 judgement 结果共同完成 gate 判定。

### FR-510

系统必须阻断所有未通过评审的 plan 进入 confirm 与 executor。

### FR-511

系统必须对阻断原因做结构化输出，供 CLI 与 Chat 统一消费。

### FR-512

系统必须让 CLI 和 Chat 使用同一套 gate 判定，而不是各自复制判断逻辑。

### FR-513

当 planning result 为 `failed_after_max_rounds` 时，系统必须明确将其标记为“不可执行，仅供参考”。

---

## 11. 非功能需求

### NFR-501 一致性

CLI、Chat、Executor 对“某 plan 是否能执行”的结论必须一致。

### NFR-502 最小侵入

本阶段改动应尽量集中在 gate 与入口接入层，避免大面积改写已有模块。

### NFR-503 可解释性

用户和开发者都应能从返回结构中看出计划被阻断的直接原因。

### NFR-504 可测试性

Gate 判定必须能脱离 CLI/Chat 单独做单元测试。

### NFR-505 收敛性

阶段五必须只解决“执行前门禁”问题，不吸收 Planner 方案结构优化、活动时长建模优化等后续议题。

---

## 12. 验收标准

### 验收 A：未批准方案不能确认

当用户对非 `approvedPlanId` 执行确认时，系统会稳定阻断，并说明阻断原因。

### 验收 B：批准方案可以确认

当用户对 `approvedPlanId` 执行确认时，系统可以顺利进入后续执行链路。

### 验收 C：失败结果不会被误执行

当 planning cycle 处于 `failed_after_max_rounds` 时，即使存在 best-effort plan，系统也不会允许执行。

### 验收 D：CLI 与 Chat 结论一致

对同一个 `planId`，CLI 与 Chat 给出的“是否可确认”结论一致。

### 验收 E：主链路无回退

接入 gate 后，现有正常规划、选方案、确认方案链路仍可运行，不会因新门禁破坏已批准方案的执行能力。

---

## 13. 一句话结论

阶段五不是继续“让多智能体更聪明”，而是把阶段四已经形成的多智能体评审结果，真正收口成一个对执行生效的统一门禁。
