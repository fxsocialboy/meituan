# Iterationver65 确认前需求可修改与失败可恢复阶段 R1 开发文档

## 1. 开发目标

R1 的开发目标是：

`收口确认前需求修改主链路，让用户在当前 chat 会话中稳定修改既有需求，并重新进入规划流程。`

这一阶段只做“确认前能改需求”的稳定性补强，不提前处理：

1. judge 不合理需求解释优化
2. Mock 执行失败恢复
3. planner 生成策略重构

---

## 2. 开发边界

### 2.1 允许修改的模块

R1 允许优先修改以下模块：

1. `src/agent/conversation-intent-router.ts`
2. `src/chat/router.ts`
3. `src/chat/session.ts`
4. `src/agent/input-gateway.ts`
   仅在 revision 合并或请求重建需要时做最小兼容
5. 对应测试文件

### 2.2 原则上不修改的模块

R1 原则上不修改：

1. `src/agent/planner.ts`
2. `src/agent/plan-judge.ts`
3. `src/agent/executor.ts`
4. `src/agent/lifecycle-service.ts`
5. provider 数据层

如确实需要最小兼容补丁，也只能围绕 revision 主链路，不得顺手扩阶段范围。

---

## 3. 现状分析

从当前代码结构看，R1 的关键路径主要在以下几处：

1. `conversation-intent-router.ts`
   - 决定输入被判成 `new_request` 还是 `plan_revision`
   - 决定 revision summary 与 merged request 如何构造
2. `chat/router.ts`
   - 决定在什么 session mode 下优先走 revision 分支
   - 决定 revision 后如何重进规划
3. `chat/session.ts`
   - 决定会话模式与当前上下文如何保存
   - 决定在 plans、selected、best-effort 等状态下会话如何延续

当前已具备基础 revision 能力，但稳定性不足，问题大概率不是“缺少整套功能”，而是：

1. revision 判定边界不够稳
2. 部分会话状态下优先级不一致
3. 多轮 merged request 继承不够稳

因此 R1 的实现策略应是：

`补判定、补状态、补测试，而不是重写。`

---

## 4. 开发方案

### 4.1 模块一：`conversation-intent-router.ts`

#### 目标

增强短句修订和连续修订的识别稳定性。

#### 开发重点

1. 复核当前 revision 触发条件。
2. 增强对以下输入的识别：
   - 改人数
   - 改时间
   - 改预算
   - 改活动偏好
   - 改餐饮偏好
   - 改室内/室外偏好
3. 避免把明显完整的新请求误判成 revision。
4. 保持 merged request 仍然以“旧上下文 + 新字段覆盖”为原则。

#### 收口原则

1. 不新增复杂 NLP 模型。
2. 不引入新的外部依赖。
3. 优先在现有 pattern 和 merge 逻辑上做小补丁。

### 4.2 模块二：`chat/router.ts`

#### 目标

确保在确认前的关键会话态下，后续输入优先进入 revision 分支。

#### 开发重点

1. 复核 `shouldTreatAsRevision` 之类的状态判断。
2. 明确以下状态下的行为：
   - `plans_shown`
   - `editing_plan`
   - `selected`
   - best-effort 展示后对应的会话态
3. 用户在这些状态下输入修订内容时：
   - 优先调用 revision 路由
   - 重建 merged request
   - 重新走 `plan -> judge -> replan`
4. 如果 revision 后仍缺字段，保持基于合并上下文继续追问。

#### 收口原则

1. 不改正常新请求入口。
2. 不改确认后的执行逻辑。
3. 不把 R2、R3 的失败恢复逻辑提前混入 R1。

### 4.3 模块三：`chat/session.ts`

#### 目标

让多轮连续 revision 的上下文维护更稳定。

#### 开发重点

1. 复核 session 中当前意图、活动 planId、selected 状态等字段的更新方式。
2. 确保 revision 后：
   - 旧的核心上下文不丢
   - 已失效的 selected 计划上下文不会污染新规划
   - session mode 回到合理状态
3. 确保 best-effort 后仍保留可继续修订的上下文。

#### 收口原则

1. 不扩展新的复杂 session 状态。
2. 优先复用现有状态机。
3. 只修会影响 revision 主链路的状态更新点。

