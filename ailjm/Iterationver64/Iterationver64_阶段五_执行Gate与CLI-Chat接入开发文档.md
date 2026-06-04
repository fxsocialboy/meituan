# Iterationver64 阶段五 执行 Gate 与 CLI-Chat 接入开发文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出阶段五的代码落地方案。目标不是扩展需求，而是在阶段四已完成的 `Planner -> Judge -> Replan` 编排闭环基础上，以最小必要改动补上执行前 gate，并把 gate 结果接入 CLI 与 Chat。

对应需求来源：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. `ailjm/Iterationver64/Iterationver64_阶段四_Planner-Judge-Replan编排闭环需求文档.md`
5. `ailjm/Iterationver64/Iterationver64_阶段四_Planner-Judge-Replan编排闭环开发文档.md`
6. `ailjm/Iterationver64/Iterationver64_阶段五_执行Gate与CLI-Chat接入需求文档.md`

---

## 2. 开发原则

### 2.1 最小改动原则

阶段五尽量通过新增 gate 模块和少量入口接入完成，不重写已有 orchestrator、planner、judge、executor 主体逻辑。

### 2.2 单一门禁原则

“某个 plan 是否允许执行”必须只有一个统一判断入口，不允许：

1. 在 CLI 写一套
2. 在 Chat 再写一套
3. 在 executor 内再散落写一套

### 2.3 复用阶段四事实来源

Gate 必须复用阶段四已经产出的数据，不重新发明另一套状态体系。事实来源应优先包括：

1. planning cycle 状态
2. `approvedPlanId`
3. 每个 plan 的 judgement
4. 已有 plan store / lifecycle service 中可读取的规划结果

### 2.4 收敛边界原则

本阶段不处理：

1. Planner 方案结构优化
2. 活动时长模型优化
3. 多活动组合搜索优化
4. 真实执行器能力扩展

---

## 3. 现有基础

结合当前代码，阶段五可直接复用的基础模块预计包括：

1. `src/agent/planning-orchestrator.ts`
   提供阶段四统一编排输出
2. `src/agent/plan-judge.ts`
   提供 plan judgement 结果
3. `src/agent/planner.ts`
   提供候选方案生成
4. `src/agent/plan-store.ts`
   存储或查询规划结果、planId 与相关元数据
5. `src/agent/lifecycle-service.ts`
   承接 plan/confirm 生命周期入口
6. `src/agent/executor.ts`
   当前执行链路入口
7. `src/cli/index.ts`
   CLI `plan` / `confirm` 接入点
8. `src/chat/router.ts`
   Chat 模式主入口

阶段五缺失的核心是：

1. 独立的 execution gate 模块
2. `confirm` 前统一校验点
3. CLI / Chat 对 gate 结果的稳定消费

---

## 4. 目标代码结构

建议新增核心模块：

1. `src/agent/execution-gate.ts`

建议最小接入修改模块：

1. `src/agent/executor.ts`
2. `src/agent/lifecycle-service.ts`
3. `src/cli/index.ts`
4. `src/chat/router.ts`
5. `src/agent/plan-store.ts`

其中 `plan-store.ts` 是否需要修改，以真实代码结构为准。只有在现有 store 无法稳定读取以下信息时才补最小字段：

1. cycle 状态
2. `approvedPlanId`
3. plan judgement 摘要或可回查引用

---

## 5. 新增模块设计

## 5.1 `src/agent/execution-gate.ts`

该模块负责实现统一的执行门禁，建议提供类似以下接口：

```ts
export type ExecutionGateDecision =
  | {
      allowed: true;
      planId: string;
      approvedPlanId: string;
      cycleStatus: "approved";
    }
  | {
      allowed: false;
      planId: string;
      approvedPlanId?: string;
      cycleStatus?: string;
      blockedReason:
        | "plan_not_found"
        | "cycle_not_found"
        | "plan_not_approved"
        | "cycle_not_approved"
        | "judgement_missing"
        | "judgement_not_passed"
        | "planning_failed_after_max_rounds"
        | "planning_still_replanning";
      message: string;
    };

export async function ensurePlanApprovedForExecution(
  planId: string
): Promise<ExecutionGateDecision>;
```

说明：

