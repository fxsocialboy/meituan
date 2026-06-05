# Iterationver65 JudgeAgent优化 小阶段J4 失败降级交付与结构化稳定性开发文档

## 1. 开发目标

`J4` 的开发目标是：

1. 提升 `judge` 结构化输出与 repair 的稳定性。
2. 在 judge 结构化输出最终失败时，增加本地降级兜底。
3. 在三轮未审通过时，稳定输出 best-effort 结果与失败说明。
4. 保持当前 planner、confirm gate、executor 主链路兼容。

本阶段不是去优化 planner 出计划质量，而是优化：

`judge 失败场景下的系统交付质量`

---

## 2. 开发边界

### 2.1 允许修改的模块

本阶段允许修改：

1. `src/agent/plan-judge.ts`
2. `src/agent/plan-store.ts` 或相关结果存储兼容层
3. `src/domain/planning-cycle.ts` 如有必要做最小字段扩展
4. `src/cli/index.ts`
5. `src/chat/router.ts`
6. `src/cli/review-summary.ts`
7. 与上述模块直接相关的测试文件

### 2.2 不应修改的模块

本阶段不修改：

1. `src/agent/planner.ts`
2. `src/agent/planning-agent.ts`
3. `src/tools/parse-intent.ts`
4. provider 层
5. `src/agent/executor.ts`
6. `src/agent/execution-gate.ts` 的核心规则

注意：

`execution gate` 仍维持“best-effort 不可确认”的现有策略，本阶段只允许为展示和错误信息做最小兼容，不允许放开确认。

---

## 3. 开发策略总览

`J4` 的开发分为两条主线：

1. judge 输出稳定性增强
2. 失败交付链路收口

整体策略不是“大重构”，而是：

1. 优先减少 LLM 输出不稳定概率
2. 再增强 repair
3. 最后补本地兜底与前台展示

一句话概括：

`先尽量不让 judge 坏掉，再保证 judge 坏掉时系统也能交付。`

---

## 4. 具体开发内容

## 4.1 judge 输出结构稳定性增强

### 目标

降低 `judge` 产生非法结构化输出的概率。

### 实现方向

优先在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts) 中处理：

1. 压缩 judge prompt 中对输出样例的冗余说明
2. 更明确强调：
   - JSON only
   - no markdown
   - no explanation
   - do not omit required fields
3. 缩短允许自由发挥的长文本字段说明
4. 对 `coerceRawJudgement` 进一步做字段规范化兼容

### 收敛要求

1. 不改变 `planJudgementSchema` 的主结构
2. 不新增复杂嵌套 schema
3. 不改 judge 的八个评分维度定义

### 预期效果

1. 非法 JSON 输出减少
2. decision / scoreBand 等字段值偏差减少
3. repair 触发频率下降

---

## 4.2 repair 流程增强

### 目标

当第一次 judge 输出失败时，提高 repair 成功率。

### 实现方向

继续在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts) 中处理：

1. 精简 repair prompt，使其只做结构修复，不重做评审
2. repair message 中只保留必要上下文：
   - 当前 plan
   - 当前 evidence
   - validation error
   - previous response
3. 对 repair 返回结果继续复用本地 normalization / coercion
4. 对 repair 失败原因记录更细日志，便于后续排查

### 收敛要求

1. repair 仍然只允许一次，不扩展成多轮 repair 链
2. 不引入新的模型调用链路
3. 不改变现有 judge API 形态

### 预期效果

1. repair 后可恢复的异常比例提升
2. 结构性小错误不再轻易打断整轮评审

---

## 4.3 本地降级 judgement 兜底

### 目标

当 judge 首次输出失败且 repair 也失败时，系统不再直接抛出前台技术异常。

### 实现方向

在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts) 中增加本地降级策略：

1. 为 `judgeSinglePlan` 增加受控降级返回，而不是直接 `throw`
2. 降级结果应是一个可被上层识别的“评审未稳定完成”状态
3. 可选实现方式：
   - 在 `PlanJudgement` 外层增加包装元信息
   - 或在 `JudgeOutput.finalDecision` 侧增加“degraded failure path”
4. 降级结果中要保留：
   - planId
   - 失败原因摘要
   - 是否允许继续汇总

### 推荐收敛实现

推荐优先采用：

1. `judgeSinglePlan` 内部保留异常日志
2. `judgePlans` 汇总时跳过失败 judgement，并继续处理成功 judgement
3. 若所有 judgement 都失败，则返回一个统一的 degraded failed 结果

这样可以做到：

1. 单 plan judge 异常不一定拖垮整轮
2. 多 plan 场景下仍可选出 best plan

### 收敛要求

1. 不把本地兜底伪装成真实 pass judgement
2. 不允许兜底结果进入 confirm 可执行态
3. 不改变 execution gate 的核心原则