### 4.4 可选最小兼容点：`input-gateway.ts`

若 revision 合并后的 request 构造在接入规划入口时存在字段衔接问题，可做最小兼容补丁。

限制条件：

1. 仅修输入衔接问题。
2. 不改整体解析契约。

---

## 5. 具体实施步骤

### 步骤一：审查现有 revision 入口

重点确认：

1. 哪些输入会命中 `plan_revision`
2. 哪些 session mode 会放行 revision
3. best-effort 结果后当前 session 是如何保留的
4. `selected` 状态下 revision 是否会残留旧 plan 选择

### 步骤二：补齐 revision 判定规则

在 `conversation-intent-router.ts` 中小范围增强：

1. 短句修订识别
2. 偏好修订识别
3. 连续修订识别
4. revision / new request 边界判定

### 步骤三：补齐确认前会话态的 revision 优先级

在 `chat/router.ts` 中收口：

1. 出方案后改需求
2. 选中方案后改需求
3. best-effort 后改需求

都应优先落到 revision 分支。

### 步骤四：修正 session 上下文维护

在 `chat/session.ts` 中收口：

1. revision 后 session.mode 的回落与推进
2. revision 后 activePlanId / selected 状态的清理或更新
3. 连续多轮修订后的当前上下文保留

### 步骤五：补测试并回归

先补单测，再做必要的集成和真实测试。

---

## 6. 测试计划

### 6.1 单元测试

建议重点补充或回归以下场景：

1. 出方案后输入“改成三个人”，应命中 revision 并继承原地点、原时间。
2. 出方案后输入“改成下午三点到六点”，应只替换时间字段。
3. 出方案后输入“我想吃火锅”，应命中偏好修订。
4. 已选中方案后输入“还是改成两个人吧”，应退出旧选择上下文并重新规划。
5. best-effort 后输入“那就换到人民广场附近”，应继续 revision。
6. 连续两到三轮修改后，最终 merged request 仍保留完整上下文。
7. 明显完整的新请求仍能识别为新请求。

重点测试文件：

1. `tests/unit/chat-router.test.ts`
2. `tests/unit/conversation-intent-router.test.ts`
3. 如有必要，补 `tests/integration/chat-multiturn-context.test.ts`

### 6.2 集成测试

建议覆盖：

1. 出方案 -> 改时间 -> 再规划
2. 出方案 -> 选方案 -> 改人数 -> 再规划
3. best-effort -> 改地点 -> 再规划
4. 连续两轮 revision 的上下文继承

### 6.3 真实测试

建议至少跑以下 chat 场景：

1. 先出一个稳定方案，再改人数
2. 再改时间
3. 再改活动偏好或餐饮偏好
4. 选中方案后再修改

真实测试重点不是看规划质量，而是看：

1. 是否稳定命中 revision
2. 是否保留上下文
3. 是否无需重开会话

---

## 7. 风险控制

R1 的主要风险如下：

1. revision 判定过宽，误把新请求识别为修订。
2. revision 判定过窄，导致用户短句修改仍被当成不完整新请求。
3. session 合并不当，导致旧字段丢失或重复堆叠。
4. `selected` 状态下回退处理不当，导致后续确认链路异常。

控制策略：

1. 只围绕确认前 revision 主链路改动。
2. 尽量复用当前 merged revision 逻辑，不重写解析器。
3. 以测试锁住关键场景，再做真实测试。
4. 真实测试优先选稳定出方案场景，避免把上游 LLM 波动误判为 R1 问题。

---

## 8. 完成定义

R1 完成的标准是：

1. 用户在 `plans_shown`、`editing_plan`、`selected`、best-effort 后都能继续修改需求。
2. 修改人数、时间、预算、偏好等核心字段时，系统能稳定命中 revision。
3. 多轮连续 revision 后上下文不明显漂移。
4. revision 后能稳定重新进入规划主链路。
5. 正常新请求和正常确认链路不被破坏。
6. 单元测试通过。
7. 必要集成测试通过。
8. 至少完成一轮真实 chat 场景验证。

---

## 9. 一句话总结

R1 的开发本质是：

`先把“确认前可以继续改需求”这条会话主链路做稳，为后续 R2 和 R3 的失败恢复交互打基础。`