1. `ensurePlanApprovedForExecution(planId)` 是阶段五建议对外唯一入口
2. CLI、Chat、Executor 都应复用该接口
3. 返回结构必须既可供程序判断，也可直接生成用户提示

---

## 6. Gate 判定流程设计

建议 gate 内部按以下顺序判定：

1. 根据 `planId` 查询 plan 记录
2. 找到 plan 所属 request / cycle / planning result
3. 读取当前 cycle 状态
4. 读取当前 `approvedPlanId`
5. 读取该 plan 对应 judgement
6. 按固定优先级输出允许或阻断结果

建议判定顺序：

### 6.1 基础存在性检查

1. 若 plan 不存在，返回 `plan_not_found`
2. 若找不到关联 cycle，返回 `cycle_not_found`

### 6.2 周期状态检查

1. 若 `cycle.status = failed_after_max_rounds`，返回 `planning_failed_after_max_rounds`
2. 若 `cycle.status = needs_replan`，返回 `planning_still_replanning`
3. 若 `cycle.status` 不是 `approved`，返回 `cycle_not_approved`

### 6.3 批准身份检查

1. 若不存在 `approvedPlanId`，返回 `cycle_not_approved`
2. 若 `planId !== approvedPlanId`，返回 `plan_not_approved`

### 6.4 Judgement 检查

1. 若对应 judgement 缺失，返回 `judgement_missing`
2. 若 judgement.finalDecision 不是 `pass`，返回 `judgement_not_passed`

### 6.5 放行

以上全部通过后，返回 `allowed: true`

---

## 7. 与现有模块的接入设计

## 7.1 `src/agent/executor.ts`

目标：

1. 在 executor 入口前强制调用 `ensurePlanApprovedForExecution(planId)`
2. 若返回 `allowed: false`，立即中止执行
3. 中止时返回可解释错误，不再继续触发副作用

约束：

1. 不改 executor 现有业务动作编排
2. 不把 gate 逻辑嵌入 executor 业务细节

## 7.2 `src/agent/lifecycle-service.ts`

若当前 `confirm` 主入口在 lifecycle service，则建议：

1. 在 confirm path 上前置调用 gate
2. 把 gate 结果作为 confirm 的显式前置条件
3. 在返回值中保留 blocked reason，供上层 CLI/Chat 直接消费

这样可以保证：

1. 即使未来绕过 CLI，直接走 service，也不会绕开门禁

## 7.3 `src/cli/index.ts`

建议接入点：

1. `plan` 命令输出阶段四/阶段五状态摘要
2. `confirm --plan-id ...` 调用统一 gate

建议 CLI 最小展示内容：

1. 当前 planning result 状态
2. `approvedPlanId` 是否存在
3. 若用户传入 planId 非 approved，明确说明不能确认
4. 若结果是 `failed_after_max_rounds`，明确提示“仅供参考，不可执行”

阶段五不要求大改 CLI 排版，只要求语义清楚。

## 7.4 `src/chat/router.ts`

建议接入点：

1. 规划结果回包时，带上简化审核状态
2. 用户在 chat 中说“确认”时，走统一 gate
3. 若被阻断，返回直接、可解释的失败原因

建议 Chat 最小状态文案语义：

1. `approved`: 已通过评审，可继续确认
2. `needs_replan`: 当前仍在重规划，暂不可确认
3. `failed_after_max_rounds`: 当前只得到 best-effort 结果，不可确认
4. `not_approved`: 当前选中的不是批准方案，不可确认

---

## 8. 读取数据的实现建议

阶段五的关键风险不是 gate 本身，而是 gate 读取“哪份状态”。

因此建议优先复用当前系统已有的真实事实来源：

1. 若 `plan-store.ts` 已能通过 `planId` 找到 request 级 planning result，则直接复用
2. 若 `lifecycle-service.ts` 已维护 request -> selected plan -> approved status 的映射，则应统一通过 service 或 store 暴露只读查询函数
3. 若 judgement 明细未被完整持久化，则至少要能回查：
   1. 当前 cycle 状态
   2. `approvedPlanId`
   3. 某个 plan 是否具有 `pass` judgement

建议补充只读辅助接口，而不是在多个上层重复拼装查询逻辑，例如：

