# Iterationver65 模糊时长时间窗兼容优化阶段 开发文档

## 1. 开发目标

本阶段采用最小可落地方案，目标不是“重做时间系统”，而是补齐一条缺失语义链路：

`解析层识别模糊时长 -> judge 按模糊时长评审 -> confirm 按同一规则放行`

核心原则：

1. 不破坏已有明确时间窗强约束能力
2. 不大改 plan agent 主体策略
3. 只在必要模块追加最小语义字段和判定逻辑
4. judge 与 confirm 必须共用同一套模糊时长规则

## 2. 建议代码落点

本阶段主要修改以下模块：

1. [parse-intent.ts](G:\mtluo\MTHackson\runonwindows\src\tools\parse-intent.ts)
2. [intent.ts](G:\mtluo\MTHackson\runonwindows\src\domain\intent.ts)
3. [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts)
4. [execution-gate.ts](G:\mtluo\MTHackson\runonwindows\src\agent\execution-gate.ts)
5. [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts)

必要时最小修改：

1. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
2. [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts)
3. [plan-judgement-calibration.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-judgement-calibration.test.ts)
4. [execution-gate.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\execution-gate.test.ts)
5. [parse-intent.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\parse-intent.test.ts)

不建议在本阶段修改：

1. `planning-agent.ts` 的 LLM prompt 主体
2. `planner.ts` 的大结构排程策略
3. `mock` provider 逻辑

## 3. 设计方案

## 3.1 新增时长约束语义

在 intent request 中增加两个字段，推荐最小设计如下：

1. `durationConstraintMode`
   - `strict`
   - `approximate`
   - 默认 `strict`

2. `durationToleranceHours`
   - 数值型
   - strict 时可为 `0`
   - approximate 时默认 `1`

含义：

1. `durationHours = 4`
2. `durationConstraintMode = approximate`
3. `durationToleranceHours = 1`

表示：

`以4小时为中心，但允许总时长在3-5小时内`

这样设计的优点：

1. 对现有 `durationHours` 兼容性最好
2. judge / confirm 均可直接复用
3. 无需把所有地方都改成复杂区间结构

## 3.2 解析层实现

在 [parse-intent.ts](G:\mtluo\MTHackson\runonwindows\src\tools\parse-intent.ts) 中新增模糊时长识别逻辑。

### 识别信号

识别以下时长模糊词：

1. `大约`
2. `约`
3. `左右`
4. `差不多`
5. `差不多要`

只在这些词与时长表达相邻或同句时生效。

### 解析规则

1. `玩4小时`
   - `durationHours = 4`
   - `durationConstraintMode = strict`
   - `durationToleranceHours = 0`

2. `大约4小时`
   - `durationHours = 4`
   - `durationConstraintMode = approximate`
   - `durationToleranceHours = 1`

3. `4小时左右`
   - 同上

4. `下午两点到六点`
   - 优先作为明确时间窗，不启用 approximate

5. `下午两点到六点，大约四小时`
   - 仍按明确时间窗处理
   - `durationConstraintMode` 应保持 strict 或按时间窗优先逻辑忽略 approximate

### 实现建议

推荐新增辅助函数：

1. `detectApproximateDuration(rawText: string): boolean`
2. `resolveDurationConstraintMode(rawText: string, hasExplicitWindow: boolean): { mode, toleranceHours }`

避免把逻辑散落到多个判断分支中。

## 3.3 Judge 评审实现

在 [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts) 中，把当前时间窗评审从固定单点时长扩展为“目标值 + 容忍带”。

### 当前问题

当前逻辑本质上在比较：

1. `requestedStart`
2. `requestedEnd = requestedStart + durationHours`
3. `actualPlanEnd`

但它不知道当前请求是否为 approximate。

### 新逻辑

新增一个统一辅助函数，推荐命名：

1. `resolveRequestedTimeBudget(intent)`
2. 返回：
   - `mode`
   - `targetMinutes`
   - `minAcceptableMinutes`
   - `maxAcceptableMinutes`

示例：

1. strict 4小时
   - target = 240
   - min = 240
   - max = 240

2. approximate 4小时
   - target = 240
   - min = 180
   - max = 300

然后 judge 在时间评审时按以下方式工作：

1. 如果 `actualTotalMinutes <= maxAcceptableMinutes` 且 `>= minAcceptableMinutes`
   - 不因“超过 4 小时”而判 reject

2. 如果略高于 `maxAcceptableMinutes`
   - 可按 slight/moderate overrun 给 warning

3. 如果明显高于 `maxAcceptableMinutes`
   - 才给 blocking issue

### 关键要求

1. 不能删除 strict 场景的原有校验
2. approximate 只影响该类请求
3. 现有 slight / moderate / severe 分层应尽量复用，不重写整套评分框架

