# Iterationver65 JudgeAgent优化 小阶段J3 时间窗容忍带与结果分层开发文档
## 1. 开发目标

J3 的开发目标是：

1. 为 judge 引入明确的时间窗容忍带
2. 建立 `pass / pass_with_warnings / retry_recommended / reject` 的内部逻辑分层
3. 保持对现有主链路的兼容
4. 不扩展到失败降级交付与展示协议大改

---

## 2. 开发边界

### 2.1 允许修改的模块

本阶段主要允许修改：

1. `src/agent/plan-judgement-policy.ts`
2. `src/agent/plan-judgement-calibration.ts`
3. `src/agent/plan-judge.ts`
4. 必要时少量兼容性调整：
   - `src/cli/review-summary.ts`
   - `src/agent/execution-gate.ts`
5. 对应 unit / integration tests

### 2.2 不允许修改的模块

本阶段不修改：

1. `planner.ts`
2. `planning-orchestrator.ts`
3. `chat/router.ts`
4. `confirm / executor` 的核心执行逻辑
5. provider 层
6. J4 才处理的失败降级交付逻辑

---

## 3. 开发策略总览

J3 的策略不是简单“放宽分数”，而是：

1. 先把时间窗偏差标准化
2. 再把评审结果做内部逻辑分层
3. 最后把新分层兼容映射回现有状态机

一句话概括：

`先把 judge 的决策门槛讲清楚，再去决定如何映射到现有主链路。`

---

## 4. 具体开发策略

## 4.1 时间窗容忍带建模

### 目标

把当前“时间稍微偏一点”和“时间明显不合理”区分开来。

### 实现方向

优先在 `plan-judgement-calibration.ts` 和 `plan-judgement-policy.ts` 中引入：

1. 时间窗偏差等级计算
2. 偏差等级对分数、warning、decision 的影响

建议先定义内部等级：

1. `on_time`
2. `slight_overrun`
3. `moderate_overrun`
4. `severe_overrun`

### 收敛实现要求

1. 不重写 planner 的时间生成逻辑
2. 不依赖 provider 额外数据
3. 只基于已有 step 时间和 intent 时间窗做判定

### 预期效果

1. 轻微超窗方案只被 warning + 扣分
2. 中度超窗优先进入继续重规划
3. 严重超窗才强 reject

---

## 4.2 结果分层建模

### 目标

让 judge 的内部决策不再只有粗糙的 `pass / revise / reject`。

### 实现方向

在 policy 层引入内部逻辑状态：

1. `pass`
2. `pass_with_warnings`
3. `retry_recommended`
4. `reject`

然后再做兼容映射：

1. `pass` -> 当前 `pass`
2. `pass_with_warnings` -> 当前可兼容映射为 `pass`
3. `retry_recommended` -> 当前兼容映射为 `revise`
4. `reject` -> 当前 `reject`

### 收敛实现要求

1. 本阶段不改 domain schema 的外部协议大结构
2. 内部分层可以通过新增 helper / metadata / policy 决策完成
3. 对外仍保持现有主链路可运行

### 预期效果

1. 轻微偏差的通过方案和真正无瑕通过方案能被逻辑区分
2. 继续重规划和强拒绝能被更稳定区分

---

## 4.3 时间窗与结果分层联动

### 目标

让时间窗偏差不再只是一个扣分项，而是真正影响结果分层。

### 实现方向

建议规则如下：

1. `on_time`
   倾向保留 `pass`
2. `slight_overrun`
   允许 `pass_with_warnings`
3. `moderate_overrun`
   倾向 `retry_recommended`
4. `severe_overrun`
   倾向 `reject`

同时结合：

1. blocking issues
2. 总分阈值
3. 其他关键维度是否命中

### 收敛实现要求

1. 时间窗不能成为唯一决策依据
2. 但在边界场景下应成为高优先级依据
3. 不与 J2 中显式偏好命中逻辑冲突

---

## 4.4 与 execution gate 的兼容策略

### 目标

在不正式开放 “best-effort 也可确认” 的前提下，确保 J3 不破坏当前 confirm gate。

### 实现方向

本阶段建议：

1. `pass_with_warnings` 兼容映射为当前可批准方案
2. `retry_recommended` 仍不可确认
3. `reject` 仍不可确认

这样可以保证：

1. 主链路不需要大改
2. J4 再处理更细的最终交付策略

---

## 5. 具体实施步骤

### 步骤一：梳理当前时间窗相关规则

检查当前已有：

1. `durationFit`
2. `time_pacing`
3. `constraint_satisfaction`
4. J2 中与时间相关的 calibration

目标是识别：

1. 现在哪些逻辑已经在处理时间
2. 哪些逻辑需要升级成偏差等级

### 步骤二：加入时间窗偏差等级

在 calibration 或 policy 前置计算中加入：

1. 时间窗偏差分钟数
2. 偏差等级
3. 偏差等级对应的 score / warning / blocking 倾向

### 步骤三：引入内部结果分层

在 policy 层中增加：

1. 内部分层判定
2. 分层到当前 decision 的兼容映射

### 步骤四：补齐 warning 与 feedback

对 `slight_overrun / moderate_overrun / severe_overrun` 场景分别生成：

1. 更清晰的 warning
2. 更清晰的 plannerFeedback

### 步骤五：补单测与集成测试

重点锁住时间窗边界场景，防止回归。

---

## 6. 测试计划

## 6.1 单元测试

优先覆盖：

1. 完全在时间窗内的方案
2. 轻微超窗方案
3. 中度超窗方案
4. 严重超窗方案
5. `pass_with_warnings` 与 `retry_recommended` 的兼容映射

建议补的测试点：

1. 轻微超窗不触发 reject
2. 中度超窗优先落到重规划
3. 严重超窗触发 reject
4. 即使时间略超，只要主线合理且无 blocking，也可通过 warning 形式交付

## 6.2 集成测试

建议回归：

1. `cli-plan-llm`
2. `cli-cross-process-confirm`
3. 与 review summary / execution gate 相关的关键集成测试

## 6.3 真实测试

建议至少跑以下类型：

1. 电影 + 吃饭，轻微超窗
2. KTV + 吃饭，轻微超窗
3. 明显过短时间窗下要求电影 + 正餐
4. 明显不可能满足的长活动需求

重点观察：

1. 是否减少了不稳定通过/拒绝
2. warning 是否更清晰
3. approved / replan / failed 是否仍与主链路兼容

---

## 7. 风险控制

J3 的主要风险：

1. 时间窗放宽过头，导致明显不可行方案通过
2. 分层逻辑过多，造成主链路判断复杂化
3. 与 current confirm gate 冲突

控制策略：

1. 保守定义容忍带
2. 只在内部建立分层，外部先做兼容映射
3. 不在 J3 处理 J4 的失败降级交付问题
4. 每个等级都要有独立单测

---

## 8. 完成定义

J3 完成的定义是：

1. judge 对时间窗边界场景的处理更稳定
2. 内部逻辑上能区分 `pass / pass_with_warnings / retry_recommended / reject`
3. 对外主链路仍正常运行
4. 单测通过
5. 集成测试通过
6. 真实测试中，时间窗边界方案的判断更贴近用户直觉

---

## 9. 一句话总结

J3 的开发本质是：

`给 JudgeAgent 建立一套稳定、可解释的时间窗交付门槛，为后续 J4 的失败降级交付打基础。`