---

## 4.4 三轮失败后的最终交付收口

### 目标

在 `failed_after_max_rounds` 场景下，稳定输出产品化结果。

### 实现方向

需要联动：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
2. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
3. [index.ts](G:\mtluo\MTHackson\runonwindows\src\cli\index.ts)
4. [router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)

要求实现：

1. best-effort 场景下统一输出：
   - 当前最好方案
   - 未审过原因摘要
   - 风险提示
   - 建议如何修改需求
2. 如果 judge 过程是 degraded 的，也要在内部状态或展示文案中体现
3. 文案层不再展示内部异常词汇，如：
   - invalid structured output
   - schema parse error

### 展示层原则

CLI/chat 侧最终看到的应是用户可读文案，例如：

1. 当前已完成 3 轮评审，但还没有通过评审的方案
2. 以下是当前最接近需求的一版方案
3. 主要问题是时间窗口偏紧 / 餐饮偏好未完全命中 / 备选不足
4. 你可以缩短活动、放宽结束时间、换成更近的活动类型后继续重试

### 收敛要求

1. 不改变 approved 场景的现有展示格式
2. 只补失败交付和 degraded 文案
3. 不开放 best-effort 确认

---

## 4.5 日志与状态补充

### 目标

让本阶段改动可验证、可排查。

### 实现方向

在 logger / lifecycle 相关落点补充：

1. `judge.repair_failed`
2. `judge.degraded_fallback_used`
3. `judge.best_effort_delivered`
4. `judge.all_plans_unstable`

### 收敛要求

1. 只补与 J4 直接相关的事件
2. 不扩展成新的日志体系重构

---

## 5. 具体实施步骤

### 步骤一：收紧 judge prompt 与 repair prompt

先在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts) 中清理长样例与冗余说明，减少模型输出不稳定概率。

### 步骤二：增强本地 normalization / coercion

在当前 parse 流程前后补充更稳妥的值标准化和字段兼容。

### 步骤三：加入 repair 失败后的本地降级路径

避免 `Judge returned invalid structured output after repair` 直接透出。

### 步骤四：打通 best-effort 最终展示

把失败结果整理成统一的 CLI/chat 可读文案。

### 步骤五：补齐测试

包括：

1. 单测
2. 集成测试
3. 真实测试

---

## 6. 测试计划

## 6.1 单元测试

优先补充以下测试点：

1. judge 首次输出非法 JSON，repair 成功
2. judge 首次输出非法 JSON，repair 失败，但系统进入降级结果
3. 多 plan 中一条 judgement 失败，其他 judgement 仍可继续汇总
4. 所有 judgement 失败时，返回统一 degraded failed 结果
5. best-effort 展示文案不再包含内部技术错误

建议新增或修改的测试文件：

1. [plan-judge.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-judge.test.ts)
2. [review-summary.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\review-summary.test.ts)
3. 如有需要，补充 chat/cli 输出测试

## 6.2 集成测试

建议回归：

1. `cli-plan-llm`
2. `cli-cross-process-confirm`
3. chat 场景下 best-effort 展示

重点验证：

1. best-effort 仍不可确认
2. degraded 结果不会冲掉主链路状态机

## 6.3 真实测试

建议至少跑以下类型：

1. 正常可审过的电影 + 吃饭场景
2. 时间偏紧、最终只能 best-effort 的电影 + 吃饭场景
3. KTV + 吃饭这类容易拉长时间窗的场景
4. 强制触发 judge 不稳定时的降级验证

重点观察：

1. 是否还会直接出现结构化输出报错
2. 是否能稳定返回 best-effort 结果
3. 用户看到的最终说明是否足够清楚

---

## 7. 风险控制

`J4` 的主要风险：

1. 降级逻辑过宽，掩盖了真实严重错误
2. 失败交付逻辑和当前状态机不兼容
3. 展示层补丁过多，造成 CLI/chat 文案分叉

控制策略：

1. 降级只解决“可交付”，不改变“不可确认”
2. 所有 degraded 结果都保留清晰日志
3. 只做最小必要展示兼容
4. 单测先覆盖，再跑真实测试

---

## 8. 完成定义

`J4` 完成的标准是：

1. judge 结构化输出失败不再频繁直接暴露到前台
2. repair 失败后系统仍可返回退化结果
3. 三轮评审未通过时，best-effort 结果的展示稳定、可理解、可继续操作
4. best-effort 结果仍不可确认
5. 单元测试通过
6. 集成测试通过
7. 真实测试中，主链路交付完整性优于当前版本

---

## 9. 一句话总结

`J4` 的开发本质是：

`给 JudgeAgent 补齐“失败时也能稳定交付”的工程能力和产品能力，为整个 judge 优化大阶段收口。`