## 3.4 Confirm Gate 实现

在 [execution-gate.ts](G:\mtluo\MTHackson\runonwindows\src\agent\execution-gate.ts) 中同步扩展确认逻辑。

### 当前问题

当前 confirm 拦截逻辑对总时长的理解仍偏向：

- `start + durationHours (+ 固定少量 drift)`

这会导致：

- judge 通过 approximate 方案
- confirm 又把它拦掉

### 新逻辑

execution gate 使用与 judge 相同的预算解析函数或等价逻辑：

1. strict
   - 保持当前硬校验

2. approximate
   - 使用 `durationHours ± toleranceHours`
   - 再叠加一个较小的系统漂移容忍

推荐做法：

1. 提取共享 helper 到独立文件
   - 例如 `time-budget.ts`
2. judge 和 execution gate 都调用它

如果为了最小改动暂不抽文件，也必须保证：

1. 两边使用同一组阈值
2. 测试覆盖两边一致性

## 3.5 Plan Prejudge 兼容

如果 [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts) 已经参与早期拦截，也要同步兼容 approximate。

目标：

1. 不要在 pre-judge 阶段把 approximate 合理方案提前判掉
2. strict 逻辑保持不变

## 3.6 展示层处理

展示层不是本阶段主战场，但建议做最小一致性修补：

1. 当失败原因为明显超出 approximate 时长范围时
   - 文案可以写成：
   - `当前方案明显超出了你大约4小时的时间预算`

2. 当 approximate 合理通过时
   - 不需要额外强调内部规则

这部分如影响面较大，可只在失败文案里做最小补充。

## 4. 分阶段开发建议

虽然这次只补两份总文档，但代码开发建议仍拆成两个小步执行：

## 4.1 小步 A：解析与数据结构补齐

范围：

1. `intent.ts`
2. `parse-intent.ts`
3. `parse-intent` 相关单测

目标：

1. 能正确识别 approximate duration
2. 明确时间窗不受影响

验收：

1. `大约四小时` -> approximate
2. `4小时` -> strict
3. `下午两点到六点` -> strong window

## 4.2 小步 B：judge / confirm 联调放行

范围：

1. `plan-judgement-calibration.ts`
2. `execution-gate.ts`
3. `plan-prejudge.ts`
4. 相关单测与真实测试

目标：

1. approximate 场景下合理方案可通过
2. strict 场景下旧能力不回退

## 5. 单测要求

## 5.1 解析层单测

新增或更新以下测试：

1. `大约4小时` 解析为 approximate + tolerance 1
2. `4小时左右` 解析为 approximate + tolerance 1
3. `玩4小时` 解析为 strict
4. `下午两点到六点` 不应被识别成 approximate
5. `下午两点到六点，大约四小时` 仍以明确时间窗优先

## 5.2 Judge 单测

新增或更新以下测试：

1. approximate 4小时请求下，4.5小时合理方案应不被 blocking
2. approximate 4小时请求下，5小时内合理方案可通过
3. approximate 4小时请求下，6小时方案应被 reject 或 blocking
4. strict 4小时请求下，原有强约束行为保持

## 5.3 Execution Gate 单测

新增或更新以下测试：

1. judge 可通过的 approximate 方案，在 confirm 阶段也可通过
2. 明显超出 approximate 范围的方案，confirm 必须拦截
3. strict 场景不回退

## 6. 真实测试要求

至少完成以下两轮真实测试：

### 场景 1：模糊时长成功链路

输入：

`今天下午两点我想和女朋友在上海市人民广场附近看电影和吃饭，时间大约四小时`

期望：

1. 成功出 plan
2. judge 通过合理方案
3. 用户可确认
4. mock 可执行

### 场景 2：明确时间窗保持强约束

输入：

`今天下午两点到六点我想和女朋友在上海市人民广场附近看电影和吃饭`

期望：

1. 不因 approximate 新逻辑被错误放宽
2. 若方案明显超窗，仍维持原有严格判断

## 7. 风险控制

本阶段最容易出问题的是“误放宽”。

因此实现时必须坚持：

1. 只有检测到明确模糊词时才启用 approximate
2. 明确起止时间窗始终优先
3. strict 与 approximate 的测试必须成对存在
4. judge 与 execution gate 必须统一阈值来源

## 8. 完成定义

本阶段开发完成需同时满足：

1. 代码改动收敛在解析、judge、confirm 三段
2. 单测通过
3. 模糊时长真实测试至少一轮完整跑通
4. 明确时间窗场景未出现回归
5. 用户输入 `大约四小时` 时，系统能稳定体现“可接受区间”语义，而不再机械按刚性 `4小时` 拒绝方案
