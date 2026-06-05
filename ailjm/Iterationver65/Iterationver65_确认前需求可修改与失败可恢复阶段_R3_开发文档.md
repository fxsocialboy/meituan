# Iterationver65 确认前需求可修改与失败可恢复阶段 R3 开发文档

## 1. 开发目标

R3 的开发目标是：

`收口 confirm 后 Mock 执行失败的解释与恢复交互，让执行失败不再只是内部状态，而是可继续操作的对话结果。`

这是一项恢复链路开发，不是 planner / judge 能力开发。

---

## 2. 开发边界

### 2.1 允许修改的模块

本阶段优先允许修改：

1. `src/agent/executor.ts`
2. `src/chat/router.ts`
3. `src/chat/session.ts`
4. `src/cli/presenters.ts`
5. `src/agent/lifecycle-service.ts`
6. 对应测试文件

### 2.2 原则上不修改的模块

本阶段原则上不修改：

1. `src/agent/planner.ts`
2. `src/agent/plan-judge.ts`
3. `src/agent/planning-orchestrator.ts`
4. `src/agent/execution-gate.ts`
5. provider 数据源与真实可用性策略

也就是说：

`不改变执行失败的来源，只改变失败如何被总结、展示和恢复。`

---

## 3. 现状分析

当前执行侧已经具备：

1. 动作级结果
2. `executionStatus`
3. `ready_to_go / partially_ready / needs_attention / failed`

但当前链路缺少一个“面向用户的失败恢复层”：

1. `executor` 产出的失败摘要更偏底层执行结果
2. `presenters` 能展示结果，但恢复建议不够统一
3. `chat/router` 在 confirm 失败后的后续输入，还没有围绕执行失败做专门收口

所以 R3 的实现策略应当是：

`在执行摘要和展示层之间，补一层最小的失败归因与恢复建议映射。`

---

## 4. 开发方案

## 4.1 模块一：`executor.ts`

### 目标

让执行摘要在失败场景下更容易被展示层消费。

### 开发重点

1. 基于 action 结果区分：
   - 核心步骤失败
   - 附加项失败
   - 部分成功
2. 在 `ExecutionSummary` 可复用字段内补稳定的失败提示素材
3. 尽量复用现有 actionType / failureReason / executionStatus，不新增重型 schema

### 收口原则

1. 不重写 confirm 流程
2. 不改 approved gate
3. 不做自动重试

## 4.2 模块二：`presenters.ts`

### 目标

把执行失败结果转成用户真正能看懂的中文说明。

### 开发重点

1. 按失败类型展示：
   - 餐厅预订失败
   - 活动锁定失败
   - 附加项失败
2. 明确区分：
   - 当前不能直接出发
   - 主计划可继续，仅附加项失败
3. 给出统一的下一步建议文案

### 收口原则

1. 保持现有成功展示样式不变
2. 失败说明以补充段落形式加入
3. 不把内部 action 原文直接裸暴露给用户

## 4.3 模块三：`chat/router.ts`

### 目标

在 Chat 模式下，执行失败后继续支持恢复性交互。

### 开发重点

1. 确认后若结果为 `needs_attention / partially_ready / failed`，保留当前会话上下文
2. 对后续输入优先支持：
   - 修改需求重进规划
   - 去掉附加项再试
   - 换方案
3. 避免执行失败后把用户重新打回完整字段追问

### 收口原则

1. 不开放 confirm 后无限制自由编辑所有历史状态
2. 只围绕当前 request / selected plan 做恢复
3. 优先复用 R1 已有 revision 能力

## 4.4 模块四：`session.ts` / `lifecycle-service.ts`

### 目标

保证执行失败后的会话状态不混乱。

### 开发重点

1. 明确执行失败后 chat 应停在哪个可恢复状态
2. 保证用户下一句修改仍能命中当前 request 上下文
3. 不让 `confirmed` 状态直接吞掉后续恢复输入

### 收口原则

1. 只做最小状态映射
2. 不重写生命周期状态机

---

## 5. 具体实施步骤

### 步骤一：梳理当前 confirm 失败输出

先检查：

1. `confirmPlan()` 在哪些情况下返回 `partially_ready / needs_attention / failed`
2. 哪些 failureReason 已经足够复用
3. 哪些场景会影响主计划，哪些只影响附加项

### 步骤二：补执行失败归因摘要

在 `executor.ts` 中对失败动作进行最小归类，形成展示层可直接消费的失败语义：

1. meal failed
2. activity failed
3. add-on failed
4. mixed result

### 步骤三：补展示层恢复文案

在 `presenters.ts` 中补：

1. 失败位置说明
2. 对当前计划的影响说明
3. 下一步建议

### 步骤四：补 Chat 侧恢复入口

在 `chat/router.ts` 中确保：

1. 执行失败后，后续“换一个方案”“不要花了”“改地点”能继续接住
2. 仍能走 revision 主链路
3. 不破坏成功确认后的普通状态查询

### 步骤五：补测试并做失败回归

至少验证：

1. 核心步骤失败
2. 附加项失败
3. 部分成功
4. 失败后继续改需求

---

## 6. 测试计划

## 6.1 单元测试

建议重点覆盖：

1. 餐厅预订失败时的执行摘要与展示文案
2. 活动 booking 失败时的执行摘要与展示文案
3. 附加项失败但主计划成功时的展示文案
4. Chat 中执行失败后继续修改需求

建议重点测试文件：

1. `tests/unit/executor-receipt.test.ts`
2. `tests/unit/cli-presenters.test.ts`
3. `tests/unit/chat-router.test.ts`

## 6.2 集成测试

建议补或回归：

1. 选方案 -> confirm -> 核心步骤失败 -> 继续修改需求
2. 选方案 -> confirm -> 附加项失败 -> 继续推进或修改

## 6.3 真实测试

优先方式：

1. 若现有 Mock 数据可直接触发失败，则跑一轮真实 CLI/chat 失败场景
2. 若上游或现有 fixture 不稳定，则做强制 Mock 失败集成验证

验收重点：

1. 不再只是显示抽象失败状态
2. 用户能看懂怎么继续操作

---

## 7. 风险控制

本阶段主要风险：

1. 执行失败分类过宽，误导用户
2. Chat 在 `confirmed` 后恢复过头，污染现有状态机
3. 为支持去附加项重试而误改 confirm 主链路

控制策略：

1. 先做失败解释，不做自动重试
2. 先支持“改需求重规划”，再考虑更细的恢复动作
3. 尽量复用现有 summary / session 字段

---

## 8. 完成定义

R3 完成的标准是：

1. confirm 后执行失败时，用户能看到明确中文解释
2. 能区分核心步骤失败和附加项失败
3. 会明确告诉用户当前方案是否还能继续
4. Chat 中执行失败后仍可继续修改需求或重规划
5. 正常成功确认链路不受影响
6. 单测通过
7. 至少完成一轮失败场景验证

---

## 9. 一句话总结

R3 的开发本质是：

`把执行侧失败从“状态结果”升级成“可恢复对话”，让主阶段真正闭环。`