```ts
getExecutionEligibilitySnapshot(planId: string): Promise<{
  cycleStatus?: string;
  approvedPlanId?: string;
  judgementDecision?: string;
} | null>
```

如果现有 store 已有等价能力，则不新增。

---

## 9. 错误模型与返回结构

建议不要让 gate 只抛裸字符串异常，而应优先返回结构化结果，再由入口层决定是否转异常或用户文案。

建议返回结构至少包含：

1. `allowed`
2. `planId`
3. `cycleStatus`
4. `approvedPlanId`
5. `blockedReason`
6. `message`

这样可以同时支持：

1. 单元测试断言
2. CLI 文案展示
3. Chat 文案展示
4. Service 层错误分流

---

## 10. 建议实现顺序

### 第一步：补齐 gate 领域接口

1. 新增 `src/agent/execution-gate.ts`
2. 定义 `ExecutionGateDecision`
3. 明确 blocked reason 枚举

### 第二步：打通 gate 数据读取

1. 梳理 `planId -> planning cycle` 查询路径
2. 梳理 `approvedPlanId` 来源
3. 梳理 judgement decision 来源
4. 若现有 store 不足，仅补最小只读 helper

### 第三步：接入 confirm 主入口

1. 在 `lifecycle-service.ts` 或等价 confirm 主入口前置 gate
2. 确保 service 层已具备阻断能力

### 第四步：接入 executor

1. 在 executor 前再次调用 gate，作为最终兜底
2. 防止未来直接调用 executor 时绕过 service

### 第五步：接入 CLI / Chat

1. CLI `plan` 输出审核状态
2. CLI `confirm` 消费 gate 结果
3. Chat 规划回复与确认动作消费 gate 结果

### 第六步：补测试

1. Gate 单元测试
2. Confirm 阻断测试
3. CLI / Chat 最小集成测试

---

## 11. 测试设计

## 11.1 单元测试

建议新增 `execution-gate` 相关测试，至少覆盖：

1. `approvedPlanId` 且 judgement 为 `pass` 时允许执行
2. `planId` 不等于 `approvedPlanId` 时阻断
3. `cycle.status = needs_replan` 时阻断
4. `cycle.status = failed_after_max_rounds` 时阻断
5. judgement 缺失时阻断
6. plan 不存在时阻断

## 11.2 集成测试

建议补两类集成测试：

1. 正向链路
   1. 规划得到 approved plan
   2. 选择 approved plan
   3. confirm 成功进入执行
2. 阻断链路
   1. 规划得到未批准或失败结果
   2. confirm 被 gate 拦截
   3. 返回稳定 blocked reason

## 11.3 回归测试重点

阶段五最需要确认不被破坏的是：

1. 现有 approved plan 仍可正常确认
2. Chat 正常规划回复仍能返回结果
3. CLI `plan -> confirm` 旧主链路不被新 gate 误伤

---

## 12. 风险与控制

### 风险 1：状态来源不唯一

如果 `approvedPlanId`、cycle 状态、judgement 分散在不同模块且语义不一致，gate 可能判定漂移。

控制方式：

1. 以阶段四 orchestrator 落盘或缓存结果为唯一事实来源
2. 若必须跨模块读取，优先封装只读 helper，避免上层自行拼接

### 风险 2：CLI / Chat 文案各自漂移

如果 CLI 和 Chat 各自解释 gate 结果，后续很容易出现同一 plan 在两个入口表现不同。

控制方式：

1. Gate 返回结构化 `blockedReason`
2. 上层只做轻量映射，不重做业务判断

### 风险 3：误把 best-effort 当成可执行计划

阶段四已经可能返回 best-effort 结果，若阶段五处理不严，会出现“失败结果被确认”。

控制方式：

1. 对 `failed_after_max_rounds` 明确单独设阻断原因
2. CLI / Chat 明示“仅供参考，不可执行”

### 风险 4：范围膨胀

阶段五很容易被带偏去解决 Planner 方案质量问题。

控制方式：

1. 文档明确不处理 Planner 结构优化
2. 代码只围绕 gate、confirm、CLI/Chat 接入展开

---

## 13. 一句话结论

阶段五的正确实现方式不是继续改“怎么出方案”，而是把阶段四已经产生的评审结论，收敛成一个任何入口都绕不过去的执行前 gate。
